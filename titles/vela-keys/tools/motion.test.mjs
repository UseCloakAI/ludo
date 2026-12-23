// The animations and the graph that mixes them: planted feet stay put, switches never pop, blends keep their footing.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { Clips, Graph, Pose, MASKS, NB } from "../../../lge/pulse/graph.js";
import { CLIPS } from "./anim/clips.mjs";
import { check } from "./anim/bake.mjs";
import { RIG, IX, DIM, Q, V } from "./anim/solve.mjs";
const raw = readFileSync(new URL("../lowtide/assets/people/motion.bin", import.meta.url)), clips = new Clips(raw.buffer.slice(raw.byteOffset, raw.byteOffset + raw.length));
const joints = (P) => {   // where every joint is, from a pose
  const W = [], at = []; for (const [i, n] of clips.bones.entries()) { const q = [...P.q.slice(i * 4, i * 4 + 4)], b = RIG[IX[n]], p = i ? clips.bones.indexOf(RIG[b.parent].name) : -1; W[i] = p < 0 ? q : Q.mul(W[p], q); at[i] = p < 0 ? [P.p[0], P.p[1] + RIG[0].at[1], P.p[2]] : V.add(at[p], Q.rot(W[p], b.offset)); } return { W, at };
};
const sole = (P, s) => { const { W, at } = joints(P), i = 16 + s * 4, p = (b, o) => V.add(at[b], Q.rot(W[b], o)); return [p(i, [0, -DIM.ankle, DIM.heel]), p(i + 1, [0, -(DIM.ankle + DIM.ball[1]), 0]), p(i + 1, [0, -(DIM.ankle + DIM.ball[1]), 0.062])]; };
const turn = (a, b, i) => { let d = 0; for (let k = 0; k < 4; k++) d += a[i * 4 + k] * b[i * 4 + k]; return 2 * Math.acos(Math.min(1, Math.abs(d))) * 57.3; };

test("every clip is clean at the source", () => { for (const [n, c] of Object.entries(CLIPS)) assert.deepEqual(check(n, c).bad, []); });
test("the file holds every clip, in under 300 KB", () => { assert.deepEqual(Object.keys(clips.list).sort(), Object.keys(CLIPS).sort()); assert.ok(raw.length < 300 * 1024); });
test("mirroring twice changes nothing", () => { const a = clips.sample(clips.list.punch, 0.35, new Pose()), m = clips.sample(clips.list.punch, 0.35, new Pose(), true); assert.ok(Math.abs(a.q[7 * 4 + 1] + m.q[11 * 4 + 1]) < 1e-6); assert.ok(Math.abs(a.p[0] + m.p[0]) < 1e-6); });

for (const speed of [0.6, 0.9, 1.35, 1.7, 2.0, 2.7, 3.6, 5.0, 6.2, 7.4]) test(`feet hold the ground at ${speed} m/s`, () => {
  const g = new Graph(clips), dt = 1 / 120; let z = 0, worst = 0, low = 0, drift = [0, 0], prev = [null, null]; for (let i = 0; i < 240; i++) g.update(dt, speed);
  for (let i = 0; i < 480; i++) { g.update(dt, speed); z += speed * dt; for (const s of [0, 1]) { const S = sole(g.out, s).map((p) => [p[0], p[1], p[2] + z]); S.forEach((p) => { low = Math.min(low, p[1]); }); const k = S.map((p) => p[1]).indexOf(Math.min(...S.map((p) => p[1]))); if (S[k][1] < 0.006 && prev[s] && prev[s].k === k) { drift[s] += S[k][2] - prev[s].p[2]; worst = Math.max(worst, Math.abs(drift[s])); } else drift[s] = 0; prev[s] = { k, p: S[k] }; } }
  assert.ok(worst < 0.045, `a planted foot drifts ${(worst * 100).toFixed(1)} cm in a step`); assert.ok(low > -0.03, `a foot sinks ${(-low * 1000).toFixed(0)} mm`);
});
test("no switch pops", () => {
  const g = new Graph(clips), dt = 1 / 60, seq = [[0, 60], ["start", 40], [1.35, 70], [2, 60], [2.6, 50], [5, 60], [7.4, 60], [3, 30], [1.4, 50], ["stop", 90], [0, 40], ["turn_left", 90], ["sit", 120], ["sit_idle", 60], ["stand", 120], ["punch", 60], [2, 20], ["punch", 9], [5, 40], [0, 60]]; let last = null, worst = 0, who = "";
  for (const [what, n] of seq) { if (typeof what === "string") g.play(what); else g.stop(); for (let i = 0; i < n; i++) { g.update(dt, typeof what === "number" ? what : 1.35); if (last) for (let b = 0; b < NB; b++) { const d = turn(g.out.q, last.q, b); if (d > worst) { worst = d; who = `${what}, ${clips.bones[b]}, tick ${i}`; } } last = new Pose().copy(g.out); } }
  assert.ok(worst < 32, `${worst.toFixed(0)} deg in one frame: ${who}`);   // a sprint or a punch peaks around 27
});
test("a layer moves only what it covers", () => { const g = new Graph(clips), h = new Graph(clips); h.layer("talk", { mask: "arms" }); for (let i = 0; i < 90; i++) { g.update(1 / 60, 1.35); h.update(1 / 60, 1.35); } for (let b = 0; b < NB; b++) if (!MASKS.arms[b]) assert.ok(turn(g.out.q, h.out.q, b) < 0.1, clips.bones[b] + turn(g.out.q, h.out.q, b)); assert.ok(turn(g.out.q, h.out.q, 12) > 10); });
test("ticks make little garbage", () => {   // the middle of many short readings: a single long one also counts whatever Node is doing. Temporary numbers read about 840 bytes here; an object per bone would double it
  const g = new Graph(clips); g.carry({ old: 0.7 }, 0.6); g.layer("talk"); for (let i = 0; i < 3e4; i++) g.update(1 / 60, 3 + (i % 100) / 50); const grew = []; for (let r = 0; r < 41; r++) { const a = process.memoryUsage().heapUsed; for (let i = 0; i < 2000; i++) g.update(1 / 60, 3 + (i % 100) / 50); grew.push((process.memoryUsage().heapUsed - a) / 2000); }
  const bytes = grew.sort((a, b) => a - b)[20]; assert.ok(bytes < 1500, `${bytes.toFixed(0)} bytes a tick`);
});

test("rest shifts the pelvis over both legs without dragging either shoe",()=>{
  const clip = clips.list.idle, pose = new Pose();
  const feet = [null,null];
  let min=0,max=0;
  for(let i=0;i<300;i++) {
    clips.sample(clip,i/300,pose);
    min=Math.min(min,pose.p[0]);
    max=Math.max(max,pose.p[0]);
    for(let side=0;side<2;side++) {
      const heel=sole(pose,side)[0];
      feet[side] ||= heel;
      assert.ok(V.len(V.sub(heel,feet[side]))<.005);
    }
  }
  assert.ok(min<-.04 && max>.04);
});
