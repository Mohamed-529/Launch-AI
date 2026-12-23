"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Marker, type MapLayerMouseEvent, type MapRef } from "react-map-gl/maplibre";
import type { MapboxOverlay } from "@deck.gl/mapbox";
import { cellToLatLng, latLngToCell } from "h3-js";
import { Crosshair, Home, Play } from "lucide-react";
import { Button, cx } from "@/components/blueprint/primitives";
import { api } from "@/lib/api/client";
import { cityMeta } from "@/lib/city";
import { useFade, usePrefersReducedMotion } from "@/lib/hooks";
import { useI18n } from "@/lib/useI18n";
import { useSpotFigures } from "@/lib/useSpotFigures";
import { useWorkspaceStore } from "@/stores/useWorkspaceStore";
import type { AnchorPoint, BusinessType, HexCell, LngLat, PoiPoint } from "@/types/citylyst";
import { BlueprintMap } from "./BlueprintMap";
import { DEFAULT_CALLOUT_PLACEMENT, chooseCalloutPlacement, type CalloutPlacement } from "./calloutPlacement";
import { fitView } from "./fitView";
import { CALLOUT_Z, HexCallout } from "./HexCallout";
import { MapHud, MapLegend, type LegendView } from "./MapHud";
import { columnOpacityFor, edgeOpacityFor, elevationScaleFor, fillOpacityFor, flightDurationMs } from "./mapMath";
import { MapTooltip } from "./MapTooltip";
import { raiseCamera, raisedOffset } from "./raise";
import { useEntranceSweep } from "./useEntranceSweep";
import { useMapPointer } from "./useMapPointer";
import { useRaisedMarkers } from "./useRaisedMarkers";
import {
  BLUEPRINT,
  INK,
  SIGNAL,
  LIFT_MS,
  anchorLayer,
  cellElevation,
  cellRingLayer,
  columnFrameLayer,
  competitorLayer,
  gapDepthLayer,
  gapEdgeLayer,
  gapHexLayer,
  peerArcLayer,
  type LayerMotion,
  type RingCell,
  catchmentLayer,
  ringLayer,
} from "./layers";

/** The tilt and turn between the flat map and the 3D view. */
const POSE_MS = 900;
const PITCH_3D = 50;
/* Framing results (fitView): close enough to tell the markers apart, never so close the area is lost. */
const FIT_MAX_ZOOM = 13.6;
const FIT_PADDING = 96;
const FIT_PADDING_COMPACT = 32;
/** The phone's search box and one-row toolbar, which float over the top of the map. */
const HUD_HEIGHT_COMPACT = 88;
const BEARING_3D = -14;
const PEER_FADE_MS = 300;
/** Rank markers arrive one after another, best first. */
const RANK_STAGGER_MS = 40;
/** While the user aims at a spot on the street map, the cells drop back to this share of their strength. */
const AIMING_DIM = 0.35;
/** For marks that must keep up with the pointer: no transitions at all. */
const STILL: LayerMotion = { animate: false, lifting: false };

/* Stacking of the HTML markers, back to front: the pins, the rank markers, the rank marker
   the pointer is on, the call-out, the selected rank marker. All of it stays under the
   panels floating over the map (z-10). */
const Z_PIN = 2;
const Z_RANK = 3;
const Z_RANK_HOT = CALLOUT_Z - 1;
const Z_RANK_ACTIVE = CALLOUT_Z + 1;

/**
 * Neighbouring cells put their rank markers on top of each other at city zoom. The better
 * rank goes in front, so #1 is never the one buried under #2 and #4. Past the levels
 * there are, the lowest ranks share the back.
 */
function rankZ(index: number): number {
  return Math.max(Z_RANK, Z_RANK_HOT - 1 - index);
}

/** How long the flight from the map's current view to `target` should take. */
function flightMs(map: MapRef, target: { center: LngLat; zoom: number }): number {
  const from = map.getCenter();
  const container = map.getContainer();
  return flightDurationMs({
    from: [from.lng, from.lat],
    to: target.center,
    fromZoom: map.getZoom(),
    toZoom: target.zoom,
    viewportPx: [container.clientWidth, container.clientHeight],
  });
}

export default function CityMapCanvas({
  businessTypes,
  compact = false,
}: {
  businessTypes: BusinessType[];
  /** Narrow screens: a bottom sheet covers the lower half, so chrome shrinks and the camera aims higher. */
  compact?: boolean;
}) {
  const mapRef = useRef<MapRef>(null);
  const overlayRef = useRef<MapboxOverlay | null>(null);
  const settleTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const poseTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const reducedMotion = usePrefersReducedMotion();
  // The pointer, and whether the camera is travelling: pointer overlays step aside while it is.
  const {
    pointer,
    target: pointerTarget,
    moving,
    settled,
    bumpSettled,
    onMouseMove: handleMouseMove,
    onMouseOut: handleMouseOut,
    onMoveStart: handleMoveStart,
    onMoveEnd: handleMoveEnd,
  } = useMapPointer(mapRef, overlayRef);

  const mode = useWorkspaceStore((s) => s.mode);
  const runStatus = useWorkspaceStore((s) => s.runStatus);
  const view3d = useWorkspaceStore((s) => s.view3d);
  const heatmapBusinessId = useWorkspaceStore((s) => s.heatmapBusinessId);
  const selected = useWorkspaceStore((s) => s.selected);
  const hoveredRecId = useWorkspaceStore((s) => s.hoveredRecId);
  const result = useWorkspaceStore((s) => s.result);
  const camera = useWorkspaceStore((s) => s.camera);
  const home = useWorkspaceStore((s) => s.home);
  const maxDistanceKm = useWorkspaceStore((s) => s.maxDistanceKm);
  const pinMode = useWorkspaceStore((s) => s.pinMode);
  const inspectPoint = useWorkspaceStore((s) => s.inspectPoint);
  const peerFlash = useWorkspaceStore((s) => s.peerFlash);
  const showPeers = useWorkspaceStore((s) => s.showPeers);
  const showCells = useWorkspaceStore((s) => s.showCells);
  const cellRevealNonce = useWorkspaceStore((s) => s.cellRevealNonce);
  const showCompetitors = useWorkspaceStore((s) => s.showCompetitors);
  const showAnchors = useWorkspaceStore((s) => s.showAnchors);
  const basemap = useWorkspaceStore((s) => s.basemap);
  const setHome = useWorkspaceStore((s) => s.setHome);
  const inspectAt = useWorkspaceStore((s) => s.inspectAt);
  const selectCell = useWorkspaceStore((s) => s.selectCell);
  const selectRecommendation = useWorkspaceStore((s) => s.selectRecommendation);
  const setHoveredRec = useWorkspaceStore((s) => s.setHoveredRec);
  const applyMrAPreset = useWorkspaceStore((s) => s.applyMrAPreset);
  const run = useWorkspaceStore((s) => s.run);
  const { bi, bizShort, bizName } = useI18n();

  const [layerData, setLayerData] = useState<{ businessId: string; cells: HexCell[]; competitors: PoiPoint[] } | null>(
    null,
  );
  const [layerError, setLayerError] = useState(false);
  const [anchors, setAnchors] = useState<AnchorPoint[]>([]);
  const [zoom, setZoom] = useState(() => cityMeta().zoom);
  const [mapReady, setMapReady] = useState(false);
  const [labelLayerId, setLabelLayerId] = useState<string | undefined>(undefined);
  const [extruded, setExtruded] = useState(false);
  const [lift, setLift] = useState(0);
  // True for the length of a 2D/3D switch, so the rise eases while zoom-driven height changes stay brisk.
  const [lifting, setLifting] = useState(false);
  const [calloutPlacement, setCalloutPlacement] = useState<CalloutPlacement>(DEFAULT_CALLOUT_PLACEMENT);
  const rootRef = useRef<HTMLDivElement>(null);

  /* ------------------------------------------------------------- data */
  useEffect(() => {
    let alive = true;
    api
      .anchors()
      .then((data) => alive && setAnchors(data))
      .catch(() => undefined);
    return () => {
      alive = false;
    };
  }, []);

  useEffect(() => {
    if (!heatmapBusinessId) return;
    let alive = true;
    setLayerError(false);
    Promise.all([api.cellLayer(heatmapBusinessId), api.competitors(heatmapBusinessId)])
      .then(([layer, competitors]) => {
        if (alive) setLayerData({ businessId: heatmapBusinessId, cells: layer.cells, competitors });
      })
      .catch(() => alive && setLayerError(true));
    return () => {
      alive = false;
    };
  }, [heatmapBusinessId]);

  const layerLoading = Boolean(heatmapBusinessId) && layerData?.businessId !== heatmapBusinessId && !layerError;
  const activeLayer = heatmapBusinessId ? layerData : null;
  const activeBusiness = businessTypes.find((b) => b.id === (activeLayer?.businessId ?? heatmapBusinessId));

  /* ----------------------------------------------------- entrance sweep */
  // The sweep spreads from the user's home pin when there is one, otherwise from the city centre.
  const [originLng, originLat] = home && mode === "recommend" ? home : cityMeta().center;
  const { sweep, awaiting: awaitingSweep } = useEntranceSweep({
    layer: activeLayer,
    layerReady: !layerLoading && mapReady,
    revealNonce: cellRevealNonce,
    originLng,
    originLat,
    reducedMotion,
  });

  /* ----------------------------------------------------------- camera */
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !mapReady || !camera) return;
    // The sheet rests at 52dvh, so that much of the map's lower edge is covered.
    const coveredBottom = compact ? Math.round(window.innerHeight * 0.52) : 0;
    const coveredTop = compact ? HUD_HEIGHT_COMPACT : 0;
    const container = map.getContainer();
    const framed = camera.fit
      ? fitView(camera.fit, {
          width: container.clientWidth,
          height: container.clientHeight,
          coveredBottom,
          coveredTop,
          // Room for the markers themselves and the panels floating over the map.
          padding: compact ? FIT_PADDING_COMPACT : FIT_PADDING,
          maxZoom: FIT_MAX_ZOOM,
          minZoom: cityMeta().zoom - 1.5,
        })
      : null;
    const pose = {
      center: framed ? framed.center : camera.center,
      zoom: framed ? framed.zoom : compact ? camera.zoom - 0.6 : camera.zoom,
      pitch: view3d ? PITCH_3D : 0,
      bearing: (view3d ? BEARING_3D : 0) + (view3d ? (camera.bearing ?? 0) : 0),
      padding: { top: coveredTop, left: 0, right: 0, bottom: coveredBottom },
    };
    if (settleTimer.current) clearTimeout(settleTimer.current);
    // A flight carries its own tilt and turn, so it takes over from a pending 2D/3D correction.
    if (poseTimer.current) clearTimeout(poseTimer.current);
    poseTimer.current = null;
    if (reducedMotion) {
      map.jumpTo(pose);
    } else {
      const duration = flightMs(map, pose);
      map.flyTo({ ...pose, duration, essential: true });
      // Flights are frame-driven: in a background or occluded tab they get no frames and
      // never land. If the camera is not at its target once the flight should be over
      // (and the user has not taken the wheel), apply the pose directly.
      settleTimer.current = setTimeout(() => {
        const center = map.getCenter();
        const arrived =
          Math.abs(center.lng - pose.center[0]) + Math.abs(center.lat - pose.center[1]) < 0.002 &&
          Math.abs(map.getZoom() - pose.zoom) < 0.1;
        if (!arrived) map.jumpTo(pose);
      }, duration + 600);
    }
    // The 2D/3D pose is handled by its own effect; this one only reacts to new commands.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [camera, mapReady]);

  useEffect(
    () => () => {
      if (settleTimer.current) clearTimeout(settleTimer.current);
      if (poseTimer.current) clearTimeout(poseTimer.current);
    },
    [],
  );

  useEffect(() => {
    const map = mapRef.current;
    if (!map || !mapReady) return;
    const pose = { pitch: view3d ? PITCH_3D : 0, bearing: view3d ? BEARING_3D : 0 };
    // Skip when already in pose: easeTo would otherwise cancel a camera flight in progress.
    const inPose = Math.abs(map.getPitch() - pose.pitch) < 0.5 && Math.abs(map.getBearing() - pose.bearing) < 0.5;
    if (poseTimer.current) clearTimeout(poseTimer.current);
    poseTimer.current = null;
    if (!inPose) {
      if (reducedMotion) {
        map.jumpTo(pose);
      } else {
        map.easeTo({ ...pose, duration: POSE_MS });
        // The same safety net flights have. An ease gets no frames in a hidden tab, and a click
        // on the map cuts it short; either way the map must not stay half-tilted in the wrong
        // mode. Only the tilt is checked: a flight or the user may have turned the map since.
        poseTimer.current = setTimeout(() => {
          poseTimer.current = null;
          if (Math.abs(map.getPitch() - pose.pitch) >= 0.5) map.jumpTo(pose);
        }, POSE_MS + 600);
      }
    }

    // Raise columns after the layer is extruded, lower them before it flattens.
    let timer: ReturnType<typeof setTimeout> | undefined;
    let raf = 0;
    setLifting(true);
    if (view3d) {
      setExtruded(true);
      raf = requestAnimationFrame(() => setLift(1));
    } else {
      setLift(0);
      timer = setTimeout(() => setExtruded(false), reducedMotion ? 0 : LIFT_MS + 30);
    }
    // Once the rise or fall is over, heights only follow the zoom.
    const settle = setTimeout(() => setLifting(false), LIFT_MS + 60);
    return () => {
      if (timer) clearTimeout(timer);
      clearTimeout(settle);
      cancelAnimationFrame(raf);
    };
  }, [view3d, mapReady, reducedMotion]);

  const motion = useMemo<LayerMotion>(() => ({ animate: !reducedMotion, lifting }), [lifting, reducedMotion]);

  /* ------------------------------------------------------- deck layers */
  const recommendations = result?.recommendations;
  const hoveredRec = recommendations?.find((r) => r.id === hoveredRecId);
  const inspectCell = useMemo(
    () => (inspectPoint ? latLngToCell(inspectPoint[1], inspectPoint[0], 9) : null),
    [inspectPoint],
  );

  // The cell under the pointer. Deck hands back the same data object per cell, so this
  // only changes (and the layers only rebuild) when the pointer crosses into another cell.
  const pointerCell = moving || pinMode || !showCells ? undefined : pointerTarget?.cell;

  // Aiming at a spot (pinning home, or picking a point to check) is done on the street map.
  const aiming = pinMode || (mode === "inspect_point" && !inspectPoint);
  const cellsVisible = showCells && !awaitingSweep;

  const peerTarget = useMemo(() => {
    if (selected && showPeers) {
      const peers = selected.comparable_areas.peer_cells;
      return {
        origin: selected.centroid,
        originCell: selected.h3_index,
        cells: peers.map((p) => p.h3_index),
        ends: peers.map((p) => p.centroid),
      };
    }
    if (peerFlash) {
      const ends = peerFlash.cells.map((h) => {
        const [lat, lng] = cellToLatLng(h);
        return [lng, lat] as LngLat;
      });
      const originCell = latLngToCell(peerFlash.origin[1], peerFlash.origin[0], 9);
      return { origin: peerFlash.origin, originCell, cells: peerFlash.cells, ends };
    }
    return null;
  }, [peerFlash, selected, showPeers]);
  const peerView = useFade(peerTarget, PEER_FADE_MS);

  const cellIndex = useMemo(
    () => new Map((activeLayer?.cells ?? []).map((cell) => [cell.h3_index, cell])),
    [activeLayer],
  );

  /* ------------------------------------------------ raised HTML markers */
  // In 3D, rank markers and the call-out sit on their column's top (see useRaisedMarkers).
  // This is the elevation each of them is lifted by; undefined for a cell not on the map.
  const raiseOf = (h3: string): number | undefined => {
    const cell = cellIndex.get(h3);
    return cell ? cellElevation(cell) : undefined;
  };
  // Metres per unit of elevation once the columns stop moving; 0 on the flat map or with cells hidden.
  const columnScale = cellsVisible ? lift * elevationScaleFor(zoom) : 0;
  const applyRaise = useRaisedMarkers(mapRef, columnScale, motion);

  const layers = useMemo(() => {
    const list = [];
    const elevationScale = lift * elevationScaleFor(zoom);
    // Where a cell's marks belong: on top of its column in 3D, on the ground otherwise.
    const topOf = (h3: string): number => {
      const cell = cellsVisible ? cellIndex.get(h3) : undefined;
      return cell ? cellElevation(cell) * elevationScale : 0;
    };
    const ring = (h3: string): RingCell => ({ h3, z: topOf(h3) });

    if (activeLayer) {
      const dim = aiming ? AIMING_DIM : 1;
      if (extruded && cellsVisible) {
        list.push(
          gapDepthLayer({ cells: activeLayer.cells, businessId: activeLayer.businessId, elevationScale, sweep, motion }),
        );
      }
      // Both stay mounted while hidden so the toggle and the 2D/3D switch fade instead of popping.
      list.push(
        gapHexLayer({
          cells: activeLayer.cells,
          businessId: activeLayer.businessId,
          extruded,
          elevationScale,
          opacity: cellsVisible ? (extruded ? columnOpacityFor(zoom) : fillOpacityFor(zoom)) * dim : 0,
          pickable: cellsVisible,
          sweep,
          motion,
          // Flat cells go under the basemap's labels. Columns stand on top of the map, labels
          // included: a street name printed across a column in front of it would read as wrong depth.
          beforeId: extruded ? undefined : labelLayerId,
        }),
        gapEdgeLayer({
          cells: activeLayer.cells,
          businessId: activeLayer.businessId,
          opacity: cellsVisible && !extruded ? edgeOpacityFor(zoom) * dim : 0,
          sweep,
          motion,
          beforeId: labelLayerId,
        }),
      );
    }
    if (home && mode === "recommend") {
      list.push(
        ringLayer({ id: "home-ring", center: home, radiusM: maxDistanceKm * 1000, color: BLUEPRINT, fillAlpha: 8 }),
      );
    }
    if (selected) {
      list.push(
        catchmentLayer({
          id: "catchment",
          h3Index: selected.h3_index,
          radiusM: selected.catchment_radius_m,
          color: INK,
        }),
      );
    }
    if (peerView.value) {
      const { origin, originCell, cells, ends } = peerView.value;
      const opacity = peerView.shown ? 1 : 0;
      list.push(
        cellRingLayer({ id: "peer-cells", cells: cells.map(ring), color: BLUEPRINT, width: 2, opacity, motion }),
        peerArcLayer({
          origin: [origin[0], origin[1], topOf(originCell)],
          peers: ends.map((end, i) => [end[0], end[1], topOf(cells[i])]),
          opacity,
          motion,
        }),
      );
    }
    if (activeLayer && showCompetitors && zoom >= 12.4) list.push(competitorLayer(activeLayer.competitors));
    // Landmarks explain a scored map; on the empty start map they look like results.
    if (activeLayer && showAnchors) list.push(anchorLayer(anchors));
    // Single-cell rings carry the cell in their id: a new cell is a new ring, not one that slides over.
    if (hoveredRec && hoveredRec.id !== selected?.id) {
      const h3 = hoveredRec.h3_index;
      list.push(cellRingLayer({ id: `hover-cell-${h3}`, cells: [ring(h3)], color: SIGNAL, width: 2.5, motion }));
    }
    if (inspectCell && mode === "inspect_point") {
      list.push(
        cellRingLayer({ id: `inspect-cell-${inspectCell}`, cells: [ring(inspectCell)], color: INK, width: 2.5, motion }),
      );
    }
    if (pointerCell && activeLayer) {
      if (extruded) {
        list.push(columnFrameLayer({ id: "pointer-column", cell: pointerCell, elevationScale, color: INK, motion }));
      } else if (pointerCell.h3_index !== selected?.h3_index) {
        // The selected cell already wears a heavier outline. Flat and instant: it tracks the pointer.
        list.push(
          cellRingLayer({
            id: "pointer-cell",
            cells: [{ h3: pointerCell.h3_index, z: 0 }],
            color: INK,
            width: 1.5,
            alpha: 170,
            motion: STILL,
          }),
        );
      }
    }
    if (selected) {
      const h3 = selected.h3_index;
      const cell = cellsVisible ? cellIndex.get(h3) : undefined;
      // In 3D the frame runs from the ring on the column top down to the marker at its foot.
      if (extruded && cell) {
        list.push(columnFrameLayer({ id: "selected-column", cell, elevationScale, color: INK, motion }));
      }
      list.push(cellRingLayer({ id: `selected-cell-${h3}`, cells: [ring(h3)], color: INK, width: 3, motion }));
    }
    return list;
  }, [
    activeLayer,
    aiming,
    anchors,
    cellIndex,
    cellsVisible,
    extruded,
    home,
    hoveredRec,
    inspectCell,
    labelLayerId,
    lift,
    maxDistanceKm,
    mode,
    motion,
    peerView,
    pointerCell,
    selected,
    showAnchors,
    showCompetitors,
    sweep,
    zoom,
  ]);

  /* ------------------------------------------------------ interactions */
  // The user grabbed the map: their gesture wins over any pending camera correction.
  const cancelSettle = useCallback(() => {
    if (settleTimer.current) clearTimeout(settleTimer.current);
    settleTimer.current = null;
    if (poseTimer.current) clearTimeout(poseTimer.current);
    poseTimer.current = null;
  }, []);

  const handleOverlay = useCallback((overlay: MapboxOverlay | null) => {
    overlayRef.current = overlay;
  }, []);

  const handleClick = useCallback(
    (event: MapLayerMouseEvent) => {
      // Markers handle their own clicks; the map also hears them because they bubble natively.
      const target = event.originalEvent?.target;
      if (target instanceof Element && target.closest(".maplibregl-marker")) return;

      const point: LngLat = [event.lngLat.lng, event.lngLat.lat];
      if (pinMode) {
        setHome(point, null);
        return;
      }
      let cell: HexCell | undefined;
      try {
        const picked = overlayRef.current?.pickObject({
          x: event.point.x,
          y: event.point.y,
          radius: 2,
          layerIds: ["gap-hex"],
        });
        cell = picked?.object as HexCell | undefined;
      } catch {
        cell = undefined;
      }
      if (mode === "inspect_point") {
        if (cell) {
          const [lat, lng] = cellToLatLng(cell.h3_index);
          void inspectAt([lng, lat]);
        } else {
          void inspectAt(point);
        }
        return;
      }
      if (cell) void selectCell(cell.h3_index);
    },
    [inspectAt, mode, pinMode, selectCell, setHome],
  );

  const crosshair = pinMode || mode === "inspect_point";
  // No cursor of our own while the map is free or travelling: MapLibre then shows its grab,
  // and grabbing during a drag, which a fixed "grab" on the canvas would hide.
  const cursor = crosshair ? "crosshair" : pointerTarget && !moving ? "pointer" : undefined;

  /* ----------------------------------------------------------- overlays */
  const showRankMarkers = mode !== "inspect_point" && recommendations && recommendations.length > 0;
  const calloutItem = selected ?? (mode !== "inspect_point" ? recommendations?.[0] : undefined);
  const calloutRaise = calloutItem ? raiseOf(calloutItem.h3_index) : undefined;
  // The same figures as the card and the details, so a survey that adds rivals moves the label on the map too.
  const calloutFigures = useSpotFigures(calloutItem ?? null, result?.ranking?.basis);

  // Picks the call-out's corner once the camera has come to rest (it is hidden while the
  // camera moves, so the switch is never seen). Measured against what actually sits on
  // the map: its edges, the bottom sheet on narrow screens, and the panels marked as obstacles.
  useEffect(() => {
    const map = mapRef.current;
    const root = rootRef.current;
    if (!calloutItem || !map || !root || !mapReady) return;
    const frame = map.getContainer().getBoundingClientRect();
    const ground = map.project(calloutItem.centroid);
    const [dx, dy] =
      columnScale > 0 && calloutRaise
        ? raisedOffset(ground, calloutRaise * columnScale, raiseCamera(map.getMap()))
        : [0, 0];
    const sheet = compact ? Math.round(window.innerHeight * 0.52) : 0;
    const obstacles = [...root.querySelectorAll("[data-map-obstacle], .maplibregl-ctrl-group")].map((element) => {
      const box = element.getBoundingClientRect();
      return {
        left: box.left - frame.left,
        top: box.top - frame.top,
        right: box.right - frame.left,
        bottom: box.bottom - frame.top,
      };
    });
    const next = chooseCalloutPlacement(
      { x: ground.x + dx, y: ground.y + dy },
      { left: 0, top: 0, right: frame.width, bottom: frame.height - sheet },
      obstacles,
    );
    setCalloutPlacement((current) =>
      current.side === next.side && current.rise === next.rise && (current.shift ?? 0) === (next.shift ?? 0)
        ? current
        : next,
    );
  }, [calloutItem, calloutRaise, columnScale, compact, mapReady, settled]);

  const layerLabel = activeBusiness
    ? `${bizShort(activeBusiness.id, activeBusiness.short_name)}${showCells ? "" : bi(" (hidden)", " (mati)")}`
    : null;
  const legendVisible = Boolean(activeLayer) && showCells;
  // The legend's note follows what is on screen: flat fills, street-zoom outlines, or 3D columns.
  const legendView: LegendView = extruded ? "columns" : edgeOpacityFor(zoom) >= 0.5 ? "outline" : "flat";
  const showEmptyPrompt = !compact && !activeLayer && runStatus === "idle" && !pinMode && mode === "recommend";

  return (
    <div ref={rootRef} className="relative h-full w-full overflow-hidden bg-[#f3f1ec]">
      <BlueprintMap
        ref={mapRef}
        layers={layers}
        onOverlay={handleOverlay}
        basemap={basemap}
        initialViewState={{ longitude: cityMeta().center[0], latitude: cityMeta().center[1], zoom: cityMeta().zoom }}
        showNavigation={!compact}
        cursor={cursor}
        onLoad={(event) => {
          // The basemap's labels start at its first symbol layer; flat cells are drawn just under it.
          setLabelLayerId(event.target.getStyle().layers.find((layer) => layer.type === "symbol")?.id);
          setMapReady(true);
        }}
        onMove={(event) => {
          const next = Math.round(event.viewState.zoom * 4) / 4;
          setZoom((current) => (current === next ? current : next));
          applyRaise();
        }}
        onMoveStart={handleMoveStart}
        onMoveEnd={handleMoveEnd}
        onDragStart={cancelSettle}
        onWheel={cancelSettle}
        onTouchStart={cancelSettle}
        onMouseMove={handleMouseMove}
        onMouseOut={handleMouseOut}
        onClick={handleClick}
      >
        {home && mode === "recommend" && (
          <Marker longitude={home[0]} latitude={home[1]} anchor="center" style={{ zIndex: Z_PIN }}>
            <span
              className="flex size-6 items-center justify-center border border-blueprint bg-surface text-blueprint shadow-float"
              title={bi("Home pin", "Pin rumah")}
            >
              <Home aria-hidden size={13} strokeWidth={1.75} />
            </span>
          </Marker>
        )}

        {inspectPoint && mode === "inspect_point" && (
          <Marker longitude={inspectPoint[0]} latitude={inspectPoint[1]} anchor="center" style={{ zIndex: Z_PIN }}>
            <span className="flex size-7 items-center justify-center rounded-full border border-strong bg-signal text-ink shadow-float">
              <Crosshair aria-hidden size={15} strokeWidth={1.75} />
            </span>
          </Marker>
        )}

        {showRankMarkers &&
          recommendations.map((item, index) => {
            const active = selected?.id === item.id;
            const hot = hoveredRecId === item.id;
            return (
              <Marker
                key={item.id}
                longitude={item.centroid[0]}
                latitude={item.centroid[1]}
                anchor="center"
                style={{ zIndex: active ? Z_RANK_ACTIVE : hot ? Z_RANK_HOT : rankZ(index) }}
              >
                {/* Two wrappers, two jobs: the outer one is lifted onto the column top in 3D, the
                    inner one plays the entrance. Neither fights the button's own hover scale. */}
                <span
                  className="block"
                  data-raise={raiseOf(item.h3_index)}
                  data-lng={item.centroid[0]}
                  data-lat={item.centroid[1]}
                >
                  <span className="bp-pop block" style={{ animationDelay: `${index * RANK_STAGGER_MS}ms` }}>
                    <button
                      type="button"
                      onClick={(event) => {
                        event.stopPropagation();
                        selectRecommendation(item);
                      }}
                      onMouseEnter={() => setHoveredRec(item.id)}
                      onMouseLeave={() => setHoveredRec(null)}
                      aria-label={bi(
                        `View recommendation ${item.rank}: ${bizName(item.business_id, item.business_name)} in ${item.area_name}`,
                        `Lihat rekomendasi ${item.rank}: ${bizName(item.business_id, item.business_name)} di ${item.area_name}`,
                      )}
                      className={cx(
                        "flex size-6 items-center justify-center border font-mono text-[11px] font-semibold shadow-float",
                        "transition-transform duration-200 ease-bp hover:scale-110",
                        active || hot ? "border-strong bg-signal text-ink" : "border-surface bg-ink text-surface",
                        active && "scale-110",
                      )}
                    >
                      {item.rank}
                    </button>
                  </span>
                </span>
              </Marker>
            );
          })}

        {calloutItem && calloutFigures && (
          <HexCallout
            key={calloutItem.id}
            position={calloutItem.centroid}
            title={`${calloutItem.rank > 0 ? `#${calloutItem.rank} · ` : ""}${bizName(calloutItem.business_id, calloutItem.business_name)}`}
            expected={calloutFigures.expected}
            existing={calloutFigures.existing}
            room={calloutFigures.room}
            note={calloutItem.area_name}
            side={calloutPlacement.side}
            rise={calloutPlacement.rise}
            shift={calloutPlacement.shift}
            hidden={moving}
            raise={calloutRaise}
          />
        )}
      </BlueprintMap>

      <MapHud
        layerLabel={layerLabel}
        loading={layerLoading}
        pointer={pointer}
        defaultOpen={false}
        legendView={compact && legendVisible ? legendView : null}
        onLayoutChange={bumpSettled}
      />
      {!compact && <MapLegend visible={legendVisible} view={legendView} />}

      {showEmptyPrompt && (
        <div className="pointer-events-none absolute inset-x-0 bottom-7 z-10 flex justify-center px-4">
          <div className="pointer-events-auto w-full max-w-[540px] border border-strong bg-surface/95 p-3.5 shadow-float backdrop-blur-[2px]">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <p className="text-[13.5px] font-semibold text-ink">
                  {bi(`Start exploring ${cityMeta().label} in 3 steps`, `Mulai jelajahi ${cityMeta().label} dalam 3 langkah`)}
                </p>
                <p className="text-[12px] text-ink-2">
                  {bi(
                    "Set your budget on the left, or try Mr. A's Rp50M story to see how it works.",
                    "Atur modal di panel kiri, atau coba contoh Pak A (Rp50 jt) untuk melihat hasilnya langsung.",
                  )}
                </p>
              </div>
              <Button
                size="sm"
                variant="primary"
                onClick={() => {
                  applyMrAPreset();
                  void run();
                }}
              >
                <Play aria-hidden size={12} strokeWidth={1.75} />
                {bi("Try Mr. A's story", "Coba contoh Pak A")}
              </Button>
            </div>
            <ol className="mt-2.5 grid grid-cols-3 gap-2 border-t border-hairline pt-2.5 text-[11.5px] leading-snug text-ink-2">
              <li className="flex items-start gap-1.5">
                <span className="mt-px flex size-4 shrink-0 items-center justify-center rounded-[2px] bg-ink font-mono text-[10px] font-semibold text-surface">
                  1
                </span>
                <span>{bi("Enter your budget on the left", "Atur modal awal di panel kiri")}</span>
              </li>
              <li className="flex items-start gap-1.5">
                <span className="mt-px flex size-4 shrink-0 items-center justify-center rounded-[2px] bg-signal font-mono text-[10px] font-semibold text-ink">
                  2
                </span>
                <span>{bi("Orange areas show open room", "Area oranye = masih banyak peluang")}</span>
              </li>
              <li className="flex items-start gap-1.5">
                <span className="mt-px flex size-4 shrink-0 items-center justify-center rounded-[2px] border border-strong bg-surface font-mono text-[10px] font-semibold text-ink">
                  3
                </span>
                <span>{bi("Click a spot for math & permits", "Klik lokasi untuk cek modal & izin")}</span>
              </li>
            </ol>
          </div>
        </div>
      )}

      {layerError && (
        <div className="absolute left-1/2 top-3 z-10 -translate-x-1/2 border border-avoid/50 bg-surface px-3 py-1.5 text-[12.5px] text-avoid shadow-float">
          {bi(
            "Could not load the map overlay. Your ranked list is unaffected.",
            "Lapisan warna peta gagal dimuat. Daftar rekomendasi tetap bisa dilihat.",
          )}
        </div>
      )}

      {pinMode && (
        <div className="absolute left-1/2 top-3 z-10 -translate-x-1/2 border border-blueprint bg-surface px-3 py-1.5 text-[12.5px] font-medium text-blueprint shadow-float">
          {bi("Click anywhere on the map to pin your home", "Klik titik mana saja di peta untuk menandai rumahmu")}
        </div>
      )}

      {mode === "inspect_point" && !inspectPoint && !pinMode && (
        <div className="absolute left-1/2 top-3 z-10 -translate-x-1/2 border border-strong bg-surface px-3 py-1.5 text-[12.5px] font-medium text-ink shadow-float">
          {bi("Click any spot on the map to see what fits there", "Klik titik mana saja di peta untuk melihat usaha yang cocok")}
        </div>
      )}

      <MapTooltip
        store={pointer}
        suspended={moving}
        aim={pinMode ? "pin" : mode === "inspect_point" ? "check" : null}
      />
    </div>
  );
}
