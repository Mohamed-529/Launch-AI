import assert from "node:assert/strict";
import { describe, test } from "node:test";
import type { LngLat } from "../../types/citylyst.ts";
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

// Five leads in Lumajang town, a few kilometres apart (the case that stacked at regency zoom).
const LUMAJANG_TOWN: LngLat[] = [
  [113.2241, -8.1337],
  [113.2302, -8.1251],
  [113.2155, -8.1398],
  [113.2389, -8.1302],
  [113.2198, -8.1189],
];

describe("framing results", () => {
  test("every lead lands inside the map, clear of the padding", () => {
    const { center, zoom } = fitView(LUMAJANG_TOWN, MAP);
    for (const p of LUMAJANG_TOWN) {
      const [x, y] = screen(p, center, zoom);
      assert.ok(x >= MAP.padding - 0.5 && x <= MAP.width - MAP.padding + 0.5, `x ${x}`);
      assert.ok(y >= MAP.padding - 0.5 && y <= MAP.height - MAP.padding + 0.5, `y ${y}`);
    }
  });

  test("on a phone every lead stays between the toolbar and the results sheet", () => {
    const phone = { width: 375, height: 730, padding: 32, coveredTop: 88, coveredBottom: 422, maxZoom: 14, minZoom: 9 };
    const { center, zoom } = fitView(LUMAJANG_TOWN, phone);
    const ys = LUMAJANG_TOWN.map((p) => screen(p, center, zoom, phone.height)[1]);
    // The map centres the camera in the uncovered strip, so shift the plain projection there.
    const shift = (phone.coveredTop + phone.height - phone.coveredBottom) / 2 - phone.height / 2;
    for (const y of ys) {
      assert.ok(y + shift >= phone.coveredTop, `under the toolbar: ${y + shift}`);
      assert.ok(y + shift <= phone.height - phone.coveredBottom, `under the sheet: ${y + shift}`);
    }
  });

  test("leads in one small town are framed far closer than the regency's opening zoom", () => {
    const { zoom } = fitView(LUMAJANG_TOWN, MAP);
    assert.ok(zoom > 12.5, `zoom ${zoom}`);
  });

  test("the widest axis decides: the span fills the room on that side", () => {
    // A higher limit than the map's, so the clamp does not hide the fit itself.
    const { center, zoom } = fitView(LUMAJANG_TOWN, { ...MAP, maxZoom: 18 });
    const xs = LUMAJANG_TOWN.map((p) => screen(p, center, zoom)[0]);
    const ys = LUMAJANG_TOWN.map((p) => screen(p, center, zoom)[1]);
    const fillsWidth = Math.abs(Math.max(...xs) - Math.min(...xs) - (MAP.width - 2 * MAP.padding)) < 1;
    const fillsHeight = Math.abs(Math.max(...ys) - Math.min(...ys) - (MAP.height - 2 * MAP.padding)) < 1;
    assert.ok(fillsWidth || fillsHeight);
  });

  test("on a phone the leads stay above the results sheet", () => {
    const phone = { ...MAP, width: 375, height: 640, coveredBottom: 330, padding: 40 };
    const { center, zoom } = fitView(LUMAJANG_TOWN, phone);
    for (const p of LUMAJANG_TOWN) {
      const [, y] = screen(p, center, zoom, phone.height, phone.coveredBottom);
      assert.ok(y <= phone.height - phone.coveredBottom - phone.padding + 0.5, `y ${y}`);
    }
  });

  test("one place, or places on the same spot, get the closest zoom allowed", () => {
    assert.equal(fitView([LUMAJANG_TOWN[0]], MAP).zoom, MAP.maxZoom);
    assert.equal(fitView([LUMAJANG_TOWN[0], LUMAJANG_TOWN[0]], MAP).zoom, MAP.maxZoom);
    assert.deepEqual(fitView([LUMAJANG_TOWN[0]], MAP).center.map((v) => +v.toFixed(6)), LUMAJANG_TOWN[0]);
  });

  test("places far apart never pull the camera out past the farthest zoom", () => {
    const { zoom } = fitView(
      [
        [112.0, -7.0],
        [114.5, -8.5],
      ],
      MAP,
    );
    assert.equal(zoom, MAP.minZoom);
  });
});
