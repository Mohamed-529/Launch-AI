"""Read pipeline secrets from the environment or backend/.env. Values are never printed or logged."""

from __future__ import annotations

import os

from dotenv import dotenv_values

from pipeline.config import BACKEND_DIR


def get_secret(name: str) -> str | None:
    value = os.environ.get(name) or dotenv_values(BACKEND_DIR / ".env").get(name)
    return value.strip() if value and value.strip() else None
