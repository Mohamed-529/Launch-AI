"use client";

import { useEffect, useId, useMemo, useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import { Check, ChevronDown, Clock3, Globe2, Loader2, Lock, MapPin, Pin, Search } from "lucide-react";
import { cx } from "@/components/blueprint/primitives";
import { api } from "@/lib/api/client";
import { CITY_SWITCHING, DEFAULT_CITY, cityMeta, switchCity, useCurrentCity } from "@/lib/city";
import {
  COUNTRY_NAME,
  INDIA_REGIONS,
  groupRegions,
  matchesRegionQuery,
  regionForCity,
  regionFullName,
  type IndiaRegion,
} from "@/lib/regions";
import { useI18n } from "@/lib/useI18n";
import { useWorkspaceStore } from "@/stores/useWorkspaceStore";
import type { CitySummary } from "@/types/launchgrid";

/** One selectable row of the listbox, in display order. */
interface Option {
  key: string;
  region: IndiaRegion;
  /** Backend region summary; null for a region that is not built yet. */
  city: CitySummary | null;
}

const optionKey = (region: IndiaRegion) => region.regionId ?? `census-${region.censusCode}`;

/**
 * City picker in the top bar.
 *
 * The metros the backend has built are pinned at the top and open on click; other Indian
 * metros and Tier-2 growth hubs are listed below as "coming soon", so people see the roadmap
 * without being able to open an empty map. A schematic dot map of India shows the same split and
 * follows the highlighted row. Switching reloads the page (see `switchCity`).
 */
export function CitySwitcher({ className }: { className?: string }) {
  const city = useCurrentCity();
  const setCityBenchmarkOpen = useWorkspaceStore((s) => s.setCityBenchmarkOpen);
  const { t } = useI18n();
  const [cities, setCities] = useState<CitySummary[] | null>(null);
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [activeKey, setActiveKey] = useState<string | null>(null);
  const [notice, setNotice] = useState<IndiaRegion | null>(null);
  const [switching, setSwitching] = useState<string | null>(null);
  const rootRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const baseId = useId();
  const listId = `${baseId}-list`;

  useEffect(() => {
    if (!CITY_SWITCHING) return;
    let alive = true;
    api
      .cities()
      .then((rows) => alive && setCities(rows))
      .catch(() => alive && setCities([]));
    return () => {
      alive = false;
    };
  }, []);

  // Pinned order: the default launch metro, then ready regions, then limited-data ones.
  const groups = useMemo(() => {
    const rank = (c: CitySummary) => (c.id === DEFAULT_CITY ? 0 : c.readiness === "ready" ? 1 : 2);
    const ordered = [...(cities ?? [])].sort((a, b) => rank(a) - rank(b) || a.name.localeCompare(b.name, "en-IN"));
    return groupRegions(
      ordered.map((c) => c.id),
      (id) => cityMeta(id).label,
    );
  }, [cities]);
  const summaries = useMemo(() => new Map((cities ?? []).map((c) => [c.id, c])), [cities]);

  // Rows that survive the search, in display order: pinned first, then metros, then tier-2 hubs.
  const options = useMemo<Option[]>(() => {
    const available = groups.available
      .filter((r) => matchesRegionQuery(r, query))
      .map((r) => ({ key: optionKey(r), region: r, city: summaries.get(r.regionId ?? "") ?? null }));
    const upcoming = groups.upcoming
      .filter((r) => matchesRegionQuery(r, query))
      .map((r) => ({ key: optionKey(r), region: r, city: null }));
    return [...available, ...upcoming];
  }, [groups, summaries, query]);

  const activeIndex = options.findIndex((o) => o.key === activeKey);
  const active = activeIndex >= 0 ? options[activeIndex] : null;

  // Close on a click or tap outside.
  useEffect(() => {
    if (!open) return;
    const onPointer = (event: PointerEvent) => {
      if (!rootRef.current?.contains(event.target as Node)) setOpen(false);
    };
    document.addEventListener("pointerdown", onPointer);
    return () => document.removeEventListener("pointerdown", onPointer);
  }, [open]);

  // Keep the highlighted row in view while arrowing through a long list.
  useEffect(() => {
    if (!open || !activeKey) return;
    listRef.current?.querySelector<HTMLElement>(`[data-key="${activeKey}"]`)?.scrollIntoView({ block: "nearest" });
  }, [open, activeKey]);

  const openPanel = () => {
    setQuery("");
    setNotice(null);
    setActiveKey(city); // a built region's option key is its id
    setOpen(true);
    requestAnimationFrame(() => inputRef.current?.focus());
  };

  const closePanel = (refocus = true) => {
    setOpen(false);
    if (refocus) triggerRef.current?.focus();
  };

  const choose = (option: Option) => {
    setActiveKey(option.key);
    if (!option.city || !option.region.regionId) {
      setNotice(option.region);
      return;
    }
    if (option.region.regionId === city) {
      closePanel();
      return;
    }
    setSwitching(option.region.regionId);
    switchCity(option.region.regionId);
  };

  const move = (step: number) => {
    if (options.length === 0) return;
    const from = activeIndex < 0 ? (step > 0 ? -1 : 0) : activeIndex;
    setActiveKey(options[(from + step + options.length) % options.length].key);
  };

  const onInputKey = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key === "ArrowDown") {
      event.preventDefault();
      move(1);
    } else if (event.key === "ArrowUp") {
      event.preventDefault();
      move(-1);
    } else if (event.key === "Home" && !query) {
      event.preventDefault();
      if (options[0]) setActiveKey(options[0].key);
    } else if (event.key === "End" && !query) {
      event.preventDefault();
      if (options.length) setActiveKey(options[options.length - 1].key);
    } else if (event.key === "Enter") {
      event.preventDefault();
      if (active) choose(active);
      else if (options.length === 1) choose(options[0]);
    } else if (event.key === "Escape") {
      event.preventDefault();
      closePanel();
    } else if (event.key === "Tab") {
      closePanel(false);
    }
  };

  const currentRegion = regionForCity(city);
  const triggerShort = cityMeta(city).label;
  const triggerFull = currentRegion ? regionFullName(currentRegion, true) : triggerShort;

  if (!CITY_SWITCHING || !cities || cities.length === 0) {
    return (
      <span className={cx("mono-label text-ink-3", className)}>
        {triggerShort}
      </span>
    );
  }

  const readyCount = groups.available.length;
  const total = Math.max(INDIA_REGIONS.length, readyCount + groups.upcoming.length);
  const availableShown = options.filter((o) => o.city);
  const upcomingShown = options.filter((o) => !o.city);
  const metroShown = upcomingShown.filter((o) => o.region.kind === "metro");
  const tier2Shown = upcomingShown.filter((o) => o.region.kind === "tier2");

  const row = (option: Option) => {
    const { region, city: summary } = option;
    const isCurrent = region.regionId === city;
    const isActive = option.key === activeKey;
    const optionId = `${baseId}-opt-${option.key}`;
    if (summary) {
      const limited = summary.readiness === "limited_data";
      return (
        <div
          key={option.key}
          id={optionId}
          data-key={option.key}
          role="option"
          aria-selected={isCurrent}
          onPointerMove={() => activeKey !== option.key && setActiveKey(option.key)}
          onClick={() => choose(option)}
          className={cx(
            "flex cursor-pointer items-center gap-2.5 px-3 py-2 transition-colors duration-150 ease-bp",
            isActive ? "bg-signal-soft" : "hover:bg-subtle",
          )}
        >
          <span aria-hidden className="relative flex size-4 shrink-0 items-center justify-center">
            <span className={cx("absolute inset-0 rounded-full border", limited ? "border-warn/60" : "border-signal/50")} />
            <span className={cx("size-2 rounded-full", limited ? "bg-warn" : "bg-signal")} />
          </span>
          <span className="min-w-0 flex-1">
            <span className="block truncate text-[13px] font-semibold text-ink">{regionFullName(region)}</span>
            <span className="mono-label block truncate text-[10px] text-ink-3">
              Census {region.censusCode}
              {isCurrent ? " · viewing now" : ""}
            </span>
          </span>
          {switching === region.regionId ? (
            <Loader2 aria-hidden size={13} className="shrink-0 animate-spin text-signal-text" />
          ) : (
            <span
              className={cx(
                "mono-label shrink-0 rounded-bp border bg-surface px-1.5 py-0.5 text-[10px]",
                limited ? "border-warn/50 text-warn-text" : "border-fit/40 text-fit",
              )}
            >
              {limited ? t("nav.limitedData") : "Ready"}
            </span>
          )}
          <Check aria-hidden size={13} strokeWidth={2} className={cx("shrink-0 text-ink", !isCurrent && "invisible")} />
        </div>
      );
    }
    return (
      <div
        key={option.key}
        id={optionId}
        data-key={option.key}
        role="option"
        aria-selected={false}
        aria-disabled
        onPointerMove={() => activeKey !== option.key && setActiveKey(option.key)}
        onClick={() => choose(option)}
        title={`${regionFullName(region)}: data not available yet`}
        className={cx(
          "flex cursor-not-allowed items-center gap-2.5 px-3 py-1.5 transition-colors duration-150 ease-bp",
          isActive ? "bg-subtle" : "hover:bg-subtle/60",
        )}
      >
        <Lock aria-hidden size={11} strokeWidth={1.75} className="ml-0.5 shrink-0 text-faint" />
        <span className="min-w-0 flex-1 truncate text-[12.5px] text-ink-3">{regionFullName(region)}</span>
        <span className="mono-label shrink-0 rounded-bp border border-dashed border-hairline px-1.5 py-px text-[9.5px] text-ink-3">
          Soon
        </span>
      </div>
    );
  };

  return (
    <div className={cx("flex items-center gap-1.5", className)}>
      <div ref={rootRef} className="relative">
        <button
          ref={triggerRef}
          type="button"
          aria-haspopup="listbox"
          aria-expanded={open}
          aria-label={`City: ${triggerFull}. Change Indian metro or city`}
          onClick={() => (open ? closePanel() : openPanel())}
          onKeyDown={(event) => {
            if (!open && (event.key === "ArrowDown" || event.key === "ArrowUp")) {
              event.preventDefault();
              openPanel();
            }
          }}
          className={cx(
            "mono-label inline-flex h-7 items-center gap-1.5 rounded-bp border bg-surface px-1.5 text-ink transition-colors duration-200 ease-bp",
            "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-signal",
            open ? "border-strong" : "border-hairline hover:border-strong",
          )}
        >
          <MapPin aria-hidden size={11} strokeWidth={1.75} className="text-signal-text" />
          <span className="max-w-[7.5rem] truncate sm:hidden">{triggerShort}</span>
          <span className="hidden max-w-[12rem] truncate sm:inline">
            {triggerFull}
          </span>
          <ChevronDown
            aria-hidden
            size={11}
            strokeWidth={1.75}
            className={cx("text-ink-3 transition-transform duration-200 ease-bp", open && "rotate-180")}
          />
        </button>

        {open && (
          <div
            className={cx(
              "bp-fade-up fixed inset-x-2 top-[52px] z-50 flex max-h-[calc(100dvh-64px)] flex-col border border-strong bg-surface shadow-float",
              "sm:absolute sm:inset-x-auto sm:left-0 sm:top-[calc(100%+6px)] sm:w-[23rem] sm:max-h-[min(640px,calc(100dvh-72px))]",
            )}
          >
            {/* Country header: how much of India's launch metro network is open today. */}
            <div className="border-b border-hairline px-3 pt-2.5 pb-2">
              <div className="flex items-baseline justify-between gap-2">
                <span className="mono-label text-[10.5px] font-semibold tracking-[0.08em] text-ink">
                  {COUNTRY_NAME.toUpperCase()}
                </span>
                <span className="mono-label text-[10px] text-ink-3">
                  {`${readyCount} of ${total} Indian cities live`}
                </span>
              </div>
              <div aria-hidden className="mt-1.5 flex gap-px">
                {Array.from({ length: total }, (_, i) => (
                  <span key={i} className={cx("h-1 flex-1", i < readyCount ? "bg-signal" : "bg-subtle")} />
                ))}
              </div>
              <IndiaDotMap
                className="mt-2 hidden sm:block"
                available={groups.available}
                upcoming={groups.upcoming}
                currentId={city}
                activeKey={activeKey}
                onPick={(region) => {
                  const option = options.find((o) => o.key === optionKey(region)) ?? {
                    key: optionKey(region),
                    region,
                    city: region.regionId ? (summaries.get(region.regionId) ?? null) : null,
                  };
                  choose(option);
                }}
                onHover={(region) => setActiveKey(region ? optionKey(region) : null)}
              />
            </div>

            {/* Search */}
            <div className="flex items-center gap-2 border-b border-hairline px-3 transition-colors duration-150 ease-bp focus-within:border-b-strong focus-within:bg-canvas/60">
              <Search aria-hidden size={12} strokeWidth={1.75} className="shrink-0 text-ink-3" />
              <input
                ref={inputRef}
                type="text"
                role="combobox"
                aria-expanded
                aria-controls={listId}
                aria-autocomplete="list"
                aria-activedescendant={active ? `${baseId}-opt-${active.key}` : undefined}
                aria-label="Search Indian metros and cities"
                value={query}
                onChange={(event) => {
                  setQuery(event.target.value);
                  setNotice(null);
                  setActiveKey(null);
                }}
                onKeyDown={onInputKey}
                placeholder={`Search ${total} Indian cities…`}
                className="h-9 min-w-0 flex-1 bg-transparent text-[13px] text-ink outline-none! placeholder:text-ink-3"
              />
            </div>

            {/* Options */}
            <div
              ref={listRef}
              id={listId}
              role="listbox"
              aria-label="Indian cities and metros"
              className="scroll-thin min-h-0 flex-1 overflow-y-auto py-1"
            >
              {availableShown.length > 0 && (
                <div role="group" aria-label="Ready to analyse">
                  <SectionLabel icon={<Pin aria-hidden size={10} strokeWidth={2} />} count={availableShown.length}>
                    Ready to analyse
                  </SectionLabel>
                  {availableShown.map(row)}
                </div>
              )}
              {upcomingShown.length > 0 && (
                <div role="group" aria-label="Coming soon" className="mt-1 border-t border-hairline pt-1">
                  <SectionLabel icon={<Clock3 aria-hidden size={10} strokeWidth={2} />} count={upcomingShown.length}>
                    Coming soon · data in preparation
                  </SectionLabel>
                  {metroShown.length > 0 && <SubLabel>Tier-1 Metros</SubLabel>}
                  {metroShown.map(row)}
                  {tier2Shown.length > 0 && <SubLabel>Tier-2 Growth Hubs</SubLabel>}
                  {tier2Shown.map(row)}
                </div>
              )}
              {options.length === 0 && (
                <p className="px-3 py-6 text-center text-[12.5px] text-ink-3">
                  {`No Indian city matches “${query}”.`}
                </p>
              )}
            </div>

            {/* Footer: what happens next, or why the clicked region did not open. */}
            <div aria-live="polite" className="border-t border-hairline px-3 py-2">
              {notice ? (
                <p key={notice.censusCode} className="bp-fade-up flex gap-2 text-[12px] leading-snug text-ink-2">
                  <Clock3 aria-hidden size={13} strokeWidth={1.75} className="mt-px shrink-0 text-signal-text" />
                  <span>
                    <strong className="font-semibold text-ink">{regionFullName(notice)}</strong>{" "}
                    isn&apos;t available yet. Its map, business and population data are still being prepared. Pick one of the pinned metros to analyse now.
                  </span>
                </p>
              ) : switching ? (
                <p className="mono-label flex items-center gap-1.5 text-[10.5px] text-ink-2">
                  <Loader2 aria-hidden size={11} className="animate-spin" />
                  {`Opening ${cityMeta(switching).label}…`}
                </p>
              ) : (
                <p className="mono-label text-[10px] leading-relaxed text-ink-3">
                  More Indian cities open one by one as their spatial data is processed.
                </p>
              )}
            </div>
          </div>
        )}
      </div>
      <button
        type="button"
        onClick={() => setCityBenchmarkOpen(true)}
        title={t("nav.compareCitiesTitle")}
        className="mono-label inline-flex h-7 items-center gap-1 rounded-bp border border-hairline bg-surface px-1.5 text-ink-2 transition-colors hover:border-strong hover:text-ink"
      >
        <Globe2 aria-hidden size={11} strokeWidth={1.75} />
        <span className="hidden xl:inline">{t("nav.compareCities")}</span>
      </button>
    </div>
  );
}

function SectionLabel({ icon, count, children }: { icon: ReactNode; count: number; children: ReactNode }) {
  return (
    <div className="mono-label flex items-center gap-1.5 px-3 pt-1.5 pb-1 text-[10px] font-semibold tracking-[0.06em] text-ink-2 uppercase">
      <span className="text-signal-text">{icon}</span>
      <span className="truncate">{children}</span>
      <span className="ml-auto font-normal text-ink-3">{count}</span>
    </div>
  );
}

function SubLabel({ children }: { children: ReactNode }) {
  return (
    <div role="presentation" className="mono-label px-3 pt-1.5 pb-0.5 text-[9.5px] tracking-[0.08em] text-faint uppercase">
      {children}
    </div>
  );
}

/* ------------------------------------------------------------------ India dot map */

// Frame of the schematic India map, in degrees, centered cleanly inside a compact 350x170 drafting box.
const LON0 = 68.0;
const LON1 = 97.5;
const LAT0 = 33.0; // north edge
const LAT1 = 7.0; // south edge
const VIEW_W = 350;
const VIEW_H = 170;
const SCALE = VIEW_H / (LAT0 - LAT1);
const PAD_X = (VIEW_W - (LON1 - LON0) * SCALE) / 2;
const project = ([lon, lat]: [number, number]) => [PAD_X + (lon - LON0) * SCALE, (LAT0 - lat) * SCALE] as const;

type Side = "right" | "left" | "below" | "above";

/** Put a label on the side of its dot that hits no other dot and stays inside the frame. */
function labelSide(at: readonly [number, number], text: string, others: (readonly [number, number])[]): Side {
  const w = text.length * 5.6 + 2;
  const h = 9;
  const rects: Record<Side, [number, number, number, number]> = {
    right: [at[0] + 8, at[1] - h / 2, w, h],
    left: [at[0] - 8 - w, at[1] - h / 2, w, h],
    below: [at[0] - w / 2, at[1] + 8, w, h],
    above: [at[0] - w / 2, at[1] - 8 - h, w, h],
  };
  const fits = ([x, y, rw, rh]: [number, number, number, number]) =>
    x >= 0 &&
    y >= 0 &&
    x + rw <= VIEW_W &&
    y + rh <= VIEW_H &&
    !others.some(([ox, oy]) => ox > x - 4 && ox < x + rw + 4 && oy > y - 4 && oy < y + rh + 4);
  return (["right", "left", "below", "above"] as Side[]).find((side) => fits(rects[side])) ?? "right";
}

function IndiaDotMap({
  available,
  upcoming,
  currentId,
  activeKey,
  onPick,
  onHover,
  className,
}: {
  available: IndiaRegion[];
  upcoming: IndiaRegion[];
  currentId: string;
  activeKey: string | null;
  onPick: (region: IndiaRegion) => void;
  onHover: (region: IndiaRegion | null) => void;
  className?: string;
}) {
  const placed = useMemo(() => {
    const all = [...upcoming, ...available].filter((r) => r.dot[0] !== 0);
    const points = all.map((r) => project(r.dot));
    return all.map((region, i) => {
      const at = points[i];
      const live = available.includes(region);
      const name = region.name.toUpperCase();
      const side = live ? labelSide(at, name, points.filter((_, j) => j !== i)) : "right";
      return { region, at, live, name, side };
    });
  }, [available, upcoming]);

  const active = placed.find((p) => optionKey(p.region) === activeKey);

  const textProps = (side: Side, at: readonly [number, number]) => {
    switch (side) {
      case "left":
        return { x: at[0] - 8, y: at[1] + 3, textAnchor: "end" as const };
      case "below":
        return { x: at[0], y: at[1] + 15, textAnchor: "middle" as const };
      case "above":
        return { x: at[0], y: at[1] - 9, textAnchor: "middle" as const };
      default:
        return { x: at[0] + 8, y: at[1] + 3, textAnchor: "start" as const };
    }
  };

  return (
    <svg
      viewBox={`0 0 ${VIEW_W} ${VIEW_H}`}
      className={cx("w-full overflow-visible", className)}
      role="img"
      aria-label={`Map of India: ${available.length} live metros, ${upcoming.length} coming soon`}
      onPointerLeave={() => onHover(null)}
    >
      {/* Drafting grid, one line per 5 degrees. */}
      <g stroke="var(--grid-line)" strokeWidth={1}>
        {Array.from({ length: 7 }, (_, i) => {
          const x = PAD_X + (70 + i * 5 - LON0) * SCALE;
          return <line key={`v${i}`} x1={x} x2={x} y1={0} y2={VIEW_H} />;
        })}
        {Array.from({ length: 5 }, (_, i) => {
          const y = (LAT0 - (10 + i * 5)) * SCALE;
          return <line key={`h${i}`} x1={0} x2={VIEW_W} y1={y} y2={y} />;
        })}
      </g>
      <text x={VIEW_W - 2} y={VIEW_H - 3} textAnchor="end" className="fill-[var(--ink-faint)] font-mono text-[8px]">
        schematic · not to boundary
      </text>

      {placed.map(({ region, at, live }) => {
        const isActive = active?.region === region;
        const isCurrent = region.regionId === currentId;
        return (
          <g
            key={optionKey(region)}
            className={live ? "cursor-pointer" : "cursor-not-allowed"}
            onPointerEnter={() => onHover(region)}
            onClick={() => onPick(region)}
          >
            {/* Generous hit area so small dots are easy to hover. */}
            <circle cx={at[0]} cy={at[1]} r={8} fill="transparent" />
            {live ? (
              <>
                <circle
                  cx={at[0]}
                  cy={at[1]}
                  r={isCurrent ? 8 : 6.5}
                  fill="none"
                  stroke="var(--signal-orange)"
                  strokeOpacity={0.45}
                  className={isCurrent ? "bp-pulse" : undefined}
                />
                <circle
                  cx={at[0]}
                  cy={at[1]}
                  r={isActive ? 4.6 : 3.6}
                  fill="var(--signal-orange)"
                  stroke={isActive ? "var(--ink-primary)" : "none"}
                  strokeWidth={1.5}
                />
              </>
            ) : (
              <circle
                cx={at[0]}
                cy={at[1]}
                r={isActive ? 3.4 : region.kind === "metro" ? 2.6 : 2.2}
                fill={isActive ? "var(--ink-primary)" : region.kind === "metro" ? "var(--ink-faint)" : "var(--bg-surface)"}
                stroke={isActive ? "var(--ink-primary)" : "var(--ink-faint)"}
                strokeWidth={1}
              />
            )}
          </g>
        );
      })}

      {/* Names of the live metros, plus the highlighted one. */}
      {placed
        .filter((p) => p.live || p === active)
        .map((p) => {
          const side = p.live ? p.side : labelSide(p.at, p.name, placed.filter((q) => q !== p).map((q) => q.at));
          return (
            <text
              key={`label-${optionKey(p.region)}`}
              {...textProps(side, p.at)}
              className={cx(
                "pointer-events-none font-mono text-[8.5px] font-semibold tracking-[0.04em]",
                p === active ? "fill-[var(--ink-primary)]" : "fill-[var(--signal-orange-text)]",
              )}
              paintOrder="stroke"
              stroke="var(--bg-surface)"
              strokeWidth={3}
            >
              {p.name}
            </text>
          );
        })}
    </svg>
  );
}
