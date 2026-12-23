# Citylyst backend

Offline spatial data pipeline, scoring engine, REST API and AI agent for Citylyst.

**Status: Phase 2 (agent, validation, deploy prep) done for Surabaya, Malang and Lumajang.** The pipeline
builds every layer from open data, the API serves the full frontend contract for all three regions, and the
agent narrates with an LLM (OpenAI and DeepSeek in turn, OpenRouter as fallback) whose numbers are checked
against the tool outputs.
Results are in the [main README](../README.md#spatial-statistics--measured-validation).

## Setup

Requires [uv](https://docs.astral.sh/uv/). uv installs Python 3.12 on its own if needed.

```bash
cd backend
uv sync                # runtime + dev + pipeline groups (the API image installs the runtime deps only)
cp .env.example .env   # fill in the keys you have; none are needed to build Surabaya
```

## Pipeline

```bash
uv run citylyst-pipeline run --region surabaya --steps all          # ~80 s once raw data is cached
uv run citylyst-pipeline run --region surabaya --steps model,export  # just re-score
```

| Step | What it does |
|---|---|
| `boundaries` | Regency/city, kecamatan and desa polygons from OCHA COD-AB, matched by BPS code; core and study (core + 2 km buffer) areas |
| `grid` | H3 res-9 cells over the study area with desa/kecamatan codes and an `in_core` flag |
| `poi_overture` / `poi_osm` / `poi_fsq` | Places from Overture (S3), OSM (Geofabrik Java extract) and Foursquare OS Places (needs `HF_TOKEN`, skipped otherwise) |
| `overture_archive` | Saves every Overture release still online (only the latest two are kept upstream). **Run monthly** to build the open/close history |
| `classify` | Maps every POI to a business type, substitute class or `other` (`configs/poi_mapping.yaml`) |
| `classify_llm` | Sends the weak rule labels (grocery, print & copy) and unresolved vehicle/hair places to an LLM with a fixed label set per group (`llm_verify`); cached, low-confidence answers never override the rules; needs `OPENAI_API_KEY`, skipped otherwise |
| `audit` | Cross-source de-duplication and the coverage table per business type |
| `buildings` | Overture building footprints per cell |
| `population` | Meta HRSL population and age/sex segments per cell, calibrated to the BPS 2025 projection |
| `osm_context` | Road length by class, industrial land, anchor candidates with polygon areas |
| `anchors` | Campuses, hospitals, markets, malls, offices, stations, schools, clinics, hotels from OSM (incl. multipolygon relations) + Overture |
| `campuses` | Candidate higher-education institutions and campus locations (all regions at once) into `configs/manual/`; only adds rows, never overwrites what you typed |
| `context_layers` | External-factor layers per cell: GHS-POP/BUILT trends 2015–2030, Relative Wealth Index, Ookla speeds, WorldCover land (collected; enter the model in Phase 2) |
| `features` | Base layers per cell and their sums over every catchment ring in use |
| `model` | Expected/Gap from the 12 most similar cells, Feasibility from half a Poisson GLM and half nearby business density, 20 % holdout validation |
| `spatial_cv` | 5-fold spatial block cross-validation on H3 res-6 blocks with a catchment buffer and the model chosen inside each fold; Moran's I on counts and GLM residuals |
| `export` | API artefacts under `data/processed/<region>/api/` |

Raw downloads go to `data/raw/<source>/`, each logged with URL, date, size and SHA-256 in
`data/raw/manifest.json`. The `data/` folder is git-ignored and rebuilt by the pipeline.

## API

```bash
uv run uvicorn app.main:app --reload --reload-dir app
```

| Endpoint | Notes |
|---|---|
| `GET /health`, `GET /cities` | Loaded regions and artefact versions |
| `GET /cities/{id}` | `CityProfile` |
| `GET /business-types` | The business types in scope (9 for the hackathon) |
| `GET /cities/{id}/anchors` | Map anchors (six contract types) |
| `GET /cities/{id}/cells?business=` | Feasibility, Expected, Existing, Gap, confidence per cell |
| `GET /cities/{id}/competitors?business=` | Existing businesses of that type |
| `POST /cities/{id}/dossier` | Full `RecommendationItem` for one cell × business |
| `GET /cities/{id}/methodology` | Measured holdout, spatial block CV, coverage per source, sources |
| `GET /vocabulary` | Controlled vocabulary: sectors, factor groups, drivers, anchor types, enums, unit conventions |
| `GET /catalog/business-types?sector=` | All configured business types, normalised (canonical drivers, sector labels, `scored` flag) |
| `POST /agent/run` | Server-sent events: `step`, `result`, `error` |

To run the frontend against it, set `NEXT_PUBLIC_DATA_MODE=live` and `NEXT_PUBLIC_API_BASE_URL=http://localhost:8000`
in `frontend/.env.local`. CORS allows `localhost:3000–3002` by default (`CORS_ORIGINS`).

## Agent

`app/agent/` keeps the numbers deterministic and lets the LLM do the words:

| Module | Role |
|---|---|
| `tools.py` | The PRD tools (`get_city_profile`, `score_locations`, `get_similar_areas`, …) as pure functions over the artefacts |
| `template.py` | Fixed tool order per mode; decides the recommendations and the avoid list; template narration |
| `orchestrator.py` | Runs the template core, then lets the LLM call up to 3 follow-up tools and write the narrative; caches identical runs; per-IP LLM limit |
| `llm.py` | OpenAI and DeepSeek take turns leading a run and back each other up, OpenRouter is the last resort, all via the `openai` SDK; wall-clock timeouts and a circuit breaker |
| `verifier.py` | Checks every number in the narrative against the tool outputs (Indonesian and English formats); one rewrite, then the template |
| `prompts.py` | System prompt, data framing, narrative language (Indonesian when the query is) |

`LLM_SECONDARY_SHARE` sets how the two leading providers split the work: the fraction of runs DeepSeek
answers first (`0` backup only, `0.5` every second run, `1` all of them). A run keeps its leader for all of
its calls, and the other provider takes over only when the leader fails. DeepSeek is left out of the chain
until `DEEPSEEK_API_KEY` and `LLM_SECONDARY_MODEL` are set; `GET /health` shows the chain in use, and the
server prints one line per run (`agent llm run=… providers=['deepseek'] tokens=…`) naming who answered.

The advisor chat can be led by a model of its own (`LLM_CHAT`, `LLM_CHAT_MODEL`), with the chain above behind it. In
the test of 2026-12-22 `claude-sonnet-5-6` gave the most careful chat answers (8–9 s, about $0.06 a turn), while
`gpt-6-luna` wrote summaries in 2.8 s. `AGENT_LLM_CHAT_RUNS_PER_DAY` (default 25) caps the turns it leads; past the cap
the chain above answers. `GET /health` shows both chains.

The narrative's language is checked as well as its numbers: a paragraph in the wrong language (a model can
follow the Indonesian place names instead of the instruction) is asked for once more, then the template is used.

With no key, `AGENT_LLM_ENABLED=false`, the per-IP limit reached, or any provider failure, the run still ends
with the template narration (`origin: "template"`). Tests never call a real LLM (`tests/conftest.py`).

## Deploy

The API image installs the runtime dependencies only and ships `data/processed/<region>/api/` (about 14 MB).

```bash
# Railway, from backend/: upload code + artefacts (.railwayignore keeps .env, raw and interim data out)
railway up --no-gitignore
# or build anywhere and fetch the artefacts at startup instead
uv run python scripts/package_artifacts.py   # → dist/citylyst-artifacts-<version>.tar.gz + its SHA-256
```

Service variables: `OPENAI_API_KEY`, `DEEPSEEK_API_KEY`, `OPENROUTER_API_KEY`, `LLM_*`, `CORS_ORIGINS` (the frontend's URL),
`CORS_ORIGIN_REGEX` (optional pattern for preview URLs such as `^https://citylyst-[a-z0-9-]+-<team>\.vercel\.app$`), and
optionally `CITYLYST_ARTIFACTS_URL` / `CITYLYST_ARTIFACTS_SHA256`. Health check: `GET /health`. The frontend
needs `NEXT_PUBLIC_DATA_MODE=live` and `NEXT_PUBLIC_API_BASE_URL=<API URL>`; a frontend running on localhost
uses the local backend whatever that URL is.

Railway no longer reads `railway.json` (Config as Code ended on 2026-12-01). The service settings it held
(Dockerfile build, health check `/health` with a 120 s timeout, restart on failure up to 5 times) are set on the
Railway service itself.

## Checks

Configs and artefacts follow [`configs/vocabulary.yaml`](configs/vocabulary.yaml).

```bash
uv run citylyst-pipeline validate   # configs, vocabulary references and hand-entered data (exit 1 on errors)
uv run pytest                 # rules, API smoke tests, agent with a fake LLM, number checker, spatial CV, artefacts
uv run ruff check . && uv run ruff format --check app pipeline tests
node scripts/validate_contract.mjs ../frontend   # with the API running: every response vs the frontend Zod schemas
```
