"""Business-plan figures for one spot: start-up budget, monthly costs, break-even, and customer scenarios.

Everything here is arithmetic on the spot's own break-even inputs (catalogue assumptions or the person's
slider values) and the map data around it. Nothing is a forecast: the three scenarios are customer levels
set relative to the level that pays the capital back on the person's horizon, and each one says what share
of the residents in the catchment it would take, so the reader can judge whether the street can carry it.
"""

from __future__ import annotations

import math

from app import engine
from app.schemas import UserProfile
from app.store import RegionData

# Default start-up split per business type (same table as the frontend's capital allocation): equipment and
# fit-out, then opening stock; the lease deposit is six months of rent capped at 28% of the capital, and what
# is left is working capital. All of it is an assumption the person can change.
CAPEX_SPLIT: dict[str, tuple[float, float]] = {
    "laundry": (0.44, 0.08),
    "pharmacy": (0.22, 0.42),
    "coffee_shop": (0.42, 0.14),
    "eatery": (0.34, 0.18),
    "bakery": (0.42, 0.16),
    "grocery": (0.18, 0.48),
    "barbershop": (0.44, 0.08),
    "print_copy": (0.48, 0.12),
    "moto_repair": (0.36, 0.26),
    "beauty_salon": (0.42, 0.14),
    "phone_counter": (0.24, 0.40),
    "building_supply": (0.16, 0.50),
    "digital_printing": (0.50, 0.12),
    "vehicle_wash": (0.46, 0.08),
    "tutoring": (0.32, 0.08),
    "pet_shop": (0.24, 0.40),
}
LEASE_MONTHS = 6
LEASE_CAP_SHARE = 0.28
STEP_IDR = 500_000

# Daily customers for each scenario as a multiple of the level that pays the capital back on time. They are
# "what if you get this many" rows, not forecasts: "base" is on target by construction, so its payback always
# equals the payback target. That is also why there is no ROI here; it would only restate that target.
SCENARIOS = (("conservative", 0.75), ("base", 1.0), ("optimistic", 1.3))


def _snap(value: float) -> int:
    return max(0, int(round(value / STEP_IDR) * STEP_IDR))


def _round_idr(value: float) -> int:
    """Rupiah rounded to the nearest Rp10.000: precise enough for a plan, easy to quote."""
    return int(round(value / 10_000) * 10_000)


def capital_lines(business_id: str, capital_idr: float, monthly_rent_idr: float) -> list[dict]:
    equip_share, stock_share = CAPEX_SPLIT.get(business_id, (0.36, 0.18))
    lease = 0 if monthly_rent_idr <= 0 else _snap(min(monthly_rent_idr * LEASE_MONTHS, capital_idr * LEASE_CAP_SHARE))
    equip = _snap(capital_idr * equip_share)
    stock = _snap(capital_idr * stock_share)
    working = max(0, int(capital_idr) - lease - equip - stock)
    return [
        {"id": "lease_deposit", "idr": lease},
        {"id": "equipment_fitout", "idr": equip},
        {"id": "initial_stock", "idr": stock},
        {"id": "working_capital", "idr": working},
    ]


def apply_overrides(defaults: dict, overrides: dict | None) -> dict:
    d = dict(defaults)
    for key in (*engine.OVERRIDE_KEYS, "open_days_per_month"):
        if overrides and overrides.get(key) is not None:
            d[key] = overrides[key]
    return d


def scenario_row(d: dict, customers_per_day: float, residents: float, scenario_id: str) -> dict:
    days = d["open_days_per_month"]
    revenue = customers_per_day * d["avg_ticket_idr"] * days
    gross = revenue * d["gross_margin_pct"] / 100
    operating = gross - engine.monthly_costs(d)
    capital = d["initial_capital_idr"]
    return {
        "id": scenario_id,
        "customers_per_day": int(math.ceil(customers_per_day)),
        "monthly_revenue_idr": _round_idr(revenue),
        "monthly_gross_profit_idr": _round_idr(gross),
        "monthly_operating_profit_idr": _round_idr(operating),
        "payback_months": round(capital / operating, 1) if operating > 0 and capital > 0 else None,
        "share_of_residents_pct": round(customers_per_day / residents * 100, 2) if residents > 0 else None,
    }


def business_plan(
    region: RegionData,
    item: dict,
    budget_idr: float,
    profile: UserProfile,
    overrides: dict | None = None,
    nearest: list[dict] | None = None,
) -> dict:
    """Plan figures for one built item. `overrides` are the person's own values, from a slider or stated in a
    message (same keys as the break-even defaults), and are tagged `user`; every other input is the catalogue
    default and is marked as such. Values a language model filled in must be filtered out before this point,
    see tools.stated_overrides."""
    d = apply_overrides(item["break_even_defaults"], overrides)
    residents = float(d.get("catchment_population") or 0)
    capital = float(d["initial_capital_idr"])
    days = d["open_days_per_month"]
    profit_per_customer = d["avg_ticket_idr"] * d["gross_margin_pct"] / 100
    monthly_costs = engine.monthly_costs(d)
    operating_per_day = monthly_costs / (profit_per_customer * days) if profit_per_customer > 0 else math.inf
    target_per_day = engine.required_customers_per_day(d)
    scenarios = [scenario_row(d, target_per_day * k, residents, sid) for sid, k in SCENARIOS]
    bt = region.business_types[item["business_id"]]
    # Recomputed on the plan's own inputs: with a changed rent the document must not quote the old index.
    opportunity = engine.opportunity_for_item(
        region, item, budget_idr, profile, engine.ranking_basis(profile), break_even=d
    )
    meta = dict(d.get("assumptions_meta") or {})
    for key in (overrides or {}):
        if (overrides or {}).get(key) is not None:
            meta[key] = "user"
    return {
        "business_id": item["business_id"],
        "business_name": item["business_name"],
        "area_name": item["area_name"],
        "kecamatan": item.get("kecamatan"),
        "city": region.city["name"],
        "h3_index": item["h3_index"],
        "opportunity_score": opportunity["score"],
        "capital": {
            "total_idr": int(capital),
            "budget_idr": int(budget_idr),
            "budget_left_idr": int(budget_idr - capital),
            "type_range_idr": [int(bt["capital_idr"]["min"]), int(bt["capital_idr"]["max"])],
            "lines": capital_lines(item["business_id"], capital, d["monthly_rent_idr"]),
        },
        "monthly_costs": {
            "rent_idr": int(d["monthly_rent_idr"]),
            "staff_idr": int(d.get("staff_monthly_idr") or 0),
            "staff_count": int(d.get("staff_count") or 0),
            "staff_role": d.get("staff_role"),
            "other_idr": int(d["other_monthly_costs_idr"]),
            "owner_income_idr": int(d.get("owner_income_idr") or 0),
            "total_idr": int(monthly_costs),
        },
        "unit_economics": {
            "avg_ticket_idr": int(d["avg_ticket_idr"]),
            "gross_margin_pct": d["gross_margin_pct"],
            "profit_per_customer_idr": int(round(profit_per_customer)),
            "open_days_per_month": days,
        },
        "break_even": {
            "operating_customers_per_day": int(math.ceil(operating_per_day)) if math.isfinite(operating_per_day) else None,
            "operating_revenue_idr": _round_idr(operating_per_day * d["avg_ticket_idr"] * days)
            if math.isfinite(operating_per_day)
            else None,
            "payback_customers_per_day": int(math.ceil(target_per_day)),
            "payback_months_target": d["payback_months"],
        },
        "scenarios": scenarios,
        "market": {
            "catchment_residents": int(residents),
            "catchment_radius_m": item["catchment_radius_m"],
            "existing_count": item["scores"]["existing_count"],
            "expected_count": item["scores"]["expected_count"],
            "gap": item["scores"]["gap"],
            "feasibility": item["scores"]["feasibility"],
            "confidence": item["confidence"]["level"],
            "peer_count": item["comparable_areas"]["peer_count"],
            "nearest_competitors": [
                {"name": n["name"], "distance_m": n["distance_m"]} for n in (nearest or [])[:5]
            ],
        },
        "permit": {"kbli_code": item["permit"]["kbli_code"], "risk_level": item["permit"]["risk_level"]},
        "risks": item["risks"][:3],
        "assumptions_meta": meta,
    }


def ideas_for_budget(
    region: RegionData, budget_idr: float, profile: UserProfile, limit: int = 3, within=None
) -> list[dict]:
    """The top ideas a budget opens, ranked the same way as the main list (opportunity index, one per type).
    `within` keeps them inside the area the person is searching, like the list they are looking at."""
    basis = engine.ranking_basis(profile)
    pool: list[dict] = []
    for bid, bt in region.business_types.items():
        if bt["capital_idr"]["min"] > budget_idr:
            continue
        for cell in engine.top_cells_by_opportunity(
            region, bid, budget_idr, profile, limit=1, min_sep_km=1.2, within=within, basis=basis
        ):
            item = engine.build_item(region, bid, cell, budget_idr, profile)
            if item:
                item["scores"]["opportunity"] = engine.opportunity_for_item(region, item, budget_idr, profile, basis)
                pool.append(item)
    top = engine.diverse_top(pool, basis, limit=limit)
    return [
        {
            "business_id": r["business_id"],
            "business_name": r["business_name"],
            "area_name": r["area_name"],
            "kecamatan": r.get("kecamatan"),
            "h3_index": r["h3_index"],
            "opportunity_score": engine.opportunity_score(r),
            "capital_min_idr": int(region.business_types[r["business_id"]]["capital_idr"]["min"]),
            "required_customers_per_day": int(math.ceil(engine.required_customers_per_day(r["break_even_defaults"]))),
            "user_fit": r["user_fit"]["level"],
        }
        for r in top
    ]


def top_spots(
    region: RegionData, business_id: str, budget_idr: float, profile: UserProfile, limit: int = 5
) -> list[dict]:
    """The best spots in the city for one business, by opportunity index, at least 1.2 km apart."""
    basis = engine.ranking_basis(profile)
    out: list[dict] = []
    for cell in engine.top_cells_by_opportunity(region, business_id, budget_idr, profile, limit=limit, min_sep_km=1.2, basis=basis):
        item = engine.build_item(region, business_id, cell, budget_idr, profile)
        if not item:
            continue
        opp = engine.opportunity_for_item(region, item, budget_idr, profile, basis)
        out.append(
            {
                "rank": len(out) + 1,
                "area_name": item["area_name"],
                "kecamatan": item.get("kecamatan"),
                "h3_index": cell,
                "centroid": item["centroid"],
                "opportunity_score": opp["score"],
                "existing_count": item["scores"]["existing_count"],
                "expected_count": item["scores"]["expected_count"],
                "gap": item["scores"]["gap"],
                "required_customers_per_day": int(math.ceil(engine.required_customers_per_day(item["break_even_defaults"]))),
                "confidence": item["confidence"]["level"],
            }
        )
    out.sort(key=lambda r: -r["opportunity_score"])
    for i, r in enumerate(out):
        r["rank"] = i + 1
    return out
