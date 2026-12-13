/* Explosions, with their own particle pools (the gun effects' small pool can't hold a fireball).
   A blast is staged over a few seconds rather than one frame of sprites:
   - a white-hot core flash and a light that lights the street, flickering down
   - a fireball that punches out, slows, billows and rolls upward, cooling white > yellow > orange > red
   - dark smoke that follows it out and up, then a column that keeps rising for a while
   - a shockwave ring racing across the ground and a skirt of dust kicked out with it
   - sparks and slow embers, and one to three secondary pops (fuel, tyres) a moment later
   Debris chunks (vehicles.js) can ask for a burning trail. */
import * as THREE from "three";

function tex(draw, n = 64) { const c = document.createElement("canvas"); c.width = c.height = n; draw(c.getContext("2d"), n); const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t; }
const fireTex = () => tex((g, n) => {
  const r = n / 2;
  for (let i = 0; i < 7; i++) {
    const x = r + (Math.random() - 0.5) * r * 0.5, y = r + (Math.random() - 0.5) * r * 0.5, rr = r * (0.45 + Math.random() * 0.4), gr = g.createRadialGradient(x, y, 0, x, y, rr);
    gr.addColorStop(0, "rgba(255,255,255,.9)"); gr.addColorStop(0.45, "rgba(255,255,255,.45)"); gr.addColorStop(1, "rgba(255,255,255,0)"); g.fillStyle = gr; g.fillRect(0, 0, n, n);
  }
});
const smokeTex = () => tex((g, n) => {
  const r = n / 2;
  for (let i = 0; i < 12; i++) {
    const x = r + (Math.random() - 0.5) * r * 0.8, y = r + (Math.random() - 0.5) * r * 0.8, rr = r * (0.3 + Math.random() * 0.35), gr = g.createRadialGradient(x, y, 0, x, y, rr);
    gr.addColorStop(0, "rgba(255,255,255,.55)"); gr.addColorStop(1, "rgba(255,255,255,0)"); g.fillStyle = gr; g.fillRect(0, 0, n, n);
  }
});
const ringTex = () => tex((g, n) => {
  const r = n / 2, gr = g.createRadialGradient(r, r, r * 0.6, r, r, r);
  gr.addColorStop(0, "rgba(255,255,255,0)"); gr.addColorStop(0.7, "rgba(255,255,255,.8)"); gr.addColorStop(1, "rgba(255,255,255,0)"); g.fillStyle = gr; g.fillRect(0, 0, n, n);
}, 128);

const FIRE = [new THREE.Color(0xfff6d8), new THREE.Color(0xffc24a), new THREE.Color(0xff6a1a), new THREE.Color(0x7a1e0a)];
const _c = new THREE.Color(), _v = new THREE.Vector3();
const rnd = (a, b) => a + Math.random() * (b - a);

export class Boom {
  constructor(scene, world) {
    this.scene = scene; this.world = world;
    const ft = fireTex(), st = smokeTex();
    const pool = (n, make) => Array.from({ length: n }, () => { const s = make(); s.visible = false; s.frustumCulled = false; scene.add(s); return { s, life: 0, max: 1, delay: 0, v: new THREE.Vector3(), s0: 1, s1: 2, a: 1, drag: 1, lift: 0, spin: 0, c0: new THREE.Color(), c1: new THREE.Color() }; });
    this.fire = pool(56, () => new THREE.Sprite(new THREE.SpriteMaterial({ map: ft, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false })));
    this.smoke = pool(90, () => new THREE.Sprite(new THREE.SpriteMaterial({ map: st, transparent: true, depthWrite: false })));
    this.fi = 0; this.si = 0;
    // the shockwave: a flat ring on the ground
    this.ring = new THREE.Mesh(new THREE.PlaneGeometry(2, 2).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ map: ringTex(), transparent: true, depthWrite: false, opacity: 0, color: 0xffe2b0, toneMapped: false }));
    this.ring.visible = false; this.ring.renderOrder = 3; scene.add(this.ring); this.ringT = 0; this.ringR = 10;
    // the core flash
    this.core = new THREE.Sprite(new THREE.SpriteMaterial({ map: ft, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false, color: 0xfff8e8 }));
    this.core.visible = false; scene.add(this.core); this.coreT = 0;
    // sparks and embers
    const N = 220, g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.BufferAttribute(new Float32Array(N * 3).fill(-999), 3));
    g.setAttribute("color", new THREE.BufferAttribute(new Float32Array(N * 3), 3));
    this.pts = new THREE.Points(g, new THREE.PointsMaterial({ size: 0.11, vertexColors: true, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false }));
    this.pts.frustumCulled = false; scene.add(this.pts);
    this.sp = Array.from({ length: N }, () => ({ p: new THREE.Vector3(0, -999, 0), v: new THREE.Vector3(), life: 0, max: 1, ember: false, c: new THREE.Color() })); this.pi = 0;
    // the light: one, made up front (no shader rebuild mid-game)
    this.light = new THREE.PointLight(0xffa050, 0, 45, 1.4); scene.add(this.light); this.lightT = 0; this.lightMax = 0;
    this.columns = []; this.pending = [];
  }

  // a fire particle: pos, velocity, size from/to, life, drag, buoyancy
  flame(p, v, s0, s1, life, delay = 0, drag = 3.5, lift = 2.2) {
    const P = this.fire[this.fi++ % this.fire.length];
    P.s.position.copy(p); P.v.copy(v); P.s0 = s0; P.s1 = s1; P.max = life; P.life = 0; P.delay = delay; P.drag = drag; P.lift = lift; P.spin = rnd(-1.5, 1.5);
    P.s.material.rotation = Math.random() * 6.28; P.s.visible = false; P.on = true;
  }
  puff(p, v, s0, s1, life, col, a = 0.85, delay = 0, drag = 1.6, lift = 1.2) {
    const P = this.smoke[this.si++ % this.smoke.length];
    P.s.position.copy(p); P.v.copy(v); P.s0 = s0; P.s1 = s1; P.max = life; P.life = 0; P.delay = delay; P.drag = drag; P.lift = lift; P.a = a; P.spin = rnd(-0.6, 0.6);
    P.c0.set(col); P.c1.set(col).multiplyScalar(1.5); P.s.material.rotation = Math.random() * 6.28; P.s.visible = false; P.on = true;
  }
  spark(p, v, life, col, ember = false) {
    const s = this.sp[this.pi++ % this.sp.length]; s.p.copy(p); s.v.copy(v); s.life = s.max = life; s.c.set(col); s.ember = ember;
  }

  blast(at, size = 1, o = {}) {
    const S = size, gy = this.world.heightAt(at.x, at.z);
    // core flash and light
    this.core.position.copy(at).setY(at.y + 0.6); this.core.visible = true; this.coreT = 0.16; this.coreS = 7 * S;
    this.light.position.copy(at).setY(at.y + 1.6); this.lightMax = Math.max(this.lightT > 0 ? this.light.intensity : 0, 26 * S); this.lightT = 0.9;
    // fireball: punches out, drags to a stop, rolls up
    const nf = Math.round(16 * Math.min(1.6, S));
    for (let i = 0; i < nf; i++) {
      _v.set(rnd(-1, 1), rnd(-0.2, 1), rnd(-1, 1)).normalize();
      const sp = rnd(3, 9) * Math.sqrt(S);
      this.flame(at.clone().addScaledVector(_v, rnd(0, 0.6) * S), _v.clone().multiplyScalar(sp).add(new THREE.Vector3(0, rnd(1.5, 4), 0)), rnd(1.2, 2.2) * S, rnd(3.5, 6) * S, rnd(0.55, 1.15), rnd(0, 0.08), 4.2, rnd(2, 4));
    }
    // a tall lick straight up
    for (let i = 0; i < 4; i++) this.flame(at.clone().add(new THREE.Vector3(rnd(-0.4, 0.4), 0.3 + i * 0.5, rnd(-0.4, 0.4))), new THREE.Vector3(rnd(-1, 1), rnd(7, 11) * Math.sqrt(S), rnd(-1, 1)), 1.4 * S, 4 * S, rnd(0.7, 1.0), 0.03 * i, 2.5, 3);
    // smoke: right behind the fire, out and up, dark and heavy
    for (let i = 0; i < Math.round(18 * Math.min(1.6, S)); i++) {
      _v.set(rnd(-1, 1), rnd(0, 1), rnd(-1, 1)).normalize();
      this.puff(at.clone().addScaledVector(_v, rnd(0.3, 1.4) * S).setY(at.y + rnd(0.5, 2.5) * S), _v.clone().multiplyScalar(rnd(1.5, 4.5) * Math.sqrt(S)).add(new THREE.Vector3(0, rnd(2, 4.5), 0)),
        rnd(2.5, 4) * S, rnd(7, 11) * S, rnd(3.5, 6.5), i % 3 ? 0x1b1917 : 0x2c2825, rnd(0.7, 0.9), rnd(0.12, 0.45), 1.3, rnd(1.2, 2));
    }
    // dust skirt along the ground, racing out with the shockwave
    for (let i = 0; i < 14; i++) {
      const a = (i / 14) * 6.283 + rnd(-0.2, 0.2), d = new THREE.Vector3(Math.cos(a), 0, Math.sin(a));
      this.puff(new THREE.Vector3(at.x + d.x * 0.8, gy + 0.4, at.z + d.z * 0.8), d.multiplyScalar(rnd(9, 15) * Math.sqrt(S)).setY(rnd(0.3, 1.2)), 1.6 * S, 4.5 * S, rnd(1.2, 2), 0x9c9184, 0.5, 0, 3.2, 0.4);
    }
    this.ring.position.set(at.x, gy + 0.08, at.z); this.ring.visible = true; this.ringT = 0.5; this.ringR = 13 * S;
    // sparks and embers
    for (let i = 0; i < 90 * Math.min(1.5, S); i++) { _v.set(rnd(-1, 1), rnd(-0.1, 1.2), rnd(-1, 1)).normalize().multiplyScalar(rnd(6, 20) * Math.sqrt(S)); this.spark(at, _v, rnd(0.5, 1.4), Math.random() < 0.5 ? 0xffd070 : 0xff8a30); }
    for (let i = 0; i < 40 * Math.min(1.5, S); i++) { _v.set(rnd(-1, 1), rnd(0.5, 1.5), rnd(-1, 1)).multiplyScalar(rnd(1, 4)); this.spark(at.clone().add(new THREE.Vector3(rnd(-1, 1), rnd(0, 1.5), rnd(-1, 1)).multiplyScalar(S)), _v, rnd(2, 4), 0xff7a28, true); }
    // the column keeps going
    this.columns.push({ at: at.clone().setY(gy + 1), t: 7 * S, max: 7 * S, cd: 0, S });
    if (this.columns.length > 6) this.columns.shift();
    // secondary pops: fuel, tyres
    if (!o.small) { const n = 1 + ((Math.random() * (S > 1.2 ? 3 : 2)) | 0); for (let i = 0; i < n; i++) this.pending.push({ t: rnd(0.15, 0.8), at: at.clone().add(new THREE.Vector3(rnd(-1.6, 1.6), rnd(0, 0.8), rnd(-1.6, 1.6)).multiplyScalar(S)), S: S * rnd(0.3, 0.5), cb: o.onPop }); }
  }
  // a small one (the secondary pops)
  pop(at, S) {
    this.lightMax = Math.max(this.light.intensity, 12 * S + 6); this.lightT = Math.max(this.lightT, 0.35); this.light.position.copy(at);
    for (let i = 0; i < 6; i++) { _v.set(rnd(-1, 1), rnd(0, 1), rnd(-1, 1)).normalize(); this.flame(at.clone(), _v.clone().multiplyScalar(rnd(2, 6)).setY(rnd(1, 4)), 1 * S + 0.5, 3.5 * S + 1.5, rnd(0.4, 0.8), 0, 4, 3); }
    for (let i = 0; i < 4; i++) this.puff(at.clone().setY(at.y + 0.6), new THREE.Vector3(rnd(-1, 1), rnd(2, 4), rnd(-1, 1)), 1.5, 5, rnd(2.5, 4), 0x1e1b19, 0.75, 0.1);
    for (let i = 0; i < 24; i++) { _v.set(rnd(-1, 1), rnd(0, 1.2), rnd(-1, 1)).normalize().multiplyScalar(rnd(4, 11)); this.spark(at, _v, rnd(0.4, 1), 0xffc060); }
  }
  // a burning chunk's trail (vehicles.js debris)
  trail(p, hot) {
    if (hot) this.flame(p.clone(), new THREE.Vector3(0, 0.5, 0), 0.5, 1.2, 0.35, 0, 2, 1);
    this.puff(p.clone(), new THREE.Vector3(0, 0.6, 0), 0.5, 1.8, 1.4, 0x1d1b19, 0.55, 0, 1.5, 0.6);
  }

  update(dt) {
    if (dt <= 0) return;
    // the core and the light
    if (this.coreT > 0) { this.coreT -= dt; const k = Math.max(0, this.coreT / 0.16); this.core.material.opacity = k; this.core.scale.setScalar(this.coreS * (1.4 - k * 0.6)); if (this.coreT <= 0) this.core.visible = false; }
    if (this.lightT > 0) { this.lightT -= dt; const k = Math.max(0, this.lightT / 0.9); this.light.intensity = this.lightMax * k * k * (0.8 + 0.2 * Math.sin(performance.now() / 23)); if (this.lightT <= 0) this.light.intensity = 0; }
    // the shockwave
    if (this.ringT > 0) { this.ringT -= dt; const k = 1 - Math.max(0, this.ringT / 0.5), e = 1 - Math.pow(1 - k, 3); this.ring.scale.setScalar(0.5 + this.ringR * e); this.ring.material.opacity = 0.55 * (1 - k); if (this.ringT <= 0) this.ring.visible = false; }
    // fire: cools as it goes
    for (const P of this.fire) {
      if (!P.on) continue;
      if (P.delay > 0) { P.delay -= dt; continue; }
      P.life += dt; const k = P.life / P.max; if (k >= 1) { P.on = false; P.s.visible = false; continue; }
      P.s.visible = true;
      P.v.multiplyScalar(Math.exp(-P.drag * dt)); P.v.y += P.lift * dt; P.s.position.addScaledVector(P.v, dt);
      const t = Math.min(2.999, k * 3.2), i = t | 0; _c.copy(FIRE[i]).lerp(FIRE[i + 1], t - i);
      P.s.material.color.copy(_c); P.s.material.opacity = Math.min(1, (1 - k) * 1.6) * Math.min(1, P.life * 25);
      P.s.material.rotation += P.spin * dt; P.s.scale.setScalar(P.s0 + (P.s1 - P.s0) * (1 - Math.pow(1 - k, 2)));
    }
    // smoke: darkens in, rises, spreads, thins
    for (const P of this.smoke) {
      if (!P.on) continue;
      if (P.delay > 0) { P.delay -= dt; continue; }
      P.life += dt; const k = P.life / P.max; if (k >= 1) { P.on = false; P.s.visible = false; continue; }
      P.s.visible = true;
      P.v.multiplyScalar(Math.exp(-P.drag * dt)); P.v.y += P.lift * dt; P.s.position.addScaledVector(P.v, dt);
      P.s.material.color.copy(P.c0).lerp(P.c1, k); P.s.material.opacity = P.a * Math.min(1, k * 6) * (1 - k) * (1 - k * 0.3);
      P.s.material.rotation += P.spin * dt; P.s.scale.setScalar(P.s0 + (P.s1 - P.s0) * Math.sqrt(k));
    }
    // sparks and embers (only upload GPU buffers when at least one spark is active)
    let spDirty = false;
    const pa = this.pts.geometry.attributes.position, ca = this.pts.geometry.attributes.color;
    for (let i = 0; i < this.sp.length; i++) {
      const s = this.sp[i];
      if (s.life > 0) {
        spDirty = true;
        s.life -= dt;
        if (s.ember) { s.v.multiplyScalar(Math.exp(-1.2 * dt)); s.v.y += 0.6 * dt; s.v.x += Math.sin(s.life * 7 + i) * dt; }
        else { s.v.y -= 9.8 * dt; s.v.multiplyScalar(Math.exp(-0.6 * dt)); }
        s.p.addScaledVector(s.v, dt);
        if (!s.ember) { const g = this.world.heightAt(s.p.x, s.p.z); if (s.p.y < g) { s.p.y = g; s.v.y *= -0.3; s.v.x *= 0.5; s.v.z *= 0.5; } }
        if (s.life <= 0) s.p.y = -999;
        const f = Math.max(0, Math.min(1, s.life / s.max * 2)) * (s.ember ? 0.5 + 0.5 * Math.sin(s.life * 30 + i) : 1);
        pa.setXYZ(i, s.p.x, s.p.y, s.p.z); ca.setXYZ(i, s.c.r * f, s.c.g * f, s.c.b * f);
      }
    }
    if (spDirty) pa.needsUpdate = ca.needsUpdate = true;
    // columns of smoke, fading
    for (let i = this.columns.length - 1; i >= 0; i--) {
      const C = this.columns[i]; C.t -= dt; if (C.t <= 0) { this.columns.splice(i, 1); continue; }
      if ((C.cd -= dt) > 0) continue;
      const k = C.t / C.max; C.cd = 0.09 + (1 - k) * 0.25;
      this.puff(C.at.clone().add(new THREE.Vector3(rnd(-0.8, 0.8), rnd(0, 1), rnd(-0.8, 0.8)).multiplyScalar(C.S)), new THREE.Vector3(rnd(-0.5, 0.5) + 0.6, rnd(3, 5) * (0.5 + k * 0.5), rnd(-0.5, 0.5)),
        2 * C.S, rnd(6, 9) * C.S, rnd(4, 6), 0x1d1b19, 0.55 * k + 0.15, 0, 0.6, 0.5);
      if (k > 0.7 && Math.random() < 0.5) this.flame(C.at.clone().add(new THREE.Vector3(rnd(-0.6, 0.6), rnd(-0.5, 0.3), rnd(-0.6, 0.6))), new THREE.Vector3(0, rnd(2, 4), 0), 1.2 * C.S, 2.4 * C.S, rnd(0.4, 0.7), 0, 1.5, 2);
    }
    // secondary pops
    for (let i = this.pending.length - 1; i >= 0; i--) { const q = this.pending[i]; if ((q.t -= dt) > 0) continue; this.pending.splice(i, 1); this.pop(q.at, q.S); if (q.cb) q.cb(q.at, q.S); }
  }
}
