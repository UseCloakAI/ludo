/* How a body goes down (game/rig.js with lge/pulse on it): shot, hit or knocked, walking or running. They go down and stay
   down: nobody is thrown up again by their own muscles, turns a somersault, or ends with a leg through their chest. */
import test from "node:test"; import assert from "node:assert/strict"; import { Group, Bone, Vector3 } from "three";
import { Ragdoll, RAG as I, findBones } from "../lowtide/game/rig.js?v=dev"; import { hollisLife } from "./hollis-fixture.mjs"; import { Pulse } from "../lowtide/game/pulse.js?v=dev";
const seeded = (s) => () => ((s = (s * 16807) % 2147483647) / 2147483647), world = { heightAt: () => 0, grid: { resolve() {} } };
function person(stride = 0) {   // a real body's bones, in mid step
  const g = hollisLife().player.model, B = findBones(g);
  B.armL[0].rotation.z = -1.35; B.armR[0].rotation.z = 1.35; B.legL[0].rotation.x = -stride; B.legR[0].rotation.x = stride; B.legR[1].rotation.x = stride; g.updateMatrixWorld(true); return { h: { group: g }, B, mixed: true };
}
// what happened: up (how far the hips came back up once down), feet (how high a foot went after that), near (closest a knee came to the chest), over (how far the hips got above the neck), fold (the sharpest hip at the end), and where things ended
export function fall({ zone = "chest", v = 1.4, seed = 1, force = 4, secs = 5, dying = 2.5, limp = false, stride = 0.35, fps = 60, film = null } = {}) {
  const was = Math.random; Math.random = seeded(seed * 7919 + 13);
  try {
    Pulse.setTier(0); Pulse.frame(0, null, []); const pd = person(stride), dir = new Vector3(0, 0, 1), point = pd.B[zone === "head" ? "head" : zone === "pelvis" ? "hips" : "chest"].getWorldPosition(new Vector3()), hit = { zone, dir, point, force, damage: 80 };
    pd.rag = new Ragdoll(pd.B, world, new Vector3(0, 0, v), { ...hit, force: limp ? force * 0.28 : force, calm: true });
    if (limp) pd.rag.behave("collapse", { dir }); else { Pulse.shove(pd, hit, zone); Pulse.drive(pd, { dying }); }
    let low = 9, up = 0, feet = 0, near = 9, over = -9, t = 0, down = 0; const P = pd.rag.p, dt = 1 / fps;
    for (; t < secs; t += dt) {
      Pulse.frame(dt, null, [pd]); Pulse.step(pd.rag, dt); if (film) film(t, P); const h = P[I.hips].y; if (h < 0.4 && !down) down = t; low = Math.min(low, h); if (down) up = Math.max(up, h - low);
      if (down && t > down + 0.25) feet = Math.max(feet, P[I.anL].y, P[I.anR].y); near = Math.min(near, P[I.knL].distanceTo(P[I.chest]), P[I.knR].distanceTo(P[I.chest]));
over = Math.max(over, P[I.hips].y - P[I.neck].y);
    }
    return { up, feet, near, over, down, hips: P[I.hips].y, top: P[I.top].y, chest: P[I.chest].y, far: P[I.hips].z, fold: Math.min(...[I.knL, I.knR].map((k) => new Vector3().subVectors(P[k], P[I.hips]).angleTo(new Vector3().subVectors(P[I.chest], P[I.hips])))), legs: Math.max(P[I.knL].y, P[I.knR].y, P[I.anL].y, P[I.anR].y) };
  } finally { Math.random = was; }
}
const runs = []; for (const zone of ["chest", "pelvis", "neck"]) for (const v of [0, 1.4, 4.5]) for (let seed = 1; seed <= 4; seed++) runs.push({ zone, v, seed });
for (const v of [0, 0.8, 1.4, 4.5]) for (let seed = 1; seed <= 6; seed++) runs.push({ zone: "head", v, seed, limp: true, stride: 0.1 + seed * 0.11 });
const all = runs.map((r) => [r, fall(r)]), say = (r) => `${r.zone} at ${r.v} m/s, #${r.seed}`;
if (process.env.TABLE) for (const [r, f] of all) console.log(say(r).padEnd(26), Object.entries(f).map(([k, x]) => k + " " + x.toFixed(2)).join("  "));
const check = (name, ok) => test(name, () => { const bad = all.filter(([r, f]) => !ok(f, r)); assert.equal(bad.length, 0, bad.map(([r, f]) => say(r) + " " + JSON.stringify(f, (k, x) => typeof x === "number" ? +x.toFixed(2) : x)).join("\n")); });
check("they do go down", (f) => f.down > 0.15 && f.down < 4.6);
check("once down, the body doesn't get thrown up again", (f) => f.up < 0.22);
check("no feet in the air", (f) => f.feet < 0.8);
check("no knee through the chest", (f) => f.near > 0.3);
check("nobody turns a somersault", (f) => f.over < 0.42);
check("they end lying down, not sat up", (f) => f.chest < 0.42 && f.hips < 0.32);
check("no leg left standing in the air", (f) => f.legs < 0.36);
check("nobody ends folded into a ball", (f) => f.fold > 1.05);
