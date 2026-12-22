/* Online, a street holds more people than a small computer can animate at once. This keeps the work steady however
   many turn up: each frame only so many of them are posed (whoever's nearest and has waited longest), and the rest glide
   on in the pose they had, gun in hand and all, with none of their bones touched. It also draws what they have in
   common in one go (the shadow under each, the names above players), and leaves whatever's hidden alone.

   Only what you see is paced. Where people are is the server's, and is right every frame. */
import * as THREE from "three";

// by graphics level (high, low, very low): figures posed a frame; how long one can wait, near, further off, far
const SHARE = [Infinity, 9, 5], NEAR = [40, 14, 7], MID = [90, 34, 18], WAIT = [[0, 0.05, 0.12], [0, 0.066, 0.12], [0.03, 0.1, 0.16]], UNSEEN = 0.4;
const _s = new THREE.Sphere(), _m = new THREE.Matrix4(), _v = new THREE.Vector3(), _x = new THREE.Vector3(), _y = new THREE.Vector3(), byNeed = (a, b) => b.need - a.need;

export class Pace {
  constructor(scene, camera, frustum) { this.scene = scene; this.camera = camera; this.frustum = frustum; this.frame = 0; this.due = []; this.shadows = null; this.posed = 0; }

  // a figure: its group in the scene, its skeleton, and what it carries (things in the scene that go where its hands do)
  figure(group, skeleton, height = 1.8, blob = null) {
    const f = { group, skeleton, height, blob, wait: 9, frame: -9, loose: [], go: true, hold: false, need: 0, saved: false, inv: new THREE.Matrix4(), by: new THREE.Matrix4(), at: -1 };
    f.skin = group.children.filter((o) => o.isSkinnedMesh); f.rest = group.children.filter((o) => !o.isSkinnedMesh && !o.isBone && o !== blob);
    group.userData.fig = f; if (blob) this.shade(blob);
    const own = skeleton.update; skeleton.update = function () { if (!f.hold) own.call(this); }; return f;
  }
  carry(f, o) { if (o) o.userData.fig = f; }

  // the start of a frame, then each figure on its feet (ask), then who gets posed this time (share)
  begin() { this.frame++; this.due.length = 0; this.posed = 0; }
  ask(f, x, y, z, dt, tier) {
    f.wait += dt; const d = Math.hypot(x - this.camera.position.x, z - this.camera.position.z); _s.center.set(x, y + 0.9, z); _s.radius = 1.7;
    const w = WAIT[tier], want = !this.frustum.intersectsSphere(_s) ? UNSEEN : d < NEAR[tier] ? w[0] : d < MID[tier] ? w[1] : w[2];
    const fresh = f.frame !== this.frame - 1; f.frame = this.frame; f.go = fresh; if (fresh) { this.posed++; return; }
    if (f.wait >= want) { f.need = f.wait / (want + 0.02); this.due.push(f); }
  }
  share(tier) { let n = SHARE[tier] - this.posed; if (this.due.length > n) this.due.sort(byNeed); for (const f of this.due) { if (n-- <= 0) break; f.go = true; this.posed++; } }
  // whether to pose it now, and how much time that covers
  take(f) { if (!f.go) { f.hold = f.saved; return 0; } const t = Math.min(f.wait, 0.5); f.wait = 0; return Math.max(t, 1e-4); }
  // something's happening to them (a hit): their bones are needed where they are now
  touch(f) { if (f && f.saved) { f.group.updateMatrixWorld(true); f.saved = false; } }   // (and work them out in full this frame)

  /* ---- just before the frame is drawn, in place of three's own walk over everything ---- */
  walk(tier) {
    let n = 0; const S = this.shadows;
    for (const o of this.scene.children) {
      const f = o.userData.fig;
      if (f && f.group === o) {
        if (f.hold) { if (o.visible || !tier) this.glide(f); }
        else if (o.visible || f.frame === this.frame || !tier) this.settle(f);
        if (S && f.blob && o.visible && n < S.instanceMatrix.count) S.setMatrixAt(n++, _m.multiplyMatrices(o.matrixWorld, f.blob.matrix));
        continue;
      }
      if (!o.visible) continue;
      if (f && f.hold) { this.glide(f); o.updateMatrix(); o.matrixWorld.multiplyMatrices(f.by, o.matrix); for (const c of o.children) if (c.visible) c.updateMatrixWorld(true); continue; }
      o.matrixWorldAutoUpdate = true; o.updateMatrixWorld();
    }
    if (S) { S.count = n; S.visible = n > 0; if (n) { S.instanceMatrix.clearUpdateRanges(); S.instanceMatrix.addUpdateRange(0, n * 16); S.instanceMatrix.needsUpdate = true; } }
  }
  // in full: every bone, and what's hung on one (a phone, a wound) noted for when they glide
  settle(f) {
    const g = f.group; g.matrixWorldAutoUpdate = true; g.updateMatrixWorld(); f.inv.copy(g.matrixWorld).invert(); f.saved = true; if (!g.visible) f.skeleton.update();
    f.loose.length = 0; for (const b of f.skeleton.bones) for (const c of b.children) if (!c.isBone) f.loose.push(c, c.matrixWorld.clone());
  }
  // moved as one piece from where it was last posed
  glide(f) {
    if (f.at === this.frame) return; f.at = this.frame; const g = f.group; g.updateMatrix(); g.matrixWorld.copy(g.matrix); f.by.multiplyMatrices(g.matrixWorld, f.inv);
    for (const m of f.skin) { m.matrixWorld.multiplyMatrices(g.matrixWorld, m.matrix); m.bindMatrixInverse.copy(f.inv); }
    for (const c of f.rest) c.updateMatrixWorld(true);
    for (let i = 0; i < f.loose.length; i += 2) { const c = f.loose[i]; c.matrixWorld.multiplyMatrices(f.by, f.loose[i + 1]); for (const k of c.children) k.updateMatrixWorld(true); }
  }
  drawn() { for (const o of this.scene.children) { const f = o.userData.fig; if (f) f.hold = false; } }

  // the soft shadow under everybody, drawn together
  shade(blob) {
    blob.visible = false; blob.updateMatrix(); if (this.shadows) return;
    const s = this.shadows = new THREE.InstancedMesh(blob.geometry, blob.material, 80); s.instanceMatrix.setUsage(THREE.DynamicDrawUsage); s.frustumCulled = false; s.renderOrder = blob.renderOrder; s.count = 0; this.scene.add(s);
  }
}

/* the names above players: one picture with everybody's on it, one draw */
const ROWS = 8, COLS = 2, W = 256, H = 64;
export class Names {
  constructor(scene) {
    const c = document.createElement("canvas"); c.width = W * COLS; c.height = H * ROWS; this.g = c.getContext("2d"); this.free = [...Array(ROWS * COLS).keys()].reverse(); this.list = new Set(); 
    this.map = new THREE.CanvasTexture(c); this.map.colorSpace = THREE.SRGBColorSpace; const n = ROWS * COLS, q = this.geo = new THREE.BufferGeometry(), ix = [];
    this.pos = new THREE.BufferAttribute(new Float32Array(n * 12), 3).setUsage(THREE.DynamicDrawUsage); this.uv = new THREE.BufferAttribute(new Float32Array(n * 8), 2).setUsage(THREE.DynamicDrawUsage);
    for (let i = 0; i < n; i++) ix.push(i * 4, i * 4 + 1, i * 4 + 2, i * 4, i * 4 + 2, i * 4 + 3); q.setIndex(ix); q.setAttribute("position", this.pos); q.setAttribute("uv", this.uv);
    this.mesh = new THREE.Mesh(q, new THREE.MeshBasicMaterial({ map: this.map, transparent: true, depthWrite: false, toneMapped: false })); this.mesh.frustumCulled = false; this.mesh.renderOrder = 5; this.mesh.visible = false; scene.add(this.mesh);
  }
  add() { const t = { slot: this.free.pop(), text: "", visible: false, position: new THREE.Vector3(), size: 1 }; this.list.add(t); return t; }
  drop(t) { if (this.list.delete(t) && t.slot !== undefined) this.free.push(t.slot); }
  write(t, text, color) {
    if (t.text === text + color || t.slot === undefined) return; t.text = text + color; const g = this.g, x = (t.slot % COLS) * W, y = Math.floor(t.slot / COLS) * H;
    g.clearRect(x, y, W, H); g.font = "700 42px Chivo, system-ui, sans-serif"; g.textAlign = "center"; g.textBaseline = "middle"; g.lineWidth = 8; g.strokeStyle = "rgba(6,10,16,.8)"; g.strokeText(text, x + W / 2, y + H / 2, W - 8); g.fillStyle = color; g.fillText(text, x + W / 2, y + H / 2, W - 8); this.fresh = true;
  }
  update(cam) {
    cam.updateMatrixWorld(); const now = performance.now(); if (this.fresh && !(now < this.next)) { this.fresh = false; this.next = now + 400; this.map.needsUpdate = true; } let n = 0; const P = this.pos.array, U = this.uv.array, e = cam.matrixWorld.elements, fx = -e[8], fy = -e[9], fz = -e[10], cp = cam.position; _x.set(e[0], e[1], e[2]); _y.set(e[4], e[5], e[6]);
    const L = this.order || (this.order = []); L.length = 0; for (const t of this.list) if (t.visible && t.slot !== undefined) { const p = t.position, z = (p.x - cp.x) * fx + (p.y - cp.y) * fy + (p.z - cp.z) * fz; if (z > 0.2) { t.z = z; L.push(t); } } L.sort((a, b) => b.z - a.z);
    for (const t of L) {
      const w = 1.05 * t.size, h = 0.2625 * t.size, u0 = (t.slot % COLS) / COLS, v1 = 1 - Math.floor(t.slot / COLS) / ROWS, u1 = u0 + 1 / COLS, v0 = v1 - 1 / ROWS; let k = n * 12, q = n * 8; n++;
      for (const [sx, sy, u, v] of [[-w, -h, u0, v0], [w, -h, u1, v0], [w, h, u1, v1], [-w, h, u0, v1]]) { _v.copy(t.position).addScaledVector(_x, sx).addScaledVector(_y, sy); P[k++] = _v.x; P[k++] = _v.y; P[k++] = _v.z; U[q++] = u; U[q++] = v; }
    }
    this.mesh.visible = n > 0; this.geo.setDrawRange(0, n * 6); if (n) for (const a of [this.pos, this.uv]) { a.clearUpdateRanges(); a.addUpdateRange(0, n * 4 * a.itemSize); a.needsUpdate = true; }
  }
}

/* the front of your house is dozens of little boxes, and online everybody starts outside it: draw each colour in one go.
   For something that never moves; it looks the same */
export function fuse(root) {
  if (!root) return; const by = new Map(); root.updateMatrixWorld(true);
  for (const o of root.children) {
    if (!o.isMesh || o.isInstancedMesh || o.isSkinnedMesh || o.children.length || !o.visible) continue; const g = o.geometry, n = g.index ? g.index.count : g.attributes.position.count, many = Array.isArray(o.material);
    for (const r of many ? g.groups : [{ start: 0, count: n, materialIndex: 0 }]) { const m = many ? o.material[r.materialIndex] : o.material, flat = m.isMeshLambertMaterial && !m.map && !m.transparent && !m.vertexColors && m.side === THREE.FrontSide && !m.emissive.getHex(), k = (flat ? "flat" : m.uuid) + o.castShadow; let l = by.get(k); if (!l) by.set(k, l = { m: flat ? new THREE.MeshLambertMaterial({ vertexColors: true }) : m, flat, cast: o.castShadow, parts: [] }); l.parts.push({ o, c: m.color, from: r.start, to: Math.min(n, r.start + r.count) }); }
  }
  const nm = new THREE.Matrix3();
  for (const { m, flat, cast, parts } of by.values()) {
    const P = [], N = [], U = [], C = [];
    for (const { o, c, from, to } of parts) { const g = o.geometry, a = g.attributes; nm.getNormalMatrix(o.matrix); for (let i = from; i < to; i++) { const k = g.index ? g.index.getX(i) : i; _v.fromBufferAttribute(a.position, k).applyMatrix4(o.matrix); P.push(_v.x, _v.y, _v.z); _v.fromBufferAttribute(a.normal, k).applyMatrix3(nm).normalize(); N.push(_v.x, _v.y, _v.z); U.push(a.uv ? a.uv.getX(k) : 0, a.uv ? a.uv.getY(k) : 0); if (flat) C.push(c.r, c.g, c.b); } o.visible = false; }
    const g = new THREE.BufferGeometry(); g.setAttribute("position", new THREE.Float32BufferAttribute(P, 3)); g.setAttribute("normal", new THREE.Float32BufferAttribute(N, 3)); g.setAttribute("uv", new THREE.Float32BufferAttribute(U, 2));
    if (flat) g.setAttribute("color", new THREE.Float32BufferAttribute(C, 3));
    const one = new THREE.Mesh(g, m); one.castShadow = cast; root.add(one);
  }
}

/* Drawing order for solid things. Three goes material by material, which has the graphics card changing shader for
   nearly every one; keeping each shader's materials together saves most of that. The picture's the same */
export const byShader = {
  sort(a, b) { return a.groupOrder - b.groupOrder || a.renderOrder - b.renderOrder || shaderOf(a) - shaderOf(b) || a.material.id - b.material.id || a.z - b.z || a.id - b.id; },
  rank(renderer, scene, frame) {
    if (frame % 90 !== 3) return; const P = renderer.properties, one = (m) => { const p = P.get(m).currentProgram; if (p) m.shader = p.id; };
    scene.traverseVisible((o) => { if (Array.isArray(o.material)) o.material.forEach(one); else if (o.material) one(o.material); });
  }
};
const shaderOf = (r) => { const o = r.object; return (r.material.shader || 0) * 4 + (o.isInstancedMesh ? 1 : o.isSkinnedMesh ? 2 : 0); };
