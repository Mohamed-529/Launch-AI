# syntax=docker/dockerfile:1
# Citylyst API image: FastAPI + the pipeline's read-only artefacts. The offline pipeline (geopandas,
# rasterio, duckdb, …) is not installed here; it runs on a laptop and only its outputs ship.
#
# Artefacts come from one of two places:
#   1. data/processed/<region>/api/ in the build context (local `docker build`, `railway up --no-gitignore`)
#   2. CITYLYST_ARTIFACTS_URL at startup (a tarball from scripts/package_artifacts.py)

# Artefact stage: keep only the api/ folders that carry a manifest. Railway's builder accepts cache mounts
# only, so the build context comes in by COPY rather than a bind mount. `data*` matches nothing when the
# context has no data/ folder; pyproject.toml keeps the COPY valid then, and /out stays empty.
FROM python:3.12-slim AS artifacts
COPY pyproject.toml data* /ctx/
RUN mkdir -p /out; \
    for api in /ctx/processed/*/api; do \
      [ -f "$api/manifest.json" ] || continue; \
      region=$(basename "$(dirname "$api")"); \
      mkdir -p "/out/$region" && cp -r "$api" "/out/$region/"; \
    done; \
    ls /out

FROM python:3.12-slim

COPY --from=ghcr.io/astral-sh/uv:0.11.11 /uv /uvx /bin/

ENV UV_COMPILE_BYTECODE=1 \
    UV_LINK_MODE=copy \
    UV_PYTHON_DOWNLOADS=never \
    PYTHONUNBUFFERED=1

WORKDIR /app

# Runtime dependencies only (no dev, no pipeline group), cached until the lockfile changes.
COPY pyproject.toml uv.lock README.md ./
RUN uv sync --frozen --no-default-groups --no-install-project

COPY app ./app
COPY pipeline ./pipeline
COPY configs ./configs
RUN uv sync --frozen --no-default-groups

# Bundled artefacts (possibly none; see the artifacts stage).
COPY --from=artifacts /out /app/data/processed

RUN useradd --create-home --uid 1000 citylyst && chown -R citylyst /app/data
USER citylyst

ENV CITYLYST_DATA_DIR=/app/data/processed \
    PORT=8000
EXPOSE 8000

# No --forwarded-allow-ips='*': trusting every peer lets a client pick its own IP with X-Forwarded-For and
# slip past the per-client LLM limit. uvicorn then trusts forwarded headers from 127.0.0.1 only (or from
# FORWARDED_ALLOW_IPS when set), and the app reads Railway's X-Real-IP itself (app.main._client_key).
CMD ["sh", "-c", "exec /app/.venv/bin/uvicorn app.main:app --host 0.0.0.0 --port ${PORT} --proxy-headers"]
