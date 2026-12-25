/* The Vela Keys Online, phase 1: one public server on Cloak Brain, up to 8 players, players only.
   Started from the title's "Vela Keys Online" (js/intro.js) once the city has loaded; it sits on top of the running
   game through its API (window.__offshore) and touches nothing inside it.

   - Connects through Ludo Live (Ludo's SDK at /src/live.js, same origin as the installed game). Needs a Ludo account:
     outside Ludo, or signed out, it says so and the game carries on alone.
   - The server owns the room (brain/live.js SERVERS): this side just quick-joins the public server for "vela-keys".
   - Sends your state about 20 times a second: where you are, which way you face, how fast, and the car you're in.
     A jump (a door into a room, fast travel, a hospital) goes out as one state flagged as a warp, which the server allows
     once every 10 seconds; if it refuses a move ({t:"correct"}) the next state is flagged again, until one is taken.
   - Draws everyone else: their Character Creator person (sent once as an event when they meet you), walking, running
     or in their car (model, paint, lean, wheels), smoothed between snapshots, with a name over their head.
     Nobody is solid yet, and traffic, people and police stay your own (phase 2 shares the world). */
import * as THREE from "three";
import { loadHumanData, Human, EXAMPLE_BLONDE_MALE } from "./human.js?v=dev";
import { MODEL, STYLE, buildModel, wheelGeometry, bodyMaterial, glassMaterial, wheelMaterial } from "./carmodels.js?v=dev";

const GAME_ID = "vela-keys";
const FAR = 250;            // others further than this aren't drawn
const WARP_SPEED = 100;     // m/s: faster than this between two states is a jump, not a drive
const WALK = 2.0, RUN = 5.0;

export const available = () => !!(window.LT_LUDO && window.LT_LUDO.hosted);
export function onlineCharacter() {
  try { const s = localStorage.getItem("lowtide_online_character"); return s ? JSON.parse(s) : null; } catch (e) { return null; }
}

/* ---- a small note on screen (title menu or in game) ---- */
let noteEl = null, noteT = 0;
export function note(text, ms = 4200) {
  if (!noteEl) {
    noteEl = document.createElement("div");
    noteEl.style.cssText = "position:fixed;left:50%;bottom:9vh;transform:translateX(-50%);z-index:9000;max-width:min(560px,86vw);padding:12px 18px;border-radius:10px;" +
      "background:rgba(8,10,14,.86);color:#f3efe6;font:500 15px/1.35 Chivo,system-ui,sans-serif;text-align:center;pointer-events:none;opacity:0;transition:opacity .3s";
    document.body.appendChild(noteEl);
  }
  noteEl.textContent = text; noteEl.style.opacity = "1";
  clearTimeout(noteT); noteT = setTimeout(() => { noteEl.style.opacity = "0"; }, ms);
}

const r2 = (n) => Math.round(n * 100) / 100, r3 = (n) => Math.round(n * 1000) / 1000;
const angLerp = (a, b, k) => { let d = (b - a) % (Math.PI * 2); if (d > Math.PI) d -= Math.PI * 2; if (d < -Math.PI) d += Math.PI * 2; return a + d * k; };
const okChar = (p) => p && typeof p === "object" && !Array.isArray(p) && JSON.stringify(p).length < 8000;

let started = false;
export async function start(api) {
  if (started || !api || !api.__gfx) return;
  started = true;
  let live;
  try { ({ live } = await import(new URL("/src/live.js", location.origin).href)); }
  catch (e) { started = false; note("Vela Keys Online plays in Ludo. Open the game from Ludo to join a server."); return; }

  const { scene, camera, guests } = api.__gfx, player = api.player, vehicles = api.vehicles, hud = api.hud;
  const tip = (t, ms) => { if (hud && hud.tip) hud.tip(t, ms); else note(t, ms); };
  const D = await loadHumanData();
  const others = new Map();   // id → remote player
  const myChar = () => (player.human && player.human.p) || onlineCharacter() || EXAMPLE_BLONDE_MALE;

  /* ---- the badge: server, players, round trip ---- */
  const badge = document.createElement("div");
  badge.style.cssText = "position:fixed;right:14px;top:12px;z-index:60;padding:6px 10px;border-radius:8px;background:rgba(8,10,14,.62);color:#f3efe6;" +
    "font:600 12px/1 Chivo,system-ui,sans-serif;letter-spacing:.04em;pointer-events:none";
  document.body.appendChild(badge);
  const paintBadge = () => {
    const r = live.room, c = live.connection;
    badge.textContent = r ? `ONLINE · ${r.name} · ${r.players.length}/${r.max}${live.ping ? " · " + live.ping + " ms" : ""}`
      : c === "connecting" ? "ONLINE · connecting…" : "ONLINE · offline";
    badge.style.color = r ? "#f3efe6" : "#c9b89a";
  };
  setInterval(paintBadge, 1000);

  /* ---- people ---- */
  function tag(name) {
    const c = document.createElement("canvas"); c.width = 256; c.height = 64;
    const g = c.getContext("2d");
    g.font = "600 30px Chivo, system-ui, sans-serif"; g.textAlign = "center"; g.textBaseline = "middle";
    g.lineWidth = 6; g.strokeStyle = "rgba(0,0,0,.75)"; g.strokeText(name, 128, 32); g.fillStyle = "#fff"; g.fillText(name, 128, 32);
    const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace;
    const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: t, transparent: true, depthWrite: false }));
    s.scale.set(1.6, 0.4, 1); s.renderOrder = 5;
    return s;
  }
  function makeBody(o, params) {
    if (o.h) { scene.remove(o.h.group); guests?.delete(o.h.group); o.h.dispose(); }
    let h;
    try { h = new Human(D, params, { lod: params.sex < 0.5 ? "female1605" : "male1591" }); }
    catch (e) { h = new Human(D, EXAMPLE_BLONDE_MALE, { lod: "male1591" }); }
    h.group.traverse((m) => { if (m.isMesh) { m.frustumCulled = false; m.castShadow = false; } });
    const mixer = new THREE.AnimationMixer(h.group), act = {};
    for (const c of h.clips) { act[c.name] = mixer.clipAction(c); act[c.name].play(); act[c.name].setEffectiveWeight(0); }
    if (act.idle) act.idle.setEffectiveWeight(1);
    o.h = h; o.mixer = mixer; o.act = act; o.wt = [1, 0, 0];
    scene.add(h.group); guests?.add(h.group);
  }
  function meet(p) {
    if (others.has(p.id) || (live.me && p.id === live.me.id)) return others.get(p.id);
    const o = { id: p.id, name: p.name || "Player", pos: null, yaw: 0, speed: 0, car: null, carFor: null, h: null };
    makeBody(o, EXAMPLE_BLONDE_MALE);
    o.tag = tag(o.name); scene.add(o.tag);
    o.h.group.visible = false; o.tag.visible = false;
    others.set(p.id, o);
    return o;
  }
  function forget(id) {
    const o = others.get(id); if (!o) return;
    if (o.h) { scene.remove(o.h.group); guests?.delete(o.h.group); o.h.dispose(); }
    dropCar(o);
    scene.remove(o.tag); o.tag.material.map.dispose(); o.tag.material.dispose();
    others.delete(id);
  }

  /* ---- cars: the model, its paint and wheels, on its own (not one of the city's batches) ---- */
  const wheelMat = wheelMaterial(), glassMat = glassMaterial();
  function dropCar(o) {
    if (!o.car) return;
    scene.remove(o.car.group); guests?.delete(o.car.group); o.car.mat.dispose(); o.car = null; o.carFor = null;
  }
  function carFor(o, id, paint) {
    const m = MODEL[id]; if (!m) { dropCar(o); return null; }
    if (o.car && o.carFor === id) { if (o.car.paint !== paint) { o.car.mat.userData.u.uPaint.value.set(paint); o.car.paint = paint; } return o.car; }
    dropCar(o);
    const G = buildModel(m), mat = bodyMaterial(false); mat.userData.u.uPaint.value.set(paint ?? 0xffffff);
    const group = new THREE.Group();
    group.add(new THREE.Mesh(G.body, mat));
    const gl = new THREE.Mesh(G.glass, glassMat); gl.renderOrder = 3; group.add(gl);
    for (const part of ["door", "door2"]) if (G[part]) group.add(new THREE.Mesh(G[part], mat));
    for (const part of ["doorGlass", "doorGlass2"]) if (G[part]) { const d = new THREE.Mesh(G[part], glassMat); d.renderOrder = 3; group.add(d); }
    for (const panel of G.panels) {
      group.add(new THREE.Mesh(panel.body, mat));
      if (panel.glass) {
        const window = new THREE.Mesh(panel.glass, glassMat);
        window.renderOrder = 3; group.add(window);
      }
    }
    const wg = wheelGeometry((STYLE[m.id] || {}).wheel || "alloy"), wheels = [];
    for (let i = 0; i < 4 && G.wheels && G.wheels[i]; i++) {
      const w = new THREE.Mesh(wg, wheelMat), [lx, lz] = G.wheels[i];
      w.position.set(lx, m.wheelR, lz); w.scale.setScalar(m.wheelR); if (lx<0) w.rotation.y=Math.PI; group.add(w); wheels.push(w);
    }
    group.traverse((x) => { if (x.isMesh) x.frustumCulled = false; });
    scene.add(group); guests?.add(group);
    o.car = { group, mat, wheels, paint, m }; o.carFor = id;
    return o.car;
  }

  /* ---- Ludo Live ---- */
  live.on("status", (s) => { paintBadge(); if (s === "sign_in") tip("Sign in to Ludo to play online.", 5000); });
  live.on("room", (r) => {
    for (const id of [...others.keys()]) if (!r || !r.players.some((p) => p.id === id)) forget(id);
    if (!r) { paintBadge(); return; }
    for (const p of r.players) meet(p);
    live.send({ k: "char", p: myChar() });   // everyone already here sees who you are
    paintBadge();
  });
  live.on("join", (p) => { meet(p); live.send({ k: "char", p: myChar() }, p.id); tip(`${p.name} joined the server.`, 2600); paintBadge(); });
  live.on("left", (m) => { const o = others.get(m.id); if (o) tip(`${o.name} left.`, 2400); forget(m.id); paintBadge(); });
  live.on("ev", (d, from) => {
    if (!d || d.k !== "char" || !okChar(d.p)) return;
    const o = others.get(from) || meet({ id: from, name: (live.peers.get(from) || {}).name });
    if (o) makeBody(o, d.p);
  });
  // the server refused a move (too fast to be real): keep flagging the next states as a jump until one is taken
  let warp = 0, holdUntil = 0;
  live.on("correct", () => { warp = 1; });
  live.on("error", (e) => { if (e && e.code === "room_full") tip(e.msg || "The public server is full right now.", 5000); });

  tip("Joining the public server…", 2500);
  try { await live.quick({ game: GAME_ID }); }
  catch (e) {
    tip(e.code === "sign_in" ? "Sign in to Ludo to play online." : e.message || "Couldn't join the public server. Try again soon.", 5000);
  }
  paintBadge();

  /* ---- every frame: send yours, draw theirs ---- */
  let last = performance.now(), lastSent = null, lastT = 0;
  const _e = new THREE.Euler();
  function frame(now) {
    requestAnimationFrame(frame);
    const dt = Math.min(0.1, (now - last) / 1000); last = now;
    if (!live.room) return;
    if (now >= holdUntil) send(now);   // while a warp is on its way, let it go out (the SDK sends the newest state every 50 ms)
    draw(dt);
  }
  function send(now) {
    const c = vehicles.car, inside = !!(api.interiors && api.interiors.inside);
    const pos = c ? [c.x, c.y || 0, c.z] : [player.pos.x, player.pos.y, player.pos.z];
    if (lastSent && now - lastT > 0) {
      const d = Math.hypot(pos[0] - lastSent[0], pos[1] - lastSent[1], pos[2] - lastSent[2]);
      if (d / Math.max(0.05, (now - lastT) / 1000) > WARP_SPEED) warp = 1;
    }
    const st = { p: pos.map(r2), y: r3(c ? c.a : player.yaw), s: r2(c ? Math.hypot(c.vx || 0, c.vz || 0) : player.speed || 0) };
    if (inside) st.in = 1;
    if (c && c.m) st.c = { m: c.m.id, k: c.paint ?? 0xffffff, pi: r3(c.pitch || 0), ro: r3(c.roll || 0), w: r2(c.wheelRot || 0), st: r3(c.steer || 0) };
    if (warp) { st.warp = 1; warp = 0; holdUntil = now + 80; }
    live.state(st);
    lastSent = pos; lastT = now;
  }
  function draw(dt) {
    const cam = camera.position, k = 1 - Math.exp(-dt * 12);
    for (const [id, o] of others) {
      const peer = live.peers.get(id), s = peer && peer.state;
      if (!s || !Array.isArray(s.p)) { o.h.group.visible = false; o.tag.visible = false; if (o.car) o.car.group.visible = false; continue; }
      const tx = s.p[0], ty = s.p[1], tz = s.p[2];
      if (!o.pos || s.warp || Math.hypot(tx - o.pos.x, tz - o.pos.z) > 30) { o.pos = new THREE.Vector3(tx, ty, tz); o.yaw = s.y || 0; }
      else { o.pos.x += (tx - o.pos.x) * k; o.pos.y += (ty - o.pos.y) * k; o.pos.z += (tz - o.pos.z) * k; o.yaw = angLerp(o.yaw, s.y || 0, k); }
      o.speed += ((s.s || 0) - o.speed) * k;
      const far = Math.hypot(o.pos.x - cam.x, o.pos.z - cam.z) > FAR, hide = far || s.in === 1;
      const inCar = !!(s.c && MODEL[s.c.m]);
      // their car
      if (inCar && !hide) {
        const car = carFor(o, s.c.m, s.c.k);
        car.group.visible = true;
        car.group.position.copy(o.pos);
        _e.set(s.c.pi || 0, o.yaw, s.c.ro || 0); car.group.quaternion.setFromEuler(_e);
        for (let i = 0; i < car.wheels.length; i++) car.wheels[i].rotation.set(s.c.w || 0, i < 2 ? s.c.st || 0 : 0, 0);
      } else if (o.car) o.car.group.visible = false;
      // them, on foot
      o.h.group.visible = !hide && !inCar;
      if (o.h.group.visible) {
        const v = o.speed, want = v < 0.15 ? [1, 0, 0] : v < WALK ? [1 - v / WALK, v / WALK, 0] : v < RUN ? [0, 1 - (v - WALK) / (RUN - WALK), (v - WALK) / (RUN - WALK)] : [0, 0, 1];
        const kk = 1 - Math.exp(-dt * 10);
        for (let i = 0; i < 3; i++) o.wt[i] += (want[i] - o.wt[i]) * kk;
        if (o.act.idle) o.act.idle.setEffectiveWeight(o.wt[0]);
        if (o.act.walk) { o.act.walk.setEffectiveWeight(o.wt[1]); o.act.walk.timeScale = THREE.MathUtils.clamp(v / 1.45, 0.7, 1.5); }
        if (o.act.run) { o.act.run.setEffectiveWeight(o.wt[2]); o.act.run.timeScale = THREE.MathUtils.clamp(v / 4.8, 0.8, 1.45); }
        o.mixer.update(dt);
        o.h.group.position.copy(o.pos); o.h.group.rotation.set(0, o.yaw, 0);
      }
      o.tag.visible = !hide;
      if (!hide) o.tag.position.set(o.pos.x, o.pos.y + (inCar ? (MODEL[s.c.m].cab.roof || 1.5) + 0.7 : 2.15), o.pos.z);
    }
  }
  requestAnimationFrame(frame);
}
