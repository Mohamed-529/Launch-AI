import assert from "node:assert/strict";
import test from "node:test";
import { replyBlocks } from "./replyBlocks.ts";

test("a comparison table keeps its columns and the text around it", () => {
  const blocks = replyBlocks(
    "**For a first-time founder, I lean toward #1.**\n\n| | #1 Coaching Centre | #2 Mobile Accessories |\n|---|---|---|\n| Break-even target | 11/day | 17/day |\n| Initial stock | ₹4L |\n\n- **Why #1:** lower stock outlay.\n- Not yet included: staff salaries.",
  );
  assert.deepEqual(
    blocks.map((b) => b.type),
    ["p", "table", "ul"],
  );
  assert.deepEqual(blocks[1], {
    type: "table",
    head: ["", "#1 Coaching Centre", "#2 Mobile Accessories"],
    rows: [
      ["Break-even target", "11/day", "17/day"],
      ["Initial stock", "₹4L", ""],
    ],
  });
});

test("a table glued to the lines before and after it is still a table", () => {
  const blocks = replyBlocks("Comparison:\n| A | B |\n| :-- | --: |\n| 1 | 2 |\nSo pick A.");
  assert.deepEqual(
    blocks.map((b) => b.type),
    ["p", "table", "p"],
  );
});

test("paragraphs and bullets read as before, and a stray pipe is only text", () => {
  assert.deepEqual(replyBlocks("One\nline.\n- point a\n• point b\n\nTwo | three"), [
    { type: "p", text: "One line." },
    { type: "ul", items: ["point a", "point b"] },
    { type: "p", text: "Two | three" },
  ]);
  assert.deepEqual(
    replyBlocks("| A | B |").map((b) => b.type),
    ["p"],
  );
});
