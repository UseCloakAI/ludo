/* LGE: Pulse Instinct — run the exported model on the game's real rig.js Ragdoll (flat ground, no bones)
   and compare with the Python sim (ref_run.py), then time it.
     node --import ./three-loader.mjs check.mjs model.json [ref.json] */
import fs from "node:fs";
import { makeRag } from "./fixture.mjs";
import { Model, Instinct } from "../../lowtide/lge/pulse/instinct.js?v=dev";

const doc = JSON.parse(fs.readFileSync(process.argv[2], "utf8")), model = new Model(doc);
if (process.argv[3]) {
  const ref = JSON.parse(fs.readFileSync(process.argv[3], "utf8"));
  const rag = makeRag(ref.P0); const b = new Instinct(model, rag);
  // sim.py lifts the pose onto its foot radii before building: the JS side gets the same pose, radii set by attach
  const ys = [];
  for (let k = 0; k < ref.hips.length; k++) { for (let s = 0; s < 3; s++) rag.step(1 / 90); ys.push(rag.p[0].y); }
  let maxd = 0; for (let k = 0; k < ys.length; k++) maxd = Math.max(maxd, Math.abs(ys[k] - ref.hips[k][1]));
  console.log("js hips y:", ys.filter((_, i) => i % 10 === 0).map((y) => y.toFixed(3)).join(", "));
  console.log("max |hips y| difference vs python over", ys.length, "decisions:", maxd.toFixed(4), "m; brain", rag.brain ? "still up" : "let go");
}
// cost: decisions per second on this machine
{
  const o = new Float32Array(148).map(() => Math.random()), a = new Float32Array(16);
  for (let i = 0; i < 2000; i++) model.run(o, a);
  const n = 20000, t0 = performance.now(); for (let i = 0; i < n; i++) model.run(o, a);
  const us = (performance.now() - t0) * 1000 / n;
  console.log(`${doc.model}: ${model.macs} MACs, ${us.toFixed(1)} us per decision (network only)`);
}
// cost: one character for one second of game time (90 physics substeps), with and without the brain
if (process.argv[3]) {
  const ref = JSON.parse(fs.readFileSync(process.argv[3], "utf8"));
  const time = (brain) => { let best = 1e9; for (let rep = 0; rep < 5; rep++) { const rag = makeRag(ref.P0); if (brain) new Instinct(model, rag);
      const t0 = performance.now(); for (let s = 0; s < 90; s++) rag.step(1 / 90); best = Math.min(best, performance.now() - t0); } return best; };
  time(true); time(false);
  const a = time(false), b = time(true);
  console.log(`per character per second of game: ragdoll ${a.toFixed(2)} ms, ragdoll + ${doc.model} ${b.toFixed(2)} ms (+${(b - a).toFixed(2)} ms)`);
}
