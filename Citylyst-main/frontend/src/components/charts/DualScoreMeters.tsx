import { formatInt, formatTypical } from "@/lib/format";
import { roomLabel } from "@/lib/ranking";
import type { SpotFigures } from "@/lib/spotFigures";
import { gapCss } from "@/components/map/layers";
import type { Locale, RecommendationItem } from "@/types/citylyst";

const THRESHOLD = 75;

/**
 * Demand and crowding, side by side. One demand number (how many of the city's areas this one beats) and one
 * answer about rivals, in words, with the two counts behind it.
 */
export function DualScoreMeters({
  figures,
  density,
  businessLabel,
  locale = "en",
}: {
  figures: SpotFigures;
  density?: RecommendationItem["scores"]["density"];
  businessLabel: string;
  locale?: Locale;
}) {
  const isId = locale === "id";
  const { demand, existing, expected, room } = figures;
  const passes = demand >= THRESHOLD;
  const scaleMax = Math.max(expected, existing, 1);
  const residents = figures.inputs.catchment_population;
  const perShop = existing > 0 && residents > 0 ? Math.round(residents / existing) : null;

  return (
    <div className="grid grid-cols-2 gap-2">
      <div className="border border-hairline bg-surface p-2.5">
        <p className="mono-label text-ink-3">{isId ? "Skor permintaan" : "Demand score"}</p>
        <p className="mt-1 flex items-baseline gap-1 font-mono leading-none">
          <span className="text-[30px] font-semibold tracking-tight text-ink">{demand}</span>
          <span className="text-[13px] text-ink-3">/100</span>
        </p>
        <div
          className="relative mt-2.5 h-1.5 bg-subtle"
          role="img"
          aria-label={
            isId
              ? `Skor permintaan ${demand} dari 100. Rekomendasi butuh minimal ${THRESHOLD}.`
              : `Demand score ${demand} of 100. A recommendation needs at least ${THRESHOLD}.`
          }
        >
          <span className="absolute inset-y-0 left-0 bg-ink" style={{ width: `${demand}%` }} />
          <span
            className="absolute -bottom-1 -top-1 w-px bg-signal"
            style={{ left: `${THRESHOLD}%` }}
            title={isId ? `Batas minimal rekomendasi: ${THRESHOLD}` : `Minimum for a recommendation: ${THRESHOLD}`}
          />
        </div>
        <p className="mt-1.5 text-[11.5px] font-medium leading-snug text-ink-2">
          {isId ? `Mengungguli ${demand}% area di kota ini` : `Beats ${demand}% of the areas in this city`}
        </p>
        <p className="mt-0.5 text-[11px] leading-snug text-ink-3">
          {passes
            ? isId
              ? "Warga dan keramaian di sini cocok untuk usaha ini."
              : "The people and activity here suit this business."
            : isId
              ? `Di bawah ${THRESHOLD}, batas minimal rekomendasi.`
              : `Below ${THRESHOLD}, the minimum for a recommendation.`}
        </p>
      </div>

      <div className="border border-hairline bg-surface p-2.5">
        <p className="mono-label text-ink-3">{isId ? "Pesaing dibanding area mirip" : "Rivals vs similar areas"}</p>
        <p className="mt-1 flex items-start gap-1.5 text-[15px] font-semibold leading-tight text-ink">
          <span
            aria-hidden
            className="mt-[3px] size-3 shrink-0 border border-strong/30"
            style={{ background: gapCss(room === "roomier" ? 3 : room === "crowded" ? -3 : 0) }}
          />
          {roomLabel(room, locale)}
        </p>
        <dl className="mt-2 space-y-1">
          {[
            {
              label: isId ? "Area mirip" : "Typical",
              value: expected,
              text: formatTypical(expected),
              fill: "bg-blueprint",
            },
            { label: isId ? "Di sini" : "Here now", value: existing, text: formatInt(existing), fill: "bg-ink" },
          ].map((row) => (
            <div key={row.label} className="grid grid-cols-[58px_1fr_30px] items-center gap-1.5">
              <dt className="text-[11px] text-ink-2">{row.label}</dt>
              <dd className="h-1.5 bg-subtle">
                <span
                  className={`block h-full rounded-r-[2px] ${row.fill}`}
                  style={{ width: `${(row.value / scaleMax) * 100}%` }}
                />
              </dd>
              <dd className="text-right font-mono text-[11px] text-ink">{row.text}</dd>
            </div>
          ))}
        </dl>
        {density && (
          <p className="mt-1.5 text-[11px] leading-snug text-ink-3">
            {perShop
              ? isId
                ? `1 ${businessLabel} per ${formatInt(perShop)} warga di sini; rata-rata kota ${formatInt(density.city_residents_per_business)}.`
                : `1 ${businessLabel} per ${formatInt(perShop)} residents here; city average ${formatInt(density.city_residents_per_business)}.`
              : isId
                ? `Rata-rata kota: 1 ${businessLabel} per ${formatInt(density.city_residents_per_business)} warga.`
                : `City average: 1 ${businessLabel} per ${formatInt(density.city_residents_per_business)} residents.`}
          </p>
        )}
        {existing === 0 && (
          <p className="mt-1 text-[11px] font-medium leading-snug text-warn-text">
            {isId ? "0 di peta belum tentu 0 di lapangan. Belum terverifikasi." : "0 on the map is not 0 on the street. Not verified."}
          </p>
        )}
      </div>
    </div>
  );
}
