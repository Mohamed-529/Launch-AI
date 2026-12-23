"""S10 (collection): external-factor layers per H3 cell, ready for the Phase 2–3 models.

  trend     GHS-POP and GHS-BUILT-S epochs (2015, 2020, 2025, 2030 projection): population and built-up
            growth per cell. Source tiles cover all of East Java, so they are reused for every region.
  wealth    Meta Relative Wealth Index (≈2.4 km points, CC BY-NC 4.0: research use only).
  digital   Ookla fixed and mobile download speeds (zoom-16 tiles, CC BY-NC-SA 4.0: research use only).
  land      ESA WorldCover 10 m shares of cropland, tree cover, built-up and water (for farm-supply demand).

Output: interim/<region>/context_hex.parquet. Raw tiles and clips are cached under data/raw/ and logged.
"""

from __future__ import annotations

import io
import math
import zipfile

import duckdb
import geopandas as gpd
import h3
import httpx
import numpy as np
import pandas as pd
import pyogrio
import rasterio
from rasterio.windows import from_bounds
from scipy.spatial import cKDTree
from shapely.geometry import box

from pipeline.config import Region, interim_dir, load_sources, raw_dir
from pipeline.provenance import USER_AGENT, download, record

GHSL = "https://jeodpp.jrc.ec.europa.eu/ftp/jrc-opendata/GHSL"
GHSL_LAYERS = {
    "ghs_pop": ("GHS_POP_GLOBE_R2023A", "GHS_POP", (2015, 2020, 2025, 2030)),
    "ghs_built_m2": ("GHS_BUILT_S_GLOBE_R2023A", "GHS_BUILT_S", (2015, 2020, 2025)),
}
WORLDCOVER = (
    "https://esa-worldcover.s3.eu-central-1.amazonaws.com/v200/2021/map/ESA_WorldCover_10m_2021_v200_{tile}_Map.tif"
)
WORLDCOVER_CLASSES = {"tree_share": 10, "cropland_share": 40, "builtup_share": 50, "water_share": 80}
OOKLA = "s3://ookla-open-data/parquet/performance/type={kind}/year={year}/quarter={q}/{date}_performance_{kind}_tiles.parquet"


def _grid(region: Region) -> tuple[pd.DataFrame, tuple[float, float, float, float]]:
    out = interim_dir(region.id)
    grid = pd.read_parquet(out / "grid.parquet")[["h3_index", "lat", "lng"]]
    areas = gpd.read_parquet(out / "areas.parquet")
    return grid, tuple(areas.loc[areas["area"] == "study"].total_bounds)


def _raster_to_cells(path, bounds, res: int, reducer: str = "sum") -> tuple[pd.Series, np.ndarray, rasterio.Affine]:
    with rasterio.open(path) as src:
        window = from_bounds(*bounds, transform=src.transform).round_offsets().round_lengths()
        data = src.read(1, window=window, masked=True)
        transform = src.window_transform(window)
    values = data.filled(0).astype("float64")
    rows, cols = np.nonzero(~np.ma.getmaskarray(data)) if reducer == "classes" else np.nonzero(values > 0)
    xs, ys = rasterio.transform.xy(transform, rows, cols)
    cells = pd.Series([h3.latlng_to_cell(y, x, res) for x, y in zip(xs, ys, strict=True)])
    return cells, values[rows, cols], transform


# ------------------------------------------------------------------ trend: GHSL epochs
def _ghsl_tiles(bounds) -> list[str]:
    schema = download(
        "https://human-settlement.emergency.copernicus.eu/download/GHSL_data_4326_shapefile.zip",
        raw_dir("ghsl") / "GHSL_data_4326_shapefile.zip",
        source_id="ghsl",
        license="CC BY 4.0",
        version="R2023A",
    )
    tiles = pyogrio.read_dataframe(f"/vsizip/{schema.as_posix()}")
    return tiles[tiles.intersects(box(*bounds))]["tile_id"].tolist()


def _ghsl(grid: pd.DataFrame, bounds, res: int) -> pd.DataFrame:
    out = pd.DataFrame(index=grid["h3_index"])
    tiles = _ghsl_tiles(bounds)
    for column, (collection, product, epochs) in GHSL_LAYERS.items():
        for epoch in epochs:
            sums = pd.Series(dtype=float)
            for tile in tiles:
                name = f"{product}_E{epoch}_GLOBE_R2023A_4326_3ss_V1_0_{tile}.zip"
                url = f"{GHSL}/{collection}/{product}_E{epoch}_GLOBE_R2023A_4326_3ss/V1-0/tiles/{name}"
                zpath = download(url, raw_dir("ghsl") / name, source_id="ghsl", license="CC BY 4.0", version="R2023A")
                tif = next(n for n in zipfile.ZipFile(zpath).namelist() if n.endswith(".tif"))
                cells, vals, _ = _raster_to_cells(f"/vsizip/{zpath.as_posix()}/{tif}", bounds, res)
                sums = sums.add(pd.Series(vals).groupby(cells).sum(), fill_value=0)
            out[f"{column}_{epoch}"] = sums.reindex(out.index).fillna(0.0)
    out["pop_growth_2015_2025"] = (out["ghs_pop_2025"] + 1) / (out["ghs_pop_2015"] + 1)
    out["built_growth_2015_2025"] = (out["ghs_built_m2_2025"] + 1) / (out["ghs_built_m2_2015"] + 1)
    return out


# ------------------------------------------------------------------ land: ESA WorldCover
def _worldcover(region_id: str, grid: pd.DataFrame, bounds, res: int) -> pd.DataFrame:
    minx, miny, maxx, maxy = bounds
    lats = range(math.floor(miny / 3) * 3, math.floor(maxy / 3) * 3 + 1, 3)
    lons = range(math.floor(minx / 3) * 3, math.floor(maxx / 3) * 3 + 1, 3)
    counts = pd.DataFrame(0.0, index=grid["h3_index"], columns=["total", *WORLDCOVER_CLASSES])
    for lat in lats:
        for lon in lons:
            tile = f"{'S' if lat < 0 else 'N'}{abs(lat):02d}{'W' if lon < 0 else 'E'}{abs(lon):03d}"
            clip = raw_dir("worldcover") / f"{region_id}_{tile}.tif"
            url = WORLDCOVER.format(tile=tile)
            if not clip.exists():
                with rasterio.Env(GDAL_HTTP_USERAGENT=USER_AGENT), rasterio.open(f"/vsicurl/{url}") as src:
                    tb = src.bounds
                    sub = (max(minx, tb.left), max(miny, tb.bottom), min(maxx, tb.right), min(maxy, tb.top))
                    if sub[0] >= sub[2] or sub[1] >= sub[3]:
                        continue
                    window = from_bounds(*sub, transform=src.transform).round_offsets().round_lengths()
                    data = src.read(1, window=window)
                    profile = src.profile | {
                        "width": data.shape[1],
                        "height": data.shape[0],
                        "transform": src.window_transform(window),
                        "compress": "deflate",
                    }
                with rasterio.open(clip, "w", **profile) as dst:
                    dst.write(data, 1)
                record(
                    "worldcover",
                    clip,
                    url=url,
                    license="CC BY 4.0",
                    version="v200 (2021)",
                    note=f"window clip for region {region_id}",
                )
            cells, vals, _ = _raster_to_cells(clip, bounds, res, reducer="classes")
            frame = pd.DataFrame({"cell": cells, "cls": vals})
            counts["total"] = counts["total"].add(frame.groupby("cell").size(), fill_value=0)
            for column, code in WORLDCOVER_CLASSES.items():
                hit = frame[frame["cls"] == code].groupby("cell").size()
                counts[column] = counts[column].add(hit, fill_value=0)
    shares = counts[list(WORLDCOVER_CLASSES)].div(counts["total"].clip(lower=1), axis=0)
    return shares.reindex(grid["h3_index"]).fillna(0.0)


# ------------------------------------------------------------------ wealth: Relative Wealth Index
def _rwi(grid: pd.DataFrame, bounds) -> pd.DataFrame:
    meta = load_sources()["rwi"]
    dest = raw_dir("rwi") / "rwi_idn.csv"
    if not dest.exists():
        package = httpx.get(meta["api_url"], headers={"User-Agent": USER_AGENT}, timeout=60).json()["result"]
        url = next(r["url"] for r in package["resources"] if "Quadkeys" in r["name"])
        print("  download RWI (93 countries, ~120 MB) and keep Indonesia")
        body = httpx.get(url, headers={"User-Agent": USER_AGENT}, timeout=600, follow_redirects=True).content
        df = pd.read_csv(io.BytesIO(body))
        df = df[(df["latitude"].between(-11.5, 6.5)) & (df["longitude"].between(94.5, 141.5))]
        df.to_csv(dest, index=False)
        record("rwi", dest, url=url, license=meta["license"], version=meta["version"], note="Indonesia bbox subset")
    rwi = pd.read_csv(dest)
    minx, miny, maxx, maxy = bounds
    rwi = rwi[rwi["longitude"].between(minx - 0.05, maxx + 0.05) & rwi["latitude"].between(miny - 0.05, maxy + 0.05)]
    if rwi.empty:
        return pd.DataFrame({"rwi": np.nan, "rwi_error": np.nan, "rwi_dist_km": np.nan}, index=grid["h3_index"])
    tree = cKDTree(np.column_stack([rwi["longitude"], rwi["latitude"]]))
    dist, idx = tree.query(np.column_stack([grid["lng"], grid["lat"]]))
    return pd.DataFrame(
        {
            "rwi": rwi["rwi"].to_numpy()[idx],
            "rwi_error": rwi["error"].to_numpy()[idx],
            "rwi_dist_km": dist * 111.0,
        },
        index=grid["h3_index"],
    )


# ------------------------------------------------------------------ digital: Ookla speeds
def _quadkey(lat: float, lon: float, zoom: int) -> str:
    sin = math.sin(math.radians(lat))
    x = int((lon + 180) / 360 * 2**zoom)
    y = int((0.5 - math.log((1 + sin) / (1 - sin)) / (4 * math.pi)) * 2**zoom)
    return "".join(str((((y >> i) & 1) << 1) | ((x >> i) & 1)) for i in range(zoom - 1, -1, -1))


def _ookla(region_id: str, grid: pd.DataFrame, bounds) -> pd.DataFrame:
    meta = load_sources()["ookla"]
    year, quarter, date = meta["version"].split("|")
    minx, miny, maxx, maxy = bounds
    out = pd.DataFrame(index=grid["h3_index"])
    con = duckdb.connect()
    con.execute("INSTALL httpfs; LOAD httpfs; SET s3_region='us-west-2';")
    # Quadkeys sort by tile, so a zoom-8 prefix range lets DuckDB skip row groups outside the region.
    prefixes = sorted({_quadkey(la, lo, 8) for la in (miny, maxy) for lo in (minx, maxx)})
    for kind in ("fixed", "mobile"):
        clip = raw_dir("ookla") / f"{region_id}_{kind}_{year}Q{quarter}.parquet"
        src = OOKLA.format(kind=kind, year=year, q=quarter, date=date)
        if not clip.exists():
            ranges = " OR ".join(f"(quadkey >= '{p}' AND quadkey < '{p}4')" for p in prefixes)
            con.execute(
                f"COPY (SELECT quadkey, avg_d_kbps, avg_u_kbps, avg_lat_ms, tests, devices "
                f"FROM read_parquet('{src}') WHERE {ranges}) TO '{clip.as_posix()}' (FORMAT parquet)"
            )
            record(
                "ookla",
                clip,
                url=src,
                license=meta["license"],
                version=f"{year}Q{quarter}",
                note=f"quadkey clip for region {region_id}",
            )
        tiles = pd.read_parquet(clip)
        if tiles.empty:
            continue
        centres = [_quadkey_centre(q) for q in tiles["quadkey"]]
        tree = cKDTree(np.array([(lo, la) for la, lo in centres]))
        dist, idx = tree.query(np.column_stack([grid["lng"], grid["lat"]]))
        near = dist * 111.0 <= 0.6  # inside or next to a measured zoom-16 tile (~0.6 km)
        out[f"{kind}_down_mbps"] = np.where(near, tiles["avg_d_kbps"].to_numpy()[idx] / 1000, np.nan)
        out[f"{kind}_tests"] = np.where(near, tiles["tests"].to_numpy()[idx], 0)
    return out


def _quadkey_centre(quadkey: str) -> tuple[float, float]:
    x = y = 0
    zoom = len(quadkey)
    for i, ch in enumerate(quadkey):
        bit = zoom - 1 - i
        x |= (int(ch) & 1) << bit
        y |= ((int(ch) >> 1) & 1) << bit
    n = 2**zoom
    lon = (x + 0.5) / n * 360 - 180
    lat = math.degrees(math.atan(math.sinh(math.pi * (1 - 2 * (y + 0.5) / n))))
    return lat, lon


def run(region: Region) -> None:
    grid, bounds = _grid(region)
    parts = {
        "trend (GHSL)": lambda: _ghsl(grid, bounds, region.h3_resolution),
        "land (WorldCover)": lambda: _worldcover(region.id, grid, bounds, region.h3_resolution),
        "wealth (RWI)": lambda: _rwi(grid, bounds),
        "digital (Ookla)": lambda: _ookla(region.id, grid, bounds),
    }
    frames = []
    for label, collect in parts.items():
        frame = collect()
        frames.append(frame)
        print(f"  {label}: {', '.join(frame.columns)}")
    context = pd.concat(frames, axis=1).reset_index().rename(columns={"index": "h3_index"})
    context.to_parquet(interim_dir(region.id) / "context_hex.parquet", index=False)
    built = context[context["ghs_pop_2025"] > 0]
    print(
        f"  population 2015→2025 (GHS): {built['ghs_pop_2015'].sum():,.0f} → {built['ghs_pop_2025'].sum():,.0f}; "
        f"cells with RWI {context['rwi'].notna().mean():.0%}, with fixed-speed data "
        f"{context.get('fixed_down_mbps', pd.Series(dtype=float)).notna().mean():.0%}"
    )
