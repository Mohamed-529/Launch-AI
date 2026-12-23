from functools import lru_cache
from pathlib import Path

from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    """Runtime settings read from the environment or backend/.env."""

    model_config = SettingsConfigDict(env_file=".env", env_file_encoding="utf-8", extra="ignore")

    gemini_api_key: str = ""
    openai_api_key: str = ""
    anthropic_api_key: str = ""
    deepseek_api_key: str = ""
    openrouter_api_key: str = ""
    llm_primary: str = "openai"
    llm_primary_model: str = ""
    # Shares the primary's work and stands in for it before the fallback is tried. Left out of the
    # chain while its key or model is empty.
    llm_secondary: str = "deepseek"
    llm_secondary_model: str = ""
    # Fraction of agent runs the secondary answers first, the primary backing it up: 0 keeps it a
    # pure backup, 0.5 alternates run by run, 1 leaves the primary only what the secondary fails.
    llm_secondary_share: float = 0.5
    llm_fallback: str = "openrouter"
    llm_fallback_model: str = ""
    # Sent as `reasoning_effort` when non-empty. gpt-6-luna needs "none" to accept function tools on
    # /chat/completions. DeepSeek thinks by default and "none" turns that off; keep it, because a
    # thinking DeepSeek model rejects a tool conversation that does not return its reasoning text.
    # Leave the fallback empty unless its model documents the parameter.
    llm_primary_reasoning_effort: str = "none"
    llm_secondary_reasoning_effort: str = "none"
    llm_fallback_reasoning_effort: str = ""
    # The advisor chat can be led by a model of its own: answers there are read closely and may take longer, while a
    # summary appears on every search. Left empty (or without its key), the chat uses the chain above.
    llm_chat: str = ""
    llm_chat_model: str = ""
    llm_chat_reasoning_effort: str = "low"
    llm_timeout_s: float = 25.0

    # Agent. With the LLM off (or no key) every run uses the deterministic template narration.
    agent_llm_enabled: bool = True
    agent_llm_budget_s: float = 45.0  # wall-clock budget for all LLM calls in one run
    agent_llm_runs_per_hour: int = 30  # per client IP; beyond it runs fall back to the template
    # All clients together, over a rolling 24 hours: the cost ceiling if a client key is ever forged.
    # 0 turns the cap off.
    agent_llm_runs_per_day: int = 500
    # Chat turns the chat model may lead, all clients together, over a rolling 24 hours. Beyond it the chain above
    # answers, so a dearer model cannot drain its balance and the chat never goes silent.
    agent_llm_chat_runs_per_day: int = 25
    agent_cache_size: int = 256  # identical requests on the same artefacts reuse the LLM narrative

    launchgrid_data_dir: Path = Path("./data/processed")
    launchgrid_artifact_version: str = ""
    # Optional: tarball of data/processed/<region>/api/ fetched at startup when the data folder is empty.
    launchgrid_artifacts_url: str = ""
    launchgrid_artifacts_sha256: str = ""
    # Hide regions whose data readiness is "limited_data" (e.g. Hyderabad) from every endpoint.
    launchgrid_hide_limited_regions: bool = False
    cors_origins: str = "http://localhost:3000,http://localhost:3001,http://localhost:3002"
    # Optional: origins matched by pattern on top of the list, e.g. Vercel preview URLs whose hash changes per deploy.
    cors_origin_regex: str = ""

    @property
    def cors_origin_list(self) -> list[str]:
        return [origin.strip() for origin in self.cors_origins.split(",") if origin.strip()]


@lru_cache
def get_settings() -> Settings:
    return Settings()
