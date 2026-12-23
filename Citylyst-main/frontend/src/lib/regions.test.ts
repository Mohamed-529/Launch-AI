import assert from "node:assert/strict";
import test from "node:test";
import { EAST_JAVA_REGIONS, groupRegions, matchesRegionQuery, regionForCity, regionFullName } from "./regions.ts";

test("lists all 38 regions of East Java: 29 kabupaten and 9 kota, each BPS code once", () => {
  assert.equal(EAST_JAVA_REGIONS.length, 38);
  assert.equal(EAST_JAVA_REGIONS.filter((r) => r.kind === "kabupaten").length, 29);
  assert.equal(EAST_JAVA_REGIONS.filter((r) => r.kind === "kota").length, 9);
  assert.equal(new Set(EAST_JAVA_REGIONS.map((r) => r.bpsCode)).size, 38);
  for (const r of EAST_JAVA_REGIONS) {
    assert.match(r.bpsCode, /^35(0[1-9]|1\d|2[0-9]|7[1-9])$/, r.name);
    assert.equal(r.kind === "kota", r.bpsCode.startsWith("357"), `${r.name}: kind matches BPS code`);
    const [lon, lat] = r.dot;
    assert.ok(lon > 110.9 && lon < 114.6 && lat < -6.7 && lat > -8.5, `${r.name} dot lies in East Java`);
  }
});

test("links the three built regions to their backend ids and BPS codes", () => {
  assert.equal(regionForCity("surabaya")?.bpsCode, "3578");
  assert.equal(regionForCity("malang")?.bpsCode, "3573"); // Kota Malang, not the regency
  assert.equal(regionForCity("lumajang")?.bpsCode, "3508");
  assert.equal(regionFullName(regionForCity("lumajang")!), "Kabupaten Lumajang");
  assert.equal(regionFullName(regionForCity("lumajang")!, true), "Kab. Lumajang");
});

test("pins built regions in backend order and lists the rest as upcoming, kota first", () => {
  const { available, upcoming } = groupRegions(["surabaya", "malang", "lumajang"], (id) => id);
  assert.deepEqual(
    available.map((r) => r.regionId),
    ["surabaya", "malang", "lumajang"],
  );
  assert.equal(upcoming.length, 35);
  assert.ok(upcoming.every((r) => !r.regionId));
  const firstKab = upcoming.findIndex((r) => r.kind === "kabupaten");
  assert.ok(upcoming.slice(firstKab).every((r) => r.kind === "kabupaten"));
  assert.equal(regionFullName(upcoming[0]), "Kota Batu");
  // Kabupaten Malang stays upcoming even though Kota Malang is built.
  assert.ok(upcoming.some((r) => r.bpsCode === "3507"));
});

test("a hidden region drops back to upcoming; an unknown built region is still pinned", () => {
  const hidden = groupRegions(["surabaya", "malang"], (id) => id);
  assert.ok(hidden.upcoming.some((r) => r.regionId === "lumajang"));
  const extra = groupRegions(["surabaya", "kediri_raya"], () => "Kediri Raya");
  assert.equal(extra.available[1].name, "Kediri Raya");
});

test("search matches names, prefixes and BPS codes word by word", () => {
  const find = (q: string) => EAST_JAVA_REGIONS.filter((r) => matchesRegionQuery(r, q)).map((r) => regionFullName(r));
  assert.deepEqual(find("kab malang"), ["Kabupaten Malang"]);
  assert.deepEqual(find("kota malang"), ["Kota Malang"]);
  assert.equal(find("malang").length, 2);
  assert.deepEqual(find("3509"), ["Kabupaten Jember"]);
  assert.equal(find("  ").length, 38);
});
