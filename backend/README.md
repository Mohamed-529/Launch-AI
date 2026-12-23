# LaunchGrid Backend

Spatial data pipeline, deterministic scoring engine, FastAPI runtime, and grounded AI agent for Indian metros (**Chennai, Bengaluru, Hyderabad, Delhi**).

## Quick Start

```bash
uv sync
uv run uvicorn app.main:app --reload --reload-dir app
```

Set `GEMINI_API_KEY` in `backend/.env` to enable live Gemini narratives, advisor chat, and LLM POI verification (defaults to `gemini-helium`). Without any key, all endpoints run deterministically using template summaries.

## Pipeline Commands

```bash
uv run launchgrid-pipeline validate
uv run launchgrid-pipeline run --region chennai --steps all
uv run launchgrid-pipeline run --region bengaluru --steps all
uv run launchgrid-pipeline run --region hyderabad --steps all
uv run launchgrid-pipeline run --region delhi --steps all
```

## Tests

```bash
uv run pytest
uv run ruff check .
```
