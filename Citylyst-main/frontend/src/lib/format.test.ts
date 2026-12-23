import assert from "node:assert/strict";
import test from "node:test";
import {
  formatDecimal,
  formatDistance,
  formatInr,
  formatInt,
  formatPct,
  formatSigned,
  formatTypical,
  setFormatLocale,
} from "./format.ts";

test("formats INR in Indian Lakhs/Crores shorthand and en-IN comma grouping", () => {
  setFormatLocale("en");
  assert.equal(formatInr(1_000_000), "₹10L");
  assert.equal(formatInr(250_000), "₹2.5L");
  assert.equal(formatInr(12_500_000), "₹1.25Cr");
  assert.equal(formatInr(20_000_000), "₹2Cr");
  assert.equal(formatInr(18_000), "₹18,000");
  assert.equal(formatInr(-500_000), "-₹5L");
  assert.equal(formatInr(1_000_000, { compact: false }), "₹10,00,000");
  assert.equal(formatInt(47_295), "47,295");
  assert.equal(formatDecimal(91.94), "91.9");
  assert.equal(formatSigned(3.42), "+3.4");
  assert.equal(formatSigned(0), "0.0");
  assert.equal(formatPct(12.5), "12.5%");
  assert.equal(formatDistance(1500), "1.5 km");
  assert.equal(formatDistance(2000), "2 km");
});

test("the similar-area figure is rounded consistently across every screen", () => {
  setFormatLocale("en");
  assert.deepEqual([12.7, 9.96, 5.1, 0.8].map(formatTypical), ["13", "10", "5.1", "0.8"]);
});
