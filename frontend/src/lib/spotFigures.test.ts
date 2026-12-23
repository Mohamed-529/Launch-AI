import assert from "node:assert/strict";
import test from "node:test";
import { spotFigures } from "./spotFigures.ts";
import { sameNamePlaces } from "./sameName.ts";
import type { RecommendationItem } from "@/types/launchgrid";

function makeSpot(overrides: Partial<RecommendationItem> = {}): RecommendationItem {
  return {
    id: "pharmacy@89618c4a003ffff",
    rank: 1,
    h3_index: "89618c4a003ffff",
    business_id: "pharmacy",
    business_name: "Pharmacy",
    zone: "Adyar",
    area_name: "Indira Nagar, Adyar",
    centroid: [80.2565, 13.0067],
    scores: {
      feasibility: 84,
      expected_count: 5.2,
      existing_count: 1,
      gap: 4.2,
      catchment_radius_m: 800,
    },
    confidence: { level: "high", reason: "Strong OSM and Overture coverage" },
    user_fit: { level: "good", reasons: ["Within starting capital"], basis: "budget" },
    comparable_areas: {
      peer_count: 12,
      peer_avg_existing: 5.2,
      peer_cells: [],
      top_factors: [],
    },
    risks: [],
    permit: {
      nic_code: "47721",
      nic_title: "Retail sale of pharmaceutical and medical goods",
      risk_level: "medium_high",
      license_summary: "Requires State Drug Control Licence (Form 20/21) and registered pharmacist.",
      special_requirements: [{ text: "Registered pharmacist (PCI)", tag: "PCI" }],
      zoning_status: "unverified_in_mvp",
      zoning_portal_url: "https://cmdachennai.gov.in/",
    },
    break_even_defaults: {
      initial_capital_inr: 1_500_000,
      monthly_rent_inr: 45_000,
      other_monthly_costs_inr: 35_000,
      avg_ticket_inr: 450,
      gross_margin_pct: 30,
      payback_months: 18,
      open_days_per_month: 28,
      catchment_population: 6800,
      staff_monthly_inr: 0,
      owner_income_inr: 0,
      assumptions_meta: {},
    },
    citations: [],
    ...overrides,
  };
}

test("spotFigures computes consistent daily break-even, INR monthly costs, and room level", () => {
  const spot = makeSpot();
  const figs = spotFigures(spot);
  assert.equal(figs.capitalInr, 1_500_000);
  assert.equal(figs.monthlyCostsInr, 80_000);
  assert.equal(figs.existing, 1);
  assert.equal(figs.demand, 84);
  assert.ok(figs.perDay > 0);
  assert.ok(figs.sharePct > 0);
  assert.equal(figs.calibration, null);
});

test("spotFigures applies field survey rent and competitor adjustments", () => {
  const spot = makeSpot();
  const base = spotFigures(spot);
  const surveyed = spotFigures(spot, {
    findings: {
      closed_competitor_ids: [],
      extra_unmapped_competitors: 2,
      actual_monthly_rent_inr: 65_000,
      zoning_check: "unchecked",
      notes: "",
    },
  });
  assert.equal(surveyed.existing, 3);
  assert.equal(surveyed.monthlyCostsInr, 100_000);
  assert.ok(surveyed.perDay > base.perDay);
  assert.ok(surveyed.calibration !== null);
});

test("sameNamePlaces disambiguates duplicate locality labels by compass direction", () => {
  const a = makeSpot({ id: "a", h3_index: "a", area_name: "Indiranagar", zone: "East", centroid: [77.6412, 12.985] });
  const b = makeSpot({ id: "b", h3_index: "b", area_name: "Indiranagar", zone: "East", centroid: [77.6412, 12.968] });
  const c = makeSpot({ id: "c", h3_index: "c", area_name: "Koramangala", zone: "South", centroid: [77.6245, 12.9352] });
  const labels = sameNamePlaces([a, b, c], "en");
  assert.equal(labels.get("a"), "north side");
  assert.equal(labels.get("b"), "south side");
  assert.equal(labels.get("c"), undefined);
});
