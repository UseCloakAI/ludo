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

/* ---- films: the shot checker, the scene extractor and the renderer ---- */
import { createHash } from "node:crypto";
import { execFileSync } from "node:child_process";
import * as THREE from "three";
import * as checks from "../lowtide/director/check.js?v=dev";
import { exposures } from "./cine/cuts.mjs";

test("the shot checker sees a subject leave the picture and a car in the way", () => {
  const pose = { pos: new THREE.Vector3(0, 1, 0), quat: new THREE.Quaternion(), fov: 40 };
  const ahead = checks.project(new THREE.Vector3(0, 1, -10), pose, 2);
  assert.ok(Math.abs(ahead.x) < 1e-6 && Math.abs(ahead.y) < 1e-6 && Math.abs(ahead.z - 10) < 1e-6);
  assert.ok(checks.project(new THREE.Vector3(0, 1, 10), pose, 2).z < 0);
  assert.ok(checks.project(new THREE.Vector3(9, 1, -10), pose, 2).x > 1);
  const car = { x: 0, y: 0, z: -5, a: 0, S: { hw: 0.9, hl: 2.3 }, m: { cab: { roof: 1.4 } } };
  assert.ok(checks.throughCar(car, new THREE.Vector3(0, 1, -5)));
  assert.ok(!checks.throughCar(car, pose.pos));
  assert.ok(checks.throughCar(car, pose.pos, new THREE.Vector3(0, 1, -10)));
  assert.ok(!checks.throughCar(car, new THREE.Vector3(0, 3, 0), new THREE.Vector3(0, 3, -10)));
});

test("a jump in brightness on a cut is reported, a fade to black is not", () => {
  assert.equal(exposures([{ t: 1, before: 0.1, after: 0.12 }, { t: 2, before: 0.3, after: 0 }]).length, 0);
  assert.equal(exposures([{ t: 3, before: 0.05, after: 0.4 }]).length, 1);
});

import { Joins, way } from "../lowtide/director/joins.js?v=dev";
test("a whip leaves one shot and arrives in the next still turning the same way",  () => {
  const film = new Joins(); film.add(10, "whip", { turn: 40, out: 0.1, in: 0.2 });
  const yaw = (t, t0) => film.whipAt(t, t0)?.[0] || 0;
  assert.equal(yaw(9.8, 8), 0); assert.equal(yaw(10.25, 10), 0);
  assert.ok(yaw(9.99, 8) < yaw(9.95, 8) && yaw(9.95, 8) < 0, "the first shot swings away faster and faster");
  assert.ok(yaw(10, 10) > 0.6 && yaw(10.1, 10) < yaw(10.02, 10), "the next one starts off to the side and settles");
  assert.ok(yaw(10.02, 10) - yaw(10, 10) < 0 && yaw(9.99, 8) - yaw(9.97, 8) < 0, "both turn the same way");
});
test("a flare is brightest on the cut and gone before and after it",  () => {
  const film = new Joins(); film.add(5, "flare", { color: [1, 0.5, 0], peak: 2, out: 0.1, in: 0.3 });
  assert.deepEqual(film.flareAt(5).flash, [2, 1, 0]); for (const t of [4.89, 5.31]) assert.deepEqual(film.flareAt(t).flash, [0, 0, 0]);
});
test("a camera told in a car's frame overtakes it, zooms and rolls on the way", async () => {
  const { RIGS } = await import("../lowtide/director/cameras.js?v=dev"), film = {}, car = { x: 5, y: 0, z: 0, a: 0, vx: 0, vz: 20 };
  const rig = new RIGS.travel(film, { target: car, keys: [{ t: 0, at: [2, 1, -5], look: [0, 1, 0], focal: 24, roll: 0.1 }, { t: 1, at: [3, 1, 0], look: [0, 1, 0], focal: 30, roll: 0 }, { t: 2, at: [2, 1, 5], look: [0, 1, 0], focal: 48, roll: -0.1 }] });
  const ahead = []; for (let i = 0; i <= 60; i++) { car.z = 20 * i / 30; rig.solve(i / 30, 0, 1 / 30); ahead.push(rig.pos.z - car.z); }
  assert.ok(Math.abs(ahead[0] + 5) < 1e-6 && Math.abs(ahead[60] - 5) < 1e-6); assert.ok(ahead.every((v, i) => !i || v >= ahead[i - 1] - 1e-6), "it never backs up");
  assert.ok(rig.lens(0, 0) > rig.lens(2, 0)); assert.ok(rig.o.roll(0) > 0 && rig.o.roll(2) < 0);
  for (const kind of ["overtake", "skim", "sweep"]) assert.ok(new RIGS[kind](film, { target: car }).keys.length > 1);
});
test("places along a street follow its bends",  () => {
  const W = way([[0, 0], [100, 0], [100, 100]]);
  assert.equal(W.length, 200); assert.equal(W.near(100, 40), 140); const p = W.at(50, 3); assert.ok(Math.abs(p.x - 50) < 1e-6 && Math.abs(p.z - 3) < 1e-6);
  assert.ok(W.yaw(50) > W.yaw(100) && W.yaw(100) > W.yaw(150));
});
test("captions are written out as a subtitle file, and a long one splits near its middle", async () => {
  const { srt, lines } = await import("../lowtide/director/titles.js?v=dev");
  assert.equal(srt([{ t: 1.2, dur: 2, text: "One." }, { t: 61.05, dur: 1, text: "Two." }]), "1\n00:00:01,200 --> 00:00:03,200\nOne.\n\n2\n00:01:01,050 --> 00:01:02,050\nTwo.\n");
  assert.deepEqual(lines({ measureText: (t) => ({ width: t.length }) }, "stay as long as you like", 14), ["stay as long", "as you like"]);
});
test("a shot that hardly moves, is dark or runs long is called out next to the intro", async () => {
  const { pace, dull } = await import("./cine/cuts.mjs"), still = Array.from({ length: 120 }, () => new Uint8Array(64).fill(20)), busy = Array.from({ length: 30 }, (_, i) => new Uint8Array(64).fill(i % 2 ? 90 : 108));
  const shots = pace([...busy, ...still], [0, 30], 30), said = dull(shots); assert.equal(said.length, 1); assert.match(said[0], /1\.00 s: little moves .*dark .*held 4\.0 s/);
});
test("the film renderer stays out of the game and out of the package", () => {
  const build = readFileSync(new URL("../../../tools/build_vela.py", import.meta.url), "utf8");
  assert.match(build, /'tools'/); assert.match(build, /'director'/);
  // the extractor only reads the game: it never steps it, and draws its random numbers apart from the simulation's
  const ex = read("director/extract.js");
  assert.doesNotMatch(ex, /Math\.random|\.tick\(dt|\.step\(/);
  for (const f of ["index.html", "game/main.js", "game/world.js", "game/vehicles.js"]) assert.doesNotMatch(read(f), /extract\.js|tools\/cine|atmosphere\.js/);
});

// slow: two short exports of the same film through the real game. Run with DIRECTOR_FILM=1
test("the same seed writes down the same film, and filming it does not change the action", { skip: !process.env.DIRECTOR_FILM && "set DIRECTOR_FILM=1" }, async () => {
  const { mkdtempSync, readdirSync, rmSync } = await import("node:fs"), { tmpdir } = await import("node:os"), { join } = await import("node:path"), { fileURLToPath } = await import("node:url");
  const cli = fileURLToPath(new URL("./director-render.mjs", import.meta.url)), dirs = [0, 1].map(() => mkdtempSync(join(tmpdir(), "vela-film-")));
  try {
    // everything written for one step, without the file numbers, which depend on what was filmed before it
    const scene = (file) => {
      const raw = readFileSync(file), at = (i) => raw.readUInt32LE(i * 4), out = createHash("sha256"), n = raw.length / 4; let count = 0;
      for (let i = 2; i < n; i += 2 + at(i + 1)) { const type = at(i), skip = { 4: 3, 5: 3 }[type] || 0; if (type === 6) continue; out.update(raw.subarray((i + 2 + skip) * 4, (i + 2 + at(i + 1)) * 4)); count++; }
      return { hash: out.digest("hex"), count };
    };
    const [a, b] = dirs.map((d, i) => { execFileSync("node", [cli, "example-film", "--export", "--frames", i ? "38,40" : "40", "--out", d], { stdio: "ignore" }); return scene(join(d, "scene", "frame", "00040.bin")); });
    assert.ok(a.count > 1000); assert.deepEqual(a, b);
    assert.ok(readdirSync(join(dirs[0], "scene", "geo")).length > 100);
  } finally { for (const d of dirs) rmSync(d, { recursive: true, force: true }); }
});
test("an edit plays its clips in order, traces coarse frames first and spots a stray frame", async () => {
  const { plan, coarse, starts, flicker } = await import("./cine/edit.mjs"), clips = [{ scene: "a/scene", from: 90, to: 99 }, { scene: "b/scene", from: 5, to: 24 }], list = plan(clips);
  assert.equal(list.length, 30); assert.deepEqual(list[10], { film: 10, clip: 1, frame: 5 });
  const passes = coarse(list); assert.deepEqual(passes[0].map((f) => f.film), [0, 8, 16, 24]); assert.equal(passes.flat().length, 30);
  assert.deepEqual(starts(clips, [20, 400]), [0, 10, 20]);
  const grey = Array.from({ length: 9 }, (_, i) => new Uint8Array(16).fill(i === 4 ? 200 : 40 + i)); assert.deepEqual(flicker(grey), [4]);
  assert.deepEqual(flicker(Array.from({ length: 9 }, (_, i) => new Uint8Array(16).fill(i < 4 ? 40 : 200))), [], "a cut is not a flicker");
});
