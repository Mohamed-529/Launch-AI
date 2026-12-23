"use client";

import Link from "next/link";
import { Fragment, useEffect, useState, type ReactNode } from "react";
import { useSearchParams } from "next/navigation";
import { ArrowLeft, CheckSquare, Eye, Printer, ShieldCheck, Sparkles, Square } from "lucide-react";
import { AdvisorText } from "@/components/agent/AdvisorText";
import { Button, FixtureBadge, MonoLabel, SourceTag, cx } from "@/components/blueprint/primitives";
import { BrandMark } from "@/components/layout/TopNav";
import {
  documentFileName,
  paybackLabel,
  resolveSections,
  sectionNumbers,
} from "@/lib/businessDoc";
import { buildLaunchRoadmap, loadBlueprintSnapshot, saveBlueprintSnapshot, spotStorageKey } from "@/lib/calibration";
import { formatDecimal, formatDistance, formatInr, formatInt, formatPct, formatTypical } from "@/lib/format";
import { loadSavedLocale, staffRoleLabel } from "@/lib/i18n";
import {
  localizeChecklistItem,
  localizeFactor,
  localizeSourceLicense,
} from "@/lib/i18nData";
import { roomLabel } from "@/lib/ranking";
import { spotFigures } from "@/lib/spotFigures";
import { useI18n } from "@/lib/useI18n";
import { useWorkspaceStore } from "@/stores/useWorkspaceStore";
import { DocumentRevisionPanel } from "./DocumentRevisionPanel";
import { ShareSpotButton } from "./ShareSpotButton";
import type { BlueprintSnapshot, DocumentSectionId, Locale, PermitRiskLevel, PlanScenarioId } from "@/types/launchgrid";

const RISK_COPY: Record<Locale, Record<PermitRiskLevel, string>> = {
  en: {
    low: "Low tier · Udyam Registration + Shops & Establishment",
    medium_low: "Medium-low · Udyam Registration + municipal Trade Licence / FSSAI Basic",
    medium_high: "Medium-high · Udyam Registration + State FSSAI / SPCB clearance",
    high: "High tier · Udyam Registration + mandatory statutory licence",
  },
};

const SCENARIO_COPY: Record<PlanScenarioId, { en: string }> = {
  conservative: { en: "Below target (75%)" },
  base: { en: "On target" },
  optimistic: { en: "Above target (130%)" },
};

function renderBold(text: string) {
  return text.split(/(\*\*[^*]+\*\*)/g).map((part, i) =>
    part.startsWith("**") && part.endsWith("**") && part.length > 4 ? (
      <strong key={i} className="font-semibold text-ink">
        {part.slice(2, -2)}
      </strong>
    ) : (
      <Fragment key={i}>{part}</Fragment>
    ),
  );
}

/** Strategy text: "- " lines become a list, other lines paragraphs, **bold** kept. */
function StrategyText({ text }: { text: string }) {
  const lines = text
    .split("\n")
    .map((l) => l.trim())
    .filter(Boolean);
  const bullets = lines.filter((l) => /^[-*•]\s+/.test(l));
  const paragraphs = lines.filter((l) => !/^[-*•]\s+/.test(l));
  return (
    <div className="mt-2 space-y-1.5 text-[12.5px] leading-relaxed text-ink">
      {paragraphs.map((p, i) => (
        <p key={`p${i}`}>{renderBold(p)}</p>
      ))}
      {bullets.length > 0 && (
        <ul className="space-y-1">
          {bullets.map((b, i) => (
            <li key={`b${i}`} className="flex gap-2">
              <span aria-hidden className="font-mono text-ink">▸</span>
              <span>{renderBold(b.replace(/^[-*•]\s+/, ""))}</span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

export function BlueprintDocument() {
  const searchParams = useSearchParams();
  const id = searchParams.get("id");
  const { locale, t, bizName } = useI18n();
  const [snapshot, setSnapshot] = useState<BlueprintSnapshot | null>(null);
  const [loaded, setLoaded] = useState(false);
  const [undoStack, setUndoStack] = useState<BlueprintSnapshot[]>([]);

  useEffect(() => {
    const saved = loadSavedLocale();
    if (saved !== useWorkspaceStore.getState().locale) {
      useWorkspaceStore.setState({ locale: saved });
      if (typeof document !== "undefined") document.documentElement.lang = saved;
    }
    setSnapshot(loadBlueprintSnapshot(id));
    setLoaded(true);
  }, [id]);

  const docSections = resolveSections(snapshot?.sections);
  const fileName = snapshot
    ? documentFileName({
        isPlan: Boolean(snapshot.plan && docSections.plan),
        businessName: snapshot.item.business_name,
        cityLabel: snapshot.cityLabel,
        locale,
      })
    : null;

  // Browsers name the saved PDF after the page title: Business-Plan-Laundry-Hyderabad.pdf. The route's
  // metadata is streamed in after hydration and puts its own title back, so the title is watched and set
  // again whenever <head> changes, and once more just before printing.
  useEffect(() => {
    if (!fileName) return;
    const apply = () => {
      if (document.title !== fileName) document.title = fileName;
    };
    apply();
    const observer = new MutationObserver(apply);
    observer.observe(document.head, { subtree: true, childList: true, characterData: true });
    window.addEventListener("beforeprint", apply);
    return () => {
      observer.disconnect();
      window.removeEventListener("beforeprint", apply);
      // Back on the map the tab must not keep the name of the PDF.
      document.title = "LaunchGrid";
    };
  }, [fileName]);

  function exportPdf() {
    if (fileName) document.title = fileName;
    window.print();
  }

  function commit(next: BlueprintSnapshot) {
    if (snapshot) setUndoStack((stack) => [...stack.slice(-19), snapshot]);
    setSnapshot(next);
    saveBlueprintSnapshot(next);
    syncToWorkspace(next);
  }

  /** The card, the saved list and the chat follow the document: one spot, one set of costs. */
  function syncToWorkspace(next: BlueprintSnapshot) {
    if (!next.planOverrides) return;
    useWorkspaceStore.getState().syncPlanOverrides(spotStorageKey(next.city, next.item.id), next.planOverrides);
  }

  function undo() {
    const prev = undoStack[undoStack.length - 1];
    if (!prev) return;
    setUndoStack(undoStack.slice(0, -1));
    setSnapshot(prev);
    saveBlueprintSnapshot(prev);
    syncToWorkspace(prev);
  }

  if (!loaded) {
    return (
      <div className="bp-grid flex min-h-dvh items-center justify-center bg-canvas p-6">
        <p className="mono-label bp-pulse text-ink-3">
          {"Preparing the business plan…"}
        </p>
      </div>
    );
  }

  if (!snapshot) {
    return (
      <div className="bp-grid flex min-h-dvh flex-col items-center justify-center bg-canvas p-6 text-center">
        <div className="max-w-md border border-strong bg-surface p-6">
          <div className="mb-3 flex items-center justify-between gap-2">
            <MonoLabel tone="signal">{"No document found"}</MonoLabel>
          </div>
          <h1 className="mt-2 text-[20px] font-semibold text-ink">
            {"Open a spot first to build its business plan"}
          </h1>
          <p className="mt-2 text-[13px] leading-relaxed text-ink-2">
            {<>
                Select any recommendation in the workspace or your Shortlist, or ask the AI for a business plan, then
                click <strong>Export</strong>.
              </>}
          </p>
          <div className="mt-4">
            <Link
              href="/explore"
              className="inline-flex h-9 items-center gap-1.5 rounded-bp border border-strong bg-signal px-3.5 text-[13px] font-medium text-ink hover:bg-signal-dark hover:text-surface"
            >
              <ArrowLeft aria-hidden size={14} />
              {"Return to workspace"}
            </Link>
          </div>
        </div>
      </div>
    );
  }

  const { item, fieldContext, fieldFindings, breakEvenOverrides, capitalAllocation, discussionTakeaways, plan } =
    snapshot;
  // Sliders, survey and AI revisions in one set of inputs, through the same function as the card on the map.
  const costs = { ...breakEvenOverrides, ...snapshot.planOverrides };
  const findings =
    fieldFindings && fieldFindings.actual_monthly_rent_inr !== null && typeof costs.monthly_rent_inr === "number"
      ? { ...fieldFindings, actual_monthly_rent_inr: costs.monthly_rent_inr }
      : fieldFindings;
  const figures = spotFigures(item, {
    overrides: costs,
    findings,
    allocation: capitalAllocation,
    basis: snapshot.rankingBasis,
    locale,
  });
  const { inputs: effectiveBe, stress, perDay, sharePct } = figures;
  const revisedSinceSummary = snapshot.revisions?.some((r) => r.changes.length > 0) ?? false;
  const calibration =
    figures.calibration && snapshot.calibration?.synthesis.origin === "llm" && !revisedSinceSummary
      ? { ...figures.calibration, synthesis: snapshot.calibration.synthesis }
      : figures.calibration;
  const hasResidents = effectiveBe.catchment_population > 0;
  const roadmap = buildLaunchRoadmap(item, perDay, calibration, locale, figures.inputs.monthly_rent_inr === 0);
  const generatedDate = new Date(snapshot.createdAt).toLocaleDateString("en-GB", {
    day: "2-digit",
    month: "short",
    year: "numeric",
  });
  const displayName = bizName(item.business_id, item.business_name);
  const checkedSet = new Set(fieldFindings?.checked_items ?? []);
  const closedSet = new Set(fieldFindings?.closed_competitor_ids ?? []);
  const opportunityScore = figures.index;
  const zone = plan?.zone ?? item.zone ?? null;

  const hasContent: Partial<Record<DocumentSectionId, boolean>> = {
    plan: Boolean(plan),
    strategy: Boolean(snapshot.strategy?.text),
    advisor: discussionTakeaways.length > 0,
  };
  const numbers = sectionNumbers(docSections, hasContent);
  const show = (sid: DocumentSectionId) => numbers[sid] !== undefined;
  const planShown = show("plan") && Boolean(plan);
  const heading = (sid: DocumentSectionId, text: ReactNode) => (
    <h2 className="mono-label border-b border-hairline pb-1 text-ink">
      {numbers[sid]}. {text}
    </h2>
  );

  const allocStatusLabel =
    stress.allocation.status === "healthy"
      ? "healthy"
      : stress.allocation.status === "tight"
        ? "tight"
        : "underfunded";

  const capitalRows = [
    { label: t("be.leaseDeposit"), inr: stress.allocation.leaseDepositInr },
    { label: t("be.equipment"), inr: stress.allocation.equipmentFitoutInr },
    { label: t("be.initialStock"), inr: stress.allocation.initialStockInr },
    { label: t("be.cashBuffer"), inr: stress.allocation.workingCapitalInr },
  ];
  const signedInr = (v: number) => (v < 0 ? `−${formatInr(Math.abs(v))}` : formatInr(v));

  const market = plan?.market;
  const { existing, expected, room } = figures;
  const peerCount = market?.peer_count ?? item.comparable_areas.peer_count;
  const competitorRows =
    fieldContext && fieldContext.nearest_competitors.length > 0
      ? fieldContext.nearest_competitors.slice(0, 6).map((c) => ({
          key: c.poi_id,
          name: c.name,
          distance: c.distance_m,
          sources: c.sources,
          closed: closedSet.has(c.poi_id),
        }))
      : (market?.nearest_competitors ?? []).map((c, i) => ({
          key: `${c.name}-${i}`,
          name: c.name,
          distance: c.distance_m,
          sources: "",
          closed: false,
        }));
  // Said as a comparison, never as "room for N more": the count in similar areas is not a capacity.
  const implication =
    room === "roomier"
      ? `Similar areas have about ${formatTypical(expected)} such businesses and this one has ${formatInt(existing)}, so rivalry is lighter here. That does not say how many more would survive: lead with a service the nearest rivals do not offer.`
      : room === "crowded"
        ? `This catchment already holds more such businesses than similar areas (${formatInt(existing)} against about ${formatTypical(expected)}). Enter only with a clear difference in price, hours or service.`
        : "Supply matches what similar areas carry: the difference will come from service quality and visibility.";

  return (
    <div className="min-h-dvh overflow-x-clip bg-canvas pb-12 text-ink print:bg-white print:pb-0">
      {/* Screen-only action bar */}
      <div className="sticky top-0 z-30 border-b border-hairline bg-surface px-4 py-2.5 print:hidden">
        <div className="mx-auto flex max-w-[1180px] flex-wrap items-center gap-2">
          <Link
            href="/explore"
            className="inline-flex h-8 items-center gap-1.5 rounded-bp border border-hairline bg-surface px-2.5 text-[12.5px] font-medium text-ink-2 hover:border-strong hover:text-ink"
          >
            <ArrowLeft aria-hidden size={13} />
            {t("bp.back")}
          </Link>
          <p className="hidden text-[12px] text-ink-3 sm:block">
            {"A4 layout · Choose “Save as PDF” in the print dialog"}
          </p>
          <div className="ml-auto flex flex-wrap items-center justify-end gap-2">
            <ShareSpotButton item={item} cityId={snapshot.city} budget={snapshot.budgetInr} basis={snapshot.rankingBasis} />
            <Button size="sm" variant="primary" onClick={exportPdf}>
              <Printer aria-hidden size={13} strokeWidth={1.75} />
              {"Export PDF"}
            </Button>
          </div>
        </div>
      </div>

      {/* Screen-only preview banner */}
      <div className="mx-auto mt-4 max-w-[1180px] px-4 print:hidden">
        <div className="flex items-start gap-2 border border-blueprint/30 bg-surface px-3 py-2 text-[12px] leading-relaxed text-ink-2">
          <Eye aria-hidden size={14} className="mt-0.5 shrink-0 text-blueprint" />
          <p>
            <strong className="text-ink">{"Document preview."}</strong>{" "}
            {"Review every section, ask the AI to revise figures, sections or the strategy, then export. The PDF is saved as"}{" "}
            <span className="font-mono text-ink">{fileName}.pdf</span>
          </p>
        </div>
      </div>

      <div className="mx-auto mt-4 flex max-w-[1180px] flex-col gap-5 px-4 xl:flex-row xl:items-start print:mt-0 print:block print:max-w-none print:px-0">
        <div className="mx-auto w-full max-w-[820px] xl:sticky xl:top-[64px] xl:order-2 xl:mx-0 xl:w-[340px] xl:shrink-0 print:hidden">
          <DocumentRevisionPanel
            snapshot={snapshot}
            sections={docSections}
            hasContent={hasContent}
            onChange={commit}
            onUndo={undo}
            canUndo={undoStack.length > 0}
            fileName={fileName ?? "Business-Plan"}
          />
        </div>

        <main className="mx-auto w-full min-w-0 max-w-[820px] space-y-6 xl:order-1 xl:mx-0 xl:flex-1 print:max-w-none print:space-y-0">
          {/* ============================================================ PART 1: plan & figures */}
          <article className="bp-page-break border border-strong bg-surface p-4 shadow-float sm:p-6 print:border-0 print:p-0 print:shadow-none">
            {/* Masthead */}
            <header className="flex flex-wrap items-start justify-between gap-3 border-b-2 border-strong pb-3">
              <div className="flex items-center gap-2.5">
                <BrandMark size={24} />
                <div>
                  <p className="text-[14px] font-bold tracking-[0.06em] text-ink">LAUNCHGRID</p>
                  <p className="mono-label text-ink-3">
                    {planShown
                      ? "Business Plan & 30-Day Launch Blueprint"
                      : "Business Location Analysis & Launch Blueprint"}
                  </p>
                </div>
              </div>
              <div className="text-right font-mono text-[10.5px] text-ink-2">
                <div className="flex items-center justify-end gap-2">
                  {snapshot.isFixture && <FixtureBadge locale={locale} />}
                  <span>
                    {"Generated"} {generatedDate}
                  </span>
                </div>
                <p className="mt-0.5 text-ink-3">
                  {snapshot.cityLabel} · H3 {item.h3_index}
                </p>
                <p className="text-ink-3">
                  {"Coords:"} {item.centroid[1].toFixed(5)}, {item.centroid[0].toFixed(5)}
                </p>
              </div>
            </header>

            {/* Spot Title + Decision Status */}
            <section className="mt-4 flex flex-wrap items-start justify-between gap-4">
              <div>
                <MonoLabel tone="signal">{"Candidate business & neighborhood"}</MonoLabel>
                <h1 className="mt-0.5 text-[24px] font-bold leading-tight tracking-tight text-ink">
                  {displayName} — {item.area_name}
                </h1>
                <p className="mt-1 text-[13px] text-ink-2">
                  {zone ? `Kec. ${zone} · ` : ""}
                  {"Catchment radius"} {formatDistance(item.catchment_radius_m)} ·{" "}
                  {"Pattern:"}{" "}
                  {item.competition_pattern === "clustered"
                    ? "Thrives in busy hubs"
                    : "Less rivalry is better"}{" "}
                  · NIC 2008 <span className="font-mono font-medium text-ink">{item.permit.nic_code}</span>
                </p>
              </div>
              <div
                className={cx(
                  "border px-3 py-2 text-right",
                  calibration
                    ? calibration.verdict === "go"
                      ? "border-fit bg-fit/10"
                      : calibration.verdict === "reconsider"
                        ? "border-avoid bg-avoid/10"
                        : "border-warn bg-warn/10"
                    : "border-strong bg-canvas",
                )}
              >
                <p className="mono-label text-[9.5px] text-ink-3">{"Decision status"}</p>
                <p className="mt-0.5 font-mono text-[14px] font-bold uppercase text-ink">
                  {calibration
                    ? calibration.verdict === "reconsider"
                      ? "RECONSIDER"
                      : calibration.verdict === "go"
                        ? "GO · VERIFIED"
                        : "CAUTION"
                    : "PRE-SURVEY LEAD"}
                </p>
              </div>
            </section>

            {calibration && (
              <section className="bp-avoid-break mt-3 border-l-2 border-strong bg-canvas px-3 py-2.5">
                <div className="flex items-center justify-between gap-2">
                  <MonoLabel tone="ink">{"Field calibration summary"}</MonoLabel>
                  <span className="mono-label inline-flex items-center gap-1 text-fit">
                    <ShieldCheck aria-hidden size={11} />
                    {calibration.synthesis.origin === "llm"
                      ? "Numbers verified"
                      : "Direct from math"}
                  </span>
                </div>
                <p className="mt-1 text-[12.5px] leading-relaxed text-ink">{calibration.synthesis.text}</p>
              </section>
            )}

            {/* Spatial opportunity */}
            {show("opportunity") && (
              <section className="bp-avoid-break mt-5">
                {heading("opportunity", "Spatial opportunity & calibration math")}
                <div className="mt-2 grid grid-cols-2 gap-3 sm:grid-cols-4">
                  <div className="border border-hairline bg-canvas p-2.5">
                    <p className="mono-label text-[9.5px] text-ink-3">{"Demand score"}</p>
                    <p className="mt-1 font-mono text-[20px] font-bold text-ink">{figures.demand}/100</p>
                    <p className="font-mono text-[10px] text-ink-3">
                      {`beats ${figures.demand}% of the city's areas`}
                    </p>
                  </div>
                  <div className="border border-hairline bg-canvas p-2.5">
                    <p className="mono-label text-[9.5px] text-ink-3">{"Peer benchmark"}</p>
                    <p className="mt-1 font-mono text-[20px] font-bold text-ink">
                      {formatTypical(item.scores.expected_count)}
                    </p>
                    <p className="font-mono text-[10px] text-ink-3">
                      {`avg of ${item.comparable_areas.peer_count} similar areas`}
                    </p>
                  </div>
                  <div className="border border-hairline bg-canvas p-2.5">
                    <p className="mono-label text-[9.5px] text-ink-3">{"Existing rivals"}</p>
                    <p className="mt-1 font-mono text-[20px] font-bold text-ink">
                      {formatInt(existing)}
                    </p>
                    <p className="font-mono text-[10px] text-ink-3">
                      {calibration
                        ? `mapped ${calibration.raw_existing} (+${calibration.extra_unmapped_competitors} / −${calibration.closed_mapped_count})`
                        : "mapped in open data"}
                    </p>
                  </div>
                  <div className="border border-strong bg-signal-soft p-2.5">
                    <p className="mono-label text-[9.5px] text-ink-3">
                      {"Rivals vs similar areas"}
                    </p>
                    <p className="mt-1 text-[15px] font-bold leading-tight text-ink">{roomLabel(room, locale, true)}</p>
                    <p className="font-mono text-[10px] text-ink-3">
                      {calibration ? "after your survey" : "from open data"}
                    </p>
                  </div>
                </div>

                {opportunityScore !== null && (
                  <p className="mt-2 text-[11.5px] leading-snug text-ink-2">
                    <span className="font-mono font-semibold text-ink">
                      {"Opportunity index"} {opportunityScore}/100
                    </span>{" "}
                    —{" "}
                    {"one ranking that weighs market room, demand, payback, capital fit, purchasing power, ease of entry and data confidence."}
                  </p>
                )}

                {item.comparable_areas.top_factors.length > 0 && (
                  <div className="mt-2.5 flex flex-wrap gap-2 text-[11.5px] text-ink-2">
                    <span className="mono-label text-ink-3">{"Top demand drivers:"}</span>
                    {item.comparable_areas.top_factors.slice(0, 4).map((f) => {
                      const lf = localizeFactor(f.factor, f.value_label, locale);
                      return (
                        <span
                          key={f.factor}
                          className="rounded-[2px] border border-hairline bg-canvas px-1.5 py-0.5 font-mono text-[11px] text-ink"
                        >
                          {lf.factor}: {lf.valueLabel} ({f.weight_pct}%)
                        </span>
                      );
                    })}
                  </div>
                )}
              </section>
            )}

            {/* Business plan: capital, monthly costs, unit economics, scenarios */}
            {planShown && plan && (
              <section className="mt-5">
                {heading("plan", "Business plan: capital, monthly costs & scenarios")}
                <p className="mt-2 text-[12.5px] leading-relaxed text-ink">
                  {<>
                      {displayName} at {item.area_name}
                      {zone ? `, Kec. ${zone}` : ""}, {snapshot.cityLabel}. Start-up capital{" "}
                      <strong>{formatInr(effectiveBe.initial_capital_inr)}</strong> against a budget of{" "}
                      {formatInr(plan.capital.budget_inr)}
                      {plan.capital.budget_left_inr >= 0
                        ? plan.capital.budget_left_inr > 0
                          ? `; ${formatInr(plan.capital.budget_left_inr)} of it is outside this plan.`
                          : "."
                        : ` (${formatInr(-plan.capital.budget_left_inr)} short).`}{" "}
                      This type usually needs {formatInr(plan.capital.type_range_inr[0] ?? 0)}–
                      {formatInr(plan.capital.type_range_inr[1] ?? 0)}.
                    </>}
                </p>

                <div className="bp-avoid-break mt-3 grid gap-3 sm:grid-cols-3">
                  <div className="border border-hairline bg-canvas p-2.5">
                    <p className="mono-label text-[9.5px] text-ink-3">{"Start-up capital"}</p>
                    <ul className="mt-1.5 space-y-1 font-mono text-[11px]">
                      {capitalRows.map((r) => (
                        <li key={r.label} className="flex justify-between gap-2">
                          <span className="font-sans text-ink-2">{r.label}</span>
                          <span>{signedInr(r.inr)}</span>
                        </li>
                      ))}
                      <li className="flex justify-between gap-2 border-t border-hairline pt-1 font-semibold">
                        <span className="font-sans text-ink">Total</span>
                        <span>{formatInr(effectiveBe.initial_capital_inr)}</span>
                      </li>
                    </ul>
                  </div>
                  <div className="border border-hairline bg-canvas p-2.5">
                    <p className="mono-label text-[9.5px] text-ink-3">{"Monthly operating costs"}</p>
                    <ul className="mt-1.5 space-y-1 font-mono text-[11px]">
                      <li className="flex justify-between gap-2">
                        <span className="font-sans text-ink-2">{"Rent"}</span>
                        <span>{formatInr(effectiveBe.monthly_rent_inr)}</span>
                      </li>
                      <li className="flex justify-between gap-2">
                        <span className="font-sans text-ink-2">
                          {"Staff wages"}
                          {effectiveBe.staff_count && effectiveBe.staff_monthly_inr
                            ? ` (${effectiveBe.staff_count} ${staffRoleLabel(effectiveBe.staff_role, locale)})`
                            : ""}
                        </span>
                        <span>{formatInr(effectiveBe.staff_monthly_inr ?? 0)}</span>
                      </li>
                      <li className="flex justify-between gap-2">
                        <span className="font-sans text-ink-2">{"Utilities & supplies"}</span>
                        <span>{formatInr(effectiveBe.other_monthly_costs_inr)}</span>
                      </li>
                      <li className="flex justify-between gap-2">
                        <span className="font-sans text-ink-2">{"Owner take-home"}</span>
                        <span>{effectiveBe.owner_income_inr ? formatInr(effectiveBe.owner_income_inr) : "not included"}</span>
                      </li>
                      <li className="flex justify-between gap-2 border-t border-hairline pt-1 font-semibold">
                        <span className="font-sans text-ink">Total</span>
                        <span>{formatInr(figures.monthlyCostsInr)}</span>
                      </li>
                    </ul>
                  </div>
                  <div className="border border-hairline bg-canvas p-2.5">
                    <p className="mono-label text-[9.5px] text-ink-3">{"Unit economics & break-even"}</p>
                    <ul className="mt-1.5 space-y-1 font-mono text-[11px]">
                      <li className="flex justify-between gap-2">
                        <span className="font-sans text-ink-2">{"Avg. ticket"}</span>
                        <span>{formatInr(plan.unit_economics.avg_ticket_inr, { compact: false })}</span>
                      </li>
                      <li className="flex justify-between gap-2">
                        <span className="font-sans text-ink-2">{"Gross margin"}</span>
                        <span>{plan.unit_economics.gross_margin_pct}%</span>
                      </li>
                      <li className="flex justify-between gap-2">
                        <span className="font-sans text-ink-2">{"Operating break-even"}</span>
                        <span>
                          {plan.break_even.operating_customers_per_day !== null
                            ? `${formatInt(plan.break_even.operating_customers_per_day)}/${"day"}`
                            : "—"}
                        </span>
                      </li>
                      <li className="flex justify-between gap-2 border-t border-hairline pt-1 font-semibold">
                        <span className="font-sans text-ink">
                          {`Payback in ${plan.break_even.payback_months_target} mo`}
                        </span>
                        <span>
                          {formatInt(perDay)}/{"day"}
                        </span>
                      </li>
                    </ul>
                  </div>
                </div>

                <div className="bp-avoid-break mt-3 overflow-x-auto">
                  <table className="w-full min-w-[560px] border-collapse text-[11.5px]">
                    <thead>
                      <tr className="border-b border-strong text-left">
                        {[
                          "Scenario",
                          "Cust./day",
                          "% residents",
                          "Revenue/mo",
                          "Op. profit/mo",
                          "Payback",
                        ].map((h, i) => (
                          <th
                            key={h}
                            className={cx("py-1 font-mono text-[9.5px] font-medium uppercase text-ink-3", i > 0 && "text-right")}
                          >
                            {h}
                          </th>
                        ))}
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-hairline">
                      {plan.scenarios.map((sc) => (
                        <tr key={sc.id} className={cx(sc.id === "base" && "bg-signal-soft/50 font-semibold")}>
                          <td className="py-1 text-ink-2">{SCENARIO_COPY[sc.id][locale]}</td>
                          <td className="py-1 text-right font-mono text-ink">{formatInt(sc.customers_per_day)}</td>
                          <td className="py-1 text-right font-mono text-ink-2">
                            {sc.share_of_residents_pct !== null ? formatPct(sc.share_of_residents_pct, 2) : "—"}
                          </td>
                          <td className="py-1 text-right font-mono text-ink">{formatInr(sc.monthly_revenue_inr)}</td>
                          <td
                            className={cx(
                              "py-1 text-right font-mono",
                              sc.monthly_operating_profit_inr < 0 ? "text-avoid" : "text-ink",
                            )}
                          >
                            {signedInr(sc.monthly_operating_profit_inr)}
                          </td>
                          <td className="py-1 text-right font-mono text-ink">
                            {paybackLabel(sc.payback_months, "mo")}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
                <p className="mt-1.5 text-[10.5px] leading-snug text-ink-3">
                  {`Scenario simulation on editable assumptions, not a revenue forecast. Target = the customers a day that win the capital back in ${plan.break_even.payback_months_target} months: what the shop needs, not what it will get. Same arithmetic as the AI chat.`}
                </p>
              </section>
            )}

            {/* Assumptions, reverse break-even & stress test */}
            {show("finance") && (
              <section className="bp-avoid-break mt-5">
                {heading(
                  "finance",
                  "Assumptions, break-even target & capital stress test (not a revenue forecast)",
                )}
                <div className="mt-2 grid gap-3 sm:grid-cols-[200px_1fr]">
                  <div className="border border-strong bg-canvas p-3">
                    <p className="mono-label text-[9.5px] text-ink-3">{"Required volume"}</p>
                    <p className="mt-1 font-mono text-[30px] font-bold leading-none text-ink">{formatInt(perDay)}</p>
                    <p className="mt-0.5 text-[12px] text-ink-2">{"customers / open day"}</p>
                    <p className="mt-2 text-[11.5px] leading-snug text-ink-2">
                      {hasResidents
                        ? `${formatPct(sharePct, 2)} of ${formatInt(effectiveBe.catchment_population)} nearby residents`
                        : "No residents mapped — relies on worker or passing traffic"}
                    </p>
                  </div>
                  <table className="w-full border-collapse text-[12px]">
                    <tbody className="divide-y divide-hairline">
                      {[
                        { label: "Starting capital", val: formatInr(effectiveBe.initial_capital_inr), src: effectiveBe.assumptions_meta.initial_capital_inr },
                        { label: "Monthly rent", val: formatInr(effectiveBe.monthly_rent_inr), src: effectiveBe.assumptions_meta.monthly_rent_inr },
                        { label: "Staff wages", val: formatInr(effectiveBe.staff_monthly_inr ?? 0), src: effectiveBe.assumptions_meta.staff_monthly_inr },
                        { label: "Utilities & supplies", val: formatInr(effectiveBe.other_monthly_costs_inr), src: effectiveBe.assumptions_meta.other_monthly_costs_inr },
                        { label: "Avg. spend / customer", val: formatInr(effectiveBe.avg_ticket_inr, { compact: false }), src: effectiveBe.assumptions_meta.avg_ticket_inr },
                        { label: "Gross margin", val: `${effectiveBe.gross_margin_pct}%`, src: effectiveBe.assumptions_meta.gross_margin_pct },
                        { label: "Capital payback target", val: `${effectiveBe.payback_months} ${"months"}`, src: effectiveBe.assumptions_meta.payback_months },
                        {
                          label: "Owner monthly take-home",
                          val: effectiveBe.owner_income_inr ? formatInr(effectiveBe.owner_income_inr) : "None (break-even)",
                          src: effectiveBe.assumptions_meta.owner_income_inr,
                        },
                      ].map((row) => (
                        <tr key={row.label}>
                          <td className="py-1 text-ink-2">{row.label}</td>
                          <td className="py-1 text-right">
                            <SourceTag source={row.src ?? "assumption"} locale={locale} />
                          </td>
                          <td className="w-28 py-1 text-right font-mono font-medium text-ink">{row.val}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>

                {/* 3-Scenario Stress Test & Capital Split strip (the split sits in the plan section when it is shown) */}
                <div className={cx("mt-3 grid gap-3", !planShown && "sm:grid-cols-2")}>
                  <div className="border border-hairline bg-canvas p-2.5 text-[11.5px]">
                    <div className="flex items-center justify-between gap-2">
                      <p className="mono-label text-[9.5px] text-ink-3">{t("bp.stressHeading")}</p>
                      {planShown && (
                        <span className="mono-label text-[9.5px] font-semibold uppercase text-ink">
                          {"Capital"} {allocStatusLabel} · {formatDecimal(stress.allocation.runwayMonths)} {t("be.monthsShort")}
                        </span>
                      )}
                    </div>
                    <ul className="mt-1.5 space-y-1">
                      {stress.scenarios.map((sc) => (
                        <li key={sc.id} className="flex items-baseline justify-between gap-2">
                          <span className="text-ink-2">
                            {sc.label}
                          </span>
                          <span className="font-mono font-semibold text-ink">
                            {sc.customersPerDay}/{"day"}
                            {sc.deltaPerDay > 0 ? ` (+${sc.deltaPerDay})` : ""}
                          </span>
                        </li>
                      ))}
                    </ul>
                    <p className="mt-1.5 border-t border-hairline pt-1 text-[10.5px] text-ink-3">
                      {"Shortfall if the first 3 months sell half:"}{" "}
                      <span className="font-mono text-ink">{formatInr(stress.rampShortfall3MoInr)}</span>
                      <br />
                      {"Cash reserve in this plan:"}{" "}
                      <span className="font-mono text-ink">{signedInr(stress.allocation.workingCapitalInr)}</span>
                      {", advised 3 months of costs:"}{" "}
                      <span className="font-mono text-ink">{formatInr(stress.allocation.recommendedBufferInr)}</span>
                    </p>
                  </div>
                  {!planShown && (
                    <div className="border border-hairline bg-canvas p-2.5 text-[11.5px]">
                      <div className="flex items-center justify-between gap-2">
                        <p className="mono-label text-[9.5px] text-ink-3">{t("bp.capitalHeading")}</p>
                        <span className="mono-label text-[9.5px] font-semibold uppercase text-ink">
                          {allocStatusLabel} · {formatDecimal(stress.allocation.runwayMonths)} {t("be.monthsShort")}
                        </span>
                      </div>
                      <ul className="mt-1.5 space-y-1 font-mono text-[11px]">
                        {capitalRows.map((r, i) => (
                          <li
                            key={r.label}
                            className={cx("flex justify-between", i === capitalRows.length - 1 && "border-t border-hairline pt-1 font-semibold")}
                          >
                            <span className={cx("font-sans", i === capitalRows.length - 1 ? "text-ink" : "text-ink-2")}>{r.label}</span>
                            <span>{signedInr(r.inr)}</span>
                          </li>
                        ))}
                      </ul>
                    </div>
                  )}
                </div>
              </section>
            )}
          </article>

          {/* ============================================================ PART 2: market, strategy & launch */}
          <article className="border border-strong bg-surface p-4 shadow-float sm:p-6 print:border-0 print:p-0 print:shadow-none">
            <header className="flex flex-wrap items-center justify-between gap-2 border-b-2 border-strong pb-2.5">
              <div>
                <p className="text-[13px] font-bold tracking-[0.06em] text-ink">
                  LAUNCHGRID · {displayName} ({item.area_name})
                </p>
                <p className="mono-label text-ink-3">
                  {"Competitors, strategy, field survey & 30-day India launch roadmap"}
                </p>
              </div>
              <p className="font-mono text-[10.5px] text-ink-3">NIC 2008 {item.permit.nic_code}</p>
            </header>

            {/* Competitor analysis */}
            {show("competitors") && (
              <section className="bp-avoid-break mt-4">
                {heading(
                  "competitors",
                  `Competitor analysis within ${formatDistance(item.catchment_radius_m)}`,
                )}
                <div className="mt-2 grid grid-cols-2 gap-2 sm:grid-cols-4">
                  {[
                    { label: calibration ? "Rivals counted" : "Mapped rivals", value: formatInt(existing) },
                    { label: "Similar areas carry", value: formatTypical(expected) },
                    { label: "Compared", value: roomLabel(room, locale, true) },
                    {
                      label: "Residents in reach",
                      value: formatInt(effectiveBe.catchment_population),
                    },
                  ].map((cell) => (
                    <div key={cell.label} className="border border-hairline bg-canvas px-2.5 py-1.5">
                      <p className="mono-label text-[9px] text-ink-3">{cell.label}</p>
                      <p className="font-mono text-[15px] font-bold text-ink">{cell.value}</p>
                    </div>
                  ))}
                </div>
                <p className="mt-2 text-[12px] leading-relaxed text-ink">
                  {implication}{" "}
                  <span className="text-ink-3">
                    {`Benchmark from ${peerCount} similar areas.`}
                  </span>
                </p>
                {competitorRows.length > 0 ? (
                  <div className="overflow-x-auto">
                  <table className="mt-2 w-full min-w-[420px] border-collapse text-[12px]">
                    <thead>
                      <tr className="border-b border-hairline text-left">
                        <th className="py-1 font-mono text-[10px] uppercase text-ink-3">{"Name"}</th>
                        <th className="py-1 font-mono text-[10px] uppercase text-ink-3">{"Distance"}</th>
                        <th className="py-1 font-mono text-[10px] uppercase text-ink-3">{"Source"}</th>
                        <th className="py-1 text-right font-mono text-[10px] uppercase text-ink-3">
                          {"Field status"}
                        </th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-hairline">
                      {competitorRows.map((c) => (
                        <tr key={c.key}>
                          <td className={cx("py-1 font-medium", c.closed ? "text-ink-3 line-through" : "text-ink")}>
                            {c.name}
                          </td>
                          <td className="py-1 font-mono text-ink-2">~{formatInt(c.distance)} m</td>
                          <td className="py-1 font-mono text-[11px] text-ink-3">{c.sources || "—"}</td>
                          <td className="py-1 text-right font-mono text-[11px]">
                            {c.closed ? "Marked closed" : "☐ Open  ☐ Closed"}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                  </div>
                ) : (
                  <p className="mt-1.5 text-[12px] text-ink-2">
                    {`No competitors are mapped in open datasets within ${formatDistance(item.catchment_radius_m)}. Walk the neighborhood carefully to count unmapped informal shops.`}
                  </p>
                )}
              </section>
            )}

            {/* Strategy */}
            {show("strategy") && snapshot.strategy && (
              <section className="bp-avoid-break mt-5">
                <div className="flex items-center justify-between gap-2 border-b border-hairline pb-1">
                  <h2 className="mono-label text-ink">
                    {numbers.strategy}. {"Business strategy"}
                  </h2>
                  <span className="mono-label inline-flex items-center gap-1 text-[9.5px] text-ink-3">
                    {snapshot.strategy.origin === "llm" ? (
                      <>
                        <Sparkles aria-hidden size={10} />
                        {"AI-written · figures verified"}
                      </>
                    ) : (
                      "Built from the plan figures"
                    )}
                  </span>
                </div>
                <StrategyText text={snapshot.strategy.text} />
              </section>
            )}

            {/* Discussion takeaways */}
            {show("advisor") && (
              <section className="bp-avoid-break mt-5">
                {heading("advisor", "Notes from the AI discussion (figures checked)")}
                <ul className="mt-2 space-y-2">
                  {discussionTakeaways.map((note, idx) => (
                    <li key={idx} className="border border-hairline bg-canvas px-2.5 py-2 text-[12px]">
                      <p className="font-semibold text-ink">
                        {"Q:"} {note.question}
                      </p>
                      <AdvisorText text={note.answer} className="mt-0.5 leading-snug text-ink-2" />
                    </li>
                  ))}
                </ul>
              </section>
            )}

            {/* Printable On-Site Field Survey Checklist */}
            {show("field") && (
              <section className="mt-5">
                {heading("field", "On-site field survey checklist")}
                {fieldContext && fieldContext.checklist.length > 0 ? (
                  <ul className="mt-2 space-y-2">
                    {fieldContext.checklist.map((rawTask) => {
                      const task = localizeChecklistItem(rawTask, locale);
                      const done = checkedSet.has(task.id);
                      const BoxIcon = done ? CheckSquare : Square;
                      return (
                        <li key={task.id} className="bp-avoid-break flex items-start gap-2 border border-hairline px-2.5 py-2">
                          <BoxIcon aria-hidden size={14} strokeWidth={1.75} className="mt-0.5 shrink-0 text-ink" />
                          <div className="min-w-0 flex-1">
                            <p className="text-[12.5px] font-medium text-ink">{task.title}</p>
                            <p className="mt-0.5 text-[11.5px] leading-snug text-ink-2">{task.detail}</p>
                          </div>
                        </li>
                      );
                    })}
                  </ul>
                ) : (
                  <p className="mt-2 text-[12px] text-ink-2">
                    {"Verify nearby rivals, ask 2–3 landlords for rent quotes, observe peak traffic, and confirm Master Plan zoning on CMDA / BDA / HMDA / DDA."}
                  </p>
                )}

                {/* Write-in field recording box */}
                <div className="bp-avoid-break mt-3 grid gap-2 border border-strong bg-canvas p-3 text-[12px] sm:grid-cols-3">
                  <div>
                    <p className="mono-label text-[9.5px] text-ink-3">
                      {"Unmapped rivals counted"}
                    </p>
                    <p className="mt-1 font-mono text-[13px] font-semibold text-ink">
                      {fieldFindings && fieldFindings.extra_unmapped_competitors > 0
                        ? `+${fieldFindings.extra_unmapped_competitors} recorded`
                        : "_____ shops"}
                    </p>
                  </div>
                  <div>
                    <p className="mono-label text-[9.5px] text-ink-3">
                      {"Actual monthly rent quoted"}
                    </p>
                    <p className="mt-1 font-mono text-[13px] font-semibold text-ink">
                      {fieldFindings?.actual_monthly_rent_inr !== null && fieldFindings?.actual_monthly_rent_inr !== undefined
                        ? formatInr(fieldFindings.actual_monthly_rent_inr)
                        : "Rp ______________ / mo"}
                    </p>
                  </div>
                  <div>
                    <p className="mono-label text-[9.5px] text-ink-3">
                      {"CMDA / BDA / HMDA / DDA Master Plan zoning check"}
                    </p>
                    <p className="mt-1 font-mono text-[12px] font-semibold text-ink">
                      {fieldFindings?.zoning_check === "allowed"
                        ? "☑ Allowed"
                        : fieldFindings?.zoning_check === "restricted"
                          ? "☑ Restricted"
                          : "☐ Allowed   ☐ Restricted"}
                    </p>
                  </div>
                  <div className="border-t border-hairline pt-2 sm:col-span-3">
                    <p className="mono-label text-[9.5px] text-ink-3">
                      {"Field notes (parking, visibility, drainage, peak hours)"}
                    </p>
                    <p className="mt-1 min-h-8 text-[12px] text-ink">
                      {fieldFindings?.notes?.trim()
                        ? fieldFindings.notes
                        : <span aria-hidden className="mt-5 block border-b border-ink/60" />}
                    </p>
                  </div>
                </div>
              </section>
            )}

            {/* 30-Day India Launch & Udyam Licensing Roadmap */}
            {show("roadmap") && (
              <section className="mt-5">
                {heading(
                  "roadmap",
                  "30-day action & India Udyam licensing roadmap",
                )}
                <div className="bp-avoid-break mt-2 flex flex-wrap items-center justify-between gap-2 border border-hairline bg-canvas px-3 py-2 text-[12px]">
                  <div>
                    <span className="font-mono font-semibold text-ink">NIC 2008 {item.permit.nic_code}</span> —{" "}
                    <span className="text-ink">{item.permit.nic_title}</span>
                  </div>
                  <span className="mono-label text-ink-2">{item.permit.risk_level === "low" && item.permit.special_requirements.some((r) => r.tag)
                      ? "Low risk · Udyam Registration + the permit below"
                      : RISK_COPY[locale][item.permit.risk_level]}</span>
                </div>

                <div className="mt-3 space-y-2.5">
                  {roadmap.map((phase) => (
                    <div key={phase.window} className="bp-avoid-break border border-hairline p-3">
                      <div className="flex items-baseline gap-2">
                        <span className="mono-label border border-strong bg-signal-soft px-1.5 py-0.5 font-semibold text-ink">
                          {phase.window}
                        </span>
                        <h3 className="text-[13.5px] font-semibold text-ink">{phase.title}</h3>
                      </div>
                      <ul className="mt-2 space-y-1">
                        {phase.steps.map((s) => (
                          <li key={s} className="flex gap-2 text-[12px] leading-snug text-ink-2">
                            <span aria-hidden className="font-mono text-ink">☐</span>
                            <span>{s}</span>
                          </li>
                        ))}
                      </ul>
                    </div>
                  ))}
                </div>
              </section>
            )}

            {/* Open Data Provenance & Responsible AI Footer (the notice always prints) */}
            <section className="bp-avoid-break mt-5 border-t border-strong pt-3">
              {show("sources") && (
                <>
                  <h2 className="mono-label text-ink">
                    {numbers.sources}. {"Data provenance & limitations"}
                  </h2>
                  <ul className="mt-1.5 grid gap-x-4 gap-y-1 text-[11px] sm:grid-cols-2">
                    {item.citations.map((c) => (
                      <li key={c.source} className="flex items-baseline justify-between gap-2 border-b border-hairline/70 py-0.5">
                        <span className="truncate text-ink">{c.source}</span>
                        <span className="shrink-0 font-mono text-[10px] text-ink-3">
                          {localizeSourceLicense(c.license, locale)} · {c.as_of}
                        </span>
                      </li>
                    ))}
                  </ul>
                </>
              )}
              <p className={cx("text-[11px] leading-snug text-ink-2", show("sources") && "mt-2.5")}>
                <strong>{"Important notice:"}</strong>{" "}
                {<>
                    LaunchGrid is a spatial research aid — not financial, investment, or legal advice. Open POI datasets
                    under-count informal MSMEs, plan figures are scenario simulations on editable assumptions rather
                    than revenue forecasts, and Master Plan zoning must be verified on{" "}
                    <span className="font-mono">{item.permit.zoning_portal_url}</span> before signing a lease.
                  </>}
              </p>
            </section>
          </article>
        </main>
      </div>
    </div>
  );
}
