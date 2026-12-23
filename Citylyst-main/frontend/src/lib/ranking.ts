import type { Locale, OpportunityComponentId, RankingBasis, RecommendationItem } from "@/types/launchgrid";

/** Mirrors `engine.ranked_gap`: the gap the backend used to order this item. */
export function rankedGap(item: RecommendationItem, basis: RankingBasis | undefined): number {
  const spread = item.scores.peer_spread;
  if (!basis || basis === "mean" || !spread) return item.scores.gap;
  return basis === "conservative" ? spread.gap_q25 : spread.gap_median;
}

/** Mirrors `engine.ranked_expected`: the count in similar areas that the gap above is measured from. */
export function rankedExpected(item: RecommendationItem, basis: RankingBasis | undefined): number {
  const spread = item.scores.peer_spread;
  if (!basis || basis === "mean" || !spread) return item.scores.expected_count;
  return basis === "conservative" ? spread.q25 : spread.median;
}

/** The basis actually applied to an item: falls back to mean when the item has no spread. */
export function effectiveBasis(item: RecommendationItem, basis: RankingBasis | undefined): RankingBasis {
  return basis && item.scores.peer_spread ? basis : "mean";
}

/**
 * How crowded a spot is next to similar areas, in words.
 */
export type RoomLevel = "roomier" | "similar" | "crowded";

export function roomLevel(gap: number, expected: number): RoomLevel {
  if (gap <= 0.25) return gap < -0.25 && gap / Math.max(expected, 1) < -0.1 ? "crowded" : "similar";
  return gap / Math.max(expected, 1) >= 0.2 ? "roomier" : "similar";
}

const ROOM_LABEL: Record<RoomLevel, string> = {
  roomier: "Fewer shops than similar areas",
  similar: "About as many as similar areas",
  crowded: "More crowded than similar areas",
};
const ROOM_SHORT: Record<RoomLevel, string> = {
  roomier: "roomier",
  similar: "similar",
  crowded: "crowded",
};

export function roomLabel(level: RoomLevel, _locale: Locale = "en", short = false): string {
  return (short ? ROOM_SHORT : ROOM_LABEL)[level];
}

/** engine.HEADROOM_PRIOR and engine.PAYBACK_HALF_SHARE_PCT. */
const HEADROOM_PRIOR = 2;
const PAYBACK_HALF_SHARE_PCT = 0.5;
const round3 = (v: number) => Math.round(v * 1000) / 1000;

/**
 * The opportunity index after the person changed a cost or counted rivals (`moved` = rivals found minus rivals
 * closed). Same formula as `engine.opportunity_for_item`: rivals move the headroom part and costs the payback
 * part; everything else keeps the value the backend sent. Null when the item carries no index.
 */
export function adjustedOpportunity(
  item: RecommendationItem,
  basis: RankingBasis,
  moved: number,
  sharePct: number,
): number | null {
  const opportunity = item.scores.opportunity;
  if (!opportunity) return null;
  const parts = opportunityParts(item, basis, moved, sharePct);
  const sum = opportunity.components.reduce((total, c) => total + c.weight * (parts[c.id] ?? c.value), 0);
  return Math.round(sum * 1000) / 10;
}

/** The two parts that depend on the person's own figures. A part is left out when its inputs did not change. */
export function opportunityParts(
  item: RecommendationItem,
  basis: RankingBasis,
  moved: number,
  sharePct: number,
): Partial<Record<OpportunityComponentId, number>> {
  const opportunity = item.scores.opportunity;
  if (!opportunity) return {};
  const out: Partial<Record<OpportunityComponentId, number>> = {};
  if (moved !== 0) {
    const gap = rankedGap(item, basis) - moved;
    const shrunk = gap / (Math.max(rankedExpected(item, basis), 0) + HEADROOM_PRIOR);
    out.headroom = gap <= 0 ? 0 : round3(Math.min(1, shrunk * (0.6 + 0.4 * opportunity.type_coverage)));
  }
  if (item.break_even_defaults.catchment_population > 0) {
    out.payback = round3(1 / (1 + sharePct / PAYBACK_HALF_SHARE_PCT));
  }
  return out;
}
