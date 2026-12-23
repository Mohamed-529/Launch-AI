# syntax=docker/dockerfile:1
# LaunchGrid API image: FastAPI + the pipeline's read-only artefacts.
#
# Artefacts come from one of two places:
#   1. data/processed/<region>/api/ in the build context
#   2. LAUNCHGRID_ARTIFACTS_URL at startup (a tarball from scripts/package_artifacts.py)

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

COPY pyproject.toml uv.lock README.md ./
RUN uv sync --frozen --no-default-groups --no-install-project

COPY app ./app
COPY pipeline ./pipeline
COPY configs ./configs
RUN uv sync --frozen --no-default-groups

COPY --from=artifacts /out /app/data/processed

RUN useradd --create-home --uid 1000 launchgrid && chown -R launchgrid /app/data
USER launchgrid

ENV LAUNCHGRID_DATA_DIR=/app/data/processed \
    PORT=8000
EXPOSE 8000

CMD ["sh", "-c", "exec /app/.venv/bin/uvicorn app.main:app --host 0.0.0.0 --port ${PORT} --proxy-headers"]
