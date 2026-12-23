import { requiredCustomers, type BreakEvenInputs } from "./breakEven.ts";
import { computeCalibration, hasFieldChanges, mergeBreakEvenInputs } from "./calibration.ts";
import { computeFinancialStress, type FinancialStressReport } from "./financialStress.ts";
import { adjustedOpportunity, effectiveBasis, rankedExpected, rankedGap, roomLevel, type RoomLevel } from "./ranking.ts";
import type {
  BreakEvenOverrides,
  CalibrationResult,
  CapitalAllocationOverrides,
  FieldFindings,
  Locale,
  RankingBasis,
  RecommendationItem,
} from "@/types/launchgrid";

/** Everything a person can change about one spot, wherever they changed it. */
export interface SpotScenario {
  overrides?: BreakEvenOverrides | null;
  findings?: FieldFindings | null;
  allocation?: CapitalAllocationOverrides | null;
  /** Which similar-area benchmark the run ranked on (set by the risk tolerance). */
  basis?: RankingBasis;
  locale?: Locale;
}

/**
 * The figures of one spot under the person's own scenario. The card, the details, the comparison, the saved
 * list, the shared link and the printed plan all read this object; none of them does its own arithmetic, so the
 * same spot cannot show 30 customers a day in one place and 42 in another.
 */
export interface SpotFigures {
  /** Break-even inputs with sliders, survey and document revisions applied. */
  inputs: BreakEvenInputs;
  /** Customers per open day that win the capital back on time, rounded up. */
  perDay: number;
  /** That number as a share of the residents in reach, in percent (0 when nobody is mapped). */
  sharePct: number;
  hasResidents: boolean;
  capitalInr: number;
  /** Rent, wages, utilities and the owner's own income for one month. */
  monthlyCostsInr: number;
  stress: FinancialStressReport;
  /** Rivals in reach: the mapped count, corrected by the survey. */
  existing: number;
  /** What similar areas have on average. */
  expected: number;
  basis: RankingBasis;
  room: RoomLevel;
  /** The one demand score: how many of the city's areas this one beats, 0–100. */
  demand: number;
  /** Opportunity index for these inputs, a whole number like everywhere else; null when the item has none. */
  index: number | null;
  /** Survey outcome, or null before anything was checked on the street. */
  calibration: CalibrationResult | null;
}

export function spotFigures(item: RecommendationItem, scenario: SpotScenario = {}): SpotFigures {
  const { overrides, findings, allocation, locale = "en" } = scenario;
  const basis = effectiveBasis(item, scenario.basis);
  const inputs = mergeBreakEvenInputs(item.break_even_defaults, overrides, findings?.actual_monthly_rent_inr);
  const result = requiredCustomers(inputs);
  const calibration =
    findings && hasFieldChanges(findings) ? computeCalibration(item, findings, overrides, scenario.basis, locale) : null;
  const existing = calibration ? calibration.adjusted_existing : Math.round(item.scores.existing_count);
  const moved = existing - Math.round(item.scores.existing_count);
  const score = adjustedOpportunity(item, basis, moved, result.sharePct);
  const stress = computeFinancialStress(inputs, item.business_id, allocation);
  return {
    inputs,
    perDay: Math.ceil(result.perDay),
    sharePct: result.sharePct,
    hasResidents: inputs.catchment_population > 0,
    capitalInr: inputs.initial_capital_inr,
    monthlyCostsInr: stress.monthlyOperatingBurnInr,
    stress,
    existing,
    expected: item.scores.expected_count,
    basis,
    room: roomLevel(rankedGap(item, basis) - moved, rankedExpected(item, basis)),
    demand: item.scores.feasibility,
    index: score === null ? null : Math.floor(score + 0.5),
    calibration,
  };
}
