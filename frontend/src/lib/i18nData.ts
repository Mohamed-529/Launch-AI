import type { Locale, PermitRiskLevel, RankingBasis, SurveyChecklistItem } from "@/types/launchgrid";

/**
 * Clean English-only display helpers for backend-originated domain strings.
 * LaunchGrid operates exclusively in English with Indian compliance, INR, and geospatial terms.
 */

export const BUSY_AREA_FACTOR = "Busy area nearby";

export function localizeCategoryName(name: string, _locale: Locale = "en"): string {
  return name;
}

export function localizeAnchorType(kind: string, _locale: Locale = "en"): string {
  const map: Record<string, string> = {
    campus: "Campus",
    school: "School",
    hospital: "Hospital",
    clinic: "Clinic",
    health_centre: "Primary health centre",
    market: "Market",
    mall: "Mall",
    office: "Office / IT park",
    station: "Metro / rail station",
    hotel: "Hotel",
    attraction: "Attraction",
  };
  return map[kind] ?? kind;
}

export function localizeRankingBasisName(basis: RankingBasis | string, _locale: Locale = "en"): string {
  if (basis === "opportunity") return "Opportunity Score";
  if (basis === "viability") return "Demand Score";
  return String(basis);
}

export function localizeLicenseSummary(
  summary: string,
  _riskLevel?: PermitRiskLevel,
  _locale: Locale = "en",
): string {
  return summary;
}

export function localizeSpecialRequirement(text: string, _locale: Locale = "en"): string {
  return text;
}

export function localizeConfidenceReason(reason: string, _locale: Locale = "en"): string {
  return reason;
}

export function localizeFitReason(reason: string, _locale: Locale = "en"): string {
  return reason;
}

export function localizeUserFitReason(reason: string, _locale: Locale = "en"): string {
  return reason;
}

export function localizeRiskText(risk: string, _locale: Locale = "en"): string {
  return risk;
}

export function localizeRisk(risk: string, _locale: Locale = "en"): string {
  return risk;
}

export function localizeFactor(
  factor: string,
  valueLabel: string,
  _locale: Locale = "en",
): { factor: string; valueLabel: string } {
  return { factor, valueLabel };
}

export function localizeTopFactor(
  factor: string,
  valueLabel: string,
  _locale: Locale = "en",
): { factor: string; valueLabel: string } {
  return { factor, valueLabel };
}

export function localizeAvoidNote(note: string, _locale: Locale = "en"): string {
  return note;
}

export function localizeSaturatedNote(note: string, _locale: Locale = "en"): string {
  return note;
}

export function localizeRankingNote(
  note: string,
  _basis?: RankingBasis,
  _locale: Locale = "en",
): string {
  return note;
}

export function localizeRanking(
  label: string,
  note: string,
  _locale: Locale = "en",
): { label: string; note: string } {
  return { label, note };
}

export function inrInText(text: string): number | null {
  const lakh = text.match(/₹\s*([0-9]+(?:[.,][0-9]+)?)\s*(?:L|lakh|lakhs)\b/i);
  if (lakh) return Math.round(Number(lakh[1].replace(",", ".")) * 100_000);
  const crore = text.match(/₹\s*([0-9]+(?:[.,][0-9]+)?)\s*(?:Cr|crore|crores)\b/i);
  if (crore) return Math.round(Number(crore[1].replace(",", ".")) * 10_000_000);
  const plain = text.match(/₹\s*([0-9][0-9,]*)/);
  if (plain) return Number(plain[1].replace(/,/g, ""));
  return null;
}

export function localizeEmptyText(text: string, _locale: Locale = "en"): string {
  return text;
}

export function localizeChecklistItem(task: SurveyChecklistItem, _locale: Locale = "en"): SurveyChecklistItem {
  return task;
}

export function localizeChecklistTitle(title: string, _locale: Locale = "en"): string {
  return title;
}

export function localizeChecklistDetail(detail: string, _locale: Locale = "en"): string {
  return detail;
}

export function localizeCalibrationReason(reason: string, _locale: Locale = "en"): string {
  return reason;
}

export function localizeCompareCitiesNote(note: string, _locale: Locale = "en"): string {
  return note;
}

export function localizeReadinessReason(reason: string, _locale: Locale = "en"): string {
  return reason;
}

export function localizeSourceProvides(provides: string, _locale: Locale = "en"): string {
  return provides;
}

export function localizeSourceLicense(license: string, _locale: Locale = "en"): string {
  return license;
}

export function localizeHoldoutSeriesLabel(
  _key: "model" | "population" | "activity" | "random",
  fallback: string,
  _locale: Locale = "en",
): string {
  return fallback;
}

export function localizeHoldoutScope(scope: string, _locale: Locale = "en"): string {
  return scope;
}

export function localizeHoldoutNote(note: string, _locale: Locale = "en"): string {
  return note;
}

export function localizeMoney(text: string): string {
  return text;
}

export function localizeLimitation(text: string, _locale: Locale = "en"): string {
  return text;
}

export function localizeStepLabel(label: string, _locale: Locale = "en"): string {
  return label;
}

export function localizeStepSummary(summary: string | undefined, _locale: Locale = "en"): string {
  return summary ?? "";
}

export function localizeCityName(name: string, _locale: Locale = "en"): string {
  return name;
}

export function localizeSearchKind(kind: string, _locale: Locale = "en"): string {
  const map: Record<string, string> = {
    zone: "Zone",
    ward: "Ward",
    area: "Locality",
    campus: "Campus",
    hospital: "Hospital",
    market: "Market",
    mall: "Mall",
    office: "Office / IT Park",
    station: "Metro / Rail",
  };
  return map[kind] ?? kind;
}
