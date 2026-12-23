import { api, IS_FIXTURE } from "@/lib/api/client";
import { CITIES } from "@/lib/city";
import { formatIdr } from "@/lib/format";
import { localizeBusinessShortName } from "@/lib/i18n";
import { parseArea, parseBudgetIdr, parseCityId, parseDistanceKm } from "@/lib/query";
import type { IntentGoal, IntentResult, LngLat, NearAnchorType } from "@/types/citylyst";

/**
 * Free-text understanding for "Masukkan modal dan kota tujuanmu". The backend reads the sentence
 * (budget in digits or words, city, kecamatan/kelurahan, business wishes, goals, profile hints); this
 * falls back to the small local parser when the backend is unreachable or in fixture mode, so the
 * prompt box never becomes a dead end.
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
    budget_idr: parseBudgetIdr(text),
    area: area ? { name: area.name, kind: "kelurahan", position: area.position } : null,
    max_distance_km: parseDistanceKm(text),
    business_ids: [],
    excluded_business_ids: [],
    sectors: [],
    goals: [],
    profile: {},
  };
}

const GOAL_LABELS: Record<IntentGoal, [string, string]> = {
  long_term: ["long-term", "jangka panjang"],
  fast_payback: ["fast payback", "cepat balik modal"],
  side_income: ["side business", "usaha sampingan"],
  passive: ["hands-off", "pasif"],
  full_time: ["full-time", "fokus penuh"],
  beginner: ["first business", "pemula"],
  low_risk: ["low risk", "risiko rendah"],
  high_risk: ["higher risk ok", "berani risiko"],
};

const SECTOR_LABELS: Record<string, [string, string]> = {
  kuliner: ["food & drink", "kuliner"],
  otomotif: ["automotive", "otomotif"],
  kecantikan: ["beauty & grooming", "kecantikan"],
  pendidikan: ["education", "pendidikan"],
  kesehatan: ["health", "kesehatan"],
  retail: ["retail", "dagang"],
};

/** Short chips that show what was understood, so the person can check it before the run. */
/** "near a campus" / "dekat kampus" for the "dekat <kind of place>" condition. */
export const NEAR_ANCHOR_LABELS: Record<NearAnchorType, [string, string]> = {
  campus: ["near a campus", "dekat kampus"],
  school: ["near a school", "dekat sekolah"],
  market: ["near a market", "dekat pasar"],
  mall: ["near a mall", "dekat mal"],
  office: ["near offices", "dekat perkantoran"],
  station: ["near a station", "dekat stasiun / terminal"],
  hospital: ["near a hospital", "dekat rumah sakit"],
};

export function intentNotes(
  intent: IntentResult,
  locale: "en" | "id",
  bizName: (id: string) => string,
): string[] {
  const pick = (pair: [string, string]) => (locale === "id" ? pair[1] : pair[0]);
  const notes: string[] = [];
  if (intent.budget_range && intent.budget_range.length === 2) {
    notes.push(`${formatIdr(intent.budget_range[0])}–${formatIdr(intent.budget_range[1])}`);
  } else if (intent.budget_idr) {
    notes.push(formatIdr(intent.budget_idr));
  }
  if (intent.city_id && intent.city_source === "text") notes.push(CITIES[intent.city_id]?.label ?? intent.city_id);
  if (intent.area) notes.push(pick([`near ${intent.area.name}`, `dekat ${intent.area.name}`]));
  if (intent.max_distance_km) notes.push(pick([`max ${intent.max_distance_km} km`, `maks ${intent.max_distance_km} km`]));
  if (intent.near_anchor_type) notes.push(pick(NEAR_ANCHOR_LABELS[intent.near_anchor_type]));
  if (intent.sectors.length > 0) {
    for (const sector of intent.sectors) notes.push(pick(SECTOR_LABELS[sector] ?? [sector, sector]));
  } else {
    for (const id of intent.business_ids) notes.push(bizName(id));
  }
  if (intent.unscored_business && !intent.unscored_business.covered_by) {
    notes.push(pick([`no data: ${intent.unscored_business.term}`, `belum ada data: ${intent.unscored_business.term}`]));
  }
  for (const id of intent.excluded_business_ids) notes.push(pick([`not ${bizName(id)}`, `bukan ${bizName(id)}`]));
  for (const goal of intent.goals) notes.push(pick(GOAL_LABELS[goal]));
  return notes;
}

/* ----------------------------------------------------------- cross-city launch */

const PENDING_KEY = "citylyst.pendingLaunch";
const PENDING_TTL_MS = 10 * 60 * 1000;

export interface PendingLaunch {
  city: string;
  text: string;
  intent: IntentResult;
  savedAt: number;
}

/**
 * A prompt that names another city reloads the app in that city (every cache and store starts clean),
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
export function noBudgetNotice(locale: "en" | "id", budgetIdr: number): string {
  return locale === "id"
    ? `Modal tidak disebut, jadi dipakai ${formatIdr(budgetIdr)} sebagai titik awal. Ubah di kolom Modal untuk hasil yang pas.`
    : `No budget was mentioned, so ${formatIdr(budgetIdr)} is used as a starting point. Change it in the Budget field.`;
}

/** Said when the text names a business without scores of its own, so it is never dropped in silence. */
export function unscoredBusinessNotice(
  locale: "en" | "id",
  unscored: NonNullable<IntentResult["unscored_business"]>,
): string {
  const { term, covered_by: coveredBy } = unscored;
  if (coveredBy) {
    const shown = localizeBusinessShortName(coveredBy, coveredBy, locale).toLowerCase();
    return locale === "id"
      ? `Di data kami, "${term}" dihitung sebagai ${shown}, jadi itu yang ditampilkan.`
      : `Our data counts "${term}" under ${shown}, so that is what you see here.`;
  }
  return locale === "id"
    ? `Belum ada data yang cukup untuk "${term}", jadi kami tidak menilainya. Yang tampil adalah usaha lain yang datanya ada.`
    : `There is not enough data on "${term}" to score it, so we did not. These are other businesses we do have data for.`;
}

/** Everything a prompt needs said back to the person, or null when it was understood in full. */
export function intentNotice(locale: "en" | "id", intent: IntentResult, budgetIdr: number): string | null {
  const parts = [
    intent.unscored_business ? unscoredBusinessNotice(locale, intent.unscored_business) : null,
    intent.budget_idr ? null : noBudgetNotice(locale, budgetIdr),
  ].filter(Boolean);
  return parts.length > 0 ? parts.join(" ") : null;
}

/** Answer in the language the person wrote in, when the sentence is clear about it. */
export function followIntentLanguage(
  intent: IntentResult,
  store: { locale: "en" | "id"; setLocale: (locale: "en" | "id") => void },
): void {
  if (intent.language && intent.language !== store.locale) store.setLocale(intent.language);
}

/** Said when a prompt names a city the app has no data for yet. */
export function unsupportedCityNotice(locale: "en" | "id", city: string): string {
  const available = Object.values(CITIES)
    .map((c) => c.label)
    .join(", ");
  return locale === "id"
    ? `Data untuk ${city} belum tersedia. Kota yang tersedia: ${available}.`
    : `There is no data for ${city} yet. Available cities: ${available}.`;
}
