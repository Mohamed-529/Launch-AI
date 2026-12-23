import assert from "node:assert/strict";
import test from "node:test";
import { replyBlocks } from "./replyBlocks.ts";

test("a comparison table keeps its columns and the text around it", () => {
  const blocks = replyBlocks(
    "**Untuk pemula, aku condong ke #1.**\n\n| | #1 Bimbel | #2 Konter HP |\n|---|---|---|\n| Target balik modal | 11/hari | 17/hari |\n| Stok awal | Rp4 juta |\n\n- **Kenapa #1:** stok lebih kecil.\n- Belum dihitung: gaji.",
  );
  assert.deepEqual(blocks.map((b) => b.type), ["p", "table", "ul"]);
  assert.deepEqual(blocks[1], {
    type: "table",
    head: ["", "#1 Bimbel", "#2 Konter HP"],
    rows: [
      ["Target balik modal", "11/hari", "17/hari"],
      ["Stok awal", "Rp4 juta", ""],
    ],
  });
});

test("a table glued to the lines before and after it is still a table", () => {
  const blocks = replyBlocks("Bandingannya:\n| A | B |\n| :-- | --: |\n| 1 | 2 |\nJadi pilih A.");
  assert.deepEqual(blocks.map((b) => b.type), ["p", "table", "p"]);
});

test("paragraphs and bullets read as before, and a stray pipe is only text", () => {
  assert.deepEqual(replyBlocks("Satu\nbaris.\n- poin a\n• poin b\n\nDua | tiga"), [
    { type: "p", text: "Satu baris." },
    { type: "ul", items: ["poin a", "poin b"] },
    { type: "p", text: "Dua | tiga" },
  ]);
  assert.deepEqual(replyBlocks("| A | B |").map((b) => b.type), ["p"]);
});
