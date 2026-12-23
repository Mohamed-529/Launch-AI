"""Two answers to the test report: "near campus" now narrows the search, and "what drives demand here" no longer
reads landmarks the business has no link to (48 hotels for a tutoring centre) as its customers."""

from __future__ import annotations

import json

import pytest
from fastapi.testclient import TestClient

from app import engine
from app.main import app
from app.schemas import UserProfile
from app.store import get_regions

pytestmark = pytest.mark.skipif(
    "chennai" not in get_regions(), reason="run `launchgrid-pipeline run --region chennai --steps all` first"
)


@pytest.fixture(scope="module")
def client() -> TestClient:
    return TestClient(app)


@pytest.fixture(autouse=True)
def fast_pacing(monkeypatch):
    monkeypatch.setattr("app.agent.run.STEP_PACING_S", 0.0)


def _run(client: TestClient, **body) -> tuple[dict, list[dict]]:
    payload = {"mode": "recommend", "city": "chennai", "budget_inr": 30_000_000, "data_mode": "live", **body}
    events, current = [], None
    with client.stream("POST", "/agent/run", json=payload) as response:
        assert response.status_code == 200
        for line in response.iter_lines():
            if line.startswith("event:"):
                current = line[6:].strip()
            elif line.startswith("data:"):
                events.append((current, json.loads(line[5:])))
    steps = [d for t, d in events if t == "step" and d.get("status") == "done"]
    return events[-1][1], steps


# ------------------------------------------------------------------------------------------ near campus
def test_near_campus_means_near_a_main_campus_and_is_a_real_narrowing():
    region = get_regions()["chennai"]
    near = engine.near_anchor_cells(region, "campus")
    # Faculty buildings and admissions offices count as campuses too; "near any" covered 63 % of the city.
    assert 0 < len(near) < 0.5 * len(region.cells)
    assert engine.near_anchor_cells(region, "nightclub") is None


def test_near_campus_keeps_only_spots_near_a_campus(client):
    region = get_regions()["chennai"]
    near = engine.near_anchor_cells(region, "campus")
    result, steps = _run(client, near_anchor_type="campus")
    assert result["recommendations"]
    assert all(r["h3_index"] in near for r in result["recommendations"])
    score = next(s for s in steps if s["tool"] == "score_locations")
    assert "near=campus" in score["label"] and "within 1 km of a campus" in score["summary"]


def test_near_campus_is_read_from_the_sentence_unless_the_request_says_otherwise(client):
    text = "I have ₹10 lakh capital, want to open a business near a campus in Chennai"
    from_text, _ = _run(client, query_text=text)
    explicit, _ = _run(client, near_anchor_type="campus")
    assert [r["id"] for r in from_text["recommendations"]] == [r["id"] for r in explicit["recommendations"]]
    # The app sends null once the person removed the condition: the sentence must not bring it back.
    removed, steps = _run(client, query_text=text, near_anchor_type=None)
    baseline, _ = _run(client)
    assert [r["id"] for r in removed["recommendations"]] == [r["id"] for r in baseline["recommendations"]]
    assert "near=" not in next(s for s in steps if s["tool"] == "score_locations")["label"]


# ------------------------------------------------------------------------------------- top factors
def _factors(region_id: str, business_id: str) -> tuple[list[dict], list[dict]]:
    region = get_regions()[region_id]
    profile = UserProfile()
    cell = engine.top_cells_by_opportunity(region, business_id, 50_000_000, profile, limit=1, min_sep_km=1.2)[0]
    raw = json.loads(region.scores[business_id].loc[cell, "top_factors"])
    item = engine.build_item(region, business_id, cell, 50_000_000, profile)
    return raw, item["comparable_areas"]["top_factors"]


def test_unrelated_landmarks_read_as_a_busy_area_not_as_customers():
    raw, shown = _factors("chennai", "tutoring")
    labels = [f["factor"] for f in shown]
    assert "Hotels within 1 km" in [f["factor"] for f in raw]
    assert "Hotels within 1 km" not in labels and engine.BUSY_AREA_FACTOR in labels
    busy = next(f for f in shown if f["factor"] == engine.BUSY_AREA_FACTOR)
    assert "hotels" in busy["value_label"]
    # Same total weight and the same counts: only the names change.
    assert sum(f["weight_pct"] for f in shown) == sum(f["weight_pct"] for f in raw)
    assert shown == sorted(shown, key=lambda f: -f["weight_pct"])


def test_landmarks_the_business_names_keep_their_own_names():
    # A laundry names campuses, hospitals and hotels as anchors: nothing is merged.
    raw, shown = _factors("chennai", "laundry")
    assert engine.BUSY_AREA_FACTOR not in [f["factor"] for f in shown]
    assert shown == raw
