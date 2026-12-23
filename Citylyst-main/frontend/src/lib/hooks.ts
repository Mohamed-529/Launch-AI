"use client";

import { useEffect, useState, useSyncExternalStore } from "react";

function subscribeTo(query: string) {
  return (onChange: () => void) => {
    const media = window.matchMedia(query);
    media.addEventListener("change", onChange);
    return () => media.removeEventListener("change", onChange);
  };
}

/** SSR-safe media query. Returns `serverValue` until hydrated. */
export function useMediaQuery(query: string, serverValue = false): boolean {
  return useSyncExternalStore(
    subscribeTo(query),
    () => window.matchMedia(query).matches,
    () => serverValue,
  );
}

export function usePrefersReducedMotion(): boolean {
  return useMediaQuery("(prefers-reduced-motion: reduce)");
}

const noopSubscribe = () => () => {};

/** False on the server and during hydration, true once the client has mounted. */
export function useMounted(): boolean {
  return useSyncExternalStore(
    noopSubscribe,
    () => true,
    () => false,
  );
}

/**
 * Keeps a value mounted long enough to fade both ways. `shown` turns true a frame
 * after the value arrives (so there is a hidden state to fade in from) and false as
 * soon as it leaves; the value itself lingers for `ms` so the fade-out has something to draw.
 * `target` must be referentially stable between renders.
 */
export function useFade<T>(target: T | null, ms: number): { value: T | null; shown: boolean } {
  const [state, setState] = useState<{ value: T | null; shown: boolean }>({ value: null, shown: false });

  useEffect(() => {
    if (target) {
      // Swapping one value for another keeps whatever visibility is already on screen.
      setState((current) => ({ value: target, shown: current.value ? current.shown : false }));
      let frame = requestAnimationFrame(() => {
        frame = requestAnimationFrame(() => setState({ value: target, shown: true }));
      });
      return () => cancelAnimationFrame(frame);
    }
    setState((current) => (current.shown ? { ...current, shown: false } : current));
    const timer = setTimeout(() => setState({ value: null, shown: false }), ms);
    return () => clearTimeout(timer);
  }, [target, ms]);

  return state;
}

/** Desktop three-column layout kicks in at 1024px. */
export function useIsDesktop(): boolean {
  return useMediaQuery("(min-width: 1024px)", true);
}

let webglSupport: boolean | null = null;

function detectWebGl(): boolean {
  if (webglSupport === null) {
    try {
      const canvas = document.createElement("canvas");
      webglSupport = Boolean(canvas.getContext("webgl2") ?? canvas.getContext("webgl"));
    } catch {
      webglSupport = false;
    }
  }
  return webglSupport;
}

/** Whether this browser can draw the map at all. True on the server, so the markup matches until hydration. */
export function useWebGl(): boolean {
  return useSyncExternalStore(() => () => {}, detectWebGl, () => true);
}
