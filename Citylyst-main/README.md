<div align="center">

# Citylyst

### *Find the business your city is missing.*

**An auditable spatial AI advisor that turns open geospatial data, spatial statistics, and grounded tool-calling LLMs into actionable, stress-tested launch plans for Indonesian micro-business owners.**

Built by **Bagus Ardin Prayoga** · **Telkom University Surabaya**

[![Live App](https://img.shields.io/badge/Live_Demo-citylyst.vercel.app-E84E1B?style=for-the-badge&logo=vercel&logoColor=white)](https://citylyst.vercel.app)
[![Watch Demo Video](https://img.shields.io/badge/Demo_Video-Watch_on_YouTube-FF0000?style=for-the-badge&logo=youtube&logoColor=white)](https://youtu.be/1DfA-gJOarI)
[![SLAY HACKS 2026](https://img.shields.io/badge/SLAY_HACKS_2026-Global_AI_Hackathon-111827?style=for-the-badge)](https://slayy-hacks.devpost.com/)
[![Spatial Unit](https://img.shields.io/badge/Uber_H3_Res--9-13%2C521_Hexagons-2563EB?style=for-the-badge)](#spatial-statistics--measured-validation)
[![Bilingual](https://img.shields.io/badge/Bilingual-EN_%7C_ID-0F766E?style=for-the-badge)](#end-to-end-product-capabilities)
[![Tests](https://img.shields.io/badge/Automated_Tests-560_Passed_%28367_BE_%2B_193_FE%29-15803D?style=for-the-badge)](#testing--contract-verification)
[![Open Data](https://img.shields.io/badge/Data-100%25_Open_Licensed-4B5563?style=for-the-badge)](#open-data-sources--licenses)
[![License: MIT](https://img.shields.io/badge/License-MIT-6B7280?style=for-the-badge)](LICENSE)

[Live Demo & Video](#live-demo--walkthrough-video) • [Why It Matters](#why-citylyst) • [How It Works](#system-architecture) • [4 Modes & Features](#four-decision-modes-on-one-engine) • [Measured Validation](#spatial-statistics--measured-validation) • [Responsible AI](#ai-agent-architecture--responsible-ai) • [Quick Start](#getting-started)

</div>

---

> ### AI turns complex city data into clear answers. Every figure is verified before you see it.
>
> Every score, 12-peer neighborhood comparison, licensing rule, field-survey recalculation, and break-even stress test in Citylyst is computed deterministically by auditable geospatial and financial tools. The LLM plans follow-up investigations and writes cited bilingual advice — and a deterministic **numeric & language verifier** checks every figure against raw tool outputs before it ever reaches the user.

---

## Live Demo & Walkthrough Video

<div align="center">

[![Watch the Citylyst demo video on YouTube (3:08)](assets/devpost/citylyst-youtube-thumbnail-16x9.png)](https://youtu.be/1DfA-gJOarI)

**[▶ Watch the Full Demo Video on YouTube](https://youtu.be/1DfA-gJOarI)** · **[🌐 Try the Live Web App (`citylyst.vercel.app`)](https://citylyst.vercel.app)** · **[🩺 Live API Health](https://api-production-c82346af.up.railway.app/health)**

</div>

---

## Executive Snapshot *(Measured from Built Live Artifacts — Dec 2026)*

| Dimension | Current Implemented State |
|---|---|
| **Live Regions** | **3 East Java regions built & live-served:** **Kota Surabaya** (`ready`), **Kota Malang** (`ready`), and **Kabupaten Lumajang** (`limited_data` — auto-flagged by the readiness gate), inside a regional switcher scaffolding all **38 regencies/cities of East Java**. |
| **Geospatial Scale** | **13,521** built H3 res-9 hexagons (~175 m each) · **4.96M** BPS-calibrated residents · **416** *kelurahan/desa* · **35,456** deduplicated open-data POIs · **10,994** demand anchors · **216,336** precomputed cell × business scores. |
| **MSME Scope** | **16 live-scored Indonesian MSME categories** (expanded from 9), backed by a normalized controlled-vocabulary catalog of **310 business types** (`GET /catalog/business-types`) with KBLI 2025 codes checked on OSS and draft OSS-RBA risk levels. |
| **Measured Model Lift** | Strict **5-Fold Spatial Block CV** (whole ~36 km² blocks hidden), Recall@25% vs population density alone: **Surabaya 60.3%** (**1.12×**) · **Malang 59.7%** (**1.11×**) · Lumajang 90.0% (1.02×, flagged `limited_data`). Counting nearby businesses alone scores 60.2% / 61.3% / 88.5%, and we publish that baseline too. |
| **Auditable AI Agent** | **Claude Sonnet 5.6** leads the advisor chat and **GPT-6 Luna** writes the summaries, with **DeepSeek** as backup, circuit breakers and a bilingual template fallback, **Free-Text Intent Engine** (`POST /agent/parse-intent`), **16 deterministic tools** (**14 live tools** in `POST /agent/discuss`, including `business_plan`, `budget_scenarios`, and `top_spots`), inline `[S#]` step citations, every figure matched against tool output (text with an unmatched figure or an income promise is replaced), and home-pin privacy redaction. |
| **Decision-to-Launch UX** | **4 workspace modes** + **free-text natural-language intent entry**, **7-Factor Opportunity Index** with transparent breakdown, 2D/3D WebGL MapLibre + deck.gl H3 map, **Side-by-Side Advisor with interactive Plan Cards**, **Ground-Truth Field Calibration Studio**, **3-Scenario Financial Stress Test & CapEx Runway**, **Cross-City Benchmark**, **Zero-Login WhatsApp Share**, **Printable 30-Day Launch Blueprint PDF with AI Document Revision Studio** (`POST /agent/revise-document`), and **full EN/ID localization**. |
| **Verification & Deploy** | **367** backend `pytest` cases + **193** frontend unit tests across 36 suites (**560 passing**) + live **Zod v4** contract validator (`validate_contract.mjs`); runtime-slim multi-stage **Docker/Railway** backend (~14 MB precomputed API artifacts) + **Vercel**-ready Next.js 15 frontend. |

---

## Why Citylyst?

### The Problem
Aspiring micro-business owners with modest capital (**Rp15M–Rp150M / ~USD 930–9,300** — e.g., laid-off workers, retirees, or shophouse owners) rarely have access to spatial market intelligence. Decisions are usually driven by gut feel or social-media trends:
- One street fills up with its 40th coffee shop while a dense residential neighborhood two kilometers away has zero laundries or pharmacies.
- Enterprise site-selection platforms (SiteZeus, Placer.ai) cost thousands of dollars, assume the user already knows what chain concept to roll out, and ignore Indonesian MSME realities (**KBLI 2025** codes, **OSS-RBA** risk-based licensing, **RDTR / GISTARU** zoning, and informal street-level competition).
- Generic AI chatbots happily hallucinate market sizes, revenue forecasts, and competitor counts with zero spatial grounding.

### What Makes Citylyst Different
| Pillar | How Citylyst Solves It |
|---|---|
| **Two Scores, Always Shown Apart** | The **demand score** (`93` = beats 93% of the city's areas) says whether an area has the traits where a business survives; the **rival count next to that of similar areas** (`Existing` vs `Expected`, said as *roomier / similar / more crowded*) says whether local supply is still short. The ranking index publishes the weight of each (30% room, 20% demand, 50% five other factors). Empty streets with no buyers are never pitched as opportunities, and saturated districts are explicitly listed in a separate **Avoid** panel. |
| **Risk-Aware Peer Quantiles** | Rather than hiding uncertainty behind a single mean, every recommendation surfaces the empirical distribution across **12 non-adjacent comparable neighborhoods** (`q25`, `median`, `q75`, and *“N of 12 peers have more”*). User risk tolerance shifts the ranking basis (`Low` → `q25` + drops low-confidence cells, `Medium` → `median`, `High` → `mean`). |
| **Closes the Open-Data Blind Spot** | Public maps inevitably miss informal home-based shops. Instead of pretending open data is complete, Citylyst exposes **Data Confidence**, audits completeness via **Chapman capture–recapture**, and provides a **Ground-Truth Field Calibration Studio** (*walk the block → log unmapped rivals, real rent, and GISTARU zoning → instant recalculated `GO` / `CAUTION` / `RECONSIDER` verdict*). |
| **Reverse Break-Even, Not Fake Revenue Forecasts** | Citylyst refuses to invent revenue projections. It computes **required customers/day** (factoring in staff wages at the city's 2026 minimum wage, the owner's desired monthly income, payback horizon, and zero rent on own premises), then stress-tests **+25% rent shock** (running costs instead for people without rent), **3-month 50% slow ramp-up**, and **CapEx runway** with every editable input explicitly tagged `ASSUMPTION` or `YOU`. |
| **Scientific Honesty Built into Production** | A deterministic **Readiness Gate** evaluates every built region on holdout lift, category coverage, and confidence share. When a rural regency (`Kabupaten Lumajang`) has sparse POIs, Citylyst automatically marks it `limited_data`, displays a prominent banner, and instructs the agent to frame results as field-check leads rather than recommendations. |

---

## System Architecture

```mermaid
flowchart LR
    subgraph ETL["1. Offline Open-Data Spatial ML Pipeline (Python · DuckDB · GeoPandas · scikit-learn)"]
        direction TB
        RAW["Open Data: Overture Places & Buildings · OSM Java · Meta HRSL 30m · OCHA/BPS"]
        CLEAN["H3 Res-9 Grid & Deduplication + Cached LLM Disambiguation (3,784 POIs ≈ USD 0.054)"]
        MODEL["Deterministic Scoring: Ridge Poisson GLM + Business Density · 12-Peer Comparison · Empirical Quartiles (q25/med/q75)"]
        VAL["Strict Validation: 20% Holdout + 5-Fold H3 Res-6 Spatial Block CV + Moran's I (999 perm.)"]
        RAW --> CLEAN --> MODEL --> VAL
    end

    subgraph API["2. FastAPI Runtime & Auditable AI Agent (~14 MB Read-Only Parquet/JSON Artifacts)"]
        direction TB
        ENGINE["Deterministic Engine: 21 REST/SSE Endpoints · 16 Pure Tools · 7-Factor Index · Plan Engine"]
        LLM["Multi-Provider LLM Chain: Claude Sonnet 5.6 (Chat) · GPT-6 Luna (Summaries) · DeepSeek (Backup) + Circuit Breaker"]
        GUARD["Responsible AI Gate: Home-Pin Redaction · Data Sandboxing · Numeric & EN/ID Verifier"]
        ENGINE --> LLM --> GUARD
    end

    subgraph UI["3. Next.js 15 Spatial Workspace (React 19 · MapLibre GL · deck.gl · Tailwind v4 · Zod v4)"]
        direction TB
        MAP["2D/3D WebGL H3 Map · Camera Choreography · Peer Arcs · Smart Search · 3-City Switcher"]
        STUDIO["Free-Text Intent Entry · Live SSE Tool Timeline · Side-by-Side Advisor & Plan Cards · Stress Test"]
        EXPORT["Shortlist Matrix · Cross-City Benchmark · WhatsApp Share · Launch Blueprint PDF + AI Revision Studio"]
        MAP --- STUDIO --- EXPORT
    end

    VAL -- "Parquet/JSON Artifacts" --> ENGINE
    GUARD -- "Zod-Validated REST + SSE" --> UI
```

---

## Four Decision Modes on One Engine

| Mode | User Question | What the Engine Computes |
|---|---|---|
| **M1 · Find Ideas** (`recommend`) | *"Rp50M in Surabaya — what should I open?"* | Scores all affordable MSME categories across eligible high-feasibility hexagons; ranks cross-category candidates using the **7-factor Opportunity Index** (smoothed headroom, demand, payback realism, capital fit, data confidence, permit ease, purchasing power) with every factor published openly; automatically checks user's own premises if pinned; outputs **Top 5 opportunities** + a separate **Avoid / Oversaturated** list (with same-neighborhood spatial disambiguation). |
| **M2 · Find a Spot** (`find_location`) | *"Where should I open a laundry or pharmacy?"* | Renders the full 2D/3D H3 Feasibility & Gap layer for one of **16 MSME categories** and ranks the strongest candidate cells city-wide (respecting risk-tolerance quantile basis). |
| **M3 · Check My Spot** (`inspect_point`) | *"I already have a shophouse here — what fits?"* | Resolves any clicked map point or Smart Search target to its exact H3 res-9 hexagon and ranks all 16 MSME categories for that block (with **Rp0 rent** in every figure when the person owns the premises). |
| **M4 · Service Deserts** (`service_desert`) | *"Where do residents have zero mapped providers?"* | Counteracts commercial-hub bias by isolating populated residential catchments with **`existing_count == 0`** mapped providers across essential dispersed services, reporting underserved resident counts and exact distance to the nearest mapped rival. |

---

## End-to-End Product Capabilities

### 1. Interactive 2D/3D Spatial Workspace (`/explore`)
- **MapLibre GL + deck.gl WebGL Layers:** 2D flat vs. 3D extruded H3 hexagons (**height = Feasibility**, **color = Opportunity Gap**), existing competitor pins, demand anchor overlays (campuses, hospitals, markets, malls, transit stations, offices), catchment radius rings, and 3D `ArcLayer` links to the 12 comparable peer areas — rendered over keyless OpenFreeMap *Positron* tiles.
- **Smart Location Search (`GET /cities/{id}/search`):** Instant local search across neighborhoods (*kelurahan/kecamatan*), campuses, markets, malls, and transit stations to inspect or pin any area immediately.
- **Multi-City Switcher & Cross-City Benchmark (`POST /compare-cities`):** Switch seamlessly between **Kota Surabaya**, **Kota Malang**, and **Kabupaten Lumajang** (with 35 additional East Java regencies/cities cataloged with BPS codes), or open the **City Benchmark Modal** to compare open opportunities and service deserts across all built regions under the exact same budget, profile, and risk tolerance.

### 2. Free-Text Intent Engine, Live Agent Timeline & Grounded Multi-Turn Advisor (`POST /agent/parse-intent`, `POST /agent/run`, `POST /agent/discuss`)
- **Plain-Language Intent Entry:** Users can describe their goal in one Indonesian or English sentence (*"Modal 50 juta di Rungkut Surabaya, punya tempat sendiri, pengen laundry atau kedai kopi"*). `POST /agent/parse-intent` deterministically parses budget, city, neighborhood, business preferences, and profile traits directly into the workspace controls.
- **Full Transparency:** Streams every tool step live (`running` → `done`), choreographs the map camera (`fly_to`, `highlight_cells`, `show_peers`), and lets judges or users expand the **Raw Tool Output JSON** for any step.
- **Side-by-Side Advisor & Interactive Plan Cards:** After an initial run, users can debate results in natural English or Bahasa Indonesia (*"Why wasn't Rungkut recommended?"*, *"Compare Rp30M vs Rp80M budgets"*, *"Give me a full business plan for this spot"*, *"What if rent is Rp3M and I found 2 unmapped rivals?"*). The advisor invokes **14 live deterministic tools** (`inspect_area_by_name`, `alternatives_at_cell`, `simulate_what_if`, `compare_cities`, `business_plan`, `budget_scenarios`, `top_spots`, `compare`, `get_demand`, `get_anchors`, `check_permit`, etc.), renders structured **Plan Cards** inline, cites every factual claim with `[S#]`, and runs every reply through the same numeric & language verifier.

### 3. Ground-Truth Field Calibration Studio (`POST /cities/{id}/field-context`, `POST /cities/{id}/calibrate`)
- **Walk the Street → Recalculate:** Displays the exact list of mapped competitors within the catchment and a tailored on-site survey checklist. Users check off closed shops, increment extra unmapped street rivals, input actual quoted monthly rent, and record their **GISTARU** RDTR zoning status (`unchecked` / `allowed` / `restricted`).
- **Instant Verdict Recalculation:** Deterministically recomputes adjusted supply gap, active rival count, daily customers needed, and a **`GO AHEAD` / `PROCEED WITH CARE` / `RECONSIDER`** verdict — optionally narrated by the verified AI advisor.

### 4. Reverse Break-Even, 3-Scenario Stress Test & CapEx Runway
- **Livelihood-Aware Break-Even Math:**
  ```text
  Monthly Target = (Initial Capital / Payback Months) + Monthly Rent + Staff Wages + Other Costs + Owner Monthly Income
  Required Customers / Day = Monthly Target / (Average Ticket × Gross Margin × 30)
  ```
  Displays required customers/day alongside **% of catchment residents** (safely omitting resident share on 0-resident industrial/port cells to prevent misleading percentages).
- **3-Scenario Financial Stress Test:** Compares **Base Assumptions**, **+25% Monthly Rent Shock**, and **Slow 3-Month Ramp-Up** (50% operating volume for months 1–3, amortizing the cash shortfall across remaining payback months).
- **Category-Aware CapEx Allocation & Runway:** Splits capital across **lease deposit**, **equipment & fit-out**, **initial stock**, and **working-capital cash buffer** (advised: 3 months of fixed costs), classifying liquidity as `healthy`, `tight`, or `underfunded` — with every editable slider tagged `ASSUMPTION` or `YOU`.

### 5. Decision Matrix, Zero-Login Sharing & Printable Launch Blueprint with AI Revision Studio (`/blueprint`)
- **Shortlist & Side-by-Side Compare:** Save favorite candidates across runs into a persistent **Shortlist Decision Matrix** and run head-to-head comparisons (`CompareModal`, `POST /cities/{id}/compare`).
- **Zero-Login Share & WhatsApp Export:** Encodes the exact spot, custom break-even sliders, CapEx split, and field-calibration findings into a compact self-contained URL and formatted **WhatsApp** summary for co-founders or family review — no account or database required.
- **Printable 30-Day Launch Blueprint PDF + AI Document Revision Studio (`/blueprint`, `POST /cities/{id}/business-plan`, `POST /agent/revise-document`):** Generates a print-optimized A4 operational plan backed by the exact same deterministic financial engine as the chat (`business_plan`) — covering verified spatial metrics, 7-factor Opportunity Index breakdown, 12-peer spread, OSS-RBA KBLI permit checklist, 3-scenario stress test, CapEx allocation, field-survey verdict, and a 30-day launch roadmap. Users can revise assumptions, toggle sections, or refine strategy copy in plain EN/ID while every figure is deterministically recomputed and verified.

### 6. Full Bilingual Localization (`EN | ID`) & Accessible Blueprint UX
- Instant **English / Bahasa Indonesia** toggle across landing, 3D workspace, map HUD, dynamic score cards, field calibration checklist, methodology charts, WhatsApp share, printable blueprint, and backend LLM + template narration.
- Warm *Urban Blueprint* light theme engineered for **WCAG AA** contrast, `prefers-reduced-motion` compliance, desktop 3-pane / mobile bottom-sheet responsiveness, and opt-in Web Audio micro-sounds (off by default).

---

## Scenario Walkthrough: Meet Mr. A *(100% Real City Data)*

> **Data integrity note:** Every H3 hexagon, resident estimate, deduplicated business POI, demand anchor, comparable neighborhood, holdout curve, Spatial Block CV score, and Moran's I metric in Citylyst is computed strictly from **real, open-licensed geospatial datasets** across Surabaya, Malang, and Lumajang. Only the opening walkthrough persona (**Mr. A**) is fictional (a 35-year-old laid-off worker with Rp50M in severance); real brands appear solely as mapped existing competitors on the map.

1. **Ask in plain language (`/explore?preset=mr-a`):** Mr. A starts with *"Rp50M in Surabaya — what should I open?"*
2. **Watch auditable spatial tools execute live:** The agent queries **Kota Surabaya's** 3,109 H3 hexagons, 23,249 deduplicated POIs, and 7,094 demand anchors across all 16 MSME categories, compares each candidate against 12 real peer areas (at most two per *kelurahan*, none from its own), checks Indonesian **KBLI / OSS-RBA** permit tiers, and flags oversaturated zones separately.
3. **Stress-test, calibrate on the street, and print a launch plan:** Mr. A challenges the advisor in natural language (*"What if rent is Rp3M and I spot 2 unmapped rivals?"*), enters street-level findings in the **Field Calibration Studio**, checks **3-Scenario Financial Stress Tests & CapEx Runway**, and prints a **30-Day Launch Blueprint PDF**.

---

## Spatial Statistics & Measured Validation

### 1. Mathematical Formulation
For every built H3 res-9 cell $h$ (~175 m spacing, ~0.105 km²) and MSME category $b$ with catchment radius $R_b \in \{500\text{ m}, 800\text{ m}, 1000\text{ m}, 1500\text{ m}\}$:

```text
Expected(h, b)    = mean Existing(p, b) across the 12 most demand-similar peer cells p
                    (non-adjacent, at most 2 per kelurahan, none from h's own kelurahan)
Feasibility(h, b) = rank within the city (93 = beats 93% of areas) of: half Ridge Poisson GLM of demand traits, half density of other mapped businesses
Gap(h, b)         = Expected(h, b) − Existing(h, b)
```

- **Why Feasibility and Expected use different models:** A ridge-penalized Poisson GLM (`alpha = 0.02`) trained on log-population, demographic age/sex shares, building footprints, road classes, industrial share, 10 demand-anchor types, and substitute classes is one half of *Feasibility*. The other half is the density of every other business type nearby: the GLM alone lost to population density in Malang (0.94×) when whole blocks were hidden, and the blend does not. Business density alone scores about as well, but it also rewards streets that are simply better mapped, so it is only half. However, linear log-link GLMs over-extrapolate in ultra-dense downtown blocks. Computing *Expected* and *Gap* from the **12 most demand-similar non-adjacent peers** keeps supply expectations bounded by real observed neighborhoods and makes every claim visually inspectable on the map.
- **Empirical Peer Spread & Risk-Aware Ranking:** Each candidate records the empirical quartiles (`q25`, `median`, `q75`) and `peers_with_more_supply` across its 12 peers:

| User Risk Tolerance | Ranking Basis | Confidence Filter | Effect |
|---|---|---|---|
| **Low (`low`)** | `q25 − Existing` *(conservative lower-quartile gap)* | Drops low-confidence cells | Only recommends spots where ≥75% of comparable peers support more supply |
| **Medium (`medium`)** | `median − Existing` *(median gap)* | All eligible cells | Prevents a single hyper-dense peer cell from inflating the mean gap |
| **High / Unset** | `mean − Existing` *(standard gap)* | All eligible cells | Ranks by expected average gap among top-quartile Feasibility cells |

- **Competition Patterns:** **Dispersed** categories (*laundry, pharmacy, bakery, grocery, barbershop, etc.*) apply Gap directly; **Clustered** categories (*coffee shop, eatery, phone counter, digital printing*) require existing cluster validation and downgrade zero-competitor cells to low confidence.

### 2. Multi-Region Coverage & Measured Validation *(16 MSME Types, Artifact `2026-12-22`)*

Rather than relying solely on random holdouts (which leak spatial autocorrelation when neighboring cells stay in training), Citylyst implements **5-Fold Spatial Block Cross-Validation** on coarse **H3 res-6 blocks (~36 km²)** with **catchment-ring exclusion buffers** around every test block, alongside **Global Moran's I** (999 Monte Carlo permutations) on raw counts and GLM residuals:

| Region | Status (Readiness Gate) | Built H3 Cells | Calibrated Pop. | Mapped POIs | Demand Anchors | 20% Random Holdout Recall@25% *(Model / Pop / Lift)* | 5-Fold Spatial Block CV Recall@25% *(Blocks · Model / Pop / Lift)* |
|---|---|---:|---:|---:|---:|---|---|
| **Kota Surabaya** | `ready` *(16/16 types)* | 3,109 | 2,930,000 | 23,249 | 7,094 | 60.6% / 53.6% (1.13×) | 20 blocks · **60.3%** / 53.8% (**1.12×**) |
| **Kota Malang** | `ready` *(12/16 types)* | 1,091 | 879,870 | 10,766 | 2,753 | 62.0% / 52.8% (1.17×) | 10 blocks · **59.7%** / 53.6% (**1.11×**) |
| **Kabupaten Lumajang** | `limited_data` *(2/16 types)* | 9,321 | 1,150,000 | 1,441 | 1,147 | 85.8% / 87.8% (0.98×) | 69 blocks · **90.0%** / 88.5% (**1.02×**) |
| **Total (3 Built Regions)** | *38 East Java regions cataloged* | **13,521** | **4,959,870** | **35,456** | **10,994** | **216,336 precomputed cell × business scores** | Full curves & Moran's I live on `/methodology` |

*\*Scientific honesty notes:*
- **Surabaya generalizes across unseen districts:** Even when hiding whole ~36 km² blocks with catchment buffers, Surabaya retains a **1.12× lift over population density** (and **2.41× over random**). On the GLM half, Global Moran's I drops from `+0.449 → +0.007` (`p = 0.24`) on eateries and `+0.068 → -0.006` (`p = 0.69`) on laundries, confirming that model features capture their spatial structure — while transparently showing residual clustering on coffee shops (`+0.121`) and digital printing (`+0.115`) where road-network travel-time & night-lights features are slated next.
- **Malang needed a better model, not a better number:** our first model beat population 1.16× on a random holdout but lost (0.94×) once whole blocks were hidden. We changed the model; it now holds **1.11×** under the strict test. The Readiness Gate uses the strict test, never the random one.
- **Lumajang proves the Readiness Gate works:** Because 99% of rural scores are low-confidence and only 2/16 types meet POI volume thresholds, the system refuses to overclaim and switches into `limited_data` caution mode automatically.
- **Business density is a hard baseline:** simply counting other mapped businesses finds hidden shops about as well as our score. We say so on `/methodology`; the value we add is *which* business is missing where, compared with 12 similar areas, and that Gap is not validated yet.
- **Data confidence is per business type:** it is `high` only when at least 50% of that trade is estimated to be mapped (capture–recapture; for pharmacies in Malang, the official register of the city health office). That holds for about 3% of scores in Surabaya and none in Malang.

### 3. LLM Disambiguation of Noisy Open-Data Labels (`classify_llm`)
Phase 0 manual audits revealed severe category noise in upstream Meta/Overture tags (e.g., `grocery_store` had ~50% false positives like phone shops and wholesale distributors; `printing_service` mixed campus copy shops with industrial offset printers). Citylyst added a deterministic, cached pipeline stage (`pipeline/steps/classify_llm.py`) that sends **3,784 weak/ambiguous POIs** across all 3 regions in batches of 40 with a **strict JSON-schema label enum** (`$0.054` total API cost across 3 cities). Low-confidence predictions never override rule labels, and POI names are wrapped strictly as JSON data to block prompt injection.

---

## 16 Validated Indonesian MSME Categories

*(Expanded from 9 to 16 live-scored categories; backed by a **310-category** normalized catalog in [`backend/configs/business_types.yaml`](backend/configs/business_types.yaml).)*

| Category | Pattern | Catchment | Capital Range (IDR) | KBLI 2025* | OSS-RBA Risk* | Surabaya POIs | Surabaya Block CV@25% *(Model vs Pop)* |
|---|---|---:|---|---|---|---:|---|
| **Laundry (*kiloan*)** | Dispersed | 500 m | Rp25M – Rp60M | `96100` | Low | 289 | **60.8%** vs 54.9% |
| **Pharmacy (*apotek*)** | Dispersed | 800 m | Rp75M – Rp250M | `47721` | High | 429 | **61.4%** vs 56.3% |
| **Coffee shop** | Clustered | 800 m | Rp40M – Rp150M | `56303` | Medium-Low | 3,929 | **61.9%** vs 51.5% |
| ***Warung makan* (eatery)** | Clustered | 500 m | Rp15M – Rp50M | `56101` | Medium-Low | 8,056 | **71.3%** vs 51.7% |
| **Bakery** | Dispersed | 800 m | Rp30M – Rp90M | `10710` | Medium-Low | 722 | **63.1%** vs 55.3% |
| ***Toko kelontong* (grocery)** | Dispersed | 500 m | Rp20M – Rp70M | `47112` | Low | 329 | **59.6%** vs 53.8% |
| **Barbershop** | Dispersed | 500 m | Rp15M – Rp45M | `96210` | Low | 248 | **61.6%** vs 50.2% |
| **Print & copy shop** | Dispersed | 500 m | Rp35M – Rp80M | `18111` | Low | 209 | **68.9%** vs 68.4% |
| **Motorcycle workshop** | Dispersed | 800 m | Rp30M – Rp90M | `95320` | Medium-Low | 478 | **59.1%** vs 57.0% |
| **Phone counter (*konter HP*)** | Clustered | 800 m | Rp20M – Rp75M | `47404` | Low | 447 | **68.4%** vs 54.0% |
| **Beauty salon (*salon*)** | Dispersed | 800 m | Rp25M – Rp90M | `96220` | Low | 965 | **60.5%** vs 52.9% |
| **Motorbike & car wash** | Dispersed | 800 m | Rp20M – Rp65M | `95312` | Low | 207 | **57.5%** vs 49.3% |
| **Tutoring centre (*bimbel*)** | Dispersed | 1,000 m | Rp20M – Rp70M | `85595` | Low | 213 | **50.2%** vs 43.2% |
| **Pet shop & grooming** | Dispersed | 1,500 m | Rp35M – Rp120M | `47754` | Low | 205 | **46.1%** vs 45.6% |
| **Building-materials store** | Dispersed | 1,500 m | Rp120M – Rp400M | `47521` | Low | 410 | 54.6% vs 54.9% |
| **Digital printing (*percetakan*)** | Clustered | 1,500 m | Rp60M – Rp200M | `18111` | Medium-Low | 330 | 60.3% vs 62.1% |

*\*KBLI 2025 codes were read on the OSS conversion pages on 22 Dec 2026 (OSS replaced KBLI 2020 in June 2026). OSS-RBA risk levels are still drafts; every Permit Card says so and points to [oss.go.id](https://oss.go.id/en/kbli).*

---

## AI Agent Architecture & Responsible AI

### Guardrailed Tool-Calling Pipeline (`backend/app/agent/`)
1. **Deterministic Core First (`template.py`):** Recommendations and Avoid lists are finalized by pure deterministic tools *before* any LLM is invoked. Unit test `test_recommendations_do_not_depend_on_the_llm` enforces that recommendations are byte-for-byte identical with or without an LLM.
2. **Bounded Autonomous Investigation (`orchestrator.py`, `discuss.py`):** On initial runs, the LLM may invoke up to 3 follow-up tools (`get_similar_areas`, `get_competitors`, `get_demand`, `get_anchors`, `check_permit`, `required_customers`, `compare`). In **Multi-Turn Discussion (`POST /agent/discuss`)**, the advisor accesses **14 grounded tools**, adding `inspect_area_by_name`, `alternatives_at_cell`, `simulate_what_if`, `compare_cities`, `business_plan`, `budget_scenarios`, and `top_spots`. In **Document Revision (`POST /agent/revise-document`)**, numeric changes are deterministically recomputed by `plan.py` and strategy prose is strictly verified against tool outputs.
3. **Deterministic Numeric & Language Verifier (`verifier.py`):**
   - Extracts every number in the LLM's prose across both **English and Indonesian conventions** (`1,234` / `1.234`, `Rp50 juta`, `50M`, `38%`, `1.5 km`, `500 m`).
   - Checks every extracted number against raw tool outputs within rounding tolerance — **new arithmetic, unmatched numbers and income promises are rejected**. It matches numbers, not meaning, so every claim also links to its source step.
   - Verifies response language (`EN` vs. `ID`) via function-word scoring so Indonesian place names don't hijack English narratives.
   - Allows **one automatic rewrite** on violation; if it still fails, seamlessly serves a verified bilingual deterministic template (`origin: "template"`).
4. **Resilient Multi-Provider LLM Chain (`llm.py`):**
   - **Live setup:** **Claude Sonnet 5.6** leads the advisor chat (`LLM_CHAT`, `LLM_CHAT_MODEL`), at most 25 turns a day (`AGENT_LLM_CHAT_RUNS_PER_DAY`); past that, or if it fails, the summary chain answers. **GPT-6 Luna** writes the summaries, backed by **DeepSeek**, then Claude. `GET /health` shows both chains.
   - Every provider sits behind one `AsyncOpenAI` client and is set by environment variables. **OpenRouter** is supported too, and `LLM_SECONDARY_SHARE` lets a second provider take turns leading.
   - Enforces **25 s** per-call wall-clock timeouts (`asyncio.wait_for`), **45 s** per-run LLM budget, **60 s / 10 min circuit breakers**, artifact-versioned response caching, and per-IP rate limiting (30 LLM runs/hour/IP).
   - **Zero-Key Resilience:** If no LLM API keys are configured or every upstream provider is down, Citylyst remains 100% functional with deterministic EN/ID template narration.
5. **Privacy & Security by Design:**
   - **Home-Pin Privacy Redaction:** Exact home coordinates and own-premises H3 cell IDs are stripped (`"set (location withheld)"`) before reaching any LLM (`test_home_pin_never_reaches_the_llm`).
   - **Prompt-Injection Defense:** User text and external POI names are wrapped inside `<data>` delimiters and explicitly instructed as untrusted data, never commands.

### Known Limitations & Honest Disclosure
- **Under-mapped informal MSMEs:** Live open POI layers currently combine **Overture Maps** and **OpenStreetMap** (the **Foursquare OS Places** loader is implemented and ready once `HF_TOKEN` is supplied). Capture–recapture checks (Chapman estimator) indicate open datasets capture roughly **30–50%** of street-level shops; so most results carry `medium` or `low` data confidence and are paired with the Field Calibration Studio.
- **Honest validation boundary:** **Feasibility** is validated via 20% random holdout and 5-fold Spatial Block CV. **Opportunity Gap (`Expected − Existing`)** is transparent arithmetic, **not** causally back-tested against historical business openings/closures yet (Overture monthly release archiving is wired in `overture_archive` to enable longitudinal back-testing).
- **Patchy RDTR zoning:** Programmatic RDTR zoning polygons are unavailable across most Indonesian districts; Citylyst never guesses zoning, reports *"Not Available"*, links directly to **GISTARU**, and lets the user record their verification in Field Calibration.
- **Modeled population & urban edge cases:** Meta HRSL 30 m population is calibrated to the BPS 2025 projection; the 25 densest Surabaya cells hit a source grid cap (1,442 residents/cell), and 20 industrial/port cells have 0 mapped residents (handled explicitly in break-even outputs).
- **Research-only contextual layers:** `Relative Wealth Index` (CC BY-NC 4.0) and `Ookla Open Data` (CC BY-NC-SA 4.0) are non-commercial licences. The wealth index feeds the 5% purchasing-power factor of the Opportunity Index; Ookla speeds are not used in any score.
- **Herd-effect & non-advisory notice:** If many entrepreneurs act on the same open gap simultaneously, the gap closes. Citylyst is a spatial research aid — **not financial, investment, or legal advice**, and it does not forecast revenue.

---

## Tech Stack & Architecture

| Layer | Technology | Role |
|---|---|---|
| **Frontend** | Next.js 15 (App Router, Turbopack), React 19, TypeScript 5, Tailwind CSS v4 | Editorial landing, 3-pane spatial workspace, methodology & printable blueprint |
| **Geospatial & 3D Map** | MapLibre GL JS 5, `react-map-gl` 8, deck.gl 9 (`@deck.gl/*`), `h3-js` 4, OpenFreeMap | Keyless 2D/3D H3 extrusion, competitor/anchor layers, peer arcs, camera choreography |
| **State, Validation & Charts** | Zustand 5, Zod v4, Recharts 3, custom SVG blueprint charts, `motion`, `lucide-react` | Runtime API schema enforcement, EN/ID i18n, interactive stress-test & peer charts |
| **Backend API & Agent** | Python 3.12, FastAPI, Uvicorn, Pydantic v2, NumPy, Pandas, PyArrow, SciPy, `h3`, `openai` SDK | High-speed deterministic scoring & plan engine, 21 REST/SSE endpoints, multi-provider LLM agent |
| **Offline Spatial ML Pipeline** | DuckDB, GeoPandas, Shapely, Pyogrio, PyProj, Rasterio, scikit-learn, statsmodels, RapidFuzz | Multi-source geospatial ingestion, deduplication, Poisson GLM/kNN, Spatial Block CV, Moran's I |
| **Deployment** | **Vercel** (frontend, hostname-aware API base) + **Railway** (multi-stage `Dockerfile`, ~14 MB artifacts) | Zero-setup live web demo with startup artifact tarball fallback + SHA-256 verification |

### FastAPI Endpoints (`backend/app/main.py`)

| Endpoint | Purpose |
|---|---|
| `GET /health`, `GET /cities` | Loaded regions, artifact versions, readiness status, and active LLM provider chain |
| `GET /cities/{id}` | `CityProfile` — H3 cell count, calibrated population, readiness gate, data limitations |
| `GET /business-types` | The 16 live-scored MSME categories with KBLI codes, capital ranges, and catchments |
| `GET /vocabulary`, `GET /catalog/business-types` | Controlled vocabulary & all **310 configured Indonesian MSME types** (`scored` flag) |
| `GET /cities/{id}/anchors` | Top mapped demand anchors (campuses, hospitals, markets, malls, stations, offices) |
| `GET /cities/{id}/search?q=` | Instant local search across neighborhoods, *kelurahan/kecamatan*, and landmarks |
| `GET /cities/{id}/cells?business=` | Full H3 res-9 Feasibility, Expected, Existing, Gap, eligibility, and confidence layer |
| `GET /cities/{id}/competitors?business=` | Existing deduplicated businesses for map overlay |
| `POST /cities/{id}/dossier` | Complete `RecommendationItem` dossier for any `(h3_index, business_id, budget, profile)` |
| `POST /cities/{id}/compare` | Side-by-side deterministic comparison of two candidate cells |
| `POST /compare-cities` | Cross-city opportunity & service-desert benchmark across Surabaya, Malang, and Lumajang |
| `POST /cities/{id}/field-context` | Spot-specific nearby competitors, anchors, and field-check checklist |
| `POST /cities/{id}/calibrate` | Recalculate gap, daily customers, `GO`/`CAUTION`/`RECONSIDER` verdict + verified AI note |
| `POST /cities/{id}/business-plan` | Deterministic start-up budget split, monthly costs, break-even, and 3 customer scenarios (same math as chat) |
| `GET /cities/{id}/methodology` | Measured 20% holdout, 5-fold Spatial Block CV, Moran's I, source coverage, and licenses |
| `POST /agent/parse-intent` | Parse budget, city, area, business wishes, and profile hints from one EN/ID free-text sentence |
| `POST /agent/revise-document` | Apply plain-language edits to a Launch Blueprint (recomputes figures deterministically, verifies strategy text) |
| `POST /agent/run` *(SSE)* | Streams `step` / `result` / `error` across all 4 modes with `map_action` choreography |
| `POST /agent/discuss` *(SSE)* | Grounded multi-turn conversational advisor with 14 live deterministic tools |

### Repository Structure

```text
Citylyst/
├── assets/screenshots/             # Landing page screenshots
├── backend/
│   ├── app/
│   │   ├── agent/                  # tools.py (16 tools), intent.py, revise.py, template.py, orchestrator.py, discuss.py, llm.py, verifier.py, prompts.py
│   │   ├── main.py                 # 21 FastAPI REST & SSE endpoints
│   │   ├── engine.py / plan.py     # Opportunity scoring, calibration, business-plan & cross-city engine
│   │   ├── schemas.py              # Pydantic v2 API contract
│   │   └── store.py / artifacts.py # Precomputed Parquet/JSON loader + SHA-256 artifact fetcher
│   ├── configs/                    # business_types.yaml (310 types), vocabulary.yaml, poi_mapping.yaml, regions/*.yaml
│   ├── pipeline/steps/             # 19-step offline ETL, classify_llm, Poisson GLM/kNN, Spatial Block CV & Moran's I
│   ├── scripts/                    # validate_contract.mjs (Zod live verifier), package_artifacts.py
│   ├── tests/                      # 367 pytest test cases
│   └── Dockerfile                  # Multi-stage runtime-slim container for Railway
├── frontend/
│   ├── src/
│   │   ├── app/                    # Routes: /, /explore, /blueprint, /methodology, /playground
│   │   ├── components/             # agent/, blueprint/, charts/, landing/, layout/, map/, methodology/, results/, workspace/
│   │   ├── lib/                    # api/ (REST/SSE + Zod v4), intent.ts, businessDoc.ts, i18n.ts, breakEven.ts, financialStress.ts, calibration.ts, shareSpot.ts
│   │   ├── stores/                 # Zustand workspace, shortlist, calibration & locale state
│   │   └── types/                  # Shared frontend ↔ backend TypeScript contract
│   └── .env.example
├── LICENSE                         # MIT License
└── README.md
```

---

## Getting Started

### Run Locally (Full Live Real-Data Stack)
**Prerequisites:** [Node.js 20+](https://nodejs.org/), [uv](https://docs.astral.sh/uv/) (installs Python 3.12 automatically). **No API keys are required** to run the live geospatial scoring engine and deterministic bilingual agent over real Surabaya, Malang, and Lumajang open data; adding an OpenAI, Anthropic or DeepSeek key and model name (see [`backend/.env.example`](backend/.env.example)) enables live LLM narration and multi-turn follow-up tool planning.

```bash
git clone https://github.com/bagusardin25/Citylyst.git
cd Citylyst

# 1. Start the FastAPI backend (port 8000)
cd backend
uv sync
cp .env.example .env            # Optional: add an LLM key and model name
uv run uvicorn app.main:app --reload --reload-dir app
```

*(On a fresh clone without prebuilt artifacts, run the offline spatial pipeline once — ~80 s once raw open data is cached:)*
```bash
uv run citylyst-pipeline run --region surabaya --steps all
```

```bash
# 2. In a second terminal, start the Next.js frontend (port 3000)
cd frontend
npm install
cp .env.example .env.local      # Configured with NEXT_PUBLIC_DATA_MODE=live
npm run dev
```

Open [http://localhost:3000](http://localhost:3000) (or jump straight to Mr. A's Rp50M Surabaya walkthrough at [http://localhost:3000/explore?preset=mr-a](http://localhost:3000/explore?preset=mr-a)).

### Application Routes

| Route | Description |
|---|---|
| `/` | Editorial landing page, live 3D H3 gap preview, Mr. A's story, EN/ID toggle, one-click demo |
| `/explore` | Full 2D/3D spatial advisor workspace (4 modes, Field Calibration, Multi-Turn Advisor, Stress Test, Cross-City Benchmark) |
| `/explore?preset=mr-a` | Launches `/explore` with Mr. A's Rp50M Surabaya scenario pre-executed |
| `/blueprint` | Printable **30-Day Launch Blueprint PDF** generated from any spot or shortlist item |
| `/methodology` | Interactive scoring formulas, 20% holdout & **5-Fold Spatial Block CV** curves, Moran's I table, open-data coverage & licenses |
| `/playground` | Internal design-system primitive & token showcase |

---

## Testing & Contract Verification

```bash
# Backend: 367 pytest cases (engine, opportunity index, intent parser, business plan, document revision, spatial CV, Moran's I, verifier, LLM failover, request guards, privacy, calibration, discuss)
cd backend
uv run pytest
uv run ruff check . && uv run ruff format --check app pipeline tests
uv run citylyst-pipeline validate

# Frontend: 193 unit tests across 36 suites (map geometry, break-even, stress test, business doc, calibration, i18n, regions, query)
cd frontend
npm test
npm run lint && npx tsc --noEmit

# End-to-End Live Contract Check (validates every FastAPI response against frontend Zod v4 schemas)
node backend/scripts/validate_contract.mjs frontend http://localhost:8000
```

---

## Open Data Sources & Licenses

Citylyst uses **100% openly licensed data** with full attribution on the map, methodology page, and every recommendation dossier. **Google Places is intentionally not used**, as its terms prohibit caching/storage and mixing with non-Google basemaps.

| Source | Provides | Vintage | License |
|---|---|---|---|
| [Overture Maps Places](https://overturemaps.org) | Existing businesses & POIs | `2026-11` | CDLA Permissive 2.0 |
| [Overture Maps Buildings](https://overturemaps.org) | Building footprints & median area | `2026-11` | ODbL 1.0 |
| [OpenStreetMap (Geofabrik Java)](https://www.openstreetmap.org/copyright) | Businesses, demand anchors, road classes, land use, basemap tiles (via OpenFreeMap) | `2026-11` | ODbL 1.0 |
| [Meta HRSL (Data for Good)](https://dataforgood.facebook.com/dfg/tools/high-resolution-population-density-maps) | 30 m gridded population by demographic segment (total, 15–24, 60+, under-5, men, women) | `2020` | CC BY 4.0 |
| [BPS population projection (via Databoks)](https://databoks.katadata.co.id/en/demographics/statistics/6840369d662c7/population-projection-of-east-java-in-2025) | Official regency/city population totals the grid is scaled to | `2025` | Public statistics (BPS) |
| [OCHA COD-AB (source: BPS)](https://data.humdata.org/dataset/cod-ab-idn) | Regency/city, *kecamatan*, and *desa/kelurahan* boundaries with BPS codes | `2020` | CC BY-IGO |
| [OSS-RBA / KBLI 2025](https://oss.go.id/en/kbli) | Indonesian business classification codes, licensing risk tiers, special requirements | 2026-12 (risk levels: draft) | Public regulation |
| [GISTARU (ATR/BPN)](https://gistaru.atrbpn.go.id/rdtrinteraktif/) | Official interactive RDTR spatial zoning verification portal | Live link | Public portal |
| [Foursquare OS Places](https://opensource.foursquare.com/os-places/) *(pipeline-ready)* | Additional POI coverage (auto-enabled when `HF_TOKEN` is set) | `2026-11` | Apache 2.0 |

---

## License & Author

Built for **SLAY HACKS 2026** by **Bagus Ardin Prayoga** ([@bagusardin25](https://github.com/bagusardin25)), **Telkom University Surabaya**.

Licensed under the **MIT License** — see [`LICENSE`](LICENSE) for details.
