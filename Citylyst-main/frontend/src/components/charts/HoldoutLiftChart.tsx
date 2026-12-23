"use client";

import { useState } from "react";
import {
  CartesianGrid,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { Button } from "@/components/blueprint/primitives";
import { formatDecimal } from "@/lib/format";
import { localizeHoldoutSeriesLabel } from "@/lib/i18nData";
import { useI18n } from "@/lib/useI18n";
import type { HoldoutReport, HoldoutSeries, Locale } from "@/types/citylyst";

/**
 * Model and population baseline are the two real series (validated: worst
 * colour-blind ΔE 18.8). Business density is the harder baseline and stays ink;
 * "Random" is a neutral reference line, so it is grey and dotted on purpose —
 * dash pattern and direct labels carry identity too.
 */
const SERIES_STYLE: Record<HoldoutSeries["key"], { color: string; dash?: string; width: number }> = {
  model: { color: "var(--signal-orange)", width: 2.5 },
  population: { color: "var(--blueprint-blue)", dash: "6 4", width: 2 },
  activity: { color: "var(--ink-primary)", dash: "1 3", width: 2 },
  random: { color: "var(--ink-muted)", dash: "2 4", width: 1.5 },
};

interface ChartTooltipProps {
  active?: boolean;
  label?: string | number;
  payload?: ReadonlyArray<{ dataKey?: unknown; name?: unknown; value?: unknown; color?: string }>;
  locale: Locale;
}

function ChartTooltip({ active, payload, label, locale }: ChartTooltipProps) {
  if (!active || !payload?.length) return null;
  return (
    <div className="border border-strong bg-surface px-2 py-1.5 font-mono text-[11px] shadow-float">
      <p className="text-ink-3">
        {locale === "id" ? `${label}% AREA TERATAS` : `TOP ${label}% OF AREAS`}
      </p>
      {payload.map((entry) => (
        <p key={String(entry.dataKey)} className="mt-0.5 flex items-center gap-1.5 text-ink">
          <span aria-hidden className="h-0.5 w-3" style={{ background: entry.color }} />
          <span className="font-sans text-[12px] text-ink-2">{String(entry.name)}</span>
          <span className="ml-auto pl-3">{formatDecimal(Number(entry.value))}%</span>
        </p>
      ))}
    </div>
  );
}

/** Any recall@top-k% report: the random holdout or the spatial block cross-validation. */
export function HoldoutLiftChart({
  report,
}: {
  report: Pick<HoldoutReport, "k_values" | "series" | "headline"> & { holdout_share_pct?: number };
}) {
  const { locale, bi } = useI18n();
  const [asTable, setAsTable] = useState(false);
  const rows = report.k_values.map((k, i) => {
    const row: Record<string, number> = { k };
    for (const series of report.series) row[series.key] = series.recall_pct[i];
    return row;
  });

  const localizedSeries = report.series.map((s) => ({
    ...s,
    displayLabel: localizeHoldoutSeriesLabel(s.key, s.label, locale),
  }));

  return (
    <div>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <ul className="flex flex-wrap gap-x-4 gap-y-1">
          {localizedSeries.map((series) => {
            const style = SERIES_STYLE[series.key];
            return (
              <li key={series.key} className="flex items-center gap-1.5 text-[12.5px] text-ink-2">
                <svg aria-hidden width="22" height="6">
                  <line
                    x1="0"
                    x2="22"
                    y1="3"
                    y2="3"
                    stroke={style.color}
                    strokeWidth={style.width}
                    strokeDasharray={style.dash}
                  />
                </svg>
                {series.displayLabel}
              </li>
            );
          })}
        </ul>
        <Button size="sm" variant="secondary" aria-pressed={asTable} onClick={() => setAsTable((value) => !value)}>
          {asTable ? bi("View chart", "Lihat grafik") : bi("View as table", "Lihat tabel")}
        </Button>
      </div>

      {asTable ? (
        <div className="mt-3 overflow-x-auto">
          <table className="w-full min-w-[420px] border-collapse text-left">
            <caption className="sr-only">
              {bi(
                "Recall of held-out businesses by share of top-ranked areas",
                "Persentase usaha yang ditemukan kembali berdasarkan porsi area peringkat teratas",
              )}
            </caption>
            <thead>
              <tr className="border-b border-strong">
                <th scope="col" className="mono-label py-1.5 pr-3 text-ink-3">
                  {bi("Top-K% of areas", "Top-K% area")}
                </th>
                {localizedSeries.map((series) => (
                  <th key={series.key} scope="col" className="mono-label py-1.5 pr-3 text-right text-ink-3">
                    {series.displayLabel}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {rows.map((row) => (
                <tr key={row.k} className="border-b border-hairline">
                  <th scope="row" className="py-1.5 pr-3 font-mono text-[12.5px] font-normal text-ink">
                    {row.k}%
                  </th>
                  {localizedSeries.map((series) => (
                    <td key={series.key} className="py-1.5 pr-3 text-right font-mono text-[12.5px] text-ink">
                      {formatDecimal(Number(row[series.key]))}%
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <div
          className="mt-3 h-[280px] w-full"
          role="img"
          aria-label={bi(
            `Line chart: at the top ${report.headline.k}% of areas, the model recovers ${report.headline.model_recall_pct}% of held-out businesses, population density ${report.headline.population_recall_pct}%, random ${report.headline.random_recall_pct}%.`,
            `Grafik garis: pada ${report.headline.k}% area teratas, model menemukan ${report.headline.model_recall_pct}% usaha yang disembunyikan, kepadatan penduduk ${report.headline.population_recall_pct}%, acak ${report.headline.random_recall_pct}%.`,
          )}
        >
          <ResponsiveContainer width="100%" height="100%">
            <LineChart data={rows} margin={{ top: 12, right: 16, bottom: 22, left: 4 }}>
              <CartesianGrid stroke="var(--border-hairline)" strokeDasharray="0" vertical={false} />
              <XAxis
                dataKey="k"
                type="number"
                domain={[0, 50]}
                ticks={[5, 10, 20, 30, 40, 50]}
                tickFormatter={(value: number) => `${value}%`}
                tick={{ fontSize: 10.5, fontFamily: "var(--font-mono)", fill: "var(--ink-muted)" }}
                tickLine={false}
                axisLine={{ stroke: "var(--border-strong)" }}
                label={{
                  value: bi("TOP-K% OF AREAS, RANKED BY SCORE", "TOP-K% AREA, DIURUTKAN MENURUT SKOR"),
                  position: "insideBottom",
                  offset: -14,
                  fontSize: 10,
                  fontFamily: "var(--font-mono)",
                  fill: "var(--ink-muted)",
                }}
              />
              <YAxis
                domain={[0, 100]}
                ticks={[0, 25, 50, 75, 100]}
                tickFormatter={(value: number) => `${value}%`}
                tick={{ fontSize: 10.5, fontFamily: "var(--font-mono)", fill: "var(--ink-muted)" }}
                tickLine={false}
                axisLine={false}
                width={40}
              />
              <Tooltip
                content={(props) => (
                  <ChartTooltip active={props.active} label={props.label} payload={props.payload} locale={locale} />
                )}
                cursor={{ stroke: "var(--ink-primary)", strokeWidth: 1, strokeDasharray: "2 3" }}
              />
              {localizedSeries.map((series) => {
                const style = SERIES_STYLE[series.key];
                return (
                  <Line
                    key={series.key}
                    type="monotone"
                    dataKey={series.key}
                    name={series.displayLabel}
                    stroke={style.color}
                    strokeWidth={style.width}
                    strokeDasharray={style.dash}
                    dot={series.key === "model" ? { r: 3.5, fill: style.color, stroke: "var(--bg-surface)", strokeWidth: 2 } : false}
                    activeDot={{ r: 5, stroke: "var(--bg-surface)", strokeWidth: 2 }}
                    isAnimationActive={false}
                  />
                );
              })}
            </LineChart>
          </ResponsiveContainer>
        </div>
      )}
      <p className="mt-1 text-[12px] text-ink-3">
        {report.holdout_share_pct !== undefined
          ? bi(
              `Vertical axis: percentage of the hidden ${report.holdout_share_pct}% of real shops found inside our top-ranked areas (Recall@K). Higher is better.`,
              `Sumbu vertikal: persentase dari ${report.holdout_share_pct}% toko nyata yang disembunyikan yang berhasil ditemukan di area peringkat teratas kami (Recall@K). Makin tinggi makin baik.`,
            )
          : bi(
              "Vertical axis: percentage of real shops in held-out neighborhoods found inside our top-ranked areas (Recall@K). Higher is better.",
              "Sumbu vertikal: persentase toko nyata pada lingkungan yang disembunyikan yang berhasil ditemukan di area peringkat teratas kami (Recall@K). Makin tinggi makin baik.",
            )}
      </p>
    </div>
  );
}
