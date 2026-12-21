/* The online safe default: gameplay state on a shared thing (a player, a person, a car, a lamp) that nobody has said
   how to share fails the build. Reads the game's source; the multi-client test looks at the live objects as well.
   Run: node titles/vela-keys/tools/online-check.mjs   (part of the test suite and the release) */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { known, scan, complain } from "../../../lge/live/audit.js";

const HERE = path.dirname(fileURLToPath(import.meta.url)), GAME = path.resolve(HERE, "../lowtide/game");
// what the game's code calls each kind of thing, and where
const CALLED = {
  car: { names: ["c", "car", "driver"], files: ["vehicles.js", "traffic.js", "cardamage.js", "carpanels.js", "carphys.js", "carimpact.js", "occupants.js", "police.js"] },
  ped: { names: ["pd"], files: ["peds.js", "brawl.js", "police.js", "gore.js", "pulse.js", "weapons.js", "vehicles.js", "carry.js"] }
};
export async function check(read = (f) => fs.readFileSync(path.join(GAME, f), "utf8")) {
  const { schema } = await import("../lowtide/sim/components.js?v=dev"), out = [];
  for (const [kind, { names, files }] of Object.entries(CALLED)) {
    const ok = known(schema.byName[kind]), bad = new Map();
    for (const f of files) for (const h of scan(read(f), names)) if (!ok.has(h.key) && !bad.has(h.key)) bad.set(h.key, `game/${f}:${h.line}`);
    if (bad.size) out.push(complain(schema.byName[kind], [...bad.keys()]) + "\nSet at " + [...bad].map(([k, w]) => `${w} (${k})`).join(", "));
  }
  return out;
}
if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const bad = await check(); if (bad.length) { console.error(bad.join("\n\n")); process.exit(1); }
  console.log("Online check: every piece of shared state is declared.");
}
