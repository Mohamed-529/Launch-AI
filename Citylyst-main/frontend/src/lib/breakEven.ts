import type { RecommendationItem } from "@/types/launchgrid";

export type BreakEvenInputs = RecommendationItem["break_even_defaults"];

export interface BreakEvenResult {
  /** Customers per open day needed to pay back the capital in the chosen period. */
  perDay: number;
  /** That figure as a share of residents in the catchment, in percent. */
  sharePct: number;
  monthlyTargetInr: number;
  profitPerCustomerInr: number;
}

/** Every fixed cost of one month: rent, wages, utilities and the owner's own income. Mirrors `engine.monthly_costs`. */
export function monthlyCosts(inputs: BreakEvenInputs): number {
  return (
    inputs.monthly_rent_inr +
    (inputs.staff_monthly_inr ?? 0) +
    inputs.other_monthly_costs_inr +
    (inputs.owner_income_inr ?? 0)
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
  const monthlyTargetInr = inputs.initial_capital_inr / inputs.payback_months + monthlyCosts(inputs);
  const profitPerCustomerInr = inputs.avg_ticket_inr * (inputs.gross_margin_pct / 100);
  const perDay = monthlyTargetInr / (profitPerCustomerInr * inputs.open_days_per_month);
  const sharePct = inputs.catchment_population > 0 ? (perDay / inputs.catchment_population) * 100 : 0;
  return { perDay, sharePct, monthlyTargetInr, profitPerCustomerInr };
}
