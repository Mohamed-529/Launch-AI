"""Business-plan figures, the discussion's planning tools and the document revision endpoint."""

from __future__ import annotations

import json

import pytest
from fastapi.testclient import TestClient

from app import engine, plan
from app.agent.revise import read_instruction
from app.main import app
from app.schemas import UserProfile
from app.store import get_regions

PROFILE = {"skills": [], "time": "full_time", "risk": "medium"}
BUDGET = 1_000_000


@pytest.fixture(scope="module")
def client() -> TestClient:
    return TestClient(app)


@pytest.fixture(autouse=True)
def fast_pacing(monkeypatch):
    monkeypatch.setattr("app.agent.discuss.DISCUSS_PACING_S", 0.0)


@pytest.fixture(scope="module")
def spots():
    region = get_regions()["chennai"]
    cells = engine.top_cells(region, "laundry", limit=2, min_sep_km=1.2, basis="median")
    items = [
        engine.build_item(region, "laundry", c, BUDGET, UserProfile(**PROFILE), rank=i + 1)
        for i, c in enumerate(cells)
    ]
    return region, items


def _stream(client: TestClient, body: dict) -> list[tuple[str, dict]]:
    events, current = [], None
    with client.stream("POST", "/agent/discuss", json={"data_mode": "live", **body}) as response:
        assert response.status_code == 200
        for line in response.iter_lines():
            if line.startswith("event:"):
                current = line[6:].strip()
            elif line.startswith("data:"):
                events.append((current, json.loads(line[5:])))
    return events


def _body(items, message: str, selected: bool = True) -> dict:
    body = {
        "city": "chennai",
        "message": message,
        "mode": "recommend",
        "budget_inr": BUDGET,
        "profile": PROFILE,
        "recommendations": [
            {k: it[k] for k in ("rank", "id", "business_id", "business_name", "area_name", "h3_index")} for it in items
        ],
    }
    if selected:
        body["selected"] = {k: items[0][k] for k in ("business_id", "h3_index", "area_name")}
    return body


def _done_tools(events) -> list[str]:
    return [d["tool"] for k, d in events if k == "step" and d["status"] == "done"]


# ------------------------------------------------------------------ plan arithmetic
def test_plan_capital_lines_add_up_and_base_scenario_pays_back_on_target(spots):
    region, items = spots
    p = plan.business_plan(region, items[0], BUDGET, UserProfile(**PROFILE))
    assert sum(line["inr"] for line in p["capital"]["lines"]) == p["capital"]["total_inr"]
    rows = {r["id"]: r for r in p["scenarios"]}
    assert rows["conservative"]["customers_per_day"] <= rows["base"]["customers_per_day"] <= rows["optimistic"]["customers_per_day"]
    assert rows["base"]["payback_months"] == pytest.approx(p["break_even"]["payback_months_target"], abs=0.2)
    assert p["break_even"]["operating_customers_per_day"] <= p["break_even"]["payback_customers_per_day"]


def test_plan_overrides_change_figures_and_are_marked_as_user_values(spots):
    region, items = spots
    p = plan.business_plan(
        region, items[0], BUDGET, UserProfile(**PROFILE), {"initial_capital_inr": 800_000, "monthly_rent_inr": 35_000}
    )
    assert p["capital"]["total_inr"] == 800_000
    assert p["monthly_costs"]["rent_inr"] == 35_000
    assert p["assumptions_meta"]["initial_capital_inr"] == "user"
    assert p["assumptions_meta"]["monthly_rent_inr"] == "user"


def test_business_plan_endpoint(client, spots):
    _, items = spots
    body = {"h3_index": items[0]["h3_index"], "business_id": "laundry", "budget_inr": BUDGET, "profile": PROFILE}
    res = client.post("/cities/chennai/business-plan", json={**body, "overrides": {"avg_ticket_inr": 250}})
    assert res.status_code == 200
    data = res.json()
    assert data["unit_economics"]["avg_ticket_inr"] == 250
    assert data["area_name"] == items[0]["area_name"]
    assert len(data["scenarios"]) == 3
    assert client.post("/cities/chennai/business-plan", json={**body, "h3_index": "89000000000ffff"}).status_code == 404


# ------------------------------------------------------------------ discussion routing
def test_discuss_business_plan_for_rank_reference(client, spots):
    _, items = spots
    events = _stream(client, _body(items, "Build a business plan for #2", selected=False))
    step = next(d for k, d in events if k == "step" and d["status"] == "done" and d["tool"] == "business_plan")
    assert step["raw_output"]["h3_index"] == items[1]["h3_index"]
    msg = events[-1][1]
    assert events[-1][0] == "message" and msg["flagged_numbers"] == []
    assert "simulation" in msg["text"].lower()


def test_discuss_plan_reads_rent_and_capital_from_message(client, spots):
    _, items = spots
    events = _stream(client, _body(items, "Calculate break-even if rent is ₹35k per month"))
    step = next(d for k, d in events if k == "step" and d["status"] == "done" and d["tool"] == "business_plan")
    assert step["raw_output"]["monthly_costs"]["rent_inr"] == 35_000


def test_discuss_budget_scenarios(client, spots):
    _, items = spots
    events = _stream(client, _body(items, "Compare ₹8 lakh vs ₹20 lakh"))
    assert "budget_scenarios" in _done_tools(events)
    step = next(d for k, d in events if k == "step" and d["status"] == "done" and d["tool"] == "budget_scenarios")
    budgets = [row["budget_inr"] for row in step["raw_output"]["scenarios"]]
    assert 800_000 in budgets and 2_000_000 in budgets


def test_discuss_top_spots_for_named_business(client, spots):
    _, items = spots
    events = _stream(client, _body(items, "Where is the best location for a coffee shop?"))
    step = next(d for k, d in events if k == "step" and d["status"] == "done" and d["tool"] == "top_spots")
    assert step["raw_output"]["business_id"] == "coffee_shop"
    assert step["map_action"]["type"] == "highlight_cells"


def test_discuss_competitor_analysis_with_rank_reference(client, spots):
    _, items = spots
    events = _stream(client, _body(items, "Competitor analysis for #1", selected=False))
    assert "get_competitors" in _done_tools(events)


# ------------------------------------------------------------------ document revision
@pytest.mark.parametrize(
    ("text", "overrides", "show", "hide", "strategy"),
    [
        ("change capital to ₹12L", {"initial_capital_inr": 1_200_000}, [], [], False),
        ("rent ₹35k per month and price ₹250", {"monthly_rent_inr": 35_000, "avg_ticket_inr": 250}, [], [], False),
        ("remove roadmap section and add competitors", {}, ["competitors"], ["roadmap"], False),
        ("margin 45% and payback 2 years", {"gross_margin_pct": 45, "payback_months": 24}, [], [], False),
        ("adapt strategy for part-time operations", {}, ["strategy"], [], True),
        ("set capital to ₹15L and remove the roadmap", {"initial_capital_inr": 1_500_000}, [], ["roadmap"], False),
        (
            "Set capital to ₹10L and rent ₹40k a month",
            {"initial_capital_inr": 1_000_000, "monthly_rent_inr": 40_000},
            [],
            [],
            False,
        ),
    ],
)
def test_read_instruction(text, overrides, show, hide, strategy):
    out = read_instruction(text)
    assert out["overrides"] == overrides
    assert out["show"] == show
    assert out["hide"] == hide
    assert out["strategy"] is strategy


def test_revise_document_recomputes_plan_and_toggles_sections(client, spots):
    _, items = spots
    base = {
        "city": "chennai",
        "h3_index": items[0]["h3_index"],
        "business_id": "laundry",
        "budget_inr": BUDGET,
        "profile": PROFILE,
        "locale": "en",
        "data_mode": "live",
    }
    res = client.post(
        "/agent/revise-document",
        json={**base, "instruction": "change capital to ₹8 lakh and add competitor analysis", "sections": {"roadmap": True}},
    ).json()
    assert res["understood"] is True
    assert res["overrides"]["initial_capital_inr"] == 800_000
    assert res["plan"]["capital"]["total_inr"] == 800_000
    assert res["sections"]["competitors"] is True and res["sections"]["roadmap"] is True
    assert "initial capital" in res["reply"]

    # Earlier changes carry into the next instruction; only the new one is applied on top.
    res2 = client.post(
        "/agent/revise-document",
        json={**base, "overrides": res["overrides"], "sections": res["sections"], "instruction": "remove roadmap section"},
    ).json()
    assert res2["plan"]["capital"]["total_inr"] == 800_000
    assert res2["sections"]["roadmap"] is False

    strat = client.post(
        "/agent/revise-document", json={**base, "instruction": "adapt strategy for part-time"}
    ).json()
    assert strat["sections"]["strategy"] is True
    assert strat["strategy"]["origin"] == "template"
    assert "part-time" in strat["strategy"]["text"].lower()

    unknown = client.post("/agent/revise-document", json={**base, "instruction": "hello there"}).json()
    assert unknown["understood"] is False
    assert "did not catch" in unknown["reply"].lower()
