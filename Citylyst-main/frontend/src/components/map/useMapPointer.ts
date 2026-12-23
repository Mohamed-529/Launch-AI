"use client";

import { useCallback, useEffect, useRef, useState, type RefObject } from "react";
import type { MapLayerMouseEvent, MapRef } from "react-map-gl/maplibre";
import type { MapboxOverlay } from "@deck.gl/mapbox";
import { latLngToCell } from "h3-js";
import type { AnchorPoint, HexCell } from "@/types/launchgrid";
import { createPointerStore, type PointerStore } from "./MapTooltip";

/** Overlays return this long after the camera stops, so a burst of wheel ticks does not flicker them. */
const CALM_MS = 140;

/** What the map itself needs to know about the pointer: which cell, and whether a crowd puller. */
export interface PointerTarget {
  cell?: HexCell;
  anchor: boolean;
}

/**
 * Everything about the pointer over the map, and the camera motion that decides when its
 * overlays may show.
 *
 * The pointer's position changes every frame it moves, so it lives in a store outside
 * React: only the tooltip and the read-out line subscribe to it. The map component gets
 * the coarser `target`, which changes only when the pointer crosses into another cell.
 *
 * `moving` is true while the camera travels (a drag, a zoom, a flight). Pointer overlays
 * step aside for that long, and nothing is picked mid-flight: it would chase a moving target.
 */
export function useMapPointer(mapRef: RefObject<MapRef | null>, overlayRef: RefObject<MapboxOverlay | null>) {
  const frame = useRef(0);
  const pendingMove = useRef<{ x: number; y: number } | null>(null);
  const movingRef = useRef(false);
  const moveFrame = useRef(0);
  const calmTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const [pointer] = useState<PointerStore>(createPointerStore);
  const [target, setTarget] = useState<PointerTarget | null>(null);
  const [moving, setMoving] = useState(false);
  // Bumped when the camera settles, so screen-space decisions (the call-out's corner) re-evaluate.
  const [settled, setSettled] = useState(0);

  // Reads what is under the last known pointer position, at most once per frame.
  const refresh = useCallback(() => {
    if (frame.current) return;
    frame.current = requestAnimationFrame(() => {
      frame.current = 0;
      const p = pendingMove.current;
      const map = mapRef.current;
      if (!p || !map || movingRef.current) return;
      let picked: { layer?: { id: string } | null; object?: unknown } | null = null;
      try {
        picked = overlayRef.current?.pickObject({ x: p.x, y: p.y, radius: 2 }) ?? null;
      } catch {
        picked = null;
      }
      const cell = picked?.layer?.id === "gap-hex" ? (picked.object as HexCell) : undefined;
      const anchor = picked?.layer?.id === "anchors" ? (picked.object as AnchorPoint) : undefined;
      const { lng, lat } = map.unproject([p.x, p.y]);
      pointer.set({
        x: p.x,
        y: p.y,
        lat,
        lng,
        h3: cell?.h3_index ?? latLngToCell(lat, lng, 9),
        flip: p.x > map.getContainer().clientWidth - 250,
        cell,
        anchor,
      });
      const onAnchor = Boolean(anchor);
      // Deck hands back the same data object per cell, so this only changes on a crossing.
      setTarget((current) => {
        if (!cell && !onAnchor) return null;
        return current && current.cell === cell && current.anchor === onAnchor ? current : { cell, anchor: onAnchor };
      });
    });
  }, [mapRef, overlayRef, pointer]);

  const onMouseMove = useCallback(
    (event: MapLayerMouseEvent) => {
      pendingMove.current = { x: event.point.x, y: event.point.y };
      refresh();
    },
    [refresh],
  );

  const onMouseOut = useCallback(() => {
    pendingMove.current = null;
    pointer.set(null);
    setTarget(null);
  }, [pointer]);

  const onMoveStart = useCallback(() => {
    if (calmTimer.current) clearTimeout(calmTimer.current);
    calmTimer.current = null;
    if (movingRef.current || moveFrame.current) return;
    // A jumpTo starts and ends in the same tick; waiting a frame keeps it from blinking the overlays.
    moveFrame.current = requestAnimationFrame(() => {
      moveFrame.current = 0;
      movingRef.current = true;
      setMoving(true);
    });
  }, []);

  const onMoveEnd = useCallback(() => {
    cancelAnimationFrame(moveFrame.current);
    moveFrame.current = 0;
    setSettled((n) => n + 1);
    if (!movingRef.current) {
      refresh();
      return;
    }
    if (calmTimer.current) clearTimeout(calmTimer.current);
    calmTimer.current = setTimeout(() => {
      calmTimer.current = null;
      movingRef.current = false;
      setMoving(false);
      // The camera may have carried a different cell under a pointer that never moved.
      refresh();
    }, CALM_MS);
  }, [refresh]);

  /** For layout changes that are not camera moves (a panel opening) but move the same decisions. */
  const bumpSettled = useCallback(() => setSettled((n) => n + 1), []);

  useEffect(
    () => () => {
      cancelAnimationFrame(frame.current);
      cancelAnimationFrame(moveFrame.current);
      if (calmTimer.current) clearTimeout(calmTimer.current);
    },
    [],
  );

  return { pointer, target, moving, settled, bumpSettled, onMouseMove, onMouseOut, onMoveStart, onMoveEnd };
}
