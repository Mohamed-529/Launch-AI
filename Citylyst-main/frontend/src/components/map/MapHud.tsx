"use client";

import { useEffect, useState } from "react";
import { ChevronDown, Layers, Map as MapIcon, Maximize, Satellite, type LucideIcon } from "lucide-react";
import { PlaceSearchBox } from "@/components/agent/PlaceSearchBox";
import { FixtureBadge, cx } from "@/components/blueprint/primitives";
import { ViewToggle } from "@/components/layout/TopNav";
import { IS_FIXTURE } from "@/lib/api/client";
import { useI18n } from "@/lib/useI18n";
import { useWorkspaceStore } from "@/stores/useWorkspaceStore";
import type { Basemap } from "./BlueprintMap";
import { GAP_STOPS } from "./layers";
import { usePointer, type PointerStore } from "./MapTooltip";

const BASEMAPS: { id: Basemap; titleEn: string; titleId: string; Icon: LucideIcon }[] = [
  { id: "map", titleEn: "Street map", titleId: "Peta jalan", Icon: MapIcon },
  { id: "satellite", titleEn: "Satellite view", titleId: "Tampilan satelit", Icon: Satellite },
];

/** Street atlas or aerial imagery under the data layers. */
function BasemapSwitch() {
  const basemap = useWorkspaceStore((s) => s.basemap);
  const setBasemap = useWorkspaceStore((s) => s.setBasemap);
  const { locale, t, bi } = useI18n();
  return (
    <div
      role="group"
      aria-label={bi("Base map", "Peta dasar")}
      className="inline-flex h-7 overflow-hidden rounded-bp border border-hairline bg-surface shadow-float"
    >
      {BASEMAPS.map(({ id, titleEn, titleId, Icon }) => {
        const active = basemap === id;
        const label = id === "map" ? t("hud.basemapMap") : t("hud.basemapSat");
        return (
          <button
            key={id}
            type="button"
            title={locale === "id" ? titleId : titleEn}
            aria-label={locale === "id" ? titleId : titleEn}
            aria-pressed={active}
            onClick={() => setBasemap(id)}
            className={cx(
              "mono-label inline-flex items-center gap-1 px-1.5 transition-colors duration-150 ease-bp",
              active ? "bg-ink text-surface" : "text-ink-2 hover:text-ink",
            )}
          >
            <Icon aria-hidden size={11} strokeWidth={1.5} />
            {/* Icons only on phones: a second toolbar row would cover the map callout. */}
            <span className="hidden sm:inline">{label}</span>
          </button>
        );
      })}
    </div>
  );
}

function LayerToggle({
  label,
  title,
  checked,
  onChange,
  swatch,
}: {
  label: string;
  title?: string;
  checked: boolean;
  onChange: (value: boolean) => void;
  swatch: React.ReactNode;
}) {
  return (
    <label title={title} className="flex min-h-7 cursor-pointer items-center gap-2 text-[12px] text-ink-2 hover:text-ink">
      <input
        type="checkbox"
        checked={checked}
        onChange={(event) => onChange(event.target.checked)}
        className="size-3.5 cursor-pointer accent-[var(--ink-primary)]"
      />
      {swatch}
      {label}
    </label>
  );
}

/** How the hexagons are being drawn right now, which decides what the legend has to explain. */
export type LegendView = "flat" | "outline" | "columns";

/** The colour scale and plain-language note under it, shared by the desktop legend and mobile panel. */
function LegendScale({ view }: { view: LegendView }) {
  const { bi } = useI18n();
  const gradient = GAP_STOPS.map((stop, i) => {
    const [r, g, b] = stop.color;
    return `rgb(${r} ${g} ${b}) ${(i / (GAP_STOPS.length - 1)) * 100}%`;
  }).join(", ");

  const note =
    view === "columns"
      ? bi(
          "Taller 3D bars mean stronger local demand. Faded areas have lower demand.",
          "Kolom 3D lebih tinggi berarti permintaan warga lebih kuat. Area pudar = permintaan lebih rendah.",
        )
      : view === "outline"
        ? bi(
            "Zoomed in: areas are outlined so street names stay readable.",
            "Saat diperbesar, area tampil sebagai garis tepi agar nama jalan tetap terbaca.",
          )
        : bi(
            "Orange areas have high demand and fewer shops than similar areas. Faded areas have lower demand.",
            "Oranye: permintaan tinggi dan pesaing lebih sedikit dari area mirip. Pudar: permintaan lebih rendah.",
          );

  return (
    <>
      <div className="flex items-baseline justify-between">
        <span className="mono-label text-ink">{bi("Opportunity color", "Warna peluang")}</span>
        <span className="text-[10.5px] text-ink-3">{bi("Rivals vs similar areas", "Pesaing vs area mirip")}</span>
      </div>
      <div
        aria-hidden
        className="mt-1.5 h-2 border border-hairline"
        style={{ background: `linear-gradient(to right, ${gradient})` }}
      />
      <div className="mt-1 flex justify-between text-[11px] font-medium text-ink-2">
        <span>{bi("Crowded", "Padat")}</span>
        <span>{bi("Similar", "Setara")}</span>
        <span>{bi("Roomier", "Lebih longgar")}</span>
      </div>
      <p className="mt-1.5 border-t border-hairline pt-1.5 text-[11px] leading-snug text-ink-3">{note}</p>
    </>
  );
}

/** Shows only the clean neighborhood name under the pointer (no confusing GPS decimals). */
function PointerAreaReadout({ pointer }: { pointer: PointerStore }) {
  const at = usePointer(pointer);
  const { bi } = useI18n();
  if (!at?.cell) return null;
  return (
    <p className="mt-1.5 truncate border-t border-hairline pt-1.5 text-[11.5px] text-ink-2">
      {bi("Area:", "Area:")} <span className="font-medium text-ink">{at.cell.area_name}</span>
    </p>
  );
}

export function MapHud({
  layerLabel,
  loading,
  pointer,
  defaultOpen = false,
  legendView = null,
  onLayoutChange,
}: {
  layerLabel: string | null;
  loading: boolean;
  pointer: PointerStore;
  defaultOpen?: boolean;
  /** Set on narrow screens, where the separate legend has no room: the scale moves in here. */
  legendView?: LegendView | null;
  /** Called when the panel changes size, so marks on the map can move out from under it. */
  onLayoutChange?: () => void;
}) {
  const showCells = useWorkspaceStore((s) => s.showCells);
  const showCompetitors = useWorkspaceStore((s) => s.showCompetitors);
  const showAnchors = useWorkspaceStore((s) => s.showAnchors);
  const setLayer = useWorkspaceStore((s) => s.setLayer);
  const resetCamera = useWorkspaceStore((s) => s.resetCamera);
  const flyTo = useWorkspaceStore((s) => s.flyTo);
  const mode = useWorkspaceStore((s) => s.mode);
  const inspectAt = useWorkspaceStore((s) => s.inspectAt);
  const { locale, t, bi } = useI18n();
  const [open, setOpen] = useState(defaultOpen);
  const hasLegend = Boolean(legendView);

  useEffect(() => {
    onLayoutChange?.();
  }, [hasLegend, onLayoutChange, open]);

  return (
    <div className="pointer-events-none absolute left-3 top-3 z-10 flex max-w-[calc(100%-1.5rem)] flex-col items-start gap-2">
      {/* Single clean map place search */}
      <div data-map-obstacle className="pointer-events-auto w-[280px] max-w-full shadow-float">
        <PlaceSearchBox
          compact
          clearOnSelect={false}
          placeholder={t("hud.searchPlaceholder")}
          ariaLabel={bi("Jump map to a neighborhood or landmark", "Pindah peta ke kelurahan atau landmark")}
          onSelect={(place) => {
            flyTo(place.position, 14.3, 15);
            if (mode === "inspect_point") {
              void inspectAt(place.position);
            }
          }}
        />
      </div>

      {/* Compact consolidated map toolbar */}
      <div data-map-obstacle className="pointer-events-auto flex flex-wrap items-center gap-1.5">
        <button
          type="button"
          onClick={() => setOpen((value) => !value)}
          aria-expanded={open}
          title={bi("Toggle map layers", "Atur lapisan peta")}
          className={cx(
            "mono-label inline-flex h-7 max-w-[200px] items-center gap-1.5 rounded-bp border px-2 shadow-float transition-colors duration-150 ease-bp",
            open
              ? "border-strong bg-ink text-surface"
              : "border-hairline bg-surface text-ink hover:border-strong",
          )}
        >
          <Layers aria-hidden size={11} strokeWidth={1.75} className="shrink-0" />
          <span className="truncate">
            {loading
              ? bi("Loading…", "Memuat…")
              : layerLabel
                ? layerLabel
                : bi("Layers", "Lapisan")}
          </span>
          <ChevronDown
            aria-hidden
            size={11}
            strokeWidth={1.75}
            className={cx("shrink-0 transition-transform duration-150", open && "rotate-180")}
          />
        </button>

        <ViewToggle compact />
        <BasemapSwitch />

        <button
          type="button"
          onClick={resetCamera}
          title={bi("Reset map zoom and position", "Kembalikan tampilan peta awal")}
          aria-label={bi("Reset map zoom and position", "Kembalikan tampilan peta awal")}
          className="mono-label inline-flex h-7 items-center gap-1 rounded-bp border border-hairline bg-surface px-1.5 text-ink-2 shadow-float hover:border-strong hover:text-ink"
        >
          <Maximize aria-hidden size={11} strokeWidth={1.5} />
          <span className="hidden sm:inline">{bi("Reset", "Atur ulang")}</span>
        </button>

        {IS_FIXTURE && <FixtureBadge locale={locale} className="shadow-float" />}
      </div>

      {/* Expandable layer controls (collapsed by default for a calm map) */}
      {open && (
        <div
          data-map-obstacle
          className="pointer-events-auto w-[280px] max-w-full border border-strong bg-surface/95 px-3 py-2.5 shadow-float backdrop-blur-[2px]"
        >
          <p className="mono-label text-ink-3">{bi("Show on map", "Tampilkan di peta")}</p>
          <div className="mt-1 space-y-0.5">
            <LayerToggle
              label={bi("Opportunity colors", "Warna peluang area")}
              title={bi(
                "Colored zones showing demand and how crowded an area is. Turn off to read street names clearly.",
                "Zona berwarna yang menunjukkan peluang usaha. Matikan jika ingin melihat peta jalan saja.",
              )}
              checked={showCells}
              onChange={(value) => setLayer("showCells", value)}
              swatch={
                <span
                  aria-hidden
                  className="size-2.5 bg-signal"
                  style={{ clipPath: "polygon(25% 6%, 75% 6%, 100% 50%, 75% 94%, 25% 94%, 0 50%)" }}
                />
              }
            />
            <LayerToggle
              label={bi("Existing competitors", "Usaha sejenis (pesaing)")}
              title={bi(
                "Existing businesses of this type (visible when zoomed in)",
                "Usaha sejenis yang sudah tercatat beroperasi (tampil saat zoom dekat)",
              )}
              checked={showCompetitors}
              onChange={(value) => setLayer("showCompetitors", value)}
              swatch={<span aria-hidden className="size-2 rounded-full bg-ink ring-1 ring-surface" />}
            />
            <LayerToggle
              label={bi("Busy landmarks", "Pusat keramaian")}
              title={bi(
                "Nearby campuses, markets, malls, hospitals, offices, and transit hubs",
                "Kampus, pasar, mal, rumah sakit, perkantoran, dan stasiun terdekat",
              )}
              checked={showAnchors}
              onChange={(value) => setLayer("showAnchors", value)}
              swatch={<span aria-hidden className="size-2.5 rounded-full border-2 border-blueprint bg-surface" />}
            />
          </div>
          <PointerAreaReadout pointer={pointer} />
          {legendView && (
            <div className="mt-2 border-t border-hairline pt-2">
              <LegendScale view={legendView} />
            </div>
          )}
        </div>
      )}
    </div>
  );
}

export function MapLegend({ visible, view }: { visible: boolean; view: LegendView }) {
  const { bi } = useI18n();
  if (!visible) {
    return (
      <div className="pointer-events-none absolute bottom-3 left-3 z-10 max-w-[calc(100%-1.5rem)]">
        <p
          data-map-obstacle
          className="pointer-events-auto border border-hairline bg-surface/90 px-2 py-1 font-mono text-[10px] text-ink-3 shadow-float backdrop-blur-[2px]"
        >
          {bi("Open data:", "Data terbuka:")}{" "}
          {IS_FIXTURE ? "Overture · Foursquare · OSM · WorldPop" : "Overture · OSM · Meta HRSL · BPS"}
        </p>
      </div>
    );
  }
  return (
    <div className="pointer-events-none absolute bottom-3 left-3 z-10 max-w-[calc(100%-1.5rem)]">
      <div
        data-map-obstacle
        className="pointer-events-auto w-[272px] max-w-full border border-hairline bg-surface/95 px-2.5 py-2 shadow-float backdrop-blur-[2px]"
      >
        <LegendScale view={view} />
        <p className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-0.5 border-t border-hairline pt-1.5 text-[11px] text-ink-2">
          <span className="inline-flex items-center gap-1.5">
            <span aria-hidden className="size-2 rounded-full bg-ink ring-1 ring-surface" />
            {bi("Same business", "Usaha sejenis")}
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span aria-hidden className="size-2.5 rounded-full border-2 border-blueprint bg-surface" />
            {bi("Campus, market, mall…", "Kampus, pasar, mal…")}
          </span>
        </p>
        <p className="mt-1.5 border-t border-hairline pt-1.5 font-mono text-[10px] leading-snug text-ink-3">
          {bi("Data:", "Data:")}{" "}
          {IS_FIXTURE ? "Overture · Foursquare · OSM · WorldPop" : "Overture · OSM · Meta HRSL · BPS"}
        </p>
      </div>
    </div>
  );
}
