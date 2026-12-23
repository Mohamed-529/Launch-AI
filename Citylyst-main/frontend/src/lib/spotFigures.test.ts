import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { describe, test } from "node:test";
import { EMPTY_FIELD_FINDINGS, computeCalibration } from "./calibration.ts";
import { adjustedOpportunity, roomLevel } from "./ranking.ts";
import { sameNamePlaces } from "./sameName.ts";
import { scenarioForCity, type StoredScenario } from "./scenario.ts";
import { compactProfile, decodeSharePayload, encodeSharePayload } from "./shareSpot.ts";
import { spotFigures } from "./spotFigures.ts";
import type { RecommendationItem } from "@/types/citylyst";

const WEIGHTS = {
  headroom: 0.3,
  demand: 0.2,
  payback: 0.18,
  capital_fit: 0.12,
  confidence: 0.1,
  ease: 0.05,
  purchasing_power: 0.05,
} as const;

/** A pharmacy the backend could have sent: every published part follows engine.opportunity_for_item. */
function spot(patch: Partial<RecommendationItem> = {}): RecommendationItem {
  const residents = 9000;
  // (150M ÷ 18 + 5M rent + 5.29M staff + 1.5M other) ÷ (45k × 22% × 30)
  const perDay = (150e6 / 18 + 5e6 + 5.29e6 + 1.5e6) / (45_000 * 0.22 * 30);
  const round3 = (v: number) => Math.round(v * 1000) / 1000;
  const values = {
    headroom: round3((6 - 2) / (6 + 2)),
    demand: 0.8,
    payback: round3(1 / (1 + ((perDay / residents) * 100) / 0.5)),
    capital_fit: 0.9,
    confidence: 0.8,
    ease: 0.7,
    purchasing_power: 0.95,
  };
  const ids = Object.keys(WEIGHTS) as (keyof typeof WEIGHTS)[];
  const score = Math.round(ids.reduce((sum, id) => sum + WEIGHTS[id] * values[id], 0) * 1000) / 10;
  return {
    id: "pharmacy:cell",
    rank: 1,
    business_id: "pharmacy",
    business_name: "Pharmacy (apotek)",
    area_name: "Mojo",
    kecamatan: "Gubeng",
    h3_index: "cell",
    centroid: [112.76, -7.27],
    catchment_radius_m: 800,
    competition_pattern: "dispersed",
    scores: {
      feasibility: 90,
      feasibility_percentile: 90,
      expected_count: 6,
      existing_count: 2,
      gap: 4,
      opportunity: { score, type_coverage: 1, components: ids.map((id) => ({ id, value: values[id], weight: WEIGHTS[id] })) },
    },
    confidence: { level: "medium", reason: "" },
    user_fit: { level: "good_fit", reasons: [], basis: "profile" },
    comparable_areas: { peer_count: 12, peer_avg_existing: 6, peer_cells: [], top_factors: [] },
    risks: [],
    permit: {
      kbli_code: "47721",
      kbli_title: "",
      risk_level: "high",
      license_summary: "",
      special_requirements: [],
      zoning_status: "not_available",
      gistaru_url: "",
    },
    break_even_defaults: {
      catchment_population: residents,
      initial_capital_idr: 150e6,
      monthly_rent_idr: 5e6,
      staff_monthly_idr: 5.29e6,
      staff_count: 1,
      other_monthly_costs_idr: 1.5e6,
      avg_ticket_idr: 45_000,
      gross_margin_pct: 22,
      payback_months: 18,
      open_days_per_month: 30,
      owner_income_idr: 0,
      assumptions_meta: {},
    },
    citations: [],
    ...patch,
  };
}

describe("one set of figures per spot", () => {
  test("untouched, the index is exactly the one the backend sent", () => {
    const item = spot();
    const f = spotFigures(item);
    assert.equal(adjustedOpportunity(item, "mean", 0, f.sharePct), item.scores.opportunity!.score);
    assert.equal(f.index, Math.floor(item.scores.opportunity!.score + 0.5));
  });

  test("daily target, stress test and survey agree on every scenario", () => {
    for (const overrides of [{}, { monthly_rent_idr: 0 }, { monthly_rent_idr: 6e6, staff_monthly_idr: 3e6 }, { initial_capital_idr: 90e6 }]) {
      for (const rent of [null, 0, 4e6]) {
        const findings = { ...EMPTY_FIELD_FINDINGS, extra_unmapped_competitors: 3, actual_monthly_rent_idr: rent };
        const item = spot();
        const f = spotFigures(item, { overrides, findings });
        assert.equal(f.stress.scenarios[0].customersPerDay, f.perDay);
        assert.equal(f.calibration!.adjusted_customers_per_day, f.perDay);
        assert.equal(f.calibration!.adjusted_existing, f.existing);
        assert.equal(computeCalibration(item, findings, overrides).adjusted_customers_per_day, f.perDay);
        assert.equal(
          f.monthlyCostsIdr,
          f.inputs.monthly_rent_idr + (f.inputs.staff_monthly_idr ?? 0) + f.inputs.other_monthly_costs_idr,
        );
      }
    }
  });

  test("own premises: no rent, no lease deposit, a lower target and a better index", () => {
    const [rented, own] = [spotFigures(spot()), spotFigures(spot(), { overrides: { monthly_rent_idr: 0 } })];
    assert.equal(own.inputs.monthly_rent_idr, 0);
    assert.equal(own.stress.allocation.leaseDepositIdr, 0);
    assert.ok(own.perDay < rented.perDay);
    assert.ok(own.index! > rented.index!);
  });

  test("rivals counted on the street move the index and the comparison, not the daily target", () => {
    const before = spotFigures(spot());
    const after = spotFigures(spot(), { findings: { ...EMPTY_FIELD_FINDINGS, extra_unmapped_competitors: 5 } });
    assert.equal(after.perDay, before.perDay);
    assert.equal(after.existing, 7);
    assert.ok(after.index! < before.index!);
    assert.equal(before.room, "roomier");
    assert.equal(after.room, "crowded");
    assert.equal(after.calibration!.verdict, "reconsider");
  });

  test("the advised reserve is what its label says: three months of fixed costs", () => {
    const f = spotFigures(spot());
    assert.equal(f.stress.allocation.recommendedBufferIdr, 3 * f.monthlyCostsIdr);
  });

  test("a spot with more shops than similar areas is never called roomier", () => {
    for (const [here, there] of [[59, 57], [53, 21.9], [8, 7.4], [5, 5], [2, 1.5]]) {
      assert.notEqual(roomLevel(there - here, there), "roomier");
    }
    assert.equal(roomLevel(2.8, 4), "roomier");
    assert.equal(roomLevel(-31, 21.9), "crowded");
  });

  // The screens drifted apart because each did its own arithmetic. They may only read spotFigures.
  test("no result component computes a target, a gap or a survey by itself", () => {
    const dir = join(import.meta.dirname, "../components/results");
    for (const file of readdirSync(dir).filter((f) => f.endsWith(".tsx"))) {
      const source = readFileSync(join(dir, file), "utf8");
      const allowed = file === "BreakEvenCalc.tsx" ? [] : ["requiredCustomers("];
      for (const call of [...allowed, "scores.opportunity.score)", "formatSigned("]) {
        assert.ok(!source.includes(call), `${file} calls ${call}`);
      }
    }
    // The label on the map belongs to the same spot, so a survey has to move it as well.
    const map = readFileSync(join(dir, "../map/CityMapCanvas.tsx"), "utf8");
    assert.ok(!map.includes("calloutItem.scores"), "the map label reads raw counts");
  });
});

describe("two results with one name", () => {
  test("get the side they are on; single names stay as they are", () => {
    const a = spot({ id: "a", centroid: [112.76, -7.26] });
    const b = spot({ id: "b", centroid: [112.76, -7.28] });
    const c = spot({ id: "c", area_name: "Pakis" });
    const names = sameNamePlaces([a, b, c], "id");
    assert.equal(names.get("a"), "sisi utara");
    assert.equal(names.get("b"), "sisi selatan");
    assert.equal(names.has("c"), false);
  });
});

describe("the person's scenario travels", () => {
  const profile = { skills: ["health"], time: null, risk: "low" as const, assets: ["owns_space" as const], payback_months: 24 };

  test("a shared link carries profile, document costs and benchmark, and no home pin", () => {
    const payload = {
      v: 1 as const,
      c: "lumajang",
      b: "pharmacy",
      h: "cell",
      cap: 150e6,
      ov: { monthly_rent_idr: 0, staff_monthly_idr: 3e6, initial_capital_idr: 120e6 },
      p: compactProfile(profile),
      rb: "conservative" as const,
    };
    const token = encodeSharePayload(payload);
    const back = decodeSharePayload(token)!;
    assert.deepEqual(back.ov, payload.ov);
    assert.deepEqual(back.p, { skills: ["health"], risk: "low", assets: ["owns_space"], payback_months: 24 });
    assert.equal(back.rb, "conservative");
    assert.ok(!Buffer.from(token, "base64url").toString().includes("home"));
  });

  test("changing city keeps budget and profile and drops what belongs to the old city", () => {
    const stored: StoredScenario = {
      city: "malang",
      budgetIdr: 200e6,
      queryText: "dekat Sukun",
      profile: { ...profile },
      maxDistanceKm: 4,
      nearAnchorType: null,
      home: [112.6, -7.98],
      homeLabel: "dekat Sukun",
      alsoNear: [],
      preferredBusinessIds: ["grocery"],
      excludedBusinessIds: [],
      findBusinessId: "grocery",
      desertBusinessId: null,
    };
    const there = scenarioForCity(stored, "surabaya");
    assert.equal(there.budgetIdr, 200e6);
    assert.deepEqual(there.profile, profile);
    assert.deepEqual(there.preferredBusinessIds, ["grocery"]);
    assert.ok(!("home" in there) && !("queryText" in there));
    assert.deepEqual(scenarioForCity(stored, "malang").home, [112.6, -7.98]);
  });
});
