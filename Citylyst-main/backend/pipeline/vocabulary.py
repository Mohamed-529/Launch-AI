"""Controlled vocabulary (configs/vocabulary.yaml) and the normalised view of business types.

Everything the AI agent reads about a business type goes through `normalized_business_type`, so the agent
always sees canonical driver ids, sector labels and factor groups — never the free-form aliases.
"""

from __future__ import annotations

from functools import lru_cache
from typing import Any

import yaml

from pipeline.config import CONFIG_DIR, load_business_types


@lru_cache
def load_vocabulary() -> dict[str, Any]:
    return yaml.safe_load((CONFIG_DIR / "vocabulary.yaml").read_text(encoding="utf-8"))


@lru_cache
def driver_aliases() -> dict[str, str]:
    """Every accepted driver token (canonical id or alias) → canonical id."""
    drivers = load_vocabulary()["drivers"]
    mapping = {key: key for key in drivers}
    for key, spec in drivers.items():
        for alias in spec.get("aliases") or []:
            mapping[alias] = key
    return mapping


def canonical_driver(token: str) -> str | None:
    return driver_aliases().get(token)


def normalized_business_type(bt: dict[str, Any]) -> dict[str, Any]:
    """A business type with tokens resolved and labels attached, ready for the agent or the API."""
    vocab = load_vocabulary()
    sector = vocab["sectors"].get(bt.get("sector"), {})
    drivers = []
    for token in bt.get("drivers") or []:
        key = canonical_driver(token)
        if key and key not in {d["id"] for d in drivers}:
            spec = vocab["drivers"][key]
            drivers.append(
                {
                    "id": key,
                    "label_id": spec["label_id"],
                    "factor_group": spec["factor_group"],
                    "data_status": spec["status"],
                    "feature": spec.get("feature"),
                }
            )
    return {
        "business_id": bt["id"],
        "name": bt["name"],
        "short_name": bt["short_name"],
        "sector": bt.get("sector"),
        "sector_label_id": sector.get("label_id"),
        "sector_group": sector.get("group"),
        "kbli_code": (bt.get("kbli") or {}).get("code"),
        "kbli_status": (bt.get("kbli") or {}).get("status"),
        "demand_scale": bt.get("demand_scale"),
        "catchment_radius_m": (bt.get("catchment_m") or {}).get("initial"),
        "competition_pattern": (bt.get("pattern") or {}).get("initial"),
        "revenue_model": bt.get("revenue_model"),
        "segment_label": bt.get("segment_label"),
        "drivers": drivers,
        "anchor_types": list(bt.get("anchors") or []),
        "substitutes": list(bt.get("substitutes") or []),
        "capital_min_idr": (bt.get("capital_idr") or {}).get("min"),
        "capital_max_idr": (bt.get("capital_idr") or {}).get("max"),
        "time_need": bt.get("time_need"),
        "risk_class": bt.get("risk_class"),
        "skill_id": (bt.get("skill") or {}).get("id"),
        "assets_required": list(bt.get("assets_required") or []),
        "special_requirements": list(bt.get("special_requirements") or []),
        "in_hackathon_scope": bool(bt.get("in_hackathon_scope")),
    }


def normalized_business_types() -> list[dict[str, Any]]:
    return [normalized_business_type(bt) for bt in load_business_types()]
