"""S01: metropolitan district, zone and ward boundaries, plus the core and study areas.

Source: Census of India / municipal administrative boundaries, matched by Census of India code (`IN` + code),
so downstream joins with municipal ward directories use the same keys.
"""

from __future__ import annotations

import geopandas as gpd
import pandas as pd
import pyogrio

from pipeline.config import METRIC_CRS, WGS84, Region, interim_dir, load_sources, raw_dir
from pipeline.provenance import download


def _gdb_path() -> str:
    meta = load_sources()["admin_boundaries"]
    dest = raw_dir("admin_boundaries") / "ind_admin_boundaries.gdb.zip"
    download(meta["download_url"], dest, source_id="admin_boundaries", license=meta["license"], version=meta["version"])
    return f"/vsizip/{dest.as_posix()}/ind_admin_boundaries.gdb"


def _pcode(census_code: str) -> str:
    return f"IN{census_code}"


def run(region: Region) -> None:
    out = interim_dir(region.id)
    gdb = _gdb_path()

    core_codes = [_pcode(c.census_code) for c in region.core]
    neighbour_codes = [_pcode(c.census_code) for c in region.buffer_neighbours]
    codes = core_codes + neighbour_codes
    quoted = ", ".join(f"'{c}'" for c in codes)
    admin = pyogrio.read_dataframe(gdb, layer="ind_admin2", where=f"adm2_pcode IN ({quoted})").to_crs(WGS84)
    missing = sorted(set(codes) - set(admin["adm2_pcode"]))
    if missing:
        raise SystemExit(
            f"Census of India codes not found in Census Admin: {missing}. Fix census_code in the region config."
        )
    admin["role"] = admin["adm2_pcode"].map(lambda c: "core" if c in core_codes else "neighbour")
    admin = admin.rename(columns={"adm2_name": "name", "adm2_pcode": "pcode"})[["pcode", "name", "role", "geometry"]]

    core_metric = admin[admin["role"] == "core"].to_crs(METRIC_CRS).union_all()
    study_metric = core_metric.buffer(region.buffer_km * 1000)
    areas = gpd.GeoDataFrame({"area": ["core", "study"]}, geometry=[core_metric, study_metric], crs=METRIC_CRS)
    areas["area_km2"] = areas.geometry.area / 1e6
    areas = areas.to_crs(WGS84)
    study = areas.loc[areas["area"] == "study"].geometry.iloc[0]
    bbox = tuple(areas.loc[areas["area"] == "study"].total_bounds)

    def clip_level(layer: str, level: int) -> gpd.GeoDataFrame:
        gdf = pyogrio.read_dataframe(gdb, layer=layer, bbox=bbox).to_crs(WGS84)
        gdf = gdf[gdf.intersects(study)]
        keep = [f"adm{lvl}_{kind}" for lvl in range(level, 1, -1) for kind in ("pcode", "name")]
        return gdf[keep + ["geometry"]].reset_index(drop=True)

    zone = clip_level("ind_admin3", 3)
    ward = clip_level("ind_admin4", 4)

    admin.to_parquet(out / "admin.parquet")
    areas.to_parquet(out / "areas.parquet")
    zone.to_parquet(out / "zone.parquet")
    ward.to_parquet(out / "ward.parquet")

    print(pd.DataFrame(areas.drop(columns="geometry")).to_string(index=False, float_format=lambda v: f"{v:,.1f}"))
    print(f"  admin units: {', '.join(admin['name'] + ' (' + admin['role'] + ')')}")
    print(f"  zone touching study area: {len(zone)}, ward: {len(ward)}")
