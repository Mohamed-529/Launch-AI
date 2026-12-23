import assert from "node:assert/strict";
import { describe, test } from "node:test";
import {
  CALLOUT_H,
  CALLOUT_W,
  DEFAULT_CALLOUT_PLACEMENT,
  EDGE_GAP,
  LEADER_W,
  cardBox,
  chooseCalloutPlacement,
  type Box,
  type CalloutPlacement,
} from "./calloutPlacement.ts";

const map: Box = { left: 0, top: 0, right: 800, bottom: 600 };
/** The Map view panel in the top-left corner. */
const panel: Box = { left: 12, top: 12, right: 284, bottom: 170 };

const corner = (placement: CalloutPlacement) => `${placement.side}/${placement.rise}`;
const place = (x: number, y: number, obstacles: Box[] = [], bounds: Box = map) =>
  corner(chooseCalloutPlacement({ x, y }, bounds, obstacles));
const touches = (a: Box, b: Box) => a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top;
const inside = (inner: Box, outer: Box) =>
  inner.left >= outer.left && inner.top >= outer.top && inner.right <= outer.right && inner.bottom <= outer.bottom;

describe("where the call-out opens", () => {
  test("in open map it opens up and to the right", () => {
    assert.equal(place(400, 300), "right/up");
    assert.deepEqual(chooseCalloutPlacement({ x: 400, y: 300 }, map, []), DEFAULT_CALLOUT_PLACEMENT);
  });

  test("near the right edge it flips to the left", () => {
    assert.equal(place(700, 300), "left/up");
  });

  test("near the top edge it drops below the hexagon", () => {
    assert.equal(place(400, 40), "right/down");
  });

  test("in the top-right corner it goes left and below", () => {
    assert.equal(place(760, 30), "left/down");
  });

  test("near the bottom edge it stays above, where it already fits", () => {
    assert.equal(place(400, 590), "right/up");
  });

  test("on a narrow screen it stays above the bottom sheet", () => {
    assert.equal(place(120, 360, [], { left: 0, top: 0, right: 375, bottom: 390 }), "right/up");
  });

  test("when the default corner would put the card under a panel, it picks a corner clear of it", () => {
    const anchor = { x: 150, y: 200 };
    const chosen = chooseCalloutPlacement(anchor, map, [panel]);
    assert.ok(!touches(cardBox(anchor, chosen), panel), `${corner(chosen)} still sits under the panel`);
    assert.ok(inside(cardBox(anchor, chosen), map), `${corner(chosen)} is cut off by the map edge`);
  });

  test("a panel nowhere near the card changes nothing", () => {
    assert.equal(place(400, 300, [panel]), "right/up");
  });

  test("being cut off by the map edge is worse than sitting under a panel", () => {
    // Up and to the right is partly under the panel; every other corner leaves the map.
    const tiny: Box = { left: 0, top: 0, right: 420, bottom: 200 };
    const anchor = { x: 160, y: 150 };
    const cover: Box = { left: 300, top: 40, right: 420, bottom: 120 };
    const chosen = chooseCalloutPlacement(anchor, tiny, [cover]);
    assert.ok(inside(cardBox(anchor, chosen), tiny), `${corner(chosen)} leaves the map`);
  });

  test("wherever the hexagon is, the chosen corner keeps the whole card on the map when any corner can", () => {
    const corners: CalloutPlacement[] = [
      { side: "right", rise: "up" },
      { side: "left", rise: "up" },
      { side: "right", rise: "down" },
      { side: "left", rise: "down" },
    ];
    for (let x = 0; x <= map.right; x += 40) {
      for (let y = 0; y <= map.bottom; y += 40) {
        const anchor = { x, y };
        if (!corners.some((candidate) => inside(cardBox(anchor, candidate), map))) continue;
        const chosen = chooseCalloutPlacement(anchor, map, []);
        assert.ok(inside(cardBox(anchor, chosen), map), `at ${x},${y} chose ${corner(chosen)} and lost part of the card`);
      }
    }
  });
});

describe("the card's rectangle", () => {
  test("it sits past the leader line, in the far corner of the call-out's box", () => {
    const up = cardBox({ x: 100, y: 300 }, { side: "right", rise: "up" });
    assert.equal(up.left, 100 + LEADER_W);
    assert.equal(up.right, 100 + CALLOUT_W);
    assert.equal(up.top, 300 - CALLOUT_H);

    const down = cardBox({ x: 100, y: 300 }, { side: "left", rise: "down" });
    assert.equal(down.right, 100 - LEADER_W);
    assert.equal(down.left, 100 - CALLOUT_W);
    assert.equal(down.bottom, 300 + CALLOUT_H);
  });

  test("left and right, up and down are mirror images about the hexagon", () => {
    const anchor = { x: 250, y: 250 };
    const right = cardBox(anchor, { side: "right", rise: "up" });
    const left = cardBox(anchor, { side: "left", rise: "up" });
    assert.equal(right.left - anchor.x, anchor.x - left.right);
    assert.equal(right.right - anchor.x, anchor.x - left.left);

    const up = cardBox(anchor, { side: "right", rise: "up" });
    const down = cardBox(anchor, { side: "right", rise: "down" });
    assert.equal(anchor.y - up.top, down.bottom - anchor.y);
    assert.equal(anchor.y - up.bottom, down.top - anchor.y);
  });
});

describe("on a phone, where no corner has room for the whole leader line", () => {
  // 375 px wide, the results sheet covering the lower half.
  const phone: Box = { left: 0, top: 0, right: 375, bottom: 330 };

  test("the card slides back toward the hexagon and stays whole on the map", () => {
    for (let x = 0; x <= phone.right; x += 15) {
      const anchor = { x, y: 220 };
      const chosen = chooseCalloutPlacement(anchor, phone, []);
      const card = cardBox(anchor, chosen);
      assert.ok(card.left >= phone.left && card.right <= phone.right, `at x ${x} the card spans ${card.left}–${card.right}`);
      assert.ok((chosen.shift ?? 0) <= LEADER_W, `at x ${x} the card slid past the hexagon`);
    }
  });

  test("mid-screen, the slide is just what the edge needs", () => {
    const anchor = { x: 187, y: 220 };
    const chosen = chooseCalloutPlacement(anchor, phone, []);
    const card = cardBox(anchor, chosen);
    assert.ok((chosen.shift ?? 0) > 0);
    // It stops a few pixels short of the edge rather than touching it.
    assert.ok(card.right === phone.right - EDGE_GAP || card.left === phone.left + EDGE_GAP, `${card.left}–${card.right}`);
  });

  test("with room for the whole line, the card does not slide", () => {
    for (const [x, y] of [
      [400, 300],
      [700, 300],
      [400, 40],
    ]) {
      assert.equal(chooseCalloutPlacement({ x, y }, map, []).shift ?? 0, 0, `at ${x},${y}`);
    }
  });
});
