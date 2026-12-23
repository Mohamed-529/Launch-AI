"use client";

import { useCallback, useEffect, useRef, type RefObject } from "react";
import type { MapRef } from "react-map-gl/maplibre";
import { heightTransition, type LayerMotion } from "./layerMotion";
import { raiseCamera, raisedOffset } from "./raise";

/**
 * Keeps HTML markers on top of their 3D columns.
 *
 * MapLibre pins rank markers and the call-out to the ground; in 3D they belong on the
 * column top, next to the ring deck draws there. Every element carrying `data-raise`
 * (its cell's elevation), `data-lng` and `data-lat` gets shifted up by hand. This has to
 * keep pace with the camera frame by frame, which React state would not, so the shift is
 * written straight to the element's `translate`.
 *
 * `columnScale` is metres per unit of elevation once the columns stop moving (0 on the
 * flat map). While they rise or sink, the markers follow with the same timing deck gives
 * the columns. Returns the function to call on every camera move.
 */
export function useRaisedMarkers(mapRef: RefObject<MapRef | null>, columnScale: number, motion: LayerMotion): () => void {
  const heightTween = useRef({ from: 0, to: 0, start: 0, duration: 0, easing: (t: number) => t });

  // Where the columns are right now, mid-rise included.
  const liveColumnScale = useCallback((now: number) => {
    const tween = heightTween.current;
    if (tween.duration <= 0) return tween.to;
    const t = Math.min(1, Math.max(0, (now - tween.start) / tween.duration));
    return tween.from + (tween.to - tween.from) * tween.easing(t);
  }, []);

  const applyRaise = useCallback(() => {
    const map = mapRef.current;
    if (!map) return;
    const nodes = map.getContainer().querySelectorAll<HTMLElement>("[data-raise]");
    if (nodes.length === 0) return;
    const scale = liveColumnScale(performance.now());
    const lens = scale > 0 ? raiseCamera(map.getMap()) : null;
    nodes.forEach((node) => {
      let next = "";
      if (lens) {
        const ground = map.project([Number(node.dataset.lng), Number(node.dataset.lat)]);
        const [dx, dy] = raisedOffset(ground, Number(node.dataset.raise) * scale, lens);
        if (dx !== 0 || dy !== 0) next = `${dx.toFixed(1)}px ${dy.toFixed(1)}px`;
      }
      if (node.style.translate !== next) node.style.translate = next;
    });
  }, [liveColumnScale, mapRef]);

  useEffect(() => {
    const start = performance.now();
    const timing = heightTransition(motion);
    heightTween.current = { from: liveColumnScale(start), to: columnScale, start, ...timing };
    let raf = 0;
    const step = () => {
      const elapsed = performance.now() - start;
      applyRaise();
      if (elapsed < timing.duration) raf = requestAnimationFrame(step);
    };
    step();
    return () => cancelAnimationFrame(raf);
  }, [applyRaise, columnScale, liveColumnScale, motion]);

  // Markers come and go with selections and results; place whatever is on the map after each render.
  useEffect(() => {
    applyRaise();
  });

  return applyRaise;
}
