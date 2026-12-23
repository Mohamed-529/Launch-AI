"""Deterministic agent tools.

Every tool returns a `Step`: the tool name and timeline label are known up front (the "running" event
shows them), and `compute()` returns the `summary`, `raw_output` and optional `map_action` of the
"done" event. The template driver calls them in a fixed order; the LLM driver may call a subset of
them as follow-ups through `FOLLOW_UP_TOOLS`. Neither driver can change what they return.
"""

from __future__ import annotations

import re
from collections.abc import Callable
from typing import NamedTuple

from app import engine, plan
from app.agent import intent, verifier
from app.engine import fmt_idr, fmt_signed, required_customers_per_day
from app.schemas import BreakEvenOverrides, FieldFindings, LngLat, UserProfile
from app.store import RegionData, get_regions


class Step(NamedTuple):
    tool: str
    label: str
    compute: Callable[[], dict]


class ToolError(ValueError):
    """Invalid arguments from the LLM; the message goes back to it as the tool result."""


def short(cell: str) -> str:
    return f"{cell[:5]}…{cell[-5:]}"


# ---------------------------------------------------------------------------------------------- tools
def city_profile(region: RegionData) -> Step:
    city = region.city
    return Step(
        "get_city_profile",
        f"get_city_profile({city['name']})",
        lambda: {
            "summary": f"{city['cell_count']:,} H3 cells · {len(city['data_layers'])} open data layers"
            + ("" if region.is_ready else " · limited data"),
            "raw_output": {
                "city": city["id"],
                "h3_resolution": city["h3_resolution"],
                "cells": city["cell_count"],
                "population": city["population"],
                "data_layers": city["data_layers"],
                "readiness": region.readiness,
                "data_limitations": city.get("data_limitations", []),
            },
            "map_action": {"type": "fly_to", "target": city["center"], "zoom": city["zoom"]},
        },
    )


def permit(item: dict) -> Step:
    return Step(
        "check_permit",
        f"check_permit(KBLI {item['permit']['kbli_code']})",
        lambda: {
            "summary": f"{item['permit']['license_summary'].split(' — ')[0]} · RDTR zoning not available",
            "raw_output": dict(item["permit"]),
        },
    )


def similar_areas(item: dict) -> Step:
    ca = item["comparable_areas"]
    spread = item["scores"].get("peer_spread")
    spread_out = (
        {
            "peer_count": ca["peer_count"],
            "peers_with_more_supply": spread["peers_with_more"],
            "peers_with_more_means": f"{spread['peers_with_more']} of the {ca['peer_count']} similar areas have more of "
            "these shops than this area; it counts areas, not shops",
            "peer_existing_q25": spread["q25"],
            "peer_existing_median": spread["median"],
            "peer_existing_q75": spread["q75"],
            "gap_vs_q25": spread["gap_q25"],
            "gap_vs_median": spread["gap_median"],
        }
        if spread
        else {}
    )
    more = f" · {spread['peers_with_more']} of {ca['peer_count']} have more" if spread else ""
    return Step(
        "get_similar_areas",
        f"get_similar_areas(cell={short(item['h3_index'])}, {item['business_id']})",
        lambda: {
            "summary": f"{ca['peer_count']} peer areas avg {ca['peer_avg_existing']:.1f} vs "
            f"{item['scores']['existing_count']} actual{more}",
            "raw_output": {
                "h3_index": item["h3_index"],
                "business_id": item["business_id"],
                "area_name": item["area_name"],
                "expected_count": item["scores"]["expected_count"],
                "existing_count": item["scores"]["existing_count"],
                "gap": item["scores"]["gap"],
                "peer_avg_existing": ca["peer_avg_existing"],
                **spread_out,
                "peers": [
                    {"h3_index": p["h3_index"], "area_name": p["area_name"], "existing_count": p["existing"]}
                    for p in ca["peer_cells"]
                ],
                "factors": ca["top_factors"],
            },
            "map_action": {
                "type": "show_peers",
                "target": item["centroid"],
                "h3_cells": [p["h3_index"] for p in ca["peer_cells"]],
            },
        },
    )


def break_even(item: dict) -> Step:
    d = item["break_even_defaults"]

    def compute() -> dict:
        per_day = required_customers_per_day(d)
        residents = d["catchment_population"]
        # No residents mapped (industrial estate, port): a share of residents is meaningless, so report none.
        share = per_day / residents * 100 if residents > 0 else None
        reach = (
            f"{share:.2f}% of {residents:,} residents"
            if share is not None
            else f"no residents mapped within {item['catchment_radius_m']} m (workers or passing trade only)"
        )
        return {
            "summary": f"{int(-(-per_day // 1))} customers/day · {reach}",
            "raw_output": {
                "business_id": item["business_id"],
                "h3_index": item["h3_index"],
                "area_name": item["area_name"],
                "required_customers_per_day": round(per_day, 1),
                "required_customers_per_day_rounded_up": int(-(-per_day // 1)),
                "share_of_catchment_pct": round(share, 2) if share is not None else None,
                "inputs": d,
            },
        }

    return Step(
        "required_customers",
        f"required_customers({item['business_id']}, {short(item['h3_index'])}, "
        f"{fmt_idr(d['initial_capital_idr']).replace('IDR ', '')})",
        compute,
    )


def nearest_competitors(region: RegionData, item: dict) -> Step:
    def compute() -> dict:
        nearest = engine.nearest_competitors(region, item["business_id"], item["h3_index"], item["catchment_radius_m"])
        return {
            "summary": (
                f"{item['scores']['existing_count']} within {item['catchment_radius_m']} m · nearest "
                f"{nearest[0]['name']} at {nearest[0]['distance_m']} m"
                if nearest
                else f"None mapped within {item['catchment_radius_m']} m"
            ),
            "raw_output": {
                "h3_index": item["h3_index"],
                "business_id": item["business_id"],
                "area_name": item["area_name"],
                "radius_m": item["catchment_radius_m"],
                "existing_count": item["scores"]["existing_count"],
                "nearest": nearest,
            },
        }

    return Step("get_competitors", f"get_competitors({item['business_id']}, cell={short(item['h3_index'])})", compute)


# Which demand drivers (configs/business_types.yaml) make an age or gender share worth telling. "7% toddlers" is
# true around a café and says nothing about its customers, but a narrator given the number will quote it.
_SEGMENT_DRIVERS = {
    "children_0_4": ("age_0_4", "households_with_children"),
    "women": ("female_",),
    "elderly_60_plus": ("age_60_plus",),
    "youth_15_24": ("students_", "age_10", "age_15", "age_18", "male_10", "male_15"),
}


def _relevant_people(people: dict, drivers: list[str]) -> dict:
    hidden = [seg for seg, keys in _SEGMENT_DRIVERS.items() if not any(d.startswith(keys) for d in drivers)]
    return {k: v for k, v in people.items() if not k.startswith(tuple(hidden))}


def demand(region: RegionData, cell: str, radius_m: float = 500, business_id: str | None = None) -> Step:
    """People around a cell. `radius_m` is the business's own catchment, so residents and rivals are counted over
    the same distance; the data holds 500 m and 800 m. With `business_id`, only the age groups that matter to it."""
    reach = 800 if radius_m >= 800 else 500
    drivers = region.business_types[business_id].get("drivers") if business_id in region.business_types else None

    def compute() -> dict:
        ctx = engine.demand_context(region, cell)
        frame = next(iter(region.scores.values()))
        row = frame.loc[cell]
        people = ctx["people"]
        youth = people["youth_15_24_share_pct"]
        if drivers:
            ctx["people"] = _relevant_people(people, drivers)
        tail = " · non-residential area" if youth is None else f" · {youth:.0f}% aged 15–24"
        if youth is not None and "youth_15_24_share_pct" not in ctx["people"]:
            tail = ""
        return {
            "summary": f"{people[f'residents_{reach}m']:,} residents within {reach} m{tail}",
            "raw_output": {"h3_index": cell, "area_name": row["area_name"], **ctx},
            "map_action": {"type": "fly_to", "target": (round(row["lon"], 6), round(row["lat"], 6)), "zoom": 14.2},
        }

    return Step("get_demand", f"get_demand(cell={short(cell)})", compute)


def anchors(region: RegionData, cell: str) -> Step:
    def compute() -> dict:
        near = engine.anchors_near(region, cell)
        return {
            "summary": engine.anchor_summary(near),
            "raw_output": {
                "h3_index": cell,
                "radius_m": 1000,
                "h3_ring": engine.ANCHOR_RING,
                "counts": engine.anchor_counts(near),
                "largest": {t: names[:5] for t, names in near.items() if names},
            },
        }

    return Step("get_anchors", f"get_anchors(cell={short(cell)}, radius=1km)", compute)


def competitors_all(region: RegionData, cell: str) -> Step:
    def compute() -> dict:
        counts = {bid: int(round(f.loc[cell, "existing_count"])) for bid, f in region.scores.items()}
        return {
            "summary": f"{sum(counts.values())} existing businesses across {len(counts)} categories in catchment",
            "raw_output": {"h3_index": cell, "existing_by_business": counts},
        }

    return Step("get_competitors", f"get_competitors(all, cell={short(cell)})", compute)


def saturated(region: RegionData, avoid: list[dict], within_km: float | None) -> Step:
    city = region.city
    return Step(
        "get_saturated",
        f"get_saturated({city['name']}{f', within {within_km}km' if within_km else ''})",
        lambda: {
            "summary": (
                f"Most saturated: {avoid[0]['business_name']} · {avoid[0]['area_name']} ({fmt_signed(avoid[0]['gap'])})"
                if avoid
                else "No strongly saturated business type in this area"
            ),
            "raw_output": {
                "saturated": [
                    {
                        "business_id": a["business_id"],
                        "area_name": a["area_name"],
                        "expected_count": a["expected_count"],
                        "existing_count": a["existing_count"],
                        "gap": a["gap"],
                        **({"same_name_as": a["same_name_as"]} if a.get("same_name_as") else {}),
                    }
                    for a in avoid
                ]
            },
        },
    )


def compare(
    region: RegionData, business_id: str, cell_a: str, cell_b: str, budget_idr: float, profile, home=None
) -> Step:
    def compute() -> dict:
        out = engine.compare(region, business_id, cell_a, cell_b, budget_idr, profile, home=home)
        a, b = out["a"], out["b"]
        better = a if a["gap"] >= b["gap"] else b
        return {
            "summary": f"{a['area_name']} gap {fmt_signed(a['gap'])} vs {b['area_name']} gap {fmt_signed(b['gap'])}"
            f" · larger gap in {better['area_name']}",
            "raw_output": out,
            "map_action": {"type": "highlight_cells", "h3_cells": [cell_a, cell_b], "business_id": business_id},
        }

    return Step("compare", f"compare({business_id}, {short(cell_a)} vs {short(cell_b)})", compute)


# ------------------------------------------------------------------------- LLM follow-up tool registry
_CELL = {"type": "string", "description": "H3 res-9 cell id, copied exactly from a previous tool output."}


def follow_up_schemas(region: RegionData) -> list[dict]:
    """OpenAI-style function definitions for the tools the LLM may call after the core steps."""
    business = {"type": "string", "enum": sorted(region.business_types), "description": "Business type id."}

    def fn(name: str, description: str, properties: dict) -> dict:
        return {
            "type": "function",
            "function": {
                "name": name,
                "description": description,
                "parameters": {
                    "type": "object",
                    "properties": properties,
                    "required": list(properties),
                    "additionalProperties": False,
                },
            },
        }

    return [
        fn(
            "get_similar_areas",
            "The 12 most similar areas (peers) for a business at a cell: their existing counts, the expected "
            "count and gap, and what makes them similar.",
            {"business_id": business, "h3_index": _CELL},
        ),
        fn(
            "get_competitors",
            "Nearest existing businesses of one type around a cell, with distances.",
            {"business_id": business, "h3_index": _CELL},
        ),
        fn(
            "get_demand",
            "Residents, age segments, buildings, roads and growth around a cell.",
            {"h3_index": _CELL, "business_id": business},
        ),
        fn(
            "get_anchors",
            "Demand anchors (campuses, schools, hospitals, markets …) within 1 km of a cell.",
            {"h3_index": _CELL},
        ),
        fn(
            "check_permit",
            "Licensing (KBLI, OSS risk level, special requirements) for a business type.",
            {"business_id": business},
        ),
        fn(
            "required_customers",
            "Customers per day needed to pay back the user's budget at a cell, under default assumptions.",
            {"business_id": business, "h3_index": _CELL},
        ),
        fn(
            "compare",
            "Side-by-side scores of one business type at two cells.",
            {"business_id": business, "h3_a": _CELL, "h3_b": _CELL},
        ),
    ]


def follow_up(
    region: RegionData,
    name: str,
    args: dict,
    budget_idr: float,
    profile: UserProfile,
    home=None,
    adjust: Callable[[dict], dict] | None = None,
) -> Step:
    """Validate LLM arguments and return the step to run. Raises ToolError with a message for the LLM."""
    types = region.business_types
    frame_any = next(iter(region.scores.values()))

    def cell(key: str = "h3_index") -> str:
        value = args.get(key)
        if not isinstance(value, str) or value not in frame_any.index:
            raise ToolError(
                f"{key}={value!r} is not a scored cell in {region.city['name']}. Copy an h3_index from a tool output."
            )
        return value

    def business() -> str:
        value = args.get("business_id")
        if value not in types:
            raise ToolError(f"business_id={value!r} is unknown. Use one of: {', '.join(sorted(types))}.")
        return value

    def item(bid: str, c: str) -> dict:
        built = engine.build_item(region, bid, c, budget_idr, profile, home=home)
        if built is None:
            raise ToolError(f"{bid} is not scored at {c}.")
        return adjust(built) if adjust else built

    if name == "get_similar_areas":
        return similar_areas(item(business(), cell()))
    if name == "get_competitors":
        return nearest_competitors(region, item(business(), cell()))
    if name == "get_demand":
        bid = args.get("business_id")
        radius = item(bid, cell())["catchment_radius_m"] if bid in types else 500
        return demand(region, cell(), radius, bid)
    if name == "get_anchors":
        return anchors(region, cell())
    if name == "check_permit":
        bid = business()
        return permit(item(bid, region.scores[bid].index[0]))
    if name == "required_customers":
        return break_even(item(business(), cell()))
    if name == "compare":
        bid = business()
        a, b = cell("h3_a"), cell("h3_b")
        if a == b:
            raise ToolError("h3_a and h3_b are the same cell.")
        item(bid, a), item(bid, b)
        return compare(region, bid, a, b, budget_idr, profile, home)
    raise ToolError(f"Unknown tool {name!r}.")


# ------------------------------------------------------------------------- Discussion-specific tools
def inspect_area_by_name(
    region: RegionData,
    area_name: str,
    business_id: str | None,
    budget_idr: float,
    profile: UserProfile,
    home=None,
    max_distance_km: float | None = None,
) -> Step:
    def compute() -> dict:
        out = engine.inspect_area_by_name(
            region, area_name, business_id, budget_idr, profile, home=home, max_distance_km=max_distance_km
        )
        if not out.get("found"):
            return {
                "summary": f"No scored area matching '{area_name}' in {region.city['name']}",
                "raw_output": out,
            }
        return {
            "summary": (
                f"{out['area_name']} ({out['business_name']}): feasibility {out['feasibility']}/100 · "
                f"gap {fmt_signed(out['ranked_gap'])} "
                f"({out['existing_count']} existing vs {out['expected_count']:.1f} expected)"
            ),
            "raw_output": out,
            "map_action": {
                "type": "fly_to",
                "target": out["centroid"],
                "zoom": 14.2,
                "h3_cells": [out["h3_index"]],
                "business_id": out["business_id"],
            },
        }

    scope = f", {business_id}" if business_id else ""
    return Step("inspect_area_by_name", f"inspect_area_by_name({area_name}{scope})", compute)


def alternatives_at_cell(region: RegionData, cell_id: str, budget_idr: float, profile: UserProfile, home=None) -> Step:
    def compute() -> dict:
        out = engine.alternatives_at_cell(region, cell_id, budget_idr, profile, home=home)
        if out is None or not out["alternatives"]:
            return {"summary": f"No alternatives scored at {short(cell_id)}", "raw_output": {"h3_index": cell_id}}
        top = out["alternatives"][0]
        positive = [a for a in out["alternatives"] if a["ranked_gap"] > engine.MIN_GAP]
        return {
            "summary": (
                f"{len(positive)} open business options at {out['area_name']} · "
                f"top: {top['business_name']} ({fmt_signed(top['ranked_gap'])})"
            ),
            "raw_output": out,
            "map_action": {
                "type": "highlight_cells",
                "h3_cells": [cell_id],
                "business_id": top["business_id"],
            },
        }

    return Step("alternatives_at_cell", f"alternatives_at_cell(cell={short(cell_id)})", compute)


def simulate_what_if(
    region: RegionData,
    business_id: str,
    cell_id: str,
    budget_idr: float,
    profile: UserProfile,
    home=None,
    extra_competitors: int = 0,
    closed_competitors: int = 0,
    monthly_rent_idr: float | None = None,
    avg_ticket_idr: float | None = None,
    gross_margin_pct: float | None = None,
    payback_months: float | None = None,
    owner_income_idr: float | None = None,
    zoning_check: str = "unchecked",
    language: str = "en",
) -> Step:
    def compute() -> dict:
        closed_ids = [f"sim-closed-{i}" for i in range(max(0, int(closed_competitors)))]
        findings = FieldFindings(
            extra_unmapped_competitors=max(0, min(50, int(extra_competitors))),
            closed_competitor_ids=closed_ids,
            actual_monthly_rent_idr=monthly_rent_idr,
            zoning_check=zoning_check if zoning_check in ("unchecked", "allowed", "restricted") else "unchecked",
        )
        overrides = BreakEvenOverrides(
            monthly_rent_idr=monthly_rent_idr,
            avg_ticket_idr=avg_ticket_idr,
            gross_margin_pct=gross_margin_pct,
            payback_months=payback_months,
            owner_income_idr=owner_income_idr,
        )
        out = engine.calibrate_spot(
            region,
            business_id,
            cell_id,
            budget_idr,
            profile,
            findings,
            overrides=overrides,
            home=home,
            language=language,
        )
        if out is None:
            return {"summary": "Could not simulate this spot", "raw_output": {"h3_index": cell_id}}
        return {
            "summary": (
                f"{out['verdict'].upper()} · adjusted gap {fmt_signed(out['adjusted_ranked_gap'])} "
                f"({out['adjusted_existing']} active rivals) · {out['adjusted_customers_per_day']} customers/day"
            ),
            "raw_output": out,
        }

    parts = [business_id, short(cell_id)]
    if extra_competitors:
        parts.append(f"+{extra_competitors} rivals")
    if monthly_rent_idr is not None:
        parts.append(f"rent={fmt_idr(monthly_rent_idr).replace('IDR ', '')}")
    return Step("simulate_what_if", f"simulate_what_if({', '.join(parts)})", compute)


def compare_cities(
    business_id: str | None,
    budget_idr: float,
    profile: UserProfile,
    city_ids: list[str] | None = None,
) -> Step:
    def compute() -> dict:
        regions = get_regions()
        out = engine.compare_cities(regions, business_id, budget_idr, profile, city_ids=city_ids)
        rows = out["cities"]
        summary_parts = [
            (
                f"{r['city_name']}: {r['top_lead']['business_name']} in {r['top_lead']['area_name']} "
                f"({fmt_signed(r['top_lead']['ranked_gap'])})"
                if r["top_lead"]
                else f"{r['city_name']}: no open lead"
            )
            for r in rows[:3]
        ]
        return {
            "summary": " · ".join(summary_parts) if summary_parts else "No cities available to compare",
            "raw_output": out,
        }

    scope = business_id or fmt_idr(budget_idr).replace("IDR ", "")
    return Step("compare_cities", f"compare_cities({scope})", compute)


PLAN_OVERRIDE_KEYS = engine.OVERRIDE_KEYS
_TIMES = (
    (re.compile(r"\b(?:dua kali|2x|doubled?|twice)\b"), 2.0),
    (re.compile(r"\b(?:setengah|separuh|half)\b"), 0.5),
)


def stated_overrides(args: dict, said: list[str], base: dict, sliders: dict) -> tuple[dict, list[str]]:
    """Tool arguments with every money input the person never gave removed, plus the removed names.

    A language model likes to fill in a "reasonable" rent or margin. Tagged as the user's own value it would
    pass every later check, so an override survives only when it is on a slider, appears in something the
    person wrote, or is a change they described ("rent 30% higher", "double the rent") applied to `base`.
    """
    text = " ".join(t for t in said if t)
    numbers = [m["value"] for m in intent.money_mentions(intent.normalize(text))]
    percents: list[float] = []
    for item in verifier.extract(text):
        values = [v for v, _ in item["candidates"]]
        numbers += values
        if item["percent"]:
            percents += values
    factors = [1 + p / 100 for p in percents] + [1 - p / 100 for p in percents]
    factors += [f for pattern, f in _TIMES if pattern.search(text.lower())]

    def stated(key: str, value: float) -> bool:
        options = list(numbers)
        if key == "payback_months":
            options += [n * 12 for n in numbers]  # "in two years"
        if sliders.get(key) is not None:
            options.append(float(sliders[key]))
        if base.get(key):
            options += [float(base[key]), *(float(base[key]) * f for f in factors)]
        return any(abs(value - o) <= max(abs(o) * 0.01, 1e-9) for o in options)

    kept, dropped = dict(args), []
    for key in PLAN_OVERRIDE_KEYS:
        value = kept.get(key)
        if value is None:
            continue
        if not isinstance(value, (int, float)) or not stated(key, float(value)):
            del kept[key]
            dropped.append(key)
        elif (
            key not in sliders
            and float(value) == float(base.get(key) or 0)
            and not any(abs(float(value) - n) <= abs(n) * 0.01 for n in numbers)
        ):
            del kept[key]  # the default repeated back is still the default, not the person's input
    return kept, dropped


def business_plan(
    region: RegionData, item: dict, budget_idr: float, profile: UserProfile, overrides: dict | None = None
) -> Step:
    """Start-up budget, monthly costs, break-even, three customer scenarios with profit and payback, and the
    market around the spot. Arithmetic on the spot's own inputs; the scenarios are not forecasts."""

    def compute() -> dict:
        nearest = engine.nearest_competitors(region, item["business_id"], item["h3_index"], item["catchment_radius_m"])
        out = plan.business_plan(region, item, budget_idr, profile, overrides, nearest)
        be = out["break_even"]
        return {
            "summary": (
                f"capital {fmt_idr(out['capital']['total_idr'])} · costs {fmt_idr(out['monthly_costs']['total_idr'])}"
                f"/month · break-even {be['operating_customers_per_day']}/day · payback in "
                f"{be['payback_months_target']} months needs {be['payback_customers_per_day']}/day"
            ),
            "raw_output": out,
            "map_action": {"type": "fly_to", "target": item["centroid"], "zoom": 15, "business_id": item["business_id"]},
        }

    return Step("business_plan", f"business_plan({item['business_id']} @ {item['area_name']})", compute)


def budget_scenarios(
    region: RegionData, budgets: list[float], profile: UserProfile, home: LngLat | None = None, max_km: float = 3
) -> Step:
    """The top ideas each budget opens, ranked like the main list, to compare starting capitals."""
    picked = sorted({int(b) for b in budgets if b and b >= 1e6})[:4]
    within = engine.near_any([home], max_km) if home else None

    def compute() -> dict:
        rows = [{"budget_idr": b, "ideas": plan.ideas_for_budget(region, b, profile, within=within)} for b in picked]
        parts = [
            f"{fmt_idr(r['budget_idr'])}: "
            + (", ".join(f"{i['business_name']} @ {i['area_name']}" for i in r["ideas"][:2]) or "nothing affordable")
            for r in rows
        ]
        cells = [i["h3_index"] for r in rows[-1:] for i in r["ideas"]]
        return {
            "summary": " · ".join(parts),
            "raw_output": {"scenarios": rows},
            "map_action": {"type": "highlight_cells", "h3_cells": cells} if cells else None,
        }

    label = ", ".join(fmt_idr(b).replace("IDR ", "") for b in picked)
    return Step("budget_scenarios", f"budget_scenarios({label})", compute)


def top_spots(region: RegionData, business_id: str, budget_idr: float, profile: UserProfile, limit: int = 5) -> Step:
    """The best spots in the city for one business by the opportunity index, at least 1.2 km apart."""
    bt = region.business_types[business_id]

    def where(spot: dict) -> str:
        kec = spot.get("kecamatan")
        return f"{spot['area_name']} (Kec. {kec})" if kec else spot["area_name"]

    def compute() -> dict:
        spots = plan.top_spots(region, business_id, budget_idr, profile, limit=limit)
        return {
            "summary": (
                " · ".join(
                    f"#{s['rank']} {where(s)} index {engine.display_index(s['opportunity_score'])}" for s in spots[:3]
                )
                if spots
                else f"No open spot for {bt['name']} in {region.city['name']}"
            ),
            "raw_output": {"business_id": business_id, "business_name": bt["name"], "spots": spots},
            "map_action": (
                {"type": "highlight_cells", "h3_cells": [s["h3_index"] for s in spots], "business_id": business_id}
                if spots
                else None
            ),
        }

    return Step("top_spots", f"top_spots({business_id})", compute)


def discuss_tool_schemas(region: RegionData) -> list[dict]:
    """Full tool registry for grounded multi-turn discussions."""
    base = follow_up_schemas(region)
    business_opt = {
        "type": "string",
        "enum": sorted(region.business_types),
        "description": "Optional business type id.",
    }
    business_req = {
        "type": "string",
        "enum": sorted(region.business_types),
        "description": "Business type id.",
    }
    extra = [
        {
            "type": "function",
            "function": {
                "name": "inspect_area_by_name",
                "description": "Look up a named neighborhood/kecamatan/kelurahan (e.g. Rungkut, Gubeng, Lowokwaru) "
                "to check its scores and explain why it did or did not appear in the recommendations.",
                "parameters": {
                    "type": "object",
                    "properties": {
                        "area_name": {"type": "string", "description": "Neighborhood or district name to look up."},
                        "business_id": business_opt,
                    },
                    "required": ["area_name"],
                    "additionalProperties": False,
                },
            },
        },
        {
            "type": "function",
            "function": {
                "name": "alternatives_at_cell",
                "description": (
                    "Rank all scored business types at one H3 cell to answer 'what other business fits here?'"
                ),
                "parameters": {
                    "type": "object",
                    "properties": {"h3_index": _CELL},
                    "required": ["h3_index"],
                    "additionalProperties": False,
                },
            },
        },
        {
            "type": "function",
            "function": {
                "name": "simulate_what_if",
                "description": (
                    "Recompute supply gap, daily customers needed, and Go/Caution/Reconsider verdict "
                    "under field findings or what-if assumptions "
                    "(extra unmapped competitors, custom rent, ticket, margin, zoning)."
                ),
                "parameters": {
                    "type": "object",
                    "properties": {
                        "business_id": business_req,
                        "h3_index": _CELL,
                        "extra_competitors": {"type": "integer", "minimum": 0, "maximum": 50},
                        "closed_competitors": {"type": "integer", "minimum": 0, "maximum": 50},
                        "monthly_rent_idr": {"type": "number", "minimum": 0},
                        "avg_ticket_idr": {"type": "number", "minimum": 1000},
                        "gross_margin_pct": {"type": "number", "minimum": 1, "maximum": 100},
                        "payback_months": {"type": "number", "minimum": 1, "maximum": 120},
                        "owner_income_idr": {"type": "number", "minimum": 0},
                        "zoning_check": {"type": "string", "enum": ["unchecked", "allowed", "restricted"]},
                    },
                    "required": ["business_id", "h3_index"],
                    "additionalProperties": False,
                },
            },
        },
        {
            "type": "function",
            "function": {
                "name": "compare_cities",
                "description": (
                    "Compare top opportunities, open cell counts, and service deserts across built cities "
                    "(e.g. Surabaya, Malang, Lumajang) for the user's budget and optional business type."
                ),
                "parameters": {
                    "type": "object",
                    "properties": {
                        "business_id": business_opt,
                        "cities": {
                            "type": "array",
                            "items": {"type": "string", "enum": sorted(get_regions())},
                            "description": "Optional list of city ids to compare; omit to compare all built cities.",
                        },
                    },
                    "required": [],
                    "additionalProperties": False,
                },
            },
        },
        {
            "type": "function",
            "function": {
                "name": "business_plan",
                "description": (
                    "Business plan figures for one business at one spot: start-up capital split (lease deposit, "
                    "equipment, stock, working capital), monthly costs, break-even customers per day, three "
                    "customer scenarios (below, on and above the payback target) with monthly revenue, operating "
                    "profit and payback months, plus the market around the spot (residents, rivals, nearest "
                    "competitors). Overrides are only for values the user stated; leave the rest out."
                ),
                "parameters": {
                    "type": "object",
                    "properties": {
                        "business_id": business_req,
                        "h3_index": _CELL,
                        "initial_capital_idr": {"type": "number", "minimum": 1000000},
                        "monthly_rent_idr": {"type": "number", "minimum": 0},
                        "staff_monthly_idr": {"type": "number", "minimum": 0, "description": "Total monthly wages of hired staff (for example a pharmacist)."},
                        "other_monthly_costs_idr": {"type": "number", "minimum": 0, "description": "Utilities and supplies, wages not included."},
                        "avg_ticket_idr": {"type": "number", "minimum": 1000},
                        "gross_margin_pct": {"type": "number", "minimum": 1, "maximum": 100},
                        "payback_months": {"type": "number", "minimum": 6, "maximum": 60},
                        "owner_income_idr": {"type": "number", "minimum": 0},
                    },
                    "required": ["business_id", "h3_index"],
                    "additionalProperties": False,
                },
            },
        },
        {
            "type": "function",
            "function": {
                "name": "budget_scenarios",
                "description": (
                    "Compare what different starting budgets open up: the top ideas (business, area, opportunity "
                    "index, minimum capital, customers/day) for each of 1-4 budgets in this city."
                ),
                "parameters": {
                    "type": "object",
                    "properties": {
                        "budgets_idr": {
                            "type": "array",
                            "items": {"type": "number", "minimum": 1000000},
                            "minItems": 1,
                            "maxItems": 4,
                        }
                    },
                    "required": ["budgets_idr"],
                    "additionalProperties": False,
                },
            },
        },
        {
            "type": "function",
            "function": {
                "name": "top_spots",
                "description": (
                    "The best specific locations (kelurahan and kecamatan) in this city for one business type, "
                    "ranked by the opportunity index and at least 1.2 km apart."
                ),
                "parameters": {
                    "type": "object",
                    "properties": {
                        "business_id": business_req,
                        "limit": {"type": "integer", "minimum": 3, "maximum": 8},
                    },
                    "required": ["business_id"],
                    "additionalProperties": False,
                },
            },
        },
    ]
    return base + extra


def discuss_tool(
    region: RegionData,
    name: str,
    args: dict,
    budget_idr: float,
    profile: UserProfile,
    home=None,
    max_distance_km: float | None = None,
    language: str = "en",
    adjust: Callable[[dict], dict] | None = None,
) -> Step:
    """Resolve any discussion tool call into a deterministic Step. `adjust` puts the person's own costs and survey
    findings into a spot before any tool reads it."""
    if name == "inspect_area_by_name":
        area = str(args.get("area_name") or "").strip()
        if not area:
            raise ToolError("area_name must be a non-empty string.")
        bid = args.get("business_id")
        if bid is not None and bid not in region.business_types:
            raise ToolError(f"business_id={bid!r} is unknown.")
        return inspect_area_by_name(region, area, bid, budget_idr, profile, home=home, max_distance_km=max_distance_km)
    if name == "alternatives_at_cell":
        frame_any = next(iter(region.scores.values()))
        c = args.get("h3_index")
        if not isinstance(c, str) or c not in frame_any.index:
            raise ToolError(f"h3_index={c!r} is not a scored cell in {region.city['name']}.")
        return alternatives_at_cell(region, c, budget_idr, profile, home=home)
    if name == "simulate_what_if":
        frame_any = next(iter(region.scores.values()))
        bid = args.get("business_id")
        c = args.get("h3_index")
        if bid not in region.business_types:
            raise ToolError(f"business_id={bid!r} is unknown.")
        if not isinstance(c, str) or c not in frame_any.index:
            raise ToolError(f"h3_index={c!r} is not a scored cell in {region.city['name']}.")
        return simulate_what_if(
            region,
            bid,
            c,
            budget_idr,
            profile,
            home=home,
            extra_competitors=int(args.get("extra_competitors") or 0),
            closed_competitors=int(args.get("closed_competitors") or 0),
            monthly_rent_idr=args.get("monthly_rent_idr"),
            avg_ticket_idr=args.get("avg_ticket_idr"),
            gross_margin_pct=args.get("gross_margin_pct"),
            payback_months=args.get("payback_months"),
            owner_income_idr=args.get("owner_income_idr"),
            zoning_check=str(args.get("zoning_check") or "unchecked"),
            language=language,
        )
    if name == "compare_cities":
        bid = args.get("business_id")
        if bid is not None and bid not in region.business_types:
            raise ToolError(f"business_id={bid!r} is unknown.")
        city_ids = args.get("cities")
        if city_ids is not None and not isinstance(city_ids, list):
            raise ToolError("cities must be an array of city ids.")
        return compare_cities(bid, budget_idr, profile, city_ids=city_ids)
    if name == "business_plan":
        frame_any = next(iter(region.scores.values()))
        bid = args.get("business_id")
        c = args.get("h3_index")
        if bid not in region.business_types:
            raise ToolError(f"business_id={bid!r} is unknown.")
        if not isinstance(c, str) or c not in frame_any.index:
            raise ToolError(f"h3_index={c!r} is not a scored cell in {region.city['name']}.")
        item = engine.build_item(region, bid, c, budget_idr, profile, home=home)
        if item is None:
            raise ToolError(f"{bid} is not scored at {c}.")
        if adjust:
            item = adjust(item)
        overrides = {k: args[k] for k in PLAN_OVERRIDE_KEYS if isinstance(args.get(k), (int, float))}
        return business_plan(region, item, budget_idr, profile, overrides or None)
    if name == "budget_scenarios":
        budgets = args.get("budgets_idr")
        if not isinstance(budgets, list) or not budgets or not all(isinstance(b, (int, float)) for b in budgets):
            raise ToolError("budgets_idr must be a non-empty array of rupiah amounts.")
        return budget_scenarios(region, [float(b) for b in budgets], profile, home, max_distance_km or 3)
    if name == "top_spots":
        bid = args.get("business_id")
        if bid not in region.business_types:
            raise ToolError(f"business_id={bid!r} is unknown.")
        limit = args.get("limit") or 5
        return top_spots(region, bid, budget_idr, profile, limit=max(3, min(8, int(limit))))
    return follow_up(region, name, args, budget_idr, profile, home=home, adjust=adjust)
