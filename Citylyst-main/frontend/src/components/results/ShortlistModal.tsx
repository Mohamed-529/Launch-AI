"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { Bookmark, ClipboardCheck, FileText, GitCompareArrows, MapPin, Trash2, X } from "lucide-react";
import { Button, FixtureBadge, MonoLabel, cx } from "@/components/blueprint/primitives";
import { IS_FIXTURE } from "@/lib/api/client";
import { currentCity } from "@/lib/city";
import { prepareBlueprintUrl } from "@/lib/exportBlueprint";
import { formatIdr } from "@/lib/format";
import { localizePermitRisk } from "@/lib/i18n";
import { roomLabel } from "@/lib/ranking";
import { spotFigures } from "@/lib/spotFigures";
import { useI18n } from "@/lib/useI18n";
import { useWorkspaceStore } from "@/stores/useWorkspaceStore";
import type { ShortlistEntry } from "@/types/citylyst";

/**
 * Saved Spots comparison modal.
 * Lets users keep favorite candidates across searches, compare numbers at a glance,
 * and print a 30-Day Launch Plan PDF.
 */
export function ShortlistModal() {
  const router = useRouter();
  const open = useWorkspaceStore((s) => s.shortlistOpen);
  const setOpen = useWorkspaceStore((s) => s.setShortlistOpen);
  const shortlist = useWorkspaceStore((s) => s.shortlist);
  const removeShortlist = useWorkspaceStore((s) => s.removeShortlist);
  const selectRecommendation = useWorkspaceStore((s) => s.selectRecommendation);
  const openCompare = useWorkspaceStore((s) => s.openCompare);
  const fieldFindings = useWorkspaceStore((s) => s.fieldFindings);
  const breakEvenOverrides = useWorkspaceStore((s) => s.breakEvenOverrides);
  const calibrationResults = useWorkspaceStore((s) => s.calibrationResults);

  const dialogRef = useRef<HTMLDialogElement>(null);
  const [exportingKey, setExportingKey] = useState<string | null>(null);
  const { locale, t, bi, bizName } = useI18n();

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (open && !dialog.open) dialog.showModal();
    if (!open && dialog.open) dialog.close();
  }, [open]);

  const activeCity = currentCity();
  const sameCity = shortlist.filter((e) => e.city === activeCity);

  async function handleExport(entry: ShortlistEntry) {
    setExportingKey(entry.spotKey);
    try {
      const url = await prepareBlueprintUrl(entry.item, {
        city: entry.city,
        rankingBasis: entry.rankingBasis,
      });
      setOpen(false);
      router.push(url);
    } finally {
      setExportingKey(null);
    }
  }

  return (
    <dialog
      ref={dialogRef}
      onClose={() => setOpen(false)}
      onClick={(event) => {
        if (event.target === dialogRef.current) setOpen(false);
      }}
      aria-labelledby="shortlist-title"
      className="m-auto w-[min(920px,calc(100vw-1.5rem))] max-w-none border border-strong bg-surface p-0 text-ink shadow-float backdrop:bg-ink/35"
    >
      {open && (
        <div className="max-h-[min(86dvh,780px)] overflow-y-auto">
          <header className="sticky top-0 z-10 flex items-center gap-2 border-b border-hairline bg-surface px-4 py-3">
            <Bookmark aria-hidden size={16} strokeWidth={1.75} className="text-signal-text" />
            <h2 id="shortlist-title" className="text-[16px] font-semibold tracking-tight">
              {bi(`Saved locations (${shortlist.length})`, `Daftar lokasi tersimpan (${shortlist.length})`)}
            </h2>
            {IS_FIXTURE && <FixtureBadge locale={locale} />}
            <div className="ml-auto flex items-center gap-2">
              {sameCity.length >= 2 && (
                <Button
                  size="sm"
                  variant="secondary"
                  onClick={() => {
                    setOpen(false);
                    openCompare(sameCity[0].item, sameCity[1].item);
                  }}
                >
                  <GitCompareArrows aria-hidden size={12} />
                  {bi("Compare top 2", "Bandingkan 2 teratas")}
                </Button>
              )}
              <button
                type="button"
                onClick={() => setOpen(false)}
                aria-label={t("modal.close")}
                className="-mr-1.5 flex size-8 items-center justify-center rounded-bp text-ink-2 hover:bg-subtle hover:text-ink"
              >
                <X aria-hidden size={16} strokeWidth={1.5} />
              </button>
            </div>
          </header>

          <div className="px-4 py-4">
            {shortlist.length === 0 ? (
              <div className="border border-dashed border-hairline bg-canvas p-6 text-center">
                <p className="text-[14px] font-medium text-ink">
                  {bi("No saved locations yet", "Belum ada lokasi yang disimpan")}
                </p>
                <p className="mt-1 text-[12.5px] text-ink-2">{t("modal.shortlistEmpty")}</p>
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full min-w-[680px] border-collapse text-left">
                  <thead>
                    <tr className="border-b border-strong">
                      <th className="pb-2 pr-3"><MonoLabel>{bi("Spot & business", "Lokasi & usaha")}</MonoLabel></th>
                      <th className="pb-2 px-2"><MonoLabel>{t("results.demand")}</MonoLabel></th>
                      <th className="pb-2 px-2"><MonoLabel>{bi("Index", "Indeks")}</MonoLabel></th>
                      <th className="pb-2 px-2"><MonoLabel>{bi("Rivals", "Pesaing")}</MonoLabel></th>
                      <th className="pb-2 px-2"><MonoLabel>{bi("Field check", "Status survei")}</MonoLabel></th>
                      <th className="pb-2 px-2"><MonoLabel>{bi("Target / day", "Target / hari")}</MonoLabel></th>
                      <th className="pb-2 px-2"><MonoLabel>{bi("Permit", "Izin")}</MonoLabel></th>
                      <th className="pb-2 pl-2 text-right"><MonoLabel>{bi("Actions", "Aksi")}</MonoLabel></th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-hairline">
                    {shortlist.map((entry) => {
                      const findings = fieldFindings[entry.spotKey];
                      const overrides = breakEvenOverrides[entry.spotKey];
                      const figures = spotFigures(entry.item, { overrides, findings, basis: entry.rankingBasis, locale });
                      const cal = figures.calibration && (calibrationResults[entry.spotKey] ?? figures.calibration);
                      const inActiveCity = entry.city === activeCity;
                      const displayName = bizName(entry.item.business_id, entry.item.business_name);

                      return (
                        <tr key={entry.spotKey} className="align-top">
                          <td className="py-3 pr-3">
                            <p className="text-[13.5px] font-semibold leading-tight text-ink">{displayName}</p>
                            <p className="text-[12px] text-ink-2">
                              {entry.item.area_name}, {entry.cityLabel}
                            </p>
                          </td>
                          <td className="py-3 px-2 font-mono text-[13px] font-medium text-ink">
                            {figures.demand}/100
                          </td>
                          <td className="py-3 px-2 font-mono text-[13px] font-medium text-ink">{figures.index ?? "—"}</td>
                          <td className="py-3 px-2 text-[12.5px]">
                            <span className={cx("font-medium", figures.room === "crowded" ? "text-avoid" : "text-ink")}>
                              {roomLabel(figures.room, locale, true)}
                            </span>
                            <span className="block font-mono text-[10.5px] text-ink-3">
                              {figures.existing} {bi("here", "di sini")}
                            </span>
                          </td>
                          <td className="py-3 px-2">
                            {cal ? (
                              <span
                                className={cx(
                                  "mono-label inline-block rounded-[2px] px-1.5 py-0.5 font-semibold",
                                  cal.verdict === "go"
                                    ? "bg-fit text-surface"
                                    : cal.verdict === "reconsider"
                                      ? "bg-avoid text-surface"
                                      : "bg-warn text-surface",
                                )}
                              >
                                {cal.verdict === "reconsider"
                                  ? bi("HOLD", "TAHAN")
                                  : cal.verdict === "go"
                                    ? bi("GO", "LANJUT")
                                    : bi("CARE", "HATI-HATI")}
                              </span>
                            ) : (
                              <span className="mono-label inline-block rounded-[2px] border border-hairline bg-canvas px-1.5 py-0.5 text-ink-3">
                                {bi("Not surveyed", "Belum disurvei")}
                              </span>
                            )}
                          </td>
                          <td className="py-3 px-2 font-mono text-[12.5px] text-ink">
                            <span className="font-semibold">
                              {figures.perDay}/{bi("day", "hari")}
                            </span>
                            <span className="block text-[10.5px] text-ink-3">
                              {bi("rent", "sewa")} {formatIdr(figures.inputs.monthly_rent_idr)}
                            </span>
                          </td>
                          <td className="py-3 px-2">
                            <p className="font-mono text-[12px] font-medium text-ink">
                              KBLI {entry.item.permit.kbli_code}
                            </p>
                            <p className="text-[11px] text-ink-2">
                              {localizePermitRisk(entry.item.permit.risk_level, locale)}
                            </p>
                          </td>
                          <td className="py-3 pl-2">
                            <div className="flex items-center justify-end gap-1">
                              {inActiveCity && (
                                <>
                                  <button
                                    type="button"
                                    title={bi("Open details on map", "Lihat rincian di peta")}
                                    onClick={() => {
                                      setOpen(false);
                                      selectRecommendation(entry.item, "overview");
                                    }}
                                    className="inline-flex h-7 items-center gap-1 rounded-bp border border-hairline px-2 text-[11.5px] text-ink-2 hover:border-strong hover:text-ink"
                                  >
                                    <MapPin aria-hidden size={11} />
                                    {bi("View", "Lihat")}
                                  </button>
                                  <button
                                    type="button"
                                    title={bi("Open field check", "Buka survei lapangan")}
                                    onClick={() => {
                                      setOpen(false);
                                      selectRecommendation(entry.item, "verify");
                                    }}
                                    className="inline-flex h-7 items-center gap-1 rounded-bp border border-hairline px-2 text-[11.5px] text-ink-2 hover:border-strong hover:text-ink"
                                  >
                                    <ClipboardCheck aria-hidden size={11} />
                                    {bi("Survey", "Survei")}
                                  </button>
                                </>
                              )}
                              <button
                                type="button"
                                disabled={exportingKey === entry.spotKey}
                                onClick={() => void handleExport(entry)}
                                title={bi("Print Survey & 30-Day Launch Plan (PDF)", "Cetak Panduan Survei & Rencana 30 Hari (PDF)")}
                                className="inline-flex h-7 items-center gap-1 rounded-bp border border-strong bg-signal px-2 text-[11.5px] font-medium text-ink hover:bg-signal-dark hover:text-surface disabled:opacity-50"
                              >
                                <FileText aria-hidden size={11} />
                                {bi("Print", "Cetak")}
                              </button>
                              <button
                                type="button"
                                aria-label={bi(
                                  `Remove ${displayName} in ${entry.item.area_name} from saved list`,
                                  `Hapus ${displayName} di ${entry.item.area_name} dari daftar tersimpan`,
                                )}
                                onClick={() => removeShortlist(entry.spotKey)}
                                className="flex size-7 items-center justify-center rounded-bp text-ink-3 hover:bg-subtle hover:text-avoid"
                              >
                                <Trash2 aria-hidden size={13} />
                              </button>
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
            <p className="mt-3 text-[11.5px] text-ink-3">
              {bi(
                "Saved spots, budget adjustments, and field survey notes are stored locally on this device — no login required.",
                "Lokasi tersimpan, pengaturan modal, dan catatan survei disimpan otomatis di perangkat ini — tanpa perlu login.",
              )}
            </p>
          </div>
        </div>
      )}
    </dialog>
  );
}
