"""S18: write the artefacts the API serves, under data/processed/<region>/api/.

city.json            CityProfile
scores.parquet       one row per (business, core built-up cell): scores, confidence, peers, factor labels
cells.parquet        per-cell demand context for the agent's get_demand tool
poi.parquet          de-duplicated businesses and substitutes with their cell
anchors.parquet      every demand anchor the features counted; `on_map` marks the ones the map shows
methodology.json     measured holdout, coverage per source, data sources
manifest.json        build time, source versions and licences
"""

from __future__ import annotations

import json
from datetime import UTC, datetime

import h3
import numpy as np
import pandas as pd

from pipeline.config import RAW_DIR, Region, interim_dir, load_business_types, load_sources, processed_dir
from pipeline.spatial import disk_matrix, ring_for_radius
from pipeline.steps.features import ANCHOR_RING

FACTOR_LABELS = {
    "log_pop": ("Residents within {r} m", lambda v: f"{v['pop']:,.0f} residents"),
    "youth_share": ("Residents aged 15–24", lambda v: f"{v['youth_pct']:.0f}% of residents"),
    "elderly_share": ("Residents aged 60+", lambda v: f"{v['elderly_pct']:.0f}% of residents"),
    "under5_share": ("Children under five", lambda v: f"{v['under5_pct']:.0f}% of residents"),
    "men_share": ("Male residents", lambda v: f"{v['men_pct']:.0f}% of residents"),
    "log_buildings": ("Buildings within {r} m", lambda v: f"{v['buildings']:,.0f} buildings"),
    "log_mean_footprint": ("Average building size (wealth proxy)", lambda v: f"{v['footprint']:.0f} m² average"),
    "log_arterial_road": ("Main roads within {r} m", lambda v: f"{v['arterial_km']:.1f} km of main road"),
    "log_local_road": ("Local streets within {r} m", lambda v: f"{v['local_km']:.1f} km of streets"),
    "industrial_share": ("Industrial land nearby", lambda v: f"{v['industrial_cells']:.0f} industrial cells"),
    "log_other_business": ("Other businesses within {r} m", lambda v: f"{v['other_biz']:,.0f} mapped businesses"),
}
ANCHOR_LABELS = {
    "campus": ("Campuses within 1 km", "campus", "campuses"),
    "school": ("Schools within 1 km", "school", "schools"),
    "hospital": ("Hospitals within 1 km", "hospital", "hospitals"),
    "clinic": ("Clinics within 1 km", "clinic", "clinics"),
    "market": ("Markets within 1 km", "market", "markets"),
    "mall": ("Malls within 1 km", "mall", "malls"),
    "office": ("Offices within 1 km", "office", "offices"),
    "station": ("Stations and terminals within 1 km", "station", "stations"),
    "hotel": ("Hotels within 1 km", "hotel", "hotels"),
    "health_centre": ("Primary health centre within 1 km", "health_centre", "health_centre"),
}
# Internal model column → agent-facing name (order = column order in scores.parquet).
SCORE_COLUMNS = {
    "business_id": "business_id",
    "h3_index": "h3_index",
    "feasibility": "feasibility",
    "percentile": "feasibility_percentile",
    "eligible": "eligible",
    "expected": "expected_count",
    "existing": "existing_count",
    "gap": "gap",
    "confidence": "confidence_level",
    "confidence_reason": "confidence_reason",
    "peers": "peer_cells",
    "peer_avg_existing": "peer_avg_existing",
    "peer_q25": "peer_existing_q25",
    "peer_median": "peer_existing_median",
    "peer_q75": "peer_existing_q75",
    "peers_with_more": "peers_with_more_supply",
    "catchment_population": "catchment_residents",
    "mapping_density": "mapped_businesses_per_1k_residents",
    "top_factors": "top_factors",
    "feasibility_score": "model_score",
    "expected_glm": "model_expected_glm",
    "expected_knn": "model_expected_knn",
}
CELL_COLUMNS = {
    "lat": "lat",
    "lng": "lon",
    "adm4_name": "ward",
    "adm3_name": "zone",
    "pop_total__k1": "residents_500m",
    "pop_total__k2": "residents_800m",
    "pop_youth_15_24__k1": "youth_15_24_500m",
    "pop_elderly_60__k2": "elderly_60_plus_800m",
    "pop_under5__k1": "children_0_4_500m",
    "pop_women__k1": "women_500m",
    "pop_men__k1": "men_500m",
    "n_buildings__k1": "buildings_500m",
    "arterial_road_m__k1": "main_road_m_500m",
    "local_road_m__k1": "local_street_m_500m",
    "industrial_cell__k3": "industrial_cells_1km",
    "all_business_poi__k2": "mapped_businesses_800m",
    "anchorn_campus__k3": "campuses_1km",
    "anchorn_school__k3": "schools_1km",
    "anchorn_hospital__k3": "hospitals_1km",
    "anchorn_clinic__k3": "clinics_1km",
    "anchorn_health_centre__k3": "health_centres_1km",
    "anchorn_market__k3": "markets_1km",
    "anchorn_mall__k3": "malls_1km",
    "anchorn_office__k3": "offices_1km",
    "anchorn_station__k3": "stations_1km",
    "anchorn_hotel__k3": "hotels_1km",
    "anchorn_attraction__k3": "attractions_1km",
}
# Readiness: a region is "ready" for recommendations only when the model beats population density in the
# spatial block cross-validation (the strict test, not the random holdout), most business types have enough
# mapped businesses, and most cells are not low-confidence. Otherwise the API and the agent flag it as
# "limited_data" (Hyderabad).
READINESS_RULES = {"min_lift_vs_population": 1.05, "min_ready_type_share": 0.75, "max_low_confidence_share": 0.40}
RECOMMENDATION_SOURCES = ["overture_places", "osm", "hrsl", "census_india", "overture_buildings", "admin_boundaries"]


def _vintage(source_id: str) -> str:
    manifest = json.loads((RAW_DIR / "manifest.json").read_text(encoding="utf-8"))
    dates = [v["retrieved_at"][:7] for v in manifest.values() if v["source_id"] == source_id]
    meta = load_sources()[source_id]
    version = str(meta.get("version", ""))
    if source_id.startswith("overture"):
        return version[:7]
    if source_id == "hrsl":
        return "2020"
    if source_id in {"census_india", "admin_boundaries"}:
        return version[:4]
    return max(dates) if dates else version


def _citations() -> list[dict]:
    sources = load_sources()
    return [
        {"source": sources[s]["name"], "license": sources[s]["license"], "as_of": _vintage(s), "url": sources[s]["url"]}
        for s in RECOMMENDATION_SOURCES
    ]


# Mapped businesses per 1,000 residents within ~800 m. Absolute thresholds shared by every region (the
# Chennai pilot's 20th and 50th percentiles), so "high confidence" means the same in a dense city and in
# a rural regency. Per-city percentiles had rated 31 % of Hyderabad "high" although its median density is 0.
DENSITY_LOW = 1.2
DENSITY_HIGH = 4.3

# A busy, well-mapped street says nothing about how many barbershops the map misses, so confidence also needs
# evidence per business type: the capture–recapture completeness from the audit (Overture vs OSM). "High"
# asks for a measured completeness of at least half; an unmeasurable type can be "medium" at best.
COMPLETENESS_HIGH_PCT = 50.0
LEVELS = ("low", "medium", "high")


def peer_spread(s: pd.DataFrame) -> pd.DataFrame:
    """Spread of the comparable areas behind Expected, for one business type.

    Expected is the mean of the 12 peers' existing counts; these are the quartiles of the same 12 numbers and
    how many peers have more of the business than the cell itself. They give the Gap an empirical, model-free
    uncertainty (no distributional assumption) that the API turns into risk-aware ranking. Peers are scored
    core cells of the same type, so every peer's count is in `s`. Rows without peers get NaN.
    """
    lookup = s.set_index("h3_index")["existing"].to_dict()
    peers = list(s["peers"])
    width = max((len(p) for p in peers), default=0)
    values = np.full((len(s), max(width, 1)), np.nan)
    for r, cells in enumerate(peers):
        values[r, : len(cells)] = [lookup.get(c, np.nan) for c in cells]
    has_peers = ~np.isnan(values).all(axis=1)
    quartiles = np.full((len(s), 3), np.nan)
    if has_peers.any():
        quartiles[has_peers] = np.nanquantile(values[has_peers], [0.25, 0.5, 0.75], axis=1).T
    here = s["existing"].to_numpy(dtype=float)[:, None]
    with np.errstate(invalid="ignore"):
        more = np.where(has_peers, (values > here).sum(axis=1), np.nan)
    return pd.DataFrame(
        {
            "peer_q25": quartiles[:, 0],
            "peer_median": quartiles[:, 1],
            "peer_q75": quartiles[:, 2],
            "peers_with_more": more,
        },
        index=s.index,
    )


def type_confidence(coverage: dict | None, short_name: str, official: dict | None = None) -> tuple[str, str]:
    """How far one business type's counts can be trusted in this region, from its audit coverage row, or from a
    public register's count when the region config has one."""
    kind = short_name.lower()
    n = int((coverage or {}).get("merged_core") or 0)
    if (coverage or {}).get("status") != "ready":
        return "low", f"Only {n} {kind} businesses are mapped in the whole region, too few to trust a gap."
    if official and official.get("count"):
        total, year = int(official["count"]), official["year"]
        share = min(100.0, 100 * n / total)
        level = "high" if share >= 80 else "medium"
        return level, (
            f"{n:,} of the {total:,} {kind} businesses in the official {year} register are mapped ({share:.0f}%). "
            "Count rivals on foot."
        )
    pct = coverage.get("est_completeness_pct")
    if pct is None:
        return "medium", (
            f"{n:,} {kind} businesses are mapped in the whole region, and how many are missing cannot be measured. "
            "Count rivals on foot."
        )
    if pct < COMPLETENESS_HIGH_PCT:
        return "medium", (
            f"Only about {pct:.0f}% of {kind} businesses here are estimated to be mapped. Count rivals on foot."
        )
    return "high", (
        f"About {pct:.0f}% of {kind} businesses here are estimated to be mapped, and this area is well mapped."
    )


def _confidence(row: pd.Series, pattern: str, short_name: str, by_type: tuple[str, str]) -> tuple[str, str]:
    """The weaker of two answers: is this area well mapped, and is this business type well mapped?"""
    if pattern == "clustered" and row["existing"] < 1:
        return "low", f"No {short_name.lower()} nearby yet — clustered businesses usually need a proven scene."
    by_area = _area_confidence(row["mapping_density"])
    return by_area if LEVELS.index(by_area[0]) < LEVELS.index(by_type[0]) else by_type


def _area_confidence(d: float) -> tuple[str, str]:
    if d < DENSITY_LOW:
        return "low", "Few businesses of any kind are mapped here — small shops are likely under-mapped."
    if d < DENSITY_HIGH:
        return "medium", "Business mapping here is moderate; some small shops may be missing."
    return "high", "Business mapping here is dense compared with the reference city."


def _context_columns(out, f: pd.DataFrame) -> pd.DataFrame:
    """External-factor layers per cell (interim/context_hex.parquet) in agent-facing form: growth ratios and
    land shares over ~800 m (ring 2), wealth and internet speed at the cell. RWI and Ookla are non-commercial
    licences (see sources.yaml); they are exposed for research and Phase 2 modelling."""
    path = out / "context_hex.parquet"
    if not path.exists():
        return pd.DataFrame(index=f.index)
    ctx = pd.read_parquet(path).set_index("h3_index").reindex(f.index)
    disk, _ = disk_matrix(list(f.index), 2)
    n = np.asarray(disk.sum(axis=1)).ravel()

    def ring_sum(column: str) -> np.ndarray:
        return disk @ ctx[column].fillna(0).to_numpy()

    return pd.DataFrame(
        {
            "population_growth_2015_2025_800m": ((ring_sum("ghs_pop_2025") + 1) / (ring_sum("ghs_pop_2015") + 1)).round(
                3
            ),
            "built_up_growth_2015_2025_800m": (
                (ring_sum("ghs_built_m2_2025") + 1) / (ring_sum("ghs_built_m2_2015") + 1)
            ).round(3),
            "cropland_share_800m": (ring_sum("cropland_share") / n).round(3),
            "tree_share_800m": (ring_sum("tree_share") / n).round(3),
            "water_share_800m": (ring_sum("water_share") / n).round(3),
            "relative_wealth_index": ctx["rwi"].round(3).to_numpy(),
            "fixed_download_mbps": ctx["fixed_down_mbps"].round(1).to_numpy(),
            "mobile_download_mbps": ctx["mobile_down_mbps"].round(1).to_numpy(),
        },
        index=f.index,
    )


def _readiness(
    region: Region, holdout: dict, coverage: list[dict], scores: pd.DataFrame, spatial_cv: dict | None = None
) -> dict:
    scoped = [r for r in coverage if r["in_hackathon_scope"]]
    # Display names: the reasons are shown to people as they are (the limited-data banner).
    ready_types = [r.get("name") or r["business_id"] for r in scoped if r["status"] == "ready"]
    metrics = {
        "lift_vs_population": holdout["headline"]["lift_vs_population"],
        "spatial_cv_lift_vs_population": spatial_cv["headline"]["lift_vs_population"] if spatial_cv else None,
        "ready_type_share": round(len(ready_types) / max(len(scoped), 1), 2),
        "low_confidence_share": round(float((scores["confidence_level"] == "low").mean()), 2),
    }
    reasons = []
    lift = metrics["spatial_cv_lift_vs_population"] or metrics["lift_vs_population"]
    if lift < READINESS_RULES["min_lift_vs_population"]:
        reasons.append(f"The model does not clearly beat population density alone (lift {lift:.2f}).")
    if metrics["ready_type_share"] < READINESS_RULES["min_ready_type_share"]:
        reasons.append(
            f"Only {len(ready_types)} of {len(scoped)} business types have enough mapped businesses "
            f"({', '.join(ready_types) or 'none'})."
        )
    if metrics["low_confidence_share"] > READINESS_RULES["max_low_confidence_share"]:
        reasons.append(f"{metrics['low_confidence_share']:.0%} of cell scores are low-confidence.")
    status = "ready" if not reasons else "limited_data"
    override = region.readiness_override
    if override in {"ready", "limited_data"} and override != status:
        reasons.append(f"Status set to {override} in the region config.")
        status = override
    return {"status": status, "reasons": reasons, "metrics": metrics, "rules": READINESS_RULES}


def _data_limitations(f: pd.DataFrame, universe, poi_sources: pd.Series) -> list[dict]:
    """Known limits the agent must state when they apply; measured here, not hard-coded per city."""
    items = []
    core_pop = f.loc[universe, "pop_total"]
    at_cap = int((core_pop >= core_pop.max() * 0.995).sum())
    if at_cap >= 5:
        items.append(
            {
                "id": "population_plateau",
                "text": f"Population in the densest blocks is capped by the source grid: {at_cap} cells share the "
                f"maximum of {core_pop.max():,.0f} residents per cell (Meta HRSL spreads totals evenly over "
                "building pixels). Zone-level Census of India calibration is pending.",
            }
        )
    empty = int((f.loc[universe, "pop_total__k1"] < 0.5).sum())
    if empty:
        items.append(
            {
                "id": "zero_population_cells",
                "text": f"{empty} scored cells have no residents mapped within 500 m (industrial estates, ports, "
                "airports); their customers are workers or passing traffic, so break-even is not expressed as a "
                "share of residents there.",
            }
        )
    if not poi_sources.str.contains("fsq").any():
        items.append(
            {
                "id": "foursquare_missing",
                "text": "Existing businesses come from Overture and OpenStreetMap only; Foursquare is not loaded yet, "
                "so small and informal shops are under-counted.",
            }
        )
    items.append(
        {
            "id": "classification_noise",
            "text": "Open maps file some places under the wrong trade. Machine sellers, distributors and bare "
            "street names are removed and weak labels are rechecked by name, but some errors remain.",
        }
    )
    items.append(
        {
            "id": "gap_not_validated",
            "text": "Feasibility is validated by a random holdout and a spatial block cross-validation; the Gap "
            "(expected minus existing) is not.",
        }
    )
    items.append(
        {
            "id": "non_commercial_layers",
            "text": "Relative Wealth Index (CC BY-NC 4.0) and Ookla speeds (CC BY-NC-SA 4.0) are research-only layers.",
        }
    )
    return items


def run(region: Region) -> None:
    out = interim_dir(region.id)
    api = processed_dir(region.id, "api")
    f = pd.read_parquet(out / "features.parquet").set_index("h3_index")
    scores = pd.read_parquet(out / "scores.parquet")
    meta = json.loads((out / "model_meta.json").read_text(encoding="utf-8"))["by_business"]
    universe = f.index[f["in_core"] & f["built_up"]]
    cv_path = out / "spatial_cv.json"
    spatial_cv = json.loads(cv_path.read_text(encoding="utf-8")) if cv_path.exists() else None

    coverage = json.loads((processed_dir(region.id, "audit") / "coverage.json").read_text(encoding="utf-8"))
    coverage_by_type = {r["business_id"]: r for r in coverage}

    # Mapping density: mapped businesses per 1,000 residents within ~800 m (absolute, see DENSITY_*).
    density = f.loc[universe, "all_business_poi__k2"] / (f.loc[universe, "pop_total__k2"].clip(lower=50) / 1000)

    rows = []
    for bt in load_business_types():
        if not bt.get("in_hackathon_scope"):
            continue
        bid = bt["id"]
        k = ring_for_radius(bt["catchment_m"].get("initial"))
        radius = bt["catchment_m"]["initial"]
        s = scores[scores["business_id"] == bid].copy()
        s = s.join(peer_spread(s))
        s["mapping_density"] = s["h3_index"].map(density)
        by_type = type_confidence(coverage_by_type.get(bid), bt["short_name"], region.official_counts.get(bid))
        conf = s.apply(lambda r, b=bt, t=by_type: _confidence(r, b["pattern"]["initial"], b["short_name"], t), axis=1)
        s["confidence"] = [c[0] for c in conf]
        s["confidence_reason"] = [c[1] for c in conf]

        ff = f.loc[s["h3_index"]]
        pop = ff[f"pop_total__k{k}"].clip(lower=1)
        values = pd.DataFrame(
            {
                "pop": ff[f"pop_total__k{k}"],
                "youth_pct": 100 * ff[f"pop_youth_15_24__k{k}"] / pop,
                "elderly_pct": 100 * ff[f"pop_elderly_60__k{k}"] / pop,
                "under5_pct": 100 * ff[f"pop_under5__k{k}"] / pop,
                "men_pct": 100 * ff[f"pop_men__k{k}"] / pop,
                "buildings": ff[f"n_buildings__k{k}"],
                "footprint": ff[f"footprint_m2__k{k}"] / ff[f"n_buildings__k{k}"].clip(lower=1),
                "arterial_km": ff[f"arterial_road_m__k{k}"] / 1000,
                "local_km": ff[f"local_road_m__k{k}"] / 1000,
                "industrial_cells": ff[f"industrial_cell__k{k}"],
                "other_biz": (ff[f"all_business_poi__k{k}"] - ff.get(f"biz_{bid}__k{k}", 0)).clip(lower=0),
            }
        ).reset_index(drop=True)
        anchors = {
            kind: ff.get(f"anchorn_{kind}__k{ANCHOR_RING}", pd.Series(0.0, index=ff.index)).to_numpy()
            for kind in ANCHOR_LABELS
        }
        sub_counts = {
            sub: ff.get(
                f"sub_{sub}__k{k}",
                ff.get(f"biz_{sub}__k{k}", pd.Series(0.0, index=ff.index)),
            ).to_numpy()
            for sub in bt.get("substitutes") or []
        }

        factors_json = []
        for i in range(len(s)):
            items = []
            for name, weight in meta[bid]["top_factors"].items():
                if name.startswith("log_anchor_"):
                    kind = name.removeprefix("log_anchor_")
                    label, one, many = ANCHOR_LABELS[kind]
                    n = int(anchors[kind][i])
                    items.append(
                        {"factor": label, "weight_pct": int(weight), "value_label": f"{n} {one if n == 1 else many}"}
                    )
                elif name.startswith("log_sub_"):
                    sub = name.removeprefix("log_sub_")
                    items.append(
                        {
                            "factor": f"{sub.replace('_', ' ').title()} nearby",
                            "weight_pct": int(weight),
                            "value_label": f"{int(sub_counts[sub][i])} within {radius} m",
                        }
                    )
                elif name in FACTOR_LABELS:
                    label, fmt = FACTOR_LABELS[name]
                    items.append(
                        {
                            "factor": label.format(r=radius),
                            "weight_pct": int(weight),
                            "value_label": fmt(values.iloc[i]),
                        }
                    )
            factors_json.append(json.dumps(items, ensure_ascii=False))
        s["top_factors"] = factors_json
        rows.append(s)
    # Agent-facing artefacts follow configs/vocabulary.yaml › conventions: `lat`/`lon`, units or radius in
    # every quantity name, `<entity>_id` keys, a region_id on every row. Documented in docs/data-dictionary.md.
    out_scores = pd.concat(rows, ignore_index=True).rename(columns=SCORE_COLUMNS)
    out_scores.insert(0, "region_id", region.id)
    out_scores["area_name"] = out_scores["h3_index"].map(f["adm4_name"]).fillna(region.name)
    out_scores["zone"] = out_scores["h3_index"].map(f["adm3_name"])
    out_scores["lat"] = out_scores["h3_index"].map(f["lat"])
    out_scores["lon"] = out_scores["h3_index"].map(f["lng"])
    out_scores[list(SCORE_COLUMNS.values()) + ["region_id", "area_name", "zone", "lat", "lon"]].to_parquet(
        api / "scores.parquet", index=False
    )

    present = [c for c in CELL_COLUMNS if c in f]
    cells = f.loc[universe, present].rename(columns=CELL_COLUMNS).reset_index().assign(region_id=region.id)
    for column in CELL_COLUMNS.values():
        if column not in cells:
            cells[column] = 0.0  # anchor type absent in this region
    cells["avg_building_m2_500m"] = (
        (f.loc[universe, "footprint_m2__k1"] / f.loc[universe, "n_buildings__k1"].clip(lower=1)).to_numpy().round(1)
    )
    cells["mapped_businesses_per_1k_residents"] = cells["h3_index"].map(density).round(2)
    context = _context_columns(out, f).reindex(cells["h3_index"])
    cells = pd.concat([cells.reset_index(drop=True), context.reset_index(drop=True)], axis=1)
    cells.to_parquet(api / "cells.parquet", index=False)

    poi = pd.read_parquet(processed_dir(region.id, "audit") / "poi_merged.parquet")
    poi["h3_index"] = [
        h3.latlng_to_cell(a, b, region.h3_resolution) for a, b in zip(poi["lat"], poi["lon"], strict=True)
    ]
    is_sub = poi["cls"].str.startswith("sub:")
    pd.DataFrame(
        {
            "poi_id": region.id + ":" + poi["cluster"],
            "region_id": region.id,
            "business_id": poi["cls"].where(~is_sub),
            "substitute_class": poi["cls"].str.removeprefix("sub:").where(is_sub),
            "name": poi["name"],
            "lat": poi["lat"],
            "lon": poi["lon"],
            "h3_index": poi["h3_index"],
            "sources": poi["sources"],
            "in_core": poi["in_core"],
        }
    ).to_parquet(api / "poi.parquet", index=False)

    # Every anchor the features counted, with its cell, so tools report the same numbers as `top_factors`.
    # `on_map` marks the largest ones that the map endpoint returns as pins.
    anchors = pd.read_parquet(out / "anchors.parquet")
    pd.DataFrame(
        {
            "anchor_id": anchors["id"],
            "region_id": region.id,
            "anchor_type": anchors["type"],
            "name": anchors["name"],
            "lat": anchors["lat"],
            "lon": anchors["lon"],
            "h3_index": [
                h3.latlng_to_cell(a, b, region.h3_resolution)
                for a, b in zip(anchors["lat"], anchors["lon"], strict=True)
            ],
            "area_ha": (anchors["area_m2"] / 10_000).round(2),
            "weight": anchors["weight"],
            "on_map": anchors["api_visible"].astype(bool),
        }
    ).to_parquet(api / "anchors.parquet", index=False)

    # Area names for "jump to area": ward centroids inside the core.
    # Grouped with the zone: eight ward names in Hyderabad occur twice, and merging them put one marker between
    # two villages and made the region look eight ward short.
    core_cells = f.loc[universe]
    areas = core_cells.groupby(["adm3_name", "adm4_name"])[["lat", "lng"]].mean().reset_index()
    city = {
        "id": region.id,
        "name": region.name,
        "center": region.map.get("center"),
        "zoom": region.map.get("zoom"),
        "cell_count": int(len(universe)),
        "population": int(round(f.loc[f["in_core"], "pop_total"].sum())),
        "population_year": int(region.population.get("year") or 2020),
        "h3_resolution": region.h3_resolution,
        "data_layers": [
            f"Population grid (Meta HRSL, scaled to Census of India {int(region.population.get('year') or 2020)})",
            "Existing businesses (Overture + OSM)",
            "Buildings (Overture)",
            "Demand anchors",
            "Road network (OSM)",
            "Licensing table (draft)",
        ],
        "area_names": [
            {"name": r.adm4_name, "position": [round(r.lng, 5), round(r.lat, 5)]} for r in areas.itertuples(index=False)
        ],
        "citations": _citations(),
        "readiness": _readiness(
            region,
            json.loads((out / "holdout.json").read_text(encoding="utf-8")),
            coverage,
            out_scores,
            spatial_cv,
        ),
        "data_limitations": _data_limitations(f, universe, poi["sources"]),
    }
    (api / "city.json").write_text(json.dumps(city, indent=2, ensure_ascii=False), encoding="utf-8")

    sources = load_sources()
    methodology = {
        "holdout": json.loads((out / "holdout.json").read_text(encoding="utf-8")),
        **({"spatial_cv": spatial_cv} if spatial_cv else {}),
        "coverage": {
            "status": "measured",
            "rows": [
                {
                    "category": r["name"],
                    "overture": r["overture"],
                    "foursquare": r["fsq"],
                    "osm": r["osm"],
                    # Inside the city line: the same count the confidence notes and the chat give.
                    "merged": r["merged_core"],
                }
                for r in coverage
                if r["in_hackathon_scope"]
            ],
        },
        "sources": [
            {
                "name": sources[s]["name"],
                "provides": sources[s].get("provides", ""),
                "license": sources[s]["license"],
                "as_of": _vintage(s),
                "url": sources[s]["url"],
            }
            for s in RECOMMENDATION_SOURCES
        ]
        + [
            {
                "name": "Udyam & Trade Licence / NIC 2008",
                "provides": "Business classification codes, and licensing risk tiers (draft)",
                "license": "Public regulation",
                "as_of": "2026-12",
                "url": "https://udyamregistration.gov.in/",
            },
        ],
    }
    (api / "methodology.json").write_text(json.dumps(methodology, indent=2, ensure_ascii=False), encoding="utf-8")

    manifest = {
        "region": region.id,
        "built_at": datetime.now(UTC).isoformat(timespec="seconds"),
        "artifact_version": datetime.now(UTC).strftime("%Y%m%d%H%M"),
        "business_types": sorted(out_scores["business_id"].unique().tolist()),
        "raw_sources": json.loads((RAW_DIR / "manifest.json").read_text(encoding="utf-8")),
        "model": meta,
    }
    (api / "manifest.json").write_text(json.dumps(manifest, indent=2, ensure_ascii=False), encoding="utf-8")
    conf = out_scores["confidence_level"].value_counts(normalize=True).round(2).to_dict()
    print(f"  {len(out_scores):,} score rows, {len(universe):,} cells, {len(areas)} ward; confidence mix {conf}")
    print(f"  wrote {api}")
