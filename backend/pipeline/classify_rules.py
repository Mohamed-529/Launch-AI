"""Rule-based POI classifier driven by configs/poi_mapping.yaml. Pure functions, no I/O."""

from __future__ import annotations

import re
from collections.abc import Iterable, Mapping
from dataclasses import dataclass, field
from typing import Any


@dataclass(frozen=True)
class Classification:
    business_id: str | None
    basis: str  # category | category_hierarchy | ambiguous_resolved | name | substitute | ambiguous | other
    substitute: str | None = None
    ambiguous: str | None = None
    is_chain: bool = False


def _regex(patterns: Iterable[str]) -> re.Pattern[str] | None:
    patterns = list(patterns or [])
    return re.compile("|".join(f"(?:{p})" for p in patterns)) if patterns else None


@dataclass
class _Rule:
    overture: frozenset[str] = frozenset()
    overture_hierarchy: frozenset[str] = frozenset()
    osm: tuple[dict[str, str], ...] = ()
    fsq: frozenset[str] = frozenset()
    names: re.Pattern[str] | None = None
    exclude_names: re.Pattern[str] | None = None
    name_priority: str = "high"
    require_name: bool = False
    resolve: dict[str, re.Pattern[str]] = field(default_factory=dict)

    @classmethod
    def from_config(cls, raw: Mapping[str, Any]) -> _Rule:
        return cls(
            overture=frozenset(raw.get("overture") or []),
            overture_hierarchy=frozenset(raw.get("overture_hierarchy") or []),
            osm=tuple(dict(c) for c in raw.get("osm") or []),
            fsq=frozenset(label.lower() for label in raw.get("fsq") or []),
            names=_regex(raw.get("names") or []),
            exclude_names=_regex(raw.get("exclude_names") or []),
            name_priority=raw.get("name_priority", "high"),
            require_name=bool(raw.get("require_name", False)),
            resolve={k: _regex(v) for k, v in (raw.get("resolve") or {}).items()},
        )

    def category_match(self, poi: _Poi) -> bool:
        if poi.overture_category and poi.overture_category in self.overture:
            return True
        if poi.osm_tags and any(_osm_match(cond, poi.osm_tags) for cond in self.osm):
            return True
        return bool(self.fsq and self.fsq.intersection(poi.fsq_leaves))

    def hierarchy_match(self, poi: _Poi) -> bool:
        return bool(self.overture_hierarchy and self.overture_hierarchy.intersection(poi.overture_hierarchy))

    def name_match(self, text: str) -> bool:
        return bool(self.names and self.names.search(text))

    def excluded(self, text: str) -> bool:
        return bool(self.exclude_names and self.exclude_names.search(text))


def _osm_match(condition: Mapping[str, str], tags: Mapping[str, str]) -> bool:
    for key, wanted in condition.items():
        value = tags.get(key)
        if value is None or wanted not in {v.strip() for v in value.split(";")}:
            return False
    return True


@dataclass(frozen=True)
class _Poi:
    text: str
    overture_category: str | None
    overture_hierarchy: frozenset[str]
    osm_tags: Mapping[str, str] | None
    fsq_leaves: frozenset[str]


class Classifier:
    def __init__(self, mapping: Mapping[str, Any]):
        self.types = {k: _Rule.from_config(v) for k, v in mapping["business_types"].items()}
        self.substitutes = {k: _Rule.from_config(v) for k, v in mapping.get("substitutes", {}).items()}
        self.groups = {k: _Rule.from_config(v) for k, v in mapping.get("ambiguous_groups", {}).items()}
        self.chain_flags = re.compile(mapping["chain_flags"]) if mapping.get("chain_flags") else None
        self.not_a_shop = _regex((mapping.get("not_a_shop") or {}).get("names") or [])
        companies = mapping.get("companies") or {}
        self.companies = _regex(companies.get("names") or [])
        self.companies_except = re.compile(companies["except"]) if companies.get("except") else None
        self.company_types = frozenset(companies.get("business_types") or [])

    def _is_company(self, text: str) -> bool:
        if not self.companies or not self.companies.search(text):
            return False
        return not (self.companies_except and self.companies_except.search(text))

    def classify(
        self,
        name: str | None,
        brand: str | None = None,
        *,
        overture_category: str | None = None,
        overture_hierarchy: Iterable[str] | None = None,
        osm_tags: Mapping[str, str] | None = None,
        fsq_labels: Iterable[str] | None = None,
    ) -> Classification:
        text = f"{name or ''} {brand or ''}".lower().strip()
        poi = _Poi(
            text=text,
            overture_category=overture_category,
            overture_hierarchy=frozenset(overture_hierarchy or []),
            osm_tags=osm_tags,
            fsq_leaves=frozenset(label.split(">")[-1].strip().lower() for label in fsq_labels or []),
        )
        is_chain = bool(self.chain_flags and self.chain_flags.search(text))
        if self.not_a_shop and self.not_a_shop.search(text):
            return Classification(None, "other", is_chain=is_chain)
        company = self._is_company(text)

        def excluded(key: str, rule: _Rule) -> bool:
            return rule.excluded(text) or (company and key in self.company_types)

        # 1. Chain or substitute brands, and substitute categories.
        for key, rule in self.substitutes.items():
            if (rule.name_priority == "high" and rule.name_match(text)) or rule.category_match(poi):
                return Classification(None, "substitute", substitute=key, is_chain=True)

        # 2. Category rules: exact categories first, then the Overture hierarchy. Types marked
        #    `require_name` only accept a category hit that their name keywords confirm. When the
        #    category says one thing and a strong name keyword says another ("Sewu Cell" filed as a
        #    convenience store), the name wins: source categories are often machine-assigned.
        for basis, test in (("category", _Rule.category_match), ("category_hierarchy", _Rule.hierarchy_match)):
            hits = [
                k
                for k, rule in self.types.items()
                if test(rule, poi) and not excluded(k, rule) and (not rule.require_name or rule.name_match(text))
            ]
            if hits:
                named = [k for k in hits if self.types[k].name_match(text)]
                if named:
                    return Classification(named[0], basis, is_chain=is_chain)
                others = [
                    k
                    for k, rule in self.types.items()
                    if k not in hits and rule.name_match(text) and not excluded(k, rule)
                ]
                if others:
                    return Classification(others[0], "name_over_category", is_chain=is_chain)
                return Classification(hits[0], basis, is_chain=is_chain)

        # 3. Ambiguous categories resolved by name, or reported as ambiguous.
        for group, rule in self.groups.items():
            if rule.category_match(poi):
                for business_id, pattern in rule.resolve.items():
                    if pattern and pattern.search(text):
                        return Classification(business_id, "ambiguous_resolved", is_chain=is_chain)
                return Classification(None, "ambiguous", ambiguous=group, is_chain=is_chain)

        # 4. Name keywords for POIs with a generic or missing category.
        for business_id, rule in self.types.items():
            if rule.name_match(text) and not excluded(business_id, rule):
                return Classification(business_id, "name", is_chain=is_chain)

        # 5. Generic-word substitutes (hotel, cyber cafe, chemist shop).
        for key, rule in self.substitutes.items():
            if rule.name_priority == "low" and rule.name_match(text):
                return Classification(None, "substitute", substitute=key)

        return Classification(None, "other", is_chain=is_chain)
