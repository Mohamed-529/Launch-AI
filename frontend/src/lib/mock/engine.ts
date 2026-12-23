/**
 * DEV FIXTURE engine for LaunchGrid.
 *
 * A seeded, deterministic stand-in for the FastAPI scoring service. It builds a
 * real H3 res-9 grid over Chennai, Bengaluru, Hyderabad, or Delhi, fills it with
 * synthetic population and businesses, then applies the core scoring rules:
 *
 *   Expected(h, b) = mean existing count of the 12 most similar areas
 *   Existing(h, b) = businesses of type b inside h's catchment
 *   Feasibility    = Expected, scaled 0–100 per city
 *   Gap            = Expected − Existing
 *
 * The rules are real; the inputs are seeded fixture data. See indiaFixture.ts.
 */

import { cellToLatLng, gridDisk, latLngToCell, polygonToCells } from "h3-js";
import type {
  AgentDiscussRequest,
  AgentDiscussStreamEvent,
  AgentRunRequest,
  AgentStepEvent,
  AgentStreamEvent,
  AgentSynthesis,
  AgentToolName,
  AnchorPoint,
  AnchorType,
  BusinessType,
  CalibrateRequest,
  CalibrationResult,
  CellLayerResponse,
  CityProfile,
  CompareCitiesResponse,
  ConfidenceLevel,
  DataCoverageRow,
  FieldAnchorGroup,
  FieldCompetitor,
  LngLat,
  MapAction,
  MethodologyReport,
  PoiPoint,
  RecommendationItem,
  SaturatedItem,
  SearchPlaceResult,
  SpotFieldContext,
  SurveyChecklistItem,
  UserFitLevel,
  UserProfile,
} from "@/types/launchgrid";
import { computeCalibration } from "@/lib/calibration";
import { currentCity } from "@/lib/city";
import { formatDecimal, formatInr, formatInt, formatPct, formatSigned, shortH3 } from "@/lib/format";
import {
  ANCHOR_TYPE_LABEL,
  BUSINESSES,
  CITY_FIXTURES,
  DATA_SOURCES,
  getCityFixture,
  H3_RESOLUTION,
  HOLDOUT_FIXTURE,
  RECOMMENDATION_CITATIONS,
  type BusinessConfig,
  type CityFixture,
  type FactorId,
} from "./indiaFixture";

/* ------------------------------------------------------------------ utils */

const KM_PER_DEG_LAT = 110.57;

function kmPerDegLng(latDeg: number): number {
  return 111.32 * Math.cos((latDeg * Math.PI) / 180);
}

function distKm(lat1: number, lng1: number, lat2: number, lng2: number): number {
  const kLng = kmPerDegLng((lat1 + lat2) / 2);
  return Math.hypot((lng2 - lng1) * kLng, (lat2 - lat1) * KM_PER_DEG_LAT);
}

function hashString(input: string): number {
  let h = 2166136261;
  for (let i = 0; i < input.length; i++) {
    h ^= input.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

function mulberry32(seed: number): () => number {
  let s = seed | 0;
  return () => {
    s = (s + 0x6d2b79f5) | 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

/** Smooth pseudo-noise in roughly [-1, 1], unique per seed & city. */
function makeNoiseField(seed: string, center: LngLat): (lat: number, lng: number) => number {
  const rand = mulberry32(hashString(seed));
  const kLng = kmPerDegLng(center[1]);
  const waves = Array.from({ length: 5 }, () => {
    const angle = rand() * Math.PI * 2;
    const wavelengthKm = 2.2 + rand() * 3.6;
    return {
      kx: (Math.cos(angle) * 2 * Math.PI) / wavelengthKm,
      ky: (Math.sin(angle) * 2 * Math.PI) / wavelengthKm,
      phase: rand() * Math.PI * 2,
      amp: 0.6 + rand() * 0.4,
    };
  });
  const total = waves.reduce((sum, w) => sum + w.amp, 0);
  return (lat, lng) => {
    const x = (lng - center[0]) * kLng;
    const y = (lat - center[1]) * KM_PER_DEG_LAT;
    let v = 0;
    for (const w of waves) v += w.amp * Math.sin(w.kx * x + w.ky * y + w.phase);
    return v / total;
  };
}

/* ------------------------------------------------------------------- grid */

const PEER_COUNT = 12;
const PEER_MIN_DISTANCE_KM = 1.2;
const FEASIBILITY_THRESHOLD_PCT = 75;

interface BusinessLayer {
  existingRaw: Uint8Array;
  existing: Uint16Array;
  lambdaCatch: Float32Array;
  popCatch: Float32Array;
  expected: Float32Array;
  gap: Float32Array;
  feasibility: Float32Array;
  percentile: Float32Array;
  /** `n × PEER_COUNT` flattened cell indices. */
  peers: Uint32Array;
}

interface Grid {
  fixture: CityFixture;
  n: number;
  cells: string[];
  index: Map<string, number>;
  lat: Float64Array;
  lng: Float64Array;
  area: string[];
  pop: Float32Array;
  student: Float32Array;
  coverage: Float32Array;
  disks: Record<1 | 2, Uint32Array[]>;
  layers: Record<string, BusinessLayer>;
  competitors: Record<string, PoiPoint[]>;
  population: number;
}

function gauss(d: number, sigma: number): number {
  return Math.exp(-(d * d) / (2 * sigma * sigma));
}

function buildGrid(fixture: CityFixture): Grid {
  const cells = polygonToCells(fixture.boundary, H3_RESOLUTION, true).sort();
  const n = cells.length;
  const index = new Map<string, number>();
  const lat = new Float64Array(n);
  const lng = new Float64Array(n);
  const area: string[] = new Array(n);
  const pop = new Float32Array(n);
  const student = new Float32Array(n);
  const coverage = new Float32Array(n);

  const popNoise = makeNoiseField(`${fixture.id}:population`, fixture.center);
  const coverageNoise = makeNoiseField(`${fixture.id}:coverage`, fixture.center);
  const campuses = fixture.anchors.filter((a) => a.type === "campus");
  const kLng = kmPerDegLng(fixture.center[1]);

  let popSum = 0;
  for (let i = 0; i < n; i++) {
    index.set(cells[i], i);
    const [la, ln] = cellToLatLng(cells[i]);
    lat[i] = la;
    lng[i] = ln;

    let nearest = fixture.areas[0];
    let nearestD = Infinity;
    for (const a of fixture.areas) {
      const d = distKm(la, ln, a.lat, a.lng);
      if (d < nearestD) {
        nearestD = d;
        nearest = a;
      }
    }
    area[i] = nearest.name;

    let density = 0.05;
    for (const c of fixture.popCenters) density += c.amp * gauss(distKm(la, ln, c.lat, c.lng), c.sigma);
    const raw = density * (0.85 + 0.3 * (popNoise(la, ln) * 0.5 + 0.5));
    pop[i] = raw;
    popSum += raw;

    let share = 0.06;
    for (const c of campuses) share += 0.4 * gauss(distKm(la, ln, c.lat, c.lng), 1.1);
    student[i] = clamp(share, 0, 0.6);

    const centrality = gauss(distKm(la, ln, fixture.center[1], fixture.center[0]), 6.5);
    coverage[i] = clamp(0.45 + 0.38 * centrality + 0.16 * coverageNoise(la, ln), 0, 1);
  }

  // Calibrate synthetic grid to Census-calibrated metro core total.
  const scale = fixture.populationTarget / Math.max(1e-6, popSum);
  let population = 0;
  for (let i = 0; i < n; i++) {
    pop[i] = Math.round(pop[i] * scale);
    population += pop[i];
  }

  const disks: Record<1 | 2, Uint32Array[]> = { 1: new Array(n), 2: new Array(n) };
  for (let i = 0; i < n; i++) {
    for (const ring of [1, 2] as const) {
      const members: number[] = [];
      for (const h of gridDisk(cells[i], ring)) {
        const j = index.get(h);
        if (j !== undefined) members.push(j);
      }
      disks[ring][i] = Uint32Array.from(members);
    }
  }

  const anchorTypes: AnchorType[] = ["campus", "station", "hospital", "market", "mall", "office"];
  const influence = {} as Record<AnchorType, Float32Array>;
  for (const type of anchorTypes) {
    const arr = new Float32Array(n);
    const ofType = fixture.anchors.filter((a) => a.type === type);
    for (let i = 0; i < n; i++) {
      let v = 0;
      for (const a of ofType) v += gauss(distKm(lat[i], lng[i], a.lat, a.lng), 0.7);
      arr[i] = v;
    }
    influence[type] = arr;
  }

  const layers: Record<string, BusinessLayer> = {};
  const competitors: Record<string, PoiPoint[]> = {};

  for (const b of BUSINESSES) {
    const supplyNoise = makeNoiseField(`${fixture.id}:supply:${b.id}`, fixture.center);
    const pockets = fixture.supplyPockets.filter((p) => p.business_id === b.id);
    const lambdaCell = new Float32Array(n);
    const existingRaw = new Uint8Array(n);
    const points: PoiPoint[] = [];

    for (let i = 0; i < n; i++) {
      let lambda = b.rate * (pop[i] / 1000) * (1 + b.student_boost * student[i]);
      for (const type of anchorTypes) {
        const w = b.anchor_weights[type];
        if (w) lambda += w * influence[type][i];
      }
      lambdaCell[i] = lambda;

      let supply = Math.exp(0.26 * supplyNoise(lat[i], lng[i]));
      for (const p of pockets) {
        const d = distKm(lat[i], lng[i], p.lat, p.lng);
        const reach = d <= p.radius_km ? 1 : Math.exp(-(((d - p.radius_km) / 0.35) ** 2));
        supply *= 1 + (p.factor - 1) * reach;
      }

      const rand = mulberry32(hashString(`${fixture.id}:${b.id}:${cells[i]}`));
      const mean = lambda * supply;
      const count = Math.min(255, Math.floor(mean) + (rand() < mean - Math.floor(mean) ? 1 : 0));
      existingRaw[i] = count;

      for (let k = 0; k < count; k++) {
        const angle = rand() * Math.PI * 2;
        const r = Math.sqrt(rand()) * 0.12;
        points.push({
          id: `${b.id}-${cells[i]}-${k}`,
          label: `${b.short_name} — sample point`,
          position: [lng[i] + (Math.cos(angle) * r) / kLng, lat[i] + (Math.sin(angle) * r) / KM_PER_DEG_LAT],
          h3_index: cells[i],
        });
      }
    }

    const existing = new Uint16Array(n);
    const lambdaCatch = new Float32Array(n);
    const popCatch = new Float32Array(n);
    for (let i = 0; i < n; i++) {
      let e = 0;
      let l = 0;
      let p = 0;
      for (const j of disks[b.ring][i]) {
        e += existingRaw[j];
        l += lambdaCell[j];
        p += pop[j];
      }
      existing[i] = e;
      lambdaCatch[i] = l;
      popCatch[i] = p;
    }

    const order = Array.from({ length: n }, (_, i) => i).sort((a, c) => lambdaCatch[a] - lambdaCatch[c]);
    const rankOf = new Uint32Array(n);
    order.forEach((cell, rank) => (rankOf[cell] = rank));

    const peers = new Uint32Array(n * PEER_COUNT);
    const expected = new Float32Array(n);
    const gap = new Float32Array(n);
    for (let i = 0; i < n; i++) {
      const r = rankOf[i];
      let found = 0;
      let sum = 0;
      for (let offset = 1; found < PEER_COUNT && offset < n; offset++) {
        for (const candidateRank of [r - offset, r + offset]) {
          if (found >= PEER_COUNT || candidateRank < 0 || candidateRank >= n) continue;
          const j = order[candidateRank];
          if (distKm(lat[i], lng[i], lat[j], lng[j]) < PEER_MIN_DISTANCE_KM) continue;
          peers[i * PEER_COUNT + found] = j;
          sum += existing[j];
          found++;
        }
      }
      expected[i] = found > 0 ? sum / found : 0;
      gap[i] = expected[i] - existing[i];
    }

    let maxExpected = 0.5;
    for (let i = 0; i < n; i++) maxExpected = Math.max(maxExpected, expected[i]);
    const feasibility = new Float32Array(n);
    const percentile = new Float32Array(n);
    const byExpected = Array.from({ length: n }, (_, i) => i).sort((a, c) => expected[a] - expected[c]);
    byExpected.forEach((cell, rank) => (percentile[cell] = (rank / Math.max(1, n - 1)) * 100));
    for (let i = 0; i < n; i++) feasibility[i] = clamp((expected[i] / maxExpected) * 100, 0, 100);

    layers[b.id] = { existingRaw, existing, lambdaCatch, popCatch, expected, gap, feasibility, percentile, peers };
    competitors[b.id] = points;
  }

  return { fixture, n, cells, index, lat, lng, area, pop, student, coverage, disks, layers, competitors, population };
}

const gridCache = new Map<string, Promise<Grid>>();

/** Built once per Indian metro, off the first paint. */
export function getGrid(cityId: string = currentCity()): Promise<Grid> {
  const fixture = getCityFixture(cityId);
  let hit = gridCache.get(fixture.id);
  if (!hit) {
    hit = new Promise((resolve, reject) => {
      setTimeout(() => {
        try {
          resolve(buildGrid(fixture));
        } catch (error) {
          gridCache.delete(fixture.id);
          reject(error);
        }
      }, 0);
    });
    gridCache.set(fixture.id, hit);
  }
  return hit;
}

function business(id: string): BusinessConfig {
  const found = BUSINESSES.find((b) => b.id === id);
  if (!found) throw new Error(`Unknown business type: ${id}`);
  return found;
}

/* -------------------------------------------------------- scoring pieces */

function confidenceFor(
  grid: Grid,
  i: number,
  b: BusinessConfig,
): { level: ConfidenceLevel; reason: string } {
  const layer = grid.layers[b.id];
  if (b.pattern === "clustered" && layer.existing[i] === 0) {
    return {
      level: "low",
      reason: `No ${b.short_name.toLowerCase()} nearby yet — clustered businesses usually need a proven scene.`,
    };
  }
  const cov = grid.coverage[i];
  if (cov >= 0.62) return { level: "high", reason: "Business counts here agree across all three open sources." };
  if (cov >= 0.4) return { level: "medium", reason: "Two of three open sources cover this area well." };
  return {
    level: "low",
    reason: "Sparse open-data coverage here — small neighbourhood shops are likely under-mapped.",
  };
}

function userFitFor(
  b: BusinessConfig,
  profile: UserProfile,
  budgetInr: number,
): RecommendationItem["user_fit"] {
  const reasons: string[] = [];
  let tier = 0; // 0 good, 1 conditional, 2 low
  const raise = (to: number) => (tier = Math.max(tier, to));

  if (budgetInr > 0) {
    if (b.capital_min_inr > budgetInr) {
      raise(2);
      reasons.push(`Typical start-up capital starts at ${formatInr(b.capital_min_inr)} — above your budget.`);
    } else if (b.capital_min_inr > budgetInr * 0.8) {
      reasons.push("Fits your budget, but uses most of it — little buffer left.");
    } else {
      reasons.push("Start-up capital fits your budget.");
    }
  }

  const hasSkill = b.skill ? profile.skills.includes(b.skill.id) : false;
  if (b.id === "pharmacy") {
    raise(1);
    reasons.push(
      hasSkill
        ? "Requires a PCI-registered pharmacist in charge — your health background helps, the licence is still mandatory."
        : "Requires a PCI-registered pharmacist in charge — you would need to hire one.",
    );
  } else if (b.skill) {
    if (hasSkill) reasons.push(`Matches your ${b.skill.label} background.`);
    else if (profile.skills.length > 0) {
      raise(1);
      reasons.push(`Needs ${b.skill.label} skills — plan for training or a skilled hire.`);
    }
  } else if (profile.skills.length > 0) {
    reasons.push("Needs no particular trade skill — your listed skills are not an advantage here.");
  }

  if (profile.time) {
    const need = b.time_need;
    if (profile.time === "passive" && need === "full_time") {
      raise(2);
      reasons.push("Needs hands-on, full-time running — not suited to a passive owner.");
    } else if (profile.time === "passive" && need === "part_time") {
      raise(1);
      reasons.push("Needs a few hours a day — passive only with a trusted operator.");
    } else if (profile.time === "part_time" && need === "full_time") {
      raise(1);
      reasons.push("Runs full-time — workable part-time only with staff.");
    } else {
      reasons.push(`Works with a ${profile.time.replace("_", "-")} schedule.`);
    }
  }

  if (profile.risk) {
    const order = { low: 0, medium: 1, high: 2 } as const;
    if (order[b.risk_class] - order[profile.risk] >= 2) {
      raise(1);
      reasons.push("Earnings swing more than a low-risk profile usually accepts.");
    } else if (order[b.risk_class] > order[profile.risk]) {
      reasons.push("Slightly riskier than your stated tolerance.");
    }
  }

  const profileGiven = Boolean(profile.time || profile.risk || profile.skills.length || profile.assets?.length);
  if (!profileGiven) {
    reasons.push("Add your profile for a personal fit check.");
  }

  const level: UserFitLevel = tier === 0 ? "good_fit" : tier === 1 ? "conditional_fit" : "low_fit";
  return { level, reasons, basis: profileGiven ? "profile" : "budget" };
}

function anchorsNear(grid: Grid, i: number, radiusKm: number): Record<AnchorType, string[]> {
  const out: Record<AnchorType, string[]> = {
    campus: [],
    station: [],
    hospital: [],
    market: [],
    mall: [],
    office: [],
  };
  for (const a of grid.fixture.anchors) {
    if (distKm(grid.lat[i], grid.lng[i], a.lat, a.lng) <= radiusKm) out[a.type].push(a.name);
  }
  return out;
}

function factorValueLabel(
  grid: Grid,
  i: number,
  b: BusinessConfig,
  factorId: FactorId,
  near: Record<AnchorType, string[]>,
): string {
  if (factorId === "residents") {
    return `${formatInt(grid.layers[b.id].popCatch[i])} residents`;
  }
  if (factorId === "students") {
    return `${formatPct(grid.student[i] * 100, 0)} of residents`;
  }
  const count = near[factorId].length;
  const label = ANCHOR_TYPE_LABEL[factorId];
  return `${count} ${count === 1 ? label.one : label.many}`;
}

function requiredCustomersPerDay(d: RecommendationItem["break_even_defaults"]): number {
  const monthlyTarget =
    d.initial_capital_inr / d.payback_months + d.monthly_rent_inr + d.other_monthly_costs_inr + (d.owner_income_inr ?? 0);
  const profitPerCustomer = d.avg_ticket_inr * (d.gross_margin_pct / 100);
  return monthlyTarget / (profitPerCustomer * d.open_days_per_month);
}

function buildItem(
  grid: Grid,
  i: number,
  b: BusinessConfig,
  ctx: { rank: number; profile: UserProfile; budgetInr: number },
): RecommendationItem {
  const layer = grid.layers[b.id];
  const near = anchorsNear(grid, i, 1);
  const peerCells: RecommendationItem["comparable_areas"]["peer_cells"] = [];
  for (let k = 0; k < PEER_COUNT; k++) {
    const j = layer.peers[i * PEER_COUNT + k];
    peerCells.push({
      h3_index: grid.cells[j],
      area_name: grid.area[j],
      existing: layer.existing[j],
      centroid: [grid.lng[j], grid.lat[j]],
    });
  }

  const existing = layer.existing[i];
  const confidence = confidenceFor(grid, i, b);
  const risks: string[] = [];
  if (existing > 0) {
    risks.push(
      `Shares its catchment with ${existing} existing ${b.short_name.toLowerCase()} business${existing === 1 ? "" : "es"} within ${b.catchment_radius_m} m.`,
    );
  } else if (b.pattern === "dispersed") {
    risks.push(
      `No ${b.short_name.toLowerCase()} mapped within ${b.catchment_radius_m} m. Open data under-counts small shops — walk the area before committing.`,
    );
  }
  if (grid.student[i] > 0.22) {
    risks.push("Demand follows the academic calendar — expect quieter weeks during semester breaks.");
  }
  if (near.mall.length > 0 || near.office.length > 0) {
    const place = near.mall[0] ?? near.office[0];
    risks.push(`Rent near ${place} often runs above the default assumption — adjust the rent slider.`);
  }
  if (confidence.level === "low") {
    risks.push("Data confidence is low here: treat the gap as a lead to verify, not a finding.");
  }
  risks.push(
    "Herd effect: if many founders act on the same recommendation, this gap closes and nearby small shops feel it too.",
  );

  const capital =
    ctx.budgetInr > 0 ? clamp(ctx.budgetInr, b.capital_min_inr, b.capital_max_inr) : b.capital_min_inr;

  return {
    id: `${b.id}:${grid.cells[i]}`,
    rank: ctx.rank,
    business_id: b.id,
    business_name: b.name,
    area_name: grid.area[i],
    h3_index: grid.cells[i],
    centroid: [grid.lng[i], grid.lat[i]],
    catchment_radius_m: b.catchment_radius_m,
    competition_pattern: b.pattern,
    scores: {
      feasibility: Math.round(layer.feasibility[i]),
      feasibility_percentile: Math.round(layer.percentile[i]),
      expected_count: Number(layer.expected[i].toFixed(2)),
      existing_count: existing,
      gap: Number(layer.gap[i].toFixed(2)),
    },
    confidence,
    user_fit: userFitFor(b, ctx.profile, ctx.budgetInr),
    comparable_areas: {
      peer_count: PEER_COUNT,
      peer_avg_existing: Number(layer.expected[i].toFixed(2)),
      peer_cells: peerCells,
      top_factors: b.factors.map((f) => ({
        factor: f.label,
        weight_pct: f.weight_pct,
        value_label: factorValueLabel(grid, i, b, f.id, near),
      })),
    },
    risks,
    permit: {
      nic_code: b.nic_code,
      nic_title: b.nic_title,
      risk_level: b.permit_risk,
      license_summary: b.license_summary,
      special_requirements: b.special_requirements,
      zoning_status: "not_available",
      zoning_portal_url: grid.fixture.zoningPortalUrl,
    },
    break_even_defaults: {
      catchment_population: Math.round(layer.popCatch[i]),
      initial_capital_inr: capital,
      monthly_rent_inr: b.monthly_rent_inr,
      other_monthly_costs_inr: b.other_monthly_costs_inr,
      avg_ticket_inr: b.avg_ticket_inr,
      gross_margin_pct: b.gross_margin_pct,
      payback_months: 18,
      open_days_per_month: 30,
      assumptions_meta: {
        catchment_population: "WorldPop / Census India 2025",
        initial_capital_inr: ctx.budgetInr > 0 ? "your budget" : "assumption",
        monthly_rent_inr: "assumption",
        other_monthly_costs_inr: "assumption",
        avg_ticket_inr: "assumption",
        gross_margin_pct: "assumption",
        payback_months: "assumption",
        open_days_per_month: "assumption",
      },
    },
    citations: RECOMMENDATION_CITATIONS,
  };
}

/** Best cells for one business: eligible, sorted by gap, kept ≥ `minSepKm` apart. */
function topCellsForBusiness(
  grid: Grid,
  b: BusinessConfig,
  opts: { limit: number; minSepKm: number; within?: (i: number) => boolean },
): number[] {
  const layer = grid.layers[b.id];
  const candidates: number[] = [];
  for (let i = 0; i < grid.n; i++) {
    if (layer.percentile[i] < FEASIBILITY_THRESHOLD_PCT) continue;
    if (opts.within && !opts.within(i)) continue;
    if (b.pattern === "clustered" && layer.existing[i] === 0) continue;
    if (layer.gap[i] <= 0.25) continue;
    candidates.push(i);
  }
  candidates.sort((a, c) => layer.gap[c] - layer.gap[a]);
  const picked: number[] = [];
  for (const i of candidates) {
    if (picked.length >= opts.limit) break;
    if (picked.some((j) => distKm(grid.lat[i], grid.lng[i], grid.lat[j], grid.lng[j]) < opts.minSepKm)) continue;
    picked.push(i);
  }
  return picked;
}

const FIT_ORDER: Record<UserFitLevel, number> = { good_fit: 0, conditional_fit: 0, low_fit: 1 };

function saturatedFor(grid: Grid, within?: (i: number) => boolean): SaturatedItem[] {
  const items: SaturatedItem[] = [];
  for (const b of BUSINESSES) {
    const layer = grid.layers[b.id];
    let worst = -1;
    for (let i = 0; i < grid.n; i++) {
      if (within && !within(i)) continue;
      if (worst === -1 || layer.gap[i] < layer.gap[worst]) worst = i;
    }
    if (worst === -1 || layer.gap[worst] > -1) continue;
    items.push({
      id: `avoid:${b.id}:${grid.cells[worst]}`,
      business_id: b.id,
      business_name: b.name,
      area_name: grid.area[worst],
      h3_index: grid.cells[worst],
      centroid: [grid.lng[worst], grid.lat[worst]],
      expected_count: Number(layer.expected[worst].toFixed(2)),
      existing_count: layer.existing[worst],
      gap: Number(layer.gap[worst].toFixed(2)),
      note: `${layer.existing[worst]} already operate where similar areas support about ${formatDecimal(layer.expected[worst])}.`,
    });
  }
  return items.sort((a, c) => a.gap - c.gap).slice(0, 3);
}

/* ------------------------------------------------------------ public API */

export async function mockCityProfile(cityId: string = currentCity()): Promise<CityProfile> {
  const grid = await getGrid(cityId);
  const f = grid.fixture;
  return {
    id: f.id,
    name: f.name,
    center: f.center,
    zoom: f.zoom,
    cell_count: grid.n,
    population: grid.population,
    h3_resolution: H3_RESOLUTION,
    data_layers: ["Population grid", "Existing businesses", "Demand anchors", "NIC 2008 compliance table"],
    area_names: f.areas.map((a) => ({ name: a.name, position: [a.lng, a.lat] as LngLat })),
  };
}

export function mockBusinessTypes(): BusinessType[] {
  return BUSINESSES.map((b) => ({
    id: b.id,
    name: b.name,
    short_name: b.short_name,
    nic_code: b.nic_code,
    competition_pattern: b.pattern,
    catchment_radius_m: b.catchment_radius_m,
    capital_min_inr: b.capital_min_inr,
    capital_max_inr: b.capital_max_inr,
    segment_label: b.segment_label,
  }));
}

export function mockAnchors(cityId: string = currentCity()): AnchorPoint[] {
  const f = getCityFixture(cityId);
  return f.anchors.map((a) => ({ id: a.id, name: a.name, type: a.type, position: [a.lng, a.lat] }));
}

export async function mockCellLayer(businessId: string, cityId: string = currentCity()): Promise<CellLayerResponse> {
  const grid = await getGrid(cityId);
  const b = business(businessId);
  const layer = grid.layers[b.id];
  return {
    city: grid.fixture.id,
    business_id: b.id,
    feasibility_threshold_pct: FEASIBILITY_THRESHOLD_PCT,
    cells: grid.cells.map((h3, i) => ({
      h3_index: h3,
      area_name: grid.area[i],
      feasibility: Math.round(layer.feasibility[i]),
      expected_count: Number(layer.expected[i].toFixed(2)),
      existing_count: layer.existing[i],
      gap: Number(layer.gap[i].toFixed(2)),
      eligible: layer.percentile[i] >= FEASIBILITY_THRESHOLD_PCT,
      confidence: confidenceFor(grid, i, b).level,
    })),
  };
}

export async function mockCompetitors(businessId: string, cityId: string = currentCity()): Promise<PoiPoint[]> {
  const grid = await getGrid(cityId);
  return grid.competitors[business(businessId).id];
}

export async function mockDossier(
  params: {
    h3_index: string;
    business_id: string;
    budget_inr: number;
    profile: UserProfile;
  },
  cityId: string = currentCity(),
): Promise<RecommendationItem | null> {
  const grid = await getGrid(cityId);
  const i = grid.index.get(params.h3_index);
  if (i === undefined) return null;
  return buildItem(grid, i, business(params.business_id), {
    rank: 0,
    profile: params.profile,
    budgetInr: params.budget_inr,
  });
}

export async function mockMethodology(cityId: string = currentCity()): Promise<MethodologyReport> {
  const grid = await getGrid(cityId);
  const rows: DataCoverageRow[] = BUSINESSES.map((b) => {
    const merged = grid.competitors[b.id].length;
    const rand = mulberry32(hashString(`${grid.fixture.id}:coverage:${b.id}`));
    return {
      category: b.name,
      overture: Math.round(merged * (0.55 + rand() * 0.15)),
      foursquare: Math.round(merged * (0.6 + rand() * 0.18)),
      osm: Math.round(merged * (0.22 + rand() * 0.2)),
      merged,
    };
  });
  return {
    holdout: HOLDOUT_FIXTURE,
    coverage: { status: "fixture", rows },
    sources: DATA_SOURCES,
  };
}

/** Area names + centroid for the composer's "near …" parsing and the M3 jump list. */
export function findAreaByName(text: string, cityId: string = currentCity()): { name: string; position: LngLat } | null {
  const fixture = getCityFixture(cityId);
  const haystack = text.toLowerCase();
  let best: (typeof fixture.areas)[number] | null = null;
  for (const a of fixture.areas) {
    if (haystack.includes(a.name.toLowerCase()) && (!best || a.name.length > best.name.length)) best = a;
  }
  if (!best) {
    for (const [alias, target] of Object.entries(fixture.aliases)) {
      if (haystack.includes(alias)) {
        best = fixture.areas.find((a) => a.name === target) ?? null;
        if (best) break;
      }
    }
  }
  return best ? { name: best.name, position: [best.lng, best.lat] } : null;
}

/* ----------------------------------------------------------- agent stream */

function sleep(ms: number, signal?: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) return reject(new DOMException("Aborted", "AbortError"));
    const timer = setTimeout(resolve, ms);
    signal?.addEventListener(
      "abort",
      () => {
        clearTimeout(timer);
        reject(new DOMException("Aborted", "AbortError"));
      },
      { once: true },
    );
  });
}

interface StepOutput {
  summary: string;
  raw_output: Record<string, unknown>;
  map_action?: MapAction;
}

function templateSynthesis(parts: { text: string; step?: AgentStepEvent }[]): AgentSynthesis {
  const citations: AgentSynthesis["citations"] = [];
  for (const p of parts) {
    if (p.step && !citations.some((c) => c.step_id === p.step!.step_id)) {
      citations.push({ step_id: p.step.step_id, label: p.step.tool });
    }
  }
  return {
    text: parts.map((p) => p.text).join(" "),
    citations,
    flagged_numbers: [],
    origin: "template",
  };
}

/**
 * Simulated SSE run emitting the exact `AgentStreamEvent` contract the FastAPI backend streams.
 */
export async function* mockAgentStream(
  req: AgentRunRequest,
  signal?: AbortSignal,
): AsyncGenerator<AgentStreamEvent, void, void> {
  const grid = await getGrid(req.city || currentCity());
  const f = grid.fixture;
  const runId = `run-${hashString(JSON.stringify(req) + Date.now()).toString(36)}`;
  let stepIndex = 0;

  async function* step(
    tool: AgentToolName,
    label: string,
    compute: () => StepOutput,
    latencyMs = 460,
  ): AsyncGenerator<AgentStreamEvent, AgentStepEvent, void> {
    stepIndex += 1;
    const base = { step_id: `${runId}-s${stepIndex}`, index: stepIndex, tool, label };
    yield { type: "step", data: { ...base, status: "running" } };
    const started = performance.now();
    const output = compute();
    await sleep(latencyMs + (hashString(base.step_id) % 220), signal);
    const done: AgentStepEvent = {
      ...base,
      status: "done",
      summary: output.summary,
      duration_ms: Math.round(performance.now() - started),
      raw_output: output.raw_output,
      map_action: output.map_action,
    };
    yield { type: "step", data: done };
    return done;
  }

  if (req.query_text?.includes("simulate:error")) {
    yield* step("get_city_profile", `get_city_profile(${f.name})`, () => ({
      summary: `${formatInt(grid.n)} H3 cells · 4 open data layers`,
      raw_output: { city: f.id, cells: grid.n },
    }));
    yield { type: "error", data: { message: "The agent service did not respond (simulated failure)." } };
    return;
  }

  const baseResult = {
    run_id: runId,
    mode: req.mode,
    city: f.id,
    request: req,
  };

  const cityStep = () =>
    step("get_city_profile", `get_city_profile(${f.name})`, () => ({
      summary: `${formatInt(grid.n)} H3 cells · 4 open data layers`,
      raw_output: {
        city: f.id,
        h3_resolution: H3_RESOLUTION,
        cells: grid.n,
        population: grid.population,
        data_layers: ["population_grid", "existing_businesses", "demand_anchors", "nic_2008_compliance"],
      },
      map_action: { type: "fly_to", target: f.center, zoom: f.zoom },
    }));

  const similarStep = (item: RecommendationItem) =>
    step(
      "get_similar_areas",
      `get_similar_areas(cell=${shortH3(item.h3_index)}, ${item.business_id})`,
      () => ({
        summary: `${item.comparable_areas.peer_count} peer areas avg ${formatDecimal(item.comparable_areas.peer_avg_existing)} vs ${item.scores.existing_count} actual`,
        raw_output: {
          cell: item.h3_index,
          business: item.business_id,
          expected_count: item.scores.expected_count,
          existing_count: item.scores.existing_count,
          gap: item.scores.gap,
          peers: item.comparable_areas.peer_cells.map((p) => ({
            h3_index: p.h3_index,
            area: p.area_name,
            existing: p.existing,
          })),
          factors: item.comparable_areas.top_factors,
        },
        map_action: {
          type: "show_peers",
          target: item.centroid,
          h3_cells: item.comparable_areas.peer_cells.map((p) => p.h3_index),
        },
      }),
    );

  const permitStep = (item: RecommendationItem) =>
    step("check_permit", `check_permit(NIC ${item.permit.nic_code})`, () => ({
      summary: `${item.permit.license_summary.split(" — ")[0]} · ${f.zoningAuthority} zoning unverified`,
      raw_output: { ...item.permit },
    }));

  const breakEvenStep = (item: RecommendationItem) =>
    step(
      "required_customers",
      `required_customers(${item.business_id}, ${shortH3(item.h3_index)}, ${formatInr(item.break_even_defaults.initial_capital_inr)})`,
      () => {
        const perDay = requiredCustomersPerDay(item.break_even_defaults);
        const share = (perDay / item.break_even_defaults.catchment_population) * 100;
        return {
          summary: `${Math.ceil(perDay)} customers/day · ${formatPct(share, 2)} of ${formatInt(item.break_even_defaults.catchment_population)} residents`,
          raw_output: {
            required_customers_per_day: Number(perDay.toFixed(1)),
            share_of_catchment_pct: Number(share.toFixed(2)),
            inputs: item.break_even_defaults,
          },
        };
      },
    );

  /* ------------------------------------------------------ M3: inspect point */
  if (req.mode === "inspect_point") {
    const point = req.point ?? f.center;
    const h3 = latLngToCell(point[1], point[0], H3_RESOLUTION);
    const i = grid.index.get(h3);
    if (i === undefined) {
      yield {
        type: "result",
        data: {
          ...baseResult,
          heatmap_business_id: null,
          recommendations: [],
          avoid: [],
          synthesis: null,
          inspected_point: { h3_index: h3, centroid: point, area_name: "Outside metro grid", in_coverage: false },
          empty: {
            reason: `That point is outside the ${f.name} coverage grid, so there is no data to score it.`,
            suggestions: ["Click a point inside the metro boundary.", "Use the search box to jump to a locality."],
          },
        },
      };
      return;
    }
    const centroid: LngLat = [grid.lng[i], grid.lat[i]];
    const near = anchorsNear(grid, i, 1);

    yield* step("get_demand", `get_demand(cell=${shortH3(h3)})`, () => ({
      summary: `${formatInt(grid.layers.laundry.popCatch[i])} residents within 500 m · ${formatPct(grid.student[i] * 100, 0)} students & PG renters`,
      raw_output: {
        cell: h3,
        area: grid.area[i],
        residents_500m: Math.round(grid.layers.laundry.popCatch[i]),
        residents_800m: Math.round(grid.layers.pharmacy.popCatch[i]),
        student_renter_share_pct: Number((grid.student[i] * 100).toFixed(1)),
      },
      map_action: { type: "fly_to", target: centroid, zoom: 14.2 },
    }));

    yield* step("get_anchors", `get_anchors(cell=${shortH3(h3)}, radius=1km)`, () => {
      const total = Object.values(near).reduce((sum, list) => sum + list.length, 0);
      const parts = (Object.keys(near) as AnchorType[])
        .filter((t) => near[t].length > 0)
        .map((t) => `${near[t].length} ${near[t].length === 1 ? ANCHOR_TYPE_LABEL[t].one : ANCHOR_TYPE_LABEL[t].many}`);
      return {
        summary: total > 0 ? `${parts.join(" · ")} within 1 km` : "No major anchors within 1 km",
        raw_output: { cell: h3, radius_m: 1000, anchors: near },
      };
    });

    yield* step("get_competitors", `get_competitors(all, cell=${shortH3(h3)})`, () => {
      const counts = Object.fromEntries(BUSINESSES.map((b) => [b.id, grid.layers[b.id].existing[i]]));
      const total = Object.values(counts).reduce((sum, c) => sum + c, 0);
      return {
        summary: `${total} existing businesses across ${BUSINESSES.length} categories in catchment`,
        raw_output: { cell: h3, existing_by_business: counts },
      };
    });

    const ranked = BUSINESSES.map((b) => buildItem(grid, i, b, { rank: 0, profile: req.profile, budgetInr: req.budget_inr }))
      .sort((a, c) => FIT_ORDER[a.user_fit.level] - FIT_ORDER[c.user_fit.level] || c.scores.gap - a.scores.gap);
    const positive = ranked.filter((r) => r.scores.gap > 0.25).slice(0, 5).map((r, k) => ({ ...r, rank: k + 1 }));
    const avoid: SaturatedItem[] = ranked
      .filter((r) => r.scores.gap < -0.75)
      .sort((a, c) => a.scores.gap - c.scores.gap)
      .slice(0, 3)
      .map((r) => ({
        id: `avoid:${r.id}`,
        business_id: r.business_id,
        business_name: r.business_name,
        area_name: r.area_name,
        h3_index: r.h3_index,
        centroid: r.centroid,
        expected_count: r.scores.expected_count,
        existing_count: r.scores.existing_count,
        gap: r.scores.gap,
        note: `${r.scores.existing_count} already operate where similar areas support about ${formatDecimal(r.scores.expected_count)}.`,
      }));

    const scoreStep = yield* step(
      "score_locations",
      `score_locations(point=${shortH3(h3)}, all business types)`,
      () => ({
        summary:
          positive.length > 0
            ? `${BUSINESSES.length} business types ranked · top gap ${formatSigned(positive[0].scores.gap)}`
            : `${BUSINESSES.length} business types ranked · no open gap at this point`,
        raw_output: {
          cell: h3,
          ranking: ranked.map((r) => ({
            business: r.business_id,
            feasibility: r.scores.feasibility,
            expected: r.scores.expected_count,
            existing: r.scores.existing_count,
            gap: r.scores.gap,
            user_fit: r.user_fit.level,
          })),
        },
        map_action:
          positive.length > 0
            ? { type: "highlight_cells", h3_cells: [h3], business_id: positive[0].business_id }
            : undefined,
      }),
    );

    if (positive.length === 0) {
      yield {
        type: "result",
        data: {
          ...baseResult,
          heatmap_business_id: ranked[0]?.business_id ?? null,
          recommendations: [],
          avoid,
          synthesis: null,
          inspected_point: { h3_index: h3, centroid, area_name: grid.area[i], in_coverage: true },
          empty: {
            reason: `Every business type we track is already at or above what similar areas support around ${grid.area[i]}.`,
            suggestions: [
              "Try a point a few blocks away — gaps change quickly between hexagons.",
              "Switch to Find ideas mode to locate the nearest open gap.",
            ],
          },
        },
      };
      return;
    }

    const top = positive[0];
    const permit = yield* permitStep(top);
    yield {
      type: "result",
      data: {
        ...baseResult,
        heatmap_business_id: top.business_id,
        recommendations: positive,
        avoid,
        inspected_point: { h3_index: h3, centroid, area_name: grid.area[i], in_coverage: true },
        synthesis: templateSynthesis([
          {
            text: `At this point in ${grid.area[i]}, ${top.business_name.toLowerCase()} shows the largest open gap: similar areas support about ${formatDecimal(top.scores.expected_count)}, and ${top.scores.existing_count} operate here (gap ${formatSigned(top.scores.gap)}).`,
            step: scoreStep,
          },
          {
            text: `Compliance is ${top.permit.license_summary.split(" — ")[0].toLowerCase()}; land-use zoning should be confirmed on the ${f.zoningAuthority} Master Plan portal.`,
            step: permit,
          },
          ...(avoid.length > 0
            ? [
                {
                  text: `${avoid[0].business_name} is the most crowded option here (gap ${formatSigned(avoid[0].gap)}).`,
                  step: scoreStep,
                },
              ]
            : []),
        ]),
      },
    };
    return;
  }

  /* ---------------------------------------------------- M4: service desert */
  if (req.mode === "service_desert") {
    yield* cityStep();
    const home = req.home;
    const maxKm = req.max_distance_km ?? 3;
    const within = home ? (i: number) => distKm(grid.lat[i], grid.lng[i], home[1], home[0]) <= maxKm : undefined;
    const essentials = BUSINESSES.filter((b) => b.pattern === "dispersed");
    const scoped = req.business_id
      ? BUSINESSES.filter((b) => b.id === req.business_id)
      : essentials.filter((b) => b.capital_min_inr <= req.budget_inr);
    const activeScoped = scoped.length > 0 ? scoped : essentials;

    const pool: RecommendationItem[] = [];
    for (const b of activeScoped) {
      const layer = grid.layers[b.id];
      const candidates: number[] = [];
      for (let i = 0; i < grid.n; i++) {
        if (within && !within(i)) continue;
        if (layer.existing[i] === 0 && layer.expected[i] >= 0.5 && layer.popCatch[i] >= 1000) {
          candidates.push(i);
        }
      }
      candidates.sort((a, c) => layer.popCatch[c] * layer.expected[c] - layer.popCatch[a] * layer.expected[a]);
      const picked: number[] = [];
      for (const i of candidates) {
        if (picked.length >= (req.business_id ? 5 : 2)) break;
        if (picked.some((p) => distKm(grid.lat[i], grid.lng[i], grid.lat[p], grid.lng[p]) < 1.2)) continue;
        picked.push(i);
      }
      for (const i of picked) {
        const item = buildItem(grid, i, b, { rank: 0, profile: req.profile, budgetInr: req.budget_inr });
        item.risks = [
          `Service desert lead: ${formatInt(item.break_even_defaults.catchment_population)} residents within ${b.catchment_radius_m} m with 0 mapped ${b.short_name.toLowerCase()} providers. Walk the locality to verify informal shops.`,
          ...item.risks,
        ];
        pool.push(item);
      }
    }
    pool.sort(
      (a, c) =>
        FIT_ORDER[a.user_fit.level] - FIT_ORDER[c.user_fit.level] ||
        c.break_even_defaults.catchment_population * c.scores.expected_count -
          a.break_even_defaults.catchment_population * a.scores.expected_count,
    );
    const recommendations = pool.slice(0, 5).map((r, k) => ({ ...r, rank: k + 1 }));
    const scoreStep = yield* step(
      "score_locations",
      `score_locations(service_desert, ${req.business_id ?? "essential services"})`,
      () => ({
        summary:
          recommendations.length > 0
            ? `${recommendations.length} populated service-desert zones found · top: ${recommendations[0].area_name} (${formatInt(recommendations[0].break_even_defaults.catchment_population)} residents, 0 mapped)`
            : "No populated zero-supply desert matched your filters",
        raw_output: {
          mode: "service_desert",
          business_id: req.business_id ?? "essential dispersed services",
          top: recommendations.map((r) => ({
            rank: r.rank,
            business: r.business_id,
            area: r.area_name,
            underserved_residents: r.break_even_defaults.catchment_population,
            existing: 0,
            expected: r.scores.expected_count,
          })),
        },
        map_action:
          recommendations.length > 0
            ? {
                type: "highlight_cells",
                h3_cells: recommendations.map((r) => r.h3_index),
                business_id: recommendations[0].business_id,
              }
            : undefined,
      }),
      560,
    );
    if (recommendations.length === 0) {
      yield {
        type: "result",
        data: {
          ...baseResult,
          heatmap_business_id: req.business_id ?? null,
          recommendations: [],
          avoid: [],
          synthesis: null,
          empty: {
            reason: "No populated zero-supply service desert matched your filters.",
            suggestions: ["Try 'All essential services' or widen your distance from home."],
          },
        },
      };
      return;
    }
    const top = recommendations[0];
    const similar = yield* similarStep(top);
    const permit = yield* permitStep(top);
    const breakEven = yield* breakEvenStep(top);
    const perDay = requiredCustomersPerDay(top.break_even_defaults);
    yield {
      type: "result",
      data: {
        ...baseResult,
        heatmap_business_id: top.business_id,
        recommendations,
        avoid: [],
        synthesis: templateSynthesis([
          {
            text: `The most underserved locality is ${top.area_name} for ${top.business_name.toLowerCase()}: ${formatInt(top.break_even_defaults.catchment_population)} residents live within ${top.catchment_radius_m} m with 0 mapped providers, while similar areas average ${formatDecimal(top.comparable_areas.peer_avg_existing)}.`,
            step: scoreStep,
          },
          {
            text: `To pay back ${formatInr(top.break_even_defaults.initial_capital_inr)} in ${top.break_even_defaults.payback_months} months it needs about ${Math.ceil(perDay)} customers a day under default assumptions.`,
            step: breakEven,
          },
          {
            text: `Walk the locality to check informal shops and confirm commercial land use on the ${f.zoningAuthority} portal.`,
            step: permit,
          },
        ]),
      },
    };
    void similar;
    return;
  }

  /* ---------------------------------------------------- M1 / M2: city-wide */
  yield* cityStep();

  const home = req.home;
  const maxKm = req.max_distance_km ?? 3;
  const within = home ? (i: number) => distKm(grid.lat[i], grid.lng[i], home[1], home[0]) <= maxKm : undefined;

  const isFind = req.mode === "find_location";
  const scoped = isFind
    ? BUSINESSES.filter((b) => b.id === req.business_id)
    : BUSINESSES.filter((b) => b.capital_min_inr <= req.budget_inr);

  const pool: RecommendationItem[] = [];
  let evaluated = 0;
  for (const b of scoped) {
    const cellsInScope = within ? Array.from({ length: grid.n }, (_, i) => i).filter(within).length : grid.n;
    evaluated += cellsInScope;
    const picks = topCellsForBusiness(grid, b, {
      limit: isFind ? 5 : 2,
      minSepKm: isFind ? 1.5 : 1.2,
      within,
    });
    for (const i of picks) pool.push(buildItem(grid, i, b, { rank: 0, profile: req.profile, budgetInr: req.budget_inr }));
  }
  pool.sort((a, c) => FIT_ORDER[a.user_fit.level] - FIT_ORDER[c.user_fit.level] || c.scores.gap - a.scores.gap);
  const recommendations = pool.slice(0, 5).map((r, k) => ({ ...r, rank: k + 1 }));
  const avoid = (isFind ? [] : saturatedFor(grid, within)).map((a) => {
    const twin = recommendations.find((r) => r.business_id === a.business_id && r.area_name === a.area_name);
    if (!twin) return a;
    const km = Number(distKm(a.centroid[1], a.centroid[0], twin.centroid[1], twin.centroid[0]).toFixed(1));
    return { ...a, note: `${a.note} A different spot from #${twin.rank} in ${a.area_name}, ${km} km away.` };
  });

  const filters = {
    mode: req.mode,
    budget_inr: req.budget_inr,
    business: isFind ? req.business_id : "all within budget",
    home: home ?? null,
    max_distance_km: home ? maxKm : null,
    feasibility_threshold: `top ${100 - FEASIBILITY_THRESHOLD_PCT}% of city`,
  };

  const scoreLabel = isFind
    ? `score_locations(business=${req.business_id})`
    : `score_locations(budget=${formatInr(req.budget_inr)}${home ? `, radius=${maxKm}km` : ""})`;

  const scoreStep = yield* step(
    "score_locations",
    scoreLabel,
    () => ({
      summary:
        recommendations.length > 0
          ? `${formatInt(evaluated)} cell × business pairs scored · top gap ${formatSigned(recommendations[0].scores.gap)}`
          : `${formatInt(evaluated)} cell × business pairs scored · nothing passed the filters`,
      raw_output: {
        filters,
        business_types_in_budget: scoped.map((b) => b.id),
        evaluated_pairs: evaluated,
        top: recommendations.map((r) => ({
          rank: r.rank,
          business: r.business_id,
          area: r.area_name,
          h3_index: r.h3_index,
          feasibility: r.scores.feasibility,
          expected: r.scores.expected_count,
          existing: r.scores.existing_count,
          gap: r.scores.gap,
          user_fit: r.user_fit.level,
        })),
      },
      map_action:
        recommendations.length > 0
          ? {
              type: "highlight_cells",
              h3_cells: recommendations.map((r) => r.h3_index),
              business_id: recommendations[0].business_id,
            }
          : undefined,
    }),
    620,
  );

  if (recommendations.length === 0) {
    const cheapest = [...BUSINESSES].sort((a, c) => a.capital_min_inr - c.capital_min_inr)[0];
    const suggestions: string[] = [];
    if (!isFind && scoped.length === 0) {
      suggestions.push(
        `Raise the budget to at least ${formatInr(cheapest.capital_min_inr)} — the lowest entry point (${cheapest.short_name}).`,
      );
    }
    if (home) suggestions.push(`Widen the distance from home beyond ${maxKm} km, or remove the home pin.`);
    if (isFind) suggestions.push("Try another business type — this one has no open gap in a high-feasibility area.");
    if (suggestions.length === 0) suggestions.push("Loosen a filter and run again.");
    yield {
      type: "result",
      data: {
        ...baseResult,
        heatmap_business_id: isFind ? (req.business_id ?? null) : null,
        recommendations: [],
        avoid,
        synthesis: null,
        empty: {
          reason:
            !isFind && scoped.length === 0
              ? `No tracked business type starts at ${formatInr(req.budget_inr)} or less.`
              : "No locality passed the feasibility, gap, and distance filters.",
          suggestions,
          ...(!isFind && scoped.length === 0 ? { retry_budget_inr: cheapest.capital_min_inr } : {}),
        },
      },
    };
    return;
  }

  const top = recommendations[0];
  const similar = yield* similarStep(top);

  let saturatedStep: AgentStepEvent | undefined;
  if (!isFind) {
    saturatedStep = yield* step(
      "get_saturated",
      `get_saturated(${f.name}${home ? `, within ${maxKm}km` : ""})`,
      () => ({
        summary:
          avoid.length > 0
            ? `Most saturated: ${avoid[0].business_name} · ${avoid[0].area_name} (${formatSigned(avoid[0].gap)})`
            : "No strongly saturated business type in this area",
        raw_output: {
          saturated: avoid.map((a) => ({
            business: a.business_id,
            area: a.area_name,
            expected: a.expected_count,
            existing: a.existing_count,
            gap: a.gap,
          })),
        },
      }),
    );
  }

  const permit = yield* permitStep(top);
  const breakEven = yield* breakEvenStep(top);
  const perDay = requiredCustomersPerDay(top.break_even_defaults);

  yield {
    type: "result",
    data: {
      ...baseResult,
      heatmap_business_id: top.business_id,
      recommendations,
      avoid,
      synthesis: templateSynthesis([
        {
          text: `The strongest lead is ${top.business_name.toLowerCase()} in ${top.area_name}: ${top.comparable_areas.peer_count} similar localities average ${formatDecimal(top.comparable_areas.peer_avg_existing)} of them, and ${top.scores.existing_count} operate here (gap ${formatSigned(top.scores.gap)}).`,
          step: similar,
        },
        {
          text: `It sits in the top quarter of ${f.name} for demand feasibility (${top.scores.feasibility}/100).`,
          step: scoreStep,
        },
        {
          text: `To pay back ${formatInr(top.break_even_defaults.initial_capital_inr)} in ${top.break_even_defaults.payback_months} months it needs about ${Math.ceil(perDay)} customers a day under the default assumptions.`,
          step: breakEven,
        },
        {
          text: `Compliance is ${top.permit.license_summary.split(" — ")[0].toLowerCase()}; land-use zoning should be checked on the ${f.zoningAuthority} Master Plan portal.`,
          step: permit,
        },
        ...(saturatedStep && avoid.length > 0
          ? [
              {
                text: `Avoid ${avoid[0].business_name.toLowerCase()} around ${avoid[0].area_name} (gap ${formatSigned(avoid[0].gap)}).`,
                step: saturatedStep,
              },
            ]
          : []),
      ]),
    },
  };
}

/* ----------------------------------------------------- mock field context */

export async function mockFieldContext(
  params: {
    h3_index: string;
    business_id: string;
    budget_inr: number;
    profile: UserProfile;
  },
  cityId: string = currentCity(),
): Promise<SpotFieldContext | null> {
  const grid = await getGrid(cityId);
  const f = grid.fixture;
  const i = grid.index.get(params.h3_index);
  if (i === undefined) return null;
  const b = business(params.business_id);
  const item = buildItem(grid, i, b, { rank: 0, profile: params.profile, budgetInr: params.budget_inr });
  const radius = b.catchment_radius_m;
  const lat = grid.lat[i];
  const lng = grid.lng[i];

  const nearest: FieldCompetitor[] = grid.competitors[b.id]
    .map((p) => ({
      poi_id: p.id,
      name: p.label,
      distance_m: Math.round(distKm(lat, lng, p.position[1], p.position[0]) * 1000),
      sources: "fixture",
    }))
    .filter((p) => p.distance_m <= radius + 120)
    .sort((a, c) => a.distance_m - c.distance_m)
    .slice(0, 8);

  const byType = new Map<string, string[]>();
  for (const a of f.anchors) {
    if (distKm(lat, lng, a.lat, a.lng) <= 1.2) {
      const list = byType.get(a.type) ?? [];
      list.push(a.name);
      byType.set(a.type, list);
    }
  }
  const nearbyAnchors: FieldAnchorGroup[] = [...byType.entries()].map(([type, names]) => ({
    type,
    count: names.length,
    names: names.slice(0, 4),
  }));

  const short = b.short_name.toLowerCase();
  const existing = item.scores.existing_count;
  const checklist: SurveyChecklistItem[] = [];
  if (nearest.length > 0) {
    checklist.push({
      id: "verify-mapped-rivals",
      category: "competitors",
      title: `Verify ${existing} mapped ${short} business${existing === 1 ? "" : "es"} within ${radius} m`,
      detail: `Nearest mapped is ${nearest[0].name} (~${nearest[0].distance_m} m). Mark any that have permanently closed.`,
    });
  }
  checklist.push({
    id: "count-unmapped-rivals",
    category: "competitors",
    title: `Count unmapped or street-side ${short} shops within ${radius} m`,
    detail: "Open maps often miss neighbourhood MSMEs and lane kiosks. Walk adjacent cross-streets and add the count below.",
  });

  const campusNames = byType.get("campus");
  const busyAnchor = byType.get("office")?.[0] ?? byType.get("market")?.[0] ?? byType.get("station")?.[0];
  if (campusNames && campusNames.length > 0 && b.student_boost > 0) {
    checklist.push({
      id: "check-campus-seasonality",
      category: "demand",
      title: `Check weekday vs. vacation traffic near ${campusNames[0]}`,
      detail: "Student-driven demand dips during semester breaks; confirm whether nearby households keep footfall steady.",
    });
  } else if (busyAnchor) {
    checklist.push({
      id: "check-anchor-hours",
      category: "demand",
      title: `Observe peak vs. off-peak hours around ${busyAnchor}`,
      detail: "Check 20 minutes of foot and two-wheeler flow during both weekday peak and weekend hours.",
    });
  } else {
    checklist.push({
      id: "check-foot-traffic",
      category: "demand",
      title: `Observe street traffic and visibility in ${item.area_name}`,
      detail: "Check road width, two-wheeler parking space, and peak morning/evening activity along your target street.",
    });
  }

  checklist.push({
    id: "verify-actual-rent",
    category: "rent",
    title: `Ask 2–3 nearby commercial units for actual monthly rent (model assumes ${formatInr(item.break_even_defaults.monthly_rent_inr)})`,
    detail: "Confirm security deposit (typically 6–10 months in Indian metros), power load, water supply, and interior fit-out.",
  });
  checklist.push({
    id: "verify-zoning-portal",
    category: "permit",
    title: `Verify land-use zoning for NIC ${item.permit.nic_code} on ${f.zoningAuthority} portal`,
    detail: "Confirm commercial or mixed-residential zoning under the city Master Plan before signing a lease.",
    action_url: item.permit.zoning_portal_url,
  });
  item.permit.special_requirements.forEach((r, idx) => {
    checklist.push({
      id: `special-req-${idx + 1}`,
      category: "permit",
      title: `Check compliance requirement #${idx + 1}`,
      detail: r.text,
      ...(r.source_url ? { action_url: r.source_url } : {}),
    });
  });

  return {
    h3_index: params.h3_index,
    business_id: params.business_id,
    area_name: item.area_name,
    catchment_radius_m: radius,
    nearest_competitors: nearest,
    nearby_anchors: nearbyAnchors,
    checklist,
  };
}

export async function mockCalibrate(
  req: CalibrateRequest,
  cityId: string = currentCity(),
): Promise<CalibrationResult | null> {
  const item = await mockDossier(
    {
      h3_index: req.h3_index,
      business_id: req.business_id,
      budget_inr: req.budget_inr,
      profile: req.profile,
    },
    cityId,
  );
  if (!item) return null;
  return computeCalibration(item, req.findings, req.break_even_overrides, undefined, "en");
}

/* ----------------------------------------------------- mock search & compare cities */

export async function mockSearchPlaces(
  query: string,
  limit = 8,
  cityId: string = currentCity(),
): Promise<SearchPlaceResult[]> {
  const f = getCityFixture(cityId);
  const entries: (SearchPlaceResult & { _boost: number })[] = [
    ...f.areas.map((a, idx) => ({
      id: `area:${idx}`,
      name: a.name,
      kind: "area",
      subtitle: `Locality · ${f.name}`,
      position: [a.lng, a.lat] as LngLat,
      h3_index: latLngToCell(a.lat, a.lng, H3_RESOLUTION),
      _boost: 10,
    })),
    ...f.anchors.map((a) => ({
      id: `anchor:${a.id}`,
      name: a.name,
      kind: a.type,
      subtitle: `${ANCHOR_TYPE_LABEL[a.type].one} · ${f.name}`,
      position: [a.lng, a.lat] as LngLat,
      h3_index: latLngToCell(a.lat, a.lng, H3_RESOLUTION),
      _boost: 11,
    })),
  ];

  const stripBoost = (e: SearchPlaceResult & { _boost: number }): SearchPlaceResult => ({
    id: e.id,
    name: e.name,
    kind: e.kind,
    subtitle: e.subtitle,
    position: e.position,
    h3_index: e.h3_index,
  });

  const q = query.trim().toLowerCase();
  if (!q) return entries.slice(0, limit).map(stripBoost);

  const tokens = q.split(/\s+/).filter(Boolean);
  return entries
    .map((e) => {
      const norm = e.name.toLowerCase();
      const sub = e.subtitle.toLowerCase();
      let score = 0;
      if (norm === q) score = 100 + e._boost;
      else if (norm.startsWith(q)) score = 80 + e._boost;
      else if (norm.includes(q)) score = 60 + e._boost;
      else if (tokens.every((t) => norm.includes(t) || sub.includes(t))) score = 40 + e._boost;
      return { score, entry: e };
    })
    .filter((x) => x.score > 0)
    .sort((a, b) => b.score - a.score || a.entry.name.length - b.entry.name.length)
    .slice(0, limit)
    .map((x) => stripBoost(x.entry));
}

export async function mockCompareCities(params: {
  business_id?: string | null;
  budget_inr: number;
  profile: UserProfile;
  cities?: string[];
}): Promise<CompareCitiesResponse> {
  const targetIds = params.cities?.length ? params.cities : Object.keys(CITY_FIXTURES);
  const scoped = params.business_id
    ? BUSINESSES.filter((b) => b.id === params.business_id)
    : BUSINESSES.filter((b) => b.capital_min_inr <= params.budget_inr);

  const rows = [];
  for (const cid of targetIds) {
    if (!CITY_FIXTURES[cid]) continue;
    const grid = await getGrid(cid);
    const f = grid.fixture;
    let openCells = 0;
    let desertCells = 0;
    let topItem: RecommendationItem | null = null;
    for (const b of scoped) {
      const layer = grid.layers[b.id];
      for (let i = 0; i < grid.n; i++) {
        if (layer.percentile[i] >= FEASIBILITY_THRESHOLD_PCT && layer.gap[i] > 0.25) openCells += 1;
        if (layer.existing[i] === 0 && layer.popCatch[i] >= 1200 && layer.expected[i] >= 0.5) desertCells += 1;
      }
      const picks = topCellsForBusiness(grid, b, { limit: 1, minSepKm: 1.2 });
      if (picks.length > 0) {
        const it = buildItem(grid, picks[0], b, { rank: 1, profile: params.profile, budgetInr: params.budget_inr });
        if (!topItem || it.scores.gap > topItem.scores.gap) topItem = it;
      }
    }
    rows.push({
      city_id: f.id,
      city_name: f.name,
      readiness: "ready" as const,
      population: grid.population,
      cell_count: grid.n,
      open_cells: openCells,
      desert_cells: desertCells,
      top_lead: topItem
        ? {
            business_id: topItem.business_id,
            business_name: topItem.business_name,
            area_name: topItem.area_name,
            h3_index: topItem.h3_index,
            feasibility: topItem.scores.feasibility,
            expected_count: topItem.scores.expected_count,
            existing_count: topItem.scores.existing_count,
            gap: topItem.scores.gap,
            ranked_gap: topItem.scores.gap,
            required_customers_per_day: Math.ceil(requiredCustomersPerDay(topItem.break_even_defaults)),
          }
        : null,
    });
  }

  return {
    budget_inr: params.budget_inr,
    business_id: params.business_id ?? null,
    ranking_basis: "mean",
    cities: rows,
    note: "Preview benchmark compares seeded Indian metro fixtures across Chennai, Bengaluru, Hyderabad, and Delhi.",
  };
}

/* ----------------------------------------------------- mock multi-turn discuss */

function parseMockInr(text: string): number | null {
  const m = text.match(/(?:₹|rs\.?|inr)?\s*(\d+(?:[.,]\d+)?)\s*(cr|crore|crores|l|lakh|lakhs|lac|lacs|k|thousand)\b/i);
  if (!m) return null;
  const v = Number(m[1].replace(",", "."));
  const u = m[2].toLowerCase();
  if (["cr", "crore", "crores"].includes(u)) return v * 10_000_000;
  if (["l", "lakh", "lakhs", "lac", "lacs"].includes(u)) return v * 100_000;
  if (["k", "thousand"].includes(u)) return v * 1_000;
  return null;
}

export async function* mockDiscussStream(
  req: AgentDiscussRequest,
  signal?: AbortSignal,
): AsyncGenerator<AgentDiscussStreamEvent, void, void> {
  const cityId = req.city || currentCity();
  const grid = await getGrid(cityId);
  const f = grid.fixture;
  const turnId = `chat-${hashString(req.message + Date.now()).toString(36)}`;
  const low = req.message.toLowerCase();
  let stepIdx = 0;

  async function* emitStep(
    tool: AgentToolName,
    label: string,
    compute: () => StepOutput,
  ): AsyncGenerator<AgentDiscussStreamEvent, AgentStepEvent, void> {
    stepIdx += 1;
    const base = { step_id: `${turnId}-s${stepIdx}`, index: stepIdx, tool, label };
    yield { type: "step", data: { ...base, status: "running" } };
    const t0 = performance.now();
    const out = compute();
    await sleep(220, signal);
    const done: AgentStepEvent = {
      ...base,
      status: "done",
      summary: out.summary,
      duration_ms: Math.round(performance.now() - t0),
      raw_output: out.raw_output,
      map_action: out.map_action,
    };
    yield { type: "step", data: done };
    return done;
  }

  const activeAreas = new Set(req.recommendations.map((r) => r.area_name.toLowerCase()));
  const otherArea = f.areas.find((a) => !activeAreas.has(a.name.toLowerCase()))?.name ?? f.areas[0].name;
  const suggestedPrompts = req.selected
    ? [
        "Stress-test: +2 unmapped rivals & rent +30%",
        "What other businesses fit this spot?",
        `Why wasn't ${otherArea} in the top 5?`,
      ]
    : [
        "Compare risks of #1 vs #2",
        "What other businesses fit spot #1?",
        `Why wasn't ${otherArea} in the top 5?`,
      ];

  const target = req.selected
    ? { business_id: req.selected.business_id, h3_index: req.selected.h3_index }
    : req.recommendations[0]
      ? { business_id: req.recommendations[0].business_id, h3_index: req.recommendations[0].h3_index }
      : null;

  // 0. Cross-city comparison
  if (/chennai|bengaluru|bangalore|hyderabad|delhi|compare cit|other cit|other metro/i.test(low)) {
    const cmp = await mockCompareCities({
      business_id: req.selected?.business_id ?? req.business_id,
      budget_inr: req.budget_inr,
      profile: req.profile,
    });
    const step = yield* emitStep("compare_cities", `compare_cities(${formatInr(req.budget_inr)})`, () => ({
      summary: cmp.cities.map((c) => `${c.city_name}: ${c.open_cells} open`).join(" · "),
      raw_output: cmp as unknown as Record<string, unknown>,
    }));
    const parts = cmp.cities.map((c) => {
      const lead = c.top_lead ? `${c.top_lead.business_name} in ${c.top_lead.area_name}` : "none";
      return `${c.city_name} (${c.open_cells} open cells; top lead: ${lead})`;
    });
    const text = `Cross-metro comparison at ${formatInr(req.budget_inr)}: ${parts.join("; ")}.`;
    yield {
      type: "message",
      data: {
        turn_id: turnId,
        text,
        citations: [{ step_id: step.step_id, label: step.tool }],
        flagged_numbers: [],
        origin: "template",
        suggested_prompts: suggestedPrompts,
      },
    };
    return;
  }

  // 1. Area lookup
  const mentionedArea = findAreaByName(req.message, cityId);
  if (
    mentionedArea &&
    (/why|how about|check|not in/i.test(low) ||
      !req.selected ||
      !mentionedArea.name.toLowerCase().includes((req.selected.area_name ?? "").toLowerCase()))
  ) {
    const bid = req.selected?.business_id ?? req.business_id ?? req.recommendations[0]?.business_id ?? "laundry";
    const b = business(bid);
    const layer = grid.layers[bid];
    let bestIdx = -1;
    let bestGap = -Infinity;
    for (let i = 0; i < grid.n; i++) {
      if (grid.area[i].toLowerCase() === mentionedArea.name.toLowerCase() && layer.gap[i] > bestGap) {
        bestGap = layer.gap[i];
        bestIdx = i;
      }
    }
    const step = yield* emitStep("inspect_area_by_name", `inspect_area_by_name(${mentionedArea.name}, ${bid})`, () => {
      if (bestIdx === -1) {
        return { summary: `No scored cell found in ${mentionedArea.name}`, raw_output: { found: false } };
      }
      const feas = Math.round(layer.feasibility[bestIdx]);
      const pct = Math.round(layer.percentile[bestIdx]);
      const exp = Number(layer.expected[bestIdx].toFixed(2));
      const ex = layer.existing[bestIdx];
      const gap = Number(layer.gap[bestIdx].toFixed(2));
      const centroid: LngLat = [Number(grid.lng[bestIdx].toFixed(6)), Number(grid.lat[bestIdx].toFixed(6))];
      return {
        summary: `${mentionedArea.name} (${b.name}): feasibility ${feas}/100 · gap ${formatSigned(gap)} (${ex} existing vs ${exp.toFixed(1)} expected)`,
        raw_output: {
          found: true,
          area_name: mentionedArea.name,
          h3_index: grid.cells[bestIdx],
          business_id: bid,
          feasibility: feas,
          feasibility_percentile: pct,
          expected_count: exp,
          existing_count: ex,
          gap,
        },
        map_action: { type: "fly_to", target: centroid, zoom: 14.2, h3_cells: [grid.cells[bestIdx]], business_id: bid },
      };
    });
    const r = step.raw_output as Record<string, number | boolean | string>;
    const text = r.found
      ? `In ${mentionedArea.name} for ${b.name}, feasibility is ${r.feasibility}/100 (percentile ${r.feasibility_percentile}%) with ${r.existing_count} mapped shops against ${Number(r.expected_count).toFixed(1)} expected (gap ${formatSigned(Number(r.gap))}). ${Number(r.feasibility_percentile) < FEASIBILITY_THRESHOLD_PCT ? "It sits below the top-quartile demand threshold." : Number(r.gap) <= 0.25 ? "Local supply already meets or exceeds similar areas." : "It is eligible, though the top 5 areas show larger openings."}`
      : `Could not locate ${mentionedArea.name} in the ${f.name} grid.`;
    yield {
      type: "message",
      data: {
        turn_id: turnId,
        text,
        citations: [{ step_id: step.step_id, label: step.tool }],
        flagged_numbers: [],
        origin: "template",
        suggested_prompts: suggestedPrompts,
      },
    };
    return;
  }

  // 2. Alternatives at cell
  if (target && /other business|alternative|what else|instead/i.test(low)) {
    const idx = grid.index.get(target.h3_index);
    if (idx !== undefined) {
      const ranked = BUSINESSES.map((b) =>
        buildItem(grid, idx, b, { rank: 0, profile: req.profile, budgetInr: req.budget_inr }),
      ).sort((a, c) => FIT_ORDER[a.user_fit.level] - FIT_ORDER[c.user_fit.level] || c.scores.gap - a.scores.gap);
      const others = ranked.filter((r) => r.business_id !== target.business_id && r.scores.gap > 0).slice(0, 3);
      const step = yield* emitStep("alternatives_at_cell", `alternatives_at_cell(cell=${shortH3(target.h3_index)})`, () => ({
        summary: `${others.length} open alternatives at ${grid.area[idx]} · top: ${others[0]?.business_name ?? "none"}`,
        raw_output: {
          h3_index: target.h3_index,
          area_name: grid.area[idx],
          alternatives: ranked.map((r) => ({
            business_id: r.business_id,
            business_name: r.business_name,
            gap: r.scores.gap,
            feasibility: r.scores.feasibility,
            user_fit: r.user_fit.level,
            required_customers_per_day: Math.ceil(requiredCustomersPerDay(r.break_even_defaults)),
          })),
        },
        map_action: others[0]
          ? { type: "highlight_cells", h3_cells: [target.h3_index], business_id: others[0].business_id }
          : undefined,
      }));
      const list = others
        .map(
          (o) =>
            `${o.business_name} (gap ${formatSigned(o.scores.gap)}, ~${Math.ceil(requiredCustomersPerDay(o.break_even_defaults))}/day)`,
        )
        .join(", ");
      const text = others.length
        ? `At this exact spot in ${grid.area[idx]}, the strongest alternative openings are: ${list}. The map layer has switched to the top alternative.`
        : `At this spot in ${grid.area[idx]}, other tracked business types are already near or above peer averages.`;
      yield {
        type: "message",
        data: {
          turn_id: turnId,
          text,
          citations: [{ step_id: step.step_id, label: step.tool }],
          flagged_numbers: [],
          origin: "template",
          suggested_prompts: suggestedPrompts,
        },
      };
      return;
    }
  }

  // 3. What-if / stress test / field findings
  if (target && /what if|stress|rent|margin|ticket|informal|unmapped|rival|field|verif|re-?evaluat/i.test(low)) {
    const item = await mockDossier(
      {
        h3_index: target.h3_index,
        business_id: target.business_id,
        budget_inr: req.budget_inr,
        profile: req.profile,
      },
      cityId,
    );
    if (item) {
      const ff = req.selected?.field_findings;
      const ov = req.selected?.break_even_overrides;
      let extra = ff?.extra_unmapped_competitors ?? 0;
      const mRival = req.message.match(/(?:\+|add|extra|unmapped)\s*(\d+)/i);
      if (mRival) extra = Number(mRival[1]);
      else if (/stress/i.test(low) && extra === 0) extra = 2;

      let rent = ff?.actual_monthly_rent_inr ?? ov?.monthly_rent_inr ?? null;
      const parsedRent = parseMockInr(req.message);
      if (parsedRent && /rent|lease/i.test(low)) rent = parsedRent;
      const pctMatch = req.message.match(/(?:up|\+)\s*(\d+)\s*%/i);
      if (pctMatch && /rent/i.test(low)) {
        const base = rent ?? item.break_even_defaults.monthly_rent_inr;
        rent = Math.round(base * (1 + Number(pctMatch[1]) / 100));
      }

      const cal = computeCalibration(
        item,
        {
          extra_unmapped_competitors: extra,
          closed_competitor_ids: ff?.closed_competitor_ids ?? [],
          actual_monthly_rent_inr: rent,
          zoning_check: ff?.zoning_check ?? "unchecked",
          checked_items: ff?.checked_items ?? [],
          notes: ff?.notes ?? "",
        },
        ov,
      );
      const step = yield* emitStep(
        "simulate_what_if",
        `simulate_what_if(${item.business_id}, +${extra} rivals${rent ? `, rent=${formatInr(rent)}` : ""})`,
        () => ({
          summary: `${cal.verdict.toUpperCase()} · adjusted gap ${formatSigned(cal.adjusted_ranked_gap)} · ${cal.adjusted_customers_per_day} customers/day`,
          raw_output: cal as unknown as Record<string, unknown>,
        }),
      );
      yield {
        type: "message",
        data: {
          turn_id: turnId,
          text: cal.synthesis.text,
          citations: [{ step_id: step.step_id, label: step.tool }],
          flagged_numbers: [],
          origin: "template",
          suggested_prompts: suggestedPrompts,
        },
      };
      return;
    }
  }

  // 4. Compare #1 vs #2
  if (req.recommendations.length >= 2 && /compare|versus|\bvs\b|safer|risk/i.test(low)) {
    const [r1, r2] = req.recommendations;
    const [i1, i2] = await Promise.all([
      mockDossier({ h3_index: r1.h3_index, business_id: r1.business_id, budget_inr: req.budget_inr, profile: req.profile }, cityId),
      mockDossier({ h3_index: r2.h3_index, business_id: r2.business_id, budget_inr: req.budget_inr, profile: req.profile }, cityId),
    ]);
    if (i1 && i2) {
      const c1 = Math.ceil(requiredCustomersPerDay(i1.break_even_defaults));
      const c2 = Math.ceil(requiredCustomersPerDay(i2.break_even_defaults));
      const step = yield* emitStep("compare", `compare(#${r1.rank} vs #${r2.rank})`, () => ({
        summary: `#${r1.rank} ${r1.area_name} (${formatSigned(i1.scores.gap)}, ${c1}/day) vs #${r2.rank} ${r2.area_name} (${formatSigned(i2.scores.gap)}, ${c2}/day)`,
        raw_output: {
          a: { area: r1.area_name, business: r1.business_name, gap: i1.scores.gap, per_day: c1, permit: i1.permit.risk_level },
          b: { area: r2.area_name, business: r2.business_name, gap: i2.scores.gap, per_day: c2, permit: i2.permit.risk_level },
        },
        map_action: { type: "highlight_cells", h3_cells: [r1.h3_index, r2.h3_index], business_id: r1.business_id },
      }));
      const text = `#${r1.rank} ${r1.business_name} in ${r1.area_name} has gap ${formatSigned(i1.scores.gap)}, ${i1.permit.risk_level} compliance tier, and needs ${c1} customers/day. #${r2.rank} ${r2.business_name} in ${r2.area_name} has gap ${formatSigned(i2.scores.gap)}, ${i2.permit.risk_level} compliance tier, and needs ${c2} customers/day.`;
      yield {
        type: "message",
        data: {
          turn_id: turnId,
          text,
          citations: [{ step_id: step.step_id, label: step.tool }],
          flagged_numbers: [],
          origin: "template",
          suggested_prompts: suggestedPrompts,
        },
      };
      return;
    }
  }

  // 5. Default grounded spot check
  if (target) {
    const item = await mockDossier(
      {
        h3_index: target.h3_index,
        business_id: target.business_id,
        budget_inr: req.budget_inr,
        profile: req.profile,
      },
      cityId,
    );
    if (item) {
      const step = yield* emitStep("get_similar_areas", `get_similar_areas(${item.business_id}, ${shortH3(item.h3_index)})`, () => ({
        summary: `${item.comparable_areas.peer_count} peer areas avg ${formatDecimal(item.comparable_areas.peer_avg_existing)} vs ${item.scores.existing_count} mapped`,
        raw_output: {
          area: item.area_name,
          expected: item.scores.expected_count,
          existing: item.scores.existing_count,
          gap: item.scores.gap,
        },
        map_action: { type: "fly_to", target: item.centroid, zoom: 14.2 },
      }));
      const perDay = Math.ceil(requiredCustomersPerDay(item.break_even_defaults));
      const text = `For ${item.business_name} in ${item.area_name}, ${item.comparable_areas.peer_count} similar localities average ${formatDecimal(item.comparable_areas.peer_avg_existing)} shops against ${item.scores.existing_count} mapped (gap ${formatSigned(item.scores.gap)}). Default break-even is ${perDay} customers/day — try asking a stress-test question or enter field survey findings in the Field Check tab.`;
      yield {
        type: "message",
        data: {
          turn_id: turnId,
          text,
          citations: [{ step_id: step.step_id, label: step.tool }],
          flagged_numbers: [],
          origin: "template",
          suggested_prompts: suggestedPrompts,
        },
      };
      return;
    }
  }

  yield {
    type: "message",
    data: {
      turn_id: turnId,
      text: "Run a search first so we can discuss specific localities with verified numbers.",
      citations: [],
      flagged_numbers: [],
      origin: "template",
      suggested_prompts: suggestedPrompts,
    },
  };
}
