"use client";

import { Chip } from "@/components/blueprint/primitives";
import { formatInr } from "@/lib/format";
import { SKILL_LABELS, type Locale } from "@/lib/i18n";
import { useI18n } from "@/lib/useI18n";
import { useWorkspaceStore } from "@/stores/useWorkspaceStore";
import type { RiskTolerance, TimeAvailability, UserProfile } from "@/types/launchgrid";

const SKILL_IDS = ["cooking", "retail", "service", "health", "admin", "beauty", "teaching"] as const;

const TIMES: { id: TimeAvailability; en: string }[] = [
  { id: "full_time", en: "Full-time" },
  { id: "part_time", en: "Part-time" },
  { id: "passive", en: "Passive" },
];

const RISKS: { id: RiskTolerance; en: string }[] = [
  { id: "low", en: "Play it safe" },
  { id: "medium", en: "Balanced" },
  { id: "high", en: "Higher upside" },
];

/** Default payback when none is chosen; mirrors `engine.PAYBACK_MONTHS`. */
const DEFAULT_PAYBACK = 18;
const PAYBACKS = [12, 18, 24, 36];
const INCOMES = [40_000, 75_000, 120_000];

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
  const { t } = useI18n();
  const ownsSpace = profile.assets?.includes("owns_space") ?? false;

  return (
    <div className="space-y-3">
      <Group legend={t("composer.profileSkills")}>
        {SKILL_IDS.map((id) => (
          <Chip key={id} pressed={profile.skills.includes(id)} onClick={() => toggleSkill(id)}>
            {SKILL_LABELS[id].en}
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
            {time.en}
          </Chip>
        ))}
      </Group>
      <Group
        legend={t("composer.profileRisk")}
        hint={
          profile.risk === "low"
            ? "Focuses on safer areas with reliable local data."
            : profile.risk === "medium"
              ? "Uses typical numbers from similar neighborhoods."
              : profile.risk === "high"
                ? "Includes higher-upside leads based on area averages."
                : undefined
        }
      >
        {RISKS.map((risk) => (
          <Chip
            key={risk.id}
            pressed={profile.risk === risk.id}
            onClick={() => setRisk(profile.risk === risk.id ? null : risk.id)}
          >
            {risk.en}
          </Chip>
        ))}
      </Group>
      <Group
        legend={t("composer.profileSpace")}
        hint={
          ownsSpace
            ? home
              ? "Rent is ₹0 in every figure. Spots away from your pin say what renting there would add."
              : "Rent is ₹0 in every figure."
            : profile.monthly_rent_inr
              ? `Using your rent: ${formatInr(profile.monthly_rent_inr)} a month.`
              : undefined
        }
      >
        <Chip pressed={ownsSpace} onClick={() => toggleAsset("owns_space")}>
          {t("composer.ownsSpace")}
        </Chip>
      </Group>
      <Group
        legend={t("composer.profilePayback")}
        hint={profile.payback_months ? undefined : `Default ${DEFAULT_PAYBACK} months.`}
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
        hint={profile.income_target_inr ? t("composer.incomeAdded") : t("composer.incomeUnset")}
      >
        {INCOMES.map((inr) => (
          <Chip
            key={inr}
            pressed={profile.income_target_inr === inr}
            onClick={() => setIncomeTarget(profile.income_target_inr === inr ? null : inr)}
          >
            {formatInr(inr)}
          </Chip>
        ))}
      </Group>
    </div>
  );
}

export function profileSummary(profile: UserProfile, _locale: Locale = "en"): string {
  const parts: string[] = [];
  if (profile.skills.length > 0) {
    parts.push(
      profile.skills
        .map((id) => (SKILL_LABELS[id] ? SKILL_LABELS[id].en : id))
        .join(", "),
    );
  }
  if (profile.time) {
    const item = TIMES.find((t) => t.id === profile.time)!;
    parts.push(item.en);
  }
  if (profile.risk) {
    const item = RISKS.find((r) => r.id === profile.risk)!;
    parts.push(item.en);
  }
  if (profile.assets?.includes("owns_space")) parts.push("Own space");
  else if (profile.monthly_rent_inr) {
    parts.push(`Rent ${formatInr(profile.monthly_rent_inr)}/mo`);
  }
  if (profile.payback_months) {
    parts.push(`${profile.payback_months} mo payback`);
  }
  if (profile.income_target_inr) {
    parts.push(`${formatInr(profile.income_target_inr)}/mo goal`);
  }
  return parts.join(" · ");
}
