"use client";

import { forwardRef, useEffect, useState, type ReactNode } from "react";
import MapGL, {
  AttributionControl,
  NavigationControl,
  useControl,
  type MapProps,
  type MapRef,
} from "react-map-gl/maplibre";
import { MapboxOverlay } from "@deck.gl/mapbox";
import type { LayersList } from "@deck.gl/core";
import type { Map as MapLibreMap } from "maplibre-gl";
import "maplibre-gl/dist/maplibre-gl.css";
import { cityMeta } from "@/lib/city";
import { useI18n } from "@/lib/useI18n";

/**
 * Keyless, open basemap (OpenFreeMap "positron", OpenMapTiles schema, OSM data).
 * Override with NEXT_PUBLIC_MAP_STYLE_URL to point at another MapLibre style.
 */
export const MAP_STYLE_URL =
  process.env.NEXT_PUBLIC_MAP_STYLE_URL ?? "https://tiles.openfreemap.org/styles/positron";

/** The ground under the data layers: the printed street atlas, or aerial imagery. */
export type Basemap = "map" | "satellite";

/**
 * Keyless aerial imagery (Esri World Imagery, Maxar/Earthstar sources). It is a raster
 * layer slid under the atlas labels, so street and place names stay on top.
 * Override with NEXT_PUBLIC_SATELLITE_TILES_URL ({z}/{x}/{y} template) for another provider.
 */
const SATELLITE_TILES_URL =
  process.env.NEXT_PUBLIC_SATELLITE_TILES_URL ??
  "https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}";
const SATELLITE_ATTRIBUTION =
  process.env.NEXT_PUBLIC_SATELLITE_ATTRIBUTION ?? "Imagery © Esri, Maxar, Earthstar Geographics";
const SATELLITE_ID = "citylyst-satellite";

/** Label ink per basemap: grey on paper, or white with a dark halo over imagery. */
const LABEL_INK: Record<Basemap, { text: string; halo: string }> = {
  map: { text: "#8A847A", halo: "#F6F4EF" },
  satellite: { text: "#F6F4EF", halo: "rgba(22, 21, 19, 0.8)" },
};

/** Re-ink the basemap as a monochrome printed atlas so the data layers own the colour. */
function tintBasemap(map: MapLibreMap): void {
  const layers = map.getStyle()?.layers ?? [];
  for (const layer of layers) {
    const id = layer.id.toLowerCase();
    try {
      if (layer.type === "background") {
        map.setPaintProperty(layer.id, "background-color", "#F3F1EC");
      } else if (layer.type === "fill") {
        if (/water|ocean|sea|lake|river/.test(id)) map.setPaintProperty(layer.id, "fill-color", "#DCE6F0");
        else if (/building/.test(id)) map.setPaintProperty(layer.id, "fill-color", "#EAE6DC");
        else map.setPaintProperty(layer.id, "fill-color", "#EEEBE2");
      } else if (layer.type === "line") {
        if (/water|river|stream|canal/.test(id)) map.setPaintProperty(layer.id, "line-color", "#C9D8E8");
        else if (/rail/.test(id)) map.setPaintProperty(layer.id, "line-color", "#D3CEC2");
        else if (/boundary|admin/.test(id)) map.setPaintProperty(layer.id, "line-color", "#C9C3B6");
        else if (/casing|outline/.test(id)) map.setPaintProperty(layer.id, "line-color", "#DAD5CA");
        else map.setPaintProperty(layer.id, "line-color", "#E5E1D8");
      }
    } catch {
      // A layer that rejects a paint property keeps its default; the map still works.
    }
  }
}

/**
 * Show or hide the aerial imagery. The raster sits just below the first label layer, so it
 * covers the atlas fills and roads but leaves every name readable. The source is only added
 * the first time satellite is asked for, so the street view never fetches imagery tiles.
 */
function applyBasemap(map: MapLibreMap, basemap: Basemap): void {
  const layers = map.getStyle()?.layers ?? [];
  const satellite = basemap === "satellite";

  if (satellite && !map.getLayer(SATELLITE_ID)) {
    if (!map.getSource(SATELLITE_ID)) {
      map.addSource(SATELLITE_ID, {
        type: "raster",
        tiles: [SATELLITE_TILES_URL],
        tileSize: 256,
        maxzoom: 19,
        attribution: SATELLITE_ATTRIBUTION,
      });
    }
    const firstLabel = layers.find((layer) => layer.type === "symbol")?.id;
    map.addLayer(
      {
        id: SATELLITE_ID,
        type: "raster",
        source: SATELLITE_ID,
        // Slightly muted so the opportunity colours on top still read first.
        paint: { "raster-saturation": -0.2, "raster-brightness-max": 0.94, "raster-fade-duration": 200 },
      },
      firstLabel,
    );
  }
  if (map.getLayer(SATELLITE_ID)) {
    map.setLayoutProperty(SATELLITE_ID, "visibility", satellite ? "visible" : "none");
  }

  for (const layer of layers) {
    if (layer.type !== "symbol") continue;
    // Road-number shields print on their own pale plate, so they keep the paper ink either way.
    const ink = LABEL_INK[/shield/i.test(layer.id) ? "map" : basemap];
    try {
      map.setPaintProperty(layer.id, "text-color", ink.text);
      map.setPaintProperty(layer.id, "text-halo-color", ink.halo);
    } catch {
      // Icon-only layers have no text paint; they keep their defaults.
    }
  }
}

function DeckOverlay({
  layers,
  cursor,
  onOverlay,
}: {
  layers: LayersList;
  cursor?: string;
  onOverlay?: (overlay: MapboxOverlay | null) => void;
}) {
  // Interleaved: deck.gl draws into the map's own layer stack instead of a canvas on top of it.
  // A layer given a `beforeId` is slotted in under that basemap layer (the flat hexagons go under
  // the labels, so place and street names stay readable); every other layer is drawn last, on top.
  // deck.gl re-asserts that order whenever the style changes, e.g. when imagery is switched on.
  //
  // `_reuseDevices`: in this mode deck.gl attaches to the map's WebGL context. React's dev-mode
  // double mount adds, removes and re-adds this control in one tick, so two attachments race for
  // the same context and the loser throws, leaving the map without any data layer. With the flag
  // the second one is handed the device the first one made.
  //
  // `getCursor`: sharing the map's canvas, deck.gl also writes that canvas's cursor on every
  // frame it draws, by default "grab". Left alone it overwrites the `cursor` the map was given,
  // so the crosshair for aiming and the pointer over a cell never showed. Handing deck the same
  // cursor makes the two writers agree; "" leaves it to MapLibre's own grab and grabbing.
  const getCursor = () => cursor ?? "";
  const overlay = useControl<MapboxOverlay>(
    () => new MapboxOverlay({ interleaved: true, layers, getCursor, deviceProps: { _reuseDevices: true } }),
  );
  overlay.setProps({ layers, getCursor });
  useEffect(() => {
    onOverlay?.(overlay);
    return () => onOverlay?.(null);
  }, [overlay, onOverlay]);
  return null;
}

export interface BlueprintMapProps extends Omit<MapProps, "mapStyle" | "children"> {
  layers: LayersList;
  onOverlay?: (overlay: MapboxOverlay | null) => void;
  children?: ReactNode;
  showAttribution?: boolean;
  /** Zoom and compass buttons, so the map is operable without a mouse wheel or touch. */
  showNavigation?: boolean;
  basemap?: Basemap;
}

export const BlueprintMap = forwardRef<MapRef, BlueprintMapProps>(function BlueprintMap(
  {
    layers,
    onOverlay,
    children,
    onLoad,
    onError,
    showAttribution = true,
    showNavigation = false,
    basemap = "map",
    cursor,
    ...mapProps
  },
  ref,
) {
  const [failed, setFailed] = useState<string | null>(null);
  const [loadedMap, setLoadedMap] = useState<MapLibreMap | null>(null);
  const { bi } = useI18n();

  useEffect(() => {
    if (loadedMap) applyBasemap(loadedMap, basemap);
  }, [loadedMap, basemap]);

  if (failed) {
    return (
      <div className="bp-grid flex h-full w-full items-center justify-center bg-canvas p-6">
        <div className="max-w-sm border border-hairline bg-surface p-4">
          <p className="mono-label text-avoid">{bi("Map unavailable", "Peta tidak tersedia")}</p>
          <p className="mt-2 text-sm text-ink-2">
            {failed === "webgl"
              ? bi(
                  "This browser could not start WebGL. The ranked results and every number in the dossier still work without the map.",
                  "Browser ini tidak dapat menjalankan WebGL. Daftar rekomendasi dan semua angka rincian tetap dapat digunakan tanpa peta.",
                )
              : `${failed} ${bi(
                  "The ranked results and every number in the dossier still work without the map.",
                  "Daftar rekomendasi dan semua angka rincian tetap dapat digunakan tanpa peta.",
                )}`}
          </p>
        </div>
      </div>
    );
  }

  return (
    <MapGL
      ref={ref}
      mapStyle={MAP_STYLE_URL}
      // The data layers are drawn on this canvas (see DeckOverlay). MapLibre leaves antialiasing
      // off by default; without it the hexagon edges, rings and arcs come out jagged.
      canvasContextAttributes={{ antialias: true }}
      attributionControl={false}
      maxPitch={62}
      minZoom={9.5}
      maxZoom={17}
      maxBounds={cityMeta().bounds}
      cursor={cursor}
      {...mapProps}
      onLoad={(event) => {
        tintBasemap(event.target);
        setLoadedMap(event.target);
        onLoad?.(event);
      }}
      onError={(event) => {
        const message = event.error?.message ?? "";
        if (/webgl/i.test(message)) setFailed("webgl");
        onError?.(event);
      }}
    >
      <DeckOverlay layers={layers} cursor={cursor} onOverlay={onOverlay} />
      {showAttribution && <AttributionControl compact position="bottom-right" />}
      {showNavigation && <NavigationControl position="top-right" visualizePitch />}
      {children}
    </MapGL>
  );
});
