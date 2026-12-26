/* How people on the pavement get about (game/stride.js), at every frame rate a player might have. */
import test from "node:test"; import assert from "node:assert/strict";
import { Stride, along, giveWay } from "../lowtide/game/stride.js";
const path = (pts) => { const cum = [0]; for (let i = 1; i < pts.length; i++) cum.push(cum[i - 1] + Math.hypot(pts[i].x - pts[i - 1].x, pts[i].z - pts[i - 1].z)); return { pts, cum, L: cum.at(-1) }; };
// a kerb round a bend, as the map draws it: short straight pieces
const bend = path(Array.from({ length: 13 }, (_, i) => { const a = i * 0.13; return { x: 14 * Math.sin(a), z: 14 * (1 - Math.cos(a)) }; }));
function stroll(w, hz, { side = 0.5, want = 1.4, seconds = 9, each } = {}) {
  const S = new Stride(), dt = 1 / hz, at = { x: 0, z: 0 }, o = {}; along(w, 0, o); at.x = o.x - o.dz * side; at.z = o.z + o.dx * side; let s = 0, yaw = Math.atan2(o.dx, o.dz), top = 0, jolt = 0, was = 0; const E = {};
  for (let i = 0; i < hz * seconds && s < w.L; i++) {
    along(w, s, o); const spd = each ? each(i * dt, E) ?? want : want, sd = E.side ?? side, x = at.x, z = at.z;
    s += S.speed(dt, spd, Math.sin(yaw) * o.dx + Math.cos(yaw) * o.dz) * dt; S.follow(dt, o.x - o.dz * sd, o.z + o.dx * sd, at); yaw = S.face(dt, yaw, Math.atan2(o.dx, o.dz));
    const v = Math.hypot(at.x - x, at.z - z) / dt; top = Math.max(top, v); if (i) jolt = Math.max(jolt, Math.abs(S.pace - was)); was = S.pace;
  } return { top, jolt, s, S, at, yaw };
}
for (const hz of [30, 60, 80, 144]) {
  test(`a bend in the kerb is walked, not jumped, at ${hz} fps`, () => { const r = stroll(bend, hz, { side: 0.9 }); assert.ok(r.top < 2.0, `${r.top} m/s at a stroll`); assert.ok(r.s > bend.L - 1.5 || r.s > 11, "they got on with it"); });
  test(`their legs are never told to run at a stroll, at ${hz} fps`, () => { const r = stroll(bend, hz, { side: -0.9, each: (t, E) => { E.side = Math.floor(t * 2) % 2 ? 0.9 : -0.9; } }); assert.ok(r.S.pace < 2.35 && r.jolt < 24 / hz, `pace ${r.S.pace}, jolt ${r.jolt}`); });
  test(`setting off takes a moment, at ${hz} fps`, () => { const S = new Stride(); let t = 0; while (S.speed(1 / hz, 1.4) < 1.35 && t < 5) t += 1 / hz; assert.ok(t > 0.5 && t < 1.2, `${t} s to a walk`); });
}
test("a frightened person gets going quicker than a calm one", () => { const a = new Stride(), b = new Stride(); for (let i = 0; i < 30; i++) { a.speed(1 / 60, 5); b.speed(1 / 60, 5, 1, true); } assert.ok(b.go > a.go * 2.5); });
test("turning round: they turn, then go", () => { const S = new Stride(); let yaw = 0, moved = 0, t = 0; while (t < 0.35) { t += 1 / 60; moved += S.speed(1 / 60, 1.4, Math.cos(yaw - Math.PI)) / 60; yaw = S.face(1 / 60, yaw, Math.PI); } assert.ok(moved < 0.05, `${moved} m walked backwards`); while (t < 3) { t += 1 / 60; yaw = S.face(1 / 60, yaw, Math.PI); } assert.ok(Math.abs(Math.cos(yaw) + 1) < 0.01); });
test("nobody turns faster than a person can", () => { const S = new Stride(); let yaw = 0, most = 0; for (let i = 0; i < 200; i++) { const y = S.face(1 / 80, yaw, 3); most = Math.max(most, Math.abs(y - yaw) * 80); yaw = y; } assert.ok(most <= 3.41); });
test("shoved off their line, they walk back to it", () => { const S = new Stride(), at = { x: 0, z: 0 }; S.follow(1 / 60, 0, 0, at); at.x += 0.8; let top = 0; for (let i = 0; i < 240; i++) { const x = at.x; S.follow(1 / 60, 0, 0, at); top = Math.max(top, Math.abs(at.x - x) * 60); } assert.ok(Math.abs(at.x) < 0.05 && top < 0.75, `${at.x}, ${top}`); });
test("put somewhere else entirely, they are simply there", () => { const S = new Stride(), at = { x: 0, z: 0 }; S.follow(1 / 60, 0, 0, at); assert.equal(S.follow(1 / 60, 60, 0, at), false); assert.equal(at.x, 60); assert.equal(S.vx, 0); });
const way = (me, them, side = 0) => giveWay(me, them, 0, 1, side, { side: null, most: Infinity });
test("two people head on both step to their own right", () => { const a = way({ x: 0, z: 0 }, { x: 0, z: 4, vx: 0, vz: -1.4 }); assert.ok(a.side > 0.4); });
test("behind someone slower: they don't walk into them", () => { const a = way({ x: 0, z: 0 }, { x: 0, z: 0.8, vx: 0, vz: 0.9 }); assert.ok(a.most <= 0.9 && a.side !== null); });
test("someone behind them, or well to the side, is nobody's business", () => { for (const t of [{ x: 0, z: -1, vx: 0, vz: 1 }, { x: 1.5, z: 1, vx: 0, vz: 1 }]) { const a = way({ x: 0, z: 0 }, t); assert.ok(a.side === null && a.most === Infinity); } });
