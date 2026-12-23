"""S04: population per H3 cell and per segment, from Meta's High Resolution Settlement Layer (HRSL).

HRSL is a 30 m population grid already allocated to detected buildings (dasymetric), with layers for
youth 15–24, elderly 60+, children under five, women and men. It is read window-by-window from the
public cloud-optimised GeoTIFFs, so nothing country-sized is downloaded; each clip is cached under
data/raw/hrsl/ and logged in the raw-data manifest.

Totals are rescaled per regency/city to the Census of India 2020 figures in OCHA Census Pop. When a Census of India WebAPI key is
available (Phase 1+), zone totals for the current year replace this calibration.
"""

from __future__ import annotations

import geopandas as gpd
import h3
import numpy as np
import pandas as pd
import rasterio
from rasterio.windows import from_bounds

from pipeline.config import Region, interim_dir, load_sources, raw_dir
from pipeline.provenance import USER_AGENT, download, record

SEGMENTS = {
    "pop_total": "hrsl_general",
    "pop_youth_15_24": "hrsl_youth_15_24",
    "pop_elderly_60": "hrsl_elderly_60_plus",
    "pop_under5": "hrsl_children_under_five",
    "pop_women": "hrsl_women",
    "pop_men": "hrsl_men",
}


HRSL_URL = "https://dataforgood-fb-data.s3.amazonaws.com/hrsl-cogs/{layer}/{layer}-latest.vrt"


def _read_window(
    layer: str, bounds: tuple[float, float, float, float], region_id: str
) -> tuple[np.ndarray, rasterio.Affine]:
    """Clip one HRSL layer to the study bounds, caching the clip under data/raw/hrsl/ with provenance."""
    cached = raw_dir("hrsl") / f"{region_id}_{layer}.tif"
    if not cached.exists():
        url = HRSL_URL.format(layer=layer)
        env = {"GDAL_HTTP_USERAGENT": USER_AGENT, "GDAL_DISABLE_READDIR_ON_OPEN": "EMPTY_DIR", "VSI_CACHE": "TRUE"}
        with rasterio.Env(**env), rasterio.open(f"/vsicurl/{url}") as src:
            window = from_bounds(*bounds, transform=src.transform).round_offsets().round_lengths()
            clip = src.read(1, window=window)
            profile = src.profile | {
                "driver": "GTiff",
                "width": clip.shape[1],
                "height": clip.shape[0],
                "transform": src.window_transform(window),
                "compress": "deflate",
                "tiled": True,
            }
        with rasterio.open(cached, "w", **profile) as dst:
            dst.write(clip, 1)
        meta = load_sources()["hrsl"]
        record(
            "hrsl",
            cached,
            url=url,
            license=meta["license"],
            version=meta["version"],
            note=f"window clip for region {region_id}",
        )
    with rasterio.open(cached) as src:
        data = src.read(1, masked=True).filled(0).astype("float64")
        transform = src.transform
    data[~np.isfinite(data)] = 0
    data[data < 0] = 0
    return data, transform


def _cell_sums(data: np.ndarray, transform: rasterio.Affine, res: int) -> pd.Series:
    rows, cols = np.nonzero(data)
    xs, ys = rasterio.transform.xy(transform, rows, cols)
    cells = [h3.latlng_to_cell(y, x, res) for x, y in zip(xs, ys, strict=True)]
    return pd.Series(data[rows, cols]).groupby(pd.Series(cells)).sum()


def _bps_2020_adm2() -> pd.DataFrame:
    meta = load_sources()["census_india"]
    path = download(
        meta["download_url"],
        raw_dir("census_india") / "idn_admpop_adm2_2020_v3.csv",
        source_id="census_india",
        license=meta["license"],
        version=meta["version"],
    )
    df = pd.read_csv(path)
    total_col = next(c for c in df.columns if c.upper() in {"T_TL", "POP_TOTAL", "TOTAL"})
    return df.rename(columns={c: c.upper() for c in df.columns})[["ADM2_PCODE", total_col.upper()]].rename(
        columns={"ADM2_PCODE": "adm2_pcode", total_col.upper(): "bps_2020"}
    )


def run(region: Region) -> None:
    out = interim_dir(region.id)
    grid = pd.read_parquet(out / "grid.parquet")
    areas = gpd.read_parquet(out / "areas.parquet")
    bounds = tuple(areas.loc[areas["area"] == "study"].total_bounds)

    pop = grid[["h3_index", "adm2_pcode", "in_core"]].copy()
    for column, layer in SEGMENTS.items():
        data, transform = _read_window(layer, bounds, region.id)
        sums = _cell_sums(data, transform, region.h3_resolution)
        pop[column] = pop["h3_index"].map(sums).fillna(0.0)
        print(f"  {layer}: {data.shape[1]}×{data.shape[0]} px, {pop[column].sum():,.0f} people in study grid")

    # Calibrate to the Census of India total. Only the core regency/city lies entirely inside the grid, so its factor
    # (Census of India total / HRSL total) is applied to the whole study area, buffer included.
    census = _bps_2020_adm2()
    core_codes = [f"ID{c.census_code}" for c in region.core]
    target = float(census.loc[census["adm2_pcode"].isin(core_codes), "bps_2020"].sum())
    year = 2020
    if region.population.get("total"):
        # A newer official total beats the 2020 projection (Hyderabad's was 7 % under its own census).
        target, year = float(region.population["total"]), int(region.population["year"])
    core_mask = pop["adm2_pcode"].isin(core_codes)
    hrsl_core = float(pop.loc[core_mask, "pop_total"].sum())
    factor = target / hrsl_core if target > 0 and hrsl_core > 0 else 1.0
    for column in SEGMENTS:
        pop[column] = pop[column] * factor
    pop["calibration_factor"] = factor

    pop.drop(columns=["adm2_pcode", "in_core"]).to_parquet(out / "population_hex.parquet", index=False)
    print(f"  HRSL core total {hrsl_core:,.0f} → Census of India {year} {target:,.0f} (factor {factor:.3f})")
