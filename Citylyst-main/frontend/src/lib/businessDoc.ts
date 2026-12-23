import type { BreakEvenInputs } from "./breakEven.ts";
import { OVERRIDE_KEYS } from "./calibration.ts";
import { formatDecimal } from "./format.ts";
import type { BreakEvenOverrides, BusinessPlan, DocumentSectionId, PlanOverrides } from "@/types/citylyst";

/**
 * Pure helpers for the business-plan document: which sections show and in what order, the plan inputs
 * the document starts from, and the export file name. Kept free of React and the store so they test alone.
 */

export const DOC_SECTIONS: DocumentSectionId[] = [
  "opportunity",
  "plan",
  "finance",
  "competitors",
  "strategy",
  "advisor",
  "field",
  "roadmap",
  "sources",
];

/** Plan inputs a revision may change: the same keys the sliders and the survey use. */
export const PLAN_KEYS = OVERRIDE_KEYS;

export type SectionMap = Record<DocumentSectionId, boolean>;

/** Every section on except the strategy, which appears once someone asks for one. */
export function defaultSections(): SectionMap {
  return {
    opportunity: true,
    plan: true,
    competitors: true,
    finance: true,
    strategy: false,
    advisor: true,
    field: true,
    roadmap: true,
    sources: true,
  };
}

export function resolveSections(saved?: Partial<Record<string, boolean>> | null): SectionMap {
  const out = defaultSections();
  for (const id of DOC_SECTIONS) {
    const v = saved?.[id];
    if (typeof v === "boolean") out[id] = v;
  }
  return out;
}

/**
 * Section numbers for the printed headings: only sections that are switched on *and* have content get a
 * number, so hiding one never leaves a gap ("1, 2, 4").
 */
export function sectionNumbers(
  sections: SectionMap,
  hasContent: Partial<Record<DocumentSectionId, boolean>> = {},
): Partial<Record<DocumentSectionId, number>> {
  const out: Partial<Record<DocumentSectionId, number>> = {};
  let n = 0;
  for (const id of DOC_SECTIONS) {
    if (sections[id] && hasContent[id] !== false) out[id] = ++n;
  }
  return out;
}

/**
 * The plan inputs a document starts from: the person's break-even sliders, with a field-verified rent
 * taking precedence over the slider rent (the same order `mergeBreakEvenInputs` uses).
 */
export function planOverridesFrom(
  sliders?: BreakEvenOverrides | null,
  fieldRentIdr?: number | null,
): PlanOverrides {
  const out: PlanOverrides = {};
  for (const key of PLAN_KEYS) {
    const v = sliders?.[key];
    if (typeof v === "number" && Number.isFinite(v)) out[key] = v;
  }
  if (typeof fieldRentIdr === "number" && Number.isFinite(fieldRentIdr)) out.monthly_rent_idr = fieldRentIdr;
  return out;
}

/** Only the set, finite plan keys: what the revision endpoint accepts. */
export function overridesForRequest(overrides?: PlanOverrides | Record<string, number | null | undefined> | null) {
  const out: Record<string, number> = {};
  if (!overrides) return out;
  for (const key of PLAN_KEYS) {
    const v = (overrides as Record<string, number | null | undefined>)[key];
    if (typeof v === "number" && Number.isFinite(v)) out[key] = v;
  }
  return out;
}

/**
 * Break-even inputs with the document's plan overrides on top. A value that differs from the merged
 * slider/field input is marked "user adjusted"; an unchanged one keeps its original source tag.
 */
export function applyPlanOverrides(inputs: BreakEvenInputs, overrides?: PlanOverrides | null): BreakEvenInputs {
  if (!overrides) return inputs;
  const meta: Record<string, string> = { ...inputs.assumptions_meta };
  const out = { ...inputs, assumptions_meta: meta } as BreakEvenInputs;
  for (const key of PLAN_KEYS) {
    const v = overrides[key];
    if (typeof v !== "number" || !Number.isFinite(v)) continue;
    if ((out as Record<string, unknown>)[key] !== v) {
      (out as Record<string, unknown>)[key] = v;
      meta[key] = "user adjusted";
    }
  }
  return out;
}

/**
 * The inputs a chat plan used that the person set themselves (marked "user" by the backend), read back
 * from the plan figures, so a document made from that chat answer starts from the very same numbers.
 */
export function overridesFromPlan(plan: BusinessPlan): PlanOverrides {
  const values: Record<(typeof PLAN_KEYS)[number], number> = {
    initial_capital_idr: plan.capital.total_idr,
    monthly_rent_idr: plan.monthly_costs.rent_idr,
    staff_monthly_idr: plan.monthly_costs.staff_idr ?? 0,
    other_monthly_costs_idr: plan.monthly_costs.other_idr,
    owner_income_idr: plan.monthly_costs.owner_income_idr,
    avg_ticket_idr: plan.unit_economics.avg_ticket_idr,
    gross_margin_pct: plan.unit_economics.gross_margin_pct,
    payback_months: plan.break_even.payback_months_target,
  };
  const out: PlanOverrides = {};
  for (const key of PLAN_KEYS) {
    if (plan.assumptions_meta[key] === "user") out[key] = values[key];
  }
  return out;
}

/** Payback months for display: a horizon past five years reads as "> 60", not "960". */
export function paybackLabel(months: number | null, unit: string): string {
  if (months === null || !Number.isFinite(months)) return "—";
  if (months > 60) return `> 60 ${unit}`;
  return `${Number.isInteger(months) ? months : formatDecimal(months)} ${unit}`;
}

const CITY_PREFIX = /^(kota|kabupaten|kab\.?|city of)\s+/i;

/** "Laundry (kiloan)" → "Laundry", "coffee shop" → "Coffee-Shop", "Kota Malang" → "Malang". ASCII only. */
export function asciiSlug(text: string): string {
  return text
    .replace(/\(.*?\)/g, " ")
    .replace(CITY_PREFIX, "")
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/[^A-Za-z0-9]+/g, " ")
    .trim()
    .split(/\s+/)
    .filter(Boolean)
    .map((w) => w.charAt(0).toUpperCase() + w.slice(1))
    .join("-");
}

/**
 * The print/PDF file name: `Business-Plan-Laundry-Lumajang` when the document carries the plan figures,
 * `Business-Analysis-…` when it is the location analysis alone. Browsers use the page title as the PDF name.
 */
export function documentFileName(opts: {
  isPlan: boolean;
  businessName: string;
  cityLabel: string;
  locale?: "en" | "id";
}): string {
  const kind =
    opts.locale === "id"
      ? opts.isPlan
        ? "Rencana-Bisnis"
        : "Analisis-Lokasi"
      : opts.isPlan
        ? "Business-Plan"
        : "Business-Analysis";
  const parts = [kind, asciiSlug(opts.businessName), asciiSlug(opts.cityLabel)].filter(Boolean);
  return parts.join("-");
}
