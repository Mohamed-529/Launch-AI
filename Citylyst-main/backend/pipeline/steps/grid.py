"""S02: H3 cells covering the study area, flagged in_core, tagged with their desa/kelurahan and kecamatan.

The built-up mask from the region config needs building and population layers, so it is applied in
Phase 1 (steps buildings and population). Phase 0 keeps every cell.
"""

from __future__ import annotations

import geopandas as gpd
import h3
import pandas as pd

from pipeline.config import WGS84, Region, interim_dir


def run(region: Region) -> None:
    out = interim_dir(region.id)
    areas = gpd.read_parquet(out / "areas.parquet")
    desa = gpd.read_parquet(out / "desa.parquet")
    study = areas.loc[areas["area"] == "study"].geometry.iloc[0]
    core = areas.loc[areas["area"] == "core"].geometry.iloc[0]

    cells = sorted(h3.geo_to_cells(study.__geo_interface__, region.h3_resolution))
    latlng = [h3.cell_to_latlng(c) for c in cells]
    grid = gpd.GeoDataFrame(
        {"h3_index": cells, "lat": [p[0] for p in latlng], "lng": [p[1] for p in latlng]},
        geometry=gpd.points_from_xy([p[1] for p in latlng], [p[0] for p in latlng]),
        crs=WGS84,
    )
    grid["in_core"] = grid.within(core)
    admin_cols = ["adm4_pcode", "adm4_name", "adm3_pcode", "adm3_name", "adm2_pcode", "adm2_name"]
    joined = gpd.sjoin(grid, desa[admin_cols + ["geometry"]], predicate="within", how="left")
    joined = joined[~joined.index.duplicated(keep="first")]
    for col in admin_cols:
        grid[col] = joined[col]

    pd.DataFrame(grid.drop(columns="geometry")).to_parquet(out / "grid.parquet", index=False)
    print(
        f"  H3 res {region.h3_resolution}: {len(grid):,} cells in study area, "
        f"{int(grid['in_core'].sum()):,} in core, {int(grid['adm4_pcode'].isna().sum()):,} outside any desa (sea)"
    )
