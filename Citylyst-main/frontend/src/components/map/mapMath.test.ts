import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { cellToLatLng, greatCircleDistance, gridDisk, gridRingUnsafe, latLngToCell } from "h3-js";
import {
  FLY_MAX_MS,
  FLY_MIN_MS,
  SWEEP_OPEN_KM,
  columnOpacityFor,
  edgeOpacityFor,
  elevationScaleFor,
  fillOpacityFor,
  flightDurationMs,
  ringForRadius,
  sweepGeometry,
  sweepState,
} from "./mapMath.ts";

/** Every zoom the map allows (9.5–17), and a little beyond, in fine steps. */
const ZOOMS = Array.from({ length: 181 }, (_, i) => 9 + i * 0.05);
const near = (actual: number, expected: number, tolerance = 1e-9) =>
  assert.ok(Math.abs(actual - expected) <= tolerance, `expected ${expected}, got ${actual}`);

describe("flat cells by zoom", () => {
  test("at city scale the fill is at full strength and there is no outline", () => {
    for (const zoom of [9.5, 11.15, 12, 12.5]) {
      assert.equal(fillOpacityFor(zoom), 1);
      assert.equal(edgeOpacityFor(zoom), 0);
    }
  });

  test("at street scale a light tint is left under a full outline", () => {
    for (const zoom of [14.5, 15, 16, 17]) {
      near(fillOpacityFor(zoom), 0.22);
      assert.equal(edgeOpacityFor(zoom), 1);
    }
  });

  test("zooming in only ever fades the fill and only ever strengthens the outline", () => {
    for (let i = 1; i < ZOOMS.length; i++) {
      assert.ok(fillOpacityFor(ZOOMS[i]) <= fillOpacityFor(ZOOMS[i - 1]) + 1e-12, `fill rose at zoom ${ZOOMS[i]}`);
      assert.ok(edgeOpacityFor(ZOOMS[i]) >= edgeOpacityFor(ZOOMS[i - 1]) - 1e-12, `outline fell at zoom ${ZOOMS[i]}`);
    }
  });

  test("the fill does not jump where its two slopes meet", () => {
    near(fillOpacityFor(13.75), 0.5);
    near(fillOpacityFor(13.75 - 1e-6), fillOpacityFor(13.75 + 1e-6), 1e-5);
  });

  test("cells are never faint in both forms at once: the outline is up before the fill is down", () => {
    for (const zoom of ZOOMS) {
      const strongest = Math.max(fillOpacityFor(zoom), edgeOpacityFor(zoom));
      assert.ok(strongest >= 0.5 - 1e-9, `at zoom ${zoom} fill and outline are both under 50%`);
    }
  });

  test("the view a selected recommendation lands on (zoom 14.4, read in quarter steps) is outline mode", () => {
    const shown = Math.round(14.4 * 4) / 4;
    near(fillOpacityFor(shown), 0.22);
    assert.equal(edgeOpacityFor(shown), 1);
  });
});

describe("3D columns by zoom", () => {
  test("columns are near-solid at city scale and see-through at street scale", () => {
    near(columnOpacityFor(11.15), 0.9);
    near(columnOpacityFor(12.5), 0.9);
    near(columnOpacityFor(14.5), 0.65);
    near(columnOpacityFor(17), 0.65);
  });

  test("columns never turn fully solid and never fade below 65%", () => {
    for (const zoom of ZOOMS) {
      const opacity = columnOpacityFor(zoom);
      assert.ok(opacity <= 0.9 + 1e-9 && opacity >= 0.65 - 1e-9, `opacity ${opacity} at zoom ${zoom}`);
    }
  });

  test("a full-demand column stands about 2.8 km tall at the city view it was tuned for", () => {
    near(100 * elevationScaleFor(11.15), 2800, 1e-6);
  });

  test("columns shrink as the user zooms in, within fixed limits", () => {
    for (let i = 1; i < ZOOMS.length; i++) {
      assert.ok(elevationScaleFor(ZOOMS[i]) <= elevationScaleFor(ZOOMS[i - 1]) + 1e-12);
    }
    assert.equal(elevationScaleFor(5), 34);
    assert.equal(elevationScaleFor(20), 2.5);
  });
});

describe("camera flight duration", () => {
  const chennai: [number, number] = [80.27, 13.08];
  const viewportPx: [number, number] = [680, 800];
  const at = (to: [number, number], toZoom = 14.4, fromZoom = 14.4) =>
    flightDurationMs({ from: chennai, to, fromZoom, toZoom, viewportPx });

  test("going nowhere takes the minimum", () => {
    assert.equal(at(chennai), FLY_MIN_MS);
  });

  test("a hop to the neighbouring cell (about 350 m) stays short", () => {
    const hop = at([80.27 + 350 / (111_320 * Math.cos((13.08 * Math.PI) / 180)), 13.08]);
    assert.ok(hop > FLY_MIN_MS && hop < 750, `hop took ${hop} ms`);
  });

  test("a flight across the city takes the maximum", () => {
    assert.equal(at([80.15, 13.0]), FLY_MAX_MS);
  });

  test("two zoom levels alone are worth the full duration, one is worth half the range", () => {
    assert.equal(at(chennai, 14.4, 12.4), FLY_MAX_MS);
    assert.equal(at(chennai, 14.4, 13.4), (FLY_MIN_MS + FLY_MAX_MS) / 2);
  });

  test("a longer trip never takes less time, and the result stays within the limits", () => {
    let previous = 0;
    for (let metres = 0; metres <= 12_000; metres += 250) {
      const ms = at([80.27, 13.08 + metres / 110_570]);
      assert.ok(ms >= previous, `${metres} m took ${ms} ms, less than a shorter trip`);
      assert.ok(ms >= FLY_MIN_MS && ms <= FLY_MAX_MS);
      previous = ms;
    }
  });

  test("the same trip is shorter on a bigger map, where it crosses less of the screen", () => {
    const to: [number, number] = [80.274, 13.083];
    const small = flightDurationMs({ from: chennai, to, fromZoom: 14.4, toZoom: 14.4, viewportPx: [375, 400] });
    const large = flightDurationMs({ from: chennai, to, fromZoom: 14.4, toZoom: 14.4, viewportPx: [1600, 900] });
    assert.ok(large < small, `large ${large} ms, small ${small} ms`);
  });
});

describe("entrance sweep: distances", () => {
  const origin: [number, number] = [80.27, 13.08];
  const centre = latLngToCell(origin[1], origin[0], 9);
  const cells = gridDisk(centre, 8);
  const geometry = sweepGeometry(cells, origin);

  test("the cell under the origin is measured as right there", () => {
    assert.ok(geometry.distanceKm(centre) < 0.25, `${geometry.distanceKm(centre)} km`);
  });

  test("distances agree with great-circle distances to within 1%", () => {
    for (const h3 of gridRingUnsafe(centre, 8)) {
      const truth = greatCircleDistance(cellToLatLng(h3), [origin[1], origin[0]], "km");
      const got = geometry.distanceKm(h3);
      assert.ok(Math.abs(got - truth) / truth < 0.01, `${h3}: ${got} km vs ${truth} km`);
    }
  });

  test("the farthest cell sets the sweep's reach, and the soft edge is a fixed share of it", () => {
    const farthest = Math.max(...cells.map((h3) => geometry.distanceKm(h3)));
    assert.equal(geometry.maxKm, farthest);
    assert.equal(geometry.featherKm, Math.max(0.8, farthest * 0.22));
  });

  test("a small patch still gets a soft edge wide enough to see", () => {
    assert.equal(sweepGeometry([centre], origin).featherKm, 0.8);
  });

  test("a cell that was not measured reads as 0, so it is never left hidden", () => {
    assert.equal(geometry.distanceKm("not-a-cell"), 0);
  });
});

describe("entrance sweep: state", () => {
  const layer = { hasLayer: true, layerReady: true, revealNonce: 0, maxKm: 10, featherKm: 2.2 };

  test("a layer that has just arrived starts fully hidden", () => {
    const state = sweepState({ ...layer, wipe: { nonce: null, t: 0 } });
    assert.deepEqual(state, { progress: 0, done: false, frontKm: 0, awaiting: false });
  });

  test("the front only moves outward", () => {
    let previous = -1;
    for (let t = 0; t < 1; t += 0.02) {
      const { frontKm } = sweepState({ ...layer, wipe: { nonce: 0, t } });
      assert.ok(frontKm > previous, `front went back at t=${t}`);
      previous = frontKm;
    }
  });

  test("by the last frame the farthest cell is past the soft edge, fully shown", () => {
    const { frontKm } = sweepState({ ...layer, wipe: { nonce: 0, t: 0.9999 } });
    assert.ok(frontKm - layer.featherKm >= layer.maxKm - 0.001, `front at ${frontKm} km`);
  });

  test("a finished sweep leaves the layer wide open", () => {
    const state = sweepState({ ...layer, wipe: { nonce: 0, t: 1 } });
    assert.deepEqual(state, { progress: 1, done: true, frontKm: SWEEP_OPEN_KM, awaiting: false });
  });

  test("a search that brings a different layer owes a new entrance: old progress does not count", () => {
    const state = sweepState({ ...layer, revealNonce: 1, wipe: { nonce: 0, t: 1 } });
    assert.deepEqual(state, { progress: 0, done: false, frontKm: 0, awaiting: false });
  });

  test("while that different layer is still loading, the one on screen bows out without being masked", () => {
    const state = sweepState({ ...layer, revealNonce: 1, layerReady: false, wipe: { nonce: 0, t: 1 } });
    assert.equal(state.awaiting, true);
    assert.equal(state.frontKm, SWEEP_OPEN_KM);
  });

  test("switching layers without a new search (same reveal) neither hides nor re-sweeps", () => {
    const state = sweepState({ ...layer, layerReady: false, wipe: { nonce: 0, t: 1 } });
    assert.equal(state.awaiting, false);
    assert.equal(state.frontKm, SWEEP_OPEN_KM);
  });

  test("with no layer on the map there is nothing to wait for or to mask", () => {
    const state = sweepState({ ...layer, hasLayer: false, layerReady: false, wipe: { nonce: null, t: 0 } });
    assert.equal(state.awaiting, false);
    assert.equal(state.frontKm, SWEEP_OPEN_KM);
  });
});

describe("the counted area drawn on the map", () => {
  test("uses the rings the backend sums for every catchment in the catalogue", () => {
    for (const [radius, ring] of [
      [500, 1],
      [800, 2],
      [1000, 3],
      [1200, 4],
      [1500, 4],
    ] as const) {
      assert.equal(ringForRadius(radius), ring, `${radius} m`);
    }
  });
});
