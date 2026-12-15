import { test } from "node:test";
import assert from "node:assert/strict";
import { FramePacer } from "../lowtide/game/framepacer.js";
import { Vehicles } from "../lowtide/game/vehicles.js";

test("manual FPS pacing preserves fractional refresh intervals and resets after stalls", () => {
  for (const hz of [60, 144, 240]) {
    for (const cap of [0, 20, 30, 37, 45, 59, 60, 90, 120, 144, 360]) {
      const clock = new FramePacer();
      let frames = 0;
      for (let i = 0; i < hz * 10; i++) {
        if (clock.due(i * 1000 / hz, cap)) frames++;
      }
      assert.equal(frames, Math.min(hz, cap || hz) * 10, cap + " at " + hz);
    }
  }
  const clock = new FramePacer();
  assert.ok(clock.due(0, 30));
  assert.ok(clock.due(15, 45));
  assert.ok(clock.due(3000, 45));
  assert.equal(clock.due(3001, 45), false);
  clock.reset();
  assert.ok(clock.due(3002, 45));
});

test("an overturned car losing or replacing its driver between assignment passes keeps updating", () => {
  for (const occ of [null, { pd: {} }]) {
    const car = { x: 1, z: 1, flip: Math.PI, occ };
    const pd = { h: { group: {} }, inCar: car };
    const driver = { car, pd };
    const v = Object.assign(Object.create(Vehicles.prototype), {
      camera: { position: { x: 0, z: 0 } }, assignT: .25, drivers: [driver],
      player: {}, seats: { drive() { assert.fail("stale driver posed"); } }, npcActs: []
    });
    v.people(1 / 30);
    v.people(1 / 30);
    assert.equal(driver.car, null);
    assert.equal(pd.inCar, null);
    assert.equal(car.occ, occ);
  }
});
