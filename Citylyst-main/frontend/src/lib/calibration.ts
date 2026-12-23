import { requiredCustomers, type BreakEvenInputs } from "./breakEven.ts";
import { formatDecimal, formatInr, formatInt, formatTypical } from "./format.ts";
import { localizeBusinessName, type Locale } from "./i18n.ts";
import { effectiveBasis, rankedExpected, rankedGap } from "./ranking.ts";
import type {
  BlueprintSnapshot,
  BreakEvenOverrides,
  CalibrationResult,
  CalibrationVerdict,
  FieldFindings,
  PermitRiskLevel,
  RankingBasis,
  RecommendationItem,
} from "@/types/launchgrid";

export const EMPTY_FIELD_FINDINGS: FieldFindings = {
  extra_unmapped_competitors: 0,
  closed_competitor_ids: [],
  actual_monthly_rent_inr: null,
  zoning_check: "unchecked",
  checked_items: [],
  notes: "",
};

/** Stable storage key for per-spot user overrides, field calibration, and shortlist entries. */
export function spotStorageKey(city: string, itemId: string): string {
  return `${city}:${itemId}`;
}

export function hasFieldChanges(findings: FieldFindings | undefined | null): boolean {
  if (!findings) return false;
  return (
    findings.extra_unmapped_competitors > 0 ||
    findings.closed_competitor_ids.length > 0 ||
    findings.actual_monthly_rent_inr !== null ||
    findings.zoning_check !== "unchecked" ||
    findings.checked_items.length > 0 ||
    findings.notes.trim().length > 0
  );
}

/** Every cost input a person can change, in the order the plan lists them. */
export const OVERRIDE_KEYS = [
  "initial_capital_inr",
  "monthly_rent_inr",
  "staff_monthly_inr",
  "other_monthly_costs_inr",
  "avg_ticket_inr",
  "gross_margin_pct",
  "payback_months",
  "owner_income_inr",
] as const satisfies readonly (keyof BreakEvenOverrides)[];

/** Merge default break-even assumptions with user slider edits and field-verified rent. */
export function mergeBreakEvenInputs(
  defaults: BreakEvenInputs,
  overrides?: BreakEvenOverrides | null,
  actualRentInr?: number | null,
): BreakEvenInputs {
  const meta: Record<string, string> = { ...defaults.assumptions_meta };
  const merged: BreakEvenInputs = { ...defaults, assumptions_meta: meta };
  if (overrides) {
    for (const k of OVERRIDE_KEYS) {
      const val = overrides[k];
      if (val !== undefined && val !== null && val !== (merged as Record<string, unknown>)[k]) {
        (merged as Record<string, unknown>)[k] = val;
        meta[k] = "user adjusted";
      }
    }
  }
  if (actualRentInr !== undefined && actualRentInr !== null) {
    merged.monthly_rent_inr = actualRentInr;
    meta.monthly_rent_inr = "field verified";
  }
  return merged;
}

const VERDICT_LABEL: Record<CalibrationVerdict, string> = {
  go: "Go — field numbers support moving forward",
  caution: "Proceed with caution — verify remaining items",
  reconsider: "Reconsider — field reality narrows or blocks this spot",
};

/**
 * Pure deterministic client-side mirror of `backend/app/engine.py:calibrate_spot`.
 * Gives 0 ms recalculation as the user enters field findings; live mode can also
 * request a verified LLM summary from `POST /cities/{city}/calibrate`.
 */
export function computeCalibration(
  item: RecommendationItem,
  findings: FieldFindings,
  overrides?: BreakEvenOverrides | null,
  runBasis?: RankingBasis,
  locale: Locale = "en",
): CalibrationResult {
  const basis = effectiveBasis(item, runBasis);
  const spread = item.scores.peer_spread;
  const rawExisting = Math.round(item.scores.existing_count);
  const closedCount = Math.min(rawExisting, new Set(findings.closed_competitor_ids).size);
  const extra = Math.max(0, Math.round(findings.extra_unmapped_competitors));
  const adjustedExisting = Math.max(0, rawExisting - closedCount + extra);

  const expected = item.scores.expected_count;
  const rawGap = Number(item.scores.gap.toFixed(2));
  const adjustedGap = Number((expected - adjustedExisting).toFixed(2));
  const adjMedian = spread ? Number((spread.median - adjustedExisting).toFixed(2)) : null;
  const adjQ25 = spread ? Number((spread.q25 - adjustedExisting).toFixed(2)) : null;
  const rawRanked = Number(rankedGap(item, basis).toFixed(2));
  const adjustedRanked =
    basis === "conservative" && adjQ25 !== null
      ? adjQ25
      : basis === "median" && adjMedian !== null
        ? adjMedian
        : adjustedGap;

  const effectiveBe = mergeBreakEvenInputs(item.break_even_defaults, overrides, findings.actual_monthly_rent_inr);
  const rawBe = requiredCustomers(item.break_even_defaults);
  const adjBe = requiredCustomers(effectiveBe);
  const rawPerDay = Math.ceil(rawBe.perDay);
  const adjPerDay = Math.ceil(adjBe.perDay);
  const pop = Math.round(effectiveBe.catchment_population);
  const adjShare = pop > 0 ? Number(adjBe.sharePct.toFixed(2)) : null;

  const typical = formatTypical(rankedExpected(item, basis));
  const reasons: string[] = [];
  let blockers = 0;
  let cautions = 0;

  if (findings.zoning_check === "restricted") {
    blockers += 1;
    reasons.push(
      "Master Plan zoning check marked this spot as restricted — do not sign a lease without formal municipal clearance.",
    );
  } else if (findings.zoning_check === "allowed") {
    reasons.push("Master Plan commercial zoning confirmed as allowed during field verification.");
  } else {
    cautions += 1;
    reasons.push("Master Plan land-use zoning on the city planning portal has not been confirmed yet.");
  }

  if (extra > 0 || closedCount > 0) {
    if (adjustedRanked <= 0) {
      blockers += 1;
      reasons.push(
        `You counted ${adjustedExisting} active rivals (${rawExisting} on the map); similar areas have about ${typical}. The market here is already served.`,
      );
    } else if (adjustedRanked < 0.75) {
      cautions += 1;
      reasons.push(
        `You counted ${adjustedExisting} active rivals (${rawExisting} on the map), close to what similar areas have (about ${typical}). The margin is thin.`,
      );
    } else {
      reasons.push(
        `With ${adjustedExisting} active rivals, this spot still has fewer than similar areas (about ${typical}).`,
      );
    }
  } else if (adjustedRanked <= 0) {
    blockers += 1;
    reasons.push(`${adjustedExisting} rivals are already here, as many as similar areas or more (about ${typical}).`);
  } else if (adjustedRanked < 0.75) {
    cautions += 1;
    reasons.push(
      `The difference with similar areas is thin (${adjustedExisting} here, about ${typical} there): one unmapped rival would close it.`,
    );
  }

  const rentChanged = effectiveBe.monthly_rent_inr !== item.break_even_defaults.monthly_rent_inr;
  if (rentChanged || adjPerDay !== rawPerDay) {
    const moved = adjPerDay !== rawPerDay;
    reasons.push(
      `${rentChanged ? `At ${formatInr(effectiveBe.monthly_rent_inr)}/mo rent` : "With the figures you changed"}, break-even ${moved ? `shifts from ${rawPerDay} to` : "stays at"} ${adjPerDay} customers/day` +
        (adjShare !== null ? ` (${formatDecimal(adjShare, 2)}% of ${formatInt(pop)} nearby residents).` : "."),
    );
  }

  if (adjShare !== null && adjShare > 4.0) {
    blockers += 1;
    reasons.push(
      `Needing ${adjPerDay} customers/day (${formatDecimal(adjShare, 2)}% of residents within ${Math.round(item.catchment_radius_m)} m) is steep for a new MSME.`,
    );
  } else if (adjShare !== null && adjShare > 2.0) {
    cautions += 1;
    reasons.push(
      `Target of ${adjPerDay} customers/day (${formatDecimal(adjShare, 2)}% of nearby residents) needs strong street visibility or tighter costs.`,
    );
  }

  if (item.user_fit.level !== "good_fit") {
    cautions += 1;
    reasons.push(
      `Personal fit is ${item.user_fit.level.replace("_", " ")} — account for skill, time, or licensing conditions.`,
    );
  }

  const verdict: CalibrationVerdict = blockers > 0 ? "reconsider" : cautions > 0 ? "caution" : "go";
  const label = VERDICT_LABEL[verdict];
  const displayName = localizeBusinessName(item.business_id, item.business_name, locale);
  const synthText =
    `Field calibration for ${displayName} in ${item.area_name}: ${label}. ` +
    `With ${adjustedExisting} active competitors (${rawExisting} mapped, +${extra} unmapped, −${closedCount} closed) ` +
    `where similar areas have about ${typical}. ` +
    `At ${formatInr(effectiveBe.monthly_rent_inr)}/month rent, this requires about ${adjPerDay} customers per day` +
    (adjShare !== null ? ` (${formatDecimal(adjShare, 2)}% of ${formatInt(pop)} nearby residents).` : ".");

  return {
    h3_index: item.h3_index,
    business_id: item.business_id,
    area_name: item.area_name,
    raw_existing: rawExisting,
    closed_mapped_count: closedCount,
    extra_unmapped_competitors: extra,
    adjusted_existing: adjustedExisting,
    expected_count: Number(expected.toFixed(2)),
    raw_gap: rawGap,
    adjusted_gap: adjustedGap,
    ranking_basis: basis,
    raw_ranked_gap: rawRanked,
    adjusted_ranked_gap: adjustedRanked,
    adjusted_gap_median: adjMedian,
    adjusted_gap_q25: adjQ25,
    effective_rent_inr: effectiveBe.monthly_rent_inr,
    raw_customers_per_day: rawPerDay,
    adjusted_customers_per_day: adjPerDay,
    catchment_population: pop,
    adjusted_share_pct: adjShare,
    zoning_check: findings.zoning_check,
    verdict,
    verdict_label: label,
    reasons,
    synthesis: {
      text: synthText,
      citations: [{ step_id: "calibration", label: "Field calibration math" }],
      flagged_numbers: [],
      origin: "template",
    },
  };
}

export interface LaunchPhase {
  window: string;
  title: string;
  steps: string[];
}

const COMPLIANCE_STEP_BY_RISK: Record<PermitRiskLevel, string> = {
  low: "Complete free Udyam MSME Registration on udyamregistration.gov.in under NIC 2008 and obtain the State Shops & Establishment registration.",
  medium_low:
    "Complete Udyam MSME Registration on udyamregistration.gov.in, Shops & Establishment registration, and applicable municipal Trade Licence / FSSAI Basic Registration.",
  medium_high:
    "Complete Udyam Registration, municipal Trade Licence, and sector clearance (FSSAI State Licence / SPCB Consent to Establish) before opening doors.",
  high: "Complete Udyam Registration and obtain mandatory statutory licence approval (e.g., State Drug Control Form 20/21 with PCI registered pharmacist) prior to commercial operation.",
};

/** Build a concrete 30-day Indian MSME field + compliance launch roadmap tailored to the spot. */
export function buildLaunchRoadmap(
  item: RecommendationItem,
  customersPerDay: number,
  calibration?: CalibrationResult | null,
  _locale: Locale = "en",
  ownPremises = false,
): LaunchPhase[] {
  const radius = Math.round(item.catchment_radius_m);
  const zoningDone = calibration?.zoning_check === "allowed";
  const permitSteps = [
    `Prepare Aadhaar, PAN, active email/mobile, bank details, and rent agreement/ownership proof for NIC 2008 ${item.permit.nic_code} (${item.permit.nic_title}).`,
    COMPLIANCE_STEP_BY_RISK[item.permit.risk_level],
    ...item.permit.special_requirements.map((r) => `Special requirement: ${r.text}`),
  ];

  return [
    {
      window: "Days 1–7",
      title: ownPremises ? "Ground-truth survey & premises check" : "Ground-truth survey & lease check",
      steps: [
        `Walk the ${radius} m radius around ${item.area_name} during both weekday peak and weekend hours to count unmapped neighbourhood rivals.`,
        zoningDone
          ? `Master Plan zoning already confirmed as allowed — keep a screenshot of your planning portal check with the ${ownPremises ? "property papers" : "lease file"}.`
          : `Check parcel land-use zoning on the city Master Plan portal (${item.permit.zoning_portal_url}) before ${ownPremises ? "you start the fit-out" : "paying any security deposit"}.`,
        ownPremises
          ? "Check that your place is ready: water supply, 3-phase power load, drainage, and two-wheeler parking."
          : "Compare quotes from 2–3 nearby shopfronts, verifying water supply, electricity load, drainage, and two-wheeler parking.",
      ],
    },
    {
      window: "Days 8–16",
      title: `India MSME compliance (NIC 2008 ${item.permit.nic_code})`,
      steps: permitSteps,
    },
    {
      window: "Days 17–30",
      title: "Setup, cash buffer & soft launch",
      steps: [
        "Reserve at least 3 months of monthly operating costs as working-capital buffer before spending on fit-out.",
        `Track daily customer count against your reverse break-even benchmark of ${customersPerDay} customers/day (this is a target, not a forecast).`,
        "Launch locally with street signage, Google Business Profile listing, UPI QR setup, and intro promos targeting nearby demand anchors.",
      ],
    },
  ];
}

/* ------------------------------------------------------------------ Blueprint snapshot storage */
const BLUEPRINT_PREFIX = "launchgrid.blueprint.";
const BLUEPRINT_LATEST_KEY = "launchgrid.blueprint.latest";

export function saveBlueprintSnapshot(snapshot: BlueprintSnapshot): string {
  try {
    const raw = JSON.stringify(snapshot);
    window.localStorage.setItem(`${BLUEPRINT_PREFIX}${snapshot.id}`, raw);
    window.localStorage.setItem(BLUEPRINT_LATEST_KEY, snapshot.id);
  } catch {
    // Storage quota or private mode: caller still navigates and handles missing state gracefully.
  }
  return snapshot.id;
}

export function loadBlueprintSnapshot(id?: string | null): BlueprintSnapshot | null {
  try {
    const targetId = id || window.localStorage.getItem(BLUEPRINT_LATEST_KEY);
    if (!targetId) return null;
    const raw = window.localStorage.getItem(`${BLUEPRINT_PREFIX}${targetId}`);
    if (!raw) return null;
    return JSON.parse(raw) as BlueprintSnapshot;
  } catch {
    return null;
  }
}
