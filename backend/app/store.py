"""Loads the pipeline artefacts (data/processed/<region>/api/) into memory once at startup."""

from __future__ import annotations

import json
from collections import defaultdict
from dataclasses import dataclass, field
from functools import lru_cache
from pathlib import Path

import pandas as pd

from app.artifacts import ensure_artifacts
from app.config import get_settings
from pipeline.config import BACKEND_DIR, load_business_types, load_region


@dataclass
class RegionData:
    id: str
    city: dict
    methodology: dict
    manifest: dict
    cells: pd.DataFrame  # indexed by h3_index
    scores: dict[str, pd.DataFrame]  # business_id → frame indexed by h3_index
    poi: pd.DataFrame
    anchors: pd.DataFrame
    business_types: dict[str, dict]
    # class → {h3_index: count}, for substitute and competitor counts inside a catchment
    poi_counts: dict[str, dict[str, int]] = field(default_factory=dict)
    # h3_index → anchor rows in that cell (every anchor, same set the features counted)
    anchors_by_cell: dict[str, list[tuple]] = field(default_factory=dict)
    # Minimum wage of the region ({minimum_wage_inr, year, source}) and the pilot city's, for the cost assumptions.
    labor: dict = field(default_factory=dict)
    # Derived values the engine computes once per region (type coverage, wealth percentiles, featured areas).
    cache: dict = field(default_factory=dict, repr=False, compare=False)

    @property
    def citations(self) -> list[dict]:
        return self.city.get("citations", [])

    @property
    def readiness(self) -> dict:
        return self.city.get("readiness") or {"status": "ready", "reasons": []}

    @property
    def is_ready(self) -> bool:
        return self.readiness.get("status") == "ready"


def _data_dir() -> Path:
    path = get_settings().launchgrid_data_dir
    return path if path.is_absolute() else (BACKEND_DIR / path).resolve()


def _load_region(api_dir: Path) -> RegionData:
    city = json.loads((api_dir / "city.json").read_text(encoding="utf-8"))
    manifest = json.loads((api_dir / "manifest.json").read_text(encoding="utf-8"))
    scores = pd.read_parquet(api_dir / "scores.parquet")
    poi = pd.read_parquet(api_dir / "poi.parquet")
    counts: dict[str, dict[str, int]] = defaultdict(dict)
    # Counts per class and cell; substitute classes are keyed "sub:<class>" to keep them apart from business ids.
    classes = poi["business_id"].fillna("sub:" + poi["substitute_class"].fillna(""))
    for (cls, cell), n in poi.assign(cls=classes).groupby(["cls", "h3_index"]).size().items():
        counts[cls][cell] = int(n)
    served = set(manifest["business_types"])
    types = {bt["id"]: bt for bt in load_business_types() if bt["id"] in served}
    anchors = pd.read_parquet(api_dir / "anchors.parquet")
    by_cell: dict[str, list[tuple]] = defaultdict(list)
    for a in anchors.sort_values("weight", ascending=False).itertuples(index=False):
        by_cell[a.h3_index].append((a.anchor_type, a.name, a.weight, a.lat, a.lon))
    return RegionData(
        id=city["id"],
        city=city,
        methodology=json.loads((api_dir / "methodology.json").read_text(encoding="utf-8")),
        manifest=manifest,
        cells=pd.read_parquet(api_dir / "cells.parquet").set_index("h3_index"),
        scores={bid: g.set_index("h3_index") for bid, g in scores.groupby("business_id")},
        poi=poi,
        anchors=anchors,
        business_types=types,
        poi_counts=dict(counts),
        anchors_by_cell=dict(by_cell),
        labor=load_region(city["id"]).labor,
    )


@lru_cache
def get_regions() -> dict[str, RegionData]:
    """Every built region. Regions whose readiness is `limited_data` are still served (with warnings from
    the engine and agent) unless LAUNCHGRID_HIDE_LIMITED_REGIONS is set, e.g. for a public demo."""
    settings = get_settings()
    hide_limited = settings.launchgrid_hide_limited_regions
    ensure_artifacts(_data_dir(), settings.launchgrid_artifacts_url, settings.launchgrid_artifacts_sha256)
    regions = {}
    for api_dir in sorted(_data_dir().glob("*/api")):
        if (api_dir / "manifest.json").exists():
            region = _load_region(api_dir)
            if hide_limited and not region.is_ready:
                continue
            regions[region.id] = region
    return regions
