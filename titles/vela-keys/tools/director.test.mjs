/* Director Mode: the parts that must hold for every film, and the guarantees that normal play is untouched. */
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import { test } from "node:test";
import assert from "node:assert/strict";
import { fovOf } from "../lowtide/director/cameras.js?v=dev";

const root = new URL("../lowtide/", import.meta.url);
const read = (p) => readFileSync(new URL(p, root), "utf8");

function clock(seed) {
  const timers = [];
  const win = { setTimeout: (f) => timers.push(f), clearTimeout() {}, setInterval() {}, clearInterval() {} };
  const ctx = { window: win, setTimeout: win.setTimeout, clearTimeout() {}, setInterval() {}, clearInterval() {}, console, location: { search: "?seed=" + seed }, URLSearchParams, Math: Object.create(Math), performance: { now: () => 1000 }, Date: { now: () => 5e12 } };
  win.Math = ctx.Math;
  runInNewContext(read("director/clock.js"), ctx);
  return { C: win.DIRECTOR_CLOCK, ctx, win };
}

test("the director clock gives the same random numbers for the same seed, and asides never shift them", () => {
  const a = clock(42), b = clock(42);
  a.C.reseed(42); b.C.reseed(42); a.C.freeze(); b.C.freeze();
  const run = (k, aside) => { const out = []; for (let i = 0; i < 20; i++) { if (aside) k.C.aside(() => k.ctx.Math.random()); out.push(k.C.step(() => k.ctx.Math.random())); } return out; };
  assert.deepEqual(run(a, false), run(b, true));
  const c = clock(7); c.C.reseed(7); c.C.freeze();
  const d = clock(42); d.C.reseed(42); d.C.freeze();
  assert.notDeepEqual(run(c, false), run(d, false));
});

test("virtual time only moves when the director advances it, and runs its timers in order", () => {
  const { C, win } = clock(1); C.freeze();
  const t0 = C.ms, fired = [];
  win.setTimeout(() => fired.push("b"), 50); win.setTimeout(() => fired.push("a"), 10);
  assert.equal(C.ms, t0);
  C.advance(20); assert.deepEqual(fired, ["a"]);
  C.advance(40); assert.deepEqual(fired, ["a", "b"]);
  assert.equal(C.ms, t0 + 60);
});

test("focal lengths map to the field of view of a 24 mm gate", () => {
  assert.ok(Math.abs(fovOf(24) - 2 * Math.atan(12 / 24) * 180 / Math.PI) < 1e-6);
  assert.ok(fovOf(85) < fovOf(35) && fovOf(35) < fovOf(18));
});

test("normal play never touches Director Mode", () => {
  const main = read("game/main.js");
  assert.match(main, /const D = o\.director \|\| null;/);
  // every use of the director object is guarded, so without it the game runs exactly as before
  for (const line of main.split("\n")) if (/\bD\b[.?]/.test(line) && !/D\?\.|if \(D\)|if \(!D\)|const D =/.test(line)) assert.fail("unguarded Director Mode hook: " + line.trim());
  assert.match(main, /if \(!D\) api\.resume\(\);/);
  // the game's own page loads nothing from director/
  assert.doesNotMatch(read("index.html"), /director\//);
});

test("Director Mode is never packaged with the game or linked from the site", () => {
  const build = readFileSync(new URL("../../../tools/build_vela.py", import.meta.url), "utf8");
  assert.match(build, /'director'/);
  assert.match(read("director/index.html"), /noindex/);
});
