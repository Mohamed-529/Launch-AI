import type { LngLat } from "@/types/launchgrid";

/**
 * Light, transparent parsing of free-text prompts for Indian metros & INR budgets.
 * Handles `₹10L`, `10 lakhs`, `₹1.5Cr`, `INR 15 lakh`, `500k`, `₹10,00,000`, and city aliases.
 */

const UNIT_MULTIPLIER: Record<string, number> = {
  cr: 1e7,
  crore: 1e7,
  crores: 1e7,
  l: 1e5,
  lac: 1e5,
  lacs: 1e5,
  lakh: 1e5,
  lakhs: 1e5,
  m: 1e6,
  million: 1e6,
  k: 1e3,
  thousand: 1e3,
};

function parseNumber(raw: string): number {
  const trimmed = raw.replace(/[.,]$/, "");
  // 10,00,000 or 1,000,000 -> strip grouping commas
  if (/^\d{1,3}(,\d{2,3})+$/.test(trimmed)) return Number(trimmed.replace(/,/g, ""));
  return Number(trimmed.replace(/,/g, ""));
}

const WORD_UNITS: Record<string, number> = {
  one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10,
  eleven: 11, twelve: 12, fifteen: 15, twenty: 20, twentyfive: 25, thirty: 30, forty: 40,
  fifty: 50, sixty: 60, seventy: 70, eighty: 80, ninety: 90,
};
const WORD_SCALE: Record<string, number> = {
  crore: 1e7, crores: 1e7, lakh: 1e5, lakhs: 1e5, lac: 1e5, lacs: 1e5, million: 1e6, thousand: 1e3,
};

function wordsToNumber(words: string[]): number | null {
  let total = 0;
  let pending = 0;
  for (const w of words) {
    if (w in WORD_UNITS) pending += WORD_UNITS[w];
    else if (w === "hundred") {
      total += (pending || 1) * 100;
      pending = 0;
    } else if (w === "half") pending += 0.5;
    else return null;
  }
  total += pending;
  return total > 0 ? total : null;
}

const NUMBER_WORD =
  /^(one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|fifteen|twenty|thirty|forty|fifty|sixty|seventy|eighty|ninety|hundred|half)$/;

/** Budget written in words: "ten lakhs", "twenty five lakh", "half crore". */
export function parseBudgetWords(text: string): number | null {
  const tokens = text.toLowerCase().match(/[a-z]+/g) ?? [];
  for (let i = 0; i < tokens.length; i++) {
    if (!NUMBER_WORD.test(tokens[i])) continue;
    let j = i;
    while (j < tokens.length && NUMBER_WORD.test(tokens[j])) j++;
    const scale = WORD_SCALE[tokens[j] ?? ""];
    const value = scale ? wordsToNumber(tokens.slice(i, j)) : null;
    if (value) return value * scale;
    i = j;
  }
  return null;
}

/** `₹10L`, `INR 15 lakh`, `1.2Cr`, `₹10,00,000`, `ten lakhs` -> Indian Rupees. */
export function parseBudgetInr(text: string): number | null {
  const units = "crores|crore|lakhs|lakh|lacs|lac|million|thousand|cr|l|m|k";
  const withCurrency = new RegExp(`(?:₹|rs\\.?|inr)\\s*([\\d.,]+)\\s*(${units})?\\b`, "i");
  const withUnit = new RegExp(`([\\d.,]+)\\s*(${units})\\b`, "i");
  const match = text.match(withCurrency) ?? text.match(withUnit);
  if (!match) return parseBudgetWords(text);
  const value = parseNumber(match[1]);
  if (!Number.isFinite(value) || value <= 0) return parseBudgetWords(text);
  const unit = match[2]?.toLowerCase();
  if (unit) return value * UNIT_MULTIPLIER[unit];
  // Bare "₹10" means 10 lakhs; large numbers like ₹500000 are literal rupees.
  return value < 1_000 ? value * 1e5 : value;
}

const CITY_ALIASES: Record<string, string[]> = {
  chennai: ["chennai", "madras", "maa"],
  bengaluru: ["bengaluru", "bangalore", "blr"],
  hyderabad: ["hyderabad", "hyd", "secunderabad"],
  delhi: ["delhi", "new delhi", "ncr", "del"],
};
const TOWARD_WORD = /^(in|at|near|around|around|to|metro|city),?$/;
const AWAY_WORD = /^(from|except|not|outside)$/;

/** The supported Indian metro a sentence points at. */
export function parseCityId(text: string, available: string[]): string | null {
  const haystack = text.toLowerCase();
  let best: { score: number; at: number; id: string } | null = null;
  for (const id of available) {
    for (const alias of CITY_ALIASES[id] ?? [id]) {
      for (const m of haystack.matchAll(new RegExp(`(?<![a-z])${alias}(?![a-z])`, "g"))) {
        const at = m.index ?? 0;
        const prev = haystack
          .slice(Math.max(0, at - 24), at)
          .split(/[,.;!?]/)
          .pop()!
          .split(/\s+/)
          .filter(Boolean)
          .slice(-3);
        let score = 1;
        if (prev.some((w) => TOWARD_WORD.test(w))) score += 2;
        if (prev.some((w) => AWAY_WORD.test(w))) score -= 2;
        if (!best || score > best.score || (score === best.score && at > best.at)) best = { score, at, id };
      }
    }
  }
  return best && best.score > 0 ? best.id : null;
}

const OTHER_MONEY =
  /\b(rent|rental|lease|salary|income|take-home|wage|price|prices|ticket|spend|cost|costs|expense|expenses|fee|fees|deposit|permit|licence|license|loan|emi|revenue|turnover|profit|margin)\b/i;

const PLAN_OR_COMPARE =
  /\b(compare|comparison|versus|vs|simulate|scenario|plan|projection|bep|roi|break.?even)\b/i;
const AMOUNT_WITH_UNIT = /\d[\d.,]*\s*(?:crores?|lakhs?|lacs?|cr|l|m|k)\b/gi;

const CHANGE_COMMAND =
  /\b(set|change|switch|update|raise|lower|re-?run|search again)\b/i;
const BUDGET_NOUN = /\b(budget|capital|funds)\b/i;
const BUDGET_WORDS = /\b(budget|capital|funds|savings|severance|invest|investment|have)\b/i;

const CALCULATOR_INPUTS = /\b(rent|rental|price|prices|ticket|spend|margin|payback)\b/i;

export function mentionedBudget(text: string): number | null {
  const budget = parseBudgetInr(text);
  if (!budget || budget < 1e5 || OTHER_MONEY.test(text)) return null;
  if (PLAN_OR_COMPARE.test(text) || (text.match(AMOUNT_WITH_UNIT) ?? []).length >= 2) return null;
  if (BUDGET_WORDS.test(text)) return budget;
  const words = text
    .replace(/(?:₹|rs\.?|inr)?\s*\d[\d.,]*\s*[a-z]*/gi, " ")
    .split(/\s+/)
    .filter((word) => /[a-z]/i.test(word));
  return words.length <= 4 ? budget : null;
}

export function parseBudgetChange(text: string): number | null {
  if (!CHANGE_COMMAND.test(text) || !BUDGET_NOUN.test(text) || /\?\s*$/.test(text)) return null;
  return mentionedBudget(text);
}

export function asksAboutCalculatorInput(text: string): boolean {
  return CALCULATOR_INPUTS.test(text);
}

export function parseDistanceKm(text: string): number | null {
  const match = text.match(/(\d+(?:\.\d+)?)\s*km\b/i);
  if (!match) return null;
  const value = Number(match[1]);
  return Number.isFinite(value) && value > 0 ? value : null;
}

export function parseArea(
  text: string,
  areas: { name: string; position: LngLat }[],
): { name: string; position: LngLat } | null {
  const haystack = text.toLowerCase();
  let best: { name: string; position: LngLat } | null = null;
  for (const area of areas) {
    if (haystack.includes(area.name.toLowerCase()) && (!best || area.name.length > best.name.length)) {
      best = area;
    }
  }
  return best;
}

export function parseComparePair(text: string): [number, number] | null {
  if (!/compare|versus|\bvs\b/i.test(text)) return null;
  const ranks = [...text.matchAll(/#?\s*(\d)\b/g)].map((m) => Number(m[1]));
  if (ranks.length < 2 || ranks[0] === ranks[1]) return null;
  return [ranks[0] - 1, ranks[1] - 1];
}
