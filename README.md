<div align="center">

# LaunchGrid

### *Find the business your city is missing.*

**An auditable spatial AI commercial site-selection & business viability platform for Indian metros — turning open geospatial data, spatial statistics, and grounded tool-calling agents into stress-tested launch plans across Chennai, Bengaluru, Hyderabad, and Delhi.**

[![Spatial Unit](https://img.shields.io/badge/Uber_H3_Res--9-175m_Hexagons-2563EB?style=for-the-badge)](#project-structure)
[![Indian Metros](https://img.shields.io/badge/Metros-Chennai_%7C_Bengaluru_%7C_Hyderabad_%7C_Delhi-E85A2A?style=for-the-badge)](#covered-indian-metros)
[![Currency](https://img.shields.io/badge/Currency-INR_%E2%82%B9_(Lakhs_%2F_Crores)-111827?style=for-the-badge)](#16-scored-indian-msme-categories-nic-2008)
[![Open Data](https://img.shields.io/badge/Data-100%25_Open_Licensed-4B5563?style=for-the-badge)](#open-data-sources--licenses)
[![License: MIT](https://img.shields.io/badge/License-MIT-6B7280?style=for-the-badge)](LICENSE)

</div>

---

## Overview

**LaunchGrid** helps Indian MSME founders, franchisors, and local operators decide *what* to open and *where* to open it before signing a commercial lease. Every demand score, 12-peer locality comparison, Indian compliance rule (**NIC 2008**, **Udyam Registration**, **FSSAI**, **State Drug Licence Form 20/21**, **CMDA / BDA / HMDA / DDA** zoning), field-survey recalculation, and INR (`₹`) break-even stress test is computed deterministically by auditable geospatial and financial tools.

## Project Structure

```text
.
├── frontend/               # Next.js 15 + React 19 + MapLibre GL + deck.gl workspace (port 3000)
│   ├── src/app/            # Landing, Explore map workbench, Methodology, Blueprint, Playground
│   ├── src/components/     # Interactive H3 hex map, agent timeline, break-even & blueprint tools
│   ├── src/lib/            # Indian metro fixtures, INR Lakhs/Crores formatting, calibration & tests
│   └── src/types/          # LaunchGrid TypeScript & Zod schemas
├── backend/                # FastAPI runtime, spatial data pipeline, and grounded AI agent (port 8000)
│   ├── app/                # Deterministic scoring engine, business plan math, SSE agent & advisor
│   ├── configs/            # Chennai, Bengaluru, Hyderabad, Delhi configs, NIC 2008 MSME catalog
│   ├── pipeline/           # Overture, OSM, HRSL, H3 res-9 grid, spatial CV & artifact export
│   └── tests/              # Unit & API tests
├── package.json            # Root workspace scripts (dev, build, start, lint, test)
├── .env.example            # Environment variable template (API URLs & LLM providers)
└── LICENSE                 # MIT License
```

## Covered Indian Metros

| Metro | State / UT | Census Code | Zoning Authority | Minimum Wage Baseline (INR/mo) |
|---|---|---:|---|---:|
| **Chennai** | Tamil Nadu | `33603` | CMDA (`cmdachennai.gov.in`) | ₹18,500 |
| **Bengaluru** | Karnataka | `29572` | BDA (`bdabangalore.org`) | ₹20,400 |
| **Hyderabad** | Telangana | `36536` | HMDA (`hmda.gov.in`) | ₹18,200 |
| **Delhi** | NCT of Delhi | `07090` | DDA (`dda.gov.in`) | ₹21,917 |

## Four Decision Modes

1. **Find Ideas (`recommend`)**: *"₹10L in Chennai — what should I open?"* — Scores affordable MSME categories across eligible high-demand hexagons using the 7-factor Opportunity Index and flags oversaturated zones separately.
2. **Find a Spot (`find_location`)**: *"Where should I open a pharmacy or café?"* — Renders the 2D/3D H3 demand and supply-gap layer across a chosen Indian metro.
3. **Check My Spot (`inspect_point`)**: *"I already have a shopfront in Adyar — what fits?"* — Resolves any clicked point or searched locality to its H3 res-9 hexagon and evaluates all 16 MSME categories (with ₹0 rent when you own the premises).
4. **Service Deserts (`service_desert`)**: Isolates dense residential catchments with zero mapped pharmacies, laundries, workshops, or clinics.

## 16 Scored Indian MSME Categories (NIC 2008)

| Category | Pattern | Catchment | Startup Capital (INR) | NIC 2008 | Core Compliance |
|---|---|---:|---|---|---|
| **Laundry & Dry Cleaning** | Dispersed | 500 m | ₹4L – ₹12L | `96010` | Udyam + Trade Licence + SPCB |
| **Pharmacy & Medical Store** | Dispersed | 800 m | ₹12L – ₹35L | `47721` | State Drug Licence (Form 20/21) + PCI Pharmacist |
| **Café & Coffee Shop** | Clustered | 800 m | ₹8L – ₹25L | `56302` | FSSAI Licence + Eating House Trade Licence |
| **Quick-Service Eatery / Tiffin** | Clustered | 500 m | ₹3L – ₹10L | `56101` | FSSAI Licence + Municipal Health Trade Licence |
| **Bakery & Patisserie** | Dispersed | 800 m | ₹5L – ₹15L | `10712` | FSSAI State Licence + Labelling |
| **Kirana & Grocery Store** | Dispersed | 500 m | ₹4L – ₹14L | `47110` | FSSAI Basic + Udyam + Trade Licence |
| **Barbershop & Grooming** | Dispersed | 500 m | ₹3L – ₹9L | `96020` | Municipal Trade Licence |
| **Print, Xerox & Copy Centre** | Dispersed | 500 m | ₹5L – ₹14L | `82191` | Udyam + Shops & Establishments |
| **Two-Wheeler Workshop** | Dispersed | 800 m | ₹5L – ₹15L | `45403` | Trade Licence + SPCB Used-Oil Norms |
| **Beauty Parlour & Salon** | Dispersed | 800 m | ₹5L – ₹18L | `96020` | Municipal Health & Trade Licence |
| **Mobile Store & Repair Hub** | Clustered | 800 m | ₹4L – ₹14L | `47413` | Udyam + GST Registration |
| **Building Materials & Hardware** | Dispersed | 1,500 m | ₹15L – ₹50L | `47522` | GST + Trade Licence |
| **Digital Printing & Signage** | Clustered | 1,500 m | ₹10L – ₹30L | `18112` | Udyam + GST Registration |
| **Car & Bike Wash Studio** | Dispersed | 800 m | ₹4L – ₹12L | `45200` | Trade Licence + Water Recycling Norms |
| **Coaching & Tuition Centre** | Dispersed | 1,000 m | ₹3L – ₹12L | `85491` | State Coaching Centre Guidelines + Udyam |
| **Pet Shop & Grooming Studio** | Dispersed | 1,500 m | ₹6L – ₹20L | `47738` | AWBI / Municipal Trade Licence |

## Getting Started

### Frontend (`frontend/` — port 3000)

```bash
# From the repository root:
npm install
npm run dev

# Or directly inside frontend/:
cd frontend
npm install
npm run dev
```

Useful frontend commands:

```bash
npm run test     # Run 142 unit tests (INR formatting, calibration, intent, map math)
npm run lint     # ESLint checks
npm run build    # Production Next.js build
```

### Backend (`backend/` — port 8000)

```bash
cd backend
uv sync
uv run uvicorn app.main:app --reload --reload-dir app
```

To enable live AI-written narratives, advisor chat, and optional LLM POI verification with Google Gemini, set `GEMINI_API_KEY` in `backend/.env` (defaults automatically to `gemini-helium`; override with `LLM_PRIMARY_MODEL` if desired). Without any API key, all scoring, compliance checks, and break-even math still run end to end using deterministic templates.

Build regional geospatial artifacts (optional — the frontend includes built-in Indian metro demo data out of the box):

```bash
cd backend
uv run launchgrid-pipeline validate
uv run launchgrid-pipeline run --region chennai --steps all
uv run launchgrid-pipeline run --region bengaluru --steps all
uv run launchgrid-pipeline run --region hyderabad --steps all
uv run launchgrid-pipeline run --region delhi --steps all
```

Run backend tests:

```bash
cd backend
uv run pytest
```

## Open Data Sources & Licenses

- **Overture Maps Places & Buildings** (CDLA Permissive 2.0 / ODbL 1.0)
- **OpenStreetMap — Geofabrik India** (ODbL 1.0)
- **Meta HRSL 30 m & Relative Wealth Index** (CC BY 4.0 / CC BY-NC 4.0)
- **Census of India & DataMeet Municipal Boundaries** (Public Statistics / CC BY 4.0)
- **NIC 2008 (MoSPI), Udyam Registration, FSSAI FoSCoS, CMDA / BDA / HMDA / DDA** (Public Regulation)

## License

Licensed under the **MIT License** — see [`LICENSE`](LICENSE).
