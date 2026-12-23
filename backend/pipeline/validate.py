"""`launchgrid-pipeline validate`: consistency checks across configs and hand-entered data.

Errors break the pipeline or mislead the agent (unknown token, broken reference, missing field the API
needs) and make the command exit 1. Warnings are worth fixing but nothing breaks.
"""

from __future__ import annotations

import re
from collections import Counter
from dataclasses import dataclass, field

import pandas as pd
import yaml

from pipeline.config import CONFIG_DIR, load_business_types, load_poi_mapping
from pipeline.vocabulary import driver_aliases, load_vocabulary

ID_PATTERN = re.compile(r"^[a-z][a-z0-9_]*$")
REQUIRED_KEYS = [
    "id", "name", "short_name", "sector", "nic", "permit_risk", "demand_scale", "catchment_m", "pattern",
    "segment_label", "drivers", "anchors", "substitutes", "capital_inr", "money", "revenue_model",
    "time_need", "risk_class", "skill", "assets_required", "special_requirements", "in_hackathon_scope",
]  # fmt: skip
INSTITUTION_TYPES = {"", "university", "institute", "polytechnic", "college", "academy"}
OWNERSHIP = {"", "public", "private", "aided", "deemed"}


@dataclass
class Report:
    errors: list[str] = field(default_factory=list)
    warnings: list[str] = field(default_factory=list)

    def error(self, where: str, message: str) -> None:
        self.errors.append(f"{where}: {message}")

    def warn(self, where: str, message: str) -> None:
        self.warnings.append(f"{where}: {message}")


def _check_vocabulary(vocab: dict, report: Report) -> None:
    groups, factors = set(vocab["sector_groups"]), set(vocab["factor_groups"])
    for key, spec in vocab["sectors"].items():
        if spec.get("group") not in groups:
            report.error(f"vocabulary.sectors.{key}", f"unknown group {spec.get('group')!r}")
    seen: Counter = Counter()
    for key, spec in vocab["drivers"].items():
        if spec.get("factor_group") not in factors:
            report.error(f"vocabulary.drivers.{key}", f"unknown factor_group {spec.get('factor_group')!r}")
        if spec.get("status") not in {"available", "pending", "unavailable"}:
            report.error(f"vocabulary.drivers.{key}", f"bad status {spec.get('status')!r}")
        if spec.get("status") == "available" and spec.get("level") == "cell" and not spec.get("feature"):
            report.warn(f"vocabulary.drivers.{key}", "available at cell level but no feature column named")
        seen.update([key, *(spec.get("aliases") or [])])
    for token, n in seen.items():
        if n > 1:
            report.error("vocabulary.drivers", f"token {token!r} defined {n} times")


def _check_business_types(vocab: dict, report: Report) -> None:
    enums = vocab["enums"]
    drivers = driver_aliases()
    anchors, subs, skills = set(vocab["anchor_types"]), set(vocab["substitute_classes"]), set(vocab["skills"])
    assets = set(vocab["assets"])
    bts = load_business_types()
    ids = [bt.get("id") for bt in bts]
    for dup in [i for i, n in Counter(ids).items() if n > 1]:
        report.error("business_types", f"duplicate id {dup!r}")
    for dup in [n for n, c in Counter(bt.get("name") for bt in bts).items() if c > 1]:
        report.error("business_types", f"duplicate name {dup!r}")
    known_ids = set(ids)
    for bt in bts:
        where = f"business_types.{bt.get('id')}"
        for key in REQUIRED_KEYS:
            if key not in bt:
                report.error(where, f"missing {key}")
        if not ID_PATTERN.match(str(bt.get("id"))):
            report.error(where, "id must be lower snake_case")
        if bt.get("sector") not in vocab["sectors"]:
            report.error(where, f"unknown sector {bt.get('sector')!r}")
        for key in ("demand_scale", "revenue_model", "time_need", "risk_class"):
            if bt.get(key) not in enums[key]:
                report.error(where, f"{key} {bt.get(key)!r} not in vocabulary")
        if bt.get("permit_risk") is not None and bt["permit_risk"] not in enums["permit_risk"]:
            report.error(where, f"permit_risk {bt['permit_risk']!r} not in vocabulary")
        nic = bt.get("nic") or {}
        if nic.get("status") not in enums["nic_status"]:
            report.error(where, f"nic.status {nic.get('status')!r} not in vocabulary")
        if nic.get("code") and not re.fullmatch(r"\d{5}", str(nic["code"])):
            report.error(where, f"nic.code {nic['code']!r} must be 5 digits")
        pattern = (bt.get("pattern") or {}).get("initial")
        if pattern is not None and pattern not in enums["competition_pattern"]:
            report.error(where, f"pattern {pattern!r} not in vocabulary")
        catchment = (bt.get("catchment_m") or {}).get("initial")
        scale = enums["demand_scale"].get(bt.get("demand_scale"), {})
        low, high = scale.get("catchment_m") or [None, None]
        if catchment is None and bt.get("demand_scale") != "city":
            report.error(where, "catchment_m.initial is null but demand_scale is not city")
        elif catchment is not None and ((low and catchment < low) or (high and catchment > high)):
            report.warn(where, f"catchment {catchment} m outside the {bt.get('demand_scale')} range {low}–{high}")
        for token in bt.get("drivers") or []:
            if token not in drivers:
                report.error(where, f"unknown driver {token!r}")
        for token in bt.get("anchors") or []:
            if token not in anchors:
                report.error(where, f"unknown anchor type {token!r}")
        for token in bt.get("substitutes") or []:
            if token not in known_ids and token not in subs and token not in anchors:
                report.error(where, f"substitute {token!r} is not a business type, substitute class or anchor")
            if token == bt.get("id"):
                report.error(where, "a business cannot substitute itself")
        skill = (bt.get("skill") or {}).get("id")
        if skill and skill not in skills:
            report.error(where, f"unknown skill {skill!r}")
        for token in bt.get("assets_required") or []:
            if token not in assets:
                report.error(where, f"unknown asset {token!r}")
        capital = bt.get("capital_inr") or {}
        if capital.get("min") and capital.get("max") and capital["min"] > capital["max"]:
            report.error(where, "capital_inr.min is larger than max")
        if bt.get("in_hackathon_scope"):
            money = bt.get("money") or {}
            needed = {
                "nic.code": nic.get("code"), "nic.title": nic.get("title"), "permit_risk": bt.get("permit_risk"),
                "capital_inr.min": capital.get("min"), "capital_inr.max": capital.get("max"),
                **{f"money.{k}": money.get(k) for k in
                   ("avg_ticket_inr", "gross_margin_pct", "monthly_rent_inr", "other_monthly_costs_inr")},
            }  # fmt: skip
            for key, value in needed.items():
                if value in (None, ""):
                    report.error(where, f"in_hackathon_scope needs {key} (the API serves it)")
        if skill and not vocab["skills"][skill].get("in_frontend"):
            report.warn(where, f"skill {skill!r} cannot be selected in the frontend profile yet")
    mapped = set(load_poi_mapping()["business_types"])
    unmapped = [i for i in ids if i not in mapped]
    if unmapped:
        report.warn(
            "poi_mapping",
            f"{len(unmapped)} of {len(ids)} business types have no POI rules yet, so "
            f"their existing supply cannot be counted (e.g. {', '.join(unmapped[:5])})",
        )


def _check_poi_mapping(vocab: dict, report: Report) -> None:
    mapping = load_poi_mapping()
    ids = {bt["id"] for bt in load_business_types()}
    for key in mapping["business_types"]:
        if key not in ids:
            report.error("poi_mapping.business_types", f"{key!r} is not a business type")
    for key in mapping.get("substitutes", {}):
        if key not in vocab["substitute_classes"]:
            report.error("poi_mapping.substitutes", f"{key!r} is not in vocabulary.substitute_classes")
    for key in vocab["substitute_classes"]:
        if key not in mapping.get("substitutes", {}):
            report.warn("poi_mapping.substitutes", f"substitute class {key!r} has no POI rules yet")
    for group, spec in (mapping.get("llm_verify") or {}).items():
        where = f"poi_mapping.llm_verify.{group}"
        labels = spec.get("labels") or {}
        if "other" not in labels:
            report.error(where, "the label set must include 'other'")
        for label in labels:
            if label != "other" and label not in ids and label not in vocab["substitute_classes"]:
                report.error(where, f"label {label!r} is neither a business type nor a substitute class")
        for column in spec.get("select") or {}:
            if column not in {"business_id", "substitute", "ambiguous", "basis"}:
                report.error(where, f"select column {column!r} is not a classifier output")


def _check_regions(report: Report) -> set[str]:
    regions = set()
    for path in sorted((CONFIG_DIR / "regions").glob("*.yaml")):
        raw = yaml.safe_load(path.read_text(encoding="utf-8"))
        where = f"regions/{path.name}"
        regions.add(raw.get("id"))
        if raw.get("id") != path.stem:
            report.error(where, "id must equal the file name")
        if not re.fullmatch(r"\d{4}", str(raw.get("census_code"))):
            report.error(where, "census_code must be the 4-digit Census of India regency/city code")
        min_wage = (raw.get("labor") or {}).get("minimum_wage_inr")
        if min_wage is None:
            report.warn(where, "labor.minimum_wage_inr not filled (staff cost and city-level wage factor)")
        elif not isinstance(min_wage, int) or min_wage < 1_000_000:
            report.error(where, "labor.minimum_wage_inr must be a monthly amount in whole Indian Rupees")
    return regions


def _check_campuses(regions: set[str], report: Report) -> None:
    inst_path, camp_path = (
        CONFIG_DIR / "manual" / "higher_education_institutions.csv",
        CONFIG_DIR / "manual" / ("campus_locations.csv"),
    )
    if not inst_path.exists() or not camp_path.exists():
        report.warn("manual", "campus registry not generated yet (run the `campuses` step)")
        return
    inst = pd.read_csv(inst_path, dtype=str, keep_default_na=False)
    camp = pd.read_csv(camp_path, dtype=str, keep_default_na=False)
    for frame, key, where in ((inst, "institution_id", "institutions"), (camp, "campus_id", "campus_locations")):
        for dup in frame[key][frame[key].duplicated()]:
            report.error(where, f"duplicate {key} {dup!r}")
    known = set(inst["institution_id"])
    for row in camp.itertuples(index=False):
        where = f"campus_locations.{row.campus_id}"
        if row.institution_id not in known:
            report.error(where, f"institution_id {row.institution_id!r} not in institutions")
        if row.region_id not in regions:
            report.error(where, f"unknown region_id {row.region_id!r}")
        try:
            lat, lon = float(row.lat), float(row.lon)
            if not (-11.5 <= lat <= 6.5 and 94.5 <= lon <= 141.5):
                report.error(where, "coordinates outside India")
        except ValueError:
            report.error(where, "lat/lon must be numbers")
        for column in ("students_at_campus", "on_campus_housing_capacity"):
            value = getattr(row, column)
            if value and not value.isdigit():
                report.error(where, f"{column} must be a whole number")
        if row.students_share_pct and not (0 <= float(row.students_share_pct) <= 100):
            report.error(where, "students_share_pct must be 0–100")
        if row.verified not in {"true", "false"}:
            report.error(where, "verified must be true or false")
    shares = camp[camp["students_share_pct"] != ""].groupby("institution_id")["students_share_pct"]
    for institution, total in shares.apply(lambda s: s.astype(float).sum()).items():
        if total > 100.5:
            report.error(f"institutions.{institution}", f"campus student shares add up to {total:.0f}%")
    for row in inst.itertuples(index=False):
        where = f"institutions.{row.institution_id}"
        if row.aishe_code and not re.fullmatch(r"\d{6}", row.aishe_code):
            report.error(where, "aishe_code must be the 6-digit AISHE code")
        if row.institution_type not in INSTITUTION_TYPES:
            report.error(where, f"institution_type {row.institution_type!r} not allowed")
        if row.ownership not in OWNERSHIP:
            report.error(where, f"ownership {row.ownership!r} not allowed")
        for column in ("students_total", "lecturers_total"):
            value = getattr(row, column)
            if value and not value.isdigit():
                report.error(where, f"{column} must be a whole number")
    verified = (inst["verified"] == "true").sum()
    with_students = (inst["students_total"] != "").sum()
    report.warn("institutions", f"{verified} of {len(inst)} verified in AISHE; {with_students} have student counts")


def run_validation() -> Report:
    report = Report()
    vocab = load_vocabulary()
    _check_vocabulary(vocab, report)
    _check_business_types(vocab, report)
    _check_poi_mapping(vocab, report)
    regions = _check_regions(report)
    _check_campuses(regions, report)
    return report


def main() -> int:
    report = run_validation()
    for line in report.errors:
        print(f"ERROR   {line}")
    grouped = Counter(w.split(":")[0].split(".")[0] for w in report.warnings)
    for line in report.warnings[:40]:
        print(f"warning {line}")
    if len(report.warnings) > 40:
        print(f"... {len(report.warnings) - 40} more warnings ({dict(grouped)})")
    print(f"\n{len(report.errors)} error(s), {len(report.warnings)} warning(s)")
    return 1 if report.errors else 0
