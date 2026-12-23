import type { LngLat } from "@/types/launchgrid";

/**
 * Major Indian metropolitan areas and Tier-2 growth hubs tracked by LaunchGrid.
 *
 * The four Tier-1 launch metros (Chennai, Bengaluru, Hyderabad, and Delhi) are live and selectable;
 * additional Indian cities appear as "coming soon" on the schematic India map in the city picker.
 */
export type RegionKind = "metro" | "tier2";

export interface IndiaRegion {
  /** Census of India district / metro code. */
  censusCode: string;
  /** City display name. */
  name: string;
  /** Indian state or union territory. */
  state: string;
  kind: RegionKind;
  dot: LngLat;
  /** Backend region id, set once a region config exists for it. */
  regionId?: string;
}

export const COUNTRY_NAME = "India";

export const INDIA_REGIONS: IndiaRegion[] = [
  // ---------------------------------------------------------------- Live Indian Metros (4)
  { censusCode: "33603", name: "Chennai", state: "Tamil Nadu", kind: "metro", dot: [80.2707, 13.0827], regionId: "chennai" },
  { censusCode: "29572", name: "Bengaluru", state: "Karnataka", kind: "metro", dot: [77.5946, 12.9716], regionId: "bengaluru" },
  { censusCode: "36536", name: "Hyderabad", state: "Telangana", kind: "metro", dot: [78.4867, 17.385], regionId: "hyderabad" },
  { censusCode: "07090", name: "Delhi", state: "NCT of Delhi", kind: "metro", dot: [77.209, 28.6139], regionId: "delhi" },
  // ---------------------------------------------------------------- Upcoming Metros
  { censusCode: "27519", name: "Mumbai", state: "Maharashtra", kind: "metro", dot: [72.8777, 19.076] },
  { censusCode: "27521", name: "Pune", state: "Maharashtra", kind: "metro", dot: [73.8567, 18.5204] },
  { censusCode: "19342", name: "Kolkata", state: "West Bengal", kind: "metro", dot: [88.3639, 22.5726] },
  { censusCode: "24474", name: "Ahmedabad", state: "Gujarat", kind: "metro", dot: [72.5714, 23.0225] },
  // ---------------------------------------------------------------- Upcoming Tier-2 Growth Cities
  { censusCode: "32595", name: "Kochi", state: "Kerala", kind: "tier2", dot: [76.2673, 9.9312] },
  { censusCode: "33632", name: "Coimbatore", state: "Tamil Nadu", kind: "tier2", dot: [76.9558, 11.0168] },
  { censusCode: "08110", name: "Jaipur", state: "Rajasthan", kind: "tier2", dot: [75.7873, 26.9124] },
  { censusCode: "04055", name: "Chandigarh", state: "Chandigarh", kind: "tier2", dot: [76.7794, 30.7333] },
  { censusCode: "23439", name: "Indore", state: "Madhya Pradesh", kind: "tier2", dot: [75.8577, 22.7196] },
  { censusCode: "24492", name: "Surat", state: "Gujarat", kind: "tier2", dot: [72.8311, 21.1702] },
  { censusCode: "27505", name: "Nagpur", state: "Maharashtra", kind: "tier2", dot: [79.0882, 21.1458] },
  { censusCode: "28544", name: "Visakhapatnam", state: "Andhra Pradesh", kind: "tier2", dot: [83.2185, 17.6868] },
  { censusCode: "09157", name: "Lucknow", state: "Uttar Pradesh", kind: "tier2", dot: [80.9462, 26.8467] },
  { censusCode: "32601", name: "Thiruvananthapuram", state: "Kerala", kind: "tier2", dot: [76.9366, 8.5241] },
  { censusCode: "29577", name: "Mysuru", state: "Karnataka", kind: "tier2", dot: [76.6394, 12.2958] },
  { censusCode: "33623", name: "Madurai", state: "Tamil Nadu", kind: "tier2", dot: [78.1198, 9.9252] },
];

export function regionFullName(region: IndiaRegion, short = false): string {
  return short ? region.name : `${region.name}, ${region.state}`;
}

export function regionForCity(cityId: string): IndiaRegion | undefined {
  return INDIA_REGIONS.find((r) => r.regionId === cityId);
}

export interface RegionGroups {
  available: IndiaRegion[];
  upcoming: IndiaRegion[];
}

export function groupRegions(builtIds: string[], labelFor: (id: string) => string): RegionGroups {
  const built = new Set(builtIds);
  const available = builtIds.map(
    (id): IndiaRegion =>
      regionForCity(id) ?? { censusCode: id, name: labelFor(id), state: "India", kind: "metro", dot: [0, 0], regionId: id },
  );
  const upcoming = INDIA_REGIONS.filter((r) => !r.regionId || !built.has(r.regionId)).sort((a, b) =>
    a.kind === b.kind ? a.name.localeCompare(b.name, "en-IN") : a.kind === "metro" ? -1 : 1,
  );
  return { available, upcoming };
}

export function matchesRegionQuery(region: IndiaRegion, query: string): boolean {
  const q = query.trim().toLowerCase();
  if (!q) return true;
  const haystack = `${region.name} ${region.state} ${region.censusCode}`.toLowerCase();
  return q.split(/\s+/).every((word) => haystack.includes(word));
}
