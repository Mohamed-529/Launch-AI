"use client";

import { useEffect, useMemo, useState } from "react";
import type { HexCell } from "@/types/launchgrid";
import type { CellSweep } from "./layers";
import { sweepGeometry, sweepState, type Wipe } from "./mapMath";

/** How long a newly arrived hexagon layer takes to sweep outward from its origin. */
const SWEEP_MS = 900;

/**
 * The hexagon layer's entrance: a front that spreads from the origin and reveals the cells
 * it passes. It runs when a layer first appears and when a search brings a different one
 * (`revealNonce` changes); the rules for that are in `sweepState`, this hook only keeps
 * time and hands the layers what to mask.
 */
export function useEntranceSweep({
  layer,
  layerReady,
  revealNonce,
  originLng,
  originLat,
  reducedMotion,
}: {
  /** The layer on the map right now, if any. */
  layer: { businessId: string; cells: HexCell[] } | null;
  /** That layer is the one asked for (nothing newer is loading) and the map can draw it. */
  layerReady: boolean;
  /** Bumped whenever a search brings a different layer to the map. */
  revealNonce: number;
  /** Where the sweep spreads from. */
  originLng: number;
  originLat: number;
  reducedMotion: boolean;
}): {
  /** What the cell layers mask by; undefined with no layer on the map. */
  sweep: CellSweep | undefined;
  /** A different layer is on its way: the one on screen should bow out while it loads. */
  awaiting: boolean;
} {
  // Progress is tagged with the reveal it belongs to, so a newer reveal reads as 0.
  const [wipe, setWipe] = useState<Wipe>({ nonce: null, t: 0 });
  const hasLayer = Boolean(layer);
  const ready = hasLayer && layerReady;

  const geometry = useMemo(() => {
    if (!layer) return null;
    const measured = sweepGeometry(
      layer.cells.map((cell) => cell.h3_index),
      [originLng, originLat],
    );
    return {
      distanceKm: (cell: HexCell) => measured.distanceKm(cell.h3_index),
      featherKm: measured.featherKm,
      maxKm: measured.maxKm,
      // Changes when the distances do, so deck re-reads them.
      key: `${layer.businessId}|${originLng},${originLat}`,
    };
  }, [layer, originLat, originLng]);

  const { done, frontKm, awaiting } = sweepState({
    wipe,
    revealNonce,
    hasLayer,
    layerReady: ready,
    maxKm: geometry?.maxKm ?? 0,
    featherKm: geometry?.featherKm ?? 0,
  });

  useEffect(() => {
    // With nothing on the map, the next layer to arrive is an entrance again.
    if (!hasLayer) setWipe((current) => (current.nonce === null ? current : { nonce: null, t: 0 }));
  }, [hasLayer]);

  useEffect(() => {
    if (!ready || done) return;
    const nonce = revealNonce;
    if (reducedMotion) {
      setWipe({ nonce, t: 1 });
      return;
    }
    let raf = 0;
    let start = 0;
    const tick = (now: number) => {
      if (!start) start = now;
      const t = Math.min(1, (now - start) / SWEEP_MS);
      setWipe({ nonce, t });
      if (t < 1) raf = requestAnimationFrame(tick);
    };
    // Two frames: deck has to draw the fully hidden layer once before the front starts moving.
    raf = requestAnimationFrame(() => {
      raf = requestAnimationFrame(tick);
    });
    return () => cancelAnimationFrame(raf);
  }, [ready, done, revealNonce, reducedMotion]);

  const sweep = useMemo<CellSweep | undefined>(
    () =>
      geometry
        ? { distanceKm: geometry.distanceKm, key: geometry.key, frontKm, featherKm: geometry.featherKm }
        : undefined,
    [frontKm, geometry],
  );

  return { sweep, awaiting };
}
