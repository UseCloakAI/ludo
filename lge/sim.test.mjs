import test from "node:test"; import assert from "node:assert/strict"; import fs from "node:fs";
import { createSim, gridTown, HZ, MODE, WALK } from "./sim.js";
const make = (o) => createSim({ seed: 7, map: gridTown(), ...o });
// a minute of play as a pure function of the tick: walk, take a car, drive badly, shoot
const play = (t) => ({ moveX: t < 400 ? Math.sin(t / 90) : 0, moveZ: t < 400 ? 1 : 0, run: t > 100, use: t % 97 === 0 && t < 1500, throttle: t > 400 ? 1 : 0, steer: Math.sin(t / 70) * .8, brake: t % 300 > 270 ? 1 : 0, fire: t > 1800 && t < 1900 });

test("the simulation touches no page, renderer or wall clock", () => {
  const src = fs.readFileSync(new URL("./sim.js", import.meta.url), "utf8").replace(/\/\*[\s\S]*?\*\/|\/\/.*$/gm, "");
  assert.doesNotMatch(src, /\bimport\b|window|document|three|performance|Date\b|Math\.random|requestAnimationFrame/i);
  for (const k of ["window", "document"]) assert.equal(k in globalThis, false);
});
test("same seed and inputs give the same state after a minute; another seed does not", () => {
  const run = (seed) => { const s = make({ seed }); for (let t = 0; t < 3600; t++) s.step(play(t)); return s.hash(); };
  assert.equal(run(7), run(7)); assert.notEqual(run(7), run(8));
});
test("frame rate never changes the outcome", () => {
  const at = (fps) => { const s = make(); while (s.tick < 1800) s.advance(Math.min(1 / fps, (1800 - s.tick) / HZ), play); return s.hash(); };
  assert.equal(at(30), at(60)); assert.equal(at(60), at(144));
});
test("a save taken mid-run replays to the same end", () => {
  const a = make(); for (let t = 0; t < 900; t++) a.step(play(t)); const b = make({ seed: 99 }); b.load(a.save());
  for (let t = 900; t < 1800; t++) { a.step(play(t)); b.step(play(t)); } assert.equal(a.hash(), b.hash());
});
test("traffic queues at red lights, never overlaps in a lane, and gets going again", () => {
  const s = make({ peds: 0 }), V = s.view; let queued = 0, worst = 1e9; const moved = new Set();
  for (let t = 0; t < 7200; t++) { s.step(); if (t > 1200) for (let a = 0; a < 80; a++) { if (V.cm[a] === MODE.QUEUE) queued++; if (V.cv[a] > 5) moved.add(a);
    if (t % 60 === 0) for (let b = 0; b < a; b++) if (V.link[a] === V.link[b] && V.dir[a] === V.dir[b] && Math.abs(V.cl[a] - V.cl[b]) < .1 && V.cs[a] > 15 && V.cs[b] > 15) worst = Math.min(worst, Math.abs(V.cs[a] - V.cs[b])); } }
  assert.ok(queued > 500, "queues " + queued); assert.ok(moved.size > 75, "moved " + moved.size); assert.ok(worst > 3.5, "closest " + worst);
});
test("gunfire sends people running and drivers into a panic", () => {
  const s = make(), V = s.view; V.px[0] = V.g[0] + 5; V.pz[0] = V.g[1]; V.cx[0] = V.g[0] + 10; V.cz[0] = V.g[1]; s.step({ fire: 1 });
  assert.equal(V.pm[0], WALK.FLEE); assert.equal(V.cm[0], MODE.PANIC);
  const d = Math.hypot(V.px[0] - V.g[0], V.pz[0] - V.g[1]); for (let t = 0; t < 120; t++) s.step(); assert.ok(Math.hypot(V.px[0] - V.g[0], V.pz[0] - V.g[1]) > d + 5);
});
test("police escalate, call more units, block roads, and every star level can be lost", () => {
  let last = 0;
  for (const stars of [1, 2, 3, 4, 5]) {
    const s = make({ peds: 0 }), V = s.view; s.step({ crime: stars + .01 }); assert.equal(s.stars, stars);
    let most = 0, block = false; for (let t = 0; t < 1500; t++) { V.g[0] = 200 + t * .02; s.step(); let on = 0; for (let k = 80; k < 88; k++) { on += V.cm[k] !== MODE.GONE; block ||= V.cm[k] === MODE.BLOCK; } most = Math.max(most, on); }
    assert.ok(most >= last, "units " + most); last = most; assert.equal(block, stars > 2);
    for (let t = 0; t < 60 * 120 && s.stars; t++) { V.g[0] = V.g[1] = 5000; s.step(); } assert.equal(s.stars, 0); assert.equal(s.escapes, 1);
  }
});
test("a full tick of 88 cars and 160 people costs under 2 ms", () => {
  const s = make(); for (let t = 0; t < 600; t++) s.step(play(t)); const a = process.hrtime.bigint(); for (let t = 600; t < 2600; t++) s.step(play(t)); const ms = Number(process.hrtime.bigint() - a) / 2e9;
  console.log("sim tick", ms.toFixed(4), "ms"); assert.ok(ms < 2);
});
