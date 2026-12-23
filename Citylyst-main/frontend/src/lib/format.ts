/**
 * Display formatters for LaunchGrid (Indian Rupees ₹, Lakhs & Crores, en-IN grouping).
 */

/** Indicative INR per USD used only for optional "~$" hints (never an input to any score). */
export const USD_INR_RATE = 85;
export const USD_RATE_NOTE = `~USD at ₹${USD_INR_RATE.toLocaleString("en-IN")}/USD (indicative)`;

const MINUS = "−";

export type FormatLocale = "en";
let formatLocale: FormatLocale = "en";

export function setFormatLocale(locale: FormatLocale): void {
  formatLocale = locale;
}

export function getFormatLocale(): FormatLocale {
  return formatLocale;
}

function fixed(value: number, digits: number): string {
  return value.toFixed(digits);
}

function grouped(value: number): string {
  return Math.round(value).toLocaleString("en-IN");
}

function trimZero(value: string): string {
  return value.replace(/\.0+$/, "");
}

/** Indian compact rupees: `₹10L`, `₹1.25Cr`, `₹25,000`, `₹180`. When `compact: false`, full `₹10,00,000`. */
export function formatInr(value: number, opts: { compact?: boolean } = {}): string {
  const compact = opts.compact ?? true;
  const sign = value < 0 ? "-" : "";
  const abs = Math.abs(value);
  if (compact && abs >= 1e7) return `${sign}₹${trimZero((abs / 1e7).toFixed(2).replace(/0$/, ""))}Cr`;
  if (compact && abs >= 1e5) return `${sign}₹${trimZero((abs / 1e5).toFixed(1))}L`;
  return `${sign}₹${grouped(abs)}`;
}

/** `~$11.8k`, `~$294`, `~$2.12` */
export function formatUsdApprox(inr: number): string {
  const usd = inr / USD_INR_RATE;
  const abs = Math.abs(usd);
  if (abs >= 1e6) return `~$${trimZero((usd / 1e6).toFixed(1))}M`;
  if (abs >= 1e3) return `~$${trimZero((usd / 1e3).toFixed(1))}k`;
  if (abs >= 20) return `~$${Math.round(usd)}`;
  return `~$${usd.toFixed(2)}`;
}

/** `+3.4`, `−4.2`, `0.0` — uses a true minus sign so columns align in mono. */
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

export function formatTypical(value: number): string {
  return value >= 9.95 ? grouped(Math.round(value)) : fixed(value, 1);
}

export function formatPct(value: number, digits = 1): string {
  return `${fixed(value, digits)}%`;
}

export function shortH3(h3Index: string): string {
  if (h3Index.length <= 12) return h3Index;
  return `${h3Index.slice(0, 6)}…${h3Index.slice(-5)}`;
}

/** `13.0827°N 80.2707°E` */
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
