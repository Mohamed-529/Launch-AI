"use client";

import { useEffect, useState } from "react";
import { Marker } from "react-map-gl/maplibre";
import { cx } from "@/components/blueprint/primitives";
import { formatTypical } from "@/lib/format";
import { roomLabel, type RoomLevel } from "@/lib/ranking";
import { useI18n } from "@/lib/useI18n";
import type { LngLat } from "@/types/citylyst";
import { CALLOUT_H, CALLOUT_W, LEADER_H, LEADER_W } from "./calloutPlacement";

/**
 * Where the call-out stacks among the map's HTML markers: over the rank markers, under the
 * selected one. Kept under 10, the level of the panels floating over the map.
 */
export const CALLOUT_Z = 8;

const REVEAL_DELAY_MS = 60;
/** The leader line reaches the card's corner first; the card then fades in at its end. */
const LINE_MS = 450;
const CARD_DELAY_MS = 300;

/**
 * Leader-line annotation pinned to a hexagon — the "instruction manual" call-out.
 * Purely informational, so it never intercepts pointer events. `side` and `rise` choose
 * the corner it opens toward, so the card stays readable near the map's edges and panels.
 * `hidden` fades it out while the camera travels; the leader line is drawn once,
 * the first time the call-out is actually shown, not on every return.
 */
export function HexCallout({
  position,
  title,
  expected,
  existing,
  room,
  note,
  side = "right",
  rise = "up",
  shift = 0,
  hidden = false,
  raise,
}: {
  position: LngLat;
  title: string;
  expected: number;
  existing: number;
  room: RoomLevel;
  note?: string;
  side?: "left" | "right";
  rise?: "up" | "down";
  /** Pixels the card slides back toward the hexagon when the full leader run does not fit. */
  shift?: number;
  hidden?: boolean;
  /** The cell's column elevation. With it, the 3D map lifts the call-out onto the column top. */
  raise?: number;
}) {
  const left = side === "left";
  const down = rise === "down";
  const { locale, bi } = useI18n();
  const [revealed, setRevealed] = useState(false);
  useEffect(() => {
    if (hidden || revealed) return;
    // A selection and its camera flight begin in the same tick. Holding back a beat lets the
    // flight claim `hidden` first, so the line is drawn on landing instead of unseen mid-air.
    const timer = setTimeout(() => setRevealed(true), REVEAL_DELAY_MS);
    return () => clearTimeout(timer);
  }, [hidden, revealed]);
  const shown = revealed && !hidden;

  return (
    <Marker longitude={position[0]} latitude={position[1]} anchor="top-left" style={{ pointerEvents: "none", zIndex: CALLOUT_Z }}>
      {/* The marker is a zero-size point on the hexagon, and the box is hung off it in CSS.
          A marker's own anchor is fixed when it is created, so it cannot carry a corner that changes. */}
      <div className="relative size-0">
        <div
          className={cx(
            "absolute transition-opacity ease-bp",
            shown ? "opacity-100 duration-200" : "opacity-0 duration-100",
          )}
          style={{ width: CALLOUT_W, height: CALLOUT_H, [left ? "right" : "left"]: 0, [down ? "top" : "bottom"]: 0 }}
          data-raise={raise}
          data-lng={position[0]}
          data-lat={position[1]}
        >
          {/* Drawn for the default corner (hexagon at bottom-left) and mirrored into the others. */}
          <svg
            aria-hidden
            width={LEADER_W}
            height={LEADER_H}
            className={cx("absolute overflow-visible text-ink", down ? "top-0" : "bottom-0", left ? "right-0" : "left-0")}
            style={left || down ? { transform: `scale(${left ? -1 : 1}, ${down ? -1 : 1})` } : undefined}
          >
            <path
              d="M0 62 L42 14 L74 14"
              fill="none"
              stroke="currentColor"
              strokeWidth="1"
              className={revealed ? "bp-draw" : undefined}
              style={{ ["--dash" as string]: 110, animationDuration: `${LINE_MS}ms` }}
            />
            <circle cx="0" cy="62" r="3" fill="currentColor" />
          </svg>
          <div
            className={cx(
              "absolute max-w-[176px] border border-strong bg-surface px-2 py-1.5 shadow-float",
              down ? "bottom-0" : "top-0",
              revealed ? "bp-fade-up" : "opacity-0",
            )}
            style={{
              ...(left ? { right: LEADER_W - shift } : { left: LEADER_W - shift }),
              animationDelay: `${CARD_DELAY_MS}ms`,
            }}
          >
            {/* Two lines rather than an ellipsis: "#1 · TOKO KELONTONG (GROCERY)" loses the word that explains it. */}
            <p className="mono-label line-clamp-2 break-words text-signal-text">{title}</p>
            <p className="mt-0.5 font-mono text-[11.5px] leading-tight text-ink">
              {existing} {bi("here", "di sini")} · ~{formatTypical(expected)} {bi("typical", "area mirip")}
            </p>
            <p className="truncate font-mono text-[11.5px] leading-tight text-ink-2">
              {roomLabel(room, locale, true)}
              {note ? ` · ${note}` : ""}
            </p>
          </div>
        </div>
      </div>
    </Marker>
  );
}
