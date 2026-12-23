import assert from "node:assert/strict";
import { describe, test } from "node:test";
import type { LngLat } from "../../types/launchgrid.ts";
import { fitView } from "./fitView.ts";

const MAP = { width: 1000, height: 700, padding: 80, maxZoom: 14, minZoom: 9 };

/** Where a point lands on the map, in pixels from the top-left corner, for a given camera. */
function screen([lng, lat]: LngLat, center: LngLat, zoom: number, height = MAP.height, coveredBottom = 0) {
  const world = 512 * 2 ** zoom;
  const px = (p: LngLat) => {
    const sin = Math.sin((p[1] * Math.PI) / 180);
    return [((p[0] + 180) / 360) * world, (0.5 - Math.log((1 + sin) / (1 - sin)) / (4 * Math.PI)) * world];
  };
  const [x, y] = px([lng, lat]);
  const [cx, cy] = px(center);
  // With bottom padding the centre sits in the middle of the uncovered part.
  return [x - cx + MAP.width / 2, y - cy + (height - coveredBottom) / 2];
}

// Five leads in central Hyderabad, a few kilometres apart (the case that stacked at metro zoom).
const HYDERABAD_CLUSTER: LngLat[] = [
  [78.4483, 17.4375],
  [78.4544, 17.4461],
  [78.4397, 17.4314],
  [78.4631, 17.441],
  [78.444, 17.4523],
];

describe("framing results", () => {
  test("every lead lands inside the map, clear of the padding", () => {
    const { center, zoom } = fitView(HYDERABAD_CLUSTER, MAP);
    for (const p of HYDERABAD_CLUSTER) {
      const [x, y] = screen(p, center, zoom);
      assert.ok(x >= MAP.padding - 0.5 && x <= MAP.width - MAP.padding + 0.5, `x ${x}`);
      assert.ok(y >= MAP.padding - 0.5 && y <= MAP.height - MAP.padding + 0.5, `y ${y}`);
    }
  });

  test("on a phone every lead stays between the toolbar and the results sheet", () => {
    const phone = { width: 375, height: 730, padding: 32, coveredTop: 88, coveredBottom: 422, maxZoom: 14, minZoom: 9 };
    const { center, zoom } = fitView(HYDERABAD_CLUSTER, phone);
    const ys = HYDERABAD_CLUSTER.map((p) => screen(p, center, zoom, phone.height)[1]);
    // The map centres the camera in the uncovered strip, so shift the plain projection there.
    const shift = (phone.coveredTop + phone.height - phone.coveredBottom) / 2 - phone.height / 2;
    for (const y of ys) {
      assert.ok(y + shift >= phone.coveredTop, `under the toolbar: ${y + shift}`);
      assert.ok(y + shift <= phone.height - phone.coveredBottom, `under the sheet: ${y + shift}`);
    }
  });

  test("leads in one district are framed far closer than the metro opening zoom", () => {
    const { zoom } = fitView(HYDERABAD_CLUSTER, MAP);
    assert.ok(zoom > 12.5, `zoom ${zoom}`);
  });

  test("the widest axis decides: the span fills the room on that side", () => {
    // A higher limit than the map's, so the clamp does not hide the fit itself.
    const { center, zoom } = fitView(HYDERABAD_CLUSTER, { ...MAP, maxZoom: 18 });
    const xs = HYDERABAD_CLUSTER.map((p) => screen(p, center, zoom)[0]);
    const ys = HYDERABAD_CLUSTER.map((p) => screen(p, center, zoom)[1]);
    const fillsWidth = Math.abs(Math.max(...xs) - Math.min(...xs) - (MAP.width - 2 * MAP.padding)) < 1;
    const fillsHeight = Math.abs(Math.max(...ys) - Math.min(...ys) - (MAP.height - 2 * MAP.padding)) < 1;
    assert.ok(fillsWidth || fillsHeight);
  });

  test("on a phone the leads stay above the results sheet", () => {
    const phone = { ...MAP, width: 375, height: 640, coveredBottom: 330, padding: 40 };
    const { center, zoom } = fitView(HYDERABAD_CLUSTER, phone);
    for (const p of HYDERABAD_CLUSTER) {
      const [, y] = screen(p, center, zoom, phone.height, phone.coveredBottom);
      assert.ok(y <= phone.height - phone.coveredBottom - phone.padding + 0.5, `y ${y}`);
    }
  });

  test("one place, or places on the same spot, get the closest zoom allowed", () => {
    assert.equal(fitView([HYDERABAD_CLUSTER[0]], MAP).zoom, MAP.maxZoom);
    assert.equal(fitView([HYDERABAD_CLUSTER[0], HYDERABAD_CLUSTER[0]], MAP).zoom, MAP.maxZoom);
    assert.deepEqual(
      fitView([HYDERABAD_CLUSTER[0]], MAP).center.map((v) => +v.toFixed(6)),
      HYDERABAD_CLUSTER[0],
    );
  });

  test("places far apart never pull the camera out past the farthest zoom", () => {
    const { zoom } = fitView(
      [
        [77.59, 12.97],
        [80.27, 13.08],
      ],
      MAP,
    );
    assert.equal(zoom, MAP.minZoom);
  });
});
