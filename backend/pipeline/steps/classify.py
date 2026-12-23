"""S07: map every POI from every source to a LaunchGrid business type, substitute class, or `other`.

Rules only in Phase 0. Phase 1 sends the names that stay `other` but look like businesses to an LLM
batch classifier with a fixed label set (see docs/backend-plan.md, S07).
"""

from __future__ import annotations

import json

import numpy as np
import pandas as pd

from pipeline.classify_rules import Classifier
from pipeline.config import Region, interim_dir, load_poi_mapping

COLUMNS = [
    "source",
    "id",
    "name",
    "brand",
    "lat",
    "lon",
    "raw_category",
    "business_id",
    "basis",
    "substitute",
    "ambiguous",
    "is_chain",
    "confidence",
]


def _as_list(value) -> list[str]:
    if value is None or (isinstance(value, float) and np.isnan(value)):
        return []
    return [str(v) for v in value]


def _overture(clf: Classifier, df: pd.DataFrame) -> pd.DataFrame:
    rows = []
    for r in df.itertuples(index=False):
        c = clf.classify(
            r.name, r.brand, overture_category=r.category, overture_hierarchy=_as_list(r.category_hierarchy)
        )
        rows.append(
            (
                "overture",
                r.id,
                r.name,
                r.brand,
                r.lat,
                r.lon,
                r.category,
                c.business_id,
                c.basis,
                c.substitute,
                c.ambiguous,
                c.is_chain,
                r.confidence,
            )
        )
    return pd.DataFrame(rows, columns=COLUMNS)


def _osm(clf: Classifier, df: pd.DataFrame) -> pd.DataFrame:
    keys = ("shop", "amenity", "craft", "office", "leisure", "tourism", "healthcare")
    rows = []
    for r in df.itertuples(index=False):
        tags = json.loads(r.tags)
        raw = ";".join(f"{k}={tags[k]}" for k in keys if k in tags)
        c = clf.classify(r.name, r.brand, osm_tags=tags)
        rows.append(
            (
                "osm",
                r.id,
                r.name,
                r.brand,
                r.lat,
                r.lon,
                raw,
                c.business_id,
                c.basis,
                c.substitute,
                c.ambiguous,
                c.is_chain,
                np.nan,
            )
        )
    return pd.DataFrame(rows, columns=COLUMNS)


def _fsq(clf: Classifier, df: pd.DataFrame) -> pd.DataFrame:
    rows = []
    for r in df.itertuples(index=False):
        labels = _as_list(getattr(r, "fsq_category_labels", None))
        closed = getattr(r, "date_closed", None)
        if closed is not None and not (isinstance(closed, float) and np.isnan(closed)):
            continue  # closed places are kept in the raw file for churn analysis, not counted as supply
        c = clf.classify(r.name, None, fsq_labels=labels)
        raw = labels[0].split(">")[-1].strip() if labels else None
        rows.append(
            (
                "fsq",
                r.id,
                r.name,
                None,
                r.lat,
                r.lon,
                raw,
                c.business_id,
                c.basis,
                c.substitute,
                c.ambiguous,
                c.is_chain,
                np.nan,
            )
        )
    return pd.DataFrame(rows, columns=COLUMNS)


def run(region: Region) -> None:
    out = interim_dir(region.id)
    clf = Classifier(load_poi_mapping())
    parts = []
    for source, reader in (("overture", _overture), ("osm", _osm), ("fsq", _fsq)):
        path = out / f"poi_{source}.parquet"
        if not path.exists():
            print(f"  {source}: no extract, skipped")
            continue
        part = reader(clf, pd.read_parquet(path))
        parts.append(part)
        mapped = part["business_id"].notna()
        print(
            f"  {source}: {len(part):,} POIs, {mapped.sum():,} mapped to a business type, "
            f"{part['substitute'].notna().sum():,} substitutes, {part['ambiguous'].notna().sum():,} ambiguous"
        )
    result = pd.concat(parts, ignore_index=True)
    result.to_parquet(out / "poi_classified.parquet", index=False)
    basis = result.loc[result["business_id"].notna(), "basis"].value_counts().to_dict()
    print(f"  mapped by basis: {basis}")
