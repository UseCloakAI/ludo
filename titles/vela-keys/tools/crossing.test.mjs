// People cross the road on the zebra, on every arm of every junction.
import test from "node:test"; import assert from "node:assert/strict";
import { Mask, buildRoads, linkPath } from "../lowtide/game/city/roads.js?v=dev";
test("every crossing walk stays on its stripes", () => {
  const r = buildRoads(new Mask(-450, -596, 450, 336)); let n = 0;
  for (const node of r.nodes) if (node.deg > 2) for (const { d, ccw } of node.laneEnds) {
    if (d.e.kind === "ring") continue; n++; const { pts } = linkPath(ccw, ccw.cross, "cross");
    for (let k = 1; k < pts.length; k++) for (let t = 0; t <= 1; t += 0.05) {
      const x = pts[k - 1].x + (pts[k].x - pts[k - 1].x) * t - d.p.x, z = pts[k - 1].z + (pts[k].z - pts[k - 1].z) * t - d.p.z;
      if (Math.abs(x * -d.dir.z + z * d.dir.x) < d.e.w / 2) assert.ok(Math.abs(x * d.dir.x + z * d.dir.z) < 0.7, `off the stripes at ${(x + d.p.x).toFixed(0)}, ${(z + d.p.z).toFixed(0)}`);
    }
  }
  assert.ok(n > 100);
});
