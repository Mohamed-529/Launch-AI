"""Tests for ground-truth field calibration and grounded multi-turn discussion."""

from __future__ import annotations

import asyncio
import json

import pytest
from fastapi.testclient import TestClient

from app import engine
from app.agent import discuss, orchestrator
from app.agent.llm import Completion, LLMUnavailable, ToolCall
from app.main import app
from app.schemas import (
    AgentDiscussRequest,
    DiscussionRecommendationRef,
    DiscussionSelectedSpot,
    UserProfile,
)
from app.store import get_regions

pytestmark = pytest.mark.skipif(
    "chennai" not in get_regions(), reason="run `launchgrid-pipeline run --region chennai --steps all` first"
)

PROFILE = {"skills": [], "time": "full_time", "risk": "medium"}


@pytest.fixture(scope="module")
def client() -> TestClient:
    return TestClient(app)


@pytest.fixture(autouse=True)
def fast_pacing(monkeypatch):
    monkeypatch.setattr("app.agent.discuss.DISCUSS_PACING_S", 0.0)


@pytest.fixture(scope="module")
def sample_spot():
    region = get_regions()["chennai"]
    cells = engine.top_cells(region, "laundry", limit=2, min_sep_km=1.2, basis="median")
    assert len(cells) >= 2
    items = [
        engine.build_item(region, "laundry", c, 50_000_000, UserProfile(**PROFILE), rank=i + 1)
        for i, c in enumerate(cells)
    ]
    return region, items


def _stream_discuss(client: TestClient, body: dict) -> list[tuple[str, dict]]:
    events, current = [], None
    payload = {"data_mode": "live", **body}
    with client.stream("POST", "/agent/discuss", json=payload) as response:
        assert response.status_code == 200
        for line in response.iter_lines():
            if line.startswith("event:"):
                current = line[6:].strip()
            elif line.startswith("data:"):
                events.append((current, json.loads(line[5:])))
    return events


# ------------------------------------------------------------------ Field context & calibration
def test_field_context_returns_competitors_anchors_and_checklist(client, sample_spot):
    _, items = sample_spot
    top = items[0]
    res = client.post(
        "/cities/chennai/field-context",
        json={
            "h3_index": top["h3_index"],
            "business_id": top["business_id"],
            "budget_inr": 50_000_000,
            "profile": PROFILE,
        },
    )
    assert res.status_code == 200
    data = res.json()
    assert data["h3_index"] == top["h3_index"]
    assert data["area_name"] == top["area_name"]
    assert any(item["id"] == "count-unmapped-rivals" for item in data["checklist"])
    assert any(item["id"] == "verify-zoning_portal-zoning" and item["action_url"] for item in data["checklist"])


def test_calibration_math_recomputes_gap_rent_and_verdict(client, sample_spot):
    _, items = sample_spot
    top = items[0]
    base_payload = {
        "h3_index": top["h3_index"],
        "business_id": top["business_id"],
        "budget_inr": 50_000_000,
        "profile": PROFILE,
    }

    # 1. Zoning confirmed allowed, 0 extra rivals -> should be GO or CAUTION (never reconsider if gap > 0)
    ok_res = client.post(
        "/cities/chennai/calibrate",
        json={**base_payload, "findings": {"extra_unmapped_competitors": 0, "zoning_check": "allowed"}},
    ).json()
    assert ok_res["adjusted_existing"] == top["scores"]["existing_count"]
    assert ok_res["adjusted_gap"] == top["scores"]["gap"]
    assert ok_res["verdict"] in ("go", "caution")
    assert ok_res["synthesis"]["origin"] == "template"

    # 2. Many unmapped rivals -> gap turns negative -> RECONSIDER
    crowded = client.post(
        "/cities/chennai/calibrate",
        json={
            **base_payload,
            "findings": {
                "extra_unmapped_competitors": 15,
                "actual_monthly_rent_inr": 6_000_000,
                "zoning_check": "allowed",
            },
        },
    ).json()
    assert crowded["adjusted_existing"] == top["scores"]["existing_count"] + 15
    assert crowded["adjusted_gap"] < 0
    assert crowded["adjusted_customers_per_day"] > crowded["raw_customers_per_day"]
    assert crowded["verdict"] == "reconsider"

    # 3. Restricted zoning always forces RECONSIDER
    restricted = client.post(
        "/cities/chennai/calibrate",
        json={**base_payload, "findings": {"extra_unmapped_competitors": 0, "zoning_check": "restricted"}},
    ).json()
    assert restricted["verdict"] == "reconsider"


def test_calibration_closed_competitors_expand_gap(client, sample_spot):
    region, _ = sample_spot
    # Pick a cell with at least 1 existing laundry
    frame = region.scores["laundry"]
    cell = frame[frame["existing_count"] >= 2].index[0]
    res = client.post(
        "/cities/chennai/calibrate",
        json={
            "h3_index": cell,
            "business_id": "laundry",
            "budget_inr": 50_000_000,
            "profile": PROFILE,
            "findings": {
                "closed_competitor_ids": ["p1", "p2"],
                "extra_unmapped_competitors": 0,
                "zoning_check": "allowed",
            },
        },
    ).json()
    assert res["closed_mapped_count"] == 2
    assert res["adjusted_existing"] == res["raw_existing"] - 2
    assert res["adjusted_gap"] == pytest.approx(res["raw_gap"] + 2, abs=0.05)


# ------------------------------------------------------------------ Grounded multi-turn discussion
def _discuss_body(items, message: str, selected_idx: int | None = 0) -> dict:
    recs = [
        {
            "rank": it["rank"],
            "id": it["id"],
            "business_id": it["business_id"],
            "business_name": it["business_name"],
            "area_name": it["area_name"],
            "h3_index": it["h3_index"],
        }
        for it in items
    ]
    body = {
        "city": "chennai",
        "message": message,
        "mode": "recommend",
        "budget_inr": 50_000_000,
        "profile": PROFILE,
        "recommendations": recs,
    }
    if selected_idx is not None:
        sel = items[selected_idx]
        body["selected"] = {
            "business_id": sel["business_id"],
            "h3_index": sel["h3_index"],
            "area_name": sel["area_name"],
        }
    return body


def test_discuss_area_lookup_emits_fly_to_and_english_reply(client, sample_spot):
    _, items = sample_spot
    events = _stream_discuss(client, _discuss_body(items, "Why is Anna Nagar not in the top 5?"))
    tools_run = [d["tool"] for k, d in events if k == "step" and d["status"] == "done"]
    assert "inspect_area_by_name" in tools_run
    done_step = next(
        d for k, d in events if k == "step" and d["status"] == "done" and d["tool"] == "inspect_area_by_name"
    )
    assert done_step["map_action"]["type"] == "fly_to"
    msg = events[-1][1]
    assert events[-1][0] == "message"
    assert msg["origin"] == "template"
    assert msg["flagged_numbers"] == []
    assert "Anna Nagar" in msg["text"] or "feasibility" in msg["text"].lower()


def test_discuss_alternatives_at_cell(client, sample_spot):
    _, items = sample_spot
    events = _stream_discuss(client, _discuss_body(items, "What other businesses fit this spot?"))
    tools_run = [d["tool"] for k, d in events if k == "step" and d["status"] == "done"]
    assert "alternatives_at_cell" in tools_run
    assert events[-1][0] == "message"
    assert events[-1][1]["citations"]


def test_discuss_what_if_stress_test(client, sample_spot):
    _, items = sample_spot
    events = _stream_discuss(client, _discuss_body(items, "Stress-test: +3 unmapped rivals and rent ₹50k"))
    step = next(d for k, d in events if k == "step" and d["status"] == "done" and d["tool"] == "simulate_what_if")
    assert step["raw_output"]["extra_unmapped_competitors"] == 3
    assert step["raw_output"]["effective_rent_inr"] == 50_000
    assert events[-1][0] == "message"


def test_discuss_compare_pair(client, sample_spot):
    _, items = sample_spot
    events = _stream_discuss(client, _discuss_body(items, "Compare #1 vs #2", selected_idx=None))
    tools_run = [d["tool"] for k, d in events if k == "step" and d["status"] == "done"]
    assert "compare" in tools_run
    assert events[-1][0] == "message"


class _FakeLLM:
    label = "fake:discuss"

    def __init__(self, *script):
        self.script = list(script)

    def for_run(self):
        return self

    async def complete(self, messages, tools=None, tool_choice=None, deadline=None) -> Completion:
        if not self.script:
            raise LLMUnavailable("done")
        out = self.script.pop(0)(messages)
        if isinstance(out, list):
            return Completion("", out, "fake", "fake-model", 1)
        return Completion(out, [], "fake", "fake-model", 1)


def test_discuss_llm_calls_tool_and_verifies_numbers(monkeypatch, sample_spot):
    region, items = sample_spot
    top = items[0]
    req = AgentDiscussRequest(
        city="chennai",
        message="What other businesses fit this spot?",
        budget_inr=50_000_000,
        profile=UserProfile(**PROFILE),
        recommendations=[
            DiscussionRecommendationRef(
                rank=it["rank"],
                id=it["id"],
                business_id=it["business_id"],
                business_name=it["business_name"],
                area_name=it["area_name"],
                h3_index=it["h3_index"],
            )
            for it in items
        ],
        selected=DiscussionSelectedSpot(
            business_id=top["business_id"], h3_index=top["h3_index"], area_name=top["area_name"]
        ),
        data_mode="live",
    )

    fake = _FakeLLM(
        lambda _m: [ToolCall("c1", "alternatives_at_cell", json.dumps({"h3_index": top["h3_index"]}))],
        lambda m: (
            f"At {top['area_name']}, we checked every business category and found the top alternative with "
            f"feasibility {top['scores']['feasibility']}/100 [S1]. Walk the neighborhood before signing a lease."
        ),
    )
    monkeypatch.setattr(discuss, "get_llm", lambda: fake)
    events = asyncio.run(_collect(discuss.stream_discussion(region, req, client_key="test")))
    assert events[-1]["type"] == "message"
    assert events[-1]["data"]["origin"] == "llm"
    assert events[-1]["data"]["provider"] == "fake"
    assert events[-1]["data"]["model"] == "fake-model"
    assert events[-1]["data"]["latency_ms"] == 2
    assert events[-1]["data"]["flagged_numbers"] == []
    assert any(e["type"] == "step" and e["data"]["tool"] == "alternatives_at_cell" for e in events)


def test_the_chat_model_answers_until_its_daily_cap(monkeypatch, sample_spot):
    region, items = sample_spot
    top = items[0]
    req = AgentDiscussRequest(
        city="chennai",
        message="Is this spot any good?",
        budget_inr=50_000_000,
        profile=UserProfile(**PROFILE),
        selected=DiscussionSelectedSpot(
            business_id=top["business_id"], h3_index=top["h3_index"], area_name=top["area_name"]
        ),
        data_mode="live",
    )

    def chain(name):
        llm = _FakeLLM(*[lambda _m: f"Answer from {name}: walk the neighborhood before you sign a lease here."] * 3)
        llm.name = name
        return llm

    usual, chat = chain("the usual model"), chain("the chat model")
    monkeypatch.setattr(discuss, "get_llm", lambda: usual)
    monkeypatch.setattr(discuss, "get_chat_llm", lambda: chat)
    monkeypatch.setattr(orchestrator, "CHAT_LIMITER", orchestrator._RateLimiter(0, 2))
    answers = [
        asyncio.run(_collect(discuss.stream_discussion(region, req, client_key="test")))[-1]["data"]["text"] for _ in range(3)
    ]
    assert ["chat model" in a for a in answers] == [True, True, False]
    assert "usual model" in answers[2]


def test_discuss_llm_hallucinated_numbers_fall_back_to_template(monkeypatch, sample_spot):
    region, items = sample_spot
    top = items[0]
    req = AgentDiscussRequest(
        city="chennai",
        message="What if rent is ₹5M?",
        budget_inr=50_000_000,
        profile=UserProfile(**PROFILE),
        selected=DiscussionSelectedSpot(
            business_id=top["business_id"], h3_index=top["h3_index"], area_name=top["area_name"]
        ),
        data_mode="live",
    )
    bad = _FakeLLM(
        lambda _m: "You will earn ₹987 lakh and get 7777 daily visitors guaranteed!",
        lambda _m: "Still guaranteed ₹888 lakh and 6666 daily visitors!",
    )
    monkeypatch.setattr(discuss, "get_llm", lambda: bad)
    events = asyncio.run(_collect(discuss.stream_discussion(region, req, client_key="test")))
    assert events[-1]["type"] == "message"
    assert events[-1]["data"]["origin"] == "template"
    assert events[-1]["data"]["provider"] is None
    assert events[-1]["data"]["flagged_numbers"] == []


def test_clean_discuss_markdown_preserves_bullets_and_bold():
    raw = (
        "### Summary\nIn **Adyar**, the gap is **+3.4** [S1].\n\n"
        "* **Bakery**: ~23/day [S1]\n• Check CMDA Master Plan zoning [context]\n"
    )
    cleaned = discuss._clean_discuss_markdown(raw)
    assert cleaned == "Summary\nIn **Adyar**, the gap is **+3.4**.\n\n- **Bakery**: ~23/day\n- Check CMDA Master Plan zoning"


def test_anthropic_provider_supported_via_openai_compat():
    from app.agent.llm import _provider
    from app.config import Settings

    s = Settings(anthropic_api_key="sk-ant-test")
    p = _provider(s, "anthropic", "claude-haiku-5-5", "low")
    assert p is not None
    assert p.name == "anthropic"
    assert p.model == "claude-haiku-5-5"
    assert p.extra["reasoning_effort"] == "low"
    # Thinking counts against max_tokens on this endpoint; 1500 cut every narrative off.
    assert p.extra["max_tokens"] == 4000
    assert "reasoning_effort" not in _provider(s, "anthropic", "claude-haiku-5-5", "").extra


def test_discuss_mock_gate_and_arjun_demo_prefix(monkeypatch, sample_spot):
    from app.agent import prompts, verifier

    region, items = sample_spot
    top = items[0]
    monkeypatch.setattr(discuss, "get_llm", lambda: None)

    # Mock + not demo preset -> fail closed, no tool steps, no numbers
    blocked_req = AgentDiscussRequest(
        city="chennai",
        message="What if rent is ₹45k?",
        budget_inr=1_000_000,
        profile=UserProfile(**PROFILE),
        selected=DiscussionSelectedSpot(business_id=top["business_id"], h3_index=top["h3_index"]),
        data_mode="mock",
        demo_preset=False,
        locale="en",
    )
    blocked_events = asyncio.run(_collect(discuss.stream_discussion(region, blocked_req, client_key="test")))
    assert len(blocked_events) == 1 and blocked_events[0]["type"] == "message"
    assert verifier.extract(blocked_events[0]["data"]["text"]) == []

    # Mock + Arjun demo preset -> opens with demo disclaimer in English
    demo_req = AgentDiscussRequest(
        city="chennai",
        message="check rivals here",
        budget_inr=1_000_000,
        profile=UserProfile(**PROFILE),
        selected=DiscussionSelectedSpot(business_id=top["business_id"], h3_index=top["h3_index"]),
        data_mode="mock",
        demo_preset=True,
        locale="en",
    )
    demo_events = asyncio.run(_collect(discuss.stream_discussion(region, demo_req, client_key="test")))
    assert demo_events[-1]["type"] == "message"
    assert demo_events[-1]["data"]["text"].startswith("This is the Arjun demo example, not measured live results.")
    assert prompts.has_demo_label_first_sentence(demo_events[-1]["data"]["text"])


async def _collect(gen):
    return [ev async for ev in gen]
