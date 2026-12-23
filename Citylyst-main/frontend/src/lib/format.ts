/**
 * Display formatters. The UI language is English for a global jury, but the
 * money is Rupiah — so every IDR figure is paired with an approximate USD value.
 */

/**
 * ASSUMPTION — indicative IDR per USD used only for the "~$" hints.
 * It is display sugar, never an input to any score. Update before the demo.
 */
export const USD_IDR_RATE = 16_100;
export const USD_RATE_NOTE = `~USD at IDR ${USD_IDR_RATE.toLocaleString("en-US")}/USD (indicative)`;

const MINUS = "−";

/**
 * Number style of the interface language. The workspace store keeps it in step with the locale toggle
 * (useWorkspaceStore), so English reads `IDR 50M · 47,295 · 91.9` and Indonesian `Rp50 juta · 47.295 · 91,9`.
 */
export type FormatLocale = "en" | "id";
let formatLocale: FormatLocale = "en";

export function setFormatLocale(locale: FormatLocale): void {
  formatLocale = locale;
}

export function getFormatLocale(): FormatLocale {
  return formatLocale;
}

/** `toFixed` with the decimal separator of the interface language. */
function fixed(value: number, digits: number): string {
  const text = value.toFixed(digits);
  return formatLocale === "id" ? text.replace(".", ",") : text;
}

function grouped(value: number): string {
  return Math.round(value).toLocaleString(formatLocale === "id" ? "id-ID" : "en-US");
}

function trimZero(value: string): string {
  return value.replace(/[.,]0+$/, "");
}

/** English `IDR 50M`, `IDR 2.5M`, `IDR 1.25B`, `IDR 18,000`; Indonesian `Rp50 juta`, `Rp2,5 juta`, `Rp1,25 miliar`, `Rp18.000`. */
export function formatIdr(value: number, opts: { compact?: boolean } = {}): string {
  const compact = opts.compact ?? true;
  const abs = Math.abs(value);
  if (formatLocale === "id") {
    const sign = value < 0 ? "-" : "";
    if (compact && abs >= 1e9) return `${sign}Rp${trimZero(fixed(abs / 1e9, 2).replace(/0$/, ""))} miliar`;
    if (compact && abs >= 1e6) return `${sign}Rp${trimZero(fixed(abs / 1e6, 1))} juta`;
    return `${sign}Rp${grouped(abs)}`;
  }
  if (compact && abs >= 1e9) return `IDR ${trimZero((value / 1e9).toFixed(2).replace(/0$/, ""))}B`;
  if (compact && abs >= 1e6) return `IDR ${trimZero((value / 1e6).toFixed(1))}M`;
  return `IDR ${Math.round(value).toLocaleString("en-US")}`;
}

/** `~$3.1k`, `~$155`, `~$1.12` */
export function formatUsdApprox(idr: number): string {
  const usd = idr / USD_IDR_RATE;
  const abs = Math.abs(usd);
  if (abs >= 1e6) return `~$${trimZero((usd / 1e6).toFixed(1))}M`;
  if (abs >= 1e3) return `~$${trimZero((usd / 1e3).toFixed(1))}k`;
  if (abs >= 20) return `~$${Math.round(usd)}`;
  return `~$${usd.toFixed(2)}`;
}

/** `+3.4`, `−4.2`, `0.0` (Indonesian `+3,4`) — uses a true minus sign so columns align in mono. */
export function formatSigned(value: number, digits = 1): string {
  const rounded = Number(value.toFixed(digits));
  if (rounded === 0) return fixed(0, digits);
  return `${rounded > 0 ? "+" : MINUS}${fixed(Math.abs(rounded), digits)}`;
}

export function formatInt(value: number): string {
  return grouped(value);
}

export function formatDecimal(value: number, digits = 1): string {
  return fixed(value, digits);
}

/** What similar areas have on average, rounded the same way on every screen: "13", not "12.7" here and "13" there. */
export function formatTypical(value: number): string {
  return value >= 9.95 ? grouped(Math.round(value)) : fixed(value, 1);
}

export function formatPct(value: number, digits = 1): string {
  return `${fixed(value, digits)}%`;
}

/** `8964a4…3ffff` for tight log lines; the full index stays in the HUD. */
export function shortH3(h3Index: string): string {
  if (h3Index.length <= 12) return h3Index;
  return `${h3Index.slice(0, 6)}…${h3Index.slice(-5)}`;
}

/** `7.2890°S 112.8010°E` */
export function formatCoord(lat: number, lng: number, digits = 4): string {
  const ns = lat < 0 ? "S" : "N";
  const ew = lng < 0 ? "W" : "E";
  return `${Math.abs(lat).toFixed(digits)}°${ns} ${Math.abs(lng).toFixed(digits)}°${ew}`;
}

export function formatDistance(meters: number): string {
  if (meters >= 1000) return `${trimZero(fixed(meters / 1000, 1))} km`;
  return `${Math.round(meters)} m`;
}

export function formatDuration(ms: number): string {
  if (ms >= 1000) return `${(ms / 1000).toFixed(2)}s`;
  return `${Math.round(ms)}ms`;
}
