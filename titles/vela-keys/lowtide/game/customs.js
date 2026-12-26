/* Salt Line Customs: a drive-in. You can't walk in (interiors.js turns you away at the door); you drive at the bay, its
   door tilts up and out (garagedoor.js) over a black void, and a short cutscene takes over: the camera up over the door
   watching your car roll in, a dip to dark, then the shop's bay (a room of its own far under the street), the camera
   coming round the car and the mechanic's greeting, picked by how beaten up the car is. Any key skips it. There you
   change it part by part, each part tried on the car as you browse (A/D) and paid for with E, with the camera going
   round the car (the mouse turns it, and it swings to whatever part you're on). Esc, or "Drive out", puts back
   anything you didn't pay for and puts the car on the apron outside, facing the street.

   Owns c.mods on the player's car: { wheel, lower, firm, kit, tint, front, skirt, hood, exhaust, roof, lamps, glow, engine,
   brakes, tyres } and c.paint. carrender.js draws the looks, carphys.js tune() the engine, brakes, tyres and suspension. */
import * as THREE from "three";
import { WHEEL_STYLES, kitFits, carName, PART_KINDS, partFits } from "./carmodels.js?v=dev";
import { tune } from "./carphys.js?v=dev";
import { TiltDoor } from "./garagedoor.js?v=dev";

const COLOURS = [["Factory", null], ["Signal Red", 0xC23B2A], ["Harbor Blue", 0x2F5D8C], ["Bone", 0xE8E2D6], ["Gloss Black", 0x141416], ["Gunmetal", 0x4a4d52],
  ["Mangrove", 0x3F7A4A], ["Mustard", 0xD9A441], ["Plum", 0x6a2a4a], ["Flamingo", 0xE07A92], ["Key Lime", 0x9ccf4a], ["Tangerine", 0xE0701E], ["Pearl", 0xf4f2ee], ["Teal Glass", 0x1f8a8a],
  ["Midnight", 0x1b2340], ["Copper", 0x9a5a34], ["Sand", 0xc9b38a], ["Racing Green", 0x1f4a32]];
const SPRINGS = ["Stock", "Lowered", "Slammed"], KITS = ["None", "Lip spoiler", "Wing"], TINTS = ["Clear", "Light tint", "Limo tint"];
const LAMPS = ["Clear", "Yellow", "Smoked"], GLOWS = ["None", "Cyan", "Red", "Green", "Purple", "White"];
const FIRMS = ["Stock", "Soft", "Sport", "Race"];   // suspension firmness: carphys.js FIRM, same order
const TUNE = { engine: ["Stock", "Street", "Sport", "Race"], brakes: ["Stock", "Street", "Sport", "Race"], tyres: ["Stock", "Sport", "Semi-slick", "Race"] };
// where the camera goes for each part: angle round the car (0 = in front of it), height
const VIEW = { paint: [0.7, 1.5], wheel: [1.45, 0.9], kit: [2.6, 1.9], front: [0.35, 0.85], skirt: [1.57, 0.8], hood: [0.25, 2.3], exhaust: [2.85, 0.8],
  roof: [0.9, 2.9], tint: [1.2, 1.4], lamps: [0.3, 1.1], glow: [0.9, 0.7], lower: [1.57, 0.9], firm: [1.2, 0.85], engine: [0.5, 1.6], brakes: [1.3, 0.8], tyres: [1.5, 0.8], fix: [0.8, 1.6], out: [3.14, 1.6] };
// where the bay camera rests (and the intro ends): round from the car's nose (negative: away from the mechanic's
// side), height, distance. Rear three-quarter on the left: the mechanic stands past the car, not in front of it
const REST = [-2.0, 1.5, 5.2];
const DEEP = 3000;   // the bay is this far under the street: past the far plane, so the town overhead is never drawn
const BW = 10.5, BD = 13, BH = 4.8;   // the room: across, deep, high
// what the mechanic says when you pull in: a wreck, a few dings, or a clean car
const LINES = {
  hurt: ["Wow. How'd you manage to do this?", "Holy shit. Did you drive it off the pier?", "Wow. What'd this car ever do to you?", "Oh, man. Okay. How'd you manage to do this?", "Hoo boy. I'm gonna need a bigger wrench."],
  dinged: ["Couple of dings on her. What can I do for ya?", "Been bumping into things? What can I do for ya?", "Little rough around the edges. What are we doing?"],
  fine: ["What can I do for ya?", "Nice ride. What are we doing to it?", "Pull it on in. What can I do for ya?", "Back again? What are we thinking?", "Hey. What can I do for ya today?"]
};
const smooth = (k) => { k = Math.max(0, Math.min(1, k)); return k * k * (3 - 2 * k); };

export class Customs {
  constructor({ world, vehicles, hud, sfx, root, rig, police }) {
    this.world = world; this.vehicles = vehicles; this.hud = hud; this.sfx = sfx || {}; this.root = root || document.body; this.rig = rig; this.police = police;
    this.doors = (world.entrances || []).filter((e) => e.kind === "garage" && !/Pier 9/.test(e.name || ""));
    this.open = null; this.bay = null; this.tipT = 0; this.fade = null; this.scene = null; this.cine = null; this.mech = null; this.npcs = null; this.say = null;
    // each bay's door: hinged at the top of the opening (u 1.5 to 6.2 of the shop's front, 4.1 m up), standing off the black void
    const sc = vehicles.fleet && vehicles.fleet.scene;
    if (sc) for (const e of this.doors) {
      const f = e.frame; if (!f) continue;
      const F = this.frame(e), back = 1.4 - 0.12;
      e.tilt = new TiltDoor(sc, { at: [F.x + F.nx * back, (f.oy || 0) + 4.1, F.z + F.nz * back], out: [-F.nx, -F.nz], w: 4.62, h: 4.04, sfx: this.sfx });
    }
  }
  get inBay() { return !!this.bay; }
  // the door's own frame: where it is and which way is in
  frame(e) { const f = e.frame || {}, nx = f.nx ?? Math.sin(e.yaw), nz = f.nz ?? Math.cos(e.yaw); return { x: e.x, z: e.z, nx, nz, tx: nz, tz: -nx }; }
  // driving in: the car's nose reaching the open bay, pointed in, moving in
  arriving(c) {
    for (const e of this.doors) {
      const F = this.frame(e), rx = c.x - F.x, rz = c.z - F.z;
      if (rx * rx + rz * rz > 14 * 14) continue;
      const along = rx * F.nx + rz * F.nz, lat = rx * F.tx + rz * F.tz, fx = Math.sin(c.a), fz = Math.cos(c.a), fn = fx * F.nx + fz * F.nz;
      const vin = (c.vx || 0) * F.nx + (c.vz || 0) * F.nz, hl = c.S ? c.S.hl : 2.3;
      if (Math.abs(lat) < 2.6 && fn > 0.55 && along + hl * fn > -3.2 && along < 2.5 && vin > 0.3) return { e, near: false };   // lined up, the nose a few metres off the door, rolling in: the cutscene takes it from here
      if (Math.abs(lat) < 6 && along > -12 && along < 2.5) return { e, near: true };
    }
    return null;
  }
  update(dt, input) {
    const V = this.vehicles, c = V.driving ? V.car : null;
    this.doorsTick(dt, c);
    if (this.fade) { this.stepFade(dt); return true; }
    if (this.cine) { this.stepCine(dt, input); return true; }
    if (this.open) { this.keys(input, dt); if (this.mech) this.mech.pd.mixer.update(dt); return true; }
    this.tipT -= dt;
    if (!c || c.wreck || !c.m) return false;
    const a = this.arriving(c); if (!a) return false;
    if (c.m.livery) { if (this.tipT <= 0) { this.hud.tip("Salt Line doesn't touch police cars or cabs.", 2200); this.tipT = 6; } return false; }
    if (this.police && this.police.wanted) { if (this.tipT <= 0) { this.hud.tip("Salt Line Customs won't open up with the cops on you.", 2200); this.tipT = 6; } return false; }
    if (a.near) { if (this.tipT <= 0) { this.hud.tip("Salt Line Customs. Drive into the open bay.", 2200); this.tipT = 8; } return false; }
    if (c.flip || c.tip || c.airT > 0) return false;
    this.rollIn(c, a.e);
    return true;
  }
  /* ---- the doors: up for a car you can bring in (or one that's in), down otherwise ---- */
  doorsTick(dt, c) {
    const turned = c && c.m && (c.m.livery || (this.police && this.police.wanted));
    for (const e of this.doors) {
      const D = e.tilt; if (!D) continue;
      let up = (this.bay && this.bay.e === e) || (this.cine && this.cine.e === e);
      if (!up && c && !turned) {
        const F = this.frame(e), rx = c.x - F.x, rz = c.z - F.z;
        up = rx * rx + rz * rz < 24 * 24 && rx * F.nx + rz * F.nz < 3;
      }
      if (up) D.open(); else D.shut();
      D.update(dt);
    }
  }
  /* ---- the cutscene: rolling in under the door, then the bay and the mechanic ---- */
  rollIn(c, e) {
    const F = this.frame(e), rx = c.x - F.x, rz = c.z - F.z, sp = Math.hypot(c.vx || 0, c.vz || 0), h = this.world.heightAt;
    this.cine = { ph: "in", e, c, F, t: 0, along: rx * F.nx + rz * F.nz, lat: rx * F.tx + rz * F.tz, s: Math.max(1.6, Math.min(6, sp)), y0: h ? h(F.x, F.z) : 0, hl: c.S ? c.S.hl : 2.3 };
    c.om = 0; this.bars(true);
  }
  stepCine(dt, input) {
    const K = this.cine; K.t += dt;
    const skip = !!input && (input.hit("KeyE") || input.hit("Enter") || input.hit("Space") || input.hit("Escape") || input.hit("Mouse0"));
    if (K.ph === "in") {
      const c = K.c, F = K.F, h = this.world.heightAt;
      if (this.vehicles.car !== c || c.wreck) { this.cine = null; this.bars(false); return; }
      // ease straight onto the door's line, slowing to a crawl as the nose reaches the dark
      let d = Math.atan2(F.nx, F.nz) - c.a; d = Math.atan2(Math.sin(d), Math.cos(d));
      c.a += d * Math.min(1, dt * 3.2);
      K.lat *= Math.exp(-dt * 2.6);
      K.s += (1.3 - K.s) * Math.min(1, dt * 2.2);   // off the gas, easing to a slow roll
      K.along += K.s * dt;
      // the engine settles to idle: your foot's off it
      c.rpm = (c.rpm || 900) + (900 - (c.rpm || 900)) * Math.min(1, dt * 3); c.burnT = 0; c.spinR = 0;
      const E = this.vehicles.engine; if (E) E.set(Math.max(0, (c.rpm - 850) / 5650) * 0.9, 0);
      const x = F.x + F.nx * K.along + F.tx * K.lat, z = F.z + F.nz * K.along + F.tz * K.lat, y = h ? h(x, z) : 0, k = Math.exp(-dt * 4);
      Object.assign(c, { x, z, y, gy: y, vx: Math.sin(c.a) * K.s, vz: Math.cos(c.a) * K.s, om: 0, speed: K.s, airT: 0, pitch: (c.pitch || 0) * k, roll: (c.roll || 0) * k, heave: (c.heave || 0) * k });
      c.wy = [y, y, y, y]; c.wheelRot = (c.wheelRot || 0) + K.s / (c.S ? c.S.R : 0.34) * dt;
      c.steer = (c.steer || 0) + (Math.max(-0.5, Math.min(0.5, d * 2)) - (c.steer || 0)) * Math.min(1, dt * 6);
      // cut as the nose meets the door: the dark inside never shows
      if (skip || K.along + K.hl >= 1.25 || K.t > 6) { K.ph = "out"; this.go(() => { this.cine = null; this.enter(c, K.e); }); }
      return;
    }
    if (K.ph === "intro") {
      if (this.mech) this.mech.pd.mixer.update(dt);
      if (!K.said && (K.t > 0.8 || skip)) { K.said = true; const pd = this.mech && this.mech.pd; if (this.say) this.say(K.line, pd); else this.hud.subtitle(K.line); }
      if ((skip && K.t > 0.25) || K.t > 3.8) { this.cine = null; this.bars(false); this.show(K.c); }
    }
  }
  // cinema bars while it plays, with the way out of it
  bars(on) {
    if (!this.barEl) {
      if (!on) return;
      const el = document.createElement("div");
      el.style.cssText = "position:absolute;inset:0;pointer-events:none;z-index:28;opacity:0;transition:opacity .25s linear";
      el.innerHTML = '<div style="position:absolute;left:0;right:0;top:0;height:11%;background:#000"></div><div style="position:absolute;left:0;right:0;bottom:0;height:11%;background:#000"></div>' +
        '<div style="position:absolute;right:3%;bottom:3.5%;font:600 12px/1 Archivo,Arial,sans-serif;color:#e8e6e0;opacity:.7"><kbd>E</kbd> Skip</div>';
      this.root.appendChild(el); this.barEl = el;
    }
    this.barEl.style.opacity = on ? "1" : "0";
    if (this.hud.root) this.hud.root.classList.toggle("cine", !!on);
  }
  // the mechanic: one of the people who stand behind counters (main.js npcs), on loan while you're in the bay
  mechanic(B) {
    const pd = this.npcs && this.npcs.find((q) => !q.inUse && !q.dead); if (!pd) return;
    const F = B.F, u = 1.4, v = BD / 2 + 3.3, x = F.x + F.tx * u + F.nx * v, z = F.z + F.tz * u + F.nz * v, g = pd.h.group;
    const cu = Math.sin(REST[0]) * REST[2], cv = BD / 2 + Math.cos(REST[0]) * REST[2], cx = F.x + F.tx * cu + F.nx * cv, cz = F.z + F.tz * cu + F.nz * cv;   // facing the resting camera
    pd.inUse = true; g.position.set(x, B.y0, z); g.rotation.set(0, Math.atan2(cx - x, cz - z), 0); g.visible = true;
    for (const k in pd.act) pd.act[k].setEffectiveWeight(k === "idle" ? 1 : 0);
    pd.mixer.update(0);
    this.mech = { pd };
  }
  dropMechanic() { const M = this.mech; if (!M) return; M.pd.inUse = false; M.pd.h.group.visible = false; this.mech = null; }
  /* ---- the dip to dark between the street and the bay ---- */
  go(fn) {
    if (!this.fadeEl) { const el = document.createElement("div"); el.style.cssText = "position:absolute;inset:0;background:#000;opacity:0;pointer-events:none;z-index:29;transition:opacity .28s linear"; this.root.appendChild(el); this.fadeEl = el; }
    this.fadeEl.style.opacity = "1"; this.fade = { t: 0, fn, done: false };
    if (this.sfx.door) this.sfx.door("garage");
  }
  stepFade(dt) {
    const F = this.fade; F.t += dt;
    if (!F.done && F.t >= 0.3) { F.done = true; try { F.fn(); } finally { this.fadeEl.style.opacity = "0"; } }
    if (F.t >= 0.62) this.fade = null;
  }
  /* ---- the bay ---- */
  room() {
    if (this.scene) return this.scene;
    // one merged mesh: floor, walls, ceiling, the shut roller door, benches and racks (lit by the room's light),
    // one of light strips, and the sign, all in the bay's own frame (+z into the room, the door at z = 0)
    const solid = [], glow = [], C = (h) => new THREE.Color(h);
    const add = (L, geo, col) => { const g = geo.index ? geo.toNonIndexed() : geo; const c = C(col), n = g.attributes.position.count, a = new Float32Array(n * 3); for (let i = 0; i < n; i++) c.toArray(a, i * 3); g.setAttribute("color", new THREE.BufferAttribute(a, 3)); g.deleteAttribute("uv"); L.push(g); if (g !== geo) geo.dispose(); };
    const box = (L, x0, x1, y0, y1, z0, z1, col) => add(L, new THREE.BoxGeometry(x1 - x0, y1 - y0, z1 - z0).translate((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2), col);
    const hw = BW / 2;
    box(solid, -hw - 0.3, hw + 0.3, -0.3, 0, -0.3, BD + 0.3, "#5c5a56");   // floor
    box(solid, -hw - 0.3, hw + 0.3, BH, BH + 0.3, -0.3, BD + 0.3, "#3c3e42");   // ceiling
    box(solid, -hw - 0.3, -hw, 0, BH, -0.3, BD + 0.3, "#8e9088"); box(solid, hw, hw + 0.3, 0, BH, -0.3, BD + 0.3, "#8e9088");   // side walls
    box(solid, -hw, hw, 0, BH, BD, BD + 0.3, "#8a8c84"); box(solid, -hw, hw, 0, BH, -0.3, 0, "#6a6c66");   // back wall, front wall
    box(solid, -hw + 0.01, -hw + 0.02, 0, 1.2, 0, BD, "#4a4c4e"); box(solid, hw - 0.02, hw - 0.01, 0, 1.2, 0, BD, "#4a4c4e");   // a dark band low on the walls
    box(solid, -2.4, 2.4, 0, 3.9, 0.01, 0.05, "#a4aaa0");   // the roller door, shut behind you
    for (let y = 0.3; y < 3.9; y += 0.3) box(solid, -2.4, 2.4, y, y + 0.03, 0.05, 0.07, "#7e847c");
    for (const x of [-2.1, 2.1]) box(solid, x - 0.06, x + 0.06, 0.008, 0.012, 1.2, BD - 1.2, "#e0b838");   // yellow bay lines on the floor
    box(solid, -1.4, 1.4, 0.008, 0.013, BD / 2 - 3.2, BD / 2 - 3.05, "#e0b838");
    box(solid, -hw + 0.02, -hw + 0.6, 0, 0.95, 2.5, 6.5, "#a62e22"); box(solid, -hw + 0.02, -hw + 0.62, 0.95, 1.0, 2.5, 6.5, "#2a2c30");   // tool chests, left
    box(solid, -hw + 0.04, -hw + 0.07, 1.25, 2.4, 2.5, 6.5, "#b89a6a");   // pegboard
    for (let z = 2.7; z < 6.4; z += 0.42) box(solid, -hw + 0.07, -hw + 0.1, 1.5, 2.05, z, z + 0.06, (z * 10 | 0) % 2 ? "#c03a2e" : "#2a2c30");
    for (let k = 0; k < 3; k++) for (let j = 0; j < 4; j++) add(solid, new THREE.TorusGeometry(0.2, 0.105, 6, 12).rotateX(Math.PI / 2).translate(hw - 0.6, 0.11 + j * 0.212, 2.9 + k * 0.75), "#222327");   // stacked tyres, right
    box(solid, hw - 1.4, hw - 0.05, 0, 0.9, BD - 1.6, BD - 0.05, "#787c82"); box(solid, hw - 1.4, hw - 0.05, 0.9, 0.95, BD - 1.6, BD - 0.05, "#343840");   // bench at the back
    for (const [x, col] of [[-hw + 0.7, "#2f5d8c"], [-hw + 1.5, "#c4a038"]]) {   // drums, with their rolling hoops
      add(solid, new THREE.CylinderGeometry(0.3, 0.3, 0.9, 12).translate(x, 0.45, BD - 0.9), col);
      for (const y of [0.28, 0.62, 0.89]) add(solid, new THREE.CylinderGeometry(0.315, 0.315, 0.03, 12, 1, true).translate(x, y, BD - 0.9), "#5a5e66");
    }
    for (const z of [3, 6.5, 10]) { box(glow, -1.6, 1.6, BH - 0.12, BH - 0.06, z - 0.1, z + 0.1, "#fff4de"); box(solid, -1.7, 1.7, BH - 0.06, BH - 0.01, z - 0.16, z + 0.16, "#2a2c30"); }
    // the shop's sign on the back wall, lit like the strips
    const cv = document.createElement("canvas"); cv.width = 512; cv.height = 88; const g2 = cv.getContext("2d");
    g2.fillStyle = "#15171b"; g2.fillRect(0, 0, 512, 88); g2.strokeStyle = "#e0b040"; g2.lineWidth = 6; g2.strokeRect(5, 5, 502, 78);
    g2.fillStyle = "#f2c44c"; g2.textAlign = "center"; g2.textBaseline = "middle"; g2.font = "bold 46px Arial Narrow, Arial, sans-serif"; g2.fillText("SALT LINE CUSTOMS", 256, 47, 470);
    const map = new THREE.CanvasTexture(cv); map.colorSpace = THREE.SRGBColorSpace;
    const sign = new THREE.Mesh(new THREE.PlaneGeometry(3.6, 0.62).rotateY(Math.PI).translate(0, 3.6, BD - 0.02), new THREE.MeshBasicMaterial({ map, toneMapped: false }));
    const merge = (L) => { let n = 0; for (const g of L) n += g.attributes.position.count; const P = new Float32Array(n * 3), N = new Float32Array(n * 3), Cc = new Float32Array(n * 3); let o = 0; for (const g of L) { P.set(g.attributes.position.array, o * 3); N.set(g.attributes.normal.array, o * 3); Cc.set(g.attributes.color.array, o * 3); o += g.attributes.position.count; g.dispose(); } const out = new THREE.BufferGeometry(); out.setAttribute("position", new THREE.BufferAttribute(P, 3)); out.setAttribute("normal", new THREE.BufferAttribute(N, 3)); out.setAttribute("color", new THREE.BufferAttribute(Cc, 3)); return out; };
    const grp = new THREE.Group();
    grp.add(new THREE.Mesh(merge(solid), new THREE.MeshLambertMaterial({ vertexColors: true })), new THREE.Mesh(merge(glow), new THREE.MeshBasicMaterial({ vertexColors: true, toneMapped: false })), sign);
    for (const o of grp.children) o.frustumCulled = false;
    grp.visible = false; this.vehicles.fleet.scene.add(grp);
    return (this.scene = grp);
  }
  enter(c, e) {
    const F = this.frame(e), y0 = (this.world.heightAt ? this.world.heightAt(e.x, e.z) : 0) - DEEP, a = Math.atan2(F.nx, F.nz);
    const R = this.room(); R.position.set(F.x, y0, F.z); R.rotation.set(0, a, 0); R.visible = true; R.updateMatrixWorld(true);
    // the car in the middle of the bay, nose in
    const cx = F.x + F.nx * BD / 2, cz = F.z + F.nz * BD / 2;
    Object.assign(c, { x: cx, z: cz, y: y0, gy: y0, a, vx: 0, vz: 0, om: 0, speed: 0, steer: 0, pitch: 0, roll: 0, gp: 0, gr: 0, heave: 0, lift: 0, airT: 0, bend: 0, brake: false, ind: 0 });
    c.wy = [y0, y0, y0, y0];
    if (c.factory === undefined) c.factory = c.paint;
    this.bay = { c, e, F, y0, light: { dim: 1, col: new THREE.Color(0xfff2e0), kind: "garage" }, ang: a + REST[0], h: REST[1], want: null, idle: 0, d: REST[2] };
    this.vehicles.customsOpen = true;
    // the mechanic's line: a wreck gets a look, a clean car gets the usual
    const dmg = 100 - (c.health ?? 100), pool = dmg > 45 || c.flats || c.stalled ? LINES.hurt : dmg > 12 ? LINES.dinged : LINES.fine;
    let i = (Math.random() * pool.length) | 0; if (pool[i] === this.lastLine) i = (i + 1) % pool.length; this.lastLine = pool[i];
    this.mechanic(this.bay);
    this.cine = { ph: "intro", e, c, t: 0, line: pool[i], said: false };
    this.bars(true);
  }
  leave() {
    const B = this.bay; if (!B) return;
    const { c, e, F } = B;
    if (this.scene) this.scene.visible = false;
    // out on the apron, facing the street, a car's length clear of the door
    const x = F.x - F.nx * 3.2, z = F.z - F.nz * 3.2, y = this.world.heightAt ? this.world.heightAt(x, z) : 0;
    Object.assign(c, { x, z, y, gy: y, a: Math.atan2(-F.nx, -F.nz), vx: 0, vz: 0, om: 0, speed: 0, steer: 0, airT: 0 });
    c.wy = [y, y, y, y];
    const P = this.vehicles.player; if (P) { P.pos.set(x, y, z); P.yaw = c.a; }
    if (this.rig) { this.rig.yaw = c.a + Math.PI; this.rig.cur = null; }
    this.dropMechanic();
    this.bay = null; this.vehicles.customsOpen = false; this.tipT = 10;
    void e;
  }
  // after the rig: the camera goes round the car in the bay
  cam(camera, dt) {
    const K = this.cine;
    if (K && camera && (K.ph === "in" || K.ph === "out")) {
      // a fixed shot from the side: standing against the shop's own front a few metres along from the door, looking
      // back along the wall at the car rolling up to it. The opening is seen edge-on, so the dark inside never shows.
      // The camera only turns a little to keep the car framed
      const F = K.F, c = K.c, cu = -7.2, ca = 0.3;   // -t is along the shop's front, away from its corner (types.js chopshop: door at u 3.85 of 18)
      camera.position.set(F.x + F.nx * ca + F.tx * cu, K.y0 + 1.25, F.z + F.nz * ca + F.tz * cu);
      const w = 0.55, tx = F.x - F.nx * 0.8, tz = F.z - F.nz * 0.8;
      camera.lookAt(tx + (c.x - tx) * w, K.y0 + 0.9, tz + (c.z - tz) * w); camera.updateMatrixWorld();
      if (this.vehicles.seats && this.vehicles.you) this.vehicles.seats.drive(this.vehicles.you, c, { steer: c.steer || 0, dt });
      return;
    }
    const B = this.bay; if (!B || !camera) return;
    const c = B.c;
    if (K && K.ph === "intro") {
      // low behind the car by the door, craning up and round to the resting shot (REST), looking at the car the whole
      // way; the menu's camera starts from exactly there, so nothing jumps
      const k = smooth(K.t / 3.8);
      B.ang = c.a + REST[0] + (-2.45 - REST[0]) * (1 - k); B.h = 0.7 + (REST[1] - 0.7) * k; B.d = 5.6 + (REST[2] - 5.6) * k; B.want = null;
      this.orbit(camera, B, c);
      if (this.vehicles.seats && this.vehicles.you) this.vehicles.seats.drive(this.vehicles.you, c, { steer: 0, dt });
      return;
    }
    if (B.want) { let d = B.want[0] - B.ang; d = Math.atan2(Math.sin(d), Math.cos(d)); B.ang += d * Math.min(1, dt * 3.2); B.h += (B.want[1] - B.h) * Math.min(1, dt * 3.2); if (Math.abs(d) < 0.01 && Math.abs(B.want[1] - B.h) < 0.01) B.want = null; }
    this.orbit(camera, B, c);
    if (this.vehicles.seats && this.vehicles.you) this.vehicles.seats.drive(this.vehicles.you, c, { steer: 0, dt });
  }
  // the bay camera: round the car at B.ang / B.h / B.d, kept inside the room
  orbit(camera, B, c) {
    const x = c.x + Math.sin(B.ang) * B.d, z = c.z + Math.cos(B.ang) * B.d;
    // keep it in the room (its own frame: across t, in n)
    const F = B.F, rx = x - F.x, rz = z - F.z; let u = rx * F.tx + rz * F.tz, v = rx * F.nx + rz * F.nz;
    u = Math.max(-BW / 2 + 0.4, Math.min(BW / 2 - 0.4, u)); v = Math.max(0.5, Math.min(BD - 0.4, v));
    camera.position.set(F.x + u * F.tx + v * F.nx, B.y0 + B.h, F.z + u * F.tz + v * F.nz);
    camera.lookAt(c.x, B.y0 + 0.62, c.z);
    camera.updateMatrixWorld();
  }
  /* ---- the menu ---- */
  rows(c) {
    const m = c.m, d = () => c.mods || {}, dmg = 100 - (c.health ?? 100), hurt = dmg > 1 || !!c.flats || !!c.detail?.dirty, factory = c.factory ?? c.paint;
    const list = (key, label, names, price, o = {}) => ({ key, label, opts: names.map((n, i) => [n, i]), price, tier: !!o.tier, rebuild: o.rebuild !== false, cur: () => d()[key] || 0, set: (v) => this.mod(c, key, v, o.rebuild !== false, o.tune) });
    const R = [{ key: "paint", label: "Paint", opts: COLOURS.map(([n, v]) => [n, v ?? factory]), price: 300, cur: () => c.paint, set: (v) => { c.paint = v; if (c.detail) c.detail.paint = v; } },
      { key: "wheel", label: "Wheels", opts: WHEEL_STYLES.map(([id, n]) => [n, id]), price: 450, cur: () => d().wheel || "", set: (v) => this.mod(c, "wheel", v) }];
    if (kitFits(m)) R.push(list("kit", "Spoiler", KITS, 500));
    if (partFits(m, "front")) R.push(list("front", "Front", PART_KINDS.front, 400));
    if (partFits(m, "skirt")) R.push(list("skirt", "Side skirts", PART_KINDS.skirt, 350));
    if (partFits(m, "hood")) R.push(list("hood", "Hood", PART_KINDS.hood, 380));
    if (partFits(m, "exhaust")) R.push(list("exhaust", "Exhaust", PART_KINDS.exhaust, 260));
    if (partFits(m, "roof")) R.push(list("roof", "Roof", PART_KINDS.roof, 300));
    R.push(list("tint", "Windows", TINTS, 200), list("lamps", "Headlights", LAMPS, 150), list("glow", "Underglow", GLOWS, 400),
      list("lower", "Springs", SPRINGS, 350, { rebuild: false, tune: true }),
      list("firm", "Suspension", FIRMS, 420, { rebuild: false, tune: true }),
      list("engine", "Engine", TUNE.engine, 900, { tier: true, rebuild: false, tune: true }), list("brakes", "Brakes", TUNE.brakes, 450, { tier: true, rebuild: false, tune: true }),
      list("tyres", "Tyres", TUNE.tyres, 380, { tier: true, rebuild: false, tune: true }));
    const fix = { key: "fix", label: "Fix it up", opts: [[hurt ? "Body, engine, tyres" : "Nothing to fix", 1]], price: hurt ? Math.round(120 + dmg * 9) : 0, cur: () => 0, set: () => {} };
    // a damaged car gets fixed before anything goes on it: the repair comes first and every mod waits for it
    if (hurt) { for (const r of R) r.lock = true; R.unshift(fix); } else R.push(fix);
    R.push({ key: "out", label: "Drive out", opts: [["Back on the street", 1]], price: 0, cur: () => 0, set: () => {} });
    for (const r of R) { r.own = r.cur(); r.i = Math.max(0, r.opts.findIndex((o) => o[1] === r.own)); }
    return R;
  }
  cost(r) { return r.tier ? r.price * Math.max(1, r.opts[r.i][1]) : r.price; }
  mod(c, k, v, rebuild = true, tn = false) { c.mods = Object.assign({}, c.mods, { [k]: v }); if (tn) tune(c); if (rebuild) this.vehicles.fleet.refit(c); }
  show(c) {
    const el = document.createElement("div"); el.className = "shop-menu customs-menu";
    el.style.cssText = "position:absolute;right:4%;top:50%;transform:translateY(-50%);min-width:360px;background:rgba(10,12,16,.9);border-left:4px solid #e0b040;padding:16px 18px;font:600 14px/1.35 Archivo,Arial,sans-serif;color:#e8e6e0;z-index:30;pointer-events:none";
    this.root.appendChild(el);
    this.open = { c, el, rows: this.rows(c), sel: 0 };
    this.render();   // the camera stays where the intro left it until you pick a part or move the mouse
  }
  look() { const B = this.bay, O = this.open; if (!B || !O) return; const v = VIEW[O.rows[O.sel].key] || VIEW.paint; B.want = [B.c.a + v[0], v[1]]; B.idle = 0; }
  close() {
    const O = this.open; if (!O) return;
    for (const r of O.rows) if (r.cur() !== r.own) r.set(r.own);   // anything not paid for goes back
    O.el.remove(); this.open = null;
    if (this.bay) this.go(() => this.leave());
  }
  keys(input, dt) {
    const O = this.open, B = this.bay;
    if (!this.vehicles.car) { this.close(); return; }
    // the mouse turns the camera round the car
    if (B && input.take) { const [dx, dy] = input.take(); if (dx || dy) { B.ang -= dx * 0.005; B.h = Math.max(0.6, Math.min(3.2, B.h + dy * 0.004)); B.want = null; B.idle = 0; } }
    void dt;
    if (input.hit("Escape") || input.hit("Backspace")) { this.close(); return; }
    if (input.hit("KeyW") || input.hit("ArrowUp")) { O.sel = (O.sel + O.rows.length - 1) % O.rows.length; this.look(); this.render(); }
    if (input.hit("KeyS") || input.hit("ArrowDown")) { O.sel = (O.sel + 1) % O.rows.length; this.look(); this.render(); }
    const r = O.rows[O.sel], step = (input.hit("KeyD") || input.hit("ArrowRight") ? 1 : 0) - (input.hit("KeyA") || input.hit("ArrowLeft") ? 1 : 0);
    if (step && r.lock) { this.hud.subtitle("Fix it up first. I'm not putting parts on a wreck."); if (this.sfx.dry) this.sfx.dry(); }
    else if (step && r.opts.length > 1) { r.i = (r.i + step + r.opts.length) % r.opts.length; r.set(r.opts[r.i][1]); if (this.sfx.click) this.sfx.click(); this.render(); }
    if (input.hit("KeyE") || input.hit("Enter") || input.hit("Space")) this.buy(r);
  }
  buy(r) {
    const O = this.open, c = O.c;
    if (r.key === "out") { this.close(); return; }
    if (r.lock) { this.hud.subtitle("Fix it up first. I'm not putting parts on a wreck."); if (this.sfx.dry) this.sfx.dry(); return; }
    if (r.key === "fix") {
      if (!r.price) { this.hud.subtitle("She's running fine. Nothing to fix."); return; }
      if (this.hud.cash < r.price) { this.hud.subtitle("Not enough cash."); if (this.sfx.dry) this.sfx.dry(); return; }
      this.hud.addCash(-r.price);
      c.health = 100; c.dmg = null; c.lastImpact = null; c.structure = null; c.miss = 0; c.stalled = false; c.pwr = 1; c.flats = false; c.bent = null; c.camber = null;
      this.vehicles.fleet.refit(c);
      this.hud.subtitle("Good as new. Mostly.");
      O.rows = this.rows(c); O.sel = 0; this.render(); return;   // fixed: the mods open up
    }
    const v = r.opts[r.i][1], price = this.cost(r);
    if (v === r.own) { this.hud.subtitle("That's what it's got already."); return; }
    if (this.hud.cash < price) { this.hud.subtitle("Not enough cash."); if (this.sfx.dry) this.sfx.dry(); return; }
    this.hud.addCash(-price); r.own = v;
    if (this.sfx.click) this.sfx.click();
    this.hud.subtitle(`${r.label}: ${r.opts[r.i][0]}. Paid $${price}.`);
    this.render();
  }
  render() {
    const O = this.open; if (!O) return;
    const cash = this.hud.cash, c = O.c, n = O.rows.length, SHOW = 11, from = Math.max(0, Math.min(n - SHOW, O.sel - 5));
    O.el.innerHTML = `<div style="display:flex;justify-content:space-between;align-items:baseline;margin-bottom:4px">
      <b style="font:800 13px/1 Chivo,Arial;letter-spacing:.14em;color:#e0b040">SALT LINE CUSTOMS</b>
      <span style="font:700 13px/1 monospace;color:#7ce08a">$${cash.toLocaleString("en-US")}</span></div>
      <div style="font:600 12px/1.4 Archivo,Arial;opacity:.7;margin-bottom:10px">${carName(c.m)}</div>` +
      (from > 0 ? `<div style="text-align:center;opacity:.5;font-size:11px">&#9650;</div>` : "") +
      O.rows.slice(from, from + SHOW).map((r, k) => {
        const i = from + k, on = i === O.sel, name = r.opts[r.i][0], owned = r.opts[r.i][1] === r.own && r.key !== "fix" && r.key !== "out", arrows = on && r.opts.length > 1, price = this.cost(r);
        const sw = r.key === "paint" ? `<i style="display:inline-block;width:10px;height:10px;margin-right:6px;background:#${(r.opts[r.i][1] >>> 0).toString(16).padStart(6, "0")}"></i>` : "";
        if (r.lock) return `<div style="display:flex;justify-content:space-between;gap:16px;padding:6px 10px;margin:2px 0;opacity:${on ? ".7" : ".38"};${on ? "background:rgba(255,255,255,.08)" : ""}">
          <span style="opacity:.7;min-width:86px">${r.label}</span><span>${name}</span><span style="font-family:monospace;min-width:52px;text-align:right;color:#d0a060">REPAIR FIRST</span></div>`;
        return `<div style="display:flex;justify-content:space-between;gap:16px;padding:6px 10px;margin:2px 0;${on ? "background:rgba(224,176,64,.24);color:#fff" : "opacity:.8"}">
          <span style="opacity:.7;min-width:86px">${r.label}</span><span>${arrows ? "&#9664; " : ""}${sw}${name}${arrows ? " &#9654;" : ""}</span>
          <span style="font-family:monospace;min-width:52px;text-align:right;${owned ? "color:#7ce08a" : cash < price ? "color:#d06060" : ""}">${owned ? "OWNED" : price ? "$" + price : ""}</span></div>`;
      }).join("") +
      (from + SHOW < n ? `<div style="text-align:center;opacity:.5;font-size:11px">&#9660;</div>` : "") +
      `<div style="margin-top:10px;font:600 11px/1.5 Archivo,Arial;opacity:.75"><kbd>W</kbd> <kbd>S</kbd> Part &nbsp; <kbd>A</kbd> <kbd>D</kbd> Try &nbsp; <kbd>E</kbd> Buy &nbsp; Mouse: look &nbsp; <kbd>Esc</kbd> Drive out</div>`;
  }
}
