import assert from "node:assert/strict";
import { describe, test } from "node:test";
import {
  CELL_SUBLAYER,
  COLOR_MS,
  FADE_MS,
  HEIGHT_FOLLOW_MS,
  LIFT_MS,
  cellTransitions,
  deckOpacity,
  heightTransition,
  timed,
} from "./layerMotion.ts";

describe("reduced motion", () => {
  const reduced = { animate: false, lifting: false };

  test("fades and colour changes happen at once", () => {
    assert.equal(timed(reduced, FADE_MS).duration, 0);
    assert.equal(timed(reduced, COLOR_MS).duration, 0);
  });

  test("heights change at once, even in the middle of a 2D/3D switch", () => {
    assert.equal(heightTransition(reduced).duration, 0);
    assert.equal(heightTransition({ animate: false, lifting: true }).duration, 0);
  });
});

describe("heights", () => {
  test("a 2D/3D switch eases the columns over the lift duration, fast first and settling at the end", () => {
    const { duration, easing } = heightTransition({ animate: true, lifting: true });
    assert.equal(duration, LIFT_MS);
    assert.equal(easing(0), 0);
    assert.equal(easing(1), 1);
    assert.ok(easing(0.5) > 0.5, "ease-out should be past halfway at half time");
  });

  test("outside a switch, heights follow the zoom briskly and evenly", () => {
    const { duration, easing } = heightTransition({ animate: true, lifting: false });
    assert.equal(duration, HEIGHT_FOLLOW_MS);
    assert.equal(easing(0.25), 0.25);
    assert.ok(HEIGHT_FOLLOW_MS < LIFT_MS / 2, "following the zoom must be much quicker than the lift");
  });

  test("a map that passes no motion info (the landing preview) gets the lift", () => {
    assert.equal(heightTransition(undefined).duration, LIFT_MS);
  });

  test("fades keep their duration when motion is allowed, with or without motion info", () => {
    assert.equal(timed({ animate: true, lifting: false }, FADE_MS).duration, FADE_MS);
    assert.equal(timed(undefined, FADE_MS).duration, FADE_MS);
  });
});

describe("hexagon layer transitions", () => {
  test("they go to the layer that draws the cells, never to the wrapper around it", () => {
    const settings = { opacity: timed(undefined, FADE_MS), elevationScale: heightTransition(undefined) };
    const props: Record<string, unknown> = cellTransitions(settings);
    // On the wrapper a transition runs twice and drops its last step (see cellTransitions).
    assert.equal("transitions" in props, false);
    assert.deepEqual(props, { _subLayerProps: { [CELL_SUBLAYER]: { transitions: settings } } });
  });
});

describe("layer opacity", () => {
  test("the value handed to deck.gl comes out on screen as the opacity that was asked for", () => {
    // deck.gl draws a layer at opacity^(1/2.2).
    for (const wanted of [0, 0.22, 0.35, 0.5, 0.65, 0.9, 1]) {
      const onScreen = Math.pow(deckOpacity(wanted), 1 / 2.2);
      assert.ok(Math.abs(onScreen - wanted) < 1e-9, `asked for ${wanted}, would show ${onScreen}`);
    }
  });

  test("out-of-range requests are clamped", () => {
    assert.equal(deckOpacity(-0.4), 0);
    assert.equal(deckOpacity(1.7), 1);
  });
});
