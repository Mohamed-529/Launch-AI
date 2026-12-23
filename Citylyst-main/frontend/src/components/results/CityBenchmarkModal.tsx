"use client";

import { useEffect, useRef, useState } from "react";
import { ArrowRight, Globe2, MessageSquare, ShieldAlert, X } from "lucide-react";
import { Button, FixtureBadge, MonoLabel, cx } from "@/components/blueprint/primitives";
import { IS_FIXTURE, api } from "@/lib/api/client";
import { cityMeta, currentCity, switchCity } from "@/lib/city";
import { formatInr, formatInt, formatTypical } from "@/lib/format";
import { localizeCompareCitiesNote } from "@/lib/i18nData";
import { useI18n } from "@/lib/useI18n";
import { useWorkspaceStore } from "@/stores/useWorkspaceStore";
import type { BusinessType, CompareCitiesResponse } from "@/types/launchgrid";

/**
 * Side-by-side Cross-City Benchmark modal (Chennai vs. Bengaluru vs. Hyderabad).
 * Uses identical budget, profile, and ranking basis across every built region.
 */
export function CityBenchmarkModal({ businessTypes }: { businessTypes: BusinessType[] }) {
  const open = useWorkspaceStore((s) => s.cityBenchmarkOpen);
  const setOpen = useWorkspaceStore((s) => s.setCityBenchmarkOpen);
  const budgetInr = useWorkspaceStore((s) => s.budgetInr);
  const profile = useWorkspaceStore((s) => s.profile);
  const sendDiscussion = useWorkspaceStore((s) => s.sendDiscussion);

  const [businessId, setBusinessId] = useState<string>("");
  const [data, setData] = useState<CompareCitiesResponse | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const dialogRef = useRef<HTMLDialogElement>(null);
  const activeCity = currentCity();
  const { locale, t, bizName, bizShort } = useI18n();

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (open && !dialog.open) dialog.showModal();
    if (!open && dialog.open) dialog.close();
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const ctrl = new AbortController();
    setLoading(true);
    setError(null);
    api
      .compareCities(
        {
          business_id: businessId || undefined,
          budget_inr: budgetInr,
          profile,
        },
        ctrl.signal,
      )
      .then((res) => {
        if (!ctrl.signal.aborted) setData(res);
      })
      .catch((err) => {
        if (!ctrl.signal.aborted && !(err instanceof DOMException && err.name === "AbortError")) {
          setError(
            "Could not compare cities right now. Try again.",
          );
        }
      })
      .finally(() => {
        if (!ctrl.signal.aborted) setLoading(false);
      });
    return () => ctrl.abort();
  }, [open, businessId, budgetInr, profile]);

  return (
    <dialog
      ref={dialogRef}
      onClose={() => setOpen(false)}
      onClick={(event) => {
        if (event.target === dialogRef.current) setOpen(false);
      }}
      aria-labelledby="city-benchmark-title"
      className="m-auto w-[min(860px,calc(100vw-1.5rem))] max-w-none border border-strong bg-surface p-0 text-ink shadow-float backdrop:bg-ink/35"
    >
      {open && (
        <div className="max-h-[min(86dvh,760px)] overflow-y-auto">
          <header className="sticky top-0 z-10 flex items-center gap-2 border-b border-hairline bg-surface px-4 py-3">
            <Globe2 aria-hidden size={16} strokeWidth={1.75} className="text-blueprint" />
            <h2 id="city-benchmark-title" className="text-[16px] font-semibold tracking-tight">
              {t("modal.benchmarkTitle")}
            </h2>
            {IS_FIXTURE && <FixtureBadge locale={locale} />}
            <span className="mono-label ml-1 hidden text-ink-3 sm:inline">
              {"Budget:"} {formatInr(budgetInr)}
            </span>
            <button
              type="button"
              onClick={() => setOpen(false)}
              aria-label={"Close city comparison"}
              className="-mr-1.5 ml-auto flex size-8 items-center justify-center rounded-bp text-ink-2 hover:bg-subtle hover:text-ink"
            >
              <X aria-hidden size={16} strokeWidth={1.5} />
            </button>
          </header>

          <div className="space-y-4 px-4 py-4">
            <div className="flex flex-wrap items-center gap-2 border border-hairline bg-canvas p-2.5">
              <label htmlFor="city-bench-biz" className="mono-label text-ink-3">
                {"Scope"}
              </label>
              <select
                id="city-bench-biz"
                value={businessId}
                onChange={(e) => setBusinessId(e.target.value)}
                className="h-8 rounded-bp border border-hairline bg-surface px-2 text-[12.5px] text-ink focus:border-strong"
              >
                <option value="">
                  {`All businesses within ${formatInr(budgetInr)}`}
                </option>
                {businessTypes.map((b) => (
                  <option key={b.id} value={b.id}>
                    {bizName(b.id, b.name)}
                  </option>
                ))}
              </select>
              <Button
                size="sm"
                variant="secondary"
                className="ml-auto"
                onClick={() => {
                  setOpen(false);
                  const chosen = businessTypes.find((b) => b.id === businessId);
                  void sendDiscussion(
                    businessId
                      ? `Compare cities for opening a ${chosen?.short_name ?? businessId} with my budget.`
                      : "Compare Chennai vs Bengaluru for my current budget and risk tolerance.",
                  );
                }}
              >
                <MessageSquare aria-hidden size={12} />
                {"Ask advisor"}
              </Button>
            </div>

            {loading && !data && (
              <p className="mono-label bp-pulse text-ink-3">
                {"Scoring every built city…"}
              </p>
            )}
            {error && <p className="text-[13px] text-avoid">{error}</p>}

            {data && (
              <>
                <div className="grid gap-3 md:grid-cols-3">
                  {data.cities.map((row) => {
                    const isCurrent = row.city_id === activeCity;
                    const limited = row.readiness !== "ready";
                    const lead = row.top_lead;
                    return (
                      <article
                        key={row.city_id}
                        className={cx(
                          "flex flex-col border p-3.5",
                          isCurrent ? "border-strong bg-signal-soft/45" : "border-hairline bg-surface",
                        )}
                      >
                        <div className="flex items-start justify-between gap-2">
                          <div>
                            <h3 className="text-[15px] font-semibold text-ink">{row.city_name}</h3>
                            <p className="font-mono text-[10.5px] text-ink-3">
                              {formatInt(row.population)} {"pop"} · {formatInt(row.cell_count)}{" "}
                              {"H3 cells"}
                            </p>
                          </div>
                          <span
                            className={cx(
                              "mono-label shrink-0 rounded-[2px] px-1.5 py-0.5 text-[9.5px] font-semibold",
                              limited ? "bg-warn/20 text-warn-text" : "bg-fit/15 text-fit",
                            )}
                          >
                            {limited ? t("nav.limitedData") : t("nav.ready")}
                          </span>
                        </div>

                        <div className="mt-3 grid grid-cols-2 gap-2 border-y border-hairline py-2">
                          <div>
                            <MonoLabel as="p">{"Open cells"}</MonoLabel>
                            <p className="mt-0.5 font-mono text-[16px] font-semibold text-ink">
                              {formatInt(row.open_cells)}
                            </p>
                          </div>
                          <div>
                            <MonoLabel as="p">{"Service deserts"}</MonoLabel>
                            <p className="mt-0.5 font-mono text-[16px] font-semibold text-ink">
                              {formatInt(row.desert_cells)}
                            </p>
                          </div>
                        </div>

                        <div className="mt-3 flex-1">
                          <MonoLabel as="p">{"Strongest lead"}</MonoLabel>
                          {lead ? (
                            <>
                              <p className="mt-1 text-[13.5px] font-semibold leading-snug text-ink">
                                {bizName(lead.business_id, lead.business_name)}
                              </p>
                              <p className="text-[12px] text-ink-2">{lead.area_name}</p>
                              <dl className="mt-2 space-y-0.5 font-mono text-[11.5px]">
                                <div className="flex justify-between">
                                  <dt className="text-ink-3">
                                    {"Here / similar areas"}
                                  </dt>
                                  <dd className="font-semibold text-ink">
                                    {formatInt(lead.existing_count)} / {formatTypical(lead.expected_count)}
                                  </dd>
                                </div>
                                <div className="flex justify-between">
                                  <dt className="text-ink-3">{t("results.demand")}</dt>
                                  <dd className="text-ink">{lead.feasibility}/100</dd>
                                </div>
                                <div className="flex justify-between">
                                  <dt className="text-ink-3">{"Break-even"}</dt>
                                  <dd className="text-ink">
                                    {lead.required_customers_per_day} {"cust/day"}
                                  </dd>
                                </div>
                              </dl>
                            </>
                          ) : (
                            <p className="mt-1 text-[12px] text-ink-3">
                              {"No qualifying lead for these filters."}
                            </p>
                          )}
                        </div>

                        <div className="mt-3 pt-2">
                          {isCurrent ? (
                            <span className="mono-label inline-flex h-8 w-full items-center justify-center rounded-bp border border-strong bg-ink text-surface">
                              {`Viewing ${cityMeta(row.city_id).label}`}
                            </span>
                          ) : (
                            <Button
                              size="sm"
                              variant="secondary"
                              className="w-full justify-center"
                              onClick={() => switchCity(row.city_id)}
                            >
                              {`Switch to ${cityMeta(row.city_id).label}`}
                              <ArrowRight aria-hidden size={12} />
                            </Button>
                          )}
                        </div>
                      </article>
                    );
                  })}
                </div>

                <p className="flex items-start gap-1.5 text-[11.5px] leading-snug text-ink-2">
                  <ShieldAlert aria-hidden size={13} className="mt-0.5 shrink-0 text-ink-3" />
                  <span>{localizeCompareCitiesNote(data.note, locale)}</span>
                </p>
              </>
            )}
          </div>
        </div>
      )}
    </dialog>
  );
}
