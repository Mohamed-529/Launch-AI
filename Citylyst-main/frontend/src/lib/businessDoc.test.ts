import assert from "node:assert/strict";
import { describe, test } from "node:test";
import {
  applyPlanOverrides,
  asciiSlug,
  defaultSections,
  documentFileName,
  overridesForRequest,
  paybackLabel,
  planOverridesFrom,
  resolveSections,
  sectionNumbers,
} from "./businessDoc.ts";
import type { BreakEvenInputs } from "./breakEven.ts";

describe("document file name", () => {
  test("plan and analysis names follow the brief", () => {
    assert.equal(
      documentFileName({ isPlan: true, businessName: "Laundry & Dry Cleaning", cityLabel: "Hyderabad" }),
      "Business-Plan-Laundry-Dry-Cleaning-Hyderabad",
    );
    assert.equal(
      documentFileName({ isPlan: false, businessName: "coffee shop", cityLabel: "Greater Chennai" }),
      "Business-Analysis-Coffee-Shop-Chennai",
    );
  });

  test("long paybacks read as more than five years", () => {
    assert.equal(paybackLabel(960, "mo"), "> 60 mo");
    assert.equal(paybackLabel(18, "mo"), "18 mo");
    assert.equal(paybackLabel(null, "mo"), "—");
  });

  test("slugs are ASCII and title-cased", () => {
    assert.equal(asciiSlug("coffee shop"), "Coffee-Shop");
    assert.equal(asciiSlug("Café & bakery"), "Cafe-Bakery");
    assert.equal(asciiSlug("NCT of Delhi"), "Delhi");
  });
});

describe("document sections", () => {
  test("strategy starts hidden, everything else shown", () => {
    const s = defaultSections();
    assert.equal(s.strategy, false);
    assert.equal(s.plan, true);
    assert.equal(s.competitors, true);
  });

  test("saved values win, unknown keys are ignored", () => {
    const s = resolveSections({ roadmap: false, strategy: true, bogus: true });
    assert.equal(s.roadmap, false);
    assert.equal(s.strategy, true);
    assert.equal("bogus" in s, false);
  });

  test("numbers skip hidden and empty sections", () => {
    const s = resolveSections({ competitors: false });
    const n = sectionNumbers(s, { advisor: false });
    assert.equal(n.opportunity, 1);
    assert.equal(n.plan, 2);
    assert.equal(n.competitors, undefined);
    assert.equal(n.finance, 3);
    assert.equal(n.advisor, undefined);
    assert.equal(n.field, 4);
  });
});

describe("plan overrides", () => {
  test("field rent beats the slider rent; nulls are dropped", () => {
    const o = planOverridesFrom({ monthly_rent_inr: 25_000, avg_ticket_inr: null, gross_margin_pct: 40 }, 35_000);
    assert.deepEqual(o, { monthly_rent_inr: 35_000, gross_margin_pct: 40 });
  });

  test("request body keeps only plan keys", () => {
    assert.deepEqual(
      overridesForRequest({ initial_capital_inr: 800_000, foo: 1, payback_months: null } as never),
      { initial_capital_inr: 800_000 },
    );
  });

  test("changed inputs are tagged as user adjusted, unchanged keep their tag", () => {
    const inputs = {
      initial_capital_inr: 1_000_000,
      monthly_rent_inr: 30_000,
      other_monthly_costs_inr: 15_000,
      avg_ticket_inr: 200,
      gross_margin_pct: 40,
      payback_months: 18,
      open_days_per_month: 26,
      catchment_population: 5000,
      owner_income_inr: 0,
      assumptions_meta: { initial_capital_inr: "assumption", monthly_rent_inr: "field verified" },
    } as unknown as BreakEvenInputs;
    const out = applyPlanOverrides(inputs, { initial_capital_inr: 800_000, monthly_rent_inr: 30_000 });
    assert.equal(out.initial_capital_inr, 800_000);
    assert.equal(out.assumptions_meta.initial_capital_inr, "user adjusted");
    assert.equal(out.assumptions_meta.monthly_rent_inr, "field verified");
    assert.equal(inputs.initial_capital_inr, 1_000_000);
  });
});
