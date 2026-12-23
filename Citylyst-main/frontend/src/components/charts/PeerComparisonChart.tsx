"use client";

import { useState } from "react";
import { formatDecimal } from "@/lib/format";
import type { Locale, PeerSpread, RecommendationItem } from "@/types/citylyst";

const W = 340;
const H = 104;
const PAD_L = 10;
const PAD_R = 10;
const AXIS_Y = 76;
const DOT_R = 4.5;

/**
 * Dot plot: how many of this business each of the similar areas has, where
 * their average sits, and where this area sits.
 */
export function PeerComparisonChart({
  comparable,
  existing,
  businessLabel,
  spread,
  locale = "en",
}: {
  comparable: RecommendationItem["comparable_areas"];
  existing: number;
  businessLabel: string;
  spread?: PeerSpread;
  locale?: Locale;
}) {
  const isId = locale === "id";
  const [active, setActive] = useState<number | null>(null);
  const peers = comparable.peer_cells;
  const maxValue = Math.max(existing, comparable.peer_avg_existing, ...peers.map((p) => p.existing), 1);
  const domainMax = Math.ceil(maxValue) + 1;
  const x = (value: number) => PAD_L + (value / domainMax) * (W - PAD_L - PAD_R);

  // Stack peers that share a count so none hide behind another.
  const stackHeight = new Map<number, number>();
  const dots = peers.map((peer, i) => {
    const level = stackHeight.get(peer.existing) ?? 0;
    stackHeight.set(peer.existing, level + 1);
    return { peer, i, cx: x(peer.existing), cy: AXIS_Y - 9 - level * (DOT_R * 2 + 1.5) };
  });

  const tickStep = domainMax > 12 ? 4 : domainMax > 6 ? 2 : 1;
  const ticks: number[] = [];
  for (let t = 0; t <= domainMax; t += tickStep) ticks.push(t);

  const avgX = x(comparable.peer_avg_existing);
  const hereX = x(existing);
  const labelsCollide = Math.abs(avgX - hereX) < 82;
  const hovered = active !== null ? dots[active] : null;

  return (
    <figure>
      <svg
        viewBox={`0 0 ${W} ${H}`}
        className="block w-full"
        role="img"
        aria-label={
          isId
            ? `${comparable.peer_count} area mirip rata-rata memiliki ${formatDecimal(comparable.peer_avg_existing)} usaha ${businessLabel}; area ini memiliki ${existing}.`
            : `${comparable.peer_count} similar areas average ${formatDecimal(comparable.peer_avg_existing)} ${businessLabel}; this area has ${existing}.`
        }
      >
        {/* axis */}
        <line x1={PAD_L} x2={W - PAD_R} y1={AXIS_Y} y2={AXIS_Y} stroke="var(--border-hairline)" strokeWidth="1" />
        {ticks.map((t) => (
          <g key={t}>
            <line x1={x(t)} x2={x(t)} y1={AXIS_Y} y2={AXIS_Y + 3} stroke="var(--border-hairline)" strokeWidth="1" />
            <text
              x={x(t)}
              y={AXIS_Y + 13}
              textAnchor="middle"
              fontSize="9"
              fontFamily="var(--font-mono)"
              fill="var(--ink-muted)"
            >
              {t}
            </text>
          </g>
        ))}
        <text x={W - PAD_R} y={H - 2} textAnchor="end" fontSize="9" fontFamily="var(--font-mono)" fill="var(--ink-muted)">
          {isId ? `jumlah usaha ${businessLabel} sekitar →` : `nearby ${businessLabel} shops →`}
        </text>

        {/* middle half of the peers */}
        {spread && (
          <rect
            x={x(spread.q25)}
            y={14}
            width={Math.max(x(spread.q75) - x(spread.q25), 2)}
            height={AXIS_Y - 14}
            fill="var(--blueprint-blue)"
            fillOpacity={0.08}
          />
        )}

        {/* peer average */}
        <line x1={avgX} x2={avgX} y1={14} y2={AXIS_Y} stroke="var(--blueprint-blue)" strokeWidth="1.5" strokeDasharray="3 3" />
        <text
          x={avgX + (avgX > W - 102 ? -5 : 5)}
          y={11}
          textAnchor={avgX > W - 102 ? "end" : "start"}
          fontSize="9.5"
          fontFamily="var(--font-mono)"
          fill="var(--ink-primary)"
        >
          {isId ? "RATA-RATA" : "TYPICAL"} {formatDecimal(comparable.peer_avg_existing)}
        </text>

        {/* peers */}
        {dots.map(({ peer, i, cx, cy }) => (
          <g key={peer.h3_index}>
            <circle
              cx={cx}
              cy={cy}
              r={DOT_R}
              fill="var(--blueprint-blue)"
              fillOpacity={active === null || active === i ? 0.9 : 0.35}
              stroke="var(--bg-surface)"
              strokeWidth="2"
            />
            <circle
              cx={cx}
              cy={cy}
              r={DOT_R + 4}
              fill="transparent"
              tabIndex={0}
              role="button"
              aria-label={isId ? `${peer.area_name}: ${peer.existing} usaha` : `${peer.area_name}: ${peer.existing} existing`}
              onMouseEnter={() => setActive(i)}
              onMouseLeave={() => setActive(null)}
              onFocus={() => setActive(i)}
              onBlur={() => setActive(null)}
              style={{ cursor: "default", outlineOffset: 1 }}
            />
          </g>
        ))}

        {/* this area */}
        <g transform={`translate(${hereX} ${AXIS_Y})`}>
          <path d="M0 -7 L6 0 L0 7 L-6 0 Z" fill="var(--signal-orange)" stroke="var(--ink-primary)" strokeWidth="1" />
        </g>
        <text
          x={hereX + (hereX > W - 94 ? -10 : 10)}
          y={labelsCollide ? AXIS_Y - 30 : AXIS_Y - 12}
          textAnchor={hereX > W - 94 ? "end" : "start"}
          fontSize="9.5"
          fontFamily="var(--font-mono)"
          fontWeight="600"
          fill="var(--ink-primary)"
          style={{ paintOrder: "stroke" }}
          stroke="var(--bg-surface)"
          strokeWidth="3"
        >
          {isId ? "DI SINI:" : "HERE:"} {existing}
        </text>
      </svg>

      <figcaption className="mt-1 flex min-h-[18px] flex-wrap items-center gap-x-3 gap-y-0.5 text-[11px] text-ink-2">
        {hovered ? (
          <span className="font-mono text-ink">
            {hovered.peer.area_name} · {hovered.peer.existing} {isId ? "usaha sekitar" : "nearby"}
          </span>
        ) : (
          <>
            <span className="flex items-center gap-1">
              <span aria-hidden className="size-2 rounded-full bg-blueprint" />
              {comparable.peer_count} {isId ? "area mirip" : "similar areas"}
            </span>
            <span className="flex items-center gap-1">
              <span aria-hidden className="h-0 w-3 border-t-[1.5px] border-dashed border-blueprint" />
              {isId ? "rata-rata" : "average"}
            </span>
            {spread && (
              <span className="flex items-center gap-1">
                <span aria-hidden className="h-2 w-3 bg-blueprint/10" />
                {isId ? "rentang umum" : "typical range"}
              </span>
            )}
            <span className="flex items-center gap-1">
              <span aria-hidden className="size-2 rotate-45 border border-strong bg-signal" />
              {isId ? "titik ini" : "this spot"}
            </span>
          </>
        )}
      </figcaption>
    </figure>
  );
}
