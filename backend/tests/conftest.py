"""Tests never call a real LLM: the agent runs with template narration unless a test injects a fake."""

import os

os.environ["AGENT_LLM_ENABLED"] = "false"
