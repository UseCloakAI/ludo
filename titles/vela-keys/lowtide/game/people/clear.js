/* Keeps arms out of the body. Every clip was made on one slim person; on somebody broader, or in a jacket, folded arms sank
   into the chest and a hanging hand into the hip. So each person's trunk and thighs are measured once, clothes and all: how
   far they reach out in every direction, every few centimetres up. Then, last thing before they're drawn, an elbow, forearm
   or hand that's inside is moved out to the surface and the arm bent to suit. Somebody already clear costs a few lookups.
   (Nobody folds their arms: two sleeves and two hands in one place never look right across every build.) */
import * as THREE from "three";
import { ik } from "../rig.js?v=dev";

const BAND = 0.04, SECT = 24, TAU = Math.PI * 2, TRUNK = /^(root|pelvis|spine|breast)/;
const LIMB = [0.046, 0.043, 0.034, 0.024, 0.014];   // half the thickness at the elbow, mid forearm, wrist, knuckles, fingertips
const V = () => new THREE.Vector3(), _v = V(), _w = V(), _p = V(), _o = V(), _pE = V(), _pW = V(), _pT = V(), _f = V(), _q = new THREE.Quaternion(), _pq = new THREE.Quaternion(), _wq = new THREE.Quaternion(), _m = new THREE.Matrix4();
const near = (a, b, c, d, out) => {   // the closest points of two segments: how far along each
  const ux = b.x - a.x, uy = b.y - a.y, uz = b.z - a.z, vx = d.x - c.x, vy = d.y - c.y, vz = d.z - c.z, wx = a.x - c.x, wy = a.y - c.y, wz = a.z - c.z;
  const A = ux * ux + uy * uy + uz * uz, B = ux * vx + uy * vy + uz * vz, C = vx * vx + vy * vy + vz * vz, D = ux * wx + uy * wy + uz * wz, E = vx * wx + vy * wy + vz * wz, k = A * C - B * B;
  let s = k > 1e-9 ? Math.min(1, Math.max(0, (B * E - C * D) / k)) : 0, t = C > 1e-9 ? (B * s + E) / C : 0; if (t < 0 || t > 1) { t = Math.min(1, Math.max(0, t)); s = A > 1e-9 ? Math.min(1, Math.max(0, (B * t - D) / A)) : 0; }
  out[0] = s; out[1] = t; return out;
};

// one part of the body as a stack of outlines in the pose it was built in, carried by one or more bones up its length
class Tube {
  constructor(person, bones) { this.person = person; this.frames = bones.map((n) => person.bones.findIndex((b) => b.name === n)); this.inv = bones.map(() => new THREE.Matrix4()); }
  fit(y0, y1, cx, pts) {   // pts: x, y, z of everything on it
    const P = this.person, n = this.n = Math.ceil((y1 - y0) / BAND) + 1, lo = new Float32Array(n).fill(9), hi = new Float32Array(n).fill(-9), c = this.mid = new Float32Array(n), r = this.r = new Float32Array(n * SECT); this.y0 = y0; this.cx = cx;
    const band = (y) => { const b = Math.round((y - y0) / BAND); return b < 0 || b >= n ? -1 : b; };
    for (let i = 0; i < pts.length; i += 3) { const b = band(pts[i + 1]); if (b >= 0 && Math.abs(pts[i] - cx) < 0.1) { lo[b] = Math.min(lo[b], pts[i + 2]); hi[b] = Math.max(hi[b], pts[i + 2]); } }
    for (let b = 0; b < n; b++) c[b] = hi[b] > lo[b] ? (lo[b] + hi[b]) / 2 : b ? c[b - 1] : 0;
    for (let i = 0; i < pts.length; i += 3) { const b = band(pts[i + 1]); if (b < 0) continue; const x = pts[i] - cx, z = pts[i + 2] - c[b], k = b * SECT + Math.round((Math.atan2(x, z) / TAU + 1) * SECT) % SECT; r[k] = Math.max(r[k], Math.hypot(x, z)); }
    for (let b = 0; b < n; b++) { const row = r.slice(b * SECT, b * SECT + SECT); if (!row.some((v) => v)) continue; for (let a = 0; a < SECT; a++) if (!row[a]) { let m = 0; for (let d = 1; d <= SECT / 2 && !m; d++) m = Math.max(row[(a + d) % SECT], row[(a + SECT - d) % SECT]); r[b * SECT + a] = m; } }
    this.level = this.frames.map((f, i) => (i ? P.heads[f].y : -9));
  }
  carry() { const P = this.person; for (let i = 0; i < this.frames.length; i++) this.inv[i].multiplyMatrices(P.bones[this.frames[i]].matrixWorld, P.skeleton.boneInverses[this.frames[i]]).invert(); }
  at(x, y, z) {   // how far out it goes in the direction of a point, in the pose it was built in
    y = (y - this.y0) / BAND; if (y < 0 || y > this.n - 1) return 0; const b = Math.min(this.n - 2, y | 0), t = y - b, a = (Math.atan2(x - this.cx, z - (this.mid[b] * (1 - t) + this.mid[b + 1] * t)) / TAU + 1) * SECT, i = Math.floor(a), u = a - i, i0 = i % SECT, i1 = (i + 1) % SECT, R = this.r;
    return (R[b * SECT + i0] * (1 - u) + R[b * SECT + i1] * u) * (1 - t) + (R[(b + 1) * SECT + i0] * (1 - u) + R[(b + 1) * SECT + i1] * u) * t;
  }
  out(f, v) { const P = this.person; return v.applyMatrix4(_m.multiplyMatrices(P.bones[this.frames[f]].matrixWorld, P.skeleton.boneInverses[this.frames[f]])); }
  // how far a point with this much round it is inside, and the way out (in the world)
  push(p, rad, out) {
    let f = this.frames.length - 1; for (; ; f--) { _p.copy(p).applyMatrix4(this.inv[f]); if (f === 0 || _p.y >= this.level[f]) break; }
    const b = (_p.y - this.y0) / BAND; if (b < 0 || b > this.n - 1) return 0; const i = Math.min(this.n - 2, b | 0), x = _p.x - this.cx, z = _p.z - (this.mid[i] + (this.mid[i + 1] - this.mid[i]) * (b - i)), d = Math.hypot(x, z) || 1e-4, r = this.at(_p.x, _p.y, _p.z), deep = r ? r + rad - d : 0; if (deep <= 0) return 0;
    const P = this.person; out.set(x / d, 0, z / d).transformDirection(_m.multiplyMatrices(P.bones[this.frames[f]].matrixWorld, P.skeleton.boneInverses[this.frames[f]])).multiplyScalar(deep); return deep;
  }
}

export class Clearance {
  constructor(person) {
    this.person = person; this.on = true; const by = Object.fromEntries(person.bones.map((b) => [b.name, b]));
    this.trunk = new Tube(person, ["root", "spine04", "spine03", "spine02"]); this.tubes = [this.trunk, new Tube(person, ["upperleg01_L"]), new Tube(person, ["upperleg01_R"])];
    this.arms = ["L", "R"].map((s, k) => ({ side: k ? -1 : 1, chain: [by["upperarm01_" + s], by["lowerarm01_" + s], by["wrist_" + s]], at: Array.from({ length: 5 }, V), out: Array.from({ length: 5 }, V), sh: V(), i: person.bones.indexOf(by["wrist_" + s]) }));
  }
  // the outlines, from the mesh as it was built (arms out, clothes on)
  measure(meshes) {
    const P = this.person, names = P.bones.map((b) => b.name), part = names.map((n) => (TRUNK.test(n) ? 1 : /^upperleg.*_L$/.test(n) ? 2 : /^upperleg/.test(n) ? 3 : 0)), hand = names.map((n) => /^(wrist|metacarpal|finger).*_L$/.test(n)), hip = P.heads[names.indexOf("upperleg01_L")], top = P.heads[names.indexOf("upperarm01_L")].y, pts = [[], [], []], inv = this.arms.map((a) => P.skeleton.boneInverses[a.i]);
    let tip = null, far = 0; const w = [0, 0, 0, 0];
    for (const o of meshes) {
      const g = o.geometry, p = g.attributes.position, si = g.attributes.skinIndex, sw = g.attributes.skinWeight, idx = g.index?.array, on = new Int8Array(p.count).fill(-1), N = idx ? idx.length : p.count;
      const see = (i) => {   // which parts a corner is on, one bit each
        if (on[i] >= 0) return; w.fill(0); let h = 0; for (let k = 0; k < 4; k++) { const b = si.getComponent(i, k), x = sw.getComponent(i, k); w[part[b]] += x; if (hand[b]) h += x; }
        on[i] = 0; if (h > 0.8) { _w.fromBufferAttribute(p, i).applyMatrix4(inv[0]); const d = _w.lengthSq(); if (d > far) { far = d; tip = _w.clone(); } } else if (w[1] + w[2] + w[3] >= 0.6) on[i] = (w[1] > 0.3 ? 1 : 0) | (w[2] > 0.3 ? 2 : 0) | (w[3] > 0.3 ? 4 : 0);
      };
      // along every edge, not just the corners: a distant mesh has triangles taller than a band
      for (let e = 0; e < N; e++) {
        const i = idx ? idx[e] : e, e2 = e % 3 === 2 ? e - 2 : e + 1, j = idx ? idx[e2] : e2; see(i); see(j); const both = on[i] & on[j]; if (!both) continue;
        _v.fromBufferAttribute(p, i); _w.fromBufferAttribute(p, j); const n = Math.min(12, Math.ceil(_v.distanceTo(_w) / 0.025)) || 1; for (let k = 0; k < n; k++) { _p.lerpVectors(_v, _w, k / n); for (let t = 0; t < 3; t++) if (both & (1 << t)) pts[t].push(_p.x, _p.y, _p.z); }
      }
    }
    this.trunk.fit(hip.y - 0.12, top + 0.02, 0, pts[0]); this.tubes[1].fit(hip.y - 0.4, hip.y + 0.06, hip.x, pts[1]); this.tubes[2].fit(hip.y - 0.4, hip.y + 0.06, -hip.x, pts[2]);
    // where the fingertips are from the wrist, on both sides
    if (tip) { this.arms[0].tip = tip.multiplyScalar(0.92); const q = tip.clone().applyMatrix4(_m.copy(inv[0]).invert()); q.x = -q.x; this.arms[1].tip = q.applyMatrix4(inv[1]); } this.ready = !!tip;
  }
  where(A) {
    const [a, b, c] = A.chain, p = A.at; A.sh.setFromMatrixPosition(a.matrixWorld); p[0].setFromMatrixPosition(b.matrixWorld); p[2].setFromMatrixPosition(c.matrixWorld); p[1].lerpVectors(p[0], p[2], 0.5); p[4].copy(A.tip).applyMatrix4(c.matrixWorld); p[3].lerpVectors(p[2], p[4], 0.52);
  }
  push(p, rad, out) { out.set(0, 0, 0); let deep = 0; for (const T of this.tubes) { const d = T.push(p, rad, _o); if (d > deep) { deep = d; out.copy(_o); } } return deep; }
  bend(A, elbow, wrist) { _w.copy(elbow).sub(A.sh); ik(A.chain, wrist, _w); this.where(A); }
  // turn the hand at the wrist so its tip goes there
  turn(A, tip, k = 1) {
    const c = A.chain[2], p = A.at; _v.copy(p[4]).sub(p[2]).normalize(); _w.copy(tip).sub(p[2]).normalize(); _q.setFromUnitVectors(_v, _w); if (k < 1) _q.slerpQuaternions(_wq.identity(), _q, k); c.parent.getWorldQuaternion(_pq); c.getWorldQuaternion(_wq); c.quaternion.copy(_pq.invert().multiply(_wq.premultiply(_q))); c.updateMatrixWorld(true); this.where(A);
  }
  // the arms as they are now against how this left them: nobody has posed them since, so there's nothing to do
  same(keep) {
    const was = this.was ||= new Float64Array(24).fill(9); let same = true, n = 0;
    for (const A of this.arms) for (const b of A.chain) { const q = b.quaternion; if (was[n] !== q.x || was[n + 1] !== q.y || was[n + 2] !== q.z || was[n + 3] !== q.w) { same = false; if (keep) { was[n] = q.x; was[n + 1] = q.y; was[n + 2] = q.z; was[n + 3] = q.w; } } n += 4; } return same;
  }
  // last thing before drawing, with world matrices up to date. True if anything moved
  apply() {
    if (!this.on || !this.ready || this.same(false)) return false; const [l, r] = this.arms, a = l.chain[1], b = r.chain[1]; l.held = !!a.placed; r.held = !!b.placed; const moved = !(l.held && r.held) && this.clear(); a.placed = b.placed = false; this.same(true); return moved;
  }
  clear() {
    for (const T of this.tubes) T.carry(); const [L, R] = this.arms, st = this.st ||= [0, 0], up = this.trunk.inv[3].elements;
    if (up[5] < 0.55) return false;   // lying, crawling: the ground decides
    this.where(L); this.where(R); let moved = false; const fwd = _f.set(up[2], up[6], up[10]).normalize();
    for (let pass = 0; pass < 4; pass++) {
      let any = false;
      for (const A of this.arms) {
        if (A.held) continue; const p = A.at, o = A.out; let deep = 0; for (let i = 0; i < 5; i++) deep = Math.max(deep, this.push(p[i], LIMB[i], o[i])); if (deep < 0.004) continue; any = moved = true;
        const more = (i, j) => (o[i].lengthSq() > o[j].lengthSq() ? o[i] : o[j]); if (more(0, 1).lengthSq() + o[2].lengthSq() + o[3].lengthSq() > 1e-6) { _pE.copy(p[0]).add(more(0, 1)); _pW.copy(p[2]).add(more(1, 2)); if (o[3].lengthSq() > o[2].lengthSq()) _pW.addScaledVector(o[3], 0.5); this.bend(A, _pE, _pW); }
        // a hand pointing into the body lies flat along it instead (its tip may be nearer the far side, so the wrist says which way is out)
        if (this.push(p[4], LIMB[4], o[4]) > 0.02 && this.trunk.push(p[2], 0.5, _pE)) { _pE.normalize(); const len = _pT.subVectors(p[4], p[2]).length(), into = _pT.dot(_pE) / len; if (into < -0.15) { _pT.addScaledVector(_pE, -into * len).addScaledVector(fwd, 0.03).setLength(len).add(p[2]); this.turn(A, _pT); } }
        for (let i = 3; i < 5; i++) if (this.push(p[i], LIMB[i], o[i]) > 0.003) this.turn(A, _pT.copy(p[4]).addScaledVector(o[i], i === 3 ? 1.9 : 1.05));
      }
      if (!L.held && !R.held) {   // forearms across each other: the one in front goes further out
        near(L.at[0], L.at[2], R.at[0], R.at[2], st); _v.lerpVectors(L.at[0], L.at[2], st[0]); _w.lerpVectors(R.at[0], R.at[2], st[1]); const gap = _v.distanceTo(_w);
        if (gap < 0.074 && Math.max(st[0], st[1]) < 0.97) { const A = _v.dot(fwd) > _w.dot(fwd) ? L : R; _pW.copy(A.at[2]).addScaledVector(fwd, 0.078 - gap); _pE.copy(A.at[0]).addScaledVector(fwd, (0.078 - gap) * 0.7); this.bend(A, _pE, _pW); any = moved = true; }
      }
      if (!any) break;
    }
    return moved;
  }
}
