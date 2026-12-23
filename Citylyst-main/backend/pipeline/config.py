"""Paths and config loading for the pipeline. Nothing here is region-specific."""

from __future__ import annotations

from dataclasses import dataclass, field
from functools import lru_cache
from pathlib import Path
from typing import Any

import yaml

BACKEND_DIR = Path(__file__).resolve().parents[1]
CONFIG_DIR = BACKEND_DIR / "configs"
DATA_DIR = BACKEND_DIR / "data"
RAW_DIR = DATA_DIR / "raw"

# Metric CRS for distances and buffers in India (UTM zone 49S).
METRIC_CRS = "EPSG:32749"
WGS84 = "EPSG:4326"


@dataclass(frozen=True)
class AdminRef:
    census_code: str
    boundary_name: str


@dataclass(frozen=True)
class Region:
    id: str
    name: str
    province: str
    census_code: str
    core: tuple[AdminRef, ...]
    buffer_km: float
    buffer_neighbours: tuple[AdminRef, ...]
    h3_resolution: int
    built_up_mask: dict[str, Any] = field(default_factory=dict)
    map: dict[str, Any] = field(default_factory=dict)
    # Official resident total the population grid is scaled to: {total, year, source, url}.
    population: dict[str, Any] = field(default_factory=dict)
    # Minimum wage for the staff line of the cost assumptions: {minimum_wage_inr, year, source}.
    labor: dict[str, Any] = field(default_factory=dict)
    # business_id → {count, year, source, url}: how many a public register lists in the region.
    official_counts: dict[str, Any] = field(default_factory=dict)
    # Landmarks the sources pinned in the wrong city, by exact name.
    misplaced_landmarks: tuple[str, ...] = ()
    # Optional manual override of the computed readiness ("ready" or "limited_data").
    readiness_override: str | None = None


def _read_yaml(path: Path) -> Any:
    with path.open(encoding="utf-8") as handle:
        return yaml.safe_load(handle)


def load_region(region_id: str) -> Region:
    path = CONFIG_DIR / "regions" / f"{region_id}.yaml"
    if not path.exists():
        available = sorted(p.stem for p in (CONFIG_DIR / "regions").glob("*.yaml"))
        raise SystemExit(f"Unknown region '{region_id}'. Available: {', '.join(available)}")
    raw = _read_yaml(path)
    return Region(
        id=raw["id"],
        name=raw["name"],
        province=raw["province"],
        census_code=str(raw["census_code"]),
        core=tuple(AdminRef(str(c["census_code"]), c["boundary_name"]) for c in raw["core"]),
        buffer_km=float(raw["buffer_km"]),
        buffer_neighbours=tuple(
            AdminRef(str(c["census_code"]), c["boundary_name"]) for c in raw.get("buffer_neighbours") or []
        ),
        h3_resolution=int(raw["h3_resolution"]),
        built_up_mask=raw.get("built_up_mask") or {},
        map=raw.get("map") or {},
        population=raw.get("population") or {},
        labor=raw.get("labor") or {},
        official_counts=raw.get("official_counts") or {},
        misplaced_landmarks=tuple(raw.get("misplaced_landmarks") or ()),
        readiness_override=raw.get("readiness_override"),
    )


@lru_cache
def load_business_types() -> list[dict[str, Any]]:
    return _read_yaml(CONFIG_DIR / "business_types.yaml")["business_types"]


@lru_cache
def load_poi_mapping() -> dict[str, Any]:
    return _read_yaml(CONFIG_DIR / "poi_mapping.yaml")


@lru_cache
def load_sources() -> dict[str, Any]:
    return _read_yaml(CONFIG_DIR / "sources.yaml")


def interim_dir(region_id: str) -> Path:
    path = DATA_DIR / "interim" / region_id
    path.mkdir(parents=True, exist_ok=True)
    return path


def processed_dir(region_id: str, *parts: str) -> Path:
    path = DATA_DIR / "processed" / region_id
    for part in parts:
        path = path / part
    path.mkdir(parents=True, exist_ok=True)
    return path


def raw_dir(source_id: str) -> Path:
    path = RAW_DIR / source_id
    path.mkdir(parents=True, exist_ok=True)
    return path
