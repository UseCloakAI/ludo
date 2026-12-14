/* Car pictures without a browser: builds the car models with carmodels.js in Node and draws them with a small
   software rasterizer (flat shading, the game's paint/glow attributes, see-through glass), so you can look at a
   model change from a sandbox that has no GPU or Chromium.
   node lowtide/tools/carshot/shot.mjs out.ppm [ids,comma] [view] [paintHex] [wheel] [mods json]
   view: q (front 3/4, default), r (rear 3/4), s (side), f (front), b (back), t (top), all (q,r,s,f stacked)
   Needs a `three` package that Node can resolve from here (link lowtide/vendor/three into a node_modules/three). */
import * as THREE from "three";
import { writeFileSync } from "fs";
import * as CM from "../../game/carmodels.js";
const { MODELS, MODEL, buildModel, wheelGeometry, STYLE, kitGeometry } = CM, partGeometry = CM.partGeometry;

const [, , out = "/tmp/cars.ppm", ids = MODELS.map((m) => m.id).join(","), view = "q", paintHex = "", wheelArg = "", modsArg = "{}"] = process.argv;
const mods = JSON.parse(modsArg), CULL = !process.env.SHOW_BACK;   // SHOW_BACK=1 paints back faces magenta instead of culling them
const VIEWS = { q: [5.2, 2.1, 6.2], r: [-4.8, 2.3, -6.4], s: [8.6, 1.3, 0.01], f: [0.01, 1.3, 8.4], b: [0.01, 1.5, -8.4], t: [0.01, 9.5, 0.4], low: [4.2, 0.55, 5.6], u: [3.2, -1.2, 3.5], z: [3.0, 0.9, 3.2] };
const LOOK = { z: [0.8, 0.55, 1.3], zr: [0.8, 0.55, -1.3] };
VIEWS.zr = [3.0, 0.9, -3.4];
const W = 560, H = 315, SS = 2, PAINTS = [0xC23B2A, 0x2F5D8C, 0xE8E2D6, 0x3F7A4A, 0xD9A441, 0x2a2a2e, 0x8a8d92, 0x6a2a4a, 0x1f8a8a];

function tris(m, paint) {
  const B = buildModel(m, 0), list = [], col = new THREE.Color(paint);
  const push = (g, M, glass = false) => {
    const rg = (g.userData.ranges || []), RI = new Int32Array(g.attributes.position.count).fill(-1); rg.forEach((r, k) => RI.fill(k, r.start, r.start + r.count));
    const P = g.attributes.position, C = g.attributes.color, Pa = g.attributes.aPaint, Gl = g.attributes.aGlow, v = new THREE.Vector3();
    for (let i = 0; i < P.count; i += 3) {
      const t = []; for (let k = 0; k < 3; k++) { v.fromBufferAttribute(P, i + k); if (M) v.applyMatrix4(M); t.push(v.x, v.y, v.z); }
      const pa = Pa ? Pa.getX(i) : 0, gl = Gl ? Gl.getX(i) : 0;
      let r = C ? C.getX(i) : 1, gg = C ? C.getY(i) : 1, b = C ? C.getZ(i) : 1;
      r *= 1 + (col.r - 1) * pa; gg *= 1 + (col.g - 1) * pa; b *= 1 + (col.b - 1) * pa;
      if (process.env.HUE && g === B.body) { const k = RI[i]; const h = (k * 0.618) % 1, cc = new THREE.Color().setHSL(h, 0.9, 0.5); r = cc.r; gg = cc.g; b = cc.b; if (process.env.HUE === 'idx') list.idx = (list.idx || new Set()).add(k); }
      list.push({ p: t, c: [r, gg, b], glow: gl, glass, k: RI[i], src: g === B.body ? 0 : g === B.door ? 1 : g === B.door2 ? 2 : 3 });
    }
  };
  for (const k of ["body", "door", "door2"]) push(B[k]);
  for (const k of ["glass", "doorGlass", "doorGlass2"]) push(B[k], null, true);
  if (mods.kit && kitGeometry) { const g = kitGeometry(m, mods.kit); if (g) push(g); }
  if (partGeometry) for (const k of ["front", "skirt", "hood", "exhaust", "roof"]) if (mods[k]) { const g = partGeometry(m, k, mods[k]); if (g) push(g); }
  const st = wheelArg || (STYLE[m.id] || {}).wheel || "alloy", wg = wheelGeometry(st), lower = [0, 0.04, 0.08][mods.lower || 0];
  if (!process.env.NOWHEEL) for (const [x, z] of B.wheels) { const M = new THREE.Matrix4().compose(new THREE.Vector3(x, m.wheelR, z), new THREE.Quaternion(), new THREE.Vector3(m.wheelR, m.wheelR, m.wheelR)); push(wg, M); }
  if (lower) for (const t of list) if (!t.wheel) { /* body sits lower: handled by caller */ }
  return list;
}

function render(list, eye, look) {
  const w = W * SS, h = H * SS, own = new Int32Array(w * h).fill(-1), zb = new Float32Array(w * h).fill(Infinity), img = new Float32Array(w * h * 3);
  // backdrop: a soft studio gradient and a floor
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const k = y / h, o = (y * w + x) * 3; img[o] = 0.44 + 0.1 * k; img[o + 1] = 0.47 + 0.1 * k; img[o + 2] = 0.53 + 0.08 * k; }
  const cam = new THREE.PerspectiveCamera(30, W / H, 0.1, 100); cam.position.set(...eye); cam.lookAt(...look); cam.updateMatrixWorld(); cam.updateProjectionMatrix();
  const VP = new THREE.Matrix4().multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse);
  const L = new THREE.Vector3(0.45, 0.8, 0.35).normalize(), v = new THREE.Vector3();
  const floor = [{ p: [-30, 0, -30, 30, 0, 30, 30, 0, -30], c: [0.36, 0.37, 0.39] }, { p: [-30, 0, -30, -30, 0, 30, 30, 0, 30], c: [0.36, 0.37, 0.39] }];
  const draw = (t, alpha) => {
    const S = [];
    for (let k = 0; k < 3; k++) { v.set(t.p[k * 3], t.p[k * 3 + 1], t.p[k * 3 + 2]).applyMatrix4(VP); if (!isFinite(v.z) || v.z < -1 || v.z > 1) return; S.push([(v.x + 1) / 2 * w, (1 - v.y) / 2 * h, v.z]); }
    const a = new THREE.Vector3(t.p[3] - t.p[0], t.p[4] - t.p[1], t.p[5] - t.p[2]), b = new THREE.Vector3(t.p[6] - t.p[0], t.p[7] - t.p[1], t.p[8] - t.p[2]), n = a.cross(b).normalize();
    const vc = new THREE.Vector3(t.p[0], t.p[1], t.p[2]).sub(cam.position); if (n.dot(vc) > 0) { if (!t.glass && !t.ds) { if (CULL) return; t = Object.assign({}, t, { c: [1, 0, 1] }); } n.negate(); }
    const lit = t.glow > 0.5 ? 1.3 : 0.42 + 0.22 * (n.y * 0.5 + 0.5) + 0.62 * Math.max(0, n.dot(L));
    const c = t.glass ? [0.09, 0.14, 0.18] : t.c.map((x) => Math.min(1, x * lit));
    const [A, Bp, C] = S, x0 = Math.max(0, Math.floor(Math.min(A[0], Bp[0], C[0]))), x1 = Math.min(w - 1, Math.ceil(Math.max(A[0], Bp[0], C[0]))), y0 = Math.max(0, Math.floor(Math.min(A[1], Bp[1], C[1]))), y1 = Math.min(h - 1, Math.ceil(Math.max(A[1], Bp[1], C[1])));
    const ar = (Bp[0] - A[0]) * (C[1] - A[1]) - (C[0] - A[0]) * (Bp[1] - A[1]); if (Math.abs(ar) < 1e-9) return;
    for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) {
      const px = x + 0.5, py = y + 0.5;
      const w0 = ((Bp[0] - px) * (C[1] - py) - (C[0] - px) * (Bp[1] - py)) / ar, w1 = ((C[0] - px) * (A[1] - py) - (A[0] - px) * (C[1] - py)) / ar, w2 = 1 - w0 - w1;
      if (w0 < 0 || w1 < 0 || w2 < 0) continue;
      const z = w0 * A[2] + w1 * Bp[2] + w2 * C[2], i = y * w + x;
      if (alpha) { if (z >= zb[i]) continue; const o = i * 3; for (let j = 0; j < 3; j++) img[o + j] = img[o + j] * (1 - alpha) + c[j] * alpha; continue; }
      if (z >= zb[i]) continue; zb[i] = z; own[i] = (t.c[0] === 1 && t.c[1] === 0 && t.c[2] === 1 && t.k !== undefined) ? t.k + (t.src || 0) * 1000 : -1; const o = i * 3; img[o] = c[0]; img[o + 1] = c[1]; img[o + 2] = c[2];
    }
  };
  for (const t of floor) draw(t, 0);
  for (const t of list) if (!t.glass) draw(t, 0);
  for (const t of list) if (t.glass) draw(t, 0.7);
  for (const k of own) if (k >= 0) BACK.set(k, (BACK.get(k) || 0) + 1);
  const o = new Uint8Array(W * H * 3);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) for (let j = 0; j < 3; j++) { let s = 0; for (let a = 0; a < SS; a++) for (let b = 0; b < SS; b++) s += img[((y * SS + a) * w + x * SS + b) * 3 + j]; o[(y * W + x) * 3 + j] = Math.round(Math.min(1, s / (SS * SS)) ** (1 / 1.15) * 255); }
  return o;
}

const idl = ids.split(","), views = view === "all" ? ["q", "r", "s", "f"] : view.split(",");
const frames = [], BACK = new Map();
idl.forEach((id, i) => {
  const m = MODEL[id]; if (!m) throw new Error("no model " + id);
  const paint = paintHex ? parseInt(paintHex, 16) : PAINTS[i % PAINTS.length], list = tris(m, paint);
  for (const vw of views) frames.push(render(list, VIEWS[vw], LOOK[vw] || [0, 0.75, 0]));
});
const cols = views.length, rows = idl.length, buf = Buffer.alloc(W * H * 3 * cols * rows);
frames.forEach((f, k) => { const r = Math.floor(k / cols), c = k % cols; for (let y = 0; y < H; y++) f.subarray(y * W * 3, (y + 1) * W * 3).forEach((b, j) => { buf[((r * H + y) * W * cols + c * W) * 3 + j] = b; }); });
writeFileSync(out, Buffer.concat([Buffer.from(`P6 ${W * cols} ${H * rows} 255\n`), buf]));
console.log("wrote", out, W * cols, "x", H * rows); if (process.env.SHOW_BACK) console.log("back-face pixels by part:", [...BACK].sort((a, b) => b[1] - a[1]).slice(0, 12).map(([k, n]) => k + ":" + n).join(" "));
