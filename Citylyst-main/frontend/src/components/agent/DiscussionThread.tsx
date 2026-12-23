"use client";

import { useEffect, useRef, useState } from "react";
import {
  AlertTriangle,
  Check,
  ChevronDown,
  ChevronRight,
  Copy,
  Cpu,
  MapPin,
  Maximize2,
  Minimize2,
  RotateCcw,
  ShieldCheck,
  Sparkles,
  Trash2,
  User,
} from "lucide-react";
import { cx } from "@/components/blueprint/primitives";
import { IS_FIXTURE, api } from "@/lib/api/client";
import { hasFieldChanges, spotStorageKey } from "@/lib/calibration";
import { cityMeta, currentCity } from "@/lib/city";
import { localizeStepSummary } from "@/lib/i18nData";
import { formatLatency, formatModelBadge, summarizeHealthProviders } from "@/lib/llmDisplay";
import { pickFocusStep } from "@/lib/mapFocus";
import { useI18n } from "@/lib/useI18n";
import { useWorkspaceStore } from "@/stores/useWorkspaceStore";
import type { AgentHealthStatus, AgentStepEvent, DiscussionMessage, Locale } from "@/types/citylyst";
import { AdvisorText } from "./AdvisorText";
import { PlanCard, planFromSteps } from "./PlanCard";

const STEP_LABELS: Record<string, { en: string; id: string }> = {
  inspect_area_by_name: { en: "Checked neighborhood", id: "Mengecek area tujuan" },
  alternatives_at_cell: { en: "Ranked alternative businesses", id: "Mengurutkan alternatif usaha" },
  simulate_what_if: { en: "Simulated scenario", id: "Mensimulasikan skenario" },
  get_similar_areas: { en: "Compared similar areas", id: "Membandingkan area mirip" },
  get_competitors: { en: "Checked nearby competitors", id: "Mengecek pesaing sekitar" },
  get_demand: { en: "Checked local demand", id: "Mengecek permintaan lokal" },
  get_anchors: { en: "Checked nearby landmarks", id: "Mengecek pusat keramaian" },
  check_permit: { en: "Checked permits & zoning", id: "Mengecek izin & zonasi" },
  required_customers: { en: "Calculated daily target", id: "Menghitung target harian" },
  compare: { en: "Compared two locations", id: "Membandingkan dua lokasi" },
  compare_cities: { en: "Compared opportunities across cities", id: "Membandingkan antar kota" },
  business_plan: { en: "Built a business plan", id: "Menyusun rencana bisnis" },
  budget_scenarios: { en: "Compared budget scenarios", id: "Membandingkan skenario modal" },
  top_spots: { en: "Found the best locations", id: "Mencari lokasi terbaik" },
};

function stepTitle(step: AgentStepEvent, locale: Locale): string {
  const found = STEP_LABELS[step.tool];
  if (!found) return step.label;
  return locale === "id" ? found.id : found.en;
}

/** 24-hour clock in western Indonesian time, whatever the browser is set to. */
function formatClock(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "";
  const time = date.toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit", timeZone: "Asia/Jakarta" });
  return `${time.replace(":", ".")} WIB`;
}

function StepAuditList({ steps }: { steps: AgentStepEvent[] }) {
  const applyStepMapAction = useWorkspaceStore((s) => s.applyStepMapAction);
  const { locale, bi } = useI18n();
  const [openRawId, setOpenRawId] = useState<string | null>(null);

  if (steps.length === 0) return null;

  return (
    <ul className="space-y-1.5">
      {steps.map((step) => {
        const expanded = openRawId === step.step_id;
        return (
          <li key={step.step_id} className="overflow-hidden rounded-lg border border-hairline bg-surface">
            <div className="flex items-center gap-2 px-2.5 py-1.5">
              <span
                className={cx(
                  "flex size-4 shrink-0 items-center justify-center rounded-full",
                  step.status === "done" ? "bg-fit/15 text-fit" : "bg-signal/20",
                )}
              >
                {step.status === "done" ? (
                  <Check aria-hidden size={10} strokeWidth={2.5} />
                ) : (
                  <span className="bp-pulse size-1.5 rounded-full bg-signal" />
                )}
              </span>
              <button
                type="button"
                disabled={!step.raw_output}
                onClick={() => setOpenRawId(expanded ? null : step.step_id)}
                className="flex min-w-0 flex-1 items-baseline gap-1.5 text-left disabled:cursor-default"
              >
                <span className="text-[12px] font-medium text-ink">{stepTitle(step, locale)}</span>
                {step.summary && (
                  <span className="min-w-0 flex-1 truncate text-[11.5px] text-ink-2">
                    {localizeStepSummary(step.summary, locale)}
                  </span>
                )}
                {step.raw_output && (
                  <ChevronRight
                    aria-hidden
                    size={12}
                    className={cx("shrink-0 self-center text-ink-3 transition-transform", expanded && "rotate-90")}
                  />
                )}
              </button>
              {step.map_action && (
                <button
                  type="button"
                  onClick={() => applyStepMapAction(step.map_action)}
                  title={bi("Focus this result on the map", "Lihat titik ini di peta")}
                  className="mono-label inline-flex h-5 shrink-0 items-center gap-0.5 rounded-md border border-hairline bg-canvas px-1.5 text-[9.5px] text-blueprint hover:border-blueprint"
                >
                  <MapPin aria-hidden size={10} />
                  {bi("Map", "Peta")}
                </button>
              )}
            </div>
            {expanded && step.raw_output && (
              <pre className="scroll-thin max-h-40 overflow-auto border-t border-hairline bg-subtle px-2.5 py-2 font-mono text-[10px] leading-relaxed text-ink">
                {JSON.stringify(step.raw_output, null, 2)}
              </pre>
            )}
          </li>
        );
      })}
    </ul>
  );
}

/**
 * Collapsible tool-analysis pill (ChatGPT / Claude "Analyzed N sources" style)
 * so completed messages stay clean and scannable while keeping full data auditability.
 */
function StepReasoningPill({ steps }: { steps: AgentStepEvent[] }) {
  const applyStepMapAction = useWorkspaceStore((s) => s.applyStepMapAction);
  const { locale, bi } = useI18n();
  const [open, setOpen] = useState(false);

  if (steps.length === 0) return null;

  // The most specific action (result cells, a street-level fly-to), never the city-wide overview.
  const mapStep = pickFocusStep(steps, cityMeta().zoom);
  const firstTitle = stepTitle(steps[0], locale);

  return (
    <div className="mb-2">
      <div className="inline-flex max-w-full flex-wrap items-center gap-1.5">
        <button
          type="button"
          onClick={() => setOpen((v) => !v)}
          aria-expanded={open}
          className="inline-flex max-w-full items-center gap-1.5 rounded-lg border border-hairline bg-canvas/90 px-2.5 py-1 text-[11.5px] text-ink-2 transition-colors hover:border-strong hover:text-ink"
        >
          <Check aria-hidden size={12} strokeWidth={2.5} className="shrink-0 text-fit" />
          <span className="font-medium text-ink">
            {steps.length === 1
              ? firstTitle
              : bi(`Analyzed ${steps.length} data tools`, `Menganalisis ${steps.length} sumber data`)}
          </span>
          {steps.length === 1 && steps[0].summary && (
            <span className="hidden max-w-[260px] truncate text-ink-3 sm:inline">
              · {localizeStepSummary(steps[0].summary, locale)}
            </span>
          )}
          <ChevronRight
            aria-hidden
            size={12}
            className={cx("shrink-0 text-ink-3 transition-transform", open && "rotate-90")}
          />
        </button>

        {mapStep?.map_action && (
          <button
            type="button"
            onClick={() => applyStepMapAction(mapStep.map_action)}
            title={bi("Focus this result on the map", "Lihat hasil ini di peta")}
            className="inline-flex items-center gap-1 rounded-lg border border-blueprint/30 bg-surface px-2 py-1 text-[11px] font-medium text-blueprint transition-colors hover:border-blueprint hover:bg-canvas"
          >
            <MapPin aria-hidden size={11} />
            {bi("View on map", "Lihat di peta")}
          </button>
        )}
      </div>

      {open && (
        <div className="mt-2">
          <StepAuditList steps={steps} />
        </div>
      )}
    </div>
  );
}

function MessageRow({
  message,
  isLatestAssistant,
  suggestions,
  onFollowUp,
  onRetry,
}: {
  message: DiscussionMessage;
  isLatestAssistant: boolean;
  suggestions: string[];
  onFollowUp: (prompt: string) => void;
  onRetry: (id: string) => void;
}) {
  const { bi } = useI18n();
  const [copied, setCopied] = useState(false);

  async function copyAnswer() {
    try {
      await navigator.clipboard.writeText(message.text);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      // Ignore clipboard failures in restricted contexts.
    }
  }

  if (message.role === "divider") {
    return (
      <p className="flex items-center gap-2 text-[11px] text-ink-3">
        <span aria-hidden className="h-px flex-1 bg-hairline" />
        {message.text}
        <span aria-hidden className="h-px flex-1 bg-hairline" />
      </p>
    );
  }

  if (message.role === "user") {
    return (
      <div className="flex items-start justify-end gap-2.5">
        <div className="flex max-w-[80%] flex-col items-end">
          <div className="mb-1 flex items-center gap-1.5 px-1 text-[11px] text-ink-3">
            <span className="font-semibold text-ink-2">{bi("You", "Kamu")}</span>
            {message.createdAt && <span className="font-mono text-[10px]">{formatClock(message.createdAt)}</span>}
          </div>
          <div className="rounded-2xl rounded-tr-sm bg-ink px-4 py-2.5 text-[13.5px] leading-relaxed text-surface shadow-sm">
            {message.text}
          </div>
        </div>
        <div
          aria-hidden
          className="mt-5 flex size-7 shrink-0 items-center justify-center rounded-full bg-ink text-surface shadow-sm"
        >
          <User size={14} strokeWidth={2} />
        </div>
      </div>
    );
  }

  const isLiveLlm = message.origin === "llm";
  const plan = planFromSteps(message.steps);
  const modelBadge = formatModelBadge(message.provider, message.model);
  const latencyLabel = formatLatency(message.latency_ms);

  return (
    <div className="flex items-start justify-start gap-3">
      <div
        aria-hidden
        className="mt-0.5 flex size-7 shrink-0 items-center justify-center rounded-full border border-signal/35 bg-signal-soft text-signal-text shadow-xs"
      >
        <Sparkles size={14} strokeWidth={2} />
      </div>

      <div className="min-w-0 flex-1">
        {/* AI identity + live model provenance header */}
        <div className="mb-1.5 flex flex-wrap items-center gap-x-2 gap-y-1">
          <span className="text-[12.5px] font-semibold text-ink">Citylyst AI</span>

          {isLiveLlm ? (
            <>
              <span
                className="inline-flex items-center gap-1 rounded-full border border-fit/30 bg-fit/10 px-2 py-0.5 font-mono text-[10.5px] font-medium text-fit"
                title={bi(
                  "Live response generated by this AI model, grounded in Citylyst spatial tools",
                  "Respon langsung dari model AI ini, berbasis data spasial Citylyst",
                )}
              >
                <Cpu aria-hidden size={10.5} strokeWidth={2} />
                {modelBadge || bi("Live AI", "AI Langsung")}
              </span>
              <span
                className="inline-flex items-center gap-1 text-[11px] font-medium text-fit"
                title={bi(
                  "Every figure in this reply was verified against deterministic city data",
                  "Setiap angka pada jawaban ini sudah diverifikasi terhadap data kota",
                )}
              >
                <ShieldCheck aria-hidden size={12} strokeWidth={2} />
                {bi("Verified", "Terverifikasi")}
              </span>
              {latencyLabel && <span className="font-mono text-[10.5px] text-ink-3">{latencyLabel}</span>}
            </>
          ) : (
            <span
              className="inline-flex items-center gap-1 rounded-full border border-warn/35 bg-warn/10 px-2 py-0.5 font-mono text-[10.5px] font-medium text-warn-text"
              title={
                IS_FIXTURE
                  ? bi(
                      "Offline demo mode: example figures are only available for the Mr. A walkthrough, not measured live results. Switch to live mode (NEXT_PUBLIC_DATA_MODE=live) for real city data.",
                      "Mode demo offline: angka contoh hanya tersedia untuk contoh Mr A, bukan hasil terukur. Pindah ke mode live (NEXT_PUBLIC_DATA_MODE=live) untuk data kota nyata.",
                    )
                  : bi(
                      "The AI was busy or its figures failed the check, so this was put together from the map data. It is not added to the PDF.",
                      "AI sedang sibuk atau angkanya tidak lolos pengecekan, jadi ini disusun langsung dari data peta. Tidak ikut masuk ke PDF.",
                    )
              }
            >
              <ShieldCheck aria-hidden size={11} strokeWidth={2} />
              {IS_FIXTURE
                ? bi("Demo mode (Mr A only)", "Mode demo (khusus Mr A)")
                : bi("Automatic answer, not AI", "Jawaban otomatis, bukan AI")}
            </span>
          )}

          {message.createdAt && (
            <span className="ml-auto font-mono text-[10px] text-ink-3">{formatClock(message.createdAt)}</span>
          )}
        </div>

        {/* Collapsible data-analysis reasoning pill */}
        {message.steps && message.steps.length > 0 && <StepReasoningPill steps={message.steps} />}

        {/* AI answer card */}
        <div className="rounded-2xl rounded-tl-sm border border-hairline bg-surface px-4 py-3 shadow-[0_1px_3px_rgba(22,21,19,0.04)]">
          <AdvisorText text={message.text} className="text-[13.5px] leading-[1.65] text-ink" />

          {message.flagged_numbers && message.flagged_numbers.length > 0 && (
            <p className="mt-2.5 flex items-start gap-1.5 rounded-lg border border-avoid/30 bg-avoid/5 px-2.5 py-1.5 text-[11.5px] text-avoid">
              <AlertTriangle aria-hidden size={13} className="mt-0.5 shrink-0" />
              <span>
                {bi("Unmatched figures:", "Angka belum cocok dengan data:")} {message.flagged_numbers.join(", ")}
              </span>
            </p>
          )}
        </div>

        {!isLiveLlm && !IS_FIXTURE && isLatestAssistant && (
          <button
            type="button"
            onClick={() => onRetry(message.id)}
            className="mt-2 inline-flex h-7 items-center gap-1.5 rounded-lg border border-strong bg-surface px-2.5 text-[11.5px] font-medium text-ink hover:bg-canvas"
          >
            <RotateCcw aria-hidden size={12} />
            {bi("Ask the AI again", "Tanya AI lagi")}
          </button>
        )}

        {plan && <PlanCard plan={plan} />}

        {/* Subtle action row + inline follow-ups on the latest turn */}
        <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            onClick={() => void copyAnswer()}
            className="inline-flex h-6 items-center gap-1 rounded-md px-1.5 text-[11px] text-ink-3 transition-colors hover:bg-subtle hover:text-ink"
          >
            {copied ? <Check aria-hidden size={11} className="text-fit" /> : <Copy aria-hidden size={11} />}
            {copied ? bi("Copied", "Tersalin") : bi("Copy", "Salin")}
          </button>

          {isLatestAssistant && suggestions.length > 0 && (
            <div className="flex flex-wrap items-center gap-1.5 pl-1">
              {suggestions.map((prompt) => (
                <button
                  key={prompt}
                  type="button"
                  onClick={() => onFollowUp(prompt)}
                  className="rounded-full border border-hairline bg-surface px-2.5 py-0.5 text-[11.5px] text-ink-2 transition-colors hover:border-strong hover:bg-canvas hover:text-ink"
                >
                  {prompt}
                </button>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

/**
 * ChatGPT / Claude / Gemini-style multi-turn advisor conversation drawer anchored above FollowUpBar.
 */
export function DiscussionThread({ variant = "drawer" }: { variant?: "drawer" | "panel" }) {
  const panel = variant === "panel";
  const chatWide = useWorkspaceStore((s) => s.chatWide);
  const setChatWide = useWorkspaceStore((s) => s.setChatWide);
  const open = useWorkspaceStore((s) => s.discussionOpen);
  const setOpen = useWorkspaceStore((s) => s.setDiscussionOpen);
  const status = useWorkspaceStore((s) => s.discussionStatus);
  const error = useWorkspaceStore((s) => s.discussionError);
  const messages = useWorkspaceStore((s) => s.discussionMessages);
  const liveSteps = useWorkspaceStore((s) => s.discussionLiveSteps);
  const suggestions = useWorkspaceStore((s) => s.discussionSuggestions);
  const clearDiscussion = useWorkspaceStore((s) => s.clearDiscussion);
  const sendDiscussion = useWorkspaceStore((s) => s.sendDiscussion);
  const retryDiscussion = useWorkspaceStore((s) => s.retryDiscussion);
  const selected = useWorkspaceStore((s) => s.selected);
  const spotKey = selected ? spotStorageKey(currentCity(), selected.id) : null;
  const hasField = useWorkspaceStore((s) => (spotKey ? hasFieldChanges(s.fieldFindings[spotKey]) : false));
  const hasSliders = useWorkspaceStore((s) =>
    spotKey ? Object.keys(s.breakEvenOverrides[spotKey] ?? {}).length > 0 : false,
  );
  const { bi, bizName } = useI18n();
  const scrollRef = useRef<HTMLDivElement>(null);
  const [expandedHeight, setExpandedHeight] = useState(false);
  const [health, setHealth] = useState<AgentHealthStatus | null>(null);

  useEffect(() => {
    let cancelled = false;
    void api.agentHealth().then((info) => {
      if (!cancelled) setHealth(info);
    });
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    if (open && scrollRef.current) {
      scrollRef.current.scrollTop = scrollRef.current.scrollHeight;
    }
  }, [open, messages.length, liveSteps.length, status]);

  const empty = messages.length === 0 && status === "idle" && !error;
  if (!panel && (!open || empty)) return null;

  const providerSummary = summarizeHealthProviders(health?.chat ?? health?.providers);
  const lastAssistant = [...messages].reverse().find((m) => m.role === "assistant");
  const lastAssistantId = lastAssistant?.id ?? null;
  // The badge says what answered last, not what the server could use: "Live AI" over an automatic reply misleads.
  const answeredWithoutAi = lastAssistant?.origin === "template";

  return (
    <section
      aria-label={bi("Advisor discussion", "Diskusi penasihat AI")}
      className={panel ? "flex min-h-0 flex-1 flex-col bg-canvas" : "border-b border-strong/80 bg-canvas shadow-float"}
    >
      {/* Clean top chat bar */}
      <header className="flex flex-wrap items-center gap-2 border-b border-hairline bg-surface px-3 py-2 sm:px-5">
        <div className="flex items-center gap-2">
          <span className="flex size-6 shrink-0 items-center justify-center rounded-full bg-signal-soft text-signal-text">
            <Sparkles aria-hidden size={13} strokeWidth={2} />
          </span>
          <span className="text-[13px] font-semibold tracking-tight text-ink">Citylyst AI</span>
        </div>

        {/* Live AI provider status badge */}
        {IS_FIXTURE ? (
          <span className="inline-flex items-center gap-1.5 rounded-full border border-warn/35 bg-warn/10 px-2 py-0.5 font-mono text-[10px] font-medium text-warn-text">
            <span className="size-1.5 rounded-full bg-warn" />
            {bi("Demo mode (Mr A only)", "Mode demo (khusus Mr A)")}
          </span>
        ) : answeredWithoutAi && health?.narration === "llm" ? (
          <span className="inline-flex items-center gap-1.5 rounded-full border border-warn/35 bg-warn/10 px-2 py-0.5 font-mono text-[10px] font-medium text-warn-text">
            <span className="size-1.5 rounded-full bg-warn" />
            {bi("Last answer without AI", "Jawaban terakhir tanpa AI")}
          </span>
        ) : health?.narration === "llm" ? (
          <span
            title={health.chat ?? health.providers ?? undefined}
            className="inline-flex items-center gap-1.5 rounded-full border border-fit/30 bg-fit/10 px-2 py-0.5 font-mono text-[10px] font-medium text-fit"
          >
            <span className="size-1.5 rounded-full bg-fit" />
            {providerSummary ? `Live AI · ${providerSummary}` : "Live AI"}
          </span>
        ) : health?.narration === "template" ? (
          <span className="inline-flex items-center gap-1.5 rounded-full border border-warn/35 bg-warn/10 px-2 py-0.5 font-mono text-[10px] font-medium text-warn-text">
            <span className="size-1.5 rounded-full bg-warn" />
            {bi("Local Data Only", "Data Lokal")}
          </span>
        ) : null}

        <span aria-hidden className="hidden h-3.5 w-px bg-hairline sm:inline-block" />

        <span className="min-w-0 truncate text-[12px] text-ink-2">
          {selected
            ? `${bizName(selected.business_id, selected.business_name)} · ${selected.area_name}`
            : bi("Current search results", "Hasil pencarian saat ini")}
        </span>

        {(hasField || hasSliders) && (
          <span className="mono-label hidden rounded-full border border-fit/35 bg-fit/10 px-2 py-0.5 text-[9.5px] text-fit md:inline">
            {hasField ? bi("+ field survey", "+ survei lapangan") : bi("+ custom budget", "+ angka custom")}
          </span>
        )}

        <div className="ml-auto flex items-center gap-1">
          {/* Panel: wider or narrower beside the map. Drawer: taller or shorter above the bar. */}
          <button
            type="button"
            onClick={() => (panel ? setChatWide(!chatWide) : setExpandedHeight((v) => !v))}
            title={
              (panel ? chatWide : expandedHeight)
                ? bi("Compact view", "Tampilan ringkas")
                : bi("Expand chat", "Perbesar chat")
            }
            className={cx(
              "items-center gap-1 rounded-lg px-2 text-[11.5px] text-ink-3 transition-colors hover:bg-subtle hover:text-ink",
              panel ? "hidden h-7 lg:inline-flex" : "inline-flex h-7",
            )}
          >
            {(panel ? chatWide : expandedHeight) ? <Minimize2 aria-hidden size={12} /> : <Maximize2 aria-hidden size={12} />}
            <span className="hidden sm:inline">
              {(panel ? chatWide : expandedHeight) ? bi("Compact", "Ringkas") : bi("Expand", "Perbesar")}
            </span>
          </button>

          {messages.length > 0 && (
            <button
              type="button"
              onClick={clearDiscussion}
              title={bi("Clear chat", "Hapus riwayat chat")}
              className="inline-flex h-7 items-center gap-1 rounded-lg px-2 text-[11.5px] text-ink-3 transition-colors hover:bg-subtle hover:text-ink"
            >
              <Trash2 aria-hidden size={12} />
              <span className="hidden sm:inline">{bi("Clear", "Hapus")}</span>
            </button>
          )}

          <button
            type="button"
            onClick={() => setOpen(false)}
            aria-label={bi("Minimize discussion", "Tutup panel chat")}
            className="inline-flex h-7 items-center gap-1 rounded-lg border border-hairline bg-canvas px-2.5 text-[11.5px] font-medium text-ink-2 transition-colors hover:border-strong hover:text-ink"
          >
            <ChevronDown aria-hidden size={13} />
            {bi("Hide", "Tutup")}
          </button>
        </div>
      </header>

      {/* Centered ChatGPT / Claude / Gemini conversation column */}
      <div
        ref={scrollRef}
        className={cx(
          "scroll-thin overflow-y-auto",
          panel
            ? "min-h-0 flex-1 px-3 py-4"
            : cx(
                "px-3 py-5 transition-[max-height] duration-200 sm:px-6",
                expandedHeight ? "max-h-[72dvh]" : "max-h-[min(460px,54dvh)]",
              ),
        )}
      >
        <div className={cx("mx-auto w-full space-y-5", !panel && "max-w-[780px]")}>
          {empty && (
            <div className="rounded-xl border border-dashed border-hairline bg-surface px-3.5 py-3 text-[12.5px] leading-relaxed text-ink-2">
              <p className="font-medium text-ink">
                {bi("Ask about these results like you would a business advisor.", "Tanyakan hasil ini seperti ke konsultan bisnis.")}
              </p>
              <p className="mt-1">
                {bi(
                  "A business plan for #1, start-up and monthly costs, break-even, competitors, a budget change, other spots — every figure comes from the map data and is checked before it is shown.",
                  "Rencana bisnis untuk #1, modal awal dan biaya bulanan, BEP, pesaing, simulasi modal, lokasi lain — setiap angka berasal dari data peta dan dicek sebelum ditampilkan.",
                )}
              </p>
            </div>
          )}
          {messages.map((m) => (
            <MessageRow
              key={m.id}
              message={m}
              isLatestAssistant={status === "idle" && m.id === lastAssistantId}
              suggestions={suggestions.slice(0, 3)}
              onFollowUp={(prompt) => void sendDiscussion(prompt)}
              onRetry={(id) => void retryDiscussion(id)}
            />
          ))}

          {status === "streaming" && (
            <div className="flex items-start gap-3">
              <div
                aria-hidden
                className="bp-pulse mt-0.5 flex size-7 shrink-0 items-center justify-center rounded-full border border-signal/40 bg-signal-soft text-signal-text"
              >
                <Sparkles size={14} strokeWidth={2} />
              </div>
              <div className="min-w-0 flex-1 space-y-2">
                <div className="flex items-center gap-2">
                  <span className="text-[12.5px] font-semibold text-ink">Citylyst AI</span>
                  <span className="inline-flex items-center gap-1 rounded-full border border-signal/30 bg-signal-soft/70 px-2 py-0.5 font-mono text-[10px] font-medium text-signal-text">
                    {providerSummary && !IS_FIXTURE
                      ? bi(`Analyzing with ${providerSummary}…`, `Menganalisis via ${providerSummary}…`)
                      : bi("Analyzing…", "Sedang menganalisis…")}
                  </span>
                </div>

                {liveSteps.length > 0 && <StepAuditList steps={liveSteps} />}

                <div className="inline-flex items-center gap-2 rounded-2xl rounded-tl-sm border border-hairline bg-surface px-4 py-2.5 text-[12.5px] text-ink-2">
                  <span className="inline-flex items-center gap-1" aria-hidden>
                    <span className="bp-pulse size-1.5 rounded-full bg-signal" />
                    <span className="bp-pulse size-1.5 rounded-full bg-signal [animation-delay:150ms]" />
                    <span className="bp-pulse size-1.5 rounded-full bg-signal [animation-delay:300ms]" />
                  </span>
                  <span>
                    {liveSteps.length > 0
                      ? bi("Writing analysis & verifying figures…", "Menulis analisis & memverifikasi angka…")
                      : bi("Reading location data & deciding which checks to run…", "Membaca data lokasi & memilih pengecekan…")}
                  </span>
                </div>
              </div>
            </div>
          )}

          {status === "error" && error && (
            <div
              role="alert"
              className="flex items-start gap-2 rounded-xl border border-avoid/40 bg-surface px-3.5 py-2.5 text-[12.5px] text-avoid"
            >
              <AlertTriangle aria-hidden size={15} className="mt-0.5 shrink-0" />
              <span>{error}</span>
            </div>
          )}
        </div>
      </div>
    </section>
  );
}
