import type { LngLat } from "@/types/citylyst";

/**
 * Light, transparent parsing of the free-text prompt. In live mode the agent
 * does the real language understanding; this only pre-fills the form so the
 * user can see — and correct — what was understood before running.
 */

const UNIT_MULTIPLIER: Record<string, number> = {
  b: 1e9,
  bn: 1e9,
  billion: 1e9,
  miliar: 1e9,
  milyar: 1e9,
  m: 1e6,
  mio: 1e6,
  million: 1e6,
  juta: 1e6,
  jt: 1e6,
  k: 1e3,
  rb: 1e3,
  ribu: 1e3,
};

function parseNumber(raw: string): number {
  const trimmed = raw.replace(/[.,]$/, "");
  // 50.000.000 or 50,000,000 → thousands separators
  if (/^\d{1,3}([.,]\d{3})+$/.test(trimmed)) return Number(trimmed.replace(/[.,]/g, ""));
  return Number(trimmed.replace(",", "."));
}

const WORD_UNITS: Record<string, number> = {
  satu: 1, dua: 2, tiga: 3, empat: 4, lima: 5, enam: 6, tujuh: 7, delapan: 8, sembilan: 9,
  one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10,
  twenty: 20, thirty: 30, forty: 40, fifty: 50, sixty: 60, seventy: 70, eighty: 80, ninety: 90,
};
const WORD_SCALE: Record<string, number> = {
  miliar: 1e9, milyar: 1e9, billion: 1e9, juta: 1e6, jt: 1e6, million: 1e6, ribu: 1e3, thousand: 1e3,
};
const SE_SCALE: Record<string, number> = { sejuta: 1e6, semiliar: 1e9, semilyar: 1e9 };

/** "dua ratus lima puluh" → 250, "tiga belas" → 13, "satu setengah" → 1.5. Null when a word is not a number. */
function wordsToNumber(words: string[]): number | null {
  let total = 0;
  let pending = 0; // the digit group not yet multiplied by puluh / ratus
  for (const w of words) {
    if (w in WORD_UNITS) pending += WORD_UNITS[w];
    else if (w === "sepuluh") total += 10;
    else if (w === "sebelas") total += 11;
    else if (w === "seratus") total += 100;
    else if (w === "seribu") total += 1000;
    else if (w === "belas") {
      total += (pending || 1) + 10;
      pending = 0;
    } else if (w === "puluh") {
      total += (pending || 1) * 10;
      pending = 0;
    } else if (w === "ratus" || w === "hundred") {
      total += (pending || 1) * 100;
      pending = 0;
    } else if (w === "setengah" || w === "half") pending += 0.5;
    else return null;
  }
  total += pending;
  return total > 0 ? total : null;
}

const NUMBER_WORD =
  /^(satu|dua|tiga|empat|lima|enam|tujuh|delapan|sembilan|sepuluh|sebelas|seratus|seribu|belas|puluh|ratus|setengah|one|two|three|four|five|six|seven|eight|nine|ten|twenty|thirty|forty|fifty|sixty|seventy|eighty|ninety|hundred|half)$/;

/** Budget written in words: "dua puluh juta", "seratus juta", "setengah miliar", "sejuta". */
export function parseBudgetWords(text: string): number | null {
  const tokens = text.toLowerCase().match(/[a-z]+/g) ?? [];
  for (let i = 0; i < tokens.length; i++) {
    if (tokens[i] in SE_SCALE) return SE_SCALE[tokens[i]];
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

/** `Rp50M`, `IDR 75 million`, `30jt`, `50 juta`, `Rp 50.000.000`, `dua puluh juta` → rupiah. */
export function parseBudgetIdr(text: string): number | null {
  const units = "billion|miliar|milyar|million|juta|ribu|mio|bn|jt|rb|b|m|k";
  const withCurrency = new RegExp(`(?:rp\\.?|idr)\\s*([\\d.,]+)\\s*(${units})?\\b`, "i");
  const withUnit = new RegExp(`([\\d.,]+)\\s*(?:-?an\\s*)?(${units})\\b`, "i");
  const match = text.match(withCurrency) ?? text.match(withUnit);
  if (!match) return parseBudgetWords(text);
  const value = parseNumber(match[1]);
  if (!Number.isFinite(value) || value <= 0) return parseBudgetWords(text);
  const unit = match[2]?.toLowerCase();
  // "1,5M" / "Rp2M": a tiny amount with M is Indonesian shorthand for miliar, not Rp1.5 million.
  if (unit === "m" && value < 5) return value * 1e9;
  if (unit) return value * UNIT_MULTIPLIER[unit];
  // Bare "Rp50" is shorthand for millions; large bare numbers are literal rupiah.
  return value < 10_000 ? value * 1e6 : value;
}

const CITY_ALIASES: Record<string, string[]> = {
  surabaya: ["surabaya", "sby", "suroboyo"],
  malang: ["malang", "mlg", "ngalam"],
  lumajang: ["lumajang", "lmj"],
};
const TOWARD_WORD = /^(di|ke|kota|daerah|wilayah|kawasan|area|sekitar|in|at|tinggal),?$/;
const AWAY_WORD = /^(dari|from|selain|bukan|kecuali)$/;
const DISTRICT_WORD = /^(kecamatan|kec\.?|kelurahan|kel\.?|desa|jalan|jl\.?)$/;

/**
 * The supported city a sentence points at. A city after "di / ke / kota / tinggal" beats one after
 * "dari", and among equals the later mention wins ("dari Surabaya, mau buka di Malang" → malang).
 */
export function parseCityId(text: string, available: string[]): string | null {
  const haystack = text.toLowerCase();
  let best: { score: number; at: number; id: string } | null = null;
  for (const id of available) {
    for (const alias of CITY_ALIASES[id] ?? [id]) {
      for (const m of haystack.matchAll(new RegExp(`(?<![a-z])${alias}(?![a-z])`, "g"))) {
        const at = m.index ?? 0;
        const prev = haystack.slice(Math.max(0, at - 24), at).split(/\s+/).filter(Boolean).slice(-3);
        let score = 1;
        if (prev.some((w) => TOWARD_WORD.test(w))) score += 2;
        if (prev.some((w) => AWAY_WORD.test(w))) score -= 2;
        if (DISTRICT_WORD.test(prev[prev.length - 1] ?? "")) score -= 3;
        if (!best || score > best.score || (score === best.score && at > best.at)) best = { score, at, id };
      }
    }
  }
  return best && best.score > 0 ? best.id : null;
}

/** Money that is about something other than the starting budget. */
const OTHER_MONEY =
  /\b(rent|rental|lease|sewa|kontrak|salary|income|take-home|wage|gaji|upah|penghasilan|pendapatan|price|prices|harga|ticket|spend|cost|costs|biaya|expense|expenses|fee|fees|deposit|permit|izin|loan|pinjaman|cicilan|omzet|omset|revenue|turnover|profit|untung|laba|margin)\b/i;

/** Questions that mention a budget but ask the advisor to compare or plan with it. */
const PLAN_OR_COMPARE =
  /\b(bandingkan|banding|perbandingan|compare|comparison|versus|vs|simulasi|simulate|skenario|scenario|rencana|plan|proyeksi|projection|bep|roi|break.?even)\b/i;
const AMOUNT_WITH_UNIT = /\d[\d.,]*\s*(?:juta|jt|miliar|milyar|ribu|rb|m|k)\b/gi;

/** The person tells the app to change the search, rather than asking about another amount. */
const CHANGE_COMMAND =
  /\b(ubah|ganti|jadikan|set|change|switch|update|naikkan|turunkan|raise|lower|jalankan ulang|re-?run|cari ulang|search again)\b/i;
/** What a command changes. */
const BUDGET_NOUN = /\b(budget|modal|capital|dana)\b/i;
/** Words that make an amount the starting budget. */
const BUDGET_WORDS = /\b(budget|modal|capital|dana|savings|tabungan|pesangon|invest|investment|have|punya)\b/i;

/** Inputs of the break-even calculator, which a follow-up cannot change but the sliders can. */
const CALCULATOR_INPUTS = /\b(rent|rental|sewa|price|prices|harga|ticket|spend|margin|payback|balik modal)\b/i;

/** The amount in "kalau modal 5 juta?" or "Rp100M?": a budget to offer a rerun with, never to switch to unasked. */
export function mentionedBudget(text: string): number | null {
  const budget = parseBudgetIdr(text);
  if (!budget || budget < 1e6 || OTHER_MONEY.test(text)) return null;
  // Comparing budgets or asking for a plan at some capital is a question for the advisor, not a new search.
  if (PLAN_OR_COMPARE.test(text) || (text.match(AMOUNT_WITH_UNIT) ?? []).length >= 2) return null;
  if (BUDGET_WORDS.test(text)) return budget;
  // A bare amount with a few filler words around it: "what about Rp100M?", "kalau 30jt?".
  const words = text
    .replace(/(?:rp\.?|idr)?\s*\d[\d.,]*\s*[a-z]*/gi, " ")
    .split(/\s+/)
    .filter((word) => /[a-z]/i.test(word));
  return words.length <= 4 ? budget : null;
}

/**
 * An instruction to change the starting budget: "ubah modal jadi 30 juta", "set my budget to Rp75M". Questions that
 * mention an amount ("trs kalo modal 5jt gimana?") go to the advisor: a rerun used to swallow them and the chat.
 */
export function parseBudgetChange(text: string): number | null {
  if (!CHANGE_COMMAND.test(text) || !BUDGET_NOUN.test(text) || /\?\s*$/.test(text)) return null;
  return mentionedBudget(text);
}

/** True when a question is about an input the break-even sliders already let the person try. */
export function asksAboutCalculatorInput(text: string): boolean {
  return CALCULATOR_INPUTS.test(text);
}

/** `within 3 km`, `max 2,5km` → kilometres. */
export function parseDistanceKm(text: string): number | null {
  const match = text.match(/(\d+(?:[.,]\d+)?)\s*km\b/i);
  if (!match) return null;
  const value = Number(match[1].replace(",", "."));
  return Number.isFinite(value) && value > 0 ? value : null;
}

/** Longest district name mentioned in the text, if any. */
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
  if (!best && /\brungkut\b/.test(haystack)) best = areas.find((a) => a.name === "Kali Rungkut") ?? null;
  return best;
}

/** `compare #1 vs #2`, `compare 1 and 3`, `bandingkan #1 dan #2` → zero-based rank pair. */
export function parseComparePair(text: string): [number, number] | null {
  if (!/compare|versus|\bvs\b|banding/i.test(text)) return null;
  const ranks = [...text.matchAll(/#?\s*(\d)\b/g)].map((m) => Number(m[1]));
  if (ranks.length < 2 || ranks[0] === ranks[1]) return null;
  return [ranks[0] - 1, ranks[1] - 1];
}
