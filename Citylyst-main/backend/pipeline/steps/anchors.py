"""S08: demand anchors from OSM and Overture, de-duplicated per type, with a size weight.

Every anchor feeds the features. Only significant ones of the six contract types (campus, station,
hospital, market, mall, office) are flagged `api_visible` for the map; schools, clinics, hotels,
attractions and industrial land stay feature-only until the contract grows (backend plan §10.1).
Student counts per campus (PDDikti) are not in yet; campus polygon area stands in for size.
"""

from __future__ import annotations

import re

import numpy as np
import pandas as pd
from pyproj import Transformer

from pipeline.config import METRIC_CRS, WGS84, Region, interim_dir
from pipeline.matching import dedupe

OVERTURE_ANCHORS = {
    "college_university": "campus",
    "school": "school",
    "elementary_school": "school",
    "middle_school": "school",
    "high_school": "school",
    "preschool": "school",
    "private_school": "school",
    "public_school": "school",
    "religious_school": "school",
    "vocational_and_technical_school": "school",
    "hospital": "hospital",
    "medical_center": "clinic",
    "clinic": "clinic",
    "community_health_center": "clinic",
    "public_market": "market",
    "farmers_market": "market",
    "shopping_mall": "mall",
    "department_store": "mall",
    "government_office": "office",
    "train_station": "station",
    "bus_station": "station",
    "hotel": "hotel",
    "tourist_attraction": "attraction",
    "museum": "attraction",
}

# Name checks that keep machine-assigned categories honest.
NAME_RULES = {
    "hospital": re.compile(r"rumah sakit|\brsu?d?\b|\brsia\b|\brsi\b|hospital|\brs\.? "),
    "market": re.compile(r"\bpasar\b|market"),
    "mall": re.compile(r"mall|plaza|square|\bitc\b|trade cent|town|galaxy|\bpusat perbelanjaan"),
    "campus": re.compile(
        r"universitas|institut|politeknik|poltekkes|sekolah tinggi|akademi|university|\bstie?\b|\bstikes\b|"
        r"\bstkip\b|\bstmik\b|\bstiki?\b|\bstt\b|\buin\b|\biain\b|\bit ?telkom\b|\bfakultas\b"
    ),
}
# A landmark that carries another city's name and not this one's was pinned in the wrong place ("Bekasi square"
# in Surabaya). Streets are often named after cities, so names that start like an address are left alone.
OTHER_CITY = re.compile(
    r"\b(?:jakarta|bekasi|bogor|depok|tangerang|bandung|semarang|jogja(?:karta)?|yogyakarta|surakarta|denpasar|medan|"
    r"makassar|palembang|balikpapan|surabaya|malang|lumajang|jember|kediri|blitar|banyuwangi|madiun)\b"
)
STREET_NAME = re.compile(r"\b(?:jl|jln|jalan|halte|raya|embong|gang|simpang|cabang|konsulat|tujuan)\b")
PUSKESMAS = re.compile(r"\bpuskesmas\b|\bpustu\b")
BIG_TYPES = {"campus", "hospital", "mall", "market", "station"}
API_TYPES = {"campus", "station", "hospital", "market", "mall", "office"}
# Markers per type on the map; every anchor still feeds the features. Without a cap the map showed 764.
MAP_LIMIT = {"campus": 30, "hospital": 25, "market": 25, "mall": 20, "station": 15, "office": 15}


def _overture_candidates(out) -> pd.DataFrame:
    ov = pd.read_parquet(out / "poi_overture.parquet", columns=["id", "name", "category", "lat", "lon"])
    ov["type"] = ov["category"].map(OVERTURE_ANCHORS)
    ov = ov.dropna(subset=["type"]).copy()
    lower = ov["name"].fillna("").str.lower()
    # Overture files clinics as hospitals and faculty buildings as universities: demand a matching name.
    hospital_named = lower.str.contains(NAME_RULES["hospital"])
    ov.loc[(ov["type"] == "hospital") & ~hospital_named, "type"] = "clinic"
    for kind in ("market", "mall", "campus"):
        ov = ov[~((ov["type"] == kind) & ~lower.str.contains(NAME_RULES[kind]))]
    ov["area_m2"] = np.nan
    ov["source"] = "overture"
    return ov[["id", "name", "type", "lat", "lon", "area_m2", "source"]]


def misplaced(names: pd.Series, region: Region) -> pd.Series:
    """True for landmarks that belong to another city, by their own name or by the region's manual list."""
    lower = names.fillna("").str.lower().str.strip()
    own = region.name.lower().removeprefix("kota ").removeprefix("kabupaten ")
    elsewhere = lower.str.contains(OTHER_CITY) & ~lower.str.contains(rf"\b{own}\b") & ~lower.str.contains(STREET_NAME)
    return elsewhere | lower.isin({n.lower() for n in region.misplaced_landmarks})


def run(region: Region) -> None:
    out = interim_dir(region.id)
    osm = pd.read_parquet(out / "osm_anchor_candidates.parquet")
    cand = pd.concat([osm, _overture_candidates(out)], ignore_index=True)
    cand = cand[cand["type"] != "industrial"]  # industrial land is handled per cell in osm_context
    wrong_city = misplaced(cand["name"], region)
    if wrong_city.any():
        print(f"  dropped {int(wrong_city.sum())} landmarks named after another city")
        cand = cand[~wrong_city].copy()
    # Consistent typing across sources: higher-education names are campuses even when a source filed them
    # as schools ("FTEIC ITTelkom Surabaya"), and puskesmas get their own type (business_types refers to it).
    lower = cand["name"].fillna("").str.lower()
    cand.loc[(cand["type"] == "school") & lower.str.contains(NAME_RULES["campus"]), "type"] = "campus"
    cand.loc[cand["type"].isin(["clinic", "hospital"]) & lower.str.contains(PUSKESMAS), "type"] = "puskesmas"
    x, y = Transformer.from_crs(WGS84, METRIC_CRS, always_xy=True).transform(cand["lon"].values, cand["lat"].values)
    cand["x"], cand["y"] = x, y

    merged = []
    for kind, group in cand.groupby("type"):
        big = kind in BIG_TYPES
        ids = dedupe(
            group["name"].tolist(),
            group["x"].to_numpy(),
            group["y"].to_numpy(),
            radius_m=300 if big else 60,
            strict_sim=70 if big else 85,
        )
        g = group.assign(cluster=ids)
        agg = (
            # OSM polygons first (largest area), then OSM nodes, then Overture: the first row of each
            # cluster gives the name, the position and the stable source reference.
            g.assign(_osm=g["source"].eq("osm"))
            .sort_values(["area_m2", "_osm"], ascending=False, na_position="last")
            .groupby("cluster")
            .agg(
                source_ref=("id", "first"),
                name=("name", "first"),
                lat=("lat", "first"),
                lon=("lon", "first"),
                area_m2=("area_m2", "max"),
                sources=("source", lambda s: ",".join(sorted(set(s)))),
            )
            .reset_index(drop=True)
        )
        agg["type"] = kind
        merged.append(agg)
    anchors = pd.concat(merged, ignore_index=True)

    # Size weight: polygon area in hectares, 1 to 25, for big anchors; 1 for everything else.
    hectares = anchors["area_m2"].fillna(0) / 10_000
    anchors["weight"] = np.where(anchors["type"].isin(BIG_TYPES), hectares.clip(1, 25), 1.0)

    named = anchors["name"].notna() & (anchors["name"].str.len() > 2)
    lower = anchors["name"].fillna("").str.lower()
    visible = named & anchors["type"].isin(API_TYPES)
    visible &= ~(
        (anchors["type"] == "campus")
        & (anchors["area_m2"].fillna(0) < 15_000)
        & ~lower.str.contains(NAME_RULES["campus"])
    )
    visible &= ~((anchors["type"] == "office") & (anchors["area_m2"].fillna(0) < 3_000))
    visible &= ~((anchors["type"] == "hospital") & ~lower.str.contains(NAME_RULES["hospital"]))
    # Keep the largest per type: mapped polygon area first, then how many sources agree on the place.
    anchors["n_sources"] = anchors["sources"].str.count(",") + 1
    ranked = anchors[visible].sort_values(["area_m2", "n_sources"], ascending=False, na_position="last")
    keep = ranked.groupby("type", group_keys=False).apply(lambda g: g.head(MAP_LIMIT.get(g.name, 0))).index
    anchors["api_visible"] = anchors.index.isin(keep)
    anchors = anchors.drop(columns="n_sources")
    # Stable id from the source record (OSM "w123"/"n456"/"r789" or an Overture id), not from row order, so
    # hand-entered data keyed on an anchor (campus registry) survives pipeline reruns.
    anchors.insert(0, "id", anchors["type"] + ":" + anchors["source_ref"].astype(str))
    anchors = anchors.drop_duplicates("id")
    anchors.to_parquet(out / "anchors.parquet", index=False)

    counts = anchors.groupby("type").agg(total=("id", "size"), on_map=("api_visible", "sum"))
    print("  " + ", ".join(f"{t}: {int(r.total)} ({int(r.on_map)} on map)" for t, r in counts.iterrows()))
