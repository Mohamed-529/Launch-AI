import assert from "node:assert/strict";
import test from "node:test";
import type { BreakEvenInputs } from "./breakEven.ts";
import { computeFinancialStress, defaultCapitalAllocation } from "./financialStress.ts";

const SAMPLE_BE: BreakEvenInputs = {
  initial_capital_inr: 1_000_000,
  monthly_rent_inr: 35_000,
  other_monthly_costs_inr: 15_000,
  avg_ticket_inr: 180,
  gross_margin_pct: 65,
  payback_months: 18,
  open_days_per_month: 26,
  catchment_population: 5200,
  staff_monthly_inr: 0,
  owner_income_inr: 0,
};

test("defaultCapitalAllocation snaps to ₹10k increments and leaves buffer visible", () => {
  const alloc = defaultCapitalAllocation("laundry", 1_000_000, 35_000);
  assert.equal(alloc.lease_deposit_inr % 10_000, 0);
  assert.equal(alloc.equipment_fitout_inr % 10_000, 0);
  assert.equal(alloc.initial_stock_inr % 10_000, 0);
  assert.ok(alloc.lease_deposit_inr <= 280_000);
});

test("computeFinancialStress evaluates rent shock, slow ramp, and 3-month INR runway", () => {
  const report = computeFinancialStress(SAMPLE_BE, "laundry");
  assert.equal(report.monthlyOperatingBurnInr, 50_000);
  assert.equal(report.allocation.recommendedBufferInr, 150_000);
  assert.equal(report.scenarios.length, 3);
  assert.equal(report.scenarios[0].id, "base");
  assert.equal(report.scenarios[1].id, "rent_shock");
  assert.equal(report.scenarios[2].id, "slow_ramp");
  assert.ok(report.scenarios[1].customersPerDay >= report.scenarios[0].customersPerDay);
  assert.ok(report.scenarios[2].customersPerDay > report.scenarios[0].customersPerDay);
  assert.equal(report.allocation.status, "healthy");
});

test("zero-rent owned premises switches rent_shock to cost_shock and zeroes lease deposit", () => {
  const owned = { ...SAMPLE_BE, monthly_rent_inr: 0 };
  const report = computeFinancialStress(owned, "coffee_shop");
  assert.equal(report.scenarios[1].id, "cost_shock");
  assert.equal(report.allocation.leaseDepositInr, 0);
});

test("overspent upfront allocation flags underfunded status", () => {
  const report = computeFinancialStress(SAMPLE_BE, "coffee_shop", {
    lease_deposit_inr: 300_000,
    equipment_fitout_inr: 600_000,
    initial_stock_inr: 200_000,
  });
  assert.equal(report.allocation.workingCapitalInr, -100_000);
  assert.equal(report.allocation.status, "underfunded");
});
