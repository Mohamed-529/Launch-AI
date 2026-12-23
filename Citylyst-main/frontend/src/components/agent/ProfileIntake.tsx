"use client";

import { Chip } from "@/components/blueprint/primitives";
import { formatIdr } from "@/lib/format";
import { SKILL_LABELS, type Locale } from "@/lib/i18n";
import { useI18n } from "@/lib/useI18n";
import { useWorkspaceStore } from "@/stores/useWorkspaceStore";
import type { RiskTolerance, TimeAvailability, UserProfile } from "@/types/citylyst";

const SKILL_IDS = ["cooking", "retail", "service", "health", "admin", "beauty", "teaching"] as const;

const TIMES: { id: TimeAvailability; en: string; idLabel: string }[] = [
  { id: "full_time", en: "Full-time", idLabel: "Penuh waktu" },
  { id: "part_time", en: "Part-time", idLabel: "Paruh waktu" },
  { id: "passive", en: "Passive", idLabel: "Pasif" },
];

const RISKS: { id: RiskTolerance; en: string; idLabel: string }[] = [
  { id: "low", en: "Play it safe", idLabel: "Main aman" },
  { id: "medium", en: "Balanced", idLabel: "Seimbang" },
  { id: "high", en: "Higher upside", idLabel: "Potensi tinggi" },
];

/** Default payback when none is chosen; mirrors `engine.PAYBACK_MONTHS`. */
const DEFAULT_PAYBACK = 18;
const PAYBACKS = [12, 18, 24, 36];
const INCOMES = [3_000_000, 5_000_000, 8_000_000];

function Group({ legend, hint, children }: { legend: string; hint?: string; children: React.ReactNode }) {
  return (
    <fieldset>
      <legend className="mono-label text-ink-3">{legend}</legend>
      <div className="mt-1.5 flex flex-wrap gap-1.5">{children}</div>
      {hint && <p className="mt-1 text-[11.5px] leading-snug text-ink-3">{hint}</p>}
    </fieldset>
  );
}

/**
 * Quick questions that turn a location score into a personal fit and a
 * personal break-even. Inline and optional: it never blocks the map or the run.
 * None of these answers changes Feasibility or Gap — they filter, order by
 * risk, and set the break-even inputs.
 */
export function ProfileIntake() {
  const profile = useWorkspaceStore((s) => s.profile);
  const home = useWorkspaceStore((s) => s.home);
  const toggleSkill = useWorkspaceStore((s) => s.toggleSkill);
  const setTime = useWorkspaceStore((s) => s.setTime);
  const setRisk = useWorkspaceStore((s) => s.setRisk);
  const toggleAsset = useWorkspaceStore((s) => s.toggleAsset);
  const setPaybackMonths = useWorkspaceStore((s) => s.setPaybackMonths);
  const setIncomeTarget = useWorkspaceStore((s) => s.setIncomeTarget);
  const { locale, t, bi } = useI18n();
  const ownsSpace = profile.assets?.includes("owns_space") ?? false;

  return (
    <div className="space-y-3">
      <Group legend={t("composer.profileSkills")}>
        {SKILL_IDS.map((id) => (
          <Chip key={id} pressed={profile.skills.includes(id)} onClick={() => toggleSkill(id)}>
            {locale === "id" ? SKILL_LABELS[id].id : SKILL_LABELS[id].en}
          </Chip>
        ))}
      </Group>
      <Group legend={t("composer.profileTime")}>
        {TIMES.map((time) => (
          <Chip
            key={time.id}
            pressed={profile.time === time.id}
            onClick={() => setTime(profile.time === time.id ? null : time.id)}
          >
            {locale === "id" ? time.idLabel : time.en}
          </Chip>
        ))}
      </Group>
      <Group
        legend={t("composer.profileRisk")}
        hint={
          profile.risk === "low"
            ? bi("Focuses on safer areas with reliable local data.", "Fokus pada area aman dengan data lokal yang lebih lengkap.")
            : profile.risk === "medium"
              ? bi("Uses typical numbers from similar neighborhoods.", "Menggunakan angka median dari lingkungan yang serupa.")
              : profile.risk === "high"
                ? bi("Includes higher-upside leads based on area averages.", "Menampilkan peluang potensi tinggi berbasis rata-rata area.")
                : undefined
        }
      >
        {RISKS.map((risk) => (
          <Chip
            key={risk.id}
            pressed={profile.risk === risk.id}
            onClick={() => setRisk(profile.risk === risk.id ? null : risk.id)}
          >
            {locale === "id" ? risk.idLabel : risk.en}
          </Chip>
        ))}
      </Group>
      <Group
        legend={t("composer.profileSpace")}
        hint={
          ownsSpace
            ? home
              ? bi("Rent is Rp0 in every figure. Spots away from your pin say what renting there would add.", "Sewa Rp0 di semua hitungan. Titik di luar pinmu diberi catatan berapa kalau harus menyewa.")
              : bi("Rent is Rp0 in every figure.", "Sewa Rp0 di semua hitungan.")
            : profile.monthly_rent_idr
              ? bi(`Using your rent: ${formatIdr(profile.monthly_rent_idr)} a month.`, `Memakai sewamu: ${formatIdr(profile.monthly_rent_idr)} per bulan.`)
              : undefined
        }
      >
        <Chip pressed={ownsSpace} onClick={() => toggleAsset("owns_space")}>
          {t("composer.ownsSpace")}
        </Chip>
      </Group>
      <Group
        legend={t("composer.profilePayback")}
        hint={profile.payback_months ? undefined : bi(`Default ${DEFAULT_PAYBACK} months.`, `Bawaan ${DEFAULT_PAYBACK} bulan.`)}
      >
        {PAYBACKS.map((months) => (
          <Chip
            key={months}
            pressed={profile.payback_months === months}
            onClick={() => setPaybackMonths(profile.payback_months === months ? null : months)}
          >
            {t("composer.months", { n: months })}
          </Chip>
        ))}
      </Group>
      <Group
        legend={t("composer.profileIncome")}
        hint={profile.income_target_idr ? t("composer.incomeAdded") : t("composer.incomeUnset")}
      >
        {INCOMES.map((idr) => (
          <Chip
            key={idr}
            pressed={profile.income_target_idr === idr}
            onClick={() => setIncomeTarget(profile.income_target_idr === idr ? null : idr)}
          >
            {formatIdr(idr)}
          </Chip>
        ))}
      </Group>
    </div>
  );
}

export function profileSummary(profile: UserProfile, locale: Locale = "en"): string {
  const parts: string[] = [];
  if (profile.skills.length > 0) {
    parts.push(
      profile.skills
        .map((id) => (SKILL_LABELS[id] ? (locale === "id" ? SKILL_LABELS[id].id : SKILL_LABELS[id].en) : id))
        .join(", "),
    );
  }
  if (profile.time) {
    const item = TIMES.find((t) => t.id === profile.time)!;
    parts.push(locale === "id" ? item.idLabel : item.en);
  }
  if (profile.risk) {
    const item = RISKS.find((r) => r.id === profile.risk)!;
    parts.push(locale === "id" ? item.idLabel : item.en);
  }
  if (profile.assets?.includes("owns_space")) parts.push(locale === "id" ? "Tempat sendiri" : "Own space");
  else if (profile.monthly_rent_idr) {
    parts.push(locale === "id" ? `Sewa ${formatIdr(profile.monthly_rent_idr)}/bln` : `Rent ${formatIdr(profile.monthly_rent_idr)}/mo`);
  }
  if (profile.payback_months) {
    parts.push(locale === "id" ? `Balik modal ${profile.payback_months} bln` : `${profile.payback_months} mo payback`);
  }
  if (profile.income_target_idr) {
    parts.push(
      locale === "id"
        ? `Target ${formatIdr(profile.income_target_idr)}/bln`
        : `${formatIdr(profile.income_target_idr)}/mo goal`,
    );
  }
  return parts.join(" · ");
}
