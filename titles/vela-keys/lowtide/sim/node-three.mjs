/* node --import ./sim/node-three.mjs … : resolves the bare "three" import to the game's own vendored copy. Browsers use
   the import map in index.html instead. */
import { register } from "node:module";
register("data:text/javascript," + encodeURIComponent(`
const THREE = new URL("../vendor/three/three.module.min.js", ${JSON.stringify(import.meta.url)}).href;
export async function resolve(spec, ctx, next) {
  if (spec.startsWith("three/addons/")) return { url: new URL(spec.slice(6), THREE).href, shortCircuit: true };
  return spec === "three" ? { url: THREE, shortCircuit: true } : next(spec, ctx);
}`));
