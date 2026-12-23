import type {
  Asset,
  BreakEvenOverrides,
  CapitalAllocationOverrides,
  FieldFindings,
  Locale,
  RankingBasis,
  UserProfile,
  ZoningCheck,
} from "@/types/citylyst";

export interface ShareSpotPayload {
  v: 1;
  /** City id (e.g. surabaya, malang, lumajang). */
  c: string;
  /** Business type id. */
  b: string;
  /** H3 res-9 cell id. */
  h: string;
  /** Starting budget in IDR. */
  cap: number;
  /** Optional break-even slider overrides. */
  ov?: BreakEvenOverrides;
  /** Optional field verification findings (compact subset). */
  ff?: {
    extra?: number;
    closed?: string[];
    rent?: number | null;
    zoning?: ZoningCheck;
    notes?: string;
  };
  /** Optional capital allocation overrides. */
  alloc?: CapitalAllocationOverrides;
  /** The sender's profile, so fit, costs and index open the same. Their home pin is never part of a link. */
  p?: Partial<UserProfile>;
  /** Which similar-area benchmark the sender's list was ranked on. */
  rb?: RankingBasis;
}

const ASSETS: readonly Asset[] = ["owns_space", "owns_motorbike", "owns_car"];

/** The profile fields that change a figure, without the ones left empty. */
export function compactProfile(profile?: UserProfile | null): Partial<UserProfile> | undefined {
  if (!profile) return undefined;
  const out: Partial<UserProfile> = {};
  if (profile.skills.length) out.skills = profile.skills;
  if (profile.time) out.time = profile.time;
  if (profile.risk) out.risk = profile.risk;
  if (profile.assets?.length) out.assets = profile.assets;
  if (profile.payback_months) out.payback_months = profile.payback_months;
  if (profile.income_target_idr) out.income_target_idr = profile.income_target_idr;
  if (profile.monthly_rent_idr) out.monthly_rent_idr = profile.monthly_rent_idr;
  return Object.keys(out).length ? out : undefined;
}

function readProfile(raw: unknown): Partial<UserProfile> | undefined {
  if (!raw || typeof raw !== "object") return undefined;
  const r = raw as Record<string, unknown>;
  const months = finitePos(r.payback_months);
  return compactProfile({
    skills: Array.isArray(r.skills) ? r.skills.filter((x): x is string => typeof x === "string").slice(0, 10) : [],
    time: r.time === "full_time" || r.time === "part_time" || r.time === "passive" ? r.time : null,
    risk: r.risk === "low" || r.risk === "medium" || r.risk === "high" ? r.risk : null,
    assets: Array.isArray(r.assets) ? ASSETS.filter((a) => (r.assets as unknown[]).includes(a)) : [],
    payback_months: months !== undefined && months >= 6 && months <= 48 ? Math.round(months) : null,
    income_target_idr: finitePos(r.income_target_idr) ?? null,
    monthly_rent_idr: finitePos(r.monthly_rent_idr) ?? null,
  });
}

function bytesToBase64Url(bytes: Uint8Array): string {
  let base64: string;
  if (typeof Buffer !== "undefined") {
    base64 = Buffer.from(bytes).toString("base64");
  } else {
    let bin = "";
    for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
    base64 = btoa(bin);
  }
  return base64.replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function base64UrlToBytes(token: string): Uint8Array | null {
  try {
    const padded = token.replace(/-/g, "+").replace(/_/g, "/") + "===".slice((token.length + 3) % 4);
    if (typeof Buffer !== "undefined") {
      return new Uint8Array(Buffer.from(padded, "base64"));
    }
    const bin = atob(padded);
    const out = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
    return out;
  } catch {
    return null;
  }
}

function finiteNonNeg(val: unknown): number | undefined {
  return typeof val === "number" && Number.isFinite(val) && val >= 0 ? val : undefined;
}

function finitePos(val: unknown): number | undefined {
  return typeof val === "number" && Number.isFinite(val) && val > 0 ? val : undefined;
}

export function compactFieldFindings(findings?: FieldFindings | null): ShareSpotPayload["ff"] | undefined {
  if (!findings) return undefined;
  const out: NonNullable<ShareSpotPayload["ff"]> = {};
  if (findings.extra_unmapped_competitors > 0) out.extra = findings.extra_unmapped_competitors;
  if (findings.closed_competitor_ids.length > 0) out.closed = findings.closed_competitor_ids.slice(0, 12);
  if (findings.actual_monthly_rent_idr !== null) out.rent = findings.actual_monthly_rent_idr;
  if (findings.zoning_check !== "unchecked") out.zoning = findings.zoning_check;
  if (findings.notes.trim()) out.notes = findings.notes.trim().slice(0, 240);
  return Object.keys(out).length > 0 ? out : undefined;
}

export function expandFieldFindings(compact?: ShareSpotPayload["ff"]): FieldFindings | null {
  if (!compact) return null;
  return {
    extra_unmapped_competitors: compact.extra ?? 0,
    closed_competitor_ids: compact.closed ?? [],
    actual_monthly_rent_idr: compact.rent ?? null,
    zoning_check: compact.zoning ?? "unchecked",
    checked_items: [],
    notes: compact.notes ?? "",
  };
}

/** Encode a spot snapshot (sliders + field findings + CapEx split) into a URL-safe base64url token. */
export function encodeSharePayload(payload: ShareSpotPayload): string {
  const bytes = new TextEncoder().encode(JSON.stringify(payload));
  return bytesToBase64Url(bytes);
}

/** Decode and strictly validate a `?share=` token; returns null on any malformed or tampered input. */
export function decodeSharePayload(token: string | null | undefined): ShareSpotPayload | null {
  if (!token || token.length > 4000) return null;
  const bytes = base64UrlToBytes(token);
  if (!bytes) return null;
  let raw: unknown;
  try {
    raw = JSON.parse(new TextDecoder().decode(bytes));
  } catch {
    return null;
  }
  if (!raw || typeof raw !== "object") return null;
  const obj = raw as Record<string, unknown>;
  if (obj.v !== 1) return null;
  if (typeof obj.c !== "string" || !obj.c.trim()) return null;
  if (typeof obj.b !== "string" || !obj.b.trim()) return null;
  if (typeof obj.h !== "string" || !obj.h.trim()) return null;
  const cap = finitePos(obj.cap);
  if (cap === undefined) return null;

  const payload: ShareSpotPayload = {
    v: 1,
    c: obj.c.trim(),
    b: obj.b.trim(),
    h: obj.h.trim(),
    cap,
  };

  if (obj.ov && typeof obj.ov === "object") {
    const r = obj.ov as Record<string, unknown>;
    const ov: BreakEvenOverrides = {};
    if (finiteNonNeg(r.monthly_rent_idr) !== undefined) ov.monthly_rent_idr = finiteNonNeg(r.monthly_rent_idr);
    if (finitePos(r.avg_ticket_idr) !== undefined) ov.avg_ticket_idr = finitePos(r.avg_ticket_idr);
    const margin = finitePos(r.gross_margin_pct);
    if (margin !== undefined && margin <= 100) ov.gross_margin_pct = margin;
    const payback = finitePos(r.payback_months);
    if (payback !== undefined && payback <= 120) ov.payback_months = payback;
    if (finiteNonNeg(r.owner_income_idr) !== undefined) ov.owner_income_idr = finiteNonNeg(r.owner_income_idr);
    if (finiteNonNeg(r.staff_monthly_idr) !== undefined) ov.staff_monthly_idr = finiteNonNeg(r.staff_monthly_idr);
    if (finiteNonNeg(r.other_monthly_costs_idr) !== undefined) ov.other_monthly_costs_idr = finiteNonNeg(r.other_monthly_costs_idr);
    const capital = finitePos(r.initial_capital_idr);
    if (capital !== undefined && capital >= 1e6 && capital <= 5e10) ov.initial_capital_idr = capital;
    if (Object.keys(ov).length > 0) payload.ov = ov;
  }

  if (obj.ff && typeof obj.ff === "object") {
    const r = obj.ff as Record<string, unknown>;
    const ff: NonNullable<ShareSpotPayload["ff"]> = {};
    const extra = finiteNonNeg(r.extra);
    if (extra !== undefined && extra <= 50) ff.extra = Math.round(extra);
    if (Array.isArray(r.closed)) {
      ff.closed = r.closed.filter((x): x is string => typeof x === "string").slice(0, 12);
    }
    if (r.rent === null) ff.rent = null;
    else if (finiteNonNeg(r.rent) !== undefined) ff.rent = finiteNonNeg(r.rent);
    if (r.zoning === "unchecked" || r.zoning === "allowed" || r.zoning === "restricted") ff.zoning = r.zoning;
    if (typeof r.notes === "string" && r.notes.trim()) ff.notes = r.notes.trim().slice(0, 240);
    if (Object.keys(ff).length > 0) payload.ff = ff;
  }

  if (obj.alloc && typeof obj.alloc === "object") {
    const r = obj.alloc as Record<string, unknown>;
    const alloc: CapitalAllocationOverrides = {};
    if (finiteNonNeg(r.lease_deposit_idr) !== undefined) alloc.lease_deposit_idr = finiteNonNeg(r.lease_deposit_idr);
    if (finiteNonNeg(r.equipment_fitout_idr) !== undefined) alloc.equipment_fitout_idr = finiteNonNeg(r.equipment_fitout_idr);
    if (finiteNonNeg(r.initial_stock_idr) !== undefined) alloc.initial_stock_idr = finiteNonNeg(r.initial_stock_idr);
    if (Object.keys(alloc).length > 0) payload.alloc = alloc;
  }

  const profile = readProfile(obj.p);
  if (profile) payload.p = profile;
  if (obj.rb === "mean" || obj.rb === "median" || obj.rb === "conservative") payload.rb = obj.rb;

  return payload;
}

export function buildShareUrl(origin: string, payload: ShareSpotPayload): string {
  const token = encodeSharePayload(payload);
  return `${origin.replace(/\/$/, "")}/explore?city=${encodeURIComponent(payload.c)}&share=${encodeURIComponent(token)}`;
}

export function buildWhatsAppShareUrl(
  shareUrl: string,
  meta: {
    businessName: string;
    areaName: string;
    cityLabel: string;
    customersPerDay: number;
    verdictLabel?: string;
  },
  locale: Locale = "en",
): string {
  const message =
    locale === "id"
      ? `Cek peluang usaha di Citylyst: ${meta.businessName} di ${meta.areaName}, ${meta.cityLabel} ` +
        `(target balik modal ~${meta.customersPerDay} pelanggan/hari).` +
        `${meta.verdictLabel ? `\nStatus cek lapangan: ${meta.verdictLabel}` : ""}\n${shareUrl}`
      : `Check this business spot on Citylyst: ${meta.businessName} in ${meta.areaName}, ${meta.cityLabel} ` +
        `(break-even target ~${meta.customersPerDay} customers/day).` +
        `${meta.verdictLabel ? `\nField check status: ${meta.verdictLabel}` : ""}\n${shareUrl}`;
  return `https://wa.me/?text=${encodeURIComponent(message)}`;
}
