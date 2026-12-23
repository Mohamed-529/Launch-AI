/**
 * How the map's layers move: one place for the durations and easings, shared by the
 * deck.gl layers and by the HTML markers that have to keep pace with them. No deck.gl
 * imports, so the rules (most of all "no motion when the user asked for less") can be
 * unit-tested (layerMotion.test.ts).
 */

/** How the layers should move this frame. Every layer reads it, so they all move together. */
export interface LayerMotion {
  /** False under prefers-reduced-motion: every transition is skipped. */
  animate: boolean;
  /** True while columns rise or sink for a 2D/3D switch. Otherwise heights just follow the zoom. */
  lifting: boolean;
}

export const FADE_MS = 300;
export const COLOR_MS = 320;
export const LIFT_MS = 650;
/** Zoom arrives in quarter steps; this is long enough to hide the step, short enough not to lag the hand. */
export const HEIGHT_FOLLOW_MS = 150;

const easeOutCubic = (t: number) => 1 - Math.pow(1 - t, 3);
const linear = (t: number) => t;

/** A fade or colour change of `duration` ms, or none at all under reduced motion. */
export const timed = (motion: LayerMotion | undefined, duration: number) => ({
  duration: motion?.animate === false ? 0 : duration,
});

/**
 * One setting for everything that has a height (columns, frames, rings, arc ends, and the
 * HTML markers lifted onto column tops), so they stay locked together.
 */
export function heightTransition(motion: LayerMotion | undefined): { duration: number; easing: (t: number) => number } {
  if (motion?.animate === false) return { duration: 0, easing: linear };
  // Without motion info (the landing preview) the only height change is the rise.
  return !motion || motion.lifting
    ? { duration: LIFT_MS, easing: easeOutCubic }
    : { duration: HEIGHT_FOLLOW_MS, easing: linear };
}

/** The id deck.gl's H3HexagonLayer gives the layer that actually draws its cells. */
export const CELL_SUBLAYER = "hexagon-cell";

/**
 * Transitions for a hexagon layer, placed on the layer that draws the cells.
 *
 * deck.gl's H3HexagonLayer is a wrapper around that layer. Given `transitions` itself, the
 * wrapper animates the value and hands every step down, where the drawing layer (which is
 * passed the same settings) starts a transition of its own toward each step. Two things go
 * wrong. The motion takes twice as long as asked, so columns trail the markers that ride
 * on them. And the wrapper never hands down its last step: the cells settle on the one
 * before it. At 60 fps that is a hair short of the target; after one slow frame (a busy
 * laptop, a window that was covered) it is wherever the cells stood before, up to a layer
 * that was switched back on and stays invisible.
 *
 * Spread the result into the layer's props instead of setting `transitions`.
 */
export function cellTransitions<T extends object>(
  transitions: T,
): { _subLayerProps: Record<typeof CELL_SUBLAYER, { transitions: T }> } {
  return { _subLayerProps: { [CELL_SUBLAYER]: { transitions } } };
}

/**
 * deck.gl draws a layer at opacity^(1/2.2), so 0.22 would land near 0.5 on screen.
 * Callers pass the opacity they want to see; this undoes the curve.
 */
export const deckOpacity = (visual: number) => Math.pow(Math.min(1, Math.max(0, visual)), 2.2);
