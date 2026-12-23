import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { raiseCamera, raisedOffset, type RaiseCamera } from "./raise.ts";

const degrees = (value: number) => (value * Math.PI) / 180;

/** A 1200×800 map tilted 50°, at about the scale of the city view. */
const camera: RaiseCamera = { cx: 600, cy: 400, distance: 1202, pitchRad: degrees(50), pxPerMetre: 0.0292 };

/**
 * An independent reference: an explicit pinhole camera looking at the map centre.
 * The ground point is found by intersecting the view ray with the ground plane, lifted,
 * and projected again with dot products — no shared algebra with `raisedOffset`.
 */
function reference(ground: { x: number; y: number }, heightM: number, cam: RaiseCamera): [number, number] {
  const sin = Math.sin(cam.pitchRad);
  const cos = Math.cos(cam.pitchRad);
  const dot = (a: number[], b: number[]) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
  const eye = [0, -cam.distance * sin, cam.distance * cos];
  const right = [1, 0, 0];
  const up = [0, cos, sin];
  const forward = [0, sin, -cos];
  const u = ground.x - cam.cx;
  const v = cam.cy - ground.y;
  const ray = [0, 1, 2].map((i) => u * right[i] + v * up[i] + cam.distance * forward[i]);
  const reach = -eye[2] / ray[2];
  const lifted = [eye[0] + reach * ray[0], eye[1] + reach * ray[1], heightM * cam.pxPerMetre];
  const fromEye = lifted.map((value, i) => value - eye[i]);
  const depth = dot(fromEye, forward);
  return [
    cam.cx + (dot(fromEye, right) * cam.distance) / depth - ground.x,
    cam.cy - (dot(fromEye, up) * cam.distance) / depth - ground.y,
  ];
}

describe("lifting a marker onto a column top", () => {
  test("with no height there is no shift", () => {
    assert.deepEqual(raisedOffset({ x: 500, y: 300 }, 0, camera), [0, 0]);
    assert.deepEqual(raisedOffset({ x: 500, y: 300 }, -20, camera), [0, 0]);
  });

  test("at the centre of the view a column top is straight above its foot", () => {
    const [dx, dy] = raisedOffset({ x: camera.cx, y: camera.cy }, 2000, camera);
    assert.ok(Math.abs(dx) < 1e-9, `sideways shift ${dx}`);
    assert.ok(dy < 0, "the top must be drawn higher on screen");
  });

  test("away from the centre a tall column leans outward, to the side it stands on", () => {
    const [right] = raisedOffset({ x: camera.cx + 400, y: camera.cy }, 2800, camera);
    const [left] = raisedOffset({ x: camera.cx - 400, y: camera.cy }, 2800, camera);
    assert.ok(right > 5, `right-hand column leaned ${right} px`);
    assert.ok(Math.abs(left + right) < 1e-9, "the lean must mirror across the centre line");
  });

  test("a taller column is lifted further", () => {
    let previous = 0;
    for (let height = 200; height <= 3000; height += 200) {
      const lift = -raisedOffset({ x: 700, y: 450 }, height, camera)[1];
      assert.ok(lift > previous, `${height} m lifted ${lift} px, not more than a shorter column`);
      previous = lift;
    }
  });

  test("it matches an explicit pinhole camera at 300 random points, heights and tilts", () => {
    let seed = 7;
    const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
    let worst = 0;
    for (let i = 0; i < 300; i++) {
      const cam = { ...camera, pitchRad: degrees(random() * 60) };
      const ground = { x: random() * 1200, y: 150 + random() * 650 };
      const height = random() * 3000;
      const got = raisedOffset(ground, height, cam);
      const want = reference(ground, height, cam);
      worst = Math.max(worst, Math.abs(got[0] - want[0]), Math.abs(got[1] - want[1]));
    }
    assert.ok(worst < 1e-6, `worst difference ${worst} px`);
  });

  test("a point at or beyond the horizon, or a column reaching the camera, is left where it is", () => {
    const steep = { ...camera, pitchRad: degrees(80) };
    assert.deepEqual(raisedOffset({ x: 600, y: -2000 }, 500, steep), [0, 0]);
    assert.deepEqual(raisedOffset({ x: camera.cx, y: camera.cy }, 1e9, camera), [0, 0]);
  });
});

describe("reading the camera from the map", () => {
  const fakeMap = (over: { pitch?: number; zoom?: number; lat?: number; height?: number } = {}) => ({
    getCenter: () => ({ lng: 112.75, lat: over.lat ?? -7.28 }),
    getZoom: () => over.zoom ?? 14.4,
    getPitch: () => over.pitch ?? 50,
    getVerticalFieldOfView: () => 36.87,
    project: () => ({ x: 340, y: 399 }),
    getContainer: () => ({ clientHeight: over.height ?? 798 }),
  });

  test("the map centre is the point the perspective converges on", () => {
    const cam = raiseCamera(fakeMap());
    assert.equal(cam.cx, 340);
    assert.equal(cam.cy, 399);
    assert.ok(Math.abs(cam.pitchRad - degrees(50)) < 1e-12);
  });

  test("the camera sits 1.5 map heights from the centre at MapLibre's default field of view", () => {
    const cam = raiseCamera(fakeMap({ height: 800 }));
    assert.ok(Math.abs(cam.distance - 1200) < 0.5, `distance ${cam.distance}`);
  });

  test("one zoom level doubles the pixels a metre covers", () => {
    const near = raiseCamera(fakeMap({ zoom: 15 })).pxPerMetre;
    const far = raiseCamera(fakeMap({ zoom: 14 })).pxPerMetre;
    assert.ok(Math.abs(near / far - 2) < 1e-9);
  });

  test("at the equator and zoom 0 the whole world is 512 px wide", () => {
    const cam = raiseCamera(fakeMap({ zoom: 0, lat: 0 }));
    assert.ok(Math.abs(cam.pxPerMetre * 40_075_016.686 - 512) < 1e-6);
  });
});
