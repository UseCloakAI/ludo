import test from "node:test";
import assert from "node:assert/strict";
import { CollisionGrid } from "../lowtide/lge/grid.js";
import { climbTime, pathAt, planClimb } from "../lowtide/game/climb.js";

const world = (build, height = () => 0, water = null) => { const grid = new CollisionGrid(); build(grid); return { grid, heightAt: height, waterAt: water || (() => null) }; };
const at = { x: 0, y: 0, z: 0 }, wall = (h, z0 = .8, z1 = 1, y0 = -4) => (g) => g.box(-5, z0, 5, z1, h, y0);

test("low walls are vaulted, higher ones climbed, and tall ones left alone", () => {
  assert.equal(planClimb(world(wall(.9)), at, 0).kind, "vault");
  assert.equal(planClimb(world(wall(2)), at, 0).kind, "climb");
  assert.equal(planClimb(world(wall(3)), at, 0), null);
  assert.equal(planClimb(world(wall(.3)), at, 0), null);
});
test("nothing in front, or something out of reach, is an ordinary jump", () => {
  assert.equal(planClimb(world(wall(1)), at, Math.PI), null);
  assert.equal(planClimb(world(wall(1, 2, 2.2)), at, 0), null);
});
test("no climbing where there's no room: a deep block, a building behind, an overhang, deep water", () => {
  assert.equal(planClimb(world(wall(1, .8, 5)), at, 0), null);
  assert.equal(planClimb(world((g) => { wall(1)(g); g.box(-5, 1.3, 5, 9, 12, -4); }), at, 0), null);
  assert.equal(planClimb(world(wall(2, .8, 1, 1.4)), at, 0), null);
  assert.equal(planClimb(world(wall(1), () => 0, (x, z) => z > 1 ? { y: 0, bed: -3 } : null), at, 0), null);
  assert.equal(planClimb(world(wall(1), (x, z) => z > 1 ? -9 : 0), at, 0), null);
});
test("a wide top that is a floor is climbed onto, not over", () => {
  const p = planClimb(world(wall(1.6, .8, 3), (x, z) => z > .8 && z < 3 ? 1.6 : 0), at, 0);
  assert.equal(p, null, "deeper than a person reaches across");
  const q = planClimb(world(wall(1.6, .8, 2.3), (x, z) => z > .8 && z < 2.3 ? 1.6 : 0), at, 0);
  assert.equal(q.to.y, 1.6);
});
test("the way over never passes through the wall, starts where you stand and ends on clear ground, at any angle", () => {
  for (const h of [.6, 1.1, 1.5, 2.3]) for (const yaw of [0, .4, -.6]) for (const d of [.38, .7, .95]) {
    const w = world(wall(h, d, d + .2)), c = planClimb(w, at, yaw); if (!c) { assert.ok(d / Math.cos(yaw) > 1); continue; }
    let last = pathAt(c, 0); assert.deepEqual([last.x, last.y, last.z].map((v) => Math.abs(v) < 1e-6), [true, true, true]);
    for (let u = .01; u <= 1.0001; u += .01) {
      const p = pathAt(c, Math.min(1, u));
      if (p.z > d - .06 && p.z < d + .26) assert.ok(p.y > h - .12, `through a ${h} m wall at u ${u.toFixed(2)}: ${p.y.toFixed(2)}`);
      assert.ok(Math.hypot(p.x - last.x, p.y - last.y, p.z - last.z) < .2, "no jumps in the path"); last = p;
    }
    const q = { x: last.x, z: last.z }; w.grid.resolve(q, .28, last.y + .35, 1.8); assert.ok(Math.hypot(q.x - last.x, q.z - last.z) < 1e-6);
    assert.ok(climbTime(c, 5) > .5 && climbTime(c, 0) < 1.8);
  }
});
