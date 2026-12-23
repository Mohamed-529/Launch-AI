"use client";

import { useId, useMemo, useState } from "react";
import { AlertTriangle, CheckCircle2, ChevronDown, RotateCcw, ShieldAlert, SlidersHorizontal } from "lucide-react";
import { MonoLabel, SourceTag, cx } from "@/components/blueprint/primitives";
import { requiredCustomers, type BreakEvenInputs } from "@/lib/breakEven";
import { mergeBreakEvenInputs } from "@/lib/calibration";
import { computeFinancialStress, defaultCapitalAllocation } from "@/lib/financialStress";
import { formatDecimal, formatDistance, formatIdr, formatInt, formatPct, formatUsdApprox } from "@/lib/format";
import { staffRoleLabel } from "@/lib/i18n";
import { useI18n } from "@/lib/useI18n";
import { useWorkspaceStore } from "@/stores/useWorkspaceStore";
import type { CapitalAllocationOverrides, Locale } from "@/types/citylyst";

type SliderKey =
  | "monthly_rent_idr"
  | "avg_ticket_idr"
  | "gross_margin_pct"
  | "payback_months"
  | "owner_income_idr"
  | "staff_monthly_idr"
  | "other_monthly_costs_idr";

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
    key: "monthly_rent_idr",
    tier: "core",
    min: 0,
    max: 15_000_000,
    step: 250_000,
    format: (v) => formatIdr(v),
    // Shops are usually rented by the year; the maths needs a month, so both are shown.
    hint: (v, locale) =>
      v > 0
        ? locale === "id"
          ? `= ${formatIdr(v * 12)} per tahun`
          : `= ${formatIdr(v * 12)} a year · ${formatUsdApprox(v)}`
        : null,
  },
  {
    key: "avg_ticket_idr",
    tier: "core",
    min: 5_000,
    max: 150_000,
    step: 1_000,
    format: (v) => formatIdr(v, { compact: false }),
    hint: (v, locale) => (locale === "en" ? formatUsdApprox(v) : null),
  },
  {
    key: "owner_income_idr",
    tier: "core",
    min: 0,
    max: 20_000_000,
    step: 250_000,
    format: (v, locale) => (v > 0 ? formatIdr(v) : locale === "id" ? "Belum diatur" : "None"),
    hint: (v, locale) =>
      v > 0
        ? locale === "en"
          ? formatUsdApprox(v)
          : null
        : locale === "id"
          ? "Hanya hitung titik impas"
          : "Break-even only",
  },
  {
    key: "staff_monthly_idr",
    tier: "advanced",
    min: 0,
    max: 30_000_000,
    step: 100_000,
    format: (v, locale) => (v > 0 ? formatIdr(v) : locale === "id" ? "Tanpa karyawan" : "No staff"),
  },
  {
    key: "other_monthly_costs_idr",
    tier: "advanced",
    min: 0,
    max: 15_000_000,
    step: 100_000,
    format: (v) => formatIdr(v),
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
    format: (v, locale) => `${v} ${locale === "id" ? "bulan" : "months"}`,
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
  budgetIdr,
}: {
  defaults: BreakEvenInputs;
  catchmentRadiusM: number;
  spotKey?: string;
  businessId?: string;
  /** What the person can spend; the part this business does not use is shown, not lost. */
  budgetIdr?: number;
}) {
  const [localInputs, setLocalInputs] = useState<BreakEvenInputs>(defaults);
  const [localAlloc, setLocalAlloc] = useState<CapitalAllocationOverrides>({});
  const [advancedOpen, setAdvancedOpen] = useState(false);
  const [stressOpen, setStressOpen] = useState(false);
  const { locale, t, bi } = useI18n();

  const sliderLabels: Record<SliderKey, string> = {
    monthly_rent_idr: bi("Monthly rent", "Sewa tempat / bulan"),
    avg_ticket_idr: bi("Avg. spend per customer", "Rata-rata belanja / pelanggan"),
    gross_margin_pct: bi("Profit margin per sale", "Keuntungan kotor per transaksi"),
    payback_months: bi("Time to earn back capital", "Target lama balik modal"),
    owner_income_idr: bi("Your monthly take-home", "Target penghasilanmu / bulan"),
    staff_monthly_idr: bi("Staff wages / month", "Gaji karyawan / bulan"),
    other_monthly_costs_idr: bi("Utilities & supplies / month", "Listrik, air & operasional / bulan"),
  };

  const storedOverrides = useWorkspaceStore((s) => (spotKey ? s.breakEvenOverrides[spotKey] : undefined));
  const storedAlloc = useWorkspaceStore((s) => (spotKey ? s.capitalAllocations[spotKey] : undefined));
  const fieldRent = useWorkspaceStore((s) => (spotKey ? s.fieldFindings[spotKey]?.actual_monthly_rent_idr : undefined));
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
    () => defaultCapitalAllocation(businessId, inputs.initial_capital_idr, inputs.monthly_rent_idr),
    [businessId, inputs.initial_capital_idr, inputs.monthly_rent_idr],
  );
  const allocChanged =
    (activeAlloc?.lease_deposit_idr !== undefined && activeAlloc.lease_deposit_idr !== allocDefaults.lease_deposit_idr) ||
    (activeAlloc?.equipment_fitout_idr !== undefined &&
      activeAlloc.equipment_fitout_idr !== allocDefaults.equipment_fitout_idr) ||
    (activeAlloc?.initial_stock_idr !== undefined && activeAlloc.initial_stock_idr !== allocDefaults.initial_stock_idr);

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
    if (key === "monthly_rent_idr" && fieldRent !== undefined && fieldRent !== null) {
      updateFieldFindings(spotKey, { actual_monthly_rent_idr: nextValue });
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
      updateFieldFindings(spotKey, { actual_monthly_rent_idr: null });
    }
  }

  const income = inputs.owner_income_idr ?? 0;
  const staffCount = inputs.staff_count ?? 0;
  const unusedBudget = budgetIdr !== undefined ? budgetIdr - inputs.initial_capital_idr : 0;
  const rentIsMine = Boolean(spotKey) && inputs.monthly_rent_idr !== defaults.monthly_rent_idr;
  const shareWidth = Math.min(100, result.sharePct * 20);
  const hasResidents = inputs.catchment_population > 0;
  const purpose = (
    <>
      {bi("to pay back ", "agar balik modal ")}
      <span className="font-mono text-ink">{formatIdr(inputs.initial_capital_idr)}</span> {bi("in ", "dalam ")}
      <span className="font-mono text-ink">
        {inputs.payback_months} {bi("months", "bulan")}
      </span>
      {income > 0 && (
        <>
          {" "}
          {bi("and pay you ", "plus penghasilan ")}
          <span className="font-mono text-ink">{formatIdr(income)}</span> {bi("a month", "per bulan")}
        </>
      )}
    </>
  );

  return (
    <div className="space-y-3.5">
      {/* Hero customer target */}
      <div className="border border-strong bg-surface p-3.5">
        <p className="mono-label text-ink-3">{bi("Minimum daily target", "Target minimal harian")}</p>
        <p className="mt-1 flex items-baseline gap-2 font-mono leading-none" aria-live="polite">
          <span className="text-[38px] font-semibold tracking-tight text-ink">{formatInt(Math.ceil(result.perDay))}</span>
          <span className="text-[13px] text-ink-2">{t("be.customersPerDay")}</span>
        </p>
        {hasResidents ? (
          <>
            <p className="mt-2 text-[13px] leading-snug text-ink-2">
              {bi("Only ", "Hanya sekitar ")}{" "}
              <span className="font-mono font-medium text-ink">{formatPct(result.sharePct, 2)}</span>{" "}
              {bi("of the ", "dari ")}
              <span className="font-mono text-ink">{formatInt(inputs.catchment_population)}</span>{" "}
              {bi("residents within ", "warga dalam radius ")}
              {formatDistance(catchmentRadiusM)} {bi("each open day ", "setiap hari buka ")}
              {purpose}.
            </p>
            <div
              className="mt-2.5"
              role="img"
              aria-label={bi(`${formatPct(result.sharePct, 2)} of nearby residents`, `${formatPct(result.sharePct, 2)} dari warga sekitar`)}
            >
              <div className="relative h-1.5 bg-subtle">
                <span className="absolute inset-y-0 left-0 bg-signal" style={{ width: `${shareWidth}%` }} />
              </div>
              <div className="mt-0.5 flex justify-between font-mono text-[10px] text-ink-3">
                <span>0%</span>
                <span>{bi("share of nearby residents", "porsi warga sekitar")}</span>
                <span>5%+</span>
              </div>
            </div>
          </>
        ) : (
          <p className="mt-2 text-[13px] leading-snug text-ink-2">
            {bi("Needed every open day ", "Dibutuhkan setiap hari buka ")}
            {purpose}.{" "}
            {bi(
              `No residents are mapped within ${formatDistance(catchmentRadiusM)}, so customers would come from workers or passing traffic.`,
              `Tidak ada penduduk tercatat dalam radius ${formatDistance(catchmentRadiusM)}, jadi pelanggan berasal dari pekerja atau lalu-lalang.`,
            )}
          </p>
        )}
        <p className="mt-2 text-[11.5px] leading-snug text-ink-3">
          {bi(
            "Slide the estimates below to match your real rent and price. This is a break-even target, not a sales forecast.",
            "Geser perkiraan di bawah sesuai harga sewa dan jualmu. Ini target impas, bukan ramalan omzet.",
          )}
        </p>
      </div>

      {/* What a month costs, line by line */}
      <dl className="border border-hairline bg-surface px-3 py-2.5 text-[12.5px]">
        <div className="flex items-baseline justify-between gap-2 font-semibold text-ink">
          <dt>{bi("Costs every month", "Biaya tiap bulan")}</dt>
          <dd className="font-mono">{formatIdr(stress.monthlyOperatingBurnIdr)}</dd>
        </div>
        {[
          {
            label: bi("Rent", "Sewa tempat"),
            idr: inputs.monthly_rent_idr,
            note: inputs.monthly_rent_idr === 0 ? bi("own premises", "tempat sendiri") : "",
          },
          {
            label: bi("Staff wages", "Gaji karyawan"),
            idr: inputs.staff_monthly_idr ?? 0,
            note:
              (inputs.staff_monthly_idr ?? 0) === 0
                ? bi("you run it yourself", "kamu jalankan sendiri")
                : meta.staff_monthly_idr === "user adjusted" || !staffCount
                  ? ""
                  : bi(`${staffCount} ${staffRoleLabel(inputs.staff_role, "en")}, minimum wage`, `${staffCount} ${staffRoleLabel(inputs.staff_role, "id")}, setara UMK`),
          },
          { label: bi("Utilities & supplies", "Listrik, air & operasional"), idr: inputs.other_monthly_costs_idr, note: "" },
          {
            label: bi("Your own income", "Penghasilanmu sendiri"),
            idr: income,
            note: income === 0 ? bi("not included yet, set it below", "belum dihitung, atur di bawah") : "",
          },
        ].map((row) => (
          <div key={row.label} className="mt-1 flex items-baseline justify-between gap-2 text-ink-2">
            <dt className="min-w-0">
              {row.label}
              {row.note && <span className="text-[11px] text-ink-3"> ({row.note})</span>}
            </dt>
            <dd className="shrink-0 font-mono text-[12px]">{formatIdr(row.idr)}</dd>
          </div>
        ))}
      </dl>

      {/* 3 Core Everyday Sliders */}
      <div className="space-y-2.5">
        <div className="flex items-center justify-between gap-2">
          <p className="text-[12.5px] font-semibold text-ink">
            {bi("Adjust your main numbers", "Sesuaikan angka utama")}
          </p>
          {changed && (
            <button
              type="button"
              onClick={handleReset}
              className="inline-flex h-6 items-center gap-1 rounded-bp border border-hairline px-2 text-[11.5px] text-ink-2 hover:border-strong hover:text-ink"
            >
              <RotateCcw aria-hidden size={10} strokeWidth={1.75} />
              {bi("Reset", "Atur ulang")}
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
            onClick={() => applyRentEverywhere(inputs.monthly_rent_idr)}
            className="w-full rounded-bp border border-hairline bg-surface px-2.5 py-1.5 text-left text-[12px] font-medium text-blueprint hover:border-blueprint"
          >
            {inputs.monthly_rent_idr === 0
              ? bi("I own my premises: use no rent for every spot", "Aku punya tempat sendiri: pakai sewa Rp0 di semua lokasi")
              : bi(
                  `Use this rent (${formatIdr(inputs.monthly_rent_idr)}) for every spot`,
                  `Pakai sewa ${formatIdr(inputs.monthly_rent_idr)} ini di semua lokasi`,
                )}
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
              {bi("Wages, margin & payback time", "Atur gaji, margin & tempo balik modal")}
            </span>
            <span className="block font-mono text-[10.5px] text-ink-3">
              {bi(
                `Margin ${inputs.gross_margin_pct}% · Payback ${inputs.payback_months} mo · ${inputs.open_days_per_month} days/mo`,
                `Margin ${inputs.gross_margin_pct}% · Balik modal ${inputs.payback_months} bln · ${inputs.open_days_per_month} hari/bln`,
              )}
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
                { label: bi("Starting capital", "Modal awal"), value: formatIdr(inputs.initial_capital_idr), source: meta.initial_capital_idr },
                { label: bi("Open days / month", "Hari buka / bulan"), value: String(inputs.open_days_per_month), source: meta.open_days_per_month },
                {
                  label: bi("Nearby residents", "Warga sekitar"),
                  value: hasResidents ? formatInt(inputs.catchment_population) : bi("none", "tidak ada"),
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
              {bi(
                "Formula: (monthly costs + capital payback) ÷ profit per customer ÷ open days",
                "Rumus: (biaya bulanan + cicilan balik modal) ÷ laba per pelanggan ÷ hari buka",
              )}
            </p>
          </div>
        )}
      </div>

      {unusedBudget > 0 && (
        <p className="border border-hairline bg-surface px-3 py-2 text-[12.5px] leading-snug text-ink-2">
          {bi(
            `This business usually starts with up to ${formatIdr(inputs.initial_capital_idr)}, so ${formatIdr(unusedBudget)} of your ${formatIdr(budgetIdr ?? 0)} is not used here. Keep it as cash (about ${formatDecimal(unusedBudget / Math.max(stress.monthlyOperatingBurnIdr, 1))} months of costs), or look at businesses that need more capital.`,
            `Usaha ini biasanya dimulai dengan modal sampai ${formatIdr(inputs.initial_capital_idr)}, jadi ${formatIdr(unusedBudget)} dari ${formatIdr(budgetIdr ?? 0)} belum terpakai. Simpan sebagai kas (sekitar ${formatDecimal(unusedBudget / Math.max(stress.monthlyOperatingBurnIdr, 1))} bulan biaya), atau lihat usaha yang butuh modal lebih besar.`,
          )}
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
            {stress.allocation.workingCapitalIdr < 0
              ? bi("Over budget", "Kurang modal")
              : `${formatDecimal(stress.allocation.runwayMonths)} ${t("be.monthsShort")} ${bi("cushion", "cadangan")}`}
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
              <p className="mono-label text-ink-3">{bi("What if things start slow?", "Simulasi jika kondisi berat")}</p>
              <ul className="mt-1.5 divide-y divide-hairline border border-hairline bg-surface">
                {stress.scenarios.map((sc) => {
                  const scLabel =
                    locale === "id"
                      ? sc.id === "base"
                        ? "Kondisi normal"
                        : sc.id === "rent_shock"
                          ? "Sewa naik +25%"
                          : sc.id === "cost_shock"
                            ? "Biaya operasional naik +25%"
                            : "3 bulan awal sepi (50%)"
                      : sc.label;
                  const scDetail =
                    locale === "id"
                      ? sc.id === "base"
                        ? "Sesuai sewa, harga jual, margin, dan target saat ini"
                        : sc.id === "rent_shock"
                          ? `Jika sewa bulanan naik ke ${formatIdr(Math.round(inputs.monthly_rent_idr * 1.25))}`
                          : sc.id === "cost_shock"
                            ? "Tempat sendiri tidak kena kenaikan sewa, jadi yang diuji listrik, air, dan perlengkapan"
                            : "Penjualan hanya 50% di 3 bulan pertama; kejar di sisa bulan"
                      : sc.detail;
                  return (
                    <li key={sc.id} className="flex items-start justify-between gap-2 px-2.5 py-2">
                      <div className="min-w-0">
                        <p className="text-[12px] font-medium text-ink">{scLabel}</p>
                        <p className="text-[11px] leading-snug text-ink-3">{scDetail}</p>
                      </div>
                      <div className="shrink-0 text-right font-mono">
                        <p className="text-[13px] font-semibold text-ink">
                          {sc.customersPerDay}/{bi("day", "hari")}
                        </p>
                        <p className={cx("text-[10px]", sc.deltaPerDay > 0 ? "text-warn-text" : "text-ink-3")}>
                          {sc.deltaPerDay > 0 ? `+${sc.deltaPerDay}/${bi("day", "hari")}` : bi("normal", "normal")}
                        </p>
                      </div>
                    </li>
                  );
                })}
              </ul>
              <p className="mt-1.5 text-[11px] leading-snug text-ink-2">
                {bi("Shortfall if the first 3 months sell half:", "Kekurangan kas kalau 3 bulan awal laku separuh:")}{" "}
                <span className="font-mono font-semibold text-ink">{formatIdr(stress.rampShortfall3MoIdr)}</span>.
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
                    {bi("Reset", "Atur ulang")}
                  </button>
                )}
              </div>

              {(() => {
                const cap = Math.max(1, stress.allocation.totalCapitalIdr);
                const pct = (v: number) => `${Math.min(100, Math.max(0, (v / cap) * 100))}%`;
                const wc = Math.max(0, stress.allocation.workingCapitalIdr);
                return (
                  <div className="mt-2">
                    <div className="flex h-2.5 w-full overflow-hidden border border-strong/40 bg-subtle">
                      <span className="h-full bg-ink" style={{ width: pct(stress.allocation.leaseDepositIdr) }} title={t("be.leaseDeposit")} />
                      <span className="h-full bg-blueprint" style={{ width: pct(stress.allocation.equipmentFitoutIdr) }} title={t("be.equipment")} />
                      <span className="h-full bg-signal" style={{ width: pct(stress.allocation.initialStockIdr) }} title={t("be.initialStock")} />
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
                        <span className="size-1.5 bg-ink" /> {bi("Lease", "DP sewa")}
                      </span>
                      <span className="inline-flex items-center gap-1">
                        <span className="size-1.5 bg-blueprint" /> {bi("Equipment", "Peralatan")}
                      </span>
                      <span className="inline-flex items-center gap-1">
                        <span className="size-1.5 bg-signal" /> {bi("Stock", "Stok awal")}
                      </span>
                      <span className="inline-flex items-center gap-1">
                        <span className="size-1.5 bg-fit" /> {bi("Safety cash", "Dana cadangan")}
                      </span>
                    </div>
                  </div>
                );
              })()}

              <div className="mt-2.5 space-y-2">
                {(
                  [
                    {
                      key: "lease_deposit_idr",
                      label: t("be.leaseDeposit"),
                      val: stress.allocation.leaseDepositIdr,
                      edited: activeAlloc?.lease_deposit_idr !== undefined,
                    },
                    {
                      key: "equipment_fitout_idr",
                      label: t("be.equipment"),
                      val: stress.allocation.equipmentFitoutIdr,
                      edited: activeAlloc?.equipment_fitout_idr !== undefined,
                    },
                    {
                      key: "initial_stock_idr",
                      label: t("be.initialStock"),
                      val: stress.allocation.initialStockIdr,
                      edited: activeAlloc?.initial_stock_idr !== undefined,
                    },
                  ] as const
                ).map((item) => {
                  const maxVal = Math.max(5_000_000, inputs.initial_capital_idr);
                  const clamped = Math.min(maxVal, Math.max(0, item.val));
                  return (
                    <div key={item.key}>
                      <div className="flex items-center gap-1.5">
                        <span className="min-w-0 flex-1 truncate text-[12px] text-ink-2">{item.label}</span>
                        <SourceTag source={item.edited ? "user adjusted" : "assumption"} locale={locale} />
                        <span className="shrink-0 font-mono text-[12px] font-medium text-ink">
                          {formatIdr(item.val)}
                        </span>
                      </div>
                      <input
                        type="range"
                        aria-label={item.label}
                        min={0}
                        max={maxVal}
                        step={250_000}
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
                  {locale === "id"
                    ? stress.allocation.status === "healthy"
                      ? "Dana cadangan sehat"
                      : stress.allocation.status === "tight"
                        ? "Dana cadangan agak tipis"
                        : stress.allocation.workingCapitalIdr < 0
                          ? "Biaya awal melebihi modal"
                          : "Dana operasional kurang aman"
                    : stress.allocation.statusHeadline}
                </p>
                <p className="mt-1 text-[11.5px] leading-snug text-ink-2">
                  {locale === "id"
                    ? stress.allocation.workingCapitalIdr < 0
                      ? `Total biaya awal melebihi modal sebesar ${formatIdr(Math.abs(stress.allocation.workingCapitalIdr))}. Kurangi DP sewa/peralatan atau tambah modal.`
                      : `Sisa dana cadangan ${formatIdr(stress.allocation.workingCapitalIdr)} cukup untuk sekitar ${formatDecimal(stress.allocation.runwayMonths)} bulan biaya tetap. Anjurannya 3 bulan: 3 × ${formatIdr(stress.monthlyOperatingBurnIdr)} = ${formatIdr(stress.allocation.recommendedBufferIdr)}.`
                    : stress.allocation.statusDetail}
                </p>
                <dl className="mt-2 grid grid-cols-2 gap-2 border-t border-strong/15 pt-1.5 font-mono text-[11px]">
                  <div>
                    <dt className="text-ink-3">{t("be.cashBuffer")}</dt>
                    <dd
                      className={cx(
                        "font-semibold",
                        stress.allocation.workingCapitalIdr < 0 ? "text-avoid" : "text-ink",
                      )}
                    >
                      {stress.allocation.workingCapitalIdr < 0
                        ? `−${formatIdr(Math.abs(stress.allocation.workingCapitalIdr))}`
                        : formatIdr(stress.allocation.workingCapitalIdr)}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-ink-3">{bi("Advised: 3 months of costs", "Anjuran: 3 bulan biaya")}</dt>
                    <dd className="font-semibold text-ink">{formatIdr(stress.allocation.recommendedBufferIdr)}</dd>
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
