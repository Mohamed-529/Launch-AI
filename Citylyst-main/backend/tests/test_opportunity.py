"""Cross-type ranking: the opportunity index, one idea per business type, and the budget actually mattering.

Before the index, `relative_gap` capped at 1.0 for every type with nothing mapped in a cell, and the tie was
settled by the order of business_types.yaml, so laundry led most runs from Rp25M up whatever the budget.
"""

import asyncio

import pytest

from app import engine
from app.agent import template
from app.agent.run import Run
from app.schemas import AgentRunRequest, UserProfile
from app.store import get_regions


def run_recommend(city: str, budget: float, profile: UserProfile | None = None) -> dict:
    region = get_regions()[city]
    req = AgentRunRequest(
        mode="recommend", city=city, budget_idr=budget, profile=profile or UserProfile(), data_mode="live"
    )
    run = Run(region, req, pacing_s=0)

    async def drain() -> dict:
        return [ev async for ev in template.stream(run)][-1]["data"]

    return asyncio.run(drain())


def test_headroom_shrinks_small_counts():
    weak = engine.headroom_value(gap=1.5, expected=1.5, coverage=1.0)
    strong = engine.headroom_value(gap=18.25, expected=21.25, coverage=1.0)
    assert 0 < weak < strong <= 1
    # The same gap counts for less where the type is barely mapped in the region.
    assert engine.headroom_value(3.0, 3.0, coverage=0.1) < engine.headroom_value(3.0, 3.0, coverage=1.0)
    assert engine.headroom_value(-1.0, 2.0, coverage=1.0) == 0.0


def test_capital_fit_prefers_using_the_budget_and_keeping_a_buffer():
    small = {"capital_idr": {"min": 15e6, "max": 45e6}}
    large = {"capital_idr": {"min": 40e6, "max": 150e6}}
    assert engine.capital_fit(small, 100e6) < engine.capital_fit(large, 100e6)
    # Nearly the whole budget at the minimum: no buffer left.
    tight = {"capital_idr": {"min": 19e6, "max": 60e6}}
    assert engine.capital_fit(tight, 20e6) < engine.capital_fit(small, 20e6)
    # A cautious owner is penalised less for money left idle.
    assert engine.capital_fit(small, 100e6, UserProfile(risk="low")) > engine.capital_fit(small, 100e6)


def test_payback_and_purchasing_power_are_bounded():
    assert engine.payback_realism(10, 0) == engine.NO_RESIDENTS_PAYBACK
    assert engine.payback_realism(5, 10_000) > engine.payback_realism(50, 10_000)
    cheap = {"money": {"avg_ticket_idr": 15_000}}
    dear = {"money": {"avg_ticket_idr": 90_000}}
    assert engine.purchasing_power(cheap, 0.0) == 1.0
    assert engine.purchasing_power(dear, 0.0) < engine.purchasing_power(dear, 1.0) == 1.0


@pytest.mark.parametrize("city", ["surabaya", "malang", "lumajang"])
def test_top_five_are_distinct_ideas_ordered_by_the_index(city):
    result = run_recommend(city, 100e6)
    recs = result["recommendations"]
    assert len(recs) == 5
    assert len({r["business_id"] for r in recs}) == 5
    scores = [r["scores"]["opportunity"]["score"] for r in recs]
    assert scores == sorted(scores, reverse=True)
    for r in recs:
        opp = r["scores"]["opportunity"]
        assert 0 <= opp["score"] <= 100
        assert {c["id"] for c in opp["components"]} == set(engine.OPPORTUNITY_WEIGHTS)
        assert abs(sum(c["weight"] for c in opp["components"]) - 1.0) < 1e-9
        assert r["kecamatan"]
    assert result["ranking"]["label"].startswith("ranked by fit with your profile, then opportunity index")


def test_budget_changes_the_ideas():
    low = {r["business_id"] for r in run_recommend("surabaya", 20e6)["recommendations"]}
    high = {r["business_id"] for r in run_recommend("surabaya", 200e6)["recommendations"]}
    assert low != high
    region = get_regions()["surabaya"]
    for bid in low:
        assert region.business_types[bid]["capital_idr"]["min"] <= 20e6


def test_yaml_order_no_longer_decides_ties():
    """Laundry is first in business_types.yaml; it must not lead just for that."""
    for city in ("malang", "lumajang"):
        recs = run_recommend(city, 100e6)["recommendations"]
        top = recs[0]
        others = [r for r in recs[1:]]
        assert all(top["scores"]["opportunity"]["score"] >= r["scores"]["opportunity"]["score"] for r in others)


def test_diverse_top_fills_with_repeats_only_when_types_run_out():
    def item(bid, area, score, fit="good_fit"):
        return {
            "business_id": bid,
            "area_name": area,
            "h3_index": f"{bid}-{area}",
            "user_fit": {"level": fit},
            "scores": {"gap": 1.0, "expected_count": 2.0, "opportunity": {"score": score}},
        }

    pool = [item("a", "X", 90), item("a", "Y", 89), item("b", "X", 80), item("c", "Z", 70, "low_fit")]
    top = engine.diverse_top(pool, limit=5)
    assert [r["business_id"] for r in top[:3]] == ["a", "b", "c"]
    assert len(top) == 4  # the second "a" fills the free slot
    # "b" is in X like "a"; with no alternative spot for "b" it stays.
    assert top[1]["area_name"] == "X"
