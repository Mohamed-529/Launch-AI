import { useMemo } from "react";
import { spotStorageKey } from "@/lib/calibration";
import { currentCity } from "@/lib/city";
import { spotFigures, type SpotFigures } from "@/lib/spotFigures";
import { useWorkspaceStore } from "@/stores/useWorkspaceStore";
import type { RankingBasis, RecommendationItem } from "@/types/launchgrid";

/** `spotFigures` for an item with everything the person changed at that spot, read from the store. */
export function useSpotFigures(
  item: RecommendationItem | null,
  basis?: RankingBasis,
  city: string = currentCity(),
): SpotFigures | null {
  const key = item ? spotStorageKey(city, item.id) : "";
  const overrides = useWorkspaceStore((s) => s.breakEvenOverrides[key]);
  const findings = useWorkspaceStore((s) => s.fieldFindings[key]);
  const allocation = useWorkspaceStore((s) => s.capitalAllocations[key]);
  const locale = useWorkspaceStore((s) => s.locale);
  return useMemo(
    () => (item ? spotFigures(item, { overrides, findings, allocation, basis, locale }) : null),
    [item, overrides, findings, allocation, basis, locale],
  );
}
