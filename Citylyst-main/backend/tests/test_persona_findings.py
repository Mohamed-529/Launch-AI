"""What five testers ran into on 22 December 2026, one test per confirmed finding (no LLM, no network)."""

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
pytestmark = pytest.mark.skipif(set(REGIONS) != {"lumajang", "malang", "surabaya"}, reason="needs all three regions")


def run(**body) -> dict:
    req = AgentRunRequest(data_mode="live", **{"profile": UserProfile(), **body})

    async def drain() -> list[dict]:
        return [ev async for ev in template.stream(Run(get_regions()[req.city], req, pacing_s=0))]

    events = asyncio.run(drain())
    for ev in events:
        json.dumps(_jsonable(ev["data"]), allow_nan=False)  # the browser cannot parse NaN
    return events[-1]["data"]


# ------------------------------------------------------------------ 1–2: one set of figures, carried everywhere
def test_costs_have_a_line_for_wages_and_differ_per_city():
    regions = get_regions()
    seen = {}
    for rid, region in regions.items():
        cell = region.scores["pharmacy"].index[0]
        d = engine.build_item(region, "pharmacy", cell, 150e6, UserProfile())["break_even_defaults"]
        assert d["staff_count"] == 1 and d["staff_role"] == "pharmacist"
        assert d["staff_monthly_idr"] == pytest.approx(region.labor["umk_idr"], abs=10_000)
        assert engine.monthly_costs(d) == d["monthly_rent_idr"] + d["staff_monthly_idr"] + d["other_monthly_costs_idr"]
        seen[rid] = engine.required_customers_per_day(d)
    assert seen["surabaya"] > seen["malang"] > seen["lumajang"]


def test_nobody_is_told_to_ask_the_rent_of_their_own_shop():
    region = get_regions()["surabaya"]
    cell = next(
        c
        for c in region.cells.index
        if engine.build_field_context(region, "laundry", c, 50e6, UserProfile()) is not None
    )
    own = engine.build_field_context(region, "laundry", cell, 50e6, UserProfile(assets=["owns_space"]))
    renting = engine.build_field_context(region, "laundry", cell, 50e6, UserProfile())
    ids = {name: [t["id"] for t in ctx["checklist"]] for name, ctx in (("own", own), ("renting", renting))}
    assert "check-own-premises" in ids["own"] and "verify-actual-rent" not in ids["own"]
    assert "verify-actual-rent" in ids["renting"] and "check-own-premises" not in ids["renting"]


def test_the_ranking_uses_the_costs_the_card_shows():
    region = get_regions()["malang"]
    for profile in (UserProfile(), UserProfile(assets=["owns_space"]), UserProfile(monthly_rent_idr=7e6)):
        for bid in ("pharmacy", "coffee_shop", "grocery"):
            frame = engine.opportunity_frame(region, bid, 200e6, profile)
            for cell in frame.index[:5]:
                item = engine.build_item(region, bid, cell, 200e6, profile)
                assert engine.opportunity_for_item(region, item, 200e6, profile)["score"] == pytest.approx(
                    frame.loc[cell, "opportunity"],
                    abs=0.25,  # the card rounds the demand score to a whole number
                )


def test_a_plan_with_changed_costs_quotes_the_index_for_those_costs():
    client = TestClient(app)
    region = get_regions()["surabaya"]
    cell = engine.candidates(region, "laundry").index[0]
    body = {"h3_index": cell, "business_id": "laundry", "budget_idr": 50e6, "profile": {"skills": []}}
    dossier = client.post("/cities/surabaya/dossier", json=body).json()
    plain = client.post("/cities/surabaya/business-plan", json=body).json()
    dear = client.post("/cities/surabaya/business-plan", json={**body, "overrides": {"monthly_rent_idr": 12e6}}).json()
    assert plain["opportunity_score"] == dossier["scores"]["opportunity"]["score"]
    assert dear["opportunity_score"] < plain["opportunity_score"]
    assert dear["break_even"]["payback_customers_per_day"] > plain["break_even"]["payback_customers_per_day"]


def _discuss(message="?", overrides=None, findings=None) -> discuss.DiscussRun:
    region = get_regions()["surabaya"]
    cell = engine.candidates(region, "laundry").index[0]
    selected = DiscussionSelectedSpot(
        business_id="laundry", h3_index=cell, break_even_overrides=overrides, field_findings=findings
    )
    req = AgentDiscussRequest(city="surabaya", message=message, budget_idr=50e6, selected=selected, data_mode="live")
    return discuss.DiscussRun(region, req, pacing_s=0)


def test_the_advisor_only_sees_the_persons_own_rent():
    run_ = _discuss(findings=FieldFindings(actual_monthly_rent_idr=0, extra_unmapped_competitors=3))
    context = discuss._build_context(run_.region, run_.req, "id")
    selected = context["selected"]
    assert selected["current_costs"]["monthly_rent_idr"] == 0
    assert "break_even_defaults" not in selected
    raw = engine.build_item(run_.region, "laundry", run_.req.selected.h3_index, 50e6, UserProfile())
    assert selected["scores"]["existing_count"] == raw["scores"]["existing_count"] + 3
    # The tools start from the same figures, also when the model leaves the rent out of its call.
    content, _ = asyncio.run(
        discuss._run_discuss_tool(
            run_, "business_plan", {"business_id": "laundry", "h3_index": run_.req.selected.h3_index}, "id"
        )
    )
    assert json.loads(content)["raw_output"]["monthly_costs"]["rent_idr"] == 0
    assert context["validation"]["spatial_cv"]["activity_recall_pct"] > 0


def test_a_figure_from_before_the_survey_is_not_verified():
    run_ = _discuss(
        findings=FieldFindings(extra_unmapped_competitors=4), overrides=BreakEvenOverrides(monthly_rent_idr=0)
    )
    context = discuss._build_context(run_.region, run_.req, "id")
    cal = context["selected"]["field_calibration"]
    old, new = cal["raw_customers_per_day"], cal["adjusted_customers_per_day"]
    assert old != new
    assert discuss._stale_survey_figures(f"Kamu butuh {old} pelanggan per hari.", context) == [str(old)]
    assert discuss._stale_survey_figures(f"Kamu butuh {new} pelanggan per hari.", context) == []
    assert discuss._stale_survey_figures(f"Targetnya turun dari {old} menjadi {new} pelanggan per hari.", context) == []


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
        kel = region.cells["kecamatan"].astype(str) + "|" + region.cells["kelurahan"].astype(str)
        for cell in frame.sample(min(25, len(frame)), random_state=4).index:
            peers = kel.loc[list(frame.loc[cell, "peer_cells"])]
            assert kel.loc[cell] not in set(peers), (bid, cell)
            assert peers.value_counts().max() <= PEERS_PER_AREA
        lead = frame[frame["eligible"] & (frame["gap"] > engine.MIN_GAP)]
        assert (lead["existing_count"] < lead["expected_count"]).all()


@pytest.mark.parametrize(("rid", "bid"), [("malang", "coffee_shop"), ("surabaya", "grocery"), ("lumajang", "eatery")])
def test_find_mode_lists_by_the_printed_index(rid, bid):
    recs = run(mode="find_location", city=rid, business_id=bid, budget_idr=200e6)["recommendations"]
    index = [engine.display_index(r["scores"]["opportunity"]["score"]) for r in recs]
    assert index == sorted(index, reverse=True)


def test_one_demand_number():
    for r in run(mode="recommend", city="lumajang", budget_idr=150e6)["recommendations"]:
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
            llm.Provider("a", "m", Client("length", "Peluang terkuat adalah"), 5),
            llm.Provider("b", "m", Client("stop", "Utuh."), 5),
        ]
    )
    assert [p["state"] for p in chain.status()] == ["not used yet", "not used yet"]
    assert asyncio.run(chain.complete([])).content == "Utuh."
    # /health reports what happened, not what is configured.
    assert [p["state"] for p in chain.status()] == ["not used yet", "answering"]


def test_the_advisor_only_hears_about_age_groups_that_matter():
    region = get_regions()["surabaya"]
    cell = region.cells["residents_500m"].idxmax()
    people = {
        bid: tools.demand(region, cell, 500, bid).compute()["raw_output"]["people"]
        for bid in ("coffee_shop", "pharmacy")
    }
    assert not any(k.startswith("children") for k in people["coffee_shop"])
    assert any(k.startswith("children") for k in people["pharmacy"])


def test_the_narrator_reads_the_active_budget_not_the_old_sentence():
    req = AgentRunRequest(
        mode="recommend", city="surabaya", budget_idr=2e6, query_text="punya 10 juta, usaha apa di Gubeng?"
    )
    assert "10" not in prompts.current_query_text(req) and "Rp2 juta" in prompts.current_query_text(req)
    same = AgentRunRequest(mode="recommend", city="surabaya", budget_idr=10e6, query_text="punya 10 juta")
    assert prompts.current_query_text(same) == "punya 10 juta"


# ------------------------------------------------------------------ 5: data
@pytest.fixture(scope="module")
def classifier() -> Classifier:
    return Classifier(load_poi_mapping())


@pytest.mark.parametrize(
    ("name", "category", "not_type"),
    [
        ("Jual Mesin Laundry Surabaya", "laundry_service", "laundry"),
        ("Suplier Mesin Laundry", "laundry_service", "laundry"),
        ("Franchise Bisnis Laundry 0814", "laundry_service", "laundry"),
        ("PT. Merapi Utama Pharma", "pharmacy", "pharmacy"),
        ("Toko Jamu Boeyoet", "pharmacy", "pharmacy"),
        ("Kantor High Desert Surabaya", "pharmacy", "pharmacy"),
        ("Burger Van Malang", "cafe", "coffee_shop"),
        ("Jln Ciwulan", "cafe", "coffee_shop"),
        ("Es Durian om Wok", "cafe", "coffee_shop"),
    ],
)
def test_places_that_are_not_the_shop_they_are_filed_as(classifier, name, category, not_type):
    assert classifier.classify(name, overture_category=category, overture_hierarchy=[category]).business_id != not_type


@pytest.mark.parametrize(
    ("name", "category", "expected"),
    [
        ("Apotek Herbal", "pharmacy", "pharmacy"),
        ("Kedai Kopi dan Ketan Bubuk Aqila", "cafe", "coffee_shop"),
        ("Studio Bakso & Kopi Studio 24", "cafe", "coffee_shop"),
        ("cucibaju.id (Laundry, Cuci Baju, Parfum)", "laundry_service", "laundry"),
        ("PT Beton Jaya", "building_supply_store", "building_supply"),  # a company can be the real rival here
    ],
)
def test_real_shops_with_odd_names_stay(classifier, name, category, expected):
    assert classifier.classify(name, overture_category=category, overture_hierarchy=[category]).business_id == expected


def test_one_shop_pinned_twice_counts_once():
    names = ["Fadia Laundry", "Fadia Laundry", "Warung Kopi", "Warung Kopi", "Fadia Laundry"]
    x = np.array([0.0, 200.0, 0.0, 200.0, 2000.0])
    ids = dedupe(names, x, np.zeros(5), same_name_m=300)
    assert ids[0] == ids[1] != ids[4]  # the same distinctive name a block away, but not across town
    assert ids[2] != ids[3]  # "Warung Kopi" is what many different shops are called


def test_landmarks_of_other_cities_are_dropped():
    sby, mlg = load_region("surabaya"), load_region("malang")
    names = pd.Series(["Bekasi square", "Halte Bus Embong Malang", "Plaza Surabaya", "Pasar Atom", None])
    assert misplaced(names, sby).tolist() == [True, False, False, False, False]
    names = pd.Series(["Pasar Atom Mall", "SDN Bandungrejosari I", "Kota Surabaya", "Universitas Brawijaya"])
    assert misplaced(names, mlg).tolist() == [True, False, True, False]
    for rid, wrong in (("surabaya", "bekasi"), ("malang", "pasar atom mall")):
        anchors = get_regions()[rid].anchors["name"].fillna("").str.lower()
        assert not anchors.str.contains(wrong).any()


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
    # Under half mapped is not "high", whatever the area looks like.
    assert (
        type_confidence({"merged_core": 429, "status": "ready", "est_completeness_pct": 44.0}, "Pharmacy")[0]
        == "medium"
    )


def test_population_and_boundaries():
    regions = get_regions()
    assert regions["lumajang"].city["population"] == pytest.approx(1_150_000, rel=0.001)
    assert all(r.city["population_year"] == 2025 for r in regions.values())
    assert {rid: len(r.city["area_names"]) for rid, r in regions.items()} == {
        "lumajang": 205,
        "malang": 57,
        "surabaya": 154,
    }


# ------------------------------------------------------------------ 6 and 11: empty answers that say why
def test_a_budget_too_small_does_not_blame_the_distance():
    empty = run(mode="recommend", city="surabaya", budget_idr=5e6, home=(112.752, -7.28), max_distance_km=3)["empty"]
    assert all("distance" not in s and "home pin" not in s for s in empty["suggestions"])
    assert empty["retry_budget_idr"] == 15e6 and len(empty["closest_options"]) >= 3


def test_a_business_asked_for_and_out_of_budget_is_named():
    result = run(mode="recommend", city="surabaya", budget_idr=25e6, preferred_business_ids=["laundry", "bakery"])
    assert {r["business_id"] for r in result["recommendations"]} == {"laundry"}
    assert [(n["business_id"], n["capital_min_idr"]) for n in result["notes"]] == [("bakery", 30e6)]


@pytest.mark.parametrize("mode", ["service_desert", "recommend", "find_location"])
def test_a_pin_with_nothing_around_it_answers_instead_of_crashing(mode):
    """`frame[[]]` selects no columns, so "Semua layanan esensial" near a pin in Lumajang ended in a KeyError."""
    for home in ((113.24, -8.10), (113.0, -8.3), (112.9, -8.0)):
        result = run(
            mode=mode,
            city="lumajang",
            budget_idr=150e6,
            home=home,
            max_distance_km=1,
            business_id="pharmacy" if mode == "find_location" else None,
        )
        assert result["recommendations"] or result["empty"]["reason"]


def test_essential_services_are_essential_and_wanted():
    for rid in REGIONS:
        for r in run(mode="service_desert", city=rid, budget_idr=150e6)["recommendations"]:
            assert r["business_id"] in engine.ESSENTIAL_DESERT_TYPES
            assert r["scores"]["feasibility"] >= engine.DESERT_MIN_DEMAND


def test_a_cautious_check_says_that_its_own_filter_emptied_it():
    region = get_regions()["lumajang"]
    lng, lat = 113.2236, -8.12
    assert h3.latlng_to_cell(lat, lng, 9) in region.cells.index
    assert run(mode="inspect_point", city="lumajang", budget_idr=150e6, point=(lng, lat))["recommendations"]
    empty = run(
        mode="inspect_point", city="lumajang", budget_idr=150e6, point=(lng, lat), profile=UserProfile(risk="low")
    )["empty"]
    assert empty["reason"].startswith("Your low risk setting filtered everything out")


# ------------------------------------------------------------------ 7–9: revisions, permits, places
@pytest.mark.parametrize(
    ("text", "overrides"),
    [
        ("sewa 0 + gaji apoteker 3 jt", {"monthly_rent_idr": 0, "staff_monthly_idr": 3e6}),
        ("sewa nol dan modal 90 juta", {"monthly_rent_idr": 0, "initial_capital_idr": 90e6}),
        ("gaji karyawan 2 juta", {"staff_monthly_idr": 2e6}),
        ("gaji 4 juta", {"owner_income_idr": 4e6}),
        ("sewa 10 juta", {"monthly_rent_idr": 10e6}),
        ("sewa 6 jt per bulan", {"monthly_rent_idr": 6e6}),
        ("harga jual jadi Rp20.000", {"avg_ticket_idr": 20e3}),
        ("harga sewa Rp2.000.000 per bulan", {"monthly_rent_idr": 2e6}),
        ("mau penghasilan 3 juta per bulan", {"owner_income_idr": 3e6}),
        ("omzet 30 juta", {}),
    ],
)
def test_the_word_next_to_the_amount_decides(text, overrides):
    assert read_instruction(text)["overrides"] == overrides


def test_permits():
    region = get_regions()["surabaya"]

    def permit(bid: str) -> dict:
        return engine.build_item(region, bid, region.scores[bid].index[0], 200e6, UserProfile())["permit"]

    pharmacy = permit("pharmacy")
    assert pharmacy["risk_level"] == "high"
    text = " ".join(r["text"] for r in pharmacy["special_requirements"])
    assert all(word in text for word in ("SIA", "SIPA", "STRA", "Apoteker Penanggung Jawab"))
    assert "if issuing certificates" not in permit("tutoring")["special_requirements"][0]["text"]
    assert [r["tag"] for r in permit("bakery")["special_requirements"]] == ["SPP-IRT", "Halal"]


def test_two_cities_and_two_areas():
    regions = get_regions()
    both = intent.parse_intent(
        "modal 200 juta usaha kebutuhan pokok di Malang daerah Sukun atau Surabaya", regions, "surabaya"
    )
    assert both["city_id"] == "malang" and both["other_city_ids"] == ["surabaya"]
    assert both["area"]["name"] == "Sukun" and both["business_ids"] == ["grocery"]
    areas = intent.parse_intent("modal 10jt usaha malam hari di gubeng ato ngagel sby", regions, "malang")
    assert [areas["area"]["name"], *(a["name"] for a in areas["other_areas"])] == ["Gubeng", "Ngagel"]
    assert areas["profile"]["time"] == "part_time"
    # One city corrected by another is still one city.
    moved = intent.parse_intent("Saya dari Surabaya tapi mau buka usaha di Malang", regions, "surabaya")
    assert moved["city_id"] == "malang" and moved["other_city_ids"] == []


def test_searching_around_two_areas_covers_both():
    a, b = (112.7520, -7.2650), (112.6700, -7.2900)
    wide = run(
        mode="find_location",
        city="surabaya",
        business_id="laundry",
        budget_idr=50e6,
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
    parsed = intent.parse_intent("modal 60 juta sewa 2 juta per bulan laundry di Rungkut", get_regions(), "surabaya")
    assert parsed["budget_idr"] == 60e6 and parsed["profile"]["monthly_rent_idr"] == 2e6


# ------------------------------------------------------------------ 12: one language at a time
def test_indonesian_text_uses_indonesian_numbers():
    assert engine.fmt_idr(37_500_000, "id") == "Rp37,5 juta" and engine.fmt_idr(18_000, "id") == "Rp18.000"
    assert engine.id_numbers("1,090 sel, 11.6 usaha, KBLI 47721") == "1.090 sel, 11,6 usaha, KBLI 47721"
    text = run(mode="recommend", city="surabaya", budget_idr=50e6, locale="id")["synthesis"]["text"]
    assert "IDR" not in text and "celah" not in text


def test_the_automatic_answer_stays_with_the_spot_and_the_search_area():
    region, home = get_regions()["malang"], (112.611511, -7.993203)
    found = run(
        mode="recommend",
        city="malang",
        budget_idr=200e6,
        home=home,
        max_distance_km=3,
        preferred_business_ids=["grocery"],
        locale="id",
    )["recommendations"]
    assert {r["business_id"] for r in found} == {"grocery"}
    refs = [{k: r[k] for k in DiscussionRecommendationRef.model_fields if k in r} for r in found]

    async def answer(message):
        req = AgentDiscussRequest(
            city="malang",
            message=message,
            budget_idr=200e6,
            home=home,
            max_distance_km=3,
            recommendations=refs,
            locale="id",
        )
        turn = discuss.DiscussRun(region, req, pacing_s=0)
        events = [ev async for ev in discuss._deterministic_reply(turn, "Indonesian")]
        return events[-1]["data"]["text"], turn.last

    text, step = asyncio.run(answer("Kalau modal cuma 75 juta apa masih aman buat #1?"))
    assert step["raw_output"]["area_name"] == found[0]["area_name"] and "Cukup untuk mulai" in text
    assert step["raw_output"]["capital"]["total_idr"] == 75_000_000
    assert "Belum cukup" in asyncio.run(answer("Kalau modal cuma 10 juta apa masih aman buat #1?"))[0]
    text, step = asyncio.run(answer("Bandingkan modal 75 juta vs 200 juta"))
    assert "Motorcycle workshop" not in text
    for row in step["raw_output"]["scenarios"]:
        for idea in row["ideas"]:
            lat, lng = h3.cell_to_latlng(idea["h3_index"])
            assert engine.haversine_km(lat, lng, home[1], home[0]) <= 3
    assert "toko kelontong" in asyncio.run(answer("Kenapa Lowokwaru tidak muncul di hasil?"))[0]


def test_no_field_name_reaches_the_reader():
    text = "Model menemukan 60,3% usaha. [data.validation.spatial_cv] Zonasi belum dicek [data.selected.field_calibration]."
    assert discuss._clean_discuss_markdown(text) == "Model menemukan 60,3% usaha. Zonasi belum dicek."
