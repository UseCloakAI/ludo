#!/usr/bin/env node
/* node tools/anim/rig.mjs <pack folder>     the skeleton clips are written on: an average adult, saved to rig.json */
import { readFileSync, writeFileSync } from "node:fs";
import { Pack, shapeBody, buildRig } from "../../lowtide/game/people/shape.js";
const d = process.argv[2], b = readFileSync(d + "/people.bin"), pack = new Pack(JSON.parse(readFileSync(d + "/people.json")), b.buffer.slice(b.byteOffset, b.byteOffset + b.length));
const R = buildRig(pack, shapeBody(pack, { sex: 0.5, age: 30, muscle: 0.55, weight: 0.45, height: 0.5, proportions: 0.6, caucasian: 1 }), "hands"), r = (a) => a.map((x) => +x.toFixed(5));
writeFileSync(new URL("rig.json", import.meta.url), JSON.stringify(R.bones.map((q) => ({ name: q.name, parent: q.parent, offset: r(q.offset), at: r(q.at), rest: r(q.rest), finger: !!q.finger }))));
console.log(R.bones.length, "bones, hips at", r(R.bones[0].at));
