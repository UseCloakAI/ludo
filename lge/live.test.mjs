/* Ludo Live replication, on a toy game: no Vela Keys code here. */
import test from "node:test";
import assert from "node:assert/strict";
import { Writer, Reader, writeAny, readAny } from "./live/codec.js";
import { component, defineSchema, fixed, angle, flag, int, text, ref, data } from "./live/schema.js";
import { undeclared, scan, complain, known } from "./live/audit.js";
import { Cues } from "./live/cues.js";
import { Mirror } from "./live/mirror.js";
import { Session } from "./live/session.js";
import { Link } from "./live/link.js";

const schema = () => defineSchema({
  who: { always: true, steady: true, parts: [component("transform", { x: fixed(0.02), z: fixed(0.02), a: angle() }), component("health", { hp: int(), out: flag() }), component("seat", { car: ref() })] },
  car: { reach: 100, parts: [component("transform", { x: fixed(0.02), z: fixed(0.02), a: angle() }), component("paint", { paint: text(), kit: data() })], local: { engine: "sound only" } }
});
test("values survive the wire, including references and hostile keys", () => {
  const w = new Writer(4), me = {}, refs = { name: (o) => (o === me ? 7 : undefined), find: (d) => (d === 7 ? me : null) };
  writeAny(w, { a: -300, b: 1.5, c: "né", d: [true, null, undefined], me, f() {} }, refs);
  assert.deepEqual(readAny(new Reader(w.done()), refs), { a: -300, b: 1.5, c: "né", d: [true, null, undefined], me });
  for (const n of [0, 127, 128, 2 ** 31, 2 ** 40]) { w.reset().uint(n); assert.equal(new Reader(w.done()).uint(), n); w.reset().int(-n); assert.equal(new Reader(w.done()).int(), -n || 0); }
  assert.throws(() => readAny(new Reader(new Uint8Array([7, 255, 255, 3]))), /bad list/);
});
test("undeclared state fails with an explanation, declared and local state passes", () => {
  const k = schema().byName.car, car = { x: 1, z: 2, a: 0, paint: "", kit: null, engine: {}, fuel: 40 };
  assert.deepEqual(undeclared(k, [car]), ["fuel"]);
  assert.match(complain(k, ["fuel"]), /"fuel" on car is new gameplay state with no sync declaration/);
  const src = `c.fuel = 3; other.fuel2 = 1; if (c.x === 2) c.speed += 1; Object.assign(c, { boost: { deep: 1 }, x: 2, nitro }); // c.nope = 1`;
  assert.deepEqual(scan(src, ["c"]).map((q) => q.key).sort(), ["boost", "fuel", "nitro", "speed", "x"]);
  assert.throws(() => known({ name: "car", fields: [], covers: {}, local: { x: "" } }), /without a reason/);
  assert.throws(() => defineSchema({ a: { parts: [component("p", { x: int() }), component("q", { x: int() })] } }), /declared by both/);
});

// a tiny world: people walk where they look, cars drive in circles, honk is a cue, a dent stays
function world(latency = () => 0) {
  let now = 0; const q = [], later = (ms, f) => q.push({ at: now + ms, f });
  const S = schema(), cues = new Cues(); cues.mode = "server";
  const cars = [0, 1, 2].map((i) => ({ x: i * 20, z: 0, a: 0, paint: "p" + i, kit: null })), parked = [{ x: 5, z: 5, a: 0, paint: "red", kit: null }, { x: 9, z: 9, a: 0, paint: "blue", kit: null }], whos = new Set();
  const honk = cues.cue("honk", () => {}, { at: (c) => c }), dent = cues.cue("dent", () => {}, { at: (c) => c, keep: (c) => c });
  const game = { version: "v1", schema: S, cues, keys: ["KeyW"], tickHz: 30, snapHz: 15, max: 4,
    join: (p) => { const e = { x: 0, z: 0, a: 0, hp: 100, out: false, car: null }; whos.add(e); return e; }, leave: (p) => whos.delete(p.entity),
    run: (p, c, dt) => { if (c && c.held.includes("KeyW")) { p.entity.x += Math.sin(c.yaw) * 5 * dt; p.entity.z += Math.cos(c.yaw) * 5 * dt; } },
    step: (dt, t) => { cars.forEach((c, i) => { c.a = t + i; c.x = i * 20 + Math.sin(t) * 5; }); }, collect: (add) => { for (const e of whos) add("who", e); for (const c of cars) add("car", c); for (const c of parked) add("car", c); },
    at: (p) => p.entity, own: () => new Uint8Array(0), action: (p, n, a) => (n === "echo" ? a : null) };
  const links = new Map(), order = new Map();
  const s = new Session(game, { now: () => now, grace: 5, send: (l, b) => { const at = Math.max(order.get(l) || 0, now + latency()); order.set(l, at); q.push({ at, f: () => links.get(l) && links.get(l).receive(b) }); }, close: (l, why) => { const k = links.get(l); if (k) k.closed = why; } });
  s.host.baseline("car", parked);
  function client(id, version = "v1") {
    const cc = new Cues(); cc.mode = "client"; cc.quiet = true; const log = [], C = { log, cues: cc, notes: [], refused: null };
    cc.cue("honk", (c) => log.push(["honk", !!c]), {}); cc.cue("dent", (c, k) => { log.push(["dent", c && c.paint, k]); }, {});
    const mine = [{ x: 5, z: 5, a: 0, paint: "red", kit: null }, { x: 9, z: 9, a: 0, paint: "blue", kit: null }];
    const m = C.mirror = new Mirror(schema(), cc, { spawn: (k, i, v) => ({ kind: k.name, ...v }), despawn: () => {} }); m.baseline("car", mine); C.parked = mine;
    const l = {}; let up = 0;
    const link = C.link = new Link({ mirror: m, keys: game.keys, version, now: () => now / 1000, on: { note: (n) => C.notes.push(n), refused: (c) => { C.refused = c; } }, transport: { send: (b) => { const c = b.slice(); up = Math.max(up, now + latency()); q.push({ at: up, f: () => s.message(l, c) }); }, close() {} } });
    links.set(l, link); s.connect(l, { id, name: id }); link.hello(); C.l = l;
    C.cars = () => [...m.each("car")].map((e) => e.obj); return C;
  }
  const run = (ms, each) => { const end = now + ms; while (now < end) { now += 10; q.sort((a, b) => a.at - b.at); while (q.length && q[0].at <= now) q.shift().f(); s.advance(now); if (each) each(now); } };
  return { s, run, client, cars, parked, honk, dent, whos, links, later };
}
test("two players see the same world, and it stays the same through delay", () => {
  let seed = 1; const rnd = () => (seed = seed * 16807 % 2147483647) / 2147483647;
  const W = world(() => 75 + rnd() * 40), a = W.client("ann"), b = W.client("bob");
  W.run(3000, (now) => { for (const c of [a, b]) c.mirror.show(now / 1000, 0.01); });
  const at = (C) => C.cars().filter((c) => /^p/.test(c.paint)).sort((p, q) => p.paint < q.paint ? -1 : 1);
  assert.equal(at(a).length, 3);
  at(a).forEach((c, i) => { const d = at(b)[i]; assert.ok(Math.hypot(c.x - d.x, c.z - d.z) < 0.6, `cars apart by ${Math.hypot(c.x - d.x, c.z - d.z)}`); });
  assert.equal([...a.mirror.each("who")].length, 2);
  assert.equal(new Set([...a.mirror.each("car")].map((e) => e.id)).size, 5);
});
test("cues arrive once, in order; a dent is there for someone who joins later", () => {
  const W = world(() => 30), a = W.client("ann"); W.run(500, (n) => a.mirror.show(n / 1000, 0.01));
  W.honk(W.cars[0]); W.dent(W.parked[1], 0.5); W.dent(W.parked[1], 0.7);
  W.run(600, (n) => a.mirror.show(n / 1000, 0.01));
  assert.deepEqual(a.log, [["honk", true], ["dent", "blue", 0.5], ["dent", "blue", a.log[2][2]]]);
  const b = W.client("bob"); W.run(600, (n) => b.mirror.show(n / 1000, 0.01));
  assert.deepEqual(b.log.map((l) => l.slice(0, 2)), [["dent", "blue"], ["dent", "blue"]]);
});
test("a drop keeps your place; a longer one frees it; an old build is turned away", () => {
  const W = world(), a = W.client("ann"); W.run(300);
  for (let i = 0; i < 30; i++) { a.link.command({ ms: 33, held: ["KeyW"], hit: [], yaw: Math.PI / 2, pitch: 0 }); a.link.flush(); W.run(33); }
  const e = [...W.whos][0]; assert.ok(e.x > 4 && e.x < 6, "walked " + e.x);
  W.s.disconnect(a.l); assert.equal(W.whos.size, 1);
  const again = W.client("ann"); W.run(200, (n) => again.mirror.show(n / 1000, 0.01));
  assert.equal(W.whos.size, 1); assert.ok(again.link.info.back); assert.equal([...W.whos][0], e);
  W.s.disconnect(again.l); W.run(6000); assert.equal(W.whos.size, 0);
  const old = W.client("cat", "v0"); W.run(100); assert.equal(old.refused, "version"); assert.equal(W.whos.size, 0);
});
test("nobody can play faster than time, or flood the server", () => {
  const W = world(), a = W.client("ann"); W.run(300);
  for (let i = 0; i < 100; i++) { for (let k = 0; k < 5; k++) a.link.command({ ms: 50, held: ["KeyW"], hit: [], yaw: 0, pitch: 0 }); a.link.flush(); W.run(20); }
  const e = [...W.whos][0]; assert.ok(e.z < 5 * 2.6, "2 s of play moved " + e.z);
  for (let i = 0; i < 12; i++) W.s.message(a.l, new Uint8Array([2, 1, 2]));
  assert.equal(W.whos.size, 0);
});
test("parked cars cost nothing until one changes, and one that's gone is gone for late joiners too", () => {
  const W = world(), a = W.client("ann"); W.run(300, (n) => a.mirror.show(n / 1000, 0.01));
  W.parked[0].paint = "green"; W.parked.splice(1, 1);
  W.run(400, (n) => a.mirror.show(n / 1000, 0.01)); assert.equal(a.parked[0].paint, "green");
  const b = W.client("bob"); W.run(400, (n) => b.mirror.show(n / 1000, 0.01));
  assert.equal(b.parked[0].paint, "green"); assert.deepEqual(b.cars().map((c) => c.paint).sort(), ["green", "p0", "p1", "p2"]);
});
test("something everyone started with can go away and come back, as it was or changed", () => {
  const W = world(), a = W.client("ann"), show = (n) => a.mirror.show(n / 1000, 0.01), blue = W.parked[1]; W.run(300, show);
  W.parked.splice(1, 1); W.run(600, show); assert.ok(!a.cars().some((c) => c.paint === "blue"));
  W.parked.push(blue); W.run(600, show); let c = a.cars().find((q) => q.paint === "blue"); assert.ok(c && Math.abs(c.x - 9) < 0.02, "back where it was, untouched");
  blue.x = 14; W.run(600, show); c = a.cars().find((q) => q.paint === "blue"); assert.ok(Math.abs(c.x - 14) < 0.02, "and it can move again");
});
test("chat reaches everyone once, cleaned up, and can't be used to flood", () => {
  const W = world(), a = W.client("ann"), b = W.client("bob"); W.run(200);
  const said = (C) => C.notes.filter((n) => n.k === "chat").map((n) => n.text);
  a.link.act("chat", " hi\n\u202e there\u200b  "); W.run(100); assert.deepEqual(said(b), ["hi there"]); assert.deepEqual(said(a), ["hi there"]);
  a.link.act("chat", { toString: 1 }); a.link.act("chat", "x".repeat(900)); W.run(100); assert.equal(said(b).at(-1).length, 160);
  for (let i = 0; i < 10; i++) a.link.act("chat", "spam " + i); W.run(100); assert.ok(said(b).length <= 5, "heard " + said(b).length);
});
test("a public server votes someone off; on a private one its owner decides", () => {
  const W = world(), [a, b, c] = ["ann", "bob", "cat"].map((n) => W.client(n)); W.run(200); const id = (C) => C.link.me;
  a.link.act("votekick", id(c)); a.link.act("votekick", id(c)); W.run(100); assert.equal(W.s.count, 3, "one person's two votes are one");
  b.link.act("votekick", id(c)); W.run(100); assert.equal(W.s.count, 2); assert.equal(W.whos.size, 2);
  const again = W.client("cat"); W.run(100); assert.equal(again.refused, "kicked");
  a.link.act("votekick", id(b)); W.run(100); assert.equal(W.s.count, 2, "two people can't gang up on nobody");
  const P = world(); P.s.open = false; P.s.owner = "ann"; const x = P.client("ann"), y = P.client("bob"); P.run(200);
  y.link.act("votekick", x.link.me); P.run(100); assert.equal(P.s.count, 2); x.link.act("votekick", y.link.me); P.run(100); assert.equal(P.s.count, 1);
});
test("a server about to update takes nobody new, but whoever dropped can finish", () => {
  const W = world(), a = W.client("ann"); W.run(200); W.s.disconnect(a.l); W.s.draining = true;
  const b = W.client("bob"); W.run(100); assert.equal(b.refused, "updating");
  const back = W.client("ann"); W.run(100); assert.equal(back.refused, null); assert.ok(back.link.info.back);
});
test("someone walking steadily on a bad line walks steadily for everybody else", () => {
  for (const [name, loss, fps, low, high] of [["steady", 0, 60, 4, 6], ["2% lost", 0.02, 60, 3.4, 6.5], ["2% lost, 30 fps", 0.02, 30, 3, 7]]) {
    let seed = 7; const rnd = () => (seed = seed * 16807 % 2147483647) / 2147483647;
    const W = world(() => 75 + rnd() * 30 + (rnd() < loss ? 200 : 0)), a = W.client("ann"), b = W.client("bob"); W.run(400);
    let next = 0, acc = 0, last = null; const v = [], from = 8000, me = () => [...b.mirror.each("who")].map((e) => e.obj).sort((p, q) => q.x - p.x)[0];
    W.run(38000, (now) => {
      acc += 10; while (acc >= 1000 / fps) { const ms = Math.round(((next + 1) * 1000) / fps) - Math.round((next * 1000) / fps); next++; acc -= 1000 / fps; a.link.command({ ms, held: ["KeyW"], hit: [], yaw: Math.PI / 2, pitch: 0 }); a.link.flush(); }
      b.mirror.show(now / 1000, 0.01); if (now % 50 === 0) { const x = me() && me().x; if (last !== null && now > from) v.push((x - last) / 0.05); last = x; }
    });
    v.sort((p, q) => p - q); const at = (k) => v[Math.floor((v.length - 1) * k)]; if (process.env.SHOW) console.log(name, [0, 0.01, 0.05, 0.5, 0.95, 0.99, 1].map((k) => at(k).toFixed(2)).join(" "), "hold", [...W.s.players.values()][0].pace.hold.toFixed(3));
    assert.ok(at(0.02) > low && at(0.98) < high, `${name}: between ${at(0.02).toFixed(1)} and ${at(0.98).toFixed(1)} m/s, walking at 5`);
  }
});
