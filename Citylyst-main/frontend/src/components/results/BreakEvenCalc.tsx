"use client";

import { useId, useMemo, useState } from "react";
import { AlertTriangle, CheckCircle2, ChevronDown, RotateCcw, ShieldAlert, SlidersHorizontal } from "lucide-react";
import { MonoLabel, SourceTag, cx } from "@/components/blueprint/primitives";
import { requiredCustomers, type BreakEvenInputs } from "@/lib/breakEven";
import { mergeBreakEvenInputs } from "@/lib/calibration";
import { computeFinancialStress, defaultCapitalAllocation } from "@/lib/financialStress";
import { formatDecimal, formatDistance, formatInr, formatInt, formatPct, formatUsdApprox } from "@/lib/format";
import { staffRoleLabel } from "@/lib/i18n";
import { useI18n } from "@/lib/useI18n";
import { useWorkspaceStore } from "@/stores/useWorkspaceStore";
import type { CapitalAllocationOverrides, Locale } from "@/types/launchgrid";

type SliderKey =
  | "monthly_rent_inr"
  | "avg_ticket_inr"
  | "gross_margin_pct"
  | "payback_months"
  | "owner_income_inr"
  | "staff_monthly_inr"
  | "other_monthly_costs_inr";

interface SliderConfig {
  key: SliderKey;
  tier: "core" | "advanced";
  min: number;
  max: number;
  step: number;
  format: (value: number, locale: Locale) => string;
  hint?: (value: number, locale: Locale) => string | null;
}

const SLIDERS: SliderConfig[] = [
  {
    key: "monthly_rent_inr",
    tier: "core",
    min: 0,
    max: 200_000,
    step: 2_500,
    format: (v) => formatInr(v),
    hint: (v) =>
      v > 0
        ? `= ${formatInr(v * 12)} a year · ${formatUsdApprox(v)}`
        : null,
  },
  {
    key: "avg_ticket_inr",
    tier: "core",
    min: 50,
    max: 3_000,
    step: 25,
    format: (v) => formatInr(v, { compact: false }),
    hint: (v) => formatUsdApprox(v),
  },
  {
    key: "owner_income_inr",
    tier: "core",
    min: 0,
    max: 250_000,
    step: 5_000,
    format: (v) => (v > 0 ? formatInr(v) : "None"),
    hint: (v) =>
      v > 0
        ? formatUsdApprox(v)
        : "Break-even only",
  },
  {
    key: "staff_monthly_inr",
    tier: "advanced",
    min: 0,
    max: 200_000,
    step: 2_000,
    format: (v) => (v > 0 ? formatInr(v) : "No staff"),
  },
  {
    key: "other_monthly_costs_inr",
    tier: "advanced",
    min: 0,
    max: 150_000,
    step: 2_000,
    format: (v) => formatInr(v),
  },
  {
    key: "gross_margin_pct",
    tier: "advanced",
    min: 5,
    max: 80,
    step: 1,
    format: (v) => `${v}%`,
  },
  {
    key: "payback_months",
    tier: "advanced",
    min: 6,
    max: 48,
    step: 1,
    format: (v) => `${v} months`,
  },
];

function AssumptionSlider({
  config,
  label,
  value,
  source,
  locale,
  onChange,
}: {
  config: SliderConfig;
  label: string;
  value: number;
  source: string;
  locale: Locale;
  onChange: (value: number) => void;
}) {
  const id = useId();
  const clamped = Math.min(config.max, Math.max(config.min, value));
  const hint = config.hint?.(value, locale);

  return (
    <div>
      <div className="flex items-center gap-2">
        <label htmlFor={id} className="min-w-0 flex-1 truncate text-[12.5px] font-medium text-ink-2">
          {label}
        </label>
        <SourceTag source={source} locale={locale} />
        <output htmlFor={id} className="shrink-0 font-mono text-[12.5px] font-semibold text-ink">
          {config.format(value, locale)}
        </output>
      </div>
      <input
        id={id}
        type="range"
        min={config.min}
        max={config.max}
        step={config.step}
        value={clamped}
        onChange={(event) => onChange(Number(event.target.value))}
        aria-valuetext={config.format(value, locale)}
        className="bp-range"
        style={{ ["--fill" as string]: `${((clamped - config.min) / (config.max - config.min)) * 100}%` }}
      />
      {hint && <p className="-mt-0.5 text-right text-[10.5px] text-ink-3">{hint}</p>}
    </div>
  );
}

/**
 * Reverse break-even: how many customers a day this business would *need*.
 * Core everyday sliders show first; margin/payback and the 3-scenario budget split
 * stay cleanly collapsible so everyday users aren't hit by 8 sliders at once.
 */
export function BreakEvenCalc({
  defaults,
  catchmentRadiusM,
  spotKey,
  businessId = "generic",
  budgetInr,
}: {
  defaults: BreakEvenInputs;
  catchmentRadiusM: number;
  spotKey?: string;
  businessId?: string;
  /** What the person can spend; the part this business does not use is shown, not lost. */
  budgetInr?: number;
}) {
  const [localInputs, setLocalInputs] = useState<BreakEvenInputs>(defaults);
  const [localAlloc, setLocalAlloc] = useState<CapitalAllocationOverrides>({});
  const [advancedOpen, setAdvancedOpen] = useState(false);
  const [stressOpen, setStressOpen] = useState(false);
  const { locale, t } = useI18n();

  const sliderLabels: Record<SliderKey, string> = {
    monthly_rent_inr: "Monthly rent",
    avg_ticket_inr: "Avg. spend per customer",
    gross_margin_pct: "Profit margin per sale",
    payback_months: "Time to earn back capital",
    owner_income_inr: "Your monthly take-home",
    staff_monthly_inr: "Staff wages / month",
    other_monthly_costs_inr: "Utilities & supplies / month",
  };

  const storedOverrides = useWorkspaceStore((s) => (spotKey ? s.breakEvenOverrides[spotKey] : undefined));
  const storedAlloc = useWorkspaceStore((s) => (spotKey ? s.capitalAllocations[spotKey] : undefined));
  const fieldRent = useWorkspaceStore((s) => (spotKey ? s.fieldFindings[spotKey]?.actual_monthly_rent_inr : undefined));
  const setBreakEvenOverride = useWorkspaceStore((s) => s.setBreakEvenOverride);
  const resetBreakEvenOverrides = useWorkspaceStore((s) => s.resetBreakEvenOverrides);
  const setCapitalAllocation = useWorkspaceStore((s) => s.setCapitalAllocation);
  const resetCapitalAllocation = useWorkspaceStore((s) => s.resetCapitalAllocation);
  const updateFieldFindings = useWorkspaceStore((s) => s.updateFieldFindings);
  const applyRentEverywhere = useWorkspaceStore((s) => s.applyRentEverywhere);

  const inputs = useMemo(
    () => (spotKey ? mergeBreakEvenInputs(defaults, storedOverrides, fieldRent) : localInputs),
    [spotKey, defaults, storedOverrides, fieldRent, localInputs],
  );
  const activeAlloc = spotKey ? storedAlloc : localAlloc;
  const result = useMemo(() => requiredCustomers(inputs), [inputs]);
  const stress = useMemo(
    () => computeFinancialStress(inputs, businessId, activeAlloc),
    [inputs, businessId, activeAlloc],
  );
  const allocDefaults = useMemo(
    () => defaultCapitalAllocation(businessId, inputs.initial_capital_inr, inputs.monthly_rent_inr),
    [businessId, inputs.initial_capital_inr, inputs.monthly_rent_inr],
  );
  const allocChanged =
    (activeAlloc?.lease_deposit_inr !== undefined && activeAlloc.lease_deposit_inr !== allocDefaults.lease_deposit_inr) ||
    (activeAlloc?.equipment_fitout_inr !== undefined &&
      activeAlloc.equipment_fitout_inr !== allocDefaults.equipment_fitout_inr) ||
    (activeAlloc?.initial_stock_inr !== undefined && activeAlloc.initial_stock_inr !== allocDefaults.initial_stock_inr);

  const meta = inputs.assumptions_meta;
  const value = (source: BreakEvenInputs, key: SliderKey): number => source[key] ?? 0;
  const changed = SLIDERS.some((slider) => value(inputs, slider.key) !== value(defaults, slider.key));

  const coreSliders = SLIDERS.filter((s) => s.tier === "core");
  const advancedSliders = SLIDERS.filter((s) => s.tier === "advanced");

  function updateAlloc(key: keyof CapitalAllocationOverrides, nextValue: number) {
    if (!spotKey) {
      setLocalAlloc((current) => ({ ...current, [key]: nextValue }));
      return;
    }
    setCapitalAllocation(spotKey, { [key]: nextValue });
  }

  function handleResetAlloc() {
    if (!spotKey) {
      setLocalAlloc({});
      return;
    }
    resetCapitalAllocation(spotKey);
  }

  function updateSlider(key: SliderKey, nextValue: number) {
    if (!spotKey) {
      setLocalInputs((current) => ({ ...current, [key]: nextValue }));
      return;
    }
    if (key === "monthly_rent_inr" && fieldRent !== undefined && fieldRent !== null) {
      updateFieldFindings(spotKey, { actual_monthly_rent_inr: nextValue });
    } else {
      setBreakEvenOverride(spotKey, { [key]: nextValue });
    }
  }

  function handleReset() {
    if (!spotKey) {
      setLocalInputs(defaults);
      return;
    }
    resetBreakEvenOverrides(spotKey);
    if (fieldRent !== undefined && fieldRent !== null) {
      updateFieldFindings(spotKey, { actual_monthly_rent_inr: null });
    }
  }

  const income = inputs.owner_income_inr ?? 0;
  const staffCount = inputs.staff_count ?? 0;
  const unusedBudget = budgetInr !== undefined ? budgetInr - inputs.initial_capital_inr : 0;
  const rentIsMine = Boolean(spotKey) && inputs.monthly_rent_inr !== defaults.monthly_rent_inr;
  const shareWidth = Math.min(100, result.sharePct * 20);
  const hasResidents = inputs.catchment_population > 0;
  const purpose = (
    <>
      {"to pay back "}
      <span className="font-mono text-ink">{formatInr(inputs.initial_capital_inr)}</span> {"in "}
      <span className="font-mono text-ink">
        {inputs.payback_months} {"months"}
      </span>
      {income > 0 && (
        <>
          {" "}
          {"and pay you "}
          <span className="font-mono text-ink">{formatInr(income)}</span> {"a month"}
        </>
      )}
    </>
  );

  return (
    <div className="space-y-3.5">
      {/* Hero customer target */}
      <div className="border border-strong bg-surface p-3.5">
        <p className="mono-label text-ink-3">{"Minimum daily target"}</p>
        <p className="mt-1 flex items-baseline gap-2 font-mono leading-none" aria-live="polite">
          <span className="text-[38px] font-semibold tracking-tight text-ink">{formatInt(Math.ceil(result.perDay))}</span>
          <span className="text-[13px] text-ink-2">{t("be.customersPerDay")}</span>
        </p>
        {hasResidents ? (
          <>
            <p className="mt-2 text-[13px] leading-snug text-ink-2">
              {"Only "}{" "}
              <span className="font-mono font-medium text-ink">{formatPct(result.sharePct, 2)}</span>{" "}
              {"of the "}
              <span className="font-mono text-ink">{formatInt(inputs.catchment_population)}</span>{" "}
              {"residents within "}
              {formatDistance(catchmentRadiusM)} {"each open day "}
              {purpose}.
            </p>
            <div
              className="mt-2.5"
              role="img"
              aria-label={`${formatPct(result.sharePct, 2)} of nearby residents`}
            >
              <div className="relative h-1.5 bg-subtle">
                <span className="absolute inset-y-0 left-0 bg-signal" style={{ width: `${shareWidth}%` }} />
              </div>
              <div className="mt-0.5 flex justify-between font-mono text-[10px] text-ink-3">
                <span>0%</span>
                <span>{"share of nearby residents"}</span>
                <span>5%+</span>
              </div>
            </div>
          </>
        ) : (
          <p className="mt-2 text-[13px] leading-snug text-ink-2">
            {"Needed every open day "}
            {purpose}.{" "}
            {`No residents are mapped within ${formatDistance(catchmentRadiusM)}, so customers would come from workers or passing traffic.`}
          </p>
        )}
        <p className="mt-2 text-[11.5px] leading-snug text-ink-3">
          {"Slide the estimates below to match your real rent and price. This is a break-even target, not a sales forecast."}
        </p>
      </div>

      {/* What a month costs, line by line */}
      <dl className="border border-hairline bg-surface px-3 py-2.5 text-[12.5px]">
        <div className="flex items-baseline justify-between gap-2 font-semibold text-ink">
          <dt>{"Costs every month"}</dt>
          <dd className="font-mono">{formatInr(stress.monthlyOperatingBurnInr)}</dd>
        </div>
        {[
          {
            label: "Rent",
            inr: inputs.monthly_rent_inr,
            note: inputs.monthly_rent_inr === 0 ? "own premises" : "",
          },
          {
            label: "Staff wages",
            inr: inputs.staff_monthly_inr ?? 0,
            note:
              (inputs.staff_monthly_inr ?? 0) === 0
                ? "you run it yourself"
                : meta.staff_monthly_inr === "user adjusted" || !staffCount
                  ? ""
                  : `${staffCount} ${staffRoleLabel(inputs.staff_role, "en")}, minimum wage`,
          },
          { label: "Utilities & supplies", inr: inputs.other_monthly_costs_inr, note: "" },
          {
            label: "Your own income",
            inr: income,
            note: income === 0 ? "not included yet, set it below" : "",
          },
        ].map((row) => (
          <div key={row.label} className="mt-1 flex items-baseline justify-between gap-2 text-ink-2">
            <dt className="min-w-0">
              {row.label}
              {row.note && <span className="text-[11px] text-ink-3"> ({row.note})</span>}
            </dt>
            <dd className="shrink-0 font-mono text-[12px]">{formatInr(row.inr)}</dd>
          </div>
        ))}
      </dl>

      {/* 3 Core Everyday Sliders */}
      <div className="space-y-2.5">
        <div className="flex items-center justify-between gap-2">
          <p className="text-[12.5px] font-semibold text-ink">
            {"Adjust your main numbers"}
          </p>
          {changed && (
            <button
              type="button"
              onClick={handleReset}
              className="inline-flex h-6 items-center gap-1 rounded-bp border border-hairline px-2 text-[11.5px] text-ink-2 hover:border-strong hover:text-ink"
            >
              <RotateCcw aria-hidden size={10} strokeWidth={1.75} />
              {"Reset"}
            </button>
          )}
        </div>
        {coreSliders.map((slider) => (
          <AssumptionSlider
            key={slider.key}
            config={slider}
            label={sliderLabels[slider.key]}
            value={value(inputs, slider.key)}
            source={meta[slider.key] ?? "assumption"}
            locale={locale}
            onChange={(nextValue) => updateSlider(slider.key, nextValue)}
          />
        ))}
        {rentIsMine && (
          <button
            type="button"
            onClick={() => applyRentEverywhere(inputs.monthly_rent_inr)}
            className="w-full rounded-bp border border-hairline bg-surface px-2.5 py-1.5 text-left text-[12px] font-medium text-blueprint hover:border-blueprint"
          >
            {inputs.monthly_rent_inr === 0
              ? "I own my premises: use no rent for every spot"
              : `Use this rent (${formatInr(inputs.monthly_rent_inr)}) for every spot`}
          </button>
        )}
      </div>

      {/* Collapsible Advanced Assumptions */}
      <div className="border border-hairline bg-surface">
        <button
          type="button"
          onClick={() => setAdvancedOpen((v) => !v)}
          aria-expanded={advancedOpen}
          className="flex w-full items-center gap-2 px-3 py-2 text-left"
        >
          <SlidersHorizontal aria-hidden size={13} strokeWidth={1.75} className="shrink-0 text-ink-3" />
          <span className="min-w-0 flex-1">
            <span className="block text-[12.5px] font-medium text-ink">
              {"Wages, margin & payback time"}
            </span>
            <span className="block font-mono text-[10.5px] text-ink-3">
              {`Margin ${inputs.gross_margin_pct}% · Payback ${inputs.payback_months} mo · ${inputs.open_days_per_month} days/mo`}
            </span>
          </span>
          <ChevronDown
            aria-hidden
            size={14}
            className={cx("shrink-0 text-ink-3 transition-transform duration-200 ease-bp", advancedOpen && "rotate-180")}
          />
        </button>

        {advancedOpen && (
          <div className="space-y-3 border-t border-hairline px-3 py-3">
            {advancedSliders.map((slider) => (
              <AssumptionSlider
                key={slider.key}
                config={slider}
                label={sliderLabels[slider.key]}
                value={value(inputs, slider.key)}
                source={meta[slider.key] ?? "assumption"}
                locale={locale}
                onChange={(nextValue) => updateSlider(slider.key, nextValue)}
              />
            ))}

            <dl className="space-y-1 border-t border-hairline pt-2.5">
              {[
                { label: "Starting capital", value: formatInr(inputs.initial_capital_inr), source: meta.initial_capital_inr },
                { label: "Open days / month", value: String(inputs.open_days_per_month), source: meta.open_days_per_month },
                {
                  label: "Nearby residents",
                  value: hasResidents ? formatInt(inputs.catchment_population) : "none",
                  source: meta.catchment_population,
                },
              ].map((row) => (
                <div key={row.label} className="flex items-center gap-2">
                  <dt className="min-w-[7.5rem] flex-1 truncate text-[12px] text-ink-2">{row.label}</dt>
                  <dd className="flex min-w-0 justify-end">
                    <SourceTag source={row.source ?? "assumption"} locale={locale} />
                  </dd>
                  <dd className="w-[76px] shrink-0 text-right font-mono text-[12px] text-ink">{row.value}</dd>
                </div>
              ))}
            </dl>
            <p className="text-[11px] leading-relaxed text-ink-3">
              {"Formula: (monthly costs + capital payback) ÷ profit per customer ÷ open days"}
            </p>
          </div>
        )}
      </div>

      {unusedBudget > 0 && (
        <p className="border border-hairline bg-surface px-3 py-2 text-[12.5px] leading-snug text-ink-2">
          {`This business usually starts with up to ${formatInr(inputs.initial_capital_inr)}, so ${formatInr(unusedBudget)} of your ${formatInr(budgetInr ?? 0)} is not used here. Keep it as cash (about ${formatDecimal(unusedBudget / Math.max(stress.monthlyOperatingBurnInr, 1))} months of costs), or look at businesses that need more capital.`}
        </p>
      )}

      {/* Collapsible 3-Scenario Tough-Month Check & Budget Split */}
      <div className="border border-hairline bg-canvas">
        <button
          type="button"
          onClick={() => setStressOpen((v) => !v)}
          aria-expanded={stressOpen}
          className="flex w-full items-center gap-2 px-3 py-2.5 text-left"
        >
          <span className="min-w-0 flex-1">
            <span className="block text-[12.5px] font-semibold text-ink">{t("be.stressToggle")}</span>
            <span className="block text-[11px] text-ink-3">{t("be.stressSubtitle")}</span>
          </span>
          <span
            className={cx(
              "mono-label shrink-0 rounded-[2px] px-1.5 py-0.5 text-[9.5px] font-semibold",
              stress.allocation.status === "healthy"
                ? "bg-fit/15 text-fit"
                : stress.allocation.status === "tight"
                  ? "bg-warn/20 text-warn-text"
                  : "bg-avoid/15 text-avoid",
            )}
          >
            {stress.allocation.workingCapitalInr < 0
              ? "Over budget"
              : `${formatDecimal(stress.allocation.runwayMonths)} ${t("be.monthsShort")} ${"cushion"}`}
          </span>
          <ChevronDown
            aria-hidden
            size={14}
            className={cx("shrink-0 text-ink-3 transition-transform duration-200 ease-bp", stressOpen && "rotate-180")}
          />
        </button>

        {stressOpen && (
          <div className="space-y-3.5 border-t border-hairline px-3 py-3">
            {/* 3-Scenario table */}
            <div>
              <p className="mono-label text-ink-3">{"What if things start slow?"}</p>
              <ul className="mt-1.5 divide-y divide-hairline border border-hairline bg-surface">
                {stress.scenarios.map((sc) => {
                  const scLabel =
                    sc.label;
                  const scDetail =
                    sc.detail;
                  return (
                    <li key={sc.id} className="flex items-start justify-between gap-2 px-2.5 py-2">
                      <div className="min-w-0">
                        <p className="text-[12px] font-medium text-ink">{scLabel}</p>
                        <p className="text-[11px] leading-snug text-ink-3">{scDetail}</p>
                      </div>
                      <div className="shrink-0 text-right font-mono">
                        <p className="text-[13px] font-semibold text-ink">
                          {sc.customersPerDay}/{"day"}
                        </p>
                        <p className={cx("text-[10px]", sc.deltaPerDay > 0 ? "text-warn-text" : "text-ink-3")}>
                          {sc.deltaPerDay > 0 ? `+${sc.deltaPerDay}/${"day"}` : "normal"}
                        </p>
                      </div>
                    </li>
                  );
                })}
              </ul>
              <p className="mt-1.5 text-[11px] leading-snug text-ink-2">
                {"Shortfall if the first 3 months sell half:"}{" "}
                <span className="font-mono font-semibold text-ink">{formatInr(stress.rampShortfall3MoInr)}</span>.
              </p>
            </div>

            {/* Budget Split */}
            <div className="border-t border-hairline pt-3">
              <div className="flex items-center justify-between gap-2">
                <MonoLabel>{t("be.capexTitle")}</MonoLabel>
                {allocChanged && (
                  <button
                    type="button"
                    onClick={handleResetAlloc}
                    className="inline-flex items-center gap-1 text-[11px] text-ink-3 hover:text-ink"
                  >
                    <RotateCcw aria-hidden size={10} />
                    {"Reset"}
                  </button>
                )}
              </div>

              {(() => {
                const cap = Math.max(1, stress.allocation.totalCapitalInr);
                const pct = (v: number) => `${Math.min(100, Math.max(0, (v / cap) * 100))}%`;
                const wc = Math.max(0, stress.allocation.workingCapitalInr);
                return (
                  <div className="mt-2">
                    <div className="flex h-2.5 w-full overflow-hidden border border-strong/40 bg-subtle">
                      <span className="h-full bg-ink" style={{ width: pct(stress.allocation.leaseDepositInr) }} title={t("be.leaseDeposit")} />
                      <span className="h-full bg-blueprint" style={{ width: pct(stress.allocation.equipmentFitoutInr) }} title={t("be.equipment")} />
                      <span className="h-full bg-signal" style={{ width: pct(stress.allocation.initialStockInr) }} title={t("be.initialStock")} />
                      <span
                        className={cx(
                          "h-full",
                          stress.allocation.status === "healthy"
                            ? "bg-fit"
                            : stress.allocation.status === "tight"
                              ? "bg-warn"
                              : "bg-avoid",
                        )}
                        style={{ width: pct(wc) }}
                        title={t("be.cashBuffer")}
                      />
                    </div>
                    <div className="mt-1 flex flex-wrap gap-x-2.5 gap-y-0.5 font-mono text-[9.5px] text-ink-3">
                      <span className="inline-flex items-center gap-1">
                        <span className="size-1.5 bg-ink" /> {"Lease"}
                      </span>
                      <span className="inline-flex items-center gap-1">
                        <span className="size-1.5 bg-blueprint" /> {"Equipment"}
                      </span>
                      <span className="inline-flex items-center gap-1">
                        <span className="size-1.5 bg-signal" /> {"Stock"}
                      </span>
                      <span className="inline-flex items-center gap-1">
                        <span className="size-1.5 bg-fit" /> {"Safety cash"}
                      </span>
                    </div>
                  </div>
                );
              })()}

              <div className="mt-2.5 space-y-2">
                {(
                  [
                    {
                      key: "lease_deposit_inr",
                      label: t("be.leaseDeposit"),
                      val: stress.allocation.leaseDepositInr,
                      edited: activeAlloc?.lease_deposit_inr !== undefined,
                    },
                    {
                      key: "equipment_fitout_inr",
                      label: t("be.equipment"),
                      val: stress.allocation.equipmentFitoutInr,
                      edited: activeAlloc?.equipment_fitout_inr !== undefined,
                    },
                    {
                      key: "initial_stock_inr",
                      label: t("be.initialStock"),
                      val: stress.allocation.initialStockInr,
                      edited: activeAlloc?.initial_stock_inr !== undefined,
                    },
                  ] as const
                ).map((item) => {
                  const maxVal = Math.max(200_000, inputs.initial_capital_inr);
                  const clamped = Math.min(maxVal, Math.max(0, item.val));
                  return (
                    <div key={item.key}>
                      <div className="flex items-center gap-1.5">
                        <span className="min-w-0 flex-1 truncate text-[12px] text-ink-2">{item.label}</span>
                        <SourceTag source={item.edited ? "user adjusted" : "assumption"} locale={locale} />
                        <span className="shrink-0 font-mono text-[12px] font-medium text-ink">
                          {formatInr(item.val)}
                        </span>
                      </div>
                      <input
                        type="range"
                        aria-label={item.label}
                        min={0}
                        max={maxVal}
                        step={10_000}
                        value={clamped}
                        onChange={(e) => updateAlloc(item.key, Number(e.target.value))}
                        className="bp-range"
                        style={{ ["--fill" as string]: `${(clamped / maxVal) * 100}%` }}
                      />
                    </div>
                  );
                })}
              </div>

              {/* Runway verdict box */}
              <div
                className={cx(
                  "mt-2.5 border p-2.5 text-[12px]",
                  stress.allocation.status === "healthy"
                    ? "border-fit/60 bg-fit/10"
                    : stress.allocation.status === "tight"
                      ? "border-warn/60 bg-warn/10"
                      : "border-avoid/60 bg-avoid/10",
                )}
              >
                <p className="flex items-center gap-1.5 font-semibold text-ink">
                  {stress.allocation.status === "healthy" ? (
                    <CheckCircle2 aria-hidden size={13} className="shrink-0 text-fit" />
                  ) : stress.allocation.status === "tight" ? (
                    <AlertTriangle aria-hidden size={13} className="shrink-0 text-warn-text" />
                  ) : (
                    <ShieldAlert aria-hidden size={13} className="shrink-0 text-avoid" />
                  )}
                  {stress.allocation.statusHeadline}
                </p>
                <p className="mt-1 text-[11.5px] leading-snug text-ink-2">
                  {stress.allocation.statusDetail}
                </p>
                <dl className="mt-2 grid grid-cols-2 gap-2 border-t border-strong/15 pt-1.5 font-mono text-[11px]">
                  <div>
                    <dt className="text-ink-3">{t("be.cashBuffer")}</dt>
                    <dd
                      className={cx(
                        "font-semibold",
                        stress.allocation.workingCapitalInr < 0 ? "text-avoid" : "text-ink",
                      )}
                    >
                      {stress.allocation.workingCapitalInr < 0
                        ? `−${formatInr(Math.abs(stress.allocation.workingCapitalInr))}`
                        : formatInr(stress.allocation.workingCapitalInr)}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-ink-3">{"Advised: 3 months of costs"}</dt>
                    <dd className="font-semibold text-ink">{formatInr(stress.allocation.recommendedBufferInr)}</dd>
                  </div>
                </dl>
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
