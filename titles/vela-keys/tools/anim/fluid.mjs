#!/usr/bin/env node
/* node tools/anim/fluid.mjs [clips, e.g. talk,punch]     how fluid is the motion? Numbers to compare before and after a change.
   stops:    how often a body part comes to a near standstill inside the clip (under 12% of its own top speed)
   together: moments when three or more parts stop at once. That is what reads as robotic; people overlap
   kink:     the biggest jump in any joint's speed from one 120th of a second to the next, as stored and played back (deg/s).
             High numbers mean the stored frames are too far apart or joined too bluntly
   A pose that is meant to hold, and an arm at the end of its swing, stop too: read the numbers next to the reel. */
import { readFileSync } from "node:fs";
import { CLIPS } from "./clips.mjs";
import { IX, solve } from "./solve.mjs";
import { Clips, NB, Pose } from "../../../../lge/pulse/graph.js";
const raw = readFileSync(new URL("../../lowtide/assets/people/motion.bin", import.meta.url)), clips = new Clips(raw.buffer.slice(raw.byteOffset, raw.byteOffset + raw.length));
const PARTS = ["root", "spine02", "head", "lowerarm01_L", "lowerarm01_R", "wrist_L", "wrist_R"], HZ = 120, NEAR = 6;   // parts within 6 ticks (50 ms) stop together
const turn = (a, b, i) => { const d = Math.abs(a[i] * b[i] + a[i + 1] * b[i + 1] + a[i + 2] * b[i + 2] + a[i + 3] * b[i + 3]); return d >= 1 ? 0 : 2 * Math.acos(d) * 57.29578; };

export function fluid(name) {
  const c = CLIPS[name], n = Math.round(c.dur * HZ), at = []; for (let i = 0; i <= n; i++) { const s = solve(c.pose(Math.min(c.dur, i / HZ))); at.push(PARTS.map((p) => s.at[IX[p]])); }
  const stops = PARTS.map((_, p) => { const v = []; for (let i = 1; i <= n; i++) v.push(Math.hypot(at[i][p][0] - at[i - 1][p][0], at[i][p][1] - at[i - 1][p][1], at[i][p][2] - at[i - 1][p][2]) * HZ); const top = Math.max(...v), out = []; for (let i = 2; i < v.length - 2; i++) if (v[i] <= v[i - 1] && v[i] < v[i + 1] && v[i] < top * 0.12) out.push(i); return out; });
  const when = []; for (const t of stops.flat().sort((a, b) => a - b)) if ((!when.length || t - when[when.length - 1] > 8) && stops.filter((s) => s.some((x) => Math.abs(x - t) <= NEAR)).length >= 3) when.push(t);
  const k = clips.list[name], P = [new Pose(), new Pose(), new Pose()]; let kink = 0, bone = ""; if (k) for (let i = 1; i < n; i++) { for (let j = 0; j < 3; j++) clips.sample(k, (i - 1 + j) / HZ / c.dur, P[j]); for (let b = 0; b < NB; b++) { const d = Math.abs(turn(P[1].q, P[2].q, b * 4) - turn(P[0].q, P[1].q, b * 4)) * HZ; if (d > kink) { kink = d; bone = clips.bones[b]; } } }
  return { stops: stops.map((s) => s.length), together: when.map((t) => +(t / HZ).toFixed(2)), kink: Math.round(kink), bone };
}

if (process.argv[1] && import.meta.url.endsWith(process.argv[1].split("/").pop())) {
  console.log("clip         stops  together at (s)                kink"); let all = 0;
  for (const n of process.argv[2] ? process.argv[2].split(",") : Object.keys(CLIPS)) { const f = fluid(n); all += f.together.length; console.log(n.padEnd(12), String(f.stops.reduce((a, b) => a + b, 0)).padStart(5), "", (f.together.length + ": " + f.together.join(" ")).padEnd(30), String(f.kink).padStart(5), f.bone); }
  console.log("moments when 3 or more parts stop together:", all);
}
