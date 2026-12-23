/**
 * The camera that frames a set of places: plain Web Mercator geometry, kept free of React
 * and map imports so it can be unit-tested (fitView.test.ts).
 *
 * Used when results arrive. Left at the city's opening zoom, five leads in one small town of a
 * large regency sit within a few pixels of each other and their markers pile up; framed, each
 * one can be told apart and clicked.
 */

import type { LngLat } from "@/types/launchgrid";

/** MapLibre's world is 512 px wide at zoom 0. */
const WORLD_PX = 512;

export interface FitViewOptions {
  /** The map's size in pixels. */
  width: number;
  height: number;
  /** Room kept free on each side, for the markers' own size and the panels over the map. */
  padding: number;
  /** Pixels covered at the bottom (the phone's results sheet). */
  coveredBottom?: number;
  /** Pixels covered at the top (search box and toolbar on a phone). */
  coveredTop?: number;
  /** Closest zoom: a single place, or places a street apart, still show their surroundings. */
  maxZoom: number;
  /** Farthest zoom. */
  minZoom: number;
}

/** Position on the world, both axes 0–1 (y grows southward). */
function project([lng, lat]: LngLat): [number, number] {
  const sin = Math.sin((lat * Math.PI) / 180);
  return [(lng + 180) / 360, 0.5 - Math.log((1 + sin) / (1 - sin)) / (4 * Math.PI)];
}

function unprojectLat(y: number): number {
  return (Math.atan(Math.sinh(Math.PI * (1 - 2 * y))) * 180) / Math.PI;
}

/**
 * Centre and zoom that fit every point inside the map, less the padding and the covered strip.
 * The centre is that of the visible part, which is what the map shows when the covered strips are
 * passed to it as top and bottom padding.
 */
export function fitView(points: LngLat[], opts: FitViewOptions): { center: LngLat; zoom: number } {
  if (points.length === 0) throw new Error("fitView needs at least one point");
  const xy = points.map(project);
  const xs = xy.map((p) => p[0]);
  const ys = xy.map((p) => p[1]);
  const [x0, x1, y0, y1] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];

  const availW = Math.max(1, opts.width - 2 * opts.padding);
  const availH = Math.max(1, opts.height - (opts.coveredTop ?? 0) - (opts.coveredBottom ?? 0) - 2 * opts.padding);
  // Zoom at which the span fills the room on each axis; a zero span puts no limit on that axis.
  const zoomFor = (span: number, room: number) => (span > 0 ? Math.log2(room / (WORLD_PX * span)) : Infinity);
  const zoom = Math.min(opts.maxZoom, Math.max(opts.minZoom, Math.min(zoomFor(x1 - x0, availW), zoomFor(y1 - y0, availH))));

  const lng = ((x0 + x1) / 2) * 360 - 180;
  return { center: [lng, unprojectLat((y0 + y1) / 2)], zoom };
}
