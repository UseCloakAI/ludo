/* Buildings of the later ages, Classical to Modern. Each kit is a few merged meshes: walls you can walk
   between with the door on +z (the side that faces the old hearth), a furnished ground floor you can look
   around in, and a roof or upper floors that stay on above your head. Windows that light up at night share
   one material, so the whole town switches on together at dusk. */
import * as THREE from '../vendor/three/three.module.min.js';

export const LATER_KINDS = new Set(['stonehouse', 'temple', 'timberhouse', 'keep', 'mill', 'rowhouse', 'factory', 'apartment', 'office', 'skyscraper']);

// shared: lit windows (warm at night, dark glass by day) and plain glass that never lights
export const litMat = new THREE.MeshBasicMaterial({ color: '#2c3540' });
const glassMat = new THREE.MeshLambertMaterial({ color: '#3a4a58', flatShading: true });
const smokeMat = new THREE.MeshLambertMaterial({ color: '#8c8780', transparent: true, opacity: 0.55, depthWrite: false });
export function lightWindows(night, modern) { litMat.color.set(night ? '#ffcf7a' : modern ? '#4c6378' : '#2c3540'); }

export function buildLater(kind, g, parts, { M, merge, mat, cached, path = 'standard' }) {
  const two = cached('mat2', () => new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true, side: THREE.DoubleSide }));
  const box = cached('box', () => new THREE.BoxGeometry(1, 1, 1));
  const cyl = cached('cyl8', () => new THREE.CylinderGeometry(1, 1, 1, 8));
  const cone = cached('cone8', () => new THREE.ConeGeometry(1, 1, 8));
  const B = (x, y, z, sx, sy, sz, color, ry = 0) => ({ geo: box, color, m: M(x, y, z, 0, ry, 0, sx, sy, sz) });
  const C = (x, y, z, r, h, color) => ({ geo: cyl, color, m: M(x, y, z, 0, 0, 0, r, h, r) });
  const win = [], lit = [];

  // four walls of an L x W room, height H, a door gap in the front (+z) wall
  function room(list, L, W, H, color, door = 1.4, doorH = 2.2, t = 0.25) {
    list.push(B(0, H / 2, -W / 2, L, H, t, color), B(-L / 2, H / 2, 0, t, H, W, color), B(L / 2, H / 2, 0, t, H, W, color));
    const side = (L - door) / 2;
    list.push(B(-(door / 2 + side / 2), H / 2, W / 2, side, H, t, color), B(door / 2 + side / 2, H / 2, W / 2, side, H, t, color));
    if (H > doorH) list.push(B(0, (H + doorH) / 2, W / 2, door, H - doorH, t, color));
  }
  // a row of windows along each long face; `on` share of them can light up
  function windows(L, W, y, n, w = 0.7, h = 1, on = 0.5, faces = [1, -1], seed = 1) {
    for (const f of faces) for (let i = 0; i < n; i++) {
      const x = -L / 2 + (i + 0.5) * L / n;
      if (f > 0 && Math.abs(x) < 1) continue;   // keep the door clear
      const dst = ((i * 7 + seed * 13 + (f > 0 ? 3 : 0)) % 10) / 10 < on ? lit : win;
      dst.push(B(x, y, f * (W / 2 + 0.14), w, h, 0.06, '#ffffff'));
    }
  }
  const plinth = (L, W, color = '#6a655d') => B(0, -1.45, 0, L + 0.6, 3, W + 0.6, color);
  const floor = (L, W, color) => B(0, 0.04, 0, L - 0.3, 0.08, W - 0.3, color);
  const finish = (r, h) => {
    if (win.length) g.add(new THREE.Mesh(merge(win), glassMat));
    if (lit.length) g.add(new THREE.Mesh(merge(lit), litMat));
    parts.r = r; parts.h = h;
  };

  if (kind === 'stonehouse') {
    // Classical: pale dressed stone, a terracotta roof, a table, couches and jars inside
    const L = 7, W = 6, H = 3, w = [plinth(L, W), floor(L, W, '#a89a7a')];
    room(w, L, W, H, '#cdbf9c');
    w.push(B(0, 0.75, -0.6, 1.6, 0.08, 0.9, '#7a5a3a'), B(0, 0.36, -0.6, 0.15, 0.7, 0.15, '#6a4c30'));
    w.push(B(-2.4, 0.3, -1.5, 1.6, 0.4, 0.8, '#8a6a46'), B(-2.4, 0.55, -1.5, 1.5, 0.12, 0.7, '#b06a4a'), B(2.4, 0.3, -1.5, 1.6, 0.4, 0.8, '#8a6a46'), B(2.4, 0.55, -1.5, 1.5, 0.12, 0.7, '#5a6a9a'));
    for (let i = 0; i < 3; i++) w.push({ geo: cached('amph', () => new THREE.LatheGeometry([[0, 0], [0.08, 0.02], [0.2, 0.25], [0.18, 0.55], [0.07, 0.7], [0.08, 0.8]].map(([x, y]) => new THREE.Vector2(x, y)), 8)), color: '#b5683e', m: M(2.8 - i * 0.45, 0.02, 2.2) });
    g.add(new THREE.Mesh(merge(w), two));
    windows(L, W, 1.9, 3, 0.5, 0.7, 0.6);
    const rise = 1.3, half = W / 2 + 0.4, sl = Math.atan2(rise, half), sp = Math.hypot(rise, half);
    const tri = new THREE.ShapeGeometry(new THREE.Shape([new THREE.Vector2(-W / 2, 0), new THREE.Vector2(W / 2, 0), new THREE.Vector2(0, rise)]));
    const roof = new THREE.Mesh(merge([
      { geo: box, color: '#a4573a', m: M(0, H + rise / 2 - 0.05, -half / 2, -sl, 0, 0, L + 0.7, 0.16, sp) },
      { geo: box, color: '#9a5034', m: M(0, H + rise / 2 - 0.05, half / 2, sl, 0, 0, L + 0.7, 0.16, sp) },
      { geo: tri, color: '#c4b48f', m: M(-L / 2, H, 0, 0, Math.PI / 2, 0) }, { geo: tri, color: '#c4b48f', m: M(L / 2, H, 0, 0, -Math.PI / 2, 0) },
      B(0, H + 0.03, 0, L, 0.06, W, '#8a7a5c'),
    ]), two);
    g.add(roof); parts.roof = roof; finish(L / 2, H + rise);
  } else if (kind === 'temple') {
    // Classical temple: three steps, a ring of columns round a walled cella with a statue and an altar
    const L = 14, W = 9, CH = 5, w = [plinth(L + 2, W + 2, '#8a8170')];
    for (let i = 0; i < 3; i++) w.push(B(0, 0.15 + i * 0.3, 0, L + 1.8 - i * 0.6, 0.3, W + 1.8 - i * 0.6, ['#bdb39a', '#c9bfa6', '#d4cab2'][i]));
    const base = 0.9;
    for (const [nx, z] of [[7, -W / 2 + 0.4], [7, W / 2 - 0.4]]) for (let i = 0; i < nx; i++) w.push(C(-L / 2 + 0.5 + i * (L - 1) / (nx - 1), base + CH / 2, z, 0.32, CH, '#e2d9c4'));
    for (const x of [-L / 2 + 0.5, L / 2 - 0.5]) for (let i = 1; i < 4; i++) w.push(C(x, base + CH / 2, -W / 2 + 0.4 + i * (W - 0.8) / 4, 0.32, CH, '#e2d9c4'));
    const cw = [];   // the cella: an inner room with its door to the front
    const cL = 8, cW = 5.2;
    room(cw, cL, cW, CH, '#d8cfb8', 1.8, 3.4);
    for (const p of cw) p.m = new THREE.Matrix4().makeTranslation(0, base, 0).multiply(p.m);
    w.push(...cw, B(0, base + 0.05, 0, cL - 0.3, 0.1, cW - 0.3, '#b8ad94'));
    // statue on a pedestal, an altar with a bowl, two braziers
    w.push(B(0, base + 0.6, -1.6, 1.2, 1.2, 1, '#cfc6b0'), C(0, base + 1.9, -1.6, 0.32, 1.4, '#e8e0cc'), { geo: cached('sph', () => new THREE.SphereGeometry(1, 8, 6)), color: '#e8e0cc', m: M(0, base + 2.85, -1.6, 0, 0, 0, 0.26) }, B(0, base + 1.85, -1.6, 1.0, 0.18, 0.22, '#e8e0cc'));
    w.push(B(0, base + 0.45, 0.6, 1.4, 0.9, 0.7, '#bfb59c'), C(0, base + 0.95, 0.6, 0.3, 0.1, '#8a6a3a'));
    for (const x of [-2.6, 2.6]) w.push(C(x, base + 0.5, 1.2, 0.18, 1, '#5a4a3a'), C(x, base + 1.05, 1.2, 0.3, 0.1, '#7a5a3a'));
    g.add(new THREE.Mesh(merge(w), two));
    const top = base + CH, rise = 1.6, half = W / 2 + 0.3, sl = Math.atan2(rise, half), sp = Math.hypot(rise, half);
    const tri = new THREE.ShapeGeometry(new THREE.Shape([new THREE.Vector2(-W / 2 - 0.3, 0), new THREE.Vector2(W / 2 + 0.3, 0), new THREE.Vector2(0, rise)]));
    const roof = new THREE.Mesh(merge([
      B(0, top + 0.3, 0, L + 0.4, 0.6, W + 0.6, '#d9d0ba'),
      { geo: box, color: '#a8653f', m: M(0, top + 0.6 + rise / 2, -half / 2, -sl, 0, 0, L + 0.6, 0.18, sp) },
      { geo: box, color: '#9e5d39', m: M(0, top + 0.6 + rise / 2, half / 2, sl, 0, 0, L + 0.6, 0.18, sp) },
      { geo: tri, color: '#e2d9c4', m: M(-L / 2 - 0.2, top + 0.6, 0, 0, Math.PI / 2, 0) }, { geo: tri, color: '#e2d9c4', m: M(L / 2 + 0.2, top + 0.6, 0, 0, -Math.PI / 2, 0) },
    ]), two);
    g.add(roof); parts.roof = roof;
    const glow = new THREE.PointLight('#ffb060', 0, 10, 2); glow.position.set(0, base + 1.5, 1); g.add(glow); parts.glow = glow; parts.alwaysGlow = true;
    finish(L / 2, top + rise + 0.6);
  } else if (kind === 'timberhouse') {
    // Medieval: stone ground floor, jettied half-timbered upper floor, steep roof; a hearth, a table and barrels
    const L = 7, W = 5, H1 = 2.7, H2 = 2.6, w = [plinth(L, W), floor(L, W, '#5e5244')];
    room(w, L, W, H1, '#8d8576');
    w.push(B(0, H1 + 0.08, 0, L + 0.6, 0.16, W + 0.6, '#4a3626'));   // upper floor, seen as the ceiling inside
    const up = []; room(up, L + 0.6, W + 0.6, H2, '#e6dcc4', 0.01, 0.01, 0.2);
    for (const p of up) p.m = new THREE.Matrix4().makeTranslation(0, H1 + 0.16, 0).multiply(p.m);
    w.push(...up);
    for (const f of [1, -1]) for (let i = 0; i <= 6; i++) w.push(B(-L / 2 - 0.3 + i * (L + 0.6) / 6, H1 + 0.16 + H2 / 2, f * (W / 2 + 0.42), 0.14, H2, 0.06, '#3e2c1e'));
    for (const f of [1, -1]) w.push(B(0, H1 + 0.3, f * (W / 2 + 0.42), L + 0.6, 0.14, 0.06, '#3e2c1e'), B(0, H1 + H2, f * (W / 2 + 0.42), L + 0.6, 0.14, 0.06, '#3e2c1e'));
    for (let i = 0; i < 3; i++) w.push(B(-L / 2 - 0.42, H1 + 0.16 + H2 / 2, -W / 2 + (i + 0.5) * W / 3, 0.06, H2, 0.12, '#3e2c1e'));
    w.push(B(-2.6, 0.5, -1.6, 1.2, 1, 0.9, '#6a6158'), B(-2.6, 0.12, -1.0, 0.8, 0.1, 0.4, '#2a1d14'));
    w.push(B(0.6, 0.78, -0.4, 2.2, 0.1, 0.9, '#6a4c30'), B(0.6, 0.38, -0.4, 2, 0.7, 0.12, '#5a4028'), B(0.6, 0.45, 0.4, 2, 0.08, 0.35, '#6a4c30'), B(0.6, 0.45, -1.2, 2, 0.08, 0.35, '#6a4c30'));
    for (let i = 0; i < 3; i++) w.push(C(2.8, 0.45, 1.6 - i * 0.7, 0.3, 0.9, '#7a5a3a'));
    g.add(new THREE.Mesh(merge(w), two));
    windows(L, W, 1.7, 3, 0.5, 0.7, 0.5); windows(L + 0.6, W + 0.6, H1 + 1.4, 4, 0.5, 0.8, 0.5, [1, -1], 3);
    const top = H1 + 0.16 + H2, rise = 2.6, half = W / 2 + 0.7, sl = Math.atan2(rise, half), sp = Math.hypot(rise, half);
    const tri = new THREE.ShapeGeometry(new THREE.Shape([new THREE.Vector2(-W / 2 - 0.3, 0), new THREE.Vector2(W / 2 + 0.3, 0), new THREE.Vector2(0, rise)]));
    const roof = new THREE.Mesh(merge([
      { geo: box, color: '#4f4a46', m: M(0, top + rise / 2, -half / 2, -sl, 0, 0, L + 1, 0.16, sp) }, { geo: box, color: '#47423e', m: M(0, top + rise / 2, half / 2, sl, 0, 0, L + 1, 0.16, sp) },
      { geo: tri, color: '#e6dcc4', m: M(-L / 2 - 0.3, top, 0, 0, Math.PI / 2, 0) }, { geo: tri, color: '#e6dcc4', m: M(L / 2 + 0.3, top, 0, 0, -Math.PI / 2, 0) },
      B(2, top + rise * 0.6, -0.8, 0.6, 1.6, 0.6, '#7a6a5a'),
    ]), two);
    g.add(roof); parts.roof = roof; finish(L / 2, H1);
  } else if (kind === 'keep') {
    // a square stone keep with battlements and a banner; the great hall inside has a long table and a high seat
    const S = 10, H = 12, w = [plinth(S, S, '#5f5a52'), floor(S, S, '#6c655a')];
    room(w, S, S, H, '#8a8478', 2, 3, 0.6);
    for (let i = 0; i < 4; i++) for (let k = 0; k < 6; k++) {
      const p = -S / 2 + 0.6 + k * (S - 1.2) / 5, [x, z] = [[p, -S / 2], [p, S / 2], [-S / 2, p], [S / 2, p]][i];
      w.push(B(x, H + 0.45, z, 0.8, 0.9, 0.8, '#827c70'));
    }
    w.push(B(0, 4.2, 0, S - 0.4, 0.3, S - 0.4, '#4a3a2a'));   // the hall's ceiling
    w.push(B(0, 0.8, -1.2, 1.4, 0.1, 4.2, '#5a4028'), B(0, 0.4, -1.2, 1.2, 0.75, 3.8, '#4a3420'));
    for (const x of [-1.2, 1.2]) w.push(B(x, 0.45, -1.2, 0.4, 0.1, 3.8, '#5a4028'));
    w.push(B(0, 0.5, -4.1, 1.3, 1, 0.8, '#6a4c30'), B(0, 1.5, -4.4, 1.3, 1.6, 0.2, '#6a4c30'), B(0, 0.3, -3.8, 3, 0.6, 1.4, '#7a7468'));
    for (const x of [-3.2, 3.2]) w.push(B(x, 2.4, -S / 2 + 0.34, 1.6, 2.6, 0.06, x < 0 ? '#7a2a2a' : '#2a3a6a'));
    w.push(C(S / 2 - 0.8, H + 2.6, -S / 2 + 0.8, 0.07, 4, '#3a3a3a'), B(S / 2 - 0.15, H + 4, -S / 2 + 0.8, 1.3, 0.8, 0.04, '#9c2a24'));
    g.add(new THREE.Mesh(merge(w), two));
    for (const y of [6, 9]) windows(S, S, y, 3, 0.25, 1.2, 0.4);
    windows(S, S, 2.2, 4, 0.25, 1, 0.6, [-1]);
    const roof = new THREE.Mesh(merge([B(0, H - 0.1, 0, S, 0.2, S, '#6a645a')]), two); g.add(roof); parts.roof = roof;
    const glow = new THREE.PointLight('#ff9a48', 0, 12, 2); glow.position.set(0, 2.5, -1); g.add(glow); parts.glow = glow; parts.alwaysGlow = true;
    finish(S / 2, 4.2);
  } else if (kind === 'mill') {
    // a stone tower mill whose sails turn with the wind
    const w = [plinth(4.4, 4.4), { geo: new THREE.CylinderGeometry(1.7, 2.3, 7, 10), color: '#a49a88', m: M(0, 3.5, 0) }, { geo: new THREE.ConeGeometry(2.1, 2.2, 10), color: '#5a4636', m: M(0, 8.1, 0) }, B(0, 1, 2.2, 1, 2, 0.3, '#4a3626')];
    g.add(new THREE.Mesh(merge(w), mat));
    windows(1, 4.4, 4.5, 1, 0.5, 0.7, 1, [1]);
    const sails = new THREE.Group(); sails.position.set(0, 6.6, 2.3);
    const sl = [];
    for (let i = 0; i < 4; i++) { const a = i * Math.PI / 2; sl.push({ geo: box, color: '#4a3626', m: M(Math.cos(a) * 2.6, Math.sin(a) * 2.6, 0, 0, 0, a, 5.2, 0.14, 0.1) }, { geo: box, color: '#d8cdb4', m: M(Math.cos(a) * 3 - Math.sin(a) * 0.45, Math.sin(a) * 3 + Math.cos(a) * 0.45, 0.05, 0, 0, a, 4, 0.8, 0.04) }); }
    sl.push(C(0, 0, 0, 0.2, 0.4, '#3a2a1e'));
    sails.add(new THREE.Mesh(merge(sl), two)); g.add(sails); parts.sails = sails;
    finish(2.3, 9);
  } else if (kind === 'rowhouse') {
    // Industrial: a brick terrace of four homes with chimneys; inside, each home has a range, a table and beds
    const L = 16, W = 6, H = 6.4, w = [plinth(L, W, '#5a4a40'), floor(L, W, '#6a5a48')];
    room(w, L, W, H, '#8e4a35', 1.1, 2.2);
    for (const i of [1, 3]) { const x = -L / 2 + i * L / 4; w.push(B(x, 1.6, -W / 4 - 0.4, 0.15, 3.2, W / 2 - 0.4, '#b8a890'), B(x, 1.6, W / 4 + 0.4, 0.15, 3.2, W / 2 - 1.6, '#b8a890')); }
    w.push(B(0, 3.25, 0, L - 0.3, 0.15, W - 0.3, '#5a4632'));
    for (let i = 0; i < 4; i++) {
      const x = -L / 2 + (i + 0.5) * L / 4;
      if (i !== 1 && i !== 2) w.push(B(x, 1.1, W / 2 + 0.02, 1, 2.2, 0.06, ['#2a3a4a', '#4a2a2a', '#2a4a3a', '#3a3a3a'][i]));
      w.push(B(x - 1.2, 0.45, -W / 2 + 0.5, 0.9, 0.9, 0.6, '#2a2a2c'), B(x - 1.2, 1.5, -W / 2 + 0.3, 0.3, 1.2, 0.3, '#2a2a2c'));
      w.push(B(x + 0.5, 0.75, -0.2, 1.1, 0.08, 0.7, '#6a4c30'), B(x + 0.5, 0.37, -0.2, 0.1, 0.7, 0.1, '#5a4028'));
      w.push(B(x + 1.1, 0.3, 1.4, 0.9, 0.35, 1.8, '#7a6a5a'), B(x + 1.1, 0.52, 1.4, 0.85, 0.1, 1.7, '#cfc6b0'));
      w.push(B(x, H + 1.6, -0.2, 0.7, 1.6, 0.5, '#7a3e2c'));
    }
    w.push(B(0, H / 2, W / 2 + 0.16, L, 0.12, 0.04, '#d8d0c0'), B(0, 3.25, W / 2 + 0.16, L, 0.14, 0.05, '#d8d0c0'));
    g.add(new THREE.Mesh(merge(w), two));
    windows(L, W, 1.6, 8, 0.7, 1.2, 0.5); windows(L, W, 4.8, 8, 0.7, 1.2, 0.5, [1, -1], 2);
    const rise = 1.8, half = W / 2 + 0.3, sl = Math.atan2(rise, half), sp = Math.hypot(rise, half);
    const tri = new THREE.ShapeGeometry(new THREE.Shape([new THREE.Vector2(-W / 2, 0), new THREE.Vector2(W / 2, 0), new THREE.Vector2(0, rise)]));
    const roof = new THREE.Mesh(merge([
      { geo: box, color: '#4a4c52', m: M(0, H + rise / 2, -half / 2, -sl, 0, 0, L + 0.4, 0.14, sp) }, { geo: box, color: '#44464c', m: M(0, H + rise / 2, half / 2, sl, 0, 0, L + 0.4, 0.14, sp) },
      { geo: tri, color: '#8e4a35', m: M(-L / 2, H, 0, 0, Math.PI / 2, 0) }, { geo: tri, color: '#8e4a35', m: M(L / 2, H, 0, 0, -Math.PI / 2, 0) },
    ]), two);
    g.add(roof); parts.roof = roof; finish(L / 2, 3.25);
  } else if (kind === 'factory') {
    // a brick works with a saw-tooth roof, two tall stacks that smoke, and machines on belts inside
    const L = 22, W = 13, H = 7, w = [plinth(L, W, '#4a4038'), floor(L, W, '#4c4844')];
    room(w, L, W, H, '#7e4330', 3, 3.6, 0.4);
    for (let i = 0; i < 3; i++) for (let k = 0; k < 2; k++) {
      const x = -6 + i * 6, z = -3 + k * 5;
      w.push(B(x, 0.8, z, 2.6, 1.6, 1.6, '#4a5560'), C(x - 1, 1.9, z, 0.6, 0.2, '#2a2a2c'), B(x + 0.8, 1.9, z, 0.4, 0.6, 0.4, '#6a7480'));
    }
    w.push(B(0, 0.5, -0.5, 18, 0.3, 0.9, '#2e2e30'));
    for (let i = 0; i < 6; i++) w.push(B(-8 + i * 3.2, 0.8, -0.5, 0.5, 0.35, 0.5, '#9a7a4a'));
    for (let i = 0; i < 5; i++) w.push(B(8.5, 0.4 + i * 0.01, 4.5 - i * 0.9, 0.8, 0.8, 0.8, '#8a6a40'));
    for (const x of [-7, 7]) w.push(C(x, 9, -W / 2 + 1.2, 0.9, 18, '#7a3e2c'), C(x, 18.1, -W / 2 + 1.2, 1.05, 0.4, '#3a2a22'));
    g.add(new THREE.Mesh(merge(w), two));
    windows(L, W, 3.6, 7, 1.4, 2.2, 0.35);
    const rf = [];
    for (let i = 0; i < 4; i++) { const x = -L / 2 + (i + 0.5) * L / 4; rf.push({ geo: box, color: '#4a4c52', m: M(x - 0.6, H + 1, 0, 0, 0, -0.55, 4.6, 0.14, W + 0.3) }, { geo: box, color: '#56606a', m: M(x + 1.75, H + 1, 0, 0, 0, 0, 0.1, 2, W + 0.3) }); }
    rf.push(B(0, H + 0.05, 0, L, 0.1, W, '#3c3a38'));
    const roof = new THREE.Mesh(merge(rf), two); g.add(roof); parts.roof = roof;
    const smoke = [];
    for (const x of [-7, 7]) for (let i = 0; i < 4; i++) { const m = new THREE.Mesh(cached('puff', () => new THREE.IcosahedronGeometry(1, 0)), smokeMat); m.userData = { x, z: -W / 2 + 1.2, k: i / 4 }; g.add(m); smoke.push(m); }
    parts.smoke = smoke; finish(L / 2, H);
  } else if (kind === 'apartment' || kind === 'office' || kind === 'skyscraper') {
    // Modern: a glazed lobby you can walk into, then floors stacked above it
    const T = { ...{ apartment: { L: 14, W: 10, fl: 5, fh: 3, col: '#bdb8ae', band: '#a9a39a', tiers: 1 }, office: { L: 12, W: 12, fl: 9, fh: 3.4, col: '#7d8a94', band: '#5e6a74', tiers: 1 }, skyscraper: { L: 15, W: 15, fl: 20, fh: 3.6, col: '#8a96a0', band: '#6a7680', tiers: 3 } }[kind] };
    // each way of life builds its city its own way
    const STYLE = {
      theocratic: { col: '#c9bc9a', band: '#a8977a' },                  // pale stone, spires
      nomadic: { col: '#b89a6e', band: '#8a6a44', maxFl: 3 },           // low, wide halls under canvas
      collective: { col: '#c4c6bc', band: '#9ea296', tiers: 3 },         // stepped blocks joined by bridges
      ecological: { col: '#9aa58a', band: '#5d7a4e', tiers: 2 },         // planted terraces
      militarist: { col: '#5e6164', band: '#3f4244' },                   // dark, walled, battlements
    }[path];
    if (STYLE) { T.col = STYLE.col; T.band = STYLE.band; if (STYLE.tiers) T.tiers = Math.max(T.tiers, STYLE.tiers); if (STYLE.maxFl) T.fl = Math.min(T.fl, STYLE.maxFl); }
    const { L, W } = T, LH = 4, w = [plinth(L, W, '#5a5856'), floor(L, W, '#cfc8bc')];
    room(w, L, W, LH, '#9a9690', 2.2, 2.8, 0.2);
    w.push(B(0, LH - 0.1, 0, L - 0.3, 0.2, W - 0.3, '#d8d4cc'));
    // lobby: a desk, sofas, lifts, letterboxes or a stair, plants
    w.push(B(0, 0.55, -1.2, 3.2, 1.1, 0.8, kind === 'apartment' ? '#6a5a48' : '#3a3c40'), B(0, 1.12, -1.2, 3.3, 0.06, 0.9, '#d8d0c0'));
    for (const x of [-1.6, 1.6]) w.push(B(x, 1.5, -W / 2 + 0.16, 1.2, 2.6, 0.06, '#8a9098'), B(x, 1.5, -W / 2 + 0.2, 0.03, 2.6, 0.04, '#3a3c40'));
    w.push(B(-L / 2 + 1.5, 0.35, 1.5, 1.8, 0.7, 0.8, '#4a5a6a'), B(L / 2 - 1.5, 0.35, 1.5, 1.8, 0.7, 0.8, '#4a5a6a'));
    for (const [x, z] of [[-L / 2 + 0.7, -W / 2 + 0.7], [L / 2 - 0.7, -W / 2 + 0.7]]) w.push(C(x, 0.3, z, 0.3, 0.6, '#5a4a3a'), { geo: cached('sph', () => new THREE.SphereGeometry(1, 8, 6)), color: '#3e6a3a', m: M(x, 1.0, z, 0, 0, 0, 0.5) });
    if (kind === 'apartment') for (let i = 0; i < 6; i++) w.push(B(L / 2 - 0.2, 0.9 + i * 0.3, -2.5 + (i % 3) * 0.5, 0.06, 0.25, 0.4, '#8a7a5a'));
    // the floors above, in up to three set-back tiers, with window bands and spandrels
    let y = LH, w0 = L, d0 = W;
    const per = Math.ceil(T.fl / T.tiers);
    for (let t = 0; t < T.tiers; t++) {
      const n = t === T.tiers - 1 ? T.fl - per * t : per, h = n * T.fh;
      w.push(B(0, y + h / 2, 0, w0, h, d0, T.col));
      for (let f = 0; f < n; f++) {
        const fy = y + f * T.fh;
        w.push(B(0, fy + 0.15, 0, w0 + 0.12, 0.3, d0 + 0.12, T.band));
        const cols = Math.max(3, Math.round(w0 / 2));
        for (const face of [0, 1, 2, 3]) for (let i = 0; i < cols; i++) {
          const along = -w0 / 2 + (i + 0.5) * w0 / cols, out = (face < 2 ? d0 : w0) / 2 + 0.05;
          const [x, z, ry] = [[along, out, 0], [along, -out, 0], [out, along, Math.PI / 2], [-out, along, Math.PI / 2]][face];
          const on = ((i * 5 + f * 3 + face * 7 + t) % 9) < 4;
          (on ? lit : win).push(B(x, fy + T.fh * 0.58, z, w0 / cols - (kind === 'apartment' ? 0.9 : 0.25), T.fh * 0.6, 0.06, '#ffffff', ry));
        }
        if (kind === 'apartment' && f % 1 === 0) for (let i = 0; i < 3; i++) w.push(B(-w0 / 3 + i * w0 / 3, fy + 0.35, d0 / 2 + 0.6, 2.2, 0.12, 1.1, '#9a958c'), B(-w0 / 3 + i * w0 / 3, fy + 0.8, d0 / 2 + 1.12, 2.2, 0.8, 0.05, '#8a8680'));
      }
      if (path === 'ecological') { const sph = cached('sph', () => new THREE.SphereGeometry(1, 8, 6)); w.push(B(0, y + h + 0.1, 0, w0, 0.2, d0, '#4e6e3a')); for (let i = 0; i < 6; i++) { const a = i * 1.05 + t, rx = Math.cos(a) * w0 * 0.42, rz = Math.sin(a) * d0 * 0.42; w.push(C(rx, y + h + 0.6, rz, 0.12, 1, '#5a4430'), { geo: sph, color: i % 2 ? '#3e6a34' : '#4f7d3a', m: M(rx, y + h + 1.5, rz, 0, 0, 0, 0.9 + (i % 3) * 0.3) }); } for (const [x, z] of [[w0 / 2 + 0.08, 0], [-w0 / 2 - 0.08, 0]]) w.push(B(x, y + h / 2, z, 0.12, h * 0.9, d0 * 0.3, '#4a6e3c')); }
      if (path === 'collective' && t < T.tiers - 1) for (const dx of [-1, 1]) w.push(B(dx * (w0 / 2 + 3), y + h * 0.6, 0, 6, 2.2, 3, T.band), B(dx * (w0 / 2 + 3), y + h * 0.6 + 1.2, 0, 6, 0.2, 3.2, '#8e9288'));
      y += h; w0 *= 0.74; d0 *= 0.74;
    }
    w.push(B(0, y + 0.4, 0, w0 * 0.9, 0.8, d0 * 0.9, '#6a6e72'));
    if (kind === 'apartment') w.push(C(L / 4, y + 1.6, -W / 4, 1, 2, '#7a6a5a'));
    if (kind === 'skyscraper' && path !== 'theocratic' && path !== 'nomadic') w.push(C(0, y + 6, 0, 0.18, 12, '#b8bcc0'), C(0, y + 0.8, 0, 1.4, 1.6, '#6a6e72'));
    if (path === 'theocratic') {   // a tall spire with a pinnacle at each corner
      const sp = kind === 'skyscraper' ? 18 : kind === 'office' ? 11 : 7;
      w.push({ geo: cone, color: '#b8a888', m: M(0, y + 0.8 + sp / 2, 0, 0, Math.PI / 8, 0, w0 * 0.32, sp, w0 * 0.32) }, B(0, y + 1.2, 0, w0 * 0.55, 1.6, d0 * 0.55, '#c9bc9a'));
      for (const [x, z] of [[1, 1], [1, -1], [-1, 1], [-1, -1]]) w.push({ geo: cone, color: '#b8a888', m: M(x * w0 * 0.42, y + 2.2, z * d0 * 0.42, 0, 0, 0, 0.5, 3.2, 0.5) });
    }
    if (path === 'nomadic') {      // canvas canopies over the roof, tied down at the corners
      for (const [x, z] of [[-w0 / 4, 0], [w0 / 4, 0]]) w.push({ geo: cone, color: '#c8a46a', m: M(x, y + 2.2, z, 0, Math.PI / 8, 0, w0 * 0.32, 3.2, d0 * 0.5) });
      w.push(C(0, y + 3.4, 0, 0.1, 3.6, '#5a4430'));
    }
    if (path === 'militarist') {   // battlements round the roof edge
      const n = Math.max(4, Math.round(w0 / 1.6));
      for (let i = 0; i < n; i++) { const a = -w0 / 2 + (i + 0.5) * w0 / n; w.push(B(a, y + 1.3, d0 / 2, 0.8, 1, 0.5, '#4a4d50'), B(a, y + 1.3, -d0 / 2, 0.8, 1, 0.5, '#4a4d50'), B(d0 / 2 === w0 / 2 ? w0 / 2 : w0 / 2, y + 1.3, a * d0 / w0, 0.5, 1, 0.8, '#4a4d50'), B(-w0 / 2, y + 1.3, a * d0 / w0, 0.5, 1, 0.8, '#4a4d50')); }
    }
    g.add(new THREE.Mesh(merge(w), two));
    const glass = []; for (const z of [W / 2 + 0.11]) for (const x of [-L / 2 + 2, L / 2 - 2]) glass.push(B(x, 1.8, z, L / 2 - 2.6, 2.6, 0.05, '#ffffff'));
    win.push(...glass);
    finish(L / 2, LH);
    parts.modern = true;
  }
  // sit the floor a little proud of the ground so a slope never pokes through it; the plinth fills below
  for (const c of g.children) c.position.y += 0.6;
  if (parts.h) parts.h += 0.6;
  // a stone step up to the door
  if (kind !== 'mill' && kind !== 'temple') { const z = new THREE.Box3().setFromObject(g.children[0]).max.z; g.add(new THREE.Mesh(merge([B(0, 0.15, Math.min(z, 8) + 0.4, 2.4, 0.3, 0.8, '#7a756c'), B(0, -0.6, Math.min(z, 8) + 0.4, 2.4, 1.2, 0.8, '#6a655d')]), mat)); }
}

// the moving bits: windmill sails, factory smoke
export function animateLater(parts, dt, time) {
  if (parts.sails) parts.sails.rotation.z -= dt * 0.6;
  if (parts.smoke) for (const m of parts.smoke) {
    const k = (time * 0.12 + m.userData.k) % 1;
    m.position.set(m.userData.x + k * 3, 18.4 + k * 9, m.userData.z + k * 1.5);
    m.scale.setScalar(0.9 + k * 2.4); m.material.opacity = 0.5 * (1 - k);
  }
}
