// node --import ./pulse-instinct/three-loader.mjs ragdoll-bench.mjs
// Fixed active slot counts, no automatic demotion. Includes the bone pose
// pass but excludes world geometry, rendering, sound, crowds and vehicles.
import { Vector3 } from "three";
import { seeded } from "../lowtide/lge/index.js?v=dev";
import { Pulse } from "../lowtide/game/pulse.js?v=dev";
import { hollisLife } from "./hollis-fixture.mjs";

const dt = 1/30;
console.log("Knockdown and get-up at 30 Hz, 90 Hz solver, flat ground, CPU ms/frame");
for (const tier of [2,1,0]) {
  Pulse.setTier(tier);
  const frames = [], { slots, cfg } = Pulse.budget;
  Math.random = seeded(32);
  Pulse.budget.random = seeded(42);
  for (let run=0; run<15; run++) {
    const lives = Array.from({ length:slots }, () => hollisLife());
    for (const life of lives) life.fling({dir:new Vector3(1,.15,0),force:7},2.5);
    if (Pulse.budget.live.size !== slots) throw new Error("Missing active rig");
    for (let n=0; n<75; n++) {
      const start = performance.now();
      for (const life of lives) life.update(dt);
      if (run >= 5) frames.push(performance.now()-start);
    }
    for (const life of lives) Pulse.reset(life);
  }
  frames.sort((a,b)=>a-b);
  const quantile = q => frames[Math.floor(q*frames.length)].toFixed(3);
  console.log(cfg.name, slots, "rigs", "median", quantile(.5), "p95", quantile(.95));
}
