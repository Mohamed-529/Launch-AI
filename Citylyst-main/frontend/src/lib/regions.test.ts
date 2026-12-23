import assert from "node:assert/strict";
import test from "node:test";
import {
  COUNTRY_NAME,
  INDIA_REGIONS,
  groupRegions,
  matchesRegionQuery,
  regionForCity,
  regionFullName,
} from "./regions.ts";

test("India regions cover the 4 live metros and 16 upcoming hubs with valid coordinates", () => {
  assert.equal(COUNTRY_NAME, "India");
  assert.equal(INDIA_REGIONS.length, 20);
  assert.equal(INDIA_REGIONS.filter((r) => r.regionId).length, 4);
  assert.equal(new Set(INDIA_REGIONS.map((r) => r.censusCode)).size, 20);
  for (const r of INDIA_REGIONS) {
    assert.ok(r.dot[0] >= 68 && r.dot[0] <= 98, `${r.name} lon ${r.dot[0]}`);
    assert.ok(r.dot[1] >= 7 && r.dot[1] <= 35, `${r.name} lat ${r.dot[1]}`);
  }
});

test("regionForCity and regionFullName format Indian cities cleanly", () => {
  const chennai = regionForCity("chennai");
  assert.ok(chennai);
  assert.equal(regionFullName(chennai), "Chennai, Tamil Nadu");
  assert.equal(regionFullName(chennai, true), "Chennai");
  assert.equal(regionForCity("bengaluru")?.state, "Karnataka");
  assert.equal(regionForCity("hyderabad")?.state, "Telangana");
  assert.equal(regionForCity("delhi")?.state, "NCT of Delhi");
});

test("groupRegions separates live Indian metros from upcoming cities", () => {
  const built = ["chennai", "bengaluru", "hyderabad", "delhi"];
  const { available, upcoming } = groupRegions(built, (id) => id);
  assert.deepEqual(
    available.map((r) => r.regionId),
    built,
  );
  assert.equal(upcoming.length, 16);
  // Upcoming metros sort before tier2 cities
  assert.equal(upcoming[0].kind, "metro");
  assert.equal(upcoming[upcoming.length - 1].kind, "tier2");
});

test("matchesRegionQuery matches by city, state, or Census code", () => {
  const blr = regionForCity("bengaluru")!;
  assert.equal(matchesRegionQuery(blr, "bengaluru"), true);
  assert.equal(matchesRegionQuery(blr, "karnataka"), true);
  assert.equal(matchesRegionQuery(blr, "29572"), true);
  assert.equal(matchesRegionQuery(blr, "tamil nadu"), false);
});
