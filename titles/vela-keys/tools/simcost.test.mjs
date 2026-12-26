// SPEC F4: a full step of a full street (80 cars, 8 police, 160 people) stays under 2 ms. The middle of many, so a busy machine doesn't fail it.
import test from "node:test"; import assert from "node:assert/strict"; import { createSim, gridTown } from "../lowtide/lge/sim.js";
test("a full step costs under 2 ms", () => {
  const s = createSim({ seed: 7, map: gridTown() }), t = []; for (let i = 0; i < 900; i++) { const a = performance.now(); s.step({}); t.push(performance.now() - a); } t.sort((a, b) => a - b); console.log("sim step", t[450].toFixed(3), "ms, p95", t[855].toFixed(3)); assert.ok(t[450] < 2);
});
