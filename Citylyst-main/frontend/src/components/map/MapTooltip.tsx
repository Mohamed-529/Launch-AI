"use client";

import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { formatTypical } from "@/lib/format";
import { localizeAnchorType } from "@/lib/i18nData";
import { roomLabel, roomLevel } from "@/lib/ranking";
import { useI18n } from "@/lib/useI18n";
import type { AnchorPoint, HexCell } from "@/types/citylyst";

/** What is under the pointer, refreshed at most once per frame while it moves over the map. */
export interface PointerState {
  x: number;
  y: number;
  lat: number;
  lng: number;
  h3: string;
  /** Pointer is near the right edge, so the tooltip opens to the left. */
  flip: boolean;
  cell?: HexCell;
  anchor?: AnchorPoint;
}

/**
 * Holds the pointer state outside React. The map writes to it every frame the pointer
 * moves; only the two small readers below re-render, not the map component and its layers.
 */
export interface PointerStore {
  get(): PointerState | null;
  set(next: PointerState | null): void;
  subscribe(listener: () => void): () => void;
}

export function createPointerStore(): PointerStore {
  let value: PointerState | null = null;
  const listeners = new Set<() => void>();
  return {
    get: () => value,
    set(next) {
      value = next;
      listeners.forEach((listener) => listener());
    },
    subscribe(listener) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
  };
}

const noPointer = () => null;

export function usePointer(store: PointerStore): PointerState | null {
  return useSyncExternalStore(store.subscribe, store.get, noPointer);
}

/** A pointer passing through has to rest this long before the tooltip opens. */
const SHOW_DELAY_MS = 100;
/** Cells have thin gaps between them; the tooltip holds on across one instead of blinking. */
const HIDE_GRACE_MS = 120;

export function MapTooltip({
  store,
  suspended,
  aim,
}: {
  store: PointerStore;
  /** The camera is travelling: nothing is shown, and nothing lingers. */
  suspended: boolean;
  /** Set while the user is picking a spot, when the tooltip follows the pointer everywhere. */
  aim: "pin" | "check" | null;
}) {
  const pointer = usePointer(store);
  const { locale, bi } = useI18n();
  const wanted = !suspended && pointer && (aim || pointer.cell || pointer.anchor) ? pointer : null;
  const [open, setOpen] = useState(false);
  const last = useRef<PointerState | null>(null);

  useEffect(() => {
    if (wanted) last.current = wanted;
  });

  const wants = Boolean(wanted);
  useEffect(() => {
    if (wants === open) return;
    const timer = setTimeout(() => setOpen(wants), wants ? SHOW_DELAY_MS : HIDE_GRACE_MS);
    return () => clearTimeout(timer);
  }, [open, wants]);

  // Once open it tracks the pointer at once; across a gap it keeps the last cell's content.
  const shown = wanted ?? last.current;
  if (!open || suspended || !shown) return null;

  return (
    <div
      className="pointer-events-none absolute z-20 border border-strong bg-surface px-2.5 py-1.5 text-[11.5px] leading-snug shadow-float"
      style={
        shown.flip
          ? { right: `calc(100% - ${shown.x - 14}px)`, top: shown.y + 14 }
          : { left: shown.x + 14, top: shown.y + 14 }
      }
    >
      {shown.anchor ? (
        <>
          <p className="mono-label text-blueprint">
            {bi("Busy landmark", "Pusat keramaian")} · {localizeAnchorType(shown.anchor.type, locale)}
          </p>
          <p className="max-w-[220px] font-medium text-ink">{shown.anchor.name}</p>
        </>
      ) : aim ? (
        <>
          <p className="font-medium text-ink">
            {aim === "pin"
              ? bi("Click to pin home here", "Klik untuk menandai rumah di sini")
              : bi("Click to check this spot", "Klik untuk cek lokasi ini")}
          </p>
        </>
      ) : shown.cell ? (
        <>
          <p className="text-[12px] font-semibold text-ink">{shown.cell.area_name}</p>
          <p className="mt-0.5 text-ink">
            {bi("Demand score", "Skor permintaan")} <span className="font-mono font-medium">{shown.cell.feasibility}/100</span> ·{" "}
            {roomLabel(roomLevel(shown.cell.gap, shown.cell.expected_count), locale, true)}
          </p>
          <p className="text-ink-2">
            {bi("Here now:", "Di sini:")} <span className="font-mono">{shown.cell.existing_count}</span> ·{" "}
            {bi("similar areas avg.", "area mirip ~")}{" "}
            <span className="font-mono">{formatTypical(shown.cell.expected_count)}</span>
          </p>
          {!shown.cell.eligible && (
            <p className="mt-0.5 text-[11px] text-ink-3">
              {bi("Demand below 75, the minimum for a recommendation", "Permintaan di bawah 75, batas minimal rekomendasi")}
            </p>
          )}
        </>
      ) : null}
    </div>
  );
}
