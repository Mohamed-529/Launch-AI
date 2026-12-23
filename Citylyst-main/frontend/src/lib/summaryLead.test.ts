import assert from "node:assert/strict";
import test from "node:test";
import { splitSentences, summaryLead } from "./summaryLead.ts";

test("splits sentences but not decimals or thousands", () => {
  assert.deepEqual(splitSentences("Skor 91.9 di Gubeng. Ada 2,912 warga. Cek sewa dulu!"), [
    "Skor 91.9 di Gubeng.",
    "Ada 2,912 warga.",
    "Cek sewa dulu!",
  ]);
});

test("keeps address and money abbreviations inside a sentence", () => {
  assert.deepEqual(splitSentences("Buka di Jl. Raya Darmo dekat No. 12. Modal Rp. 50 juta cukup."), [
    "Buka di Jl. Raya Darmo dekat No. 12.",
    "Modal Rp. 50 juta cukup.",
  ]);
});

test("the lead holds the first two sentences and the rest the others", () => {
  const { lead, rest } = summaryLead("Satu. Dua. Tiga. Empat.");
  assert.equal(lead, "Satu. Dua.");
  assert.equal(rest, "Tiga. Empat.");
});

test("a short summary has nothing behind Show more", () => {
  assert.deepEqual(summaryLead("Only one sentence here."), { lead: "Only one sentence here.", rest: "" });
  assert.deepEqual(summaryLead(""), { lead: "", rest: "" });
});

test("citation brackets and quotes close a sentence too", () => {
  assert.deepEqual(splitSentences('Laundry fits best (top 7%). "Check rent" first.'), [
    "Laundry fits best (top 7%).",
    '"Check rent" first.',
  ]);
});
