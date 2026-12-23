import { monthlyCosts, requiredCustomers, type BreakEvenInputs } from "./breakEven.ts";
import type { CapitalAllocationOverrides } from "@/types/launchgrid";

export type RunwayStatus = "healthy" | "tight" | "underfunded";

export interface StressScenarioRow {
  /** `cost_shock` stands in for `rent_shock` when the person pays no rent. */
  id: "base" | "rent_shock" | "cost_shock" | "slow_ramp";
  label: string;
  detail: string;
  customersPerDay: number;
  deltaPerDay: number;
  sharePct: number;
  monthlyBurnInr: number;
}

export interface CapitalAllocationReport {
  totalCapitalInr: number;
  leaseDepositInr: number;
  equipmentFitoutInr: number;
  initialStockInr: number;
  upfrontTotalInr: number;
  workingCapitalInr: number;
  /** RESERVE_MONTHS of fixed costs: what the label "3-month reserve" says it is. */
  recommendedBufferInr: number;
  runwayMonths: number;
  status: RunwayStatus;
  statusHeadline: string;
  statusDetail: string;
}

export interface FinancialStressReport {
  monthlyOperatingBurnInr: number;
  rampShortfall3MoInr: number;
  scenarios: StressScenarioRow[];
  allocation: CapitalAllocationReport;
}

// Half a million: the lines are printed with one decimal in millions, and finer steps made them add up to 0.1 too much.
const STEP_INR = 10_000;
/** Months of fixed costs a new business is advised to keep in cash. */
export const RESERVE_MONTHS = 3;

function snap(value: number): number {
  return Math.max(0, Math.round(value / STEP_INR) * STEP_INR);
}

/** Category-aware default CapEx split (all marked ASSUMPTION and user-editable). */
const CATEGORY_SPLIT: Record<string, { equip: number; stock: number }> = {
  laundry: { equip: 0.44, stock: 0.08 },
  pharmacy: { equip: 0.22, stock: 0.42 },
  coffee_shop: { equip: 0.42, stock: 0.14 },
  eatery: { equip: 0.34, stock: 0.18 },
  bakery: { equip: 0.42, stock: 0.16 },
  grocery: { equip: 0.18, stock: 0.48 },
  barbershop: { equip: 0.44, stock: 0.08 },
  print_copy: { equip: 0.48, stock: 0.12 },
  moto_repair: { equip: 0.36, stock: 0.26 },
  workshop: { equip: 0.36, stock: 0.26 },
  beauty_salon: { equip: 0.42, stock: 0.14 },
  phone_counter: { equip: 0.24, stock: 0.40 },
  building_supply: { equip: 0.16, stock: 0.50 },
  digital_printing: { equip: 0.50, stock: 0.12 },
  vehicle_wash: { equip: 0.46, stock: 0.08 },
  tutoring: { equip: 0.32, stock: 0.08 },
  pet_shop: { equip: 0.24, stock: 0.40 },
};

export function defaultCapitalAllocation(
  businessId: string,
  initialCapitalInr: number,
  monthlyRentInr: number,
): Required<CapitalAllocationOverrides> {
  const split = CATEGORY_SPLIT[businessId] ?? { equip: 0.36, stock: 0.18 };
  // Typical Indian shophouse lease asks 6–12 months upfront; cap default at 28% of capital so buffer stays visible.
  const lease = monthlyRentInr <= 0 ? 0 : snap(Math.min(monthlyRentInr * 6, initialCapitalInr * 0.28));
  const equip = snap(initialCapitalInr * split.equip);
  const stock = snap(initialCapitalInr * split.stock);
  return {
    lease_deposit_inr: lease,
    equipment_fitout_inr: equip,
    initial_stock_inr: stock,
  };
}

/**
 * Pure deterministic 3-scenario stress test + capital allocation runway check.
 * Never forecasts revenue — only computes required daily customers and cash buffer
 * needed to survive higher rent or a slow 3-month ramp-up.
 */
export function computeFinancialStress(
  inputs: BreakEvenInputs,
  businessId: string,
  allocationOverrides?: CapitalAllocationOverrides | null,
): FinancialStressReport {
  const baseBurn = monthlyCosts(inputs);
  const baseRes = requiredCustomers(inputs);
  const basePerDay = Math.ceil(baseRes.perDay);

  // Scenario 2: +25% on the rent. In their own premises there is no rent to raise, so utilities and
  // supplies go up instead: a test that can only answer "nothing changes" tells nobody anything.
  const paysRent = inputs.monthly_rent_inr > 0;
  const shocked: BreakEvenInputs = paysRent
    ? { ...inputs, monthly_rent_inr: Math.round(inputs.monthly_rent_inr * 1.25) }
    : { ...inputs, other_monthly_costs_inr: Math.round(inputs.other_monthly_costs_inr * 1.25) };
  const shockBurn = monthlyCosts(shocked);
  const shockRes = requiredCustomers(shocked);
  const shockPerDay = Math.ceil(shockRes.perDay);

  // Scenario 3: First 3 months at 50% of operating break-even volume
  // Shortfall over 3 months = 3 * 0.5 * baseBurn = 1.5 months of operating burn.
  // To still pay back initial capital + cover that shortfall over the remaining months:
  const rampShortfall3Mo = Math.round(baseBurn * 1.5);
  const remainingMonths = Math.max(3, inputs.payback_months - 3);
  const catchUpRes = requiredCustomers({
    ...inputs,
    initial_capital_inr: inputs.initial_capital_inr + rampShortfall3Mo,
    payback_months: remainingMonths,
  });
  const catchUpPerDay = Math.ceil(catchUpRes.perDay);

  const scenarios: StressScenarioRow[] = [
    {
      id: "base",
      label: "Base assumptions",
      detail: "Current rent, price, margin, and payback target",
      customersPerDay: basePerDay,
      deltaPerDay: 0,
      sharePct: baseRes.sharePct,
      monthlyBurnInr: baseBurn,
    },
    {
      id: paysRent ? "rent_shock" : "cost_shock",
      label: paysRent ? "Rent +25% shock" : "Running costs +25%",
      detail: paysRent
        ? "Tests a higher lease quote on the main street"
        : "No rent in your own place, so this tests dearer power, water and supplies",
      customersPerDay: shockPerDay,
      deltaPerDay: shockPerDay - basePerDay,
      sharePct: shockRes.sharePct,
      monthlyBurnInr: shockBurn,
    },
    {
      id: "slow_ramp",
      label: "Slow start (3 mo at 50%)",
      detail: "Volume needed after month 3 to recover a quiet launch period",
      customersPerDay: catchUpPerDay,
      deltaPerDay: catchUpPerDay - basePerDay,
      sharePct: catchUpRes.sharePct,
      monthlyBurnInr: baseBurn,
    },
  ];

  const defaults = defaultCapitalAllocation(businessId, inputs.initial_capital_inr, inputs.monthly_rent_inr);
  const leaseDepositInr = allocationOverrides?.lease_deposit_inr ?? defaults.lease_deposit_inr;
  const equipmentFitoutInr = allocationOverrides?.equipment_fitout_inr ?? defaults.equipment_fitout_inr;
  const initialStockInr = allocationOverrides?.initial_stock_inr ?? defaults.initial_stock_inr;
  const upfrontTotalInr = leaseDepositInr + equipmentFitoutInr + initialStockInr;
  const workingCapitalInr = inputs.initial_capital_inr - upfrontTotalInr;
  const recommendedBufferInr = Math.round(baseBurn * RESERVE_MONTHS);
  const runwayMonths =
    baseBurn > 0 ? Number((Math.max(0, workingCapitalInr) / baseBurn).toFixed(1)) : 12;

  let status: RunwayStatus;
  let statusHeadline: string;
  let statusDetail: string;

  if (workingCapitalInr < 0) {
    status = "underfunded";
    statusHeadline = "Upfront setup exceeds your starting capital";
    statusDetail = "Trim fit-out, lease deposit, or initial stock so you do not open with zero cash buffer.";
  } else if (baseBurn > 0 && workingCapitalInr < baseBurn) {
    status = "underfunded";
    statusHeadline = "Less than 1 month of cash runway left";
    statusDetail = "A slow first month could drain your working capital before repeat customers build up.";
  } else if (workingCapitalInr < recommendedBufferInr) {
    status = "tight";
    statusHeadline = "Tight launch buffer: under 3 months of fixed costs";
    statusDetail = "Covers the setup, but keep extra savings or spend less on equipment to survive a quiet opening.";
  } else {
    status = "healthy";
    statusHeadline = "Healthy cash buffer: 3 months of fixed costs or more";
    statusDetail = "The cash left after setup pays every fixed cost for at least 3 months without a single sale.";
  }

  return {
    monthlyOperatingBurnInr: baseBurn,
    rampShortfall3MoInr: rampShortfall3Mo,
    scenarios,
    allocation: {
      totalCapitalInr: inputs.initial_capital_inr,
      leaseDepositInr,
      equipmentFitoutInr,
      initialStockInr,
      upfrontTotalInr,
      workingCapitalInr,
      recommendedBufferInr,
      runwayMonths,
      status,
      statusHeadline,
      statusDetail,
    },
  };
}
