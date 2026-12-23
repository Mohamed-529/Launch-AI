import { DataFilterExtension, type DataFilterExtensionProps } from "@deck.gl/extensions";
import { H3HexagonLayer } from "@deck.gl/geo-layers";
import { ArcLayer, PathLayer, PolygonLayer, ScatterplotLayer } from "@deck.gl/layers";
import type { Layer } from "@deck.gl/core";
import { cellToBoundary, cellsToMultiPolygon, gridDisk } from "h3-js";
import type { AnchorPoint, HexCell, LngLat, PoiPoint } from "@/types/launchgrid";
import { BLUEPRINT, INK, PAPER, SIGNAL, cellEdgeColor, cellElevation, cellFillColor, type RGB } from "./gapScale";
import {
  COLOR_MS,
  FADE_MS,
  cellTransitions,
  deckOpacity,
  heightTransition,
  timed,
  type LayerMotion,
} from "./layerMotion";
import { ringForRadius } from "./mapMath";

// The colour scale and the motion settings live in modules of their own: they import
// nothing from deck.gl, so they can be unit-tested. Existing importers still find them here.
export { BLUEPRINT, GAP_STOPS, INK, PAPER, SIGNAL, cellElevation, gapColor, gapCss } from "./gapScale";
export { LIFT_MS, heightTransition, type LayerMotion } from "./layerMotion";

const CELL_COVERAGE = 0.93;

/**
 * Where a layer sits in the basemap's own layer stack (the map draws deck.gl layers
 * interleaved with its own). With `beforeId` the layer is drawn just under that basemap
 * layer; without it, after everything else.
 */
interface MapAnchor {
  beforeId?: string;
}

/**
 * The entrance sweep: cells nearer the origin than `frontKm` are shown, with a soft
 * edge `featherKm` wide just inside it. It only ever hides cells that are about to
 * appear; colours and heights are never touched, so nothing false is on screen mid-sweep.
 */
export interface CellSweep {
  distanceKm: (cell: HexCell) => number;
  /** Changes when the distances do, so deck re-reads them. */
  key: string;
  frontKm: number;
  featherKm: number;
}

/** One shared instance: deck re-links a layer's shaders whenever its extension list changes. */
const SWEEP_FILTER = new DataFilterExtension({ filterSize: 1 });

function sweepProps(
  sweep: CellSweep | undefined,
): DataFilterExtensionProps<HexCell> & { extensions: DataFilterExtension[] } {
  // Fade only, in both cases: shrinking cells at the edge would briefly misstate their footprint.
  if (!sweep) {
    return { extensions: [SWEEP_FILTER], getFilterValue: 0, filterRange: [-1, 1], filterTransformSize: false };
  }
  return {
    extensions: [SWEEP_FILTER],
    getFilterValue: sweep.distanceKm,
    filterRange: [-1, sweep.frontKm],
    filterSoftRange: [-1, Math.max(0, sweep.frontKm - sweep.featherKm)],
    filterTransformSize: false,
  };
}

export function gapHexLayer(opts: {
  cells: HexCell[];
  businessId: string;
  extruded: boolean;
  elevationScale: number;
  /** Lowered at street zoom so the basemap stays readable under the cells. */
  opacity?: number;
  /** Off while the layer is hidden, so invisible cells never answer the pointer. */
  pickable?: boolean;
  sweep?: CellSweep;
  motion?: LayerMotion;
  /** Basemap layer to draw under (the first label layer, for flat cells). Omit to draw on top. */
  beforeId?: string;
}): Layer {
  return new H3HexagonLayer<HexCell, DataFilterExtensionProps<HexCell> & MapAnchor>({
    id: "gap-hex",
    data: opts.cells,
    beforeId: opts.beforeId,
    ...sweepProps(opts.sweep),
    opacity: deckOpacity(opts.opacity ?? 1),
    getHexagon: (d) => d.h3_index,
    getFillColor: cellFillColor,
    getElevation: cellElevation,
    elevationScale: opts.elevationScale,
    extruded: opts.extruded,
    filled: true,
    stroked: false,
    coverage: CELL_COVERAGE,
    pickable: opts.pickable ?? true,
    highPrecision: false,
    material: { ambient: 0.82, diffuse: 0.45, shininess: 6, specularColor: [40, 38, 34] },
    ...cellTransitions({
      elevationScale: heightTransition(opts.motion),
      opacity: timed(opts.motion, FADE_MS),
      getFillColor: timed(opts.motion, COLOR_MS),
    }),
    updateTriggers: {
      getFillColor: opts.businessId,
      getElevation: opts.businessId,
      getFilterValue: opts.sweep?.key,
    },
  });
}

/**
 * Depth-only twin of the extruded columns, drawn just before them. See-through columns
 * otherwise blend with whatever stands behind them, and an orange column over a slate one
 * reads as a colour that is in neither cell. With the nearest surfaces already in the depth
 * buffer, only those get painted: each pixel is one cell's colour over the basemap.
 */
export function gapDepthLayer(opts: {
  cells: HexCell[];
  businessId: string;
  elevationScale: number;
  sweep?: CellSweep;
  motion?: LayerMotion;
}): Layer {
  return new H3HexagonLayer<HexCell, DataFilterExtensionProps<HexCell>>({
    id: "gap-hex-depth",
    data: opts.cells,
    ...sweepProps(opts.sweep),
    getHexagon: (d) => d.h3_index,
    getElevation: cellElevation,
    elevationScale: opts.elevationScale,
    extruded: true,
    filled: true,
    stroked: false,
    coverage: CELL_COVERAGE,
    pickable: false,
    highPrecision: false,
    ...cellTransitions({ elevationScale: heightTransition(opts.motion) }),
    updateTriggers: { getElevation: opts.businessId, getFilterValue: opts.sweep?.key },
    // Writes depth, leaves every colour on the canvas exactly as it was. The operations must
    // be named: luma.gl only applies blend factors when an operation is set alongside them.
    //
    // The depth is written a hair behind the true surface. Drawn inside the map's layer stack,
    // deck.gl no longer nudges each layer forward on its own, and the colour pass (a different
    // shader program, so not bit-identical depths) would flicker against this one in stripes.
    parameters: {
      depthWriteEnabled: true,
      depthBias: 1,
      depthBiasSlopeScale: 100,
      blend: true,
      blendColorOperation: "add",
      blendAlphaOperation: "add",
      blendColorSrcFactor: "zero",
      blendColorDstFactor: "one",
      blendAlphaSrcFactor: "zero",
      blendAlphaDstFactor: "one",
    },
  });
}

/**
 * Coloured edges for the same cells. They take over from the fill at street zoom:
 * the gap colour stays readable on the outline while roads and labels show through.
 */
export function gapEdgeLayer(opts: {
  cells: HexCell[];
  businessId: string;
  opacity: number;
  sweep?: CellSweep;
  motion?: LayerMotion;
  /** Basemap layer to draw under, like the fill. */
  beforeId?: string;
}): Layer {
  return new H3HexagonLayer<HexCell, DataFilterExtensionProps<HexCell> & MapAnchor>({
    id: "gap-hex-edge",
    data: opts.cells,
    beforeId: opts.beforeId,
    ...sweepProps(opts.sweep),
    opacity: deckOpacity(opts.opacity),
    getHexagon: (d) => d.h3_index,
    filled: false,
    stroked: true,
    extruded: false,
    coverage: CELL_COVERAGE,
    pickable: false,
    highPrecision: false,
    getLineColor: cellEdgeColor,
    lineWidthUnits: "pixels",
    getLineWidth: 2,
    ...cellTransitions({ opacity: timed(opts.motion, FADE_MS), getLineColor: timed(opts.motion, COLOR_MS) }),
    updateTriggers: { getLineColor: opts.businessId, getFilterValue: opts.sweep?.key },
    parameters: { depthCompare: "always" },
  });
}

/** A cell to outline, and how high its outline sits: 0 on the flat map, the column top in 3D. */
export interface RingCell {
  h3: string;
  z: number;
}

/**
 * Outlines for marked cells (selected, hovered, peers). Each ring sits at the height it is
 * given, so in 3D it rests on top of its own column instead of on the ground beneath it.
 * A ring's height moves with the columns; give a layer a new `id` when its cells change,
 * or the ring would glide across the map from the old cell to the new one.
 */
export function cellRingLayer(opts: {
  id: string;
  cells: RingCell[];
  color: RGB;
  width: number;
  alpha?: number;
  /** Animated when it changes; a layer that fades must stay mounted at 0. */
  opacity?: number;
  motion?: LayerMotion;
}): Layer {
  return new PathLayer<RingCell>({
    id: opts.id,
    data: opts.cells,
    opacity: deckOpacity(opts.opacity ?? 1),
    // GeoJSON order ([lng, lat], closed): the repeated first vertex makes the path a loop.
    getPath: (d) => cellToBoundary(d.h3, true).map(([lng, lat]): RaisedPoint => [lng, lat, d.z]),
    getColor: [...opts.color, opts.alpha ?? 255],
    getWidth: opts.width,
    widthUnits: "pixels",
    // Faces the camera, so the line keeps its width when the map is pitched.
    billboard: true,
    transitions: { opacity: timed(opts.motion, FADE_MS), getPath: heightTransition(opts.motion) },
    updateTriggers: { getPath: opts.cells.map((cell) => `${cell.h3}:${cell.z}`).join("|") },
    parameters: { depthCompare: "always" },
  });
}

/**
 * Wireframe around one extruded column, for the 3D view. It ties a mark on the column's
 * top to the ground under it, where the rank marker and the catchment ring are.
 */
export function columnFrameLayer(opts: {
  id: string;
  cell: HexCell;
  elevationScale: number;
  color: RGB;
  motion?: LayerMotion;
}): Layer {
  return new H3HexagonLayer<HexCell>({
    id: opts.id,
    data: [opts.cell],
    ...cellTransitions({ elevationScale: heightTransition(opts.motion) }),
    getHexagon: (d) => d.h3_index,
    filled: false,
    stroked: false,
    extruded: true,
    wireframe: true,
    coverage: CELL_COVERAGE,
    highPrecision: false,
    getElevation: cellElevation,
    elevationScale: opts.elevationScale,
    getLineColor: [...opts.color, 255],
    pickable: false,
  });
}

/** Ring polygon in metres around a point: the home radius. */
export function circlePolygon(center: LngLat, radiusM: number, steps = 72): LngLat[] {
  const [lng, lat] = center;
  const dLat = radiusM / 110_570;
  const dLng = radiusM / (111_320 * Math.cos((lat * Math.PI) / 180));
  const ring: LngLat[] = [];
  for (let i = 0; i <= steps; i++) {
    const a = (i / steps) * Math.PI * 2;
    ring.push([lng + Math.cos(a) * dLng, lat + Math.sin(a) * dLat]);
  }
  return ring;
}

export function ringLayer(opts: {
  id: string;
  center: LngLat;
  radiusM: number;
  color: RGB;
  fillAlpha?: number;
  width?: number;
}): Layer {
  return new PolygonLayer<{ polygon: LngLat[] }>({
    id: opts.id,
    data: [{ polygon: circlePolygon(opts.center, opts.radiusM) }],
    getPolygon: (d) => d.polygon,
    filled: true,
    stroked: true,
    getFillColor: [...opts.color, opts.fillAlpha ?? 14],
    getLineColor: [...opts.color, 255],
    lineWidthUnits: "pixels",
    getLineWidth: opts.width ?? 1.5,
    parameters: { depthCompare: "always" },
  });
}

/**
 * The hexagons whose shops the "N here" figure counts, as one outline. A circle would enclose shops the
 * count leaves out (and the other way round), so the map would contradict the card.
 */
export function catchmentLayer(opts: { id: string; h3Index: string; radiusM: number; color: RGB }): Layer {
  const outline = cellsToMultiPolygon(gridDisk(opts.h3Index, ringForRadius(opts.radiusM)), true);
  return new PolygonLayer<{ polygon: LngLat[] }>({
    id: opts.id,
    data: outline.map((polygon) => ({ polygon: polygon[0] as LngLat[] })),
    getPolygon: (d) => d.polygon,
    filled: true,
    stroked: true,
    getFillColor: [...opts.color, 10],
    getLineColor: [...opts.color, 255],
    lineWidthUnits: "pixels",
    getLineWidth: 2,
    parameters: { depthCompare: "always" },
  });
}

export function competitorLayer(points: PoiPoint[]): Layer {
  return new ScatterplotLayer<PoiPoint>({
    id: "competitors",
    data: points,
    getPosition: (d) => d.position,
    radiusUnits: "pixels",
    getRadius: 3,
    radiusMinPixels: 2,
    filled: true,
    stroked: true,
    getFillColor: [...INK, 235],
    getLineColor: [...PAPER, 255],
    lineWidthUnits: "pixels",
    getLineWidth: 1,
    pickable: false,
    parameters: { depthCompare: "always" },
  });
}

export function anchorLayer(anchors: AnchorPoint[]): Layer {
  return new ScatterplotLayer<AnchorPoint>({
    id: "anchors",
    data: anchors,
    getPosition: (d) => d.position,
    radiusUnits: "pixels",
    getRadius: 5.5,
    filled: true,
    stroked: true,
    getFillColor: [...PAPER, 235],
    getLineColor: [...BLUEPRINT, 255],
    lineWidthUnits: "pixels",
    getLineWidth: 2,
    pickable: true,
    parameters: { depthCompare: "always" },
  });
}

/** A point with a height in metres: an arc end resting on a column top. */
export type RaisedPoint = [lng: number, lat: number, z: number];

export function peerArcLayer(opts: {
  origin: RaisedPoint;
  peers: RaisedPoint[];
  opacity?: number;
  motion?: LayerMotion;
}): Layer {
  const heights = heightTransition(opts.motion);
  return new ArcLayer<RaisedPoint>({
    id: "peer-arcs",
    data: opts.peers,
    opacity: deckOpacity(opts.opacity ?? 1),
    transitions: {
      opacity: timed(opts.motion, FADE_MS),
      getSourcePosition: heights,
      getTargetPosition: heights,
    },
    updateTriggers: {
      getSourcePosition: opts.origin.join(","),
      getTargetPosition: opts.peers.map((peer) => peer[2]).join(","),
    },
    getSourcePosition: () => opts.origin,
    getTargetPosition: (d) => d,
    getSourceColor: [...SIGNAL, 230],
    getTargetColor: [...BLUEPRINT, 230],
    getWidth: 1.5,
    getHeight: 0.35,
    greatCircle: false,
    parameters: { depthCompare: "always" },
  });
}
