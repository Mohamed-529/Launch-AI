import assert from "node:assert/strict";
import { describe, test } from "node:test";
import {
  EMPTY_FIELD_FINDINGS,
  buildLaunchRoadmap,
  computeCalibration,
  mergeBreakEvenInputs,
} from "./calibration.ts";
import type { RecommendationItem } from "@/types/citylyst";

function makeSpot(overrides?: Partial<RecommendationItem>): RecommendationItem {
  return {
    id: "laundry:8965b56a1abffff",
    rank: 1,
    business_id: "laundry",
    business_name: "Laundry (kiloan)",
    area_name: "Keputih",
    h3_index: "8965b56a1abffff",
    centroid: [112.7965, -7.29],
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
      kbli_code: "96200",
      kbli_title: "Aktivitas Penatu",
      risk_level: "low",
      license_summary: "Low risk — NIB only.",
      special_requirements: [{ text: "Wastewater must not drain untreated into the gutter." }],
      zoning_status: "not_available",
      gistaru_url: "https://gistaru.atrbpn.go.id/rdtrinteraktif/",
    },
    break_even_defaults: {
      catchment_population: 5000,
      initial_capital_idr: 50_000_000,
      monthly_rent_idr: 2_500_000,
      other_monthly_costs_idr: 1_500_000,
      avg_ticket_idr: 18_000,
      gross_margin_pct: 35,
      payback_months: 18,
      open_days_per_month: 30,
      owner_income_idr: 0,
      assumptions_meta: {
        monthly_rent_idr: "assumption",
        avg_ticket_idr: "assumption",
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

  test("unmapped home-based rivals closing the gap triggers RECONSIDER", () => {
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

  test("restricted GISTARU zoning always forces RECONSIDER", () => {
    const spot = makeSpot();
    const res = computeCalibration(spot, { ...EMPTY_FIELD_FINDINGS, zoning_check: "restricted" });
    assert.equal(res.verdict, "reconsider");
  });

  test("field rent takes precedence over slider rent and updates customers/day", () => {
    const spot = makeSpot();
    const merged = mergeBreakEvenInputs(spot.break_even_defaults, { monthly_rent_idr: 3_000_000 }, 5_000_000);
    assert.equal(merged.monthly_rent_idr, 5_000_000);
    assert.equal(merged.assumptions_meta.monthly_rent_idr, "field verified");

    const cal = computeCalibration(spot, {
      ...EMPTY_FIELD_FINDINGS,
      actual_monthly_rent_idr: 5_000_000,
      zoning_check: "allowed",
    });
    assert.ok(cal.adjusted_customers_per_day > cal.raw_customers_per_day);
  });

  test("launch roadmap includes KBLI and special requirements", () => {
    const spot = makeSpot();
    const phases = buildLaunchRoadmap(spot, 36, null);
    assert.equal(phases.length, 3);
    assert.ok(phases[1].steps.some((s) => s.includes("96200")));
    assert.ok(phases[1].steps.some((s) => s.includes("Wastewater")));
    assert.ok(phases[2].steps.some((s) => s.includes("36 customers/day")));
  });

  test("calibration and launch roadmap support Indonesian locale", () => {
    const spot = makeSpot();
    const calId = computeCalibration(
      spot,
      { ...EMPTY_FIELD_FINDINGS, zoning_check: "allowed" },
      undefined,
      "median",
      "id",
    );
    assert.equal(calId.verdict, "go");
    assert.match(calId.verdict_label, /Layak Lanjut/i);
    assert.match(calId.synthesis.text, /Hasil kalibrasi lapangan/i);

    const phasesId = buildLaunchRoadmap(spot, 36, calId, "id");
    assert.equal(phasesId[0].window, "Hari 1–7");
    assert.ok(phasesId[1].steps.some((s) => s.includes("Air limbah")));
    assert.ok(phasesId[2].steps.some((s) => s.includes("36 pelanggan/hari")));
  });
});
