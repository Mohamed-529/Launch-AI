"use client";

import { useEffect, useRef } from "react";
import { X } from "lucide-react";
import { BadgeConfidence, BadgeFit, FixtureBadge, MonoLabel, cx } from "@/components/blueprint/primitives";
import { IS_FIXTURE } from "@/lib/api/client";
import { formatInt, formatPct, formatTypical } from "@/lib/format";
import { localizePermitRisk } from "@/lib/i18n";
import { roomLabel, type RoomLevel } from "@/lib/ranking";
import type { SpotFigures } from "@/lib/spotFigures";
import { useSpotFigures } from "@/lib/useSpotFigures";
import { useI18n } from "@/lib/useI18n";
import { useWorkspaceStore } from "@/stores/useWorkspaceStore";
import type { Locale, RankingBasis, RecommendationItem } from "@/types/citylyst";

const RISK_ORDER = { low: 0, medium_low: 1, medium_high: 2, high: 3 } as const;

interface Row {
  label: string;
  hint?: string;
  values: [string, string];
  /** Index of the stronger side, or null when it is a tie or not comparable. */
  better: 0 | 1 | null;
}

function pick(a: number, b: number, higherIsBetter: boolean): 0 | 1 | null {
  if (a === b) return null;
  return a > b === higherIsBetter ? 0 : 1;
}

function benchmarkInfo(basis: RankingBasis, locale: Locale): { label: string; value: (item: RecommendationItem) => number } {
  const isId = locale === "id";
  if (basis === "conservative") {
    return {
      label: isId ? "patokan aman area mirip" : "lower quarter of similar areas",
      value: (item) => item.scores.peer_spread?.q25 ?? 0,
    };
  }
  if (basis === "median") {
    return {
      label: isId ? "nilai tengah area mirip" : "median of similar areas",
      value: (item) => item.scores.peer_spread?.median ?? 0,
    };
  }
  return {
    label: isId ? "rata-rata area mirip" : "average of similar areas",
    value: (item) => item.scores.expected_count,
  };
}

const ROOM_ORDER: Record<RoomLevel, number> = { crowded: 0, similar: 1, roomier: 2 };

function buildRows(
  a: RecommendationItem,
  b: RecommendationItem,
  fa: SpotFigures,
  fb: SpotFigures,
  locale: Locale,
): Row[] {
  const isId = locale === "id";
  const [basisA, basisB] = [fa.basis, fb.basis];
  const sameBasis = basisA === basisB;
  const benchA = benchmarkInfo(basisA, locale);
  const benchB = benchmarkInfo(basisB, locale);
  const [popA, popB] = [fa.inputs.catchment_population, fb.inputs.catchment_population];
  const share = (pop: number, pct: number) => (pop > 0 ? formatPct(pct, 2) : "—");

  return [
    {
      label: isId ? "Permintaan lokal" : "Local demand",
      hint: isId ? "Skor 0–100 dibanding seluruh kota" : "0–100 compared across the city",
      values: [`${fa.demand}/100`, `${fb.demand}/100`],
      better: pick(fa.demand, fb.demand, true),
    },
    {
      label: isId ? "Indeks peluang" : "Opportunity index",
      hint: isId ? "gabungan semua faktor" : "every factor combined",
      values: [fa.index === null ? "—" : `${fa.index}`, fb.index === null ? "—" : `${fb.index}`],
      better: fa.index !== null && fb.index !== null ? pick(fa.index, fb.index, true) : null,
    },
    {
      label: isId ? "Kepadatan pesaing" : "How crowded",
      hint: isId ? "dibanding area mirip" : "next to similar areas",
      values: [roomLabel(fa.room, locale, true), roomLabel(fb.room, locale, true)],
      better: pick(ROOM_ORDER[fa.room], ROOM_ORDER[fb.room], true),
    },
    {
      label: sameBasis
        ? benchA.label.replace(/^./, (c) => c.toUpperCase())
        : isId
          ? "Rata-rata area mirip"
          : "Similar areas",
      values: [formatTypical(benchA.value(a)), formatTypical(benchB.value(b))],
      better: null,
    },
    {
      label: isId ? "Sudah buka di sekitar" : "Already open nearby",
      values: [formatInt(fa.existing), formatInt(fb.existing)],
      better: null,
    },
    {
      label: isId ? "Warga sekitar" : "Nearby residents",
      values: [
        popA > 0 ? formatInt(popA) : isId ? "tidak tercatat" : "none mapped",
        popB > 0 ? formatInt(popB) : isId ? "tidak tercatat" : "none mapped",
      ],
      better: null,
    },
    {
      label: isId ? "Target pelanggan / hari" : "Customers / day needed",
      hint: isId ? "dengan angka biayamu saat ini" : "with your current cost figures",
      values: [formatInt(fa.perDay), formatInt(fb.perDay)],
      better: pick(fa.perDay, fb.perDay, false),
    },
    {
      label: isId ? "Porsi warga sekitar" : "Share of nearby residents",
      values: [share(popA, fa.sharePct), share(popB, fb.sharePct)],
      better: popA > 0 && popB > 0 ? pick(fa.sharePct, fb.sharePct, false) : null,
    },
    {
      label: isId ? "Tingkat perizinan" : "Permit difficulty",
      hint: "OSS-RBA Indonesia",
      values: [localizePermitRisk(a.permit.risk_level, locale), localizePermitRisk(b.permit.risk_level, locale)],
      better: pick(RISK_ORDER[a.permit.risk_level], RISK_ORDER[b.permit.risk_level], false),
    },
  ];
}

/** Side-by-side comparison of two locations. Native <dialog> gives focus trap and Esc. */
export function CompareModal() {
  const compare = useWorkspaceStore((s) => s.compare);
  const closeCompare = useWorkspaceStore((s) => s.closeCompare);
  const selectRecommendation = useWorkspaceStore((s) => s.selectRecommendation);
  const runBasis = useWorkspaceStore((s) => s.result?.ranking?.basis);
  const { locale, bi, bizName } = useI18n();
  const dialogRef = useRef<HTMLDialogElement>(null);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (compare && !dialog.open) dialog.showModal();
    if (!compare && dialog.open) dialog.close();
  }, [compare]);

  const figuresA = useSpotFigures(compare?.[0] ?? null, runBasis);
  const figuresB = useSpotFigures(compare?.[1] ?? null, runBasis);
  const rows = compare && figuresA && figuresB ? buildRows(compare[0], compare[1], figuresA, figuresB, locale) : [];

  return (
    <dialog
      ref={dialogRef}
      onClose={closeCompare}
      onClick={(event) => {
        if (event.target === dialogRef.current) closeCompare();
      }}
      aria-labelledby="compare-title"
      className="m-auto w-[min(720px,calc(100vw-1.5rem))] max-w-none border border-strong bg-surface p-0 text-ink shadow-float backdrop:bg-ink/35"
    >
      {compare && (
        <div className="max-h-[min(86dvh,760px)] overflow-y-auto">
          <header className="sticky top-0 z-10 flex items-center gap-2 border-b border-hairline bg-surface px-4 py-3">
            <h2 id="compare-title" className="text-[16px] font-semibold tracking-tight">
              {bi("Compare two locations", "Bandingkan dua lokasi")}
            </h2>
            {IS_FIXTURE && <FixtureBadge locale={locale} />}
            <button
              type="button"
              onClick={closeCompare}
              aria-label={bi("Close comparison", "Tutup perbandingan")}
              className="-mr-1.5 ml-auto flex size-8 items-center justify-center rounded-bp text-ink-2 hover:bg-subtle hover:text-ink"
            >
              <X aria-hidden size={16} strokeWidth={1.5} />
            </button>
          </header>

          <div className="px-4 pb-4 pt-3">
            <table className="w-full table-fixed border-collapse">
              <caption className="sr-only">
                {bi("Side-by-side comparison of two locations", "Perbandingan berdampingan dua lokasi")}
              </caption>
              <thead>
                <tr>
                  <th scope="col" className="w-[34%] pb-3 text-left align-bottom">
                    <MonoLabel>{bi("Item", "Aspek")}</MonoLabel>
                  </th>
                  {compare.map((item, i) => (
                    <th key={item.id} scope="col" className="pb-3 pl-3 text-left align-top font-normal">
                      <span className="mono-label text-signal-text">
                        {i === 0 ? "A" : "B"}
                        {item.rank > 0 ? ` · #${item.rank}` : ""}
                      </span>
                      <span className="block text-[14.5px] font-semibold leading-tight text-ink">
                        {bizName(item.business_id, item.business_name)}
                      </span>
                      <span className="block text-[12.5px] text-ink-2">{item.area_name}</span>
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {rows.map((row) => (
                  <tr key={row.label} className="border-t border-hairline">
                    <th scope="row" className="py-2 pr-2 text-left align-top font-normal">
                      <span className="block text-[12.5px] leading-snug text-ink-2">{row.label}</span>
                      {row.hint && <span className="block text-[11px] text-ink-3">{row.hint}</span>}
                    </th>
                    {row.values.map((value, i) => (
                      <td key={i} className="py-2 pl-3 align-top">
                        <span
                          className={cx(
                            "inline-flex items-center gap-1.5 font-mono text-[14px]",
                            row.better === i ? "font-semibold text-ink" : "text-ink-2",
                          )}
                        >
                          {value}
                          {row.better === i && (
                            <span
                              className="mono-label border border-strong px-1 text-ink"
                              title={bi("Stronger on this item", "Lebih unggul pada aspek ini")}
                            >
                              ▲
                            </span>
                          )}
                        </span>
                      </td>
                    ))}
                  </tr>
                ))}
                <tr className="border-t border-hairline">
                  <th scope="row" className="py-2 pr-2 text-left align-top text-[12.5px] font-normal text-ink-2">
                    {bi("Fit for you", "Kecocokan")}
                  </th>
                  {compare.map((item) => (
                    <td key={item.id} className="py-2 pl-3 align-top">
                      <BadgeFit level={item.user_fit.level} basis={item.user_fit.basis} compact locale={locale} />
                    </td>
                  ))}
                </tr>
                <tr className="border-t border-hairline">
                  <th scope="row" className="py-2 pr-2 text-left align-top text-[12.5px] font-normal text-ink-2">
                    {bi("Data coverage", "Kelengkapan data")}
                  </th>
                  {compare.map((item) => (
                    <td key={item.id} className="py-2 pl-3 align-top">
                      <BadgeConfidence level={item.confidence.level} compact locale={locale} />
                    </td>
                  ))}
                </tr>
                <tr className="border-t border-hairline">
                  <th scope="row" className="py-2 pr-2" />
                  {compare.map((item) => (
                    <td key={item.id} className="py-2.5 pl-3">
                      <button
                        type="button"
                        onClick={() => {
                          closeCompare();
                          selectRecommendation(item);
                        }}
                        className="h-8 rounded-bp border border-hairline px-2.5 text-[12.5px] text-ink hover:border-strong"
                      >
                        {bi("View details", "Lihat rincian")}
                      </button>
                    </td>
                  ))}
                </tr>
              </tbody>
            </table>
            <p className="mt-2 text-[11.5px] leading-snug text-ink-3">
              {bi(
                "▲ marks the stronger side on a single item. The opportunity index combines them.",
                "▲ menandai sisi yang lebih unggul pada satu aspek. Indeks peluang menggabungkan semuanya.",
              )}
            </p>
          </div>
        </div>
      )}
    </dialog>
  );
}
