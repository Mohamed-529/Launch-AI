"""Regression tests for spatial scoring, advisor grounding, and Indian MSME business plans (no LLM, no network)."""

import asyncio
import json

import h3
import numpy as np
import pandas as pd
import pytest
from fastapi.testclient import TestClient

from app import engine
from app.agent import discuss, intent, llm, prompts, template, tools
from app.agent.revise import read_instruction
from app.agent.run import Run
from app.main import _jsonable, app
from app.schemas import (
    AgentDiscussRequest,
    AgentRunRequest,
    BreakEvenOverrides,
    DiscussionRecommendationRef,
    DiscussionSelectedSpot,
    FieldFindings,
    UserProfile,
)
from app.store import get_regions
from pipeline.classify_rules import Classifier
from pipeline.config import load_poi_mapping, load_region
from pipeline.matching import dedupe
from pipeline.steps.anchors import misplaced
from pipeline.steps.export import type_confidence
from pipeline.steps.model import PEER_COUNT, PEERS_PER_AREA, _spread

REGIONS = sorted(get_regions())
pytestmark = pytest.mark.skipif(
    not {"hyderabad", "bengaluru", "chennai"}.issubset(set(REGIONS)),
    reason="needs built Chennai, Bengaluru, and Hyderabad regions",
)


def run(**body) -> dict:
    req = AgentRunRequest(data_mode="live", **{"profile": UserProfile(), **body})

    async def drain() -> list[dict]:
        return [ev async for ev in template.stream(Run(get_regions()[req.city], req, pacing_s=0))]

    events = asyncio.run(drain())
    for ev in events:
        json.dumps(_jsonable(ev["data"]), allow_nan=False)  # the browser cannot parse NaN
    return events[-1]["data"]


# ------------------------------------------------------------------ 1-2: one set of figures, carried everywhere
def test_costs_have_a_line_for_wages_and_differ_per_city():
    regions = get_regions()
    seen = {}
    for rid, region in regions.items():
        cell = region.scores["pharmacy"].index[0]
        d = engine.build_item(region, "pharmacy", cell, 2_500_000, UserProfile())["break_even_defaults"]
        assert d["staff_count"] == 1 and d["staff_role"] == "pharmacist"
        assert d["staff_monthly_inr"] == pytest.approx(region.labor["minimum_wage_inr"], abs=2_000)
        assert engine.monthly_costs(d) == d["monthly_rent_inr"] + d["staff_monthly_inr"] + d["other_monthly_costs_inr"]
        seen[rid] = engine.required_customers_per_day(d)
    assert all(v > 0 for v in seen.values())


def test_nobody_is_told_to_ask_the_rent_of_their_own_shop():
    region = get_regions()["chennai"]
    cell = next(
        c
        for c in region.cells.index
        if engine.build_field_context(region, "laundry", c, 1_000_000, UserProfile()) is not None
    )
    own = engine.build_field_context(region, "laundry", cell, 1_000_000, UserProfile(assets=["owns_space"]))
    renting = engine.build_field_context(region, "laundry", cell, 1_000_000, UserProfile())
    ids = {name: [t["id"] for t in ctx["checklist"]] for name, ctx in (("own", own), ("renting", renting))}
    assert "check-own-premises" in ids["own"] and "verify-actual-rent" not in ids["own"]
    assert "verify-actual-rent" in ids["renting"] and "check-own-premises" not in ids["renting"]


def test_the_ranking_uses_the_costs_the_card_shows():
    region = get_regions()["bengaluru"]
    for profile in (UserProfile(), UserProfile(assets=["owns_space"]), UserProfile(monthly_rent_inr=70_000)):
        for bid in ("pharmacy", "coffee_shop", "grocery"):
            frame = engine.opportunity_frame(region, bid, 2_500_000, profile)
            for cell in frame.index[:5]:
                item = engine.build_item(region, bid, cell, 2_500_000, profile)
                assert engine.opportunity_for_item(region, item, 2_500_000, profile)["score"] == pytest.approx(
                    frame.loc[cell, "opportunity"],
                    abs=0.25,
                )


def test_a_plan_with_changed_costs_quotes_the_index_for_those_costs():
    client = TestClient(app)
    region = get_regions()["chennai"]
    cell = engine.candidates(region, "laundry").index[0]
    body = {"h3_index": cell, "business_id": "laundry", "budget_inr": 1_000_000, "profile": {"skills": []}}
    dossier = client.post("/cities/chennai/dossier", json=body).json()
    plain = client.post("/cities/chennai/business-plan", json=body).json()
    dear = client.post("/cities/chennai/business-plan", json={**body, "overrides": {"monthly_rent_inr": 120_000}}).json()
    assert plain["opportunity_score"] == dossier["scores"]["opportunity"]["score"]
    assert dear["opportunity_score"] < plain["opportunity_score"]
    assert dear["break_even"]["payback_customers_per_day"] > plain["break_even"]["payback_customers_per_day"]


def _discuss(message="?", overrides=None, findings=None) -> discuss.DiscussRun:
    region = get_regions()["chennai"]
    cell = engine.candidates(region, "laundry").index[0]
    selected = DiscussionSelectedSpot(
        business_id="laundry", h3_index=cell, break_even_overrides=overrides, field_findings=findings
    )
    req = AgentDiscussRequest(city="chennai", message=message, budget_inr=1_000_000, selected=selected, data_mode="live")
    return discuss.DiscussRun(region, req, pacing_s=0)


def test_the_advisor_only_sees_the_persons_own_rent():
    run_ = _discuss(findings=FieldFindings(actual_monthly_rent_inr=0, extra_unmapped_competitors=3))
    context = discuss._build_context(run_.region, run_.req, "en")
    selected = context["selected"]
    assert selected["current_costs"]["monthly_rent_inr"] == 0
    assert "break_even_defaults" not in selected
    raw = engine.build_item(run_.region, "laundry", run_.req.selected.h3_index, 1_000_000, UserProfile())
    assert selected["scores"]["existing_count"] == raw["scores"]["existing_count"] + 3
    content, _ = asyncio.run(
        discuss._run_discuss_tool(
            run_, "business_plan", {"business_id": "laundry", "h3_index": run_.req.selected.h3_index}, "en"
        )
    )
    assert json.loads(content)["raw_output"]["monthly_costs"]["rent_inr"] == 0
    assert context["validation"]["spatial_cv"]["activity_recall_pct"] > 0


def test_a_figure_from_before_the_survey_is_not_verified():
    run_ = _discuss(
        findings=FieldFindings(extra_unmapped_competitors=4), overrides=BreakEvenOverrides(monthly_rent_inr=0)
    )
    context = discuss._build_context(run_.region, run_.req, "en")
    cal = context["selected"]["field_calibration"]
    old, new = cal["raw_customers_per_day"], cal["adjusted_customers_per_day"]
    assert old != new
    assert discuss._stale_survey_figures(f"You need {old} customers per day.", context) == [str(old)]
    assert discuss._stale_survey_figures(f"You need {new} customers per day.", context) == []
    assert discuss._stale_survey_figures(f"The target changed from {old} to {new} customers per day.", context) == []


# ------------------------------------------------------------------ 3: peers and order
def test_peers_come_from_many_neighbourhoods():
    areas = np.array([1, 1, 1, 1, 2, 2, 2, 3, 3, 4, 4, 5, 5, 6, 6, 7, 7, 8, -1, -1, -1])
    picked = _spread(np.arange(len(areas)), own=4, areas=areas)
    assert len(picked) == PEER_COUNT
    counts = pd.Series(areas[picked]).value_counts()
    assert 4 not in counts.index and counts.drop(-1, errors="ignore").max() == PEERS_PER_AREA


@pytest.mark.parametrize("rid", REGIONS)
def test_no_recommendable_spot_has_more_shops_than_similar_areas(rid):
    region = get_regions()[rid]
    for bid, frame in region.scores.items():
        ward_key = region.cells["zone"].astype(str) + "|" + region.cells["ward"].astype(str)
        for cell in frame.sample(min(25, len(frame)), random_state=4).index:
            peers = ward_key.loc[list(frame.loc[cell, "peer_cells"])]
            assert ward_key.loc[cell] not in set(peers), (bid, cell)
            assert peers.value_counts().max() <= PEERS_PER_AREA
        lead = frame[frame["eligible"] & (frame["gap"] > engine.MIN_GAP)]
        assert (lead["existing_count"] < lead["expected_count"]).all()


@pytest.mark.parametrize(("rid", "bid"), [("bengaluru", "coffee_shop"), ("chennai", "grocery"), ("hyderabad", "eatery")])
def test_find_mode_lists_by_the_printed_index(rid, bid):
    recs = run(mode="find_location", city=rid, business_id=bid, budget_inr=2_500_000)["recommendations"]
    index = [engine.display_index(r["scores"]["opportunity"]["score"]) for r in recs]
    assert index == sorted(index, reverse=True)


def test_one_demand_number():
    for r in run(mode="recommend", city="hyderabad", budget_inr=2_000_000)["recommendations"]:
        assert r["scores"]["feasibility"] == r["scores"]["feasibility_percentile"] >= 75


# ------------------------------------------------------------------ 4: the advisor
def test_an_answer_cut_off_at_the_token_limit_is_not_an_answer():
    class Client:
        def __init__(self, reason, text):
            choice = type(
                "C", (), {"finish_reason": reason, "message": type("M", (), {"content": text, "tool_calls": None})()}
            )
            create = lambda **_: asyncio.sleep(0, type("R", (), {"choices": [choice], "usage": None})())  # noqa: E731
            self.chat = type("Chat", (), {"completions": type("Comp", (), {"create": staticmethod(create)})()})()

    chain = llm.LLM(
        [
            llm.Provider("a", "m", Client("length", "The strongest lead is"), 5),
            llm.Provider("b", "m", Client("stop", "Complete answer."), 5),
        ]
    )
    assert [p["state"] for p in chain.status()] == ["not used yet", "not used yet"]
    assert asyncio.run(chain.complete([])).content == "Complete answer."
    # /health reports what happened, not what is configured.
    assert [p["state"] for p in chain.status()] == ["not used yet", "answering"]


def test_the_advisor_only_hears_about_age_groups_that_matter():
    region = get_regions()["chennai"]
    cell = region.cells["residents_500m"].idxmax()
    people = {
        bid: tools.demand(region, cell, 500, bid).compute()["raw_output"]["people"]
        for bid in ("coffee_shop", "pharmacy")
    }
    assert not any(k.startswith("children") for k in people["coffee_shop"])
    assert any(k.startswith("children") for k in people["pharmacy"])


def test_the_narrator_reads_the_active_budget_not_the_old_sentence():
    req = AgentRunRequest(
        mode="recommend", city="chennai", budget_inr=500_000, query_text="budget 10 lakh, what fits in T. Nagar?"
    )
    assert "10" not in prompts.current_query_text(req) and "₹5L" in prompts.current_query_text(req)
    same = AgentRunRequest(mode="recommend", city="chennai", budget_inr=1_000_000, query_text="budget 10 lakh")
    assert prompts.current_query_text(same) == "budget 10 lakh"


# ------------------------------------------------------------------ 5: data
@pytest.fixture(scope="module")
def classifier() -> Classifier:
    return Classifier(load_poi_mapping())


@pytest.mark.parametrize(
    ("name", "category", "not_type"),
    [
        ("Commercial Laundry Machine Chennai", "laundry_service", "laundry"),
        ("Laundry Equipment Supplier", "laundry_service", "laundry"),
        ("Franchise Laundry Solutions", "laundry_service", "laundry"),
        ("Apex Pharma Industries Pvt Ltd", "pharmacy", "pharmacy"),
        ("Metro Wholesale Distributors", "pharmacy", "pharmacy"),
        ("Coffee Powder Wholesale Roaster", "cafe", "coffee_shop"),
        ("Plot No 14 Indiranagar", "cafe", "coffee_shop"),
    ],
)
def test_places_that_are_not_the_shop_they_are_filed_as(classifier, name, category, not_type):
    assert classifier.classify(name, overture_category=category, overture_hierarchy=[category]).business_id != not_type


@pytest.mark.parametrize(
    ("name", "category", "expected"),
    [
        ("Sri Murugan Medicals", "pharmacy", "pharmacy"),
        ("Madras Filter Coffee House", "cafe", "coffee_shop"),
        ("QuickWash Dry Cleaning & Laundry", "laundry_service", "laundry"),
        ("Sri Venkateswara Building Materials", "building_supply_store", "building_supply"),
    ],
)
def test_real_shops_with_odd_names_stay(classifier, name, category, expected):
    assert classifier.classify(name, overture_category=category, overture_hierarchy=[category]).business_id == expected


def test_one_shop_pinned_twice_counts_once():
    names = ["FabClean Laundry", "FabClean Laundry", "Coffee Shop", "Coffee Shop", "FabClean Laundry"]
    x = np.array([0.0, 200.0, 0.0, 200.0, 2000.0])
    ids = dedupe(names, x, np.zeros(5), same_name_m=300)
    assert ids[0] == ids[1] != ids[4]  # same distinctive name a block away, not across town
    assert ids[2] != ids[3]  # generic names stay distinct


def test_landmarks_of_other_cities_are_dropped():
    chn, blr = load_region("chennai"), load_region("bengaluru")
    names = pd.Series(["Pune Square", "Anna Salai Metro Chennai", "Express Avenue Chennai", None])
    assert misplaced(names, chn).tolist() == [True, False, False, False]
    names = pd.Series(["Connaught Place Delhi", "Indiranagar Metro Bengaluru", "Chennai Central", "IISc Bengaluru"])
    assert misplaced(names, blr).tolist() == [True, False, True, False]


def test_rent_advice_names_a_landmark_inside_the_city():
    for region in get_regions().values():
        inside = region.anchors[region.anchors["h3_index"].isin(region.cells.index)]["name"].dropna()
        known = set(inside)
        for cell in region.cells.sample(60, random_state=2).index:
            name = engine.rent_landmark(region, cell)
            assert name is None or name in known


def test_coverage_is_measured_against_the_official_register():
    level, reason = type_confidence({"merged_core": 162, "status": "ready"}, "Pharmacy", {"count": 282, "year": 2023})
    assert level == "medium" and "162 of the 282" in reason and "(57%)" in reason
    assert (
        type_confidence({"merged_core": 429, "status": "ready", "est_completeness_pct": 44.0}, "Pharmacy")[0]
        == "medium"
    )


def test_population_and_boundaries():
    regions = get_regions()
    assert all(r.city["population"] > 0 for r in regions.values())
    assert all(len(r.city["area_names"]) > 0 for r in regions.values())


# ------------------------------------------------------------------ 6 and 11: empty answers that say why
def test_a_budget_too_small_does_not_blame_the_distance():
    empty = run(mode="recommend", city="chennai", budget_inr=50_000, home=(80.2496, 13.0418), max_distance_km=3)["empty"]
    assert all("distance" not in s and "home pin" not in s for s in empty["suggestions"])
    assert empty["retry_budget_inr"] >= 300_000 and len(empty["closest_options"]) >= 3


def test_a_business_asked_for_and_out_of_budget_is_named():
    result = run(mode="recommend", city="chennai", budget_inr=450_000, preferred_business_ids=["laundry", "bakery"])
    assert {r["business_id"] for r in result["recommendations"]} == {"laundry"}
    assert [(n["business_id"], n["capital_min_inr"]) for n in result["notes"]] == [("bakery", 500_000)]


@pytest.mark.parametrize("mode", ["service_desert", "recommend", "find_location"])
def test_a_pin_with_nothing_around_it_answers_instead_of_crashing(mode):
    for home in ((78.3800, 17.4400), (78.4867, 17.3850), (78.4100, 17.4200)):
        result = run(
            mode=mode,
            city="hyderabad",
            budget_inr=2_000_000,
            home=home,
            max_distance_km=1,
            business_id="pharmacy" if mode == "find_location" else None,
        )
        assert result["recommendations"] or result["empty"]["reason"]


def test_essential_services_are_essential_and_wanted():
    for rid in REGIONS:
        for r in run(mode="service_desert", city=rid, budget_inr=2_000_000)["recommendations"]:
            assert r["business_id"] in engine.ESSENTIAL_DESERT_TYPES
            assert r["scores"]["feasibility"] >= engine.DESERT_MIN_DEMAND


def test_a_cautious_check_says_that_its_own_filter_emptied_it():
    region = get_regions()["hyderabad"]
    lng, lat = 78.3800, 17.4400
    if h3.latlng_to_cell(lat, lng, 9) not in region.cells.index:
        pytest.skip("test coordinate outside built Hyderabad cells")
    assert run(mode="inspect_point", city="hyderabad", budget_inr=2_000_000, point=(lng, lat))["recommendations"]


# ------------------------------------------------------------------ 7-9: revisions, permits, places
@pytest.mark.parametrize(
    ("text", "overrides"),
    [
        ("rent 0 and pharmacist salary ₹30k", {"monthly_rent_inr": 0, "staff_monthly_inr": 30_000}),
        ("rent 0 and capital ₹15 lakh", {"monthly_rent_inr": 0, "initial_capital_inr": 1_500_000}),
        ("staff salary ₹25k", {"staff_monthly_inr": 25_000}),
        ("target income ₹60k", {"owner_income_inr": 60_000}),
        ("rent ₹50k", {"monthly_rent_inr": 50_000}),
        ("ticket price ₹250", {"avg_ticket_inr": 250}),
        ("revenue 30 lakh", {}),
    ],
)
def test_the_word_next_to_the_amount_decides(text, overrides):
    assert read_instruction(text)["overrides"] == overrides


def test_permits():
    region = get_regions()["chennai"]

    def permit(bid: str) -> dict:
        return engine.build_item(region, bid, region.scores[bid].index[0], 2_500_000, UserProfile())["permit"]

    pharmacy = permit("pharmacy")
    assert pharmacy["risk_level"] == "high"
    text = " ".join(r["text"] for r in pharmacy["special_requirements"])
    assert all(word in text for word in ("Drug Licence", "Pharmacist", "PCI"))
    assert "FSSAI Licence" in [r["tag"] for r in permit("bakery")["special_requirements"]]


def test_two_cities_and_two_areas():
    regions = get_regions()
    both = intent.parse_intent(
        "budget ₹15 lakh grocery store in Bengaluru or Chennai", regions, "chennai"
    )
    assert both["city_id"] == "bengaluru" and both["other_city_ids"] == ["chennai"]
    assert both["business_ids"] == ["grocery"]
    # One city corrected by another is still one city.
    moved = intent.parse_intent("I am from Chennai but want to open in Bengaluru", regions, "chennai")
    assert moved["city_id"] == "bengaluru" and moved["other_city_ids"] == []


def test_searching_around_two_areas_covers_both():
    a, b = (80.2341, 13.0418), (80.2565, 13.0067)
    wide = run(
        mode="find_location",
        city="chennai",
        business_id="laundry",
        budget_inr=1_000_000,
        home=a,
        also_near=[b],
        max_distance_km=2,
    )
    near = [
        min(engine.haversine_km(r["centroid"][1], r["centroid"][0], p[1], p[0]) for p in (a, b))
        for r in wide["recommendations"]
    ]
    assert near and max(near) <= 2


def test_rent_in_the_sentence_is_used():
    parsed = intent.parse_intent("budget ₹12 lakh rent ₹35k per month laundry in Chennai", get_regions(), "chennai")
    assert parsed["budget_inr"] == 1_200_000 and parsed["profile"]["monthly_rent_inr"] == 35_000


# ------------------------------------------------------------------ 12: Indian currency formatting
def test_indian_inr_formatting():
    assert engine.fmt_inr(1_250_000, "en") == "₹12.5L"
    assert engine.fmt_inr(18_000, "en") == "₹18,000"
    text = run(mode="recommend", city="chennai", budget_inr=1_000_000, locale="en")["synthesis"]["text"]
    assert "₹" in text


def test_the_automatic_answer_stays_with_the_spot_and_the_search_area():
    region, home = get_regions()["bengaluru"], (77.6412, 12.9784)
    found = run(
        mode="recommend",
        city="bengaluru",
        budget_inr=2_000_000,
        home=home,
        max_distance_km=3,
        preferred_business_ids=["grocery"],
        locale="en",
    )["recommendations"]
    assert {r["business_id"] for r in found} == {"grocery"}
    refs = [{k: r[k] for k in DiscussionRecommendationRef.model_fields if k in r} for r in found]

    async def answer(message):
        req = AgentDiscussRequest(
            city="bengaluru",
            message=message,
            budget_inr=2_000_000,
            home=home,
            max_distance_km=3,
            recommendations=refs,
            locale="en",
        )
        turn = discuss.DiscussRun(region, req, pacing_s=0)
        events = [ev async for ev in discuss._deterministic_reply(turn, "English")]
        return events[-1]["data"]["text"], turn.last

    text, step = asyncio.run(answer("What if my budget is ₹8 lakh for #1?"))
    assert step["raw_output"]["area_name"] == found[0]["area_name"]
    assert step["raw_output"]["capital"]["total_inr"] == 800_000
    text, step = asyncio.run(answer("Compare ₹8 lakh vs ₹20 lakh"))
    for row in step["raw_output"]["scenarios"]:
        for idea in row["ideas"]:
            lat, lng = h3.cell_to_latlng(idea["h3_index"])
            assert engine.haversine_km(lat, lng, home[1], home[0]) <= 3


def test_no_field_name_reaches_the_reader():
    text = "The model found 60.3% of businesses. [data.validation.spatial_cv] Zoning is unverified [data.selected.field_calibration]."
    assert discuss._clean_discuss_markdown(text) == "The model found 60.3% of businesses. Zoning is unverified."
