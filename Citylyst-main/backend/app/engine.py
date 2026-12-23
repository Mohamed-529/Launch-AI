"""Request-time scoring: user fit, dossiers, ranking, saturation and break-even. Ported from the frontend
mock engine (frontend/src/lib/mock/engine.ts) so live and mock modes behave the same way."""

from __future__ import annotations

import difflib
import functools
import json
import math
import re
from collections.abc import Callable

import h3
import numpy as np
import pandas as pd

from app.schemas import BreakEvenOverrides, FieldFindings, LngLat, UserProfile
from app.store import RegionData
from pipeline.spatial import ring_for_radius
from pipeline.steps.features import ANCHOR_RING
from pipeline.vocabulary import canonical_driver, load_vocabulary

FEASIBILITY_THRESHOLD_PCT = 75
PEER_COUNT = 12
GISTARU_URL = "https://gistaru.atrbpn.go.id/rdtrinteraktif/"
PAYBACK_MONTHS = 18
# The catalogue's rents were set for Surabaya; elsewhere they are scaled by the ratio of minimum wages, the only
# open number that says how much cheaper a city is.
REFERENCE_UMK_IDR = 5_288_796  # Kota Surabaya 2026, configs/regions/surabaya.yaml
RENT_STEP_IDR = 250_000
OPEN_DAYS = 30
MIN_GAP = 0.25


SKILL_MATCH = "Matches your "  # start of the user_fit reason for a trade the person already knows


def fit_rank(fit: dict) -> int:
    """Sort tier of a `user_fit`: a trade the person knows, then other good fits, then conditional, then low.
    A conditional fit only drops when the person described themselves (skills, time, risk, assets); without a
    profile it is a remark about the trade, not about them."""
    if fit["level"] == "low_fit":
        return 3
    if fit["level"] == "conditional_fit" and fit.get("basis") == "profile":
        return 2
    return 0 if any(r.startswith(SKILL_MATCH) for r in fit.get("reasons") or []) else 1


# Risk tolerance decides how much of the comparable areas' spread a lead has to clear. Expected is the mean
# of 12 similar areas; a cautious owner should only see a gap that holds against the lower quartile of them.
# No stated tolerance keeps the PRD definition (mean). The basis only picks which of the published gaps feeds
# the opportunity index.
RISK_BASIS = {"low": "conservative", "medium": "median", "high": "mean"}
BASIS_GAP_LABEL = {"mean": "gap", "median": "median gap", "conservative": "low-end gap"}
BASIS_NOTE = {
    "mean": "Compared with the average of 12 similar areas (the standard Expected).",
    "median": "Medium risk tolerance: compared with the median of 12 similar areas, so one busy look-alike "
    "cannot inflate the gap.",
    "conservative": "Low risk tolerance: compared with the lower quartile of 12 similar areas, so a lead only "
    "counts when most look-alikes support more; low-confidence cells are left out.",
}
LICENSE_SUMMARY = {
    "low": "Low risk — a Business ID (NIB) from OSS is enough to operate.",
    "medium_low": "Medium-low risk — NIB plus a self-declared Standard Certificate.",
    "medium_high": "Medium-high risk — NIB plus a verified Standard Certificate before opening.",
    "high": "High risk — NIB plus a business licence approved before operating.",
}
SUBSTITUTE_LABELS = {
    "minimarket_chain": (
        "minimarket chain",
        "minimarket chains (Indomaret, Alfamart …)",
        "compete on price and opening hours",
    ),
    "fastfood_chain": ("fast-food chain", "fast-food chains", "pull the same lunch crowd"),
    "drugstore": ("drugstore", "drugstores (toko obat)", "sell over-the-counter medicine more cheaply"),
    "building_supply_chain": (
        "home-improvement chain",
        "home-improvement chains (Mitra10, Depo Bangunan …)",
        "compete on selection and bulk pricing",
    ),
}
STUDENT_DRIVEN = {"laundry", "coffee_shop", "print_copy", "barbershop", "eatery", "tutoring", "digital_printing"}
ASSET_LABELS = {"owns_space": "premises", "owns_motorbike": "a motorbike", "owns_car": "a car"}
# Same anchor types and ring as the features, so tool counts match the "within 1 km" numbers in `top_factors`.
ANCHOR_TYPES = (
    "campus",
    "school",
    "hospital",
    "clinic",
    "puskesmas",
    "market",
    "mall",
    "office",
    "station",
    "hotel",
    "attraction",
)


# Names for sentences written in Indonesian; the app's own labels live in frontend/src/lib/i18n.ts.
BUSINESS_NAMES_ID = {
    "laundry": "laundry kiloan",
    "pharmacy": "apotek",
    "coffee_shop": "kedai kopi",
    "eatery": "warung makan",
    "bakery": "toko roti dan kue",
    "grocery": "toko kelontong",
    "barbershop": "pangkas rambut",
    "print_copy": "fotokopi dan print",
    "moto_repair": "bengkel motor",
    "phone_counter": "konter HP",
    "beauty_salon": "salon kecantikan",
    "vehicle_wash": "cuci kendaraan",
    "tutoring": "bimbel",
    "pet_shop": "pet shop",
    "building_supply": "toko bangunan",
    "digital_printing": "percetakan digital",
}


def business_label(business_id: str, name: str, is_id: bool) -> str:
    return BUSINESS_NAMES_ID.get(business_id, name.lower()) if is_id else name.lower()


def fmt_idr(value: float, language: str = "en") -> str:
    """`IDR 2.5M` in English, `Rp2,5 juta` in Indonesian: the way the app itself prints money."""
    if language == "id":
        size = abs(value)
        sign = "-" if value < 0 else ""
        if size >= 1e9:
            return f"{sign}Rp{f'{size / 1e9:.2f}'.rstrip('0').rstrip('.').replace('.', ',')} miliar"
        if size >= 1e6:
            return f"{sign}Rp{f'{size / 1e6:.1f}'.rstrip('0').rstrip('.').replace('.', ',')} juta"
        return f"{sign}Rp{round(size):,}".replace(",", ".")
    if abs(value) >= 1e9:
        return f"IDR {value / 1e9:.2f}".rstrip("0").rstrip(".") + "B"
    if abs(value) >= 1e6:
        return f"IDR {value / 1e6:.1f}".rstrip("0").rstrip(".") + "M"
    return f"IDR {round(value):,}"


def idr_formatter(is_id: bool) -> Callable[[float], str]:
    return lambda value: fmt_idr(value, "id" if is_id else "en")


_ENGLISH_NUMBER = re.compile(r"(?<![\w.,/])\d{1,3}(?:,\d{3})+(?:\.\d+)?(?![\w/])|(?<![\w.,/])\d+\.\d+(?![\w./])")


def id_numbers(text: str) -> str:
    """Python writes `1,090` and `11.6`; Indonesian text reads `1.090` and `11,6`."""
    swap = {",": ".", ".": ","}
    return _ENGLISH_NUMBER.sub(lambda m: "".join(swap.get(ch, ch) for ch in m.group(0)), text)


def fmt_signed(value: float, digits: int = 1) -> str:
    rounded = round(value, digits)
    if rounded == 0:
        return f"{0:.{digits}f}"
    return f"{'+' if rounded > 0 else '−'}{abs(rounded):.{digits}f}"


def haversine_km(lat1: float, lng1: float, lat2: float, lng2: float) -> float:
    p1, p2 = math.radians(lat1), math.radians(lat2)
    a = math.sin((p2 - p1) / 2) ** 2 + math.cos(p1) * math.cos(p2) * math.sin(math.radians(lng2 - lng1) / 2) ** 2
    return 12742 * math.asin(math.sqrt(a))


def ranking_basis(profile: UserProfile) -> str:
    return RISK_BASIS.get(profile.risk or "", "mean")


def ranking_info(basis: str, mode: str) -> dict:
    """What orders the result list, for the list header and the narrator."""
    index = "opportunity index (headroom, demand, payback, capital fit, confidence)"
    what = {
        "find_location": index,
        "recommend": f"fit with your profile, then {index}",
    }.get(mode, "share of expected supply missing")
    qualifier = {"mean": "", "median": " · median of similar areas", "conservative": " · low end of similar areas"}
    return {"basis": basis, "label": f"ranked by {what}{qualifier[basis]}", "note": BASIS_NOTE[basis]}


def peer_spread(row: pd.Series, existing: float) -> dict | None:
    """Quartiles of the 12 similar areas behind Expected and how many of them have more than this cell."""
    if "peer_existing_median" not in row.index or pd.isna(row["peer_existing_median"]):
        return None  # artefacts built before the spread existed, or a cell without peers
    q25, median, q75 = (float(row[c]) for c in ("peer_existing_q25", "peer_existing_median", "peer_existing_q75"))
    return {
        "q25": round(q25, 2),
        "median": round(median, 2),
        "q75": round(q75, 2),
        "gap_q25": round(q25 - existing, 2),
        "gap_median": round(median - existing, 2),
        "peers_with_more": int(row["peers_with_more_supply"]),
    }


def ranked_gap(item: dict, basis: str) -> float:
    s = item["scores"]
    spread = s.get("peer_spread")
    if basis == "mean" or not spread:
        return s["gap"]
    return spread["gap_q25"] if basis == "conservative" else spread["gap_median"]


def ranked_expected(item: dict, basis: str) -> float:
    s = item["scores"]
    spread = s.get("peer_spread")
    if basis == "mean" or not spread:
        return s["expected_count"]
    return spread["q25"] if basis == "conservative" else spread["median"]


def frame_gap(frame: pd.DataFrame, basis: str) -> pd.Series:
    """`ranked_gap` for every cell of one business type (NaN where a cell has no peers)."""
    if basis == "mean" or "peer_existing_median" not in frame:
        return frame["gap"]
    column = "peer_existing_q25" if basis == "conservative" else "peer_existing_median"
    return frame[column] - frame["existing_count"]


def monthly_costs(d: dict) -> float:
    """Every fixed cost of one month: rent, paid staff, utilities and the owner's own income target."""
    return (
        d["monthly_rent_idr"]
        + (d.get("staff_monthly_idr") or 0)
        + d["other_monthly_costs_idr"]
        + (d.get("owner_income_idr") or 0)
    )


def cost_inputs(region: RegionData, bt: dict, profile: UserProfile) -> dict:
    """Rent, staff and other monthly costs one business starts from in this region, with their sources.

    The person's own words win: premises they own mean no rent anywhere in the app, and a rent they stated
    replaces the assumption. Everything that shows or uses a cost reads it from here."""
    money = bt["money"]
    umk = float(region.labor.get("umk_idr") or REFERENCE_UMK_IDR)
    staff = money.get("staff") or {}
    if "owns_space" in profile.assets:
        rent, rent_source = 0.0, "your own premises"
    elif profile.monthly_rent_idr is not None:
        rent, rent_source = float(profile.monthly_rent_idr), "your rent"
    else:
        scaled = money["monthly_rent_idr"] * umk / REFERENCE_UMK_IDR
        rent, rent_source = float(round(scaled / RENT_STEP_IDR) * RENT_STEP_IDR), "assumption"
    count = int(staff.get("count") or 0)
    return {
        "monthly_rent_idr": rent,
        "rent_source": rent_source,
        "staff_monthly_idr": float(round(count * umk / 10_000) * 10_000),
        "staff_count": count,
        "staff_role": staff.get("role"),
        "staff_source": f"minimum wage {region.labor['year']}" if count and region.labor.get("year") else "assumption",
        "other_monthly_costs_idr": money["other_monthly_costs_idr"],
    }


def required_customers_per_day(d: dict) -> float:
    """Reverse break-even. The owner's income target (if any) is a monthly cost like rent: a business that only
    pays back its capital but pays its owner nothing is not a livelihood."""
    monthly_target = (
        d["initial_capital_idr"] / d["payback_months"]
        + monthly_costs(d)
    )
    profit_per_customer = d["avg_ticket_idr"] * (d["gross_margin_pct"] / 100)
    return monthly_target / (profit_per_customer * d["open_days_per_month"])


def business_type_out(bt: dict) -> dict:
    return {
        "id": bt["id"],
        "name": bt["name"],
        "short_name": bt["short_name"],
        "kbli_code": bt["kbli"]["code"],
        "competition_pattern": bt["pattern"]["initial"],
        "catchment_radius_m": bt["catchment_m"]["initial"],
        "capital_min_idr": bt["capital_idr"]["min"],
        "capital_max_idr": bt["capital_idr"]["max"],
        "segment_label": bt["segment_label"],
    }


def user_fit(bt: dict, profile: UserProfile, budget_idr: float) -> dict:
    reasons: list[str] = []
    tier = 0
    cap_min = bt["capital_idr"]["min"]
    if budget_idr > 0:
        if cap_min > budget_idr:
            tier = 2
            reasons.append(f"Typical start-up capital starts at {fmt_idr(cap_min)} — above your budget.")
        elif cap_min > budget_idr * 0.8:
            reasons.append("Fits your budget, but uses most of it — little buffer left.")
        else:
            reasons.append("Start-up capital fits your budget.")

    skill = bt.get("skill")
    has_skill = bool(skill) and skill["id"] in profile.skills
    if bt["id"] == "pharmacy":
        tier = max(tier, 1)
        reasons.append(
            "Requires a licensed pharmacist in charge — your health background helps, the licence is still mandatory."
            if has_skill
            else "Requires a licensed pharmacist in charge — you would need to hire one."
        )
    elif skill:
        if has_skill:
            reasons.append(f"{SKILL_MATCH}{skill['label']} background.")
        elif profile.skills:
            tier = max(tier, 1)
            reasons.append(f"Needs {skill['label']} skills — plan for training or a skilled hire.")
    elif profile.skills:
        # Said outright: left unsaid, a good fit next to the person's skills reads as a match with them.
        reasons.append("Needs no particular trade skill — your listed skills are not an advantage here.")

    need = bt.get("time_need")
    if profile.time and need:
        if profile.time == "passive" and need == "full_time":
            tier = 2
            reasons.append("Needs hands-on, full-time running — not suited to a passive owner.")
        elif profile.time == "passive" and need == "part_time":
            tier = max(tier, 1)
            reasons.append("Needs a few hours a day — passive only with a trusted operator.")
        elif profile.time == "part_time" and need == "full_time":
            tier = max(tier, 1)
            reasons.append("Runs full-time — workable part-time only with staff.")
        else:
            reasons.append(f"Works with a {profile.time.replace('_', '-')} schedule.")

    for asset in bt.get("assets_required") or []:
        label = ASSET_LABELS.get(asset, asset)
        if asset in profile.assets:
            reasons.append(f"Uses the {label} you already have.")
        else:
            tier = max(tier, 1)
            reasons.append(f"Usually needs {label} of your own — budget for buying or renting one.")

    order = {"low": 0, "medium": 1, "high": 2}
    if profile.risk and bt.get("risk_class"):
        diff = order[bt["risk_class"]] - order[profile.risk]
        if diff >= 2:
            tier = max(tier, 1)
            reasons.append("Earnings swing more than a low-risk profile usually accepts.")
        elif diff > 0:
            reasons.append("Slightly riskier than your stated tolerance.")

    profile_given = bool(profile.time or profile.risk or profile.skills or profile.assets)
    if not profile_given:
        reasons.append("Add your profile for a personal fit check.")
    return {
        "level": ("good_fit", "conditional_fit", "low_fit")[tier],
        "reasons": reasons,
        "basis": "profile" if profile_given else "budget",
    }


def demand_score(percentile: float) -> int:
    """The one demand number the app shows: how many of the city's areas this one beats, 0–100. The model's own
    0–100 scale read as a contradiction next to it ("40/100" beside "top 2 %")."""
    return display_index(min(99.0, float(percentile)))


def crowding_density(region: RegionData, business_id: str, residents: float, existing: int) -> dict | None:
    """Residents per mapped shop here and across the city, or None where either cannot be said."""
    cache = region.cache.setdefault("city_density", {})
    if business_id not in cache:
        mine = region.poi[region.poi["business_id"] == business_id]
        n = int(mine["in_core"].sum()) if "in_core" in mine else len(mine)
        cache[business_id] = round(region.city["population"] / n) if n else None
    if not cache[business_id] or residents <= 0:
        return None
    out = {"city_residents_per_business": cache[business_id]}
    if existing > 0:
        out["residents_per_business"] = round(residents / existing)
    return out


def rent_landmark(region: RegionData, cell: str) -> str | None:
    """The largest named mall, else office, within 1 km and inside the city: the one rent advice may name."""
    inside = region.cells.index
    found = [
        a for c in h3.grid_disk(cell, ANCHOR_RING) if c in inside for a in region.anchors_by_cell.get(c, [])
        if isinstance(a[1], str) and a[1].strip()
    ]
    for kind in ("mall", "office"):
        named = [a for a in found if a[0] == kind]
        if named:
            return max(named, key=lambda a: a[2])[1]
    return None


def count_in_catchment(region: RegionData, cls: str, cell: str, k: int) -> int:
    counts = region.poi_counts.get(cls, {})
    return sum(counts.get(c, 0) for c in h3.grid_disk(cell, k))


def anchors_near(region: RegionData, cell: str, ring: int = ANCHOR_RING) -> dict[str, list[str]]:
    """Anchors within the same H3 ring the features use (≈1 km), largest first, for every anchor type.

    Same set and same ring as `top_factors`, so "14 offices within 1 km" in one tool can never meet
    "no anchors within 1 km" in another.
    """
    near: dict[str, list[str]] = {t: [] for t in ANCHOR_TYPES}
    found = [a for c in h3.grid_disk(cell, ring) for a in region.anchors_by_cell.get(c, [])]
    for anchor_type, name, *_ in sorted(found, key=lambda a: -a[2]):
        near.setdefault(anchor_type, []).append(name if isinstance(name, str) else "Unnamed")
    return near


def anchor_counts(near: dict[str, list[str]]) -> dict[str, int]:
    return {t: len(names) for t, names in near.items() if names}


def anchor_summary(near: dict[str, list[str]]) -> str:
    plural = {"campus": "campuses", "puskesmas": "puskesmas"}
    parts = [f"{n} {t if n == 1 else plural.get(t, t + 's')}" for t, n in anchor_counts(near).items()]
    return f"{' · '.join(parts)} within 1 km" if parts else "No demand anchors within 1 km"


def _num(value, digits: int = 1):
    """Rounded number, or None for a missing value (NaN), so JSON never carries NaN."""
    if value is None or (isinstance(value, float) and math.isnan(value)):
        return None
    value = float(value)
    if math.isnan(value):
        return None
    return round(value, digits) if digits else round(value)


def demand_context(region: RegionData, cell: str) -> dict | None:
    """Everything the `get_demand` tool reports for one cell: people, built form, roads, and the external
    context layers. Shares are None where nobody is mapped (industrial or port cells), never a fake 0 %."""
    if cell not in region.cells.index:
        return None
    c = region.cells.loc[cell]
    r500, r800 = float(c["residents_500m"]), float(c["residents_800m"])

    def share(column: str, base: float) -> float | None:
        return round(100 * float(c[column]) / base, 1) if base > 0 else None

    def get(column: str, digits: int = 1):
        return _num(c[column], digits) if column in c.index else None

    return {
        "kelurahan": c.get("kelurahan"),
        "kecamatan": c.get("kecamatan"),
        "people": {
            "residents_500m": round(r500),
            "residents_800m": round(r800),
            "youth_15_24_share_pct": share("youth_15_24_500m", r500),
            "children_0_4_share_pct": share("children_0_4_500m", r500),
            "women_share_pct": share("women_500m", r500),
            "elderly_60_plus_800m": round(float(c["elderly_60_plus_800m"])),
            "elderly_60_plus_share_pct": share("elderly_60_plus_800m", r800),
        },
        "built_form": {
            "buildings_500m": get("buildings_500m", 0),
            "avg_building_m2_500m": get("avg_building_m2_500m"),
            "main_road_km_500m": _num(float(c["main_road_m_500m"]) / 1000, 2),
            "local_street_km_500m": _num(float(c["local_street_m_500m"]) / 1000, 2),
            "industrial_cells_1km": get("industrial_cells_1km", 0),
            "mapped_businesses_800m": get("mapped_businesses_800m", 0),
            "mapped_businesses_per_1k_residents": get("mapped_businesses_per_1k_residents", 2),
        },
        "trends_and_context": {
            "population_growth_2015_2025_800m": get("population_growth_2015_2025_800m", 3),
            "built_up_growth_2015_2025_800m": get("built_up_growth_2015_2025_800m", 3),
            "cropland_share_800m": get("cropland_share_800m", 3),
            "tree_share_800m": get("tree_share_800m", 3),
            "water_share_800m": get("water_share_800m", 3),
            "relative_wealth_index": get("relative_wealth_index", 3),
            "fixed_download_mbps": get("fixed_download_mbps"),
            "mobile_download_mbps": get("mobile_download_mbps"),
            "note": "Growth is GHSL 2025 ÷ 2015 (1.10 = +10 %). Relative wealth (CC BY-NC) and Ookla speeds "
            "(CC BY-NC-SA) are research-only layers.",
        },
    }


def nearest_competitors(region: RegionData, business_id: str, cell: str, radius_m: float, limit: int = 5) -> list[dict]:
    """Closest existing businesses of one type to the cell centre, within its catchment ring."""
    k = ring_for_radius(radius_m)
    disk = set(h3.grid_disk(cell, k))
    poi = region.poi[(region.poi["business_id"] == business_id) & region.poi["h3_index"].isin(disk)]
    lat, lon = h3.cell_to_latlng(cell)
    rows = [
        {
            "poi_id": p.poi_id,
            "name": p.name if isinstance(p.name, str) else "Unnamed",
            "distance_m": round(haversine_km(lat, lon, p.lat, p.lon) * 1000),
            "sources": p.sources,
        }
        for p in poi.itertuples(index=False)
    ]
    return sorted(rows, key=lambda r: r["distance_m"])[:limit]


def compare(
    region: RegionData,
    business_id: str,
    cell_a: str,
    cell_b: str,
    budget_idr: float,
    profile: UserProfile,
    home: LngLat | None = None,
) -> dict | None:
    """Side-by-side numbers for one business type at two cells (the `compare` agent tool)."""
    a = build_item(region, business_id, cell_a, budget_idr, profile, home=home)
    b = build_item(region, business_id, cell_b, budget_idr, profile, home=home)
    if a is None or b is None:
        return None

    def side(item: dict) -> dict:
        s, d = item["scores"], item["break_even_defaults"]
        return {
            "h3_index": item["h3_index"],
            "area_name": item["area_name"],
            **s,
            "confidence_level": item["confidence"]["level"],
            "catchment_residents": d["catchment_population"],
            "required_customers_per_day": round(required_customers_per_day(d), 1),
        }

    left, right = side(a), side(b)
    numeric = ("feasibility", "expected_count", "existing_count", "gap", "catchment_residents")
    return {
        "business_id": business_id,
        "a": left,
        "b": right,
        "difference_b_minus_a": {k: round(right[k] - left[k], 2) for k in numeric},
    }


def home_cell(region: RegionData, home: LngLat | None) -> str | None:
    return h3.latlng_to_cell(home[1], home[0], region.city["h3_resolution"]) if home else None


# ------------------------------------------------------------------ "dekat kampus": near a kind of place
# Per-cell counts within ANCHOR_RING (1 km), the same anchors get_anchors and top_factors count.
NEAR_ANCHOR_COLUMNS = {
    "campus": "campuses_1km",
    "school": "schools_1km",
    "market": "markets_1km",
    "mall": "malls_1km",
    "office": "offices_1km",
    "station": "stations_1km",
    "hospital": "hospitals_1km",
}
NEAR_ANCHOR_RADIUS_M = 1000
_NEAR_ANCHOR_CACHE: dict[tuple[str, str], frozenset[str]] = {}


def near_anchor_cells(region: RegionData, kind: str | None) -> frozenset[str] | None:
    """Cells within 1 km (ANCHOR_RING) of one of the city's main places of `kind`: the ones the map draws.

    Any place would be too loose: a faculty building or an admissions office counts as a campus, which put
    63 % of Surabaya "near a campus" and changed nothing. The main ones cover about a fifth of Surabaya and a
    third of Malang. Kinds the map does not draw (schools, Malang's offices) fall back to any place of that
    kind within 1 km. None when `kind` is not a place kind the data has.
    """
    column = NEAR_ANCHOR_COLUMNS.get(kind or "")
    if column is None or column not in region.cells.columns:
        return None
    key = (region.id, kind)
    cells = _NEAR_ANCHOR_CACHE.get(key)
    if cells is None:
        main = region.anchors[(region.anchors["anchor_type"] == kind) & region.anchors["on_map"].astype(bool)]
        if main.empty:
            cells = frozenset(region.cells.index[region.cells[column] > 0])
        else:
            res = region.city["h3_resolution"]
            disk: set[str] = set()
            for lat, lon in zip(main["lat"], main["lon"], strict=True):
                disk.update(h3.grid_disk(h3.latlng_to_cell(float(lat), float(lon), res), ANCHOR_RING))
            cells = frozenset(disk & set(region.cells.index))
        _NEAR_ANCHOR_CACHE[key] = cells
    return cells


def near_anchor_within(region: RegionData, kind: str | None) -> Callable[[float, float], bool] | None:
    """A location filter for spots near one of the city's main places of `kind`, or None for no filter."""
    cells = near_anchor_cells(region, kind)
    if cells is None:
        return None
    res = region.city["h3_resolution"]
    return lambda lat, lng: h3.latlng_to_cell(float(lat), float(lng), res) in cells


def near_any(places: list[LngLat], max_km: float) -> Callable[[float, float], bool]:
    """A location filter for spots within `max_km` of any of the places ("Gubeng atau Ngagel")."""
    return lambda lat, lng: any(haversine_km(lat, lng, p[1], p[0]) <= max_km for p in places)


def keep_within(frame: pd.DataFrame, within: Callable[[float, float], bool]) -> pd.DataFrame:
    """The rows inside a location filter. The mask is a typed array on purpose: an empty Python list selects no
    *columns*, so a search with no candidates left used to crash instead of answering "nothing here"."""
    mask = np.fromiter((within(lat, lng) for lat, lng in zip(frame["lat"], frame["lon"], strict=True)), dtype=bool)
    return frame[mask]


def all_within(*checks: Callable[[float, float], bool] | None) -> Callable[[float, float], bool] | None:
    """Every given location filter at once; None when none is set."""
    active = [c for c in checks if c is not None]
    if not active:
        return None
    if len(active) == 1:
        return active[0]
    return lambda lat, lng: all(check(lat, lng) for check in active)


# ------------------------------------------------------------------ "What drives demand here"
# The peer model counts every kind of landmark for every business type. Landmarks cluster in busy central
# blocks, so a kind the business has no stated link to can carry its weight (hotels for a tutoring centre).
# Those are merged into one "busy area" factor: same total weight, same counts, but not read as customers.
BUSY_AREA_FACTOR = "Busy area nearby"
_HEALTH_KINDS = {"hospital", "clinic", "puskesmas"}


def _anchor_factor_kinds() -> dict[str, str]:
    from pipeline.steps.export import ANCHOR_LABELS  # numpy/pandas/h3 only; no pipeline-group packages

    return {label: kind for kind, (label, _one, _many) in ANCHOR_LABELS.items()}


@functools.lru_cache(maxsize=256)
def _related_anchor_kinds(business_id: str, anchors: tuple[str, ...], drivers: tuple[str, ...]) -> frozenset[str]:
    """Landmark kinds the business type names as anchors or as demand drivers (configs/vocabulary.yaml)."""
    vocab = load_vocabulary()["drivers"]
    kinds = set(anchors)
    for token in drivers:
        feature = (vocab.get(canonical_driver(token) or "") or {}).get("feature") or ""
        if feature.startswith("anchor_"):
            kinds.add(feature.removeprefix("anchor_"))
    if kinds & _HEALTH_KINDS:
        kinds |= _HEALTH_KINDS
    return frozenset(kinds)


def explain_factors(factors: list[dict], bt: dict) -> list[dict]:
    """`top_factors` as the app shows them: unrelated landmark kinds merged into one busy-area factor."""
    by_label = _anchor_factor_kinds()
    related = _related_anchor_kinds(bt["id"], tuple(bt.get("anchors") or ()), tuple(bt.get("drivers") or ()))
    kept, busy = [], []
    for factor in factors:
        kind = by_label.get(factor.get("factor", ""))
        (busy if kind and kind not in related else kept).append(factor)
    if not busy:
        return factors
    merged = {
        "factor": BUSY_AREA_FACTOR,
        "weight_pct": int(sum(f["weight_pct"] for f in busy)),
        "value_label": " · ".join(f["value_label"] for f in busy),
    }
    return sorted([*kept, merged], key=lambda f: -f["weight_pct"])


def build_item(
    region: RegionData,
    business_id: str,
    cell: str,
    budget_idr: float,
    profile: UserProfile,
    rank: int = 0,
    home: LngLat | None = None,
) -> dict | None:
    bt = region.business_types.get(business_id)
    frame = region.scores.get(business_id)
    if bt is None or frame is None or cell not in frame.index:
        return None
    row = frame.loc[cell]
    costs = cost_inputs(region, bt, profile)
    rent_free = costs["rent_source"] == "your own premises"
    away_from_home = rent_free and home is not None and cell != home_cell(region, home)
    radius = bt["catchment_m"]["initial"]
    k = ring_for_radius(radius)
    short = bt["short_name"].lower()
    pattern = bt["pattern"]["initial"]
    existing = int(round(row["existing_count"]))
    near = anchors_near(region, cell)
    residents = round(float(row["catchment_residents"]))

    risks: list[str] = []
    if not region.is_ready:
        reasons = " ".join(region.readiness.get("reasons", []))
        risks.append(
            f"Limited data for {region.city['name']}: treat this as an indication, not a recommendation. {reasons}"
        )
    if residents == 0:
        risks.append(
            f"No residents are mapped within {radius} m (industrial or non-residential area): customers would "
            "have to come from workers or passing traffic, so the break-even share of residents does not apply."
        )
    if existing > 0:
        risks.append(
            f"Shares its catchment with {existing} existing {short} business{'' if existing == 1 else 'es'} "
            f"within {radius} m."
        )
    elif pattern == "dispersed":
        risks.append(
            f"No {short} mapped within {radius} m. Open data under-counts small businesses — walk the area "
            "before committing."
        )
    for sub in bt.get("substitutes") or []:
        if sub in SUBSTITUTE_LABELS:
            n = count_in_catchment(region, f"sub:{sub}", cell, k)
            if n > 0:
                one, many, verb = SUBSTITUTE_LABELS[sub]
                risks.append(f"{n} {one if n == 1 else many} within {radius} m {verb}.")
    cell_ctx = region.cells.loc[cell] if cell in region.cells.index else None
    if business_id in STUDENT_DRIVEN and near["campus"] and cell_ctx is not None:
        youth = cell_ctx["youth_15_24_500m"] / max(cell_ctx["residents_500m"], 1)
        if youth > 0.2:
            risks.append("Demand follows the academic calendar — expect quieter weeks during semester breaks.")
    if away_from_home:
        would_be = cost_inputs(region, bt, profile.model_copy(update={"assets": []}))["monthly_rent_idr"]
        risks.append(
            f"The maths assumes no rent because you own your premises, but this spot is not at your pin: renting "
            f"here would add about {fmt_idr(would_be)} a month."
        )
    if not rent_free and (place := rent_landmark(region, cell)):
        risks.append(f"Rent near {place} often runs above the default assumption — adjust the rent slider.")
    if row["confidence_level"] == "low":
        risks.append("Data confidence is low here: treat the gap as a lead to verify, not a finding.")
    risks.append(
        "Herd effect: if many people act on the same recommendation, this gap closes and nearby small "
        "businesses feel it too."
    )

    peer_cells = []
    for p in list(row["peer_cells"])[:PEER_COUNT]:
        if p in frame.index:
            pr = frame.loc[p]
            peer_cells.append(
                {
                    "h3_index": p,
                    "area_name": pr["area_name"],
                    "existing": float(round(pr["existing_count"])),
                    "centroid": (round(pr["lon"], 6), round(pr["lat"], 6)),
                }
            )

    cap_min, cap_max = bt["capital_idr"]["min"], bt["capital_idr"]["max"]
    capital = min(max(budget_idr, cap_min), cap_max) if budget_idr > 0 else cap_min
    money = bt["money"]
    demand = demand_score(row["feasibility_percentile"])
    scores = {
        "feasibility": demand,
        "feasibility_percentile": demand,
        "expected_count": round(float(row["expected_count"]), 2),
        "existing_count": existing,
        "gap": round(float(row["gap"]), 2),
    }
    spread = peer_spread(row, float(row["existing_count"]))
    if spread:  # optional in the contract: omitted, never null
        scores["peer_spread"] = spread
    if crowding := crowding_density(region, business_id, residents, existing):
        scores["density"] = crowding

    break_even = {
        "catchment_population": residents,
        "initial_capital_idr": capital,
        "monthly_rent_idr": costs["monthly_rent_idr"],
        "staff_monthly_idr": costs["staff_monthly_idr"],
        "staff_count": costs["staff_count"],
        **({"staff_role": costs["staff_role"]} if costs["staff_role"] else {}),
        "other_monthly_costs_idr": costs["other_monthly_costs_idr"],
        "avg_ticket_idr": money["avg_ticket_idr"],
        "gross_margin_pct": money["gross_margin_pct"],
        "payback_months": profile.payback_months or PAYBACK_MONTHS,
        "open_days_per_month": OPEN_DAYS,
        "owner_income_idr": profile.income_target_idr or 0,
        "assumptions_meta": {
            "catchment_population": f"Meta HRSL, scaled to BPS {region.city.get('population_year', 2020)}",
            "initial_capital_idr": "your budget" if budget_idr > 0 else "assumption",
            "monthly_rent_idr": costs["rent_source"],
            "staff_monthly_idr": costs["staff_source"],
            "other_monthly_costs_idr": "assumption",
            "avg_ticket_idr": "assumption",
            "gross_margin_pct": "assumption",
            "payback_months": "your target" if profile.payback_months else "assumption",
            "open_days_per_month": "assumption",
            "owner_income_idr": "your target" if profile.income_target_idr else "not set",
        },
    }
    fit = user_fit(bt, profile, budget_idr)
    if rent_free:
        fit["reasons"].append("You own your premises, so the break-even assumes no rent.")
    if profile.income_target_idr:
        per_day = math.ceil(required_customers_per_day(break_even))
        fit["reasons"].append(
            f"Paying you {fmt_idr(profile.income_target_idr)} a month on top of costs needs about {per_day} "
            "customers a day under the default assumptions."
        )
    kecamatan = cell_ctx.get("kecamatan") if cell_ctx is not None else None
    return {
        "id": f"{business_id}:{cell}",
        "rank": rank,
        "business_id": business_id,
        "business_name": bt["name"],
        "area_name": row["area_name"],
        "kecamatan": str(kecamatan) if isinstance(kecamatan, str) and kecamatan.strip() else None,
        "h3_index": cell,
        "centroid": (round(row["lon"], 6), round(row["lat"], 6)),
        "catchment_radius_m": radius,
        "competition_pattern": pattern,
        "scores": scores,
        "confidence": {"level": row["confidence_level"], "reason": row["confidence_reason"]},
        "user_fit": fit,
        "comparable_areas": {
            "peer_count": len(peer_cells),
            # Averaged over the peers actually listed, so the narrative and the chart always agree.
            "peer_avg_existing": round(sum(p["existing"] for p in peer_cells) / len(peer_cells), 2)
            if peer_cells
            else 0.0,
            "peer_cells": peer_cells,
            "top_factors": explain_factors(json.loads(row["top_factors"]), bt),
        },
        "risks": risks,
        "permit": {
            "kbli_code": bt["kbli"]["code"],
            "kbli_title": bt["kbli"]["title"],
            "kbli_2020_code": bt["kbli"].get("code_2020"),
            "risk_level": bt["permit_risk"],
            "license_summary": LICENSE_SUMMARY[bt["permit_risk"]],
            "special_requirements": [
                {"text": t} if isinstance(t, str) else t for t in bt.get("special_requirements") or []
            ],
            "zoning_status": "not_available",
            "gistaru_url": GISTARU_URL,
        },
        "break_even_defaults": break_even,
        "citations": region.citations,
    }


def candidates(region: RegionData, business_id: str, basis: str = "mean") -> pd.DataFrame:
    """Cells that may be recommended for one business type: top-quartile feasibility, an open gap on the
    run's basis, an existing scene for clustered types, and (low risk) no low-confidence cells."""
    bt = region.business_types[business_id]
    frame = region.scores[business_id].assign(_rank_gap=lambda f: frame_gap(f, basis))
    cand = frame[frame["eligible"] & (frame["_rank_gap"] > MIN_GAP)]
    if basis == "conservative":
        cand = cand[cand["confidence_level"] != "low"]
    if bt["pattern"]["initial"] == "clustered":
        cand = cand[cand["existing_count"] >= 1]
    return cand


def top_cells(
    region: RegionData,
    business_id: str,
    limit: int,
    min_sep_km: float,
    within: Callable[[float, float], bool] | None = None,
    basis: str = "mean",
) -> list[str]:
    cand = candidates(region, business_id, basis)
    if within:
        cand = keep_within(cand, within)
    picked: list[tuple[str, float, float]] = []
    for cell, r in cand.sort_values("_rank_gap", ascending=False).iterrows():
        if len(picked) >= limit:
            break
        if any(haversine_km(r["lat"], r["lon"], la, ln) < min_sep_km for _, la, ln in picked):
            continue
        picked.append((cell, r["lat"], r["lon"]))
    return [c for c, _, _ in picked]


def relative_gap(item: dict, basis: str = "mean") -> float:
    """Share of the expected supply that is missing, so business types with very different counts compare.
    Under a median or conservative basis both the gap and the expected supply come from that peer quantile."""
    return ranked_gap(item, basis) / max(ranked_expected(item, basis), 1.0)


# ------------------------------------------------------------------ Opportunity index (cross-type ranking)
# `relative_gap` tops out at 1.0 whenever nothing of a type is mapped in a cell. In thinly mapped regions most
# types tie there, and the tie was settled by the order of business_types.yaml (laundry first), whatever the
# budget. The index keeps the gap as its largest part but
#   - shrinks it with a fixed pseudo-count (additive smoothing): a gap of 1.5 against an expected 1.5 is weak
#     evidence, a gap of 18 against 21 is strong;
#   - discounts it for business types the open maps barely record in this region, where "0 existing" mostly
#     means "not mapped";
# and adds what the gap never saw: local demand, how achievable the break-even is, how well the budget matches
# the business, data confidence, licensing and operating ease, and purchasing power for higher-ticket trades.
# Each part is a 0–1 value published with the item, so the order can always be explained.
OPPORTUNITY_WEIGHTS = {
    "headroom": 0.30,
    "demand": 0.20,
    "payback": 0.18,
    "capital_fit": 0.12,
    "confidence": 0.10,
    "ease": 0.05,
    "purchasing_power": 0.05,
}
HEADROOM_PRIOR = 2.0  # pseudo-count added to the expected supply before taking the missing share
COVERAGE_REF_POIS = 60  # mapped outlets of one type in a region from which its existing counts are fully trusted
PAYBACK_HALF_SHARE_PCT = 0.5  # daily customers needed, as % of catchment residents, that scores 0.5
NO_RESIDENTS_PAYBACK = 0.35  # no residents mapped: customers must be workers or passers-by
CONFIDENCE_FACTOR = {"high": 1.0, "medium": 0.8, "low": 0.55}
PERMIT_EASE = {"low": 1.0, "medium_low": 0.92, "medium_high": 0.8, "high": 0.7}
RISK_EASE = {"low": 1.0, "medium": 0.93, "high": 0.85}
TOP_SLOTS = 5


def type_coverage(region: RegionData, business_id: str) -> float:
    """0–1: how completely the open maps record this business type in this region (mapped outlets / reference)."""
    cache = region.cache.setdefault("type_coverage", {})
    if business_id not in cache:
        n = int((region.poi["business_id"] == business_id).sum())
        cache[business_id] = round(min(1.0, n / COVERAGE_REF_POIS), 3)
    return cache[business_id]


def _wealth_percentile(region: RegionData) -> pd.Series:
    """Relative Wealth Index as a within-region percentile (0–1) per cell; empty when the layer is missing."""
    if "wealth_pct" not in region.cache:
        col = region.cells.get("relative_wealth_index", None)
        region.cache["wealth_pct"] = col.rank(pct=True) if col is not None else pd.Series(dtype=float)
    return region.cache["wealth_pct"]


def capital_fit(bt: dict, budget_idr: float, profile: UserProfile | None = None) -> float:
    """0–1: a business that puts the budget to work scores higher than one that leaves most of it idle, and one
    that needs nearly all of it (no buffer) scores lower. A low-risk owner is penalised less for idle money."""
    if budget_idr <= 0:
        return 1.0
    cap_min, cap_max = bt["capital_idr"]["min"], bt["capital_idr"]["max"]
    used = min(budget_idr, cap_max) / budget_idr
    cautious = profile is not None and profile.risk == "low"
    fit = (0.75 + 0.25 * used) if cautious else (0.55 + 0.45 * used)
    buffer = (budget_idr - cap_min) / budget_idr
    if buffer < 0.2:
        fit *= 0.7 + 1.5 * max(buffer, 0.0)
    return round(min(1.0, fit), 3)


def ease_factor(bt: dict) -> float:
    """0–1: lighter licensing (OSS-RBA risk tier) and steadier earnings make a business easier to start."""
    return round(PERMIT_EASE.get(bt.get("permit_risk") or "", 0.9) * RISK_EASE.get(bt.get("risk_class") or "", 0.93), 3)


def _ticket_sensitivity(bt: dict) -> float:
    """0 for everyday purchases (≤ IDR 25k a visit), rising to 1 for tickets of IDR 65k and more."""
    ticket = float(bt["money"]["avg_ticket_idr"] or 0)
    return min(1.0, max(0.0, (ticket - 25_000) / 40_000))


def purchasing_power(bt: dict, wealth_pct: float | None) -> float:
    """0–1: higher-ticket businesses need local spending power; everyday ones barely depend on it."""
    sensitivity = _ticket_sensitivity(bt)
    if wealth_pct is None or (isinstance(wealth_pct, float) and math.isnan(wealth_pct)):
        return round(1.0 - 0.15 * sensitivity, 3)
    return round(1.0 - sensitivity * (0.5 - 0.5 * float(wealth_pct)), 3)


def payback_realism(per_day: float, residents: float) -> float:
    """0–1 from the daily customers the break-even needs as a share of catchment residents (0.5 % scores 0.5)."""
    if residents <= 0:
        return NO_RESIDENTS_PAYBACK
    share_pct = per_day / residents * 100
    return round(1.0 / (1.0 + share_pct / PAYBACK_HALF_SHARE_PCT), 3)


def headroom_value(gap: float, expected: float, coverage: float) -> float:
    if gap <= 0:
        return 0.0
    shrunk = gap / (max(expected, 0.0) + HEADROOM_PRIOR)
    return round(min(1.0, max(0.0, shrunk * (0.6 + 0.4 * coverage))), 3)


def demand_value(feasibility_percentile: float) -> float:
    """Candidates are already top-quartile for demand; this spreads the 50th–100th percentile over 0–1."""
    return round(min(1.0, max(0.0, (float(feasibility_percentile) - 50.0) / 50.0)), 3)


def _default_break_even(region: RegionData, bt: dict, budget_idr: float, profile: UserProfile) -> dict:
    """Break-even inputs build_item uses, without the cell (residents are added per cell)."""
    cap_min, cap_max = bt["capital_idr"]["min"], bt["capital_idr"]["max"]
    money = bt["money"]
    costs = cost_inputs(region, bt, profile)
    return {
        "initial_capital_idr": min(max(budget_idr, cap_min), cap_max) if budget_idr > 0 else cap_min,
        "monthly_rent_idr": costs["monthly_rent_idr"],
        "staff_monthly_idr": costs["staff_monthly_idr"],
        "other_monthly_costs_idr": costs["other_monthly_costs_idr"],
        "avg_ticket_idr": money["avg_ticket_idr"],
        "gross_margin_pct": money["gross_margin_pct"],
        "payback_months": profile.payback_months or PAYBACK_MONTHS,
        "open_days_per_month": OPEN_DAYS,
        "owner_income_idr": profile.income_target_idr or 0,
    }


def _score(parts: dict[str, float]) -> float:
    return round(100 * sum(OPPORTUNITY_WEIGHTS[k] * v for k, v in parts.items()), 1)


def opportunity_frame(
    region: RegionData, business_id: str, budget_idr: float, profile: UserProfile, basis: str = "mean"
) -> pd.DataFrame:
    """Candidate cells of one business type with every opportunity part and the 0–100 index (vectorised)."""
    bt = region.business_types[business_id]
    cand = candidates(region, business_id, basis)
    if cand.empty:
        return cand.assign(opportunity=pd.Series(dtype=float))
    if basis == "mean" or "peer_existing_median" not in cand:
        expected = cand["expected_count"]
    else:
        expected = cand["peer_existing_q25" if basis == "conservative" else "peer_existing_median"]
    coverage = type_coverage(region, business_id)
    head = (cand["_rank_gap"].clip(lower=0) / (expected.clip(lower=0) + HEADROOM_PRIOR) * (0.6 + 0.4 * coverage)).clip(
        0, 1
    )
    demand = ((cand["feasibility_percentile"] - 50.0) / 50.0).clip(0, 1)
    per_day = required_customers_per_day(_default_break_even(region, bt, budget_idr, profile))
    residents = cand["catchment_residents"].astype(float)
    payback = (1.0 / (1.0 + (per_day / residents.where(residents > 0) * 100) / PAYBACK_HALF_SHARE_PCT)).fillna(
        NO_RESIDENTS_PAYBACK
    )
    confidence = cand["confidence_level"].map(CONFIDENCE_FACTOR).fillna(0.8)
    wealth = _wealth_percentile(region).reindex(cand.index)
    sensitivity = _ticket_sensitivity(bt)
    power = (1.0 - sensitivity * (0.5 - 0.5 * wealth)).fillna(1.0 - 0.15 * sensitivity)
    w = OPPORTUNITY_WEIGHTS
    score = 100 * (
        w["headroom"] * head
        + w["demand"] * demand
        + w["payback"] * payback
        + w["capital_fit"] * capital_fit(bt, budget_idr, profile)
        + w["confidence"] * confidence
        + w["ease"] * ease_factor(bt)
        + w["purchasing_power"] * power
    )
    return cand.assign(opportunity=score.round(1))


def top_cells_by_opportunity(
    region: RegionData,
    business_id: str,
    budget_idr: float,
    profile: UserProfile,
    limit: int,
    min_sep_km: float,
    within: Callable[[float, float], bool] | None = None,
    basis: str = "mean",
) -> list[str]:
    """Best cells of one business type on the opportunity index, at least `min_sep_km` apart."""
    cand = opportunity_frame(region, business_id, budget_idr, profile, basis)
    if within:
        cand = keep_within(cand, within)
    picked: list[tuple[str, float, float]] = []
    for cell, r in cand.sort_values(["opportunity", "_rank_gap"], ascending=False).iterrows():
        if len(picked) >= limit:
            break
        if any(haversine_km(r["lat"], r["lon"], la, ln) < min_sep_km for _, la, ln in picked):
            continue
        picked.append((cell, r["lat"], r["lon"]))
    return [c for c, _, _ in picked]


def opportunity_for_item(
    region: RegionData,
    item: dict,
    budget_idr: float,
    profile: UserProfile,
    basis: str = "mean",
    break_even: dict | None = None,
    existing: int | None = None,
) -> dict:
    """The index for one built item, from the same numbers the item shows (own premises included). `break_even`
    and `existing` replace the item's own inputs after the person changed a cost or counted rivals on foot."""
    bt = region.business_types[item["business_id"]]
    coverage = type_coverage(region, item["business_id"])
    wealth = _wealth_percentile(region).get(item["h3_index"])
    d = break_even or item["break_even_defaults"]
    moved = 0 if existing is None else existing - int(item["scores"]["existing_count"])
    parts = {
        "headroom": headroom_value(ranked_gap(item, basis) - moved, ranked_expected(item, basis), coverage),
        "demand": demand_value(item["scores"]["feasibility_percentile"]),
        "payback": payback_realism(required_customers_per_day(d), d["catchment_population"]),
        "capital_fit": capital_fit(bt, budget_idr, profile),
        "confidence": CONFIDENCE_FACTOR.get(item["confidence"]["level"], 0.8),
        "ease": ease_factor(bt),
        "purchasing_power": purchasing_power(bt, None if wealth is None else float(wealth)),
    }
    return {
        "score": _score(parts),
        "components": [{"id": k, "value": v, "weight": OPPORTUNITY_WEIGHTS[k]} for k, v in parts.items()],
        "type_coverage": coverage,
    }


def display_index(score: float) -> int:
    """A 0–100 score the way the app prints it: whole, halves rounded up like JavaScript's Math.round (Python's
    round() sends 72.5 to 72, the cards would say 73)."""
    return math.floor(float(score) + 0.5)


def opportunity_score(item: dict) -> float:
    opp = item["scores"].get("opportunity")
    return float(opp["score"]) if opp else 0.0


AREA_SWAP_MARGIN = 2.5  # index points a type may give up to move its lead to a neighbourhood not yet listed


def diverse_top(pool: list[dict], basis: str = "mean", limit: int = TOP_SLOTS) -> list[dict]:
    """Rank by fit tier then opportunity, one item per business type first. A type only repeats (at another
    spot) when fewer distinct types qualify than there are slots, so the list reads as different ideas. When a
    type's best spot sits in a kelurahan already listed and its next spot is nearly as good, the next one is
    shown, so five leads do not all point at one neighbourhood."""
    ordered = sorted(
        pool,
        key=lambda r: (
            fit_rank(r["user_fit"]),
            -opportunity_score(r),
            -relative_gap(r, basis),
            r["business_id"],
            r["h3_index"],
        ),
    )
    picked: list[dict] = []
    seen: set[str] = set()
    areas: set[str] = set()
    for r in ordered:
        if r["business_id"] in seen:
            continue
        choice = r
        if r["area_name"] in areas:
            alternative = next(
                (
                    o
                    for o in ordered
                    if o["business_id"] == r["business_id"]
                    and o["area_name"] not in areas
                    and fit_rank(o["user_fit"]) == fit_rank(r["user_fit"])
                    and opportunity_score(o) >= opportunity_score(r) - AREA_SWAP_MARGIN
                ),
                None,
            )
            choice = alternative or r
        picked.append(choice)
        seen.add(choice["business_id"])
        areas.add(choice["area_name"])
        if len(picked) >= limit:
            break
    # Keep the distinct ideas ordered by the index after swaps (a swapped-in spot scores a little lower); repeats
    # of a type only fill the slots left over, after them.
    picked.sort(
        key=lambda r: (fit_rank(r["user_fit"]), -opportunity_score(r), -relative_gap(r, basis), r["business_id"])
    )
    if len(picked) < limit:
        picked.extend([r for r in ordered if r not in picked][: limit - len(picked)])
    return picked


def saturated(region: RegionData, within: Callable[[float, float], bool] | None = None) -> list[dict]:
    items = []
    for bid, frame in region.scores.items():
        f = frame
        if within:
            f = keep_within(f, within)
        if f.empty:
            continue
        cell = (f["gap"] / f["expected_count"].clip(lower=1.0)).idxmin()
        r = f.loc[cell]
        if r["gap"] > -1:
            continue
        bt = region.business_types[bid]
        items.append(
            {
                "id": f"avoid:{bid}:{cell}",
                "business_id": bid,
                "business_name": bt["name"],
                "area_name": r["area_name"],
                "h3_index": cell,
                "centroid": (round(r["lon"], 6), round(r["lat"], 6)),
                "expected_count": round(float(r["expected_count"]), 2),
                "existing_count": int(round(r["existing_count"])),
                "gap": round(float(r["gap"]), 2),
                "note": f"{int(round(r['existing_count']))} already operate where similar areas support about "
                f"{r['expected_count']:.1f}.",
                "_rel": float(r["gap"] / max(r["expected_count"], 1.0)),
            }
        )
    items.sort(key=lambda i: i["_rel"])
    for i in items:
        i.pop("_rel")
    return items[:3]


def mark_same_name(avoid: list[dict], recommendations: list[dict]) -> None:
    """A crowded spot named like a recommended one (two blocks of one kelurahan) reads as "open a barbershop in
    Kedungdoro" next to "avoid barbershops in Kedungdoro". Say in its note which lead it shares the name with and
    how far apart they are, and keep both facts on the item for the narrative."""
    for a in avoid:
        twin = next(
            (
                r
                for r in recommendations
                if r["business_id"] == a["business_id"] and r["area_name"] == a["area_name"] and r.get("rank")
            ),
            None,
        )
        if twin is None:
            continue
        km = round(haversine_km(a["centroid"][1], a["centroid"][0], twin["centroid"][1], twin["centroid"][0]), 1)
        a["same_name_as"] = {"rank": twin["rank"], "distance_km": km}
        a["note"] += f" A different spot from #{twin['rank']} in {a['area_name']}, {km:g} km away."


# ------------------------------------------------------------------ Ground-truth calibration & field survey
OVERRIDE_KEYS = (
    "initial_capital_idr",
    "monthly_rent_idr",
    "staff_monthly_idr",
    "other_monthly_costs_idr",
    "avg_ticket_idr",
    "gross_margin_pct",
    "payback_months",
    "owner_income_idr",
)


def apply_break_even_overrides(
    defaults: dict,
    overrides: BreakEvenOverrides | dict | None = None,
    actual_rent_idr: float | None = None,
) -> dict:
    """Return a copy of break-even inputs with user slider edits and surveyed rent applied."""
    out = dict(defaults)
    meta = dict(defaults.get("assumptions_meta", {}))
    ov = overrides.model_dump(exclude_none=True) if isinstance(overrides, BreakEvenOverrides) else (overrides or {})
    for key in OVERRIDE_KEYS:
        val = ov.get(key)
        if val is not None:
            out[key] = float(val)
            meta[key] = "user adjusted"
    if actual_rent_idr is not None:
        out["monthly_rent_idr"] = float(actual_rent_idr)
        meta["monthly_rent_idr"] = "field verified"
    out["assumptions_meta"] = meta
    return out


def build_field_context(
    region: RegionData,
    business_id: str,
    cell: str,
    budget_idr: float,
    profile: UserProfile,
    home: LngLat | None = None,
) -> dict | None:
    """Spot-specific competitors, nearby anchors, and a tailored field-survey checklist."""
    item = build_item(region, business_id, cell, budget_idr, profile, home=home)
    if item is None:
        return None
    radius = int(round(item["catchment_radius_m"]))
    nearest = nearest_competitors(region, business_id, cell, radius, limit=8)
    near_anchors = anchors_near(region, cell)
    anchor_groups = [{"type": t, "count": len(names), "names": names[:4]} for t, names in near_anchors.items() if names]
    short = region.business_types[business_id]["short_name"].lower()
    existing = item["scores"]["existing_count"]
    rent_str = fmt_idr(item["break_even_defaults"]["monthly_rent_idr"])

    checklist: list[dict] = []
    if nearest:
        top_comp = nearest[0]
        checklist.append(
            {
                "id": "verify-mapped-rivals",
                "category": "competitors",
                "title": f"Verify {existing} mapped {short} business{'' if existing == 1 else 'es'} within {radius} m",
                "detail": (
                    f"Nearest mapped is {top_comp['name']} (~{top_comp['distance_m']} m). "
                    "Mark any that have permanently closed."
                ),
            }
        )
    checklist.append(
        {
            "id": "count-unmapped-rivals",
            "category": "competitors",
            "title": f"Count unmapped or home-based {short} shops within {radius} m",
            "detail": (
                "Open maps often miss home-based MSMEs and alley kiosks. "
                "Walk side streets and add the count below."
            ),
        }
    )

    if near_anchors.get("campus") and business_id in STUDENT_DRIVEN:
        campus_name = near_anchors["campus"][0]
        checklist.append(
            {
                "id": "check-campus-seasonality",
                "category": "demand",
                "title": f"Check weekday vs. break-period traffic near {campus_name}",
                "detail": (
                    "Student-driven demand dips during semester breaks; "
                    "confirm whether nearby households keep traffic steady."
                ),
            }
        )
    elif near_anchors.get("office") or near_anchors.get("market") or near_anchors.get("station"):
        lead_anchor = (near_anchors.get("office") or near_anchors.get("market") or near_anchors.get("station"))[0]
        checklist.append(
            {
                "id": "check-anchor-hours",
                "category": "demand",
                "title": f"Observe peak vs. off-peak hours around {lead_anchor}",
                "detail": "Check 20 minutes of foot and motorbike flow during both weekday peak and weekend hours.",
            }
        )
    elif item["break_even_defaults"]["catchment_population"] == 0:
        checklist.append(
            {
                "id": "check-passing-traffic",
                "category": "demand",
                "title": "Measure worker and passing-road traffic",
                "detail": (
                    f"No residents are mapped within {radius} m, so customers must come "
                    "from commuters or nearby workplaces."
                ),
            }
        )
    else:
        checklist.append(
            {
                "id": "check-foot-traffic",
                "category": "demand",
                "title": f"Observe street traffic and visibility in {item['area_name']}",
                "detail": (
                    "Check road width, motorbike parking space, and peak morning/evening activity "
                    "along your target street."
                ),
            }
        )

    own_premises = item["break_even_defaults"]["monthly_rent_idr"] == 0
    if own_premises:
        # Nobody asks a landlord about their own shop; what can still stop them is the building itself.
        checklist.append(
            {
                "id": "check-own-premises",
                "category": "rent",
                "title": "Check that your own place is ready for this business",
                "detail": "Electricity capacity, water and drainage, motorbike parking, and permission from the owner or neighbors.",
            }
        )
    else:
        checklist.append(
            {
                "id": "verify-actual-rent",
                "category": "rent",
                "title": f"Ask 2–3 nearby kiosks/ruko for actual monthly rent (model assumes {rent_str})",
                "detail": "Confirm deposit terms (annual vs. monthly), electricity/water access, and renovation costs.",
            }
        )
    checklist.append(
        {
            "id": "verify-gistaru-zoning",
            "category": "permit",
            "title": f"Verify RDTR zoning for KBLI {item['permit']['kbli_code']} on GISTARU",
            "detail": (
                "Digital RDTR could not be verified automatically. "
                f"Confirm commercial/mixed-use zoning before {'you spend on the fit-out' if own_premises else 'signing a lease'}."
            ),
            "action_url": item["permit"]["gistaru_url"],
        }
    )
    for idx, req_item in enumerate(item["permit"]["special_requirements"]):
        checklist.append(
            {
                "id": f"special-req-{idx + 1}",
                "category": "permit",
                "title": f"Check special requirement #{idx + 1}",
                "detail": req_item["text"],
                **({"action_url": req_item["source_url"]} if req_item.get("source_url") else {}),
            }
        )

    return {
        "h3_index": cell,
        "business_id": business_id,
        "area_name": item["area_name"],
        "catchment_radius_m": radius,
        "nearest_competitors": nearest,
        "nearby_anchors": anchor_groups,
        "checklist": checklist,
    }


VERDICT_LABELS = {
    "en": {
        "go": "Go — field numbers support moving forward",
        "caution": "Proceed with caution — verify remaining items",
        "reconsider": "Reconsider — field reality narrows or blocks this spot",
    },
    "id": {
        "go": "Layak Lanjut — fakta lapangan mendukung",
        "caution": "Lanjut dengan Catatan — cek risiko tersisa",
        "reconsider": "Pertimbangkan Ulang — celah tertutup atau terkendala",
    },
}


def calibrate_spot(
    region: RegionData,
    business_id: str,
    cell: str,
    budget_idr: float,
    profile: UserProfile,
    findings: FieldFindings,
    overrides: BreakEvenOverrides | None = None,
    home: LngLat | None = None,
    language: str = "en",
) -> dict | None:
    """Deterministically recompute supply gap, break-even target, and verdict using ground-truth findings."""
    item = build_item(region, business_id, cell, budget_idr, profile, home=home)
    if item is None:
        return None
    basis = ranking_basis(profile)
    s = item["scores"]
    spread = s.get("peer_spread")
    raw_existing = int(s["existing_count"])
    closed_count = min(raw_existing, len(set(findings.closed_competitor_ids)))
    extra = int(findings.extra_unmapped_competitors)
    adjusted_existing = max(0, raw_existing - closed_count + extra)

    expected = float(s["expected_count"])
    raw_gap = round(float(s["gap"]), 2)
    adjusted_gap = round(expected - adjusted_existing, 2)
    adj_median = round(float(spread["median"]) - adjusted_existing, 2) if spread else None
    adj_q25 = round(float(spread["q25"]) - adjusted_existing, 2) if spread else None
    raw_ranked = round(ranked_gap(item, basis), 2)
    if basis == "conservative" and adj_q25 is not None:
        adjusted_ranked = adj_q25
    elif basis == "median" and adj_median is not None:
        adjusted_ranked = adj_median
    else:
        adjusted_ranked = adjusted_gap

    defaults = item["break_even_defaults"]
    effective_be = apply_break_even_overrides(defaults, overrides, findings.actual_monthly_rent_idr)
    raw_per_day = math.ceil(required_customers_per_day(defaults))
    adj_required = required_customers_per_day(effective_be)
    adj_per_day = math.ceil(adj_required)
    pop = int(round(effective_be["catchment_population"]))
    # Same basis as the finance tab and the plan (before rounding up), so one spot has one share everywhere.
    adj_share = round(adj_required / pop * 100, 2) if pop > 0 else None

    reasons: list[str] = []
    blockers = 0
    cautions = 0

    if findings.zoning_check == "restricted":
        blockers += 1
        reasons.append(
            "Zonasi RDTR tercatat terbatas/dilarang di GISTARU — jangan menandatangani sewa sebelum ada kejelasan izin."
            if language == "id"
            else "GISTARU zoning check marked this spot as restricted — do not sign a lease without formal clearance."
        )
    elif findings.zoning_check == "allowed":
        reasons.append(
            "Zonasi RDTR sudah dikonfirmasi diizinkan melalui cek lapangan/GISTARU."
            if language == "id"
            else "RDTR zoning confirmed as allowed during field verification."
        )
    else:
        cautions += 1
        reasons.append(
            "Zonasi RDTR di GISTARU belum dikonfirmasi."
            if language == "id"
            else "RDTR zoning on GISTARU has not been confirmed yet."
        )

    # Said as a count next to the person's own count, like frontend/src/lib/calibration.ts.
    typical = f"{ranked_expected(item, basis):.1f}"
    if extra > 0 or closed_count > 0:
        if adjusted_ranked <= 0:
            blockers += 1
            reasons.append(
                f"Kamu menghitung {adjusted_existing} pesaing aktif (di peta {raw_existing}), sedangkan area mirip "
                f"punya sekitar {typical}. Di sini pasarnya sudah terisi."
                if language == "id"
                else f"You counted {adjusted_existing} active rivals ({raw_existing} on the map); similar areas have "
                f"about {typical}. The market here is already served."
            )
        elif adjusted_ranked < 0.75:
            cautions += 1
            reasons.append(
                f"Kamu menghitung {adjusted_existing} pesaing aktif (di peta {raw_existing}), hampir sama dengan "
                f"area mirip (sekitar {typical}). Bedanya tipis."
                if language == "id"
                else f"You counted {adjusted_existing} active rivals ({raw_existing} on the map), close to what "
                f"similar areas have (about {typical}). The margin is thin."
            )
        else:
            reasons.append(
                f"Dengan {adjusted_existing} pesaing aktif, tempat ini masih lebih longgar daripada area mirip "
                f"(sekitar {typical})."
                if language == "id"
                else f"With {adjusted_existing} active rivals, this spot still has fewer than similar areas "
                f"(about {typical})."
            )
    elif adjusted_ranked <= 0:
        blockers += 1
        reasons.append(
            f"Sudah ada {adjusted_existing} pesaing, sama atau lebih banyak daripada area mirip (sekitar {typical})."
            if language == "id"
            else f"{adjusted_existing} rivals are already here, as many as similar areas or more (about {typical})."
        )
    elif adjusted_ranked < 0.75:
        cautions += 1
        reasons.append(
            f"Bedanya dengan area mirip tipis ({adjusted_existing} di sini, sekitar {typical} di sana): satu pesaing "
            "rumahan yang belum tercatat sudah menutupnya."
            if language == "id"
            else f"The difference with similar areas is thin ({adjusted_existing} here, about {typical} there): one "
            "unmapped rival would close it."
        )

    rent_changed = effective_be["monthly_rent_idr"] != defaults["monthly_rent_idr"]
    eff_rent_s = fmt_idr(effective_be["monthly_rent_idr"], "id" if language == "id" else "en")
    if rent_changed or adj_per_day != raw_per_day:
        share_id = f" ({adj_share:.2f}% dari {pop:,} penduduk sekitar)." if adj_share is not None else "."
        share_en = f" ({adj_share:.2f}% of {pop:,} nearby residents)." if adj_share is not None else "."
        if language == "id":
            # Only the rent gets the blame for a change the rent made.
            lead = f"Dengan sewa {eff_rent_s}/bln" if rent_changed else "Dengan angka yang kamu ubah"
            move = f"berubah dari {raw_per_day} menjadi" if adj_per_day != raw_per_day else "tetap"
            reasons.append(f"{lead}, target balik modal {move} {adj_per_day} pelanggan/hari{share_id}")
        else:
            lead = f"At {eff_rent_s}/mo rent" if rent_changed else "With the figures you changed"
            move = f"shifts from {raw_per_day} to" if adj_per_day != raw_per_day else "stays at"
            reasons.append(f"{lead}, break-even {move} {adj_per_day} customers/day{share_en}")

    rad_i = int(item["catchment_radius_m"])
    if adj_share is not None and adj_share > 4.0:
        blockers += 1
        reasons.append(
            f"Target {adj_per_day} pelanggan/hari ({adj_share:.2f}% penduduk radius {rad_i} m) "
            "terlalu berat untuk UMKM baru."
            if language == "id"
            else f"Needing {adj_per_day} customers/day ({adj_share:.2f}% of residents within {rad_i} m) "
            "is steep for a new MSME."
        )
    elif adj_share is not None and adj_share > 2.0:
        cautions += 1
        reasons.append(
            f"Target {adj_per_day} pelanggan/hari ({adj_share:.2f}% penduduk sekitar) "
            "butuh lokasi pinggir jalan utama atau harga/margin lebih sehat."
            if language == "id"
            else f"Target of {adj_per_day} customers/day ({adj_share:.2f}% of nearby residents) "
            "needs strong street visibility or tighter costs."
        )

    fit_lbl = item["user_fit"]["level"].replace("_", " ")
    if item["user_fit"]["level"] != "good_fit":
        cautions += 1
        reasons.append(
            f"Kecocokan profil masih '{fit_lbl}' — cek syarat keahlian/izin khusus."
            if language == "id"
            else f"Personal fit is {fit_lbl} — account for skill, time, or licensing conditions."
        )

    verdict = "reconsider" if blockers > 0 else ("caution" if cautions > 0 else "go")
    lang_key = "id" if language == "id" else "en"
    label = VERDICT_LABELS[lang_key][verdict]

    if lang_key == "id":
        pop_part = f" ({adj_share:.2f}% dari {pop:,} penduduk)." if adj_share is not None else "."
        synth_text = (
            f"Hasil survei lapangan untuk {business_label(business_id, item['business_name'], True)} di "
            f"{item['area_name']}: {label}. "
            f"Dengan {adjusted_existing} pesaing aktif "
            f"(awal {raw_existing} di peta, +{extra} rumahan, −{closed_count} tutup) "
            f"sedangkan area mirip punya sekitar {typical}. "
            f"Dengan sewa {eff_rent_s}/bulan, usaha ini butuh sekitar {adj_per_day} pelanggan/hari{pop_part}"
        )
    else:
        pop_part = f" ({adj_share:.2f}% of {pop:,} nearby residents)." if adj_share is not None else "."
        synth_text = (
            f"Field calibration for {item['business_name']} in {item['area_name']}: {label}. "
            f"With {adjusted_existing} active competitors "
            f"({raw_existing} mapped, +{extra} unmapped, −{closed_count} closed) "
            f"where similar areas have about {typical}. "
            f"At {eff_rent_s}/month rent, this requires about {adj_per_day} customers/day{pop_part}"
        )

    if lang_key == "id":
        reasons = [id_numbers(r) for r in reasons]
        synth_text = id_numbers(synth_text)

    return {
        "h3_index": cell,
        "business_id": business_id,
        "area_name": item["area_name"],
        "raw_existing": raw_existing,
        "closed_mapped_count": closed_count,
        "extra_unmapped_competitors": extra,
        "adjusted_existing": adjusted_existing,
        "expected_count": round(expected, 2),
        "raw_gap": raw_gap,
        "adjusted_gap": adjusted_gap,
        "ranking_basis": basis,
        "raw_ranked_gap": raw_ranked,
        "adjusted_ranked_gap": adjusted_ranked,
        "adjusted_gap_median": adj_median,
        "adjusted_gap_q25": adj_q25,
        "effective_rent_idr": float(effective_be["monthly_rent_idr"]),
        "raw_customers_per_day": raw_per_day,
        "adjusted_customers_per_day": adj_per_day,
        "raw_opportunity_score": opportunity_for_item(region, item, budget_idr, profile, basis)["score"],
        "adjusted_opportunity_score": opportunity_for_item(
            region, item, budget_idr, profile, basis, break_even=effective_be, existing=adjusted_existing
        )["score"],
        "catchment_population": pop,
        "adjusted_share_pct": adj_share,
        "zoning_check": findings.zoning_check,
        "verdict": verdict,
        "verdict_label": label,
        "reasons": reasons,
        "synthesis": {
            "text": synth_text,
            "citations": [{"step_id": "calibration", "label": "Field calibration math"}],
            "flagged_numbers": [],
            "origin": "template",
        },
    }


def inspect_area_by_name(
    region: RegionData,
    area_query: str,
    business_id: str | None,
    budget_idr: float,
    profile: UserProfile,
    home: LngLat | None = None,
    max_distance_km: float | None = None,
) -> dict:
    """Look up a named area (kelurahan/kecamatan) and explain why it did or did not rank."""
    q = area_query.strip().lower()
    basis = ranking_basis(profile)
    # Collect candidate cells matching area_name, kelurahan, or kecamatan
    any_frame = next(iter(region.scores.values()))
    matched_cells: list[str] = []
    for cell, r in any_frame.iterrows():
        area_l = str(r["area_name"]).lower()
        kel_l = (
            str(region.cells.loc[cell, "kelurahan"]).lower()
            if cell in region.cells.index and "kelurahan" in region.cells.columns
            else ""
        )
        kec_l = (
            str(region.cells.loc[cell, "kecamatan"]).lower()
            if cell in region.cells.index and "kecamatan" in region.cells.columns
            else ""
        )
        if q in area_l or q in kel_l or q in kec_l:
            matched_cells.append(cell)

    if not matched_cells:
        sample = sorted({str(n) for n in any_frame["area_name"].dropna().unique()})[:10]
        return {
            "found": False,
            "query": area_query,
            "city": region.city["name"],
            "sample_areas": sample,
        }

    scoped_bids = (
        [business_id]
        if business_id and business_id in region.scores
        else [
            bid
            for bid, bt in region.business_types.items()
            if budget_idr <= 0 or bt["capital_idr"]["min"] <= budget_idr
        ]
    )
    if not scoped_bids:
        scoped_bids = list(region.scores)

    best_entry: dict | None = None
    best_score = -1e9
    for bid in scoped_bids:
        frame = region.scores[bid]
        sub = frame.loc[frame.index.intersection(matched_cells)]
        if sub.empty:
            continue
        gaps = frame_gap(sub, basis).fillna(sub["gap"])
        top_cell = gaps.idxmax()
        row = sub.loc[top_cell]
        g = float(gaps.loc[top_cell])
        if g > best_score:
            best_score = g
            dist_home = (
                round(haversine_km(home[1], home[0], float(row["lat"]), float(row["lon"])), 1)
                if home is not None
                else None
            )
            reasons: list[str] = []
            reasons_id: list[str] = []
            if not bool(row["eligible"]):
                reasons.append(
                    f"The demand score is {demand_score(row['feasibility_percentile'])}/100, below the "
                    f"{FEASIBILITY_THRESHOLD_PCT} a spot needs to be recommended."
                )
                reasons_id.append(f"Skornya di bawah {FEASIBILITY_THRESHOLD_PCT}, batas minimal rekomendasi.")
            if g <= MIN_GAP:
                ex_i = int(round(row["existing_count"]))
                exp_f = float(row["expected_count"])
                reasons.append(f"With {ex_i} shops against about {exp_f:.1f} it is already as full as similar areas.")
                reasons_id.append("Jumlah pesaingnya sudah hampir sama atau lebih banyak dari area mirip.")
            if dist_home is not None and max_distance_km is not None and dist_home > max_distance_km:
                reasons.append(
                    f"Distance from your home pin is {dist_home} km, beyond your {max_distance_km} km filter."
                )
                reasons_id.append(f"Jaraknya {dist_home} km dari pinmu, di luar batas {max_distance_km} km.")
            if (
                region.business_types[bid]["pattern"]["initial"] == "clustered"
                and int(round(row["existing_count"])) < 1
            ):
                reasons.append("Clustered business type with 0 existing peers mapped here (needs an active cluster).")
                reasons_id.append("Usaha ini biasanya hidup di kawasan yang sudah ramai, dan di sini belum ada satu pun.")
            if basis == "conservative" and row["confidence_level"] == "low":
                reasons.append("Excluded by low-risk conservative filter because local data confidence is low.")
                reasons_id.append("Data di sini tipis, jadi disaring karena kamu pilih risiko rendah.")
            if not reasons:
                reasons.append(
                    "It qualifies, but other areas in the city score higher on the index."
                )
                reasons_id.append("Sebenarnya lolos, tapi area lain di kota ini indeksnya lebih tinggi.")

            best_entry = {
                "found": True,
                "query": area_query,
                "matched_cell_count": len(matched_cells),
                "area_name": str(row["area_name"]),
                "h3_index": top_cell,
                "centroid": (round(float(row["lon"]), 6), round(float(row["lat"]), 6)),
                "business_id": bid,
                "business_name": region.business_types[bid]["name"],
                "feasibility": demand_score(row["feasibility_percentile"]),
                "feasibility_percentile": demand_score(row["feasibility_percentile"]),
                "eligible": bool(row["eligible"]),
                "expected_count": round(float(row["expected_count"]), 2),
                "existing_count": int(round(row["existing_count"])),
                "gap": round(float(row["gap"]), 2),
                "ranked_gap": round(g, 2),
                "ranking_basis": basis,
                "confidence_level": str(row["confidence_level"]),
                "distance_from_home_km": dist_home,
                "why_status": reasons,
                "why_status_id": reasons_id,
            }
    return best_entry or {"found": False, "query": area_query, "city": region.city["name"]}


def alternatives_at_cell(
    region: RegionData,
    cell: str,
    budget_idr: float,
    profile: UserProfile,
    home: LngLat | None = None,
) -> dict | None:
    """Rank every scored business type at a single H3 cell so the user can pivot businesses at a liked spot."""
    basis = ranking_basis(profile)
    rows: list[dict] = []
    tiers: dict[str, int] = {}
    area_name: str | None = None
    centroid: LngLat | None = None
    for bid in region.business_types:
        item = build_item(region, bid, cell, budget_idr, profile, home=home)
        if item is None:
            continue
        area_name = item["area_name"]
        centroid = item["centroid"]
        g = round(ranked_gap(item, basis), 2)
        per_day = math.ceil(required_customers_per_day(item["break_even_defaults"]))
        opportunity = opportunity_for_item(region, item, budget_idr, profile, basis)
        tiers[bid] = fit_rank(item["user_fit"])
        rows.append(
            {
                "business_id": bid,
                "business_name": item["business_name"],
                "opportunity_score": opportunity["score"],
                "feasibility": item["scores"]["feasibility"],
                "expected_count": item["scores"]["expected_count"],
                "existing_count": item["scores"]["existing_count"],
                "gap": item["scores"]["gap"],
                "ranked_gap": g,
                "user_fit": item["user_fit"]["level"],
                "fit_summary": item["user_fit"]["reasons"][0] if item["user_fit"]["reasons"] else "",
                "required_customers_per_day": per_day,
                "permit_risk": item["permit"]["risk_level"],
                "capital_min_idr": region.business_types[bid]["capital_idr"]["min"],
            }
        )
    if not rows:
        return None
    rows.sort(key=lambda r: (tiers[r["business_id"]], -r["opportunity_score"], -r["ranked_gap"], r["business_id"]))
    return {
        "h3_index": cell,
        "area_name": area_name,
        "centroid": centroid,
        "ranking_basis": basis,
        "alternatives": rows,
    }


# ------------------------------------------------------------------ Smart local place search
ANCHOR_KIND_LABEL = {
    "campus": "Campus",
    "station": "Transit station",
    "hospital": "Hospital",
    "market": "Market",
    "mall": "Mall",
    "office": "Office / hub",
    "school": "School",
    "puskesmas": "Puskesmas",
    "clinic": "Clinic",
    "hotel": "Hotel",
    "attraction": "Landmark",
}

_SEARCH_CACHE: dict[str, list[dict]] = {}
# Anchors outside the city stay searchable within this many H3 rings of a city cell (about 3 km at res 9),
# ranked below every place in the city that matches as well.
SEARCH_BORDER_RINGS = 10
SEARCH_OUTSIDE_PENALTY = 35.0
SEARCH_FUZZY_MIN_CHARS = 4
SEARCH_FUZZY_MIN_RATIO = 0.8


FEATURED_GAP_CAP = 5.0  # one very empty cell should not make a whole district look like the best place to start


def featured_areas(region: RegionData, limit: int = 5) -> list[dict]:
    """The districts (kecamatan) where most open business room sits, for example prompts and quick picks.

    Sums the open gap (capped per cell) over every cell that may be recommended for any business type, per
    kecamatan, so a district ranks high when many ideas have room there, not when it is merely big or dense.
    Each entry names its busiest kelurahan and sits at the gap-weighted centre of those cells, so a click
    lands where the opportunities are rather than on the district's geometric middle."""
    cached = region.cache.get("featured_areas")
    if cached is not None:
        return cached[:limit]
    if "kecamatan" not in region.cells.columns:
        region.cache["featured_areas"] = []
        return []
    parts = []
    for bid in region.business_types:
        cand = candidates(region, bid, "mean")
        if cand.empty:
            continue
        parts.append(
            pd.DataFrame(
                {
                    "gap": cand["_rank_gap"].clip(upper=FEATURED_GAP_CAP).to_numpy(),
                    "lat": cand["lat"].to_numpy(),
                    "lon": cand["lon"].to_numpy(),
                    "bid": bid,
                },
                index=cand.index,
            )
        )
    if not parts:
        region.cache["featured_areas"] = []
        return []
    pairs = pd.concat(parts).join(region.cells[["kecamatan", "kelurahan"]], how="left")
    pairs = pairs[pairs["kecamatan"].map(lambda v: isinstance(v, str) and bool(v.strip()))]
    out: list[dict] = []
    for kec, grp in sorted(pairs.groupby("kecamatan"), key=lambda kv: (-kv[1]["gap"].sum(), kv[0])):
        weight = grp["gap"].to_numpy()
        lat = float((grp["lat"] * weight).sum() / weight.sum())
        lon = float((grp["lon"] * weight).sum() / weight.sum())
        kel = grp.groupby("kelurahan")["gap"].sum().sort_values(ascending=False)
        out.append(
            {
                "name": str(kec),
                "kelurahan": str(kel.index[0]) if len(kel) else None,
                "position": (round(lon, 6), round(lat, 6)),
                "open_spots": int(grp.index.nunique()),
                "business_types": int(grp["bid"].nunique()),
            }
        )
    region.cache["featured_areas"] = out
    return out[:limit]


def _place_index(region: RegionData) -> list[dict]:
    """Build a cached search index of districts, kelurahan, kecamatan, and landmarks for one city."""
    cached = _SEARCH_CACHE.get(region.id)
    if cached is not None:
        return cached

    entries: list[dict] = []
    seen: set[tuple[str, str]] = set()
    res = region.city["h3_resolution"]

    def add(entry_id: str, name: str, kind: str, subtitle: str, lon: float, lat: float, boost: float) -> None:
        clean = str(name or "").strip()
        if not clean or clean.lower() == "unnamed":
            return
        dedupe_key = (clean.lower(), f"{kind}:{subtitle}" if kind == "kelurahan" else kind)
        if dedupe_key in seen:
            return
        seen.add(dedupe_key)
        entries.append(
            {
                "id": entry_id,
                "name": clean,
                "kind": kind,
                "subtitle": subtitle,
                "position": (round(float(lon), 6), round(float(lat), 6)),
                "h3_index": h3.latlng_to_cell(float(lat), float(lon), res),
                "_norm": clean.lower(),
                "_boost": boost,
            }
        )

    # 1. City area_names (curated districts)
    for idx, area in enumerate(region.city.get("area_names", [])):
        pos = area["position"]
        add(f"area:{idx}", area["name"], "area", f"District · {region.city['name']}", pos[0], pos[1], 12.0)

    # 2. Kecamatan & kelurahan centroids from cells frame
    any_frame = next(iter(region.scores.values()))
    joined = any_frame[["lat", "lon", "area_name"]].join(
        region.cells[[c for c in ("kecamatan", "kelurahan") if c in region.cells.columns]], how="left"
    )
    if "kecamatan" in joined.columns:
        for kec, grp in joined.dropna(subset=["kecamatan"]).groupby("kecamatan"):
            add(
                f"kec:{kec}",
                str(kec),
                "kecamatan",
                f"Kecamatan · {region.city['name']}",
                float(grp["lon"].mean()),
                float(grp["lat"].mean()),
                10.0,
            )
    if "kelurahan" in joined.columns:
        keys = ["kelurahan"] + (["kecamatan"] if "kecamatan" in joined.columns else [])
        for names, grp in joined.dropna(subset=keys).groupby(keys):
            kel = names[0]
            kec_label = str(names[1]) if len(names) > 1 else region.city["name"]
            add(
                f"kel:{kec_label}:{kel}",
                str(kel),
                "kelurahan",
                f"Kelurahan · {kec_label}",
                float(grp["lon"].mean()),
                float(grp["lat"].mean()),
                8.0,
            )

    # 3. Anchors (campuses, stations, hospitals, markets, malls, offices, etc.). The pipeline keeps anchors
    # beyond the city line because they count toward catchments of border cells; search shows the ones
    # just across it (a campus on the border) marked as outside, and drops the rest.
    inside = set(region.cells.index[region.cells["kecamatan"].notna()]) if "kecamatan" in region.cells else set()
    inside = inside or set(region.cells.index)
    home_city = region.city["name"].lower().removeprefix("kota ").removeprefix("kabupaten ")

    def bare(text: str) -> str:
        return " ".join(w for w in text.lower().split() if w != home_city)

    # A place pinned across the border that has the name of one in the city is a wrong pin, not a second place
    # ("Tunjungan Plaza Surabaya" near Sidoarjo).
    in_city_names = {
        bare(a.name) for a in region.anchors.itertuples(index=False) if isinstance(a.name, str) and a.h3_index in inside
    }
    for a in region.anchors.sort_values("weight", ascending=False).itertuples(index=False):
        name = a.name if isinstance(a.name, str) else ""
        if not name or name.lower() == "unnamed":
            continue
        kind = str(a.anchor_type)
        label = ANCHOR_KIND_LABEL.get(kind, kind.replace("_", " ").title())
        boost = 11.0 if bool(getattr(a, "on_map", False)) else 6.0
        cell = h3.latlng_to_cell(float(a.lat), float(a.lon), res)
        if cell not in inside:
            if inside.isdisjoint(h3.grid_disk(cell, SEARCH_BORDER_RINGS)) or bare(name) in in_city_names:
                continue
            label = f"{label} · outside {region.city['name']}"
            boost -= SEARCH_OUTSIDE_PENALTY
        add(f"anchor:{a.anchor_id}", name, kind, label, float(a.lon), float(a.lat), boost + min(float(a.weight), 5.0))

    _SEARCH_CACHE[region.id] = entries
    return entries


def _fuzzy_ratio(matcher: difflib.SequenceMatcher, query: str, name: str) -> float:
    """Best similarity between the query and the name, or any run of as many words in it ("wonokrmo"
    against "Halte Jl. Wonokromo" compares with "wonokromo"). Below SEARCH_FUZZY_MIN_RATIO it is 0.

    `matcher` already holds the query as its second sequence, whose index SequenceMatcher builds once.
    """
    words = name.split()
    width = len(query.split())
    candidates = {name} | {" ".join(words[i : i + width]) for i in range(max(len(words) - width + 1, 1))}
    best = 0.0
    for cand in candidates:
        floor = max(best, SEARCH_FUZZY_MIN_RATIO)
        # The length bound and quick_ratio() both cap ratio() from above: most names fail one of them
        # and never pay for the full match.
        if 2 * min(len(query), len(cand)) / (len(query) + len(cand)) < floor:
            continue
        matcher.set_seq1(cand)
        if matcher.quick_ratio() < floor:
            continue
        best = max(best, matcher.ratio())
    return best


def search_places(region: RegionData, query: str = "", limit: int = 8) -> list[dict]:
    """Instant local autocomplete across districts, kelurahan/kecamatan, campuses, markets, and transit hubs."""
    index = _place_index(region)
    q = query.strip().lower()
    if not q:
        featured = sorted(index, key=lambda e: (-e["_boost"], e["name"]))[:limit]
        return [{k: v for k, v in e.items() if not k.startswith("_")} for e in featured]

    tokens = [t for t in q.split() if t]
    scored: list[tuple[float, dict]] = []
    misses: list[dict] = []
    for e in index:
        norm = e["_norm"]
        sub = e["subtitle"].lower()
        if norm == q:
            score = 100.0 + e["_boost"]
        elif norm.startswith(q):
            score = 80.0 + e["_boost"]
        elif q in norm:
            score = 60.0 + e["_boost"]
        elif all(t in norm or t in sub for t in tokens):
            score = 40.0 + e["_boost"]
        else:
            misses.append(e)
            continue
        scored.append((score, e))

    # Typos ("wonokrmo"): only when the exact matches leave room, and only for queries long enough that a
    # near miss still means something.
    if len(scored) < limit and len(q) >= SEARCH_FUZZY_MIN_CHARS:
        matcher = difflib.SequenceMatcher(None, autojunk=False)
        matcher.set_seq2(q)
        for e in misses:
            ratio = _fuzzy_ratio(matcher, q, e["_norm"])
            if ratio >= SEARCH_FUZZY_MIN_RATIO:
                scored.append((ratio * 30.0 + e["_boost"] * 0.5, e))

    scored.sort(key=lambda pair: (-pair[0], len(pair[1]["name"]), pair[1]["name"]))
    return [{k: v for k, v in e.items() if not k.startswith("_")} for _, e in scored[:limit]]


# ------------------------------------------------------------------ Service Desert (Gurun Layanan)
# What a neighbourhood misses when it is not there. Salons, tutoring or phone counters can still be scanned one by
# one, but "all essential services" must not answer with them.
ESSENTIAL_DESERT_TYPES = ("pharmacy", "grocery", "laundry", "moto_repair", "barbershop")
DESERT_MIN_DEMAND = 50.0  # city percentile: an empty area with little demand is quiet, not underserved
DESERT_MIN_RESIDENTS = 1200


def nearest_provider_distance_m(region: RegionData, business_id: str, cell: str) -> int | None:
    """Distance in metres from `cell` to the closest mapped business of `business_id` anywhere in the city."""
    poi = region.poi[region.poi["business_id"] == business_id]
    if poi.empty:
        return None
    lat, lon = h3.cell_to_latlng(cell)
    best_km = min(haversine_km(lat, lon, float(p.lat), float(p.lon)) for p in poi.itertuples(index=False))
    return round(best_km * 1000)


def service_desert_cells(
    region: RegionData,
    business_id: str,
    limit: int = 5,
    min_sep_km: float = 1.2,
    within: Callable[[float, float], bool] | None = None,
    min_residents: int = DESERT_MIN_RESIDENTS,
) -> list[str]:
    """Populated neighborhoods with ZERO mapped providers inside catchment and meaningful expected demand."""
    frame = region.scores.get(business_id)
    if frame is None:
        return []
    cand = frame[
        (frame["existing_count"] == 0)
        & (frame["expected_count"] >= 0.5)
        & (frame["feasibility_percentile"] >= DESERT_MIN_DEMAND)
    ]
    if within:
        cand = keep_within(cand, within)
    dense = cand[cand["catchment_residents"] >= min_residents]
    cand = dense if not dense.empty else cand[cand["catchment_residents"] > 0]
    if cand.empty:
        return []

    ranked = cand.assign(_desert_score=cand["catchment_residents"] * cand["expected_count"]).sort_values(
        "_desert_score", ascending=False
    )
    picked: list[tuple[str, float, float]] = []
    for cell, r in ranked.iterrows():
        if len(picked) >= limit:
            break
        if any(haversine_km(r["lat"], r["lon"], la, ln) < min_sep_km for _, la, ln in picked):
            continue
        picked.append((cell, r["lat"], r["lon"]))
    return [c for c, _, _ in picked]


# ------------------------------------------------------------------ Cross-city benchmark
def compare_cities(
    regions: dict[str, RegionData],
    business_id: str | None,
    budget_idr: float,
    profile: UserProfile,
    city_ids: list[str] | None = None,
) -> dict:
    """Compare opportunities across all built cities using identical budget, profile, and ranking basis."""
    basis = ranking_basis(profile)
    selected_ids = [cid for cid in (city_ids or list(regions)) if cid in regions]
    rows: list[dict] = []

    for cid in selected_ids:
        region = regions[cid]
        types = region.business_types
        if business_id:
            scoped = [business_id] if business_id in types else []
        else:
            scoped = [bid for bid, bt in types.items() if budget_idr <= 0 or bt["capital_idr"]["min"] <= budget_idr]

        open_cells = 0
        desert_cells = 0
        best_item: dict | None = None
        best_key = (99, 1e9)

        for bid in scoped:
            cand = candidates(region, bid, basis)
            open_cells += len(cand)
            frame = region.scores[bid]
            desert_mask = (
                (frame["existing_count"] == 0)
                & (frame["catchment_residents"] >= DESERT_MIN_RESIDENTS)
                & (frame["expected_count"] >= 0.5)
                & (frame["feasibility_percentile"] >= DESERT_MIN_DEMAND)
            )
            desert_cells += int(desert_mask.sum())
            picks = (
                top_cells(region, bid, limit=1, min_sep_km=1.2, basis=basis)
                if business_id
                else top_cells_by_opportunity(region, bid, budget_idr, profile, limit=1, min_sep_km=1.2, basis=basis)
            )
            if picks:
                item = build_item(region, bid, picks[0], budget_idr, profile)
                if item:
                    item["scores"]["opportunity"] = opportunity_for_item(region, item, budget_idr, profile, basis)
                    sort_key = (
                        (0, -ranked_gap(item, basis))
                        if business_id
                        else (fit_rank(item["user_fit"]), -opportunity_score(item))
                    )
                    if sort_key < best_key:
                        best_key = sort_key
                        best_item = item

        lead = None
        if best_item:
            per_day = math.ceil(required_customers_per_day(best_item["break_even_defaults"]))
            lead = {
                "business_id": best_item["business_id"],
                "business_name": best_item["business_name"],
                "area_name": best_item["area_name"],
                "h3_index": best_item["h3_index"],
                "feasibility": best_item["scores"]["feasibility"],
                "expected_count": best_item["scores"]["expected_count"],
                "existing_count": best_item["scores"]["existing_count"],
                "gap": best_item["scores"]["gap"],
                "ranked_gap": round(ranked_gap(best_item, basis), 2),
                "opportunity_score": opportunity_score(best_item),
                "required_customers_per_day": per_day,
            }

        rows.append(
            {
                "city_id": region.id,
                "city_name": region.city["name"],
                "readiness": region.readiness["status"],
                "population": int(region.city["population"]),
                "cell_count": int(region.city["cell_count"]),
                "open_cells": int(open_cells),
                "desert_cells": int(desert_cells),
                "top_lead": lead,
            }
        )

    rows.sort(
        key=lambda r: (
            0 if r["readiness"] == "ready" else 1,
            -(r["top_lead"]["ranked_gap"] if r["top_lead"] else -999.0),
        )
    )
    limited = [r["city_name"] for r in rows if r["readiness"] != "ready"]
    limited_clause = (
        f" Regions marked limited_data ({', '.join(limited)}) should be read as leads to verify on site."
        if limited
        else ""
    )
    note = (
        "Each city's Expected count is learned within that city alone, "
        f"so gaps compare relative headroom inside each market.{limited_clause}"
    )
    return {
        "budget_idr": float(budget_idr),
        "business_id": business_id,
        "ranking_basis": basis,
        "cities": rows,
        "note": note,
    }
