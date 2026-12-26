import test from "node:test";
import assert from "node:assert/strict";
import { CHASE, LOSE, Trail, Flight, formation, escapeRate } from "../lowtide/game/chase.js";
import { Traffic, spinRound } from "../lowtide/game/traffic.js";

// a crossroads 100 m north of the start: straight on, left and right, each running into another street
function town() {
  const lane = (e, a, b) => { const L = Math.hypot(b[0] - a[0], b[1] - a[1]); return { e, L, out: [], pts: [{ x: a[0], z: a[1] }, { x: (a[0] + b[0]) / 2, z: (a[1] + b[1]) / 2 }, { x: b[0], z: b[1] }] }; };
  const start = lane("s", [0, 0], [0, 100]), on = lane("n", [0, 100], [0, 300]), east = lane("e", [0, 100], [200, 100]), west = lane("w", [0, 100], [-200, 100]), back = lane("s", [0, 100], [0, 0]);
  start.out = [east, on, west, back];
  return { nav: { nearest: () => start }, start, on, east, west };
}

test("the trail follows the road at your speed, and each car takes a different way at the junction", () => {
  const T = new Trail().start(town().nav, 0, 50, 0, 20);
  const q = T.at(0, 2);
  assert.ok(Math.abs(q.z - 90) < 1 && Math.abs(q.x) < .1);
  const [a, b, c] = [0, 1, 2].map((k) => ({ ...T.at(k, 5) }));
  assert.ok(a.z > 140 && Math.abs(a.x) < .1, "the first goes straight on");
  assert.ok(Math.abs(b.z - 100) < .1 && Math.abs(c.z - 100) < .1 && b.x * c.x < 0, "the next two take a side each");
});

test("the trail only knows the last sighting: a car that wasn't moving leaves none on the road", () => {
  const T = new Trail().start(town().nav, 0, 50, 0, 1);
  assert.equal(T.lane, null);
  const far = T.at(0, 60);
  assert.ok(Math.hypot(far.x, far.z - 50) <= 61);
});

test("the trail stops at the end of the road instead of running off the map", () => {
  const T = new Trail().start(town().nav, 0, 50, 0, 30);
  assert.ok(T.at(0, 60).z <= 300.1);
  assert.ok(Number.isFinite(T.at(4, 60).x));
});

test("one car strikes, the rest take their places, and the leader keeps the job until someone's clearly closer", () => {
  const unit = (z) => ({ car: { x: 0, z, pursue: true, ai: true } }), U = [unit(-30), unit(-12), unit(-50), unit(-70)];
  formation(U, 0, 0, 3);
  assert.deepEqual(U.map((u) => u.car.role), ["box", "lead", "flank", "tail"]);
  U[0].car.z = -10; formation(U, 0, 0, 3);
  assert.equal(U[1].car.role, "lead");
  U[1].car.z = -40; formation(U, 0, 0, 3);
  assert.equal(U[0].car.role, "lead");
  formation(U, 0, 0, 1);
  assert.equal(U.filter((u) => u.car.role === "lead").length, 1);
});

test("running makes it worse up to three stars, sooner on Hard, and stopping lets it settle", () => {
  for (const [slow, quick] of [["easy", "normal"], ["normal", "hard"]]) assert.ok(CHASE[slow].flight[0] > CHASE[quick].flight[0]);
  const F = new Flight(); let t = 0;
  while (!F.tick(.1, true, 1, CHASE.normal)) t += .1;
  assert.ok(Math.abs(t - 22) < .3);
  for (let i = 0; i < 100; i++) F.tick(.1, true, 1, CHASE.normal);
  for (let i = 0; i < 300; i++) F.tick(.1, false, 1, CHASE.normal);
  assert.equal(F.t, 0);
  for (let i = 0; i < 5000; i++) assert.equal(F.tick(.1, true, 3, CHASE.hard), false);
});

test("you can always get away, it takes longer with more stars, and how you go about it matters", () => {
  for (const C of Object.values(CHASE)) for (let level = 1; level <= 6; level++) {
    const base = 1 / escapeRate({ level, still: true }, C);
    assert.ok(base > 15 && base < 130, `${level}: ${base}`);
    if (level > 1) assert.ok(base > 1 / escapeRate({ level: level - 1, still: true }, C));
    const worst = 1 / escapeRate({ level, near: 5, fast: true, scene: false }, C);
    assert.ok(Number.isFinite(worst) && worst > base * 4);
    assert.ok(escapeRate({ level, fits: false }, C) > escapeRate({ level, still: true }, C), "a clean car beats hiding");
    assert.ok(escapeRate({ level, out: true, fast: true }, C) < escapeRate({ level, out: true }, C), "tearing about draws eyes");
  }
  assert.equal(LOSE.length, 7);
});

test("a cruiser you've driven past swings round in under two seconds, within the width of a road", () => {
  const T = Object.assign(Object.create(Traffic.prototype), { t: 10, sfx: {}, perfTier: 2, world: { heightAt: () => 0, grid: { resolve() {} } } });
  for (const speed of [5, 12, 20]) {
    const c = { x: 0, y: 0, z: 0, a: 0, speed, steer: 0, axF: 0, ayF: 0, wheelRot: 0, mode: "direct" };
    T.move = (k, dt) => { k.x += Math.sin(k.a) * k.speed * dt; k.z += Math.cos(k.a) * k.speed * dt; };
    assert.ok(spinRound(T, c, 3, -40, 40));
    let t = 0, wide = 0; while (c.hb && t < 3) { T.handbrake(c, 1 / 30); t += 1 / 30; wide = Math.max(wide, Math.abs(c.x)); }
    assert.ok(t < 1.8, `${speed}: ${t}`); assert.ok(Math.cos(c.a) < -.6, "facing back the way it came"); assert.ok(wide < 9, `${speed}: ${wide}`);
    assert.equal(spinRound(T, c, 0, 60, 60), false, "not twice in a row");
  }
  assert.equal(spinRound(T, { x: 0, z: 0, a: 0, speed: 12 }, 0, 40, 40), false, "not for someone in front");
});
