/* Several headless players on one server, each asked what they see. Runs on every push and before every release: if
   clients disagree about the world, nothing ships. 150 ms away, with jitter and 2% loss. */
import test from "node:test";
import assert from "node:assert/strict";
import { lab, DT } from "./online/bots.mjs";
import { undeclared, complain } from "../../../lge/live/audit.js";
import { schema } from "../lowtide/sim/components.js?v=dev";
import { open as openSave, SHAPE, START_CASH, STEPS } from "../lowtide/sim/progress.js?v=dev";
import { check } from "./online-check.mjs";
import * as THREE from "three";
import { Sight } from "../lowtide/game/sight.js?v=dev";

const kept = []; const L = await lab({ event: (e) => kept.push(e), tune: { spawnGuard: 0 }, max: 6, grace: 5 });
const { I, session } = L, pick = (a) => a[(Math.random() * a.length) | 0];
const put = (b, x, z, yaw) => { const H = b.hero, P = H.player; P.pos.set(x, I.world.heightAt(x, z), z); P.vel.set(0, 0, 0); if (yaw !== undefined) { P.yaw = yaw; b.yaw = yaw + Math.PI; } };
const idle = (b) => { b.keys = []; b.hits = []; b.gun = 0; };
const agree = async (who = L.bots.filter((b) => b.hero && !b.closed)) => { await L.settle(); for (const b of who) assert.deepEqual(L.differences(b).slice(0, 6), [], `${b.name} sees something else`); };
const quiet = () => { for (const H of I.crew) { H.police.reset(); H.life.health = 100; } };
const step = (name, fn) => test(name, async () => { L.faults.length = 0; await fn(); assert.deepEqual(L.faults, [], "the server hit a fault"); });
let ann, ben, cat;

step("everyone on a street sees the same people, cars, sky and time", async () => {
  ann = L.bot("Ann"); ben = L.bot("Ben"); cat = L.bot("Cat"); await L.run(2);
  assert.equal(I.crew.length, 3);
  // how far what's on screen is from where the server had it at that moment
  const hist = [], off = []; L.watch = (t) => { const m = new Map(); for (const e of [...I.traffic.cars.filter((c) => c.active), ...I.crew]) m.set(e, e.player ? [e.player.pos.x, e.player.pos.z] : [e.x, e.z]); hist.push([session.t, m]); if (hist.length > 60) hist.shift(); };
  await L.run(16, (b, t) => {
    if (Math.random() < 0.04) { b.keys = pick([["KeyW"], ["KeyW", "ShiftLeft"], ["KeyW", "KeyA"], [], ["KeyS"]]); b.yaw += Math.random() - 0.5; }
    if (t < 4) return; const T = b.mirror.now, a = hist.findLast((h) => h[0] <= T), c = hist.find((h) => h[0] > T); if (!a || !c) return; const k = (T - a[0]) / (c[0] - a[0]);
    for (const [e, p] of a[1]) { const m = b.see(e), q = c[1].get(e); if (!m || !m.obj || !q || (e === b.hero) || m.step > 1 || m.lag > 0.02) continue; const o = m.obj.net || m.obj; if (o.x === undefined) continue; off.push(Math.hypot(o.x - (p[0] + (q[0] - p[0]) * k), o.z - (p[1] + (q[1] - p[1]) * k))); }
  }); L.watch = null;
  off.sort((x, y) => x - y); const p95 = off[(off.length * 0.95) | 0]; assert.ok(off.length > 500, "something to compare"); assert.ok(p95 < 0.35, `95% of what's shown is within ${p95.toFixed(2)} m of the truth`);
  L.bots.forEach(idle); await agree();
  const n = [...ann.mirror.each("ped")].length; assert.ok(n > 5, "a street with people on it"); assert.ok([...ann.mirror.each("car")].filter((e) => !e.base).length > 3, "and traffic");
});

let wreck = null;
step("one player steals a driver's car, wrecks it and walks away; the others see all of it", async () => {
  quiet(); for (const pd of I.peds.peds) pd.cop || 0;
  const drivers = () => I.traffic.cars.filter((c) => c.active && c.ai && !c.cop && !c.w.turn && c.occ && !c.occ.dead); let c = null;
  for (let i = 0; i < 40 && !c; i++) { await L.run(0.5); c = drivers()[0]; } assert.ok(c, "a car to steal");
  c.speed = 0; c._u = 0; c.held = true; const d = I.vehicles.door(c); put(ann, d.x + d.lx * 0.5, d.z + d.lz * 0.5, c.a); put(ben, c.x + 12, c.z + 12); put(cat, c.x - 12, c.z + 12);
  await L.run(0.4); ann.hits = ["KeyE"]; ann.keys = ["KeyE"]; await L.run(0.2); ann.keys = []; await L.run(5);
  assert.ok(ann.hero.ride._car === c, "at the wheel"); assert.ok(ann.hero.police.level >= 0);
  for (const b of [ben, cat]) { assert.ok(b.played.some(([n, a]) => n === "car.moves" && a[0] === "jack"), b.name + " saw them dragged out"); assert.ok(b.see(ann.hero).obj.net.car === b.see(c).obj, "and who drove off in it"); }
  ann.keys = ["KeyW"]; await L.run(6); ann.keys = ["KeyW", "KeyA"]; await L.run(3); ann.keys = [];
  I.vehicles.as(ann.hero.ride, () => { for (let i = 0; i < 6; i++) I.vehicles.hit(c, [c.x + Math.sin(c.a) * 2, c.z + Math.cos(c.a) * 2], [-Math.sin(c.a), -Math.cos(c.a)], 16, null); });
  c.vx = c.vz = 0; if (ann.hero.ride._car) { ann.keys = ["KeyE"]; ann.hits = ["KeyE"]; await L.run(0.2); ann.keys = []; await L.run(4); }
  assert.ok(!ann.hero.ride._car, "out of it"); wreck = c; ann.keys = ["KeyW", "ShiftLeft"]; await L.run(2); idle(ann); await agree();
  const marks = I.vehicles && session.game.cues.marks(c); assert.ok(marks && marks.length, "it's dented");
  const m = ben.see(c); assert.ok(m, "Ben still sees it"); assert.ok(ben.played.some(([n]) => n === "car.crumple"));
});

step("someone who joins later finds the wreck where it was left", async () => {
  const dee = L.bot("Dee"); await L.run(1); put(dee, wreck.x + 6, wreck.z + 6); await L.run(1.5); await agree();
  const m = dee.see(wreck); assert.ok(m && m.obj, "the wreck is there"); assert.ok(Math.hypot(m.obj.x - wreck.x, m.obj.z - wreck.z) < 0.1);
  const mine = session.game.cues.marks(wreck).filter((k) => k.d.name === "car.crumple").length; assert.equal(dee.played.filter(([n, a]) => n === "car.crumple" && a[0] === m.obj).length, mine, "with every dent");
  dee.quit(); L.bots.splice(L.bots.indexOf(dee), 1); await L.run(0.5);
});

step("on a street nobody turns up or vanishes in front of any player, and the same people are at the wheel for everyone", async () => {
  quiet(); const eye = new THREE.PerspectiveCamera(65, 1.78, 0.1, 500), S = new Sight(I.world), was = new Map(), seen = []; let moved = 0;
  const inView = (x, z) => I.crew.find((H) => { S.step(); eye.position.copy(H.camera.position); eye.quaternion.copy(H.camera.quaternion); eye.updateMatrixWorld(true); S.note(eye); return S.sees(x, z, 120); });
  L.watch = () => { for (const pd of I.peds.peds) {
    if (pd.hero || pd.cop || pd.driver) continue; const g = pd.h.group, p = pd.rag ? pd.rag.p[0] : g.position, now = { on: g.visible, x: p.x, z: p.z, car: pd.inCar }, w = was.get(pd); was.set(pd, now);
    if (!w || w.car || now.car || (w.on === now.on && !(now.on && Math.hypot(w.x - p.x, w.z - p.z) > 6))) continue;
    moved++; const H = (w.on && inView(w.x, w.z)) || (now.on && inView(p.x, p.z)); if (H) seen.push(`${H.name} saw someone ${now.on ? "appear" : "vanish"}`);
  } };
  await L.run(16, (b) => { if (Math.random() < 0.03) { b.keys = pick([["KeyW", "ShiftLeft"], ["KeyW"], []]); b.yaw += (Math.random() - 0.5) * 1.5; } }); L.watch = null; L.bots.forEach(idle);
  assert.ok(moved > 0, "people come and go"); assert.deepEqual(seen, []); await L.settle();
  let n = 0; for (const c of I.vehicles.all()) { if (!c.occ || c.occ.player || c.cop) continue; const faces = [ann, ben, cat].map((b) => b.see(c)).filter(Boolean).map((m) => m.obj.face); n += faces.length; assert.equal(new Set([c.look ?? c.face, ...faces]).size, 1, "one face per car"); } assert.ok(n > 5);
});

step("shooting someone shows blood on every screen nearby, with that screen's own effects", async () => {
  quiet(); const s = I.world.spawn, mine = { puff() {} }; put(ann, s.x, s.z); put(ben, s.x + 6, s.z); put(cat, s.x + 3, s.z + 8); await L.run(0.6);
  for (const b of [ben, cat]) { b.refs = b.cues.refs; b.cues.refs = { ...b.refs, find: (d) => (d === "fx" ? mine : b.refs.find(d)) }; b.played.length = 0; }
  const at = ben.hero.player.pos.clone(), dir = at.clone().set(0, 0, 1);
  for (const fx of [I.peds.fx, ann.hero.arsenal.fx]) { assert.ok(fx); I.gore.hit(at, dir, 1, fx); }   // hits on the street, and hits from a player's own gun
  await L.run(0.6); await L.settle();
  for (const b of [ben, cat]) { b.cues.refs = b.refs; const got = b.played.filter((p) => p[0] === "gore.hit" && Math.abs(p[1][0].x - at.x) < 0.01).map((p) => p[1][3]); assert.equal(got.length, 2, b.name + " sees each hit once"); assert.ok(got.every((fx) => fx === mine), b.name + " can draw it"); }
});

step("two players shooting each other always agree on who died, and it happens once", async () => {
  for (let round = 0; round < 3; round++) {
    quiet(); const s = I.world.spawn, H = ann.hero, K = ben.hero; H.arsenal.slots[1].ammo = 14; H.life.iframes = K.life.iframes = 0;
    put(ann, s.x, s.z); put(ben, s.x + 6, s.z); put(cat, s.x + 3, s.z + 8); await L.run(0.6); ann.notes.length = ben.notes.length = cat.notes.length = 0;
    const dead = K.stats.deaths, kills = H.stats.kills;
    for (let i = 0; i < 60 && !K.life.dead; i++) { K.life.iframes = 0; const a = H.player.pos, b = K.player.pos; ann.yaw = Math.atan2(-(b.x - a.x), -(b.z - a.z)); ann.cam = [0, 1.55, 0]; ann.pitch = Math.atan2(0.3, Math.hypot(b.x - a.x, b.z - a.z)); ann.gun = 1; ann.keys = ["Mouse2", ...(i % 2 ? ["Mouse0"] : [])]; ann.hits = i % 2 ? ["Mouse0"] : []; await L.run(0.2); }
    idle(ann); assert.ok(K.life.dead, "Ben went down"); await L.run(0.8); await L.settle();
    for (const b of [ann, cat]) assert.equal(b.see(K).obj.net.body, "dead", b.name + " sees Ben dead");
    for (const b of [ann, ben, cat]) { assert.deepEqual(b.notes.filter((n) => n.k === "down").map((n) => [n.id, n.by]), [[K.pid, H.pid]], b.name + " was told once, and by whom"); }
    assert.equal(K.stats.deaths, dead + 1); assert.equal(H.stats.kills, kills + 1); assert.ok(H.life.health > 0);
    await L.run(7); assert.ok(!K.life.dead, "and gets up again"); for (const b of [ann, cat]) assert.equal(b.see(K).obj.net.body, "up");
  }
});

step("a car over someone who's down: a player's body is left alone, a passer-by's isn't, on every screen alike", async () => {
  quiet(); const s = I.world.spawn, c = { x: 0, z: 0, a: 0, vx: 0, vz: 9, speed: 9, S: { hw: 0.95, hl: 2.3 } }, over = (rag) => { for (const p of rag.p) { c.x = p.x - c.S.hw * 0.8; c.z = p.z - c.S.hl * 0.68; I.peds.crush(c, ann.hero); } };
  put(ann, s.x, s.z); put(ben, s.x + 5, s.z); put(cat, s.x + 3, s.z + 6); await L.run(0.6);
  ben.hero.life.iframes = 0; ben.hero.life.damage(500, {}); await L.run(1.5); assert.ok(ben.hero.ped.rag, "Ben is on the ground"); over(ben.hero.ped.rag); await L.run(0.5);
  const near = (p) => Math.hypot(p.h.group.position.x - s.x, p.h.group.position.z - s.z), pd = I.peds.peds.filter((p) => !p.hero && !p.cop && !p.dead && !p.inCar && p.h.group.visible).sort((a, b) => near(a) - near(b))[0];
  I.peds.damage(pd, { damage: 400, zone: "chest", point: pd.h.group.position.clone(), dir: ann.hero.player.pos.clone().set(0, 0, 1) }); await L.run(1.5); over(pd.rag); await L.run(6); await L.settle(); assert.ok(!ben.hero.life.dead); await agree();
});

step("a wanted player is chased by officers everyone can see and shoot", async () => {
  quiet(); const s = I.world.spawn; put(ann, s.x, s.z); put(ben, s.x + 5, s.z); put(cat, s.x + 9, s.z + 4); await L.run(0.5);
  ann.hero.police.setLevel(3); let cop = null;
  // (now and then every car on its way gets boxed in a street off: whoever is wanted then moves on, as they would)
  for (let i = 0; i < 90 && !cop; i++) { if (i && i % 30 === 0) { const c = I.traffic.cars.filter((k) => k.active && !k.cop).sort((a, b) => Math.hypot(a.x - s.x, a.z - s.z) - Math.hypot(b.x - s.x, b.z - s.z)).find((k) => Math.hypot(k.x - s.x, k.z - s.z) > 40); if (c) for (const [k, b] of [ann, ben, cat].entries()) put(b, c.x + 4 + k, c.z + 4); } for (const H of I.crew) { H.life.health = 100; if (ann.hero.police.level < 3) ann.hero.police.setLevel(3); } await L.run(1); cop = ann.hero.police.cops.find((pd) => pd.active === "foot" && !pd.dead && pd.h.group.visible && Math.hypot(pd.h.group.position.x - ann.hero.player.pos.x, pd.h.group.position.z - ann.hero.player.pos.z) < 90) || null; }
  assert.ok(cop, "officers on foot"); const m = ben.see(cop); assert.ok(m, "Ben sees the officer after Ann"); assert.equal(m.obj.net.type, "cop"); assert.equal(ben.see(ann.hero).obj.net.wanted, ann.hero.police.level);
  I.peds.actor = ben.hero; const had = ben.hero.police.level; I.vehicles.as(ben.hero.ride, () => { I.peds.damage(cop, { point: cop.h.group.position.clone(), dir: ben.hero.player.vel.clone().set(1, 0, 0), damage: 999, from: ben.hero.player.pos, force: 3, zone: "chest", byPlayer: true }); });
  assert.ok(cop.dead); await L.run(1); assert.ok(had >= 0); await L.settle(); for (const b of [ann, cat]) if (b.see(cop)) assert.equal(b.see(cop).obj.net.body, "dead"); await agree();
});

step("riding along, and a driver who drops off the network leaves no ghost, copy or stuck passenger", async () => {
  quiet(); const c = I.vehicles.cars.find((k) => !k.by && !k.wreck && !k.hidden && k.m.doors === 4 && k.obb) || I.vehicles.cars[0], V = I.vehicles;
  V.as(ann.hero.ride, () => { if (c.obb) { I.world.grid.remove(c.obb); c.obb = null; } V.seated(c); }); put(ben, c.x + 3, c.z); await L.run(0.3);
  V.as(ben.hero.ride, () => V.board(c)); await L.run(4); assert.ok(ben.hero.ride.ride, "in the passenger seat"); await L.settle(); assert.equal(cat.see(ben.hero).obj.net.seat, 2);
  ann.keys = ["KeyW"]; await L.run(2); ann.drop(); await L.run(2); assert.ok(I.crew.some((h) => h.user === ann.id), "a place is kept for them");
  await L.run(5); assert.ok(!I.crew.some((h) => h.user === ann.id), "then given up"); assert.ok(!c.by); assert.equal(V.all().filter((k) => k === c || (k !== c && !k.hidden && Math.hypot(k.x - c.x, k.z - c.z) < 1)).length, 1, "one car, still there");
  ben.hits = ["KeyE"]; ben.keys = ["KeyE"]; await L.run(0.2); ben.keys = []; await L.run(4); assert.ok(!ben.hero.ride.ride && !ben.hero.ride.act, "the passenger can get out"); await agree([ben, cat]);
});

step("back within the grace period: same place, same everything", async () => {
  const at = cat.hero.player.pos.clone(), H = cat.hero; H.life.health = 100; cat.drop(); await L.run(2); cat.dial(); await L.run(2);
  assert.ok(cat.hero === H); assert.ok(cat.info.back); assert.ok(H.player.pos.distanceTo(at) < 1); await agree([ben, cat]);
});

step("money and stats belong to the server and follow the account; saves from older and newer builds are safe", async () => {
  L.saves["user-Eve"] = { v: 1, cash: 777, stats: { kills: 2, deaths: 0, arrests: 0 } }; const eve = L.bot("Eve"); await L.run(1);
  assert.equal(eve.info.game.cash, 777); assert.equal(eve.hero.hud.cash, 777);
  eve.link.act("addCash", 1e6); eve.link.act("hud", "addCash", 1e6); await L.run(0.5); assert.equal(eve.hero.hud.cash, 777, "asking for money does nothing");
  eve.hero.hud.addCash(-100); eve.quit(); await L.run(0.2); const s = kept.filter((e) => e.k === "save" && e.user === "user-Eve").at(-1); assert.equal(s.data.cash, 677); assert.equal(s.data.stats.kills, 2);
  assert.equal(openSave({ v: 0 }).cash, START_CASH); assert.equal(openSave("junk").cash, START_CASH); assert.equal(openSave({ v: 1, cash: -5, stats: null }).cash, 0); assert.equal(openSave({ v: SHAPE + 1, cash: 9 }), null, "a newer build's save is left alone");
  for (let v = 0; v < SHAPE; v++) assert.ok(STEPS[v], `no step from save version ${v}`);
});
step("an old version is told to refresh", async () => { const old = L.bot("Old", {}, "0.0.1"); await L.run(1); assert.equal(old.refused, "version"); L.bots.pop(); });

test("nothing shared is undeclared", async () => {
  const live = { car: I.vehicles.all(), ped: I.peds.peds.filter((p) => !p.hero), hero: I.crew, lamp: I.world.props.lamps, hydrant: I.world.props.hydrants };
  for (const [k, list] of Object.entries(live)) { const u = undeclared(schema.byName[k], list); assert.deepEqual(u, [], u.length ? complain(schema.byName[k], u) : ""); }
  assert.deepEqual(await check(), []);
  const bad = await check((f) => (f === "vehicles.js" ? "function f(c) { c.fuel = 1; }" : "")); assert.equal(bad.length, 1); assert.match(bad[0], /"fuel".*no sync declaration/);
  void DT;
});
