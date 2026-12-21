/* Custom Sculpted Low-Poly PS1 Humanoid Mesh & Skeleton Builder.
   Pure-code low-poly quad/tri topology modeled on classic PS1 / Silent Hill 1 /
   indie horror proportions with realistic adult anatomy (5'2" to 6'5", exact
   6'0" = 1.829m), automatic outward-normal loft winding, sculpted 3D head/face
   morphs, 14 faceted hairstyles, smooth natural shoulders, 12 sculpted outfits,
   6 shoes, and 3 hats — all cleanly rigged to the game's standard bone hierarchy. */
import * as THREE from "three";
import { OUTFIT_DEFS } from "./ps1char_tex.js?v=dev";

const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const lerp = (a, b, t) => a + (b - a) * t;

export const BONE_DEFS = [
  { name: "root",          parent: -1 }, // 0
  { name: "spine04",       parent: 0  }, // 1
  { name: "spine03",       parent: 1  }, // 2
  { name: "spine02",       parent: 2  }, // 3
  { name: "neck01",        parent: 3  }, // 4
  { name: "head",          parent: 4  }, // 5
  { name: "clavicle_L",    parent: 3  }, // 6
  { name: "upperarm01_L",  parent: 6  }, // 7
  { name: "lowerarm01_L",  parent: 7  }, // 8
  { name: "wrist_L",       parent: 8  }, // 9
  { name: "metacarpal2_L", parent: 9  }, // 10
  { name: "finger3-1_L",   parent: 10 }, // 11
  { name: "clavicle_R",    parent: 3  }, // 12
  { name: "upperarm01_R",  parent: 12 }, // 13
  { name: "lowerarm01_R",  parent: 13 }, // 14
  { name: "wrist_R",       parent: 14 }, // 15
  { name: "metacarpal2_R", parent: 15 }, // 16
  { name: "finger3-1_R",   parent: 16 }, // 17
  { name: "upperleg01_L",  parent: 0  }, // 18
  { name: "lowerleg01_L",  parent: 18 }, // 19
  { name: "foot_L",        parent: 19 }, // 20
  { name: "toe1-1_L",      parent: 20 }, // 21
  { name: "upperleg01_R",  parent: 0  }, // 22
  { name: "lowerleg01_R",  parent: 22 }, // 23
  { name: "foot_R",        parent: 23 }, // 24
  { name: "toe1-1_R",      parent: 24 }  // 25
];

export const B = Object.fromEntries(BONE_DEFS.map((b, i) => [b.name, i]));

export function heightMeters(p) {
  const h = clamp(p.height ?? 0.55, 0, 1);
  return 1.57 + h * 0.39; // 5'2" .. 6'5", height = 0.664 -> exact 6'0" (1.829m)
}

export function formatFeetInches(m) {
  const totalIn = Math.round(m / 0.0254);
  const ft = Math.floor(totalIn / 12);
  const inch = totalIn % 12;
  return `${ft}'${inch}" (${m.toFixed(2)}m)`;
}

/* ============================================================================
   COMPUTE PARAMETRIC BODY & HEAD METRICS + SKELETON JOINTS (T-POSE)
   ============================================================================ */
export function computeMetrics(p) {
  const H = heightMeters(p);
  const s = H / 1.829;
  const male = clamp(p.sex ?? 0.5, 0, 1);
  const mus = clamp(p.muscle ?? 0.55, 0, 1);
  const wt = clamp(p.weight ?? 0.45, 0, 1);
  const det = p.detail || {};

  const shMod = 1 + clamp(det.shoulders || 0, -1, 1) * 0.14;
  const nkMod = 1 + clamp(det.neck || 0, -1, 1) * 0.16;

  const ySole    = 0.0;
  const yAnkle   = 0.047 * H;
  const yKnee    = 0.288 * H;
  const yCrotch  = 0.486 * H;
  const yHip     = 0.528 * H;
  const yPelvis  = 0.558 * H;
  const yWaist   = 0.622 * H;
  const yMidSp   = 0.692 * H;
  const yChest   = 0.758 * H;
  const yShould  = 0.806 * H;
  const yNeckB   = 0.836 * H;
  const yHeadP   = 0.876 * H;
  const yHeadTop = H;
  const headH    = yHeadTop - (yHeadP - 0.012 * H);

  const shX    = (lerp(0.156, 0.192, male) + (mus - 0.5) * 0.022 + (wt - 0.5) * 0.010) * shMod * s;
  const armU   = 0.286 * s;
  const armF   = 0.256 * s;
  const handL  = 0.150 * s;
  const hipX   = lerp(0.094, 0.090, male) * (1 + (wt - 0.5) * 0.08) * s;

  const chestW = (lerp(0.144, 0.176, male) + (mus - 0.5) * 0.024 + (wt - 0.5) * 0.024) * shMod * s;
  const chestD = (lerp(0.100, 0.116, male) + (mus - 0.5) * 0.016 + (wt - 0.5) * 0.022) * s;
  const waistW = (lerp(0.114, 0.138, male) + (wt - 0.5) * 0.036 - (mus - 0.5) * 0.008) * s;
  const waistD = (lerp(0.086, 0.102, male) + (wt - 0.5) * 0.032) * s;
  const hipW   = (lerp(0.164, 0.160, male) + (wt - 0.5) * 0.030 + (mus - 0.5) * 0.008) * s;
  const hipD   = (lerp(0.106, 0.110, male) + (wt - 0.5) * 0.024) * s;
  const neckR  = (lerp(0.046, 0.056, male) + (mus - 0.5) * 0.006 + (wt - 0.5) * 0.005) * nkMod * s;

  const armR   = (lerp(0.038, 0.046, male) + (mus - 0.5) * 0.009 + (wt - 0.5) * 0.007) * s;
  const thighR = (lerp(0.070, 0.074, male) + (mus - 0.5) * 0.009 + (wt - 0.5) * 0.012) * s;
  const calfR  = (lerp(0.044, 0.049, male) + (mus - 0.5) * 0.006 + (wt - 0.5) * 0.006) * s;

  const headW  = (lerp(0.074, 0.080, male) * (1 + clamp(det.face_width || 0, -1, 1) * 0.11)) * Math.pow(s, 0.55);
  const headD  = (lerp(0.092, 0.099, male) * (1 + clamp(det.face_length || 0, -1, 1) * 0.04)) * Math.pow(s, 0.55);

  const v = (x, y, z) => new THREE.Vector3(x, y, z);
  const heads = new Array(BONE_DEFS.length);
  const tails = new Array(BONE_DEFS.length);

  heads[B.root]    = v(0, yPelvis, 0.004 * s);
  heads[B.spine04] = v(0, yWaist,  0.004 * s);
  heads[B.spine03] = v(0, yMidSp,  0.000);
  heads[B.spine02] = v(0, yChest, -0.006 * s);
  heads[B.neck01]  = v(0, yNeckB, -0.010 * s);
  heads[B.head]    = v(0, yHeadP, -0.004 * s);

  tails[B.root]    = heads[B.spine04].clone();
  tails[B.spine04] = heads[B.spine03].clone();
  tails[B.spine03] = heads[B.spine02].clone();
  tails[B.spine02] = heads[B.neck01].clone();
  tails[B.neck01]  = heads[B.head].clone();
  tails[B.head]    = v(0, yHeadTop, 0.004 * s);

  for (const [sg, suf] of [[1, "L"], [-1, "R"]]) {
    const zArm = -0.014 * s;
    const c = B["clavicle_" + suf], u = B["upperarm01_" + suf], l = B["lowerarm01_" + suf];
    const w = B["wrist_" + suf], m = B["metacarpal2_" + suf], f = B["finger3-1_" + suf];
    heads[c] = v(sg * 0.042 * s, yShould + 0.004 * s, zArm + 0.006 * s);
    heads[u] = v(sg * shX, yShould, zArm);
    heads[l] = v(sg * (shX + armU), yShould, zArm);
    heads[w] = v(sg * (shX + armU + armF), yShould, zArm);
    heads[m] = v(sg * (shX + armU + armF + handL * 0.45), yShould, zArm);
    heads[f] = v(sg * (shX + armU + armF + handL * 0.72), yShould, zArm);
    tails[c] = heads[u].clone();
    tails[u] = heads[l].clone();
    tails[l] = heads[w].clone();
    tails[w] = heads[m].clone();
    tails[m] = heads[f].clone();
    tails[f] = v(sg * (shX + armU + armF + handL), yShould, zArm);

    const ul = B["upperleg01_" + suf], ll = B["lowerleg01_" + suf], ft = B["foot_" + suf], to = B["toe1-1_" + suf];
    heads[ul] = v(sg * hipX, yHip, 0.002 * s);
    heads[ll] = v(sg * hipX, yKnee, 0.006 * s);
    heads[ft] = v(sg * hipX, yAnkle, -0.010 * s);
    heads[to] = v(sg * hipX, 0.018 * s, 0.095 * s);
    tails[ul] = heads[ll].clone();
    tails[ll] = heads[ft].clone();
    tails[ft] = heads[to].clone();
    tails[to] = v(sg * hipX, 0.014 * s, 0.175 * s);
  }

  return {
    H, s, male, mus, wt, det,
    ySole, yAnkle, yKnee, yCrotch, yHip, yPelvis, yWaist, yMidSp, yChest, yShould, yNeckB, yHeadP, yHeadTop, headH,
    shX, armU, armF, handL, hipX, chestW, chestD, waistW, waistD, hipW, hipD, neckR, armR, thighR, calfR,
    headW, headD, heads, tails
  };
}

/* ============================================================================
   SKINNED LOW-POLY MESH BUILDER WITH AUTOMATIC OUTWARD-NORMAL WINDING!
   ============================================================================ */
export class MeshBuilder {
  constructor() {
    this.seams = [];
    this.pos = []; this.uv = []; this.si = []; this.sw = []; this.idx = [];
  }
  addVert(x, y, z, u, v, b0, w0 = 1, b1 = 0, w1 = 0, b2 = 0, w2 = 0) {
    const id = this.pos.length / 3;
    const sum = (w0 + w1 + w2) || 1;
    this.pos.push(x, y, z);
    this.uv.push(u, v);
    this.si.push(b0, b1, b2, 0);
    this.sw.push(w0 / sum, w1 / sum, w2 / sum, 0);
    return id;
  }
  tri(a, b, c) { this.idx.push(a, b, c); }
  quad(a, b, c, d) { this.idx.push(a, b, c, a, c, d); }

  _pt(id) { return [this.pos[id * 3], this.pos[id * 3 + 1], this.pos[id * 3 + 2]]; }

  // Automatically detect whether (A[i], B[i], B[i+1], A[i+1]) faces outward from the ring's axis!
  _shouldFlip(rings) {
    if (rings.length < 2) return false;
    const r = Math.floor((rings.length - 1) / 2);
    const A = rings[r], B_ = rings[r + 1];
    const n = A.length - 1;
    // Ring center
    let cx = 0, cy = 0, cz = 0;
    for (let i = 0; i < n; i++) {
      const pa = this._pt(A[i]), pb = this._pt(B_[i]);
      cx += pa[0] + pb[0]; cy += pa[1] + pb[1]; cz += pa[2] + pb[2];
    }
    cx /= (2 * n); cy /= (2 * n); cz /= (2 * n);
    let dotSum = 0;
    for (let i = 0; i < n; i++) {
      const p0 = this._pt(A[i]), p1 = this._pt(B_[i]), p2 = this._pt(B_[i + 1]);
      const ux = p1[0] - p0[0], uy = p1[1] - p0[1], uz = p1[2] - p0[2];
      const vx = p2[0] - p0[0], vy = p2[1] - p0[1], vz = p2[2] - p0[2];
      const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
      const mx = (p0[0] + p1[0] + p2[0]) / 3 - cx;
      const my = (p0[1] + p1[1] + p2[1]) / 3 - cy;
      const mz = (p0[2] + p1[2] + p2[2]) / 3 - cz;
      dotSum += nx * mx + ny * my + nz * mz;
    }
    return dotSum < 0;
  }

  connectRings(rings, flipOverride = null) {
    for (const ring of rings) this.seams.push(ring[0], ring[ring.length-1]);
    const flip = flipOverride !== null ? flipOverride : this._shouldFlip(rings);
    for (let r = 0; r < rings.length - 1; r++) {
      const A = rings[r], B_ = rings[r + 1];
      const n = A.length - 1;
      for (let i = 0; i < n; i++) {
        if (flip) this.quad(A[i], A[i + 1], B_[i + 1], B_[i]);
        else this.quad(A[i], B_[i], B_[i + 1], A[i + 1]);
      }
    }
    return flip;
  }

  capRing(ring, cx, cy, cz, cu, cv, b0, w0, b1, w1, outDir = null) {
    const c = this.addVert(cx, cy, cz, cu, cv, b0, w0, b1, w1);
    const n = ring.length - 1;
    let flip = false;
    if (outDir && n > 0) {
      const p1 = this._pt(ring[0]), p2 = this._pt(ring[1]);
      const ux = p1[0] - cx, uy = p1[1] - cy, uz = p1[2] - cz;
      const vx = p2[0] - cx, vy = p2[1] - cy, vz = p2[2] - cz;
      const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
      flip = (nx * outDir[0] + ny * outDir[1] + nz * outDir[2]) < 0;
    }
    for (let i = 0; i < n; i++) {
      if (flip) this.tri(c, ring[i + 1], ring[i]);
      else this.tri(c, ring[i], ring[i + 1]);
    }
  }

  addLoft(ringSpecs, segs = 8, capStart = false, capEnd = false) {
    const rings = [];
    for (const sp of ringSpecs) {
      const ring = [];
      for (let i = 0; i <= segs; i++) {
        const u = i / segs;
        const a = -Math.PI + u * Math.PI * 2; // a = 0 at u = 0.5!
        const sa = Math.sin(a), ca = Math.cos(a);
        const pt = sp.pt(sa, ca, a, u);
        if (sp.skirt) {
          // Split the hem across both thighs, feathering the weights at the centre.
          const left = (1 - sp.w0) * (.5 + .5 * sa);
          ring.push(this.addVert(...pt, u, sp.v, B.root, sp.w0, B.upperleg01_L, left, B.upperleg01_R, 1-sp.w0-left));
          continue;
        }
        ring.push(this.addVert(pt[0], pt[1], pt[2], sp.u ? sp.u(u, a) : u, sp.v, sp.b0, sp.w0 ?? 1, sp.b1 ?? 0, sp.w1 ?? 0, sp.b2 ?? 0, sp.w2 ?? 0));
      }
      rings.push(ring);
    }
    this.connectRings(rings);
    const ringAvg = (ring) => {
      const n = ring.length - 1;
      let x = 0, y = 0, z = 0;
      for (let i = 0; i < n; i++) { const p = this._pt(ring[i]); x += p[0]; y += p[1]; z += p[2]; }
      return [x / n, y / n, z / n];
    };
    if (capStart && rings.length >= 2) {
      const c0 = ringAvg(rings[0]), c1 = ringAvg(rings[1]), s0 = ringSpecs[0];
      const out = [c0[0] - c1[0], c0[1] - c1[1], c0[2] - c1[2]];
      this.capRing(rings[0], c0[0], c0[1], c0[2], 0.5, s0.v, s0.b0, s0.w0 ?? 1, s0.b1 ?? 0, s0.w1 ?? 0, out);
    }
    if (capEnd && rings.length >= 2) {
      const c0 = ringAvg(rings[rings.length - 2]), c1 = ringAvg(rings[rings.length - 1]), s1 = ringSpecs[ringSpecs.length - 1];
      const out = [c1[0] - c0[0], c1[1] - c0[1], c1[2] - c0[2]];
      this.capRing(rings[rings.length - 1], c1[0], c1[1], c1[2], 0.5, s1.v, s1.b0, s1.w0 ?? 1, s1.b1 ?? 0, s1.w1 ?? 0, out);
    }
    return rings;
  }

  addBox(cx, cy, cz, sx, sy, sz, b0, uvBox = [0, 0, 1, 1], rx = 0, ry = 0, rz = 0) {
    const g = new THREE.BoxGeometry(sx, sy, sz);
    if (rx || ry || rz) {
      g.applyMatrix4(new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(rx, ry, rz)));
    }
    const P = g.attributes.position, U = g.attributes.uv, I = g.index;
    const base = this.pos.length / 3;
    const [u0, v0, u1, v1] = uvBox;
    for (let i = 0; i < P.count; i++) {
      this.addVert(P.getX(i) + cx, P.getY(i) + cy, P.getZ(i) + cz, lerp(u0, u1, U.getX(i)), lerp(v0, v1, U.getY(i)), b0, 1);
    }
    for (let i = 0; i < I.count; i += 3) this.tri(base + I.getX(i), base + I.getX(i + 1), base + I.getX(i + 2));
    g.dispose();
  }

  toGeometry() {
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.Float32BufferAttribute(this.pos, 3));
    g.setAttribute("uv", new THREE.Float32BufferAttribute(this.uv, 2));
    g.setAttribute("skinIndex", new THREE.Uint16BufferAttribute(this.si, 4));
    g.setAttribute("skinWeight", new THREE.Float32BufferAttribute(this.sw, 4));
    g.setIndex(this.idx);
    g.computeVertexNormals();
    // Match normals across duplicate UV endpoints. Leave intentional hard edges intact.
    const normal = g.attributes.normal;
    for (let i=0; i<this.seams.length; i+=2) {
      const a=this.seams[i], b=this.seams[i+1];
      if (Math.abs(this.pos[3*a]-this.pos[3*b])+Math.abs(this.pos[3*a+1]-this.pos[3*b+1])+Math.abs(this.pos[3*a+2]-this.pos[3*b+2]) > 1e-5) continue;
      const x=normal.getX(a)+normal.getX(b), y=normal.getY(a)+normal.getY(b), z=normal.getZ(a)+normal.getZ(b);
      const length=Math.hypot(x,y,z);
      if (length < 1e-6) continue;
      normal.setXYZ(a,x/length,y/length,z/length);
      normal.setXYZ(b,x/length,y/length,z/length);
    }
    g.computeBoundingSphere();
    return g;
  }
}

/* ============================================================================
   1. ANGULAR PLANAR LOW-POLY PS1 HEAD & EARS (Less rounded, realistic PS1 planes!)
   ============================================================================ */
export function buildHeadGeometry(M) {
  const mb = new MeshBuilder();
  const { yHeadP, yHeadTop, headH, headW, headD, male, det, s } = M;
  const cyBase = yHeadP - 0.010 * M.H;
  const zC = -0.002 * s;

  // Slightly leaner realistic adult skull proportions (less round/balloon-like)
  const wLean = headW * 0.99;
  const dLean = headD * 0.98;
  const jawW = 1 + clamp(det.jaw || 0, -1, 1) * 0.14 + (male - 0.5) * 0.08;
  const chinW = 1 + clamp(det.chin_width || 0, -1, 1) * 0.14 + (male - 0.5) * 0.05;
  const chinLen = clamp(det.chin || 0, -1, 1) * 0.007;
  const cheekP = clamp(det.cheekbones || 0, -1, 1) * 0.009;
  const fullness = clamp(det.face_fullness || 0, -1, 1) * 0.007;
  const noseW = 1 + clamp(det.nose_width || 0, -1, 1) * 0.20;
  const noseB = 1 + clamp(det.nose_bridge || 0, -1, 1) * 0.24;
  const noseL = clamp(det.nose_length || 0, -1, 1) * 0.005;

  // Matched 1:1 to 64x64 photo-realistic PS1 face texture (y_128 = (1 - v) * 128)
  const RINGS = [
    { f: -0.06, rx: 0.56,         rzF: 0.48, rzB: 0.54, v: 0.065, kind: "neck",   wH: 0.35 },
    { f:  0.01, rx: 0.44 * chinW, rzF: 0.78, rzB: 0.62, v: 0.155, kind: "chin",   wH: 0.94 },
    { f:  0.10, rx: 0.68 * jawW,  rzF: 0.90, rzB: 0.74, v: 0.220, kind: "jaw",    wH: 1.00 },
    { f:  0.20, rx: 0.80 * jawW,  rzF: 0.96, rzB: 0.84, v: 0.295, kind: "mouth",  wH: 1.00 },
    { f:  0.34, rx: 0.93,         rzF: 0.97, rzB: 0.94, v: 0.395, kind: "nose",   wH: 1.00 },
    { f:  0.48, rx: 0.96,         rzF: 0.93, rzB: 1.00, v: 0.508, kind: "eyes",   wH: 1.00 },
    { f:  0.59, rx: 0.97,         rzF: 0.98, rzB: 1.02, v: 0.585, kind: "brow",   wH: 1.00 },
    { f:  0.74, rx: 0.92,         rzF: 0.92, rzB: 0.99, v: 0.705, kind: "forehd", wH: 1.00 },
    { f:  0.87, rx: 0.78,         rzF: 0.77, rzB: 0.87, v: 0.825, kind: "hairln", wH: 1.00 },
    { f:  0.96, rx: 0.48,         rzF: 0.48, rzB: 0.54, v: 0.935, kind: "crown",  wH: 1.00 }
  ];

  // Extra loops around the bridge, sockets and cheeks for close views.
  const SEGS = M.lite ? 12 : 24;
  const rings = [];

  for (const r of RINGS) {
    const ring = [];
    const y0 = cyBase + r.f * headH - (r.kind === "chin" ? chinLen : 0);
    for (let i = 0; i <= SEGS; i++) {
      const t = i / SEGS;
      const a = -Math.PI + t * Math.PI * 2;
      const sa = Math.sin(a), ca = Math.cos(a);
      const front = Math.max(0, ca);
      const absA = Math.abs(a);

      let u;
      if (ca >= 0) {
        u = 0.5 + sa * 0.225 + (a / (Math.PI / 2)) * 0.108;
      } else {
        const sgn = a >= 0 ? 1 : -1;
        const backFrac = (absA - Math.PI / 2) / (Math.PI / 2);
        u = sgn > 0 ? lerp(0.833, 1.0, backFrac) : lerp(0.167, 0.0, backFrac);
      }

      // Planar squaring factor: flattens front face & side temples slightly so head reads angular, not spherical!
      const planeFlat = 1 - 0.08 * Math.pow(Math.sin(2 * a), 2);
      let rx = wLean * r.rx * planeFlat;
      let rz = dLean * (ca >= 0 ? r.rzF : r.rzB) * (ca > 0 ? (1 - 0.05 * Math.pow(front, 2)) : 1);

      if (r.kind === "chin") {
        rx *= 1 - 0.22 * Math.pow(front, 2);
      } else if (r.kind === "jaw") {
        // Crisp angular gonial jaw corner around ±58 deg
        const jawCorner = Math.exp(-Math.pow((absA - 1.02) / 0.34, 2));
        rx += (0.008 * male + fullness * 0.4) * jawCorner;
      }
      if (r.kind === "nose" || r.kind === "mouth") {
        // Sharp planar cheekbones + lean lower cheek taper
        const cheekBell = Math.exp(-Math.pow((absA - 0.78) / 0.32, 2));
        rx += (0.0055 + cheekP + fullness * 0.35) * cheekBell;
        rz += (0.004 + cheekP * 0.5) * cheekBell;
      }
      if (r.kind === "eyes" && ca > 0.3) {
        // Recessed realistic orbital sockets
        const eyeBell = Math.exp(-Math.pow((absA - 0.40) / 0.22, 2));
        rz -= 0.0085 * eyeBell;
      }
      if (r.kind === "brow" && ca > 0.35) {
        // Defined supraorbital brow ridge (especially on males)
        const browBell = Math.exp(-Math.pow(absA / 0.56, 2));
        rz += (0.0065 + 0.0045 * male) * browBell;
      }
      let y = y0;
      if ((r.kind === "nose" || r.kind === "eyes") && ca > 0.72) {
        // Crisp protruding 3D PS1 nose wedge (key to Silent Hill / PS1 profile!)
        const nWidth = 0.21 * noseW;
        const noseBell = Math.exp(-Math.pow(absA / nWidth, 2));
        if (r.kind === "nose") {
          rz += 0.020 * noseB * noseBell;
          y -= (0.004 + noseL) * noseBell;
        } else {
          rz += 0.012 * noseB * noseBell;
        }
      }
      if (r.kind === "mouth" && ca > 0.7) {
        rz += 0.0055 * Math.exp(-Math.pow(absA / 0.28, 2));
      }
      if (r.kind === "chin" && ca > 0.7) {
        rz += (0.0085 + 0.004 * male) * Math.exp(-Math.pow(absA / 0.34, 2));
      }

      ring.push(mb.addVert(sa * rx, y, zC + ca * rz, u, r.v, B.head, r.wH, B.neck01, 1 - r.wH));
    }
    rings.push(ring);
  }
  mb.connectRings(rings);
  mb.capRing(rings[rings.length - 1], 0, yHeadTop, zC - 0.004 * s, 0.5, 0.98, B.head, 1, 0, 0, [0, 1, 0]);
  mb.capRing(rings[0], 0, cyBase - 0.012 * headH, zC, 0.5, 0.04, B.neck01, 0.7, B.head, 0.3, [0, -1, 0]);

  const earSc = 1 + clamp(det.ears || 0, -1, 1) * 0.22;
  const earY = cyBase + 0.43 * headH;
  for (const sg of [-1, 1]) {
    const uEar = sg > 0 ? 0.833 : 0.167;
    mb.addBox(
      sg * (wLean * 0.94), earY, zC - 0.006 * s,
      0.012 * earSc * s, 0.040 * earSc * s, 0.018 * earSc * s,
      B.head, [uEar - 0.03, 0.42, uEar + 0.03, 0.54],
      0, sg * 0.22, sg * -0.08
    );
  }

  return mb.toGeometry();
}

/* ============================================================================
   2. 14 SCULPTED LOW-POLY PS1 HAIRSTYLES (Realistic closely-fitted PS1 volume)
   ============================================================================ */
export const HAIR_STYLES = [
  { id: "short05",    label: "Tousled Quiff" },
  { id: "short04",    label: "90s Curtains" },
  { id: "short01",    label: "Classic Side Part" },
  { id: "short03",    label: "Slicked Back" },
  { id: "short02",    label: "Textured Crew" },
  { id: "medium01",   label: "Wavy Sweep" },
  { id: "bob01",      label: "Classic PS1 Bob" },
  { id: "bob02",      label: "Layered Chin Bob" },
  { id: "ponytail01", label: "High Ponytail" },
  { id: "braid01",    label: "Low Braid" },
  { id: "long01",     label: "Long Straight" },
  { id: "long02",     label: "Long Wavy" },
  { id: "buzz01",     label: "Buzz Cut" },
  { id: "bald",       label: "Bald / Shaved" }
];

export function buildHairGeometry(M, styleId) {
  if (!styleId || styleId === "bald") return null;
  const mb = new MeshBuilder();
  const { yHeadP, headH, headW, headD, s } = M;
  const cyBase = yHeadP - 0.010 * M.H;
  const zC = -0.002 * s;
  const wLean = headW * 0.99, dLean = headD * 0.98;
  const SEGS = M.lite ? 12 : 20;

  const isLong = styleId === "long01" || styleId === "long02";
  const isBob = styleId === "bob01" || styleId === "bob02";
  const isMed = styleId === "medium01";
  const isQuiff = styleId === "short05";
  const isCurtains = styleId === "short04";
  const isPart = styleId === "short01";
  const isSlick = styleId === "short03";
  const isBuzz = styleId === "buzz01";

  // Realistic low-profile PS1 hair volume (hugs cranium naturally, never a puffy cartoon helmet!)
  const vol = isBuzz ? 1.02 : (isQuiff || isCurtains || isLong || isBob || isMed) ? 1.07 : 1.05;
  const topLift = isQuiff ? 0.016 * s : isSlick ? 0.013 * s : isCurtains || isPart ? 0.012 * s : isBuzz ? 0.004 * s : 0.010 * s;

  const capRings = [];
  const capSteps = [
    { f: 0.22, r: 0.95, v: 0.96, frontCut: 0.79 },
    { f: 0.42, r: 1.03, v: 0.76, frontCut: 0.78 },
    { f: 0.62, r: 1.06, v: 0.56, frontCut: 0.77 },
    { f: 0.80, r: 1.02, v: 0.36, frontCut: 0.80 },
    { f: 0.92, r: 0.84, v: 0.18, frontCut: 0.92 },
    { f: 1.01, r: 0.46, v: 0.05, frontCut: 1.01 }
  ];

  for (const st of capSteps) {
    const ring = [];
    for (let i = 0; i <= SEGS; i++) {
      const u = i / SEGS;
      const a = -Math.PI + u * Math.PI * 2;
      const sa = Math.sin(a), ca = Math.cos(a);
      const front = Math.max(0, ca);

      let f = st.f;
      if (front > 0.12) {
        const pull = Math.pow(front, 0.72);
        f = lerp(f, Math.max(f, st.frontCut), pull);
        if (isPart && st.f < 0.82) f -= 0.035 * Math.exp(-Math.pow((a - 0.42) / 0.45, 2));
        if (isQuiff && st.f >= 0.78) f += 0.030 * Math.pow(front, 1.4);
      }

      const y = cyBase + f * headH + (st.f > 0.76 ? topLift * ((st.f - 0.76) / 0.25) : 0);
      let rx = wLean * st.r * vol;
      let rz = dLean * st.r * (ca >= 0 ? vol * 0.99 : vol * 1.03);

      if ((isQuiff || isSlick) && st.f >= 0.76 && ca > 0.2) {
        rz += (isQuiff ? 0.013 : 0.009) * s * front;
      }
      const wave = isBuzz ? 0 : Math.sin(a * 5 + st.f * 4) * 0.0018 * s;
      ring.push(mb.addVert(sa * (rx + wave), y, zC + ca * (rz + wave), u, st.v, B.head, 1));
    }
    capRings.push(ring);
  }
  mb.connectRings(capRings);
  mb.capRing(capRings[capRings.length - 1], 0, cyBase + headH + topLift + 0.005 * s, zC - 0.005 * s, 0.5, 0.02, B.head, 1, 0, 0, [0, 1, 0]);

  const addLock = (pts, halfW, thick, bone = B.head) => {
    const rings = [];
    for (let k = 0; k < pts.length; k++) {
      const [px, py, pz, wScale] = pts[k];
      const hw = halfW * wScale, th = thick * (0.4 + 0.6 * wScale);
      const v = k / (pts.length - 1);
      rings.push([
        mb.addVert(px - hw, py, pz, 0.0, v, bone, 1),
        mb.addVert(px,      py, pz + th, 0.5, v, bone, 1),
        mb.addVert(px + hw, py, pz, 1.0, v, bone, 1),
        mb.addVert(px,      py, pz - th * 0.45, 0.5, v, bone, 1),
        mb.addVert(px - hw, py, pz, 0.0, v, bone, 1)
      ]);
    }
    mb.connectRings(rings);
  };

  const yBrow = cyBase + 0.63 * headH;
  const yFore = cyBase + 0.80 * headH;
  const yTop  = cyBase + 0.98 * headH + topLift;

  if (isQuiff) {
    // Sleek realistic swept front fringe (natural low-profile Silent Hill / PS1 silhouette)
    const locks = [
      [[ -0.020 * s, yTop - 0.006 * s, zC + dLean * 0.44, 0.95 ],
       [  0.006 * s, yTop + 0.003 * s, zC + dLean * 0.82, 1.05 ],
       [  0.036 * s, yFore + 0.010 * s, zC + dLean * 0.94, 0.85 ],
       [  0.062 * s, yFore - 0.012 * s, zC + dLean * 0.72, 0.25 ]],
      [[ -0.042 * s, yTop - 0.010 * s, zC + dLean * 0.44, 0.88 ],
       [ -0.014 * s, yTop + 0.002 * s, zC + dLean * 0.84, 0.96 ],
       [  0.012 * s, yFore + 0.002 * s, zC + dLean * 0.98, 0.78 ],
       [  0.034 * s, yFore - 0.018 * s, zC + dLean * 0.84, 0.20 ]]
    ];
    for (const lk of locks) addLock(lk, 0.025 * s, 0.010 * s);
  } else if (isCurtains) {
    for (const sg of [-1, 1]) {
      addLock([
        [ sg * 0.006 * s, yTop - 0.004 * s, zC + dLean * 0.56, 0.88 ],
        [ sg * 0.036 * s, yFore + 0.008 * s, zC + dLean * 0.96, 1.02 ],
        [ sg * 0.068 * s, yBrow + 0.002 * s, zC + dLean * 0.80, 0.80 ],
        [ sg * 0.078 * s, cyBase + 0.40 * headH, zC + dLean * 0.52, 0.24 ]
      ], 0.023 * s, 0.011 * s);
    }
  } else if (isPart) {
    addLock([
      [ -0.032 * s, yTop - 0.004 * s, zC + dLean * 0.64, 0.92 ],
      [  0.010 * s, yFore + 0.012 * s, zC + dLean * 0.96, 1.00 ],
      [  0.052 * s, yFore - 0.006 * s, zC + dLean * 0.84, 0.78 ],
      [  0.072 * s, yBrow + 0.006 * s, zC + dLean * 0.58, 0.24 ]
    ], 0.023 * s, 0.010 * s);
  } else if (isMed) {
    for (const sg of [-1, 1]) {
      addLock([
        [ sg * 0.016 * s, yTop - 0.005 * s, zC + dLean * 0.54, 0.92 ],
        [ sg * 0.054 * s, yFore + 0.004 * s, zC + dLean * 0.88, 0.96 ],
        [ sg * 0.080 * s, cyBase + 0.44 * headH, zC + dLean * 0.56, 0.82 ],
        [ sg * 0.084 * s, cyBase + 0.12 * headH, zC + dLean * 0.24, 0.30 ]
      ], 0.024 * s, 0.011 * s);
    }
  } else if (isBob || isLong) {
    const drop = isLong ? (styleId === "long02" ? -0.22 * s : -0.18 * s) : (styleId === "bob02" ? -0.02 * s : -0.04 * s);
    const flare = isLong ? 1.22 : 1.16;
    const drapeRings = [];
    const dSteps = [
      { y: cyBase + 0.72 * headH, r: 1.06, v: 0.25, b0: B.head, w0: 1.0, b1: B.spine02, w1: 0.0 },
      { y: cyBase + 0.40 * headH, r: 1.10, v: 0.48, b0: B.head, w0: 0.95, b1: B.spine02, w1: 0.05 },
      { y: cyBase + 0.08 * headH, r: flare, v: 0.72, b0: B.head, w0: isLong ? 0.6 : 0.9, b1: B.spine02, w1: isLong ? 0.4 : 0.1 },
      { y: cyBase + drop,         r: flare * (isLong ? 1.06 : 0.96), v: 0.98, b0: B.head, w0: isLong ? 0.25 : 0.85, b1: B.spine02, w1: isLong ? 0.75 : 0.15 }
    ];
    const ARC_N = 10;
    for (const st of dSteps) {
      const ring = [];
      for (let i = 0; i <= ARC_N; i++) {
        const u = i / ARC_N;
        const a = lerp(0.98, Math.PI * 2 - 0.98, u);
        const sa = Math.sin(a), ca = Math.cos(a);
        const wv = styleId === "long02" ? Math.sin(u * Math.PI * 6 + st.v * 5) * 0.007 * s : 0;
        ring.push(mb.addVert(sa * (wLean * st.r + wv), st.y, zC + ca * (dLean * st.r * 1.04 + wv), u, st.v, st.b0, st.w0, st.b1, st.w1));
      }
      drapeRings.push(ring);
    }
    mb.connectRings(drapeRings);
  } else if (styleId === "ponytail01" || styleId === "braid01") {
    const isBraid = styleId === "braid01";
    const tailPts = isBraid ? [
      [0, cyBase + 0.48 * headH, zC - dLean * 1.06, 0.75],
      [0, cyBase + 0.26 * headH, zC - dLean * 1.22, 0.90],
      [0, cyBase + 0.02 * headH, zC - dLean * 1.28, 0.76],
      [0, cyBase - 0.14 * s,     zC - dLean * 1.26, 0.54],
      [0, cyBase - 0.26 * s,     zC - dLean * 1.20, 0.22]
    ] : [
      [0, cyBase + 0.72 * headH, zC - dLean * 1.05, 0.65],
      [0, cyBase + 0.64 * headH, zC - dLean * 1.36, 1.10],
      [0, cyBase + 0.36 * headH, zC - dLean * 1.52, 1.24],
      [0, cyBase + 0.04 * headH, zC - dLean * 1.48, 0.90],
      [0, cyBase - 0.14 * s,     zC - dLean * 1.40, 0.28]
    ];
    if (!M.lite) {
      // Taper the tied hair in overlapping locks rather than ending in a slab.
      for (const side of [-1,1]) {
        addLock(tailPts.map(([x,y,z,width],i)=>[
          x+side*s*.017*width*Math.sin(i*(isBraid?2.2:.65)),
          y+(i===4 ? (.032+side*.018)*s : 0), z-.008*s, width*.78
        ]), .023*s, .019*s);
      }
    }
    addLock(tailPts, (isBraid ? 0.020 : 0.032) * s, (isBraid ? 0.020 : 0.028) * s);
  }

  return mb.toGeometry();
}

/* ============================================================================
   3. SCULPTED LOW-POLY PS1 BODY (Skin: Neck, Arms/Hands, Legs)
   ============================================================================ */
export function buildBodyGeometry(M, outfitId) {
  const def = OUTFIT_DEFS[outfitId] || OUTFIT_DEFS.male_casualsuit01;
  const mb = new MeshBuilder();
  const { s, neckR, armR, thighR, calfR, shX, armU, armF, handL, hipX, yAnkle, yKnee, yHip, yNeckB, yHeadP, yShould } = M;
  const zArm = -0.014 * s;

  mb.addLoft([
    { v: 0.95, b0: B.spine02, w0: 0.85, b1: B.neck01, w1: 0.15, pt: (sa, ca) => [sa * neckR * 1.32, yNeckB - 0.035 * s, -0.008 * s + ca * neckR * 1.22] },
    { v: 0.55, b0: B.neck01,  w0: 0.80, b1: B.spine02, w1: 0.20, pt: (sa, ca) => [sa * neckR * 1.00, yNeckB + 0.008 * s, -0.008 * s + ca * neckR * 0.96] },
    { v: 0.10, b0: B.head,    w0: 0.72, b1: B.neck01, w1: 0.28, pt: (sa, ca) => [sa * neckR * 0.92, yHeadP + 0.012 * s, -0.004 * s + ca * neckR * 0.92] }
  ], 8);

  for (const [sg, suf] of [[1, "L"], [-1, "R"]]) {
    const uB = B["upperarm01_" + suf], lB = B["lowerarm01_" + suf], wB = B["wrist_" + suf], mB = B["metacarpal2_" + suf], fB = B["finger3-1_" + suf];
    const x0 = shX, xElb = shX + armU, xWr = shX + armU + armF;
    const startX = def.sleeves === "long" ? xWr - 0.03 * s : def.sleeves === "short" ? x0 + armU * 0.44 : x0 - 0.01 * s;

    const armRings = [];
    if (def.sleeves === "none") {
      armRings.push({ x: startX, r: armR * 0.96, b0: uB, w0: 0.65, b1: B.spine02, w1: 0.35, v: 0.05 });
    }
    if (def.sleeves !== "long") {
      armRings.push({ x: startX + 0.01 * s, r: armR * 0.94, b0: uB, w0: 1.0, b1: lB, w1: 0.0, v: 0.18 });
      armRings.push({ x: xElb - 0.03 * s, r: armR * 0.84, b0: uB, w0: 0.75, b1: lB, w1: 0.25, v: 0.42 });
      armRings.push({ x: xElb, r: armR * 0.80, b0: uB, w0: 0.50, b1: lB, w1: 0.50, v: 0.50 });
      armRings.push({ x: xElb + 0.05 * s, r: armR * 0.82, b0: lB, w0: 0.88, b1: uB, w1: 0.12, v: 0.62 });
    } else {
      armRings.push({ x: xWr - 0.03 * s, r: armR * 0.66, b0: lB, w0: 0.85, b1: wB, w1: 0.15, v: 0.75 });
    }
    armRings.push({ x: xWr, r: armR * 0.58, b0: wB, w0: 0.65, b1: lB, w1: 0.35, v: 0.88 });

    mb.addLoft(armRings.map((ar) => ({
      v: ar.v, b0: ar.b0, w0: ar.w0, b1: ar.b1, w1: ar.w1,
      pt: (sa, ca) => [sg * ar.x, yShould + ca * ar.r, zArm + sa * ar.r * 0.94]
    })), 6, true, false);

    if (!M.lite) {
      // A shared palm, four tapered fingers and a thumb, all on the existing hand rig.
      const palm = (u, width, depth, v) => ({
        v, b0:wB, w0:1-u, b1:mB, w1:u,
        pt:(sa,ca)=>[sg*(xWr+handL*u), yShould+ca*depth*s, zArm+sa*width*s]
      });
      mb.addLoft([palm(0,.029,.019,.1),palm(.32,.039,.017,.28),palm(.55,.037,.012,.5)],8,false,true);
      for (let digit=0; digit<4; digit++) {
        const length = [.32,.43,.47,.425][digit];
        const section = (u, r) => ({
          v:.5+.45*u, b0:mB, w0:1-u, b1:fB, w1:u,
          pt:(sa,ca)=>[sg*(xWr+handL*(.49+u*length)), yShould+s*(ca*r-.014*u*u),
            zArm+s*((digit-1.5)*(.017+.002*u)+sa*r)]
        });
        mb.addLoft([section(0,.0095),section(.56,.0085),section(1,.006)],5,false,true);
      }
      const thumb = (u,r) => ({
        v:.25+.4*u, b0:wB, w0:.4*(1-u), b1:mB, w1:.6+.4*u,
        pt:(sa,ca)=>[sg*(xWr+handL*(.16+.46*u)),yShould+s*(ca*r-.018*u),zArm+s*(.023+.031*u+sa*r)]
      });
      mb.addLoft([thumb(0,.015),thumb(.55,.013),thumb(1,.009)],6,false,true);
    } else {
      mb.addLoft([
        { v: 0.10, b0: wB, w0: 0.75, b1: mB, w1: 0.25, pt: (sa, ca) => [sg * xWr, yShould + ca * 0.019 * s, zArm + sa * 0.032 * s] },
        { v: 0.48, b0: mB, w0: 0.80, b1: fB, w1: 0.20, pt: (sa, ca) => [sg * (xWr + handL * 0.48), yShould + ca * 0.016 * s, zArm + sa * 0.040 * s] },
        { v: 0.82, b0: fB, w0: 0.90, b1: mB, w1: 0.10, pt: (sa, ca) => [sg * (xWr + handL * 0.84), yShould + ca * 0.012 * s, zArm + sa * 0.033 * s] },
        { v: 0.98, b0: fB, w0: 1.00, b1: 0,  w1: 0.00, pt: (sa, ca) => [sg * (xWr + handL),        yShould + ca * 0.008 * s, zArm + sa * 0.020 * s] }
      ], 6, false, true);
      mb.addBox(sg * (xWr + handL * 0.36), yShould - 0.004 * s, zArm + 0.040 * s, handL * 0.35, 0.017 * s, 0.020 * s, mB, [0.2, 0.2, 0.8, 0.8], 0, sg * 0.45, 0);
    }
  }

  if (def.shorts || def.skirt) {
    const topY = def.skirt ? yKnee + 0.07 * s : yHip - 0.14 * s;
    for (const [sg, suf] of [[1, "L"], [-1, "R"]]) {
      const ul = B["upperleg01_" + suf], ll = B["lowerleg01_" + suf], ft = B["foot_" + suf];
      mb.addLoft([
        { v: 0.08, b0: ul, w0: 0.95, b1: ll, w1: 0.05, pt: (sa, ca) => [sg * hipX + sa * thighR * 0.78, topY, 0.005 * s + ca * thighR * 0.78] },
        { v: 0.34, b0: ul, w0: 0.50, b1: ll, w1: 0.50, pt: (sa, ca) => [sg * hipX + sa * calfR * 1.12, yKnee, 0.006 * s + ca * calfR * 1.12] },
        { v: 0.62, b0: ll, w0: 0.95, b1: ft, w1: 0.05, pt: (sa, ca) => [sg * hipX + sa * calfR * 1.06, lerp(yAnkle, yKnee, 0.58), -0.002 * s + ca * calfR * 1.10] },
        { v: 0.94, b0: ft, w0: 0.45, b1: ll, w1: 0.55, pt: (sa, ca) => [sg * hipX + sa * calfR * 0.70, yAnkle + 0.01 * s, -0.008 * s + ca * calfR * 0.74] }
      ], 6);
    }
  }

  return mb.toGeometry();
}

/* ============================================================================
   4. SCULPTED LOW-POLY PS1 OUTFIT (Zero sleeve stripe, zero shoulder spikes!)
   ============================================================================ */
export function buildOutfitGeometry(M, outfitId) {
  const def = OUTFIT_DEFS[outfitId] || OUTFIT_DEFS.male_casualsuit01;
  const mb = new MeshBuilder();
  const { s, male, chestW, chestD, waistW, waistD, hipW, hipD, neckR, armR, thighR, calfR,
    shX, armU, armF, hipX, yAnkle, yKnee, yCrotch, yHip, yPelvis, yWaist, yMidSp, yChest, yShould, yNeckB } = M;
  const zArm = -0.014 * s;
  const pad = def.jacket ? 1.07 : 1.02;

  const torsoPt = (rx, rz, y, zOff = 0, bust = 0) => (sa, ca, a) => {
    let z = zOff + ca * rz;
    if (bust > 0 && ca > 0.25) {
      const side = Math.exp(-Math.pow((Math.abs(a) - 0.48) / 0.42, 2));
      z += bust * side * Math.pow(ca, 0.8);
    }
    return [sa * rx, y, z];
  };

  const femBust = (1 - male) * 0.030 * s;
  const malePec = male * 0.012 * s;

  const torsoRings = mb.addLoft([
    { v: 0.40, b0: B.root,    w0: 1.00, b1: 0,         w1: 0.00, pt: torsoPt(hipW * 0.92,   hipD * 0.94,   yCrotch + 0.015 * s, 0.002 * s) },
    { v: 0.44, b0: B.root,    w0: 0.95, b1: B.spine04, w1: 0.05, pt: torsoPt(hipW * 1.01,   hipD * 1.01,   yHip,                0.002 * s) },
    { v: 0.49, b0: B.root,    w0: 0.65, b1: B.spine04, w1: 0.35, pt: torsoPt(hipW * 0.96,   hipD * 0.96,   yPelvis,             0.004 * s) },
    { v: 0.59, b0: B.spine04, w0: 0.80, b1: B.spine03, w1: 0.20, pt: torsoPt(waistW * pad,  waistD * pad,  yWaist,              0.004 * s) },
    { v: 0.71, b0: B.spine03, w0: 0.72, b1: B.spine02, w1: 0.28, pt: torsoPt(lerp(waistW, chestW, 0.62) * pad, lerp(waistD, chestD, 0.62) * pad, yMidSp, 0.001 * s, femBust * 0.45) },
    { v: 0.84, b0: B.spine02, w0: 0.90, b1: B.spine03, w1: 0.10, pt: torsoPt(chestW * pad,  chestD * pad,  yChest,             -0.005 * s, femBust + malePec) },
    { v: 0.93, b0: B.spine02, w0: 0.92, b1: B.neck01,  w1: 0.08, pt: torsoPt(shX * 0.94,    chestD * 0.80, yShould + 0.014 * s, -0.010 * s) },
    { v: 0.98, b0: B.neck01,  w0: 0.40, b1: B.spine02, w1: 0.60, pt: torsoPt(neckR * 1.32,  neckR * 1.24,  yNeckB - 0.008 * s,  -0.010 * s) }
  ], M.lite ? 10 : 16);
  // A turned collar follows the neck. Ease the hem over the waist and
  // gather the trouser fabric into the cuffs on the close rig only.
  if(!M.lite && !def.jacket) {
    mb.addLoft([0,1,2].map((i)=>({
      v:.949+i*.014,b0:B.neck01,w0:.42,b1:B.spine02,w1:.58,
      pt:(sn,cs)=>[sn*neckR*(1.43-i*.086),yNeckB+s*(-.019+i*.018-.016*Math.max(0,cs)),cs*neckR*(1.34-i*.07)-.01*s]
    })),14);
  }
  if (!def.skirt) {
    mb.capRing(torsoRings[0], 0, yCrotch, 0.002 * s, 0.5, 0.38, B.root, 1, 0, 0, [0, -1, 0]);
  }
  if (def.jacket) {
    mb.addLoft([
      { v: 0.94, b0: B.spine02, w0: 0.7, b1: B.neck01, w1: 0.3, pt: torsoPt(neckR * 1.38, neckR * 1.30, yNeckB - 0.012 * s, -0.010 * s) },
      { v: 0.99, b0: B.neck01,  w0: 0.7, b1: B.spine02, w1: 0.3, pt: torsoPt(neckR * 1.44, neckR * 1.34, yNeckB + 0.020 * s, -0.012 * s) }
    ], 10);
  }

  // Smooth Rounded Shoulders & Sleeves (u clamped to pure jacket/shirt fabric [0.02..0.30] -> ZERO white stripe!)
  if (def.sleeves !== "none") {
    const slPad = def.jacket ? 1.14 : 1.07;
    const slU = (u) => 0.04 + u * 0.24;
    for (const [sg, suf] of [[1, "L"], [-1, "R"]]) {
      const uB = B["upperarm01_" + suf], lB = B["lowerarm01_" + suf], wB = B["wrist_" + suf];
      const xElb = shX + armU, xWr = shX + armU + armF;
      // Smooth rounded shoulder cap weighted purely to upperarm01 at deltoid -> zero spiked corners!
      const rings = [
        { x: shX - 0.028 * s, yOff: -0.008 * s, r: armR * 0.84 * slPad, b0: B.spine02, w0: 0.88, b1: uB, w1: 0.12, v: 0.92 },
        { x: shX + 0.004 * s, yOff: -0.004 * s, r: armR * 1.02 * slPad, b0: uB, w0: 0.72, b1: B.spine02, w1: 0.28, v: 0.86 },
        { x: shX + 0.048 * s, yOff:  0.000,     r: armR * 1.02 * slPad, b0: uB, w0: 0.98, b1: B.spine02, w1: 0.02, v: 0.79 },
        { x: shX + armU * 0.50, yOff: 0.000,    r: armR * 0.96 * slPad, b0: uB, w0: 0.96, b1: lB, w1: 0.04, v: 0.72 }
      ];
      if (def.sleeves === "long") {
        rings.push(
          { x: xElb, yOff: 0, r: armR * 0.90 * slPad, b0: uB, w0: 0.50, b1: lB, w1: 0.50, v: 0.64 },
          { x: lerp(xElb, xWr, 0.55), yOff: 0, r: armR * 0.84 * slPad, b0: lB, w0: 0.90, b1: wB, w1: 0.10, v: 0.57 },
          { x: xWr - 0.025 * s, yOff: 0, r: armR * 0.78 * slPad, b0: lB, w0: 0.65, b1: wB, w1: 0.35, v: 0.52 }
        );
      }
      if (!M.lite && def.sleeves === "long") {
        rings.splice(4,0,{ x:xElb-.048*s, yOff:0, r:armR*.95*slPad, b0:uB, w0:.94, b1:lB, w1:.06, v:.67 });
        rings.splice(6,0,{ x:xElb+.046*s, yOff:0, r:armR*.94*slPad, b0:lB, w0:.93, b1:uB, w1:.07, v:.61 });
        rings.push({ x:xWr-.012*s, yOff:0, r:armR*.72*slPad, b0:lB, w0:.83, b1:wB, w1:.17, v:.50 });
      }
      mb.addLoft(rings.map((ar) => ({
        v: ar.v, u: slU, b0: ar.b0, w0: ar.w0, b1: ar.b1, w1: ar.w1,
        pt: (sa, ca) => [sg * ar.x, yShould + ar.yOff + ca * ar.r, zArm + sa * ar.r * 0.96]
      })), 8, true, true);
    }
  }

  // Lower Garment: Skirt OR Trousers / Shorts
  if (def.skirt) {
    const yHem = yKnee + 0.04 * s;
    mb.addLoft([
      { v: 0.44, b0: B.root, w0: 1.00, b1: 0, w1: 0.00, pt: torsoPt(hipW * 1.02, hipD * 1.02, yHip, 0.002 * s) },
      { v: 0.26, b0: B.root, w0: 0.66, skirt: true, pt: torsoPt(hipW * 1.24, hipD * 1.20, lerp(yHip, yHem, 0.5), 0.003 * s) },
      { v: 0.04, b0: B.root, w0: 0.32, skirt: true, pt: torsoPt(hipW * 1.46, hipD * 1.34, yHem, 0.004 * s) }
    ], 12);
  } else {
    const pPad = 1.04;
    for (const [sg, suf] of [[1, "L"], [-1, "R"]]) {
      const ul = B["upperleg01_" + suf], ll = B["lowerleg01_" + suf], ft = B["foot_" + suf];
      const legSpecs = [
        { v: 0.44, b0: B.root, w0: 0.76, b1: ul, w1: 0.24, pt: (sa, ca) => [sg * hipX * 0.82 + sa * thighR * 1.04 * pPad, yPelvis - 0.010 * s, 0.003 * s + ca * thighR * 1.08 * pPad] },
        { v: 0.34, b0: ul,     w0: 0.92, b1: B.root, w1: 0.08, pt: (sa, ca) => [sg * hipX + sa * thighR * 0.98 * pPad, yHip - 0.14 * s, 0.004 * s + ca * thighR * 0.98 * pPad] }
      ];
      if (!def.shorts) {
        legSpecs.push(
          { v: 0.23, b0: ul, w0: 0.52, b1: ll, w1: 0.48, pt: (sa, ca) => [sg * hipX + sa * calfR * 1.30 * pPad, yKnee, 0.006 * s + ca * calfR * 1.30 * pPad] },
          { v: 0.12, b0: ll, w0: 0.92, b1: ft, w1: 0.08, pt: (sa, ca) => [sg * hipX + sa * calfR * 1.22 * pPad, lerp(yAnkle, yKnee, 0.50), -0.002 * s + ca * calfR * 1.22 * pPad] },
          ...(!M.lite ? [.074,.049,.03].map((dy,i)=>({
            v:.039+dy*.32,b0:ll,w0:.81,b1:ft,w1:.19,pt:(sn,cs)=>[
              sg*hipX+sn*calfR*pPad*(i===1 ? 1.13 : 1.24),
              yAnkle+s*(dy+cs*.008),-.006*s+cs*calfR*1.25*pPad]
          })) : []),
          { v: 0.03, b0: ft, w0: 0.35, b1: ll, w1: 0.65, pt: (sa, ca) => [sg * hipX + sa * calfR * 1.10 * pPad, yAnkle + 0.004 * s, -0.008 * s + ca * calfR * 1.12 * pPad] }
        );
      }
      if (!def.shorts && !M.lite) {
        const fold = (offset, weight, v) => ({
          v, b0:ul, w0:weight, b1:ll, w1:1-weight,
          pt:(sa,ca)=>[sg*hipX+sa*calfR*1.31, yKnee+offset*s, .003*s+ca*calfR*1.39]
        });
        legSpecs.splice(2,0,fold(.058,.94,.26));
        legSpecs.splice(4,0,fold(-.054,.06,.20));
      }
      mb.addLoft(legSpecs, M.lite ? 8 : 10, false, true);
    }
  }

  return mb.toGeometry();
}

/* ============================================================================
   5. SCULPTED LOW-POLY PS1 SHOES
   ============================================================================ */
export function buildShoesGeometry(M) {
  const mb = new MeshBuilder();
  const { s, hipX, yAnkle } = M;
  for (const [sg, suf] of [[1, "L"], [-1, "R"]]) {
    const ft = B["foot_" + suf], to = B["toe1-1_" + suf];
    const x = sg * hipX;
    if (!M.lite) {
      // A flat rubber outsole with a flex zone beneath the ball of the foot.
      const sole = (y, w) => ({
        v:.1, u:()=>.05, b0:ft, w0:1,
        pt:(sa,ca)=>[x+sa*w*s, y*s, (.058+ca*.128)*s]
      });
      const rings = mb.addLoft([sole(0,.048),sole(.014,.051),sole(.019,.048)],12,true,true);
      for (const ring of rings) for (const id of ring) {
        const flex = clamp((mb.pos[id*3+2]/s-.04)/.1,0,1);
        mb.si[id*4+1]=to; mb.sw[id*4]=1-flex; mb.sw[id*4+1]=flex;
      }
    }
    mb.addLoft([
      { v: 0.92, b0: ft, w0: 1.00, b1: to, w1: 0.00, pt: (sa, ca) => [x + sa * 0.044 * s, (0.044 + ca * 0.044) * s, -0.062 * s] },
      { v: 0.65, b0: ft, w0: 0.80, b1: to, w1: 0.20, pt: (sa, ca) => [x + sa * 0.048 * s, (0.043 + ca * 0.043) * s,  0.025 * s] },
      { v: 0.32, b0: to, w0: 0.70, b1: ft, w1: 0.30, pt: (sa, ca) => [x + sa * 0.050 * s, (0.030 + ca * 0.030) * s,  0.125 * s] },
      { v: 0.08, b0: to, w0: 1.00, b1: ft, w1: 0.00, pt: (sa, ca) => [x + sa * 0.034 * s, (0.019 + ca * 0.019) * s,  0.184 * s] }
    ], 8, true, true);
    mb.addLoft([
      { v: 0.25, b0: ft, w0: 0.9, b1: B["lowerleg01_" + suf], w1: 0.1, pt: (sa, ca) => [x + sa * 0.044 * s, yAnkle - 0.022 * s, -0.010 * s + ca * 0.046 * s] },
      { v: 0.05, b0: ft, w0: 0.6, b1: B["lowerleg01_" + suf], w1: 0.4, pt: (sa, ca) => [x + sa * 0.042 * s, yAnkle + 0.018 * s, -0.010 * s + ca * 0.044 * s] }
    ], 8);
  }
  return mb.toGeometry();
}

/* ============================================================================
   6. SCULPTED LOW-POLY PS1 HATS
   ============================================================================ */
export const HAT_STYLES = [
  { id: "fedora01", label: "Fedora" },
  { id: "cap01",    label: "Baseball Cap" },
  { id: "beanie01", label: "Knit Beanie" }
];

export function buildHatGeometry(M, hatId) {
  if (!hatId) return null;
  const mb = new MeshBuilder();
  const { yHeadP, headH, headW, headD, s } = M;
  const y0 = yHeadP - 0.012 * M.H + 0.78 * headH;
  const zC = -0.002 * s;

  if (hatId === "fedora01") {
    mb.addLoft([
      { v: 0.90, b0: B.head, pt: (sa, ca) => [sa * headW * 1.75, y0 - 0.005 * s, zC + ca * headD * 1.65] },
      { v: 0.72, b0: B.head, pt: (sa, ca) => [sa * headW * 1.15, y0 + 0.006 * s, zC + ca * headD * 1.15] },
      { v: 0.35, b0: B.head, pt: (sa, ca) => [sa * headW * 1.02, y0 + 0.088 * s, zC + ca * headD * 1.02] },
      { v: 0.08, b0: B.head, pt: (sa, ca) => [sa * headW * 0.68, y0 + 0.098 * s, zC + ca * headD * 0.85] }
    ], 12, false, true);
  } else if (hatId === "cap01") {
    mb.addLoft([
      { v: 0.85, b0: B.head, pt: (sa, ca) => [sa * headW * 1.14, y0, zC + ca * headD * 1.16] },
      { v: 0.45, b0: B.head, pt: (sa, ca) => [sa * headW * 1.08, y0 + 0.056 * s, zC + ca * headD * 1.08] },
      { v: 0.10, b0: B.head, pt: (sa, ca) => [sa * headW * 0.56, y0 + 0.086 * s, zC + ca * headD * 0.58] }
    ], 10, false, true);
    mb.addBox(0, y0 + 0.004 * s, zC + headD * 1.48, headW * 1.62, 0.012 * s, headD * 0.92, B.head, [0.1, 0.6, 0.9, 0.95], 0.12, 0, 0);
  } else if (hatId === "beanie01") {
    mb.addLoft([
      { v: 0.92, b0: B.head, pt: (sa, ca) => [sa * headW * 1.18, y0 - 0.010 * s, zC + ca * headD * 1.18] },
      { v: 0.55, b0: B.head, pt: (sa, ca) => [sa * headW * 1.14, y0 + 0.048 * s, zC + ca * headD * 1.14] },
      { v: 0.14, b0: B.head, pt: (sa, ca) => [sa * headW * 0.72, y0 + 0.102 * s, zC + ca * headD * 0.78] }
    ], 10, false, true);
  }
  return mb.toGeometry();
}
