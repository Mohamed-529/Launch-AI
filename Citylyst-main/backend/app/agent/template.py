"""Deterministic agent driver: fixed tool order per mode and template narration.

Emits the same `AgentStreamEvent` sequence as the frontend mock (frontend/src/lib/mock/engine.ts,
`mockAgentStream`). Recommendations and the avoid list always come from here; the LLM driver
(app/agent/orchestrator.py) only adds follow-up steps and rewrites the synthesis.
"""

from __future__ import annotations

import math
from collections.abc import AsyncIterator

import h3

from app import engine
from app.agent import intent, prompts, tools
from app.agent.run import Run
from app.engine import fit_rank, fmt_idr, fmt_signed, required_customers_per_day

_RISK_ID = {"low": "rendah", "medium": "seimbang", "high": "tinggi"}
_LICENSE_RISK_ID = {
    "low": "risiko rendah",
    "medium_low": "risiko menengah rendah",
    "medium_high": "risiko menengah tinggi",
    "high": "risiko tinggi",
}


def label_of(item: dict) -> str:
    return engine.business_label(item["business_id"], item["business_name"], is_id=True)


def synthesis(parts: list[tuple[str, dict | None]], *, demo_label: str | None = None, is_id: bool = False) -> dict:
    citations = []
    for _, step in parts:
        if step and not any(c["step_id"] == step["step_id"] for c in citations):
            citations.append({"step_id": step["step_id"], "label": step["tool"]})
    body = " ".join(t for t, _ in parts)
    if is_id:
        body = engine.id_numbers(body)
    text = f"{demo_label} {body}".strip() if demo_label else body
    return {"text": text, "citations": citations, "flagged_numbers": [], "origin": "template"}


def _spread_fields(item: dict, basis: str) -> dict:
    """Peer spread for a ranked row, so the narrator can cite it and the number check can match it."""
    spread = item["scores"].get("peer_spread")
    if not spread:
        return {}
    fields = {"peers_with_more_supply": spread["peers_with_more"], "peer_count": item["comparable_areas"]["peer_count"]}
    if basis != "mean":
        fields["ranking_expected"] = engine.ranked_expected(item, basis)
        fields["ranking_gap"] = engine.ranked_gap(item, basis)
    return fields


def _peers_clause(item: dict, is_id: bool = False) -> str:
    spread = item["scores"].get("peer_spread")
    if not spread:
        return "."
    n, more = item["comparable_areas"]["peer_count"], spread["peers_with_more"]
    if is_id:
        return f"; {'semua' if more == n else f'{more} dari'} {n} area mirip memiliki lebih banyak usaha daripada area ini."
    return f"; {'all' if more == n else f'{more} of the'} {n} have more than this area."


def _basis_sentence(
    item: dict, basis: str, risk: str | None, drops_low_confidence: bool, is_id: bool = False
) -> str | None:
    if basis == "mean" or not item["scores"].get("peer_spread"):
        return None
    if is_id:
        quantile = "seperempat area mirip yang paling sepi" if basis == "conservative" else "nilai tengah area mirip"
        risk_lbl = _RISK_ID.get(risk or "", risk or "seimbang")
        return (
            f"Karena kamu pilih risiko {risk_lbl}, pembandingnya {quantile} "
            f"(sekitar {engine.ranked_expected(item, basis):.1f} usaha), bukan rata-ratanya"
            + (", dan area dengan data tipis tidak ditampilkan." if drops_low_confidence else ".")
        )
    quantile = "lower quartile" if basis == "conservative" else "median"
    return (
        f"With {risk} risk tolerance, leads are ranked on the {quantile} of similar areas "
        f"(about {engine.ranked_expected(item, basis):.1f} shops) instead of their average"
        + (", and low-confidence cells are left out." if drops_low_confidence else ".")
    )


def _break_even_sentence(item: dict, per_day: float, is_id: bool = False) -> str:
    d = item["break_even_defaults"]
    income = d.get("owner_income_idr") or 0
    if is_id:
        goal = f"Untuk balik modal {fmt_idr(d['initial_capital_idr'], 'id')} dalam {d['payback_months']} bulan"
        if income:
            goal += f" serta menghasilkan {fmt_idr(income, 'id')} per bulan"
        tail = (
            "."
            if d["catchment_population"] > 0
            else ", dan tidak ada penduduk tercatat di sekitar sehingga pelanggan berasal dari pekerja atau lalu-lalang."
        )
        if d["monthly_rent_idr"] == 0 and d["assumptions_meta"].get("monthly_rent_idr") == "your own premises":
            tail = " (tanpa biaya sewa karena di tempat sendiri)" + tail
        return f"{goal}, dibutuhkan sekitar {math.ceil(per_day)} pelanggan/hari pada asumsi bawaan{tail}"
    goal = f"To pay back {fmt_idr(d['initial_capital_idr'])} in {d['payback_months']} months"
    if income:
        goal += f" and pay you {fmt_idr(income)} a month"
    tail = (
        "."
        if d["catchment_population"] > 0
        else ", and no residents are mapped nearby, so they would have to be workers or passing trade."
    )
    if d["monthly_rent_idr"] == 0 and d["assumptions_meta"].get("monthly_rent_idr") == "your own premises":
        tail = " (no rent, since it opens in your own premises)" + tail
    return f"{goal}, it needs about {math.ceil(per_day)} customers a day under the default assumptions{tail}"


def _limited_sentence(run: Run, is_id: bool = False) -> str:
    if is_id:
        return (
            f"Data untuk {run.region.city['name']} masih terbatas, jadi jadikan hasil berikut sebagai petunjuk awal "
            "untuk dicek di lapangan, bukan rekomendasi final."
        )
    return (
        f"Data for {run.region.city['name']} is still limited, so read what follows as leads to check on the ground, "
        "not recommendations."
    )


async def stream(run: Run) -> AsyncIterator[dict]:
    region, req = run.region, run.req
    city = region.city
    types = region.business_types
    is_id = prompts.narrative_language(req.query_text, req.locale) == "Indonesian"
    demo_label = prompts.demo_prefix(is_id) if prompts.is_mock_demo(req) else None

    # Rule 8b / 8d: fail closed when data_mode is mock (or missing) and this is not the Mr A demo preset.
    if prompts.is_mock_blocked(req):
        yield {
            "type": "result",
            "data": {
                **run.base_result(),
                "heatmap_business_id": None,
                "recommendations": [],
                "avoid": [],
                "synthesis": {
                    "text": prompts.mock_blocked_text(is_id),
                    "citations": [],
                    "flagged_numbers": [],
                    "origin": "template",
                },
                "empty": {
                    "reason": prompts.mock_blocked_text(is_id),
                    "suggestions": (
                        [
                            "Coba contoh demo Mr A untuk melihat simulasi alur lengkap.",
                            "Hubungkan backend live (NEXT_PUBLIC_DATA_MODE=live) untuk analisis data kota nyata.",
                            "Gunakan alur kalibrasi lapangan untuk memverifikasi kondisi nyata di lokasi.",
                        ]
                        if is_id
                        else [
                            "Try the Mr. A demo example to walk through the full workflow.",
                            "Switch to live mode (NEXT_PUBLIC_DATA_MODE=live) for measured city data.",
                            "Use the field-calibration flow to log on-site ground truth.",
                        ]
                    ),
                },
            },
        }
        return

    # ------------------------------------------------------------------ M3: inspect a point
    if req.mode == "inspect_point":
        point = req.point or tuple(city["center"])
        cell = h3.latlng_to_cell(point[1], point[0], city["h3_resolution"])
        any_frame = next(iter(region.scores.values()))
        if cell not in any_frame.index:
            yield {
                "type": "result",
                "data": {
                    **run.base_result(),
                    "heatmap_business_id": None,
                    "recommendations": [],
                    "avoid": [],
                    "synthesis": None,
                    "inspected_point": {
                        "h3_index": cell,
                        "centroid": point,
                        "area_name": "Outside pilot area",
                        "in_coverage": False,
                    },
                    "empty": {
                        "reason": f"That point is outside the {city['name']} pilot grid (or has no buildings), so "
                        "there is no data to score it.",
                        "suggestions": [
                            "Click a point inside the city boundary.",
                            "Use “Jump to area” to start from a district.",
                        ],
                    },
                },
            }
            return
        row = any_frame.loc[cell]
        centroid = (round(row["lon"], 6), round(row["lat"], 6))
        area = row["area_name"]

        for spec in (tools.demand(region, cell), tools.anchors(region, cell), tools.competitors_all(region, cell)):
            async for ev in run.step(spec):
                yield ev

        basis = run.basis
        ranked = [engine.build_item(region, bid, cell, req.budget_idr, req.profile, home=req.home) for bid in types]
        ranked = [r for r in ranked if r]
        for r in ranked:
            r["scores"]["opportunity"] = engine.opportunity_for_item(region, r, req.budget_idr, req.profile, basis)
        # One spot, so every type shares the same street: the index (headroom, payback, capital fit...) separates
        # them instead of a saturated relative gap that ties at 1.0 and falls back to catalogue order.
        ranked.sort(
            key=lambda r: (
                fit_rank(r["user_fit"]),
                -engine.opportunity_score(r),
                -engine.relative_gap(r, basis),
                r["business_id"],
            )
        )
        open_gap = [r for r in ranked if engine.ranked_gap(r, basis) > engine.MIN_GAP]
        positive = [dict(r, rank=i + 1) for i, r in enumerate(open_gap[:5])]
        avoid = [
            {
                "id": f"avoid:{r['id']}",
                "business_id": r["business_id"],
                "business_name": r["business_name"],
                "area_name": r["area_name"],
                "h3_index": r["h3_index"],
                "centroid": r["centroid"],
                "expected_count": r["scores"]["expected_count"],
                "existing_count": r["scores"]["existing_count"],
                "gap": r["scores"]["gap"],
                "note": f"{r['scores']['existing_count']} already operate where similar areas support about "
                f"{r['scores']['expected_count']:.1f}.",
            }
            for r in sorted([r for r in ranked if r["scores"]["gap"] < -0.75], key=engine.relative_gap)[:3]
        ]

        score_spec = tools.Step(
            "score_locations",
            f"score_locations(point={tools.short(cell)}, all business types)",
            lambda: {
                "summary": (
                    f"{len(types)} business types ranked · top {engine.BASIS_GAP_LABEL[basis]} "
                    f"{fmt_signed(engine.ranked_gap(positive[0], basis))}"
                    if positive
                    else f"{len(types)} business types ranked · no open gap at this point"
                ),
                "raw_output": {
                    "h3_index": cell,
                    "area_name": area,
                    "ranking_basis": basis,
                    "ranking_note": engine.BASIS_NOTE[basis],
                    "ranking": [
                        {
                            "business_id": r["business_id"],
                            "feasibility": r["scores"]["feasibility"],
                            "expected_count": r["scores"]["expected_count"],
                            "existing_count": r["scores"]["existing_count"],
                            "gap": r["scores"]["gap"],
                            **_spread_fields(r, basis),
                            "user_fit": r["user_fit"]["level"],
                        }
                        for r in ranked
                    ],
                },
                "map_action": (
                    {"type": "highlight_cells", "h3_cells": [cell], "business_id": positive[0]["business_id"]}
                    if positive
                    else None
                ),
            },
        )
        async for ev in run.step(score_spec):
            yield ev
        score_step = run.last

        inspected = {"h3_index": cell, "centroid": centroid, "area_name": area, "in_coverage": True}
        if not positive:
            # A cautious profile measures against the quieter similar areas. Where the maps are thin those hold no
            # shop at all, so nothing can pass; that is a filter at work, not a full market.
            hidden = [r for r in ranked if engine.ranked_gap(r, "mean") > engine.MIN_GAP] if basis != "mean" else []
            yield {
                "type": "result",
                "data": {
                    **run.base_result(),
                    "heatmap_business_id": ranked[0]["business_id"] if ranked else None,
                    "recommendations": [],
                    "avoid": avoid,
                    "synthesis": None,
                    "inspected_point": inspected,
                    "empty": {
                        "reason": (
                            f"Your {req.profile.risk} risk setting filtered everything out around {area}: it only "
                            f"keeps types where even the quieter similar areas have more shops. {len(hidden)} business "
                            "types do have fewer shops here than the average similar area."
                            if hidden
                            else f"Every business type we track is already at or above what similar areas support "
                            f"around {area}."
                        ),
                        "suggestions": (
                            [
                                "Clear the risk choice or set it to High to see them, then count rivals on foot: the "
                                "data here is not certain."
                            ]
                            if hidden
                            else [
                                "Try a point a few blocks away — gaps change quickly between hexagons.",
                                "Switch to Recommend mode to find the nearest open gap.",
                            ]
                        ),
                    },
                },
            }
            return

        top = positive[0]
        async for ev in run.step(tools.permit(top)):
            yield ev
        permit = run.last
        if is_id:
            lic_id = _LICENSE_RISK_ID.get(top["permit"]["risk_level"], top["permit"]["risk_level"])
            parts_text = [
                (
                    f"Di titik {area} ini, {label_of(top)} paling layak dicek: "
                    f"area mirip punya sekitar {top['scores']['expected_count']:.1f}, sedangkan di sini tercatat "
                    f"{top['scores']['existing_count']}"
                    f"{_peers_clause(top, is_id=True)}",
                    score_step,
                ),
                (
                    f"Tingkat perizinannya {lic_id}; zonasi belum dapat dicek otomatis karena data RDTR belum tersedia.",
                    permit,
                ),
            ]
            if basis_text := _basis_sentence(top, basis, req.profile.risk, drops_low_confidence=False, is_id=True):
                parts_text.insert(1, (basis_text, score_step))
            if avoid:
                parts_text.append(
                    (
                        f"Yang paling padat di sini {label_of(avoid[0])}: sudah ada {avoid[0]['existing_count']}, "
                        f"area mirip sekitar {avoid[0]['expected_count']:.1f}.",
                        score_step,
                    )
                )
            if not region.is_ready:
                parts_text.insert(0, (_limited_sentence(run, is_id=True), score_step))
        else:
            parts_text = [
                (
                    f"At this point in {area}, {top['business_name'].lower()} is the one to look at first: similar areas "
                    f"have about {top['scores']['expected_count']:.1f}, and "
                    f"{top['scores']['existing_count']} are mapped here"
                    f"{_peers_clause(top)}",
                    score_step,
                ),
                (
                    f"Licensing for it is {top['permit']['license_summary'].split(' — ')[0].lower()}; zoning could not be "
                    "checked because RDTR data is not available.",
                    permit,
                ),
            ]
            if basis_text := _basis_sentence(top, basis, req.profile.risk, drops_low_confidence=False):
                parts_text.insert(1, (basis_text, score_step))
            if avoid:
                parts_text.append(
                    (
                        f"{avoid[0]['business_name']} is the most crowded option here: {avoid[0]['existing_count']} already, "
                        f"against about {avoid[0]['expected_count']:.1f} in similar areas.",
                        score_step,
                    )
                )
            if not region.is_ready:
                parts_text.insert(0, (_limited_sentence(run), score_step))
        yield {
            "type": "result",
            "data": {
                **run.base_result(),
                "heatmap_business_id": top["business_id"],
                "recommendations": positive,
                "avoid": avoid,
                "inspected_point": inspected,
                "synthesis": synthesis(parts_text, demo_label=demo_label, is_id=is_id),
            },
        }
        return

    # ------------------------------------------------------------------ M4: Service Desert (Gurun Layanan)
    if req.mode == "service_desert":
        async for ev in run.step(tools.city_profile(region)):
            yield ev
        city_profile = run.last

        home = req.home
        max_km = req.max_distance_km or 3
        within = engine.near_any([home, *req.also_near], max_km) if home else None

        if req.business_id and req.business_id in types:
            scoped = [req.business_id]
        else:
            essentials = [bid for bid in engine.ESSENTIAL_DESERT_TYPES if bid in types]
            scoped = [
                bid
                for bid in essentials
                if req.budget_idr <= 0 or types[bid]["capital_idr"]["min"] <= req.budget_idr
            ]
            if not scoped:
                scoped = essentials

        pool = []
        nearest_map: dict[str, int | None] = {}
        for bid in scoped:
            cells = engine.service_desert_cells(
                region,
                bid,
                limit=5 if req.business_id else 2,
                min_sep_km=1.4 if req.business_id else 1.2,
                within=within,
            )
            for cell in cells:
                item = engine.build_item(region, bid, cell, req.budget_idr, req.profile, home=home)
                if item:
                    dist_m = engine.nearest_provider_distance_m(region, bid, cell)
                    nearest_map[item["id"]] = dist_m
                    pop = int(round(item["break_even_defaults"]["catchment_population"]))
                    rad = int(round(item["catchment_radius_m"]))
                    dist_note = (
                        f" Nearest mapped one is ~{dist_m / 1000:.1f} km away."
                        if dist_m and dist_m >= 1000
                        else (f" Nearest mapped one is ~{dist_m} m away." if dist_m else "")
                    )
                    item["risks"] = [
                        f"Service desert lead: {pop:,} residents within {rad} m with 0 mapped "
                        f"{types[bid]['short_name'].lower()} providers.{dist_note} "
                        "Walk the area to verify informal shops.",
                        *item["risks"],
                    ]
                    pool.append(item)

        pool.sort(
            key=lambda r: (
                fit_rank(r["user_fit"]),
                -(r["break_even_defaults"]["catchment_population"] * max(r["scores"]["expected_count"], 0.5)),
            )
        )
        recommendations = [dict(r, rank=i + 1) for i, r in enumerate(pool[:5])]
        n_cells = len(next(iter(region.scores.values())))
        evaluated = n_cells * len(scoped)

        top_desert_pop = (
            int(round(recommendations[0]["break_even_defaults"]["catchment_population"])) if recommendations else 0
        )
        score_spec = tools.Step(
            "score_locations",
            f"score_locations(service_desert, {req.business_id or 'essential services'})",
            lambda: {
                "summary": (
                    f"{len(recommendations)} populated service-desert zones found · "
                    f"top: {recommendations[0]['area_name']} ({top_desert_pop:,} residents, 0 mapped)"
                    if recommendations
                    else f"{evaluated:,} cell × service pairs checked · no zero-supply desert matched filters"
                ),
                "raw_output": {
                    "filters": {
                        "mode": "service_desert",
                        "business_id": req.business_id or "essential dispersed services",
                        "budget_idr": req.budget_idr,
                        "home": home,
                        "max_distance_km": max_km if home else None,
                        "rule": "existing_count == 0 and populated catchment (anti-commercial-hub bias)",
                    },
                    "evaluated_pairs": evaluated,
                    "top": [
                        {
                            "rank": r["rank"],
                            "business_id": r["business_id"],
                            "area_name": r["area_name"],
                            "h3_index": r["h3_index"],
                            "underserved_residents": int(round(r["break_even_defaults"]["catchment_population"])),
                            "nearest_mapped_provider_m": nearest_map.get(r["id"]),
                            "expected_count": r["scores"]["expected_count"],
                            "existing_count": 0,
                            "gap": r["scores"]["gap"],
                            "feasibility": r["scores"]["feasibility"],
                            "confidence": r["confidence"]["level"],
                        }
                        for r in recommendations
                    ],
                },
                "map_action": (
                    {
                        "type": "highlight_cells",
                        "h3_cells": [r["h3_index"] for r in recommendations],
                        "business_id": recommendations[0]["business_id"],
                    }
                    if recommendations
                    else None
                ),
            },
        )
        async for ev in run.step(score_spec):
            yield ev
        score_step = run.last

        if not recommendations:
            yield {
                "type": "result",
                "data": {
                    **run.base_result(),
                    "heatmap_business_id": req.business_id,
                    "recommendations": [],
                    "avoid": [],
                    "synthesis": None,
                    "empty": {
                        "reason": "No populated zero-supply service desert matched your filters.",
                        # Only advice that changes something: they may already be on every service, without a pin.
                        "suggestions": [
                            *(["Try 'All essential services' instead of a single category."] if req.business_id else []),
                            *(["Widen or remove your distance-from-home pin."] if req.home else []),
                            "Use 'Find ideas' to see spots with few rivals instead of none.",
                        ],
                    },
                },
            }
            return

        top = recommendations[0]
        async for ev in run.step(tools.similar_areas(top)):
            yield ev
        similar = run.last
        async for ev in run.step(tools.demand(region, top["h3_index"], top["catchment_radius_m"], top["business_id"])):
            yield ev
        demand_step = run.last
        async for ev in run.step(tools.permit(top)):
            yield ev
        permit = run.last
        async for ev in run.step(tools.break_even(top)):
            yield ev
        break_even = run.last

        pop_top = int(round(top["break_even_defaults"]["catchment_population"]))
        rad_top = int(round(top["catchment_radius_m"]))
        nearest_m = nearest_map.get(top["id"])
        per_day = required_customers_per_day(top["break_even_defaults"])
        if is_id:
            nearest_clause_id = (
                f" (usaha sejenis terdekat sekitar {nearest_m / 1000:.1f} km)"
                if nearest_m and nearest_m >= 1000
                else (f" (usaha sejenis terdekat sekitar {nearest_m} m)" if nearest_m else "")
            )
            lic_id = _LICENSE_RISK_ID.get(top["permit"]["risk_level"], top["permit"]["risk_level"])
            parts_text = [
                (
                    f"Zona yang paling belum terlayani adalah {top['area_name']} untuk {label_of(top)}: "
                    f"ada {pop_top:,} warga dalam radius {rad_top} m dengan 0 penyedia tercatat{nearest_clause_id}, "
                    f"sedangkan area serupa rata-rata memiliki {top['comparable_areas']['peer_avg_existing']:.1f}.",
                    score_step,
                ),
                (_break_even_sentence(top, per_day, is_id=True), break_even),
                (
                    f"Tingkat perizinannya {lic_id}; peta terbuka bisa melewatkan usaha rumahan, jadi survei langsung "
                    "lingkungan sekitar dan cek zonasi RDTR di GISTARU.",
                    permit,
                ),
            ]
            if not region.is_ready:
                parts_text.insert(0, (_limited_sentence(run, is_id=True), city_profile))
        else:
            nearest_clause = (
                f" (nearest mapped provider is about {nearest_m / 1000:.1f} km away)"
                if nearest_m and nearest_m >= 1000
                else (f" (nearest mapped provider is about {nearest_m} m away)" if nearest_m else "")
            )
            parts_text = [
                (
                    f"The most underserved zone is {top['area_name']} for {top['business_name'].lower()}: "
                    f"{pop_top:,} residents live within {rad_top} m with 0 mapped providers{nearest_clause}, "
                    f"while similar areas average {top['comparable_areas']['peer_avg_existing']:.1f}.",
                    score_step,
                ),
                (_break_even_sentence(top, per_day), break_even),
                (
                    f"Licensing is {top['permit']['license_summary'].split(' — ')[0].lower()}; "
                    "open maps under-count home-based shops, so walk the neighborhood and check RDTR zoning on GISTARU.",
                    permit,
                ),
            ]
            if not region.is_ready:
                parts_text.insert(0, (_limited_sentence(run), city_profile))
        _ = (similar, demand_step)
        yield {
            "type": "result",
            "data": {
                **run.base_result(),
                "heatmap_business_id": top["business_id"],
                "recommendations": recommendations,
                "avoid": [],
                "synthesis": synthesis(parts_text, demo_label=demo_label, is_id=is_id),
            },
        }
        return

    # ------------------------------------------------------------------ M1 / M2: city-wide
    async for ev in run.step(tools.city_profile(region)):
        yield ev
    city_profile = run.last

    home = req.home
    max_km = req.max_distance_km or 3
    near_home = engine.near_any([home, *req.also_near], max_km) if home else None
    # "dekat kampus": a kind of place to be near. A request that carries the field decides, null included (the
    # app sends null once the person removed the condition); otherwise it is read from their sentence.
    near_kind = (
        req.near_anchor_type
        if "near_anchor_type" in req.model_fields_set
        else intent.detect_near_anchor(req.query_text)
    )
    near_place = engine.near_anchor_within(region, near_kind)
    if near_place is None:
        near_kind = None
    within = engine.all_within(near_home, near_place)
    is_find = req.mode == "find_location"
    preference_note = None
    over_budget: list[str] = []
    if is_find:
        scoped = [bid for bid in types if bid == req.business_id]
    else:
        affordable = [bid for bid, bt in types.items() if bt["capital_idr"]["min"] <= req.budget_idr]
        excluded = set(req.excluded_business_ids)
        scoped = [bid for bid in affordable if bid not in excluded] or affordable
        wanted = [bid for bid in req.preferred_business_ids if bid in types]
        if wanted:
            over_budget = [bid for bid in wanted if types[bid]["capital_idr"]["min"] > req.budget_idr]
            fitting = [bid for bid in scoped if bid in wanted]
            if fitting:
                scoped = fitting
                preference_note = f"limited to the requested types: {', '.join(fitting)}"
            else:
                need = min(types[bid]["capital_idr"]["min"] for bid in wanted)
                preference_note = (
                    f"requested types ({', '.join(wanted)}) need at least {fmt_idr(need)} to start; "
                    "showing every type the budget covers instead"
                )

    # Said next to the results: "laundry atau kue" with Rp25 million used to answer about laundry only.
    notes = [
        {
            "code": "over_budget",
            "business_id": bid,
            "business_name": types[bid]["name"],
            "capital_min_idr": float(types[bid]["capital_idr"]["min"]),
        }
        for bid in over_budget
    ]

    basis = run.basis
    pool = []

    def with_opportunity(item: dict) -> dict:
        item["scores"]["opportunity"] = engine.opportunity_for_item(region, item, req.budget_idr, req.profile, basis)
        return item

    for bid in scoped:
        cells = engine.top_cells_by_opportunity(
            region,
            bid,
            req.budget_idr,
            req.profile,
            limit=5 if is_find else 3,
            min_sep_km=1.5 if is_find else 1.2,
            within=within,
            basis=basis,
        )
        for cell in cells:
            item = engine.build_item(region, bid, cell, req.budget_idr, req.profile, home=home)
            if item:
                pool.append(with_opportunity(item))
    # Own premises at the home pin compete on the same market filters as every other cell (rent never enters
    # the ranking), but they are always checked, so the person learns what their own place supports.
    own = engine.home_cell(region, home) if "owns_space" in req.profile.assets else None
    own_items = []
    if own:
        for bid in scoped:
            if own in engine.candidates(region, bid, basis).index:
                item = engine.build_item(region, bid, own, req.budget_idr, req.profile, home=home)
                if item:
                    own_items.append(with_opportunity(item))
        listed = {r["id"] for r in pool}
        pool.extend(r for r in own_items if r["id"] not in listed)
    own_best = (
        max(own_items, key=lambda r: (engine.opportunity_score(r), engine.relative_gap(r, basis))) if own_items else None
    )
    if is_find:
        pool.sort(key=lambda r: (-engine.opportunity_score(r), -engine.ranked_gap(r, basis), r["h3_index"]))
        top = pool[:5]
    else:
        # One idea per business type first, ordered by fit tier and the opportunity index (engine.diverse_top).
        top = engine.diverse_top(pool, basis)
    recommendations = [dict(r, rank=i + 1) for i, r in enumerate(top)]
    avoid = [] if is_find else engine.saturated(region, within)
    engine.mark_same_name(avoid, recommendations)
    n_cells = len(next(iter(region.scores.values())))
    evaluated = n_cells * len(scoped)

    filters = {
        "mode": req.mode,
        "budget_idr": req.budget_idr,
        "business_id": req.business_id if is_find else "all within budget",
        "preferred_business_ids": req.preferred_business_ids or None,
        "excluded_business_ids": req.excluded_business_ids or None,
        "preference_note": preference_note,
        "home": home,
        "other_search_areas": len(req.also_near) or None,
        "max_distance_km": max_km if home else None,
        "near_anchor_type": near_kind,
        "near_anchor_radius_m": engine.NEAR_ANCHOR_RADIUS_M if near_kind else None,
        "feasibility_threshold": f"top {100 - engine.FEASIBILITY_THRESHOLD_PCT}% of city",
        "order": "opportunity index"
        if is_find
        else "fit with the person's profile first, then the opportunity index",
        "cross_type_ranking": None
        if is_find
        else "opportunity index 0-100: market headroom (gap shrunk toward 0 for small counts, discounted where the "
        "business type is thinly mapped), local demand, payback realism, capital fit with the budget, data "
        "confidence, licensing ease and purchasing power; one business type per slot first",
        "opportunity_weights": engine.OPPORTUNITY_WEIGHTS,
        "ranking_basis": basis,
        "ranking_note": engine.BASIS_NOTE[basis],
        "own_premises": (
            {
                "h3_index": own,
                "best_business_id": own_best["business_id"] if own_best else None,
                "best_gap": engine.ranked_gap(own_best, basis) if own_best else None,
                "business_types_with_open_gap": [r["business_id"] for r in own_items],
            }
            if own
            else None
        ),
    }
    label = (
        f"score_locations(business={req.business_id}{f', near={near_kind}' if near_kind else ''})"
        if is_find
        else f"score_locations(budget={fmt_idr(req.budget_idr).replace('IDR ', '')}"
        f"{f', radius={max_km}km' if home else ''}{f', near={near_kind}' if near_kind else ''})"
    )
    score_spec = tools.Step(
        "score_locations",
        label,
        lambda: {
            "summary": (
                f"{evaluated:,} cell × business pairs scored · top {engine.BASIS_GAP_LABEL[basis]} "
                f"{fmt_signed(engine.ranked_gap(recommendations[0], basis))}"
                if recommendations
                else f"{evaluated:,} cell × business pairs scored · nothing passed the filters"
            )
            + (f" · within 1 km of a {near_kind}" if near_kind else ""),
            "raw_output": {
                "filters": filters,
                "business_types_in_budget": scoped,
                "evaluated_pairs": evaluated,
                "top": [
                    {
                        "rank": r["rank"],
                        "business_id": r["business_id"],
                        "area_name": r["area_name"],
                        "kecamatan": r.get("kecamatan"),
                        "h3_index": r["h3_index"],
                        "opportunity_score": engine.opportunity_score(r),
                        "feasibility": r["scores"]["feasibility"],
                        "feasibility_percentile": r["scores"]["feasibility_percentile"],
                        "top_percent_of_city": max(1, 100 - r["scores"]["feasibility_percentile"]),
                        "expected_count": r["scores"]["expected_count"],
                        "existing_count": r["scores"]["existing_count"],
                        "gap": r["scores"]["gap"],
                        **_spread_fields(r, basis),
                        "user_fit": r["user_fit"]["level"],
                        "confidence": r["confidence"]["level"],
                    }
                    for r in recommendations
                ],
            },
            "map_action": (
                {
                    "type": "highlight_cells",
                    "h3_cells": [r["h3_index"] for r in recommendations],
                    "business_id": recommendations[0]["business_id"],
                }
                if recommendations
                else None
            ),
        },
    )
    async for ev in run.step(score_spec):
        yield ev
    score_step = run.last

    if not recommendations:
        cheapest = min(types.values(), key=lambda b: b["capital_idr"]["min"])
        suggestions = []
        # The budget alone rules everything out: moving the pin or widening the radius would change nothing.
        budget_only = not is_find and not scoped
        if budget_only:
            suggestions.append(
                f"Raise the budget to at least {fmt_idr(cheapest['capital_idr']['min'])} — the lowest "
                f"entry point ({cheapest['short_name']})."
            )
        if home and not budget_only:
            suggestions.append(f"Widen the distance from home beyond {max_km} km, or remove the home pin.")
        if near_kind and not budget_only:
            suggestions.append(f"Drop the condition to be near a {near_kind}, or search the whole city.")
        if basis == "conservative" and scoped:
            suggestions.append(
                "Low risk tolerance keeps only areas where most similar areas support more and the data is not "
                "low-confidence. Set risk to Medium to see more leads."
            )
        if is_find:
            suggestions.append("Try another business type — this one has no open gap in a high-feasibility area.")
        if not suggestions:
            suggestions.append("Loosen a filter and run again.")
        yield {
            "type": "result",
            "data": {
                **run.base_result(),
                "heatmap_business_id": req.business_id if is_find else None,
                "recommendations": [],
                "avoid": avoid,
                "synthesis": None,
                "empty": {
                    "reason": (
                        f"No tracked business type starts at {fmt_idr(req.budget_idr)} or less."
                        if not is_find and not scoped
                        else "No area passed the feasibility, gap and distance filters."
                    ),
                    "suggestions": suggestions,
                    # The budget is the only blocker: the app offers to run again at the cheapest entry point and
                    # names the businesses closest to what the person has.
                    **(
                        {
                            "retry_budget_idr": float(cheapest["capital_idr"]["min"]),
                            "closest_options": [
                                {
                                    "business_id": bt["id"],
                                    "business_name": bt["name"],
                                    "capital_min_idr": float(bt["capital_idr"]["min"]),
                                }
                                for bt in sorted(types.values(), key=lambda b: (b["capital_idr"]["min"], b["id"]))[:4]
                            ],
                        }
                        if budget_only
                        else {}
                    ),
                },
            },
        }
        return

    top = recommendations[0]
    async for ev in run.step(tools.similar_areas(top)):
        yield ev
    similar = run.last

    async for ev in run.step(tools.nearest_competitors(region, top)):
        yield ev
    competitors = run.last
    nearest = competitors["raw_output"]["nearest"]

    saturated_step = None
    if not is_find:
        async for ev in run.step(tools.saturated(region, avoid, max_km if home else None)):
            yield ev
        saturated_step = run.last

    async for ev in run.step(tools.permit(top)):
        yield ev
    permit = run.last
    async for ev in run.step(tools.break_even(top)):
        yield ev
    break_even = run.last
    per_day = required_customers_per_day(top["break_even_defaults"])
    ca = top["comparable_areas"]
    if is_id:
        lic_id = _LICENSE_RISK_ID.get(top["permit"]["risk_level"], top["permit"]["risk_level"])
        parts_text = [
            (
                f"Peluang terkuat adalah {label_of(top)} di {top['area_name']}: "
                f"{ca['peer_count']} area mirip rata-rata punya {ca['peer_avg_existing']:.1f} usaha, sedangkan di sini "
                f"tercatat {top['scores']['existing_count']}{_peers_clause(top, is_id=True)}",
                similar,
            ),
            (
                f"Skor permintaannya {top['scores']['feasibility']}/100, artinya mengungguli "
                f"{top['scores']['feasibility']}% area di kota ini.",
                score_step,
            ),
            (
                _break_even_sentence(top, per_day, is_id=True),
                break_even,
            ),
            (
                f"Tingkat perizinannya {lic_id}; zonasi belum terverifikasi otomatis karena data RDTR belum tersedia.",
                permit,
            ),
        ]
        if basis_text := _basis_sentence(
            top, basis, req.profile.risk, drops_low_confidence=basis == "conservative", is_id=True
        ):
            parts_text.insert(1, (basis_text, score_step))
        if nearest:
            parts_text.insert(
                1,
                (
                    f"Pesaing terdekat yang tercatat adalah {nearest[0]['name']}, sekitar {nearest[0]['distance_m']} m "
                    "dari pusat blok.",
                    competitors,
                ),
            )
        if not region.is_ready:
            parts_text.insert(0, (_limited_sentence(run, is_id=True), city_profile))
        if own and not any(r["h3_index"] == own for r in recommendations):
            parts_text.append(
                (
                    f"Di tempat milikmu sendiri, pilihan terkuat adalah {label_of(own_best)}: tercatat "
                    f"{own_best['scores']['existing_count']}, area mirip sekitar "
                    f"{engine.ranked_expected(own_best, basis):.1f}. Tapi belum masuk 5 besar kota."
                    if own_best
                    else "Di pin tempatmu sendiri, semua jenis usaha yang sesuai modalmu sudah sebanyak area mirip atau "
                    "permintaannya di bawah batas rekomendasi.",
                    score_step,
                )
            )
        if saturated_step and avoid:
            worst = avoid[0]
            twin = worst.get("same_name_as")
            where = (
                f"di titik berbeda di {worst['area_name']}, berjarak {twin['distance_km']:g} km dari #{twin['rank']}"
                if twin
                else f"di sekitar {worst['area_name']}"
            )
            parts_text.append(
                (
                    f"Hindari {label_of(worst)} {where}: sudah ada {worst['existing_count']}, area mirip sekitar "
                    f"{worst['expected_count']:.1f}.",
                    saturated_step,
                )
            )
    else:
        parts_text = [
            (
                f"The strongest lead is {top['business_name'].lower()} in {top['area_name']}: "
                f"{ca['peer_count']} similar areas average {ca['peer_avg_existing']:.1f} of them, and "
                f"{top['scores']['existing_count']} are mapped here{_peers_clause(top)}",
                similar,
            ),
            (
                f"Its demand score is {top['scores']['feasibility']}/100: it beats {top['scores']['feasibility']}% of the "
                "city's areas.",
                score_step,
            ),
            (
                _break_even_sentence(top, per_day),
                break_even,
            ),
            (
                f"Licensing is {top['permit']['license_summary'].split(' — ')[0].lower()}; zoning is unverified "
                "because RDTR data is not available.",
                permit,
            ),
        ]
        if basis_text := _basis_sentence(top, basis, req.profile.risk, drops_low_confidence=basis == "conservative"):
            parts_text.insert(1, (basis_text, score_step))
        if nearest:
            parts_text.insert(
                1,
                (
                    f"The closest existing one is {nearest[0]['name']}, about {nearest[0]['distance_m']} m from the "
                    "cell centre.",
                    competitors,
                ),
            )
        if not region.is_ready:
            parts_text.insert(0, (_limited_sentence(run), city_profile))
        if own and not any(r["h3_index"] == own for r in recommendations):
            parts_text.append(
                (
                    f"At your own premises the strongest option is {own_best['business_name'].lower()}: "
                    f"{own_best['scores']['existing_count']} mapped, about "
                    f"{engine.ranked_expected(own_best, basis):.1f} in similar areas. It did not make the top five."
                    if own_best
                    else "None of the business types in your budget has an open gap at your own premises.",
                    score_step,
                )
            )
        if saturated_step and avoid:
            worst = avoid[0]
            twin = worst.get("same_name_as")
            where = (
                f"at a different spot in {worst['area_name']}, {twin['distance_km']:g} km from #{twin['rank']}"
                if twin
                else f"around {worst['area_name']}"
            )
            parts_text.append(
                (
                    f"Avoid {worst['business_name'].lower()} {where}: {worst['existing_count']} already, about "
                    f"{worst['expected_count']:.1f} in similar areas.",
                    saturated_step,
                )
            )
    yield {
        "type": "result",
        "data": {
            **run.base_result(),
            "heatmap_business_id": top["business_id"],
            "recommendations": recommendations,
            "avoid": avoid,
            **({"notes": notes} if notes else {}),
            "synthesis": synthesis(parts_text, demo_label=demo_label, is_id=is_id),
        },
    }
