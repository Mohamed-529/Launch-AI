import type { LngLat, NearAnchorType, UserProfile } from "@/types/launchgrid";

/**
 * What the person told the app about their plan: budget, profile (own premises and rent included), the area and
 * the businesses they asked for. Switching city reloads the page, and that used to wipe all of it.
 *
 * Kept in sessionStorage, not localStorage: it follows this tab through modes, pages and cities, and a new visit
 * or another person on the same computer starts clean.
 */
export interface StoredScenario {
  city: string;
  budgetInr: number;
  queryText: string;
  profile: UserProfile;
  maxDistanceKm: number;
  nearAnchorType: NearAnchorType | null;
  home: LngLat | null;
  homeLabel: string | null;
  alsoNear: LngLat[];
  preferredBusinessIds: string[];
  excludedBusinessIds: string[];
  findBusinessId: string | null;
  desertBusinessId: string | null;
}

const KEY = "launchgrid.scenario.v1";

export function saveScenario(scenario: StoredScenario): void {
  try {
    window.sessionStorage.setItem(KEY, JSON.stringify(scenario));
  } catch {
    // storage disabled: the scenario still lives as long as the page does
  }
}

/**
 * The stored scenario for `city`. The pin and the sentence belong to the city they were given in, so in another
 * one they are dropped; budget, profile and wishes carry over.
 */
export function scenarioForCity(stored: StoredScenario, city: string): Partial<StoredScenario> {
  const { city: from, home, homeLabel, alsoNear, queryText, ...rest } = stored;
  return from === city ? { ...rest, home, homeLabel, alsoNear, queryText } : rest;
}

export function loadScenario(city: string): Partial<StoredScenario> | null {
  try {
    const raw = window.sessionStorage.getItem(KEY);
    if (!raw) return null;
    const stored = JSON.parse(raw) as StoredScenario;
    if (!stored || typeof stored.budgetInr !== "number" || !stored.profile) return null;
    return scenarioForCity(stored, city);
  } catch {
    return null;
  }
}
