/* The garage at home (the Vanes' house, city/playerhome.js): one car's space you drive into and walk round.
   Its door tilts up and out (garagedoor.js) when you come up to it, on foot or at the wheel. Get out of a car parked
   inside and it's kept: model, paint, parts and tune (c.mods), how beaten up it is. It's there again after a reload
   (localStorage "lowtide_garage", which Ludo's cloud saves carry with the rest of lowtide_*). One space: get out of
   another car in there and that one's kept instead. If the kept car is burnt out, it's gone.
   Inside: a workbench, a shelf, a light, and a wooden chair a body can be tied into (carry.js does the tying; the
   chair is carry.chairs[...], who's in it is chair.who). */
import * as THREE from "three";
import { MODEL } from "./carmodels.js?v=dev";
import { ride, tune } from "./carphys.js?v=dev";
import { TiltDoor } from "./garagedoor.js?v=dev";

const KEY = "lowtide_garage";

export class HomeGarage {
  constructor({ world, vehicles, hud, sfx, carry, player, scene, off = false }) {
    const G = world.homeGarage; this.ok = !!(G && scene);
    if (!this.ok) return;
    Object.assign(this, { world, vehicles, hud, sfx: sfx || {}, carry, player, G, off });
    this.yaw = Math.atan2(G.n[0], G.n[2]);   // facing in
    const dm = (G.du0 + G.du1) / 2;
    this.dx = G.o[0] + G.t[0] * dm + G.n[0] * G.dv; this.dz = G.o[2] + G.t[2] * dm + G.n[2] * G.dv;   // the door's middle, on the ground
    this.door = new TiltDoor(scene, { at: this.P(dm, G.dv - 0.04, G.dh), out: [-G.n[0], -G.n[2]], w: G.du1 - G.du0 - 0.04, h: G.dh - 0.08, col: "#F2EEE6", rib: "#dcd6ca", sfx: this.sfx });
    // where a kept car stands: across the middle, its nose in, a little back from the door
    this.spot = [(G.u0 + G.u1) / 2, G.v0 + 3.3];
    this.build(scene);
    this.car = null; this.drove = null; this.checkT = 0;
    if (!off) this.restore();   // (online there's no kept car yet)
  }
  P(u, v, y = 0) { const G = this.G; return [G.o[0] + G.t[0] * u + G.n[0] * v, G.o[1] + y, G.o[2] + G.t[2] * u + G.n[2] * v]; }
  // in the house's frame
  uv(x, z) { const G = this.G, rx = x - G.o[0], rz = z - G.o[2]; return [rx * G.t[0] + rz * G.t[2], rx * G.n[0] + rz * G.n[2]]; }
  inside(x, z, pad = 0) { const G = this.G, [u, v] = this.uv(x, z); return u > G.u0 - pad && u < G.u1 + pad && v > G.dv - pad && v < G.v1 + pad; }

  /* ---- what's inside: one merged mesh, a light tube, the chair's ropes ---- */
  build(scene) {
    const G = this.G, parts = [], glow = [], rope = [], C = (h) => new THREE.Color(h), fl = G.floor;
    // a box in the garage's frame: u across, v in, y up from the house's base (local x = -u, z = v)
    const box = (L, u0, u1, v0, v1, y0, y1, col) => {
      const g = new THREE.BoxGeometry(u1 - u0, y1 - y0, v1 - v0).translate(-(u0 + u1) / 2, (y0 + y1) / 2, (v0 + v1) / 2).toNonIndexed();
      const n = g.attributes.position.count, a = new Float32Array(n * 3), c = C(col);
      for (let i = 0; i < n; i++) c.toArray(a, i * 3);
      g.setAttribute("color", new THREE.BufferAttribute(a, 3)); g.deleteAttribute("uv"); L.push(g);
    };
    const { u0, u1, v0, v1 } = G, H = G.h - 0.05;
    // workbench along the right wall at the back, a pegboard over it
    const bu0 = u1 - 0.65, bv0 = v1 - 2.6;
    box(parts, bu0, u1 - 0.02, bv0, v1 - 0.02, fl + 0.82, fl + 0.88, "#8a6a44");
    for (const [a, b] of [[bv0 + 0.05, bv0 + 0.11], [v1 - 0.12, v1 - 0.06]]) for (const [c, d] of [[bu0 + 0.05, bu0 + 0.11], [u1 - 0.12, u1 - 0.06]]) box(parts, c, d, a, b, fl, fl + 0.82, "#4a4c50");
    box(parts, bu0 + 0.05, u1 - 0.06, bv0 + 0.05, v1 - 0.06, fl + 0.14, fl + 0.18, "#5a5c60");   // the low shelf
    box(parts, u1 - 0.03, u1 - 0.015, bv0 + 0.2, v1 - 0.25, fl + 1.15, fl + 2.0, "#b89a6a");   // pegboard
    for (let v = bv0 + 0.4; v < v1 - 0.4; v += 0.38) box(parts, u1 - 0.07, u1 - 0.03, v, v + 0.05, fl + 1.4, fl + 1.85, (v * 10 | 0) % 2 ? "#c03a2e" : "#2a2c30");
    box(parts, bu0 + 0.1, bu0 + 0.5, bv0 + 0.4, bv0 + 0.75, fl + 0.88, fl + 1.1, "#a62e22");   // a toolbox on the bench
    // steel shelving on the left wall by the door: paint cans, boxes
    const su1 = u0 + 0.45, sv0 = v0 + 0.5, sv1 = v0 + 1.7;
    for (const [c, d] of [[sv0, sv0 + 0.04], [sv1 - 0.04, sv1]]) for (const [a, b] of [[u0 + 0.02, u0 + 0.06], [su1 - 0.04, su1]]) box(parts, a, b, c, d, fl, fl + 1.8, "#6a6e72");
    for (const y of [0.3, 0.9, 1.5]) box(parts, u0 + 0.02, su1, sv0, sv1, fl + y, fl + y + 0.03, "#7a7e82");
    box(parts, u0 + 0.08, u0 + 0.38, sv0 + 0.1, sv0 + 0.45, fl + 0.33, fl + 0.6, "#c9b38a"); box(parts, u0 + 0.1, u0 + 0.3, sv0 + 0.7, sv0 + 0.9, fl + 0.93, fl + 1.15, "#2f5d8c");
    box(parts, u0 + 0.1, u0 + 0.3, sv0 + 0.95, sv0 + 1.15, fl + 0.93, fl + 1.15, "#d9a441"); box(parts, u0 + 0.08, u0 + 0.4, sv0 + 0.3, sv0 + 0.9, fl + 1.53, fl + 1.75, "#8a7a66");
    // the light: a tube down the middle of the ceiling, in a dark housing
    const um = (u0 + u1) / 2;
    box(parts, um - 0.08, um + 0.08, v0 + 1.5, v1 - 1.5, H - 0.04, H - 0.01, "#2a2c30");
    box(glow, um - 0.05, um + 0.05, v0 + 1.6, v1 - 1.6, H - 0.08, H - 0.04, "#fff4de");
    // the chair: plain wood, against the left wall at the back, facing the door
    const cu = u0 + 0.75, cv = v1 - 1.0, w = 0.23;
    box(parts, cu - w, cu + w, cv - w, cv + w, fl + 0.42, fl + 0.47, "#7a5636");   // seat
    for (const a of [-1, 1]) for (const b of [-1, 1]) box(parts, cu + a * (w - 0.03) - 0.02, cu + a * (w - 0.03) + 0.02, cv + b * (w - 0.03) - 0.02, cv + b * (w - 0.03) + 0.02, fl, fl + 0.42, "#5e4028");   // legs
    for (const a of [-1, 1]) box(parts, cu + a * (w - 0.03) - 0.02, cu + a * (w - 0.03) + 0.02, cv + w - 0.05, cv + w - 0.01, fl + 0.47, fl + 1.02, "#5e4028");   // back posts
    for (const y of [0.66, 0.84, 0.97]) box(parts, cu - w + 0.03, cu + w - 0.03, cv + w - 0.045, cv + w - 0.015, fl + y, fl + y + 0.06, "#7a5636");   // back slats
    // the ropes, shown while someone's tied in it: round the chest and the chair's back, and each ankle to a front leg
    const rc = "#8a7650", fz = cv - w;   // the chair faces the door: its front is toward v0
    box(rope, cu - 0.25, cu + 0.25, cv - 0.27, cv - 0.24, fl + 0.94, fl + 0.98, rc); box(rope, cu - 0.25, cu + 0.25, cv + w + 0.005, cv + w + 0.035, fl + 0.94, fl + 0.98, rc);
    box(rope, cu - 0.27, cu - 0.24, cv - 0.27, cv + w + 0.035, fl + 0.94, fl + 0.98, rc); box(rope, cu + 0.24, cu + 0.27, cv - 0.27, cv + w + 0.035, fl + 0.94, fl + 0.98, rc);
    box(rope, cu - 0.25, cu + 0.25, cv + w + 0.005, cv + w + 0.035, fl + 0.7, fl + 0.73, rc);   // the wrists, behind
    for (const a of [-1, 1]) box(rope, cu + a * 0.21 - 0.05, cu + a * 0.21 + 0.05, fz - 0.06, fz + 0.04, fl + 0.12, fl + 0.16, rc);
    const merge = (L) => {
      let n = 0; for (const g of L) n += g.attributes.position.count;
      const P = new Float32Array(n * 3), N = new Float32Array(n * 3), Cc = new Float32Array(n * 3); let o = 0;
      for (const g of L) { P.set(g.attributes.position.array, o * 3); N.set(g.attributes.normal.array, o * 3); Cc.set(g.attributes.color.array, o * 3); o += g.attributes.position.count; g.dispose(); }
      const out = new THREE.BufferGeometry(); out.setAttribute("position", new THREE.BufferAttribute(P, 3)); out.setAttribute("normal", new THREE.BufferAttribute(N, 3)); out.setAttribute("color", new THREE.BufferAttribute(Cc, 3)); return out;
    };
    const root = new THREE.Group(); root.position.set(G.o[0], G.o[1], G.o[2]); root.rotation.y = Math.atan2(G.n[0], G.n[2]);
    const lam = new THREE.MeshLambertMaterial({ vertexColors: true });
    root.add(new THREE.Mesh(merge(parts), lam), new THREE.Mesh(merge(glow), new THREE.MeshBasicMaterial({ vertexColors: true, toneMapped: false })));
    this.ropes = new THREE.Mesh(merge(rope), lam); this.ropes.visible = false; root.add(this.ropes);
    for (const m of root.children) m.matrixAutoUpdate = false;
    root.updateMatrixWorld(true); scene.add(root); this.root = root;
    // solid: the bench, the shelving, the chair
    const grid = this.world.grid, ang = Math.atan2(G.t[2], G.t[0]), top = G.o[1] + 2;
    const solid = (a, b, c, d) => { const p = this.P((a + b) / 2, (c + d) / 2); grid.obb(p[0], p[2], (b - a) / 2, (d - c) / 2, ang, top, G.o[1] - 1); };
    if (!this.off) { solid(bu0, u1, bv0, v1); solid(u0, su1, sv0, sv1); solid(cu - w, cu + w, cv - w, cv + w); }
    // the chair, for carry.js: where it stands, the floor under it, the way it faces (to the door)
    const cp = this.P(cu, cv, fl);
    this.chair = { x: cp[0], y: cp[1], z: cp[2], yaw: Math.atan2(-G.n[0], -G.n[2]), who: null, t: 0, home: true };
    if (this.carry) this.carry.chairs.push(this.chair);
  }

  /* ---- the kept car ---- */
  restore() {
    let s = null; try { s = JSON.parse(localStorage.getItem(KEY) || "null"); } catch (e) { /* private window: nothing kept */ }
    if (!s || !MODEL[s.model]) return null;
    const V = this.vehicles, m = MODEL[s.model], p = this.P(this.spot[0], this.spot[1]);
    const c = { x: p[0], z: p[2], a: this.yaw, obb: null, slot: null };
    V.init(c, m, s.paint ?? 0xffffff);
    c.factory = s.factory ?? c.paint; c.mods = s.mods || null; if (c.mods) tune(c);
    c.health = Math.max(5, Math.min(100, s.health ?? 100)); c.flats = !!s.flats;
    c.y = this.world.heightAt(c.x, c.z); c.parked = true; ride(c, 1 / 60, this.world.heightAt);
    c.obb = this.world.grid.obb(c.x, c.z, c.S.hw, c.S.hl, -c.a, c.y + m.cab.roof); c.obb.car = c;
    c.home = true; V.cars.push(c); this.car = c;
    return c;
  }
  keep(c) {
    if (this.car && this.car !== c) this.car.home = false;   // one space: the one that was here is just a car now
    this.car = c; c.home = true;
    if (c.taken) c.held = true;   // a car taken from traffic: not one to clear away when you're gone
    const s = { model: c.m.id, paint: c.paint, factory: c.factory ?? c.paint, mods: c.mods || null, health: Math.round(c.health ?? 100), flats: !!c.flats };
    try { localStorage.setItem(KEY, JSON.stringify(s)); } catch (e) { /* not kept past this session */ }
    this.hud.tip("Parked in your garage. It'll be here when you come back.", 2600);
  }
  forget() { try { localStorage.removeItem(KEY); } catch (e) { /* */ } if (this.car) this.car.home = false; this.car = null; }

  update(dt) {
    if (!this.ok) return;
    const V = this.vehicles, P = this.player.pos, c = V.car, me = c ? c : P;
    const d = Math.hypot(me.x - this.dx, me.z - this.dz);
    // the door: up for you walking or driving up, or while you (or a car) are in the doorway
    let up = this.inside(me.x, me.z, 0.3) || d < (c ? 22 : 6);
    if (!up && d < 40) for (const o of V.all()) {   // a car standing in the doorway (not one parked well inside)
      if (o.hidden || !o.S || Math.hypot(o.x - this.dx, o.z - this.dz) > 6) continue;
      const [u, v] = this.uv(o.x, o.z), G = this.G;
      if (u > G.du0 - 1 && u < G.du1 + 1 && v - o.S.hl < G.dv + 0.4 && v + o.S.hl > G.dv - 0.4) { up = true; break; }
    }
    if (up) this.door.open(); else this.door.shut();
    this.door.update(dt);
    this.ropes.visible = !!this.chair.who;
    // just got out: of a car standing in the garage? That's the one kept
    if (this.drove && !c) { const k = this.drove; if (!k.wreck && k.m && this.inside(k.x, k.z)) this.keep(k); }
    this.drove = c && !c.m.livery ? c : null;
    if (c && this.inside(c.x, c.z) && this.hud.tipOnce) this.hud.tipOnce("homegarage", "Your garage. Get out here and the car's kept, even after you quit.");
    // the kept car burnt out: it's gone. Gone some other way (cleared off the street): back in its space, out of sight
    if ((this.checkT -= dt) <= 0) {
      this.checkT = 2;
      const k = this.car;
      if (k && k.wreck) this.forget();
      else if (k && k !== c && d > 30 && !V.cars.includes(k) && (k.hidden || !k.taken)) { k.home = false; this.car = null; this.restore(); }
    }
  }
}
