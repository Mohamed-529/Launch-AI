"""LLM providers behind one call, all through the `openai` SDK: OpenAI and DeepSeek take turns leading
the agent's runs and back each other up, OpenRouter is the last resort.

Model names live in the environment (LLM_PRIMARY_MODEL, LLM_SECONDARY_MODEL, LLM_FALLBACK_MODEL), never
in code. A provider that errors or times out is skipped for that call and the next one is tried with
the same messages, so a run that started on one provider can finish on another.
"""

from __future__ import annotations

import asyncio
import logging
import time
from dataclasses import dataclass, field
from functools import lru_cache

import openai
from openai import AsyncOpenAI

from app.config import Settings, get_settings

log = logging.getLogger("launchgrid.agent")

BASE_URLS = {
    "gemini": "https://generativelanguage.googleapis.com/v1beta/openai/",
    "google": "https://generativelanguage.googleapis.com/v1beta/openai/",
    "openai": None,
    "anthropic": "https://api.anthropic.com/v1/",
    "deepseek": "https://api.deepseek.com",
    "openrouter": "https://openrouter.ai/api/v1",
}
DEFAULT_GEMINI_MODEL = "gemini-helium"


class LLMUnavailable(RuntimeError):
    """Every configured provider failed for this call."""


@dataclass
class ToolCall:
    id: str
    name: str
    arguments: str


@dataclass
class Completion:
    content: str
    tool_calls: list[ToolCall]
    provider: str
    model: str
    latency_ms: int
    prompt_tokens: int = 0
    completion_tokens: int = 0

    def as_message(self) -> dict:
        """The assistant turn to append to the conversation (OpenAI chat format)."""
        message: dict = {"role": "assistant", "content": self.content or None}
        if self.tool_calls:
            message["tool_calls"] = [
                {"id": c.id, "type": "function", "function": {"name": c.name, "arguments": c.arguments}}
                for c in self.tool_calls
            ]
        return message


@dataclass
class Provider:
    name: str
    model: str
    client: AsyncOpenAI
    timeout_s: float
    extra: dict = field(default_factory=dict)
    share: float = 0.0  # fraction of agent runs this provider leads when it is not first in the chain
    last_answer_at: float | None = None  # monotonic time of its last usable answer
    down_until: float = 0.0  # circuit breaker: skipped until this monotonic time after a failure


# A wrong model name or key will not fix itself between calls; an outage or timeout might.
_CONFIG_ERRORS = (openai.NotFoundError, openai.AuthenticationError, openai.PermissionDeniedError)
COOLDOWN_CONFIG_S = 600.0
COOLDOWN_TRANSIENT_S = 60.0


class LLM:
    def __init__(self, providers: list[Provider], fixed_leader: bool = False):
        if not providers:
            raise ValueError("at least one provider is required")
        self.providers = providers
        self.fixed_leader = fixed_leader  # the first provider leads every run, whatever share the others have
        self._owed = 0.0  # how much of a run the sharing provider is owed so far

    @property
    def _sharer(self) -> Provider | None:
        """The provider that takes turns leading: the first one behind the head that has a share."""
        return None if self.fixed_leader else next((p for p in self.providers[1:] if p.share > 0), None)

    @property
    def label(self) -> str:
        sharer = self._sharer
        return " → ".join(
            f"{p.name}:{p.model}" + (f" (leads {min(p.share, 1):.0%} of runs)" if p is sharer else "")
            for p in self.providers
        )

    def status(self) -> list[dict]:
        """What really happened with each provider since the start: a configured key is not yet a working one.
        Reads memory only, so a health check never spends a token."""
        now = time.monotonic()
        return [
            {
                "provider": p.name,
                "model": p.model,
                "state": "resting" if p.down_until > now else "answering" if p.last_answer_at else "not used yet",
                "last_answer_s_ago": round(now - p.last_answer_at) if p.last_answer_at else None,
            }
            for p in self.providers
        ]

    def for_run(self) -> LLM:
        """The chain one agent run uses for all of its calls.

        A provider with a share leads that fraction of runs, the rest of the chain behind it in its
        usual order, so on those runs the first provider is the backup. Turns are dealt out evenly
        instead of drawn at random (at 0.5, every second run): the split then holds over a handful
        of runs, not only over thousands. The leader is fixed per run and not per call, so the
        model that picked the follow-up tools is also the one that writes the narrative from them.
        """
        sharer = self._sharer
        if sharer is None:
            return self
        self._owed += min(sharer.share, 1.0)
        if self._owed < 1 - 1e-9:
            return self
        self._owed -= 1
        return LLM([sharer] + [p for p in self.providers if p is not sharer])

    def _order(self) -> list[Provider]:
        """Healthy providers first, in configured order; tripped ones last so a full outage still retries."""
        now = time.monotonic()
        return [p for p in self.providers if p.down_until <= now] + [p for p in self.providers if p.down_until > now]

    async def complete(
        self,
        messages: list[dict],
        tools: list[dict] | None = None,
        tool_choice: str | None = None,
        deadline: float | None = None,
    ) -> Completion:
        errors = []
        for p in self._order():
            timeout = p.timeout_s
            if deadline is not None:
                timeout = min(timeout, deadline - time.monotonic())
                if timeout < 2:
                    errors.append(f"{p.name}: no time left")
                    break
            kwargs: dict = {"model": p.model, "messages": messages, "timeout": timeout, **p.extra}
            if tools:
                kwargs["tools"] = tools
                if tool_choice:
                    kwargs["tool_choice"] = tool_choice
            started = time.perf_counter()
            try:
                # wait_for enforces wall-clock time: the SDK timeout is per read, and OpenRouter and
                # DeepSeek keep slow requests alive with whitespace, so it alone never fires.
                response = await asyncio.wait_for(p.client.chat.completions.create(**kwargs), timeout)
            except (TimeoutError, openai.APIError, openai.APITimeoutError, openai.APIConnectionError) as exc:
                errors.append(f"{p.name}: {type(exc).__name__}: {str(exc)[:200]}")
                if not isinstance(exc, openai.BadRequestError):  # a bad request is about this call, not the provider
                    cooldown = COOLDOWN_CONFIG_S if isinstance(exc, _CONFIG_ERRORS) else COOLDOWN_TRANSIENT_S
                    p.down_until = time.monotonic() + cooldown
                log.warning("llm provider %s failed: %s", p.name, errors[-1])
                continue
            p.down_until = 0.0
            if not response.choices:
                errors.append(f"{p.name}: empty response")
                continue
            choice = response.choices[0]
            msg = choice.message
            if getattr(choice, "finish_reason", None) == "length" and not msg.tool_calls:
                # Stopped at the token limit: half a sentence must not pass for an answer.
                errors.append(f"{p.name}: answer cut off at the token limit")
                log.warning("llm provider %s: %s", p.name, errors[-1])
                continue
            p.last_answer_at = time.monotonic()
            usage = response.usage
            return Completion(
                content=(msg.content or "").strip(),
                tool_calls=[
                    ToolCall(id=c.id, name=c.function.name, arguments=c.function.arguments or "{}")
                    for c in (msg.tool_calls or [])
                    if getattr(c, "function", None)
                ],
                provider=p.name,
                model=p.model,
                latency_ms=round((time.perf_counter() - started) * 1000),
                prompt_tokens=getattr(usage, "prompt_tokens", 0) or 0,
                completion_tokens=getattr(usage, "completion_tokens", 0) or 0,
            )
        raise LLMUnavailable("; ".join(errors) or "no provider answered")


def _provider(settings: Settings, name: str, model: str, effort: str, share: float = 0.0) -> Provider | None:
    canonical = "gemini" if name == "google" else name
    key = {
        "gemini": settings.gemini_api_key,
        "openai": settings.openai_api_key,
        "anthropic": settings.anthropic_api_key,
        "deepseek": settings.deepseek_api_key,
        "openrouter": settings.openrouter_api_key,
    }.get(canonical, "")
    resolved_model = model or (DEFAULT_GEMINI_MODEL if canonical == "gemini" else "")
    if not key or not resolved_model or canonical not in BASE_URLS:
        return None
    extra: dict = {}
    if effort and canonical != "gemini":
        # gpt-6-luna only accepts function tools on /chat/completions with reasoning_effort="none".
        # On DeepSeek "none" switches thinking off (see Settings.llm_secondary_reasoning_effort).
        # Claude takes "low": it still thinks, briefly (2026-12-17, claude-haiku-5-5).
        extra["reasoning_effort"] = effort
    if canonical == "gemini":
        extra["max_tokens"] = 2048
        if effort in ("low", "medium", "high"):
            extra["reasoning_effort"] = effort
        client = AsyncOpenAI(
            api_key=key,
            base_url=BASE_URLS["gemini"],
            max_retries=1,
            default_headers={"User-Agent": "aistudio-build"},
        )
    elif canonical == "openai":
        extra["max_completion_tokens"] = 1500
        client = AsyncOpenAI(api_key=key, max_retries=1)
    elif canonical in ("anthropic", "deepseek"):
        # Claude thinks before it answers, and on this endpoint the thinking counts against max_tokens: at 1500
        # every claude-haiku-5-5 narrative was cut off and the template was used (2026-12-17). With
        # reasoning_effort "low" one narrative took about 2,500 output tokens.
        extra["max_tokens"] = 4000 if canonical == "anthropic" else 1500
        client = AsyncOpenAI(api_key=key, base_url=BASE_URLS[canonical], max_retries=1)
    else:
        extra["max_tokens"] = 3000  # reasoning models spend part of it before the answer
        # Route only to providers that support every parameter we send (tools, tool_choice).
        extra["extra_body"] = {"provider": {"require_parameters": True}}
        client = AsyncOpenAI(
            api_key=key, base_url=BASE_URLS[canonical], max_retries=1, default_headers={"X-Title": "LaunchGrid"}
        )
    return Provider(
        name=canonical, model=resolved_model, client=client, timeout_s=settings.llm_timeout_s, extra=extra, share=share
    )


@lru_cache
def get_llm() -> LLM | None:
    """The configured provider chain, or None when the agent should use template narration only."""
    s = get_settings()
    if not s.agent_llm_enabled:
        return None
    primary = _provider(s, s.llm_primary, s.llm_primary_model, s.llm_primary_reasoning_effort)
    # If GEMINI_API_KEY is set and no explicit primary provider activated, lead with Gemini automatically.
    if primary is None and s.gemini_api_key and s.llm_primary not in ("gemini", "google"):
        primary = _provider(s, "gemini", s.llm_primary_model or DEFAULT_GEMINI_MODEL, "")
    chain = [
        primary,
        _provider(s, s.llm_secondary, s.llm_secondary_model, s.llm_secondary_reasoning_effort, s.llm_secondary_share),
        _provider(s, s.llm_fallback, s.llm_fallback_model, s.llm_fallback_reasoning_effort),
    ]
    providers = [p for p in chain if p is not None]
    return LLM(providers) if providers else None


@lru_cache
def get_chat_llm() -> LLM | None:
    """The chain for the advisor chat when it has a leading model of its own, else None (the chat then uses
    `get_llm`). The usual providers back it up in their usual order; the same model never appears twice."""
    s = get_settings()
    usual = get_llm()
    if usual is None or not s.llm_chat_model:
        return None
    lead = next((p for p in usual.providers if (p.name, p.model) == (s.llm_chat, s.llm_chat_model)), None)
    lead = lead or _provider(s, s.llm_chat, s.llm_chat_model, s.llm_chat_reasoning_effort)
    return LLM([lead] + [p for p in usual.providers if p is not lead], fixed_leader=True) if lead else None
