"use client";

import { useEffect, useId, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import {
  ArrowRight,
  Bookmark,
  ChevronDown,
  FileText,
  GitCompareArrows,
  Network,
  X,
} from "lucide-react";
import {
  BadgeConfidence,
  BadgeFit,
  Button,
  FixtureBadge,
  HumanUnderline,
  MonoLabel,
  SectionHeading,
  cx,
} from "@/components/blueprint/primitives";
import { DualScoreMeters } from "@/components/charts/DualScoreMeters";
import { PeerComparisonChart } from "@/components/charts/PeerComparisonChart";
import { IS_FIXTURE } from "@/lib/api/client";
import { spotStorageKey } from "@/lib/calibration";
import { cityMeta, currentCity } from "@/lib/city";
import { prepareBlueprintUrl } from "@/lib/exportBlueprint";
import { formatDecimal, formatDistance } from "@/lib/format";
import { localizePattern } from "@/lib/i18n";
import {
  BUSY_AREA_FACTOR,
  localizeConfidenceReason,
  localizeFactor,
  localizeFitReason,
  localizeRiskText,
  localizeSourceLicense,
} from "@/lib/i18nData";
import type { RoomLevel } from "@/lib/ranking";
import { spotFigures } from "@/lib/spotFigures";
import { useI18n } from "@/lib/useI18n";
import { type InspectorTab, useWorkspaceStore } from "@/stores/useWorkspaceStore";
import type { RecommendationItem } from "@/types/citylyst";
import { BreakEvenCalc } from "./BreakEvenCalc";
import { FieldCalibrationPanel } from "./FieldCalibrationPanel";
import { OpportunityBreakdown } from "./OpportunityBreakdown";
import { PermitCard } from "./PermitCard";
import { ShareSpotButton } from "./ShareSpotButton";

function hereSentence(existing: number, room: RoomLevel, locale: "en" | "id"): string {
  if (locale === "id") {
    if (existing === 0) return "Belum ada yang tercatat di sini.";
    if (room !== "roomier") return `Sudah ada ${existing} usaha di sini.`;
    return `Baru ada ${existing} usaha di sini.`;
  }
  if (existing === 0) return "None operate here.";
  if (room !== "roomier") return `${existing} already operate${existing === 1 ? "s" : ""} here.`;
  return existing === 1 ? "Only 1 operates here." : `Only ${existing} operate here.`;
}

/**
 * Location inspector split into 4 guided, bite-sized chapters:
 * Overview -> Finance -> Permits -> Field check.
 * Preserves every single deterministic figure, chart, slider, and audit source
 * while keeping each screen calm and easy to follow.
 */
export function InspectorDrawer({ item }: { item: RecommendationItem }) {
  const router = useRouter();
  const selectRecommendation = useWorkspaceStore((s) => s.selectRecommendation);
  const inspectorTab = useWorkspaceStore((s) => s.inspectorTab);
  const setInspectorTab = useWorkspaceStore((s) => s.setInspectorTab);
  const showPeers = useWorkspaceStore((s) => s.showPeers);
  const setLayer = useWorkspaceStore((s) => s.setLayer);
  const flyTo = useWorkspaceStore((s) => s.flyTo);
  const openCompare = useWorkspaceStore((s) => s.openCompare);
  const toggleShortlist = useWorkspaceStore((s) => s.toggleShortlist);
  const shortlist = useWorkspaceStore((s) => s.shortlist);
  const recommendations = useWorkspaceStore((s) => s.result?.recommendations);
  const runBasis = useWorkspaceStore((s) => s.result?.ranking?.basis);

  const city = currentCity();
  const spotKey = spotStorageKey(city, item.id);
  const findings = useWorkspaceStore((s) => s.fieldFindings[spotKey]);
  const overrides = useWorkspaceStore((s) => s.breakEvenOverrides[spotKey]);
  const serverCal = useWorkspaceStore((s) => s.calibrationResults[spotKey]);
  const allocation = useWorkspaceStore((s) => s.capitalAllocations[spotKey]);
  const budgetIdr = useWorkspaceStore((s) => s.budgetIdr);

  const [exporting, setExporting] = useState(false);
  const [sourcesOpen, setSourcesOpen] = useState(false);
  const { locale, t, bi, bizName } = useI18n();

  const isSaved = shortlist.some((e) => e.spotKey === spotKey);
  const figures = useMemo(
    () => spotFigures(item, { overrides, findings, allocation, basis: runBasis, locale }),
    [item, overrides, findings, allocation, runBasis, locale],
  );
  const liveCalibration = figures.calibration && (serverCal ?? figures.calibration);

  const spread = item.scores.peer_spread;
  const rankBasis = figures.basis;
  const compareId = useId();
  const articleRef = useRef<HTMLElement>(null);
  const scrollBodyRef = useRef<HTMLDivElement>(null);

  const pattern = localizePattern(item.competition_pattern, locale);
  const others = (recommendations ?? []).filter((r) => r.id !== item.id);
  const displayName = bizName(item.business_id, item.business_name);
  const noun = displayName.replace(/\s*\(.*\)$/, "").toLowerCase();

  function togglePeers() {
    const next = !showPeers;
    setLayer("showPeers", next);
    flyTo(item.centroid, next ? 11.7 : 14.4, next ? 0 : 15);
  }

  async function handleExportBlueprint() {
    setExporting(true);
    try {
      const url = await prepareBlueprintUrl(item);
      router.push(url);
    } finally {
      setExporting(false);
    }
  }

  // Opening a location moves focus into the drawer for accessibility.
  useEffect(() => {
    articleRef.current?.focus({ preventScroll: true });
  }, [item.id]);

  // Reset scroll to top when changing chapter tabs so the user always lands at the start.
  useEffect(() => {
    scrollBodyRef.current?.scrollTo({ top: 0 });
  }, [inspectorTab, item.id]);

  const tabs: { id: InspectorTab; label: string; dot?: string }[] = [
    { id: "overview", label: t("inspector.tabOverview") },
    { id: "finance", label: t("inspector.tabFinance") },
    { id: "permits", label: t("inspector.tabPermits") },
    {
      id: "verify",
      label: t("inspector.tabVerify"),
      dot: liveCalibration
        ? liveCalibration.verdict === "go"
          ? "bg-fit"
          : liveCalibration.verdict === "reconsider"
            ? "bg-avoid"
            : "bg-warn"
        : undefined,
    },
  ];

  return (
    <article
      ref={articleRef}
      tabIndex={-1}
      aria-label={`${t("inspector.header")}: ${displayName} — ${item.area_name}`}
      className="flex h-full flex-col bg-surface outline-offset-[-2px]"
    >
      {/* ------------------------------------------------------- header */}
      <header className="shrink-0 border-b border-hairline px-4 pb-2.5 pt-3">
        <div className="flex items-center gap-1.5">
          <MonoLabel>{t("inspector.header")}</MonoLabel>
          {IS_FIXTURE && <FixtureBadge locale={locale} />}
          <div className="ml-auto flex items-center gap-1">
            <button
              type="button"
              onClick={() => toggleShortlist(item)}
              aria-pressed={isSaved}
              title={isSaved ? bi("Remove from saved list", "Hapus dari tersimpan") : bi("Save spot", "Simpan lokasi")}
              className={cx(
                "mono-label inline-flex h-7 items-center gap-1 rounded-bp border px-2 transition-colors",
                isSaved
                  ? "border-strong bg-signal text-ink"
                  : "border-hairline bg-surface text-ink-2 hover:border-strong hover:text-ink",
              )}
            >
              <Bookmark aria-hidden size={11} strokeWidth={2} fill={isSaved ? "currentColor" : "none"} />
              {isSaved ? t("inspector.saved") : t("inspector.save")}
            </button>
            <ShareSpotButton item={item} />
            <button
              type="button"
              disabled={exporting}
              onClick={() => void handleExportBlueprint()}
              title={bi("Export printable 30-day plan (PDF)", "Cetak panduan survei & rencana 30 hari (PDF)")}
              className="mono-label inline-flex h-7 items-center gap-1 rounded-bp border border-hairline bg-surface px-2 text-ink-2 transition-colors hover:border-strong hover:text-ink disabled:opacity-50"
            >
              <FileText aria-hidden size={11} strokeWidth={1.75} />
              {t("inspector.pdf")}
            </button>
            <button
              type="button"
              onClick={() => selectRecommendation(null)}
              aria-label={bi("Close details", "Tutup rincian")}
              className="-mr-1.5 flex size-7 items-center justify-center rounded-bp text-ink-2 hover:bg-subtle hover:text-ink"
            >
              <X aria-hidden size={16} strokeWidth={1.5} />
            </button>
          </div>
        </div>

        <div className="mt-2 flex items-start gap-2.5">
          {item.rank > 0 && (
            <span className="mt-0.5 flex size-7 shrink-0 items-center justify-center border border-strong bg-signal font-mono text-[13px] font-semibold text-ink">
              {item.rank}
            </span>
          )}
          <div className="min-w-0">
            <h2 className="text-[19px] font-semibold leading-tight tracking-tight text-ink">{displayName}</h2>
            <p className="text-[13.5px] text-ink-2">
              {item.area_name}
              {item.kecamatan && item.kecamatan !== item.area_name ? `, Kec. ${item.kecamatan}` : ""}, {cityMeta().label}
            </p>
          </div>
        </div>

        <p className="mt-1.5 text-[12px] text-ink-3">
          {bi("Counts shops within about", "Menghitung usaha dalam sekitar")} {formatDistance(item.catchment_radius_m)}{" "}
          {bi("(outlined on the map)", "(garis hitam di peta)")} ·{" "}
          <span className="text-ink-2">{pattern.label}</span>
        </p>
        <p
          className="mt-0.5 text-[11.5px] text-ink-3"
          title={bi(
            "Scores describe one H3 resolution-9 hexagon (about 0.1 km², edges ~175 m); the marker is its centre.",
            "Skor menggambarkan satu heksagon H3 resolusi 9 (sekitar 0,1 km², sisi ±175 m); penanda ada di pusatnya.",
          )}
        >
          {bi("Marker = centre of a ~0.1 km² hexagon", "Penanda = pusat heksagon ±0,1 km²")} ·{" "}
          <span className="font-mono">
            {item.centroid[1].toFixed(4)}, {item.centroid[0].toFixed(4)}
          </span>
        </p>

        {/* 4 guided chapter tabs */}
        <div
          role="tablist"
          aria-label={bi("Location detail sections", "Bagian rincian lokasi")}
          className="mt-2.5 grid grid-cols-4 gap-1 rounded-bp border border-hairline bg-canvas p-0.5"
        >
          {tabs.map((tab) => {
            const active = inspectorTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => setInspectorTab(tab.id)}
                className={cx(
                  "flex h-8 items-center justify-center gap-1 rounded-[2px] px-1 text-[12px] font-medium transition-colors",
                  active ? "bg-ink text-surface" : "text-ink-2 hover:text-ink",
                )}
              >
                <span className="truncate">{tab.label}</span>
                {tab.dot && <span aria-hidden className={cx("size-1.5 shrink-0 rounded-full", tab.dot)} />}
              </button>
            );
          })}
        </div>
      </header>

      {/* ------------------------------------------------------- tab body */}
      <div ref={scrollBodyRef} className="scroll-thin min-h-0 flex-1 space-y-5 overflow-y-auto px-4 py-4">
        {inspectorTab === "overview" && (
          <>
            {/* Dual scores + fit & confidence */}
            <section aria-label={bi("Scores", "Skor utama")}>
              <DualScoreMeters figures={figures} density={item.scores.density} businessLabel={noun} locale={locale} />
              <div className="mt-3 space-y-2 border border-hairline bg-canvas/60 p-2.5">
                <div>
                  <BadgeFit level={item.user_fit.level} basis={item.user_fit.basis} locale={locale} />
                  <ul className="mt-1 space-y-0.5">
                    {item.user_fit.reasons.map((reason) => (
                      <li key={reason} className="text-[12.5px] leading-snug text-ink-2">
                        {localizeFitReason(reason, locale)}
                      </li>
                    ))}
                  </ul>
                </div>
                <div className="border-t border-hairline pt-2">
                  <BadgeConfidence level={item.confidence.level} locale={locale} />
                  <p className="mt-1 text-[12px] leading-snug text-ink-2">
                    {localizeConfidenceReason(item.confidence.reason, locale)}
                  </p>
                </div>
              </div>
            </section>

            <OpportunityBreakdown item={item} figures={figures} businessLabel={noun} />

            {/* Why here: similar neighborhoods */}
            <section aria-label={bi("Why this area?", "Kenapa area ini?")}>
              <SectionHeading title={bi("Compared with similar areas", "Dibanding area yang mirip")} />
              <p className="mt-2 text-[13px] leading-relaxed text-ink">
                {bi("This neighborhood resembles ", "Area ini mirip dengan ")}
                <span className="font-mono font-medium">{item.comparable_areas.peer_count}</span>{" "}
                {bi("other areas that average ", "lingkungan lain yang rata-rata punya ")}
                <span className="font-mono font-medium">{formatDecimal(item.comparable_areas.peer_avg_existing)}</span>{" "}
                {bi(`${noun} shops. `, `usaha ${noun}. `)}
                {hereSentence(figures.existing, figures.room, locale)}
              </p>
              <div className="mt-2 border border-hairline bg-surface px-2 pb-1.5 pt-2">
                <PeerComparisonChart
                  comparable={item.comparable_areas}
                  existing={figures.existing}
                  businessLabel={noun}
                  spread={spread}
                  locale={locale}
                />
              </div>
              {spread && rankBasis !== "mean" && (
                <p className="mt-1.5 text-[11.5px] text-ink-2">
                  {rankBasis === "conservative"
                    ? bi("Because you prefer low risk, the comparison uses the quieter quarter of these areas:", "Karena kamu pilih risiko rendah, pembandingnya seperempat area yang paling sepi:")
                    : bi("With balanced risk, the comparison uses the middle one of these areas:", "Dengan risiko seimbang, pembandingnya area yang di tengah:")}{" "}
                  <span className="font-mono text-ink">
                    {formatDecimal(rankBasis === "conservative" ? spread.q25 : spread.median)}
                  </span>
                </p>
              )}

              <Button
                size="sm"
                variant="secondary"
                aria-pressed={showPeers}
                onClick={togglePeers}
                className={cx("mt-2.5 w-full justify-center", showPeers && "border-blueprint text-blueprint")}
              >
                <Network aria-hidden size={13} strokeWidth={1.5} />
                {showPeers
                  ? t("inspector.hidePeers")
                  : t("inspector.showPeers", { n: item.comparable_areas.peer_count })}
              </Button>

              {item.comparable_areas.top_factors.length > 0 && (
                <div className="mt-3">
                  <p className="mono-label text-ink-3">
                    {bi("What drives demand here", "Faktor pendorong permintaan di sini")}
                  </p>
                  <ul className="mt-1.5 space-y-1.5">
                    {item.comparable_areas.top_factors.map((factor) => {
                      const localized = localizeFactor(factor.factor, factor.value_label, locale);
                      return (
                        <li key={factor.factor}>
                          <div className="flex items-baseline justify-between gap-2">
                            <span className="min-w-0 truncate text-[12.5px] text-ink-2">{localized.factor}</span>
                            <span className="min-w-0 shrink truncate text-right font-mono text-[11.5px] text-ink">
                              {localized.valueLabel}
                            </span>
                          </div>
                          {factor.factor === BUSY_AREA_FACTOR && (
                            <p className="mt-0.5 text-[11px] leading-snug text-ink-3">
                              {bi(
                                "These places mark a busy central area; they are not this business's customers.",
                                "Tempat-tempat ini menandai kawasan pusat yang ramai, bukan pelanggan usaha ini.",
                              )}
                            </p>
                          )}
                          <div className="mt-0.5 flex items-center gap-2">
                            <span className="h-1 flex-1 bg-subtle">
                              <span className="block h-full bg-ink" style={{ width: `${factor.weight_pct}%` }} />
                            </span>
                            <span className="w-8 shrink-0 text-right font-mono text-[10.5px] text-ink-3">
                              {factor.weight_pct}%
                            </span>
                          </div>
                        </li>
                      );
                    })}
                  </ul>
                </div>
              )}
            </section>

            {/* Risks & reality check */}
            <section aria-label={bi("Things to watch out for", "Hal yang perlu diperhatikan")}>
              <SectionHeading title={bi("Things to watch out for", "Hal yang perlu diperhatikan")} />
              <div className="mt-2 border-l-2 border-signal bg-signal-soft/60 py-2.5 pl-3 pr-2.5">
                <p className="text-[13.5px] font-semibold text-ink">
                  {bi("Before you ", "Sebelum ")}
                  <HumanUnderline>{bi("sign a lease", "tanda tangan sewa")}</HumanUnderline>
                </p>
                <ul className="mt-2 space-y-1.5">
                  {item.risks.map((risk) => (
                    <li key={risk} className="flex gap-2 text-[12.5px] leading-snug text-ink-2">
                      <span aria-hidden className="mt-[7px] size-1 shrink-0 rounded-full bg-ink" />
                      {localizeRiskText(risk, locale)}
                    </li>
                  ))}
                </ul>
                <p className="mt-2.5 border-t border-signal/30 pt-2 text-[11.5px] leading-snug text-ink-2">
                  {bi(
                    "Citylyst is a research aid — not financial, investment, or legal advice.",
                    "Citylyst adalah alat bantu riset lokasi — bukan nasihat keuangan atau hukum.",
                  )}
                </p>
              </div>
            </section>

            <Button
              size="md"
              variant="primary"
              className="w-full justify-between"
              onClick={() => setInspectorTab("finance")}
            >
              <span>{bi("Next: Check daily customers & budget", "Lanjut: Cek target pelanggan & modal")}</span>
              <ArrowRight aria-hidden size={15} strokeWidth={1.75} />
            </Button>
          </>
        )}

        {inspectorTab === "finance" && (
          <>
            <BreakEvenCalc
              key={item.id}
              defaults={item.break_even_defaults}
              catchmentRadiusM={item.catchment_radius_m}
              spotKey={spotKey}
              businessId={item.business_id}
              budgetIdr={budgetIdr}
            />

            <Button
              size="md"
              variant="secondary"
              className="w-full justify-between"
              onClick={() => setInspectorTab("permits")}
            >
              <span>{bi("Next: Check permits & zoning", "Lanjut: Cek perizinan & zonasi")}</span>
              <ArrowRight aria-hidden size={15} strokeWidth={1.75} />
            </Button>
          </>
        )}

        {inspectorTab === "permits" && (
          <>
            <PermitCard permit={item.permit} />

            {/* Compare with another spot */}
            <div className="border-t border-hairline pt-4">
              <label htmlFor={compareId} className="flex items-center gap-1.5 text-[12.5px] font-semibold text-ink">
                <GitCompareArrows aria-hidden size={13} strokeWidth={1.75} className="text-blueprint" />
                {bi("Compare with another result", "Bandingkan dengan lokasi lain")}
              </label>
              <select
                id={compareId}
                value=""
                disabled={others.length === 0}
                onChange={(event) => {
                  const other = others.find((r) => r.id === event.target.value);
                  if (other) openCompare(item, other);
                }}
                className="mt-1.5 block h-9 w-full rounded-bp border border-hairline bg-surface px-2.5 text-[13px] text-ink focus:border-strong disabled:opacity-50"
              >
                <option value="" disabled>
                  {others.length === 0
                    ? bi("No other results to compare", "Belum ada hasil lain untuk dibandingkan")
                    : bi("Choose a location…", "Pilih lokasi pembanding…")}
                </option>
                {others.map((other) => (
                  <option key={other.id} value={other.id}>
                    #{other.rank} {bizName(other.business_id, other.business_name)} · {other.area_name}
                  </option>
                ))}
              </select>
            </div>

            {/* Collapsible Data Sources & Technical ID */}
            <div className="border border-hairline bg-canvas">
              <button
                type="button"
                onClick={() => setSourcesOpen((v) => !v)}
                aria-expanded={sourcesOpen}
                className="flex w-full items-center justify-between gap-2 px-3 py-2 text-left"
              >
                <span className="text-[12.5px] font-medium text-ink">
                  {bi("Data sources & technical info", "Sumber data & informasi teknis")}
                </span>
                <ChevronDown
                  aria-hidden
                  size={14}
                  className={cx("shrink-0 text-ink-3 transition-transform duration-150", sourcesOpen && "rotate-180")}
                />
              </button>
              {sourcesOpen && (
                <div className="border-t border-hairline px-3 py-2.5">
                  <ul className="divide-y divide-hairline border-b border-hairline">
                    {item.citations.map((citation) => (
                      <li key={citation.source} className="flex items-baseline gap-2 py-1.5">
                        <span className="min-w-0 flex-1 truncate text-[12px] text-ink">
                          {citation.url ? (
                            <a
                              href={citation.url}
                              target="_blank"
                              rel="noreferrer"
                              className="underline decoration-hairline underline-offset-4 hover:decoration-ink"
                            >
                              {citation.source}
                            </a>
                          ) : (
                            citation.source
                          )}
                        </span>
                        <span className="shrink-0 font-mono text-[10px] text-ink-3">
                          {localizeSourceLicense(citation.license, locale)}
                        </span>
                        <span className="w-14 shrink-0 text-right font-mono text-[10px] text-ink-2">
                          {citation.as_of}
                        </span>
                      </li>
                    ))}
                  </ul>
                  <p className="mt-2 font-mono text-[10.5px] text-ink-3">
                    {bi("Map cell ID (H3, the hexagon grid of the map):", "ID sel peta (H3, kisi segi enam di peta):")} {item.h3_index}
                  </p>
                  {IS_FIXTURE && (
                    <p className="mt-1.5 text-[11.5px] leading-snug text-warn-text">
                      {bi(
                        "Sample mode: these are the open sources used in live mode; the numbers here are illustrative.",
                        "Mode contoh: ini sumber terbuka yang dipakai di mode live; angka di sini hanya ilustrasi.",
                      )}
                    </p>
                  )}
                </div>
              )}
            </div>

            <Button
              size="md"
              variant="primary"
              className="w-full justify-between"
              onClick={() => setInspectorTab("verify")}
            >
              <span>{bi("Next: Verify this spot on the ground", "Lanjut: Cek langsung di lapangan")}</span>
              <ArrowRight aria-hidden size={15} strokeWidth={1.75} />
            </Button>
          </>
        )}

        {inspectorTab === "verify" && (
          <FieldCalibrationPanel item={item} onExportBlueprint={() => void handleExportBlueprint()} />
        )}
      </div>
    </article>
  );
}
