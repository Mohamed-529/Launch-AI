"use client";

import { useEffect, useState } from "react";
import { BlueprintFrame, FixtureBadge, MonoLabel } from "@/components/blueprint/primitives";
import { HoldoutLiftChart } from "@/components/charts/HoldoutLiftChart";
import { api } from "@/lib/api/client";
import { cityMeta } from "@/lib/city";
import { formatDecimal, formatInt, formatPct, formatSigned } from "@/lib/format";
import {
  localizeCategoryName,
  localizeHoldoutNote,
  localizeHoldoutScope,
  localizeSourceLicense,
  localizeSourceProvides,
} from "@/lib/i18nData";
import { useI18n } from "@/lib/useI18n";
import type { MethodologyReport } from "@/types/citylyst";

function useReport() {
  const [report, setReport] = useState<MethodologyReport | null>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    let alive = true;
    api
      .methodology()
      .then((data) => alive && setReport(data))
      .catch(() => alive && setFailed(true));
    return () => {
      alive = false;
    };
  }, []);
  return { report, failed };
}

function LoadState({ failed, label }: { failed: boolean; label: string }) {
  const { bi } = useI18n();
  return failed ? (
    <p role="alert" className="border border-avoid/40 bg-surface p-3 text-[13.5px] text-avoid">
      {bi(`Could not load ${label}. Reload the page to try again.`, `Gagal memuat ${label}. Muat ulang halaman untuk mencoba lagi.`)}
    </p>
  ) : (
    <div className="bp-pulse h-48 border border-hairline bg-subtle" aria-label={bi(`Loading ${label}`, `Memuat ${label}`)} />
  );
}

export function HoldoutPanel() {
  const { report, failed } = useReport();
  const { locale, bi } = useI18n();
  if (!report) return <LoadState failed={failed} label={bi("the holdout report", "laporan uji holdout")} />;
  const { holdout } = report;
  const isFixture = holdout.status === "fixture";
  const headline = [
    { label: bi("Citylyst demand score", "Skor permintaan Citylyst"), value: holdout.headline.model_recall_pct, lead: true },
    { label: bi("Population density only", "Kepadatan penduduk saja"), value: holdout.headline.population_recall_pct },
    { label: bi("Random", "Acak (random)"), value: holdout.headline.random_recall_pct },
  ];

  return (
    <BlueprintFrame marks className="p-4 lg:p-6">
      <div className="flex flex-wrap items-center gap-2">
        <MonoLabel tone="ink">
          Recall@top-K% · {localizeHoldoutScope(holdout.business_scope, locale)} · {cityMeta().label}
        </MonoLabel>
        {isFixture && (
          <FixtureBadge
            locale={locale}
            label={bi("Placeholder curve · not yet measured", "Kurva ilustrasi · belum diukur")}
          />
        )}
      </div>

      {isFixture && (
        <p className="mt-3 max-w-[78ch] border-l-2 border-warn bg-canvas py-2 pl-3 pr-2 text-[13.5px] leading-relaxed text-ink-2">
          <span className="font-medium text-ink">
            {bi("These numbers are not a result.", "Angka ini bukan hasil pengukuran.")}
          </span>{" "}
          {localizeHoldoutNote(holdout.note, locale)}{" "}
          {bi(
            "The chart is here so the layout, the baselines and the reading of the metric can be reviewed before the pipeline lands.",
            "Grafik ini ditampilkan agar tata letak, pembanding dasar, dan cara membaca metriknya tetap bisa ditinjau sebelum data live terhubung.",
          )}
        </p>
      )}

      <dl className="mt-4 grid gap-px border border-hairline bg-hairline sm:grid-cols-3">
        {headline.map((item) => (
          <div key={item.label} className={item.lead ? "bg-signal-soft p-3" : "bg-surface p-3"}>
            <dt className="mono-label text-ink-3">{item.label}</dt>
            <dd className="mt-1.5 font-mono text-[28px] font-semibold leading-none text-ink">
              {formatDecimal(item.value)}
              <span className="text-[14px] font-normal text-ink-3">%</span>
            </dd>
            <dd className="mt-1 text-[12px] text-ink-2">
              {bi(
                `of hidden businesses found in the top ${holdout.headline.k}% of areas`,
                `usaha tersembunyi ditemukan di ${holdout.headline.k}% area teratas`,
              )}
            </dd>
          </div>
        ))}
      </dl>

      <div className="mt-5">
        <HoldoutLiftChart report={holdout} />
      </div>
    </BlueprintFrame>
  );
}


/** Strict test: whole H3 blocks hidden at once, against two baselines, with Moran's I on the residuals. */
export function SpatialCvPanel() {
  const { report, failed } = useReport();
  const { locale, bi, bizName } = useI18n();
  if (!report) return <LoadState failed={failed} label={bi("the spatial cross-validation", "uji validasi silang spasial")} />;
  const cv = report.spatial_cv;
  if (!cv) return null;
  const headline = [
    { label: bi("Citylyst demand score", "Skor permintaan Citylyst"), value: cv.headline.model_recall_pct, lead: true },
    { label: bi("Population density only", "Kepadatan penduduk saja"), value: cv.headline.population_recall_pct },
    ...(cv.headline.activity_recall_pct !== undefined
      ? [
          {
            label: bi("Nearby business density only", "Kepadatan usaha sekitar saja"),
            value: cv.headline.activity_recall_pct,
          },
        ]
      : []),
    { label: bi("Random", "Acak (random)"), value: cv.headline.random_recall_pct },
  ];
  const columns = [
    bi("Business type", "Jenis usaha"),
    bi("Businesses", "Jumlah usaha"),
    "Citylyst",
    bi("Population", "Populasi"),
    bi("Difference", "Selisih"),
    bi("Business density", "Kepadatan usaha"),
    bi("Moran's I, residuals", "Moran's I, residu"),
  ];

  return (
    <BlueprintFrame marks className="p-4 lg:p-6">
      <div className="flex flex-wrap items-center gap-2">
        <MonoLabel tone="ink">
          {bi(
            `Spatial block CV · ${cv.folds} folds · ${cv.blocks} H3 res-${cv.block_resolution} blocks · ${cityMeta().label}`,
            `CV blok spasial · ${cv.folds} lipatan · ${cv.blocks} blok H3 res-${cv.block_resolution} · ${cityMeta().label}`,
          )}
        </MonoLabel>
        {cv.status === "fixture" && (
          <FixtureBadge locale={locale} label={bi("Placeholder · not yet measured", "Ilustrasi · belum diukur")} />
        )}
      </div>

      <dl className="mt-4 grid gap-px border border-hairline bg-hairline sm:grid-cols-3 lg:grid-cols-5">
        {headline.map((item) => (
          <div key={item.label} className={item.lead ? "bg-signal-soft p-3" : "bg-surface p-3"}>
            <dt className="mono-label text-ink-3">{item.label}</dt>
            <dd className="mt-1.5 font-mono text-[28px] font-semibold leading-none text-ink">
              {formatDecimal(item.value)}
              <span className="text-[14px] font-normal text-ink-3">%</span>
            </dd>
          </div>
        ))}
        <div className="bg-surface p-3">
          <dt className="mono-label text-ink-3">{bi("Lift vs population", "Lift vs populasi")}</dt>
          <dd className="mt-1.5 font-mono text-[28px] font-semibold leading-none text-ink">
            ×{formatDecimal(cv.headline.lift_vs_population, 2)}
          </dd>
        </div>
      </dl>
      <p className="mt-2 text-[12px] text-ink-2">
        {bi(
          `Share of businesses in the held-out blocks found in the top ${cv.headline.k}% of those blocks' areas.`,
          `Porsi usaha pada blok yang disembunyikan yang berhasil ditemukan di ${cv.headline.k}% area teratas blok tersebut.`,
        )}
      </p>

      <div className="mt-5">
        <HoldoutLiftChart report={cv} />
      </div>

      <div className="mt-6 overflow-x-auto border border-hairline bg-surface">
        <table className="w-full min-w-[680px] border-collapse text-left">
          <caption className="sr-only">
            {bi(
              "Recall at the top 25% of areas per business type, and Moran's I",
              "Recall pada 25% area teratas per jenis usaha dan nilai Moran's I",
            )}
          </caption>
          <thead>
            <tr className="border-b border-strong bg-subtle">
              {columns.map((head, i) => (
                <th key={head} scope="col" className={`mono-label px-3 py-2 text-ink-3 ${i === 0 ? "text-left" : "text-right"}`}>
                  {head}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {cv.by_business.map((row) => {
              const diff = row.model_recall_at_25 - row.population_recall_at_25;
              const clustered =
                row.residual_morans_p !== null && row.residual_morans_p < 0.05 && (row.residual_morans_i ?? 0) > 0;
              return (
                <tr key={row.business_id} className="border-b border-hairline last:border-b-0">
                  <th scope="row" className="px-3 py-2 text-[13.5px] font-medium text-ink">
                    {bizName(row.business_id, row.name)}
                  </th>
                  <td className="px-3 py-2 text-right font-mono text-[13px] text-ink-2">{formatInt(row.pois)}</td>
                  <td className="px-3 py-2 text-right font-mono text-[13px] font-medium text-ink">
                    {formatPct(row.model_recall_at_25)}
                  </td>
                  <td className="px-3 py-2 text-right font-mono text-[13px] text-ink-2">{formatPct(row.population_recall_at_25)}</td>
                  <td className={`px-3 py-2 text-right font-mono text-[13px] ${diff < 0 ? "text-avoid" : "text-ink"}`}>
                    {formatSigned(diff)}
                  </td>
                  <td className="px-3 py-2 text-right font-mono text-[13px] text-ink-2">
                    {row.activity_recall_at_25 !== undefined ? formatPct(row.activity_recall_at_25) : "—"}
                  </td>
                  <td className="px-3 py-2 text-right font-mono text-[13px] text-ink-2">
                    {row.residual_morans_i === null || row.residual_morans_i === undefined ? "—" : formatDecimal(row.residual_morans_i, 3)}
                    <span className={`ml-1.5 text-[11px] ${clustered ? "text-warn" : "text-ink-3"}`}>
                      {row.residual_morans_p !== null ? ` p ${formatDecimal(row.residual_morans_p, 3)}` : ""}
                    </span>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      <p className="mt-2 max-w-[86ch] text-[12.5px] leading-relaxed text-ink-3">
        <span className="font-medium text-ink-2">{bi("How to read this table:", "Cara membaca tabel ini:")}</span>{" "}
        {bi(
          "Counting nearby businesses is a hard baseline: it finds hidden shops about as well as our score. We use it for only half of the score because it also rewards streets that are simply better mapped. Moran's I near 0 means the model captured most spatial clustering; higher values with p < 0.05 mark local hotspots it missed.",
          "Menghitung usaha di sekitar adalah pembanding yang berat: hasilnya kurang lebih setara dengan skor kami. Kami hanya memakainya untuk separuh skor, karena cara itu juga menguntungkan jalan yang sekadar lebih rajin dipetakan. Moran's I mendekati 0 berarti model menangkap sebagian besar pengelompokan spasial; nilai lebih tinggi dengan p < 0,05 menandai klaster lokal yang terlewat.",
        )}{" "}
        {locale === "en" && `${cv.method} ${cv.note}`}
      </p>
    </BlueprintFrame>
  );
}

export function CoverageTable() {
  const { report, failed } = useReport();
  const { locale, bi } = useI18n();
  if (!report) return <LoadState failed={failed} label={bi("the data coverage table", "tabel cakupan data")} />;
  const { coverage } = report;
  const max = Math.max(...coverage.rows.map((row) => row.merged), 1);

  const headers = [
    bi("Category", "Kategori"),
    "Overture",
    "Foursquare OS",
    "OSM",
    bi("Merged, de-duplicated", "Gabungan, tanpa duplikat"),
  ];

  return (
    <div>
      <div className="mb-2 flex flex-wrap items-center gap-2">
        <MonoLabel tone="ink">
          {bi(`Businesses found per category · ${cityMeta().label}`, `Usaha terdata per kategori · ${cityMeta().label}`)}
        </MonoLabel>
        {coverage.status === "fixture" && (
          <FixtureBadge locale={locale} label={bi("Fixture counts", "Jumlah contoh")} />
        )}
      </div>
      <div className="overflow-x-auto border border-hairline bg-surface">
        <table className="w-full min-w-[620px] border-collapse text-left">
          <caption className="sr-only">
            {bi(
              "Number of businesses per category from each open source",
              "Jumlah usaha per kategori dari setiap sumber data terbuka",
            )}
          </caption>
          <thead>
            <tr className="border-b border-strong bg-subtle">
              {headers.map((head, i) => (
                <th
                  key={head}
                  scope="col"
                  className={`mono-label px-3 py-2 text-ink-3 ${i === 0 ? "text-left" : "text-right"} ${i === 4 ? "w-[34%]" : ""}`}
                >
                  {head}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {coverage.rows.map((row) => (
              <tr key={row.category} className="border-b border-hairline last:border-b-0">
                <th scope="row" className="px-3 py-2 text-[13.5px] font-medium text-ink">
                  {localizeCategoryName(row.category, locale)}
                </th>
                {[row.overture, row.foursquare, row.osm].map((value, i) => (
                  <td key={i} className="px-3 py-2 text-right font-mono text-[13px] text-ink-2">
                    {formatInt(value)}
                  </td>
                ))}
                <td className="px-3 py-2">
                  <span className="flex items-center justify-end gap-2">
                    <span className="h-1.5 flex-1 bg-subtle">
                      <span className="block h-full rounded-r-[2px] bg-ink" style={{ width: `${(row.merged / max) * 100}%` }} />
                    </span>
                    <span className="w-12 text-right font-mono text-[13px] font-medium text-ink">
                      {formatInt(row.merged)}
                    </span>
                  </span>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="mt-2 max-w-[80ch] text-[12.5px] leading-relaxed text-ink-3">
        {bi(
          "Sources overlap, so the merged column is smaller than the sum. Where a category is thinly covered, results in that area drop to low confidence rather than being hidden.",
          "Sumber data saling tumpang tindih, sehingga kolom gabungan lebih kecil dari penjumlahannya. Jika cakupan suatu kategori tipis, hasil di area tersebut ditandai berkeyakinan rendah alih-alih disembunyikan.",
        )}
      </p>
    </div>
  );
}

export function SourcesTable() {
  const { report, failed } = useReport();
  const { locale, bi } = useI18n();
  if (!report) return <LoadState failed={failed} label={bi("the source list", "daftar sumber data")} />;

  const headers = [
    bi("Source", "Sumber"),
    bi("Used for", "Digunakan untuk"),
    bi("Licence", "Lisensi"),
    bi("As of", "Per tanggal"),
  ];

  return (
    <div className="overflow-x-auto border border-hairline bg-surface">
      <table className="w-full min-w-[620px] border-collapse text-left">
        <caption className="sr-only">
          {bi("Data sources, what they provide and their licences", "Sumber data, kegunaan, dan lisensinya")}
        </caption>
        <thead>
          <tr className="border-b border-strong bg-subtle">
            {headers.map((head) => (
              <th key={head} scope="col" className="mono-label px-3 py-2 text-ink-3">
                {head}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {report.sources.map((source) => (
            <tr key={source.name} className="border-b border-hairline align-top last:border-b-0">
              <th scope="row" className="px-3 py-2 text-[13.5px] font-medium">
                <a
                  href={source.url}
                  target="_blank"
                  rel="noreferrer"
                  className="text-ink underline decoration-hairline underline-offset-4 hover:decoration-ink"
                >
                  {source.name}
                </a>
              </th>
              <td className="px-3 py-2 text-[13.5px] leading-snug text-ink-2">
                {localizeSourceProvides(source.provides, locale)}
              </td>
              <td className="px-3 py-2 font-mono text-[12px] text-ink-2">
                {localizeSourceLicense(source.license, locale)}
              </td>
              <td className="px-3 py-2 font-mono text-[12px] text-ink-2">{source.as_of}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
