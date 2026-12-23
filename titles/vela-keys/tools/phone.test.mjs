// the phone's state and inputs, with the drawing left out: node --import ./lge-test/three-loader.mjs --test phone.test.mjs
import test from "node:test";
import assert from "node:assert/strict";

const heard = {};
globalThis.addEventListener = (t, f) => { (heard[t] = heard[t] || []).push(f); };
globalThis.localStorage = { getItem: () => null, setItem() {} };
globalThis.window = globalThis; globalThis.Path2D = class {};
const { Phone } = await import("../lowtide/game/phone.js?v=dev");
const { Input } = await import("../lowtide/game/player.js?v=dev");

function make() {
  for (const k in heard) delete heard[k];
  const keys = new Set(), input = { active: true, locked: true, mouseLock: true, wheel: 0, keys, mask: null, down(...c) { return Input.prototype.down.apply(this, c); } };
  const hud = { cash: 100, dest: null, setCash(v) { return (this.cash = v); }, addCash(d) { return this.setCash(this.cash + d); }, getDestination() { return this.dest; }, setDestination(s) { this.dest = s; }, clearDestination() { this.dest = null; }, _computeRoute: (a, b, c, d) => [{ x: a, z: b }, { x: c, z: d }], subtitle() {} };
  const sounds = [], P = new Phone({ root: { classList: { add() {}, remove() {} }, style: { setProperty() {} } }, input, hud, world: { map: {}, EDGE: { w: -400, e: 400 } }, player: { pos: { x: 0, z: 0 } }, shore: {}, life: {},
    sfx: { sample: (n) => { const s = { n, on: true, stop() { s.on = false; } }; sounds.push(s); return s; } }, clock: () => "7:12", blocked: () => P.busy, calm: () => false, level: () => 0, look: () => ({}) });
  P.show = function () { this.away = false; this.up.go(0); }; P.ui = { sync() {}, rest() {}, step: () => false, paint() {}, still: true }; P.box = { style: {} }; P.body = { want: 0, live: false, draw() {} }; P.root = { classList: { remove() {} } };
  const fire = (t, e) => heard[t].forEach((f) => f(Object.assign({ preventDefault() {} }, e)));
  return { P, input, hud, sounds, key: (code) => fire("keydown", { code }), click: (button) => { keys.add("Mouse" + button); fire("mousedown", { button }); }, run: (s) => { for (let t = 0; t < s; t += 1 / 30) P.update(1 / 30); } };
}

test("up takes it out, the arrows walk the grid, Backspace backs out and puts it away", () => {
  const { P, key, run } = make(); key("ArrowDown"); assert.equal(P.open, false); key("ArrowUp"); assert.ok(P.open);
  key("ArrowDown"); key("ArrowDown"); key("ArrowRight"); assert.equal(P.top.i, 5); key("Enter"); assert.equal(P.top.id, "messages"); key("Enter"); assert.equal(P.top.id, "thread");
  key("Backspace"); key("Backspace"); key("Backspace"); assert.equal(P.open, false); run(1); assert.ok(P.away);
});
test("middle click opens, left picks, right goes back and then closes", () => {
  const { P, click } = make(); click(1); assert.ok(P.open); click(0); assert.equal(P.top.id, "map"); click(2); assert.equal(P.st.length, 1); click(2); assert.equal(P.open, false);
});
test("a button the phone used stays quiet until it's let go", () => {
  const { P, input, click, run } = make(); click(1); click(2); assert.equal(P.open, false); run(0.2); assert.equal(input.down("Mouse2"), false); input.keys.delete("Mouse2"); run(0.1); input.keys.add("Mouse2"); assert.equal(input.down("Mouse2"), true);
});
test("walking and driving keys are never taken", () => {
  const { P, input, key } = make(); key("ArrowUp"); for (const c of ["KeyW", "KeyA", "KeyS", "KeyD", "ShiftLeft", "Space", "KeyE"]) { input.keys.add(c); assert.ok(input.down(c), c); } input.keys.add("KeyF"); assert.equal(input.down("KeyF"), false); assert.ok(P.open);
});
test("picking a place sets the game's own destination, and picking it again clears it", () => {
  const { P, hud, key } = make(); key("ArrowUp"); key("Enter"); key("ArrowDown"); key("Enter"); assert.equal(hud.dest.label, "Marina"); assert.ok(P.items(P.top)[1].tick); key("Enter"); assert.equal(hud.dest, null);
});
test("a call rings the chosen tone, takes nothing until it's picked up, and stops ringing when answered", () => {
  const { P, input, sounds, key, run } = make(); P.set.tone = "bellwether"; assert.ok(P.call("dez")); assert.equal(P.open, false); assert.match(sounds[0].n, /bellwether/); input.keys.add("Mouse0"); assert.ok(input.down("Mouse0"));
  key("ArrowUp"); assert.equal(P.top.id, "incoming"); key("Enter"); assert.equal(P.top.id, "oncall"); assert.equal(sounds[0].on, false); run(6); assert.equal(P.open, false);
});
test("an unanswered call is missed; with Silence on it never rings", () => {
  const { P, sounds, run } = make(), m = P.missed; P.call("dez"); run(19); assert.equal(P.missed, m + 1); assert.ok(sounds.every((s) => !s.on)); const n = sounds.length; P.set.quiet = true; P.call("dez"); assert.equal(P.missed, m + 2); assert.equal(sounds.length, n);
});
test("a menu puts it away and it can't come out in one", () => {
  const { P, key, run } = make(); key("ArrowUp"); P.busy = true; run(0.1); assert.equal(P.open, false); key("ArrowUp"); assert.equal(P.open, false);
});
test("the bank lists real money in and out", () => {
  const { P, hud } = make(); hud.addCash(-30); hud.addCash(12); assert.deepEqual(P.items({ id: "bank" }).map((r) => r.r), ["+$12", "-$30"]);
});
