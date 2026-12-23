import assert from "node:assert/strict";
import test from "node:test";
import { splitSentences, summaryLead } from "./summaryLead.ts";

test("splits clean English sentences without breaking on decimals or abbreviations", () => {
  assert.deepEqual(
    splitSentences("Score 91.9 in Adyar. There are 2,912 residents nearby. Check shop rent first!"),
    ["Score 91.9 in Adyar.", "There are 2,912 residents nearby.", "Check shop rent first!"],
  );
  assert.deepEqual(
    splitSentences("Open at No. 12 Anna Salai. Budget Rs. 10L fits."),
    ["Open at No. 12 Anna Salai.", "Budget Rs. 10L fits."],
  );
});

test("summaryLead separates the first two sentences from the remaining detail", () => {
  assert.deepEqual(summaryLead("One. Two. Three. Four.", 2), {
    lead: "One. Two.",
    rest: "Three. Four.",
  });
  assert.deepEqual(summaryLead("Only one sentence."), {
    lead: "Only one sentence.",
    rest: "",
  });
});
