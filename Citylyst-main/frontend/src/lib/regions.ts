import type { LngLat } from "@/types/citylyst";

/**
 * Every regency (kabupaten) and city (kota) of East Java (Jawa Timur): 29 + 9 = 38.
 *
 * The city picker lists all of them so people can see where Citylyst is heading. A region is
 * selectable only when the backend has built it (`GET /cities`); the rest show as "coming soon".
 * `regionId` links a catalog entry to its backend region config (configs/regions/<id>.yaml).
 *
 * `dot` places the region on the schematic province map in the picker: roughly the middle of a
 * regency and the downtown of a city, so a kota and the kabupaten around it do not sit on top of
 * each other. It is not a boundary or a seat of government, and the analysis never reads it.
 */
export type RegionKind = "kota" | "kabupaten";

export interface ProvinceRegion {
  /** BPS (Badan Pusat Statistik) region code. */
  bpsCode: string;
  /** Name without the "Kota"/"Kabupaten" prefix. */
  name: string;
  kind: RegionKind;
  dot: LngLat;
  /** Backend region id, set once a region config exists for it. */
  regionId?: string;
}

export const PROVINCE_NAME = "Jawa Timur";

export const EAST_JAVA_REGIONS: ProvinceRegion[] = [
  // ---------------------------------------------------------------- kabupaten (3501–3529)
  { bpsCode: "3501", name: "Pacitan", kind: "kabupaten", dot: [111.15, -8.12] },
  { bpsCode: "3502", name: "Ponorogo", kind: "kabupaten", dot: [111.5, -7.9] },
  { bpsCode: "3503", name: "Trenggalek", kind: "kabupaten", dot: [111.66, -8.14] },
  { bpsCode: "3504", name: "Tulungagung", kind: "kabupaten", dot: [111.9, -8.12] },
  { bpsCode: "3505", name: "Blitar", kind: "kabupaten", dot: [112.27, -8.18] },
  { bpsCode: "3506", name: "Kediri", kind: "kabupaten", dot: [112.18, -7.8] },
  { bpsCode: "3507", name: "Malang", kind: "kabupaten", dot: [112.66, -8.2] },
  { bpsCode: "3508", name: "Lumajang", kind: "kabupaten", dot: [113.18, -8.12], regionId: "lumajang" },
  { bpsCode: "3509", name: "Jember", kind: "kabupaten", dot: [113.65, -8.2] },
  { bpsCode: "3510", name: "Banyuwangi", kind: "kabupaten", dot: [114.18, -8.3] },
  { bpsCode: "3511", name: "Bondowoso", kind: "kabupaten", dot: [113.88, -7.95] },
  { bpsCode: "3512", name: "Situbondo", kind: "kabupaten", dot: [113.98, -7.74] },
  { bpsCode: "3513", name: "Probolinggo", kind: "kabupaten", dot: [113.42, -7.86] },
  { bpsCode: "3514", name: "Pasuruan", kind: "kabupaten", dot: [112.78, -7.74] },
  { bpsCode: "3515", name: "Sidoarjo", kind: "kabupaten", dot: [112.7, -7.45] },
  { bpsCode: "3516", name: "Mojokerto", kind: "kabupaten", dot: [112.53, -7.6] },
  { bpsCode: "3517", name: "Jombang", kind: "kabupaten", dot: [112.25, -7.55] },
  { bpsCode: "3518", name: "Nganjuk", kind: "kabupaten", dot: [111.9, -7.6] },
  { bpsCode: "3519", name: "Madiun", kind: "kabupaten", dot: [111.68, -7.55] },
  { bpsCode: "3520", name: "Magetan", kind: "kabupaten", dot: [111.35, -7.68] },
  { bpsCode: "3521", name: "Ngawi", kind: "kabupaten", dot: [111.36, -7.44] },
  { bpsCode: "3522", name: "Bojonegoro", kind: "kabupaten", dot: [111.8, -7.25] },
  { bpsCode: "3523", name: "Tuban", kind: "kabupaten", dot: [111.92, -6.96] },
  { bpsCode: "3524", name: "Lamongan", kind: "kabupaten", dot: [112.3, -7.1] },
  { bpsCode: "3525", name: "Gresik", kind: "kabupaten", dot: [112.55, -7.16] },
  { bpsCode: "3526", name: "Bangkalan", kind: "kabupaten", dot: [112.88, -7.05] },
  { bpsCode: "3527", name: "Sampang", kind: "kabupaten", dot: [113.25, -7.1] },
  { bpsCode: "3528", name: "Pamekasan", kind: "kabupaten", dot: [113.5, -7.1] },
  { bpsCode: "3529", name: "Sumenep", kind: "kabupaten", dot: [113.9, -7.02] },
  // ---------------------------------------------------------------- kota (3571–3579)
  { bpsCode: "3571", name: "Kediri", kind: "kota", dot: [112.0119, -7.8166] },
  { bpsCode: "3572", name: "Blitar", kind: "kota", dot: [112.1681, -8.0983] },
  { bpsCode: "3573", name: "Malang", kind: "kota", dot: [112.6326, -7.9666], regionId: "malang" },
  { bpsCode: "3574", name: "Probolinggo", kind: "kota", dot: [113.2159, -7.7543] },
  { bpsCode: "3575", name: "Pasuruan", kind: "kota", dot: [112.9075, -7.6453] },
  { bpsCode: "3576", name: "Mojokerto", kind: "kota", dot: [112.4338, -7.4722] },
  { bpsCode: "3577", name: "Madiun", kind: "kota", dot: [111.5239, -7.6298] },
  { bpsCode: "3578", name: "Surabaya", kind: "kota", dot: [112.7521, -7.2575], regionId: "surabaya" },
  { bpsCode: "3579", name: "Batu", kind: "kota", dot: [112.5239, -7.8671] },
];

/** "Kota Malang" / "Kabupaten Malang" (or the short "Kab." form), as BPS writes them. */
export function regionFullName(region: ProvinceRegion, short = false): string {
  const prefix = region.kind === "kota" ? "Kota" : short ? "Kab." : "Kabupaten";
  return `${prefix} ${region.name}`;
}

/** Catalog entry for a backend region id, if the catalog has one. */
export function regionForCity(cityId: string): ProvinceRegion | undefined {
  return EAST_JAVA_REGIONS.find((r) => r.regionId === cityId);
}

export interface RegionGroups {
  /** Built regions, in the backend's order (the pinned section of the picker). */
  available: ProvinceRegion[];
  /** Everything else, kota first, then kabupaten, each alphabetical. */
  upcoming: ProvinceRegion[];
}

/**
 * Split the catalog into what can be opened now and what is still coming. A built city the catalog
 * does not know yet (a new region config) still shows up, under its own id, so it is never hidden.
 */
export function groupRegions(builtIds: string[], labelFor: (id: string) => string): RegionGroups {
  const built = new Set(builtIds);
  const available = builtIds.map(
    (id): ProvinceRegion =>
      regionForCity(id) ?? { bpsCode: id, name: labelFor(id), kind: "kota", dot: [0, 0], regionId: id },
  );
  const upcoming = EAST_JAVA_REGIONS.filter((r) => !r.regionId || !built.has(r.regionId)).sort((a, b) =>
    a.kind === b.kind ? a.name.localeCompare(b.name, "id") : a.kind === "kota" ? -1 : 1,
  );
  return { available, upcoming };
}

/** Case-insensitive, word-by-word match: "kab mal", "kota batu", "jember", "3509" all work. */
export function matchesRegionQuery(region: ProvinceRegion, query: string): boolean {
  const q = query.trim().toLowerCase();
  if (!q) return true;
  const haystack = `${regionFullName(region)} ${regionFullName(region, true)} ${region.bpsCode}`.toLowerCase();
  return q.split(/\s+/).every((word) => haystack.includes(word));
}
