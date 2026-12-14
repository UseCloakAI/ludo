import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { Model } from "./pulse/instinct.js";

test("the shipped Instinct model produces 16 finite muscle targets", () => {
  const path = new URL("./pulse/instinct-light.json", import.meta.url);
  const model = new Model(JSON.parse(readFileSync(path, "utf8")));
  const out = new Float32Array(16).fill(NaN);
  model.run(new Float32Array(148), out);
  assert.ok(out.every(Number.isFinite));
});
