import assert from "node:assert/strict";
import { describe, test } from "node:test";
import type { HexCell } from "@/types/citylyst";
import { GAP_STOPS, cellEdgeColor, cellElevation, cellFillColor, gapColor, gapCss } from "./gapScale.ts";

const cell = (over: Partial<HexCell>): HexCell => ({
  h3_index: "892d9a2c003ffff",
  area_name: "Keputih",
  feasibility: 70,
  expected_count: 5.9,
  existing_count: 0,
  gap: 3,
  eligible: true,
  confidence: "high",
  ...over,
});

/** Perceived brightness, 0–255. Enough to order colours the way a greyscale print would. */
const brightness = ([r, g, b]: number[]) => 0.2126 * r + 0.7152 * g + 0.0722 * b;
const GAPS = Array.from({ length: 81 }, (_, i) => -3.5 + i * 0.1);

describe("gap colour scale", () => {
  test("every legend stop paints exactly its own colour", () => {
    for (const stop of GAP_STOPS) assert.deepEqual(gapColor(stop.gap), stop.color);
  });

  test("values beyond the scale take the end colours", () => {
    assert.deepEqual(gapColor(-12), GAP_STOPS[0].color);
    assert.deepEqual(gapColor(40), GAP_STOPS[GAP_STOPS.length - 1].color);
  });

  test("a value between two stops is the mix of their colours, in proportion", () => {
    const [low, high] = [GAP_STOPS[1], GAP_STOPS[2]];
    const quarter = low.gap + (high.gap - low.gap) * 0.25;
    assert.deepEqual(
      gapColor(quarter),
      low.color.map((channel, i) => Math.round(channel + (high.color[i] - channel) * 0.25)),
    );
  });

  test("from balanced to most room the colour only gets darker, so the order survives greyscale", () => {
    for (let gap = 0.1; gap <= 4.5 + 1e-9; gap += 0.1) {
      assert.ok(
        brightness(gapColor(gap)) < brightness(gapColor(gap - 0.1)),
        `brightness did not fall between ${(gap - 0.1).toFixed(1)} and ${gap.toFixed(1)}`,
      );
    }
  });

  test("crowded and roomy areas differ in hue, not just brightness: blue leads on one side, red on the other", () => {
    const [crowdedR, , crowdedB] = gapColor(-3);
    const [roomyR, , roomyB] = gapColor(3);
    assert.ok(crowdedB > crowdedR, "crowded should lean blue");
    assert.ok(roomyR > roomyB, "roomy should lean red");
  });

  test("the CSS form is the same colour", () => {
    const [r, g, b] = gapColor(2);
    assert.equal(gapCss(2), `rgb(${r} ${g} ${b})`);
  });
});

describe("how one cell is painted", () => {
  test("falling outside the demand threshold changes how faded a cell is, never its hue", () => {
    for (const gap of GAPS) {
      assert.deepEqual(cellFillColor(cell({ gap, eligible: false })).slice(0, 3), gapColor(gap));
      assert.deepEqual(cellEdgeColor(cell({ gap, eligible: false })).slice(0, 3), gapColor(gap));
      assert.deepEqual(cellFillColor(cell({ gap })).slice(0, 3), gapColor(gap));
    }
  });

  test("any cell outside the threshold is fainter than every cell inside it, in fill and in outline", () => {
    const alpha = (paint: (c: HexCell) => number[], eligible: boolean) => GAPS.map((gap) => paint(cell({ gap, eligible }))[3]);
    for (const paint of [cellFillColor, cellEdgeColor]) {
      assert.ok(Math.max(...alpha(paint, false)) < Math.min(...alpha(paint, true)), `${paint.name} mixes the two groups`);
    }
  });

  test("a balanced cell is quieter than one with a clear gap either way", () => {
    for (const paint of [cellFillColor, cellEdgeColor]) {
      const balanced = paint(cell({ gap: 0.2 }))[3];
      assert.ok(balanced < paint(cell({ gap: 2 }))[3]);
      assert.ok(balanced < paint(cell({ gap: -2 }))[3]);
    }
  });

  test("the outline is at least as strong as the fill, since it takes over at street zoom", () => {
    for (const gap of GAPS) {
      for (const eligible of [true, false]) {
        const c = cell({ gap, eligible });
        assert.ok(cellEdgeColor(c)[3] >= cellFillColor(c)[3]);
      }
    }
  });
});

describe("column height", () => {
  test("a cell inside the threshold stands as tall as its demand score", () => {
    assert.equal(cellElevation(cell({ feasibility: 82 })), 82);
  });

  test("a cell outside the threshold stands about a third as tall, never taller than one inside it", () => {
    assert.equal(cellElevation(cell({ feasibility: 60, eligible: false })), 60 * 0.35);
    for (let feasibility = 0; feasibility <= 100; feasibility += 5) {
      assert.ok(cellElevation(cell({ feasibility, eligible: false })) <= cellElevation(cell({ feasibility })));
    }
  });
});
