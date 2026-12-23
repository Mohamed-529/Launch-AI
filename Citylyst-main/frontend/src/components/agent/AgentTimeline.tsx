"use client";

import { useEffect, useState } from "react";
import { AnimatePresence, motion } from "motion/react";
import { AlertTriangle, Check, ChevronDown, ChevronRight, Cpu, RotateCcw, ShieldCheck, X } from "lucide-react";
import { Button, MonoLabel, cx } from "@/components/blueprint/primitives";
import { IS_FIXTURE } from "@/lib/api/client";
import { formatDuration } from "@/lib/format";
import { localizeStepSummary } from "@/lib/i18nData";
import { formatModelBadge } from "@/lib/llmDisplay";
import { summaryLead } from "@/lib/summaryLead";
import { useI18n } from "@/lib/useI18n";
import { useWorkspaceStore } from "@/stores/useWorkspaceStore";
import type { AgentStepEvent, Locale } from "@/types/citylyst";

const EASE = [0.22, 1, 0.36, 1] as const;

const TOOL_TITLES: Record<string, { stepEn: string; stepId: string; shortEn: string; shortId: string }> = {
  get_city_profile: {
    stepEn: "Checked city overview",
    stepId: "Mengecek profil kota",
    shortEn: "City overview",
    shortId: "Profil kota",
  },
  score_locations: {
    stepEn: "Scored matching neighborhoods",
    stepId: "Menghitung skor area cocok",
    shortEn: "Location scores",
    shortId: "Skor lokasi",
  },
  get_similar_areas: {
    stepEn: "Compared similar neighborhoods",
    stepId: "Membandingkan area pembanding",
    shortEn: "Similar areas",
    shortId: "Area pembanding",
  },
  get_competitors: {
    stepEn: "Checked nearby competitors",
    stepId: "Mengecek pesaing sekitar",
    shortEn: "Competitors",
    shortId: "Pesaing",
  },
  get_saturated: {
    stepEn: "Flagged overcrowded areas",
    stepId: "Menandai area terlalu padat",
    shortEn: "Crowded areas",
    shortId: "Area padat",
  },
  check_permit: {
    stepEn: "Checked permits & zoning",
    stepId: "Mengecek izin & zonasi",
    shortEn: "Permits",
    shortId: "Perizinan",
  },
  required_customers: {
    stepEn: "Calculated daily customers needed",
    stepId: "Menghitung target pelanggan harian",
    shortEn: "Break-even",
    shortId: "Target harian",
  },
  get_demand: {
    stepEn: "Checked nearby residents & demand",
    stepId: "Mengecek jumlah warga & permintaan",
    shortEn: "Local demand",
    shortId: "Permintaan lokal",
  },
  get_anchors: {
    stepEn: "Checked nearby crowd pullers",
    stepId: "Mengecek pusat keramaian sekitar",
    shortEn: "Crowd pullers",
    shortId: "Pusat ramai",
  },
  compare: {
    stepEn: "Compared two locations",
    stepId: "Membandingkan dua lokasi",
    shortEn: "Comparison",
    shortId: "Perbandingan",
  },
  inspect_area_by_name: {
    stepEn: "Checked named neighborhood",
    stepId: "Mengecek kelurahan tujuan",
    shortEn: "Area lookup",
    shortId: "Cek area",
  },
  alternatives_at_cell: {
    stepEn: "Ranked alternative businesses here",
    stepId: "Mengurutkan alternatif usaha di sini",
    shortEn: "Alternatives",
    shortId: "Alternatif",
  },
  simulate_what_if: {
    stepEn: "Simulated what-if scenario",
    stepId: "Mensimulasikan skenario",
    shortEn: "What-if math",
    shortId: "Simulasi",
  },
  compare_cities: {
    stepEn: "Compared opportunities across cities",
    stepId: "Membandingkan peluang antar kota",
    shortEn: "Cross-city",
    shortId: "Antar kota",
  },
};

function friendlyStepTitle(step: AgentStepEvent, locale: Locale): string {
  const entry = TOOL_TITLES[step.tool];
  if (!entry) return step.label;
  return locale === "id" ? entry.stepId : entry.stepEn;
}

function friendlyCitationLabel(rawLabel: string, locale: Locale): string {
  const entry = TOOL_TITLES[rawLabel];
  if (!entry) return rawLabel.replace(/_/g, " ");
  return locale === "id" ? entry.shortId : entry.shortEn;
}

function StatusGlyph({ status }: { status: AgentStepEvent["status"] }) {
  if (status === "done") {
    return (
      <span className="flex size-4 items-center justify-center rounded-full bg-ink text-surface">
        <Check aria-hidden size={10} strokeWidth={2.5} />
      </span>
    );
  }
  if (status === "error") {
    return (
      <span className="flex size-4 items-center justify-center rounded-full bg-avoid text-surface">
        <X aria-hidden size={10} strokeWidth={2.5} />
      </span>
    );
  }
  return (
    <span className="flex size-4 items-center justify-center">
      <span className="bp-pulse size-2.5 rounded-full bg-signal" />
    </span>
  );
}

function StepRow({ step, last }: { step: AgentStepEvent; last: boolean }) {
  const open = useWorkspaceStore((s) => s.openStepId === step.step_id);
  const toggleStep = useWorkspaceStore((s) => s.toggleStep);
  const { locale, bi } = useI18n();
  const hasPayload = Boolean(step.raw_output);
  const panelId = `payload-${step.step_id}`;

  return (
    <motion.li
      initial={{ opacity: 0, y: 6 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.24, ease: EASE }}
      className="relative pl-6"
      id={`step-${step.step_id}`}
    >
      {!last && <span aria-hidden className="absolute bottom-0 left-[7.5px] top-5 w-px bg-hairline" />}
      <span className="absolute left-0 top-[2px]">
        <StatusGlyph status={step.status} />
      </span>
      <button
        type="button"
        onClick={() => toggleStep(step.step_id)}
        disabled={!hasPayload}
        aria-expanded={hasPayload ? open : undefined}
        aria-controls={hasPayload ? panelId : undefined}
        title={hasPayload ? bi("Inspect raw technical data", "Lihat data mentah (teknis)") : undefined}
        className="group block w-full pb-2 text-left disabled:cursor-default"
      >
        <span className="flex items-baseline gap-1.5">
          <span className="font-mono text-[10.5px] text-ink-3">{String(step.index).padStart(2, "0")}</span>
          <span
            className={cx(
              "min-w-0 flex-1 text-[12.5px] font-medium leading-snug text-ink",
              open ? "break-words" : "truncate",
            )}
          >
            {friendlyStepTitle(step, locale)}
          </span>
          {step.duration_ms !== undefined && (
            <span
              className="shrink-0 font-mono text-[10.5px] text-ink-3"
              title={
                IS_FIXTURE
                  ? bi("Simulated timing (sample mode)", "Waktu simulasi (mode contoh)")
                  : bi("Step duration", "Durasi langkah")
              }
            >
              {formatDuration(step.duration_ms)}
            </span>
          )}
          {hasPayload && (
            <ChevronRight
              aria-hidden
              size={12}
              strokeWidth={1.75}
              className={cx(
                "shrink-0 self-center text-ink-3 transition-transform duration-200 ease-bp group-hover:text-ink",
                open && "rotate-90",
              )}
            />
          )}
        </span>
        <span
          className={cx(
            "mt-px block pl-[22px] pr-4 text-[12px] leading-snug text-ink-2",
            !open && "truncate",
          )}
        >
          {step.status === "running" ? bi("Checking…", "Sedang mengecek…") : localizeStepSummary(step.summary, locale)}
        </span>
      </button>
      <AnimatePresence initial={false}>
        {open && hasPayload && (
          <motion.div
            id={panelId}
            initial={{ height: 0, opacity: 0 }}
            animate={{ height: "auto", opacity: 1 }}
            exit={{ height: 0, opacity: 0 }}
            transition={{ duration: 0.22, ease: EASE }}
            className="overflow-hidden"
          >
            <div className="mb-3 border border-hairline bg-subtle">
              <p className="mono-label truncate border-b border-hairline px-2 py-1 text-ink-3" title={step.label}>
                {bi("Technical data ·", "Data teknis ·")} {step.label}
              </p>
              <pre
                tabIndex={0}
                className="scroll-thin max-h-56 overflow-auto px-2 py-1.5 font-mono text-[10.5px] leading-relaxed text-ink"
              >
                {JSON.stringify(step.raw_output, null, 2)}
              </pre>
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </motion.li>
  );
}

/**
 * Live audit log of every check behind the numbers. Hidden before the first run
 * so first-time users stay focused on starting; expands while running and folds
 * into a calm verification strip once done.
 */
export function AgentTimeline() {
  const steps = useWorkspaceStore((s) => s.steps);
  const runStatus = useWorkspaceStore((s) => s.runStatus);
  const runError = useWorkspaceStore((s) => s.runError);
  const openStepId = useWorkspaceStore((s) => s.openStepId);
  const retry = useWorkspaceStore((s) => s.retry);
  const { bi } = useI18n();
  const [expanded, setExpanded] = useState(true);

  useEffect(() => {
    if (runStatus === "running" || runStatus === "error") {
      setExpanded(true);
    } else if (runStatus === "done" && !openStepId) {
      setExpanded(false);
    }
  }, [runStatus, openStepId]);

  useEffect(() => {
    if (!openStepId) return;
    setExpanded(true);
    const frame = requestAnimationFrame(() => {
      requestAnimationFrame(() => {
        document.getElementById(`step-${openStepId}`)?.scrollIntoView({ block: "nearest", behavior: "smooth" });
      });
    });
    return () => cancelAnimationFrame(frame);
  }, [openStepId]);

  // Keep the idle workspace calm: do not show an empty technical audit log before a search runs.
  // A spot opened from a shared link is a result without a search, so there is nothing to audit either.
  if (steps.length === 0 && (runStatus === "idle" || runStatus === "done")) return null;

  const totalMs = steps.reduce((sum, step) => sum + (step.duration_ms ?? 0), 0);
  const canToggle = steps.length > 0 && runStatus === "done";
  const status =
    runStatus === "running"
      ? bi("Checking local data…", "Mengecek data lokal…")
      : runStatus === "error"
        ? bi("Stopped", "Terhenti")
        : `${steps.length} ${bi("checks", "pengecekan")} · ${formatDuration(totalMs)}`;

  return (
    <section aria-label={bi("Data verification steps", "Langkah pengecekan data")} className="border-b border-hairline px-3.5 py-2.5">
      {canToggle ? (
        <button
          type="button"
          onClick={() => setExpanded((value) => !value)}
          aria-expanded={expanded}
          className="flex w-full items-center gap-2 text-left"
        >
          <ShieldCheck aria-hidden size={14} strokeWidth={1.75} className="shrink-0 text-fit" />
          <span className="min-w-0 flex-1 text-[12.5px] font-medium text-ink">
            {bi(`${steps.length} data checks completed`, `${steps.length} pengecekan data selesai`)}
            <span className="ml-1.5 font-mono text-[11px] font-normal text-ink-3">{formatDuration(totalMs)}</span>
          </span>
          <span className="mono-label text-blueprint">
            {expanded ? bi("Hide", "Tutup") : bi("Details", "Lihat")}
          </span>
          <ChevronDown
            aria-hidden
            size={13}
            strokeWidth={1.75}
            className={cx("shrink-0 text-ink-3 transition-transform duration-200 ease-bp", expanded && "rotate-180")}
          />
        </button>
      ) : (
        <div className="flex items-center gap-2">
          <h2 className="mono-label text-ink">{bi("Checking data", "Proses pengecekan")}</h2>
          <span aria-hidden className="h-px flex-1 bg-hairline" />
          <span
            className={cx("mono-label", runStatus === "running" ? "text-signal-text" : "text-ink-3")}
            role="status"
            aria-live="polite"
          >
            {status}
          </span>
        </div>
      )}

      {steps.length > 0 && expanded && (
        <ol className="mt-2.5">
          {steps.map((step, i) => (
            <StepRow key={step.step_id} step={step} last={i === steps.length - 1} />
          ))}
        </ol>
      )}

      {runStatus === "error" && (
        <div role="alert" className="mt-2 border border-avoid/40 bg-surface p-2.5">
          <p className="flex items-start gap-1.5 text-[13px] font-medium text-avoid">
            <AlertTriangle aria-hidden size={15} strokeWidth={1.5} className="mt-px shrink-0" />
            {bi("We could not finish checking this area", "Pengecekan area ini belum selesai")}
          </p>
          <p className="mt-1 text-[12.5px] leading-snug text-ink-2">
            {runError}
          </p>
          <Button size="sm" variant="secondary" className="mt-2" onClick={() => void retry()}>
            <RotateCcw aria-hidden size={12} strokeWidth={1.5} />
            {bi("Try again", "Coba lagi")}
          </Button>
        </div>
      )}
    </section>
  );
}

/**
 * Plain-language takeaway placed right above the ranked cards so users
 * immediately understand the answer.
 */
export function AgentSynthesis() {
  const result = useWorkspaceStore((s) => s.result);
  const runStatus = useWorkspaceStore((s) => s.runStatus);
  const relocalizing = useWorkspaceStore((s) => s.relocalizing);
  const focusStep = useWorkspaceStore((s) => s.focusStep);
  const { locale, bi } = useI18n();
  const [expanded, setExpanded] = useState(false);
  const synthesis = result?.synthesis;
  const text = synthesis?.text ?? "";
  // A new summary (another run, or the same one in the other language) starts folded again.
  useEffect(() => setExpanded(false), [text]);
  if (!synthesis || runStatus !== "done") return null;
  const { lead, rest } = summaryLead(text);

  return (
    <section aria-label={bi("Key takeaway", "Ringkasan hasil")} className="border-b border-hairline px-3.5 py-3">
      <motion.div
        initial={{ opacity: 0, y: 6 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.28, ease: EASE }}
        className="border border-hairline bg-canvas p-3"
      >
        <div className="flex flex-wrap items-center justify-between gap-1.5">
          <MonoLabel tone="ink">{bi("Key takeaway", "Ringkasan untukmu")}</MonoLabel>
          <div className="flex flex-wrap items-center gap-1.5">
            {expanded && synthesis.origin === "llm" && (synthesis.provider || synthesis.model) && (
              <span className="inline-flex items-center gap-1 rounded-full border border-fit/30 bg-fit/10 px-2 py-0.5 font-mono text-[10px] font-medium text-fit">
                <Cpu aria-hidden size={10} strokeWidth={2} />
                {formatModelBadge(synthesis.provider, synthesis.model)}
              </span>
            )}
            <span
              className="mono-label inline-flex items-center gap-1 text-fit"
              title={
                synthesis.origin === "template"
                  ? bi("Generated directly from structured city data", "Dihitung langsung dari data kota terstruktur")
                  : bi(
                      "Every figure in this summary was checked automatically against our data tools",
                      "Setiap angka pada ringkasan ini sudah diverifikasi otomatis terhadap data lokal",
                    )
              }
            >
              <ShieldCheck aria-hidden size={12} strokeWidth={2} />
              {synthesis.origin === "template"
                ? bi("From local data", "Dari data lokal")
                : bi("AI summary · numbers checked", "Ringkasan AI · angka dicek")}
            </span>
          </div>
        </div>
        <p
          className={cx("mt-1.5 text-[13px] leading-relaxed text-ink-2", relocalizing && "opacity-60")}
          aria-busy={relocalizing}
        >
          {lead}
          {rest && expanded && <> {rest}</>}
        </p>
        {(rest || relocalizing || synthesis.citations.length > 0) && (
          <div className="mt-1 flex flex-wrap items-center gap-2">
            {(rest || synthesis.citations.length > 0) && (
              <button
                type="button"
                aria-expanded={expanded}
                onClick={() => setExpanded((v) => !v)}
                className="min-h-6 text-[12px] font-medium text-blueprint underline-offset-2 hover:underline"
              >
                {expanded ? bi("Show less", "Ringkas") : bi("Show more and sources", "Selengkapnya dan sumbernya")}
              </button>
            )}
            {relocalizing && (
              <span className="text-[11.5px] text-ink-3" role="status">
                {bi("Rewriting in English…", "Menulis ulang dalam bahasa Indonesia…")}
              </span>
            )}
          </div>
        )}
        {synthesis.flagged_numbers.length > 0 && (
          <p className="mt-1.5 flex items-start gap-1.5 text-[12px] text-avoid">
            <AlertTriangle aria-hidden size={13} strokeWidth={1.5} className="mt-px shrink-0" />
            {bi("Figures not matched to our data:", "Angka yang belum cocok dengan data:")}{" "}
            {synthesis.flagged_numbers.join(", ")}
          </p>
        )}
        {expanded && synthesis.citations.length > 0 && (
          <div className="mt-2.5 flex flex-wrap items-center gap-1">
            <span className="text-[11.5px] text-ink-3">{bi("Source check:", "Cek data:")}</span>
            {synthesis.citations.map((citation) => (
              <button
                key={citation.step_id}
                type="button"
                onClick={() => focusStep(citation.step_id)}
                title={bi(`Inspect ${citation.label}`, `Lihat data ${citation.label}`)}
                className="min-h-6 rounded-bp border border-hairline bg-surface px-1.5 py-0.5 text-[11px] font-medium text-blueprint hover:border-blueprint"
              >
                {friendlyCitationLabel(citation.label, locale)}
              </button>
            ))}
          </div>
        )}
      </motion.div>
    </section>
  );
}
