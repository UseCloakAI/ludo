/* How a body goes down (game/rig.js with lge/pulse on it): shot, hit or knocked, walking or running. They go down and stay
   down: nobody is thrown up again by their own muscles, turns a somersault, or ends with a leg through their chest. */
import test from "node:test"; import assert from "node:assert/strict"; import { fall, rust } from "./lge-test/fall.mjs";
const runs = []; for (const zone of ["chest", "pelvis", "neck"]) for (const v of [0, 1.4, 4.5]) for (let seed = 1; seed <= 12; seed++) runs.push({ zone, v, seed, secs: 7 });
for (const v of [0, 0.8, 1.4, 4.5]) for (let seed = 1; seed <= 6; seed++) runs.push({ zone: "head", v, seed, limp: true, stride: 0.1 + seed * 0.11 });
for (const v of [0, 1.4, 4.5]) for (let seed = 1; seed <= 5; seed++) runs.push({ zone: "pelvis", v, seed, car: 9, secs: 3 });
const all = runs.map((r) => [r, fall(r)]); await rust(); for (const r of runs) all.push([{ ...r, rust: true }, fall(r)]);
const say = (r) => `${r.rust ? "rust: " : ""}${r.car ? "car " : ""}${r.zone} at ${r.v} m/s, #${r.seed}`;
if (process.env.TABLE) for (const [r, f] of all) console.log(say(r).padEnd(26), Object.entries(f).map(([k, x]) => k + " " + x.toFixed(2)).join("  "));
const check = (name, ok) => test(name, () => { const bad = all.filter(([r, f]) => !ok(f, r)); assert.equal(bad.length, 0, bad.map(([r, f]) => say(r) + " " + JSON.stringify(f, (k, x) => typeof x === "number" ? +x.toFixed(2) : x)).join("\n")); });
check("they do go down", (f) => f.down > 0.15 && f.down < 4.6);
check("once down, the body doesn't get thrown up again", (f) => f.up < 0.22);
check("no feet in the air", (f, r) => f.feet < (r.car ? 1 : 0.8));
check("no knee through the chest", (f) => f.near > 0.3);
check("nobody turns a somersault", (f) => f.over < 0.42);
check("they end lying down, not sat up", (f) => f.chest < 0.42 && f.hips < 0.32);
check("no leg left standing in the air", (f, r) => f.legs < (r.car ? 0.55 : 0.36));   // (hit by a car they're alive, and may draw a hurt knee up)
check("nobody ends folded into a ball", (f) => f.fold > 1.05);
check("nobody lands in the splits", (f) => f.wide < 1.12);
check("they stop near where they fell", (f, r) => f.far < 1.7 + r.v * 0.95);
