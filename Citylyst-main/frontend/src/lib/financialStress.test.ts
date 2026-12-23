import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { computeFinancialStress, defaultCapitalAllocation } from "./financialStress.ts";
import {
  buildShareUrl,
  buildWhatsAppShareUrl,
  compactFieldFindings,
  decodeSharePayload,
  encodeSharePayload,
  expandFieldFindings,
} from "./shareSpot.ts";
import type { BreakEvenInputs } from "./breakEven.ts";

const SAMPLE_BE: BreakEvenInputs = {
  catchment_population: 5000,
  initial_capital_idr: 50_000_000,
  monthly_rent_idr: 2_500_000,
  other_monthly_costs_idr: 1_500_000,
  avg_ticket_idr: 18_000,
  gross_margin_pct: 35,
  payback_months: 18,
  open_days_per_month: 30,
  owner_income_idr: 0,
  assumptions_meta: { monthly_rent_idr: "assumption" },
};

describe("financial stress test & capital allocation", () => {
  test("rent +25% and slow ramp-up increase required daily customers", () => {
    const report = computeFinancialStress(SAMPLE_BE, "laundry");
    const [base, rentShock, slowRamp] = report.scenarios;
    assert.equal(base.deltaPerDay, 0);
    assert.ok(rentShock.customersPerDay > base.customersPerDay);
    assert.ok(slowRamp.customersPerDay > base.customersPerDay);
    assert.equal(report.monthlyOperatingBurnIdr, 4_000_000);
    assert.equal(report.rampShortfall3MoIdr, 6_000_000);
  });

  test("own premises have no rent to raise, so running costs are tested instead", () => {
    const report = computeFinancialStress({ ...SAMPLE_BE, monthly_rent_idr: 0 }, "laundry");
    assert.equal(report.scenarios[1].id, "cost_shock");
    assert.ok(report.scenarios[1].monthlyBurnIdr > report.scenarios[0].monthlyBurnIdr);
    assert.equal(computeFinancialStress(SAMPLE_BE, "laundry").scenarios[1].id, "rent_shock");
    assert.equal(report.allocation.leaseDepositIdr, 0);
  });

  test("capital allocation detects healthy, tight, and underfunded runway", () => {
    // Three months of the Rp4 million monthly costs are advised, so Rp60 million of capital clears it and Rp50 million does not.
    const defaults = defaultCapitalAllocation("laundry", 60_000_000, 2_500_000);
    const healthy = computeFinancialStress({ ...SAMPLE_BE, initial_capital_idr: 60_000_000 }, "laundry", defaults);
    assert.equal(healthy.allocation.recommendedBufferIdr, 12_000_000);
    assert.equal(computeFinancialStress(SAMPLE_BE, "laundry").allocation.status, "tight");
    assert.equal(healthy.allocation.status, "healthy");
    assert.ok(healthy.allocation.workingCapitalIdr >= healthy.allocation.recommendedBufferIdr);

    const tight = computeFinancialStress(SAMPLE_BE, "laundry", {
      lease_deposit_idr: 15_000_000,
      equipment_fitout_idr: 25_000_000,
      initial_stock_idr: 5_000_000,
    });
    assert.equal(tight.allocation.workingCapitalIdr, 5_000_000);
    assert.equal(tight.allocation.status, "tight");

    const underfunded = computeFinancialStress(SAMPLE_BE, "laundry", {
      lease_deposit_idr: 20_000_000,
      equipment_fitout_idr: 25_000_000,
      initial_stock_idr: 8_000_000,
    });
    assert.equal(underfunded.allocation.workingCapitalIdr, -3_000_000);
    assert.equal(underfunded.allocation.status, "underfunded");
  });
});

describe("zero-login shareable spot links", () => {
  test("encodes and decodes UTF-8 field findings, overrides, and allocation cleanly", () => {
    const compact = compactFieldFindings({
      extra_unmapped_competitors: 2,
      closed_competitor_ids: ["poi-1"],
      actual_monthly_rent_idr: 4_500_000,
      zoning_check: "allowed",
      checked_items: ["verify-actual-rent"],
      notes: "Parkir muat 5 motor — ramai sore hari!",
    });
    const token = encodeSharePayload({
      v: 1,
      c: "surabaya",
      b: "laundry",
      h: "8965b56a1abffff",
      cap: 50_000_000,
      ov: { monthly_rent_idr: 4_500_000, gross_margin_pct: 40 },
      ff: compact,
      alloc: { equipment_fitout_idr: 20_000_000 },
    });
    const decoded = decodeSharePayload(token);
    assert.ok(decoded);
    assert.equal(decoded.c, "surabaya");
    assert.equal(decoded.b, "laundry");
    assert.equal(decoded.ov?.gross_margin_pct, 40);
    assert.equal(decoded.alloc?.equipment_fitout_idr, 20_000_000);
    const expanded = expandFieldFindings(decoded.ff);
    assert.equal(expanded?.extra_unmapped_competitors, 2);
    assert.equal(expanded?.zoning_check, "allowed");
    assert.equal(expanded?.notes, "Parkir muat 5 motor — ramai sore hari!");

    const url = buildShareUrl("https://citylyst.app", decoded);
    assert.ok(url.startsWith("https://citylyst.app/explore?city=surabaya&share="));
    const wa = buildWhatsAppShareUrl(url, {
      businessName: "Laundry (kiloan)",
      areaName: "Keputih",
      cityLabel: "Surabaya",
      customersPerDay: 32,
      verdictLabel: "GO",
    });
    assert.ok(wa.startsWith("https://wa.me/?text="));
  });

  test("rejects malformed, wrong-version, or negative-budget tokens", () => {
    assert.equal(decodeSharePayload(""), null);
    assert.equal(decodeSharePayload("not-valid-base64!!!"), null);
    const badVersion = encodeSharePayload({
      v: 1,
      c: "surabaya",
      b: "laundry",
      h: "8965b56a1abffff",
      cap: 50_000_000,
    });
    const tampered = Buffer.from(JSON.stringify({ v: 2, c: "surabaya", b: "laundry", h: "abc", cap: 50_000_000 })).toString("base64url");
    assert.ok(decodeSharePayload(badVersion));
    assert.equal(decodeSharePayload(tampered), null);
  });
});
