"""LLM layer of the agent with a scripted fake LLM (no network), plus the number checker."""

from __future__ import annotations

import asyncio
import json
import re
from types import SimpleNamespace

import httpx2
import openai
import pytest

from app.agent import llm as llm_module
from app.agent import orchestrator, prompts, verifier
from app.agent.llm import LLM, Completion, LLMUnavailable, Provider, ToolCall
from app.schemas import AgentRunRequest, UserProfile
from app.store import get_regions

PROFILE = UserProfile(skills=[], time="full_time", risk="medium")


# ------------------------------------------------------------------------------------------ verifier
@pytest.mark.parametrize(
    ("text", "allowed", "flagged"),
    [
        ("Similar areas average 3.4 [S3] and 2 operate here.", [3.42, 2], []),
        ("Sekitar 2.912 penduduk tinggal di sana.", [2912], []),  # Indonesian thousands
        ("About 2,900 residents live within 500 m.", [2912, 500], []),  # rounded with trailing zeros
        ("Modal Rp50 juta cukup.", [50_000_000], []),
        ("A budget of IDR 50M covers it.", [50_000_000], []),
        ("Rp1,2 juta per bulan.", [1_234_000], []),
        ("It needs 23 customers a day.", [22.4, 23], []),
        ("Youth make up 38% of residents.", [0.381], []),  # share written as percent
        ("Built-up area grew 12% since 2015.", [1.12, 2015], []),  # growth ratio written as percent
        ("Within 1.5 km of home.", [1500], []),  # km compared with metres
        ("It needs 45 customers a day.", [22.4, 23], ["45"]),
        ("Gap of +7.5 here.", [2.3], ["7.5"]),
        ("Rp75 juta modal awal.", [50_000_000], ["Rp75 juta"]),
    ],
)
def test_number_checker(text, allowed, flagged):
    assert verifier.check(text, verifier.allowed_values([allowed])) == flagged


def test_checker_ignores_citations_and_ids():
    allowed = verifier.allowed_values([[3]])
    assert verifier.check("Three [S12] in H3 cell 8965b56a1abffff [S4, S5].", allowed) == []


def test_numbers_inside_tool_strings_are_allowed():
    allowed = verifier.allowed_values([{"summary": "3,109 H3 cells · 9 open data layers"}])
    assert verifier.check("The grid has 3,109 cells.", allowed) == []


def test_age_band_in_key_name_is_allowed_but_other_key_digits_are_not():
    allowed = verifier.allowed_values([{"demographics": {"elderly_60_plus_800m": 417, "h3_res9": 1}}])
    assert verifier.check("417 warga 60+ dalam jangkauan.", allowed) == []
    assert verifier.check("Ada 9 pesaing.", allowed) == ["9"]


# --------------------------------------------------------------------------------- fake LLM plumbing
class FakeLLM:
    """Plays back scripted answers. Each script entry is a function of the messages so far."""

    label = "fake:test"

    def __init__(self, *script):
        self.script = list(script)
        self.calls: list[dict] = []

    def for_run(self):
        return self

    async def complete(self, messages, tools=None, tool_choice=None, deadline=None) -> Completion:
        self.calls.append({"messages": [dict(m) for m in messages], "tool_choice": tool_choice})
        if not self.script:
            raise LLMUnavailable("script exhausted")
        out = self.script.pop(0)(messages)
        if isinstance(out, Exception):
            raise out
        if isinstance(out, list):
            return Completion("", out, "fake", "fake-model", 1)
        return Completion(out, [], "fake", "fake-model", 1)


def _data(messages) -> dict:
    user = next(m for m in messages if m["role"] == "user")["content"]
    return json.loads(re.search(r"<data>\n(.*)\n</data>", user, re.S).group(1))


def _good_narrative(messages) -> str:
    data = _data(messages)
    similar = next(s for s in data["steps"] if s["tool"] == "get_similar_areas")
    raw = similar["raw_output"]
    return (
        f"The strongest lead is in {raw['area_name']}: similar areas average {raw['peer_avg_existing']} and "
        f"{raw['existing_count']} operate here [{similar['step']}]. Zoning could not be checked."
    )


def _bad_narrative(_messages) -> str:
    return "This lead earns Rp987 juta a month and 4321 customers visit daily [S2]."


@pytest.fixture
def region():
    regions = get_regions()
    if "surabaya" not in regions:
        pytest.skip("run the Surabaya pipeline first")
    return regions["surabaya"]


@pytest.fixture(autouse=True)
def fast_and_clean(monkeypatch):
    monkeypatch.setattr("app.agent.run.STEP_PACING_S", 0.0)
    orchestrator.CACHE.items.clear()
    orchestrator.LIMITER.reset()


def _run(region, fake, **overrides):
    body = {
        "mode": "recommend",
        "city": region.id,
        "budget_idr": 50_000_000,
        "profile": PROFILE,
        "data_mode": "live",
        **overrides,
    }
    req = AgentRunRequest(**body)

    async def collect():
        return [ev async for ev in orchestrator.stream(region, req, client_key="test")]

    orchestrator_get = orchestrator.get_llm
    orchestrator.get_llm = lambda: fake
    try:
        return asyncio.run(collect())
    finally:
        orchestrator.get_llm = orchestrator_get


def _steps(events):
    return [e["data"] for e in events if e["type"] == "step" and e["data"]["status"] == "done"]


# ------------------------------------------------------------------------------------ orchestrator
def test_llm_narrative_is_verified_and_cited(region):
    fake = FakeLLM(_good_narrative)
    events = _run(region, fake)
    result = events[-1]["data"]
    syn = result["synthesis"]
    assert syn["origin"] == "llm" and syn["flagged_numbers"] == []
    assert [c["label"] for c in syn["citations"]] == ["get_similar_areas"]
    assert "[S" not in syn["text"]
    assert len(fake.calls) == 1 and fake.calls[0]["tool_choice"] == "auto"


def test_recommendations_do_not_depend_on_the_llm(region):
    template = _run(region, None)[-1]["data"]
    with_llm = _run(region, FakeLLM(_good_narrative))[-1]["data"]
    assert [r["id"] for r in with_llm["recommendations"]] == [r["id"] for r in template["recommendations"]]
    assert with_llm["avoid"] == template["avoid"]
    assert template["synthesis"]["origin"] == "template"


def test_follow_up_tool_streams_a_step(region):
    def ask_compare(messages):
        top = _data(messages)["context"]["recommendations"]
        same = [r for r in top if r["business_id"] == top[0]["business_id"]]
        other = same[1] if len(same) > 1 else top[1]
        return [
            ToolCall(
                "c1",
                "compare",
                json.dumps(
                    {"business_id": other["business_id"], "h3_a": top[0]["h3_index"], "h3_b": other["h3_index"]}
                ),
            ),
            ToolCall("c2", "get_demand", json.dumps({"h3_index": "not-a-cell"})),
        ]

    fake = FakeLLM(ask_compare, _good_narrative)
    events = _run(region, fake)
    tools_run = [s["tool"] for s in _steps(events)]
    assert tools_run[-1] == "compare" and tools_run.count("get_demand") == 0
    tool_msgs = [m for m in fake.calls[1]["messages"] if m["role"] == "tool"]
    assert "Error:" in tool_msgs[1]["content"]
    assert fake.calls[1]["tool_choice"] == "none"
    assert events[-1]["data"]["synthesis"]["origin"] == "llm"
    assert len(_steps(events)) <= orchestrator.MAX_STEPS


def test_invented_numbers_trigger_one_retry(region):
    fake = FakeLLM(_bad_narrative, _good_narrative)
    syn = _run(region, fake)[-1]["data"]["synthesis"]
    assert syn["origin"] == "llm" and syn["flagged_numbers"] == []
    retry_prompt = fake.calls[1]["messages"][-1]["content"]
    assert "987" in retry_prompt


def test_persistent_invented_numbers_fall_back_to_template(region):
    syn = _run(region, FakeLLM(_bad_narrative, _bad_narrative))[-1]["data"]["synthesis"]
    assert syn["origin"] == "template"


# --------------------------------------------------------------------------------------- language
def _indonesian_narrative(messages) -> str:
    data = _data(messages)
    similar = next(s for s in data["steps"] if s["tool"] == "get_similar_areas")
    raw = similar["raw_output"]
    return (
        f"Lead terkuat ada di {raw['area_name']}: area serupa rata-rata punya {raw['peer_avg_existing']} dan "
        f"{raw['existing_count']} yang beroperasi di sini [{similar['step']}]. Zonasi tidak bisa dicek."
    )


INDONESIAN_QUERY = "Saya punya modal 50 juta, usaha apa yang cocok dibuka di sini?"


@pytest.mark.parametrize(
    ("text", "language"),
    [
        # Indonesian names and "Rp50 juta" in an English paragraph must not tip it over.
        (
            "The strongest lead is a kiloan laundry in Pakis, near Pasar Pakis and Rumah Sakit Dr. Soetomo: no "
            "laundry is mapped within 500 m, while 8 of 12 similar areas have more. It fits your Rp50 juta budget.",
            "English",
        ),
        (
            "Lead terkuat adalah laundry kiloan di Pakis: tidak ada laundry yang terpetakan dalam 500 m, sementara "
            "8 dari 12 area serupa memiliki lebih banyak pasokan. Modal Rp50 juta cukup untuk usaha ini.",
            "Indonesian",
        ),
    ],
)
def test_narrative_language_is_read_from_its_function_words(text, language):
    assert prompts.text_language(text) == language


@pytest.mark.parametrize(
    ("query", "language"),
    [
        # Follow-ups from the bar are short; this one used to be answered in English.
        ("kalau sewa 3 juta per bulan masih untung?", "Indonesian"),
        ("mana yang lebih aman?", "Indonesian"),
        ("Is #1 still worth it if rent is Rp3M a month?", "English"),
        ("Which one is safer for a first-time owner?", "English"),
        ("What if my budget is 50 juta?", "English"),
    ],
)
def test_short_follow_ups_keep_their_language(query, language):
    assert prompts.narrative_language(query) == language


def test_wrong_language_triggers_one_retry(region):
    fake = FakeLLM(_indonesian_narrative, _good_narrative)
    syn = _run(region, fake)[-1]["data"]["synthesis"]
    assert syn["origin"] == "llm" and syn["text"].startswith("The strongest lead")
    assert "in English" in fake.calls[1]["messages"][-1]["content"]


def test_persistent_wrong_language_falls_back_to_template(region):
    syn = _run(region, FakeLLM(_indonesian_narrative, _indonesian_narrative))[-1]["data"]["synthesis"]
    assert syn["origin"] == "template"


def test_indonesian_query_keeps_an_indonesian_narrative(region):
    fake = FakeLLM(_indonesian_narrative)
    syn = _run(region, fake, query_text=INDONESIAN_QUERY)[-1]["data"]["synthesis"]
    assert syn["origin"] == "llm" and len(fake.calls) == 1


def test_english_narrative_for_an_indonesian_query_is_asked_again(region):
    fake = FakeLLM(_good_narrative, _indonesian_narrative)
    syn = _run(region, fake, query_text=INDONESIAN_QUERY)[-1]["data"]["synthesis"]
    assert syn["origin"] == "llm" and syn["text"].startswith("Lead terkuat")
    assert "in Indonesian" in fake.calls[1]["messages"][-1]["content"]


def test_provider_outage_keeps_template(region):
    syn = _run(region, FakeLLM(lambda m: LLMUnavailable("down")))[-1]["data"]["synthesis"]
    assert syn["origin"] == "template"


def test_identical_request_reuses_the_cached_narrative(region):
    fake = FakeLLM(_good_narrative)
    first = _run(region, fake)[-1]["data"]["synthesis"]
    second = _run(region, fake)[-1]["data"]["synthesis"]
    assert len(fake.calls) == 1
    assert second["text"] == first["text"] and second["origin"] == "llm"


def test_rate_limit_falls_back_to_template(region, monkeypatch):
    monkeypatch.setattr(orchestrator.LIMITER, "per_hour", 1)
    _run(region, FakeLLM(_good_narrative))
    syn = _run(region, FakeLLM(_good_narrative), budget_idr=60_000_000)[-1]["data"]["synthesis"]
    assert syn["origin"] == "template"


def test_empty_result_skips_the_llm(region):
    fake = FakeLLM(_good_narrative)
    result = _run(region, fake, budget_idr=1_000_000)[-1]["data"]
    assert result["synthesis"] is None and fake.calls == []


# ------------------------------------------------------------------------------- provider fallback
def _provider(name, create):
    client = SimpleNamespace(chat=SimpleNamespace(completions=SimpleNamespace(create=create)))
    return Provider(name=name, model=f"{name}-model", client=client, timeout_s=5)


def test_fallback_provider_answers_when_primary_fails():
    async def broken(**_):
        raise openai.APIConnectionError(request=httpx2.Request("POST", "https://example.invalid"))

    async def working(**kwargs):
        assert kwargs["model"] == "backup-model"
        message = SimpleNamespace(content="ok", tool_calls=None)
        return SimpleNamespace(choices=[SimpleNamespace(message=message)], usage=None)

    chain = LLM([_provider("primary", broken), _provider("backup", working)])
    comp = asyncio.run(chain.complete([{"role": "user", "content": "hi"}]))
    assert comp.provider == "backup" and comp.content == "ok"


def test_all_providers_failing_raises():
    async def broken(**_):
        raise openai.APIConnectionError(request=httpx2.Request("POST", "https://example.invalid"))

    with pytest.raises(LLMUnavailable):
        asyncio.run(LLM([_provider("primary", broken)]).complete([{"role": "user", "content": "hi"}]))


def test_llm_is_off_in_tests():
    llm_module.get_llm.cache_clear()
    assert llm_module.get_llm() is None


def test_failed_provider_is_skipped_on_the_next_call():
    calls = []

    async def missing(**_):
        calls.append("primary")
        raise openai.NotFoundError(
            "no such model",
            response=httpx2.Response(404, request=httpx2.Request("POST", "https://example.invalid")),
            body=None,
        )

    async def working(**_):
        calls.append("backup")
        message = SimpleNamespace(content="ok", tool_calls=None)
        return SimpleNamespace(choices=[SimpleNamespace(message=message)], usage=None)

    chain = LLM([_provider("primary", missing), _provider("backup", working)])
    for _ in range(2):
        asyncio.run(chain.complete([{"role": "user", "content": "hi"}]))
    assert calls == ["primary", "backup", "backup"]


def test_slow_provider_times_out_to_the_fallback():
    async def slow(**_):
        await asyncio.sleep(5)

    async def working(**_):
        message = SimpleNamespace(content="ok", tool_calls=None)
        return SimpleNamespace(choices=[SimpleNamespace(message=message)], usage=None)

    slow_provider = _provider("slow", slow)
    slow_provider.timeout_s = 2.1
    comp = asyncio.run(LLM([slow_provider, _provider("backup", working)]).complete([{"role": "user", "content": "x"}]))
    assert comp.provider == "backup"


# ---------------------------------------------------------------------------- sharing the runs
def _answering(name):
    async def create(**_):
        message = SimpleNamespace(content=name, tool_calls=None)
        return SimpleNamespace(choices=[SimpleNamespace(message=message)], usage=None)

    return create


def _shared_chain(share, primary=None):
    sharer = _provider("sharer", _answering("sharer"))
    sharer.share = share
    first = _provider("primary", primary or _answering("primary"))
    return LLM([first, sharer, _provider("backup", _answering("backup"))])


def _leaders(chain, runs):
    ask = [{"role": "user", "content": "hi"}]
    return [asyncio.run(chain.for_run().complete(ask)).provider for _ in range(runs)]


@pytest.mark.parametrize(
    ("share", "leaders"),
    [
        (0.5, ["primary", "sharer", "primary", "sharer", "primary", "sharer"]),
        (0.0, ["primary"] * 6),  # a pure backup never leads
        (1.0, ["sharer"] * 6),
        (0.25, ["primary", "primary", "primary", "sharer", "primary", "primary"]),
    ],
)
def test_sharing_provider_leads_its_share_of_runs(share, leaders):
    assert _leaders(_shared_chain(share), 6) == leaders


def test_a_run_keeps_its_leader_for_every_call():
    chain = _shared_chain(0.5)
    ask = [{"role": "user", "content": "hi"}]
    for leader in ("primary", "sharer"):
        run = chain.for_run()
        answered = [asyncio.run(run.complete(ask)).provider for _ in range(3)]
        assert answered == [leader] * 3


def test_the_two_leaders_back_each_other_up_before_the_last_resort():
    async def broken(**_):
        raise openai.APIConnectionError(request=httpx2.Request("POST", "https://example.invalid"))

    ask = [{"role": "user", "content": "hi"}]
    primary_down = _shared_chain(0.5, primary=broken)
    assert asyncio.run(primary_down.for_run().complete(ask)).provider == "sharer"

    sharer_down = _shared_chain(1.0)
    sharer_down.providers[1].client.chat.completions.create = broken
    assert asyncio.run(sharer_down.for_run().complete(ask)).provider == "primary"


def test_the_label_stays_the_configured_chain_whoever_leads():
    chain = _shared_chain(0.5)
    label = chain.label
    assert label == "primary:primary-model → sharer:sharer-model (leads 50% of runs) → backup:backup-model"
    for _ in range(2):
        chain.for_run()
    assert chain.label == label  # the narrative cache is keyed on it


# ------------------------------------------------------------------------------ provider settings
def _settings(**values):
    return llm_module.Settings(_env_file=None, agent_llm_enabled=True, **values)


def test_deepseek_is_reached_at_its_own_address_with_thinking_off():
    s = _settings(deepseek_api_key="test-key")
    p = llm_module._provider(s, "deepseek", "some-model", s.llm_secondary_reasoning_effort, 0.5)
    assert str(p.client.base_url).rstrip("/") == "https://api.deepseek.com"
    assert p.share == 0.5
    # With thinking on, DeepSeek refuses a tool conversation that leaves its reasoning text out.
    assert p.extra == {"reasoning_effort": "none", "max_tokens": 1500}


@pytest.mark.parametrize("missing", ["deepseek_api_key", "llm_secondary_model"])
def test_chain_is_unchanged_until_deepseek_has_a_key_and_a_model(monkeypatch, missing):
    values = {
        "openai_api_key": "a",
        "llm_primary_model": "m1",
        "deepseek_api_key": "b",
        "llm_secondary_model": "m2",
        "openrouter_api_key": "c",
        "llm_fallback_model": "m3",
    }
    monkeypatch.setattr(llm_module, "get_settings", lambda: _settings(**values))
    llm_module.get_llm.cache_clear()
    try:
        assert llm_module.get_llm().label == "openai:m1 → deepseek:m2 (leads 50% of runs) → openrouter:m3"
        monkeypatch.setattr(llm_module, "get_settings", lambda: _settings(**{**values, missing: ""}))
        llm_module.get_llm.cache_clear()
        assert llm_module.get_llm().label == "openai:m1 → openrouter:m3"
    finally:
        llm_module.get_llm.cache_clear()


def test_context_markers_are_removed(region):
    fake = FakeLLM(lambda m: _good_narrative(m).replace("Zoning", "[context] Zoning"))
    syn = _run(region, fake)[-1]["data"]["synthesis"]
    assert syn["origin"] == "llm" and "[context]" not in syn["text"]


# ------------------------------------------------------------------ data_mode & demo_preset rules (v2)
@pytest.mark.parametrize("overrides", [{}, {"data_mode": "mock", "demo_preset": False}])
def test_mock_non_demo_fails_closed_with_no_scores_or_numbers(region, overrides):
    """Rule 8b / 8d: mock (or missing data_mode) without Mr A never exposes scores, counts, or break-even numbers."""
    body = {"mode": "recommend", "city": region.id, "budget_idr": 50_000_000, "profile": PROFILE, **overrides}
    req = AgentRunRequest(**body)
    fake = FakeLLM(lambda _m: "Feasibility is 88/100 with gap +4.2 and 25 customers/day [S1].")

    async def collect():
        return [ev async for ev in orchestrator.stream(region, req, client_key="test")]

    orchestrator_get = orchestrator.get_llm
    orchestrator.get_llm = lambda: fake
    try:
        events = asyncio.run(collect())
    finally:
        orchestrator.get_llm = orchestrator_get

    result = events[-1]["data"]
    assert result["recommendations"] == []
    assert result["avoid"] == []
    assert result["empty"] is not None
    syn = result["synthesis"]
    assert syn is not None and syn["origin"] == "template"
    assert verifier.extract(syn["text"]) == []
    assert fake.calls == []  # LLM is never invoked on blocked mock requests


@pytest.mark.parametrize(
    ("locale", "expected_phrase"),
    [
        ("id", "Ini contoh demo Mr A, bukan hasil terukur"),
        ("en", "Mr. A demo example, not measured live results"),
    ],
)
def test_mock_mr_a_demo_preset_opens_with_demo_label_on_template_and_llm(region, locale, expected_phrase):
    """Rule 8a + template parity: mock + Mr A opens its first sentence with the demo disclaimer."""
    # Template fallback path
    tpl_res = _run(region, None, data_mode="mock", demo_preset=True, locale=locale)[-1]["data"]
    assert tpl_res["recommendations"]
    assert expected_phrase in tpl_res["synthesis"]["text"].splitlines()[0]
    assert prompts.has_demo_label_first_sentence(tpl_res["synthesis"]["text"])

    # LLM path: omitting the demo label triggers a retry; persisting falls back to the labelled template.
    def unlabeled(messages):
        ctx = _data(messages)["context"]
        assert ctx["data_mode"] == "mock" and ctx["demo_preset"] is True
        if locale == "id":
            similar = next(s for s in _data(messages)["steps"] if s["tool"] == "get_similar_areas")
            raw = similar["raw_output"]
            return (
                f"Peluang terkuat ada di {raw['area_name']}: area serupa rata-rata memiliki "
                f"{raw['peer_avg_existing']} dan baru ada {raw['existing_count']} di sini [{similar['step']}]. "
                "Zonasi belum dapat dicek."
            )
        return _good_narrative(messages)

    fake_persisting = FakeLLM(unlabeled, unlabeled)
    fallback_syn = _run(region, fake_persisting, data_mode="mock", demo_preset=True, locale=locale)[-1]["data"][
        "synthesis"
    ]
    assert len(fake_persisting.calls) == 2  # retried once for missing demo label
    assert fallback_syn["origin"] == "template"
    assert prompts.has_demo_label_first_sentence(fallback_syn["text"])

    # LLM path: adding the demo label on retry is accepted as LLM output.
    def labeled_on_retry(messages):
        prefix = (
            "Ini contoh demo Mr A, bukan hasil terukur. "
            if locale == "id"
            else "This is the Mr. A demo example, not measured live results. "
        )
        return prefix + unlabeled(messages)

    fake_fixed = FakeLLM(unlabeled, labeled_on_retry)
    ok_syn = _run(region, fake_fixed, data_mode="mock", demo_preset=True, locale=locale)[-1]["data"]["synthesis"]
    assert ok_syn["origin"] == "llm"
    assert prompts.has_demo_label_first_sentence(ok_syn["text"])


def test_live_mode_passes_provenance_and_blocks_mock_mentions(region):
    """Rule 8c: live mode sends data_mode='live' to the LLM and rejects narratives mentioning mock/fixture."""
    seen: list[dict] = []

    def mentions_mock(messages):
        seen.append(_data(messages)["context"])
        return "In this mock DEV FIXTURE example, " + _good_narrative(messages)

    fake = FakeLLM(mentions_mock, _good_narrative)
    syn = _run(region, fake, data_mode="live", demo_preset=False)[-1]["data"]["synthesis"]
    assert seen[0]["data_mode"] == "live" and seen[0]["demo_preset"] is False
    assert len(fake.calls) == 2  # retried because first reply mentioned mock/DEV FIXTURE
    assert syn["origin"] == "llm"
    assert not prompts.mentions_mock_in_live(syn["text"])


# ------------------------------------------------------------------------------- the chat's own model
CHAT = {
    "openai_api_key": "k",
    "llm_primary_model": "luna",
    "deepseek_api_key": "k",
    "llm_secondary_model": "flash",
    "anthropic_api_key": "k",
    "llm_fallback": "anthropic",
    "llm_fallback_model": "sonnet",
    "llm_fallback_reasoning_effort": "low",
}


def _chat_chain(monkeypatch, **values):
    monkeypatch.setattr(llm_module, "get_settings", lambda: _settings(**values))
    llm_module.get_llm.cache_clear()
    llm_module.get_chat_llm.cache_clear()
    try:
        return llm_module.get_llm(), llm_module.get_chat_llm()
    finally:
        llm_module.get_llm.cache_clear()
        llm_module.get_chat_llm.cache_clear()


def test_the_chat_model_leads_and_the_usual_chain_backs_it_up(monkeypatch):
    usual, chat = _chat_chain(monkeypatch, **CHAT, llm_chat="anthropic", llm_chat_model="sonnet")
    assert [p.model for p in usual.providers] == ["luna", "flash", "sonnet"]
    assert [p.model for p in chat.providers] == ["sonnet", "luna", "flash"]
    # One object per model, so a provider that is down for summaries is skipped by the chat as well.
    assert chat.providers[0] is usual.providers[2]
    # DeepSeek's share is about summaries: it does not take every second chat turn away from the chat model.
    assert all(chat.for_run() is chat for _ in range(4)) and "leads" not in chat.label


def test_the_chat_uses_the_usual_chain_without_a_model_or_key_of_its_own(monkeypatch):
    assert _chat_chain(monkeypatch, **CHAT)[1] is None
    no_key = {k: v for k, v in CHAT.items() if k != "anthropic_api_key"}
    assert _chat_chain(monkeypatch, **no_key, llm_chat="anthropic", llm_chat_model="sonnet")[1] is None


@pytest.mark.parametrize(
    ("text", "wrong"),
    [
        ("0 bimbel terpetakan dibandingkan 12 di masing-masing dari 12 area serupa yang memiliki lebih banyak.", True),
        ("There are 12 in each of the 12 similar areas.", True),
        ("12 dari 12 area serupa memiliki lebih banyak bimbel.", False),
        ("Dibanding 12 area serupa yang masing-masing punya lebih banyak bimbel, di sini belum ada.", False),
        ("All 12 similar areas have more, and each open day needs 11 customers.", False),
        ("Ke-12 area mirip punya lebih banyak; rata-rata 12,7.", False),
    ],
)
def test_areas_counted_as_shops_are_caught(text, wrong):
    assert bool(verifier.misread_counts(text)) is wrong
