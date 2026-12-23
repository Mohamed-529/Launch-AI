"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { FileText, Loader2 } from "lucide-react";
import { cx } from "@/components/blueprint/primitives";
import { businessPlanSchema } from "@/lib/api/schemas";
import { paybackLabel } from "@/lib/businessDoc";
import { prepareBlueprintForPlan } from "@/lib/exportBlueprint";
import { formatInr, formatInt } from "@/lib/format";
import { useI18n } from "@/lib/useI18n";
import type { AgentStepEvent, BusinessPlan, PlanScenarioId } from "@/types/launchgrid";

const SCENARIO_LABEL: Record<PlanScenarioId, { en: string }> = {
  conservative: { en: "Below target" },
  base: { en: "On target" },
  optimistic: { en: "Above target" },
};

export const CAPITAL_LINE_LABEL: Record<string, { en: string }> = {
  lease_deposit: { en: "Lease deposit" },
  equipment_fitout: { en: "Equipment & fit-out" },
  initial_stock: { en: "Opening stock" },
  working_capital: { en: "Cash reserve" },
};

/** The plan figures of a `business_plan` chat step, or null when the step carries none. */
export function planFromSteps(steps: AgentStepEvent[] | undefined): BusinessPlan | null {
  const step = [...(steps ?? [])].reverse().find((s) => s.tool === "business_plan" && s.status === "done");
  if (!step?.raw_output) return null;
  const parsed = businessPlanSchema.safeParse(step.raw_output);
  return parsed.success ? parsed.data : null;
}

/**
 * Compact plan sheet under a chat answer: capital split, monthly costs, break-even and the three
 * scenarios, with a button that turns this exact plan into the printable document.
 */
export function PlanCard({ plan }: { plan: BusinessPlan }) {
  const router = useRouter();
  const { locale, bizName } = useI18n();
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const days = "day";
  const month = "mo";

  async function toDocument() {
    setBusy(true);
    setFailed(false);
    try {
      const url = await prepareBlueprintForPlan(plan);
      if (url) router.push(url);
      else setFailed(true);
    } catch {
      setFailed(true);
    } finally {
      setBusy(false);
    }
  }

  const left = plan.capital.budget_left_inr;
  const be = plan.break_even;

  return (
    <div className="mt-2 overflow-hidden rounded-xl border border-hairline bg-surface text-[12px]">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-hairline bg-canvas px-3 py-2">
        <p className="min-w-0 truncate font-semibold text-ink">
          {"Business plan"} · {bizName(plan.business_id, plan.business_name)} · {plan.area_name}
        </p>
        <span className="mono-label rounded-full border border-warn/40 bg-warn/10 px-2 py-0.5 text-[9.5px] text-warn-text">
          {"Scenario simulation"}
        </span>
      </div>

      <div className="grid grid-cols-2 gap-px bg-hairline">
        {[
          {
            label: "Start-up capital",
            value: formatInr(plan.capital.total_inr),
            note:
              left >= 0
                ? left > 0
                  ? `${formatInr(left)} of your budget unused`
                  : "your whole budget"
                : `${formatInr(-left)} over budget`,
          },
          {
            label: "Monthly costs",
            value: formatInr(plan.monthly_costs.total_inr),
            note: `rent ${formatInr(plan.monthly_costs.rent_inr)}, wages ${formatInr(plan.monthly_costs.staff_inr ?? 0)}`,
          },
          {
            label: "Operating break-even",
            value: be.operating_customers_per_day !== null ? `${formatInt(be.operating_customers_per_day)}/${days}` : "—",
            note: be.operating_revenue_inr !== null ? `${formatInr(be.operating_revenue_inr)}/${month}` : "",
          },
          {
            label: "Capital payback",
            value: `${formatInt(be.payback_customers_per_day)}/${days}`,
            note: `in ${be.payback_months_target} months`,
          },
        ].map((cell) => (
          <div key={cell.label} className="bg-surface px-3 py-2">
            <p className="mono-label text-[9px] text-ink-3">{cell.label}</p>
            <p className="mt-0.5 font-mono text-[14px] font-semibold text-ink">{cell.value}</p>
            {cell.note && <p className="text-[10.5px] text-ink-3">{cell.note}</p>}
          </div>
        ))}
      </div>

      <div className="overflow-x-auto px-3 py-2">
        <table className="w-full min-w-[330px] border-collapse text-[11.5px]">
          <thead>
            <tr className="text-left font-mono text-[9.5px] uppercase text-ink-3">
              <th className="py-1 font-medium">{"If you get"}</th>
              <th className="py-1 text-right font-medium">{"Cust./day"}</th>
              <th className="py-1 text-right font-medium">{"Op. profit/mo"}</th>
              <th className="py-1 text-right font-medium">{"Payback"}</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-hairline">
            {plan.scenarios.map((sc) => (
              <tr key={sc.id} className={cx(sc.id === "base" && "font-semibold")}>
                <td className="py-1 text-ink-2">{SCENARIO_LABEL[sc.id][locale]}</td>
                <td className="py-1 text-right font-mono text-ink">{formatInt(sc.customers_per_day)}</td>
                <td
                  className={cx(
                    "py-1 text-right font-mono",
                    sc.monthly_operating_profit_inr < 0 ? "text-avoid" : "text-ink",
                  )}
                >
                  {sc.monthly_operating_profit_inr < 0 ? "−" : ""}
                  {formatInr(Math.abs(sc.monthly_operating_profit_inr))}
                </td>
                <td className="py-1 text-right font-mono text-ink">
                  {paybackLabel(sc.payback_months, "mo")}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <p className="px-3 pb-2 text-[11px] leading-snug text-ink-3">
        {`Target = the customers a day that win the capital back in ${be.payback_months_target} months. It is what you need, not what you will get.`}
      </p>

      <div className="flex flex-wrap items-center gap-2 border-t border-hairline px-3 py-2">
        <button
          type="button"
          onClick={() => void toDocument()}
          disabled={busy}
          className="inline-flex h-7 items-center gap-1.5 rounded-lg border border-strong bg-signal px-2.5 text-[11.5px] font-medium text-ink transition-colors hover:bg-signal-dark hover:text-surface disabled:opacity-60"
        >
          {busy ? <Loader2 aria-hidden size={12} className="animate-spin" /> : <FileText aria-hidden size={12} />}
          {"Turn into a PDF document"}
        </button>
        <span className="text-[10.5px] text-ink-3">
          {failed
            ? "Could not open this spot's data. Try again."
            : "Preview first, revise with AI, then export."}
        </span>
      </div>
    </div>
  );
}
