/* Vivid 3D Skinned (Flayed / Ecorche) Body Hallucination System for The Vela Keys.
   Builds a single pooled, 26-bone rigged anatomical flayed human with:
   - 256x256 procedural anatomical face + bump map (lidless bloodshot sockets,
     exposed piriform nasal cavity, striated masseter/zygomatic muscle bands,
     lipless grinning teeth and bleeding gums, exposed veins and fascia)
   - 256x256 procedural anatomical full-body musculature + bump map (pectorals,
     sternum, exposed intercostal ribs, rectus abdominis, obliques, back spine
     & trapezius, deltoids, silvery-white tendons, branching veins, blood runs)
   - 3D anatomical overlays bound to the skeleton: protruding curved ribcage,
     sternum, clavicles, spinal vertebrae, bulging 3D bloodshot eyeballs,
     3D exposed teeth arch, ridged neck trachea, and ragged hanging fascia strips
   - Pooled arterial blood-drip particle emitter (zero per-frame allocations)
   - Four terrifying manifestation modes:
       "lurker"      - close-range streetlamp/alley/car-side apparition with
                       Jacob's Ladder head spasms that lunges or snaps out
       "behind_you"  - ragged breathing behind your neck; turn around into it
       "chase"       - erratic, twitching flayed pursuer sprinting around cars
                       and walls with screaming horror violins
       "car_flash"   - roadside/headlight apparition beside a parked car */
import * as THREE from "three";
import { BONE_DEFS, B, computeMetrics, buildHeadGeometry } from "./ps1char_geo.js?v=dev";
import { loadHumanData, buildClips } from "./human.js?v=dev";

const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const lerp = (a, b, t) => a + (b - a) * t;

const _vA = new THREE.Vector3();
const _vB = new THREE.Vector3();
const _vFwd = new THREE.Vector3();
const _qTmp = new THREE.Quaternion();
const _eTmp = new THREE.Euler();
const _qPt = { x: 0, z: 0 };
const _hitRes = { t: 1, nx: 0, ny: 0, nz: 0 };

const FLAYED_PARAMS = {
  sex: 0.72,
  age: 34,
  muscle: 0.74,
  weight: 0.24,
  height: 0.74, // ~6'2" gaunt, towering silhouette
  proportions: 0.7,
  detail: {
    face_width: -0.14,
    face_length: 0.14,
    face_fullness: -0.78,
    cheekbones: 0.85,
    jaw: 0.42,
    chin: 0.18,
    eye_size: 0.22,
    eye_spacing: 0.06,
    nose_width: -0.22,
    nose_bridge: 0.3,
    mouth_width: 0.24,
    shoulders: 0.18,
    neck: -0.18
  }
};

/* ============================================================================
   SELF-CONTAINED RIGGED MESH BUILDER WITH OUTWARD-NORMAL LOFTING
   ============================================================================ */
class FlayedMeshBuilder {
  constructor() {
    this.seams = [];
    this.pos = [];
    this.uv = [];
    this.si = [];
    this.sw = [];
    this.idx = [];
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

  _pt(id) {
    return [this.pos[id * 3], this.pos[id * 3 + 1], this.pos[id * 3 + 2]];
  }

  _shouldFlip(rings) {
    if (rings.length < 2) return false;
    const r = Math.floor((rings.length - 1) / 2);
    const A = rings[r], B_ = rings[r + 1];
    const n = A.length - 1;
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

  connectRings(rings) {
    const flip = this._shouldFlip(rings);
    for (let r = 0; r < rings.length - 1; r++) {
      const A = rings[r], B_ = rings[r + 1];
      for (let i = 0; i < A.length - 1; i++) {
        if (flip) this.quad(A[i], A[i + 1], B_[i + 1], B_[i]);
        else this.quad(A[i], B_[i], B_[i + 1], A[i + 1]);
      }
    }
    for (let r = 0; r < rings.length; r++) {
      const ring = rings[r];
      if (ring.length > 2) this.seams.push(ring[0], ring[ring.length - 1]);
    }
  }

  capRing(ring, cx, cy, cz, u, v, b0, w0, b1, w1, outDir) {
    const c = this.addVert(cx, cy, cz, u, v, b0, w0, b1, w1);
    const p0 = this._pt(ring[0]), p1 = this._pt(ring[1]);
    const ux = p0[0] - cx, uy = p0[1] - cy, uz = p0[2] - cz;
    const vx = p1[0] - cx, vy = p1[1] - cy, vz = p1[2] - cz;
    const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
    const flip = (nx * outDir[0] + ny * outDir[1] + nz * outDir[2]) < 0;
    for (let i = 0; i < ring.length - 1; i++) {
      if (flip) this.tri(c, ring[i + 1], ring[i]);
      else this.tri(c, ring[i], ring[i + 1]);
    }
  }

  addLoft(ringSpecs, segs, capStart = false, capEnd = false) {
    const rings = [];
    for (const sp of ringSpecs) {
      const ring = [];
      for (let i = 0; i <= segs; i++) {
        const u = i / segs;
        const a = -Math.PI + u * Math.PI * 2;
        const pt = sp.pt(Math.sin(a), Math.cos(a), a);
        const uu = sp.u ? sp.u(u, a) : u;
        ring.push(this.addVert(pt[0], pt[1], pt[2], uu, sp.v, sp.b0, sp.w0 ?? 1, sp.b1 ?? 0, sp.w1 ?? 0, sp.b2 ?? 0, sp.w2 ?? 0));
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
      this.capRing(rings[0], c0[0], c0[1], c0[2], 0.5, s0.v, s0.b0, s0.w0 ?? 1, s0.b1 ?? 0, s0.w1 ?? 0,
        [c0[0] - c1[0], c0[1] - c1[1], c0[2] - c1[2]]);
    }
    if (capEnd && rings.length >= 2) {
      const c0 = ringAvg(rings[rings.length - 2]), c1 = ringAvg(rings[rings.length - 1]), s1 = ringSpecs[ringSpecs.length - 1];
      this.capRing(rings[rings.length - 1], c1[0], c1[1], c1[2], 0.5, s1.v, s1.b0, s1.w0 ?? 1, s1.b1 ?? 0, s1.w1 ?? 0,
        [c1[0] - c0[0], c1[1] - c0[1], c1[2] - c0[2]]);
    }
    return rings;
  }

  addTube(pts, radFn, segs, b0, w0 = 1, b1 = 0, w1 = 0) {
    // Sweeps a curved tube along 3D polyline pts [[x,y,z], ...] for 3D ribs, clavicles, tendons
    const rings = [];
    for (let k = 0; k < pts.length; k++) {
      const p = pts[k];
      const pPrev = pts[Math.max(0, k - 1)];
      const pNext = pts[Math.min(pts.length - 1, k + 1)];
      let tx = pNext[0] - pPrev[0], ty = pNext[1] - pPrev[1], tz = pNext[2] - pPrev[2];
      const tl = Math.hypot(tx, ty, tz) || 1;
      tx /= tl; ty /= tl; tz /= tl;
      // Avoid parallel up vector on vertical tubes (sternum, spine, patella)
      const ux = Math.abs(ty) > 0.85 ? 0 : 0;
      const uy = Math.abs(ty) > 0.85 ? 0 : 1;
      const uz = Math.abs(ty) > 0.85 ? 1 : 0;
      let nx = ty * uz - tz * uy, ny = tz * ux - tx * uz, nz = tx * uy - ty * ux;
      let nl = Math.hypot(nx, ny, nz);
      if (nl < 1e-4) { nx = 1; ny = 0; nz = 0; nl = 1; }
      nx /= nl; ny /= nl; nz /= nl;
      const bx = ty * nz - tz * ny, by = tz * nx - tx * nz, bz = tx * ny - ty * nx;
      const t = pts.length > 1 ? k / (pts.length - 1) : 0;
      const r = typeof radFn === "function" ? radFn(t) : radFn;
      const ring = [];
      for (let i = 0; i <= segs; i++) {
        const u = i / segs, a = u * Math.PI * 2;
        const ca = Math.cos(a), sa = Math.sin(a);
        const rx = (nx * ca + bx * sa) * r;
        const ry = (ny * ca + by * sa) * r;
        const rz = (nz * ca + bz * sa) * r;
        ring.push(this.addVert(p[0] + rx, p[1] + ry, p[2] + rz, u, t, b0, w0, b1, w1));
      }
      rings.push(ring);
    }
    this.connectRings(rings);
  }

  addStrip(pts, halfW, b0, w0 = 1, b1 = 0, w1 = 0) {
    // Ragged hanging torn-fascia / flayed-skin strip
    for (let k = 0; k < pts.length - 1; k++) {
      const p0 = pts[k], p1 = pts[k + 1];
      const t0 = k / (pts.length - 1), t1 = (k + 1) / (pts.length - 1);
      const wA = halfW * (1 - t0 * 0.65), wB = halfW * (1 - t1 * 0.65);
      const a = this.addVert(p0[0] - wA, p0[1], p0[2] - wA * 0.35, 0, t0, b0, w0, b1, w1);
      const b = this.addVert(p0[0] + wA, p0[1], p0[2] + wA * 0.35, 1, t0, b0, w0, b1, w1);
      const c = this.addVert(p1[0] + wB, p1[1], p1[2] + wB * 0.35, 1, t1, b0, w0, b1, w1);
      const d = this.addVert(p1[0] - wB, p1[1], p1[2] - wB * 0.35, 0, t1, b0, w0, b1, w1);
      this.quad(a, b, c, d);
    }
  }

  toGeometry() {
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.Float32BufferAttribute(this.pos, 3));
    g.setAttribute("uv", new THREE.Float32BufferAttribute(this.uv, 2));
    g.setAttribute("skinIndex", new THREE.Uint16BufferAttribute(this.si, 4));
    g.setAttribute("skinWeight", new THREE.Float32BufferAttribute(this.sw, 4));
    g.setIndex(this.idx);
    g.computeVertexNormals();
    const normal = g.attributes.normal;
    for (let i = 0; i < this.seams.length; i += 2) {
      const a = this.seams[i], b = this.seams[i + 1];
      if (Math.abs(this.pos[3 * a] - this.pos[3 * b]) +
          Math.abs(this.pos[3 * a + 1] - this.pos[3 * b + 1]) +
          Math.abs(this.pos[3 * a + 2] - this.pos[3 * b + 2]) > 1e-5) continue;
      const x = normal.getX(a) + normal.getX(b);
      const y = normal.getY(a) + normal.getY(b);
      const z = normal.getZ(a) + normal.getZ(b);
      const len = Math.hypot(x, y, z);
      if (len < 1e-6) continue;
      normal.setXYZ(a, x / len, y / len, z / len);
      normal.setXYZ(b, x / len, y / len, z / len);
    }
    g.computeBoundingSphere();
    return g;
  }
}

/* ============================================================================
   1. SCULPTED FULL NAKED FLAYED ANATOMY GEOMETRY (26-bone rigged)
   UV Layout (256x256):
     Torso & Neck : u = 0..1 (u=0.5 front sternum/abs, u=0/1 spine), v = 0.42..0.99
     Arms & Hands : u = 0.02..0.48, v = 0.02..0.40
     Legs & Feet  : u = 0.52..0.98, v = 0.02..0.40
   ============================================================================ */
export function buildFlayedBodyGeometry(M) {
  const mb = new FlayedMeshBuilder();
  const {
    s, chestW, chestD, waistW, waistD, hipW, hipD, neckR, armR, thighR, calfR,
    shX, armU, armF, handL, hipX,
    yAnkle, yKnee, yCrotch, yHip, yPelvis, yWaist, yMidSp, yChest, yShould, yNeckB, yHeadP
  } = M;
  const zArm = -0.014 * s;

  // Sculpted sinewy naked torso with defined pectorals, sunken subcostal ribcage,
  // hollow waist, iliac crest hips, shoulder blades, and dorsal spine groove
  const torsoPt = (rx, rz, y, zOff = 0, pec = 0, ribPinch = 0, spineGroove = 0) => (sa, ca, a) => {
    const absA = Math.abs(a);
    let rxi = rx, z = zOff + ca * rz;
    if (pec > 0 && ca > 0.25) {
      const side = Math.exp(-Math.pow((absA - 0.52) / 0.36, 2));
      z += pec * side * Math.pow(ca, 0.75);
      // Sternum dip right on midline
      z -= pec * 0.35 * Math.exp(-Math.pow(absA / 0.16, 2));
    }
    if (ribPinch !== 0) {
      const sideFlank = Math.exp(-Math.pow((absA - 1.35) / 0.45, 2));
      rxi += ribPinch * sideFlank;
    }
    if (spineGroove > 0 && ca < -0.55) {
      const backMid = Math.exp(-Math.pow((Math.PI - absA) / 0.24, 2));
      z += spineGroove * backMid; // indents inward toward +z along center back
    }
    return [sa * rxi, y, z];
  };

  const torsoRings = mb.addLoft([
    { v: 0.43, b0: B.root,    w0: 1.00, b1: 0,         w1: 0.00, pt: torsoPt(hipW * 0.80,   hipD * 0.84,   yCrotch + 0.012 * s, 0.002 * s) },
    { v: 0.47, b0: B.root,    w0: 0.92, b1: B.spine04, w1: 0.08, pt: torsoPt(hipW * 0.94,   hipD * 0.92,   yHip,                0.002 * s, 0, 0.006 * s, 0.006 * s) },
    { v: 0.52, b0: B.root,    w0: 0.58, b1: B.spine04, w1: 0.42, pt: torsoPt(hipW * 0.90,   hipD * 0.88,   yPelvis,             0.004 * s, 0, 0.004 * s, 0.008 * s) },
    { v: 0.60, b0: B.spine04, w0: 0.82, b1: B.spine03, w1: 0.18, pt: torsoPt(waistW * 0.88, waistD * 0.86, yWaist,              0.002 * s, 0, -0.008 * s, 0.010 * s) },
    { v: 0.69, b0: B.spine03, w0: 0.74, b1: B.spine02, w1: 0.26, pt: torsoPt(lerp(waistW, chestW, 0.68) * 0.96, lerp(waistD, chestD, 0.68) * 0.95, yMidSp, 0.001 * s, 0.004 * s, 0.005 * s, 0.011 * s) },
    { v: 0.80, b0: B.spine02, w0: 0.90, b1: B.spine03, w1: 0.10, pt: torsoPt(chestW * 0.99, chestD * 0.97, yChest,             -0.004 * s, 0.019 * s, 0.006 * s, 0.012 * s) },
    { v: 0.89, b0: B.spine02, w0: 0.92, b1: B.neck01,  w1: 0.08, pt: torsoPt(shX * 0.90,    chestD * 0.74, yShould + 0.012 * s,-0.010 * s, 0.006 * s, 0, 0.008 * s) },
    { v: 0.94, b0: B.neck01,  w0: 0.62, b1: B.spine02, w1: 0.38, pt: torsoPt(neckR * 1.16,  neckR * 1.08,  yNeckB - 0.012 * s, -0.009 * s) },
    { v: 0.97, b0: B.neck01,  w0: 0.84, b1: B.head,    w1: 0.16, pt: torsoPt(neckR * 0.92,  neckR * 0.88,  yNeckB + 0.022 * s, -0.007 * s) },
    { v: 0.99, b0: B.head,    w0: 0.75, b1: B.neck01,  w1: 0.25, pt: torsoPt(neckR * 0.86,  neckR * 0.86,  yHeadP + 0.014 * s, -0.004 * s) }
  ], 16, false, false);
  mb.capRing(torsoRings[0], 0, yCrotch, 0.002 * s, 0.5, 0.43, B.root, 1, 0, 0, [0, -1, 0]);

  // Arms & splayed flayed bony hands (UV: u in 0.03..0.47, v in 0.04..0.39)
  const armU_fn = (u) => 0.04 + u * 0.42;
  for (const [sg, suf] of [[1, "L"], [-1, "R"]]) {
    const uB = B["upperarm01_" + suf], lB = B["lowerarm01_" + suf];
    const wB = B["wrist_" + suf], mB = B["metacarpal2_" + suf], fB = B["finger3-1_" + suf];
    const xElb = shX + armU, xWr = shX + armU + armF;

    const armRings = [
      { x: shX - 0.024 * s, r: armR * 0.86, b0: B.spine02, w0: 0.82, b1: uB, w1: 0.18, v: 0.39 },
      { x: shX + 0.012 * s, r: armR * 1.06, b0: uB, w0: 0.84, b1: B.spine02, w1: 0.16, v: 0.35 }, // deltoid cap
      { x: shX + armU * 0.42, r: armR * 0.94, b0: uB, w0: 0.98, b1: lB, w1: 0.02, v: 0.30 },      // biceps peak
      { x: xElb - 0.03 * s, r: armR * 0.76, b0: uB, w0: 0.75, b1: lB, w1: 0.25, v: 0.25 },
      { x: xElb,            r: armR * 0.74, b0: uB, w0: 0.50, b1: lB, w1: 0.50, v: 0.23 },        // bony elbow
      { x: xElb + 0.055 * s, r: armR * 0.84, b0: lB, w0: 0.92, b1: uB, w1: 0.08, v: 0.19 },       // brachioradialis
      { x: lerp(xElb, xWr, 0.62), r: armR * 0.66, b0: lB, w0: 0.90, b1: wB, w1: 0.10, v: 0.14 },  // tendon taper
      { x: xWr,             r: armR * 0.50, b0: wB, w0: 0.72, b1: lB, w1: 0.28, v: 0.10 }         // sinewy wrist
    ];
    mb.addLoft(armRings.map((ar) => ({
      v: ar.v, u: armU_fn, b0: ar.b0, w0: ar.w0, b1: ar.b1, w1: ar.w1,
      pt: (sa, ca) => [sg * ar.x, yShould + ca * ar.r, zArm + sa * ar.r * 0.94]
    })), 8, true, false);

    // Skeletal flayed palm + 4 long splayed clawing fingers + thumb
    const palm = (u, w, d, v) => ({
      v, u: armU_fn, b0: wB, w0: 1 - u, b1: mB, w1: u,
      pt: (sa, ca) => [sg * (xWr + handL * u), yShould + ca * d * s, zArm + sa * w * s]
    });
    mb.addLoft([palm(0, 0.026, 0.017, 0.10), palm(0.36, 0.036, 0.014, 0.07), palm(0.56, 0.035, 0.010, 0.05)], 6, false, true);
    for (let d = 0; d < 4; d++) {
      const len = [0.42, 0.54, 0.58, 0.50][d]; // slightly elongated bony claw fingers
      const splay = (d - 1.5) * 0.018;
      const sec = (u, r) => ({
        v: 0.05 - u * 0.03, u: armU_fn, b0: mB, w0: 1 - u, b1: fB, w1: u,
        pt: (sa, ca) => [
          sg * (xWr + handL * (0.50 + u * len)),
          yShould + s * (ca * r - 0.024 * u * u), // slight claw curl downward
          zArm + s * (splay * (1 + u * 0.35) + sa * r)
        ]
      });
      mb.addLoft([sec(0, 0.0085), sec(0.55, 0.007), sec(1, 0.0045)], 5, false, true);
    }
    const thumb = (u, r) => ({
      v: 0.07 - u * 0.03, u: armU_fn, b0: wB, w0: 0.4 * (1 - u), b1: mB, w1: 0.6 + 0.4 * u,
      pt: (sa, ca) => [sg * (xWr + handL * (0.16 + 0.50 * u)), yShould + s * (ca * r - 0.02 * u), zArm + s * (0.024 + 0.034 * u + sa * r)]
    });
    mb.addLoft([thumb(0, 0.013), thumb(0.55, 0.010), thumb(1, 0.007)], 5, false, true);
  }

  // Sinewy legs & naked flayed feet (UV: u in 0.54..0.96, v in 0.02..0.39)
  const legU_fn = (u) => 0.54 + u * 0.42;
  for (const [sg, suf] of [[1, "L"], [-1, "R"]]) {
    const ul = B["upperleg01_" + suf], ll = B["lowerleg01_" + suf], ft = B["foot_" + suf], to = B["toe1-1_" + suf];
    const x = sg * hipX;
    mb.addLoft([
      { v: 0.39, u: legU_fn, b0: B.root, w0: 0.72, b1: ul, w1: 0.28, pt: (sa, ca) => [sg * hipX * 0.84 + sa * thighR * 0.94, yPelvis - 0.015 * s, 0.003 * s + ca * thighR * 0.96] },
      { v: 0.32, u: legU_fn, b0: ul,     w0: 0.94, b1: B.root, w1: 0.06, pt: (sa, ca) => [x + sa * thighR * 0.90, yHip - 0.13 * s, 0.006 * s + ca * thighR * 0.92] },
      { v: 0.25, u: legU_fn, b0: ul,     w0: 0.88, b1: ll, w1: 0.12, pt: (sa, ca) => [x + sa * calfR * 1.14, yKnee + 0.055 * s, 0.006 * s + ca * calfR * 1.18] },
      { v: 0.21, u: legU_fn, b0: ul,     w0: 0.50, b1: ll, w1: 0.50, pt: (sa, ca) => [x + sa * calfR * 1.02, yKnee, 0.012 * s + ca * calfR * 1.08] }, // bony patella knee
      { v: 0.15, u: legU_fn, b0: ll,     w0: 0.96, b1: ul, w1: 0.04, pt: (sa, ca) => [x + sa * calfR * 1.12, lerp(yAnkle, yKnee, 0.62), -0.008 * s + ca * calfR * 1.16] }, // calf belly
      { v: 0.09, u: legU_fn, b0: ll,     w0: 0.86, b1: ft, w1: 0.14, pt: (sa, ca) => [x + sa * calfR * 0.70, lerp(yAnkle, yKnee, 0.22), -0.010 * s + ca * calfR * 0.76] }, // achilles taper
      { v: 0.05, u: legU_fn, b0: ft,     w0: 0.72, b1: ll, w1: 0.28, pt: (sa, ca) => [x + sa * calfR * 0.64, yAnkle - 0.018 * s, -0.008 * s + ca * calfR * 0.70] }
    ], 8, false, true);

    // Naked sinewy foot overlapping ankle seamlessly
    mb.addLoft([
      { v: 0.06, u: legU_fn, b0: ft, w0: 1.0, b1: to, w1: 0.0, pt: (sa, ca) => [x + sa * 0.038 * s, (0.040 + ca * 0.034) * s, -0.056 * s] },
      { v: 0.04, u: legU_fn, b0: ft, w0: 0.75, b1: to, w1: 0.25, pt: (sa, ca) => [x + sa * 0.041 * s, (0.034 + ca * 0.030) * s, 0.030 * s] },
      { v: 0.03, u: legU_fn, b0: to, w0: 0.72, b1: ft, w1: 0.28, pt: (sa, ca) => [x + sa * 0.042 * s, (0.020 + ca * 0.018) * s, 0.118 * s] },
      { v: 0.02, u: legU_fn, b0: to, w0: 1.0, b1: ft, w1: 0.0, pt: (sa, ca) => [x + sa * 0.032 * s, (0.012 + ca * 0.011) * s, 0.172 * s] }
    ], 6, true, true);
  }

  return mb.toGeometry();
}

/* ============================================================================
   2. 3D ANATOMICAL BONE OVERLAY (Partially Exposed Curved Ribs, Clavicles, Spine)
   ============================================================================ */
export function buildFlayedBoneOverlay(M) {
  const mb = new FlayedMeshBuilder();
  const { s, chestW, chestD, waistW, waistD, shX, yChest, yMidSp, yWaist, yShould, yNeckB, yKnee, hipX, calfR } = M;

  // Slightly recessed exposed sternum notch & center breastbone ridge
  mb.addTube([
    [0, yNeckB - 0.028 * s, chestD * 0.64],
    [0, yChest + 0.014 * s, chestD * 0.90],
    [0, yChest - 0.052 * s, chestD * 0.93],
    [0, yMidSp + 0.008 * s, chestD * 0.85]
  ], (t) => (0.011 - t * 0.0035) * s, 6, B.spine02, 0.85, B.spine03, 0.15);

  // Pair of sculpted clavicles seated cleanly along the collar ridge
  for (const sg of [-1, 1]) {
    mb.addTube([
      [sg * 0.014 * s, yNeckB - 0.024 * s, chestD * 0.64],
      [sg * shX * 0.44, yShould + 0.014 * s, chestD * 0.50],
      [sg * shX * 0.82, yShould + 0.010 * s, 0.002 * s]
    ], (t) => (0.0072 - t * 0.0014) * s, 5, B.spine02, 0.90, B.neck01, 0.10);
  }

  // 4 pairs of ragged protruding lower ribs bursting through torn intercostal chest/flank walls
  // (upper chest stays raw striated pectoral muscle rather than covered in white bars!)
  for (let r = 0; r < 4; r++) {
    const f = r / 3;
    const y0 = lerp(yChest - 0.048 * s, yWaist + 0.042 * s, f);
    const rx = lerp(chestW * 0.94, waistW * 0.93, f * 0.85);
    const rz = lerp(chestD * 0.94, waistD * 0.91, f * 0.85);
    const b0 = r < 2 ? B.spine02 : B.spine03;
    const b1 = r < 2 ? B.spine03 : B.spine04;
    const w0 = r < 2 ? 0.78 : 0.72;
    for (const sg of [-1, 1]) {
      const pts = [];
      const steps = 6;
      for (let k = 0; k <= steps; k++) {
        const u = k / steps;
        const ang = lerp(0.24 + f * 0.16, 1.88 - f * 0.14, u);
        const drop = -Math.sin(u * Math.PI) * 0.020 * s - u * 0.016 * s;
        // Rib dips slightly into flesh at ends and protrudes cleanly at the mid-flank curve
        const flare = 0.985 + 0.038 * Math.sin(u * Math.PI);
        pts.push([
          sg * Math.sin(ang) * rx * flare,
          y0 + drop,
          -0.003 * s + Math.cos(ang) * rz * flare
        ]);
      }
      mb.addTube(pts, (t) => (0.0062 - Math.abs(t - 0.5) * 0.0028) * s, 5, b0, w0, b1, 1 - w0);
    }
  }

  // 8 protruding dorsal spinal vertebrae nodules running down the back groove
  for (let v = 0; v < 8; v++) {
    const f = v / 7;
    const y = lerp(yNeckB - 0.020 * s, yWaist - 0.015 * s, f);
    const zBack = -lerp(chestD * 0.79, waistD * 0.84, f) - 0.008 * s;
    const b0 = f < 0.45 ? B.spine02 : f < 0.8 ? B.spine03 : B.spine04;
    mb.addTube([
      [0, y + 0.009 * s, zBack + 0.010 * s],
      [0, y,             zBack - 0.007 * s],
      [0, y - 0.009 * s, zBack + 0.009 * s]
    ], () => 0.0072 * s, 5, b0, 1);
  }

  // Subtle exposed bony patella (kneecaps) nested into knee tendons
  for (const [sg, suf] of [[1, "L"], [-1, "R"]]) {
    const ul = B["upperleg01_" + suf], ll = B["lowerleg01_" + suf];
    const x = sg * hipX;
    mb.addTube([
      [x, yKnee + 0.014 * s, 0.010 * s + calfR * 1.00],
      [x, yKnee,             0.014 * s + calfR * 1.06],
      [x, yKnee - 0.014 * s, 0.010 * s + calfR * 0.99]
    ], (t) => (0.010 - Math.abs(t - 0.5) * 0.006) * s, 5, ul, 0.5, ll, 0.5);
  }

  return mb.toGeometry();
}

/* ============================================================================
   3. RAGGED CLINGING FLAYED FASCIA / SKIN-FLAP STRIPS (Single-bone anchored)
   ============================================================================ */
export function buildFlayedFasciaStrips(M) {
  const mb = new FlayedMeshBuilder();
  const { s, chestW, chestD, waistW, waistD, yChest, yWaist, yHip, hipX, thighR } = M;

  // Torn skin/fascia ribbons clinging raggedly along the lower ribcage, back, and outer thighs
  for (const [sg, suf] of [[1, "L"], [-1, "R"]]) {
    const ul = B["upperleg01_" + suf];
    // Lower ribcage ragged torn tissue peel hugging the flank curve
    mb.addStrip([
      [sg * chestW * 0.92, yChest - 0.08 * s, chestD * 0.34],
      [sg * waistW * 0.95, yWaist + 0.04 * s, waistD * 0.38],
      [sg * waistW * 0.90, yWaist - 0.04 * s, waistD * 0.30]
    ], 0.013 * s, B.spine03, 1.0);

    // Back scapula torn skin peel hugging the dorsal contour
    mb.addStrip([
      [sg * chestW * 0.56, yChest + 0.01 * s, -chestD * 0.78],
      [sg * chestW * 0.58, yChest - 0.09 * s, -chestD * 0.80],
      [sg * waistW * 0.54, yWaist + 0.03 * s, -waistD * 0.78]
    ], 0.013 * s, B.spine02, 1.0);

    // Outer thigh ragged peeled strip hugging closely along the leg
    mb.addStrip([
      [sg * (hipX + thighR * 0.84), yHip - 0.06 * s, 0.010 * s],
      [sg * (hipX + thighR * 0.88), yHip - 0.16 * s, 0.002 * s],
      [sg * (hipX + thighR * 0.83), yHip - 0.25 * s, -0.004 * s]
    ], 0.012 * s, ul, 1.0);
  }

  return mb.toGeometry();
}

/* ============================================================================
   4. 256x256 PROCEDURAL ANATOMICAL TEXTURES & BUMP MAPS (Vivid Flayed Detail)
   ============================================================================ */
function hash2(x, y, seed = 13) {
  let h = (x * 374761393 + y * 668265263 + seed * 1442695041) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

function makeCanvas(w, h) {
  if (typeof document === "undefined" || !document.createElement) return null;
  const c = document.createElement("canvas");
  c.width = w; c.height = h;
  return c;
}

function makeTex(canvas, isColor = true) {
  const t = new THREE.CanvasTexture(canvas);
  if (isColor) t.colorSpace = THREE.SRGBColorSpace;
  t.magFilter = THREE.LinearFilter;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.generateMipmaps = true;
  t.needsUpdate = true;
  return t;
}

// Helper: draw fine striated muscle fiber strokes onto both color & bump canvases
function drawMuscleFibers(colCtx, bmpCtx, x0, y0, x1, y1, count, spread, colMain, colHi, colDark, width = 1.6, seed = 1) {
  for (let i = 0; i < count; i++) {
    const f = count > 1 ? (i / (count - 1)) - 0.5 : 0;
    const dx = x1 - x0, dy = y1 - y0, len = Math.hypot(dx, dy) || 1;
    const nx = -dy / len, ny = dx / len;
    const off = f * spread;
    const jitter = (hash2(i, seed, 31) - 0.5) * 3.0;
    const mx = (x0 + x1) * 0.5 + nx * (off * 1.18 + jitter);
    const my = (y0 + y1) * 0.5 + ny * (off * 1.18 + jitter);

    const sx = x0 + nx * off * 0.65, sy = y0 + ny * off * 0.65;
    const ex = x1 + nx * off * 0.65, ey = y1 + ny * off * 0.65;

    // Deep dark groove beside each fiber bundle
    colCtx.strokeStyle = colDark;
    colCtx.lineWidth = width * 1.45;
    colCtx.beginPath(); colCtx.moveTo(sx, sy); colCtx.quadraticCurveTo(mx, my, ex, ey); colCtx.stroke();

    // Raw crimson muscle belly
    colCtx.strokeStyle = (i % 4 === 0) ? colHi : colMain;
    colCtx.lineWidth = width * 0.85;
    colCtx.beginPath(); colCtx.moveTo(sx, sy); colCtx.quadraticCurveTo(mx, my, ex, ey); colCtx.stroke();

    // Matching height ridge on bump map
    if (bmpCtx) {
      bmpCtx.strokeStyle = (i % 4 === 0) ? "rgba(235,235,235,0.62)" : "rgba(185,185,185,0.48)";
      bmpCtx.lineWidth = width * 0.9;
      bmpCtx.beginPath(); bmpCtx.moveTo(sx, sy); bmpCtx.quadraticCurveTo(mx, my, ex, ey); bmpCtx.stroke();
    }
  }
}

// Helper: draw branching dark-crimson/violet veins
function drawVein(colCtx, bmpCtx, x, y, ang, len, depth, seed) {
  if (depth <= 0 || len < 4) return;
  const ex = x + Math.cos(ang) * len;
  const ey = y + Math.sin(ang) * len;
  const cx = (x + ex) * 0.5 + (hash2(seed, depth, 7) - 0.5) * len * 0.35;
  const cy = (y + ey) * 0.5 + (hash2(depth, seed, 19) - 0.5) * len * 0.35;
  colCtx.strokeStyle = depth > 1 ? "rgba(42,4,14,0.78)" : "rgba(62,8,20,0.55)";
  colCtx.lineWidth = depth * 0.72;
  colCtx.beginPath(); colCtx.moveTo(x, y); colCtx.quadraticCurveTo(cx, cy, ex, ey); colCtx.stroke();
  if (bmpCtx) {
    bmpCtx.strokeStyle = "rgba(220,220,220,0.35)";
    bmpCtx.lineWidth = depth * 0.65;
    bmpCtx.beginPath(); bmpCtx.moveTo(x, y); bmpCtx.quadraticCurveTo(cx, cy, ex, ey); bmpCtx.stroke();
  }
  drawVein(colCtx, bmpCtx, ex, ey, ang + (hash2(seed, depth, 41) - 0.5) * 0.7, len * 0.68, depth - 1, seed + 13);
  if (hash2(seed, depth, 59) > 0.35) {
    drawVein(colCtx, bmpCtx, ex, ey, ang + (depth % 2 ? 0.55 : -0.55), len * 0.54, depth - 1, seed + 29);
  }
}

// Vivid 256x256 Flayed Head Face Texture + Matching Bump Map
export function paintFlayedFaceTextures() {
  const W = 256, H = 256;
  const cc = makeCanvas(W, H), bc = makeCanvas(W, H);
  if (!cc || !bc) return { map: null, bumpMap: null };
  const ctx = cc.getContext("2d"), bctx = bc.getContext("2d");
  const cx = 128;

  // Base raw wet subdermal crimson & dark muscle shadow
  ctx.fillStyle = "#6c0d13";
  ctx.fillRect(0, 0, W, H);
  bctx.fillStyle = "#666666";
  bctx.fillRect(0, 0, W, H);

  // Mottled raw meat & wet fascia patches across skull
  for (let i = 0; i < 160; i++) {
    const x = hash2(i, 1, 5) * W, y = hash2(i, 2, 9) * H;
    const r = 6 + hash2(i, 3, 17) * 20;
    const isFascia = hash2(i, 4, 23) > 0.80;
    const g = ctx.createRadialGradient(x, y, 0, x, y, r);
    g.addColorStop(0, isFascia ? "rgba(214,174,158,0.28)" : (i % 2 ? "rgba(158,24,30,0.34)" : "rgba(42,3,6,0.38)"));
    g.addColorStop(1, "rgba(0,0,0,0)");
    ctx.fillStyle = g;
    ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); ctx.fill();
  }

  // Blood-soaked epicranial aponeurosis (stained veined sinew membrane across crown)
  const capG = ctx.createLinearGradient(0, 0, 0, 74);
  capG.addColorStop(0, "rgba(176,118,108,0.58)");
  capG.addColorStop(0.50, "rgba(136,42,46,0.44)");
  capG.addColorStop(1, "rgba(96,10,16,0)");
  ctx.fillStyle = capG;
  ctx.fillRect(0, 0, W, 76);

  // Striated frontalis forehead muscle fibers (y=36..108)
  for (const s of [-1, 1]) {
    drawMuscleFibers(ctx, bctx, cx + s * 28, 36, cx + s * 28, 108, 12, 36,
      "rgba(154,22,28,0.88)", "rgba(208,118,112,0.52)", "rgba(38,2,6,0.78)", 2.0, s > 0 ? 11 : 12);
    // Fanning temporalis side-skull muscles
    drawMuscleFibers(ctx, bctx, cx + s * 78, 72, cx + s * 64, 134, 10, 28,
      "rgba(142,20,26,0.82)", "rgba(202,118,112,0.48)", "rgba(38,3,6,0.72)", 1.8, s > 0 ? 21 : 22);
    // Diagonal zygomaticus & risorius cheek muscle bands stretching across exposed cheekbones
    drawMuscleFibers(ctx, bctx, cx + s * 54, 140, cx + s * 28, 176, 9, 22,
      "rgba(176,26,32,0.88)", "rgba(226,154,142,0.58)", "rgba(36,2,5,0.75)", 2.0, s > 0 ? 31 : 32);
    // Thick vertical masseter jaw muscles
    drawMuscleFibers(ctx, bctx, cx + s * 58, 150, cx + s * 46, 206, 9, 22,
      "rgba(150,18,24,0.9)", "rgba(208,116,110,0.46)", "rgba(32,2,5,0.76)", 2.2, s > 0 ? 41 : 42);
  }

  // Exposed pale-ivory blood-streaked brow ridge & zygomatic cheekbones
  for (const s of [-1, 1]) {
    const cb = ctx.createRadialGradient(cx + s * 44, 145, 2, cx + s * 44, 145, 16);
    cb.addColorStop(0, "rgba(232,212,188,0.72)");
    cb.addColorStop(0.6, "rgba(182,112,98,0.38)");
    cb.addColorStop(1, "rgba(0,0,0,0)");
    ctx.fillStyle = cb;
    ctx.beginPath(); ctx.ellipse(cx + s * 44, 145, 16, 8, s * 0.25, 0, Math.PI * 2); ctx.fill();

    // Brow bone rim
    ctx.strokeStyle = "rgba(224,198,176,0.62)";
    ctx.lineWidth = 3.2;
    ctx.beginPath();
    ctx.moveTo(cx + s * 10, 108);
    ctx.quadraticCurveTo(cx + s * 32, 102, cx + s * 52, 112);
    ctx.stroke();
    bctx.strokeStyle = "rgba(245,245,245,0.78)";
    bctx.lineWidth = 4.5;
    bctx.beginPath();
    bctx.moveTo(cx + s * 10, 108);
    bctx.quadraticCurveTo(cx + s * 32, 102, cx + s * 52, 112);
    bctx.stroke();
  }

  // Sunken orbital eye sockets + concentric radial orbicularis oculi muscle rings (y=126, x=128 +/- 31)
  const eyeY = 126, eyeSp = 31;
  for (const s of [-1, 1]) {
    const ex = cx + s * eyeSp;
    // Outer concentric red muscle rings (lidless!)
    for (let ring = 0; ring < 5; ring++) {
      ctx.strokeStyle = ring % 2 ? "rgba(186,30,36,0.85)" : "rgba(92,8,14,0.85)";
      ctx.lineWidth = 2.4;
      ctx.beginPath();
      ctx.ellipse(ex, eyeY, 15 + ring * 2.6, 11 + ring * 2.1, 0, 0, Math.PI * 2);
      ctx.stroke();
      bctx.strokeStyle = ring % 2 ? "rgba(210,210,210,0.55)" : "rgba(55,55,55,0.65)";
      bctx.lineWidth = 2.2;
      bctx.beginPath();
      bctx.ellipse(ex, eyeY, 15 + ring * 2.6, 11 + ring * 2.1, 0, 0, Math.PI * 2);
      bctx.stroke();
    }
    // Deep black-crimson orbital socket pit behind the 3D eyeballs
    const sock = ctx.createRadialGradient(ex, eyeY, 3, ex, eyeY, 15);
    sock.addColorStop(0, "#0a0002");
    sock.addColorStop(0.68, "#290206");
    sock.addColorStop(1, "rgba(95,8,12,0)");
    ctx.fillStyle = sock;
    ctx.beginPath(); ctx.ellipse(ex, eyeY, 14.5, 11.2, 0, 0, Math.PI * 2); ctx.fill();
    bctx.fillStyle = "#101010";
    bctx.beginPath(); bctx.ellipse(ex, eyeY, 13.5, 10.5, 0, 0, Math.PI * 2); bctx.fill();
  }

  // Exposed piriform nasal cavity (sunken dark triangle with ivory nasal bridge & crimson septum)
  ctx.fillStyle = "#e0cbb2";
  ctx.beginPath();
  ctx.moveTo(cx - 5, 124); ctx.lineTo(cx + 5, 124); ctx.lineTo(cx + 7, 143); ctx.lineTo(cx - 7, 143);
  ctx.closePath(); ctx.fill();
  ctx.fillStyle = "#0b0002";
  ctx.beginPath();
  ctx.moveTo(cx, 138); ctx.lineTo(cx + 10.5, 159); ctx.quadraticCurveTo(cx, 163, cx - 10.5, 159);
  ctx.closePath(); ctx.fill();
  ctx.strokeStyle = "#7a1016";
  ctx.lineWidth = 2.2;
  ctx.beginPath(); ctx.moveTo(cx, 139); ctx.lineTo(cx, 160); ctx.stroke(); // nasal septum
  bctx.fillStyle = "#080808";
  bctx.beginPath();
  bctx.moveTo(cx, 138); bctx.lineTo(cx + 10.5, 159); bctx.lineTo(cx - 10.5, 159);
  ctx.closePath(); bctx.fill();

  // Exposed lipless mouth: dark crimson bleeding gums + crisp grinning ivory/yellowed teeth! (y=170..194)
  const mY = 181, mW = 31;
  // Raw stretched outer orbicularis oris muscle ring
  for (let k = 0; k < 4; k++) {
    ctx.strokeStyle = k % 2 ? "rgba(182,28,36,0.88)" : "rgba(74,6,10,0.9)";
    ctx.lineWidth = 2.2;
    ctx.beginPath();
    ctx.ellipse(cx, mY, mW + 3 + k * 2.5, 12 + k * 2.2, 0, 0, Math.PI * 2);
    ctx.stroke();
  }
  // Bleeding raw gingival cavity
  ctx.fillStyle = "#320307";
  ctx.beginPath();
  ctx.ellipse(cx, mY, mW + 1, 13, 0, 0, Math.PI * 2);
  ctx.fill();
  // Gums top & bottom
  ctx.fillStyle = "#8a121a";
  ctx.fillRect(cx - mW + 2, mY - 11.5, (mW - 2) * 2, 4.2);
  ctx.fillRect(cx - mW + 3, mY + 7.2, (mW - 3) * 2, 4.2);

  // Individual sculpted upper & lower teeth (10 teeth across)
  const teethN = 10;
  const toothSpan = (mW - 4) * 2;
  const tw = toothSpan / teethN;
  for (let i = 0; i < teethN; i++) {
    const tx = cx - (mW - 4) + i * tw;
    const edgeFade = 1 - Math.abs((i + 0.5) / teethN - 0.5) * 1.4;
    const hUp = 6.8 + edgeFade * 1.6;
    const hLo = 5.6 + edgeFade * 1.4;
    const shade = Math.round(188 + edgeFade * 54);
    const toothCol = `rgb(${shade},${Math.round(shade * 0.92)},${Math.round(shade * 0.76)})`;

    // Upper tooth
    ctx.fillStyle = toothCol;
    ctx.fillRect(tx + 0.7, mY - 7.8, tw - 1.3, hUp);
    // Lower tooth
    ctx.fillStyle = toothCol;
    ctx.fillRect(tx + 0.8, mY + 1.4, tw - 1.5, hLo);
    // Dark bloody gum-root edge & bite fissure
    ctx.fillStyle = "rgba(88,6,10,0.85)";
    ctx.fillRect(tx + 0.7, mY - 8.2, tw - 1.3, 1.5);
    ctx.fillRect(tx + 0.8, mY + 6.4, tw - 1.5, 1.4);
    // Raised bright teeth on bump map
    bctx.fillStyle = "#f4f4f4";
    bctx.fillRect(tx + 0.8, mY - 7.6, tw - 1.6, hUp - 0.4);
    bctx.fillRect(tx + 0.9, mY + 1.5, tw - 1.8, hLo - 0.4);
  }
  // Dark grinning clench line between upper & lower teeth
  ctx.fillStyle = "#160103";
  ctx.fillRect(cx - mW + 2, mY - 0.4, (mW - 2) * 2, 2.0);
  bctx.fillStyle = "#101010";
  bctx.fillRect(cx - mW + 2, mY - 0.4, (mW - 2) * 2, 2.0);

  // Exposed chin mandible & flayed neck sternocleidomastoid cords + ridged trachea (y=204..256)
  ctx.fillStyle = "rgba(218,194,172,0.52)";
  ctx.beginPath(); ctx.ellipse(cx, 211, 14, 7, 0, 0, Math.PI * 2); ctx.fill();
  for (const s of [-1, 1]) {
    drawMuscleFibers(ctx, bctx, cx + s * 40, 206, cx + s * 14, 256, 7, 14,
      "rgba(166,22,28,0.88)", "rgba(222,144,136,0.52)", "rgba(32,2,5,0.82)", 2.2, s > 0 ? 51 : 52);
  }
  // Ridged pale trachea rings down center throat
  for (let ty = 224; ty < 254; ty += 5) {
    ctx.fillStyle = "rgba(208,162,152,0.72)";
    ctx.fillRect(cx - 8, ty, 16, 2.4);
    ctx.fillStyle = "rgba(54,4,8,0.78)";
    ctx.fillRect(cx - 8, ty + 2.4, 16, 1.8);
    bctx.fillStyle = "#dedede";
    bctx.fillRect(cx - 8, ty, 16, 2.4);
  }

  // Branching superficial veins & glistening arterial blood streaks running down face
  drawVein(ctx, bctx, cx - 52, 46, 1.15, 22, 3, 101);
  drawVein(ctx, bctx, cx + 52, 48, 1.95, 22, 3, 102);
  drawVein(ctx, bctx, cx - 64, 118, 0.72, 18, 2, 103);
  drawVein(ctx, bctx, cx + 64, 116, 2.42, 18, 2, 104);
  for (let d = 0; d < 18; d++) {
    const dx = 40 + hash2(d, 7, 91) * 176;
    const dy0 = 36 + hash2(d, 8, 97) * 145;
    const len = 14 + hash2(d, 9, 103) * 44;
    ctx.fillStyle = "rgba(68,2,6,0.72)";
    ctx.fillRect(dx, dy0, 1.6 + hash2(d, 10, 109) * 1.4, len);
  }

  return { map: makeTex(cc, true), bumpMap: makeTex(bc, false) };
}

// Vivid 256x256 Full-Body Anatomical Musculature Texture + Matching Bump Map
export function paintFlayedBodyTextures() {
  const W = 256, H = 256;
  const cc = makeCanvas(W, H), bc = makeCanvas(W, H);
  if (!cc || !bc) return { map: null, bumpMap: null };
  const ctx = cc.getContext("2d"), bctx = bc.getContext("2d");

  // Base deep raw wet muscle red
  ctx.fillStyle = "#6e0e14";
  ctx.fillRect(0, 0, W, H);
  bctx.fillStyle = "#646464";
  bctx.fillRect(0, 0, W, H);

  // Subtle organic tissue mottle across entire atlas
  for (let i = 0; i < 220; i++) {
    const x = hash2(i, 1, 13) * W, y = hash2(i, 2, 17) * H;
    const r = 8 + hash2(i, 3, 29) * 22;
    const g = ctx.createRadialGradient(x, y, 0, x, y, r);
    g.addColorStop(0, i % 3 === 0 ? "rgba(164,26,32,0.34)" : i % 3 === 1 ? "rgba(44,3,6,0.38)" : "rgba(218,176,162,0.16)");
    g.addColorStop(1, "rgba(0,0,0,0)");
    ctx.fillStyle = g;
    ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); ctx.fill();
  }

  // ---- TORSO REGION: y = 0..148 (v = 1.0..0.42), x = 128 center front, x = 0/256 center back ----
  const cx = 128;

  // 1. Fanning Pectoralis Major muscle bundles (y = 32..76, x = 78..178)
  for (const s of [-1, 1]) {
    drawMuscleFibers(ctx, bctx, cx + s * 6, 42, cx + s * 52, 38, 12, 34,
      "rgba(176,26,32,0.88)", "rgba(228,150,140,0.56)", "rgba(38,2,5,0.75)", 2.2, s > 0 ? 1 : 2);
    // Diagonal serratus anterior muscle slips along side ribs
    for (let k = 0; k < 5; k++) {
      const sy = 64 + k * 9.5;
      drawMuscleFibers(ctx, bctx, cx + s * 46, sy, cx + s * 74, sy - 6, 3, 6,
        "rgba(154,20,26,0.86)", "rgba(214,132,126,0.48)", "rgba(32,2,5,0.78)", 1.8, 10 + k + (s > 0 ? 20 : 0));
    }
    // Diagonal external obliques along waist
    drawMuscleFibers(ctx, bctx, cx + s * 56, 86, cx + s * 28, 134, 9, 28,
      "rgba(156,22,28,0.84)", "rgba(216,142,134,0.46)", "rgba(36,2,5,0.74)", 2.0, s > 0 ? 31 : 32);
  }

  // 2. Exposed pale glistening white sternum & linea alba vertical fascia midline
  const sternG = ctx.createLinearGradient(cx - 10, 0, cx + 10, 0);
  sternG.addColorStop(0, "rgba(228,204,188,0)");
  sternG.addColorStop(0.5, "rgba(232,208,192,0.86)");
  sternG.addColorStop(1, "rgba(228,204,188,0)");
  ctx.fillStyle = sternG;
  ctx.fillRect(cx - 10, 26, 20, 118);
  bctx.fillStyle = "rgba(225,225,225,0.65)";
  bctx.fillRect(cx - 4, 26, 8, 118);

  // 3. Exposed ivory costal rib arches peeking through dark torn intercostal tissue (y = 66..104)
  for (let r = 0; r < 5; r++) {
    const ry = 68 + r * 8.2;
    for (const s of [-1, 1]) {
      // Dark bloody intercostal pocket underneath each rib
      ctx.strokeStyle = "rgba(24,1,4,0.88)";
      ctx.lineWidth = 4.6;
      ctx.beginPath();
      ctx.moveTo(cx + s * (8 + r * 3), ry + 2);
      ctx.quadraticCurveTo(cx + s * 38, ry + 5, cx + s * 66, ry - 4);
      ctx.stroke();
      // Gleaming stained ivory rib bone
      ctx.strokeStyle = "rgba(232,216,192,0.84)";
      ctx.lineWidth = 2.6;
      ctx.beginPath();
      ctx.moveTo(cx + s * (8 + r * 3), ry);
      ctx.quadraticCurveTo(cx + s * 38, ry + 3, cx + s * 64, ry - 5);
      ctx.stroke();
      bctx.strokeStyle = "#f2f2f2";
      bctx.lineWidth = 3.2;
      bctx.beginPath();
      bctx.moveTo(cx + s * (8 + r * 3), ry);
      bctx.quadraticCurveTo(cx + s * 38, ry + 3, cx + s * 64, ry - 5);
      bctx.stroke();
    }
  }

  // 4. Segmented Rectus Abdominis muscle blocks with pale tendinous intersections (y = 82..140)
  for (const s of [-1, 1]) {
    for (let row = 0; row < 4; row++) {
      const ay = 86 + row * 13;
      const ax = cx + s * 14;
      ctx.fillStyle = "rgba(164,22,28,0.86)";
      ctx.beginPath(); ctx.ellipse(ax, ay, 9.5, 5.2, 0, 0, Math.PI * 2); ctx.fill();
      ctx.strokeStyle = "rgba(222,190,176,0.62)";
      ctx.lineWidth = 1.6;
      ctx.beginPath(); ctx.moveTo(ax - 9, ay + 5.6); ctx.lineTo(ax + 9, ay + 5.6); ctx.stroke();
      bctx.fillStyle = "rgba(218,218,218,0.68)";
      bctx.beginPath(); bctx.ellipse(ax, ay, 8.8, 4.6, 0, 0, Math.PI * 2); bctx.fill();
    }
  }

  // 5. Back anatomy: Trapezius, Latissimus Dorsi, and protruding Spinal Column (x = 0..56 and 200..256)
  for (const bx of [0, 256]) {
    const dir = bx === 0 ? 1 : -1;
    // Trapezius & latissimus fanning fibers
    drawMuscleFibers(ctx, bctx, bx + dir * 4, 24, bx + dir * 46, 48, 10, 32,
      "rgba(162,22,28,0.88)", "rgba(220,142,134,0.52)", "rgba(34,2,5,0.78)", 2.1, bx === 0 ? 61 : 62);
    drawMuscleFibers(ctx, bctx, bx + dir * 6, 86, bx + dir * 54, 64, 11, 38,
      "rgba(148,18,24,0.88)", "rgba(208,128,122,0.48)", "rgba(30,2,5,0.80)", 2.1, bx === 0 ? 63 : 64);
    // Exposed glistening blood-streaked thoracolumbar fascia diamond at lower back
    ctx.fillStyle = "rgba(182,124,116,0.48)";
    ctx.beginPath();
    ctx.moveTo(bx, 88); ctx.lineTo(bx + dir * 20, 114); ctx.lineTo(bx, 142);
    ctx.closePath(); ctx.fill();
    // Protruding blood-stained vertebrae ridges down midline back
    for (let vy = 22; vy < 138; vy += 9) {
      ctx.fillStyle = "rgba(196,158,140,0.78)";
      ctx.beginPath(); ctx.ellipse(bx + dir * 2, vy, 4.6, 2.8, 0, 0, Math.PI * 2); ctx.fill();
      bctx.fillStyle = "#e8e8e8";
      bctx.beginPath(); bctx.ellipse(bx + dir * 2, vy, 4.6, 2.8, 0, 0, Math.PI * 2); bctx.fill();
    }
  }

  // ---- ARMS & HANDS REGION: x = 0..124, y = 152..254 (v = 0.40..0.01) ----
  drawMuscleFibers(ctx, bctx, 62, 154, 62, 248, 22, 112,
    "rgba(170,24,30,0.88)", "rgba(226,154,144,0.56)", "rgba(38,2,5,0.78)", 2.0, 71);
  // Silvery-pink bloodied tendon sheaths at wrist/hands
  const wrG = ctx.createLinearGradient(0, 224, 0, 254);
  wrG.addColorStop(0, "rgba(212,172,158,0)");
  wrG.addColorStop(0.50, "rgba(198,144,132,0.56)");
  wrG.addColorStop(1, "rgba(156,52,56,0.42)");
  ctx.fillStyle = wrG;
  ctx.fillRect(2, 224, 120, 30);
  for (let tx = 14; tx < 114; tx += 11) {
    ctx.strokeStyle = "rgba(218,184,172,0.60)";
    ctx.lineWidth = 1.4;
    ctx.beginPath(); ctx.moveTo(tx, 198); ctx.lineTo(tx, 254); ctx.stroke();
    bctx.strokeStyle = "rgba(235,235,235,0.68)";
    bctx.lineWidth = 1.6;
    bctx.beginPath(); ctx.moveTo(tx, 198); ctx.lineTo(tx, 254); bctx.stroke();
  }

  // ---- LEGS & FEET REGION: x = 132..254, y = 152..254 (v = 0.40..0.01) ----
  drawMuscleFibers(ctx, bctx, 193, 154, 193, 246, 22, 112,
    "rgba(166,22,28,0.88)", "rgba(222,148,138,0.52)", "rgba(36,2,5,0.78)", 2.1, 81);
  // Blood-streaked fibrous patella tendon & kneecap (y = 198..212)
  const patG = ctx.createRadialGradient(193, 203, 2, 193, 203, 14);
  patG.addColorStop(0, "rgba(212,178,160,0.68)");
  patG.addColorStop(0.65, "rgba(162,74,74,0.45)");
  patG.addColorStop(1, "rgba(110,14,20,0)");
  ctx.fillStyle = patG;
  ctx.beginPath(); ctx.ellipse(193, 203, 14, 7.5, 0, 0, Math.PI * 2); ctx.fill();
  bctx.fillStyle = "#e0e0e0";
  bctx.beginPath(); bctx.ellipse(193, 203, 13, 6.8, 0, 0, Math.PI * 2); bctx.fill();
  // Blood-stained Achilles / ankle tendon sheen
  const ankG = ctx.createLinearGradient(0, 226, 0, 254);
  ankG.addColorStop(0, "rgba(204,162,150,0)");
  ankG.addColorStop(0.55, "rgba(186,126,118,0.52)");
  ankG.addColorStop(1, "rgba(132,26,32,0.45)");
  ctx.fillStyle = ankG;
  ctx.fillRect(132, 226, 122, 28);

  // Branching dark venous networks & dripping coagulated arterial blood runs
  drawVein(ctx, bctx, 96, 48, 1.3, 24, 3, 201);
  drawVein(ctx, bctx, 160, 48, 1.8, 24, 3, 202);
  drawVein(ctx, bctx, 56, 170, 1.5, 22, 3, 203);
  drawVein(ctx, bctx, 186, 170, 1.6, 24, 3, 204);
  for (let d = 0; d < 32; d++) {
    const dx = hash2(d, 1, 301) * W;
    const dy = hash2(d, 2, 307) * (H - 30);
    const len = 16 + hash2(d, 3, 311) * 42;
    ctx.fillStyle = "rgba(58,2,5,0.70)";
    ctx.fillRect(dx, dy, 1.4 + hash2(d, 4, 313) * 1.8, len);
  }

  return { map: makeTex(cc, true), bumpMap: makeTex(bc, false) };
}

// 64x64 Blood-Stained Yellowed Anatomical Bone Texture (ribs, sternum, clavicles, spine, teeth)
function paintBloodyBoneTexture() {
  const c = makeCanvas(64, 64);
  if (!c) return null;
  const ctx = c.getContext("2d");
  // Aged yellowed ivory bone base
  ctx.fillStyle = "#c8b39a";
  ctx.fillRect(0, 0, 64, 64);
  // Mottled blood & periosteum stain along bone roots & ends (v near 0 and 1)
  const endG = ctx.createLinearGradient(0, 0, 0, 64);
  endG.addColorStop(0.0, "rgba(88,8,12,0.86)");
  endG.addColorStop(0.24, "rgba(128,24,26,0.34)");
  endG.addColorStop(0.50, "rgba(180,140,120,0.08)");
  endG.addColorStop(0.76, "rgba(128,24,26,0.34)");
  endG.addColorStop(1.0, "rgba(88,8,12,0.86)");
  ctx.fillStyle = endG;
  ctx.fillRect(0, 0, 64, 64);
  // Organic gore smears & porous bone grain
  for (let i = 0; i < 42; i++) {
    const x = hash2(i, 1, 41) * 64, y = hash2(i, 2, 43) * 64, r = 2 + hash2(i, 3, 47) * 7;
    ctx.fillStyle = i % 3 === 0 ? "rgba(96,8,12,0.36)" : "rgba(62,4,8,0.22)";
    ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); ctx.fill();
  }
  return makeTex(c, true);
}

// Vivid 64x64 Bloodshot Lidless Sunken Eyeball Texture (aspect-corrected for SphereGeometry UV)
function paintBloodshotEyeTexture() {
  const c = makeCanvas(64, 64);
  if (!c) return null;
  const ctx = c.getContext("2d");
  // Deep bloody sclera back -> yellowed bloodshot front cornea
  ctx.fillStyle = "#5c0c12";
  ctx.fillRect(0, 0, 64, 64);
  const scl = ctx.createRadialGradient(32, 32, 3, 32, 32, 22);
  scl.addColorStop(0.0, "#d4c3b4");
  scl.addColorStop(0.52, "#c29e92");
  scl.addColorStop(0.84, "#8a2228");
  scl.addColorStop(1.0, "#48060a");
  ctx.fillStyle = scl;
  ctx.fillRect(0, 0, 64, 64);
  // Burst bloodshot capillaries crawling into the sclera
  for (let i = 0; i < 28; i++) {
    const a = (i / 28) * Math.PI * 2 + hash2(i, 1, 7) * 0.2;
    ctx.strokeStyle = i % 2 ? "rgba(154,10,16,0.88)" : "rgba(92,4,8,0.72)";
    ctx.lineWidth = 1.0 + hash2(i, 2, 11) * 1.1;
    ctx.beginPath();
    ctx.moveTo(32 + Math.cos(a) * 26, 32 + Math.sin(a) * 28);
    ctx.quadraticCurveTo(32 + Math.cos(a + 0.14) * 14, 32 + Math.sin(a + 0.14) * 18, 32 + Math.cos(a) * 6.5, 32 + Math.sin(a) * 10);
    ctx.stroke();
  }
  // Aspect-corrected wide staring dead iris (narrower u, taller v on equirectangular sphere!)
  ctx.save();
  ctx.translate(32, 32);
  ctx.scale(0.62, 1.08);
  const ir = ctx.createRadialGradient(0, 0, 1.2, 0, 0, 9.5);
  ir.addColorStop(0.0, "#040406");
  ir.addColorStop(0.36, "#070709");
  ir.addColorStop(0.48, "#6f7d84");
  ir.addColorStop(0.84, "#3b444a");
  ir.addColorStop(1.0, "#151618");
  ctx.fillStyle = ir;
  ctx.beginPath(); ctx.arc(0, 0, 9.5, 0, Math.PI * 2); ctx.fill();
  // Subtle wet cornea catchlight
  ctx.fillStyle = "rgba(255,244,236,0.78)";
  ctx.beginPath(); ctx.arc(-2.4, -2.6, 1.6, 0, Math.PI * 2); ctx.fill();
  ctx.restore();
  return makeTex(c, true);
}

/* ============================================================================
   5. COMPLETE RIGGED SKINNED BODY MODEL (Pooled, Low-Draw-Call, Animated)
   ============================================================================ */
export function buildFlayedRig(humanData) {
  const M = computeMetrics(FLAYED_PARAMS);
  M.lite = false; // Full sculpted anatomical detail for vivid close-up horror

  const group = new THREE.Group();
  group.name = "horror_skinned_body";

  const bones = BONE_DEFS.map((b) => { const o = new THREE.Bone(); o.name = b.name; return o; });
  const parents = BONE_DEFS.map((b) => b.parent);
  bones.forEach((b, i) => { const p = parents[i]; (p < 0 ? group : bones[p]).add(b); });
  const skeleton = new THREE.Skeleton(bones, bones.map(() => new THREE.Matrix4()));
  const heads = bones.map((_, i) => M.heads[i].clone());
  const tails = bones.map((_, i) => M.tails[i].clone());

  for (let i = 0; i < bones.length; i++) {
    const par = parents[i];
    bones[i].position.copy(heads[i]).sub(par < 0 ? _vA.set(0, 0, 0) : heads[par]);
    bones[i].quaternion.identity();
    skeleton.boneInverses[i].makeTranslation(-heads[i].x, -heads[i].y, -heads[i].z);
  }

  const faceTex = paintFlayedFaceTextures();
  const bodyTex = paintFlayedBodyTextures();
  const boneTex = paintBloodyBoneTexture();
  const eyeTex = paintBloodshotEyeTexture();

  // Organic wet raw tissue & blood-stained bone materials (visceral under lamps, headlights, flashlight & pitch night)
  const bodyMat = new THREE.MeshPhongMaterial({
    map: bodyTex.map,
    bumpMap: bodyTex.bumpMap,
    bumpScale: 0.028,
    color: 0xffffff,
    specular: new THREE.Color(0x6e2624),
    shininess: 46,
    emissive: new THREE.Color(0x280406),
    emissiveIntensity: 0.40,
    transparent: true,
    opacity: 1
  });
  const headMat = new THREE.MeshPhongMaterial({
    map: faceTex.map,
    bumpMap: faceTex.bumpMap,
    bumpScale: 0.025,
    color: 0xffffff,
    specular: new THREE.Color(0x742a28),
    shininess: 44,
    emissive: new THREE.Color(0x2e0508),
    emissiveIntensity: 0.46,
    transparent: true,
    opacity: 1
  });
  const boneMat = new THREE.MeshPhongMaterial({
    map: boneTex,
    color: 0xddd0bc,
    specular: new THREE.Color(0x66403a),
    shininess: 34,
    emissive: new THREE.Color(0x200c0a),
    emissiveIntensity: 0.30,
    transparent: true,
    opacity: 1
  });
  const fasciaMat = new THREE.MeshPhongMaterial({
    color: 0x761018,
    specular: new THREE.Color(0x7c2c2c),
    shininess: 42,
    emissive: new THREE.Color(0x1f0305),
    emissiveIntensity: 0.34,
    side: THREE.DoubleSide,
    transparent: true,
    opacity: 0.92
  });
  const eyeMat = new THREE.MeshPhongMaterial({
    map: eyeTex,
    color: 0xffffff,
    specular: new THREE.Color(0x7a625c),
    shininess: 52,
    emissive: new THREE.Color(0x241010),
    emissiveIntensity: 0.45,
    transparent: true,
    opacity: 1
  });

  const bindSkinned = (name, geo, mat) => {
    const m = new THREE.SkinnedMesh(geo, mat);
    m.name = name;
    m.bind(skeleton, new THREE.Matrix4());
    m.frustumCulled = false;
    m.castShadow = true;
    m.receiveShadow = false;
    group.add(m);
    return m;
  };

  const bodyMesh = bindSkinned("flayed_body", buildFlayedBodyGeometry(M), bodyMat);
  const headMesh = bindSkinned("flayed_head", buildHeadGeometry(M), headMat);
  const boneMesh = bindSkinned("flayed_bones", buildFlayedBoneOverlay(M), boneMat);
  const fasciaMesh = bindSkinned("flayed_fascia", buildFlayedFasciaStrips(M), fasciaMat);

  // 3D Head Anatomical Attachments: sunken lidless bloodshot eyeballs + exposed teeth arch + trachea rings
  const headBone = bones[B.head];
  const neckBone = bones[B.neck01];
  const headBaseY = (M.yHeadP - 0.010 * M.H) - M.heads[B.head].y;
  const eyeY = headBaseY + 0.485 * M.headH;
  const eyeZ = M.headD * 0.725;
  const eyeX = M.headW * 0.355;
  const eyeGeo = new THREE.SphereGeometry(0.0124 * M.s, 10, 8);
  const eyeL = new THREE.Mesh(eyeGeo, eyeMat);
  const eyeR = new THREE.Mesh(eyeGeo, eyeMat);
  eyeL.position.set(eyeX, eyeY, eyeZ);
  eyeR.position.set(-eyeX, eyeY, eyeZ);
  eyeL.rotation.y = -Math.PI / 2;
  eyeR.rotation.y = -Math.PI / 2;
  headBone.add(eyeL, eyeR);

  // 3D curved exposed teeth arch set inside the lipless grin
  const teethGeo = new THREE.CylinderGeometry(M.headW * 0.41, M.headW * 0.37, 0.020 * M.s, 8, 1, true, -0.78, 1.56);
  const teethMesh = new THREE.Mesh(teethGeo, boneMat);
  teethMesh.position.set(0, headBaseY + 0.205 * M.headH, M.headD * 0.59);
  headBone.add(teethMesh);

  // 3D exposed neck windpipe cartilage rings
  const trachGeo = new THREE.CylinderGeometry(0.0125 * M.s, 0.0135 * M.s, 0.088 * M.s, 7);
  const trach = new THREE.Mesh(trachGeo, boneMat);
  trach.position.set(0, 0.036 * M.s, M.neckR * 0.68);
  neckBone.add(trach);

  // Pooled wet arterial blood-drip particles beneath/around the flayed apparition
  const DRIP_N = 48;
  const dripPos = new Float32Array(DRIP_N * 3).fill(-999);
  const dripGeo = new THREE.BufferGeometry();
  dripGeo.setAttribute("position", new THREE.BufferAttribute(dripPos, 3));
  const dripMat = new THREE.PointsMaterial({
    color: 0x8f0b12,
    size: 0.075,
    transparent: true,
    opacity: 0.92,
    depthWrite: false
  });
  const drips = new THREE.Points(dripGeo, dripMat);
  drips.frustumCulled = false;

  const H = { bones, parents, heads, tails, height: M.H };
  const clips = buildClips(humanData || { motion: null }, H);
  const mixer = new THREE.AnimationMixer(group);
  const act = {};
  for (const c of clips) {
    act[c.name] = mixer.clipAction(c);
    act[c.name].play();
    act[c.name].setEffectiveWeight(0);
  }
  if (act.idle) act.idle.setEffectiveWeight(1);

  return {
    group,
    drips,
    dripPos,
    dripState: Array.from({ length: DRIP_N }, () => ({ x: 0, y: -999, z: 0, vy: 0, life: 0 })),
    dripIdx: 0,
    bones,
    boneMap: {
      root: bones[B.root],
      spine04: bones[B.spine04],
      spine03: bones[B.spine03],
      spine02: bones[B.spine02],
      neck: neckBone,
      head: headBone,
      armL: bones[B.upperarm01_L],
      foreL: bones[B.lowerarm01_L],
      armR: bones[B.upperarm01_R],
      foreR: bones[B.lowerarm01_R]
    },
    eyeL,
    eyeR,
    meshes: [bodyMesh, headMesh, boneMesh, fasciaMesh],
    materials: [bodyMat, headMat, boneMat, fasciaMat, eyeMat],
    mixer,
    act,
    height: M.H
  };
}

/* ============================================================================
   6. SKINNED BODY HALLUCINATION DIRECTOR / CONTROLLER
   ============================================================================ */
export class SkinnedHallucination {
  constructor({ scene, world, player, camera, sfx, rig, vehicles, life, onScare, canChase, onChaseStart } = {}) {
    this.scene = scene || null;
    this.world = world || null;
    this.player = player || null;
    this.camera = camera || null;
    this.sfx = sfx || {};
    this.rig = rig || null;
    this.vehicles = vehicles || null;
    this.life = life || null;
    this.onScare = onScare || null;
    this.canChase = canChase || null;
    this.onChaseStart = onChaseStart || null;

    this._humanData = null;
    this._loading = false;
    this._body = null;

    this.active = false;
    this.mode = "lurker"; // "lurker" | "behind_you" | "chase" | "car_flash"
    this.x = 0; this.y = 0; this.z = 0;
    this.yaw = 0;
    this.lifeT = 0;
    this.maxLife = 16;
    this.seenT = 0;
    this.awayT = 0;
    this.noticed = false;
    this.depth = 0.6;
    this.fade = -1;
    this.lunging = false;
    this.lungeT = 0;
    this.spasmT = 0;
    this.spasmCd = 0.8;
    this.spasmYaw = 0;
    this.spasmRoll = 0;
    this.dripT = 0;
    this.dripSfxT = 0;
    this.pulseT = 0;
    this.stepT = 0;
    this.los = false;
    this.losT = 0;
    this.flickerT = 0;
    this.steerOff = 0;
    this.steerSide = 1;
    this.steerHold = 0;
    this.wW = 0; this.rW = 0;

    if (this.scene) this._preload();
  }

  _preload() {
    if (this._loading || this._humanData) return;
    this._loading = true;
    loadHumanData().then((D) => {
      this._humanData = D;
    }).catch(() => {
      this._humanData = { motion: null };
    });
  }

  _ensureBody() {
    if (this._body || !this.scene) return this._body;
    const b = buildFlayedRig(this._humanData);
    b.group.visible = false;
    b.drips.visible = false;
    this.scene.add(b.group);
    this.scene.add(b.drips);
    this._body = b;
    return b;
  }

  hide() {
    this.active = false;
    this.lunging = false;
    this.fade = -1;
    if (this._body) {
      this._body.group.visible = false;
      this._body.drips.visible = false;
    }
  }

  _panTo(x, z) {
    if (!this.camera || !this.player) return 0;
    this.camera.getWorldDirection(_vFwd);
    const fx = _vFwd.x, fz = _vFwd.z, fl = Math.hypot(fx, fz) || 1;
    const rx = -fz / fl, rz = fx / fl;
    const dx = x - this.player.pos.x, dz = z - this.player.pos.z, d = Math.hypot(dx, dz) || 1;
    return clamp(((dx * rx + dz * rz) / d) * Math.min(1, d / 3), -0.9, 0.9);
  }

  _inView(x, y, z, margin = 1.0) {
    if (!this.camera) return false;
    const v = _vA.set(x, y + 1.25, z).project(this.camera);
    return v.z > -1 && v.z < 1 && Math.abs(v.x) < margin && Math.abs(v.y) < 1.05;
  }

  _losClear(x, y, z) {
    if (!this.world || !this.world.grid || !this.camera) return true;
    this.camera.getWorldPosition(_vB);
    _vA.set(x, y + 1.45, z);
    return this.world.grid.hitInto(_vB, _vA, true, _hitRes).t >= 0.96;
  }

  _spotValid(x, z) {
    if (!this.world || !this.player) return null;
    if (this.world.waterAt && this.world.waterAt(x, z)) return null;
    const y = this.world.heightAt ? this.world.heightAt(x, z) : this.player.pos.y;
    if (Math.abs(y - this.player.pos.y) > 5.5) return null;
    if (this.world.grid) {
      _qPt.x = x; _qPt.z = z;
      this.world.grid.resolve(_qPt, 0.42, y + 0.3, 1.9);
      if (Math.hypot(_qPt.x - x, _qPt.z - z) > 0.35) return null;
    }
    return { x, y, z };
  }

  _pickSpot(mode, depth) {
    if (!this.player || !this.camera) return null;
    this.camera.getWorldDirection(_vFwd);
    _vFwd.y = 0;
    const fl = _vFwd.length();
    const camA = fl > 1e-4 ? Math.atan2(_vFwd.x, _vFwd.z) : (this.player.yaw || 0);
    const px = this.player.pos.x, pz = this.player.pos.z;

    if (mode === "behind_you") {
      // Place directly behind the player's back (4.0..7.2 m) so when they spin around it's right in their face
      for (let i = 0; i < 12; i++) {
        const ang = camA + Math.PI + (Math.random() - 0.5) * 0.85;
        const dist = 4.2 + Math.random() * 3.0;
        const sp = this._spotValid(px + Math.sin(ang) * dist, pz + Math.cos(ang) * dist);
        if (sp && !this._inView(sp.x, sp.y, sp.z, 0.92) && this._losClear(sp.x, sp.y, sp.z)) return sp;
      }
    }

    if (mode === "car_flash") {
      // Beside a nearby parked/stopped car in front or flanking the player
      const cars = (this.vehicles && this.vehicles.cars) || (this.world && this.world.cars && this.world.cars.list) || [];
      for (let i = 0; i < cars.length; i++) {
        const c = cars[i];
        if (!c || c.hidden || c.wreck) continue;
        const dx = c.x - px, dz = c.z - pz, d = Math.hypot(dx, dz);
        if (d < 8 || d > 26) continue;
        const side = Math.random() < 0.5 ? 1 : -1;
        const sa = Math.sin(c.a || 0), ca = Math.cos(c.a || 0);
        const sx = c.x + ca * side * 1.65, sz = c.z - sa * side * 1.65;
        const sp = this._spotValid(sx, sz);
        if (sp && this._losClear(sp.x, sp.y, sp.z)) return sp;
      }
    }

    // Prefer under a nearby streetlamp (vivid wet lighting!) for lurker / chase
    const lamps = this.world && this.world.props && this.world.props.lamps;
    if (lamps && lamps.length && mode !== "behind_you") {
      const minD = mode === "chase" ? 13 : 9, maxD = mode === "chase" ? 26 : 20;
      let best = null, bestScore = -1;
      for (let t = 0; t < 18; t++) {
        const lm = lamps[(Math.random() * lamps.length) | 0];
        if (!lm) continue;
        const lx = lm.x + (Math.random() - 0.5) * 2.4, lz = lm.z + (Math.random() - 0.5) * 2.4;
        const d = Math.hypot(lx - px, lz - pz);
        if (d < minD || d > maxD) continue;
        const sp = this._spotValid(lx, lz);
        if (!sp) continue;
        if (!this._losClear(sp.x, sp.y, sp.z)) continue;
        const ang = Math.atan2(lx - px, lz - pz);
        const dAng = Math.abs(Math.atan2(Math.sin(ang - camA), Math.cos(ang - camA)));
        // Prefer peripheral or slightly ahead-off-angle so you walk into it or turn into it
        const score = (dAng > 0.65 && dAng < 2.4 ? 1.5 : 0.7) + (1 - Math.abs(d - 14) / 14);
        if (score > bestScore) { bestScore = score; best = sp; }
      }
      if (best) return best;
    }

    // Radial fallback
    for (let t = 0; t < 14; t++) {
      const ang = mode === "chase"
        ? camA + (Math.random() < 0.5 ? -1 : 1) * (0.85 + Math.random() * 1.8)
        : camA + (Math.random() < 0.5 ? -1 : 1) * (0.7 + Math.random() * 2.1);
      const dist = mode === "chase" ? (13 + Math.random() * 10) : (8.5 + Math.random() * 10 - depth * 2);
      const sp = this._spotValid(px + Math.sin(ang) * dist, pz + Math.cos(ang) * dist);
      if (sp && this._losClear(sp.x, sp.y, sp.z)) return sp;
    }
    return null;
  }

  spawn(mode = "lurker", depth = 0.7, opts = {}) {
    if (!this.scene || !this.player || !this.camera) return false;
    const body = this._ensureBody();
    if (!body) return false;

    const spot = opts.spot || this._pickSpot(mode, depth);
    if (!spot) return false;

    this.mode = mode;
    this.depth = clamp(depth, 0.2, 1);
    this.x = spot.x; this.y = spot.y; this.z = spot.z;
    this.yaw = Math.atan2(this.player.pos.x - this.x, this.player.pos.z - this.z);
    this.active = true;
    this.lifeT = 0;
    this.maxLife = mode === "chase" ? 18 : mode === "behind_you" ? 11 : mode === "car_flash" ? 6.5 : 15;
    this.seenT = 0;
    this.awayT = 0;
    this.noticed = false;
    this.fade = -1;
    this.lunging = false;
    this.lungeT = 0;
    this.spasmT = 0.25;
    this.spasmCd = 0.45 + Math.random() * 0.7;
    this.spasmYaw = 0;
    this.spasmRoll = (Math.random() - 0.5) * 0.45;
    this.dripT = 0;
    this.dripSfxT = 0.4;
    this.pulseT = 0.4;
    this.stepT = 0;
    this.los = false;
    this.losT = 0;
    this.flickerT = 0;
    this.wW = 0; this.rW = mode === "chase" ? 1 : 0;

    // Reset particle drip pool
    for (let i = 0; i < body.dripState.length; i++) {
      body.dripState[i].life = 0;
      body.dripPos[i * 3 + 1] = -999;
    }
    body.drips.geometry.attributes.position.needsUpdate = true;

    this._setOpacity(1);
    body.group.position.set(this.x, this.y, this.z);
    body.group.rotation.set(0, this.yaw, 0);
    body.group.visible = true;
    body.drips.visible = true;

    if (mode === "behind_you" && this.sfx.horrorBreath) {
      // Creepy ragged wet breathing right behind your neck to bait you into turning around!
      this.sfx.horrorBreath(this._panTo(this.x, this.z), 0.75 + this.depth * 0.3);
    } else if (mode === "chase") {
      if (this.onChaseStart) this.onChaseStart();
      if (this.sfx.violinScreech) this.sfx.violinScreech("psycho", 0.92 + this.depth * 0.2, this._panTo(this.x, this.z));
      if (this.onScare) this.onScare("chase", 0.75);
    }
    return true;
  }

  _setOpacity(k) {
    if (!this._body) return;
    const mats = this._body.materials;
    for (let i = 0; i < mats.length; i++) {
      mats[i].opacity = i === 3 ? k * 0.92 : k;
    }
    this._body.drips.material.opacity = k * 0.92;
  }

  _triggerRevealScare() {
    if (this.noticed) return;
    this.noticed = true;
    const pan = this._panTo(this.x, this.z);
    if (this.sfx.violinScreech) {
      const style = this.mode === "behind_you" ? "climax" : this.mode === "chase" ? "psycho" : "shriek";
      this.sfx.violinScreech(style, 0.85 + this.depth * 0.3, pan);
    }
    if (this.rig) this.rig.shake = Math.max(this.rig.shake || 0, this.mode === "behind_you" ? 0.52 : 0.34);
    if (this.onScare) this.onScare(this.mode === "behind_you" ? "climax" : "reveal", 0.65 + this.depth * 0.35);
    // Violent Jacob's Ladder head spasm burst the instant you lock eyes on it!
    this.spasmT = 0.55;
  }

  _stepSteering(dt, speed) {
    const px = this.player.pos.x, pz = this.player.pos.z;
    const dx = px - this.x, dz = pz - this.z;
    let dirA = Math.atan2(dx, dz);

    if (this.world && this.world.grid) {
      const grid = this.world.grid;
      const y0 = this.y + 0.9;
      _vA.set(this.x, y0, this.z);
      _vB.set(this.x + Math.sin(dirA) * 2.8, y0, this.z + Math.cos(dirA) * 2.8);
      if (grid.hitInto(_vA, _vB, false, _hitRes).t < 0.92) {
        const offs = [0.55, -0.55, 1.05, -1.05, 1.55, -1.55];
        let bestOff = this.steerOff, bestT = -1;
        for (let i = 0; i < offs.length; i++) {
          const candA = dirA + offs[i];
          _vB.set(this.x + Math.sin(candA) * 3.2, y0, this.z + Math.cos(candA) * 3.2);
          const t = grid.hitInto(_vA, _vB, false, _hitRes).t;
          const score = t + (this.steerHold > 0 && Math.sign(offs[i]) === this.steerSide ? 0.2 : 0);
          if (score > bestT) { bestT = score; bestOff = offs[i]; }
        }
        this.steerOff = bestOff;
        this.steerSide = Math.sign(bestOff) || 1;
        this.steerHold = 0.45;
      } else {
        this.steerHold = Math.max(0, this.steerHold - dt);
        this.steerOff *= Math.exp(-dt * 8);
      }
      dirA += this.steerOff;
    }

    this.x += Math.sin(dirA) * speed * dt;
    this.z += Math.cos(dirA) * speed * dt;
    if (this.world && this.world.grid) {
      _qPt.x = this.x; _qPt.z = this.z;
      this.world.grid.resolve(_qPt, 0.36, this.y + 0.3, 1.85);
      this.x = _qPt.x; this.z = _qPt.z;
    }
    if (this.world && this.world.heightAt) {
      this.y = this.world.heightAt(this.x, this.z);
    }
    this.yaw = dirA;
  }

  _updateDrips(dt) {
    const b = this._body;
    if (!b) return;
    this.dripT -= dt;
    if (this.dripT <= 0 && this.fade < 0) {
      this.dripT = this.mode === "chase" ? 0.04 : 0.075;
      const d = b.dripState[b.dripIdx++ % b.dripState.length];
      d.x = this.x + (Math.random() - 0.5) * 0.46;
      d.y = this.y + 0.45 + Math.random() * 1.15;
      d.z = this.z + (Math.random() - 0.5) * 0.36;
      d.vy = -0.3 - Math.random() * 0.6;
      d.life = 0.85 + Math.random() * 0.5;
    }
    const pos = b.dripPos;
    let moved = false;
    for (let i = 0; i < b.dripState.length; i++) {
      const d = b.dripState[i];
      if (d.life <= 0) continue;
      moved = true;
      d.life -= dt;
      if (d.life <= 0) { pos[i * 3 + 1] = -999; continue; }
      d.vy -= 9.8 * dt;
      d.y += d.vy * dt;
      if (d.y < this.y + 0.02) { d.y = this.y + 0.02; d.vy = 0; d.life = Math.min(d.life, 0.14); }
      pos[i * 3] = d.x; pos[i * 3 + 1] = d.y; pos[i * 3 + 2] = d.z;
    }
    if (moved) b.drips.geometry.attributes.position.needsUpdate = true;
  }

  _animateHorror(dt, dist, speed) {
    const b = this._body;
    if (!b) return;

    // Blend motion.json run/walk/idle animations
    const targetRun = speed > 2.8 ? 1 : 0;
    const targetWalk = speed > 0.3 && speed <= 2.8 ? 1 : 0;
    this.rW += (targetRun - this.rW) * Math.min(1, dt * 8);
    this.wW += (targetWalk - this.wW) * Math.min(1, dt * 8);
    const idleW = Math.max(0, 1 - this.rW - this.wW);
    if (b.act.idle) b.act.idle.setEffectiveWeight(idleW);
    if (b.act.walk) b.act.walk.setEffectiveWeight(this.wW);
    if (b.act.run) {
      b.act.run.setEffectiveWeight(this.rW);
      b.act.run.timeScale = 1.32; // frantic predatory sprint cadence
    }
    // Slight unsettling frame-stutter during spasms/chase (classic PS1 horror!)
    const animDt = this.spasmT > 0 && Math.random() < 0.25 ? dt * 2.2 : dt;
    b.mixer.update(animDt);

    const bm = b.boneMap;
    // Heavy shuddering chest heave
    const heave = Math.sin(this.lifeT * 4.4) * 0.065;
    if (bm.spine02) {
      _qTmp.setFromEuler(_eTmp.set(0.14 + heave + (this.mode === "chase" ? 0.20 : 0), 0, Math.sin(this.lifeT * 2.1) * 0.05));
      bm.spine02.quaternion.multiply(_qTmp);
    }

    // Jacob's Ladder / Silent Hill violent head-spasm bursts
    this.spasmCd -= dt;
    if (this.spasmCd <= 0) {
      this.spasmT = 0.22 + Math.random() * 0.32;
      this.spasmCd = this.mode === "chase" ? (0.45 + Math.random() * 0.7) : (1.2 + Math.random() * 1.8);
    }
    if (this.spasmT > 0) {
      this.spasmT -= dt;
      this.spasmYaw = (Math.random() - 0.5) * 0.95;
      this.spasmRoll = (Math.random() - 0.5) * 1.05;
    } else {
      // Unnatural locked creepy tilt staring at player
      const targetRoll = Math.sin(this.lifeT * 0.85) * 0.38;
      this.spasmYaw *= Math.exp(-dt * 12);
      this.spasmRoll += (targetRoll - this.spasmRoll) * Math.min(1, dt * 5);
    }
    if (bm.head) {
      _qTmp.setFromEuler(_eTmp.set(0.12 + Math.sin(this.lifeT * 7) * 0.04, this.spasmYaw, this.spasmRoll));
      bm.head.quaternion.multiply(_qTmp);
    }

    // Reaching clawing arms when closing in or lunging
    const reach = this.lunging ? 1 : (this.mode === "chase" || dist < 6.5) ? clamp((8.5 - dist) / 5.0, 0, 1) : 0.18;
    if (reach > 0.05 && bm.armL && bm.armR) {
      const twitch = Math.sin(this.lifeT * 17) * 0.08 * reach;
      _qTmp.setFromEuler(_eTmp.set(-0.95 * reach + twitch, 0.28 * reach, -0.35 * reach));
      bm.armL.quaternion.multiply(_qTmp);
      _qTmp.setFromEuler(_eTmp.set(-0.95 * reach - twitch, -0.28 * reach, 0.35 * reach));
      bm.armR.quaternion.multiply(_qTmp);
    }
  }

  onShot(pos, hit) {
    if (!this.active || this.fade >= 0 || !pos || !hit || !hit.point) return false;
    // Check distance from bullet segment to flayed body center
    const bx = this.x, by = this.y + 1.15, bz = this.z;
    const dx = hit.point.x - pos.x, dy = hit.point.y - pos.y, dz = hit.point.z - pos.z;
    const lenSq = dx * dx + dy * dy + dz * dz || 1;
    const t = clamp(((bx - pos.x) * dx + (by - pos.y) * dy + (bz - pos.z) * dz) / lenSq, 0, 1);
    const cx = pos.x + dx * t - bx, cy = pos.y + dy * t - by, cz = pos.z + dz * t - bz;
    if (cx * cx + cy * cy + cz * cz > 1.25) return false;

    // Shooting a skinned hallucination makes it SCREECH violently and lunge or glitch out!
    const pan = this._panTo(this.x, this.z);
    if (this.sfx.violinScreech) this.sfx.violinScreech("climax", 0.95, pan);
    if (this.onScare) this.onScare("glitch", 0.8);
    if (this.mode === "lurker" && (!this.canChase || this.canChase()) && Math.random() < 0.14) {
      // Rare aggressive reaction: charges straight at you
      this.mode = "chase";
      this.noticed = true;
      this.lifeT = 0;
      this.maxLife = 12;
      this.spasmT = 0.6;
      if (this.onChaseStart) this.onChaseStart();
    } else {
      this.fade = 0;
    }
    return true;
  }

  update(dt, { forceHide = false, night = 0 } = {}) {
    if (!this.active) return;
    if (forceHide || !this.player || !this.camera || !this._body) {
      this.hide();
      return;
    }

    this.lifeT += dt;
    const dx = this.player.pos.x - this.x, dz = this.player.pos.z - this.z;
    const dist = Math.hypot(dx, dz);

    // Night emissive boost so vivid anatomical tissue & teeth remain unmistakably sharp in pitch darkness
    const emK = 0.34 + night * 0.42;
    this._body.materials[0].emissiveIntensity = emK;
    this._body.materials[1].emissiveIntensity = emK + 0.08;
    this._body.materials[2].emissiveIntensity = 0.25 + night * 0.35;

    if (this.fade >= 0) {
      this.fade += dt;
      const k = Math.max(0, 1 - this.fade / 0.48);
      // Violently glitch-flicker visibility as it vanishes
      this._body.group.visible = k > 0 && (Math.sin(this.fade * 65) > -0.35);
      this._body.group.position.set(
        this.x + (Math.random() - 0.5) * 0.14 * (1 - k),
        this.y,
        this.z + (Math.random() - 0.5) * 0.14 * (1 - k)
      );
      this._setOpacity(k);
      this._updateDrips(dt);
      if (k <= 0) this.hide();
      return;
    }

    // Staggered LOS + camera frustum check
    this.losT -= dt;
    if (this.losT <= 0) {
      this.losT = 0.12;
      this.los = this._inView(this.x, this.y, this.z, 0.96) && this._losClear(this.x, this.y, this.z);
    }
    const seen = this.los && this._inView(this.x, this.y, this.z, 0.98);
    if (seen) { this.seenT += dt; this.awayT = 0; }
    else { this.awayT += dt; }

    // Trigger reveal violin screech the moment you look at it!
    if (!this.noticed && seen && (this.seenT > (this.mode === "behind_you" ? 0.06 : 0.18) || dist < 6)) {
      this._triggerRevealScare();
    }

    // Subtle close wet drip audio when within 12m
    this.dripSfxT -= dt;
    if (this.dripSfxT <= 0 && dist < 12 && this.sfx.wetDrip) {
      this.dripSfxT = 0.75 + Math.random() * 0.85;
      this.sfx.wetDrip(this._panTo(this.x, this.z), clamp(1 - dist / 14, 0.2, 0.75));
    }

    let moveSpeed = 0;
    if (this.lunging) {
      this.lungeT += dt;
      moveSpeed = 8.4;
      this._stepSteering(dt, moveSpeed);
      if (dist < 1.35 || this.lungeT > 0.62) {
        if (this.sfx.violinScreech) this.sfx.violinScreech("climax", 1.1, 0);
        if (this.rig) this.rig.shake = Math.max(this.rig.shake || 0, 0.85);
        if (this.onScare) this.onScare("climax", 1.0);
        // Shove player back & shock damage if alive and healthy enough
        const len = Math.hypot(dx, dz) || 1;
        this.player.vel.x += (dx / len) * 4.5;
        this.player.vel.z += (dz / len) * 4.5;
        if (this.life && this.life.health > 28 && !this.life.down) {
          this.life.damage(10, {
            point: _vA.set(this.player.pos.x, this.player.pos.y + 1.3, this.player.pos.z),
            dir: _vB.set(dx / len, 0.1, dz / len),
            force: 1.5,
            cause: "horror"
          });
        }
        this.fade = 0;
      }
    } else if (this.mode === "chase") {
      // Relentless sprinting flayed hallucination pursuing around cars & corners
      moveSpeed = 5.4 + this.depth * 1.15;
      this._stepSteering(dt, moveSpeed);

      // Rhythmic escalating violin chase screeches + wet slapping footsteps
      this.pulseT -= dt;
      const prox = clamp(1 - dist / 24, 0, 1);
      if (this.pulseT <= 0) {
        this.pulseT = lerp(1.25, 0.42, prox);
        if (this.sfx.violinChasePulse) this.sfx.violinChasePulse(prox, this._panTo(this.x, this.z));
        if (this.rig && prox > 0.45) this.rig.shake = Math.max(this.rig.shake || 0, prox * 0.26);
      }
      this.stepT -= dt;
      if (this.stepT <= 0 && dist < 22) {
        this.stepT = 0.27;
        if (this.sfx.ghostStep) this.sfx.ghostStep(clamp(1 - dist / 22, 0.25, 1), this._panTo(this.x, this.z));
      }
      if (dist < 2.2) {
        this.lunging = true;
        this.lungeT = 0;
      } else if (dist > 44 || this.lifeT > this.maxLife) {
        this.fade = 0;
      }
    } else if (this.mode === "behind_you") {
      this.yaw = Math.atan2(dx, dz);
      // Holds terrifyingly close for ~1.1s once you spin around, then snaps forward or vanishes!
      if (this.noticed && this.seenT > 0.85) {
        if (this.depth > 0.55 && dist < 8.5) {
          this.lunging = true;
          this.lungeT = 0;
        } else {
          this.fade = 0;
        }
      } else if ((this.noticed && this.awayT > 0.9) || this.lifeT > this.maxLife) {
        this.fade = 0;
      }
    } else if (this.mode === "car_flash") {
      this.yaw = Math.atan2(dx, dz);
      if ((this.noticed && this.seenT > 1.4) || dist < 3.6 || this.lifeT > this.maxLife) {
        this.fade = 0;
      }
    } else {
      // "lurker": stares under streetlamp/corner, slowly creeps 1-2 steps closer, lunges if you get too close!
      this.yaw = Math.atan2(dx, dz);
      if (this.noticed && dist > 3.5 && dist < 16 && this.seenT > 0.45) {
        moveSpeed = 1.45;
        this._stepSteering(dt, moveSpeed);
      }
      if (dist < 4.2 && this.noticed) {
        if (this.depth > 0.45) { this.lunging = true; this.lungeT = 0; }
        else this.fade = 0;
      } else if ((this.noticed && this.seenT > 3.2) || (this.noticed && this.awayT > 1.1) || this.lifeT > this.maxLife) {
        this.fade = 0;
      }
    }

    // Subtle horror strobe-glitch while spotted
    this.flickerT += dt;
    const jitter = (this.noticed && this.spasmT > 0 && Math.random() < 0.22) ? 0.05 : 0;
    this._body.group.position.set(this.x + (Math.random() - 0.5) * jitter, this.y, this.z + (Math.random() - 0.5) * jitter);
    this._body.group.rotation.set(0, this.yaw, 0);
    this._body.group.visible = !(this.noticed && Math.random() < 0.025);

    this._animateHorror(dt, dist, moveSpeed);
    this._updateDrips(dt);
  }
}
