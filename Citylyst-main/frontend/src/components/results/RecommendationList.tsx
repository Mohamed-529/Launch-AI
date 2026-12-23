"use client";

import Link from "next/link";
import { motion } from "motion/react";
import { Ban, Bookmark, ChevronRight, GitCompareArrows, Play, SearchX } from "lucide-react";
import { BadgeConfidence, BadgeFit, Button, cx } from "@/components/blueprint/primitives";
import { gapCss } from "@/components/map/layers";
import { spotStorageKey } from "@/lib/calibration";
import { currentCity } from "@/lib/city";
import { formatInr, formatInt, formatTypical } from "@/lib/format";
import { localizePattern } from "@/lib/i18n";
import { localizeAvoidNote, localizeEmptyText, localizeRankingNote } from "@/lib/i18nData";
import { rankedGap, roomLabel } from "@/lib/ranking";
import { sameNamePlaces } from "@/lib/sameName";
import { spotFigures } from "@/lib/spotFigures";
import { useI18n } from "@/lib/useI18n";
import { useWorkspaceStore } from "@/stores/useWorkspaceStore";
import type { RankingBasis, RecommendationItem, SaturatedItem } from "@/types/launchgrid";

const EASE = [0.22, 1, 0.36, 1] as const;

function RecommendationCard({
  item,
  index,
  pointMode,
  desertMode,
  basis,
  whereabouts,
}: {
  item: RecommendationItem;
  index: number;
  pointMode: boolean;
  desertMode: boolean;
  basis: RankingBasis | undefined;
  /** Tells two spots of one name apart: "north side". */
  whereabouts?: string;
}) {
  const selected = useWorkspaceStore((s) => s.selected?.id === item.id);
  const selectRecommendation = useWorkspaceStore((s) => s.selectRecommendation);
  const setHoveredRec = useWorkspaceStore((s) => s.setHoveredRec);
  const toggleShortlist = useWorkspaceStore((s) => s.toggleShortlist);
  const spotKey = spotStorageKey(currentCity(), item.id);
  const isSaved = useWorkspaceStore((s) => s.shortlist.some((e) => e.spotKey === spotKey));
  const findings = useWorkspaceStore((s) => s.fieldFindings[spotKey]);
  const overrides = useWorkspaceStore((s) => s.breakEvenOverrides[spotKey]);
  const { locale, t, bizName } = useI18n();
  const lead = item.rank === 1;
  const figures = spotFigures(item, { overrides, findings, basis, locale });
  const cal = figures.calibration;
  const displayName = bizName(item.business_id, item.business_name);
  const patternCopy = localizePattern(item.competition_pattern, locale);
  const activeGap = cal ? cal.adjusted_ranked_gap : rankedGap(item, figures.basis);
  const existingCount = figures.existing;
  const expected = figures.expected;
  const typical = formatTypical(expected);
  const { perDay } = figures;
  const capital = formatInr(figures.capitalInr);
  const months = figures.inputs.payback_months;
  const permitTags = item.permit.special_requirements.flatMap((r) => (r.tag ? [r.tag] : []));

  return (
    <motion.li
      initial={{ opacity: 0, y: 8 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.26, ease: EASE, delay: index * 0.05 }}
      className="relative"
    >
      <button
        type="button"
        onClick={() => selectRecommendation(item)}
        onMouseEnter={() => setHoveredRec(item.id)}
        onMouseLeave={() => setHoveredRec(null)}
        onFocus={() => setHoveredRec(item.id)}
        onBlur={() => setHoveredRec(null)}
        aria-pressed={selected}
        className={cx(
          "group relative block w-full border px-3 py-2.5 text-left transition-colors duration-200 ease-bp",
          selected ? "border-strong ring-1 ring-strong/20" : "border-hairline hover:border-strong",
          lead ? "bg-signal-soft/75" : "bg-surface",
        )}
      >
        {/* Title row */}
        <span className="flex items-start gap-2.5">
          <span
            className={cx(
              "mt-0.5 flex size-5 shrink-0 items-center justify-center border border-strong font-mono text-[11px] font-semibold",
              selected ? "bg-signal text-ink" : "bg-surface text-ink",
            )}
          >
            {item.rank}
          </span>
          <span className="min-w-0 flex-1">
            <span className="block truncate text-[14px] font-semibold leading-tight text-ink">
              {displayName}
            </span>
            <span className="mt-0.5 block truncate text-[12.5px] text-ink-2">
              {pointMode ? patternCopy.short : item.area_name}
              {!pointMode && item.zone && item.zone !== item.area_name && (
                <span className="text-ink-3"> · Kec. {item.zone}</span>
              )}
              {whereabouts && <span className="text-ink-3"> · {whereabouts}</span>}
            </span>
          </span>
          <ChevronRight
            aria-hidden
            size={15}
            strokeWidth={1.75}
            className={cx(
              "mt-0.5 shrink-0 transition-transform duration-150 ease-bp",
              selected ? "translate-x-0.5 text-ink" : "text-ink-3 group-hover:translate-x-0.5 group-hover:text-ink",
            )}
          />
        </span>

        {/* The reason and the target, in words */}
        <span className="mt-2 block pl-[30px] text-[13px] font-medium leading-snug text-ink">
          {existingCount === 0
            ? `None on the map here; similar areas have about ${typical}.`
            : existingCount < expected
              ? `Only ${formatInt(existingCount)} here; similar areas have about ${typical}.`
              : `${formatInt(existingCount)} here; similar areas have about ${typical}.`}
        </span>
        <span className="mt-1 block pl-[30px] text-[12px] leading-snug text-ink-2">
          {`Needs about ${formatInt(perDay)} customers a day to win back ${capital} in ${months} months.`}
        </span>

        {/* The scores behind it, kept small: the details panel explains each one */}
        <span className="mt-1.5 flex flex-wrap items-center gap-x-2 gap-y-0.5 pl-[30px] pr-7 font-mono text-[11px] text-ink-3">
          <span>
            {t("results.demand")} <span className="text-ink-2">{figures.demand}/100</span>
          </span>
          <span
            className="inline-flex items-center gap-1"
            title={roomLabel(figures.room, locale)}
          >
            <span
              aria-hidden
              className="size-2 shrink-0 border border-strong/25"
              style={{ background: gapCss(activeGap) }}
            />
            <span className="text-ink-2">{roomLabel(figures.room, locale, true)}</span>
          </span>
          {figures.index !== null && (
            <span>
              {"index"} <span className="text-ink-2">{figures.index}</span>
            </span>
          )}
        </span>
        {permitTags.length > 0 && (
          <span className="mt-1 block pl-[30px] pr-7 text-[11.5px] leading-snug text-ink-3">
            {"Permits besides Udyam Registration:"} <span className="text-ink-2">{permitTags.join(" · ")}</span>
          </span>
        )}

        {/* Badges */}
        <span className="mt-2 flex flex-wrap items-center gap-1.5 pl-[30px] pr-7">
          {desertMode && (
            <span className="mono-label rounded-[2px] border border-blueprint/40 bg-blueprint/10 px-1.5 py-0.5 text-[9.5px] font-semibold text-blueprint">
              {t("results.zeroMapped", { pop: formatInt(item.break_even_defaults.catchment_population) })}
            </span>
          )}
          {(item.user_fit.level !== "good_fit" || item.user_fit.basis === "profile") && (
            <BadgeFit level={item.user_fit.level} basis={item.user_fit.basis} compact locale={locale} />
          )}
          <BadgeConfidence level={item.confidence.level} compact locale={locale} />
          {cal && (
            <span
              className={cx(
                "mono-label rounded-[2px] px-1.5 py-0.5 text-[9.5px] font-semibold",
                cal.verdict === "go"
                  ? "bg-fit text-surface"
                  : cal.verdict === "reconsider"
                    ? "bg-avoid text-surface"
                    : "bg-warn text-surface",
              )}
            >
              {"Survey:"}{" "}
              {cal.verdict === "reconsider"
                ? "Hold"
                : cal.verdict === "go"
                  ? "Go"
                  : "Caution"}
            </span>
          )}
        </span>
      </button>

      <button
        type="button"
        onClick={() => toggleShortlist(item)}
        aria-pressed={isSaved}
        aria-label={
          isSaved
            ? `Remove ${displayName} in ${item.area_name} from saved list`
            : `Save ${displayName} in ${item.area_name}`
        }
        title={isSaved ? "Saved" : "Save spot"}
        className={cx(
          "absolute bottom-2.5 right-2.5 flex size-6 items-center justify-center rounded-bp border transition-colors",
          isSaved
            ? "border-strong bg-signal text-ink"
            : "border-hairline bg-surface/90 text-ink-3 hover:border-strong hover:text-ink",
        )}
      >
        <Bookmark aria-hidden size={11} strokeWidth={2} fill={isSaved ? "currentColor" : "none"} />
      </button>
    </motion.li>
  );
}

function AvoidRow({ item }: { item: SaturatedItem }) {
  const selectCell = useWorkspaceStore((s) => s.selectCell);
  const { locale, bizName } = useI18n();
  return (
    <li>
      <button
        type="button"
        onClick={() => void selectCell(item.h3_index, item.business_id)}
        className="block w-full border-l-2 border-avoid bg-surface py-1.5 pl-2.5 pr-1 text-left hover:bg-subtle"
      >
        <span className="flex items-baseline gap-2">
          <span className="min-w-0 flex-1 truncate text-[13px] font-medium text-ink">
            {bizName(item.business_id, item.business_name)}{" "}
            <span className="font-normal text-ink-2">· {item.area_name}</span>
          </span>
          <span className="mono-label shrink-0 text-[9.5px] text-avoid">{roomLabel("crowded", locale, true)}</span>
        </span>
        <span className="block text-[12px] leading-snug text-ink-2">{localizeAvoidNote(item.note, locale)}</span>
      </button>
    </li>
  );
}

function Skeleton() {
  return (
    <ul aria-hidden className="space-y-2">
      {[0, 1, 2].map((i) => (
        <li
          key={i}
          className="bp-pulse h-[108px] border border-hairline bg-subtle"
          style={{ animationDelay: `${i * 140}ms` }}
        />
      ))}
    </ul>
  );
}

/**
 * Top 5 business × area combinations, plus the separate "avoid" list.
 * Hovering a card lights its hexagon; clicking opens the 4-tab location inspector.
 */
export function RecommendationList() {
  const result = useWorkspaceStore((s) => s.result);
  const runStatus = useWorkspaceStore((s) => s.runStatus);
  const mode = useWorkspaceStore((s) => s.mode);
  const openCompare = useWorkspaceStore((s) => s.openCompare);
  const applyArjunPreset = useWorkspaceStore((s) => s.applyArjunPreset);
  const setBudget = useWorkspaceStore((s) => s.setBudget);
  const run = useWorkspaceStore((s) => s.run);
  const { locale, t, bizName } = useI18n();

  // Nothing to show before the first run, or when a run failed before producing a result.
  if (!result && runStatus !== "running") return null;

  const places = sameNamePlaces(result?.recommendations ?? [], locale);
  const outOfIndexOrder = (result?.recommendations ?? []).some(
    (r, i, all) => i > 0 && (r.scores.opportunity?.score ?? 0) > (all[i - 1].scores.opportunity?.score ?? 0) + 0.5,
  );
  const pointMode = mode === "inspect_point";
  const desertMode = mode === "service_desert";
  const basis = result?.ranking?.basis;
  const heading =
    mode === "recommend"
      ? t("results.topLeads")
      : pointMode
        ? `Best fits at ${result?.inspected_point?.area_name ?? "this spot"}`
        : desertMode
          ? "Underserved areas · 0 rivals"
          : "Best areas for this business";

  return (
    <section aria-label={"Results"} className="px-3.5 py-3">
      <div className="mb-2 flex items-center gap-2">
        <h2 className="mono-label text-ink">{heading}</h2>
        <span aria-hidden className="h-px flex-1 bg-hairline" />
        {result && result.recommendations.length >= 2 && (
          <button
            type="button"
            onClick={() => openCompare(result.recommendations[0], result.recommendations[1])}
            className="inline-flex h-6 shrink-0 items-center gap-1 rounded-bp border border-hairline bg-surface px-1.5 text-[11px] font-medium text-blueprint transition-colors duration-200 ease-bp hover:border-blueprint"
          >
            <GitCompareArrows aria-hidden size={11} strokeWidth={1.75} />
            {t("results.compareTop")}
          </button>
        )}
      </div>
      {result && result.recommendations.length > 0 && (
        <div className="-mt-1 mb-2.5">
          <p className="text-[12px] leading-snug text-ink-3">
            {"Pick any card to check daily customer targets, permits, and risks."}
          </p>
          {outOfIndexOrder && !desertMode && (
            <p className="mt-0.5 text-[11.5px] leading-snug text-ink-3">
              {"Order: what fits your profile best comes first, then the opportunity index. So a higher index can sit lower."}
            </p>
          )}
          {basis && basis !== "mean" && result.ranking?.note && (
            <p className="mt-0.5 text-[11.5px] leading-snug text-ink-3">
              {localizeRankingNote(result.ranking.note, basis, locale)}
            </p>
          )}
        </div>
      )}

      {result?.notes?.map((note) => (
        <p
          key={note.business_id}
          role="status"
          className="mb-2 border-l-2 border-l-signal bg-canvas px-2.5 py-1.5 text-[12.5px] leading-snug text-ink"
        >
          {`${bizName(note.business_id, note.business_name)} is not in this list: it usually needs at least ${formatInr(note.capital_min_inr)} to start.`}{" "}
          <button
            type="button"
            onClick={() => {
              setBudget(note.capital_min_inr);
              void run();
            }}
            className="font-medium text-blueprint underline underline-offset-2"
          >
            {`Compare both with ${formatInr(note.capital_min_inr)}`}
          </button>
        </p>
      ))}

      {runStatus === "running" && !result && <Skeleton />}

      {result?.empty && (
        <div className="border border-hairline bg-canvas p-3">
          <p className="flex items-start gap-1.5 text-[13.5px] font-medium text-ink">
            <SearchX aria-hidden size={16} strokeWidth={1.5} className="mt-px shrink-0 text-ink-3" />
            {result.empty.code === "mock_gate"
              ? "Offline demo mode — live data required"
              : "No strong openings found with these filters"}
          </p>
          <p className="mt-1 text-[13px] leading-snug text-ink-2">
            {result.empty.code === "mock_gate" ? result.empty.reason : localizeEmptyText(result.empty.reason, locale)}
          </p>
          <ul className="mt-2 space-y-1">
            {result.empty.suggestions.map((suggestion) => (
              <li key={suggestion} className="flex gap-1.5 text-[12.5px] leading-snug text-ink-2">
                <span aria-hidden className="mt-[7px] size-1 shrink-0 bg-signal" />
                {result.empty?.code === "mock_gate" ? suggestion : localizeEmptyText(suggestion, locale)}
              </li>
            ))}
          </ul>
          {result.empty.closest_options && result.empty.closest_options.length > 0 && (
            <div className="mt-2.5">
              <p className="text-[12.5px] font-medium text-ink">{"Closest to your budget"}</p>
              <ul className="mt-1 space-y-0.5">
                {result.empty.closest_options.map((option) => (
                  <li key={option.business_id} className="flex justify-between gap-2 text-[12.5px] text-ink-2">
                    <span>{bizName(option.business_id, option.business_name)}</span>
                    <span className="shrink-0 font-mono text-[12px]">
                      {"from"} {formatInr(option.capital_min_inr)}
                    </span>
                  </li>
                ))}
              </ul>
            </div>
          )}
          {result.empty.retry_budget_inr !== undefined && (
            <div className="mt-3">
              <Button
                size="sm"
                variant="primary"
                onClick={() => {
                  setBudget(result.empty?.retry_budget_inr ?? 0);
                  void run();
                }}
              >
                <Play aria-hidden size={12} strokeWidth={2} />
                {`Try with ${formatInr(result.empty.retry_budget_inr)}`}
              </Button>
            </div>
          )}
          {result.empty.code === "mock_gate" && (
            <div className="mt-3 flex flex-wrap items-center gap-2">
              <Button
                size="sm"
                variant="primary"
                onClick={() => {
                  applyArjunPreset();
                  void run();
                }}
              >
                <Play aria-hidden size={12} strokeWidth={2} />
                {"Try Arjun's example"}
              </Button>
              <Link
                href="/methodology#data"
                className="inline-flex h-7 items-center rounded-bp border border-hairline bg-surface px-2.5 text-[12px] font-medium text-ink hover:border-strong"
              >
                {"Switch to live mode"}
              </Link>
            </div>
          )}
        </div>
      )}

      {result && result.recommendations.length > 0 && (
        <ol className="space-y-2">
          {result.recommendations.map((item, index) => (
            <RecommendationCard
              key={item.id}
              item={item}
              index={index}
              pointMode={pointMode}
              desertMode={desertMode}
              basis={basis}
              whereabouts={places.get(item.id)}
            />
          ))}
        </ol>
      )}

      {result && result.avoid.length > 0 && (
        <div className="mt-4">
          <div className="mb-1.5 flex items-center gap-2">
            <Ban aria-hidden size={13} strokeWidth={1.5} className="text-avoid" />
            <h2 className="mono-label text-ink">{t("results.avoidHeader")}</h2>
            <span aria-hidden className="h-px flex-1 bg-hairline" />
          </div>
          <ul className="space-y-1">
            {result.avoid.map((item) => (
              <AvoidRow key={item.id} item={item} />
            ))}
          </ul>
        </div>
      )}
    </section>
  );
}
