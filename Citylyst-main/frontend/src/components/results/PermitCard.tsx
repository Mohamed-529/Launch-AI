"use client";

import { ArrowUpRight, MapPinOff } from "lucide-react";
import { cx } from "@/components/blueprint/primitives";
import { IS_FIXTURE } from "@/lib/api/client";
import { localizeLicenseSummary, localizeSpecialRequirement } from "@/lib/i18nData";
import { useI18n } from "@/lib/useI18n";
import type { PermitRiskLevel, RecommendationItem, ZoningStatus } from "@/types/citylyst";

const RISK_META: Record<
  PermitRiskLevel,
  { en: string; id: string; step: number; needsEn: string; needsId: string }
> = {
  low: { en: "Low", id: "Rendah", step: 1, needsEn: "NIB only", needsId: "Cukup NIB" },
  medium_low: {
    en: "Medium-low",
    id: "Menengah rendah",
    step: 2,
    needsEn: "NIB + self-declared standard",
    needsId: "NIB + Sertifikat Standar mandiri",
  },
  medium_high: {
    en: "Medium-high",
    id: "Menengah tinggi",
    step: 3,
    needsEn: "NIB + verified standard",
    needsId: "NIB + Sertifikat Standar terverifikasi",
  },
  high: { en: "High", id: "Tinggi", step: 4, needsEn: "NIB + full permit", needsId: "NIB + Izin penuh" },
};

const ZONING_META: Record<ZoningStatus, { titleEn: string; titleId: string; bodyEn: string; bodyId: string }> = {
  allowed: {
    titleEn: "Zoning: allowed",
    titleId: "Zonasi: diizinkan",
    bodyEn: "The local spatial plan (RDTR) permits this business activity here.",
    bodyId: "Rencana Detail Tata Ruang (RDTR) mengizinkan kegiatan usaha ini di lokasi tersebut.",
  },
  restricted: {
    titleEn: "Zoning: restricted",
    titleId: "Zonasi: dibatasi",
    bodyEn: "The local spatial plan (RDTR) limits or forbids this business activity here.",
    bodyId: "Rencana Detail Tata Ruang (RDTR) membatasi atau melarang usaha ini di lokasi tersebut.",
  },
  not_available: {
    titleEn: "Zoning map not available here",
    titleId: "Peta zonasi belum tersedia di sini",
    bodyEn:
      "No digital zoning map (RDTR) was found for this spot, so we will not guess. Check the official map before signing a lease.",
    bodyId:
      "Peta zonasi digital (RDTR) belum tersedia untuk titik ini, jadi kami tidak menebak. Cek langsung di peta resmi sebelum tanda tangan sewa.",
  },
};

/** Licensing and zoning for Indonesia's risk-based OSS system, with local terms explained inline. */
export function PermitCard({ permit }: { permit: RecommendationItem["permit"] }) {
  const { locale, bi } = useI18n();
  const risk = RISK_META[permit.risk_level];
  const zoning = ZONING_META[permit.zoning_status];
  const riskLabel = locale === "id" ? risk.id : risk.en;
  // A low-risk code still needs its sector permit: "NIB only" next to a listed licence would be wrong.
  const extraPermit = permit.risk_level === "low" && permit.special_requirements.some((r) => r.tag);
  const riskNeeds = extraPermit
    ? bi("NIB + the permit below", "NIB + izin di bawah")
    : locale === "id"
      ? risk.needsId
      : risk.needsEn;

  return (
    <div className="space-y-2.5">
      <div className="flex items-start gap-3">
        <div className="shrink-0 border border-strong px-2 py-1 text-center">
          <p className="mono-label text-ink-3">KBLI 2025</p>
          <p className="font-mono text-[17px] font-semibold leading-tight text-ink">{permit.kbli_code}</p>
        </div>
        <div className="min-w-0">
          <p className="text-[13px] font-medium leading-snug text-ink">{permit.kbli_title}</p>
          <p className="mt-0.5 text-[11.5px] leading-snug text-ink-3">
            {permit.kbli_2020_code
              ? bi(
                  `The business code to register with. Older guides show ${permit.kbli_2020_code} (KBLI 2020); OSS replaced it in June 2026.`,
                  `Kode usaha untuk mendaftar NIB. Panduan lama masih menulis ${permit.kbli_2020_code} (KBLI 2020); OSS menggantinya sejak Juni 2026.`,
                )
              : bi(
                  "The business code to register with on OSS.",
                  "Kode usaha untuk mendaftar NIB di OSS.",
                )}
          </p>
        </div>
      </div>

      <div>
        <div className="flex items-baseline justify-between gap-2">
          <p className="mono-label text-ink-3">{bi("Permit level (OSS-RBA)", "Tingkat izin (OSS-RBA)")}</p>
          <p className="font-mono text-[12px] text-ink">
            {riskLabel} · {riskNeeds}
          </p>
        </div>
        <div
          className="mt-1 grid grid-cols-4 gap-0.5"
          role="img"
          aria-label={bi(`Risk tier ${risk.step} of 4: ${riskLabel}`, `Tingkat risiko ${risk.step} dari 4: ${riskLabel}`)}
        >
          {[1, 2, 3, 4].map((step) => (
            <span key={step} className={cx("h-1.5", step <= risk.step ? "bg-ink" : "bg-subtle")} />
          ))}
        </div>
        <p className="mt-1.5 text-[12.5px] leading-snug text-ink-2">
          {extraPermit
            ? bi(
                "Low risk: the NIB is issued straight away, but you still need the permit listed below before you open.",
                "Risiko rendah: NIB langsung terbit, tapi kamu tetap perlu izin di bawah ini sebelum buka.",
              )
            : localizeLicenseSummary(permit.license_summary, permit.risk_level, locale)}
        </p>
        <p className="mt-0.5 text-[11.5px] leading-snug text-ink-3">
          {bi(
            "NIB is the free business ID number issued by OSS, the national licensing site. This permit level is our draft; OSS shows the final one when you register.",
            "NIB adalah Nomor Induk Berusaha gratis dari OSS, situs perizinan nasional. Tingkat izin ini masih draf kami; OSS menampilkan yang final saat kamu mendaftar.",
          )}
        </p>
      </div>

      {permit.special_requirements.length > 0 && (
        <div>
          <p className="mono-label text-ink-3">{bi("Special requirements", "Persyaratan khusus")}</p>
          <ul className="mt-1 space-y-1">
            {permit.special_requirements.map((requirement) => (
              <li key={requirement.text} className="flex gap-1.5 text-[12.5px] leading-snug text-ink-2">
                <span aria-hidden className="mt-[7px] size-1 shrink-0 bg-warn" />
                <span>
                  {localizeSpecialRequirement(requirement.text, locale)}
                  {requirement.source_url && (
                    <>
                      {" "}
                      <a
                        href={requirement.source_url}
                        target="_blank"
                        rel="noreferrer"
                        className="whitespace-nowrap text-blueprint underline underline-offset-2"
                      >
                        {bi("regulation ↗", "regulasi ↗")}
                      </a>
                    </>
                  )}
                </span>
              </li>
            ))}
          </ul>
        </div>
      )}

      <div className="border border-dashed border-hairline bg-canvas p-2.5">
        <p className="flex items-center gap-1.5 text-[12.5px] font-medium text-ink">
          <MapPinOff aria-hidden size={14} strokeWidth={1.5} className="text-ink-3" />
          {locale === "id" ? zoning.titleId : zoning.titleEn}
        </p>
        <p className="mt-1 text-[12px] leading-snug text-ink-2">{locale === "id" ? zoning.bodyId : zoning.bodyEn}</p>
        <a
          href={permit.gistaru_url}
          target="_blank"
          rel="noreferrer"
          className="mt-1.5 inline-flex min-h-7 items-center gap-1 text-[12.5px] font-medium text-blueprint underline underline-offset-2"
        >
          {bi("Check on GISTARU, the official zoning map", "Cek di GISTARU, peta zonasi resmi")}
          <ArrowUpRight aria-hidden size={13} strokeWidth={1.5} />
        </a>
      </div>

      {IS_FIXTURE && (
        <p className="text-[11.5px] leading-snug text-warn-text">
          {bi(
            "Fixture licensing table: codes and tiers are drafts. Verify them on OSS before relying on them.",
            "Tabel izin contoh: kode dan tingkat risiko masih draf. Verifikasi langsung di oss.go.id sebelum dipakai.",
          )}
        </p>
      )}
    </div>
  );
}
