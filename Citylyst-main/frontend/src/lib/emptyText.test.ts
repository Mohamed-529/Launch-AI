import assert from "node:assert/strict";
import test from "node:test";
import { idrInText, localizeEmptyText } from "./i18nData.ts";

test("reads Rupiah amounts written either way", () => {
  assert.equal(idrInText("at least IDR 25M"), 25_000_000);
  assert.equal(idrInText("IDR 1.5B"), 1_500_000_000);
  assert.equal(idrInText("IDR 18,000"), 18_000);
  assert.equal(idrInText("Rp2,5 juta"), 2_500_000);
  assert.equal(idrInText("Rp18.000"), 18_000);
  assert.equal(idrInText("no money here"), null);
});

test("budget messages from the backend read in Indonesian with the amount kept", () => {
  assert.equal(
    localizeEmptyText("No tracked business type starts at IDR 15M or less.", "id"),
    "Belum ada jenis usaha yang bisa dimulai dengan modal IDR 15M atau kurang.",
  );
  assert.equal(
    localizeEmptyText("Raise the budget to at least IDR 25M — the lowest entry point (Eatery).", "id"),
    "Naikkan modal ke minimal IDR 25M, modal awal termurah (warung makan).",
  );
  assert.equal(
    localizeEmptyText("No area passed the feasibility, gap and distance filters.", "id"),
    "Belum ada area yang lolos saringan permintaan, ruang usaha, dan jarak.",
  );
  assert.equal(localizeEmptyText("Loosen a filter and run again.", "en"), "Loosen a filter and run again.");
});

test("English numbers in backend text read the Indonesian way", async () => {
  const { idNumberStyle, localizeAvoidNote, localizeStepSummary } = await import("./i18nData.ts");
  assert.equal(idNumberStyle("1,090 cells, 11.6 typical, 2,912.5 avg, 15 plain"), "1.090 cells, 11,6 typical, 2.912,5 avg, 15 plain");
  assert.equal(localizeStepSummary("1,090 H3 cells · 6 open data layers", "id"), "1.090 sel H3 · 6 lapisan data terbuka");
  assert.equal(localizeStepSummary("1,090 H3 cells · 6 open data layers", "en"), "1,090 H3 cells · 6 open data layers");
  assert.equal(
    localizeAvoidNote("16 already operate where similar areas support about 0.8.", "id"),
    "Sudah ada 16 usaha beroperasi, padahal area mirip rata-rata cuma punya ~0,8.",
  );
});

test("the near-a-place condition and the busy-area factor read in Indonesian", async () => {
  const { localizeEmptyText, localizeFactor, localizeStepSummary } = await import("./i18nData.ts");
  assert.equal(
    localizeStepSummary("31,090 cell × business pairs scored · top gap +15.7 · within 1 km of a campus", "id"),
    "31.090 pasangan blok × usaha dihitung · ≤1 km dari kampus",
  );
  assert.equal(
    localizeStepSummary("10,900 cell × business pairs scored · top median gap +3.5", "id"),
    "10.900 pasangan blok × usaha dihitung",
  );
  assert.equal(
    localizeStepSummary("10,900 cell × business pairs scored · nothing passed the filters", "id"),
    "10.900 pasangan blok × usaha dihitung · tidak ada yang lolos filter",
  );
  assert.equal(
    localizeEmptyText("Drop the condition to be near a market, or search the whole city.", "id"),
    "Hapus syarat dekat pasar, atau cari di seluruh kota.",
  );
  assert.deepEqual(localizeFactor("Busy area nearby", "48 hotels · 3 campuses · 9 clinics", "id"), {
    factor: "Kawasan ramai di sekitar",
    valueLabel: "48 hotel · 3 kampus · 9 klinik",
  });
  assert.deepEqual(localizeFactor("Buildings within 1000 m", "15,406 buildings", "id"), {
    factor: "Bangunan dalam radius 1000 m",
    valueLabel: "15.406 bangunan",
  });
  assert.equal(localizeFactor("Local streets within 1000 m", "67.2 km of streets", "id").valueLabel, "67,2 km jalan lokal");
  assert.deepEqual(localizeFactor("Busy area nearby", "48 hotels · 3 campuses", "en"), {
    factor: "Busy area nearby",
    valueLabel: "48 hotels · 3 campuses",
  });
});
