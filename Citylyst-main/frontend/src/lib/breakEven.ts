import type { RecommendationItem } from "@/types/citylyst";

export type BreakEvenInputs = RecommendationItem["break_even_defaults"];

export interface BreakEvenResult {
  /** Customers per open day needed to pay back the capital in the chosen period. */
  perDay: number;
  /** That figure as a share of residents in the catchment, in percent. */
  sharePct: number;
  monthlyTargetIdr: number;
  profitPerCustomerIdr: number;
}

/** Every fixed cost of one month: rent, wages, utilities and the owner's own income. Mirrors `engine.monthly_costs`. */
export function monthlyCosts(inputs: BreakEvenInputs): number {
  return (
    inputs.monthly_rent_idr +
    (inputs.staff_monthly_idr ?? 0) +
    inputs.other_monthly_costs_idr +
    (inputs.owner_income_idr ?? 0)
  );
}

/**
 * Reverse break-even (docs/PRD.md §9): not "how many will come" but
 * "how many must come". Mirrors `engine.required_customers_per_day`.
 *
 *   monthly target  = capital ÷ payback months + rent + staff wages + other fixed costs + owner's income target
 *   customers / day = monthly target ÷ (ticket × gross margin × open days)
 */
export function requiredCustomers(inputs: BreakEvenInputs): BreakEvenResult {
  const monthlyTargetIdr = inputs.initial_capital_idr / inputs.payback_months + monthlyCosts(inputs);
  const profitPerCustomerIdr = inputs.avg_ticket_idr * (inputs.gross_margin_pct / 100);
  const perDay = monthlyTargetIdr / (profitPerCustomerIdr * inputs.open_days_per_month);
  const sharePct = inputs.catchment_population > 0 ? (perDay / inputs.catchment_population) * 100 : 0;
  return { perDay, sharePct, monthlyTargetIdr, profitPerCustomerIdr };
}
