"use client";

import { Fragment, useEffect, useRef, useState, type FormEvent, type KeyboardEvent } from "react";
import { ChevronDown, Loader2, RotateCcw, Send, Sparkles } from "lucide-react";
import { cx } from "@/components/blueprint/primitives";
import { DATA_MODE, IS_FIXTURE, api } from "@/lib/api/client";
import { DOC_SECTIONS, overridesForRequest, type SectionMap } from "@/lib/businessDoc";
import { useI18n } from "@/lib/useI18n";
import { useWorkspaceStore } from "@/stores/useWorkspaceStore";
import type { BlueprintSnapshot, DocumentRevision, DocumentSectionId } from "@/types/citylyst";

export const SECTION_LABELS: Record<DocumentSectionId, { en: string; id: string }> = {
  opportunity: { en: "Spatial opportunity", id: "Peluang spasial" },
  plan: { en: "Business plan", id: "Rencana bisnis" },
  finance: { en: "Break-even & stress test", id: "Titik impas & uji ketahanan" },
  competitors: { en: "Competitor analysis", id: "Analisis pesaing" },
  strategy: { en: "Strategy", id: "Strategi" },
  advisor: { en: "Advisor notes", id: "Catatan penasihat AI" },
  field: { en: "Field survey", id: "Survei lapangan" },
  roadmap: { en: "30-day roadmap", id: "Rencana aksi 30 hari" },
  sources: { en: "Data sources", id: "Sumber data" },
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

/** Round to a friendly "N juta" figure for the capital suggestion chip. */
function roundedMillions(idr: number): number {
  const m = idr / 1_000_000;
  const step = m >= 100 ? 10 : 5;
  return Math.max(step, Math.round(m / step) * step);
}

/**
 * Screen-only side panel of the business-plan document: switch sections on and off by hand, or give the AI
 * a plain instruction ("ubah modal jadi 80 juta", "tambahkan analisis kompetitor", "hapus bagian roadmap",
 * "sesuaikan strategi untuk usaha sampingan"). Figures are recomputed by the backend, never written by the model.
 */
export function DocumentRevisionPanel({
  snapshot,
  sections,
  hasContent,
  onChange,
  onUndo,
  canUndo,
  fileName,
}: {
  snapshot: BlueprintSnapshot;
  sections: SectionMap;
  hasContent: Partial<Record<DocumentSectionId, boolean>>;
  onChange: (next: BlueprintSnapshot) => void;
  onUndo: () => void;
  canUndo: boolean;
  fileName: string;
}) {
  const { bi, locale } = useI18n();
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [open, setOpen] = useState(false);
  const logRef = useRef<HTMLDivElement>(null);
  const revisions = snapshot.revisions ?? [];

  useEffect(() => {
    logRef.current?.scrollTo({ top: logRef.current.scrollHeight });
  }, [revisions.length, busy]);

  const capital = snapshot.plan?.capital.total_idr ?? snapshot.item.break_even_defaults.initial_capital_idr;
  const lowerCapital = roundedMillions(capital * 0.8);
  // Suggestions follow the document's state: never offer to remove what is already hidden.
  const hasStrategy = Boolean(snapshot.strategy?.text) && sections.strategy;
  const suggestions = [
    bi(`Set capital to Rp${lowerCapital}M`, `Ubah modal jadi ${lowerCapital} juta`),
    !sections.competitors
      ? bi("Add a competitor analysis", "Tambahkan analisis kompetitor")
      : sections.roadmap
        ? bi("Remove the roadmap section", "Hapus bagian roadmap")
        : bi("Show the 30-day roadmap again", "Tampilkan lagi rencana aksi 30 hari"),
    hasStrategy
      ? bi("Focus the strategy on online marketing", "Fokuskan strategi ke pemasaran online")
      : bi("Adjust the strategy for a side business", "Sesuaikan strategi untuk usaha sampingan"),
    snapshot.item.break_even_defaults.assumptions_meta.monthly_rent_idr === "your own premises"
      ? bi("I want to earn Rp3M a month", "Mau penghasilan 3 juta per bulan")
      : bi("Rent Rp3M a month", "Sewa 3 juta per bulan"),
  ];

  async function revise(instruction: string) {
    const value = instruction.trim();
    if (!value || busy) return;
    setBusy(true);
    setError(null);
    const store = useWorkspaceStore.getState();
    try {
      const res = await api.reviseDocument({
        city: snapshot.city,
        h3_index: snapshot.item.h3_index,
        business_id: snapshot.item.business_id,
        budget_idr: snapshot.budgetIdr ?? store.budgetIdr,
        profile: snapshot.profile ?? store.profile,
        home: snapshot.home ?? undefined,
        overrides: overridesForRequest(snapshot.planOverrides),
        sections,
        strategy: snapshot.strategy?.text ?? null,
        strategy_origin: snapshot.strategy?.origin ?? null,
        instruction: value,
        locale,
        data_mode: DATA_MODE,
      });
      if (!res) {
        setError(bi("AI revisions need live city data.", "Revisi AI butuh mode data kota live."));
        return;
      }
      const entry: DocumentRevision = {
        id: `rev-${Date.now().toString(36)}`,
        instruction: value,
        reply: res.reply,
        changes: res.changes,
        understood: res.understood,
        createdAt: new Date().toISOString(),
      };
      onChange({
        ...snapshot,
        plan: res.plan,
        planOverrides: res.overrides,
        sections: res.sections,
        strategy: res.strategy,
        revisions: [...revisions, entry].slice(-20),
      });
      setText("");
    } catch {
      setError(bi("Could not reach the Citylyst API. Try again.", "Server Citylyst belum terjangkau. Coba lagi."));
    } finally {
      setBusy(false);
    }
  }

  function handleSubmit(event: FormEvent) {
    event.preventDefault();
    void revise(text);
  }

  function handleKey(event: KeyboardEvent<HTMLTextAreaElement>) {
    if (event.key === "Enter" && !event.shiftKey) {
      event.preventDefault();
      void revise(text);
    }
  }

  function toggle(id: DocumentSectionId, value: boolean) {
    onChange({ ...snapshot, sections: { ...sections, [id]: value } });
  }

  return (
    <aside
      aria-label={bi("Revise the document with AI", "Revisi dokumen dengan AI")}
      className="border border-strong bg-surface shadow-float print:hidden xl:sticky xl:top-[64px] xl:max-h-[calc(100dvh-80px)] xl:overflow-hidden"
    >
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
        className="flex w-full items-center gap-2 border-b border-hairline bg-canvas px-3.5 py-2.5 text-left xl:cursor-default"
      >
        <span className="flex size-6 shrink-0 items-center justify-center rounded-full bg-signal-soft text-signal-text">
          <Sparkles aria-hidden size={13} />
        </span>
        <span className="min-w-0 flex-1">
          <span className="block text-[13px] font-semibold text-ink">{bi("Revise with AI", "Revisi dengan AI")}</span>
          <span className="block truncate text-[11px] text-ink-3">
            {bi("Change figures, sections or strategy, then export", "Ubah angka, bagian, atau strategi, lalu ekspor")}
          </span>
        </span>
        <ChevronDown
          aria-hidden
          size={15}
          className={cx("shrink-0 text-ink-3 transition-transform xl:hidden", open && "rotate-180")}
        />
      </button>

      <div className={cx(open ? "flex" : "hidden", "flex-col xl:flex xl:max-h-[calc(100dvh-140px)]")}>
        <div ref={logRef} className="scroll-thin min-h-0 flex-1 space-y-2.5 overflow-y-auto px-3.5 py-3">
          {revisions.length === 0 && (
            <p className="rounded-lg border border-dashed border-hairline bg-canvas px-3 py-2 text-[12px] leading-relaxed text-ink-2">
              {bi(
                "Tell the AI what to change in plain words. Figures are recomputed with the same arithmetic as the chat, so the document stays consistent with the discussion.",
                "Tulis perubahan yang diinginkan dengan bahasa biasa. Angka dihitung ulang dengan rumus yang sama seperti di chat, jadi dokumen tetap konsisten dengan diskusi.",
              )}
            </p>
          )}
          {revisions.map((rev) => (
            <div key={rev.id} className="space-y-1.5">
              <p className="ml-6 rounded-xl rounded-tr-sm bg-ink px-3 py-1.5 text-[12px] leading-snug text-surface">
                {rev.instruction}
              </p>
              <p
                className={cx(
                  "mr-4 rounded-xl rounded-tl-sm border px-3 py-1.5 text-[12px] leading-snug",
                  rev.understood ? "border-hairline bg-canvas text-ink" : "border-warn/40 bg-warn/10 text-warn-text",
                )}
              >
                {renderBold(rev.reply)}
              </p>
            </div>
          ))}
          {busy && (
            <p className="inline-flex items-center gap-1.5 text-[11.5px] text-ink-3">
              <Loader2 aria-hidden size={12} className="animate-spin" />
              {bi("Recomputing the plan…", "Menghitung ulang rencana…")}
            </p>
          )}
          {error && (
            <p role="alert" className="rounded-lg border border-avoid/40 bg-avoid/5 px-3 py-1.5 text-[12px] text-avoid">
              {error}
            </p>
          )}
        </div>

        <div className="border-t border-hairline px-3.5 py-2.5">
          <div className="mb-2 flex flex-wrap gap-1.5">
            {suggestions.map((s) => (
              <button
                key={s}
                type="button"
                disabled={busy || IS_FIXTURE}
                onClick={() => void revise(s)}
                className="rounded-full border border-hairline bg-canvas px-2.5 py-0.5 text-[11px] text-ink-2 transition-colors hover:border-strong hover:text-ink disabled:opacity-50"
              >
                {s}
              </button>
            ))}
          </div>
          <form onSubmit={handleSubmit} className="flex items-end gap-2">
            <textarea
              value={text}
              onChange={(e) => setText(e.target.value)}
              onKeyDown={handleKey}
              rows={2}
              maxLength={1000}
              disabled={busy || IS_FIXTURE}
              placeholder={bi("e.g. set capital to Rp80M and add a competitor analysis", "mis. ubah modal jadi 80 juta dan tambahkan analisis kompetitor")}
              aria-label={bi("Revision instruction", "Instruksi revisi")}
              className="min-h-[44px] flex-1 resize-none rounded-lg border border-hairline bg-canvas px-2.5 py-1.5 text-[12.5px] text-ink placeholder:text-ink-3 focus:border-strong focus:outline-none disabled:opacity-60"
            />
            <button
              type="submit"
              disabled={busy || !text.trim() || IS_FIXTURE}
              aria-label={bi("Send revision", "Kirim revisi")}
              className="inline-flex size-9 shrink-0 items-center justify-center rounded-lg border border-strong bg-signal text-ink transition-colors hover:bg-signal-dark hover:text-surface disabled:opacity-50"
            >
              {busy ? <Loader2 aria-hidden size={14} className="animate-spin" /> : <Send aria-hidden size={14} />}
            </button>
          </form>
          {IS_FIXTURE && (
            <p className="mt-1.5 text-[11px] text-warn-text">
              {bi("AI revisions need live city data.", "Revisi AI butuh mode data kota live.")}
            </p>
          )}
        </div>

        <div className="border-t border-hairline px-3.5 py-2.5">
          <div className="mb-1.5 flex items-center justify-between gap-2">
            <p className="mono-label text-[9.5px] text-ink-3">{bi("Sections in the PDF", "Bagian dalam PDF")}</p>
            <button
              type="button"
              onClick={onUndo}
              disabled={!canUndo || busy}
              className="inline-flex h-6 items-center gap-1 rounded-md px-1.5 text-[11px] text-ink-3 transition-colors hover:bg-subtle hover:text-ink disabled:opacity-40"
            >
              <RotateCcw aria-hidden size={11} />
              {bi("Undo", "Batalkan")}
            </button>
          </div>
          <ul className="grid grid-cols-2 gap-x-2 gap-y-1">
            {DOC_SECTIONS.map((id) => {
              const available = hasContent[id] !== false;
              return (
                <li key={id}>
                  <label
                    className={cx(
                      "flex items-center gap-1.5 text-[11.5px]",
                      available ? "cursor-pointer text-ink-2" : "cursor-not-allowed text-ink-3",
                    )}
                    title={
                      available
                        ? undefined
                        : id === "strategy"
                          ? bi("Ask the AI for a strategy first", "Minta AI menyusun strategi dulu")
                          : bi("No content for this section yet", "Belum ada isi untuk bagian ini")
                    }
                  >
                    <input
                      type="checkbox"
                      checked={sections[id] && available}
                      disabled={!available || busy}
                      onChange={(e) => toggle(id, e.target.checked)}
                      className="size-3.5 accent-[var(--color-ink,#161513)]"
                    />
                    {SECTION_LABELS[id][locale]}
                  </label>
                </li>
              );
            })}
          </ul>
          <p className="mt-2 truncate font-mono text-[10.5px] text-ink-3" title={`${fileName}.pdf`}>
            {bi("File:", "Nama file:")} {fileName}.pdf
          </p>
        </div>
      </div>
    </aside>
  );
}
