"""LLM driver (backend-plan §11.2).

1. The deterministic core runs first (app/agent/template.py). It fixes the recommendations and the
   avoid list and streams its steps; the LLM cannot change either.
2. The LLM sees those steps and may call up to MAX_FOLLOW_UPS follow-up tools. Each runs
   deterministically and streams as a normal step.
3. The LLM writes the narrative with [S#] citations. The number checker compares every number with
   the tool outputs, and the language is checked against the one the request calls for; on a
   mismatch the narrative is regenerated once, and if it still fails the template synthesis is
   kept (`origin: "template"`).

Any provider failure, timeout, rate limit or missing key leaves the template synthesis in place, so a
run always ends with a result. Identical requests on the same artefacts reuse the cached LLM plan and
narrative without calling the LLM again.
"""

from __future__ import annotations

import hashlib
import json
import logging
import re
import time
from collections import OrderedDict, defaultdict, deque
from collections.abc import AsyncIterator

from app.agent import prompts, template, tools, verifier
from app.agent.llm import LLM, Completion, LLMUnavailable, get_llm
from app.agent.run import Run
from app.config import get_settings
from app.schemas import AgentRunRequest
from app.store import RegionData

log = logging.getLogger("citylyst.agent")

MAX_STEPS = 10  # core steps (5–7) plus follow-ups
MAX_FOLLOW_UPS = 3
MAX_FLAGGED_AFTER_RETRY = 0  # after one rewrite, any unsupported number or promise means the template is used


# ------------------------------------------------------------------------------------- cache and limits
class _Cache:
    def __init__(self, size: int):
        self.size = size
        self.items: OrderedDict[str, dict] = OrderedDict()

    def get(self, key: str) -> dict | None:
        hit = self.items.get(key)
        if hit is not None:
            self.items.move_to_end(key)
        return hit

    def put(self, key: str, value: dict) -> None:
        if self.size <= 0:
            return
        self.items[key] = value
        self.items.move_to_end(key)
        while len(self.items) > self.size:
            self.items.popitem(last=False)


class _RateLimiter:
    """LLM runs per client per hour, plus one cap on all clients' runs per day. Over either limit the run
    still completes, with template narration.

    The client key comes from a proxy header (see main._client_key). The daily cap does not depend on it,
    so even a client that could forge that header can only spend one day's quota.
    """

    HOUR_S = 3600.0
    DAY_S = 86_400.0
    MAX_TRACKED_CLIENTS = 10_000  # forged or rotating keys must not grow the table without end

    def __init__(self, per_hour: int, per_day: int = 0):
        self.per_hour = per_hour
        self.per_day = per_day
        self.hits: dict[str, deque[float]] = defaultdict(deque)
        self.day: deque[float] = deque()

    def reset(self) -> None:
        self.hits.clear()
        self.day.clear()

    def _forget_idle_clients(self, now: float) -> None:
        idle = [k for k, w in self.hits.items() if not w or now - w[-1] > self.HOUR_S]
        for k in idle:
            del self.hits[k]
        # Still too many active keys: drop the ones that started earliest.
        while len(self.hits) > self.MAX_TRACKED_CLIENTS:
            del self.hits[next(iter(self.hits))]

    def allow(self, key: str | None) -> bool:
        now = time.monotonic()
        if self.per_day > 0:
            while self.day and now - self.day[0] > self.DAY_S:
                self.day.popleft()
            if len(self.day) >= self.per_day:
                return False
        if key and self.per_hour > 0:  # no client key, or no per-client limit: only the daily cap applies
            window = self.hits[key]
            while window and now - window[0] > self.HOUR_S:
                window.popleft()
            if len(window) >= self.per_hour:
                return False
            window.append(now)
            if len(self.hits) > self.MAX_TRACKED_CLIENTS:
                self._forget_idle_clients(now)
        if self.per_day > 0:
            self.day.append(now)
        return True


_settings = get_settings()
CACHE = _Cache(_settings.agent_cache_size)
LIMITER = _RateLimiter(_settings.agent_llm_runs_per_hour, _settings.agent_llm_runs_per_day)
# Turns led by the chat's own model (llm.get_chat_llm); only a daily cap, the hourly one above still applies.
CHAT_LIMITER = _RateLimiter(0, _settings.agent_llm_chat_runs_per_day)


def _cache_key(region: RegionData, req: AgentRunRequest, llm: LLM) -> str:
    material = json.dumps(
        [
            req.model_dump(mode="json"),
            region.id,
            region.manifest.get("artifact_version"),
            llm.label,
            prompts.PROMPT_VERSION,
        ],
        sort_keys=True,
    )
    return hashlib.sha256(material.encode()).hexdigest()


# ---------------------------------------------------------------------------------- narrative parsing
_MARKDOWN = re.compile(r"(\*\*|__|`|^#+\s*|^\s*[-*•]\s+)", re.MULTILINE)
# Some models cite the context block as "[context]"; it is not a step, so the marker is dropped.
# Field paths a model copies from the context, however long: "[data.validation.spatial_cv]".
_OTHER_MARKERS = re.compile(r"\[\s*(?:context|data|ctx)[^\]\n]{0,120}\]", re.IGNORECASE)


def parse_narrative(text: str, run: Run, extra_sources: list) -> dict:
    """Turn the LLM text into the synthesis contract: citations from [S#] markers, markers removed,
    numbers checked against every step plus the context block."""
    by_index = {s["index"]: s for s in run.steps}
    citations: list[dict] = []
    for marker in verifier.CITATION.findall(text):
        for n in re.findall(r"\d+", marker):
            step = by_index.get(int(n))
            if step and not any(c["step_id"] == step["step_id"] for c in citations):
                citations.append({"step_id": step["step_id"], "label": step["tool"]})
    allowed = verifier.allowed_values(
        [s.get("raw_output") for s in run.steps]
        + [s.get("summary") for s in run.steps]
        + [s.get("label") for s in run.steps]
        + extra_sources
    )
    flagged = verifier.check(text, allowed) + verifier.forecast_claims(text) + verifier.misread_counts(text)
    clean = verifier.CITATION.sub("", text)
    clean = _OTHER_MARKERS.sub("", clean)
    clean = _MARKDOWN.sub("", clean)
    clean = re.sub(r"\s+", " ", clean)
    clean = re.sub(r"\s+([.,;:!?)])", r"\1", clean).strip()
    return {"text": clean, "citations": citations, "flagged_numbers": flagged, "origin": "llm"}


# ----------------------------------------------------------------------------------------- the driver
async def stream(region: RegionData, req: AgentRunRequest, client_key: str | None = None) -> AsyncIterator[dict]:
    run = Run(region, req)
    result_event = None
    async for ev in template.stream(run):
        if ev["type"] == "result":
            result_event = ev
            break
        yield ev
    assert result_event is not None
    result = result_event["data"]

    llm = get_llm()
    if llm is not None and result.get("synthesis") and not prompts.is_mock_blocked(req):
        key = _cache_key(region, req, llm)
        cached = CACHE.get(key)
        try:
            if cached is not None:
                async for ev in _replay(run, result, cached):
                    yield ev
            elif LIMITER.allow(client_key):
                # for_run: whose turn it is to lead (see LLM.for_run). The cache key above is taken
                # from the configured chain, so a cached narrative is reused whoever leads next.
                async for ev in _narrate(run, result, llm.for_run(), key):
                    yield ev
            else:
                log.info("agent llm skipped: rate limit for %s", client_key)
        except Exception:  # never lose the run over the narrative; the template synthesis stays
            log.exception("agent llm layer failed; keeping the template synthesis")
    yield result_event


async def _run_follow_up(run: Run, name: str, args: dict) -> tuple[str, list[dict]]:
    """Execute one follow-up tool. Returns the tool message content and the step events to stream."""
    try:
        spec = tools.follow_up(run.region, name, args, run.req.budget_idr, run.req.profile, run.req.home)
    except tools.ToolError as exc:
        return f"Error: {exc}", []
    existing = next((s for s in run.steps if s["label"] == spec.label), None)
    if existing is not None:
        return f"Already available as S{existing['index']}.", []
    events = [ev async for ev in run.step(spec)]
    done = run.last
    return json.dumps(prompts.step_block(done), ensure_ascii=False, default=str), events


async def _narrate(run: Run, result: dict, llm: LLM, key: str) -> AsyncIterator[dict]:
    settings = get_settings()
    deadline = time.monotonic() + settings.agent_llm_budget_s
    started = time.perf_counter()
    budget = max(0, min(MAX_FOLLOW_UPS, MAX_STEPS - run.index))
    schemas = tools.follow_up_schemas(run.region)
    messages: list[dict] = [
        {"role": "system", "content": prompts.SYSTEM},
        {"role": "user", "content": prompts.user_message(run, result, budget)},
    ]
    calls: list[tuple[str, dict]] = []
    usage: list[Completion] = []
    language = prompts.narrative_language(run.req.query_text, run.req.locale)
    needs_demo_label = prompts.is_mock_demo(run.req)
    forbid_mock = prompts.is_live_mode(run.req)

    def off_language(text: str) -> bool:
        """The prompt names the language, yet a model can follow the Indonesian place names instead."""
        return bool(text) and prompts.text_language(text) != language

    def missing_demo(text: str) -> bool:
        return needs_demo_label and not prompts.has_demo_label_first_sentence(text)

    def leaked_mock(text: str) -> bool:
        return forbid_mock and prompts.mentions_mock_in_live(text)

    async def complete(tool_choice: str) -> Completion:
        comp = await llm.complete(messages, tools=schemas, tool_choice=tool_choice, deadline=deadline)
        usage.append(comp)
        return comp

    try:
        comp = await complete("auto" if budget else "none")
        if comp.tool_calls and budget:
            messages.append(comp.as_message())
            for call in comp.tool_calls:
                if len(calls) >= budget:
                    content = "Skipped: the follow-up limit for this run is reached."
                else:
                    try:
                        args = json.loads(call.arguments or "{}")
                    except json.JSONDecodeError:
                        args = None
                    if not isinstance(args, dict):
                        content = "Error: arguments must be a JSON object."
                    else:
                        content, events = await _run_follow_up(run, call.name, args)
                        for ev in events:
                            yield ev
                        if events:
                            calls.append((call.name, args))
                messages.append({"role": "tool", "tool_call_id": call.id, "content": content})
            comp = await complete("none")

        text = comp.content
        context = prompts.context_block(run, result)
        synthesis = parse_narrative(text, run, [context]) if text else None
        if (
            synthesis is None
            or synthesis["flagged_numbers"]
            or not synthesis["citations"]
            or off_language(text)
            or missing_demo(text)
            or leaked_mock(text)
        ):
            flagged = synthesis["flagged_numbers"] if synthesis else []
            messages.append({"role": "assistant", "content": text or ""})
            problems = []
            if flagged:
                problems.append(prompts.RETRY.format(flagged=", ".join(flagged)))
            elif synthesis is None or not synthesis["citations"]:
                problems.append(prompts.RETRY_CITATIONS)
            if off_language(text):
                log.info("agent llm run=%s wrote in the wrong language (%s wanted), asked again", run.run_id, language)
                problems.append(prompts.RETRY_LANGUAGE.format(language=language))
            if missing_demo(text):
                problems.append(prompts.RETRY_DEMO_LABEL)
            if leaked_mock(text):
                problems.append(prompts.RETRY_NO_MOCK_IN_LIVE)
            messages.append({"role": "user", "content": " ".join(problems)})
            comp = await complete("none")
            text = comp.content
            synthesis = parse_narrative(text, run, [context]) if text else None
    except LLMUnavailable as exc:
        log.warning("agent llm unavailable, template synthesis kept: %s", exc)
        return

    accepted = (
        synthesis is not None
        and synthesis["citations"]
        and len(synthesis["flagged_numbers"]) <= MAX_FLAGGED_AFTER_RETRY
        and len(synthesis["text"]) >= 40
        and re.search(r"[.!?…][\"'”)\]]*$", synthesis["text"])  # a paragraph that just stops is not shown
        and not off_language(text)
        and not missing_demo(text)
        and not leaked_mock(text)
    )
    log.info(
        "agent llm run=%s outcome=%s calls=%d follow_ups=%s flagged=%s providers=%s tokens=%d/%d llm_ms=%d total_ms=%d",
        run.run_id,
        "llm" if accepted else "template",
        len(usage),
        [c[0] for c in calls],
        synthesis["flagged_numbers"] if synthesis else None,
        sorted({u.provider for u in usage}),
        sum(u.prompt_tokens for u in usage),
        sum(u.completion_tokens for u in usage),
        sum(u.latency_ms for u in usage),
        round((time.perf_counter() - started) * 1000),
    )
    if accepted:
        last_comp = usage[-1] if usage else None
        synthesis["provider"] = last_comp.provider if last_comp else None
        synthesis["model"] = last_comp.model if last_comp else None
        synthesis["latency_ms"] = sum(u.latency_ms for u in usage) if usage else None
        result["synthesis"] = synthesis
        CACHE.put(
            key,
            {
                "calls": calls,
                "text": text,
                "provider": synthesis["provider"],
                "model": synthesis["model"],
            },
        )


async def _replay(run: Run, result: dict, cached: dict) -> AsyncIterator[dict]:
    """Same request on the same artefacts: re-run the cached follow-ups (deterministic) and reuse the text."""
    for name, args in cached["calls"]:
        _, events = await _run_follow_up(run, name, args)
        for ev in events:
            yield ev
    synthesis = parse_narrative(cached["text"], run, [prompts.context_block(run, result)])
    if synthesis["citations"] and len(synthesis["flagged_numbers"]) <= MAX_FLAGGED_AFTER_RETRY:
        if cached.get("provider"):
            synthesis["provider"] = cached["provider"]
        if cached.get("model"):
            synthesis["model"] = cached["model"]
        result["synthesis"] = synthesis
