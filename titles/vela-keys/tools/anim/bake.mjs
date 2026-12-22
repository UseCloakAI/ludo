#!/usr/bin/env node
/* node tools/anim/bake.mjs [out]      clips.mjs -> lowtide/assets/people/motion.bin, one small file with every animation.
   Refuses to write anything a player would notice: feet that slide or sink, limbs asked past their length, joints bent the
   wrong way, loops that jump, one-shots that don't join up with what follows. */
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { CLIPS, STYLES, STAND } from "./clips.mjs";
import { solve, REACH, DIM, IX, RIG, Q, V, hand, ry } from "./solve.mjs";
export const BONES = ["root", "spine04", "spine03", "spine02", "neck01", "head", ...["L", "R"].flatMap((s) => ["clavicle_", "upperarm01_", "lowerarm01_", "wrist_"].map((n) => n + s)), ...["L", "R"].flatMap((s) => ["upperleg01_", "lowerleg01_", "foot_", "toe1-1_"].map((n) => n + s))];
const r2 = (x) => Math.round(x * 1000) / 1000, S14 = 16384, curls = (h) => { const g = hand(h); return [...g.t, ...g.f.flat()]; }, out = process.argv.slice(2).find((a) => !a.startsWith("--")) || fileURLToPath(new URL("../../lowtide/assets/people/motion.bin", import.meta.url));

export function frames(c, n) {   // the clip as the game stores it: around the character, with how far they have gone kept apart
  const list = []; let prev = null;
  for (let i = 0; i < n; i++) {
    const t = c.loop ? c.dur * i / n : c.dur * i / (n - 1), s = c.pose(t), r = solve(s), m = c.move(t), un = Q.inv(ry(m.yaw)), root = c.world ? Q.rot(un, V.sub(r.root, [m.x, 0, m.z])) : r.root;
    const q = BONES.map((b, k) => { let x = r.q[IX[b]]; if (!k && c.world) x = Q.mul(un, x); if (prev && x[0] * prev[k][0] + x[1] * prev[k][1] + x[2] * prev[k][2] + x[3] * prev[k][3] < 0) x = x.map((v) => -v); return x; });
    list.push({ t, q, root, move: m, curl: [...curls(s.handL), ...curls(s.handR)], r, s, world: c.world ? r.at : r.at.map((p) => [p[0], p[1], p[2] + (c.gait ? m.z : 0)]) }); prev = q;
  }
  return list;
}
const sole = (f, side) => { const at = (n, o) => V.add(f.world[IX[n + side]], Q.rot(f.r.world[IX[n + side]], o)); return { heel: at("foot_", [0, -DIM.ankle, DIM.heel]), ball: at("toe1-1_", [0, -(DIM.ankle + DIM.ball[1]), 0]), tip: at("toe1-1_", [0, -(DIM.ankle + DIM.ball[1]), 0.062]) }; };

export function check(name, c) {
  const n = Math.max(24, Math.round(c.dur * 60)), bad = [], say = (x) => bad.push(`${name}: ${x}`); REACH.over = 0; const F = frames(c, n), dt = c.loop ? c.dur / n : c.dur / (n - 1); let slide = 0, low = 0, spin = 0, stretch = REACH.over;
  for (const side of ["L", "R"]) {
    const P = F.map((f) => sole(f, side)); P.forEach((p) => { low = Math.min(low, p.heel[1], p.ball[1], p.tip[1]); });
    for (const k of ["heel", "ball", "tip"]) for (let i = 1; i < P.length; i++) { const a = P[i - 1][k], b = P[i][k]; if (a[1] < 0.0015 && b[1] < 0.0015) slide = Math.max(slide, Math.hypot(b[0] - a[0], b[2] - a[2]) / dt); }
  }
  for (let i = 1; i < F.length; i++) for (let b = 0; b < BONES.length; b++) spin = Math.max(spin, Q.angle(F[i].q[b], F[i - 1].q[b]) / dt);
  for (const f of F) for (const s of ["L", "R"]) { const e = V.unit(V.sub(f.r.at[IX["lowerleg01_" + s]], f.r.at[IX["upperleg01_" + s]])), g = V.unit(V.sub(f.r.at[IX["foot_" + s]], f.r.at[IX["lowerleg01_" + s]])), k = Math.acos(Math.min(1, V.dot(e, g))) * 57.3; if (k > 150) say(`knee ${s} folds ${k.toFixed(0)} deg at ${f.t.toFixed(2)}`); }
  // a loop's seam should be no rougher than the clip is anywhere else
  let seam = 0; if (c.loop) { const rough = (i) => { let w = 0; const [x, y, z] = [F[(i + n - 1) % n], F[i % n], F[(i + 1) % n]]; for (let k = 0; k < BONES.length; k++) w = Math.max(w, Math.abs(Q.angle(x.q[k], y.q[k]) - Q.angle(y.q[k], z.q[k]))); return w; }; let inside = 0; for (let i = 2; i < n - 2; i++) inside = Math.max(inside, rough(i)); seam = Math.max(0, Math.max(rough(n - 1), rough(0)) - inside); }
  const swivel = name.startsWith("turn") || name === "punch" || name === "guard"; if (slide > (swivel ? 1.4 : Math.max(0.25, (c.speed || 0) * 0.08))) say(`a planted foot slides at ${(slide * 100).toFixed(0)} cm/s`); if (low < -0.012) say(`a foot sinks ${(-low * 1000).toFixed(0)} mm`); if (stretch > 0.004) say(`a limb is asked ${(stretch * 1000).toFixed(0)} mm past its length`); if (seam > 3) say(`the loop jumps ${seam.toFixed(1)} deg`); if (spin > 1900) say(`a joint turns at ${spin.toFixed(0)} deg/s`);
  return { bad, slide, low, spin, seam, stretch };
}
const joins = [["start", "walk", 0], ["stop", "idle"], ["sit", "sit_idle", 0], ["stand", "idle"], ["punch", "guard", 0]];

function main() {
  const problems = [], head = { bones: BONES, hip: DIM.hip, root: RIG[0].at, clips: {}, styles: {} }, Q16 = [], C8 = []; let qn = 0, cn = 0;
  for (const [name, c] of Object.entries(CLIPS)) {
    const k = check(name, c); problems.push(...k.bad); const fps = c.fps || (c.gait ? 40 : c.loop && c.dur > 3 ? 12 : 30), n = Math.max(c.gait ? 24 : 2, Math.round(c.dur * fps) + (c.loop ? 0 : 1)), F = frames(c, n), e = { dur: r2(c.dur), n, loop: +!!c.loop };
    for (const f of ["speed", "stride", "duty"]) if (c[f]) e[f] = r2(c[f]); for (const f of ["marks", "upper", "to", "from"]) if (c[f]) e[f] = c[f];
    // bones that hold still in a clip are stored once
    e.still = BONES.map((_, b) => +F.every((f) => Q.angle(f.q[b], F[0].q[b]) < 0.05)); e.q = qn; BONES.forEach((_, b) => { for (let i = 0; i < (e.still[b] ? 1 : n); i++) { const v = F[i].q[b]; for (let a = 0; a < 4; a++) Q16.push(Math.round(v[a] * S14)); qn += 4; } });
    e.p = qn; for (const f of F) { [f.root[0], f.root[1] - RIG[0].at[1], f.root[2]].forEach((v) => Q16.push(Math.round(v * 10000))); qn += 3; }
    if (!c.gait && F.some((f) => f.move.x || f.move.z || f.move.yaw)) { e.m = qn; for (const f of F) { Q16.push(Math.round(f.move.x * 10000), Math.round(f.move.z * 10000), Math.round(f.move.yaw * 100)); qn += 3; } }
    e.grip = +F.every((f) => f.curl.every((v, i) => Math.abs(v - F[0].curl[i]) < 0.6)); e.c = cn; for (const f of e.grip ? [F[0]] : F) { for (const v of f.curl) C8.push(Math.round(v)); cn += 30; }
    head.clips[name] = e; console.log(name.padEnd(11), `${c.dur.toFixed(2)}s ${String(n).padStart(3)} frames | slide ${(k.slide * 100).toFixed(1).padStart(5)} cm/s | sink ${(-k.low * 1000).toFixed(1)} mm | seam ${k.seam.toFixed(2)} | fastest joint ${k.spin.toFixed(0)} deg/s`);
  }
  const base = solve(STAND); for (const [name, s] of Object.entries(STYLES)) { const r = solve(s); head.styles[name] = BONES.map((b, i) => (i && i < 14 ? Q.mul(Q.inv(base.q[IX[b]]), r.q[IX[b]]).map(r2) : 0)); }
  for (const [a, b, at] of joins) { const A = CLIPS[a], B = CLIPS[b], f = frames(A, 2)[1], g = at === undefined ? { q: BONES.map((n, i) => { const x = solve(STAND); return x.q[IX[n]]; }) } : frames(B, 2)[0]; let w = 0, who = ""; BONES.forEach((n, i) => { const d = Q.angle(f.q[i], g.q[i]); if (d > w) { w = d; who = n; } }); if (w > 12) problems.push(`${a} ends ${w.toFixed(0)} deg away from ${b} (${who})`); }
  if (problems.length) { console.log("\n" + problems.join("\n")); if (!process.argv.includes("--anyway")) process.exit(1); }
  let h = JSON.stringify(head); while ((8 + h.length) % 4) h += " "; const q = Int16Array.from(Q16), c = Int8Array.from(C8), b = Buffer.concat([Buffer.from("LGM1"), Buffer.from(Uint32Array.of(h.length).buffer), Buffer.from(h), Buffer.from(Uint32Array.of(q.length).buffer), Buffer.from(q.buffer), Buffer.from(c.buffer)]);
  mkdirSync(dirname(out), { recursive: true }); writeFileSync(out, b); console.log(`${Object.keys(CLIPS).length} clips, ${(b.length / 1024).toFixed(0)} KB`);
}
if (process.argv[1] === fileURLToPath(import.meta.url)) main();
