import test from "node:test"; import assert from "node:assert/strict";
const on = {}, add = (k, f) => (on[k] ||= []).push(f), send = (k, e) => on[k].forEach((f) => f({ preventDefault() {}, ...e }));
globalThis.addEventListener = add; const el = { addEventListener: add };
globalThis.document = { ...(globalThis.document || {}), addEventListener: add, pointerLockElement: null };
const { Input } = await import("../lowtide/game/player.js");
const input = new Input(el);
test("a tap that starts and ends between two frames is still seen once", () => {
  send("keydown", { code: "Space" }); send("keyup", { code: "Space" });
  assert.ok(input.down("Space")); assert.ok(input.hit("Space")); input.settle();
  assert.ok(!input.down("Space")); assert.ok(!input.hit("Space"));
});
test("a held key stays down, lets go at once, and two taps count twice", () => {
  send("keydown", { code: "KeyW" }); input.settle(); input.settle(); assert.ok(input.down("KeyW"));
  send("keyup", { code: "KeyW" }); assert.ok(!input.down("KeyW"));
  let n = 0; for (let i = 0; i < 2; i++) { send("keydown", { code: "KeyE" }); send("keyup", { code: "KeyE" }); n += input.hit("KeyE"); input.settle(); } assert.equal(n, 2);
});
test("losing focus drops everything, taps included", () => {
  send("keydown", { code: "KeyF" }); send("keyup", { code: "KeyF" }); send("blur"); assert.ok(!input.down("KeyF"));
});
