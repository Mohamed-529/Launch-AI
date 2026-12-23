# Citylyst — Frontend

Next.js 15 (App Router) + React 19 + TypeScript 5 + Tailwind CSS v4, with **MapLibre GL** and **deck.gl** for the 2D/3D Uber H3 map, **Zustand** for workspace state, and **Zod v4** for runtime API contract validation.

## Run Locally (Live Real-Data Stack)

Start the FastAPI backend first (see [`backend/README.md`](../backend/README.md)), then run the frontend:

```bash
cd frontend
cp .env.example .env.local   # NEXT_PUBLIC_DATA_MODE=live
npm install
npm run dev                  # http://localhost:3000
```

Other scripts:
- `npm test` — 160 unit tests across 32 suites (map geometry, break-even, 3-scenario financial stress test, business doc revision, field calibration, EN/ID i18n, East Java regions, query & intent parsing, hostname-aware API base)
- `npm run build` / `npm run start` — production build & server
- `npm run lint` / `npx tsc --noEmit` — ESLint & TypeScript verification

No map API keys are required. The basemap is OpenFreeMap *Positron* (open, keyless) and requires network access for tiles and Google Fonts.

## Routes

| Route | What it is |
|---|---|
| `/` | Editorial landing page: live 3D H3 gap preview, Mr. A's walkthrough story, EN/ID toggle, one-click launch |
| `/explore` | 2D/3D spatial advisor workspace — 4 modes (**Find Ideas**, **Find a Spot**, **Check My Spot**, **Service Deserts**), Smart Location Search, Multi-City Switcher, Cross-City Benchmark, Ground-Truth Field Calibration, Multi-Turn Advisor, 3-Scenario Stress Test & Shortlist |
| `/explore?preset=mr-a` | Opens the workspace with Mr. A's Rp50M Surabaya walkthrough pre-executed over live Surabaya open data |
| `/blueprint` | Printable **30-Day Launch Blueprint PDF** with **AI Document Revision Studio** generated from any spot or saved shortlist entry |
| `/methodology` | Scoring formulas, measured 20% holdout & **5-Fold Spatial Block CV** curves, Global Moran's I diagnostics, open-data coverage & licenses, Responsible AI |
| `/playground` | Internal design-system primitive showcase |

## Backend Connection & Deployment

Every API response is validated at runtime against Zod v4 schemas in `src/lib/api/schemas.ts`. The page's own URL automatically selects the backend (`src/lib/api/base.ts`):

| Page served from | Backend used |
|---|---|
| `localhost`, `127.0.0.1`, `[::1]`, `*.localhost` | Local: `NEXT_PUBLIC_LOCAL_API_BASE_URL`, else `NEXT_PUBLIC_API_BASE_URL` if local, else `http://localhost:8000` |
| Hosted deployment (Vercel production & previews) | Hosted FastAPI backend at `NEXT_PUBLIC_API_BASE_URL` |

In Vercel (Production & Preview), configure `NEXT_PUBLIC_DATA_MODE=live` and `NEXT_PUBLIC_API_BASE_URL=<hosted Railway API URL>`.

## Backend Contract

All backend access flows through `src/lib/api/client.ts` using shared types in `src/types/citylyst.ts`:

| Capability | Live FastAPI Endpoint |
|---|---|
| Health & active cities | `GET /health`, `GET /cities` |
| City profile & readiness | `GET /cities/{id}` |
| 16 live MSME categories | `GET /business-types` |
| Demand anchors & local search | `GET /cities/{id}/anchors`, `GET /cities/{id}/search?q=` |
| H3 res-9 gap layer & competitors | `GET /cities/{id}/cells?business=`, `GET /cities/{id}/competitors?business=` |
| Spot dossier & side-by-side compare | `POST /cities/{id}/dossier`, `POST /cities/{id}/compare` |
| Cross-city benchmark | `POST /compare-cities` |
| Field survey context & recalibration | `POST /cities/{id}/field-context`, `POST /cities/{id}/calibrate` |
| Deterministic business plan & AI document revision | `POST /cities/{id}/business-plan`, `POST /agent/revise-document` |
| Measured methodology & Spatial CV | `GET /cities/{id}/methodology` |
| Free-text intent parser | `POST /agent/parse-intent` |
| Initial agent & multi-turn advisor *(SSE)* | `POST /agent/run`, `POST /agent/discuss` |

## Directory Layout

```text
src/
├── app/                          Routes (/, /explore, /blueprint, /methodology, /playground) & design tokens
├── components/
│   ├── blueprint/                Design primitives: BlueprintFrame, MonoLabel, badges, SourceTag, Button, Chip
│   ├── layout/                   TopNav, CitySwitcher, LocaleToggle (EN/ID), SFX & 2D/3D toggles, AttributionBar
│   ├── map/                      BlueprintMap, CityMapCanvas, deck.gl H3/Arc/Scatterplot layers, HUD, HexCallout
│   ├── agent/                    QueryComposer (4 modes + intent entry), PlaceSearchBox, ProfileIntake, AgentTimeline, DiscussionThread, PlanCard, FollowUpBar
│   ├── results/                  RecommendationList, OpportunityBreakdown, InspectorDrawer, FieldCalibrationPanel, PermitCard, BreakEvenCalc, CompareModal, CityBenchmarkModal, ShortlistModal, ShareSpotButton, BlueprintDocument, DocumentRevisionPanel
│   ├── charts/                   DualScoreMeters, PeerComparisonChart, HoldoutLiftChart
│   └── landing/ methodology/ workspace/ playground/
├── stores/useWorkspaceStore.ts   Mode, map, selection, agent stream, discussion, calibration, shortlist & locale state
├── lib/
│   ├── api/                      Live REST/SSE client, hostname-aware API base & Zod v4 schemas
│   ├── sound/sfx.ts              Opt-in Web Audio API micro-sounds (off by default)
│   └── i18n.ts, i18nData.ts, intent.ts, mapFocus.ts, businessDoc.ts, breakEven.ts, financialStress.ts, calibration.ts, shareSpot.ts, regions.ts, query.ts
└── types/citylyst.ts             Shared frontend ↔ backend TypeScript contract
```

## Design Notes

- Warm *Urban Blueprint* tokens meet **WCAG AA** contrast (muted ink `#6B655C`, accent `#B8370E`, ink-on-orange primary actions).
- Every numerical metric renders directly from structured, Zod-validated backend JSON — never parsed from free-form LLM prose.
- Full bilingual **English & Bahasa Indonesia** support across UI, dynamic cards, charts, WhatsApp shares, and printable blueprints.
- `prefers-reduced-motion` disables map camera flights, hero orbit rotation, and UI transitions.
