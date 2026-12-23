"""Tests for Smart Location Search, Service Desert mode, and Cross-City Comparison."""

from __future__ import annotations

import json

import pytest
from fastapi.testclient import TestClient

from app.main import app
from app.store import get_regions

pytestmark = pytest.mark.skipif(
    "surabaya" not in get_regions(), reason="run `citylyst-pipeline run --region surabaya --steps all` first"
)

PROFILE = {"skills": [], "time": "full_time", "risk": "medium"}


@pytest.fixture(scope="module")
def client() -> TestClient:
    return TestClient(app)


@pytest.fixture(autouse=True)
def fast_pacing(monkeypatch):
    monkeypatch.setattr("app.agent.run.STEP_PACING_S", 0.0)
    monkeypatch.setattr("app.agent.discuss.DISCUSS_PACING_S", 0.0)


def _stream(client: TestClient, path: str, body: dict) -> list[tuple[str, dict]]:
    events, current = [], None
    payload = {"data_mode": "live", **body}
    with client.stream("POST", path, json=payload) as response:
        assert response.status_code == 200
        for line in response.iter_lines():
            if line.startswith("event:"):
                current = line[6:].strip()
            elif line.startswith("data:"):
                events.append((current, json.loads(line[5:])))
    return events


def test_smart_location_search_finds_districts_and_landmarks(client):
    featured = client.get("/cities/surabaya/search").json()
    assert len(featured) > 0
    assert all("position" in p and "name" in p for p in featured)

    rungkut = client.get("/cities/surabaya/search", params={"q": "Rungkut"}).json()
    assert any("rungkut" in p["name"].lower() for p in rungkut)

    campus = client.get("/cities/surabaya/search", params={"q": "Airlangga"}).json()
    assert len(campus) > 0


def test_search_tolerates_a_typo(client):
    hits = client.get("/cities/surabaya/search", params={"q": "wonokrmo"}).json()
    assert hits and hits[0]["name"].lower() == "wonokromo"


def test_search_ranks_places_in_the_city_above_namesakes_across_the_border(client):
    # Wonocolo is a kecamatan of Surabaya and a desa in Taman, Sidoarjo; anchors of the second are in the
    # data because they count toward catchments of border cells.
    hits = client.get("/cities/surabaya/search", params={"q": "wonocolo", "limit": 20}).json()
    assert hits[0]["kind"] == "kecamatan" and hits[0]["name"] == "Wonocolo"
    outside = [i for i, p in enumerate(hits) if "outside" in p["subtitle"]]
    inside = [i for i, p in enumerate(hits) if "outside" not in p["subtitle"]]
    assert outside, "the Sidoarjo namesakes stay findable, marked as outside the city"
    assert max(inside) < min(outside)
    default = client.get("/cities/surabaya/search", params={"q": "wonocolo"}).json()
    assert not any("outside" in p["subtitle"] for p in default)


def test_service_desert_mode_returns_zero_supply_populated_areas(client):
    events = _stream(
        client,
        "/agent/run",
        {
            "mode": "service_desert",
            "city": "surabaya",
            "budget_idr": 50_000_000,
            "profile": PROFILE,
        },
    )
    assert events[-1][0] == "result"
    result = events[-1][1]
    assert result["mode"] == "service_desert"
    assert len(result["recommendations"]) > 0
    for rec in result["recommendations"]:
        assert rec["scores"]["existing_count"] == 0
        assert rec["break_even_defaults"]["catchment_population"] > 0
    assert result["synthesis"] is not None
    assert "0 mapped" in result["synthesis"]["text"] or "underserved" in result["synthesis"]["text"].lower()


def test_service_desert_mode_single_business_filter(client):
    events = _stream(
        client,
        "/agent/run",
        {
            "mode": "service_desert",
            "city": "surabaya",
            "business_id": "pharmacy",
            "budget_idr": 100_000_000,
            "profile": PROFILE,
        },
    )
    assert events[-1][0] == "result"
    result = events[-1][1]
    assert result["recommendations"]
    assert all(r["business_id"] == "pharmacy" and r["scores"]["existing_count"] == 0 for r in result["recommendations"])


def test_compare_cities_endpoint_and_advisor_tool(client):
    regions = get_regions()
    res = client.post("/compare-cities", json={"budget_idr": 50_000_000, "profile": PROFILE})
    assert res.status_code == 200
    data = res.json()
    assert len(data["cities"]) == len(regions)
    assert any(c["city_id"] == "surabaya" and c["top_lead"] is not None for c in data["cities"])

    if len(regions) >= 2:
        other = next(cid for cid in regions if cid != "surabaya")
        events = _stream(
            client,
            "/agent/discuss",
            {
                "city": "surabaya",
                "message": f"Bandingkan Surabaya vs {other} untuk modal Rp50 juta",
                "mode": "recommend",
                "budget_idr": 50_000_000,
                "profile": PROFILE,
                "recommendations": [],
            },
        )
        tools_run = [d["tool"] for k, d in events if k == "step" and d["status"] == "done"]
        assert "compare_cities" in tools_run
        assert events[-1][0] == "message"
        assert events[-1][1]["flagged_numbers"] == []
