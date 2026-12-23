"""S13: per-cell base layers and their catchment sums for every ring size the business types need.

Writes interim/<region>/features.parquet with one row per cell:
  base layers           pop_*, n_buildings, footprint_*, *_road_m, industrial_cell, anchor_*, sub_*, biz_*
  catchment sums        <layer>__k<k> for each ring k in use (k=3, about 1 km, is always added for anchors)
  disk completeness     complete__k<k>, False near the edge of the study area
"""

from __future__ import annotations

import h3
import numpy as np
import pandas as pd

from pipeline.config import Region, interim_dir, load_business_types, processed_dir
from pipeline.spatial import disk_matrix, ring_for_radius

ANCHOR_RING = 3  # ≈ 1 km, matches "campuses within 1 km" in the UI


def run(region: Region) -> None:
    out = interim_dir(region.id)
    res = region.h3_resolution
    grid = pd.read_parquet(out / "grid.parquet")
    base = grid[["h3_index", "lat", "lng", "in_core", "adm4_name", "adm3_name", "adm2_name"]].copy()
    for name in ("buildings_hex", "population_hex", "osm_context_hex"):
        base = base.merge(pd.read_parquet(out / f"{name}.parquet"), on="h3_index", how="left")
    base = base.drop(columns=["calibration_factor"], errors="ignore")

    mask = region.built_up_mask
    base["built_up"] = (base["n_buildings"].fillna(0) >= mask.get("min_buildings", 3)) | (
        base["pop_total"].fillna(0) >= mask.get("min_population", 20)
    )

    # Anchors: weighted for big types, counted for the rest.
    anchors = pd.read_parquet(out / "anchors.parquet")
    anchors["h3_index"] = [h3.latlng_to_cell(a, b, res) for a, b in zip(anchors["lat"], anchors["lon"], strict=True)]
    anchor_layer = anchors.pivot_table(index="h3_index", columns="type", values="weight", aggfunc="sum")
    base = base.merge(anchor_layer.add_prefix("anchor_").reset_index(), on="h3_index", how="left")
    anchor_counts = anchors.pivot_table(index="h3_index", columns="type", values="id", aggfunc="count")
    base = base.merge(anchor_counts.add_prefix("anchorn_").reset_index(), on="h3_index", how="left")

    # Businesses and substitutes from the de-duplicated audit output.
    poi = pd.read_parquet(processed_dir(region.id, "audit") / "poi_merged.parquet")
    poi["h3_index"] = [h3.latlng_to_cell(a, b, res) for a, b in zip(poi["lat"], poi["lon"], strict=True)]
    poi["layer"] = np.where(poi["cls"].str.startswith("sub:"), "sub_" + poi["cls"].str[4:], "biz_" + poi["cls"])
    poi_layer = poi.pivot_table(index="h3_index", columns="layer", values="cluster", aggfunc="count")
    base = base.merge(poi_layer.reset_index(), on="h3_index", how="left")
    biz_cols = [c for c in base.columns if c.startswith("biz_")]
    base["all_business_poi"] = base[biz_cols].sum(axis=1)

    numeric = [
        c
        for c in base.columns
        if c not in {"h3_index", "lat", "lng", "in_core", "built_up"} and pd.api.types.is_numeric_dtype(base[c])
    ]
    base[numeric] = base[numeric].fillna(0.0)

    rings = {
        ring_for_radius(bt["catchment_m"].get("initial"))
        for bt in load_business_types()
        if bt.get("in_hackathon_scope")
    } | {1, 2, ANCHOR_RING}
    cells = base["h3_index"].tolist()
    values = base[numeric].to_numpy(dtype=np.float64)
    blocks = [base]
    for k in sorted(rings):
        matrix, complete = disk_matrix(cells, k)
        sums = pd.DataFrame(matrix @ values, columns=[f"{c}__k{k}" for c in numeric])
        sums[f"complete__k{k}"] = complete
        blocks.append(sums)
    features = pd.concat(blocks, axis=1)
    features.to_parquet(out / "features.parquet", index=False)

    core_built = features["in_core"] & features["built_up"]
    print(
        f"  {len(features):,} cells, {int(features['built_up'].sum()):,} built-up, {int(core_built.sum()):,} "
        f"built-up in core; rings {sorted(rings)}; {len(numeric)} base layers"
    )
