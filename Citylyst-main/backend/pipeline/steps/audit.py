"""Phase 0 audit: cross-source de-duplication and the coverage table per business type.

Outputs under data/processed/<region>/audit/:
  coverage.csv / coverage.json   one row per business type, with a provisional readiness status
  coverage_contract.json         the same counts in the frontend `DataCoverageRow` shape
  substitutes.csv                chain and substitute classes (minimarket chains, hotels, ...)
  kecamatan.csv                  mapped business POIs per kecamatan (spatial unevenness of mapping)
  samples.csv                    random POIs per type and source, for manual precision checks
  poi_merged.parquet             de-duplicated POIs with cluster ids and contributing sources
"""

from __future__ import annotations

import json

import geopandas as gpd
import h3
import numpy as np
import pandas as pd
from pyproj import Transformer

from pipeline.config import METRIC_CRS, WGS84, Region, interim_dir, load_business_types, processed_dir
from pipeline.matching import dedupe

MATCH_RADIUS_M = 60.0
SAME_NAME_RADIUS_M = 300.0  # one shop pinned twice under the same distinctive name
# Provisional readiness thresholds on de-duplicated POIs inside the core area. With ~3,500 core cells,
# fewer than 40 examples is too few to learn Expected(h, b) or to run a 20 % holdout.
READY_MIN, LIMITED_MIN = 100, 40
SOURCES = ("overture", "osm", "fsq")


def _write_json(path, payload) -> None:
    path.write_text(json.dumps(payload, indent=2, ensure_ascii=False), encoding="utf-8")


def chapman(n1: int, n2: int, m: int) -> float:
    """Chapman's capture-recapture estimate of the true count from two overlapping lists."""
    return (n1 + 1) * (n2 + 1) / (m + 1) - 1


def run(region: Region) -> None:
    out = interim_dir(region.id)
    audit_dir = processed_dir(region.id, "audit")
    poi = pd.read_parquet(out / "poi_classified.parquet")
    areas = gpd.read_parquet(out / "areas.parquet")
    kec = gpd.read_parquet(out / "kecamatan.parquet")
    core = areas.loc[areas["area"] == "core"].geometry.iloc[0]

    poi["class"] = poi["business_id"].fillna("sub:" + poi["substitute"].fillna(""))
    poi = poi[(poi["class"] != "sub:")].copy()
    pts = gpd.GeoSeries(gpd.points_from_xy(poi["lon"], poi["lat"]), index=poi.index, crs=WGS84)
    poi["in_core"] = pts.within(core)
    x, y = Transformer.from_crs(WGS84, METRIC_CRS, always_xy=True).transform(poi["lon"].values, poi["lat"].values)
    poi["x"], poi["y"] = x, y

    clusters = []
    for cls, group in poi.groupby("class", sort=False):
        ids = dedupe(
            group["name"].tolist(),
            group["x"].to_numpy(),
            group["y"].to_numpy(),
            radius_m=MATCH_RADIUS_M,
            same_name_m=SAME_NAME_RADIUS_M,
        )
        clusters.append(pd.Series([f"{cls}:{i}" for i in ids], index=group.index))
    poi["cluster"] = pd.concat(clusters)

    merged = (
        poi.groupby("cluster")
        .agg(
            cls=("class", "first"),
            name=("name", "first"),
            lat=("lat", "mean"),
            lon=("lon", "mean"),
            in_core=("in_core", "max"),
            sources=("source", lambda s: ",".join(sorted(set(s)))),
            is_chain=("is_chain", "max"),
            name_only=("basis", lambda b: bool(b.isin(["name", "name_over_category"]).all())),
            confidence=("confidence", "max"),
        )
        .reset_index()
    )
    merged["n_sources"] = merged["sources"].str.count(",") + 1
    merged.to_parquet(audit_dir / "poi_merged.parquet", index=False)

    grid = pd.read_parquet(out / "grid.parquet")
    core_cells = int(grid["in_core"].sum())

    rows = []
    for bt in load_business_types():
        bid = bt["id"]
        raw = poi[poi["class"] == bid]
        mg = merged[merged["cls"] == bid]
        core_mg = mg[mg["in_core"]]
        counts = {s: int((raw["source"] == s).sum()) for s in SOURCES}
        # Overlap between Overture and OSM inside the core, for the capture-recapture estimate.
        core_raw = raw[raw["in_core"]]
        per_cluster = core_raw.groupby("cluster")["source"].agg(set)
        n_ov = sum(1 for s in per_cluster if "overture" in s)
        n_osm = sum(1 for s in per_cluster if "osm" in s)
        m = sum(1 for s in per_cluster if {"overture", "osm"} <= s)
        est = chapman(n_ov, n_osm, m) if m >= 7 else np.nan
        cells = core_mg.apply(lambda r: h3.latlng_to_cell(r["lat"], r["lon"], region.h3_resolution), axis=1)
        n_core = len(core_mg)
        status = "ready" if n_core >= READY_MIN else "limited" if n_core >= LIMITED_MIN else "insufficient"
        rows.append(
            {
                "business_id": bid,
                "name": bt["name"],
                "in_hackathon_scope": bt.get("in_hackathon_scope", False),
                "demand_scale": bt.get("demand_scale"),
                **counts,
                "merged": len(mg),
                "merged_core": n_core,
                "core_cells_with_poi": int(cells.nunique()) if n_core else 0,
                "core_cell_share_pct": round(100 * cells.nunique() / core_cells, 1) if n_core else 0.0,
                "multi_source_pct": round(100 * (core_mg["n_sources"] > 1).mean(), 1) if n_core else 0.0,
                "name_only_pct": round(100 * core_mg["name_only"].mean(), 1) if n_core else 0.0,
                "chain_pct": round(100 * core_mg["is_chain"].mean(), 1) if n_core else 0.0,
                "overlap_overture_osm": m,
                "chapman_estimate_core": None if np.isnan(est) else round(est),
                "est_completeness_pct": None if np.isnan(est) else round(100 * n_core / max(est, n_core), 1),
                "status": status,
            }
        )
    coverage = pd.DataFrame(rows)
    coverage.to_csv(audit_dir / "coverage.csv", index=False)
    _write_json(audit_dir / "coverage.json", rows)
    contract = [
        {
            "category": r["name"],
            "overture": r["overture"],
            "foursquare": r["fsq"],
            "osm": r["osm"],
            "merged": r["merged"],
        }
        for r in rows
    ]
    _write_json(audit_dir / "coverage_contract.json", contract)

    subs = merged[merged["cls"].str.startswith("sub:")]
    sub_table = subs.groupby("cls").agg(merged=("cluster", "size"), core=("in_core", "sum")).reset_index()
    sub_table.to_csv(audit_dir / "substitutes.csv", index=False)

    biz = merged[~merged["cls"].str.startswith("sub:")]
    biz_pts = gpd.GeoDataFrame(biz, geometry=gpd.points_from_xy(biz["lon"], biz["lat"]), crs=WGS84)
    kec_metric_area = kec.to_crs(METRIC_CRS).area / 1e6
    joined = gpd.sjoin(biz_pts, kec[["adm3_name", "adm2_name", "geometry"]], predicate="within", how="inner")
    per_kec = joined.groupby(["adm2_name", "adm3_name"]).size().rename("business_poi").reset_index()
    per_kec = per_kec.merge(
        kec.assign(area_km2=kec_metric_area)[["adm3_name", "adm2_name", "area_km2"]], on=["adm2_name", "adm3_name"]
    )
    per_kec["poi_per_km2"] = (per_kec["business_poi"] / per_kec["area_km2"]).round(1)
    per_kec.sort_values("poi_per_km2", ascending=False).to_csv(audit_dir / "kecamatan.csv", index=False)

    samples = (
        poi[poi["business_id"].notna()]
        .sample(frac=1.0, random_state=7)
        .groupby(["business_id", "source"])
        .head(15)
        .sort_values(["business_id", "source"])
    )
    samples[["business_id", "source", "name", "raw_category", "basis", "lat", "lon"]].to_csv(
        audit_dir / "samples.csv", index=False
    )

    show = coverage[
        [
            "business_id",
            "overture",
            "osm",
            "fsq",
            "merged_core",
            "multi_source_pct",
            "name_only_pct",
            "chapman_estimate_core",
            "est_completeness_pct",
            "status",
        ]
    ]
    print(show.to_string(index=False))
    subs_summary = {r.cls: (int(r.merged), int(r.core)) for r in sub_table.itertuples(index=False)}
    print(f"\n  substitutes (merged / core): {subs_summary}")
    print(f"  wrote {audit_dir}")
