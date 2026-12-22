/* What actually breaks when a car is hit. A car isn't a bar of health that runs out and goes bang: it's a few parts
   that each take damage where the blow lands, and only fuel burns.

   - Body: permanent local crush and scratches beyond the elastic range.
   - Engine (the front): hard front hits and rounds into the bay. It loses power past a third, misfires past half,
     and dies at 100 (the car coasts, the lights flicker). A dead engine that's hit hard again, or shot, can catch
     (oil and fuel lines on a hot block): an engine fire grows over half a minute, then reaches the tank.
   - Radiator (the nose): fragile. Holed, it leaks coolant (steam from the grille); run the car hard with no coolant
     and the engine overheats and cooks itself.
   - Fuel tank (ahead of the rear axle): a hard rear or rear-quarter hit, a round low in the back or
     a blast can hole it. A holed tank leaks: a trail of fuel along the road, a growing pool when it stands. Fuel
     doesn't burn by itself; a spark does it: a scrape or a crash at a leaking car, a round into a leaking tank, a
     round into the trail, a fire, a blast. A lit trail burns along to the car. A tank on fire goes up a few seconds
     later, if there's fuel in it; an empty one just burns out.
   So a car can take a lot of crashes and still drive (smoking, slower, steaming), and a car only goes up for a reason
   you can see coming. */
import { online, cues } from "../sim/shared.js?v=dev";
import { mechanicalLoad } from "./carimpact.js?v=dev";
import * as THREE from "three";

// fuel tank sizes (litres)
const CAP = { skiff: 40, marlin: 55, cab: 55, heron: 58, barracuda: 65, tarpon: 80, pelican: 75, cruiser: 70, swat: 95, osprey: 82, manta: 67 };
const rnd = Math.random, clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const smooth = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };

export function dmgOf(c) {
  if (!c.dmg) {
    const cap = CAP[c.m && c.m.id] || 55;
    c.dmg = { body: 0, engine: 0, radiator: 0, coolant: 1, temp: 0, hole: 0, cap, fuel: cap * (0.3 + 0.65 * rnd()), drip: 0, lx: null, lz: 0,
      efire: 0, tfire: 0, fuse: 0, heat: 0, burnT: 0, said: {} };
  }
  return c.dmg;
}
// a car's own (local) frame <-> the world
const toLocal = (c, x, z) => { const s = Math.sin(c.a), co = Math.cos(c.a), rx = x - c.x, rz = z - c.z; return [rx * co - rz * s, rx * s + rz * co]; };
const toWorld = (c, lx, lz, out) => { const s = Math.sin(c.a), co = Math.cos(c.a); out[0] = c.x + lx * co + lz * s; out[1] = c.z - lx * s + lz * co; return out; };
const _w = [0, 0], _w2 = [0, 0];
// where the tank sits, and the engine bay
const tankAt = (c, out = _w) => toWorld(c, 0, c.m.axle[1] + 0.25, out);
const bayAt = (c, out = _w2) => toWorld(c, 0, c.m.axle[0] + 0.15, out);

/* ---------------- particles: flames (additive) and smoke/steam, camera-facing, one draw each ---------------- */
const VS = `#include <common>
#include <logdepthbuf_pars_vertex>
attribute vec3 aPos; attribute vec4 aCol; attribute vec2 aSz; varying vec2 vUv; varying vec4 vCol;
void main() { vUv = uv; vCol = aCol; vec4 mv = viewMatrix * vec4(aPos, 1.0); float c = cos(aSz.y), s = sin(aSz.y);
  mv.xy += vec2(c * position.x - s * position.y, s * position.x + c * position.y) * aSz.x; gl_Position = projectionMatrix * mv;
  #include <logdepthbuf_vertex>
}`;
const FS = `#include <common>
#include <logdepthbuf_pars_fragment>
varying vec2 vUv; varying vec4 vCol;
void main() {
  #include <logdepthbuf_fragment>
  vec2 d = vUv - 0.5; float r = length(d) * 2.0; float a = smoothstep(1.0, 0.1, r); a *= a * (0.8 + 0.2 * sin(vUv.x * 19.0 + vUv.y * 13.0));
  if (vCol.a * a < 0.004) discard; gl_FragColor = vec4(vCol.rgb, vCol.a * a); }`;
class Particles {
  constructor(scene, N, additive) {
    const base = new THREE.PlaneGeometry(1, 1), g = new THREE.InstancedBufferGeometry();
    g.index = base.index; g.setAttribute("position", base.attributes.position); g.setAttribute("uv", base.attributes.uv);
    this.aPos = new THREE.InstancedBufferAttribute(new Float32Array(N * 3), 3); this.aCol = new THREE.InstancedBufferAttribute(new Float32Array(N * 4), 4); this.aSz = new THREE.InstancedBufferAttribute(new Float32Array(N * 2), 2);
    for (const a of [this.aPos, this.aCol, this.aSz]) a.setUsage(THREE.DynamicDrawUsage);
    g.setAttribute("aPos", this.aPos); g.setAttribute("aCol", this.aCol); g.setAttribute("aSz", this.aSz); g.instanceCount = 0;
    const mat = new THREE.ShaderMaterial({ vertexShader: VS, fragmentShader: FS, transparent: true, depthWrite: false, blending: additive ? THREE.AdditiveBlending : THREE.NormalBlending });
    this.mesh = new THREE.Mesh(g, mat); this.mesh.frustumCulled = false; this.mesh.renderOrder = additive ? 7 : 6; scene.add(this.mesh);
    this.g = g; this.N = N; this.k = 0; this.additive = additive;
    this.P = Array.from({ length: N }, () => ({ x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, life: 0, max: 0, s0: 0, s1: 0, r: 0, w: 0, c: [1, 1, 1], a: 0 }));
  }
  emit(x, y, z, vx, vy, vz, life, s0, s1, col, a) {
    const p = this.P[this.k++ % this.N];
    Object.assign(p, { x, y, z, vx, vy, vz, life: 0, max: life, s0, s1, r: rnd() * 6.28, w: (rnd() - 0.5) * 2, a }); p.c[0] = col[0]; p.c[1] = col[1]; p.c[2] = col[2];
  }
  update(dt) {
    let n = 0; const P = this.aPos.array, C = this.aCol.array, S = this.aSz.array;
    for (const p of this.P) {
      if (p.life >= p.max) continue;
      p.life += dt; const k = p.life / p.max; if (k >= 1) continue;
      p.x += p.vx * dt; p.y += p.vy * dt; p.z += p.vz * dt; p.r += p.w * dt;
      p.vx *= 1 - dt * 1.2; p.vz *= 1 - dt * 1.2; p.vy += dt * (this.additive ? 1.6 : 0.35);
      let r = p.c[0], g = p.c[1], b = p.c[2], a;
      if (this.additive) {   // flame: white-yellow at the root, orange, then a dull red as it dies
        const t = k; r *= 1 - 0.45 * t * t; g *= 1 - 0.85 * t; b *= 1 - t; a = p.a * (1 - t) * Math.min(1, k * 10);
      } else a = p.a * Math.min(1, k * 6) * (1 - k);
      P[n * 3] = p.x; P[n * 3 + 1] = p.y; P[n * 3 + 2] = p.z; C[n * 4] = r; C[n * 4 + 1] = g; C[n * 4 + 2] = b; C[n * 4 + 3] = a;
      S[n * 2] = p.s0 + (p.s1 - p.s0) * Math.sqrt(k); S[n * 2 + 1] = p.r; n++;
    }
    this.g.instanceCount = n;
    if (n) { this.aPos.needsUpdate = true; this.aCol.needsUpdate = true; this.aSz.needsUpdate = true; }
  }
}

// fuel on the road catching light, for everyone else's screen
let shown = null;
const ALIGHT = cues.cue("fuel.alight", (x, z, L) => {
  if (cues.replaying && shown) shown.pool(x, z, L, true).L = L;
}, { at: (x, z) => ({ x, z }), reach: 220 });
/* ---------------- the damage model ---------------- */
export class Damage {
  constructor({ scene, world, vehicles }) {
    shown = this; this.V = vehicles; this.world = world; this.active = new Set(); this.pud = []; this.hurtT = 0;
    this.flames = new Particles(scene, 520, true); this.smoke = new Particles(scene, 340, false);
    // fuel on the road: dark, wet-looking pools
    this.PN = 220;
    this.pudMesh = new THREE.InstancedMesh(new THREE.CircleGeometry(1, 14).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.62, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -3 }), this.PN);
    this.pudMesh.count = 0; this.pudMesh.frustumCulled = false; this.pudMesh.renderOrder = 2; this.pudMesh.setColorAt(0, new THREE.Color(0x15120d)); scene.add(this.pudMesh);
    // the light off the biggest fire near you (always in the scene: no shader rebuilds when one starts)
    this.light = new THREE.PointLight(0xff7a2a, 0, 18, 1.6); scene.add(this.light);
    this._m = new THREE.Matrix4(); this._c = new THREE.Color();
    // parts knocked off (bumpers, mirrors): real pieces that tumble to the road and lie there a while
    this.scene = scene; this.bits = []; this.bitMat = new THREE.MeshLambertMaterial({ vertexColors: false, flatShading: true });
  }
  shed(at, size, col, vx, vz, spin, piece) {
    if (this.bits.length >= 24) { const o = this.bits.shift(); this.scene.remove(o.mesh); o.mesh.geometry.dispose(); o.mesh.material.dispose(); }
    const mat = this.bitMat.clone(); mat.color.copy(col || this._c.setRGB(0.1, 0.1, 0.1));
    let geo;
    if (piece?.positions) {
      geo=new THREE.BufferGeometry();
      geo.setAttribute("position",new THREE.BufferAttribute(piece.positions,3));
      geo.translate(-piece.c.x,-piece.c.y,-piece.c.z);
      geo.computeVertexNormals();
      mat.side=THREE.DoubleSide;
    } else geo=new THREE.BoxGeometry(Math.max(.04,size[0]),Math.max(.04,size[1]),Math.max(.04,size[2]));
    const mesh=new THREE.Mesh(geo,mat);
    mesh.position.copy(at); mesh.rotation.y = spin || 0; this.scene.add(mesh);
    this.bits.push({ mesh, v: new THREE.Vector3(vx, 1.5 + rnd() * 2, vz), w: new THREE.Vector3((rnd() - 0.5) * 8, (rnd() - 0.5) * 6, (rnd() - 0.5) * 8), h: Math.min(size[1], size[2], size[0]) / 2, t: 0, rest: false });
  }
  bitsUpdate(dt) {
    for (let i = this.bits.length - 1; i >= 0; i--) {
      const b = this.bits[i]; b.t += dt;
      if (b.t > 120) { this.scene.remove(b.mesh); b.mesh.geometry.dispose(); b.mesh.material.dispose(); this.bits.splice(i, 1); continue; }
      if (b.rest) continue;
      const p = b.mesh.position; b.v.y -= 9.8 * dt; p.addScaledVector(b.v, dt);
      b.mesh.rotation.x += b.w.x * dt; b.mesh.rotation.y += b.w.y * dt; b.mesh.rotation.z += b.w.z * dt;
      const gy = this.world.heightAt(p.x, p.z) + b.h;
      if (p.y < gy) { p.y = gy; b.v.y = Math.abs(b.v.y) * 0.25; b.v.x *= 0.55; b.v.z *= 0.55; b.w.multiplyScalar(0.5); if (b.v.lengthSq() < 0.3) { b.rest = true; b.mesh.rotation.x = b.mesh.rotation.z = 0; } }
    }
  }
  touch(c) { if (c && c.m) { dmgOf(c); this.active.add(c); } }
  // tell the player about their own car, once per thing
  say(c, key, text) { const D = c.dmg, hud = c.by && c.by.hud; if (!c.by || D.said[key]) return; D.said[key] = true; if (hud && hud.tip) hud.tip(text, 3200); }

  crash(c, hit, wx, wz) {
    if (!c.m || c.wreck || !hit) return;
    const d=dmgOf(c), load=mechanicalLoad(c.m,hit);
    const leaking=d.hole>0 && d.fuel>.5, hot=d.engine>=90;
    d.body=Math.min(300,d.body+load.body);
    d.radiator=Math.min(100,d.radiator+load.radiator);
    d.engine=Math.min(100,d.engine+load.engine);
    if (load.tank>0) d.hole=Math.min(1,d.hole+load.tank*1.6);
    if (hot && load.engine>24 && !d.efire && rnd()<.16) this.engineFire(c);
    if (d.engine>30) this.say(c,"eng","Engine's damaged — she's losing power.");
    if (d.radiator>20) this.say(c,"rad","Coolant leak — watch the temperature.");
    if (d.hole>0) this.say(c,"leak","You're leaking fuel. Keep away from sparks.");
    if (hit.depth>.18) {
      this.ignite(wx,wz,.8,.3);
      if (leaking && load.tank>0 && rnd()<.12) this.tankFire(c);
    }
    this.touch(c);
  }
  // a round into car c at lp (the car's frame)
  bullet(c, lp) {
    if (!c.m || c.wreck) return;
    const D = dmgOf(c), m = c.m, R = m.wheelR;
    D.body = Math.min(300, D.body + 1.2);
    if (lp.z > m.axle[0] - 0.55 && lp.y < m.cab.belt + 0.15) {   // the engine bay
      D.engine = Math.min(100, D.engine + 3 + rnd() * 3); D.radiator = Math.min(100, D.radiator + (lp.z > m.axle[0] + 0.35 ? 10 : 2));
      if (D.engine >= 100 && !D.efire && rnd() < 0.08) this.engineFire(c);
    }
    if (lp.z < m.axle[1] + 0.95 && lp.z > m.axle[1] - 0.55 && lp.y < 0.8) {   // low, over the tank
      D.hole = Math.min(1, D.hole + 0.1);
      if (D.hole > 0.15 && D.fuel > 1 && rnd() < 0.07) this.tankFire(c);
      this.say(c, "leak", "You're leaking fuel. Keep away from sparks.");
    }
    // a tyre
    for (const [wx, wz] of [[S2(m), m.axle[0]], [-S2(m), m.axle[0]], [S2(m), m.axle[1]], [-S2(m), m.axle[1]]]) if (Math.hypot(lp.x - wx, lp.z - wz) < R * 1.15 && lp.y < R * 2.1) c.flats = true;
    this.touch(c);
  }
  // a blast nearby (k: 1 at the centre .. 0 at the edge)
  blast(c, k) {
    if (!c.m || c.wreck) return;
    const D = dmgOf(c);
    D.body = Math.min(300, D.body + 40 * k); D.engine = Math.min(100, D.engine + 35 * k * k); D.radiator = Math.min(100, D.radiator + 30 * k);
    if (rnd() < k * 0.7) D.hole = Math.min(1, D.hole + 0.2 + 0.5 * k);
    // the fireball: a leaking tank's vapour catches; close enough, it lights a sound one too
    if ((D.hole > 0 && D.fuel > 1 && rnd() < 0.8) || (k > 0.55 && D.fuel > 1 && rnd() < (k - 0.45) * 1.1)) this.tankFire(c);
    this.touch(c);
  }
  // landed hard: the sump and the tank underneath
  landing(c, v) {
    if (!c.m || c.wreck || v < 9) return;
    const D=dmgOf(c), e=v-9;
    if (Math.abs(c.flip||0)<.65) D.engine=Math.min(100,D.engine+Math.max(0,e-3)*2.2);
    D.body=Math.min(300,D.body+e*2);
    this.touch(c);
  }
  engineFire(c) { const D = dmgOf(c); if (D.efire > 0 || c.wreck) return; D.efire = 0.02; this.touch(c); this.say(c, "fire", "Engine's on fire — get out!"); }
  tankFire(c) {
    const D = dmgOf(c); if (D.tfire > 0 || c.wreck) return;
    if (D.fuel < 2) { if (!D.efire) D.efire = 0.5; this.touch(c); return; }   // next to nothing in it: a fire, not a bomb
    D.tfire = 0.001; D.fuse = 3.2 + rnd() * 2.8 + (D.fuel < 8 ? 2 : 0); this.touch(c);
    this.say(c, "tank", "The tank's alight — GET OUT!");
  }
  // anything that burns within r of (x, z) catches (with chance p): fuel on the road, a leaking tank
  ignite(x, z, r, p = 1) {
    for (const q of this.pud) if (!q.burn && Math.hypot(q.x - x, q.z - z) < r + q.r && rnd() < p) { q.burn = true; q.bt = 0; }
    for (const c of this.active) { const D = c.dmg; if (!D || c.wreck || D.hole <= 0 || D.fuel <= 0.5 || !c.m) continue; const [tx, tz] = tankAt(c); if (Math.hypot(tx - x, tz - z) < r + 0.5 && rnd() < p * 0.8) this.tankFire(c); }
  }
  // a round that hit the ground (not a car): into a fuel pool, it can light it
  shotAt(x, z) { for (const q of this.pud) if (!q.burn && Math.hypot(q.x - x, q.z - z) < q.r + 0.25 && rnd() < 0.45) { q.burn = true; q.bt = 0; } }
  // the car went up: what's left in it spills out burning, and the shell burns for a while
  exploded(c) {
    const D = dmgOf(c);
    for (let i = 0; i < 4; i++) this.pool(c.x + (rnd() - 0.5) * 3, c.z + (rnd() - 0.5) * 3, 1.5 + Math.min(6, D.fuel / 6), true);
    D.fuel = 0; D.hole = 0; D.efire = 0; D.tfire = 0; D.burnT = 20 + rnd() * 10; this.touch(c);
  }

  /* ---- fuel pools ---- */
  pool(x, z, L, burn = false) {
    let q = null;
    for (const p of this.pud) if (Math.hypot(p.x - x, p.z - z) < Math.max(0.35, p.r * 0.6)) { q = p; break; }
    if (q) { q.L += L; q.age = 0; if (burn) q.burn = true; return q; }
    if (this.pud.length >= this.PN) { let o = 0; for (let i = 1; i < this.pud.length; i++) if (!this.pud[i].burn && this.pud[i].age > this.pud[o].age) o = i; this.pud.splice(o, 1); }
    q = { x, z, y: this.world.heightAt(x, z), L, r: 0.2, burn, bt: 0, age: 0, fl: 0 }; this.pud.push(q); return q;
  }

  // online: what's wrong with each car is the server's to say (burning, smoking, leaking); this makes the smoke and flames for it
  show(dt, camPos) {
    let best = 0, bx = 0, by = 0, bz = 0;
    for (const c of this.V.all()) {
      if (c.hidden || !c.m || !(c.burning || c.smoking > 2 || c.leaking || c.charT > 0)) continue; const d = camPos ? Math.hypot(c.x - camPos.x, c.z - camPos.z) : 0; if (d > 200) continue;
      const m = c.m, [ex, ez] = bayAt(c), y = (c.y || 0) + m.cab.belt * 0.9; let I = 0, fx = ex, fz = ez;
      if (c.wreck) { if (!(c.charT > 0)) continue; c.charT -= dt; I = Math.min(1, c.charT / 8); fx = c.x; fz = c.z; for (let i = 0; i < 2; i++) if (rnd() < dt * 40 * I) this.flames.emit(c.x + (rnd() - 0.5) * m.W, (c.y || 0) + 0.5 + rnd() * 0.6, c.z + (rnd() - 0.5) * m.L * 0.8, 0, 1 + rnd(), 0, 0.5 + rnd() * 0.4, 0.8, 1.6, [1, 0.85, 0.45], 0.8); }
      else if (c.burning) {
        I = c.burning === 3 ? 1.4 : c.burning === 2 ? 1 : 0.4; if (c.burning === 3) [fx, fz] = tankAt(c);
        for (let i = 0; i < 3; i++) if (rnd() < dt * 32 * I) this.flames.emit(fx + (rnd() - 0.5) * m.W * 0.7, (c.burning === 3 ? (c.y || 0) + 0.3 : y) + rnd() * 0.2, fz + (rnd() - 0.5), (rnd() - 0.5) * 0.4, 0.9 + rnd(), (rnd() - 0.5) * 0.4, 0.45 + rnd() * 0.35, 0.4, 0.9 + I * 0.6, [1, 0.85, 0.45], 0.8);
      }
      const sm = c.wreck ? 0.7 * I : smooth(35, 100, (c.smoking || 0) * 10);
      if (sm > 0 && rnd() < dt * (4 + 14 * sm)) { const g = 0.62 - 0.5 * sm; this.smoke.emit(ex + (rnd() - 0.5) * 0.5, y, ez + (rnd() - 0.5) * 0.5, (c.vx || 0) * 0.3, 1 + rnd() * 0.6, (c.vz || 0) * 0.3, 1.6 + sm * 1.4, 0.4, 1.4 + sm * 1.6, [g, g * 0.97, g * 0.94], 0.3 + 0.3 * sm); }
      if (c.leaking) { const [tx, tz] = tankAt(c); if (c.dripX === undefined || Math.hypot(tx - c.dripX, tz - c.dripZ) > 0.7) { c.dripX = tx; c.dripZ = tz; this.pool(tx, tz, 0.12); } }
      const s = I / (1 + d / 25); if (s > best) { best = s; bx = fx; by = y; bz = fz; }
    }
    let n = 0; const M = this._m, col = this._c;
    for (let i = this.pud.length - 1; i >= 0; i--) { const q = this.pud[i]; q.age += dt; q.L -= q.burn ? dt * (0.2 + q.L * 0.05) : dt * 0.004 * (1 + q.L); if (q.L <= 0.04 || q.age > 240) { this.pud.splice(i, 1); continue; } q.r = clamp(0.2 + Math.sqrt(q.L) * 0.48, 0.2, 1.8); if (n < this.PN) { M.makeScale(q.r, 1, q.r * 0.86).setPosition(q.x, q.y + 0.035, q.z); this.pudMesh.setMatrixAt(n, M); this.pudMesh.setColorAt(n, col.setRGB(0.09, 0.08, 0.06)); n++; }
      if (!q.burn || (camPos && Math.abs(q.x - camPos.x) + Math.abs(q.z - camPos.z) > 220)) continue;
      if (rnd() < dt * (10 + 22 * q.r)) this.flames.emit(q.x + (rnd() - 0.5) * q.r * 1.4, q.y + 0.05, q.z + (rnd() - 0.5) * q.r * 1.4, 0, 1 + rnd() * 0.8, 0, 0.4 + rnd() * 0.35, 0.3, 0.6 + q.r * 0.7, [1, 0.85, 0.45], 0.75);
      if (rnd() < dt * 2.5) this.smoke.emit(q.x, q.y + 1.2, q.z, 0, 1.4, 0, 2.4, 0.6, 2.4, [0.1, 0.09, 0.09], 0.35); }
    this.pudMesh.count = n; if (n) { this.pudMesh.instanceMatrix.needsUpdate = true; if (this.pudMesh.instanceColor) this.pudMesh.instanceColor.needsUpdate = true; }
    this.flames.update(dt); this.smoke.update(dt); this.bitsUpdate(dt); this.glow(best, bx, by, bz);
  }
  // the firelight
  glow(best, bx, by, bz) {
    if (best > 0.02) { this.light.position.set(bx, by + 0.6, bz); this.light.intensity = Math.min(3.2, 2.4 * best) * (0.78 + 0.22 * Math.sin(performance.now() / 37) * Math.sin(performance.now() / 91)); }
    else this.light.intensity = 0;
  }
  update(dt, camPos) {
    if (online()) return this.show(dt, camPos);
    const V = this.V, P = V.player ? V.player.pos : null;
    let best = 0, bx = 0, by = 0, bz = 0;
    const fire = (x, y, z, I) => { if (!camPos) return; const d = Math.hypot(x - camPos.x, z - camPos.z), s = I / (1 + d / 25); if (s > best) { best = s; bx = x; by = y; bz = z; } };
    for (const c of this.active) {
      const D = c.dmg;
      if (!D || c.hidden || !c.m) { this.active.delete(c); continue; }
      const m = c.m, near = !P || Math.abs(c.x - P.x) + Math.abs(c.z - P.z) < 220;
      // a burning shell
      if (c.wreck) {
        if (D.burnT > 0) {
          D.burnT -= dt; const I = Math.min(1, D.burnT / 8);
          if (near) for (let i = 0; i < 2; i++) if (rnd() < dt * 40 * I) this.flames.emit(c.x + (rnd() - 0.5) * m.W, (c.y || 0) + 0.5 + rnd() * 0.6, c.z + (rnd() - 0.5) * m.L * 0.8, 0, 1 + rnd(), 0, 0.5 + rnd() * 0.4, 0.8, 1.6, [1, 0.85, 0.45], 0.8);
          fire(c.x, (c.y || 0) + 1, c.z, 1.6 * I);
        } else this.active.delete(c);
        continue;
      }
      const runs = !(D.engine >= 100), driven = !!c.by || c.ai || (c.occ && !c.occ.dead) || V.dyn.has(c);
      c.stalled = !runs; c.pwr = runs ? 1 - 0.55 * smooth(30, 100, D.engine) : 0;
      if (!runs) this.say(c, "dead", "Engine's dead.");
      // misfires once it's badly hurt
      if (c.miss > 0) c.miss -= dt; else if (runs && D.engine > 55 && rnd() < dt * (D.engine - 55) / 45 * 3) c.miss = 0.08 + rnd() * 0.18;
      // coolant out of a holed radiator; heat from the revs, more with less coolant; too hot and the engine cooks
      if (D.radiator > 20 && D.coolant > 0) D.coolant = Math.max(0, D.coolant - dt * (D.radiator - 20) / 80 * 0.011);
      const rpmN = runs && driven ? Math.min(1, (c.rpm || 850) / 6500) : 0, target = (0.3 + 0.7 * rpmN) * (0.55 + 0.75 * (1 - D.coolant)) * (runs && driven ? 1 : 0);
      D.temp += (target - D.temp) * Math.min(1, dt * 0.05);
      if (D.temp > 1 && runs) { D.engine = Math.min(100, D.engine + dt * (D.temp - 1) * 8); this.say(c, "hot", "Engine's overheating — ease off."); }
      // the leak: fuel out of the tank, a trail on the move, a pool where it stands
      if (D.hole > 0 && D.fuel > 0) {
        const rate = 0.08 + D.hole * 0.9, out = Math.min(D.fuel, rate * dt); D.fuel -= out; D.drip += out;
        const [tx, tz] = tankAt(c), moved = D.lx === null ? 9 : Math.hypot(tx - D.lx, tz - D.lz);
        if (moved > 0.55 || D.drip > 0.6) { this.pool(tx + (rnd() - 0.5) * 0.15, tz + (rnd() - 0.5) * 0.15, D.drip); D.drip = 0; D.lx = tx; D.lz = tz; }
      }
      // the engine on fire: it grows, cooks what's left of the engine, and reaches the tank
      if (D.efire > 0) {
        D.efire = Math.min(1.25, D.efire + dt * 0.032); D.engine = Math.min(100, D.engine + dt * 12);
        const [ex, ez] = bayAt(c), y = (c.y || 0) + m.cab.belt * 0.9;
        if (near) for (let i = 0; i < 3; i++) if (rnd() < dt * 32 * D.efire) this.flames.emit(ex + (rnd() - 0.5) * m.W * 0.6, y + rnd() * 0.15, ez + (rnd() - 0.5) * 0.8, (rnd() - 0.5) * 0.4, 0.9 + rnd(), (rnd() - 0.5) * 0.4, 0.45 + rnd() * 0.35, 0.35 + D.efire * 0.4, 0.9 + D.efire * 0.9, [1, 0.88, 0.5], 0.85);
        fire(ex, y + 0.6, ez, D.efire);
        if (D.efire > 0.5 && rnd() < dt) this.ignite(ex, ez, 0.8, 1);
        if (D.efire >= 1) { if (D.fuel >= 2) this.tankFire(c); else if (D.efire >= 1.25) { V.burnOut(c); continue; } }
        this.inside(c, dt, D.efire * 4);
      }
      // the tank on fire: a few seconds, then it goes
      if (D.tfire > 0) {
        D.tfire += dt; const [tx, tz] = tankAt(c), y = (c.y || 0) + 0.3;
        if (near) for (let i = 0; i < 4; i++) if (rnd() < dt * 45) this.flames.emit(tx + (rnd() - 0.5) * m.W * 0.8, y + rnd() * 0.3, tz + (rnd() - 0.5) * 1.2, (rnd() - 0.5) * 0.6, 1.4 + rnd() * 1.4, (rnd() - 0.5) * 0.6, 0.5 + rnd() * 0.4, 0.5, 1.4 + D.tfire * 0.15, [1, 0.9, 0.55], 0.9);
        fire(tx, y + 1, tz, 1.4);
        if (rnd() < dt * 2) this.ignite(tx, tz, 1.2, 1);
        this.inside(c, dt, 10);
        if (D.tfire >= D.fuse) { V.explode(c); continue; }
      }
      // the people in a car on fire get out (those who can)
      if ((D.efire > 0.15 || D.tfire > 0) && c.occ && !c.occ.player && !c.occ.dead && c.occ.pd && !c.occ.leaving && V.npcExit && Math.hypot(c.vx || 0, c.vz || 0) < 3) { c.wasAi = false; V.npcExit(c, true); }
      // what you see: steam from the grille, smoke from under the bonnet, black when it's dead
      if (near) {
        const [ex, ez] = bayAt(c), y = (c.y || 0) + m.cab.belt * 0.9, s = Math.sin(c.a), co = Math.cos(c.a);
        const steam = D.radiator > 20 && D.coolant > 0 ? (0.3 + 0.7 * (D.radiator / 100)) * (runs ? 1 : 0.4) + Math.max(0, D.temp - 0.85) * 3 : 0;
        if (steam > 0 && rnd() < dt * 14 * Math.min(1.5, steam)) this.smoke.emit(ex + s * 0.6, y - 0.15, ez + co * 0.6, s * 0.6 + c.vx * 0.3, 0.9 + rnd() * 0.5, co * 0.6 + c.vz * 0.3, 1.1 + rnd() * 0.6, 0.35, 1.6, [0.92, 0.92, 0.9], 0.38);
        const sm = smooth(35, 100, D.engine);
        if (sm > 0 && rnd() < dt * (4 + 14 * sm)) { const g = 0.62 - 0.5 * sm; this.smoke.emit(ex + (rnd() - 0.5) * 0.5, y, ez + (rnd() - 0.5) * 0.5, c.vx * 0.3, 1 + rnd() * 0.6, c.vz * 0.3, 1.6 + sm * 1.4, 0.4, 1.4 + sm * 1.6, [g, g * 0.97, g * 0.94], 0.3 + 0.35 * sm); }
      }
      c.health = c.wreck ? 0 : Math.max(26, 100 - D.engine * 0.45 - Math.min(80, D.body) * 0.25);
      if (D.engine < 35 && D.radiator < 20 && D.hole <= 0 && !D.efire && !D.tfire && D.temp < 0.6 && !c.by) this.active.delete(c);
    }
    // the pools: they spread, dry slowly, and burn along
    let n = 0; const M = this._m, col = this._c;
    for (let i = this.pud.length - 1; i >= 0; i--) {
      const q = this.pud[i]; q.age += dt;
      if (q.burn) {
        if (!q.told) { q.told = true; ALIGHT(q.x, q.z, q.L); }
        q.bt += dt; q.L -= dt * (0.2 + q.L * 0.05);
        const near = !P || Math.abs(q.x - P.x) + Math.abs(q.z - P.z) < 220;
        if (near && rnd() < dt * (10 + 22 * q.r)) this.flames.emit(q.x + (rnd() - 0.5) * q.r * 1.4, q.y + 0.05, q.z + (rnd() - 0.5) * q.r * 1.4, 0, 1 + rnd() * 0.8, 0, 0.4 + rnd() * 0.35, 0.3, 0.6 + q.r * 0.7, [1, 0.85, 0.45], 0.75);
        if (near && rnd() < dt * 2.5) this.smoke.emit(q.x, q.y + 1.2, q.z, 0, 1.4, 0, 2.4, 0.6, 2.4, [0.1, 0.09, 0.09], 0.35);
        fire(q.x, q.y + 0.6, q.z, 0.5 + q.r * 0.4);
        // it runs along the trail
        if (q.bt > 0.12) for (const o of this.pud) if (!o.burn && Math.hypot(o.x - q.x, o.z - q.z) < q.r + o.r + 0.35) { o.burn = true; o.bt = 0; }
        // and reaches cars: a leaking tank catches; a sound one sitting over a big fire heats up until it does
        if (q.bt > 0.2) for (const c of V.all()) {
          if (c.wreck || c.hidden || !c.m || Math.abs(c.x - q.x) > 4 || Math.abs(c.z - q.z) > 4) continue;
          const [tx, tz] = tankAt(c), d = Math.hypot(tx - q.x, tz - q.z); if (d > q.r + 0.9) continue;
          const D = dmgOf(c); this.touch(c);
          if (D.hole > 0 && D.fuel > 0.5) this.tankFire(c);
          else if ((D.heat += dt * q.r) > 7) { if (D.fuel >= 2) this.tankFire(c); else this.engineFire(c); }
        }
        // you, standing in it
        for (const h of V.crew) { const P = h.player.pos; if (!h._car && !h.ride && Math.hypot(P.x - q.x, P.z - q.z) < q.r + 0.15 && h.life && (h.burnT = (h.burnT || 0) - dt) <= 0) { h.burnT = 0.3; h.life.damage(7, { point: P.clone().setY(P.y + 0.4), dir: new THREE.Vector3(0, 1, 0), force: 0, cause: "fire" }); } }
        if (V.peds && rnd() < dt * 0.5) V.peds.alarm(q.x, q.z, 18);
      } else q.L -= dt * 0.004 * (1 + q.L);
      if (q.L <= 0.04 || q.age > 240) { this.pud.splice(i, 1); continue; }
      q.r = clamp(0.2 + Math.sqrt(q.L) * 0.48, 0.2, 1.8);
      if (n < this.PN) { M.makeScale(q.r, 1, q.r * 0.86).setPosition(q.x, q.y + 0.035, q.z); this.pudMesh.setMatrixAt(n, M); this.pudMesh.setColorAt(n, q.burn ? col.setRGB(0.05, 0.035, 0.025) : col.setRGB(0.09, 0.08, 0.06)); n++; }
    }
    this.pudMesh.count = n; if (n) { this.pudMesh.instanceMatrix.needsUpdate = true; if (this.pudMesh.instanceColor) this.pudMesh.instanceColor.needsUpdate = true; }
    this.flames.update(dt); this.smoke.update(dt); this.bitsUpdate(dt);
    this.glow(best, bx, by, bz);
  }
  // you, sat in a car that's burning: get out
  inside(c, dt, per) {
    for (const h of this.V.crew) {
      if ((c.by !== h && !(h.ride && h.ride.c === c)) || !h.life || (h.burnT = (h.burnT || 0) - dt) > 0) continue;
      h.burnT = 0.5; h.life.damage(per, { point: h.player.pos.clone().setY(h.player.pos.y + 1), dir: new THREE.Vector3(0, 1, 0), force: 0, cause: "fire" });
    }
  }
}
const S2 = (m) => m.track / 2;
