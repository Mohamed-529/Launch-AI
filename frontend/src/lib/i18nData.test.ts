import assert from "node:assert/strict";
import test from "node:test";
import {
  BUSY_AREA_FACTOR,
  inrInText,
  localizeAnchorType,
  localizeChecklistItem,
  localizeHoldoutSeriesLabel,
  localizeRankingBasisName,
  localizeSearchKind,
  localizeTopFactor,
} from "./i18nData.ts";

test("Indian display helpers pass through clean English domain copy", () => {
  assert.equal(BUSY_AREA_FACTOR, "Busy area nearby");
  assert.equal(localizeAnchorType("campus"), "Campus");
  assert.equal(localizeAnchorType("station"), "Metro / rail station");
  assert.equal(localizeAnchorType("office"), "Office / IT park");
  assert.equal(localizeRankingBasisName("opportunity"), "Opportunity Score");
  assert.equal(localizeRankingBasisName("viability"), "Demand Score");
  assert.equal(localizeSearchKind("zone"), "Zone");
  assert.equal(localizeSearchKind("ward"), "Ward");
  assert.equal(localizeHoldoutSeriesLabel("model", "LaunchGrid Model"), "LaunchGrid Model");
  assert.deepEqual(localizeTopFactor("Population density", "2,450 people"), {
    factor: "Population density",
    valueLabel: "2,450 people",
  });
});

test("inrInText parses Indian currency values in Lakhs, Crores, and grouped rupees", () => {
  assert.equal(inrInText("Budget around ₹10L works well"), 1_000_000);
  assert.equal(inrInText("Estimated setup ₹1.5 Cr"), 15_000_000);
  assert.equal(inrInText("Monthly rent ₹45,000"), 45_000);
  assert.equal(inrInText("No currency mentioned here"), null);
});

test("localizeChecklistItem preserves Indian survey checklist items", () => {
  const item = {
    id: "rent_quote",
    title: "Confirm monthly shop rent",
    detail: "Verify commercial lease terms and deposit with nearby landlords.",
    priority: "must" as const,
  };
  assert.deepEqual(localizeChecklistItem(item), item);
});
