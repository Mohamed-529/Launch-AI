import { cellToLatLng } from "h3-js";
import type { AgentStepEvent, LngLat, MapAction } from "@/types/launchgrid";

/** Centre of an H3 cell as [lng, lat]: the point every score in the app describes. */
export function cellCenter(h3Index: string): LngLat {
  const [lat, lng] = cellToLatLng(h3Index);
  return [lng, lat];
}

/**
 * How specific a map action is: highlighted result cells and street-level fly-tos say "look here";
 * a city-wide fly-to (the city profile step) says nothing about the answer and must not win.
 */
export function actionSpecificity(action: MapAction | undefined, cityZoom: number): number {
  if (!action) return -1;
  if (action.type === "highlight_cells") return action.h3_cells && action.h3_cells.length > 0 ? 3 : 0;
  if (action.type === "show_peers") return 2;
  if (action.type === "fly_to" && action.target) return (action.zoom ?? cityZoom) > cityZoom + 0.75 ? 3 : 0;
  return 0;
}

/** The step whose map action best shows a message's answer; the later one wins among equals. */
export function pickFocusStep(steps: AgentStepEvent[], cityZoom: number): AgentStepEvent | null {
  let best: AgentStepEvent | null = null;
  let bestScore = 0;
  for (const step of steps) {
    const score = actionSpecificity(step.map_action, cityZoom);
    if (score > 0 && score >= bestScore) {
      best = step;
      bestScore = score;
    }
  }
  return best;
}
