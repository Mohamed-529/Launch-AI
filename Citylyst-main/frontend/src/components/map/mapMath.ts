import { cellToLatLng } from "h3-js";

/**
 * The arithmetic behind the map's behaviour: how strongly cells are drawn at each zoom,
 * how long a camera flight takes, and how the entrance sweep advances. No React, no map
 * instance, no deck.gl — plain numbers in, plain numbers out — so each rule can be
 * unit-tested (mapMath.test.ts) instead of being judged by eye in the browser.
 */

/* ------------------------------------------------------------ zoom curves */

// Column heights were tuned at Surabaya's city view; every city scales from the same reference.
export const REFERENCE_ZOOM = 11.15;

/** Linear ramp between two (zoom, value) anchors, clamped at both ends. */
export function ramp(zoom: number, z0: number, v0: number, z1: number, v1: number): number {
  const t = Math.min(1, Math.max(0, (zoom - z0) / (z1 - z0)));
  return v0 + (v1 - v0) * t;
}

/** Metres of column height per unit of cell elevation. */
export function elevationScaleFor(zoom: number): number {
  // Columns must stay readable at city scale without burying the street view.
  // Feasibility 100 ≈ 2.8 km tall at city zoom, shrinking to a few hundred metres at street zoom.
  return Math.min(34, Math.max(2.5, 28 * Math.pow(2, -(zoom - REFERENCE_ZOOM) * 0.9)));
}

/*
 * Flat cells hand over from fill to outline on the way down to street level: at city
 * scale the fill is the map, at street scale it would bury the roads a user is reading.
 * Both are layer-wide factors, so the per-cell alpha ("faded = lower demand") keeps its meaning.
 */
export function fillOpacityFor(zoom: number): number {
  return zoom <= 13.75 ? ramp(zoom, 12.5, 1, 13.75, 0.5) : ramp(zoom, 13.75, 0.5, 14.5, 0.22);
}

export function edgeOpacityFor(zoom: number): number {
  return ramp(zoom, 13.25, 0, 14.25, 1);
}

/** Columns stay near-solid at city scale and thin out toward street level, where they would hide the roads. */
export function columnOpacityFor(zoom: number): number {
  return ramp(zoom, 12.5, 0.9, 14.5, 0.65);
}

/* --------------------------------------------------------- camera flights */

export const FLY_MIN_MS = 600;
export const FLY_MAX_MS = 1500;

const EARTH_CIRCUMFERENCE_M = 40_075_016.686;
/** MapLibre's world is 512 px wide at zoom 0. */
const WORLD_PX_AT_ZOOM_0 = 512;

/**
 * A hop to the neighbouring cell should not take as long as a flight across the city.
 * The full duration is reached after one screen diagonal of travel or two zoom levels.
 * Positions are [lng, lat].
 */
export function flightDurationMs(trip: {
  from: [number, number];
  to: [number, number];
  fromZoom: number;
  toZoom: number;
  viewportPx: [width: number, height: number];
}): number {
  const midLat = ((trip.from[1] + trip.to[1]) / 2) * (Math.PI / 180);
  const metres = Math.hypot(
    (trip.to[0] - trip.from[0]) * 111_320 * Math.cos(midLat),
    (trip.to[1] - trip.from[1]) * 110_570,
  );
  const metresPerPx = (EARTH_CIRCUMFERENCE_M * Math.cos(midLat)) / (WORLD_PX_AT_ZOOM_0 * Math.pow(2, trip.fromZoom));
  const screens = metres / (Math.hypot(trip.viewportPx[0], trip.viewportPx[1]) * metresPerPx);
  const zoomLevels = Math.abs(trip.toZoom - trip.fromZoom);
  const share = Math.min(1, screens + zoomLevels / 2);
  return Math.round(FLY_MIN_MS + (FLY_MAX_MS - FLY_MIN_MS) * share);
}

/* --------------------------------------------------------- entrance sweep */

/** A sweep front far beyond any city: every cell is inside it. */
export const SWEEP_OPEN_KM = 1e6;

export const easeOutQuad = (t: number) => 1 - (1 - t) * (1 - t);

export interface SweepGeometry {
  /** Distance from the sweep's origin to a cell's centre; 0 for a cell that was not measured. */
  distanceKm: (h3: string) => number;
  /** The farthest measured cell. */
  maxKm: number;
  /** Width of the soft edge just inside the front. */
  featherKm: number;
}

/** Measures every cell from the point the sweep spreads out of. `origin` is [lng, lat]. */
export function sweepGeometry(cells: string[], origin: [number, number]): SweepGeometry {
  const [originLng, originLat] = origin;
  const kmPerLng = 111.32 * Math.cos((originLat * Math.PI) / 180);
  const byCell = new Map<string, number>();
  let maxKm = 0;
  for (const h3 of cells) {
    const [lat, lng] = cellToLatLng(h3);
    const km = Math.hypot((lng - originLng) * kmPerLng, (lat - originLat) * 110.57);
    byCell.set(h3, km);
    if (km > maxKm) maxKm = km;
  }
  return {
    distanceKm: (h3) => byCell.get(h3) ?? 0,
    maxKm,
    featherKm: Math.max(0.8, maxKm * 0.22),
  };
}

/** Sweep progress, tagged with the reveal it belongs to. */
export interface Wipe {
  nonce: number | null;
  t: number;
}

export interface SweepState {
  /** 0 = nothing revealed yet, 1 = fully revealed. Progress recorded for an older reveal counts as 0. */
  progress: number;
  done: boolean;
  /** Cells nearer the origin than this are shown. */
  frontKm: number;
  /** A different layer is on its way: the one on screen bows out while its replacement loads. */
  awaiting: boolean;
}

/**
 * Where the entrance sweep stands. The front only closes in over a layer that is ready
 * and still owes its entrance; in every other case it is wide open, so a layer is never
 * left half-hidden by a sweep that is not running.
 */
export function sweepState(input: {
  wipe: Wipe;
  /** Bumped whenever a search brings a different layer to the map. */
  revealNonce: number;
  hasLayer: boolean;
  /** The layer on screen is the one asked for, and the map can draw it. */
  layerReady: boolean;
  maxKm: number;
  featherKm: number;
}): SweepState {
  const progress = input.wipe.nonce === input.revealNonce ? input.wipe.t : 0;
  const done = progress >= 1;
  const sweeping = input.hasLayer && input.layerReady && !done;
  return {
    progress,
    done,
    frontKm: sweeping ? easeOutQuad(progress) * (input.maxKm + input.featherKm) : SWEEP_OPEN_KM,
    awaiting: input.hasLayer && !input.layerReady && !done,
  };
}

/**
 * H3 rings the backend sums for a catchment radius (pipeline/spatial.py `ring_for_radius`):
 * 500 m → 1, 800 m → 2, 1 km → 3, 1.5 km → 4. Python rounds halves to the even number, so this does too.
 */
export function ringForRadius(radiusM: number): number {
  const rings = (radiusM - 150) / 300;
  const floor = Math.floor(rings);
  return Math.max(1, rings - floor === 0.5 ? floor + (floor % 2) : Math.round(rings));
}
