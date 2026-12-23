"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import type { MapRef } from "react-map-gl/maplibre";
import { FixtureBadge } from "@/components/blueprint/primitives";
import { BlueprintMap } from "@/components/map/BlueprintMap";
import { cityMeta, useCurrentCity } from "@/lib/city";
import { HexCallout } from "@/components/map/HexCallout";
import { gapHexLayer } from "@/components/map/layers";
import { IS_FIXTURE, api } from "@/lib/api/client";
import { usePrefersReducedMotion } from "@/lib/hooks";
import { roomLevel } from "@/lib/ranking";
import { useI18n } from "@/lib/useI18n";
import type { HexCell, RecommendationItem } from "@/types/citylyst";

const PREVIEW_BUSINESS = "laundry";

/**
 * Live, slowly rotating 3D view of the pilot city's gap layer. It renders the
 * same data and layer code as the workspace, so the hero is the product,
 * not a screenshot of it.
 */
export default function HeroPreviewMap() {
  const mapRef = useRef<MapRef>(null);
  const cityId = useCurrentCity();
  const containerRef = useRef<HTMLDivElement>(null);
  const reducedMotion = usePrefersReducedMotion();
  const { locale, bi, bizName, bizShort } = useI18n();
  const [cells, setCells] = useState<HexCell[] | null>(null);
  const [lead, setLead] = useState<RecommendationItem | null>(null);
  const [ready, setReady] = useState(false);
  const [lift, setLift] = useState(0);
  const [failed, setFailed] = useState(false);
  const [side, setSide] = useState<"left" | "right">("left");

  useEffect(() => {
    let alive = true;
    api
      .cellLayer(PREVIEW_BUSINESS)
      .then(async (layer) => {
        if (!alive) return;
        setCells(layer.cells);
        const best = layer.cells.filter((c) => c.eligible).sort((a, b) => b.gap - a.gap)[0];
        if (!best) return;
        const dossier = await api.dossier({
          h3_index: best.h3_index,
          business_id: PREVIEW_BUSINESS,
          budget_idr: 50_000_000,
          profile: { skills: [], time: null, risk: null },
        });
        if (alive) setLead(dossier);
      })
      .catch(() => alive && setFailed(true));
    return () => {
      alive = false;
    };
  }, []);

  // Raise the columns once both the map and the data are in.
  useEffect(() => {
    if (!ready || !cells) return;
    const raf = requestAnimationFrame(() => setLift(1));
    return () => cancelAnimationFrame(raf);
  }, [ready, cells]);

  // Slow orbit; paused off-screen, in background tabs, and for reduced motion.
  useEffect(() => {
    if (!ready || reducedMotion) return;
    const container = containerRef.current;
    let visible = true;
    let raf = 0;
    let last = performance.now();
    const observer = new IntersectionObserver(([entry]) => (visible = entry.isIntersecting), { threshold: 0.1 });
    if (container) observer.observe(container);
    const tick = (now: number) => {
      const dt = Math.min(64, now - last);
      last = now;
      const map = mapRef.current;
      if (map && visible && !document.hidden) map.getMap().setBearing(map.getBearing() + dt * 0.0016);
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => {
      cancelAnimationFrame(raf);
      observer.disconnect();
    };
  }, [ready, reducedMotion]);

  // Keep the call-out inside the frame as the scene rotates (with hysteresis so it never flickers).
  useEffect(() => {
    if (!ready || !lead) return;
    const update = () => {
      const map = mapRef.current;
      const width = containerRef.current?.clientWidth;
      if (!map || !width) return;
      const x = map.project(lead.centroid).x;
      setSide((current) => (x > width * 0.6 ? "left" : x < width * 0.4 ? "right" : current));
    };
    update();
    const timer = setInterval(update, 300);
    return () => clearInterval(timer);
  }, [ready, lead]);

  const layers = useMemo(
    () =>
      cells
        ? [
            gapHexLayer({
              cells,
              businessId: PREVIEW_BUSINESS,
              extruded: true,
              elevationScale: lift * 30,
              motion: { animate: !reducedMotion, lifting: true },
            }),
          ]
        : [],
    [cells, lift, reducedMotion],
  );

  return (
    <div ref={containerRef} className="relative h-full w-full overflow-hidden bg-[#f3f1ec]">
      <BlueprintMap
        ref={mapRef}
        layers={layers}
        interactive={false}
        initialViewState={
          cityMeta().id === "surabaya"
            ? { longitude: 112.742, latitude: -7.277, zoom: 11.05, pitch: 54, bearing: -18 }
            : { longitude: cityMeta().center[0], latitude: cityMeta().center[1], zoom: cityMeta().zoom - 0.1, pitch: 54, bearing: -18 }
        }
        onLoad={() => setReady(true)}
      >
        {lead && (
          <HexCallout
            position={lead.centroid}
            title={`${bi("Ex:", "Cth:")} ${bizName(lead.business_id, lead.business_name)}`}
            expected={lead.scores.expected_count}
            existing={lead.scores.existing_count}
            room={roomLevel(lead.scores.gap, lead.scores.expected_count)}
            note={lead.area_name}
            side={side}
          />
        )}
      </BlueprintMap>

      <div className="pointer-events-none absolute left-3 top-3 border border-hairline bg-surface/95 px-2.5 py-1.5">
        <p className="mono-label text-ink-3">
          {cityMeta(cityId).label} · {bi("3D neighborhood map", "Peta lingkungan 3D")}
        </p>
        <p className="text-[12px] font-medium text-ink">
          {bizShort(PREVIEW_BUSINESS, "Laundry")} — {bi("rivals vs similar areas", "pesaing vs area mirip")}
        </p>
        <p className="text-[11px] text-ink-3">
          {bi("Taller = stronger demand · Orange = more room", "Lebih tinggi = permintaan kuat · Oranye = peluang besar")}
        </p>
      </div>

      <div className="absolute bottom-3 left-3">
        {IS_FIXTURE ? (
          <FixtureBadge locale={locale} label={bi("Sample preview data", "Data contoh pratinjau")} />
        ) : (
          <span className="mono-label border border-strong bg-surface px-1.5 py-0.5 text-ink">
            {bi("Live city data", "Data kota live")}
          </span>
        )}
      </div>

      {(!cells || !ready) && !failed && (
        <p className="mono-label bp-pulse absolute right-3 top-3 border border-hairline bg-surface px-1.5 py-1 text-ink-3">
          {bi("Loading map…", "Memuat peta…")}
        </p>
      )}
      {failed && (
        <p className="absolute right-3 top-3 border border-avoid/50 bg-surface px-2 py-1 text-[12px] text-avoid">
          {bi("Preview map could not load", "Peta pratinjau gagal dimuat")}
        </p>
      )}
    </div>
  );
}
