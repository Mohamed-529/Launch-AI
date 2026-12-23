import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { asksAboutCalculatorInput, mentionedBudget, parseBudgetChange, parseBudgetIdr, parseCityId, parseComparePair } from "./query.ts";

describe("follow-ups that change the budget", () => {
  for (const [text, idr] of [
    ["What if my budget is Rp75M?", 75_000_000],
    ["Rp100M", 100_000_000],
    ["what about Rp100M?", 100_000_000],
    ["What if I only have 30 million?", 30_000_000],
    ["kalau modal 30 juta?", 30_000_000],
    ["kalau 30jt?", 30_000_000],
  ] as const) {
    // A question: the advisor answers it, and the amount is only offered as a rerun.
    test(`"${text}" mentions a budget and changes nothing`, () => {
      assert.equal(mentionedBudget(text), idr);
      assert.equal(parseBudgetChange(text), null);
    });
  }

  for (const [text, idr] of [
    ["ubah modal jadi 30 juta", 30_000_000],
    ["ganti budget ke Rp75 juta", 75_000_000],
    ["set my budget to Rp100M", 100_000_000],
    ["jalankan ulang dengan modal 5 juta", 5_000_000],
  ] as const) {
    test(`"${text}" is an instruction`, () => assert.equal(parseBudgetChange(text), idr));
  }

  // The testers' own questions, which used to wipe the chat and rerun the search.
  for (const text of ["kalo jualan kue dari rumah modal 25jt gimana?", "trs kalo modal 5jt bisa apa"]) {
    test(`"${text}" goes to the advisor`, () => assert.equal(parseBudgetChange(text), null));
  }

  // Money about anything else used to re-run the search with that amount as the budget.
  for (const text of [
    "Is #1 still worth it if rent is Rp3M a month?",
    "kalau sewa 3 juta per bulan masih untung?",
    "Can I pay myself a salary of Rp5M?",
    "What if the price per customer is 25k?",
    "With a budget of Rp75M and rent of Rp3M, which is better?",
    "Which spot needs fewer customers if I spend 2 juta on ads each month and hire one person?",
    // Budget comparisons and plans at a given capital go to the advisor's planning tools.
    "Bandingkan modal 30 juta vs 100 juta",
    "kalau modal 30 juta atau 50 juta, mana yang lebih aman?",
    "Buatkan rencana bisnis dengan modal 40 juta",
    "Simulasi modal 75 juta",
  ]) {
    test(`"${text}" is left to the advisor`, () => assert.equal(parseBudgetChange(text), null));
  }

  test("no amount, no budget", () => assert.equal(parseBudgetChange("Which one is safer?"), null));
});

describe("questions the break-even sliders answer", () => {
  test("rent, prices and margin point to the sliders", () => {
    assert.ok(asksAboutCalculatorInput("What if rent is Rp3M?"));
    assert.ok(asksAboutCalculatorInput("kalau harga 20 ribu?"));
    assert.ok(!asksAboutCalculatorInput("Which one is safer for a beginner?"));
  });
});

describe("compare follow-ups", () => {
  test("English and Indonesian", () => {
    assert.deepEqual(parseComparePair("Compare #1 vs #2"), [0, 1]);
    assert.deepEqual(parseComparePair("bandingkan #1 dan #3"), [0, 2]);
  });
  test("one rank, or the same rank twice, is not a pair", () => {
    assert.equal(parseComparePair("compare the top 2"), null);
    assert.equal(parseComparePair("compare #2 vs #2"), null);
  });
});

describe("budgets written the way people type them", () => {
  for (const [text, idr] of [
    ["Saya punya dana 20 juta", 20_000_000],
    ["modal dua puluh juta", 20_000_000],
    ["modal seratus juta", 100_000_000],
    ["dua ratus lima puluh juta", 250_000_000],
    ["tiga belas juta", 13_000_000],
    ["setengah miliar", 500_000_000],
    ["satu setengah miliar", 1_500_000_000],
    ["sekitar 50an juta", 50_000_000],
    ["modal 1,5M", 1_500_000_000],
    ["Rp50M", 50_000_000],
    ["fifty million", 50_000_000],
  ] as const) {
    test(text, () => assert.equal(parseBudgetIdr(text), idr));
  }
  test("no amount, no budget", () => assert.equal(parseBudgetIdr("usaha apa yang cocok di daerah saya?"), null));
});

describe("the city a sentence points at", () => {
  const ids = ["surabaya", "malang", "lumajang"];
  test("the city after 'di' or 'kota saya'", () => {
    assert.equal(parseCityId("cocok bangun usaha apa ya di kota saya, Lumajang?", ids), "lumajang");
    assert.equal(parseCityId("Saya tinggal di Malang dan punya modal 50 juta", ids), "malang");
  });
  test("'dari X ... di Y' picks Y", () => {
    assert.equal(parseCityId("Saya dari Surabaya tapi mau buka usaha di Malang", ids), "malang");
  });
  test("a district that shares the city's name is not the city", () => {
    assert.equal(parseCityId("dekat kecamatan Lumajang", ids), null);
    assert.equal(parseCityId("modal 50 juta", ids), null);
  });
});
