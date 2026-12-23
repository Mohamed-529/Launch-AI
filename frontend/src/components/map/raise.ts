/**
 * Lifting an HTML marker to the top of a 3D column.
 *
 * MapLibre pins markers to the ground, while deck.gl draws the columns and the rings on
 * their tops. A marker for a cell therefore sat at the column's foot. The functions here
 * work out how far a ground point's marker has to shift on screen to land on a point
 * `height` above it, using the same camera MapLibre and deck.gl draw with, so the marker
 * stays on the column top through pans, zooms and pitch changes.
 */

const EARTH_CIRCUMFERENCE_M = 40_075_016.686;
/** MapLibre's world is 512 px wide at zoom 0. */
const WORLD_PX_AT_ZOOM_0 = 512;

/** The pitched perspective camera, in screen pixels. */
export interface RaiseCamera {
  /** Where the map centre is drawn: also the point the perspective converges on. */
  cx: number;
  cy: number;
  /** Camera-to-centre distance, in pixels at the centre's scale. */
  distance: number;
  pitchRad: number;
  /** Screen pixels per metre of height at the map centre. */
  pxPerMetre: number;
}

/** Reads the camera from live map state. Only public MapLibre getters are involved. */
export function raiseCamera(map: {
  getCenter(): { lng: number; lat: number };
  getZoom(): number;
  getPitch(): number;
  getVerticalFieldOfView(): number;
  project(lngLat: [number, number]): { x: number; y: number };
  getContainer(): { clientHeight: number };
}): RaiseCamera {
  const center = map.getCenter();
  const { x: cx, y: cy } = map.project([center.lng, center.lat]);
  const fovRad = (map.getVerticalFieldOfView() * Math.PI) / 180;
  const worldPx = WORLD_PX_AT_ZOOM_0 * Math.pow(2, map.getZoom());
  return {
    cx,
    cy,
    distance: (0.5 * map.getContainer().clientHeight) / Math.tan(fovRad / 2),
    pitchRad: (map.getPitch() * Math.PI) / 180,
    pxPerMetre: worldPx / (EARTH_CIRCUMFERENCE_M * Math.cos((center.lat * Math.PI) / 180)),
  };
}

/**
 * Screen shift, in pixels, from a ground point drawn at `ground` to the point `heightM`
 * metres above it.
 *
 * The ground point is first traced back from the screen onto the tilted ground plane
 * (`x` across, `y` away from the camera), then projected again with its height. Working
 * from the screen position keeps the map's bearing out of the maths, and going through
 * the full perspective matters: near the screen edge a tall column leans outward, so a
 * plain "move it up by h" would miss its top by many pixels.
 */
export function raisedOffset(ground: { x: number; y: number }, heightM: number, camera: RaiseCamera): [number, number] {
  if (heightM <= 0) return [0, 0];
  const { cx, cy, distance, pitchRad } = camera;
  const sin = Math.sin(pitchRad);
  const cos = Math.cos(pitchRad);
  const u = ground.x - cx;
  const v = cy - ground.y;

  // At or beyond the horizon there is no ground point to stand on.
  const reach = distance * cos - v * sin;
  if (reach <= 1e-6) return [0, 0];
  const y = (v * distance) / reach;
  const groundDepth = distance + y * sin;
  const x = (u * groundDepth) / distance;

  const heightPx = heightM * camera.pxPerMetre;
  const depth = groundDepth - heightPx * cos;
  if (depth <= 1) return [0, 0];
  const scale = distance / depth;
  return [cx + x * scale - ground.x, cy - (y * cos + heightPx * sin) * scale - ground.y];
}
