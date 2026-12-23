"use client";

import { SectionHeading } from "@/components/blueprint/primitives";
import { formatDecimal } from "@/lib/format";
import { opportunityParts, rankedGap } from "@/lib/ranking";
import type { SpotFigures } from "@/lib/spotFigures";
import { useI18n } from "@/lib/useI18n";
import type { OpportunityComponentId, RecommendationItem } from "@/types/launchgrid";

const PARTS: Record<OpportunityComponentId, { en: [string, string] }> = {
  headroom: {
    en: ["Fewer rivals than similar areas", "The difference with similar areas, shrunk when few such places are mapped"],
  },
  demand: {
    en: ["Local demand", "From the demand score: 50 and below earn nothing, 100 earns every point"],
  },
  payback: {
    en: ["Customers needed", "How small a share of nearby residents must buy each day to break even"],
  },
  capital_fit: {
    en: ["Fits your capital", "Start-up cost against your budget, keeping a cash buffer"],
  },
  confidence: {
    en: ["Data confidence", "How much mapped evidence backs the estimate"],
  },
  ease: {
    en: ["Ease of starting", "Permit level and operating risk"],
  },
  purchasing_power: {
    en: ["Purchasing power", "Relative wealth around the spot against the typical ticket price"],
  },
};

/**
 * "Why this index?": the points each part earned out of its maximum. They add up to the index, so there is
 * nothing to convert, and no second 0–100 number for demand next to the demand score.
 */
export function OpportunityBreakdown({
  item,
  figures,
  businessLabel,
}: {
  item: RecommendationItem;
  figures: SpotFigures;
  businessLabel: string;
}) {
  const { locale } = useI18n();
  const opportunity = item.scores.opportunity;
  if (!opportunity || figures.index === null) return null;
  const moved = figures.existing - Math.round(item.scores.existing_count);
  const changed = opportunityParts(item, figures.basis, moved, figures.sharePct);
  const parts = opportunity.components
    .map((part) => ({ ...part, value: changed[part.id] ?? part.value }))
    .sort((a, b) => b.weight - a.weight);
  const gap = rankedGap(item, figures.basis) - moved;
  return (
    <section aria-label={"Why this index?"}>
      <SectionHeading title={"Why this index?"} />
      <div className="mt-2 flex items-baseline gap-2">
        <span className="font-mono text-[22px] font-semibold leading-none text-ink">{figures.index}</span>
        <span className="text-[12px] text-ink-3">/ 100 · {"opportunity index"}</span>
      </div>
      <ul className="mt-2.5 space-y-2">
        {parts.map((part) => {
          const [label, hint] = PARTS[part.id][locale];
          const max = part.weight * 100;
          return (
            <li key={part.id} title={hint}>
              <div className="flex items-baseline justify-between gap-2">
                <span className="min-w-0 truncate text-[12.5px] text-ink-2">{label}</span>
                <span className="shrink-0 font-mono text-[11.5px] text-ink">
                  {formatDecimal(part.value * max)}
                  <span className="text-ink-3">
                    {" "}
                    / {Math.round(max)} {"pts"}
                  </span>
                </span>
              </div>
              <span className="mt-0.5 block h-1 bg-subtle">
                <span className="block h-full bg-ink" style={{ width: `${Math.round(part.value * 100)}%` }} />
              </span>
            </li>
          );
        })}
      </ul>
      <p className="mt-2 text-[11.5px] leading-snug text-ink-3">
        {"The points add up to the index."}
        {opportunity.type_coverage < 0.5 &&
          ` Few ${businessLabel} places are mapped in this city, so the rival part is shrunk toward zero.`}
        {gap <= 0 && " No points for rivals: this spot already has as many as similar areas."}
      </p>
    </section>
  );
}
