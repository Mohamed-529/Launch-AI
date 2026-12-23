import assert from "node:assert/strict";
import { describe, test } from "node:test";
import {
  EMPTY_FIELD_FINDINGS,
  buildLaunchRoadmap,
  computeCalibration,
  mergeBreakEvenInputs,
} from "./calibration.ts";
import type { RecommendationItem } from "@/types/launchgrid";

function makeSpot(overrides?: Partial<RecommendationItem>): RecommendationItem {
  return {
    id: "laundry:89618c44803ffff",
    rank: 1,
    business_id: "laundry",
    business_name: "Laundry & Dry Cleaning",
    area_name: "Adyar",
    h3_index: "89618c44803ffff",
    centroid: [80.2565, 13.0012],
    catchment_radius_m: 500,
    competition_pattern: "dispersed",
    scores: {
      feasibility: 84,
      feasibility_percentile: 92,
      expected_count: 4.5,
      existing_count: 2,
      gap: 2.5,
      peer_spread: {
        q25: 3.5,
        median: 4.5,
        q75: 5.5,
        gap_q25: 1.5,
        gap_median: 2.5,
        peers_with_more: 10,
      },
    },
    confidence: { level: "high", reason: "Good POI coverage." },
    user_fit: { level: "good_fit", reasons: ["Start-up capital fits your budget."], basis: "profile" },
    comparable_areas: {
      peer_count: 12,
      peer_avg_existing: 4.5,
      peer_cells: [],
      top_factors: [],
    },
    risks: [],
    permit: {
      nic_code: "96010",
      nic_title: "Washing and (dry-) cleaning of textile and fur products",
      risk_level: "low",
      license_summary: "Low tier — Udyam MSME Registration and State Shops & Establishment registration.",
      special_requirements: [{ text: "Wastewater discharge must comply with municipal drainage norms." }],
      zoning_status: "not_available",
      zoning_portal_url: "https://cmdachennai.gov.in/",
    },
    break_even_defaults: {
      catchment_population: 5000,
      initial_capital_inr: 650_000,
      monthly_rent_inr: 28_000,
      other_monthly_costs_inr: 15_000,
      avg_ticket_inr: 180,
      gross_margin_pct: 48,
      payback_months: 18,
      open_days_per_month: 30,
      owner_income_inr: 0,
      assumptions_meta: {
        monthly_rent_inr: "assumption",
        avg_ticket_inr: "assumption",
        gross_margin_pct: "assumption",
        payback_months: "assumption",
      },
    },
    citations: [],
    ...overrides,
  };
}

describe("ground-truth field calibration", () => {
  test("confirmed zoning and comfortable gap produces GO verdict", () => {
    const spot = makeSpot();
    const res = computeCalibration(spot, { ...EMPTY_FIELD_FINDINGS, zoning_check: "allowed" }, undefined, "median");
    assert.equal(res.verdict, "go");
    assert.equal(res.adjusted_existing, 2);
    assert.equal(res.adjusted_ranked_gap, 2.5);
  });

  test("unmapped neighbourhood rivals closing the gap triggers RECONSIDER", () => {
    const spot = makeSpot();
    const res = computeCalibration(
      spot,
      { ...EMPTY_FIELD_FINDINGS, extra_unmapped_competitors: 3, zoning_check: "allowed" },
      undefined,
      "median",
    );
    assert.equal(res.adjusted_existing, 5);
    assert.equal(res.adjusted_ranked_gap, -0.5);
    assert.equal(res.verdict, "reconsider");
  });

  test("closed mapped competitors expand the adjusted gap", () => {
    const spot = makeSpot();
    const res = computeCalibration(
      spot,
      { ...EMPTY_FIELD_FINDINGS, closed_competitor_ids: ["p1"], zoning_check: "allowed" },
      undefined,
      "median",
    );
    assert.equal(res.closed_mapped_count, 1);
    assert.equal(res.adjusted_existing, 1);
    assert.equal(res.adjusted_ranked_gap, 3.5);
    assert.equal(res.verdict, "go");
  });

  test("restricted Master Plan zoning always forces RECONSIDER", () => {
    const spot = makeSpot();
    const res = computeCalibration(spot, { ...EMPTY_FIELD_FINDINGS, zoning_check: "restricted" });
    assert.equal(res.verdict, "reconsider");
  });

  test("field rent takes precedence over slider rent and updates customers/day", () => {
    const spot = makeSpot();
    const merged = mergeBreakEvenInputs(spot.break_even_defaults, { monthly_rent_inr: 35_000 }, 55_000);
    assert.equal(merged.monthly_rent_inr, 55_000);
    assert.equal(merged.assumptions_meta.monthly_rent_inr, "field verified");

    const cal = computeCalibration(spot, {
      ...EMPTY_FIELD_FINDINGS,
      actual_monthly_rent_inr: 55_000,
      zoning_check: "allowed",
    });
    assert.ok(cal.adjusted_customers_per_day > cal.raw_customers_per_day);
  });

  test("launch roadmap includes NIC 2008, Udyam, and special requirements", () => {
    const spot = makeSpot();
    const phases = buildLaunchRoadmap(spot, 36, null);
    assert.equal(phases.length, 3);
    assert.ok(phases[1].steps.some((s) => s.includes("96010")));
    assert.ok(phases[1].steps.some((s) => s.includes("udyamregistration.gov.in")));
    assert.ok(phases[1].steps.some((s) => s.includes("Wastewater")));
    assert.ok(phases[2].steps.some((s) => s.includes("36 customers/day")));
  });
});
