import assert from "node:assert/strict";
import test from "node:test";
import {
  asksAboutCalculatorInput,
  mentionedBudget,
  parseArea,
  parseBudgetChange,
  parseBudgetInr,
  parseBudgetWords,
  parseCityId,
  parseComparePair,
  parseDistanceKm,
} from "./query.ts";

test("parseBudgetInr parses Indian Lakhs, Crores, grouped INR, and words", () => {
  assert.equal(parseBudgetInr("₹10L"), 1_000_000);
  assert.equal(parseBudgetInr("INR 15 lakh"), 1_500_000);
  assert.equal(parseBudgetInr("Rs. 1.2 Cr"), 12_000_000);
  assert.equal(parseBudgetInr("₹10,00,000"), 1_000_000);
  assert.equal(parseBudgetInr("budget 7.5 lakhs"), 750_000);
  assert.equal(parseBudgetInr("500k"), 500_000);
  assert.equal(parseBudgetWords("ten lakhs"), 1_000_000);
  assert.equal(parseBudgetWords("half crore"), 5_000_000);
});

test("parseCityId detects Indian metros and respects direction words", () => {
  const cities = ["chennai", "bengaluru", "hyderabad", "delhi"];
  assert.equal(parseCityId("Where should I open a coffee shop in Chennai?", cities), "chennai");
  assert.equal(parseCityId("Looking for a pharmacy site in Bangalore", cities), "bengaluru");
  assert.equal(parseCityId("Best laundry area near Hyderabad", cities), "hyderabad");
  assert.equal(parseCityId("Open a bakery in New Delhi", cities), "delhi");
  assert.equal(parseCityId("Moving from Chennai to Bengaluru", cities), "bengaluru");
  assert.equal(parseCityId("Not Delhi, check Hyderabad", cities), "hyderabad");
});

test("mentionedBudget ignores rents, tickets, and multi-figure comparisons", () => {
  assert.equal(mentionedBudget("My budget is ₹10L"), 1_000_000);
  assert.equal(mentionedBudget("₹15L"), 1_500_000);
  assert.equal(mentionedBudget("Monthly rent is ₹1.5L"), null);
  assert.equal(mentionedBudget("Compare ₹8L vs ₹15L"), null);
  assert.equal(mentionedBudget("Set capital to ₹20L"), 2_000_000);
});

test("parseBudgetChange only fires on imperative budget changes, never questions", () => {
  assert.equal(parseBudgetChange("Change budget to ₹15L"), 1_500_000);
  assert.equal(parseBudgetChange("Raise capital to 20 lakhs"), 2_000_000);
  assert.equal(parseBudgetChange("Can I change budget to ₹15L?"), null);
  assert.equal(parseBudgetChange("My budget is ₹15L"), null);
});

test("parseDistanceKm, parseArea, parseComparePair, and calculator detection", () => {
  assert.equal(parseDistanceKm("within 2.5 km of Anna University"), 2.5);
  assert.equal(parseDistanceKm("no distance"), null);
  const areas = [
    { name: "Adyar", position: [80.2565, 13.0067] as [number, number] },
    { name: "Indiranagar", position: [77.6412, 12.9784] as [number, number] },
  ];
  assert.deepEqual(parseArea("Show areas near Indiranagar", areas), areas[1]);
  assert.deepEqual(parseComparePair("Compare #1 vs #3"), [0, 2]);
  assert.equal(parseComparePair("Tell me about #1"), null);
  assert.equal(asksAboutCalculatorInput("What if rent is higher?"), true);
  assert.equal(asksAboutCalculatorInput("Which locality has the most students?"), false);
});
