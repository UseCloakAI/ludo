/* What you see on the ground: creatures, wildlife, the camp (fire, shelters, stores), trees and rocks, and the
   dead. Everything is built from a few low-poly shapes with flat shading, in the species' own colours, so it reads
   as one hand-made world rather than stock models. Parts that move (legs, arms, head, body) are separate meshes;
   the rest is merged into one coloured mesh per body to keep draw calls down.

   Close to the camera (the nearest 60 within ~300 m) creatures get full bodies with animation. Farther out,
   and from orbit, each one is a dot, so you can still find the camp from the sky. */
import * as THREE from '../vendor/three/three.module.min.js';
import { surfaceFrameAt } from './planet.js';
import { PLANET } from './data.js';
import { LATER_KINDS, buildLater, animateLater, lightWindows } from './buildings.js';

const R = PLANET.radius;
const V = () => new THREE.Vector3();
const F = { up: [0, 0, 0], east: [0, 0, 0], north: [0, 0, 0] };
function offset(dir, e, n) {
  surfaceFrameAt(dir, F);
  const x = dir[0] + (F.east[0] * e + F.north[0] * n) / R, y = dir[1] + (F.east[1] * e + F.north[1] * n) / R, z = dir[2] + (F.east[2] * e + F.north[2] * n) / R;
  const l = Math.hypot(x, y, z); return [x / l, y / l, z / l];
}
const hash = (s) => { let h = 2166136261; for (const ch of String(s)) h = Math.imul(h ^ ch.charCodeAt(0), 16777619); return (h >>> 0) / 4294967296; };

/* ---------- geometry helpers ---------- */
const geoCache = new Map();
const cached = (key, make) => { let g = geoCache.get(key); if (!g) { g = make(); geoCache.set(key, g); } return g; };
// merge [{ geo, color, m: Matrix4 }] into one non-indexed geometry with vertex colours
function merge(parts) {
  const pos = [], nor = [], col = [];
  const nm = new THREE.Matrix3(), c = new THREE.Color(), p = V(), n = V();
  for (const { geo, color, m } of parts) {
    const g = geo.index ? geo.toNonIndexed() : geo;
    const P = g.attributes.position, N = g.attributes.normal;
    nm.getNormalMatrix(m); c.set(color);
    for (let i = 0; i < P.count; i++) {
      p.fromBufferAttribute(P, i).applyMatrix4(m); n.fromBufferAttribute(N, i).applyMatrix3(nm).normalize();
      pos.push(p.x, p.y, p.z); nor.push(n.x, n.y, n.z); col.push(c.r, c.g, c.b);
    }
  }
  const out = new THREE.BufferGeometry();
  out.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  out.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  out.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  out.computeBoundingSphere();
  return out;
}
const M = (x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0, sx = 1, sy = sx, sz = sx) =>
  new THREE.Matrix4().compose(new THREE.Vector3(x, y, z), new THREE.Quaternion().setFromEuler(new THREE.Euler(rx, ry, rz)), new THREE.Vector3(sx, sy, sz));
const mat = new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true });
const shade = (hex, k) => { const c = new THREE.Color(hex); c.multiplyScalar(k); return '#' + c.getHexString(); };
const mix = (a, b, t) => { const c = new THREE.Color(a).lerp(new THREE.Color(b), t); return '#' + c.getHexString(); };

// A limb: a box hanging down from its pivot, as its own mesh so it can swing
function limb(len, w, color, key) {
  // tapered, six-sided: thick at the joint, thinner toward the hand or foot
  const g = cached(`limb${len}|${w}|${color}`, () => merge([
    { geo: new THREE.CylinderGeometry(w * 0.58, w * 0.42, len * 0.52, 6), color, m: M(0, -len * 0.26, 0) },
    { geo: new THREE.CylinderGeometry(w * 0.44, w * 0.36, len * 0.5, 6), color: shade(color, 0.94), m: M(0, -len * 0.74, w * 0.04) },
    { geo: new THREE.BoxGeometry(w * 0.95, w * 0.55, w * 1.6), color: shade(color, 0.78), m: M(0, -len + w * 0.22, w * 0.35) },
  ]));
  const pivot = new THREE.Group(); pivot.add(new THREE.Mesh(g, mat)); pivot.userData.key = key; return pivot;
}

// A jointed limb: upper part from the hip or shoulder, a knee or elbow, then the shin or forearm with a foot or hand.
// The lower pivot is in userData.lower so poses can bend it.
function jointLimb(upLen, loLen, w, color, end, key) {
  const up = cached(`ju${upLen}|${w}|${color}`, () => merge([
    { geo: new THREE.CylinderGeometry(w * 0.62, w * 0.46, upLen, 6), color, m: M(0, -upLen / 2, 0) },
    { geo: cached('joint', () => new THREE.IcosahedronGeometry(1, 0)), color: shade(color, 0.96), m: M(0, -upLen, 0, 0, 0, 0, w * 0.48) },
  ]));
  const lo = cached(`jl${loLen}|${w}|${color}|${end}`, () => merge([
    { geo: new THREE.CylinderGeometry(w * 0.46, w * 0.32, loLen, 6), color: shade(color, 0.95), m: M(0, -loLen / 2, 0) },
    end === 'foot'
      ? { geo: cached('foot', () => new THREE.BoxGeometry(1, 1, 1)), color: shade(color, 0.7), m: M(0, -loLen - w * 0.12, w * 0.42, 0.08, 0, 0, w * 0.95, w * 0.42, w * 2.0) }
      : { geo: cached('hand', () => new THREE.IcosahedronGeometry(1, 0)), color: shade(color, 0.86), m: M(0, -loLen - w * 0.36, w * 0.06, 0, 0, 0, w * 0.5, w * 0.8, w * 0.36) },
  ]));
  const pivot = new THREE.Group(), joint = new THREE.Group();
  pivot.add(new THREE.Mesh(up, mat)); joint.position.y = -upLen; joint.add(new THREE.Mesh(lo, mat)); pivot.add(joint);
  pivot.userData.key = key; pivot.userData.lower = joint; return pivot;
}

/* ---------- bodies ---------- */
// look: { plan: biped|quadruped|sixlimb, skin, eyes, pattern, scale, kind: creature|grazer|wolf }
function buildBody(look) {
  const { plan, skin, eyes } = look;
  const dark = shade(skin, 0.72), belly = mix(skin, '#e8dcc4', 0.25);
  const patt = (look.pattern || 'Plain').toLowerCase();
  const root = new THREE.Group(), body = new THREE.Group(), hip = new THREE.Group(), head = new THREE.Group();
  root.add(body); body.add(hip);
  const P = { root, body, hip, head, legs: [], arms: [], tail: null, h: 1.6 };
  const patternParts = (cx, cy, cz, len, r, horiz) => {
    const out = [];
    if (patt === 'spotted') for (let i = 0; i < 5; i++) { const a = i * 2.1, t = (i / 4 - 0.5) * len * 0.8; out.push({ geo: cached('spot', () => new THREE.IcosahedronGeometry(1, 0)), color: dark, m: horiz ? M(cx + Math.cos(a) * r * 0.92, cy + Math.sin(a) * r * 0.92, cz + t, 0, 0, 0, r * 0.22, r * 0.1, r * 0.22) : M(cx + Math.cos(a) * r * 0.92, cy + t, cz + Math.sin(a) * r * 0.92, 0, 0, 0, r * 0.22, r * 0.22, r * 0.1) }); }
    if (patt === 'striped') for (let i = 0; i < 3; i++) { const t = (i / 2 - 0.5) * len * 0.6; out.push({ geo: cached('band', () => new THREE.CylinderGeometry(1, 1, 1, 7, 1, true)), color: dark, m: horiz ? M(cx, cy, cz + t, Math.PI / 2, 0, 0, r * 1.03, len * 0.07, r * 1.03) : M(cx, cy + t, cz, 0, 0, 0, r * 1.03, len * 0.07, r * 1.03) }); }
    if (patt === 'mottled') out.push({ geo: cached('mot', () => new THREE.IcosahedronGeometry(1, 1)), color: mix(skin, dark, 0.6), m: horiz ? M(cx, cy + r * 0.3, cz, 0, 0, 0, r * 0.9, r * 0.8, len * 0.4) : M(cx, cy + len * 0.15, cz + r * 0.2, 0, 0, 0, r * 0.85, len * 0.3, r * 0.85) });
    return out;
  };
  const headGeo = (snout, earType) => cached(`qhead|${skin}|${eyes}|${snout}|${earType}`, () => {
    const parts = [
      { geo: cached('skull', () => new THREE.IcosahedronGeometry(1, 1)), color: skin, m: M(0, 0, 0, 0, 0, 0, 0.15, 0.16, 0.15) },
      { geo: cached('eye', () => new THREE.IcosahedronGeometry(1, 0)), color: eyes, m: M(0.06, 0.03, 0.125, 0, 0, 0, 0.03) },
      { geo: cached('eye', () => new THREE.IcosahedronGeometry(1, 0)), color: eyes, m: M(-0.06, 0.03, 0.125, 0, 0, 0, 0.03) },
      { geo: cached('nose', () => new THREE.BoxGeometry(1, 1, 1)), color: dark, m: M(0, -0.03, 0.12 + snout * 0.5, 0, 0, 0, 0.07, 0.06, 0.06 + snout) },
    ];
    if (earType === 'point') { for (const s of [-1, 1]) parts.push({ geo: cached('ear', () => new THREE.ConeGeometry(1, 1, 4)), color: dark, m: M(s * 0.08, 0.16, -0.02, 0, 0, s * -0.25, 0.04, 0.1, 0.03) }); }
    if (earType === 'horn') { for (const s of [-1, 1]) parts.push({ geo: cached('ear', () => new THREE.ConeGeometry(1, 1, 4)), color: '#d8cdb5', m: M(s * 0.07, 0.17, -0.03, -0.4, 0, s * -0.3, 0.025, 0.16, 0.025) }); }
    if (earType === 'round') { for (const s of [-1, 1]) parts.push({ geo: cached('rear', () => new THREE.IcosahedronGeometry(1, 0)), color: dark, m: M(s * 0.14, 0.06, -0.02, 0, 0, 0, 0.035, 0.05, 0.02) }); }
    return merge(parts);
  });
  if (plan === 'biped') {
    // A stocky, slightly stooped build: barrel chest, short neck, heavy brow, big hands and feet.
    // Proportions sit between an early human and a creature so it never reads as a store mannequin.
    const hair = look.hair || shade(skin, 0.42), bw = look.bw || 1, vk = `${skin}|${patt}|${bw}`;
    const torso = cached(`btorso|${vk}`, () => merge([
      { geo: cached('btorso', () => new THREE.CylinderGeometry(0.2, 0.15, 0.5, 7)), color: skin, m: M(0, 0.3, 0.01, 0, 0, 0, 1, 1, 0.82) },
      { geo: cached('bchest', () => new THREE.IcosahedronGeometry(1, 1)), color: mix(skin, belly, 0.3), m: M(0, 0.4, 0.07, 0, 0, 0, 0.17, 0.16, 0.12) },
      { geo: cached('bbelly', () => new THREE.IcosahedronGeometry(1, 1)), color: mix(skin, belly, 0.18), m: M(0, 0.14, 0.05, 0, 0, 0, 0.14, 0.13, 0.11) },
      { geo: cached('btrap', () => new THREE.CylinderGeometry(0.09, 0.11, 0.44, 6)), color: skin, m: M(0, 0.55, -0.02, 0, 0, Math.PI / 2, 1, 1, 0.8) },
      { geo: cached('bneck', () => new THREE.CylinderGeometry(0.07, 0.09, 0.12, 6)), color: skin, m: M(0, 0.62, 0.03, 0.35, 0, 0) },
      { geo: cached('bhips', () => new THREE.CylinderGeometry(0.16, 0.15, 0.14, 7)), color: dark, m: M(0, 0.03, 0, 0, 0, 0, 1, 1, 0.85) },
      ...patternParts(0, 0.3, 0, 0.5, 0.18, false),
    ].map((q) => ({ ...q, m: new THREE.Matrix4().makeScale(bw, 1, bw).multiply(q.m) }))));
    const chest = new THREE.Group(); hip.add(chest);
    hip.position.y = 0.82; chest.add(new THREE.Mesh(torso, mat));
    // the face: whites around the eyes so they read on any skin, a mouth, cheekbones; hair and beard vary person to person
    const ico0 = cached('eye', () => new THREE.IcosahedronGeometry(1, 0)), ico1 = cached('skull', () => new THREE.IcosahedronGeometry(1, 1)), box1 = cached('box', () => new THREE.BoxGeometry(1, 1, 1));
    const sclera = mix(skin, '#efe6d6', 0.7), lip = shade(skin, 0.68), st = look.hairStyle || 0;
    const headParts = cached(`bhead|${skin}|${eyes}|${hair}|${st}|${look.beard ? 1 : 0}`, () => merge([
      { geo: ico1, color: skin, m: M(0, 0.02, -0.01, 0, 0, 0, 0.14, 0.15, 0.155) },
      { geo: cached('jaw', () => new THREE.BoxGeometry(1, 1, 1)), color: shade(skin, 0.93), m: M(0, -0.085, 0.055, 0.2, 0, 0, 0.17, 0.08, 0.13) },
      { geo: cached('brow', () => new THREE.BoxGeometry(1, 1, 1)), color: shade(skin, 0.8), m: M(0, 0.05, 0.12, -0.15, 0, 0, 0.2, 0.035, 0.05) },
      { geo: cached('nose', () => new THREE.ConeGeometry(1, 1, 4)), color: shade(skin, 0.86), m: M(0, -0.01, 0.155, 1.45, Math.PI / 4, 0, 0.034, 0.065, 0.03) },
      ...[-1, 1].flatMap((sx) => [
        { geo: ico1, color: sclera, m: M(sx * 0.05, 0.02, 0.122, 0, 0, 0, 0.026, 0.017, 0.012) },
        { geo: ico0, color: eyes, m: M(sx * 0.05, 0.02, 0.132, 0, 0, 0, 0.012) },
        { geo: ico1, color: shade(skin, 1.05), m: M(sx * 0.075, -0.035, 0.1, 0, 0, 0, 0.04, 0.03, 0.035) },
        { geo: ico0, color: shade(skin, 0.75), m: M(sx * 0.14, 0, -0.01, 0, 0, 0, 0.025, 0.045, 0.03) },
      ]),
      { geo: box1, color: lip, m: M(0, -0.075, 0.13, 0.25, 0, 0, 0.065, 0.012, 0.02) },
      ...(st === 3 ? [   // cropped close
        { geo: ico1, color: hair, m: M(0, 0.07, -0.03, -0.3, 0, 0, 0.148, 0.12, 0.155) },
      ] : [   // rough clumps swept back, never a smooth cap
        { geo: ico0, color: hair, m: M(0, 0.12, -0.03, -0.4, 0, 0, 0.13, 0.07, 0.14) },
        { geo: ico0, color: hair, m: M(0.06, 0.08, -0.1, -0.9, 0.4, 0, 0.08, 0.06, 0.1) },
        { geo: ico0, color: hair, m: M(-0.07, 0.07, -0.1, -0.9, -0.5, 0, 0.08, 0.06, 0.1) },
        { geo: ico0, color: shade(hair, 1.15), m: M(0, 0.02, -0.15, -1.2, 0, 0, 0.09, 0.05, 0.1) },
      ]),
      ...(st === 1 ? [   // long, down the back
        { geo: ico0, color: hair, m: M(0, -0.1, -0.13, -0.15, 0, 0, 0.12, 0.16, 0.06) },
        { geo: ico0, color: shade(hair, 0.9), m: M(0, -0.22, -0.12, -0.1, 0, 0, 0.09, 0.1, 0.05) },
      ] : []),
      ...(st === 2 ? [   // tied up on top
        { geo: ico0, color: shade(hair, 1.1), m: M(0, 0.19, -0.06, 0, 0, 0, 0.06, 0.06, 0.06) },
      ] : []),
      ...(look.beard ? [
        { geo: ico0, color: hair, m: M(0, -0.11, 0.08, 0.3, 0, 0, 0.11, 0.07, 0.07) },
        { geo: ico0, color: shade(hair, 0.9), m: M(0, -0.06, 0.12, 0, 0, 0, 0.09, 0.03, 0.03) },
      ] : []),
    ]));
    head.add(new THREE.Mesh(headParts, mat)); head.position.set(0, 0.76, 0.07); chest.add(head);
    // band paint: another people mark their faces and chests, so you can tell them from yours at a glance
    if (look.paint) {
      const box = cached('box', () => new THREE.BoxGeometry(1, 1, 1));
      head.add(new THREE.Mesh(cached(`paintH|${look.paint}`, () => merge([{ geo: box, color: look.paint, m: M(0, 0.03, 0.118, 0, 0, 0, 0.23, 0.04, 0.03) }])), mat));
      chest.add(new THREE.Mesh(cached(`paintC|${look.paint}`, () => merge([-1, 1].map((sx) => ({ geo: box, color: look.paint, m: M(sx * 0.07, 0.42, 0.165, 0.2, 0, sx * 0.45, 0.035, 0.24, 0.02) })))), mat));
    }
    // a hide wrap, shown once the people make clothing
    const wrapCol = '#6e5137';
    const wrap = new THREE.Mesh(cached('wrap', () => merge([
      { geo: new THREE.CylinderGeometry(0.175, 0.2, 0.26, 7, 1, true), color: wrapCol, m: M(0, -0.02, 0, 0, 0, 0, 1, 1, 0.9) },
      { geo: new THREE.CylinderGeometry(0.205, 0.215, 0.04, 7), color: shade(wrapCol, 0.7), m: M(0, 0.1, 0, 0, 0, 0, 1, 1, 0.9) },
      { geo: new THREE.BoxGeometry(0.06, 0.62, 0.3), color: shade(wrapCol, 1.12), m: M(0.02, 0.34, 0.0, 0, 0, -0.55) },
    ])), mat);
    wrap.visible = false; chest.add(wrap); P.wrap = wrap;
    P.chest = chest;
    const legCol = shade(skin, 0.9);
    for (const s of [-1, 1]) {
      const leg = jointLimb(0.42, 0.38, 0.13, legCol, 'foot', 'leg'); leg.position.set(s * 0.1, 0.82, 0); body.add(leg); P.legs.push(leg);
      const arm = jointLimb(0.3, 0.29, 0.095, skin, 'hand', 'arm'); arm.position.set(s * 0.24, 0.55, -0.01); arm.rotation.z = s * 0.06; chest.add(arm); P.arms.push(arm);
    }
    P.h = 1.6; P.biped = true;
  } else {
    // four-legged base (creatures, grazers, prowlers); six-limbed adds an upright front with arms
    const wolf = look.kind === 'wolf', graz = look.kind === 'grazer';
    const len = wolf ? 0.95 : graz ? 1.05 : 0.9, r = wolf ? 0.17 : graz ? 0.2 : 0.22, legLen = wolf ? 0.5 : graz ? 0.72 : 0.62;
    const torso = cached(`qtorso|${skin}|${patt}|${look.kind}`, () => merge([
      { geo: cached('qtorso', () => new THREE.CylinderGeometry(1, 0.9, 1, 8)), color: skin, m: M(0, 0, 0, Math.PI / 2, 0, 0, r, len, r) },
      { geo: cached('qbelly', () => new THREE.CylinderGeometry(1, 1, 1, 8)), color: belly, m: M(0, -r * 0.35, 0, Math.PI / 2, 0, 0, r * 0.75, len * 0.7, r * 0.7) },
      ...patternParts(0, 0, 0, len, r, true),
    ]));
    hip.position.y = legLen + r * 0.6; hip.add(new THREE.Mesh(torso, mat));
    for (const [x, z] of [[-1, 1], [1, 1], [-1, -1], [1, -1]]) {
      const leg = limb(legLen + r * 0.5, wolf ? 0.08 : graz ? 0.07 : 0.11, shade(skin, 0.9), 'leg');
      leg.position.set(x * r * 0.6, hip.position.y, z * len * 0.38); body.add(leg); P.legs.push(leg);
    }
    const tail = new THREE.Group();
    tail.add(new THREE.Mesh(cached(`tail${skin}${wolf}`, () => merge([{ geo: new THREE.ConeGeometry(wolf ? 0.07 : 0.04, wolf ? 0.5 : 0.3, 5), color: wolf ? mix(skin, '#cfc8bb', 0.3) : dark, m: M(0, -0.2, 0, 0, 0, 0) }])), mat));
    tail.position.set(0, r * 0.4, -len * 0.5); tail.rotation.x = -2.3; hip.add(tail); P.tail = tail;
    if (plan === 'sixlimb') {
      const front = cached(`front|${skin}`, () => merge([
        { geo: cached('torso', () => new THREE.CylinderGeometry(0.19, 0.16, 0.58, 7)), color: skin, m: M(0, 0.29, 0, 0, 0, 0, 0.85) },
        { geo: cached('neck', () => new THREE.CylinderGeometry(0.06, 0.07, 0.12, 6)), color: skin, m: M(0, 0.54, 0) },
      ]));
      const up = new THREE.Mesh(front, mat); up.position.set(0, r * 0.4, len * 0.42); hip.add(up);
      head.position.set(0, r * 0.4 + 0.7, len * 0.45); head.add(new THREE.Mesh(headGeo(0.02, 'round'), mat)); hip.add(head);
      for (const s of [-1, 1]) { const arm = jointLimb(0.26, 0.25, 0.085, skin, 'hand', 'arm'); arm.position.set(s * 0.2, r * 0.4 + 0.48, len * 0.45); hip.add(arm); P.arms.push(arm); }
      P.h = hip.position.y + 1.0;
    } else {
      const neck = new THREE.Mesh(cached(`neck${skin}${wolf}${graz}`, () => merge([{ geo: new THREE.CylinderGeometry(r * 0.45, r * 0.6, graz ? 0.5 : 0.3, 6), color: skin, m: M(0, 0, 0) }])), mat);
      neck.position.set(0, r * 0.6 + (graz ? 0.18 : 0.08), len * 0.5); neck.rotation.x = graz ? 0.5 : 0.9; hip.add(neck);
      head.position.set(0, r * 0.7 + (graz ? 0.42 : 0.18), len * 0.5 + (graz ? 0.2 : 0.22));
      head.add(new THREE.Mesh(headGeo(wolf ? 0.14 : graz ? 0.1 : 0.04, wolf ? 'point' : graz ? 'horn' : 'round'), mat));
      head.scale.setScalar(wolf ? 1.05 : graz ? 1.1 : 1.2); hip.add(head);
      P.h = head.position.y + hip.position.y + 0.2;
    }
  }
  root.scale.setScalar(look.scale || 1);
  if (look.bh) root.scale.y *= look.bh;
  return P;
}

// One static mesh of a body standing at rest, for the middle distance, drawn as instances.
function bakeBody(look) {
  const P = buildBody({ ...look, scale: 1 });
  if (P.wrap) P.wrap.visible = look.wrap;
  P.arms.forEach((a) => { if (a.userData.lower) a.userData.lower.rotation.x = -0.2; });
  if (P.biped) P.hip.rotation.x = 0.1;
  P.root.updateMatrixWorld(true);
  const pos = [], nor = [], col = [], p = V(), n = V(), nm = new THREE.Matrix3();
  P.root.traverse((o) => {
    if (!o.isMesh || !o.visible || o.geometry.attributes.color === undefined) return;
    let vis = true; for (let q = o; q; q = q.parent) if (!q.visible) vis = false; if (!vis) return;
    const g = o.geometry, Pa = g.attributes.position, Na = g.attributes.normal, Ca = g.attributes.color;
    nm.getNormalMatrix(o.matrixWorld);
    for (let i = 0; i < Pa.count; i++) {
      p.fromBufferAttribute(Pa, i).applyMatrix4(o.matrixWorld); n.fromBufferAttribute(Na, i).applyMatrix3(nm).normalize();
      pos.push(p.x, p.y, p.z); nor.push(n.x, n.y, n.z); col.push(Ca.getX(i), Ca.getY(i), Ca.getZ(i));
    }
  });
  const out = new THREE.BufferGeometry();
  out.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  out.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  out.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  out.computeBoundingSphere();
  return out;
}

/* ---------- static world dressing ---------- */
function treeKit(type) {
  const trunkG = new THREE.CylinderGeometry(0.12, 0.2, 1, 5); trunkG.translate(0, 0.5, 0);
  let crownG, trunkH = 2.2, crownC = ['#3f5a2c', '#4b6a30', '#36502a', '#5a6e33'], trunkC = '#5a4330';
  if (type === 'ice') { crownG = new THREE.ConeGeometry(1.1, 3.2, 6); crownG.translate(0, 1.4, 0); crownC = ['#2f4a3a', '#3b5544', '#dfe6ea']; trunkH = 1.2; }
  else if (type === 'volcanic') { crownG = null; trunkC = '#2a2522'; trunkH = 3; }
  else if (type === 'desert') { crownG = new THREE.IcosahedronGeometry(0.9, 0); crownG.scale(1, 0.55, 1); crownG.translate(0, 0.3, 0); crownC = ['#6f7442', '#7c7a46']; trunkH = 1.1; }
  else { crownG = new THREE.IcosahedronGeometry(1.5, 0); crownG.scale(1, 1.15, 1); crownG.translate(0, 1.3, 0); }
  return { trunkG, crownG, trunkH, crownC, trunkC };
}

export function createWorldLayer(view, terrain, life, species) {
  const group = new THREE.Group();
  view.planet.group.add(group);
  const typeId = terrain.type.id;
  const look = { plan: species.body || 'biped', skin: species.skin || '#c98b5b', eyes: species.eyes || '#2b1d12', pattern: species.pattern, kind: 'creature', scale: species.size === 'large' ? 1.25 : species.size === 'small' ? 0.78 : 1 };
  const place = (obj, dir, lift = 0, faceDir) => {
    const g = terrain.groundAt(dir[0], dir[1], dir[2]) + lift;
    obj.position.set(dir[0] * g, dir[1] * g, dir[2] * g);
    orient(obj.quaternion, dir, faceDir);
  };
  const _x = V(), _y = V(), _z = V(), _m = new THREE.Matrix4();
  function orient(q, dir, face) {
    _y.set(dir[0], dir[1], dir[2]);
    if (face) _z.set(face[0], face[1], face[2]); else { surfaceFrameAt(dir, F); _z.set(F.north[0], F.north[1], F.north[2]); }
    _z.addScaledVector(_y, -_z.dot(_y));
    if (_z.lengthSq() < 1e-10) { surfaceFrameAt(dir, F); _z.set(F.north[0], F.north[1], F.north[2]); }
    _z.normalize(); _x.crossVectors(_y, _z).normalize();
    _m.makeBasis(_x, _y, _z); q.setFromRotationMatrix(_m);
  }
  const towardCamp = (dir) => { const c = life.campDir(); return [c[0] - dir[0], c[1] - dir[1], c[2] - dir[2]]; };

  /* trees and rocks around camp, once */
  const dressing = new THREE.Group(); group.add(dressing);
  {
    const kit = treeKit(typeId), camp = life.campDir(), trunks = [], crowns = [], rocks = [];
    const rr = (s) => hash(s);
    if (typeId !== 'moon') for (let gx = -75; gx <= 75; gx++) for (let gz = -75; gz <= 75; gz++) {
      const jx = (rr(gx * 997 + gz * 13 + 1) - 0.5) * 11, jz = (rr(gz * 991 + gx * 7 + 3) - 0.5) * 11;   // jitter a full cell so no rows show
      const e = gx * 6 + jx, n = gz * 6 + jz;
      if (e * e + n * n > 450 * 450 || e * e + n * n < 22 * 22) continue;
      const d = offset(camp, e, n), h = terrain.height(d[0], d[1], d[2]);
      if (terrain.isWater(d[0], d[1], d[2], h) || h > 0.5) continue;
      const f = terrain.forest(d[0], d[1], d[2], h);
      const chance = typeId === 'desert' ? f * 0.3 + 0.004 : typeId === 'volcanic' ? f * 0.35 : f * 0.85 + 0.008;
      if (rr(gx * 31 + gz * 17 + 5) > chance) continue;
      const s = 0.7 + rr(gx + gz * 3) * 0.7;
      const g = terrain.groundAt(d[0], d[1], d[2]) - 0.1;
      const m = new THREE.Matrix4(); const q = new THREE.Quaternion(); orient(q, d); q.multiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), rr(gx * 5 + gz) * 6.28));
      m.compose(new THREE.Vector3(d[0] * g, d[1] * g, d[2] * g), q, new THREE.Vector3(s, s * kit.trunkH, s)); trunks.push(m);
      if (kit.crownG) { const m2 = new THREE.Matrix4().compose(new THREE.Vector3(d[0] * g, d[1] * g, d[2] * g).addScaledVector(new THREE.Vector3(...d), kit.trunkH * s), q, new THREE.Vector3(s, s, s)); crowns.push([m2, kit.crownC[Math.floor(rr(gx * 13 + gz * 29) * kit.crownC.length)]]); }
      if (trunks.length > 3200) break;
    }
    for (const site of life.state.sites) if (site.k === 'rock' || site.k === 'ore') for (let i = 0; i < 26; i++) {
      const d = offset(site.dir, (rr(site.id * 50 + i) - 0.5) * 34, (rr(site.id * 70 + i * 3) - 0.5) * 34);
      if (terrain.isWater(d[0], d[1], d[2])) continue;
      const s = 0.3 + rr(i * 9 + site.id) * 1.1, g = terrain.groundAt(d[0], d[1], d[2]) + s * 0.2;
      const q = new THREE.Quaternion().setFromEuler(new THREE.Euler(rr(i) * 3, rr(i + 1) * 3, rr(i + 2) * 3));
      rocks.push([new THREE.Matrix4().compose(new THREE.Vector3(d[0] * g, d[1] * g, d[2] * g), q, new THREE.Vector3(s, s * 0.7, s * 0.9)), site.k === 'ore' && i % 3 === 0 ? '#4f7a5f' : ['#77736c', '#8a857b', '#625f5a'][i % 3]]);
    }
    if (trunks.length) {
      const im = new THREE.InstancedMesh(kit.trunkG, new THREE.MeshLambertMaterial({ color: kit.trunkC, flatShading: true }), trunks.length);
      trunks.forEach((m, i) => im.setMatrixAt(i, m)); im.computeBoundingSphere(); dressing.add(im);
    }
    if (crowns.length) {
      const im = new THREE.InstancedMesh(kit.crownG, new THREE.MeshLambertMaterial({ flatShading: true }), crowns.length);
      const c = new THREE.Color(); crowns.forEach(([m, col], i) => { im.setMatrixAt(i, m); im.setColorAt(i, c.set(col)); }); im.computeBoundingSphere(); dressing.add(im);
    }
    if (rocks.length) {
      const im = new THREE.InstancedMesh(new THREE.DodecahedronGeometry(1, 0), new THREE.MeshLambertMaterial({ flatShading: true }), rocks.length);
      const c = new THREE.Color(); rocks.forEach(([m, col], i) => { im.setMatrixAt(i, m); im.setColorAt(i, c.set(col)); }); im.computeBoundingSphere(); dressing.add(im);
    }
  }

  /* the camp: fire, shelters, stores */
  const campG = new THREE.Group(); group.add(campG);
  const fire = new THREE.Group(); campG.add(fire);
  {
    const stones = [];
    for (let i = 0; i < 9; i++) { const a = (i / 9) * 6.28; stones.push({ geo: cached('stone', () => new THREE.DodecahedronGeometry(1, 0)), color: ['#6d6a64', '#7f7a71', '#5d5a55'][i % 3], m: M(Math.cos(a) * 0.75, 0.08, Math.sin(a) * 0.75, a, a * 2, 0, 0.17, 0.12, 0.15) }); }
    fire.add(new THREE.Mesh(merge(stones), mat));
    const logs = []; for (let i = 0; i < 4; i++) logs.push({ geo: cached('log', () => new THREE.CylinderGeometry(0.06, 0.07, 1, 5)), color: i % 2 ? '#4a3626' : '#3b2b1f', m: M(0, 0.22, 0, 0.9, (i / 4) * 6.28, 0, 1, 0.85, 1) });
    fire.add(new THREE.Mesh(merge(logs), mat));
    const flameMat = new THREE.MeshBasicMaterial({ color: 0xffa040, transparent: true, opacity: 0.9, blending: THREE.AdditiveBlending, depthWrite: false });
    const flame = new THREE.Group();
    for (const [s, h, y, col] of [[0.32, 0.9, 0.45, 0xff7a20], [0.2, 0.7, 0.45, 0xffc860], [0.13, 0.5, 0.42, 0xfff0b0]]) { const m = new THREE.Mesh(new THREE.ConeGeometry(s, h, 6), flameMat.clone()); m.material.color.set(col); m.position.y = y; flame.add(m); }
    fire.add(flame); fire.userData.flame = flame;
    const light = new THREE.PointLight(0xff9a48, 0, 26, 1.6); light.position.y = 1.1; fire.add(light); fire.userData.light = light;
    place(fire, life.campDir(), 0);
  }
  const shelterObjs = [];
  let builtPath = null;
  function buildShelter(s) {
    const g = new THREE.Group(), parts = {};
    if (LATER_KINDS.has(s.kind)) buildLater(s.kind, g, parts, { M, merge, mat, cached, path: life.state.path?.id });
    else if (s.kind === 'leanto') {
      g.add(new THREE.Mesh(merge([
        { geo: cached('pole', () => new THREE.CylinderGeometry(0.05, 0.06, 1, 5)), color: '#5a4330', m: M(-1.1, 0.8, 0.6, 0, 0, 0, 1, 1.6, 1) },
        { geo: cached('pole', () => new THREE.CylinderGeometry(0.05, 0.06, 1, 5)), color: '#5a4330', m: M(1.1, 0.8, 0.6, 0, 0, 0, 1, 1.6, 1) },
        { geo: cached('pole', () => new THREE.CylinderGeometry(0.05, 0.06, 1, 5)), color: '#4e3a2a', m: M(0, 1.6, 0.6, 0, 0, Math.PI / 2, 1, 2.5, 1) },
      ]), mat));
      const roof = new THREE.Mesh(merge([
        { geo: cached('thatch', () => new THREE.BoxGeometry(1, 1, 1)), color: '#6f6a3c', m: M(0, 0.82, -0.25, -0.95, 0, 0, 2.5, 0.08, 2.1) },
        { geo: cached('thatch', () => new THREE.BoxGeometry(1, 1, 1)), color: '#5f5b34', m: M(0, 0.9, -0.2, -0.95, 0, 0, 2.3, 0.1, 0.3) },
      ]), mat);
      g.add(roof); parts.roof = roof; parts.r = 1.4; parts.h = 1.7;
    } else if (s.kind === 'pithouse') {
      const wall = new THREE.Mesh(merge([{ geo: new THREE.CylinderGeometry(2.6, 2.75, 1.2, 12, 1, true, 0.45, Math.PI * 2 - 0.9), color: '#7a6248', m: M(0, 0.6, 0) }]), new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true, side: THREE.DoubleSide }));
      const floor = new THREE.Mesh(merge([{ geo: new THREE.CircleGeometry(2.6, 12), color: '#4a3a2b', m: M(0, 0.2, 0, -Math.PI / 2) }, { geo: cached('stone', () => new THREE.DodecahedronGeometry(1, 0)), color: '#5d5a55', m: M(0, 0.25, -0.6, 0, 0, 0, 0.35, 0.1, 0.35) }, { geo: new THREE.BoxGeometry(1.2, 0.12, 0.6), color: '#6a5a44', m: M(-1.4, 0.26, -0.6, 0, 0.6, 0) }, { geo: new THREE.BoxGeometry(1.2, 0.12, 0.6), color: '#6a5a44', m: M(1.3, 0.26, -0.7, 0, -0.6, 0) }, { geo: new THREE.BoxGeometry(0.5, 0.35, 0.4), color: '#7a5d3e', m: M(-0.9, 0.38, 1.5, 0, 0.3, 0) }, { geo: new THREE.CylinderGeometry(0.16, 0.12, 0.3, 7), color: '#8a5a3a', m: M(1.6, 0.35, 0.9) }]), mat);
      const roof = new THREE.Mesh(merge([{ geo: new THREE.ConeGeometry(3.2, 2, 12, 1, true), color: '#706640', m: M(0, 2.2, 0) }, { geo: new THREE.CylinderGeometry(0.06, 0.06, 1.2, 4), color: '#4e3a2a', m: M(0, 3.3, 0) }]), new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true, side: THREE.DoubleSide }));
      g.add(wall, floor, roof); parts.roof = roof; parts.r = 2.7; parts.h = 3.2;
    } else if (s.kind === 'longhouse') {
      // timber-and-daub hall, long side to the camp, door in the middle; a long hearth and sleeping benches inside
      const L = 9, W = 4.4, H = 1.7, two = new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true, side: THREE.DoubleSide });
      const box = cached('box', () => new THREE.BoxGeometry(1, 1, 1)), post = cached('pole', () => new THREE.CylinderGeometry(0.05, 0.06, 1, 5));
      const walls = [
        { geo: box, color: '#86694c', m: M(0, H / 2, -W / 2, 0, 0, 0, L, H, 0.22) },
        { geo: box, color: '#7d6147', m: M(-L / 2, H / 2, 0, 0, 0, 0, 0.22, H, W) },
        { geo: box, color: '#7d6147', m: M(L / 2, H / 2, 0, 0, 0, 0, 0.22, H, W) },
        { geo: box, color: '#86694c', m: M(-(L / 4 + 0.35), H / 2, W / 2, 0, 0, 0, L / 2 - 0.7, H, 0.22) },
        { geo: box, color: '#86694c', m: M(L / 4 + 0.35, H / 2, W / 2, 0, 0, 0, L / 2 - 0.7, H, 0.22) },
        { geo: box, color: '#5a4330', m: M(0, H - 0.12, W / 2, 0, 0, 0, 1.6, 0.24, 0.3) },
      ];
      for (let i = 0; i < 6; i++) { const x = -L / 2 + 0.2 + i * (L - 0.4) / 5; walls.push({ geo: post, color: '#4e3a2a', m: M(x, H / 2, -W / 2 - 0.13, 0, 0, 0, 1.6, H, 1.6) }, { geo: post, color: '#4e3a2a', m: M(x, H / 2, W / 2 + 0.13, 0, 0, 0, 1.6, H, 1.6) }); }
      g.add(new THREE.Mesh(merge(walls), two));
      const floorP = [{ geo: new THREE.PlaneGeometry(L - 0.3, W - 0.3), color: '#4a3a2b', m: M(0, 0.04, 0, -Math.PI / 2) }];
      for (let i = 0; i < 10; i++) floorP.push({ geo: cached('stone', () => new THREE.DodecahedronGeometry(1, 0)), color: i % 2 ? '#5d5a55' : '#6a665f', m: M(-1.8 + (i % 5) * 0.9, 0.08, i < 5 ? -0.32 : 0.32, i, i * 2, 0, 0.18, 0.1, 0.16) });
      floorP.push({ geo: box, color: '#2e2620', m: M(0, 0.06, 0, 0, 0, 0, 3.4, 0.04, 0.5) });
      for (const sx of [-1, 1]) floorP.push({ geo: box, color: '#6a5a44', m: M(sx * 2.6, 0.3, -W / 2 + 0.55, 0, 0, 0, 2.8, 0.14, 0.8) }, { geo: box, color: '#8a7a62', m: M(sx * 2.6, 0.4, -W / 2 + 0.55, 0, 0, 0, 2.5, 0.06, 0.7) });
      floorP.push({ geo: box, color: '#7a5d3e', m: M(-3.6, 0.3, 1.2, 0, 0.3, 0, 0.6, 0.6, 0.5) }, { geo: new THREE.CylinderGeometry(0.18, 0.13, 0.36, 7), color: '#8a5a3a', m: M(3.7, 0.2, 1.4) }, { geo: new THREE.CylinderGeometry(0.15, 0.11, 0.3, 7), color: '#94603d', m: M(3.3, 0.17, 1.6) });
      g.add(new THREE.Mesh(merge(floorP), mat));
      // gable roof: two thatch planes and the end triangles, open to the eye from under it
      const rise = 1.6, half = W / 2 + 0.45, slope = Math.atan2(rise, half), span = Math.hypot(rise, half);
      const tri = new THREE.ShapeGeometry(new THREE.Shape([new THREE.Vector2(-W / 2 - 0.1, 0), new THREE.Vector2(W / 2 + 0.1, 0), new THREE.Vector2(0, rise)]));
      const roof = new THREE.Mesh(merge([
        { geo: box, color: '#706640', m: M(0, H + rise / 2 - 0.05, -half / 2, -slope, 0, 0, L + 0.8, 0.14, span) },
        { geo: box, color: '#6a6039', m: M(0, H + rise / 2 - 0.05, half / 2, slope, 0, 0, L + 0.8, 0.14, span) },
        { geo: tri, color: '#7d6147', m: M(-L / 2, H, 0, 0, Math.PI / 2, 0) },
        { geo: tri, color: '#7d6147', m: M(L / 2, H, 0, 0, -Math.PI / 2, 0) },
        { geo: box, color: '#4e3a2a', m: M(0, H + rise, 0, 0, 0, 0, L + 0.9, 0.12, 0.12) },
      ]), two);
      g.add(roof); parts.roof = roof; parts.r = L / 2; parts.h = H + rise;
    } else if (s.kind === 'granary') {
      // a wicker store up on stilts, out of reach of damp and mice
      const post = cached('pole', () => new THREE.CylinderGeometry(0.05, 0.06, 1, 5)), list = [];
      for (let i = 0; i < 6; i++) { const a = i / 6 * Math.PI * 2; list.push({ geo: post, color: '#4e3a2a', m: M(Math.cos(a) * 1.1, 0.55, Math.sin(a) * 1.1, 0, 0, 0, 1.8, 1.1, 1.8) }, { geo: cached('stone', () => new THREE.DodecahedronGeometry(1, 0)), color: '#6a665f', m: M(Math.cos(a) * 1.1, 1.12, Math.sin(a) * 1.1, 0, 0, 0, 0.16, 0.06, 0.16) }); }
      list.push({ geo: new THREE.CylinderGeometry(1.3, 1.2, 0.12, 10), color: '#5a4330', m: M(0, 1.18, 0) });
      list.push({ geo: new THREE.CylinderGeometry(1.25, 1.15, 1.4, 10), color: '#9a8656', m: M(0, 1.95, 0) });
      for (let i = 0; i < 4; i++) list.push({ geo: new THREE.TorusGeometry(1.2 + i * 0.012, 0.03, 3, 12), color: '#7a6a42', m: M(0, 1.4 + i * 0.36, 0, Math.PI / 2) });
      list.push({ geo: new THREE.ConeGeometry(1.7, 1.3, 10), color: '#706640', m: M(0, 3.2, 0) });
      list.push({ geo: post, color: '#5a4330', m: M(-0.25, 0.7, 1.55, -0.35, 0, 0, 1, 1.6, 1) }, { geo: post, color: '#5a4330', m: M(0.25, 0.7, 1.55, -0.35, 0, 0, 1, 1.6, 1) });
      for (let i = 0; i < 4; i++) list.push({ geo: post, color: '#5a4330', m: M(0, 0.2 + i * 0.32, 1.78 - i * 0.11, 0, 0, Math.PI / 2, 0.8, 0.5, 0.8) });
      g.add(new THREE.Mesh(merge(list), mat));
      parts.r = 1.6; parts.h = 3.8;
    } else if (s.kind === 'forge') {
      // open-sided smithy: a clay furnace, a stone anvil, bellows and a quench trough under a lean roof
      const post = cached('pole', () => new THREE.CylinderGeometry(0.05, 0.06, 1, 5)), box = cached('box', () => new THREE.BoxGeometry(1, 1, 1)), list = [];
      for (const [x, z, h] of [[-2, -1.6, 2.7], [2, -1.6, 2.7], [-2, 1.6, 2.1], [2, 1.6, 2.1]]) list.push({ geo: post, color: '#4e3a2a', m: M(x, h / 2, z, 0, 0, 0, 2.2, h, 2.2) });
      list.push({ geo: new THREE.CylinderGeometry(0.45, 0.7, 1.3, 9), color: '#8f5d3e', m: M(-0.9, 0.65, -0.8) }, { geo: new THREE.CylinderGeometry(0.2, 0.32, 0.5, 7), color: '#7e5236', m: M(-0.9, 1.5, -0.8) });
      list.push({ geo: box, color: '#1c1410', m: M(-0.9, 0.35, -0.2, 0, 0, 0, 0.36, 0.3, 0.12) }, { geo: box, color: '#c4561e', m: M(-0.9, 0.3, -0.16, 0, 0, 0, 0.26, 0.16, 0.06) });
      list.push({ geo: cached('stone', () => new THREE.DodecahedronGeometry(1, 0)), color: '#5d5a55', m: M(0.7, 0.32, 0.1, 0, 0.4, 0, 0.42, 0.34, 0.3) }, { geo: box, color: '#4a4c50', m: M(0.7, 0.68, 0.1, 0, 0.4, 0, 0.5, 0.08, 0.2) });
      list.push({ geo: new THREE.SphereGeometry(0.3, 7, 5), color: '#6b4a34', m: M(-1.7, 0.35, -0.6, 0, 0, 0, 1, 0.55, 0.8) }, { geo: post, color: '#5a4330', m: M(-1.35, 0.32, -0.7, 0, 0, Math.PI / 2.4, 0.8, 0.5, 0.8) });
      list.push({ geo: box, color: '#5a4330', m: M(1.4, 0.22, -1.0, 0, 0, 0, 0.9, 0.44, 0.5) }, { geo: box, color: '#3a4a55', m: M(1.4, 0.43, -1.0, 0, 0, 0, 0.78, 0.02, 0.38) });
      list.push({ geo: new THREE.CircleGeometry(1.9, 10), color: '#3b3129', m: M(0, 0.03, 0, -Math.PI / 2) });
      g.add(new THREE.Mesh(merge(list), mat));
      const roof = new THREE.Mesh(merge([{ geo: box, color: '#6f6a3c', m: M(0, 2.45, 0, -0.18, 0, 0, 4.6, 0.12, 3.9) }]), new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true, side: THREE.DoubleSide }));
      g.add(roof); parts.roof = roof; parts.r = 2.1; parts.h = 2.6;
      const glow = new THREE.PointLight('#ff8a3a', 0, 9, 2); glow.position.set(-0.9, 0.6, 0.1); g.add(glow); parts.glow = glow;
    } else if (s.kind === 'field') {
      // a tilled plot with rows of crop; the crop's height and colour follow the season and the care it gets
      const PW = 10, PD = 7, rows = 7, per = 14;
      g.add(new THREE.Mesh(merge([{ geo: cached('box', () => new THREE.BoxGeometry(1, 1, 1)), color: '#5a4630', m: M(0, -0.05, 0, 0, 0, 0, PW, 0.2, PD) },
        ...Array.from({ length: rows }, (_, r) => ({ geo: cached('box', () => new THREE.BoxGeometry(1, 1, 1)), color: '#4c3a28', m: M(0, 0.06, -PD / 2 + 0.6 + r * (PD - 1.2) / (rows - 1), 0, 0, 0, PW - 0.6, 0.1, 0.35) })),
        ...[[-1, -1], [1, -1], [-1, 1], [1, 1]].map(([a, b]) => ({ geo: cached('pole', () => new THREE.CylinderGeometry(0.05, 0.06, 1, 5)), color: '#5a4330', m: M(a * PW / 2, 0.45, b * PD / 2, 0, 0, 0, 1.4, 0.9, 1.4) }))]), mat));
      const blades = [];
      for (let r = 0; r < rows; r++) for (let i = 0; i < per; i++) { const h = hash(s.ang * 1000 + r * 31 + i); blades.push({ geo: cached('crop', () => new THREE.ConeGeometry(0.16, 1, 4)), color: '#ffffff', m: M(-PW / 2 + 0.6 + i * (PW - 1.2) / (per - 1) + (h - 0.5) * 0.2, 0.5, -PD / 2 + 0.6 + r * (PD - 1.2) / (rows - 1), 0, h * 3, 0, 1, 1, 1) }); }
      const crop = new THREE.Mesh(merge(blades), new THREE.MeshLambertMaterial({ color: '#7a8a3c', flatShading: true }));
      crop.position.y = 0.1; g.add(crop); parts.crop = crop; parts.r = 5; parts.h = 1;
    } else {
      g.add(new THREE.Mesh(merge([
        { geo: new THREE.SphereGeometry(1.1, 9, 6, 0, Math.PI * 2, 0, Math.PI / 2), color: '#9a6b4a', m: M(0, 0, 0) },
        { geo: new THREE.CylinderGeometry(0.2, 0.28, 0.8, 6), color: '#8a5e40', m: M(0, 1.2, -0.2) },
        { geo: new THREE.BoxGeometry(0.5, 0.45, 0.2), color: '#2a1d14', m: M(0, 0.3, 1.02) },
      ]), mat));
      parts.r = 1.2; parts.h = 1.6;
    }
    g.userData = { kind: 'shelter', parts };
    // a forge's glow is lent from a small shared pool (see glowPool) so a big town doesn't pay for a light per building
    if (parts.glow) { const l = parts.glow; parts.glowAt = l.position.clone(); parts.glowCol = l.color.clone(); parts.glowDist = l.distance; g.remove(l); parts.glow = null; parts.glowing = true; }
    const d = offset(life.campDir(), Math.cos(s.ang) * s.rad, Math.sin(s.ang) * s.rad);
    place(g, d, 0, towardCamp(d));
    g.userData.dir = d;
    campG.add(g);
    return g;
  }
  // stores near the fire: a log stack, a stone pile, a food heap and pots
  const stores = new THREE.Group(); campG.add(stores);
  const storeDir = offset(life.campDir(), 4.5, -3);
  place(stores, storeDir, 0, towardCamp(storeDir));
  const heap = (geo, color, max) => { const im = new THREE.InstancedMesh(geo, new THREE.MeshLambertMaterial({ color, flatShading: true }), max); im.count = 0; stores.add(im); return im; };
  const logsIM = heap(new THREE.CylinderGeometry(0.08, 0.09, 1.3, 5), '#5a4330', 24);
  const stoneIM = heap(new THREE.DodecahedronGeometry(0.18, 0), '#7a766f', 24);
  const foodIM = heap(new THREE.IcosahedronGeometry(0.14, 0), '#7a8a3c', 30);
  const potIM = heap(new THREE.LatheGeometry([[0, 0], [0.12, 0.02], [0.16, 0.12], [0.12, 0.26], [0.09, 0.3]].map(([x, y]) => new THREE.Vector2(x, y)), 7), '#a0623e', 12);
  const _mm = new THREE.Matrix4(), _q = new THREE.Quaternion(), _p = V(), _s = V(1, 1, 1);
  function refreshStores(st, items) {
    const nLogs = Math.min(24, Math.ceil((st.wood + st.branch) / 6));
    for (let i = 0; i < nLogs; i++) { const row = Math.floor(i / 4), k = i % 4; _p.set(-0.3 + k * 0.2, 0.09 + row * 0.16, 0); _q.setFromEuler(new THREE.Euler(0, 0, Math.PI / 2)); logsIM.setMatrixAt(i, _mm.compose(_p, _q, _s)); }
    logsIM.count = nLogs; logsIM.instanceMatrix.needsUpdate = true;
    const nStone = Math.min(24, Math.ceil((st.flint + st.granite + st.copperOre) / 4));
    for (let i = 0; i < nStone; i++) { const a = i * 2.4, r = 0.15 + (i % 6) * 0.06; _p.set(1.4 + Math.cos(a) * r, 0.12 + Math.floor(i / 8) * 0.12, Math.sin(a) * r); _q.setFromEuler(new THREE.Euler(a, a * 1.7, 0)); stoneIM.setMatrixAt(i, _mm.compose(_p, _q, _s)); }
    stoneIM.count = nStone; stoneIM.instanceMatrix.needsUpdate = true;
    const nFood = Math.min(30, Math.ceil((st.plant + st.meat + st.cooked) / 10));
    for (let i = 0; i < nFood; i++) { const a = i * 2.4, r = 0.1 + (i % 7) * 0.05; _p.set(-1.4 + Math.cos(a) * r, 0.1 + Math.floor(i / 10) * 0.1, Math.sin(a) * r); _q.identity(); foodIM.setMatrixAt(i, _mm.compose(_p, _q, _s)); }
    foodIM.count = nFood; foodIM.instanceMatrix.needsUpdate = true;
    const nPot = Math.min(12, items.pot || 0);
    for (let i = 0; i < nPot; i++) { _p.set(-0.6 + (i % 6) * 0.3, 0, 1.0 + Math.floor(i / 6) * 0.35); _q.identity(); potIM.setMatrixAt(i, _mm.compose(_p, _q, _s)); }
    potIM.count = nPot; potIM.instanceMatrix.needsUpdate = true;
  }

  /* creatures and animals */
  const bodies = new Map();   // id -> { P, gait, q, seen }
  const animalLooks = {
    grazer: { plan: 'quadruped', skin: '#8b6a45', eyes: '#1b1410', pattern: 'Plain', kind: 'grazer', scale: 1.05 },
    wolf: { plan: 'quadruped', skin: '#4a4743', eyes: '#c9a227', pattern: 'Plain', kind: 'wolf', scale: 1 },
    stranger: { ...look, skin: '#8d5f3e', wrap: true, paint: '#9c3a24' },
  };
  // people of another band: the same kind of body, their own skin tone, always in hides
  const tribeLooks = new Map();
  const tribeLook = (o) => {
    let lk = tribeLooks.get(o.tribe);
    if (!lk) { const t = life.tribeOf(o.tribe); lk = { ...look, skin: t ? t.skin : '#8d5f3e', wrap: true, paint: (t && t.paint) || ['#9c3a24', '#d9d2c0', '#c8962e'][o.tribe % 3] }; tribeLooks.set(o.tribe, lk); }
    return lk;
  };
  // No two people alike: a few steps of skin tone, hair colour and style, beard, build and height, all from their id.
  // Kept to a handful of steps so the cached body parts stay few. Elders go grey.
  const TINT = [0.86, 0.94, 1, 1.07], HAIRK = [0.3, 0.42, 0.55, 0.72];
  const indivLooks = new Map();
  const tintOf = (id) => TINT[Math.floor(hash(id + 't') * 4)];
  const indiv = (base, o, elder) => {
    const h = (k) => hash(o.id + k);
    const ti = Math.floor(h('t') * 4), hi = Math.floor(h('h') * 4), st = Math.floor(h('s') * 4), bd = base.plan === 'biped' && h('b') < 0.4 ? 1 : 0;
    const bwI = Math.floor(h('w') * 3), bhI = Math.floor(h('y') * 3);
    const key = `${base.skin}|${base.paint || ''}|${ti}|${hi}|${st}|${bd}|${bwI}|${bhI}|${elder ? 1 : 0}`;
    let lk = indivLooks.get(key);
    if (!lk) {
      const skin = shade(base.skin, TINT[ti]);
      const hair = elder ? mix(shade(base.skin, HAIRK[hi]), '#b9b4aa', 0.65) : shade(mix(base.skin, '#2a1d14', 0.45), HAIRK[hi] * 1.6);
      lk = { ...base, skin, hair, hairStyle: st, beard: bd, bw: [0.92, 1, 1.09][bwI], bh: [0.95, 1, 1.05][bhI] };
      indivLooks.set(key, lk);
    }
    return lk;
  };
  const lookOf = (kind, o, elder) => {
    if (kind === 'c') return indiv(look, o, elder);
    if (kind !== 'stranger') return animalLooks[kind];
    return indiv(tribeLook(o), o, false);
  };
  const CARRY = { plant: '#7a8a3c', wood: '#5a4330', branch: '#6b5238', fiber: '#a39a5c', tinder: '#c2b26a', flint: '#4b4e55', granite: '#8a857b', clay: '#9a6b4a', copperOre: '#4f7a5f', meat: '#8e3b32' };
  function makeBody(id, lk, isChild) {
    const P = buildBody({ ...lk, scale: lk.scale * (isChild ? 0.62 : 1) });
    P.root.userData.pick = id;
    const carry = new THREE.Mesh(cached('carry', () => new THREE.IcosahedronGeometry(0.12, 0)), new THREE.MeshLambertMaterial({ color: '#7a8a3c', flatShading: true }));
    carry.visible = false; carry.position.set(0, 0.25, 0.28); P.hip.add(carry); P.carry = carry;
    group.add(P.root);
    return { P, gait: hash(id) * 10, q: new THREE.Quaternion(), child: isChild, seen: 0, init: false };
  }
  function dropBody(id) { const b = bodies.get(id); if (!b) return; group.remove(b.P.root); b.P.carry.material.dispose(); bodies.delete(id); }

  // dots from afar: one Points cloud for everyone
  const MAXDOTS = 400;
  const dotGeo = new THREE.BufferGeometry();
  dotGeo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(MAXDOTS * 3), 3));
  dotGeo.setAttribute('color', new THREE.BufferAttribute(new Float32Array(MAXDOTS * 3), 3));
  const dots = new THREE.Points(dotGeo, new THREE.PointsMaterial({ size: 5, sizeAttenuation: false, vertexColors: true, depthWrite: false }));
  dots.frustumCulled = false; group.add(dots);
  // middle distance: everyone between the full bodies and the dots, as instanced statues (one draw per kind)
  const MAXMID = 300;
  const midKinds = { c: look, cw: { ...look, wrap: true }, grazer: animalLooks.grazer, wolf: animalLooks.wolf, stranger: animalLooks.stranger };
  const midIM = {};
  for (const [k, lk] of Object.entries(midKinds)) {
    const im = new THREE.InstancedMesh(bakeBody(lk), mat, MAXMID); im.count = 0; im.frustumCulled = false;
    im.instanceMatrix.setUsage(THREE.DynamicDrawUsage); group.add(im); midIM[k] = im;
  }
  const _tc = new THREE.Color();
  for (const k of ['c', 'cw', 'stranger']) { const im = midIM[k]; for (let i = 0; i < MAXMID; i++) im.setColorAt(i, _tc.setScalar(1)); }
  const _ms = V(), _mq = new THREE.Quaternion(), _mq2 = new THREE.Quaternion(), _mp = V(), _mm4 = new THREE.Matrix4(), _zAxis = V().set(0, 0, 1);
  const skinCol = new THREE.Color(look.skin).lerp(new THREE.Color('#ffffff'), 0.2), wildCol = { grazer: new THREE.Color('#b08a5a'), wolf: new THREE.Color('#8c8780'), stranger: new THREE.Color('#d2a36c') };

  // selection ring and the dead
  const ring = new THREE.Mesh(new THREE.RingGeometry(0.75, 0.9, 28), new THREE.MeshBasicMaterial({ color: 0xe9c548, transparent: true, opacity: 0.85, depthWrite: false, side: THREE.DoubleSide }));
  ring.geometry.rotateX(-Math.PI / 2); ring.visible = false; group.add(ring);
  const graveIM = new THREE.InstancedMesh(new THREE.IcosahedronGeometry(1, 0), new THREE.MeshLambertMaterial({ color: '#6d5f4e', flatShading: true }), 60); graveIM.count = 0; group.add(graveIM);
  // wildfire: flames along the burning front, smoke rising, and dark scorched ground that stays a while
  const FLAMES = 180, PUFFS = 60, SCORCH = 360;
  const wfFlame = new THREE.InstancedMesh(new THREE.ConeGeometry(1, 2.2, 5).translate(0, 1.1, 0), new THREE.MeshBasicMaterial({ color: 0xff7a24, transparent: true, opacity: 0.85, blending: THREE.AdditiveBlending, depthWrite: false }), FLAMES);
  const wfSmoke = new THREE.InstancedMesh(new THREE.IcosahedronGeometry(1, 1), new THREE.MeshLambertMaterial({ color: 0x4a4440, transparent: true, opacity: 0.32, depthWrite: false }), PUFFS);
  const wfScorch = new THREE.InstancedMesh(new THREE.CircleGeometry(1, 10).rotateX(-Math.PI / 2), new THREE.MeshLambertMaterial({ color: 0x2a221c, transparent: true, opacity: 0.72, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2 }), SCORCH);
  for (const m of [wfFlame, wfSmoke, wfScorch]) { m.count = 0; m.frustumCulled = false; group.add(m); }
  let wfT = 0;
  const rnd = (i, k) => { const x = Math.sin(i * 127.1 + k * 311.7) * 43758.5453; return x - Math.floor(x); };
  const _ws = V();
  function wildfire(S, time, dt) {
    const fires = S.fires || [], burns = S.burns || [];
    // flames flicker every frame; the layout of patches only needs a refresh now and then
    let nf = 0, ns = 0, nc = 0;
    const per = fires.length ? Math.floor(FLAMES / fires.length) : 0, perS = fires.length ? Math.floor(PUFFS / fires.length) : 0;
    fires.forEach((f, fi) => {
      for (let i = 0; i < per; i++) {
        const a = rnd(i, fi + 1) * 6.283, rr = f.r * (0.55 + 0.45 * rnd(i, fi + 7)), d = offset(f.dir, Math.cos(a) * rr, Math.sin(a) * rr), g = terrain.groundAt(d[0], d[1], d[2]);
        if (terrain.isWater(d[0], d[1], d[2])) continue;
        const h = (4 + rnd(i, fi + 3) * 7) * (0.75 + 0.25 * Math.sin(time * (7 + rnd(i, 5) * 6) + i));
        _p.set(d[0] * g, d[1] * g, d[2] * g); orient(_q, d); wfFlame.setMatrixAt(nf++, _mm.compose(_p, _q, _ws.set(1.6 + rnd(i, 9) * 1.4, h, 1.6 + rnd(i, 9) * 1.4)));
      }
      for (let i = 0; i < perS; i++) {
        const a = rnd(i, fi + 21) * 6.283, rr = f.r * rnd(i, fi + 23), d = offset(f.dir, Math.cos(a) * rr, Math.sin(a) * rr), g = terrain.groundAt(d[0], d[1], d[2]);
        const rise = ((time * 6 + rnd(i, 31) * 120) % 120), sz = 6 + rise * 0.22;
        _p.set(d[0] * (g + 8 + rise), d[1] * (g + 8 + rise), d[2] * (g + 8 + rise)); wfSmoke.setMatrixAt(ns++, _mm.compose(_p, _q.identity(), _ws.set(sz, sz, sz)));
      }
    });
    wfFlame.count = nf; wfSmoke.count = ns; wfFlame.instanceMatrix.needsUpdate = true; wfSmoke.instanceMatrix.needsUpdate = true;
    wfT -= dt; if (wfT > 0) return; wfT = 1;
    const scars = fires.map((f) => ({ dir: f.dir, r: f.r * 0.8, k: f.d })).concat(burns.map((b) => ({ dir: b.dir, r: b.r, k: b.d })));
    const perC = scars.length ? Math.floor(SCORCH / scars.length) : 0;
    scars.forEach((b, bi) => {
      const n = Math.min(perC, Math.ceil((b.r * b.r) / 180));
      for (let i = 0; i < n; i++) {
        const a = rnd(i, b.k % 97 + bi) * 6.283, rr = b.r * Math.sqrt(rnd(i, b.k % 89 + 3)), d = offset(b.dir, Math.cos(a) * rr, Math.sin(a) * rr), g = terrain.groundAt(d[0], d[1], d[2]);
        if (terrain.isWater(d[0], d[1], d[2])) continue;
        const sz = 9 + rnd(i, 41) * 7;
        _p.set(d[0] * (g + 0.25), d[1] * (g + 0.25), d[2] * (g + 0.25)); orient(_q, d); wfScorch.setMatrixAt(nc++, _mm.compose(_p, _q, _ws.set(sz, 1, sz)));
      }
    });
    wfScorch.count = nc; wfScorch.instanceMatrix.needsUpdate = true;
  }
  let selected = null;

  /* ---------- per-frame ---------- */
  const tmpDir = [0, 0, 0];
  const lerpDir = (a, b, t) => { tmpDir[0] = a[0] + (b[0] - a[0]) * t; tmpDir[1] = a[1] + (b[1] - a[1]) * t; tmpDir[2] = a[2] + (b[2] - a[2]) * t; const l = Math.hypot(tmpDir[0], tmpDir[1], tmpDir[2]); tmpDir[0] /= l; tmpDir[1] /= l; tmpDir[2] /= l; return tmpDir; };
  const targetQ = new THREE.Quaternion();
  let storeT = 0, time = 0;
  // Bipeds: every pose sets hips, knees, shoulders, elbows, chest and head together, then eases toward it,
  // so moves blend instead of snapping. Angles in radians; legs swing forward with negative x, knees bend with positive x.
  const ease = (o, k, v, r) => { o[k] += (v - o[k]) * r; };
  function poseBiped(b, anim, dt, moved) {
    const P = b.P, t = time + b.gait, r = Math.min(1, dt * 9);
    b.walk = (b.walk || 0) + moved * 3.3 / (P.root.scale.x || 1);
    const w = b.walk, sw = Math.sin(w), cw = Math.cos(w);
    const L = [0, 0], K = [0.05, 0.05], A = [0, 0], E = [-0.2, -0.2], Az = [0, 0];
    let lean = 0.1, chestX = 0, headX = -0.05, headY = 0, low = 0, bob = 0, lie = 0, twist = 0, sway = 0;
    const breathe = Math.sin(t * 1.7) * 0.015;
    switch (anim) {
      case 'walk': case 'run': {
        const run = anim === 'run', amp = run ? 0.75 : 0.5;
        L[0] = -sw * amp; L[1] = sw * amp;
        K[0] = 0.12 + Math.max(0, cw) * (run ? 1.3 : 0.8); K[1] = 0.12 + Math.max(0, -cw) * (run ? 1.3 : 0.8);
        A[0] = sw * (run ? 0.7 : 0.4); A[1] = -sw * (run ? 0.7 : 0.4); E[0] = E[1] = run ? -1.2 : -0.35;
        lean = run ? 0.3 : 0.14; bob = Math.abs(cw) * (run ? 0.06 : 0.03); twist = sw * 0.09; headX = -lean * 0.6; break;
      }
      case 'sleep': case 'dead':
        lie = 1; L[0] = L[1] = -0.9; K[0] = K[1] = 1.5; A[0] = A[1] = -1.1; E[0] = E[1] = -1.4; headX = 0.4; lean = 0.4; break;
      case 'sit': case 'rest': case 'listen':
        // cross-legged on the ground
        low = 0.62; L[0] = L[1] = -1.45; Az[0] = -0.55; Az[1] = 0.55; K[0] = K[1] = 2.3; A[0] = A[1] = -0.45; E[0] = E[1] = -1.0;
        lean = 0.05 + (anim === 'listen' ? 0.12 : 0); headX = anim === 'listen' ? 0.1 + Math.sin(t * 0.7) * 0.06 : Math.sin(t * 0.4) * 0.05;
        headY = anim === 'listen' ? 0.3 : Math.sin(t * 0.23) * 0.4; break;
      case 'kneel': case 'craft':
        // one knee down, working with both hands in front
        low = 0.36; L[0] = -1.35; K[0] = 1.6; L[1] = 0.15; K[1] = 1.7; lean = 0.45; headX = 0.4;
        A[0] = -0.9 + Math.sin(t * 7) * 0.3; A[1] = -0.8 - Math.sin(t * 7) * 0.25; E[0] = E[1] = -0.9; break;
      case 'chop':
        A[0] = A[1] = -2.0 + Math.max(0, Math.sin(t * 6)) * 1.5; E[0] = E[1] = -0.4; lean = 0.1 + Math.max(0, Math.sin(t * 6)) * 0.3;
        L[0] = -0.25; L[1] = 0.25; K[0] = K[1] = 0.25; break;
      case 'build':
        // one arm hammering, the other steadying
        A[0] = -1.4 + Math.sin(t * 5) * 0.7; E[0] = -0.7 - Math.max(0, Math.sin(t * 5)) * 0.6; A[1] = -0.8; E[1] = -0.9; lean = 0.35; headX = 0.3; K[0] = K[1] = 0.25; break;
      case 'dig': case 'gather':
        // a deep squat, reaching down
        low = 0.28; L[0] = L[1] = -1.1; K[0] = K[1] = 1.9; lean = 0.7 + Math.sin(t * 3) * 0.06; headX = 0.1;
        A[0] = -1.1 + Math.sin(t * 5) * 0.3; A[1] = -1.1 - Math.sin(t * 5) * 0.3; E[0] = E[1] = -0.3; break;
      case 'talk':
        A[0] = -0.5 + Math.sin(t * 3) * 0.35; E[0] = -1.0 + Math.sin(t * 4) * 0.3; headX = Math.sin(t * 5) * 0.08; headY = Math.sin(t * 0.9) * 0.25; break;
      case 'strike':
        A[0] = A[1] = -2.4 + Math.max(0, Math.sin(t * 9)) * 1.7; E[0] = E[1] = -0.3; lean = 0.3; L[0] = -0.5; K[0] = 0.5; L[1] = 0.3; K[1] = 0.2; break;
      case 'play': {
        // skipping about: arms and legs swing like a run, and now and then both arms go up with a jump
        const ph = t * 6, up = Math.sin(t * 0.8) > 0.75;
        bob = Math.abs(Math.sin(ph)) * (up ? 0.25 : 0.12);
        A[0] = up ? -2.5 : Math.sin(ph) * 0.7; A[1] = up ? -2.3 : -Math.sin(ph) * 0.7; E[0] = E[1] = up ? -0.2 : -0.6;
        L[0] = Math.sin(ph) * 0.5; L[1] = -Math.sin(ph) * 0.5; K[0] = K[1] = 0.3 + Math.abs(Math.cos(ph)) * 0.4; break;
      }
      case 'ritual':
        A[0] = A[1] = -2.7 + Math.sin(t * 1.2) * 0.25; E[0] = E[1] = -0.15; headX = -0.4; lean = -0.05; break;
      default:
        // idle: weight shifts, glances around, arms loose
        sway = Math.sin(t * 0.5) * 0.04; headY = Math.sin(t * 0.31) * 0.5 * Math.max(0, Math.sin(t * 0.13)); headX = Math.sin(t * 0.47) * 0.06;
        K[0] = 0.05 + Math.max(0, Math.sin(t * 0.5)) * 0.12; K[1] = 0.05 + Math.max(0, -Math.sin(t * 0.5)) * 0.12;
        A[0] = Math.sin(t * 1.3) * 0.04; A[1] = -A[0];
    }
    P.legs.forEach((l, i) => { ease(l.rotation, 'x', L[i], r); ease(l.rotation, 'z', Az[i], r); ease(l.userData.lower.rotation, 'x', K[i], r); });
    P.arms.forEach((a, i) => { ease(a.rotation, 'x', A[i], r); ease(a.userData.lower.rotation, 'x', E[i], r); });
    ease(P.hip.rotation, 'x', lean, r); ease(P.hip.rotation, 'y', twist, r); ease(P.hip.rotation, 'z', sway, r);
    P.chest.scale.y = 1 + breathe; ease(P.chest.rotation, 'x', chestX, r);
    ease(P.head.rotation, 'x', headX, r); ease(P.head.rotation, 'y', headY, r);
    // feet stay on the ground: drop the body by how much the legs fold
    const fold = Math.min((1 - Math.cos(P.legs[0].rotation.x) * Math.cos(P.legs[0].userData.lower.rotation.x * 0.5)), (1 - Math.cos(P.legs[1].rotation.x) * Math.cos(P.legs[1].userData.lower.rotation.x * 0.5)));
    const targetY = lie ? 0.16 : -(low || fold * 0.25) + bob;
    ease(P.body.position, 'y', targetY, r);
    P.body.rotation.z += ((lie ? Math.PI / 2 : 0) - P.body.rotation.z) * Math.min(1, dt * 4);
  }
  function pose(b, anim, dt, moved) {
    if (b.P.biped) return poseBiped(b, anim, dt, moved);
    const P = b.P, t = time + b.gait;
    let legA = 0, armA = 0, armB = 0, bend = 0, lower = 0, lie = 0, headX = 0, hop = 0;
    b.walk = (b.walk || 0) + moved * (P.legs.length > 2 ? 2.4 : 3.1) / (P.root.scale.x || 1);
    const sw = Math.sin(b.walk);
    switch (anim) {
      case 'walk': case 'run': legA = sw * (anim === 'run' ? 0.85 : 0.55); armA = -sw * 0.45; armB = sw * 0.45; bend = anim === 'run' ? 0.18 : 0.04; break;
      case 'sleep': case 'dead': lie = 1; break;
      case 'sit': case 'rest': case 'listen': lower = 0.42; bend = -0.05; headX = anim === 'listen' ? 0.15 + Math.sin(t * 0.7) * 0.05 : 0; armA = armB = -0.5; break;
      case 'kneel': case 'craft': lower = 0.36; bend = 0.35; armA = -1.1 + Math.sin(t * 7) * 0.35; armB = -1.0 - Math.sin(t * 7) * 0.3; headX = 0.35; break;
      case 'chop': armA = armB = -1.5 + Math.sin(t * 6) * 0.9; bend = 0.1 + Math.max(0, Math.sin(t * 6)) * 0.12; break;
      case 'build': armA = -1.2 + Math.sin(t * 5) * 0.6; armB = -0.5 + Math.sin(t * 2) * 0.2; bend = 0.25; headX = 0.25; break;
      case 'dig': case 'gather': bend = 0.75 + Math.sin(t * 3) * 0.08; armA = -1.2 + Math.sin(t * 5) * 0.3; armB = -1.2 - Math.sin(t * 5) * 0.3; headX = 0.2; break;
      case 'talk': headX = Math.sin(t * 5) * 0.08; armA = -0.6 + Math.sin(t * 3) * 0.4; break;
      case 'strike': armA = armB = -2.2 + Math.max(0, Math.sin(t * 9)) * 1.6; bend = 0.25; legA = 0.3; break;
      case 'play': hop = Math.abs(Math.sin(t * 6)) * 0.25; armA = armB = -2.4; break;
      case 'ritual': armA = armB = -2.6 + Math.sin(t * 1.2) * 0.25; headX = -0.4; break;
      case 'graze': bend = 0; headX = 0.9 + Math.sin(t * 1.5) * 0.1; break;
      case 'rest_animal': lower = 0.3; break;
      default: armA = Math.sin(t * 1.3) * 0.04; armB = -armA;
    }
    if (anim === 'rest') { lower = P.legs.length > 2 ? 0.25 : lower; }
    const quad = P.legs.length === 4;
    P.legs.forEach((l, i) => { l.rotation.x = (quad ? (i % 2 ? -1 : 1) * (i < 2 ? 1 : -1) : i % 2 ? -1 : 1) * legA; if (lower && !quad) l.rotation.x = -1.35; if (lower && quad) l.rotation.z = (i % 2 ? 1 : -1) * 0.8; else l.rotation.z = 0; });
    P.arms.forEach((a, i) => { a.rotation.x = i ? armB : armA; if (a.userData.lower) a.userData.lower.rotation.x = -0.4; });
    if (P.tail) P.tail.rotation.x = -2.3 + Math.sin(t * 2) * 0.12;
    P.hip.rotation.x = bend;
    P.head.rotation.x = headX;
    P.body.position.y = -lower * (quad ? 1 : 1) + hop + (lie ? 0.12 : 0);
    P.body.rotation.z += ((lie ? Math.PI / 2 : 0) - P.body.rotation.z) * Math.min(1, dt * 4);
    if (lie && !quad) P.body.position.y = 0.15;
  }

  const FULL_MAX = 40, FULL_DIST = 70;
  // rain and snow: a box of streaks or flakes that rides along with the eye when it is near the ground
  const NW = 700, wOff = new Float32Array(NW * 3), wPos = new Float32Array(NW * 6), WB = 36, WH = 26;
  for (let i = 0; i < NW; i++) { wOff[i * 3] = (Math.random() - 0.5) * WB; wOff[i * 3 + 1] = Math.random() * WH - 6; wOff[i * 3 + 2] = (Math.random() - 0.5) * WB; }
  const rainGeo = new THREE.BufferGeometry(); rainGeo.setAttribute('position', new THREE.BufferAttribute(wPos, 3).setUsage(THREE.DynamicDrawUsage));
  const rainFx = new THREE.LineSegments(rainGeo, new THREE.LineBasicMaterial({ color: '#a9b4bd', transparent: true, opacity: 0.35, depthWrite: false }));
  const snowGeo = new THREE.BufferGeometry(); snowGeo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(NW * 3), 3).setUsage(THREE.DynamicDrawUsage));
  const snowFx = new THREE.Points(snowGeo, new THREE.PointsMaterial({ color: '#eef0f2', size: 0.09, transparent: true, opacity: 0.85, depthWrite: false }));
  rainFx.frustumCulled = snowFx.frustumCulled = false; rainFx.visible = snowFx.visible = false; group.add(rainFx, snowFx);
  const _up = V(), _ex = V(), _ez = V(); let underRoof = false;
  function weatherFx(dt, eye, camAlt) {
    const w = life.weather(), wet = w === 'rain' || w === 'storm', snow = w === 'snow';
    rainFx.visible = wet && camAlt < 160 && !underRoof; snowFx.visible = snow && camAlt < 160 && !underRoof;
    if (!rainFx.visible && !snowFx.visible) return;
    _up.copy(eye).normalize(); _ex.set(0, 1, 0).cross(_up); if (_ex.lengthSq() < 1e-6) _ex.set(1, 0, 0); _ex.normalize(); _ez.crossVectors(_up, _ex);
    const fall = wet ? (w === 'storm' ? 26 : 18) : 1.6, drift = wet ? (w === 'storm' ? 0.35 : 0.08) : 0.25, len = w === 'storm' ? 1.1 : 0.7;
    const sp = snowGeo.attributes.position.array;
    for (let i = 0; i < NW; i++) {
      let x = wOff[i * 3], y = wOff[i * 3 + 1], z = wOff[i * 3 + 2];
      y -= fall * dt; x += (wet ? drift * fall : Math.sin(time * 0.7 + i) * drift) * dt;
      if (y < -6) { y += WH; x = (Math.random() - 0.5) * WB; z = (Math.random() - 0.5) * WB; }
      if (x > WB / 2) x -= WB; if (x < -WB / 2) x += WB;
      wOff[i * 3] = x; wOff[i * 3 + 1] = y; wOff[i * 3 + 2] = z;
      const px = eye.x + _ex.x * x + _up.x * y + _ez.x * z, py = eye.y + _ex.y * x + _up.y * y + _ez.y * z, pz = eye.z + _ex.z * x + _up.z * y + _ez.z * z;
      if (wet) { wPos.set([px, py, pz, px + (_ex.x * drift - _up.x) * len, py + (_ex.y * drift - _up.y) * len, pz + (_ex.z * drift - _up.z) * len], i * 6); }
      else { sp[i * 3] = px; sp[i * 3 + 1] = py; sp[i * 3 + 2] = pz; }
    }
    (wet ? rainGeo : snowGeo).attributes.position.needsUpdate = true;
  }
  // Frame-time governor: when frames run long (a big crowd up close), fewer people get full jointed bodies and the
  // rest stand in as instanced statues; when frames are quick again, the full-body budget comes back.
  let fullMax = FULL_MAX, lastNow = 0, frameEma = 16, govT = 0;
  function govern() {
    const now = performance.now(), ft = lastNow ? Math.min(100, now - lastNow) : 16; lastNow = now;
    frameEma += (ft - frameEma) * 0.08; govT += ft;
    if (frameEma > 20.5 && fullMax > 12 && govT > 400) { fullMax -= 2; govT = 0; }
    else if (frameEma < 17.6 && fullMax < FULL_MAX && govT > 1200) { fullMax += 1; govT = 0; }
  }
  // ---- town level of detail and the shared glow lights ----
  const TOWN_FAR = 1100, GLOWS = 3, _tw = V(), _tl = V(), glowWant = [];
  const glowLights = Array.from({ length: GLOWS }, () => { const l = new THREE.PointLight('#ff9a48', 0, 10, 2); l.visible = false; campG.add(l); return l; });
  function glowPool(night) {
    glowWant.sort((a, b) => a.d - b.d);
    const on = glowWant.length > 0;   // all three or none, so the shaders only ever see two light counts
    for (let k = 0; k < GLOWS; k++) {
      const l = glowLights[k], w = glowWant[k];
      l.visible = on; if (!w) { l.intensity = 0; continue; }
      campG.worldToLocal(l.position.copy(w.p.glowW)); l.color.copy(w.p.glowCol); l.distance = w.p.glowDist;
      l.intensity = (night ? 6 : 2) * (0.8 + Math.sin(time * 9 + w.i) * 0.2);
    }
  }
  let townBlock = null, townSig = '';
  const blockMat = new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true });
  function avgColour(g) {
    const c = new THREE.Color(0.55, 0.52, 0.48), m = g.children.find((x) => x.isMesh && x.geometry.attributes.color); if (!m) return c;
    const a = m.geometry.attributes.color.array; let r = 0, gg = 0, b = 0, n = 0;
    for (let i = 0; i < a.length; i += 3 * 7) { r += a[i]; gg += a[i + 1]; b += a[i + 2]; n++; }
    return n ? c.setRGB(r / n, gg / n, b / n) : c;
  }
  function farTown(shelters) {
    const sig = shelters.length + ':' + shelters.filter((s) => s.prog >= 1).length;
    if (sig !== townSig) {
      townSig = sig;
      const list = [], box = cached('box', () => new THREE.BoxGeometry(1, 1, 1)), bb = new THREE.Box3(), sz = V(), ctr = V();
      for (const [i, s] of shelters.entries()) {
        const g = shelterObjs[i]; if (!g || s.prog < 0.3) continue;
        const ud = g.userData;
        if (!ud.bb) { ud.bb = new THREE.Box3(); for (const ch of g.children) if (ch.isMesh && ch.geometry.attributes.position) { ch.updateMatrix(); if (!ch.geometry.boundingBox) ch.geometry.computeBoundingBox(); ud.bb.union(bb.copy(ch.geometry.boundingBox).applyMatrix4(ch.matrix)); } ud.col = avgColour(g); }
        if (ud.bb.isEmpty()) continue;
        ud.bb.getSize(sz); ud.bb.getCenter(ctr);
        const m = new THREE.Matrix4().makeTranslation(ctr.x, ctr.y, ctr.z).scale(sz.set(Math.max(sz.x, 0.5), Math.max(sz.y * (s.prog >= 1 ? 1 : 0.5), 0.5), Math.max(sz.z, 0.5)));
        g.updateMatrix(); m.premultiply(g.matrix);
        list.push({ geo: box, color: '#' + ud.col.getHexString(), m });
      }
      if (townBlock) { campG.remove(townBlock); townBlock.geometry.dispose(); townBlock = null; }
      if (list.length) { townBlock = new THREE.Mesh(merge(list), blockMat); campG.add(townBlock); }
    }
    if (townBlock) townBlock.visible = true;
  }
  // a militarist town rings itself with a stone wall, with a gap for the gate
  let wallMesh = null, wallSig = '';
  function townWall(S) {
    const town = life.settlement(), want = S.path?.id === 'militarist' && town !== 'Camp' && town !== 'Village';
    const maxRad = S.camp.shelters.reduce((m, s) => Math.max(m, s.rad || 0), 0), R0 = Math.round(maxRad + 9);
    const sig = want ? `${R0}:${S.age === 'stone' || S.age === 'copper' ? 'wood' : 'stone'}` : '';
    if (sig === wallSig) return;
    wallSig = sig;
    if (wallMesh) { campG.remove(wallMesh); wallMesh.geometry.dispose(); wallMesh = null; }
    if (!want) return;
    const stone = !sig.endsWith('wood'), col = stone ? '#6c6660' : '#5c4632', top = stone ? '#57524d' : '#4a3828';
    const box = cached('box', () => new THREE.BoxGeometry(1, 1, 1)), tmp = new THREE.Object3D(), list = [];
    const n = Math.max(16, Math.round((Math.PI * 2 * R0) / 3.4)), seg = (Math.PI * 2 * R0) / n + 0.15;
    for (let i = 0; i < n; i++) {
      const a = (i / n) * Math.PI * 2;
      if (Math.abs(Math.atan2(Math.sin(a - 1.2), Math.cos(a - 1.2))) < 0.13) continue;   // the gate
      const d = offset(life.campDir(), Math.cos(a) * R0, Math.sin(a) * R0);
      if (terrain.isWater(d[0], d[1], d[2])) continue;
      const out = offset(life.campDir(), Math.cos(a) * (R0 + 5), Math.sin(a) * (R0 + 5));
      place(tmp, d, -0.3, [out[0] - d[0], out[1] - d[1], out[2] - d[2]]); tmp.updateMatrix();
      const at = (x, y, z, sx, sy, sz) => list.push({ geo: box, color: y > 2.6 ? top : col, m: tmp.matrix.clone().multiply(M(x, y, z, 0, 0, 0, sx, sy, sz)) });
      at(0, 1.4, 0, seg, 2.8, 0.9);
      for (let k = -1; k <= 1; k += 2) at(k * seg * 0.25, 3.05, 0.25, seg * 0.3, 0.5, 0.4);
      if (i % 6 === 0) at(0, 2.1, 0, 1.9, 4.2, 1.9);   // a tower every so often
    }
    if (list.length) { wallMesh = new THREE.Mesh(merge(list), mat); campG.add(wallMesh); }
  }
  function update(alpha, dt, eye, camAlt) {
    time += dt; govern();
    weatherFx(dt, eye, camAlt);
    const close = camAlt < 420;
    const S = life.state;
    // which bodies get full meshes: the nearest 60 within 320 m of the point under the camera
    const near = [];
    const eyeDir = eye.clone().normalize();
    const consider = (o, kind) => {
      const r = life.rt(o.id); const d = r ? lerpDir(r.prev, o.dir, alpha) : o.dir;
      const dd = Math.acos(Math.min(1, d[0] * eyeDir.x + d[1] * eyeDir.y + d[2] * eyeDir.z)) * R;
      return { o, kind, r, d: [d[0], d[1], d[2]], dist: dd };
    };
    const all = [];
    for (const c of S.creatures) all.push(consider(c, 'c'));
    for (const a of S.animals) all.push(consider(a, a.k));
    // eye distance decides the tier: full jointed bodies up close, instanced statues in the middle, dots beyond
    const mid = [];
    if (close) {
      for (const e of all) { e.eye = Math.hypot(e.dist, camAlt); if (e.dist < 420) near.push(e); }
      near.sort((a, b) => a.eye - b.eye);
      const fullN = Math.min(near.length, fullMax);
      for (let i = fullN; i < near.length && mid.length < MAXMID; i++) if (near[i].eye < 480) mid.push(near[i]);
      near.length = fullN;
      while (near.length && near[near.length - 1].eye > FULL_DIST) mid.unshift(near.pop());
    }
    const keep = new Set(near.map((e) => e.o.id));
    const drawnMid = new Set(mid.map((e) => e.o.id));
    for (const id of [...bodies.keys()]) if (!keep.has(id)) dropBody(id);
    const clothed = (S.camp.items.clothing || 0) / Math.max(1, S.creatures.filter((c) => c.alive).length);
    let built = 0;
    for (const e of near) {
      const { o, kind, r } = e;
      const stage = kind === 'c' ? life.stageOf(o) : '', child = stage === 'child', elder = stage === 'elder';
      let b = bodies.get(o.id);
      if (b && (b.child !== child || b.elder !== elder)) { dropBody(o.id); b = null; }
      // a crowd walking into view builds a few bodies a frame; the rest stand in as statues until their turn
      if (!b && built >= 6) { if (mid.length < MAXMID) { mid.push(e); drawnMid.add(o.id); } continue; }
      if (!b) { built++; b = makeBody(o.id, lookOf(kind, o, elder), child); b.elder = elder; bodies.set(o.id, b); }
      const anim = kind === 'c' ? (o.alive ? (r ? r.anim : 'idle') : 'dead') : o.hp <= 0 ? 'dead' : r ? (r.anim === 'rest' ? 'rest_animal' : r.anim) : 'idle';
      const prevPos = b.P.root.position.clone();
      place(b.P.root, e.d, 0);
      const moved = b.init ? prevPos.distanceTo(b.P.root.position) : 0; b.init = true;
      orient(targetQ, e.d, r ? r.face : null);
      if (!b.qinit) { b.q.copy(targetQ); b.qinit = true; } else b.q.slerp(targetQ, Math.min(1, dt * 8));
      b.P.root.quaternion.copy(b.q);
      // inside a pit house, sleeping creatures lie on the floor and the camera can see them
      pose(b, anim, dt, moved);
      if (b.P.wrap) b.P.wrap.visible = kind === 'stranger' || clothed > hash(o.id + 'w');
      if (kind === 'c' && r) {
        b.P.carry.visible = !!(r.carry && r.carry.n > 0.5);
        if (b.P.carry.visible) b.P.carry.material.color.set(CARRY[r.carry.k] || '#888');
      }
    }
    for (const k in midIM) midIM[k].count = 0;
    for (const e of mid) {
      const { o, kind } = e, r = e.r;
      const isC = kind === 'c', dead = isC ? !o.alive : o.hp <= 0;
      const k = isC ? (clothed > hash(o.id + 'w') ? 'cw' : 'c') : kind;
      const im = midIM[k]; if (!im) continue;
      const g = terrain.groundAt(e.d[0], e.d[1], e.d[2]);
      orient(_mq, e.d, r ? r.face : null);
      const anim = r ? r.anim : 'idle';
      const lying = dead || anim === 'sleep';
      if (lying) _mq.multiply(_mq2.setFromAxisAngle(_zAxis, Math.PI / 2));
      const sc = (isC ? look.scale * (life.stageOf(o) === 'child' ? 0.62 : 1) : midKinds[k].scale || 1);
      const bob = !lying && (anim === 'walk' || anim === 'run') ? Math.abs(Math.sin(time * 6 + hash(o.id) * 9)) * 0.05 : 0;
      const low = !lying && (anim === 'sit' || anim === 'rest' || anim === 'listen') ? -0.5 * sc : 0;
      _mp.set(e.d[0], e.d[1], e.d[2]).multiplyScalar(g + bob + low + (lying ? 0.16 : 0));
      _ms.setScalar(sc);
      if (isC || kind === 'stranger') im.setColorAt(im.count, _tc.setScalar(tintOf(o.id)));
      im.setMatrixAt(im.count++, _mm4.compose(_mp, _mq, _ms));
    }
    for (const k in midIM) { midIM[k].instanceMatrix.needsUpdate = true; if (midIM[k].instanceColor) midIM[k].instanceColor.needsUpdate = true; }
    // dots for everyone not drawn as a body (and for everyone when high up)
    const pa = dotGeo.attributes.position.array, ca = dotGeo.attributes.color.array; let n = 0;
    for (const e of all) {
      if (n >= MAXDOTS) break;
      if ((keep.has(e.o.id) || drawnMid.has(e.o.id)) && camAlt < 140) continue;
      if (e.kind === 'c' ? !e.o.alive : e.o.hp <= 0) continue;
      const g = terrain.groundAt(e.d[0], e.d[1], e.d[2]) + Math.max(1.5, camAlt * 0.004);
      pa[n * 3] = e.d[0] * g; pa[n * 3 + 1] = e.d[1] * g; pa[n * 3 + 2] = e.d[2] * g;
      const col = e.kind === 'c' ? skinCol : wildCol[e.kind];
      const sel = selected && selected.id === e.o.id;
      ca[n * 3] = sel ? 0.91 : col.r; ca[n * 3 + 1] = sel ? 0.77 : col.g; ca[n * 3 + 2] = sel ? 0.28 : col.b; n++;
    }
    dotGeo.setDrawRange(0, n); dotGeo.attributes.position.needsUpdate = true; dotGeo.attributes.color.needsUpdate = true;
    dots.material.size = camAlt > 2000 ? 4 : 5;

    // camp
    const lit = S.camp.fire.lit;
    const fl = fire.userData.flame; fl.visible = lit;
    if (lit) { const f = 0.85 + Math.sin(time * 13) * 0.08 + Math.sin(time * 23.7) * 0.06; fl.scale.set(1, f, 1); fl.rotation.y += dt * 1.3; }
    const night = view.lightAt(life.campDir()) < 0.05;
    fire.userData.light.intensity = lit ? (night ? 26 : 6) * (0.9 + Math.sin(time * 17) * 0.1) : 0;
    underRoof = false;
    lightWindows(night, S.age === 'modern' || S.age === 'industrial');
    // a people that settles into a new way of life rebuilds its later buildings in that style
    const pathNow = S.path?.id || 'standard';
    if (pathNow !== builtPath) {
      if (builtPath !== null) for (const [i, s] of S.camp.shelters.entries()) {
        if (!LATER_KINDS.has(s.kind) || !shelterObjs[i]) continue;
        const old = shelterObjs[i]; campG.remove(old); old.traverse((o) => { if (o.isMesh && o.geometry && !o.geometry.userData?.shared) o.geometry.dispose(); });
        const g = buildShelter(s); g.visible = old.visible; shelterObjs[i] = g;
      }
      builtPath = pathNow; townSig = '';
    }
    if (Math.floor(time) !== Math.floor(time - dt)) townWall(S);
    while (shelterObjs.length < S.camp.shelters.length) shelterObjs.push(buildShelter(S.camp.shelters[shelterObjs.length]));
    // from far off the whole town is one merged block (one draw); up close each building is its own kit
    const townEye = view.camera.position.distanceTo(fire.getWorldPosition(_tw));
    const far = townEye > TOWN_FAR && shelterObjs.length > 6;
    if (far) farTown(S.camp.shelters); else if (townBlock) townBlock.visible = false;
    const metal = !!(S.camp.items.iron || S.camp.items.bronze), se = life.season();
    glowWant.length = 0;
    for (const [i, s] of S.camp.shelters.entries()) {
      const g = shelterObjs[i]; if (!g) continue;
      g.visible = !far;
      if (far) continue;
      const pr = s.prog, parts = g.userData.parts;
      const sy = 0.2 + 0.8 * Math.min(1, pr * 1.2); if (g.scale.y !== sy) g.scale.set(1, sy, 1);
      if (parts.roof) {
        // the roof stays on when you step inside: you see its poles and thatch from under it
        let inside = false;
        if (camAlt < 80) { const local = g.worldToLocal(_tl.copy(view.camera.position)); inside = Math.hypot(local.x, local.z) < parts.r + 0.6 && local.y < parts.h + 0.3; }
        parts.roof.visible = pr > 0.6;
        g.userData.inside = inside; if (inside && pr > 0.6) underRoof = true;
      }
      if (parts.crop) {
        // spring shoots, tall green summer, gold autumn, bare stubble in winter; a neglected plot looks thin
        const care = 0.45 + 0.55 * Math.min(1, s.tend ?? 0.5);
        const hgt = [0.35, 0.95, 1.0, 0.12][se] * care * (pr >= 1 ? 1 : 0.15);
        parts.crop.scale.set(1, Math.max(0.05, hgt), 1);
        if (parts.cropSe !== se) { parts.cropSe = se; parts.crop.material.color.set(['#8aa04a', '#5f7f34', '#b8963c', '#7a6a48'][se]); }
      }
      if ((parts.sails || parts.smoke) && townEye < 900) animateLater(parts, dt * (parts.smoke && pr < 1 ? 0 : 1), time);
      if (parts.glowing && metal && pr >= 1) { parts.glowW ??= g.localToWorld(parts.glowAt.clone()); glowWant.push({ p: parts, i, d: parts.glowW.distanceToSquared(view.camera.position) }); }
    }
    glowPool(night);
    storeT -= dt; if (storeT <= 0) { storeT = 1; refreshStores(S.camp.stores, S.camp.items); }
    // the dead: a low mound with a stone for each recent death
    graveIM.count = Math.min(60, S.bodies.length);
    S.bodies.slice(-60).forEach((bd, i) => { const g = terrain.groundAt(...bd.dir); _p.set(bd.dir[0] * g, bd.dir[1] * g, bd.dir[2] * g); orient(_q, bd.dir, bd.face); graveIM.setMatrixAt(i, _mm.compose(_p, _q, V().set(0.45, 0.22, 0.85))); });
    graveIM.instanceMatrix.needsUpdate = true;
    wildfire(S, time, dt);
    // selection
    if (selected) {
      const o = selected.kind === 'c' ? life.byId(selected.id) : S.animals.find((a) => a.id === selected.id);
      if (o) { const r = life.rt(o.id); const d = r ? lerpDir(r.prev, o.dir, alpha) : o.dir; place(ring, d, 0.06); ring.visible = camAlt < 300; ring.scale.setScalar(Math.max(1, camAlt / 40)); selected.dir = [d[0], d[1], d[2]]; }
      else ring.visible = false;
    } else ring.visible = false;
  }

  /* ---------- picking: what's under the pointer ---------- */
  const ray = new THREE.Raycaster();
  function pick(ndcX, ndcY) {
    ray.setFromCamera(new THREE.Vector2(ndcX, ndcY), view.camera);
    const targets = [...[...bodies.values()].map((b) => b.P.root), ...shelterObjs];
    const hits = ray.intersectObjects(targets, true);
    for (const h of hits) {
      let o = h.object; while (o && !o.userData.pick && o.userData.kind !== 'shelter') o = o.parent;
      if (!o) continue;
      if (o.userData.kind === 'shelter') return { kind: 'shelter', index: shelterObjs.indexOf(o), dir: o.userData.dir };
      const id = o.userData.pick; const c = life.byId(id);
      if (c) return { kind: 'c', id };
      const a = life.state.animals.find((x) => x.id === id); if (a) return { kind: a.k, id };
    }
    // from higher up, pick the nearest dot on screen
    const v = V(), best = { d: 0.045, o: null };
    const m = view.planet.group.matrixWorld;
    const scan = (o, kind) => {
      const r = life.rt(o.id), d = r ? r.prev : o.dir; const g = terrain.groundAt(d[0], d[1], d[2]) + 1;
      v.set(d[0] * g, d[1] * g, d[2] * g).applyMatrix4(m).project(view.camera);
      if (v.z > 1) return;
      const dd = Math.hypot(v.x - ndcX, v.y - ndcY); if (dd < best.d) { best.d = dd; best.o = { kind, id: o.id }; }
    };
    for (const c of life.state.creatures) if (c.alive) scan(c, 'c');
    for (const a of life.state.animals) if (a.hp > 0) scan(a, a.k);
    return best.o;
  }
  function shelterDir(i) { return shelterObjs[i]?.userData.dir; }

  function dispose() {
    for (const id of [...bodies.keys()]) dropBody(id);
    view.planet?.group.remove(group);
    group.traverse((o) => { if (o.isInstancedMesh || o.isPoints) { o.geometry.dispose(); o.material.dispose(); } });
  }
  return { update, pick, dispose, select: (s) => { selected = s; }, get selected() { return selected; }, shelterDir, isInside: () => shelterObjs.some((g) => g.userData.inside) };
}
