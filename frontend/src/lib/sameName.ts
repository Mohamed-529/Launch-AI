import type { Locale, RecommendationItem } from "@/types/launchgrid";

const SIDES: Record<"n" | "s" | "e" | "w", string> = {
  n: "north side",
  s: "south side",
  e: "east side",
  w: "west side",
};

/**
 * Two results can be the same business in the same ward (it is several blocks wide), and then their cards
 * read exactly alike. For those, which side of each other they are on, keyed by item id.
 */
export function sameNamePlaces(items: RecommendationItem[], _locale: Locale = "en"): Map<string, string> {
  const groups = new Map<string, RecommendationItem[]>();
  for (const item of items) {
    const key = `${item.business_id}|${item.area_name}|${item.zone ?? ""}`;
    groups.set(key, [...(groups.get(key) ?? []), item]);
  }
  const out = new Map<string, string>();
  for (const group of groups.values()) {
    if (group.length < 2) continue;
    const lng = group.reduce((sum, i) => sum + i.centroid[0], 0) / group.length;
    const lat = group.reduce((sum, i) => sum + i.centroid[1], 0) / group.length;
    group.forEach((item, n) => {
      const [dx, dy] = [item.centroid[0] - lng, item.centroid[1] - lat];
      const side = Math.abs(dx) > Math.abs(dy) ? (dx > 0 ? "e" : "w") : dy > 0 ? "n" : "s";
      const label = SIDES[side];
      const taken = [...out.entries()].some(([id, text]) => text === label && group.some((g) => g.id === id));
      out.set(item.id, taken ? `${label} ${n + 1}` : label);
    });
  }
  return out;
}
