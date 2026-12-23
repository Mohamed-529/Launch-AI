import { api, IS_FIXTURE } from "@/lib/api/client";
import { CITIES } from "@/lib/city";
import { formatInr } from "@/lib/format";
import { localizeBusinessShortName } from "@/lib/i18n";
import { parseArea, parseBudgetInr, parseCityId, parseDistanceKm } from "@/lib/query";
import type { IntentGoal, IntentResult, LngLat, Locale, NearAnchorType } from "@/types/launchgrid";

/**
 * Free-text understanding for the natural-language budget & metro prompt. The backend reads the sentence
 * (budget in INR Lakhs/Crores or words, metro, zone/ward, business wishes, goals, profile hints); this
 * falls back to the local parser when the backend is unreachable or in fixture mode.
 */
export async function readIntent(
  text: string,
  cityId: string,
  areas?: { name: string; position: LngLat }[],
): Promise<IntentResult> {
  if (!IS_FIXTURE) {
    try {
      return await api.parseIntent(text, cityId);
    } catch {
      // fall through to the local parser
    }
  }
  return localIntent(text, cityId, areas ?? []);
}

export function localIntent(text: string, cityId: string, areas: { name: string; position: LngLat }[]): IntentResult {
  const named = parseCityId(text, Object.keys(CITIES));
  const city = named ?? cityId;
  const area = city === cityId ? parseArea(text, areas) : null;
  return {
    city_id: city,
    city_source: named ? "text" : "default",
    budget_inr: parseBudgetInr(text),
    area: area ? { name: area.name, kind: "ward", position: area.position } : null,
    max_distance_km: parseDistanceKm(text),
    business_ids: [],
    excluded_business_ids: [],
    sectors: [],
    goals: [],
    profile: {},
  };
}

const GOAL_LABELS: Record<IntentGoal, string> = {
  long_term: "long-term",
  fast_payback: "fast payback",
  side_income: "side business",
  passive: "hands-off",
  full_time: "full-time",
  beginner: "first business",
  low_risk: "low risk",
  high_risk: "higher risk ok",
};

const SECTOR_LABELS: Record<string, string> = {
  food_beverage: "food & drink",
  automotive: "automotive",
  beauty: "beauty & grooming",
  education: "education",
  health: "health",
  retail: "retail",
};

/** "near a campus" labels for the proximity condition. */
export const NEAR_ANCHOR_LABELS: Record<NearAnchorType, string> = {
  campus: "near a campus",
  school: "near a school",
  market: "near a market",
  mall: "near a mall",
  office: "near offices / IT park",
  station: "near a metro / rail station",
  hospital: "near a hospital",
};

export function intentNotes(
  intent: IntentResult,
  _locale: Locale,
  bizName: (id: string) => string,
): string[] {
  const notes: string[] = [];
  if (intent.budget_range && intent.budget_range.length === 2) {
    notes.push(`${formatInr(intent.budget_range[0])}–${formatInr(intent.budget_range[1])}`);
  } else if (intent.budget_inr) {
    notes.push(formatInr(intent.budget_inr));
  }
  if (intent.city_id && intent.city_source === "text") notes.push(CITIES[intent.city_id]?.label ?? intent.city_id);
  if (intent.area) notes.push(`near ${intent.area.name}`);
  if (intent.max_distance_km) notes.push(`max ${intent.max_distance_km} km`);
  if (intent.near_anchor_type) notes.push(NEAR_ANCHOR_LABELS[intent.near_anchor_type]);
  if (intent.sectors.length > 0) {
    for (const sector of intent.sectors) notes.push(SECTOR_LABELS[sector] ?? sector);
  } else {
    for (const id of intent.business_ids) notes.push(bizName(id));
  }
  if (intent.unscored_business && !intent.unscored_business.covered_by) {
    notes.push(`no data: ${intent.unscored_business.term}`);
  }
  for (const id of intent.excluded_business_ids) notes.push(`not ${bizName(id)}`);
  for (const goal of intent.goals) notes.push(GOAL_LABELS[goal]);
  return notes;
}

/* ----------------------------------------------------------- cross-city launch */

const PENDING_KEY = "launchgrid.pendingLaunch";
const PENDING_TTL_MS = 10 * 60 * 1000;

export interface PendingLaunch {
  city: string;
  text: string;
  intent: IntentResult;
  savedAt: number;
}

/**
 * A prompt that names another metro reloads the app in that metro (every cache and store starts clean),
 * so the understood inputs ride across the reload in sessionStorage and the workspace picks them up.
 */
export function savePendingLaunch(city: string, text: string, intent: IntentResult): void {
  try {
    const entry: PendingLaunch = { city, text, intent, savedAt: Date.now() };
    window.sessionStorage.setItem(PENDING_KEY, JSON.stringify(entry));
  } catch {
    // storage disabled: the workspace still opens in the right city, just without the prefill
  }
}

export function takePendingLaunch(city: string): PendingLaunch | null {
  try {
    const raw = window.sessionStorage.getItem(PENDING_KEY);
    if (!raw) return null;
    window.sessionStorage.removeItem(PENDING_KEY);
    const entry = JSON.parse(raw) as PendingLaunch;
    if (entry.city !== city || Date.now() - entry.savedAt > PENDING_TTL_MS) return null;
    return entry;
  } catch {
    return null;
  }
}

/** Said when a prompt names no budget: the run still goes ahead, on the budget already in the form. */
export function noBudgetNotice(_locale: Locale, budgetInr: number): string {
  return `No budget was mentioned, so ${formatInr(budgetInr)} is used as a starting point. Change it in the Budget field.`;
}

/** Said when the text names a business without scores of its own, so it is never dropped in silence. */
export function unscoredBusinessNotice(
  locale: Locale,
  unscored: NonNullable<IntentResult["unscored_business"]>,
): string {
  const { term, covered_by: coveredBy } = unscored;
  if (coveredBy) {
    const shown = localizeBusinessShortName(coveredBy, coveredBy, locale).toLowerCase();
    return `Our data counts "${term}" under ${shown}, so that is what you see here.`;
  }
  return `There is not enough data on "${term}" to score it, so we did not. These are other businesses we do have data for.`;
}

/** Everything a prompt needs said back to the person, or null when it was understood in full. */
export function intentNotice(locale: Locale, intent: IntentResult, budgetInr: number): string | null {
  const parts = [
    intent.unscored_business ? unscoredBusinessNotice(locale, intent.unscored_business) : null,
    intent.budget_inr ? null : noBudgetNotice(locale, budgetInr),
  ].filter(Boolean);
  return parts.length > 0 ? parts.join(" ") : null;
}

/** No-op in English-only LaunchGrid; retained for caller compatibility. */
export function followIntentLanguage(_intent: IntentResult, _store?: unknown): void {
  // LaunchGrid operates exclusively in English.
}

/** Said when a prompt names a city the app has no data for yet. */
export function unsupportedCityNotice(_locale: Locale, city: string): string {
  const available = Object.values(CITIES)
    .map((c) => c.label)
    .join(", ");
  return `There is no data for ${city} yet. Available cities: ${available}.`;
}
