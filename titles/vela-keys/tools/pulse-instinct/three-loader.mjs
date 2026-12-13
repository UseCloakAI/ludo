// node --import ./three-loader.mjs check.mjs : resolve the bare "three" import to the game's vendored copy
import { register } from "node:module";
register("data:text/javascript," + encodeURIComponent(`
const THREE = new URL("../../lowtide/vendor/three/three.module.min.js", ${JSON.stringify(import.meta.url)}).href;
export async function resolve(spec, ctx, next) {
  if (spec.startsWith("three/addons/")) return { url: new URL(spec.slice(6), THREE).href, shortCircuit: true };
  return spec === "three" ? { url: THREE, shortCircuit: true } : next(spec, ctx);
}`));
