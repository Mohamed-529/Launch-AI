import assert from "node:assert/strict";
import test from "node:test";
import { inrInText, localizeAvoidNote, localizeEmptyText, localizeFactor, localizeStepSummary } from "./i18nData.ts";

test("reads INR amounts written in Lakhs, Crores, or plain rupees", () => {
  assert.equal(inrInText("at least ₹10L"), 1_000_000);
  assert.equal(inrInText("₹1.5Cr"), 15_000_000);
  assert.equal(inrInText("₹2.5 lakhs"), 250_000);
  assert.equal(inrInText("₹18,000"), 18_000);
  assert.equal(inrInText("no money here"), null);
});

test("empty-state messages pass through cleanly in English", () => {
  assert.equal(
    localizeEmptyText("No tracked business type starts at ₹2L or less.", "en"),
    "No tracked business type starts at ₹2L or less.",
  );
  assert.equal(localizeEmptyText("Loosen a filter and run again.", "en"), "Loosen a filter and run again.");
});

test("step summaries, avoid notes, and factor labels pass through cleanly", () => {
  assert.equal(localizeStepSummary("1,090 H3 cells · 6 open data layers", "en"), "1,090 H3 cells · 6 open data layers");
  assert.equal(localizeStepSummary(undefined, "en"), "");
  assert.equal(
    localizeAvoidNote("16 already operate where similar areas support about 0.8.", "en"),
    "16 already operate where similar areas support about 0.8.",
  );
  assert.deepEqual(localizeFactor("Busy area nearby", "48 hotels · 3 campuses", "en"), {
    factor: "Busy area nearby",
    valueLabel: "48 hotels · 3 campuses",
  });
});
