"""Tests for the 16-category validated catalog expansion and bilingual `locale` advisor support."""

from __future__ import annotations

import json

from fastapi.testclient import TestClient

from app import engine
from app.agent import prompts
from app.main import app
from app.schemas import UserProfile
from app.store import get_regions

client = TestClient(app)

NEW_CATEGORIES = {
    "beauty_salon",
    "phone_counter",
    "building_supply",
    "digital_printing",
    "vehicle_wash",
    "tutoring",
    "pet_shop",
}


def test_expanded_16_business_types_served_cleanly():
    res = client.get("/business-types")
    assert res.status_code == 200
    types = res.json()
    ids = {b["id"] for b in types}
    assert len(types) == 16
    assert NEW_CATEGORIES.issubset(ids)

    regions = get_regions()
    for cid in ("surabaya", "malang"):
        region = regions[cid]
        assert region.readiness["status"] == "ready"
        assert set(region.scores.keys()) == ids
        for bid, frame in region.scores.items():
            assert int(frame["expected_count"].isna().sum()) == 0, f"{cid}/{bid} has NaN expected_count"
            assert int(frame["gap"].isna().sum()) == 0, f"{cid}/{bid} has NaN gap"


def test_new_frontend_skills_match_new_categories():
    region = get_regions()["surabaya"]
    salon = region.business_types["beauty_salon"]
    tutor = region.business_types["tutoring"]

    fit_salon = engine.user_fit(salon, UserProfile(skills=["beauty"]), 60_000_000)
    assert fit_salon["level"] == "good_fit"
    assert any("beauty / hair" in r for r in fit_salon["reasons"])

    fit_tutor = engine.user_fit(tutor, UserProfile(skills=["teaching"]), 50_000_000)
    assert fit_tutor["level"] == "good_fit"
    assert any("teaching" in r for r in fit_tutor["reasons"])


def test_narrative_language_honors_locale():
    assert prompts.narrative_language(None, locale="id") == "Indonesian"
    assert prompts.narrative_language(None, locale="en") == "English"
    assert prompts.narrative_language("Rp50M Surabaya", locale="id") == "Indonesian"
    assert prompts.narrative_language("Rp50M Surabaya", locale=None) == "English"
    assert prompts.narrative_language("Saya mau buka usaha laundry di Surabaya", locale="en") == "Indonesian"
    assert prompts.narrative_language("Where should I open a coffee shop near the campus?", locale="id") == "English"


def test_discuss_endpoint_respects_id_locale():
    region = get_regions()["surabaya"]
    top_cell = str(region.scores["beauty_salon"].sort_values("gap", ascending=False).index[0])
    res = client.post(
        "/agent/discuss",
        json={
            "city": "surabaya",
            "message": "check spot",
            "mode": "recommend",
            "budget_idr": 50_000_000,
            "locale": "id",
            "data_mode": "live",
            "selected": {"business_id": "beauty_salon", "h3_index": top_cell},
        },
    )
    assert res.status_code == 200
    events = [
        json.loads(line[6:])
        for line in res.text.splitlines()
        if line.startswith("data: ")
    ]
    messages = [e for e in events if "turn_id" in e]
    assert len(messages) == 1
    msg = messages[0]
    assert prompts.text_language(msg["text"]) == "Indonesian"
    assert any("?" in s or "Uji" in s or "Bandingkan" in s for s in msg["suggested_prompts"])


def test_agent_run_template_respects_id_locale(monkeypatch):
    monkeypatch.setattr("app.agent.orchestrator.get_llm", lambda: None)
    res = client.post(
        "/agent/run",
        json={
            "mode": "recommend",
            "city": "surabaya",
            "budget_idr": 50_000_000,
            "locale": "id",
            "data_mode": "live",
        },
    )
    assert res.status_code == 200
    events = [
        json.loads(line[6:])
        for line in res.text.splitlines()
        if line.startswith("data: ")
    ]
    results = [e for e in events if "recommendations" in e]
    assert len(results) == 1
    syn = results[0]["synthesis"]
    assert syn is not None
    assert syn["origin"] == "template"
    assert prompts.text_language(syn["text"]) == "Indonesian"
