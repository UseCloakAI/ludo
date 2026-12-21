/* Stage 3: weapons. The pistol first: an original compact 9 mm built from a
   handful of shapes. 1 holsters, 2 draws (or the wheel); hold right mouse to aim
   over the shoulder, left mouse fires (from the hip it snaps up first), R
   reloads. Arms are posed with two-bone IK on top of the walk clips, the chest
   follows the aim's pitch, and recoil kicks the hands, the gun and the view.

   Shots trace from the camera through the reticle, then from the muzzle to that
   point, so walls right in front of the gun still stop it. Hits: people (head or
   body, see peds.damage), buildings and posts (holes, dust, sparks), the ground
   (sand or stone). Every shot alarms the street. */
import { cues } from "../sim/shared.js?v=dev";
import * as THREE from "three";
import { findBones, ik, point, turnWorld, wpos } from "./rig.js?v=dev";
import { CHOKE_SECS } from "./brawl.js?v=dev";

// hold: how it's carried and aimed. pellets > 1: a spread of shot; perShell: reloads one round at a time
const KICK_HOLD = 0.24;   // fists: held this long, the punch becomes a kick
const ss = (a, b, x) => { const u = Math.max(0, Math.min(1, (x - a) / (b - a))); return u * u * (3 - 2 * u); };
export const WEAPONS = {
  pistol: { id: "pistol", name: "Pistol", hold: "pistol", mag: 12, reserve: 60, damage: 34, rate: 0.16, reload: 1.4, spread: 0.004, range: 180, pellets: 1, recoil: 0.03 },
  melee: { id: "melee", name: "Bat", hold: "bat", melee: true, damage: 48, rate: 0.62 },
  machete: { id: "machete", name: "Machete", hold: "bat", melee: true, blade: true, damage: 55, rate: 0.55 },
  shotgun: { id: "shotgun", name: "Pump Shotgun", hold: "long", mag: 6, reserve: 24, damage: 16, rate: 0.95, reload: 0.55, perShell: true, spread: 0.055, range: 70, pellets: 8, recoil: 0.085 }
};
export const PISTOL = WEAPONS.pistol;
// the wheel: eight places like the real thing; empty ones wait for later weapons
export const WHEEL = [null, "melee", "pistol", "smg", "shotgun", "rifle", "sniper", "machete"];

/* ---------------- the bat: ash, taped grip, knob ---------------- */
function batModel() {
  const g = new THREE.Group(), wood = new THREE.MeshLambertMaterial({ color: 0xa8743e }), tape = new THREE.MeshLambertMaterial({ color: 0x1c1c1e });
  const barrel = new THREE.Mesh(new THREE.CylinderGeometry(0.036, 0.017, 0.6, 8).rotateX(Math.PI / 2).translate(0, 0, 0.53), wood);
  const handle = new THREE.Mesh(new THREE.CylinderGeometry(0.017, 0.015, 0.24, 6).rotateX(Math.PI / 2).translate(0, 0, 0.12), tape);
  const knob = new THREE.Mesh(new THREE.CylinderGeometry(0.026, 0.026, 0.03, 8).rotateX(Math.PI / 2), wood);
  g.add(barrel, handle, knob); return g;   // the knob at the origin, the barrel along +z
}

/* ---------------- the machete: a long clip-point blade, black grip ---------------- */
function macheteModel() {
  const g = new THREE.Group();
  const steel = new THREE.MeshStandardMaterial({ color: 0x9a9da2, metalness: 0.8, roughness: 0.38 });
  const grip = new THREE.MeshLambertMaterial({ color: 0x141416 });
  const s = new THREE.Shape(); s.moveTo(-0.022, 0.13); s.lineTo(-0.022, 0.55); s.quadraticCurveTo(-0.02, 0.6, 0.0, 0.615);
  s.quadraticCurveTo(0.03, 0.585, 0.033, 0.5); s.lineTo(0.028, 0.13); s.lineTo(-0.022, 0.13);
  const blade = new THREE.Mesh(new THREE.ExtrudeGeometry(s, { depth: 0.004, bevelEnabled: false }).rotateX(Math.PI / 2).translate(0, 0.002, 0), steel);
  const handle = new THREE.Mesh(new THREE.CylinderGeometry(0.016, 0.018, 0.14, 8).rotateX(Math.PI / 2).translate(0, 0, 0.07), grip);
  const guard = new THREE.Mesh(new THREE.BoxGeometry(0.07, 0.014, 0.012).translate(0.004, 0, 0.135), grip);
  blade.castShadow = handle.castShadow = true;
  g.add(blade, handle, guard); g.userData.steel = steel;
  return g;   // the grip's end at the origin, the blade along +z, the edge toward +x
}

/* ---------------- the pistol ---------------- */
function canvasTex(size, draw) { const c = document.createElement("canvas"); c.width = c.height = size; draw(c.getContext("2d"), size); const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t; }
function rounded(w, h, r) {
  const s = new THREE.Shape(), x = -w / 2, y = -h / 2;
  s.moveTo(x + r, y); s.lineTo(x + w - r, y); s.quadraticCurveTo(x + w, y, x + w, y + r); s.lineTo(x + w, y + h - r); s.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
  s.lineTo(x + r, y + h); s.quadraticCurveTo(x, y + h, x, y + h - r); s.lineTo(x, y + r); s.quadraticCurveTo(x, y, x + r, y); return s;
}
export function pistolModel() {
  const steel = new THREE.MeshStandardMaterial({ color: 0x2a2c30, metalness: 0.85, roughness: 0.36 });
  const poly = new THREE.MeshStandardMaterial({ color: 0x18191b, metalness: 0.05, roughness: 0.72 });
  const dark = new THREE.MeshStandardMaterial({ color: 0x050506, metalness: 0.3, roughness: 0.6 });
  const g = new THREE.Group(), add = (geo, m, x, y, z) => { const o = new THREE.Mesh(geo, m); o.position.set(x, y, z); o.castShadow = true; g.add(o); return o; };
  // slide: a rounded bar, the barrel axis along +z, grip origin at (0, 0, 0)
  add(new THREE.ExtrudeGeometry(rounded(0.027, 0.031, 0.005), { depth: 0.188, bevelEnabled: false }), steel, 0, 0.046, -0.034);
  for (let i = 0; i < 6; i++) add(new THREE.BoxGeometry(0.0285, 0.022, 0.0018), dark, 0, 0.048, -0.026 + i * 0.0045);     // rear serrations
  add(new THREE.BoxGeometry(0.004, 0.012, 0.034), dark, 0.0128, 0.052, 0.05);                                            // ejection port
  add(new THREE.CylinderGeometry(0.0056, 0.0056, 0.006, 12).rotateX(Math.PI / 2), dark, 0, 0.044, 0.155);               // muzzle bore
  add(new THREE.BoxGeometry(0.004, 0.006, 0.006), steel, 0, 0.064, 0.145);                                              // front sight
  add(new THREE.BoxGeometry(0.018, 0.006, 0.006), steel, 0, 0.064, -0.026);                                             // rear sight
  // frame and dust cover, with a light rail
  add(new THREE.ExtrudeGeometry(rounded(0.025, 0.017, 0.004), { depth: 0.14, bevelEnabled: false }), poly, 0, 0.023, 0.006);
  for (let i = 0; i < 3; i++) add(new THREE.BoxGeometry(0.026, 0.003, 0.004), poly, 0, 0.013, 0.1 + i * 0.012);
  // grip: a raked side profile, extruded across the width
  const gp = new THREE.Shape(); gp.moveTo(0.03, 0.017); gp.lineTo(-0.028, 0.03); gp.quadraticCurveTo(-0.04, 0.026, -0.042, 0.012);
  gp.lineTo(-0.064, -0.082); gp.quadraticCurveTo(-0.062, -0.094, -0.05, -0.095); gp.lineTo(-0.012, -0.095); gp.quadraticCurveTo(-0.004, -0.094, -0.006, -0.084);
  gp.quadraticCurveTo(0.002, -0.06, -0.004, -0.045); gp.quadraticCurveTo(0.004, -0.03, 0.0, -0.018); gp.lineTo(0.008, 0.006); gp.lineTo(0.03, 0.006);
  const grip = new THREE.ExtrudeGeometry(gp, { depth: 0.024, bevelEnabled: true, bevelSize: 0.0025, bevelThickness: 0.0025, bevelSegments: 2, curveSegments: 6 });
  grip.rotateY(-Math.PI / 2).translate(0.012, 0, 0);
  add(grip, poly, 0, 0, 0);
  add(new THREE.BoxGeometry(0.0285, 0.05, 0.022).rotateX(0.33), dark, 0, -0.035, -0.036);                               // stippled panel
  // trigger guard and trigger
  add(new THREE.BoxGeometry(0.008, 0.004, 0.046), poly, 0, -0.012, 0.03);
  add(new THREE.BoxGeometry(0.008, 0.024, 0.004).rotateX(-0.25), poly, 0, 0.0, 0.054);
  add(new THREE.BoxGeometry(0.004, 0.017, 0.004).rotateX(0.3), steel, 0, 0.002, 0.022);
  g.userData.muzzle = new THREE.Vector3(0, 0.046, 0.16);
  g.userData.port = new THREE.Vector3(0.016, 0.055, 0.05);
  g.userData.slide = g.children[0];
  return g;
}

/* A pump shotgun, original, about a metre long. Origin at the grip, barrel along +z.
   userData: muzzle, port, butt (where it meets the shoulder), grip and pump (where the hands go), pumpMesh */
export function shotgunModel() {
  const steel = new THREE.MeshStandardMaterial({ color: 0x24262a, metalness: 0.85, roughness: 0.4 });
  const wood = new THREE.MeshStandardMaterial({ color: 0x5a3720, metalness: 0.0, roughness: 0.6 });
  const dark = new THREE.MeshStandardMaterial({ color: 0x08080a, metalness: 0.3, roughness: 0.6 });
  const g = new THREE.Group(), add = (geo, m, x, y, z, parent) => { const o = new THREE.Mesh(geo, m); o.position.set(x, y, z); o.castShadow = true; (parent || g).add(o); return o; };
  const cyl = (r, l) => new THREE.CylinderGeometry(r, r, l, 14).rotateX(Math.PI / 2);
  add(new THREE.ExtrudeGeometry(rounded(0.034, 0.06, 0.008), { depth: 0.24, bevelEnabled: false }), steel, 0, 0.035, -0.06);   // receiver
  add(new THREE.BoxGeometry(0.004, 0.022, 0.06), dark, 0.0172, 0.045, 0.06);                                                   // ejection port
  add(cyl(0.0105, 0.5), steel, 0, 0.052, 0.43);                                                                                  // barrel
  add(cyl(0.0068, 0.012), dark, 0, 0.052, 0.677);                                                                                // bore
  add(cyl(0.0095, 0.4), steel, 0, 0.022, 0.38);                                                                                  // magazine tube
  add(new THREE.SphereGeometry(0.004, 8, 6), new THREE.MeshStandardMaterial({ color: 0xd9c27a, metalness: 0.6, roughness: 0.3 }), 0, 0.066, 0.66);   // bead sight
  const pump = new THREE.Group(); g.add(pump);
  add(new THREE.ExtrudeGeometry(rounded(0.04, 0.036, 0.012), { depth: 0.17, bevelEnabled: false }), wood, 0, 0.028, 0.22, pump);   // fore-end
  for (let i = 0; i < 6; i++) add(new THREE.BoxGeometry(0.041, 0.004, 0.006), dark, 0, 0.012, 0.24 + i * 0.024, pump);
  // stock: a dropped side profile, extruded across
  const sp = new THREE.Shape(); sp.moveTo(-0.055, 0.06); sp.lineTo(-0.4, 0.03); sp.lineTo(-0.405, -0.09); sp.quadraticCurveTo(-0.3, -0.08, -0.14, -0.03);
  sp.quadraticCurveTo(-0.085, -0.06, -0.06, -0.075); sp.lineTo(-0.03, -0.07); sp.quadraticCurveTo(-0.045, -0.02, -0.03, 0.01); sp.lineTo(-0.055, 0.01);
  const stock = new THREE.ExtrudeGeometry(sp, { depth: 0.036, bevelEnabled: true, bevelSize: 0.004, bevelThickness: 0.004, bevelSegments: 2, curveSegments: 8 });
  stock.rotateY(-Math.PI / 2).translate(0.018, 0, 0); add(stock, wood, 0, 0, 0);
  add(new THREE.BoxGeometry(0.044, 0.125, 0.014), dark, 0, -0.03, -0.405);                                                    // butt pad
  add(new THREE.BoxGeometry(0.008, 0.004, 0.06), steel, 0, -0.008, 0.025); add(new THREE.BoxGeometry(0.008, 0.026, 0.004), steel, 0, 0.004, 0.055);   // guard
  add(new THREE.BoxGeometry(0.004, 0.02, 0.004).rotateX(0.3), steel, 0, 0.012, 0.03);                                          // trigger
  g.userData = { muzzle: new THREE.Vector3(0, 0.052, 0.69), port: new THREE.Vector3(0.022, 0.045, 0.06), butt: new THREE.Vector3(0, -0.01, -0.41),
    grip: new THREE.Vector3(0, -0.035, -0.045), pump: new THREE.Vector3(0, 0.0, 0.31), pumpMesh: pump };
  return g;
}

/* ---------------- confetti mode: the toys (Settings > Gore > Confetti) ----------------
   Same origins, axes and hand points as the real ones, so every pose and aim works unchanged. */
const plastic = (c) => new THREE.MeshLambertMaterial({ color: c });
function toyBox(g, w, h, d, m, x, y, z, rx = 0) { const o = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), m); o.position.set(x, y, z); o.rotation.x = rx; o.castShadow = true; g.add(o); return o; }
function toyCyl(g, r0, r1, l, m, x, y, z, seg = 10) { const o = new THREE.Mesh(new THREE.CylinderGeometry(r0, r1, l, seg).rotateX(Math.PI / 2), m); o.position.set(x, y, z); o.castShadow = true; g.add(o); return o; }
// water pistol: orange body, a teal tank on top, a yellow trigger, a little nozzle
export function waterPistolModel() {
  const g = new THREE.Group(), body = plastic(0xff7a1a), tank = plastic(0x22c4d8), yel = plastic(0xffd23f);
  const slide = toyBox(g, 0.034, 0.036, 0.17, body, 0, 0.046, 0.05);
  toyBox(g, 0.028, 0.03, 0.1, tank, 0, 0.078, 0.03);
  toyCyl(g, 0.008, 0.01, 0.04, yel, 0, 0.046, 0.15);
  toyBox(g, 0.03, 0.1, 0.04, body, 0, -0.03, -0.02, 0.3);
  toyBox(g, 0.008, 0.026, 0.008, yel, 0, 0.004, 0.03, -0.3);
  g.userData.muzzle = new THREE.Vector3(0, 0.046, 0.175); g.userData.port = new THREE.Vector3(0, 0.08, 0.03); g.userData.slide = slide;
  return g;
}
// super soaker: a long neon body, a big orange tank on top, a pump fore-end
export function soakerModel() {
  const g = new THREE.Group(), body = plastic(0x6cff3a), tank = plastic(0xff8a1a), pur = plastic(0x8a3cff), yel = plastic(0xffd23f);
  toyBox(g, 0.05, 0.07, 0.5, body, 0, 0.035, 0.15);
  toyCyl(g, 0.055, 0.055, 0.3, tank, 0, 0.11, 0.08, 12);
  toyCyl(g, 0.012, 0.016, 0.16, yel, 0, 0.04, 0.47);
  toyBox(g, 0.045, 0.12, 0.05, pur, 0, -0.04, -0.03, 0.25);
  toyBox(g, 0.05, 0.08, 0.2, body, 0, -0.005, -0.25);
  const pump = new THREE.Group(); g.add(pump); toyBox(pump, 0.058, 0.05, 0.13, pur, 0, 0.0, 0.31);
  g.userData = { muzzle: new THREE.Vector3(0, 0.04, 0.56), port: new THREE.Vector3(0, 0.16, 0.08), butt: new THREE.Vector3(0, -0.01, -0.35),
    grip: new THREE.Vector3(0, -0.035, -0.045), pump: new THREE.Vector3(0, 0.0, 0.31), pumpMesh: pump };
  return g;
}
// Tung Tung Sahur: a wooden log with a face, swung like a bat (knob at the origin, along +z)
export function tungModel() {
  const g = new THREE.Group(), wood = plastic(0xb07a44), dark = plastic(0x5a3a20), white = new THREE.MeshBasicMaterial({ color: 0xffffff }), black = new THREE.MeshBasicMaterial({ color: 0x111111 });
  toyCyl(g, 0.05, 0.06, 0.62, wood, 0, 0, 0.42);
  toyCyl(g, 0.02, 0.022, 0.16, dark, 0, 0, 0.06);
  for (let i = 0; i < 4; i++) toyCyl(g, 0.061, 0.061, 0.008, dark, 0, 0, 0.18 + i * 0.13);   // the grain rings
  // the face, looking up the swing
  for (const x of [-0.022, 0.022]) { const e = new THREE.Mesh(new THREE.SphereGeometry(0.014, 8, 6), white); e.position.set(x, 0.055, 0.62); g.add(e); const p = new THREE.Mesh(new THREE.SphereGeometry(0.007, 6, 4), black); p.position.set(x, 0.067, 0.625); g.add(p); }
  const mouth = new THREE.Mesh(new THREE.BoxGeometry(0.035, 0.006, 0.01), black); mouth.position.set(0, 0.058, 0.56); g.add(mouth);
  for (const x of [-0.065, 0.065]) { const arm = toyCyl(g, 0.008, 0.008, 0.09, dark, x, 0, 0.5); arm.rotation.y = x > 0 ? 0.8 : -0.8; }
  return g;
}
// a sheet of paper (it replaces the machete): A4, gently curled, blade along +z, edge toward +x
export function paperModel() {
  const g = new THREE.Group(), c = document.createElement("canvas"); c.width = 32; c.height = 48; const x = c.getContext("2d");
  x.fillStyle = "#fbfaf4"; x.fillRect(0, 0, 32, 48); x.fillStyle = "#9cc0e8"; for (let y = 6; y < 48; y += 4) x.fillRect(0, y, 32, 1); x.fillStyle = "#e88"; x.fillRect(5, 0, 1, 48);
  const t = new THREE.CanvasTexture(c); t.magFilter = THREE.NearestFilter; t.colorSpace = THREE.SRGBColorSpace;
  const m = new THREE.MeshLambertMaterial({ map: t, side: THREE.DoubleSide });
  for (const [x0, ry] of [[-0.05, 0.12], [0.05, -0.12]]) { const o = new THREE.Mesh(new THREE.PlaneGeometry(0.105, 0.42).rotateX(-Math.PI / 2).translate(x0, 0, 0.3), m); o.rotation.z = ry; g.add(o); }
  const grip = toyBox(g, 0.03, 0.03, 0.1, plastic(0xffd23f), 0, 0, 0.06);
  g.userData.steel = null; return g;
}
export const FUN_NAMES = { pistol: "Water Pistol", shotgun: "Super Soaker", melee: "Tung Tung Sahur", machete: "Paper" };

/* ---------------- effects ---------------- */
const flashTex = () => canvasTex(128, (c, s) => {
  const r = s / 2, grd = c.createRadialGradient(r, r, 0, r, r, r);
  grd.addColorStop(0, "rgba(255,250,225,1)"); grd.addColorStop(0.18, "rgba(255,214,120,.95)"); grd.addColorStop(0.5, "rgba(255,140,40,.35)"); grd.addColorStop(1, "rgba(255,90,0,0)");
  c.fillStyle = grd; c.beginPath();
  for (let i = 0; i < 14; i++) { const a = i / 14 * Math.PI * 2, rr = i % 2 ? r * 0.32 : r * (0.75 + Math.random() * 0.25); c.lineTo(r + Math.cos(a) * rr, r + Math.sin(a) * rr); }
  c.fill();
});
const puffTex = () => canvasTex(64, (c, s) => {
  const r = s / 2;
  for (let i = 0; i < 9; i++) { const x = r + (Math.random() - 0.5) * r * 0.7, y = r + (Math.random() - 0.5) * r * 0.7, rr = r * (0.35 + Math.random() * 0.3), g = c.createRadialGradient(x, y, 0, x, y, rr); g.addColorStop(0, "rgba(255,255,255,.55)"); g.addColorStop(1, "rgba(255,255,255,0)"); c.fillStyle = g; c.fillRect(0, 0, s, s); }
});
const holeTex = () => canvasTex(64, (c, s) => {
  const r = s / 2;
  let g = c.createRadialGradient(r, r, 0, r, r, r); g.addColorStop(0, "rgba(20,18,16,.75)"); g.addColorStop(0.4, "rgba(60,56,50,.35)"); g.addColorStop(1, "rgba(60,56,50,0)");
  c.fillStyle = g; c.fillRect(0, 0, s, s);
  for (let i = 0; i < 7; i++) { const a = Math.random() * 6.28, l = r * (0.4 + Math.random() * 0.4); c.strokeStyle = "rgba(25,22,20,.45)"; c.lineWidth = 1; c.beginPath(); c.moveTo(r, r); c.lineTo(r + Math.cos(a) * l, r + Math.sin(a) * l); c.stroke(); }
  g = c.createRadialGradient(r, r, 0, r, r, r * 0.18); g.addColorStop(0, "rgba(0,0,0,1)"); g.addColorStop(1, "rgba(5,5,5,.9)"); c.fillStyle = g; c.beginPath(); c.arc(r, r, r * 0.16, 0, 6.29); c.fill();
});

class Fx {
  constructor(scene) {
    this.scene = scene;
    // smoke and dust: a small pool of soft sprites
    const pt = puffTex();
    this.puffs = Array.from({ length: 14 }, () => {
      const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: pt, transparent: true, depthWrite: false, opacity: 0 }));
      s.visible = false; scene.add(s); return { s, life: 0, max: 1, v: new THREE.Vector3(), grow: 1, a: 0.4 };
    });
    this.pi = 0;
    // sparks and debris
    const N = 120; this.N = N; this.sp = []; this.si = 0;
    const geo = new THREE.BufferGeometry(); geo.setAttribute("position", new THREE.BufferAttribute(new Float32Array(N * 3).fill(-999), 3));
    geo.setAttribute("color", new THREE.BufferAttribute(new Float32Array(N * 3), 3));
    this.points = new THREE.Points(geo, new THREE.PointsMaterial({ size: 0.035, vertexColors: true, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending }));
    this.points.frustumCulled = false; scene.add(this.points);
    for (let i = 0; i < N; i++) this.sp.push({ p: new THREE.Vector3(0, -999, 0), v: new THREE.Vector3(), life: 0, c: new THREE.Color() });
    // bullet holes
    this.holes = new THREE.InstancedMesh(new THREE.PlaneGeometry(0.075, 0.075), new THREE.MeshStandardMaterial({ map: holeTex(), transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, roughness: 1 }), 48);
    this.holes.count = 0; this.hi = 0; this.holes.frustumCulled = false; scene.add(this.holes);
    // brass
    this.brass = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.0047, 0.0047, 0.019, 7), new THREE.MeshStandardMaterial({ color: 0xc9a14a, metalness: 0.9, roughness: 0.3 }), 16);
    this.brass.count = 0; this.bi = 0; this.brass.frustumCulled = false; this.brass.castShadow = false; scene.add(this.brass);
    // shotgun hulls: red plastic, brass base
    this.hulls = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.0105, 0.0105, 0.068, 9), new THREE.MeshStandardMaterial({ color: 0x9c1f1a, metalness: 0.1, roughness: 0.55 }), 12);
    this.hulls.count = 0; this.hi2 = 0; this.hulls.frustumCulled = false; scene.add(this.hulls);
    this.shells = []; this.hullS = []; this.m = new THREE.Matrix4(); this.q = new THREE.Quaternion(); this.e = new THREE.Euler(); this.one = new THREE.Vector3(1, 1, 1);
  }
  snapshotNear(x, z, r) {
    const p = new THREE.Vector3(), out = [];
    for (let i = 0; i < this.holes.count; i++) {
      this.holes.getMatrixAt(i, this.m); p.setFromMatrixPosition(this.m);
      const e = this.m.elements, sc = Math.hypot(e[0], e[1], e[2]);
      if (sc > 1e-4 && Math.hypot(p.x - x, p.z - z) < r) out.push(this.m.clone());
    }
    return out;
  }
  restore(list) { for (const m of list) { this.holes.setMatrixAt(this.hi % 48, m); this.hi++; } this.holes.count = Math.min(48, this.hi); this.holes.instanceMatrix.needsUpdate = true; }
  clearNear(x, z, r) {
    const p = new THREE.Vector3(), zero = new THREE.Matrix4().makeScale(0, 0, 0);
    for (const im of [this.holes, this.brass, this.hulls]) { for (let i = 0; i < im.count; i++) { im.getMatrixAt(i, this.m); p.setFromMatrixPosition(this.m); if (Math.hypot(p.x - x, p.z - z) < r) im.setMatrixAt(i, zero); } im.instanceMatrix.needsUpdate = true; }
    for (const list of [this.shells, this.hullS]) for (const s of list) if (s && s.p && Math.hypot(s.p.x - x, s.p.z - z) < r) { s.rest = true; s.p.set(0, -999, 0); }
  }
  puff(pos, vel, size, life, color, alpha) {
    const P = this.puffs[this.pi++ % this.puffs.length];
    P.s.position.copy(pos); P.v.copy(vel); P.life = 0; P.max = life; P.grow = size; P.a = alpha; P.s.visible = true;
    P.s.material.color.set(color); P.s.material.rotation = Math.random() * 6.28; P.s.scale.setScalar(size * 0.3);
  }
  sparks(pos, n, dir, speed, color, life) {
    for (let i = 0; i < n; i++) {
      const s = this.sp[this.si++ % this.N];
      s.p.copy(pos); s.v.set(Math.random() - 0.5, Math.random() - 0.3, Math.random() - 0.5).multiplyScalar(speed).addScaledVector(dir, speed * 0.8);
      s.life = life * (0.5 + Math.random() * 0.5); s.c.set(color);
    }
  }
  hole(pos, n) {
    this.q.setFromUnitVectors(new THREE.Vector3(0, 0, 1), n); this.e.set(0, 0, Math.random() * 6.28); this.q.multiply(new THREE.Quaternion().setFromEuler(this.e));
    const p = pos.clone().addScaledVector(n, 0.02), s = 0.7 + Math.random() * 0.6;
    this.m.compose(p, this.q, new THREE.Vector3(s, s, s)); this.holes.setMatrixAt(this.hi % 48, this.m); this.hi++;
    this.holes.count = Math.min(48, this.hi); this.holes.instanceMatrix.needsUpdate = true;
  }
  shell(pos, vel, kind) {
    const hull = kind === "hull", list = hull ? this.hullS : this.shells, n = hull ? 12 : 16, idx = (hull ? this.hi2 : this.bi) % n;
    const s = list[idx] || (list[idx] = { p: new THREE.Vector3(), v: new THREE.Vector3(), r: new THREE.Euler(), w: new THREE.Vector3(), rest: false, bounced: 0 });
    s.p.copy(pos); s.v.copy(vel); s.r.set(Math.random() * 6, Math.random() * 6, 0); s.w.set(20 + Math.random() * 20, 10, Math.random() * 10); s.rest = false; s.bounced = 0; s.i = idx;
    s.kind = hull ? "hull" : "brass"; s.mesh = hull ? this.hulls : this.brass; s.r0 = hull ? 0.0105 : 0.0047;
    if (hull) { this.hi2++; this.hulls.count = Math.min(12, this.hi2); } else { this.bi++; this.brass.count = Math.min(16, this.bi); }
  }
  update(dt, world, onTink) {
    for (const P of this.puffs) {
      if (!P.s.visible) continue;
      P.life += dt; const k = P.life / P.max;
      if (k >= 1) { P.s.visible = false; continue; }
      P.s.position.addScaledVector(P.v, dt); P.v.multiplyScalar(1 - dt * 1.5); P.v.y += dt * 0.15;
      P.s.scale.setScalar(P.grow * (0.3 + 0.7 * Math.sqrt(k))); P.s.material.opacity = P.a * (1 - k) * Math.min(1, k * 8);
    }
    let spDirty = false;
    const pa = this.points.geometry.attributes.position, ca = this.points.geometry.attributes.color;
    for (let i = 0; i < this.N; i++) {
      const s = this.sp[i];
      if (s.life > 0) {
        spDirty = true;
        s.life -= dt; s.v.y -= 9.8 * dt; s.p.addScaledVector(s.v, dt); if (s.life <= 0) s.p.y = -999;
        pa.setXYZ(i, s.p.x, s.p.y, s.p.z); const f = Math.max(0, Math.min(1, s.life * 6)); ca.setXYZ(i, s.c.r * f, s.c.g * f, s.c.b * f);
      }
    }
    if (spDirty) pa.needsUpdate = ca.needsUpdate = true;
    const stepShells = (arr) => {
      for (let i = 0; i < arr.length; i++) {
        const s = arr[i];
        if (!s || s.rest) continue; s.mesh.instanceMatrix.needsUpdate = true;
        s.v.y -= 9.8 * dt; s.p.addScaledVector(s.v, dt); s.r.x += s.w.x * dt; s.r.y += s.w.y * dt; s.r.z += s.w.z * dt;
        const g = world.heightAt(s.p.x, s.p.z) + s.r0;
        if (s.p.y < g) {
          s.p.y = g; if (s.v.y < -0.6 && onTink) onTink(Math.min(1, -s.v.y / 3), s.p, s.kind);
          s.v.y *= -0.35; s.v.x *= 0.5; s.v.z *= 0.5; s.w.multiplyScalar(0.5); s.bounced++;
          if (s.bounced > 3 || Math.abs(s.v.y) < 0.2) { s.rest = true; s.r.x = Math.PI / 2; }
        }
        this.q.setFromEuler(s.r); this.m.compose(s.p, this.q, this.one); s.mesh.setMatrixAt(s.i, this.m);
      }
    };
    stepShells(this.shells); stepShells(this.hullS);
  }
}

/* ---------------- tracing & 11-part skeletal hitboxes ---------------- */
const _s = new THREE.Vector3(), _u = new THREE.Vector3(), _w = new THREE.Vector3(), _hp = new THREE.Vector3();
const _pA = new THREE.Vector3(), _pB = new THREE.Vector3(), _pC = new THREE.Vector3(), _pD = new THREE.Vector3();
const _nrm = new THREE.Vector3(), _hitPt = new THREE.Vector3();
// how far along the ray (o + d*t, 0 <= t <= max) it passes within r of the segment a-b; writes surface normal into outN if hit
function rayCapsule(o, d, max, a, b, r, outN) {
  _u.copy(b).sub(a); _w.copy(o).sub(a);
  const A = d.dot(d), B = d.dot(_u), C = Math.max(1e-8, _u.dot(_u)), D = d.dot(_w), E = _u.dot(_w), den = A * C - B * B;
  let t = den > 1e-9 ? (B * E - C * D) / den : 0, s;
  t = THREE.MathUtils.clamp(t, 0, max); s = THREE.MathUtils.clamp((B * t + E) / C, 0, 1);
  t = THREE.MathUtils.clamp((B * s - D) / A, 0, max);
  _s.copy(o).addScaledVector(d, t); _hp.copy(a).addScaledVector(_u, s);
  const distSq = _s.distanceToSquared(_hp);
  if (distSq >= r * r) return Infinity;
  const hitT = Math.max(0, t - Math.sqrt(r * r - distSq));
  if (outN) {
    _hitPt.copy(o).addScaledVector(d, hitT);
    outN.copy(_hitPt).sub(_hp);
    if (outN.lengthSq() < 1e-8) outN.copy(d).negate(); else outN.normalize();
  }
  return hitT;
}
function raySphere(o, d, max, c, r, outN) {
  _w.copy(o).sub(c); const b = _w.dot(d), cc = _w.dot(_w) - r * r, disc = b * b - cc;
  if (disc < 0) return Infinity;
  const t = -b - Math.sqrt(disc);
  if (t < 0 || t > max) return Infinity;
  if (outN) {
    _hitPt.copy(o).addScaledVector(d, t);
    outN.copy(_hitPt).sub(c);
    if (outN.lengthSq() < 1e-8) outN.copy(d).negate(); else outN.normalize();
  }
  return t;
}

// 12-part skeletal hitbox test against live bones (works standing, limping, writhing, or ragdolled)
const _hDir = new THREE.Vector3(), _hTop = new THREE.Vector3();
export function tracePed(o, d, max, pd) {
  const g = pd.h.group;
  const bp = pd.rag ? pd.rag.p[0] : g.position;
  if (Math.abs(bp.x - o.x) > max + 2.6 || Math.abs(bp.z - o.z) > max + 2.6) return null;
  // broadphase bounding sphere around hips/body center
  _pA.set(bp.x, bp.y + (pd.rag ? 0.2 : 0.95), bp.z);
  if (raySphere(o, d, max, _pA, 1.65) === Infinity) {
    // if ray origin is inside the broadphase sphere, still test bones!
    if (o.distanceToSquared(_pA) > 1.65 * 1.65) return null;
  }
  const B = pd.B || (pd.B = findBones(g));
  if (!B) return null;
  // ensure bone world matrices are 100% up-to-date (zero 1-frame lag on moving/sprinting/ragdolled peds)
  g.updateMatrixWorld(true);

  let best = max, zone = null, bone = null, head = false;
  const bestN = _pD.set(0, 1, 0);
  let headT = Infinity;
  const headN = new THREE.Vector3(0, 1, 0);

  const testCap = (bA, bB, r, z, hitBone) => {
    wpos(bA, _pA); wpos(bB, _pB);
    const t = rayCapsule(o, d, best, _pA, _pB, r, _nrm);
    if (t < best) { best = t; zone = z; bone = hitBone; head = false; bestN.copy(_nrm); }
  };

  // 1. Head capsule from jaw (B.head + 0.03) to crown (B.head + 0.18), r = 0.135m:
  // covers full chin, face, forehead, temples & skull cleanly whether standing, crouching, or lying flat!
  if (!pd.headless && B.head && B.neck) {
    wpos(B.neck, _pA); wpos(B.head, _pB);
    _hDir.copy(_pB).sub(_pA);
    if (_hDir.lengthSq() < 1e-6) _hDir.set(0, 1, 0); else _hDir.normalize();
    _pA.copy(_pB).addScaledVector(_hDir, 0.025);
    _hTop.copy(_pB).addScaledVector(_hDir, 0.165);
    const th = rayCapsule(o, d, best, _pA, _hTop, 0.135, _nrm);
    if (th < best) { headT = th; headN.copy(_nrm); best = th; zone = "head"; bone = B.head; head = true; bestN.copy(_nrm); }
  }
  // 2. Neck, chest (spine->chest so top cap stops at collarbone & NEVER steals jaw/face headshots!), shoulders, pelvis
  testCap(B.chest, B.neck, 0.088, "neck", B.neck);
  testCap(B.spine, B.chest, 0.185, "chest", B.chest);
  testCap(B.armL[0], B.armR[0], 0.115, "chest", B.chest);
  testCap(B.hips, B.spine, 0.175, "pelvis", B.hips);
  // 3. Arms (upper + forearm each side)
  testCap(B.armL[0], B.armL[1], 0.095, "armL", B.armL[0]);
  testCap(B.armL[1], B.armL[2], 0.082, "armL", B.armL[1]);
  testCap(B.armR[0], B.armR[1], 0.095, "armR", B.armR[0]);
  testCap(B.armR[1], B.armR[2], 0.082, "armR", B.armR[1]);
  // 4. Legs (thigh + shin each side)
  testCap(B.legL[0], B.legL[1], 0.125, "legL", B.legL[0]);
  testCap(B.legL[1], B.legL[2], 0.105, "legL", B.legL[1]);
  testCap(B.legR[0], B.legR[1], 0.125, "legR", B.legR[0]);
  testCap(B.legR[1], B.legR[2], 0.105, "legR", B.legR[1]);

  // Headshot priority: if the ray hit the head AND grazed a shoulder/collar/arm within 0.22m in front, head wins!
  if (headT < Infinity && !head && headT - best < 0.22) {
    best = headT; zone = "head"; bone = B.head; head = true; bestN.copy(headN);
  }

  if (!zone) return null;
  return { t: best, zone, bone, head, normal: bestN.clone() };
}

const ZONE_DMG = { head: 10, neck: 1.65, chest: 1.0, pelvis: 0.9, armL: 0.45, armR: 0.45, legL: 0.5, legR: 0.5 };

// a shot and a blow, as everyone else sees them: the one who fired has already seen their own (sim/shared.js)
const seen = { at: (H) => H.player.pos, predicted: true, reach: 220 };
const SHOT = cues.cue("gun.shot", (H, id, hits) => { if (cues.replaying && H && H.arsenal) H.arsenal.showShot(id, hits); }, seen);
const SWING = cues.cue("melee.swing", (H, how) => { if (cues.replaying && H && H.arsenal) H.arsenal.showSwing(how); }, { ...seen, reach: 60 });
const RELOAD = cues.cue("gun.reload", (H, secs) => { if (cues.replaying && H && H.arsenal) H.arsenal.reloading = secs; }, { ...seen, reach: 60 });
export class Arsenal {
  constructor({ scene, camera, world, player, rig, hud, peds, sfx, onShot }) {
    Object.assign(this, { scene, camera, world, player, rig, hud, peds, sfx: sfx || {}, onShot });
    this.owner = { player, arsenal: this };   // whoever's holding them (online: the player's own entity)
    this.B = player.model ? findBones(player.model) : null;
    const load = (w) => Object.assign({ ammo: w.mag, left: w.reserve }, w);
    this.slots = [null, load(WEAPONS.pistol), load(WEAPONS.shotgun), load(WEAPONS.melee), load(WEAPONS.machete)];
    this.bat = batModel(); this.bat.visible = false; scene.add(this.bat);
    this.blade = macheteModel(); this.blade.visible = false; scene.add(this.blade); this.bloody = 0;
    this.atk = null; this.combo = 0; this.lastEnd = -9; this.queued = false; this.guardT = 0; this.grab = null; this.fh = { on: false, t: 0, kicked: false }; this.gw = 0; this.hitStop = 0; this.clock = 0;
    this.cur = 0; this.aim = 0; this.quick = 0; this.cool = 0; this.reloading = 0; this.bloom = 0; this.kick = 0; this.pending = false; this.held = 0;
    this.latch = false; this.press = {}; this.assist = null; this.lock = null; this.lockReleased = false;
    this.aimMode = "partial"; this.aimStrength = 0.8; this.aimZone = "chest";
    this.pumpT = 0; this.timeScale = 1; this.wheelOpen = false; this.wv = new THREE.Vector2(); this.wsel = 0;
    // one model per weapon, each with its own muzzle flash
    const ft = flashTex(), fm = new THREE.MeshBasicMaterial({ map: ft, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide, toneMapped: false });
    this.models = {};
    for (const [id, make, size] of [["pistol", pistolModel, 1], ["shotgun", shotgunModel, 1.9]]) {
      const m = make(); m.visible = false; scene.add(m);
      const fl = new THREE.Group(); fl.position.copy(m.userData.muzzle).add(new THREE.Vector3(0, 0, 0.065 * size));
      for (const r of [0, Math.PI / 2]) { const q = new THREE.Mesh(new THREE.PlaneGeometry(0.075 * size, 0.16 * size), fm); q.rotation.order = "ZYX"; q.rotation.set(Math.PI / 2, 0, r); fl.add(q); }
      const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: ft, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false }));
      sp.scale.setScalar(0.13 * size); fl.add(sp); fl.visible = false; m.add(fl); m.userData.flash = fl;
      this.models[id] = m;
    }
    this.flashT = 0;
    // confetti mode's toys, built up front and swapped in by setFun()
    this.realModels = this.models; this.funModels = {};
    for (const [id, make] of [["pistol", waterPistolModel], ["shotgun", soakerModel]]) { const m = make(); m.visible = false; scene.add(m); m.userData.flash = new THREE.Group(); m.add(m.userData.flash); this.funModels[id] = m; }
    this.realBat = this.bat; this.realBlade = this.blade;
    this.funBat = tungModel(); this.funBat.visible = false; scene.add(this.funBat);
    this.funBlade = paperModel(); this.funBlade.visible = false; scene.add(this.funBlade);
    this.fun = false;
    // the sounds go through here: in confetti mode the guns squirt, the log goes "tung", the paper rustles
    const S = this.sfx || {}, call = (k, ...a) => S[k] && S[k](...a);
    this._sfx = S;
    this._funSfx = new Proxy(S, { get: (t, k) => ({
      shot: (d, p) => call("squirt", d, p), boom: (d, p) => call("soak", d, p), pump: () => call("plasticPump"), reload: () => call("refill"), shellIn: () => call("plasticPump"), shell: () => {},
      swing: (kind, d) => (kind === "bat" && this.weapon && this.weapon.blade ? call("paper", false, d) : call("swing", kind, d)),
      punch: (kind, d) => (kind === "bat" ? (this.weapon && this.weapon.blade ? call("paper", true, d) : call("tung", d)) : call("punch", kind, d)),
      impact: (kind, d, p) => (kind === "flesh" ? call("party", d, p) : call("splash", d, p))
    })[k] || t[k] });
    delete this.sfx; Object.defineProperty(this, "sfx", { get: () => (this.fun ? this._funSfx : this._sfx), configurable: true });
    this.fx = new Fx(scene);
    this.target = new THREE.Vector3(); this.aimDir = new THREE.Vector3(0, 0, 1); this.over = null;
    player.afterPose = (dt) => this.pose(dt);
    this.on = null;   // events for key tips: equip:<id>, aim, empty, wheel
    this.hudSync();
  }
  emit(e) { if (this.on) this.on(e); }
  // Settings > Gore > Confetti: the PG arsenal (models, names, sounds, water instead of muzzle flash and bullet holes)
  setFun(on) {
    on = !!on; if (on === this.fun) return;
    for (const m of Object.values(this.models)) m.visible = false;
    this.bat.visible = false; this.blade.visible = false;
    this.fun = on;
    this.models = on ? this.funModels : this.realModels;
    this.bat = on ? this.funBat : this.realBat; this.blade = on ? this.funBlade : this.realBlade;
    for (const w of this.slots) if (w) w.name = on ? FUN_NAMES[w.id] || WEAPONS[w.id].name : WEAPONS[w.id].name;
    if (this.hud.root) this.hud.root.classList.toggle("fun", on);
    this.hudSync();
  }
  get weapon() { return this.slots[this.cur]; }
  get gun() { const w = this.weapon; return w ? this.models[w.id] : null; }
  equip(i) {
    if (i === this.cur || i < 0 || i >= this.slots.length) return;
    for (const m of Object.values(this.models)) m.visible = false;
    this.cur = i; this.reloading = 0; this.pending = false; this.latch = false; this.pumpT = 0;
    if (this.weapon && this.sfx.draw) this.sfx.draw();
    if (this.weapon) this.emit("equip:" + this.weapon.id);
    this.hudSync();
  }
  equipId(id) { const i = this.slots.findIndex((w) => (w ? w.id : null) === id); if (i >= 0) this.equip(i); }
  // someone wrestled a gun off you (gunpoint.js): the slot's empty until you pick it back up
  lose(id) {
    const i = this.slots.findIndex((w) => w && w.id === id); if (i < 0) return null;
    const w = this.slots[i]; (this.lost || (this.lost = {}))[id] = { i, w };
    if (this.cur === i) this.equip(0);
    this.slots[i] = null; for (const m of Object.values(this.models)) m.visible = false; this.hudSync();
    return w;
  }
  regain(id, quiet) {
    const l = this.lost && this.lost[id]; if (!l) return null; delete this.lost[id];
    this.slots[l.i] = l.w; if (!quiet) this.equip(l.i); this.hudSync();
    return l.w;
  }
  startReload() {
    const w = this.weapon; if (!w || this.reloading > 0 || w.ammo === w.mag || w.left <= 0) return;
    this.reloading = w.perShell ? w.reload + 0.15 : w.reload; RELOAD(this.owner, this.reloading);
    if (!w.perShell && this.sfx.reload) this.sfx.reload();
  }
  hudSync() { const w = this.weapon; if (this.hud.weapon) this.hud.weapon(w ? { id: w.id, name: w.name, ammo: w.ammo, left: w.left, melee: !!w.melee, reloading: this.reloading > 0 } : null); }

  // tap = toggle, hold = while held (so a trackpad's two-finger click or Q locks the aim on)
  // aims from the moment it's pressed; let go quickly and the aim stays (or, if it was locked, comes off)
  tapHold(input, code, dt) {
    const d = input.down(code), p = this.press[code] || (this.press[code] = { t: 0, was: false, from: false });
    if (d && !p.was) { p.t = 0; p.from = this.latch; this.latch = false; }
    if (d) p.t += dt;
    if (!d && p.was) this.latch = p.t < 0.25 ? !p.from : false;
    p.was = d; return d;
  }

  // called whenever weapons are suspended (driving, down, cutscenes, talking, unlocked)
  suspend(hideMesh = false) {
    if (this.wheelOpen) { this.wheelOpen = false; if (this.hud.wheel) this.hud.wheel(false, this.wsel, this.slots.filter(Boolean)); }
    this.timeScale = 1; this.hitStop = 0; this.pending = false; this.latch = false; this.quick = 0; this.aim = 0; this.atk = null; this.queued = false;
    if (this.grab) this.endGrab("free");
    if (this.fh) this.fh.on = false;
    this.lock = null; this.assist = null; this.lockReleased = false;
    if (this.rig) { this.rig.aim = 0; this.rig.slow = 1; }
    if (this.hud.reticle) this.hud.reticle(0, 0, false);
    this.hideMeshes = !!hideMesh;
    if (hideMesh) {
      for (const m of Object.values(this.models)) { m.visible = false; if (m.userData && m.userData.flash) m.userData.flash.visible = false; }
      if (this.bat) this.bat.visible = false;
      if (this.blade) this.blade.visible = false;
    }
  }

  update(dt, input) {
    this.hideMeshes = false;
    this.wheel(dt, input);
    if (input.hit("Digit1")) this.equip(0);
    if (input.hit("Digit2")) this.equip(1);
    if (input.hit("Digit3")) this.equip(2);
    if (input.hit("Digit4")) this.equip(3);
    if (input.hit("Digit5")) this.equip(4);
    this.clock += dt;
    if (this.hitStop > 0) { this.hitStop -= dt; this.timeScale = 0.12; }   // a beat of hit-stop on a landed blow
    if (input.wheel && !this.wheelOpen) { this.equip((this.cur + Math.sign(input.wheel) + this.slots.length) % this.slots.length); input.wheel = 0; }
    const w0 = this.weapon, melee = !w0 || !!w0.melee, w = melee ? null : w0, armed = !!w;
    if (melee) this.meleeUpdate(dt, input); else { if (this.atk) { this.atk = null; this.queued = false; this.player.aimYaw = null; } if (this.grab) this.endGrab("free"); }
    this.quick = Math.max(0, this.quick - dt); this.cool = Math.max(0, this.cool - dt);
    const holdR = this.tapHold(input, "Mouse2", dt), holdQ = this.tapHold(input, "KeyQ", dt);
    if (!armed || (input.down("ShiftLeft", "ShiftRight") && this.player.speed > 3)) this.latch = false;   // sprinting drops the aim
    const wantAim = armed && !this.wheelOpen && (holdR || holdQ || this.latch || this.quick > 0);
    const wasAim = !!this.wasAim;
    if (wantAim && !wasAim) this.emit("aim");
    this.wasAim = wantAim;
    this.aim += ((wantAim ? 1 : 0) - this.aim) * Math.min(1, dt * (wantAim ? 12 : 8));
    if (this.aim < 0.002) this.aim = 0;
    this.rig.aim = this.aim;
    if (!this.atk && !this.grab) this.player.aimYaw = wantAim ? this.rig.yaw + Math.PI : null;

    // Rockstar-style adjustable lock-on aim (full / partial / free_assist / free)
    this.updateLock(dt, input, wantAim, wasAim);

    // where the reticle points (exclude already-dead corpses from reticle highlight & aim friction)
    this.camera.getWorldDirection(_dir); const hit = this.trace(this.camera.position, _dir, 180, false);
    this.target.copy(hit.point); this.over = hit.ped && this.aim > 0.5 ? hit.ped : null;
    this.rig.slow = this.aimMode === "free" ? 1 : this.lock ? 0.45 : this.over ? (this.aimMode === "free_assist" ? 0.72 : 0.55) : 1;
    // (how the person you're aiming at takes it, and the people around them, is peds.js: gunpoint)

    if (armed) {
      if (this.reloading > 0) {
        this.reloading -= dt;
        if (this.reloading <= 0) {
          if (w.perShell) {   // one shell at a time; keeps going until full, or you shoot
            w.ammo++; w.left--; if (this.sfx.shellIn) this.sfx.shellIn();
            this.reloading = w.ammo < w.mag && w.left > 0 ? w.reload : 0;
            if (!this.reloading) this.pumpT = 0.0001;
          } else { const n = Math.min(w.mag - w.ammo, w.left); w.ammo += n; w.left -= n; this.reloading = 0; }
          this.hudSync();
        }
      }
      if (input.hit("KeyR")) { this.startReload(); this.hudSync(); }
      // auto-reload: a beat after the last round, if there's anything left to load
      if (this.autoT > 0 && (this.autoT -= dt) <= 0 && w.ammo <= 0 && w.left > 0 && !(this.reloading > 0)) { this.startReload(); this.hudSync(); }
      const pull = input.hit("Mouse0") | input.hit("KeyE");
      if (pull && !this.wheelOpen) { this.quick = 1.1; if (this.aim > 0.7 && this.cool <= 0) this.fire(); else { this.pending = true; this.buffer = 0.14; } }   // a click just before the gun's ready isn't lost
      if (this.buffer > 0) this.buffer -= dt;
      if (this.pending && this.aim > 0.7 && this.cool <= 0) { this.pending = false; this.fire(); }
      else if (this.pending && this.aim > 0.7 && this.cool > 0 && !(this.buffer > 0)) this.pending = false;   // too early: dropped, not queued forever
      if (input.down("Mouse0", "KeyE")) this.quick = Math.max(this.quick, 0.6);
      // debug: the pistol on full auto (held down, it keeps going)
      if (this.rapid && w.id === "pistol" && input.down("Mouse0", "KeyE") && !this.wheelOpen && this.aim > 0.7) { if (w.ammo <= 0) w.ammo = w.mag; this.fire(); }
    }
    // the pump: back, then forward; the spent hull flies out at the back of the stroke
    if (this.pumpT > 0) {
      const t0 = this.pumpT; this.pumpT += dt;
      if (t0 < 0.12 && this.pumpT >= 0.12 && this.sfx.pump) this.sfx.pump();
      if (t0 < 0.27 && this.pumpT >= 0.27 && this.gun && this.weapon && this.weapon.id === "shotgun" && this.spent) { this.eject("hull"); this.spent = false; }
      if (this.pumpT > 0.5) this.pumpT = 0;
    }
    this.bloom *= 1 - Math.min(1, dt * 5); this.kick *= 1 - Math.min(1, dt * 10);
    if (this.flashT > 0 && (this.flashT -= dt) <= 0) for (const m of Object.values(this.models)) m.userData.flash.visible = false;
    this.fx.update(dt, this.world, (v, p, kind) => this.sfx.shell && this.sfx.shell(v * 0.8, 0, kind));
    if (this.hud.reticle) {
      if (w0 && w0.blade && !this.wheelOpen) {   // the machete: a reticle so you can pick the neck (or a limb)
        const g = hit.ped ? (hit.ped.rag ? hit.ped.rag.p[0] : hit.ped.h.group.position) : null, near = g && Math.hypot(g.x - this.player.pos.x, g.z - this.player.pos.z) < 3.2;
        this.hud.reticle(1, 0, !!near, { zone: near ? (hit.zone === "neck" ? "head" : hit.zone) : null });
      } else this.hud.reticle(armed ? this.aim : 0, this.spread() * 900, !!this.over, { locked: !!this.lock, zone: hit.ped ? hit.zone : null });
    }
  }
  /* ---- melee: fists (3-hit combo + heavy haymaker), bat (3-hit combo + heavy knockout), machete (3-hit combo + heavy cleave / corpse hacking) ---- */
  meleeUpdate(dt, input) {
    const bat = !!(this.weapon && this.weapon.melee), P = this.player;
    this.guardT = Math.max(0, this.guardT - dt);
    // a grab in progress (chokehold, takedown, tackle) owns the fists until it's done
    if (this.grab) { this.grabStep(dt, input); return; }
    let press, kick = false;
    if (bat) press = (input.hit("Mouse0") | input.hit("KeyF")) && !this.wheelOpen;
    else {
      // fists: a tap throws a punch (on release), held past KICK_HOLD it's a kick
      const h = this.fh, down = input.down("Mouse0", "KeyF");
      press = false;
      if (!h.on && (input.hit("Mouse0") | input.hit("KeyF"))) { h.on = true; h.t = 0; h.kicked = false; }
      if (h.on) {
        if (down) { h.t += dt; if (!h.kicked && h.t >= KICK_HOLD) { h.kicked = true; kick = true; } }
        else { h.on = false; if (!h.kicked) press = true; }
      }
      if (this.wheelOpen) { press = kick = false; h.on = false; }
      // X: grab whoever's in arm's reach (not while the police are close enough for X to mean surrender)
      if (input.hit("KeyX") && !this.wheelOpen && !(this.xBlocked && this.xBlocked()) && (!this.atk || this.atk.t > this.atk.dur * 0.6) && this.tryGrab()) return;
    }
    const heavy = input.hit("Mouse2") && !this.wheelOpen;
    if (kick) {
      if (!this.atk) this.kickAtk();
      else this.queued = "kick";
    } else if (press || heavy) {
      if (!this.atk) this.swing(bat, heavy);
      else if (this.atk.t > this.atk.dur * 0.36) this.queued = heavy ? "heavy" : "light";
    }
    const a = this.atk; if (!a) return;
    a.t += dt;
    // face the target and close the gap during the wind-up
    if (a.target && !a.target.dead && !a.target.incap && !a.target.ko && !(a.target.down > 0)) {
      const g = a.target.h.group.position, dx = g.x - P.pos.x, dz = g.z - P.pos.z, d = Math.hypot(dx, dz) || 1;
      P.aimYaw = Math.atan2(dx, dz);
      if (a.t < a.dur * a.at && d > a.reach * 0.68) { const st = Math.min(d - a.reach * 0.62, (a.heavy ? 4.2 : 3.6) * dt); P.pos.x += dx / d * st; P.pos.z += dz / d * st; this.world.grid.resolve(P.pos, 0.32, P.pos.y + 0.35, 1.8); P.pos.y = this.world.heightAt(P.pos.x, P.pos.z); }
    } else P.aimYaw = a.yaw;
    if (!a.done && a.t >= a.dur * a.at) { a.done = true; this.strike(a); }
    if (a.t >= a.dur) {
      this.atk = null; P.aimYaw = null; this.lastEnd = this.clock;
      if (this.queued) { const q = this.queued; this.queued = false; if (q === "kick") this.kickAtk(); else this.swing(bat, q === "heavy"); }
    }
  }
  // a front kick: a beat to chamber, the snap out, back down. Lands as a knockdown (they get back up: brawl.js)
  kickAtk() {
    this.combo = 0;
    const target = this.meleeTarget(3.6);
    this.atk = { t: 0, bat: false, blade: false, heavy: false, low: false, k: 1, kick: true, target, yaw: this.rig.yaw + Math.PI, done: false,
      dur: 0.62, at: 0.44, reach: 1.8, hand: "kick" };
    this.tellSwing();
    this.guardT = 3.2;
    if (this.sfx.swing) setTimeout(() => { if (this.atk && this.atk.kick) this.sfx.swing("fist", 0); }, Math.round(0.62 * 0.44 * 900));
    this.emit("swing:kick");
  }
  get grabbing() { return !!this.grab; }
  // X, fists out: from behind, a chokehold (keep holding X); from the front, a takedown; flat out sprinting, a tackle
  tryGrab() {
    if (!this.peds) return false;
    const P = this.player, sprint = P.sprinting && P.speed > 4.2;
    const pd = this.grabTarget(sprint ? 2.4 : 1.7); if (!pd) return false;
    const g = pd.h.group.position, dx = g.x - P.pos.x, dz = g.z - P.pos.z, d = Math.hypot(dx, dz) || 1;
    const yaw = Math.atan2(dx, dz), ry = pd.h.group.rotation.y;
    const behind = (Math.sin(ry) * dx + Math.cos(ry) * dz) / d > 0.3;   // they face away from you
    this.atk = null; this.queued = false; this.fh.on = false;
    P.aimYaw = yaw; P.yaw = yaw;
    const kind = sprint ? "tackle" : behind ? "choke" : "sweep";
    this.grab = { kind, pd, t: 0, yaw, done: false, dur: kind === "tackle" ? 0.8 : kind === "sweep" ? 0.62 : CHOKE_SECS, speed: P.speed };
    if (kind === "choke") this.peds.hold(pd);
    if (kind === "choke" && this.hud.tipOnce) this.hud.tipOnce("choke", "Chokehold. Keep holding {X} until they go limp. Let go and they're free.");
    if (this.sfx.swing) this.sfx.swing("fist", 0);
    this.peds.alarm(P.pos.x, P.pos.z, 16, true, "fight");
    this.emit("grab:" + kind);
    return true;
  }
  // who's in arm's reach to grab: standing, not police, not already someone's
  grabTarget(range) {
    const P = this.player.pos, yaw = this.rig.yaw + Math.PI, fx = Math.sin(yaw), fz = Math.cos(yaw);
    let best = null, bs = Infinity;
    for (const pd of this.peds.peds) {
      if (pd.dead || pd.incap || pd.ko || pd.down > 0 || pd.getup || pd.held || pd.cop || pd.npc || pd.inCar || pd.carried || pd.stowedIn || pd.armed || !pd.h.group.visible) continue;
      if (pd.extra && !pd.out) continue;   // camped on the ground (streetlife.js)
      const g = pd.h.group.position, dx = g.x - P.x, dz = g.z - P.z, d = Math.hypot(dx, dz);
      if (d > range || d < 1e-3 || Math.abs(g.y - this.player.pos.y) > 0.8) continue;
      const c = (dx * fx + dz * fz) / d; if (c < 0.45) continue;
      const sc = d + (1 - c) * 2; if (sc < bs) { bs = sc; best = pd; }
    }
    return best;
  }
  grabStep(dt, input) {
    const G = this.grab, P = this.player, pd = G.pd;
    G.t += dt; P.aimYaw = G.yaw;
    if (G.kind === "choke") {
      if (!pd.held || pd.dead) { this.endGrab("lost"); return; }   // they broke out, or something else hit them
      if (!input.down("KeyX") && G.t > 0.2) { this.endGrab("free"); return; }
      if (G.t >= CHOKE_SECS) {
        this.peds.chokeOut(pd); this.grab = null; P.aimYaw = null; this.lastEnd = this.clock;
        if (this.onMelee) this.onMelee(pd, "ko");
        if (this.hud.hitmark) this.hud.hitmark(false, false, true);
      }
      return;
    }
    // a takedown or a tackle: the move plays out, the blow lands partway
    const fx = Math.sin(G.yaw), fz = Math.cos(G.yaw);
    if (G.kind === "tackle") {   // the run carries you on into them
      const v = Math.max(2, G.speed) * (1 - Math.min(1, G.t / 0.45)), st = v * dt;
      if (st > 0) { _t.set(P.pos.x + fx * st, P.pos.y, P.pos.z + fz * st); this.world.grid.resolve(_t, 0.32, P.pos.y + 0.35, 1.8); P.pos.x = _t.x; P.pos.z = _t.z; }
      P.vel.x = P.vel.z = 0;
    }
    const hitAt = G.kind === "tackle" ? 0.16 : 0.26;
    if (!G.done && G.t >= hitAt) {
      G.done = true;
      const g = pd.h.group.position, d = Math.hypot(g.x - P.pos.x, g.z - P.pos.z);
      if (!pd.dead && !pd.ko && !pd.incap && !(pd.down > 0) && d < (G.kind === "tackle" ? 2.6 : 2.0)) {
        const tackle = G.kind === "tackle";
        const dir = new THREE.Vector3(fx, tackle ? 0.12 : -0.05, fz).normalize();
        const r = this.peds.damage(pd, { point: new THREE.Vector3(g.x, g.y + (tackle ? 1.0 : 1.35), g.z), dir, damage: tackle ? 12 : 8, from: P.pos.clone(), byPlayer: true, melee: true, fist: true,
          zone: "chest", blunt: 0.35, knock: true, brawl: true, force: tackle ? 9 : 6.5, sweep: tackle ? null : new THREE.Vector3(-fx, 0.25, -fz) });
        if (this.sfx.punch) this.sfx.punch("fist", 0);
        this.rig.shake = Math.max(this.rig.shake, tackle ? 0.45 : 0.3); this.hitStop = tackle ? 0.08 : 0.06;
        if (this.onMelee) this.onMelee(pd, r);
      }
    }
    if (G.t >= G.dur) { this.grab = null; P.aimYaw = null; this.lastEnd = this.clock; }
  }
  endGrab(how) {
    const G = this.grab; if (!G) return;
    this.grab = null; this.player.aimYaw = null; this.lastEnd = this.clock;
    if (G.kind === "choke" && G.pd.held && this.peds) this.peds.letGo(G.pd, how === "lost" ? "broke" : "free");
  }
  swing(bat, heavy = false) {
    this.combo = !heavy && this.clock - this.lastEnd < 0.52 ? (this.combo % 3) + 1 : (heavy ? 3 : 1);
    const k = this.combo, target = this.meleeTarget(3.4);
    const blade = !!(this.weapon && this.weapon.blade);
    // detect if looking down at a downed/corpse target for downward cleave animation
    let low = false;
    if (!target && this.peds) {
      const P = this.player.pos;
      for (const q of this.peds.peds) {
        if (!q.h.group.visible || q.inCar || q.stowedIn) continue;
        if (!(q.dead || q.incap || q.ko || q.down > 0)) continue;
        const g = q.rag ? q.rag.p[0] : q.h.group.position;
        if (Math.hypot(g.x - P.x, g.z - P.z) < (bat ? 2.4 : 1.8)) { low = true; break; }
      }
    }
    const dur = bat ? (heavy ? 0.66 : k === 3 ? 0.58 : blade ? 0.44 : 0.5) : (heavy ? 0.52 : k === 3 ? 0.46 : 0.32);
    const at = bat ? (heavy ? 0.52 : 0.46) : (heavy ? 0.5 : k === 3 ? 0.46 : 0.4);
    this.atk = { t: 0, bat, blade, heavy, low, k, target, yaw: this.rig.yaw + Math.PI, done: false,
      dur, at, reach: bat ? (blade ? 2.15 : 2.05) : 1.5, hand: bat ? "bat" : k === 2 ? "L" : "R" };
    this.tellSwing();
    this.guardT = 3.2;
    if (this.sfx.swing) setTimeout(() => { if (this.atk) this.sfx.swing(bat ? "bat" : "fist", 0); }, Math.round(dur * at * 520));
    if (k === 1) this.emit(bat ? "swing:bat" : "swing:fist");
    if (!bat && this.hud.tipOnce) this.hud.tipOnce("brawl", "Hold {F} to kick them down. {X} grabs: from behind a chokehold, head-on a takedown, sprinting a tackle.");
  }
  tellSwing() { const a = this.atk; SWING(this.owner, { bat: a.bat, blade: a.blade, heavy: a.heavy, low: a.low, k: a.k, kick: !!a.kick, dur: a.dur, at: a.at, reach: a.reach, hand: a.hand, yaw: a.yaw }); }
  // somebody else's swing, and what their hands do from one frame to the next (online: their state comes from the server)
  showSwing(how) { this.atk = { ...how, t: 0, target: null, done: true }; this.guardT = 3.2; if (this.sfx.swing) this.sfx.swing(how.bat ? "bat" : "fist", this.near ? this.near().d : 0); }
  showStep(dt, aiming) {
    const a = this.atk; if (a && (a.t += dt) >= a.dur) this.atk = null;
    this.guardT = Math.max(0, this.guardT - dt); this.reloading = Math.max(0, this.reloading - dt); this.clock += dt;
    this.aim += ((aiming ? 1 : 0) - this.aim) * Math.min(1, dt * (aiming ? 12 : 8)); if (this.aim < 0.002) this.aim = 0;
    this.kick = Math.max(0, this.kick - dt * 9); if (this.pumpT > 0) { this.pumpT += dt; if (this.pumpT > 0.5) this.pumpT = 0; }
    if (this.flashT > 0 && (this.flashT -= dt) <= 0) for (const m of Object.values(this.models)) if (m.userData.flash) m.userData.flash.visible = false;
  }
  // who you'd swing at: the nearest person roughly where you're looking
  meleeTarget(range) {
    if (!this.peds) return null;
    const P = this.player.pos, yaw = this.rig.yaw + Math.PI, fx = Math.sin(yaw), fz = Math.cos(yaw);
    const eye = new THREE.Vector3(P.x, P.y + 1.2, P.z), to = new THREE.Vector3();
    let best = null, bs = Infinity;
    for (const pd of this.peds.peds) {
      if (pd.dead || pd.incap || pd.ko || pd.down > 0 || pd.stowedIn || !pd.h.group.visible) continue;
      const g = pd.h.group.position, dx = g.x - P.x, dz = g.z - P.z, d = Math.hypot(dx, dz);
      if (d > range || d < 1e-3) continue;
      const c = (dx * fx + dz * fz) / d; if (c < 0.35) continue;
      if (this.world.grid.hit(eye, to.set(g.x, g.y + 1.2, g.z), true).t < 1) continue;
      const sc = d + (1 - c) * 3; if (sc < bs) { bs = sc; best = pd; }
    }
    return best;
  }
  strike(a) {
    const P = this.player, yaw = P.aimYaw !== null && P.aimYaw !== undefined ? P.aimYaw : P.yaw, fx = Math.sin(yaw), fz = Math.cos(yaw);
    // a person in reach, in front (or right at your feet if downed/writhing/KO/dead)
    let pd = null, bd = Infinity;
    if (this.peds) for (const q of this.peds.peds) {
      if (!q.h.group.visible || q.inCar || q.stowedIn || (q.hero && q.hero === this.owner)) continue;
      const g = q.rag ? q.rag.p[0] : q.h.group.position, dx = g.x - P.pos.x, dz = g.z - P.pos.z, d = Math.hypot(dx, dz);
      const isLow = q.dead || !!q.incap || !!q.ko || q.down > 0;
      const maxD = a.reach + (isLow ? 0.65 : 0.35);
      const dot = (dx * fx + dz * fz) / (d || 1);
      if (d > maxD || (isLow ? (d >= 1.45 && dot < 0.05) : dot < 0.32)) continue;
      // prefer standing/living targets slightly over corpses when both are in reach
      const sc = d + (q.dead ? 0.45 : 0);
      if (sc < bd) { bd = sc; pd = q; }
    }
    const dir = new THREE.Vector3(fx, 0.12, fz).normalize();
    // reticle aim override: whoever's directly under the crosshair in reach (works for machete, bat, and fists)
    let bz = null;
    if (this.peds) {
      this.camera.getWorldDirection(_dir); const tr = this.trace(this.camera.position, _dir, 40, true);
      if (tr.ped && !tr.ped.inCar && !tr.ped.stowedIn) {
        const g = tr.ped.rag ? tr.ped.rag.p[0] : tr.ped.h.group.position;
        if (Math.hypot(g.x - P.pos.x, g.z - P.pos.z) < a.reach + 0.85) pd = tr.ped;
      }
      if (pd) bz = this.bladeZone(pd);
    }
    if (pd && a.blade) {
      const g = pd.rag ? pd.rag.p[0] : pd.h.group.position, low = pd.down > 0 || !!pd.incap || !!pd.ko || pd.dead;
      const point = bz ? bz.point : new THREE.Vector3(g.x, g.y + (low ? 0.25 : 1.35), g.z);
      const sgn = a.k === 2 ? -1 : 1;
      const cut = new THREE.Vector3(-fz * sgn, a.heavy || a.k === 3 ? -0.35 : -0.05, fx * sgn).addScaledVector(dir, 0.6).normalize();
      const dmg = WEAPONS.machete.damage * (a.heavy ? 1.5 : a.k === 3 ? 1.25 : 1);
      const r = this.peds.damage(pd, { point, dir: cut, normal: dir.clone().negate(), damage: dmg, from: P.pos.clone(), byPlayer: true, melee: true, blade: true, heavy: a.heavy || a.k === 3, heavyCleave: !!a.heavy,
        zone: bz ? bz.zone : "chest", bone: bz ? bz.bone : null, blunt: a.heavy ? 2.1 : 1.6, knock: false, force: a.heavy ? 4.8 : 3.4 });
      this.bloody = 1;
      if (this.sfx.chop) this.sfx.chop(a.heavy || a.k === 3 || pd.dead, 0);
      else if (this.sfx.punch) this.sfx.punch("bat", 0);
      this.rig.shake = Math.max(this.rig.shake, a.heavy ? 0.5 : 0.35); this.hitStop = a.heavy ? 0.095 : 0.075;
      if (this.hud.hitmark && r !== "body") this.hud.hitmark(r === "dead", bz && (bz.zone === "head" || bz.zone === "neck"), r === "incap");
      this.peds.alarm(P.pos.x, P.pos.z, 20, true, "fight");
      if (this.onMelee) this.onMelee(pd, r);
      return;
    }
    if (pd) {
      const g = pd.rag ? pd.rag.p[0] : pd.h.group.position, low = pd.down > 0 || !!pd.incap || !!pd.ko || pd.dead;
      const point = bz ? bz.point : new THREE.Vector3(g.x, g.y + (low ? 0.25 : a.k === 3 ? 1.5 : 1.35), g.z);
      const dmg = a.bat ? (a.heavy ? 64 : a.k === 3 ? 54 : 38) : a.kick ? 22 : (a.heavy ? 36 : a.k === 3 ? 28 : 16);
      // fists: punches rock them and they keep their feet (brawl.js); a kick floors them, a haymaker now and then;
      // they get back up and carry on. The bat is as it was.
      const knock = a.bat ? a.heavy || a.k === 3 || Math.random() < 0.7 : a.kick || (a.heavy && Math.random() < 0.5);
      // out cold: the bat's heavy blows and combo finisher; fists only once they're worn down
      const ko = !pd.ko && !pd.dead && (a.bat ? (a.heavy || a.k === 3 || pd.hp - dmg <= 15) : pd.hp - dmg <= (a.kick || a.heavy ? 22 : 18));
      if (a.kick) point.y = g.y + (low ? 0.25 : 1.05);
      const r = this.peds.damage(pd, { point, dir: a.kick ? new THREE.Vector3(fx, 0.06, fz).normalize() : dir, damage: dmg, from: P.pos.clone(), byPlayer: true, melee: true, heavy: a.heavy || a.k === 3 || a.kick,
        zone: bz && !a.kick ? bz.zone : "chest", bone: bz && !a.kick ? bz.bone : null, fist: !a.bat, kick: !!a.kick, brawl: !a.bat,
        blunt: a.bat ? (a.heavy ? 1.15 : 0.8) : 0.35, knock, ko, force: a.bat ? (a.heavy ? 8.2 : 6.5) : a.kick ? 7.4 : a.heavy ? 6.2 : a.k === 3 ? 5.2 : 3.2 });
      if (this.sfx.punch) this.sfx.punch(a.bat ? "bat" : "fist", 0);
      this.rig.shake = Math.max(this.rig.shake, a.bat ? (a.heavy ? 0.58 : 0.45) : (a.heavy ? 0.36 : 0.22));
      this.hitStop = a.bat ? (a.heavy ? 0.11 : 0.085) : a.heavy || a.kick ? 0.085 : a.k === 3 ? 0.07 : 0.045;
      if (this.hud.hitmark && r !== "body") this.hud.hitmark(r === "dead", false, r === "incap" || r === "ko");
      this.peds.alarm(P.pos.x, P.pos.z, 16, true, "fight");
      if (this.onMelee) this.onMelee(pd, r);
      return;
    }
    // a car: a dent (and the driver's not pleased)
    const hx = P.pos.x + fx * 1.0, hz = P.pos.z + fz * 1.0, V = this.vehicles;
    if (V) {
      const all = V.cars.concat(this.traffic ? this.traffic.cars.filter((c) => c.active) : []);
      const c = all.find((k) => !k.wreck && V.touching(k, hx, hz, 0.35));
      if (c) {
        V.impactCar(c, hx, hz, fx, fz, a.bat ? (a.heavy ? 9.5 : 7.5) : 4.5); if (a.bat) V.hurt(c, a.heavy ? 8 : 5);
        if (c.ai) { c.stun = Math.max(c.stun || 0, 1.5); }
        if (this.sfx.punch) this.sfx.punch("car", 0); this.rig.shake = Math.max(this.rig.shake, 0.3); this.hitStop = 0.05;
      }
    }
  }
  // which part of pd the camera is aimed at: the bone the reticle ray hits, else the part closest to the ray
  bladeZone(pd) {
    const o = this.camera.position; this.camera.getWorldDirection(_dir);
    const t = tracePed(o, _dir, 40, pd);
    if (t && !(t.zone === "head" && pd.headless) && !(pd.cuts && pd.cuts[t.zone] === "root")) {
      return { zone: t.zone, bone: t.bone, point: o.clone().addScaledVector(_dir, t.t) };
    }
    const B = pd.B || (pd.B = findBones(pd.h.group)); if (!B) return null;
    const cuts = pd.cuts || {};
    const parts = [
      ["head", B.head], ["neck", B.neck],
      ["armL", cuts.armL === "distal" ? B.armL[0] : B.armL[1]],
      ["armR", cuts.armR === "distal" ? B.armR[0] : B.armR[1]],
      ["legL", cuts.legL === "distal" ? B.legL[0] : B.legL[1]],
      ["legR", cuts.legR === "distal" ? B.legR[0] : B.legR[1]],
      ["chest", B.chest], ["pelvis", B.hips]
    ];
    let best = null, bd = 0.75;
    for (const [z, b] of parts) {
      if (!b) continue;
      if ((z === "head" || z === "neck") && (pd.headless || pd.bisected)) continue;
      if ((z === "armL" || z === "armR") && (pd.bisected || cuts[z] === "root")) continue;
      if ((z === "legL" || z === "legR") && cuts[z] === "root") continue;
      if (z === "chest" && pd.bisected) continue;
      wpos(b, _pA); const s = _pB.copy(_pA).sub(o).dot(_dir); if (s < 0) continue;
      const d = _pB.copy(o).addScaledVector(_dir, s).distanceTo(_pA); if (d < bd) { bd = d; best = { zone: z, bone: b, point: _pA.clone() }; }
    }
    return best;
  }
  // the body for melee: fists up while fighting, or the bat/machete with 3-hit combos, overhead cleaves, and downward ground chops
  poseMelee(B, w, dt) {
    const a = this.atk, up = _up.set(0, 1, 0), yaw = this.player.yaw, fwd = _f.set(Math.sin(yaw), 0, Math.cos(yaw));
    this.gw += ((a || this.guardT > 0 || this.grab ? 1 : 0) - this.gw) * Math.min(1, dt * 10);
    const chest = wpos(B.chest, _c), sL = wpos(B.armL[0], _sl), sR = wpos(B.armR[0], _sr), right = _r.copy(sR).sub(sL).normalize();
    const p = a ? a.t / a.dur : 0, ext = !a ? 0 : p < a.at ? Math.pow(p / a.at, 1.6) : Math.max(0, 1 - (p - a.at) / (1 - a.at));
    if (!w && this.grab) return this.poseGrab(B, chest, right, fwd, up);
    if (!w) {   // fists
      if (this.gw < 0.01) return;
      if (a && a.kick) {
        // chamber the knee, snap the foot out at their middle, lean back off it, back down
        const ch = ss(0, 0.34, p) * (1 - ss(0.74, 1, p)), ex = ss(0.3, 0.46, p) * (1 - ss(0.56, 0.86, p));
        _q.setFromAxisAngle(right, -0.34 * ex - 0.08 * ch); turnWorld(B.chest, _q);
        const hip = wpos(B.legR[0], _h);
        const T = _t.copy(hip).addScaledVector(fwd, 0.22 * ch + 0.6 * ex).addScaledVector(up, -0.86 + 0.42 * ch + 0.2 * ex).addScaledVector(right, 0.04);
        ik(B.legR, T, _p.copy(fwd).addScaledVector(up, 0.6), Math.max(ch, ex));
      } else if (a) {
        if (a.low) { _q.setFromAxisAngle(right, 0.35 * ext); turnWorld(B.chest, _q); }
        _q.setFromAxisAngle(up, (a.hand === "L" ? 0.32 : a.heavy ? -0.48 : -0.32) * ext); turnWorld(B.chest, _q);
      }
      for (const [arm, sgn, id] of [[B.armR, 1, "R"], [B.armL, -1, "L"]]) {
        const e = a && a.hand === id ? ext : 0, hook = a && (a.k === 3 || a.heavy) && id === "R" ? 1 - ext : 0;
        const drop = a && a.low ? -0.45 * e : 0;
        const T = _t.copy(chest).addScaledVector(fwd, 0.28 + e * (a && a.heavy ? 0.48 : 0.42)).addScaledVector(up, 0.17 - e * 0.05 + drop).addScaledVector(right, sgn * (0.13 - e * 0.1 + hook * e * 0.28));
        ik(arm, T, _p.set(0, -1, 0).addScaledVector(right, sgn * 0.9), this.gw);
      }
      return;
    }
    // the bat or machete
    const bat = w.blade ? this.blade : this.bat;
    if (!a) {   // carried in the right hand, barrel/blade down and forward
      const hand = wpos(B.armR[2], _h), fing = wpos(B.armR[3], _fg).sub(hand).normalize();
      const dir = _lb.copy(fing).multiplyScalar(0.7).addScaledVector(fwd, 0.35).addScaledVector(up, -0.2).normalize();
      gunQuat(bat.quaternion, dir, _gu.copy(fwd)); bat.position.copy(hand).addScaledVector(fing, 0.03).addScaledVector(dir, -0.08);
      return;
    }
    const overhead = a.heavy || a.k === 3 || a.low;
    if (overhead) {
      // overhead cleave / downward hack: raise high above head, slam straight down through target
      const pitch = p < 0.42 ? THREE.MathUtils.lerp(0.3, 1.75, Math.sin(p / 0.42 * Math.PI / 2))
        : p < 0.7 ? THREE.MathUtils.lerp(1.75, a.low ? -1.15 : -0.65, (p - 0.42) / 0.28)
        : THREE.MathUtils.lerp(a.low ? -1.15 : -0.65, -0.2, (p - 0.7) / 0.3);
      const lean = p < 0.42 ? -0.18 * (p / 0.42) : p < 0.7 ? THREE.MathUtils.lerp(-0.18, a.low ? 0.52 : 0.3, (p - 0.42) / 0.28) : THREE.MathUtils.lerp(a.low ? 0.52 : 0.3, 0.08, (p - 0.7) / 0.3);
      _q.setFromAxisAngle(right, lean); turnWorld(B.chest, _q);
      const grip = _t.copy(chest).addScaledVector(fwd, 0.24 + Math.max(0, -pitch) * 0.14).addScaledVector(right, 0.08).addScaledVector(up, 0.1 + Math.sin(pitch) * 0.28 - (a.low ? 0.22 * Math.max(0, -pitch) : 0));
      const batDir = _ab.copy(fwd).multiplyScalar(Math.cos(pitch)).addScaledVector(up, Math.sin(pitch)).normalize();
      gunQuat(bat.quaternion, batDir, right); bat.position.copy(grip).addScaledVector(batDir, -0.04);
      ik(B.armR, _tl.copy(grip).addScaledVector(batDir, 0.08), _p.set(0, -1, 0).addScaledVector(right, 0.8));
      ik(B.armL, _m.copy(grip).addScaledVector(batDir, -0.02), _p.set(0, -1, 0).addScaledVector(right, -0.6));
      return;
    }
    // horizontal slash/swing: combo 1 right-to-left, combo 2 left-to-right backhand
    const rev = a.k === 2 ? -1 : 1;
    const th = rev * (p < 0.38 ? THREE.MathUtils.lerp(0.5, 2.1, Math.sin(p / 0.38 * Math.PI / 2)) : p < 0.66 ? THREE.MathUtils.lerp(2.1, -1.5, (p - 0.38) / 0.28) : THREE.MathUtils.lerp(-1.5, -0.9, (p - 0.66) / 0.34));
    const lift = p < 0.38 ? 0.55 : p < 0.66 ? THREE.MathUtils.lerp(0.55, 0.05, (p - 0.38) / 0.28) : 0.1;
    const d = _v.copy(fwd).multiplyScalar(Math.cos(th)).addScaledVector(right, Math.sin(th)).normalize();
    _q.setFromAxisAngle(up, Math.max(-0.6, Math.min(0.6, -th * 0.3))); turnWorld(B.chest, _q);
    const grip = _t.copy(chest).addScaledVector(fwd, 0.22).addScaledVector(right, 0.06 * rev).addScaledVector(up, -0.06 + lift * 0.3);
    const batDir = _ab.copy(d).addScaledVector(up, lift).normalize();
    gunQuat(bat.quaternion, batDir, up); bat.position.copy(grip).addScaledVector(batDir, -0.04);
    ik(B.armR, _tl.copy(grip).addScaledVector(batDir, 0.08), _p.set(0, -1, 0).addScaledVector(right, 0.8));
    ik(B.armL, _m.copy(grip).addScaledVector(batDir, -0.02), _p.set(0, -1, 0).addScaledVector(right, -0.6));
  }
  // the player's body in a grab: the arm round their neck; the shove and the leg through for a takedown; the dive for a tackle
  poseGrab(B, chest, right, fwd, up) {
    const G = this.grab, t = G.t;
    if (G.kind === "choke") {
      const w = ss(0, 0.22, t);
      _q.setFromAxisAngle(right, -0.12 * w); turnWorld(B.chest, _q);   // leaning back, taking their weight
      ik(B.armR, _t.copy(chest).addScaledVector(fwd, 0.34).addScaledVector(up, 0.16).addScaledVector(right, -0.13), _p.copy(right).addScaledVector(fwd, 0.35), w);
      ik(B.armL, _m.copy(chest).addScaledVector(fwd, 0.21).addScaledVector(up, 0.3).addScaledVector(right, -0.05), _v.copy(right).negate().addScaledVector(up, -0.5), w);
      return;
    }
    if (G.kind === "sweep") {
      const e = Math.sin(Math.PI * Math.min(1, t / G.dur)), sw = ss(0.12, 0.4, t);
      _q.setFromAxisAngle(right, 0.22 * e); turnWorld(B.chest, _q);
      for (const [arm, sgn] of [[B.armR, 1], [B.armL, -1]]) ik(arm, _t.copy(chest).addScaledVector(fwd, 0.3 + 0.28 * e).addScaledVector(up, 0.08).addScaledVector(right, sgn * 0.17), _p.set(0, -1, 0).addScaledVector(right, sgn * 0.8), e);
      const hip = wpos(B.legR[0], _h);
      ik(B.legR, _t.copy(hip).addScaledVector(fwd, -0.12 + 0.6 * sw).addScaledVector(right, 0.16 - 0.42 * sw).addScaledVector(up, -0.84 + 0.06 * e), _p.copy(fwd).addScaledVector(up, 0.3), e);
      return;
    }
    // tackle: head down, driving in low, arms wrapping round their middle
    const e = ss(0, 0.12, t) * (1 - ss(0.5, 0.8, t));
    _q.setFromAxisAngle(right, 0.75 * e); turnWorld(B.chest, _q);
    for (const [arm, sgn] of [[B.armR, 1], [B.armL, -1]]) ik(arm, _t.copy(chest).addScaledVector(fwd, 0.5).addScaledVector(up, -0.38).addScaledVector(right, sgn * 0.16), _p.set(0, -0.3, 0).addScaledVector(right, sgn), e);
  }
  // effects keep running while you drive (smoke, sparks, brass)
  tickFx(dt) { this.fx.update(dt, this.world, () => {}); }
  spread() {
    const w = this.weapon; if (!w || w.melee) return 0;
    return w.spread + this.bloom + (1 - this.aim) * 0.03 + Math.min(this.player.speed, 3) * 0.004;
  }

  /* ---- Rockstar adjustable lock-on aim ---- */
  // resolve the locked bone target point according to aimZone ("chest" | "head" | "limb")
  aimPoint(pd, out) {
    const B = pd.B;
    if (this.aimZone === "head" && !pd.headless && B.head && B.neck) {
      wpos(B.neck, _pA); wpos(B.head, out);
      _pC.copy(out).sub(_pA);
      if (_pC.lengthSq() < 1e-6) _pC.set(0, 1, 0); else _pC.normalize();
      return out.addScaledVector(_pC, 0.105);
    }
    if (this.aimZone === "limb" && B.legL && B.legR) {
      const knee = pd.limp === "L" ? B.legR[1] : B.legL[1];
      return wpos(knee, out);
    }
    return wpos(B.chest, out);
  }
  // find best lock-on target within cone (rad) & range (m); prioritizes active threats, supports Z/C or flick dirBias (-1 left, +1 right)
  findTarget(cone, range, exclude = null, dirBias = 0) {
    if (!this.peds) return null;
    this.camera.getWorldDirection(_dir);
    const camRight = _r.set(-_dir.z, 0, _dir.x);
    if (camRight.lengthSq() < 1e-6) camRight.set(1, 0, 0); else camRight.normalize();
    let excludeSide = 0;
    if (exclude && exclude.B && dirBias) {
      const ec = this.aimPoint(exclude, _t), eto = _v.copy(ec).sub(this.camera.position);
      if (eto.lengthSq() > 1e-6) excludeSide = eto.normalize().dot(camRight);
    }
    let best = null, bs = Infinity;
    for (let i = 0; i < this.peds.peds.length; i++) {
      const pd = this.peds.peds[i];
      if (pd === exclude || pd.dead || !pd.h.group.visible || pd.inCar || (i >= this.peds.limit && !pd.cop && !pd.npc && !pd.extra && !pd.driver)) continue;
      pd.B = pd.B || findBones(pd.h.group); if (!pd.B) continue;
      const c = this.aimPoint(pd, _t), to = _v.copy(c).sub(this.camera.position), d = to.length();
      if (d > range || d < 1.0) continue;
      to.divideScalar(d);
      const a = to.angleTo(_dir);
      if (a > cone) continue;
      if (dirBias) {
        const sideDot = to.dot(camRight) - excludeSide;
        if (sideDot * dirBias <= 0.015) continue;
      }
      if (this.world.grid.hit(this.camera.position, c).t < 1) continue;
      // prioritize hostile threats (cops on foot, fighting brawlers), strongly deprioritize already-disabled writhing peds
      const hostile = (pd.cop && pd.active === "foot" && !pd.incap) || (pd.free && pd.free.mode === "fight");
      const sc = pd.incap
        ? a * 2.0 + 0.28 + (d / range) * 0.04
        : (hostile ? a * 0.62 - 0.04 : a) + (d / range) * 0.04;
      if (sc < bs) { bs = sc; best = pd; }
    }
    return best;
  }
  // full / partial / free_assist / free targeting with Rockstar micro-offset nudging & target flicking
  updateLock(dt, input, wantAim, wasAim) {
    const mode = this.aimMode || "partial";
    const str = THREE.MathUtils.clamp(this.aimStrength ?? 0.8, 0.2, 1.0);
    if (!wantAim || mode === "free") {
      this.lock = null; this.assist = null; this.lockReleased = false;
      return;
    }
    const cfg = mode === "full"
      ? { cone: 0.34, range: 65, dur: Infinity }
      : mode === "partial"
        ? { cone: 0.26, range: 55, dur: 0.95 }
        : { cone: 0.18, range: 45, dur: 0.22 };

    // acquire lock when raising aim
    if (!this.lock && !this.lockReleased && (!wasAim || this.aim < 0.15)) {
      const pd = this.findTarget(cfg.cone, cfg.range);
      if (pd) this.lock = { pd, t: cfg.dur, lostT: 0, offX: 0, offY: 0, swipeX: 0, losT: 0 };
      else this.lockReleased = true;
    }

    if (!this.lock) return;
    const L = this.lock, pd = L.pd;

    // check target validity & duration
    if (!pd || pd.dead || pd.incap || pd.ko || !pd.h.group.visible || pd.inCar) {   // a downed target lets go
      if (mode === "full") {
        const next = this.findTarget(cfg.cone, cfg.range, pd);
        if (next) { this.lock = { pd: next, t: cfg.dur, lostT: 0, offX: 0, offY: 0, swipeX: 0, losT: 0 }; return; }
      }
      this.lock = null; this.lockReleased = true; return;
    }
    if (isFinite(L.t) && (L.t -= dt) <= 0) {
      this.lock = null; this.lockReleased = true; return;
    }

    // explicit Z / C target switch in full & partial modes
    if (mode === "full" || mode === "partial") {
      const sw = (input.hit("KeyC") ? 1 : 0) - (input.hit("KeyZ") ? 1 : 0);
      if (sw) {
        const next = this.findTarget(0.55, cfg.range, pd, sw);
        if (next) { this.lock = { pd: next, t: cfg.dur, lostT: 0, offX: 0, offY: 0, swipeX: 0, losT: 0 }; return; }
      }
    }

    // Rockstar micro-offset nudging (nudge mouse up from chest -> headshot, down -> knees!) & hard-swipe flicking
    const dx = this.rig ? (this.rig.lastDx || 0) : 0;
    const dy = this.rig ? (this.rig.lastDy || 0) : 0;
    if (mode === "full" || mode === "partial") {
      const inv = this.rig && this.rig.invert ? -1 : 1;
      L.offX = THREE.MathUtils.clamp(L.offX + dx * 0.0026, -0.36, 0.36);
      L.offY = THREE.MathUtils.clamp(L.offY - dy * 0.0044 * inv, -0.88, 0.54);
      L.swipeX = L.swipeX * Math.max(0, 1 - dt * 6) + dx;
      if (Math.abs(L.swipeX) > 125) {
        const dirBias = Math.sign(L.swipeX);
        const next = this.findTarget(0.58, cfg.range, pd, dirBias);
        if (next) { this.lock = { pd: next, t: cfg.dur, lostT: 0, offX: 0, offY: 0, swipeX: 0, losT: 0 }; return; }
        if (mode === "partial") { this.lock = null; this.lockReleased = true; return; }
        L.swipeX = 0;
      }
    }

    // compute world aim point + micro-offset
    const c = this.aimPoint(pd, _t);
    const dist = c.distanceTo(this.camera.position);
    if (dist > cfg.range * 1.15 || dist < 0.8) { this.lock = null; this.lockReleased = true; return; }

    // periodic LOS check (drop lock if obscured > 0.35s)
    L.losT -= dt;
    if (L.losT <= 0) {
      L.losT = 0.1;
      if (this.world.grid.hit(this.camera.position, c).t < 1) L.lostT += 0.1;
      else L.lostT = 0;
      if (L.lostT > 0.35) { this.lock = null; this.lockReleased = true; return; }
    }

    // apply world-space micro-offset along camera right & world up
    this.camera.getWorldDirection(_dir);
    const camRight = _r.set(-_dir.z, 0, _dir.x);
    if (camRight.lengthSq() < 1e-6) camRight.set(1, 0, 0); else camRight.normalize();
    c.addScaledVector(camRight, L.offX);
    c.y += L.offY;

    const f = _v.copy(c).sub(this.camera.position).normalize();
    const yaw = Math.atan2(-f.x, -f.z), pitch = Math.asin(THREE.MathUtils.clamp(-f.y, -1, 1));
    const speed = 10 + 18 * str;
    const k = Math.min(1, dt * speed);
    const dyaw = Math.atan2(Math.sin(yaw - this.rig.yaw), Math.cos(yaw - this.rig.yaw));
    this.rig.yaw += dyaw * k;
    this.rig.pitch = THREE.MathUtils.clamp(this.rig.pitch + (pitch - this.rig.pitch) * k, -0.85, 1.15);
  }

  /* ---- the weapon wheel: hold Tab, point, let go ---- */
  wheel(dt, input) {
    const open = input.down("Tab") && !!this.B;
    if (open && !this.wheelOpen) { this.wheelOpen = true; this.pending = false; this.wv.set(0, 0); this.wsel = WHEEL.indexOf(this.weapon ? this.weapon.id : null); if (this.sfx.wheel) this.sfx.wheel(true); this.emit("wheel"); }
    if (this.wheelOpen) {
      const [dx, dy] = input.take(); this.wv.x += dx; this.wv.y += dy;
      if (this.wv.length() > 120) this.wv.setLength(120);
      if (this.wv.length() > 35) {
        const a = Math.atan2(this.wv.x, -this.wv.y), k = ((Math.round(a / (Math.PI / 4)) % 8) + 8) % 8;
        const has = k === 0 || this.slots.some((w) => w && w.id === WHEEL[k]);
        if (has && k !== this.wsel) { this.wsel = k; if (this.sfx.tick) this.sfx.tick(); }
      }
      if (input.wheel) { input.wheel = 0; }
    }
    if (!open && this.wheelOpen) {
      this.wheelOpen = false; const id = WHEEL[this.wsel];
      if (id === null) this.equip(0); else this.equipId(id);
      if (this.sfx.wheel) this.sfx.wheel(false);
    }
    this.timeScale += ((this.wheelOpen ? 0.25 : 1) - this.timeScale) * Math.min(1, dt * 10);
    if (this.hud.wheel) this.hud.wheel(this.wheelOpen, this.wsel, this.slots.filter(Boolean).map((w) => ({ id: w.id, name: w.name, ammo: w.ammo, left: w.left })));
  }

  eject(kind) {
    const g = this.gun, port = g.localToWorld(g.userData.port.clone()), right = _w.set(1, 0, 0).applyQuaternion(g.quaternion);
    this.fx.shell(port, right.clone().multiplyScalar(kind === "hull" ? 1.8 + Math.random() : 2.2 + Math.random()).add(new THREE.Vector3(0, 2 + Math.random(), 0)), kind);
  }

  fire() {
    const w = this.weapon; if (!w || this.cool > 0) return;
    if (this.reloading > 0) { if (w.perShell && w.ammo > 0) this.reloading = 0; else return; }   // a shotgun can stop loading to shoot
    if (w.ammo <= 0) { if (this.sfx.dry) this.sfx.dry(); this.cool = 0.25; this.startReload(); this.hudSync(); return; }
    w.ammo--; this.cool = this.rapid && w.id === "pistol" ? 0.045 : w.rate; if (this.rapid && w.id === "pistol") w.ammo++; if (!w.ammo) { this.emit("empty"); this.autoT = 0.22; }
    const g = this.gun, muzzle = g.localToWorld(g.userData.muzzle.clone());
    this.camera.getWorldDirection(_dir); const base = _dir.clone(), sp = this.spread();
    const shots = [];
    for (let i = 0; i < w.pellets; i++) {
      // a disc of spread around the reticle; then check the muzzle's path to that point (includeDead = true so corpses react!)
      const r = sp * Math.sqrt(Math.random()), a = Math.random() * 6.283;
      const side = _u.set(base.z, 0, -base.x).normalize(), upv = _w.crossVectors(side, base);
      const d = base.clone().addScaledVector(side, Math.cos(a) * r).addScaledVector(upv, Math.sin(a) * r).normalize();
      const aimed = this.trace(this.camera.position, d, w.range, true);
      const to = aimed.point.clone().sub(muzzle), len = to.length();
      if (len > 0.05) to.divideScalar(len); else to.copy(d);
      // WYSIWYG: if crosshair hit a ped/target, only block if solid world geometry is between muzzle and target
      // (prevents upward muzzle angle from hitting the enemy's own chest/arm or whiffing past the edge of their head!)
      if (aimed.ped || aimed.obj) {
        const wall = len > 0.25 ? this.world.grid.hit(muzzle, aimed.point, true) : { t: 1 };
        if (wall.t < 0.96) {
          shots.push([{ t: wall.t * len, point: muzzle.clone().addScaledVector(to, wall.t * len), normal: new THREE.Vector3(wall.nx, wall.ny, wall.nz), kind: "hard", ped: null, head: false, zone: null, bone: null, obj: null }, to]);
        } else {
          shots.push([aimed, to]);
        }
      } else {
        shots.push([len > 0.05 ? this.trace(muzzle, to, len + 0.05, true) : aimed, to]);
      }
    }

    // the gun goes off
    if (this.fun) {   // a jet of water, no flash, no brass
      const dirW = shots[0][1];
      this.fx.sparks(muzzle, w.pellets > 1 ? 30 : 14, dirW, w.pellets > 1 ? 9 : 7, 0x8fd8ff, 0.55);
      this.fx.puff(muzzle, dirW.clone().multiplyScalar(2.5), w.pellets > 1 ? 0.5 : 0.25, 0.5, 0xd8f4ff, 0.35);
      if (w.id === "shotgun") this.pumpT = 0.0001;
    } else {
      const fl = g.userData.flash; fl.visible = true; this.flashT = 0.045; fl.rotation.z = Math.random() * 6.28; fl.scale.setScalar(0.8 + Math.random() * 0.5);
      this.fx.puff(muzzle, shots[0][1].clone().multiplyScalar(0.7), w.pellets > 1 ? 0.6 : 0.35, 0.9, 0xb8b2a8, 0.3);
      if (w.id === "shotgun") { this.spent = true; this.pumpT = 0.0001; } else this.eject("brass");
    }
    this.kick = 1; this.bloom = Math.min(0.03, this.bloom + 0.012);
    this.rig.recoil += w.recoil + Math.random() * w.recoil * 0.5; this.rig.yaw += (Math.random() - 0.5) * w.recoil * 0.4;
    if (w.pellets > 1 ? this.sfx.boom : this.sfx.shot) (w.pellets > 1 ? this.sfx.boom : this.sfx.shot)(0, 0);
    this.hudSync();

    // count shotgun head pellets per ped so close/mid shotgun blasts cleanly decapitate
    const sgHead = w.pellets > 1 ? new Map() : null;
    if (sgHead) {
      for (const [hit] of shots) {
        if (!hit.ped || (!hit.head && hit.zone !== "neck")) continue;
        const st = sgHead.get(hit.ped) || { n: 0, headN: 0, minT: Infinity, done: false };
        st.n++; if (hit.head) st.headN++; st.minT = Math.min(st.minT, hit.t);
        sgHead.set(hit.ped, st);
      }
    }

    // what it hit: people take every pellet with anatomical damage; walls get a hole each
    let marked = null, sounds = 0, cine = false, headMark = false;
    const markPri = { hurt: 1, incap: 2, dead: 3 };
    for (const [hit, to] of shots) {
      if (hit.obj) { hit.obj.hit(w.damage, hit.point); this.fx.sparks(hit.point, 5, hit.normal, 3, 0xffc070, 0.2); marked = marked || "hurt"; continue; }
      // a headshot with a single round: maybe the bullet cam (main.js decides); it lands the shot when the round arrives
      if (hit.ped && hit.head && w.pellets === 1 && !hit.ped.dead && this.onHeadshot && !cine) {
        const pd = hit.ped, pt = hit.point.clone(), dd = to.clone(), nrm = hit.normal.clone(), bone = hit.bone, from = this.player.pos.clone();
        const apply = () => {
          const r = this.peds.damage(pd, { point: pt, dir: dd, normal: nrm, damage: w.damage, head: true, zone: "head", bone, from, byPlayer: true, force: 6.5 });
          if (this.hud.hitmark) this.hud.hitmark(r === "dead", true, false);
          if (this.sfx.impact) this.sfx.impact("flesh", 0, 0);
          if (this.fun) this.fx.sparks(pt, 12, dd, 3, 0x8fd8ff, 0.5);
          else { this.fx.puff(pt, dd.clone().multiplyScalar(1.4), 0.55, 0.9, 0x5a0808, 0.75); this.fx.sparks(pt, 10, dd, 3, 0x4a0606, 0.5); }
        };
        if (this.onHeadshot(hit, dd, muzzle.clone(), apply)) { cine = true; continue; }
        headMark = true;
      }
      if (hit.ped) {
        const fall = w.pellets > 1 ? THREE.MathUtils.clamp(1 - (hit.t - 8) / 40, 0.3, 1) : 1;
        let z = hit.zone || (hit.head ? "head" : "chest");
        const mult = ZONE_DMG[z] ?? 1.0;
        let decap = false, isHead = hit.head;
        if (sgHead && (hit.head || z === "neck")) {
          const st = sgHead.get(hit.ped);
          if (st && !st.done && ((st.headN >= 1 && st.minT < 16) || (st.headN >= 2 && st.minT < 28) || (st.headN >= 1 && st.n >= 2 && st.minT < 20))) {
            decap = true; isHead = true; st.done = true;
            if (!hit.ped.dead) headMark = true;
          } else if (w.pellets > 1 && hit.head && st && st.minT >= 28) {
            isHead = false; z = "neck"; // distant single stray pellet grazes instead of blowing head off (the zone too, or damage() still reads it as a headshot)
          }
        }
        const dmg = w.damage * fall * (isHead && w.pellets > 1 ? 3.5 : z === "neck" && hit.head ? (ZONE_DMG.neck ?? 1.0) : mult);
        const force = w.pellets > 1 ? (decap ? 8.5 : 7.2 * fall) : (isHead ? 5.0 : 3.8);
        const r = this.peds.damage(hit.ped, {
          point: hit.point, dir: to, normal: hit.normal, damage: dmg,
          head: isHead, zone: decap ? "head" : z, bone: hit.bone, decap,
          from: this.player.pos, force, byPlayer: true
        });
        if (this.fun) this.fx.sparks(hit.point, 8, to, 2.4, 0x8fd8ff, 0.4);
        else {
          this.fx.puff(hit.point, to.clone().multiplyScalar(0.6), decap ? 0.55 : 0.24, decap ? 0.8 : 0.45, 0x4a0c0c, 0.6);
          this.fx.sparks(hit.point, decap ? 10 : 4, to, decap ? 3.2 : 1.6, 0x3a0606, 0.4);
        }
        if (sounds++ < 2 && this.sfx.impact) this.sfx.impact("flesh", hit.t, 0);
        if (r !== "body" && (markPri[r] || 0) > (markPri[marked] || 0)) marked = r;
      } else if (hit.t < w.range) {
        const n = hit.normal, sand = hit.kind === "sand";
        if (this.fun) { this.fx.sparks(hit.point, 10, n, 2.2, 0x8fd8ff, 0.45); this.fx.puff(hit.point.clone().addScaledVector(n, 0.05), n.clone().multiplyScalar(0.6), 0.3, 0.5, 0xd8f4ff, 0.4); if (sounds++ < 2 && this.sfx.impact) this.sfx.impact("hard", hit.t, 0); continue; }
        if (!sand) this.fx.hole(hit.point, n);
        this.fx.puff(hit.point.clone().addScaledVector(n, 0.05), n.clone().multiplyScalar(0.8), sand ? 0.5 : 0.35, sand ? 1.1 : 0.8, sand ? 0xcdb48a : 0x9a948a, w.pellets > 1 ? 0.3 : 0.5);
        this.fx.sparks(hit.point, sand ? 8 : 5, n, sand ? 1.4 : 2.4, sand ? 0x5a4a30 : 0xffb050, sand ? 0.5 : 0.18);
        if (sounds++ < 2 && this.sfx.impact) this.sfx.impact(sand ? "sand" : "hard", hit.t, 0);
      }
    }
    if (marked && this.hud.hitmark) this.hud.hitmark(marked === "dead", headMark, marked === "incap");
    if (this.peds) this.peds.alarm(this.player.pos.x, this.player.pos.z, w.pellets > 1 ? 70 : 55);
    if (this.onShot) this.onShot(this.player.pos, shots[0][0]);
    SHOT(this.owner, w.id, shots.map(([h]) => [h.point, h.normal, h.ped ? 2 : h.t >= w.range ? 0 : h.kind === "sand" ? 3 : 1]));
  }
  // somebody else's shot: the flash, the brass, where the rounds went
  showShot(id, hits) {
    if (!this.weapon || this.weapon.id !== id) this.equipId(id);
    const g = this.gun, w = this.weapon; if (!g || !hits || !hits.length) return;
    const near = this.near ? this.near() : { d: 0, pan: 0 }, drawn = this.player.model && this.player.model.visible;
    const muzzle = drawn ? g.localToWorld(g.userData.muzzle.clone()) : this.player.pos.clone().setY(this.player.pos.y + 1.4), dir = hits[0][0].clone().sub(muzzle).normalize();
    if (drawn && !this.fun) { const fl = g.userData.flash; fl.visible = true; this.flashT = 0.045; fl.rotation.z = Math.random() * 6.28; fl.scale.setScalar(0.8 + Math.random() * 0.5); if (id === "shotgun") { this.spent = true; this.pumpT = 0.0001; } else this.eject("brass"); }
    this.fx.puff(muzzle, dir.clone().multiplyScalar(0.7), 0.4, 0.9, this.fun ? 0xd8f4ff : 0xb8b2a8, 0.3);
    this.kick = 1; this.target.copy(hits[0][0]);
    const s = w.pellets > 1 ? this.sfx.boom : this.sfx.shot; if (s) s(near.d, near.pan);
    for (const [p, n, kind] of hits) {
      if (!kind) continue;
      if (kind === 2) { if (!this.fun) this.fx.puff(p, dir.clone().multiplyScalar(0.6), 0.24, 0.45, 0x4a0c0c, 0.6); continue; }
      if (kind === 1 && !this.fun) this.fx.hole(p, n);
      this.fx.puff(p.clone().addScaledVector(n, 0.05), n.clone().multiplyScalar(0.8), 0.4, 0.9, kind === 3 ? 0xcdb48a : 0x9a948a, 0.4);
      this.fx.sparks(p, 5, n, 2, this.fun ? 0x8fd8ff : kind === 3 ? 0x5a4a30 : 0xffb050, 0.2);
    }
  }

  // nearest thing along o + d*t: buildings and posts, the ground, 11-part skeletal people, other targets
  trace(o, d, max, includeDead = false) {
    let best = max, normal = new THREE.Vector3(0, 1, 0), kind = "air", ped = null, head = false, zone = null, bone = null;
    const end = _e.copy(o).addScaledVector(d, max), h = this.world.grid.hit(o, end, true);
    if (h.t < 1) { best = h.t * max; normal.set(h.nx, h.ny, h.nz); kind = "hard"; }
    // the ground: march, then bisect (handles slopes and embankments for any ray pitch)
    {
      let prev = 0;
      for (let t = 0.5; t <= best; t += 0.5) {
        const y = o.y + d.y * t, x = o.x + d.x * t, z = o.z + d.z * t;
        if (y < this.world.heightAt(x, z)) {
          let lo = prev, hi = t;
          for (let i = 0; i < 8; i++) { const m = (lo + hi) / 2; if (o.y + d.y * m < this.world.heightAt(o.x + d.x * m, o.z + d.z * m)) hi = m; else lo = m; }
          best = hi; normal.set(0, 1, 0); kind = this.world.heightAt(o.x + d.x * hi, o.z + d.z * hi) < -0.01 ? "sand" : "hard"; break;
        }
        prev = t;
      }
    }
    // people: 11-part skeletal hitboxes (head, neck, chest, pelvis, upper/lower arms, thighs/shins)
    if (this.peds) {
      const P = this.peds.peds;
      for (let i = 0; i < P.length; i++) {
        const pd = P[i], g = pd.h.group;
        if (pd.hero && (pd.hero === this.owner || pd.inCar)) continue;
        if ((!includeDead && pd.dead) || !g.visible || (i >= this.peds.limit && !pd.cop && !pd.npc && !pd.extra && !pd.driver)) continue;
        const ph = tracePed(o, d, best, pd);
        if (ph && ph.t < best) {
          best = ph.t; ped = pd; head = ph.head; zone = ph.zone; bone = ph.bone; kind = "flesh";
          normal.copy(ph.normal);
        }
      }
    }
    // other targets (the police helicopter & drones)
    let obj = null;
    if (this.targets) for (const tg of this.targets()) { const tt = raySphere(o, d, best, tg.c, tg.r); if (tt < best) { best = tt; obj = tg; ped = null; head = false; zone = null; bone = null; kind = "metal"; normal.copy(d).negate(); } }
    return { t: best, point: o.clone().addScaledVector(d, best), normal, kind, ped, head, zone, bone, obj };
  }

  // after the clips: raise the arms onto the aim, seat the gun
  pose(dt = 0.016) {
    const B = this.B, w = this.weapon, show = !this.hideMeshes && (!this.player.model || this.player.model.visible);
    for (const [id, m] of Object.entries(this.models)) m.visible = show && !!B && !!w && w.id === id;
    this.bat.visible = show && !!B && !!w && !!w.melee && !w.blade;
    this.blade.visible = show && !!B && !!w && !!w.blade;
    if (this.bloody > 0 && this.blade.userData.steel && !this.fun) { this.bloody = Math.max(0, this.bloody - dt * 0.01); this.blade.userData.steel.color.setHex(0x9a9da2).lerp(_bloodC, 0.75 * Math.min(1, this.bloody * 1.4)); }
    if (!B || !show) return;
    if (!w || w.melee) return this.poseMelee(B, w, dt);
    const a = this.aim, up = _up.set(0, 1, 0), yaw = this.player.yaw, fwd = _f.set(Math.sin(yaw), 0, Math.cos(yaw));
    const chest = wpos(B.chest, _c);
    this.aimDir.copy(this.target).sub(chest).normalize();
    const D = this.aimDir;
    if (a > 0.01) {   // the chest follows the aim's pitch
      _q.setFromUnitVectors(fwd, _t.copy(fwd).multiplyScalar(Math.cos(Math.asin(THREE.MathUtils.clamp(D.y, -0.9, 0.9)) * 0.6)).setY(D.y * 0.6).normalize());
      _q.slerpQuaternions(_id, _q, a); turnWorld(B.chest, _q);
    }
    if (w.hold === "long") return this.poseLong(B, a, up, fwd, D);
    const gun = this.gun;
    if (a > 0.01) {
      const sL = wpos(B.armL[0], _sl), sR = wpos(B.armR[0], _sr), mid = _m.copy(sL).add(sR).multiplyScalar(0.5), right = _r.copy(sR).sub(sL).normalize();
      const k = this.kick;
      const T = _t.copy(mid).addScaledVector(D, 0.5 - k * 0.05).addScaledVector(up, -0.05 + k * 0.03).addScaledVector(right, 0.03);
      ik(B.armR, T, _p.set(0, -1, 0).addScaledVector(right, 0.9), a);
      point(B.armR[2], B.armR[3], _v.copy(D).addScaledVector(up, -0.5).addScaledVector(right, -0.35).normalize(), a);
      const TL = _tl.copy(T).addScaledVector(right, -0.05).addScaledVector(D, -0.03).addScaledVector(up, -0.035);
      ik(B.armL, TL, _p.set(0, -1, 0).addScaledVector(right, -0.9), a);
      point(B.armL[2], B.armL[3], _v.copy(D).multiplyScalar(0.3).addScaledVector(right, 0.8).addScaledVector(up, -0.3).normalize(), a);
    }
    // the gun: in the palm, barrel along the aim when raised, angled down and forward when not
    const hand = wpos(B.armR[2], _h), fing = wpos(B.armR[3], _fg).sub(hand).normalize();
    const lowBarrel = _lb.copy(fing).multiplyScalar(0.7).addScaledVector(fwd, 0.7).normalize();
    gunQuat(_q1, lowBarrel, _gu.copy(fwd).addScaledVector(up, 0.2));
    const aimBarrel = _ab.copy(D); if (this.kick > 0.01) aimBarrel.addScaledVector(up, this.kick * 0.25).normalize();
    gunQuat(_q2, aimBarrel, up);
    gun.quaternion.slerpQuaternions(_q1, _q2, a);
    gun.position.copy(hand).addScaledVector(fing, 0.045 * (1 - a)).addScaledVector(D, 0.055 * a).addScaledVector(up, -0.01 * a);
  }
  // a long gun: placed first (stock in the shoulder when aimed, across the body when not), then both hands go to it
  poseLong(B, a, up, fwd, D) {
    const gun = this.gun, U = gun.userData, k = this.kick;
    const sL = wpos(B.armL[0], _sl), sR = wpos(B.armR[0], _sr), right = _r.copy(sR).sub(sL).normalize();
    // aimed: butt in the shoulder pocket, barrel on the reticle, kicked up and back by recoil
    const aimB = _ab.copy(D).addScaledVector(up, k * 0.3).normalize();
    gunQuat(_q2, aimB, up);
    const butt2 = _t.copy(sR).addScaledVector(right, -0.07).addScaledVector(up, -0.045).addScaledVector(D, -0.03 - k * 0.06);
    const p2 = _tl.copy(U.butt).applyQuaternion(_q2).negate().add(butt2);
    // carried: muzzle down and across to the left, grip by the right hip
    const lowB = _lb.copy(fwd).multiplyScalar(0.62).addScaledVector(up, -0.55).addScaledVector(right, -0.45).normalize();
    gunQuat(_q1, lowB, _gu.copy(fwd).addScaledVector(up, 0.5).normalize());
    const p1 = _m.copy(sR).addScaledVector(up, -0.42).addScaledVector(fwd, 0.2).addScaledVector(right, -0.02);
    gun.quaternion.slerpQuaternions(_q1, _q2, a); gun.position.lerpVectors(p1, p2, a);
    // the pump rides back and forth on the magazine tube
    const pt = this.pumpT, stroke = pt <= 0 ? 0 : pt < 0.12 ? 0 : pt < 0.25 ? (pt - 0.12) / 0.13 : pt < 0.38 ? 1 - (pt - 0.25) / 0.13 : 0;
    U.pumpMesh.position.z = -0.085 * stroke;
    gun.updateMatrixWorld(true);
    const gz = _v.set(0, 0, 1).applyQuaternion(gun.quaternion), gy = _w.set(0, 1, 0).applyQuaternion(gun.quaternion);
    // hands: the wrist sits a little behind and above where the palm closes
    const rh = gun.localToWorld(_h.copy(U.grip)).addScaledVector(gz, -0.05).addScaledVector(gy, 0.02);
    ik(B.armR, rh, _p.set(0, -1, 0).addScaledVector(right, 0.8));
    point(B.armR[2], B.armR[3], _fg.copy(gz).multiplyScalar(0.4).addScaledVector(gy, -0.8).addScaledVector(right, -0.3).normalize());
    const lh = gun.localToWorld(_e.copy(U.pump).add(_hc.set(0, 0, -0.085 * stroke))).addScaledVector(gy, -0.045).addScaledVector(gz, -0.03);
    ik(B.armL, lh, _p.set(0, -1, 0).addScaledVector(right, -0.6));
    point(B.armL[2], B.armL[3], _fg.copy(gz).multiplyScalar(0.6).addScaledVector(gy, -0.5).addScaledVector(right, 0.5).normalize());
  }
}
// orientation with the barrel (+z) along `barrel` and the top (+y) toward `up`
function gunQuat(q, barrel, up) {
  _gx.crossVectors(up, barrel); if (_gx.lengthSq() < 1e-6) _gx.set(1, 0, 0); _gx.normalize(); _gy.crossVectors(barrel, _gx);
  return q.setFromRotationMatrix(_gm.makeBasis(_gx, _gy, barrel));
}
const _bloodC = new THREE.Color(0x5a0a0c);
const _dir = new THREE.Vector3(), _e = new THREE.Vector3(), _hc = new THREE.Vector3(), _ca = new THREE.Vector3(), _cb = new THREE.Vector3();
const _up = new THREE.Vector3(), _f = new THREE.Vector3(), _c = new THREE.Vector3(), _q = new THREE.Quaternion(), _id = new THREE.Quaternion(), _t = new THREE.Vector3();
const _sl = new THREE.Vector3(), _sr = new THREE.Vector3(), _m = new THREE.Vector3(), _r = new THREE.Vector3(), _p = new THREE.Vector3(), _v = new THREE.Vector3(), _tl = new THREE.Vector3();
const _h = new THREE.Vector3(), _fg = new THREE.Vector3(), _lb = new THREE.Vector3(), _ab = new THREE.Vector3(), _q1 = new THREE.Quaternion(), _q2 = new THREE.Quaternion();
const _gu = new THREE.Vector3(), _gx = new THREE.Vector3(), _gy = new THREE.Vector3(), _gm = new THREE.Matrix4();
