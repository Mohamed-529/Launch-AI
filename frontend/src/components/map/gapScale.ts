import type { HexCell } from "@/types/launchgrid";

/**
 * The Opportunity Gap colour scale, and how one cell is painted from it. Kept apart from
 * the deck.gl layers so the encoding itself — which colour, how faded, how tall — can be
 * unit-tested (gapScale.test.ts). The layers and the legend both read from here.
 */

export type RGB = [number, number, number];
export type RGBA = [number, number, number, number];

function hex(value: string): RGB {
  const n = parseInt(value.slice(1), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

export const INK: RGB = hex("#161513");
export const PAPER: RGB = hex("#FDFCFA");
export const SIGNAL: RGB = hex("#E85A2A");
export const BLUEPRINT: RGB = hex("#2457C5");

/**
 * Opportunity Gap ramp (docs/frontend-plan.md §2.1). Slate for saturated,
 * paper-neutral at balance, apricot → vermilion for unmet supply. Lightness
 * rises monotonically toward the gap end, so it survives colour-blindness and
 * greyscale. Stops are absolute counts of "missing" businesses.
 */
export const GAP_STOPS: { gap: number; color: RGB; label: string }[] = [
  { gap: -3, color: hex("#94A3B8"), label: "−3" },
  { gap: 0, color: hex("#E7E2D8"), label: "0" },
  { gap: 1, color: hex("#F5B971"), label: "+1" },
  { gap: 2, color: hex("#F08A4B"), label: "+2" },
  { gap: 3, color: hex("#E85A2A"), label: "+3" },
  { gap: 4.5, color: hex("#B8370E"), label: "+4.5" },
];

export function gapColor(gap: number): RGB {
  const stops = GAP_STOPS;
  if (gap <= stops[0].gap) return stops[0].color;
  for (let i = 1; i < stops.length; i++) {
    if (gap <= stops[i].gap) {
      const a = stops[i - 1];
      const b = stops[i];
      const t = (gap - a.gap) / (b.gap - a.gap);
      return [
        Math.round(a.color[0] + (b.color[0] - a.color[0]) * t),
        Math.round(a.color[1] + (b.color[1] - a.color[1]) * t),
        Math.round(a.color[2] + (b.color[2] - a.color[2]) * t),
      ];
    }
  }
  return stops[stops.length - 1].color;
}

export function gapCss(gap: number): string {
  const [r, g, b] = gapColor(gap);
  return `rgb(${r} ${g} ${b})`;
}

/** Cells below the feasibility threshold are shown at 15% so they never read as leads. */
export function cellFillColor(cell: HexCell): RGBA {
  const [r, g, b] = gapColor(cell.gap);
  if (!cell.eligible) return [r, g, b, 38];
  const neutral = Math.abs(cell.gap) < 0.5;
  return [r, g, b, neutral ? 120 : 215];
}

/**
 * Edge colour for the street-zoom outline. It carries the same alpha encoding as the
 * fill, so a faded edge still means "lower demand" once the fill has thinned out.
 */
export function cellEdgeColor(cell: HexCell): RGBA {
  const [r, g, b] = gapColor(cell.gap);
  if (!cell.eligible) return [r, g, b, 45];
  const neutral = Math.abs(cell.gap) < 0.5;
  return [r, g, b, neutral ? 140 : 240];
}

/** Column height before scaling. Cells outside the demand threshold stand a third as tall. */
export const cellElevation = (cell: HexCell) => (cell.eligible ? cell.feasibility : cell.feasibility * 0.35);
