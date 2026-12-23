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
BUDGET = 50_000_000


@pytest.fixture(scope="module")
def client() -> TestClient:
    return TestClient(app)


@pytest.fixture(autouse=True)
def fast_pacing(monkeypatch):
    monkeypatch.setattr("app.agent.discuss.DISCUSS_PACING_S", 0.0)


@pytest.fixture(scope="module")
def spots():
    region = get_regions()["surabaya"]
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
        "city": "surabaya",
        "message": message,
        "mode": "recommend",
        "budget_idr": BUDGET,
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
    assert sum(line["idr"] for line in p["capital"]["lines"]) == p["capital"]["total_idr"]
    rows = {r["id"]: r for r in p["scenarios"]}
    assert rows["conservative"]["customers_per_day"] <= rows["base"]["customers_per_day"] <= rows["optimistic"]["customers_per_day"]
    # The base scenario is the customer level that wins the capital back on the payback horizon.
    assert rows["base"]["payback_months"] == pytest.approx(p["break_even"]["payback_months_target"], abs=0.2)
    assert p["break_even"]["operating_customers_per_day"] <= p["break_even"]["payback_customers_per_day"]


def test_plan_overrides_change_figures_and_are_marked_as_user_values(spots):
    region, items = spots
    p = plan.business_plan(
        region, items[0], BUDGET, UserProfile(**PROFILE), {"initial_capital_idr": 30_000_000, "monthly_rent_idr": 2_000_000}
    )
    assert p["capital"]["total_idr"] == 30_000_000
    assert p["monthly_costs"]["rent_idr"] == 2_000_000
    assert p["assumptions_meta"]["initial_capital_idr"] == "user"
    assert p["assumptions_meta"]["monthly_rent_idr"] == "user"


def test_business_plan_endpoint(client, spots):
    _, items = spots
    body = {"h3_index": items[0]["h3_index"], "business_id": "laundry", "budget_idr": BUDGET, "profile": PROFILE}
    res = client.post("/cities/surabaya/business-plan", json={**body, "overrides": {"avg_ticket_idr": 20_000}})
    assert res.status_code == 200
    data = res.json()
    assert data["unit_economics"]["avg_ticket_idr"] == 20_000
    assert data["area_name"] == items[0]["area_name"]
    assert len(data["scenarios"]) == 3
    assert client.post("/cities/surabaya/business-plan", json={**body, "h3_index": "89000000000ffff"}).status_code == 404


# ------------------------------------------------------------------ discussion routing
def test_discuss_business_plan_for_rank_reference(client, spots):
    _, items = spots
    events = _stream(client, _body(items, "Buatkan rencana bisnis untuk #2", selected=False))
    step = next(d for k, d in events if k == "step" and d["status"] == "done" and d["tool"] == "business_plan")
    assert step["raw_output"]["h3_index"] == items[1]["h3_index"]
    msg = events[-1][1]
    assert events[-1][0] == "message" and msg["flagged_numbers"] == []
    assert "simulasi" in msg["text"].lower()


def test_discuss_plan_reads_rent_and_capital_from_message(client, spots):
    _, items = spots
    events = _stream(client, _body(items, "Hitung proyeksi laba kalau sewa 3 juta per bulan"))
    step = next(d for k, d in events if k == "step" and d["status"] == "done" and d["tool"] == "business_plan")
    assert step["raw_output"]["monthly_costs"]["rent_idr"] == 3_000_000


def test_discuss_budget_scenarios(client, spots):
    _, items = spots
    events = _stream(client, _body(items, "Bandingkan modal 30 juta vs 100 juta"))
    assert "budget_scenarios" in _done_tools(events)
    step = next(d for k, d in events if k == "step" and d["status"] == "done" and d["tool"] == "budget_scenarios")
    budgets = [row["budget_idr"] for row in step["raw_output"]["scenarios"]]
    assert 30_000_000 in budgets and 100_000_000 in budgets


def test_discuss_top_spots_for_named_business(client, spots):
    _, items = spots
    events = _stream(client, _body(items, "Di mana lokasi terbaik untuk coffee shop?"))
    step = next(d for k, d in events if k == "step" and d["status"] == "done" and d["tool"] == "top_spots")
    assert step["raw_output"]["business_id"] == "coffee_shop"
    assert step["map_action"]["type"] == "highlight_cells"


def test_discuss_competitor_analysis_with_rank_reference(client, spots):
    _, items = spots
    events = _stream(client, _body(items, "Analisis kompetitor untuk #1", selected=False))
    assert "get_competitors" in _done_tools(events)


# ------------------------------------------------------------------ document revision
@pytest.mark.parametrize(
    ("text", "overrides", "show", "hide", "strategy"),
    [
        ("ubah modal jadi 80 juta", {"initial_capital_idr": 80_000_000}, [], [], False),
        ("sewa 3 juta per bulan dan harga 15 ribu", {"monthly_rent_idr": 3_000_000, "avg_ticket_idr": 15_000}, [], [], False),
        ("hapus bagian roadmap dan tambahkan pesaing", {}, ["competitors"], ["roadmap"], False),
        ("margin 45% lalu balik modal 2 tahun", {"gross_margin_pct": 45, "payback_months": 24}, [], [], False),
        ("sesuaikan strategi untuk usaha sampingan", {}, ["strategy"], [], True),
        ("set capital to Rp80M and remove the roadmap", {"initial_capital_idr": 80_000_000}, [], ["roadmap"], False),
        (
            "Set capital to Rp40M and rent Rp4M a month",
            {"initial_capital_idr": 40_000_000, "monthly_rent_idr": 4_000_000},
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
        "city": "surabaya",
        "h3_index": items[0]["h3_index"],
        "business_id": "laundry",
        "budget_idr": BUDGET,
        "profile": PROFILE,
        "locale": "id",
        "data_mode": "live",
    }
    res = client.post(
        "/agent/revise-document",
        json={**base, "instruction": "ubah modal jadi 40 juta dan tambahkan analisis kompetitor", "sections": {"roadmap": True}},
    ).json()
    assert res["understood"] is True
    assert res["overrides"]["initial_capital_idr"] == 40_000_000
    assert res["plan"]["capital"]["total_idr"] == 40_000_000
    assert res["sections"]["competitors"] is True and res["sections"]["roadmap"] is True
    assert "modal awal" in res["reply"]

    # Earlier changes carry into the next instruction; only the new one is applied on top.
    res2 = client.post(
        "/agent/revise-document",
        json={**base, "overrides": res["overrides"], "sections": res["sections"], "instruction": "hapus bagian roadmap"},
    ).json()
    assert res2["plan"]["capital"]["total_idr"] == 40_000_000
    assert res2["sections"]["roadmap"] is False

    strat = client.post(
        "/agent/revise-document", json={**base, "instruction": "sesuaikan strategi untuk usaha sampingan"}
    ).json()
    assert strat["sections"]["strategy"] is True
    assert strat["strategy"]["origin"] == "template"
    assert "sampingan" in strat["strategy"]["text"]

    unknown = client.post("/agent/revise-document", json={**base, "instruction": "apa kabar"}).json()
    assert unknown["understood"] is False
    assert "belum menangkap" in unknown["reply"]
