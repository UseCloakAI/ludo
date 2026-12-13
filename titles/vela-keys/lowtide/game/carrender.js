/* Drawing the cars. Every car on the island (parked, in traffic, the police, yours) is drawn from here, once a
   frame, from its state: where it is, how its body sits on its springs, where its wheels are on the road.

   - Clean cars are instances: one batch per model for the body (paint per instance), one for its glass, one for all
     the wheels, one each for the brake lamps, the indicators and the police bars, one for the people at the wheel
     of the cars too far away for a real person. Each batch is packed every frame with only the cars in view and in
     range, so a car out of sight costs nothing.
   - A car that's been hit, or has a door open, gets its own body: the same model, subdivided so it can dent, with its
     own paint and glass and lamps. Dents are pushed in where the blow landed and in the direction it came from,
     crumpling, the paint scraped back to metal; glass near a hard hit shatters; lamps break. It never swaps to a
     cheaper car, and there's no limit on how many are hurt.
   - Wheels sit on the road under each corner and turn with the steering and the speed; the body rides above them. */
import * as THREE from "three";
import { MODELS, STYLE, buildModel, wheelGeometry, driverGeometry, bodyMaterial, glassMaterial, wheelMaterial, kitGeometry, partGeometry, PART_KINDS } from "./carmodels.js?v=dev";
let _seat, _seatM;
import { flat } from "./ps1.js?v=dev";
import { NIGHT } from "./nightlights.js?v=dev";

const faceLeft = new THREE.Quaternion(0,1,0,0);
const FINE = 0.3, NEAR = 32;   // NEAR: past this a car is drawn with its light model
const _m = new THREE.Matrix4(), _q = new THREE.Quaternion(), _e = new THREE.Euler(0, 0, 0, "YXZ"), _p = new THREE.Vector3(), _s = new THREE.Vector3(1, 1, 1), _v = new THREE.Vector3(), _c = new THREE.Color();
const _o = new THREE.Vector3(), _s2 = new THREE.Vector3(), _fr = new THREE.Frustum(), _pm = new THREE.Matrix4(), _sp = new THREE.Sphere(), _w = new THREE.Matrix4(), _l = new THREE.Matrix4();

// join baked geometries (same attributes) into one
function join(list) {
  const names = ["position", "color", "uv", "aPaint", "aGlow"], out = new THREE.BufferGeometry();
  for (const n of names) {
    if (!list[0].attributes[n]) continue;
    const size = list[0].attributes[n].itemSize, tot = list.reduce((a, g) => a + g.attributes[n].array.length, 0), arr = new Float32Array(tot); let o = 0;
    for (const g of list) { arr.set(g.attributes[n].array, o); o += g.attributes[n].array.length; }
    out.setAttribute(n, new THREE.BufferAttribute(arr, size));
  }
  out.computeVertexNormals(); out.computeBoundingSphere(); return out;
}
// a copy with its own position, colour, paint and glow (the things a dent, a scrape or a broken lamp change)
function own(g) {
  const out = new THREE.BufferGeometry();
  for (const n of ["position", "color", "uv", "aPaint", "aGlow", "normal"]) if (g.attributes[n]) out.setAttribute(n, g.attributes[n].clone());
  out.userData = { shell: g.userData.shell, ranges: g.userData.ranges.map(r=>({...r})), orig: g.attributes.position.array.slice() };
  out.boundingSphere = g.boundingSphere.clone(); return out;
}
const PRESS = /^(head|tail|sigF|grille|bumper|plate)/;
// the garage's lamp tints (multiplied into the headlamp lenses) and underglow colours
export const LAMP_TINT = { 1: [1, 0.84, 0.38], 2: [0.42, 0.44, 0.5] }, GLOW_COL = { 1: 0x30d8ff, 2: 0xff3060, 3: 0x60ff70, 4: 0xb050ff, 5: 0xffffff };
// does this car's garage work need a body of its own (anything the shared batch can't draw)?
export const ownBody = (c) => { const d = c.mods; if (!d) return false; if (d.kit || d.tint || d.lamps || d.glow) return true; for (const k in PART_KINDS) if (d[k]) return true; return false; };
// a little noise, the same for the same point (so shared corners move together and nothing cracks)
const hash = (x, y, z) => { const s = Math.sin(x * 127.1 + y * 311.7 + z * 74.7) * 43758.5453; return s - Math.floor(s); };

/* ---------------- a car of its own ---------------- */
const _triangle = new THREE.Triangle(), _closest = new THREE.Vector3();
const _panePoint = new THREE.Vector3(), _inverse = new THREE.Quaternion();
class Detail {
  constructor(fleet, c) {
    const m = c.m, G = buildModel(m, FINE);
    this.c = c; this.G = G; this.fleet = fleet;
    this.mat = bodyMaterial(false); this.mat.userData.u.uPaint.value.set(c.paint ?? 0xffffff);
    this.glassMat = fleet.glassMat;
    this.body = own(G.body); this.glass = own(G.glass); this.door = own(G.door); this.doorGlass = own(G.doorGlass); this.door2 = own(G.door2); this.doorGlass2 = own(G.doorGlass2);
    this.group = new THREE.Group(); this.group.matrixAutoUpdate = false;
    const bm = new THREE.Mesh(this.body, this.mat), gm = new THREE.Mesh(this.glass, this.glassMat);
    gm.renderOrder = 3;
    this.pivot = new THREE.Group(); this.pivot.position.copy(G.hinge);
    const dm = new THREE.Mesh(this.door, this.mat), dg = new THREE.Mesh(this.doorGlass, this.glassMat); dg.renderOrder = 3;
    dm.position.copy(G.hinge).negate(); dg.position.copy(G.hinge).negate();
    this.pivot.add(dm, dg);
    // the passenger's door, on its own hinge
    this.pivot2 = new THREE.Group(); this.pivot2.position.copy(G.hinge2);
    const dm2 = new THREE.Mesh(this.door2, this.mat), dg2 = new THREE.Mesh(this.doorGlass2, this.glassMat); dg2.renderOrder = 3;
    dm2.position.copy(G.hinge2).negate(); dg2.position.copy(G.hinge2).negate(); this.pivot2.add(dm2, dg2);
    this.group.add(bm, gm, this.pivot, this.pivot2);
    for (const o of [bm, gm, dm, dg, dm2, dg2]) o.frustumCulled = false;
    fleet.scene.add(this.group);
    this.lamps = { head0: true, head1: true, tail0: true, tail1: true, sigF0: true, sigF1: true };
    this.panes = G.glass.userData.ranges.map((r) => ({ ...r, ok: true }));
    this.doorPanes = G.doorGlass.userData.ranges.map((r) => ({ ...r, ok: true }));
    this.doorPanes2 = G.doorGlass2.userData.ranges.map((r) => ({ ...r, ok: true }));
    this.windows = [[this.panes,this.glass], [this.doorPanes,this.doorGlass,this.pivot],
      [this.doorPanes2,this.doorGlass2,this.pivot2]];
    this.shells = [this.body,this.door,this.door2];
    this.panels = {};
    for (const spec of G.panels) {
      const pivot = new THREE.Group();
      pivot.position.copy(spec.pivot);
      this.group.add(pivot);
      const mount = (geo, mat) => {
        const mesh = new THREE.Mesh(geo,mat);
        mesh.position.copy(spec.pivot).negate();
        mesh.frustumCulled = false;
        pivot.add(mesh);
        return mesh;
      };
      const shell = own(spec.body);
      mount(shell,this.mat);
      this.shells.push(shell);
      if (spec.glass) {
        const g = own(spec.glass);
        mount(g,c.mods?.tint ? fleet.tint(c.mods.tint) : this.glassMat).renderOrder=3;
        this.windows.push([g.userData.ranges.map(r=>({...r,ok:true})),g,pivot]);
      }
      let insert = null;
      if (spec.insert) {
        insert = new THREE.Mesh(spec.insert,this.mat);
        insert.visible = false;
        this.group.add(insert);
      }
      this.panels[spec.key] = {spec,pivot,insert,mount};
    }
    this.dirty = false; this.charred = false; this.gone = new Set(); this.knock = {};
    // the garage's work: a spoiler in the car's paint, tinted glass
    const mods = c.mods || {}, kit = kitGeometry(m, mods.kit);
    if (kit) { this.panels.trunk.mount(kit,this.mat); }
    for (const k in PART_KINDS) { const g = mods[k] ? partGeometry(m, k, mods[k]) : null; if (g && k === "hood") this.panels.hood.mount(g,this.mat); else if (g) { const pm = new THREE.Mesh(g, this.mat); pm.frustumCulled = false; this.group.add(pm); } }
    if (mods.tint) { const tm = fleet.tint(mods.tint); for (const g of [gm, dg, dg2]) g.material = tm; this.glassMat = tm; }
    // headlamp lenses: yellow or smoked
    if (mods.lamps) {
      const tc = LAMP_TINT[mods.lamps], col = this.body.attributes.color.array;
      if (tc) for (const r of this.body.userData.ranges) if (r.tag && /^head/.test(r.tag) && r.glow > 0.5) for (let i = r.start; i < r.start + r.count; i++) { col[i * 3] *= tc[0]; col[i * 3 + 1] *= tc[1]; col[i * 3 + 2] *= tc[2]; }
      this.body.attributes.color.needsUpdate = true;
    }
    // underglow: a soft coloured light on the road under the car (one quad, added, no depth write)
    if (mods.glow) {
      const hl = G.half[1], uc = new THREE.Color(GLOW_COL[mods.glow] || 0x40e0ff);
      const um = new THREE.MeshBasicMaterial({ color: uc, map: fleet.glowTex(), transparent: true, opacity: 0.85, blending: THREE.AdditiveBlending, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 });
      const q = new THREE.Mesh(new THREE.PlaneGeometry(m.W + 1.1, 2 * hl + 1.2).rotateX(-Math.PI / 2).translate(0, 0.03, 0), um);
      q.frustumCulled = false; q.renderOrder = 2; this.glow = q; this.group.add(q);
    }
  }
  set paint(v) { this.mat.userData.u.uPaint.value.set(v); }
  place(M, open, open2 = 0) {
    this.group.matrix.copy(M); this.group.matrixWorldNeedsUpdate = true; this.group.visible = true;
    for (const key in this.panels) {
      const {spec,pivot,insert} = this.panels[key];
      const t = this.c.panels?.[key]?.value || 0;
      pivot.rotation[spec.axis] = t*spec.angle;
      if (insert) insert.visible = t > .001;
    }
    this.pivot.rotation.y = -open * 1.15; this.pivot2.rotation.y = open2 * 1.15;
  }
  hide() { this.group.visible = false; }
  dispose(scene) { scene.remove(this.group); for (const g of this.shells) g.dispose(); for (const [,g] of this.windows) g.dispose(); this.mat.dispose(); if (this.glow) { this.glow.geometry.dispose(); this.glow.material.dispose(); } }
  /* a blow at p (car space), pushing along dir (car space, into the car), closing speed v (m/s), how hard
     relative to this car (k ~ the other mass over both). Returns what broke: { glass, lamps } */
  hit(p, dir, v, k = 0.5) {
    const out = { glass: 0, lamps: [], pops: [], parts: [] };
    if (v < 1.5) return out;
    const R = Math.min(1.45, 0.38 + v * 0.045), D = Math.min(0.5, (v - 1.2) * 0.034 * (0.6 + k * 0.8));
    const scrape = v > 3.5;
    this.dirty = true;
    for (const g of this.shells) {
      const P = g.attributes.position, A = P.array, O = g.userData.orig, S = g.userData.shell, col = g.attributes.color.array, pa = g.attributes.aPaint.array;
      let any = false;
      for (let i = 0; i < P.count; i++) {
        if (!S[i]) continue;
        const ox = O[i * 3], oy = O[i * 3 + 1], oz = O[i * 3 + 2];
        // distance from the blow, measured on the current (already dented) shape, but squashed vertically so dents spread along the panels
        const x = A[i * 3], y = A[i * 3 + 1], z = A[i * 3 + 2], dx = x - p.x, dy = (y - p.y) * 1.25, dz = z - p.z, d = Math.sqrt(dx * dx + dy * dy + dz * dz);
        if (d >= R) continue;
        const f = 1 - d / R, w = f * f * (3 - 2 * f), n = hash(ox, oy, oz), push = D * w * (0.75 + 0.5 * n);
        let nx = x + dir.x * push + (n - 0.5) * D * 0.35 * w, ny = y + dir.y * push + (hash(oz, ox, oy) - 0.5) * D * 0.5 * w, nz = z + dir.z * push + (hash(oy, oz, ox) - 0.5) * D * 0.35 * w;
        // never further than half a metre from where it was made (a car stays a car)
        const ex = nx - ox, ey = ny - oy, ez = nz - oz, el = Math.sqrt(ex * ex + ey * ey + ez * ez);
        if (el > 0.55) { const s = 0.55 / el; nx = ox + ex * s; ny = oy + ey * s; nz = oz + ez * s; }
        A[i * 3] = nx; A[i * 3 + 1] = Math.max(0.05, ny); A[i * 3 + 2] = nz; any = true;
        // the paint goes where it's hit hardest: bare metal showing
        if (scrape && w > 0.55 && pa[i] > 0.3 && hash(ox * 3.1, oy * 2.3, oz + v) < 0.55 + w * 0.3) { pa[i] = Math.max(0.15, pa[i] - 0.4 * w); const k2 = 0.62; col[i * 3] = col[i * 3] * (1 - w * 0.3) + k2 * w * 0.3; col[i * 3 + 1] = col[i * 3 + 1] * (1 - w * 0.3) + k2 * w * 0.3; col[i * 3 + 2] = col[i * 3 + 2] * (1 - w * 0.3) + (k2 + 0.02) * w * 0.3; }
      }
      if (any) { P.needsUpdate = true; g.attributes.color.needsUpdate = true; g.attributes.aPaint.needsUpdate = true; }
    }
    // lamps, grille, signals and trim press in with the panel they sit on (rigid: they shift as one piece)
    for (const r of this.body.userData.ranges) {
      if (!r.tag || !PRESS.test(r.tag) || this.gone.has("b" + r.start)) continue;
      const off = r.off || (r.off = [0, 0, 0]), cx = r.c[0] + off[0], cy = r.c[1] + off[1], cz = r.c[2] + off[2];
      const d = Math.sqrt((cx - p.x) ** 2 + ((cy - p.y) * 1.25) ** 2 + (cz - p.z) ** 2); if (d >= R) continue;
      const f = 1 - d / R, w = f * f * (3 - 2 * f), push = D * w * 0.85;
      let ex = off[0] + dir.x * push, ey = off[1] + dir.y * push, ez = off[2] + dir.z * push; const el = Math.hypot(ex, ey, ez);
      if (el > 0.45) { const q = 0.45 / el; ex *= q; ey *= q; ez *= q; }
      const dx = ex - off[0], dy = ey - off[1], dz = ez - off[2], A = this.body.attributes.position.array;
      for (let i = r.start; i < r.start + r.count; i++) { A[i * 3] += dx; A[i * 3 + 1] += dy; A[i * 3 + 2] += dz; }
      off[0] = ex; off[1] = ey; off[2] = ez; this.body.attributes.position.needsUpdate = true;
    }
    // glass near a hard hit goes
    if (v > 6.5) {
      for (const [list, g, pivot] of this.windows) for (const pn of list) {
        if (!pn.ok) continue; const d = this.paneDistance(p,g,pn,pivot);
        if (d < R * 1.1 || (v > 16 && d < R * 1.8)) { this.smash(g, pn); out.glass++; }
      }
    }
    // lamps
    if (v > 4) for (const r of this.body.userData.ranges) {
      if (!r.tag || !this.lamps[r.tag]) continue;
      const o = r.off || [0, 0, 0];
      if (Math.hypot(r.c[0] + o[0] - p.x, r.c[1] + o[1] - p.y, r.c[2] + o[2] - p.z) < 0.55 + v * 0.02) {
        this.lamps[r.tag] = false; for (const r2 of this.body.userData.ranges) if (r2.tag === r.tag) this.dark(r2); out.lamps.push(r.tag);
        // a hard enough hit knocks the lens out and it bursts (small shards, a puff of sparks)
        if (v > 8.5 || (this.knock[r.tag] = (this.knock[r.tag] || 0) + v) > 16) {
          const part = this.detach(r.tag); if (part) { part.burst = true; out.parts.push(part); out.pops.push(part.c.clone()); }
          if (v > 14) { const b = this.detach(r.tag.replace(/^head|^tail/, (m) => m + "B")); if (b) out.parts.push(b); }
        }
      }
    }
    // grille and bezels: crushed in by a frontal hit, torn off by a hard one
    if (v > 6) for (const tag of ["grille", "headB0", "headB1", "tailB0", "tailB1"]) {
      if (this.gone.has(tag)) continue;
      let rr = null; for (const r of this.body.userData.ranges) if (r.tag === tag) { rr = r; break; } if (!rr) continue;
      const o = rr.off || [0, 0, 0];
      if (Math.hypot(rr.c[0] + o[0] - p.x, (rr.c[1] + o[1] - p.y) * 1.2, rr.c[2] + o[2] - p.z) > 0.7 + v * 0.02) continue;
      this.knock[tag] = (this.knock[tag] || 0) + v;
      if (v > 13 || this.knock[tag] > 26) { const part = this.detach(tag); if (part) { part.burst = tag === "grille"; out.parts.push(part); if (tag === "grille") out.pops.push(part.c.clone()); } }
    }
    // parts that come off: a bumper (and the plate on it) under one hard hit or enough knocks, a mirror on a swipe
    if (v > 5) {
      const zh = this.G.half[1];
      for (const tag of ["bumperF", "bumperR"]) {
        if (this.gone.has(tag)) continue;
        const d = tag === "bumperF" ? zh - p.z : p.z + zh; if (d > 1.0) continue;
        this.knock[tag] = (this.knock[tag] || 0) + v * (1 - d);
        if (v > 17 || this.knock[tag] > 30) { const part = this.detach(tag); if (part) out.parts.push(part); }
      }
      if (v > 6 && Math.abs(p.x) > this.G.half[0] - 0.4 && Math.abs(p.z - this.c.m.cab.zf) < 1.1) { const part = this.detach("mirror", p); if (part) out.parts.push(part); }
    }
    return out;
  }
  /* a part knocked clean off: its triangles fold away to nothing on the car. Returns where it was (car space), its
     size and its colour, for the piece that falls to the road (or null if there's nothing left to come off) */
  detach(tag, near) {
    const ok = [];
    for (const [k, g] of [["b", this.body], ["d", this.door], ["e", this.door2]]) for (const r of g.userData.ranges) {
      if (r.tag !== tag || this.gone.has(k + r.start)) continue;
      if (near && Math.hypot(r.c[0] - near.x, r.c[1] - near.y, r.c[2] - near.z) > 1.3) continue;
      ok.push([k, g, r]);
    }
    if (!ok.length) return null;
    if (!near) this.gone.add(tag);
    const lo = [9, 9, 9], hi = [-9, -9, -9]; let col = null;
    for (const [k, g, r] of ok) {
      this.gone.add(k + r.start);
      const A = g.attributes.position.array, O = g.userData.orig;
      for (let i = r.start; i < r.start + r.count; i++) for (let j = 0; j < 3; j++) { const x = A[i * 3 + j]; if (x < lo[j]) lo[j] = x; if (x > hi[j]) hi[j] = x; }
      if (!col) { const C = g.attributes.color.array, pa = g.attributes.aPaint.array[r.start]; col = new THREE.Color(C[r.start * 3], C[r.start * 3 + 1], C[r.start * 3 + 2]); if (pa > 0.5) col.multiply(this.mat.userData.u.uPaint.value); }
      for (let i = r.start; i < r.start + r.count; i++) { A[i * 3] = r.c[0]; A[i * 3 + 1] = r.c[1]; A[i * 3 + 2] = r.c[2]; }
      g.attributes.position.needsUpdate = true;
    }
    if (tag==="mirror") {
      const side=near.x>0?1:-1;
      for (const [panes,g] of this.windows) for (const pane of panes)
        if (pane.ok && pane.tag==="lens" && side*pane.c[0]>0) this.smash(g,pane);
    }
    return { tag, c: new THREE.Vector3((lo[0] + hi[0]) / 2, (lo[1] + hi[1]) / 2, (lo[2] + hi[2]) / 2), size: [hi[0] - lo[0], hi[1] - lo[1], hi[2] - lo[2]], col };
  }
  // Test the actual pane in hinge space, including the corners of open windows.
  paneDistance(point, g, pn, pivot) {
    const p = _panePoint.copy(point);
    if (pivot) p.sub(pivot.position).applyQuaternion(_inverse.copy(pivot.quaternion).invert()).add(pivot.position);
    const a = g.attributes.position;
    let best = Infinity;
    for (let i=pn.start;i<pn.start+pn.count;i+=3) {
      _triangle.setFromAttributeAndIndices(a,i,i+1,i+2);
      best = Math.min(best,_triangle.closestPointToPoint(p,_closest).distanceToSquared(p));
    }
    return Math.sqrt(best);
  }
  smash(g, pn) {
    this.dirty = true;
    if (!pn.ok) return;
    if (!this.charred && !this.c.hidden) {
      const shards = this.fleet.shards ||= new SafetyGlass(this.fleet.scene);
      const pivot = this.windows.find(set=>set[1]===g)?.[2];
      shards.scatter(this.c,g,pn,pivot,this.fleet.matrix(this.c,_shardMatrix));
    }
    pn.ok = false; const A = g.attributes.position.array;
    for (let i = pn.start; i < pn.start + pn.count; i++) { A[i * 3] = pn.c[0]; A[i * 3 + 1] = pn.c[1]; A[i * 3 + 2] = pn.c[2]; }
    g.attributes.position.needsUpdate = true;
  }
  dark(r) {
    const gl = this.body.attributes.aGlow.array, col = this.body.attributes.color.array;
    for (let i = r.start; i < r.start + r.count; i++) { gl[i] = 0; col[i * 3] *= 0.25; col[i * 3 + 1] *= 0.25; col[i * 3 + 2] *= 0.25; }
    this.body.attributes.aGlow.needsUpdate = true; this.body.attributes.color.needsUpdate = true;
  }
  // burnt out: black, no glass, no lamps
  char() {
    if (this.charred) return; this.charred = true;
    this.mat.color.setRGB(0.13, 0.12, 0.11); this.mat.userData.u.uGlow.value = 0;
    for (const [list,g] of this.windows) for (const pn of list) if (pn.ok) this.smash(g,pn);
    for (const k in this.lamps) this.lamps[k] = false;
  }
  // a hurt car's paint dulls a little (soot, dirt), not a different car
  tint(k) { this.mat.color.setScalar(0.55 + 0.45 * k); }
}

const _shardMatrix = new THREE.Matrix4();
// A single reusable shard buffer for the entire fleet. Allocate it only on
// the first break, and stop updating it as soon as the last shard settles.
class SafetyGlass {
  constructor(scene) {
    this.pool = Array.from({length:96},()=>({p:new THREE.Vector3(),v:new THREE.Vector3(),life:0}));
    this.cursor = 0;
    const geo = new THREE.BufferGeometry();
    this.positions = new THREE.BufferAttribute(new Float32Array(this.pool.length*9),3);
    geo.setAttribute("position",this.positions.setUsage(THREE.DynamicDrawUsage));
    this.mesh = new THREE.Mesh(geo,new THREE.MeshBasicMaterial({
      color:0xbce3ed,side:THREE.DoubleSide,transparent:true,opacity:.72,depthWrite:false,forceSinglePass:true
    }));
    this.mesh.frustumCulled=false;
    this.mesh.visible=false;
    this.mesh.renderOrder=4;
    scene.add(this.mesh);
  }
  scatter(c,g,pn,pivot,matrix) {
    const count=pn.tag==="lens"?4:14;
    for (let i=0;i<count;i++) {
      const s=this.pool[this.cursor++ % this.pool.length];
      s.p.fromBufferAttribute(g.attributes.position,pn.start+i%pn.count);
      s.p.lerp(_panePoint.fromArray(pn.c),Math.random());
      if (pivot) s.p.sub(pivot.position).applyQuaternion(pivot.quaternion).add(pivot.position);
      s.p.applyMatrix4(matrix);
      s.v.set((c.vx||0)*.45+Math.random()*5-2.5,Math.random()*3,(c.vz||0)*.45+Math.random()*5-2.5);
      s.floor=c.y||0;
      s.life=.48+Math.random()*.48;
      s.size=.02+Math.random()*.04;
    }
    this.mesh.visible=true;
  }
  tick(dt) {
    if (!this.mesh.visible) return;
    let n=0;
    for (const s of this.pool) {
      if (s.life<=0 || (s.life-=dt)<=0) continue;
      s.v.y-=dt*9.81;
      s.p.addScaledVector(s.v,dt);
      const {x,y,z}=s.p;
      if (y<s.floor) { s.life=0; continue; }
      const a=s.life*23, r=s.size*Math.min(1,s.life*6);
      this.positions.setXYZ(n++,x,y,z);
      this.positions.setXYZ(n++,x+r*Math.sin(a),y+r*.45,z+r*Math.cos(a));
      this.positions.setXYZ(n++,x-r*.5,y-r*Math.cos(a),z+r*.35);
    }
    this.mesh.visible=n>0;
    this.mesh.geometry.setDrawRange(0,n);
    this.positions.needsUpdate=true;
  }
}

/* ---------------- the fleet ---------------- */
export class Fleet {
  constructor(scene, opts = {}) {
    this.scene = scene; this.range = opts.range || 260; this.t = 0; this.details = new Set();
    this.glassMat = glassMaterial();
    const inst = (geo, mat, n, order = 0) => { const im = new THREE.InstancedMesh(geo, mat, n); im.frustumCulled = false; im.count = 0; im.instanceMatrix.setUsage(THREE.DynamicDrawUsage); im.renderOrder = order; scene.add(im); return im; };
    this.inst = inst;
    this.batches = MODELS.map((m) => {
      // two looks a model: the whole car up close, a lighter one (same outline, fewer faces, no cabin) past NEAR m
      const G = buildModel(m, 0), body = join([G.body, G.door, G.door2, ...G.panels.map(p=>p.body)]), glass = join([G.glass, G.doorGlass, G.doorGlass2, ...G.panels.map(p=>p.glass).filter(Boolean)]);
      const F = buildModel(m, 0, 1), bodyF = join([F.body, F.door, F.door2, ...F.panels.map(p=>p.body)]), glassF = join([F.glass, F.doorGlass, F.doorGlass2, ...F.panels.map(p=>p.glass).filter(Boolean)]);
      const bm = bodyMaterial(true);
      const b = { m, G, cap: 32, capF: 32, body: inst(body, bm, 32), glass: inst(glass, this.glassMat, 32, 3), bodyF: inst(bodyF, bm, 32), glassF: inst(glassF, this.glassMat, 32, 3), n: 0, nF: 0 };
      for (const k of ["body", "bodyF"]) { b[k].setColorAt(0, _c.set(0xffffff)); b[k].instanceColor.setUsage(THREE.DynamicDrawUsage); }
      return b;
    });
    this.byId = Object.fromEntries(this.batches.map((b) => [b.m.id, b]));
    // wheels: four a car, one batch per kind of wheel
    const wm = wheelMaterial();
    this.wheelSets = {}; for (const m of MODELS) { const st = (STYLE[m.id] || {}).wheel || "alloy"; if (!this.wheelSets[st]) this.wheelSets[st] = { im: inst(wheelGeometry(st), wm, 4 * 128), n: 0 }; }
    if (!this.wheelSets.alloy) this.wheelSets.alloy = { im: inst(wheelGeometry("alloy"), wm, 4 * 128), n: 0 };
    this.wheels = this.wheelSets.alloy.im;
    this.wheelOf = Object.fromEntries(MODELS.map((m) => [m.id, this.wheelSets[(STYLE[m.id] || {}).wheel || "alloy"]]));
    // headlights at night: the light they throw lands on things through nightlights.js (no cones, no decals)
    this.nf = 0; this.player = null;
    // lamps that change: the brake lamps (dim, bright when braking), the indicators, the police lights
    const B = (o) => new THREE.MeshBasicMaterial(o), box = new THREE.BoxGeometry(1, 1, 1);
    this.brakes = inst(box, B({ color: 0xffffff }), 2 * 256); this.brakes.setColorAt(0, _c.set(0xffffff)); this.brakes.instanceColor.setUsage(THREE.DynamicDrawUsage);
    this.inds = inst(box, B({ color: 0xffa020 }), 4 * 96);
    this.barR = inst(box, B({ color: 0xff2030 }), 24); this.barB = inst(box, B({ color: 0x2060ff }), 24);
    // the people at the wheel of the cars too far for a real one
    const dmat = bodyMaterial(true); _seat = new THREE.Matrix4(); _seatM = new THREE.Matrix4();
    this.dummies = MODELS.map((m) => { const im = inst(driverGeometry(m), dmat, 24); im.setColorAt(0, _c.set(0xffffff)); im.instanceColor.setUsage(THREE.DynamicDrawUsage); return { m, im, n: 0, cap: 24 }; });
    this.dummyBy = Object.fromEntries(this.dummies.map((d) => [d.m.id, d]));
    // instanced soft-edged dark contact shadow beneath every car (1 draw call, flat no-snap)
    let shTex = null;
    if (typeof document !== "undefined") {
      const sc = document.createElement("canvas"); sc.width = sc.height = 64;
      const sg = sc.getContext && sc.getContext("2d");
      if (sg) {
        const gr = sg.createRadialGradient(32, 32, 8, 32, 32, 31);
        gr.addColorStop(0, "rgba(0,0,0,0.72)"); gr.addColorStop(0.68, "rgba(0,0,0,0.52)"); gr.addColorStop(1, "rgba(0,0,0,0)");
        sg.fillStyle = gr; sg.fillRect(0, 0, 64, 64);
        shTex = new THREE.CanvasTexture(sc); shTex.magFilter = THREE.NearestFilter;
      }
    }
    const shMat = new THREE.MeshBasicMaterial({ color: 0x05070a, map: shTex, transparent: true, opacity: 0.72, depthWrite: false, ...flat(-2) });
    this.shadows = inst(new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2), shMat, 256, 1);
    this.meshes = this.meshList();
  }
  meshList() { return [...this.batches.flatMap((b) => [b.body, b.glass, b.bodyF, b.glassF]), ...Object.values(this.wheelSets).map((w) => w.im), this.shadows, this.brakes, this.inds, this.barR, this.barB, ...this.dummies.map((d) => d.im)]; }
  setNight(nf) {
    this.nf = nf || 0;
    const g = 0.55 + 1.15 * Math.max(0, Math.min(1, nf || 0));
    for (const b of this.batches) if (b.body.material.userData.u) b.body.material.userData.u.uGlow.value = g;
    for (const d of this.details) if (!d.charred && d.mat.userData.u) d.mat.userData.u.uGlow.value = g;
  }
  // grow a batch that's run out of room (rare: lots of one model in view)
  grow(b, key, cap2) {
    const old = b[key], im = this.inst(old.geometry, old.material, cap2, old.renderOrder);
    const prev = (key === "bodyF" || key === "glassF" ? b.nF : b.n) || 0;
    if (prev > 0) im.instanceMatrix.array.set(old.instanceMatrix.array.subarray(0, prev * 16));
    if (old.instanceColor) {
      im.setColorAt(0, _c.set(0xffffff)); im.instanceColor.setUsage(THREE.DynamicDrawUsage);
      if (prev > 0) im.instanceColor.array.set(old.instanceColor.array.subarray(0, prev * 3));
    }
    this.scene.remove(old); old.dispose(); b[key] = im; this.meshes = this.meshList();
    return im;
  }
  // the body's world matrix: position on its springs, heading, the ground's slope and the body's pitch and roll
  matrix(c, out = new THREE.Matrix4()) {
    const flat = (c.flats ? -0.06 : 0) - (c.mods && c.mods.lower ? 0.035 * c.mods.lower : 0);   // the garage's lowered springs
    const tip = (c.tip || 0) * (c.tipS || 0);   // up on two wheels (carphys.js ride): about the outside wheels, so the middle rises
    _e.set((c.pitch || 0) - (c.gp || 0), c.a + (c.bend || 0) * 0.5, (c.roll || 0) + (c.gr || 0) + (c.bend || 0) + (c.flip || 0) + tip);
    _q.setFromEuler(_e);
    let drop = (c.heave || 0) + flat;
    // a pickup's bed sits over the rear tyres: however far the body squats, rolls or is lowered, it stops short of them
    if (c.m && c.m.bed && !c.flip && !(c.airT > 0.05)) {
      const m = c.m, low = drop + Math.min(0, -m.axle[1] * Math.sin(c.pitch || 0)) - Math.abs(Math.sin(c.roll || 0)) * m.track / 2, room = m.bed.floor - 2 * m.wheelR - 0.03;
      if (low < -room) drop += -room - low;
    }
    _p.set(c.x, (c.y || 0) + drop + (c.lift || 0) + (tip ? Math.abs(Math.sin(tip)) * (c.S ? c.S.track / 2 : 0.8) : 0), c.z);
    // a car rolling over turns about the middle of its body, not the road under it: upside down it lies on its roof,
    // on its side it lies on its side (it used to swing about its base and end up with the roof under the road)
    const f = c.flip || 0;
    if (f && c.m) {
      const hc = c.m.cab.roof * 0.5, hw = c.S ? c.S.hw : 0.9, sf = Math.abs(Math.sin(f)), cf = Math.abs(Math.cos(f));
      _p.y += hc + Math.max(0, hw * sf + hc * cf - hc);
      _o.set(0, -hc, 0).applyQuaternion(_q); _p.add(_o);
    }
    return out.compose(_p, _q, _s);
  }
  // a car gets its own body (dentable) from now on
  detail(c) {
    if (!c.detail) { c.detail = new Detail(this, c); this.details.add(c.detail); if (c.charred) c.detail.char(); }
    return c.detail;
  }
  warm(m) { buildModel(m, FINE); }
  // tinted glass for the garage: 1 light, 2 limo
  tint(k) { this.tints = this.tints || {}; if (!this.tints[k]) { const g = glassMaterial(); g.color.set(k > 1 ? 0x05080b : 0x0c1218); g.opacity = k > 1 ? 0.95 : 0.86; this.tints[k] = g; } return this.tints[k]; }
  // the underglow's soft round falloff (made once)
  glowTex() {
    if (this._gt !== undefined) return this._gt;
    this._gt = null;
    if (typeof document !== "undefined") { const cv = document.createElement("canvas"); cv.width = cv.height = 32; const g = cv.getContext && cv.getContext("2d");
      if (g) { const gr = g.createRadialGradient(16, 16, 2, 16, 16, 16); gr.addColorStop(0, "rgba(255,255,255,0.9)"); gr.addColorStop(0.6, "rgba(255,255,255,0.35)"); gr.addColorStop(1, "rgba(255,255,255,0)"); g.fillStyle = gr; g.fillRect(0, 0, 32, 32); this._gt = new THREE.CanvasTexture(cv); } }
    return this._gt;
  }
  // a kind of wheel, made the first time a car wants it (the garage's wheels)
  wheelSet(st) { if (!this.wheelSets[st]) { this.wheelSets[st] = { im: this.inst(wheelGeometry(st), this.wheels.material, 4 * 32), n: 0 }; this.meshes = this.meshList(); } return this.wheelSets[st]; }
  // the garage changed the car: build its own body again (and with it the kit and the glass)
  refit(c) { this.drop(c); if (ownBody(c)) this.detail(c); }
  drop(c) { if (c.detail) { this.details.delete(c.detail); c.detail.dispose(this.scene); c.detail = null; } }
  /* draw. cars: every car; cam: the camera; opts.real: a set of cars whose driver is a real person (no dummy) */
  render(cars, cam, dt) {
    this.t += dt;
    this.shards?.tick(dt);
    cam.updateMatrixWorld(); _pm.multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse); _fr.setFromProjectionMatrix(_pm);
    const cx = cam.position.x, cz = cam.position.z, R2 = this.range * this.range;
    for (const b of this.batches) b.n = b.nF = 0; for (const d of this.dummies) d.n = 0;
    let ns = 0, nb = 0, ni = 0, nbar = 0;
    for (const k in this.wheelSets) this.wheelSets[k].n = 0;
    const lit = Math.max(0, Math.min(1, (this.nf - 0.3) / 0.45));
    const blink = (k) => ((this.t * 1.6 + k * 0.13) % 1) < 0.5, flash = (k) => ((this.t * 4.2 + k * 0.3) % 1);
    for (const c of cars) {
      if (c.hidden || !c.m) { if (c.detail) c.detail.hide(); continue; }
      const dx = c.x - cx, dz = c.z - cz;
      const d2 = dx * dx + dz * dz;
      if (d2 > R2) { if (c.detail) c.detail.hide(); continue; }
      _sp.center.set(c.x, (c.y || 0) + 0.8, c.z); _sp.radius = c.S ? c.S.hl + 0.6 : 3;
      if (!_fr.intersectsSphere(_sp)) { if (c.detail) c.detail.hide(); continue; }
      const M = this.matrix(c, _w), m = c.m, G = this.byId[m.id].G;
      const separate = c.panels || c.door > .001 || c.door2 > .001 || ownBody(c);
      if (separate && !c.detail) this.detail(c);
      if (!separate && c.detail && !c.detail.dirty && !c.charred && !c.detail.charred) this.drop(c);
      if (c.detail) c.detail.place(M, c.door || 0, c.door2 || 0);
      else {
        const b = this.byId[m.id];
        if (d2 < (this.veryLow ? 21*21 : NEAR*NEAR) || c.flip) { if (b.n >= b.cap) { b.cap *= 2; this.grow(b, "body", b.cap); this.grow(b, "glass", b.cap); }
          b.body.setMatrixAt(b.n, M); b.glass.setMatrixAt(b.n, M); b.body.setColorAt(b.n, _c.set(c.paint ?? 0xffffff)); b.n++; }
        else { if (b.nF >= b.capF) { b.capF *= 2; this.grow(b, "bodyF", b.capF); this.grow(b, "glassF", b.capF); }
          b.bodyF.setMatrixAt(b.nF, M); b.glassF.setMatrixAt(b.nF, M); b.bodyF.setColorAt(b.nF, _c.set(c.paint ?? 0xffffff)); b.nF++; }
      }
      const vlow = !!this.veryLow;
      // grounded contact shadow underneath the car
      if ((!vlow || d2 < 45 * 45) && ns < this.shadows.instanceMatrix.count && (c.airT || 0) < 0.35) {
        const gy = c.gy !== undefined ? c.gy : (c.y || 0);
        _e.set(-(c.gp || 0), c.a, c.gr || 0); _q.setFromEuler(_e);
        _l.compose(_p.set(c.x, gy + 0.04, c.z), _q, _v.set(m.W * 1.18, 1, m.L * 1.08));
        this.shadows.setMatrixAt(ns++, _l);
      }
      // someone at the wheel, far off
      if (c.dummy && (!vlow || d2 < 40 * 40)) { const d = this.dummyBy[m.id]; if (d.n >= d.cap) { d.cap *= 2; d.im = this.grow(d, "im", d.cap); } d.im.setMatrixAt(d.n, M); d.im.setColorAt(d.n, _c.set(c.shirt ?? 0x405060)); d.n++;
        // a police crew: the partner in the passenger seat (and a third in the back), so the count matches who gets out
        for (let k = 1; k < Math.min(3, c.crew || 1); k++) {
          if (d.n >= d.cap) { d.cap *= 2; d.im = this.grow(d, "im", d.cap); }
          _seat.makeTranslation(-2 * m.seat[0] * (k === 1 ? 1 : 0.5), 0, k === 1 ? 0 : -0.9); _seatM.multiplyMatrices(M, _seat);
          d.im.setMatrixAt(d.n, _seatM); d.im.setColorAt(d.n, _c.set(c.shirt ?? 0x405060)); d.n++;
        }
      }
      // the wheels, on the road under each corner
      const WS = c.mods && c.mods.wheel ? this.wheelSet(c.mods.wheel) : this.wheelOf[m.id] || this.wheelSets.alloy;
      if ((!vlow || d2 < 60 * 60) && WS.n + 4 <= WS.im.instanceMatrix.count) {
        const sn = Math.sin(c.a), cs = Math.cos(c.a), Rw = m.wheelR * (c.flats ? 0.86 : 1);
        for (let i = 0; i < 4; i++) {
          const [lx, lz] = G.wheels[i], front = i < 2, yaw = c.a + (front ? (c.steer || 0) : 0) + (c.bent && c.bent[i] ? c.bent[i] : 0);
          const gy = c.wy ? c.wy[i] : (c.y || 0);
          _p.set(c.x + lx * cs + lz * sn, gy + Rw + (c.lift || 0), c.z - lx * sn + lz * cs);
          if (c.airT > 0.05) _p.y = (c.y || 0) + Rw - 0.06;   // in the air: hanging on the springs
          if (c.flip || c.tip) { _v.set(lx, Rw, lz).applyMatrix4(M); _p.copy(_v); }
          const spin = c.spinRot && (c.spinAx & (front ? 1 : 2)) ? c.spinRot : 0;   // wheelspin: only the driven wheels
          _e.set((c.wheelRot || 0) + spin, yaw, (c.flip || 0) + (c.tip || 0) * (c.tipS || 0) + (c.camber && c.camber[i] || 0)); _q.setFromEuler(_e);
          if (lx<0) _q.multiply(faceLeft);
          _l.compose(_p, _q, _v.set(Rw, Rw, Rw)); WS.im.setMatrixAt(WS.n++, _l);
        }
      }
      // brake lamps (dim tail lamps when not braking; dark if broken)
      const lamps = c.detail ? c.detail.lamps : null;
      // headlights: at night on a car with someone driving it (a dead engine leaves them weak and flickering); each
      // working lamp is handed to nightlights.js, which lights whatever's in front of it
      if (lit > 0 && c.lightsOn && !c.charred && d2 < (vlow ? 60 * 60 : 120 * 120)) {
        const k = c.stalled ? 0.3 * (0.6 + 0.4 * Math.sin(this.t * 31 + (c.i || 0))) : 1, [, hy, hx] = m.lamps.head, hzF = G.ind[0][2];
        _e.set(0.07, 0, 0, "XYZ"); _q.setFromEuler(_e); _e.order = "YXZ";
        for (let s = 0; s < 2; s++) {
          if (lamps && !lamps["head" + s]) continue;
          _v.set((s ? -1 : 1) * hx, hy, hzF + 0.08).applyMatrix4(M);
          _p.set(0, 0, 1).applyQuaternion(_q).transformDirection(M);
          NIGHT.cars.push({ x: _v.x, y: _v.y, z: _v.z, dx: _p.x, dy: _p.y, dz: _p.z, k, d2: d2 + (c === this.player ? -1e6 : 0) });
        }
      }
      if (!c.charred && (!vlow || d2 < 50 * 50) && nb + 2 <= this.brakes.instanceMatrix.count) for (let k = 0; k < 2; k++) {
        if (lamps && !lamps["tail" + k]) continue;
        const [tx, ty, tz] = G.tails[k];
        const tb = G.tailBox || [0.36, 0.11]; _l.compose(_v.set(tx, ty, tz - 0.012), _q.identity(), _p.set(tb[0], tb[1], 0.03)); _m.multiplyMatrices(M, _l);
        this.brakes.setMatrixAt(nb, _m); this.brakes.setColorAt(nb, c.brake ? _c.setRGB(1, 0.12, 0.06) : _c.setRGB(0.42, 0.04, 0.03)); nb++;
      }
      // indicators: front and back on the side it's turning (+1 right is -x), both for hazards
      if (c.ind && (!vlow || d2 < 45 * 45) && blink(c.i || 0) && !c.charred && ni + 4 <= this.inds.instanceMatrix.count) {
        const [fx, fy, fz] = G.ind[0], [rx, ry, rz] = G.ind[1], sides = c.ind === 2 ? [1, -1] : [c.ind < 0 ? 1 : -1];
        for (const s of sides) for (const [x, y, z] of [[fx * s, fy, fz + 0.01], [rx * s, ry, rz - 0.01]]) { const idx = s > 0 ? 0 : 1; if (lamps && (z === rz - 0.01 ? !lamps["tail" + idx] : !lamps["sigF" + idx])) continue; _l.compose(_v.set(x, y, z), _q.identity(), _p.set(0.13, 0.09, 0.05)); _m.multiplyMatrices(M, _l); this.inds.setMatrixAt(ni++, _m); }
      }
      // the police: red and blue taking turns (off while on calm ambient patrol; steady while parked with siren off)
      if (c.cop && (!c.patrol || c.siren) && nbar < 24) {
        const f = flash(c.i || 0), y = m.cab.roof + 0.13, z = (m.cab.zrf + m.cab.zrr) / 2;
        _l.compose(_v.set(0.3, y, z), _q.identity(), _p.set(0.5, 0.12, 0.22)); _m.multiplyMatrices(M, _l);
        if (!c.siren || f < 0.5) this.barR.setMatrixAt(nbar, _m); else this.barR.setMatrixAt(nbar, _l.makeScale(0, 0, 0));
        _l.compose(_v.set(-0.3, y, z), _q.identity(), _p.set(0.5, 0.12, 0.22)); _m.multiplyMatrices(M, _l);
        if (!c.siren || f >= 0.5) this.barB.setMatrixAt(nbar, _m); else this.barB.setMatrixAt(nbar, _l.makeScale(0, 0, 0));
        nbar++;
      }
    }
    for (const b of this.batches) for (const [bo, gl, n] of [[b.body, b.glass, b.n], [b.bodyF, b.glassF, b.nF]]) { bo.count = gl.count = n; bo.visible = gl.visible = n > 0; if (n) { bo.instanceMatrix.needsUpdate = gl.instanceMatrix.needsUpdate = true; bo.instanceColor.needsUpdate = true; } }
    for (const d of this.dummies) { d.im.count = d.n; d.im.visible = d.n > 0; if (d.n) { d.im.instanceMatrix.needsUpdate = true; d.im.instanceColor.needsUpdate = true; } }
    const fin = (im, n) => { im.count = n; im.visible = n > 0; if (n) { im.instanceMatrix.needsUpdate = true; if (im.instanceColor) im.instanceColor.needsUpdate = true; } };
    for (const k in this.wheelSets) fin(this.wheelSets[k].im, this.wheelSets[k].n); fin(this.shadows, ns); fin(this.brakes, nb); fin(this.inds, ni); fin(this.barR, nbar); fin(this.barB, nbar);
  }
}
