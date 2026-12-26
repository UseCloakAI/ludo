/* The cars of Vela Keys: eight original models (and three liveries) from six made-up makers.

   Each body is lofted, not extruded: shellOf(m) turns a model's `body` spec (a roof/bonnet line, how the nose and
   tail drop, round off and lean, how the sides bow below the belt and tuck in above it) into curves, and the shell is
   skinned ring by ring along its length, denser over the wheel arches and toward each face. The nose and tail close
   with caps that follow their face; the cabin is a tub cut at the shut lines (rear quarter, doors), so a gap reads as
   a real shut line, with dark liners behind every opening and under every arch so the shell never reads hollow. Over
   the cabin sits the greenhouse (pillars, cant rails, a crowned roof) and its glass. Bumpers wrap round each end;
   grilles, lamps, plates and badges are patches laid on the face, standing off it so they never z-fight.

   Two looks per model: lod 0 (everything, cabin included) for cars near the camera, lod 1 (same outline, fewer
   rings, no cabin) for the rest. lowtide/tools/carshot/shot.mjs renders any model to a picture without a browser.

   Everything is flat-shaded with colours per vertex (PS1). Two extra attributes: aPaint (1 where the body colour
   shows, 0 on trim, glass surrounds, tyres, interior) and aGlow (lamps that light themselves). The shell is
   subdivided to a fine, even mesh for a car that's been hit, so a dent has vertices to move; the subdivided shell
   lies exactly on the clean one (flat shading, the same faces split), so a car never changes model or looks any
   cheaper when it's hurt, it only dents.

   Car frame: +z forward, +y up, +x the driver's side (Vela Keys drives on the right, wheel on the left). */
import * as THREE from "three";
import { GFX } from "./gfx/mode.js?v=dev";
import { creaseNormals, hdBody, hdGlass, hdWheel } from "./gfx/cars.js?v=dev";
import { daylight, probe } from "./city/surfaces.js?v=dev";

const TRIM = [0.09, 0.09, 0.1], CHROME = [0.62, 0.63, 0.66], RUBBER = [0.06, 0.06, 0.065], DASH = [0.11, 0.11, 0.12];

/* ---------------- the models ---------------- */
// outline: the side silhouette from the front bottom corner, up and over the top, to the rear bottom corner
// (the bottom edge and the wheel arches are added). cab: the cabin tub's ends (zr..zf) and the greenhouse
// (roof from zrr to zrf at roof height, belt line at belt). Physics in SI units.
export const MODELS = [
  { id: "marlin", name: "Snapper", brand: "varo", kind: "saloon", L: 4.66, W: 1.84, wheelR: 0.34, axle: [1.42, -1.36], track: 1.56, clear: 0.24, doors: 4,
    outline: [[2.33, 0.26], [2.35, 0.56], [2.28, 0.78], [1.95, 0.86], [1.0, 0.95], [-1.25, 0.95], [-2.18, 0.92], [-2.32, 0.82], [-2.34, 0.54], [-2.3, 0.26]],
    body: { nose: { z: 2.34, top: 0.79, lean: 0.12, round: 0.13, drop: 0.035, chin: 0.05, bowF: 0.06 }, tail: { z: -2.33, top: 0.93, lean: 0.07, round: 0.11, drop: 0.03, chin: 0.07, bowF: 0.05 }, top: [[2.22, 0.79], [1.7, 0.86], [1.0, 0.95], [-1.25, 0.95], [-1.6, 0.97], [-2.0, 0.975], [-2.26, 0.93]], bow: 0.035, tuck: 0.05, rs: 0.08, crown: 0.03 },
    cab: { zr: -1.25, zf: 1.0, zrr: -0.725, zrf: 0.245, belt: 0.95, roof: 1.44, zB: -0.12, inset: 0.17 },
    lamps: { head: [2.3, 0.66, 0.62], tail: [-2.33, 0.76, 0.66] }, seat: [0.38, 0.58, 0.1], wheelAt: [0.38, 1.02, 0.5],
    phys: { mass: 1450, power: 150, top: 52, grip: 1.0, cg: 0.52, drag: 0.36, brake: 1.0 } },
  { id: "skiff", name: "Skiff", brand: "pico", kind: "hatchback", L: 3.92, W: 1.74, wheelR: 0.31, axle: [1.22, -1.2], track: 1.48, clear: 0.22, doors: 4,
    outline: [[1.96, 0.24], [1.98, 0.54], [1.9, 0.76], [1.55, 0.84], [0.86, 0.93], [-1.62, 0.94], [-1.92, 0.9], [-1.97, 0.72], [-1.96, 0.46], [-1.92, 0.24]],
    body: { nose: { z: 1.98, top: 0.74, lean: 0.12, round: 0.19, drop: 0.035, chin: 0.05, bowF: 0.06 }, tail: { z: -1.97, top: 0.92, lean: 0.02, round: 0.1, drop: 0.02, chin: 0.06, bowF: 0.04 }, top: [[1.86, 0.74], [1.4, 0.84], [0.86, 0.93], [-1.62, 0.93], [-1.8, 0.93], [-1.95, 0.92]], bow: 0.035, tuck: 0.05, rs: 0.08, crown: 0.028 },
    cab: { zr: -1.62, zf: 0.86, zrr: -1.29, zrf: 0.065, belt: 0.93, roof: 1.51, zB: -0.28, inset: 0.15, hatch: true },
    lamps: { head: [1.95, 0.64, 0.58], tail: [-1.95, 0.78, 0.64] }, seat: [0.36, 0.56, -0.06], wheelAt: [0.36, 1.0, 0.34],
    phys: { mass: 1080, power: 90, top: 46, grip: 0.98, cg: 0.5, drag: 0.34, brake: 1.0 } },
  { id: "heron", name: "Heron", brand: "halvard", kind: "estate", L: 4.82, W: 1.84, wheelR: 0.34, axle: [1.48, -1.4], track: 1.56, clear: 0.24, doors: 4,
    outline: [[2.41, 0.26], [2.43, 0.56], [2.36, 0.78], [2.02, 0.86], [1.08, 0.95], [-2.22, 0.95], [-2.39, 0.9], [-2.42, 0.54], [-2.38, 0.26]],
    body: { nose: { z: 2.42, top: 0.8, lean: 0.12, round: 0.13, drop: 0.035, chin: 0.05, bowF: 0.06 }, tail: { z: -2.42, top: 0.94, lean: 0.03, round: 0.1, drop: 0.02, chin: 0.07, bowF: 0.04 }, top: [[2.3, 0.8], [1.75, 0.88], [1.08, 0.95], [-2.22, 0.95], [-2.39, 0.94]], bow: 0.035, tuck: 0.05, rs: 0.08, crown: 0.028 },
    cab: { zr: -2.22, zf: 1.08, zrr: -2.065, zrf: 0.455, belt: 0.95, roof: 1.525, zB: -0.06, zB2: -1.02, inset: 0.16, hatch: true },
    lamps: { head: [2.38, 0.66, 0.62], tail: [-2.41, 0.78, 0.68] }, seat: [0.38, 0.58, 0.16], wheelAt: [0.38, 1.02, 0.56],
    phys: { mass: 1560, power: 140, top: 50, grip: 0.97, cg: 0.55, drag: 0.37, brake: 1.0 } },
  { id: "tarpon", name: "Tarpon", brand: "bulwark", kind: "pickup", L: 5.2, W: 1.96, wheelR: 0.39, axle: [1.66, -1.62], track: 1.68, clear: 0.34, doors: 2,
    outline: [[2.6, 0.38], [2.62, 0.68], [2.56, 0.98], [2.15, 1.08], [1.05, 1.14], [-0.45, 1.14], [-2.56, 1.12], [-2.6, 0.92], [-2.6, 0.56], [-2.56, 0.38]],
    body: { nose: { z: 2.62, top: 1.04, lean: 0.1, round: 0.08, drop: 0.03, chin: 0.04, bowF: 0.04 }, tail: { z: -2.6, top: 1.12, lean: 0, round: 0.04, drop: 0, chin: 0.04, bowF: 0 }, top: [[2.52, 1.04], [1.8, 1.1], [1.05, 1.14], [-0.45, 1.14], [-2.6, 1.12]], bow: 0.02, tuck: 0.05, rs: 0.07, crown: 0.03 },
    cab: { zr: -0.45, zf: 1.05, zrr: -0.395, zrf: 0.51, belt: 1.14, roof: 1.76, zB: -0.42, inset: 0.15, flatBack: true },
    bed: { z0: -2.56, z1: -0.5, floor: 0.96 },   // the floor sits clear of the rear tyres at full bump (it was 4 cm over them)
    lamps: { head: [2.6, 0.86, 0.66], tail: [-2.6, 0.94, 0.78] }, seat: [0.42, 0.8, -0.05], wheelAt: [0.42, 1.2, 0.52],
    phys: { mass: 2050, power: 190, top: 47, grip: 0.92, cg: 0.72, drag: 0.46, brake: 0.95 } },
  { id: "barracuda", name: "Moray", brand: "ardent", kind: "coupe", L: 4.7, W: 1.9, wheelR: 0.35, axle: [1.45, -1.4], track: 1.62, clear: 0.2, doors: 2,
    outline: [[2.35, 0.22], [2.38, 0.48], [2.3, 0.64], [1.85, 0.76], [0.78, 0.86], [-1.55, 0.88], [-2.18, 0.86], [-2.34, 0.76], [-2.35, 0.48], [-2.3, 0.22]],
    body: { nose: { z: 2.38, top: 0.6, lean: 0.14, round: 0.192, drop: 0.03, chin: 0.04, bowF: 0.08 }, tail: { z: -2.36, top: 0.85, lean: 0.08, round: 0.12, drop: 0.02, chin: 0.08, bowF: 0.05 }, top: [[2.24, 0.6], [1.6, 0.74], [0.78, 0.86], [-1.55, 0.86], [-1.9, 0.88], [-2.28, 0.87]], bow: 0.045, tuck: 0.05, rs: 0.09, crown: 0.035 },
    cab: { zr: -1.55, zf: 0.78, zrr: -0.69, zrf: -0.055, belt: 0.86, roof: 1.26, zB: -0.62, inset: 0.19 },
    lamps: { head: [2.34, 0.56, 0.64], tail: [-2.35, 0.7, 0.7] }, seat: [0.4, 0.46, -0.33], wheelAt: [0.4, 0.88, 0.06],
    phys: { mass: 1480, power: 290, top: 66, grip: 1.12, cg: 0.46, drag: 0.32, brake: 1.15 } },
  { id: "pelican", name: "Pelican", brand: "ostra", kind: "van", L: 5.0, W: 1.98, wheelR: 0.37, axle: [1.62, -1.48], track: 1.7, clear: 0.28, doors: 2,
    outline: [[2.5, 0.3], [2.52, 0.6], [2.44, 0.9], [2.05, 1.02], [1.08, 1.08], [-0.15, 1.1], [-0.22, 1.98], [-2.38, 1.98], [-2.48, 1.84], [-2.5, 0.6], [-2.46, 0.3]],
    body: { nose: { z: 2.52, top: 0.92, lean: 0.14, round: 0.12, drop: 0.03, chin: 0.05, bowF: 0.06 }, tail: { z: -2.5, top: 1.95, lean: 0.03, round: 0.06, drop: 0.03, chin: 0.05, bowF: 0.02 }, top: [[2.38, 0.92], [1.7, 1.02], [1.08, 1.08], [-0.22, 1.98], [-2.47, 1.98]], bow: 0.03, tuck: 0.05, rs: 0.08, crown: 0.025 },
    cab: { zr: -0.22, zf: 1.08, zrr: -0.22, zrf: 0.545, belt: 1.08, roof: 1.98, zB: -0.2, inset: 0.1, flatBack: true },
    cargo: true,
    lamps: { head: [2.5, 0.78, 0.68], tail: [-2.51, 0.98, 0.84] }, seat: [0.44, 0.78, 0.0], wheelAt: [0.44, 1.18, 0.56],
    phys: { mass: 2250, power: 160, top: 40, grip: 0.9, cg: 0.85, drag: 0.55, brake: 0.9 } }
];
// three liveries: the island's police cruiser, tactical SWAT van, and cabs (their own colours, built in)
MODELS.push(Object.assign({}, MODELS[0], { id: "cruiser", name: "Safety Cruiser", livery: "police", phys: Object.assign({}, MODELS[0].phys, { power: 210, top: 60, grip: 1.08 }) }));
MODELS.push(Object.assign({}, MODELS[5], { id: "swat", name: "MKPD Tactical", livery: "swat", phys: Object.assign({}, MODELS[5].phys, { mass: 2800, power: 260, top: 52, grip: 1.02 }) }));
MODELS.push(Object.assign({}, MODELS[0], { id: "cab", name: "Keys Cab", livery: "taxi" }));
// Keep previous indices stable for traffic and existing saves.
MODELS.push(
  { id:"osprey", name:"Osprey", brand:"bulwark", kind:"SUV", L:4.93, W:1.99,
    wheelR:.398, axle:[1.54,-1.49], track:1.7, clear:.32, doors:4,
    outline:[[2.46,.34],[2.46,.87],[2.35,1.04],[1.1,1.16],[-2.22,1.16],[-2.45,1.08],[-2.45,.34]],
    body:{ nose:{z:2.46,top:1.05,lean:.09,round:.082,drop:.024,chin:.06,bowF:.034},
      tail:{z:-2.45,top:1.15,lean:.03,round:.068,drop:.02,chin:.05,bowF:.03},
      top:[[2.37,1.05],[1.9,1.11],[1.1,1.16],[-2.22,1.16],[-2.42,1.15]],bow:.024,tuck:.045,rs:.061,crown:.026 },
    cab:{zr:-2.22,zf:1.1,zrr:-1.92,zrf:.53,belt:1.16,roof:1.84,zB:-.06,zB2:-1.08,inset:.137,hatch:true},
    lamps:{head:[2.43,.87,.68],tail:[-2.44,.92,.76]},seat:[.42,.81,.14],wheelAt:[.42,1.23,.55],
    phys:{mass:2140,power:240,top:51,grip:.96,cg:.74,drag:.47,brake:1,
      handling:{drive:"awd",tcs:.75,esc:.8,drift:.4,rd:.56,lsd:.35,fz:1.34,zeta:.5,wbBias:.04,izScale:1.04,hLatScale:.62,latScale:.94,maxRoll:.21}} },
  { id:"manta", name:"Manta GT", brand:"halvard", kind:"coupe", L:4.98,W:1.94,
    wheelR:.354,axle:[1.58,-1.44],track:1.65,clear:.215,doors:2,
    outline:[[2.49,.22],[2.49,.65],[2.4,.81],[.71,.95],[-1.54,.95],[-2.42,.91],[-2.49,.22]],
    body:{ nose:{z:2.49,top:.81,lean:.08,round:.105,drop:.02,chin:.09,bowF:.056},
      tail:{z:-2.49,top:.91,lean:.07,round:.08,drop:.015,chin:.08,bowF:.047},
      top:[[2.41,.81],[1.81,.88],[.71,.95],[-1.54,.95],[-2.16,.975],[-2.42,.91]],bow:.05,tuck:.074,rs:.066,crown:.044 },
    cab:{zr:-1.54,zf:.71,zrr:-.91,zrf:.08,belt:.95,roof:1.365,zB:-.6,inset:.19},
    lamps:{head:[2.47,.675,.67],tail:[-2.48,.73,.69]},seat:[.41,.53,-.26],wheelAt:[.41,.95,.16],
    phys:{mass:1690,power:265,top:61,grip:1.035,cg:.49,drag:.39,brake:1.08,
      handling:{drive:"rwd",tcs:.22,esc:.36,drift:.88,rd:.49,lsd:.58,fz:1.59,zeta:.51,down:.12,wbBias:.02,izScale:.92,hLatScale:.6,latScale:1.08,maxRoll:.15}} }
);
// each model's own touches (buildModel) and its wheels (wheelGeometry): alloy, steel (with a hubcap), sport (fine spokes)
export const STYLE = {
  osprey: { wheel:"blackAlloy", rails:true }, manta: { wheel:"star", chrome:true },
  marlin: { wheel: "alloy", chrome: true, antenna: true }, cab: { wheel: "steel", antenna: true }, cruiser: { wheel: "steelBlack", antenna: true, spot: true },
  skiff: { wheel: "steel", hatch: true }, heron: { wheel: "alloy", rails: true, chrome: true }, tarpon: { wheel: "steel", truck: true, round: true },
  barracuda: { wheel: "sport", sport: true }, pelican: { wheel: "steel", van: true, round: true }, swat: { wheel: "steelBlack", van: true, round: true, spot: true }
};
export const MODEL = Object.fromEntries(MODELS.map((m, i) => [m.id, Object.assign(m, { index: i })]));
// how common each is on the street, and the paints each comes in
export const STREET = [["marlin", 26], ["skiff", 22], ["heron", 12], ["tarpon", 12], ["barracuda", 7], ["pelican", 10], ["cab", 7], ["osprey", 10], ["manta", 6]];
export const PAINTS = {
  manta:[0x903437,0x193d47,0x263441,0xf0d9aa], osprey:[0x567462,0x212229,0xbcbaba,0x913c27],
  default: [0xC23B2A, 0x2F5D8C, 0xE8E2D6, 0x2a2a2e, 0x8a8d92, 0x3F7A4A, 0xD9A441, 0x6a2a4a, 0x7a9ab8, 0xa8a08a, 0x5a3a2a, 0xf0f0f0, 0x3a5a6a, 0x8a2a2a],
  pelican: [0xf0f0f0, 0xe8e2d6, 0xa8a08a, 0x2F5D8C, 0x3a5a3a, 0x8a8d92],
  tarpon: [0x8a2a2a, 0x2a2a2e, 0xf0f0f0, 0x3a5a3a, 0x5a3a2a, 0x2F5D8C, 0xa8a08a],
  barracuda: [0xC23B2A, 0xE0C030, 0x2a2a2e, 0x2F5D8C, 0xf0f0f0, 0x3F7A4A, 0xd96a1a]
};
export function pickModel(R) { const tot = STREET.reduce((a, s) => a + s[1], 0); let r = R() * tot; for (const [id, w] of STREET) { r -= w; if (r <= 0) return MODEL[id]; } return MODEL.marlin; }
export function pickPaint(m, R) { if (m.livery) return 0xffffff; const P = PAINTS[m.id] || PAINTS.default; return P[(R() * P.length) | 0]; }
// human-readable car description for police radio & PA drones ("a red coupe", "a stolen police cruiser")
const KIND_WORD = { saloon: "sedan", hatchback: "hatchback", estate: "station wagon", pickup: "pickup truck", coupe: "coupe", van: "van" };
export function describeCar(c) {
  if (!c || !c.m) return "a vehicle";
  if (c.m.livery === "police") return "a stolen police cruiser";
  if (c.m.livery === "swat") return "a stolen tactical van";
  if (c.m.livery === "taxi") return "a yellow cab";
  const col = new THREE.Color(c.paint ?? 0x8a8d92), hsl = {}; col.getHSL(hsl);
  let name = "grey";
  if (hsl.l > 0.65) name = "white";
  else if (hsl.l < 0.06) name = "black";
  else if (hsl.s < 0.14) name = hsl.l > 0.32 ? "silver" : "grey";
  else if (hsl.h < 0.04 || hsl.h > 0.94) name = hsl.l < 0.16 ? "maroon" : "red";
  else if (hsl.h < 0.1) name = hsl.l < 0.16 ? "brown" : "orange";
  else if (hsl.h < 0.18) name = hsl.l > 0.3 ? "yellow" : "tan";
  else if (hsl.h < 0.45) name = "green";
  else if (hsl.h < 0.68) name = "blue";
  else name = "purple";
  const word = KIND_WORD[c.m.kind] || c.m.kind || "car";
  const brand = (BRANDS[c.m.brand] || {}).name;
  return `${/^[aeiou]/.test(name) ? "an" : "a"} ${name} ${brand ? brand + " " : ""}${word}`;
}

/* ---------------- building ---------------- */
/* The shell is lofted, not extruded: a row of cross-sections along the car (close together over the wheel arches
   and at the ends), each a rounded section: the rocker tucked under, sides that bow out a little, a rolled shoulder
   and a crowned top. Toward the nose and the tail the sections narrow (the corners round off in plan), lean back (the
   face slopes) and the middle of the face stands proud of its corners; a face that follows all of that closes the
   end. Over the cabin the section is a tub: the side, the shoulder, the rim under the window and the door card inside.
   The doors are their own lengths of it with a real gap at every shut line. Every part (doors, nose, tail, cargo box,
   bed) is cut from the same section, so they meet flush. */
const clamp01 = (x) => Math.max(0, Math.min(1, x));
// a smooth curve through [[z, y], ...] (monotone cubic: no overshoot), as y(z)
function curve(pts) {
  const P = pts.slice().sort((a, b) => a[0] - b[0]), n = P.length;
  if (n === 1) return () => P[0][1];
  const d = [], mk = [];
  for (let i = 0; i < n - 1; i++) d.push((P[i + 1][1] - P[i][1]) / Math.max(1e-6, P[i + 1][0] - P[i][0]));
  for (let i = 0; i < n; i++) mk.push(i === 0 ? d[0] : i === n - 1 ? d[n - 2] : d[i - 1] * d[i] <= 0 ? 0 : (d[i - 1] + d[i]) / 2);
  for (let i = 0; i < n - 1; i++) {
    if (d[i] === 0) { mk[i] = mk[i + 1] = 0; continue; }
    const a = mk[i] / d[i], b = mk[i + 1] / d[i], h = a * a + b * b; if (h > 9) { const t = 3 / Math.sqrt(h); mk[i] = t * a * d[i]; mk[i + 1] = t * b * d[i]; }
  }
  return (z) => {
    if (z <= P[0][0]) return P[0][1]; if (z >= P[n - 1][0]) return P[n - 1][1];
    let i = 0; while (z > P[i + 1][0]) i++;
    const h = P[i + 1][0] - P[i][0], t = (z - P[i][0]) / h, t2 = t * t, t3 = t2 * t;
    return (2 * t3 - 3 * t2 + 1) * P[i][1] + (t3 - 2 * t2 + t) * h * mk[i] + (-2 * t3 + 3 * t2) * P[i + 1][1] + (t3 - t2) * h * mk[i + 1];
  };
}
// everything about a model's shell that's worked out once: its curves, its side, its faces
export function shellOf(m) {
  if (m._S) return m._S;
  const B = m.body, c = m.cab, hw = m.W / 2, nose = B.nose, tail = B.tail;
  const S = { hw, nose, tail, bow: B.bow ?? 0.03, tuck: B.tuck ?? 0.05, rs: B.rs ?? 0.08, crown: B.crown ?? 0.025 };
  S.topN = curve(B.top.filter((p) => p[0] >= c.zf - 1e-6)); S.topT = curve(B.top.filter((p) => p[0] <= c.zr + 1e-6));
  S.edgeN = nose.z - nose.lean; S.edgeT = tail.z + tail.lean;
  S.zoneN = Math.min(0.42, Math.max(0.08, S.edgeN - c.zf - 0.06)); S.zoneT = Math.min(0.42, Math.max(0.08, (m.bed ? m.bed.z1 : c.zr) - S.edgeT - 0.06));
  S.archR = m.wheelR + 0.075;
  S.ym = m.clear + 0.45 * (c.belt - m.clear); S.hs = Math.max(0.2, (c.belt - m.clear) / 2);
  // the bottom of the side at z: the sill, or the arch over a wheel
  S.ybot = (z) => { let y = m.clear; for (const az of m.axle) { const d = Math.abs(z - az); if (d < S.archR) y = Math.max(y, m.wheelR + Math.sqrt(S.archR * S.archR - d * d) * 0.97); } return y; };
  // the side's half width at height y: widest a little under the middle, rolled under at the rocker; a van's box leans in over the belt
  S.sx = (y, hwz = hw) => {
    let x = hwz - S.bow * ((Math.min(y, c.belt) - S.ym) / S.hs) ** 2;
    const t = (m.clear + 0.13 - y) / 0.13; if (t > 0) x -= S.tuck * t * t;
    if (m.cargo && y > c.belt) { const u = clamp01((y - c.belt) / Math.max(0.1, c.roof - c.belt)); x -= c.inset * u * u * (3 - 2 * u); }
    return x;
  };
  S.hwEnd = (front) => hw * (1 - (front ? nose : tail).round);
  // the nose's (or tail's) face: z at height y on the centre line, leaning back toward the top; and at (x, y), where
  // the middle stands proud of the corners
  S.face = (y, front) => { const E = front ? nose : tail, s = clamp01((y - m.clear) / Math.max(0.05, E.top - m.clear)); return front ? E.z - E.lean * s ** 1.6 : E.z + E.lean * s ** 1.6; };
  S.faceXY = (x, y, front) => { const E = front ? nose : tail, k = (x / S.hwEnd(front)) ** 2; return S.face(y, front) + (front ? -1 : 1) * (E.bowF || 0) * k; };
  // the top of the body at z (the bonnet, the boot; the belt over the cabin)
  S.topAt = (z) => (z >= c.zf ? S.topN(Math.min(z, S.edgeN)) : z <= c.zr ? S.topT(Math.max(z, S.edgeT)) : c.belt);
  S.xs = S.sx(c.belt - S.rs); S.xe = S.xs - S.rs; S.rim = 0.06;   // under the windows: the shoulder's top, and where the rim starts
  m._S = S; return S;
}
// half a cross-section (x >= 0): from the rocker up the side, over the shoulder, then across the top to the middle
// (solid), or along the rim and down the door card (a tub, to y = tub)
function section(S, o) {
  const pts = [], ns = o.ns; let rs = o.rs; const yTE = o.ytop - o.crown; let ysh = yTE - rs;
  if (ysh < o.ybot + 0.06) { rs = Math.max(0.012, yTE - o.ybot - 0.06); ysh = yTE - rs; }
  for (let i = 0; i <= ns; i++) { const y = o.ybot + (ysh - o.ybot) * i / ns; pts.push([S.sx(y, o.hwz), y]); }
  const xs = pts[ns][0], xe = xs - rs, k3 = o.lod ? 2 : 3;
  for (let k = 1; k <= k3; k++) { const a = k / k3 * Math.PI / 2; pts.push([xe + rs * Math.cos(a), ysh + rs * Math.sin(a)]); }
  if (o.tub != null) { pts.push([xe - o.rim, yTE]); pts.push([xe - o.rim, Math.min(o.tub, yTE - 0.02)]); }
  else for (let k = 1; k <= k3; k++) { const x = xe * (1 - k / k3); pts.push([x, yTE + o.crown * (1 - (x / Math.max(0.01, xe)) ** 2)]); }
  return pts;
}
// station z's from z0 to z1: an even spread, close together over the arches and toward the ends' faces
function stations(m, S, z0, z1, q) {
  const out = [z0, z1], n = Math.max(1, Math.ceil((z1 - z0) / q.step)), na = q.arch;
  for (let i = 1; i < n; i++) out.push(z0 + (z1 - z0) * i / n);
  for (const az of m.axle) for (let k = 0; k <= na; k++) { const z = az - S.archR * Math.cos(Math.PI * k / na); if (z > z0 + 0.012 && z < z1 - 0.012) out.push(z); }
  for (const t of q.zone) { for (const z of [S.edgeN - S.zoneN * (1 - t), S.edgeT + S.zoneT * (1 - t)]) if (z > z0 + 0.012 && z < z1 - 0.012) out.push(z); }
  out.sort((a, b) => a - b);
  const keep = [out[0]]; for (const z of out) if (z - keep[keep.length - 1] > 0.02) keep.push(z);
  if (keep[keep.length - 1] !== z1) { if (z1 - keep[keep.length - 1] < 0.02) keep.pop(); keep.push(z1); }
  return keep;
}
// the rings of a loft: per station, its half section as [x, y, z] (in the end zones each point's z leans, bows and closes)
function rings(m, S, zs, opt) {
  const c = m.cab, out = [], zb = m.bed ? m.bed.z1 : c.zr;
  for (const zN of zs) {
    const front = zN >= c.zf - 1e-6 ? true : zN <= c.zr + 1e-6 ? false : null, E = front === null ? null : front ? S.nose : S.tail;
    const t = front === null ? 0 : front ? clamp01((zN - (S.edgeN - S.zoneN)) / S.zoneN) : clamp01((S.edgeT + S.zoneT - zN) / S.zoneT);
    let ytop = opt.tub != null ? (opt.rimAt ? opt.rimAt(zN) : c.belt) : S.topAt(zN), ybot = Math.min(S.ybot(zN), ytop - 0.16), hwz = S.hw, crown = 0;
    if (E) {
      ytop -= (E.drop || 0) * t * t; ybot += (E.chin || 0) * t * t; hwz = S.hw * (1 - E.round * t ** 2.4);
      if (opt.tub == null) crown = m.cargo && !front ? S.crown * 0.6 : S.crown * clamp01(front ? (zN - c.zf) / 0.35 : (zb - zN) / 0.35);
    }
    const pts = section(S, { ytop, ybot, hwz, crown, rs: S.rs, tub: opt.tub, rim: S.rim, ns: opt.ns, lod: opt.lod });
    const edge = front ? S.edgeN : S.edgeT;
    out.push(pts.map(([x, y]) => {
      let z = zN;
      if (E && t > 0) z += (S.face(y, front) - edge) * t ** 1.5 + (front ? -1 : 1) * (E.bowF || 0) * t * t * (x / hwz) ** 2;
      return [x, y, z];
    }));
  }
  return out;
}
const geoOf = (pos) => { const g = new THREE.BufferGeometry(); g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3)); return g; };
// the skin between rings (rings in order of z), on the sides given (1: +x, -1: -x mirrored); closed: also the edge from
// the last point back to the first (a tub's underside)
function skin(R, sides, closed = false) {
  const pos = [];
  for (const s of sides) for (let k = 0; k < R.length - 1; k++) {
    const r0 = R[k], r1 = R[k + 1], n = r0.length;
    for (let i = 0; i < (closed ? n : n - 1); i++) {
      const j = (i + 1) % n, A = r0[i], B = r0[j], C = r1[j], D = r1[i];
      for (const p of (s > 0 ? [A, B, C, A, C, D] : [A, C, B, A, D, C])) pos.push(s * p[0], p[1], p[2]);
    }
  }
  return pos;
}
// close a solid ring across both halves, row by row (the section climbs monotonically to the middle of the top), each
// point at z = zf(x, y) (the face's own curve) or the ring's own z; facing +z (plus) or -z
function endCap(ring, plus, zf = null, cols = 6) {
  const pos = [], row = (p) => { const o = []; for (let j = 0; j <= cols; j++) { const x = p[0] * (2 * j / cols - 1); o.push([x, p[1], zf ? zf(x, p[1]) : p[2]]); } return o; };
  let r0 = row(ring[0]);
  for (let i = 1; i < ring.length; i++) {
    const r1 = row(ring[i]), apex = Math.abs(ring[i][0]) < 1e-5;
    for (let j = 0; j < cols; j++) {
      const a = r0[j], b = r0[j + 1], c = r1[j + 1], d = r1[j];
      const tris = apex ? [[a, b, c]] : [[a, b, c], [a, c, d]];
      for (const t of tris) for (const p of (plus ? t : [t[0], t[2], t[1]])) pos.push(...p);
    }
    r0 = r1;
  }
  return pos;
}
// close the end of a tub piece (a door's edge): a fan from the foot of the door card round the outside; side +-1
function tubEnd(ring, plus, s) {
  const pos = [], L = ring[ring.length - 1];
  for (let k = 0; k < ring.length - 2; k++) { let t = [L, ring[k], ring[k + 1]]; if (!plus !== (s < 0)) t = [t[0], t[2], t[1]]; for (const p of t) pos.push(s * p[0], p[1], p[2]); }
  return pos;
}
// a patch on the nose's (front) or tail's face, standing off it by off: lamps, grilles, plates. Kept off the corners
function facePatch(P, S, front, x0, x1, y0, y1, off, col, glow = 0, paint = 0) {
  const lim = Math.min(S.sx(y0, S.hwEnd(front)), S.sx(y1, S.hwEnd(front))) - 0.035;
  x0 = Math.max(x0, -lim); x1 = Math.min(x1, lim); if (x1 - x0 < 0.01 || y1 - y0 < 0.004) return null;
  const nx = Math.max(1, Math.ceil((x1 - x0) / 0.09)), ny = Math.max(1, Math.ceil((y1 - y0) / 0.1)), pos = [];
  const pt = (i, j) => { const x = x0 + (x1 - x0) * i / nx, y = y0 + (y1 - y0) * j / ny; return [x, y, S.faceXY(x, y, front) + (front ? off : -off)]; };
  for (let i = 0; i < nx; i++) for (let j = 0; j < ny; j++) {
    const a = pt(i, j), b = pt(i + 1, j), c = pt(i + 1, j + 1), d = pt(i, j + 1);
    for (const p of (front ? [a, b, c, a, c, d] : [a, c, b, a, d, c])) pos.push(...p);
  }
  return P.add(geoOf(pos), col, paint, glow);
}
// a rounded, domed lens or bezel on the face: centred at (x, y), w by h, dome proud in the middle and sunk at the rim
function pod(P, S, front, x, y, w, h, off, col, glow = 0, paint = 0, pow = 0.42) {
  const lim = Math.min(S.sx(y - h / 2, S.hwEnd(front)), S.sx(y + h / 2, S.hwEnd(front))) - 0.03, x0 = Math.max(x - w / 2, -lim), x1 = Math.min(x + w / 2, lim); if (x1 - x0 < 0.02) return null;
  x = (x0 + x1) / 2; w = x1 - x0; const N = 28, R = [[1, -0.012], [0.985, 0.55], [0.93, 0.85], [0.6, 1], [0, 1]], pos = [], e = (v) => Math.sign(v) * Math.abs(v) ** pow;
  const pt = (i, [k, d]) => { const a = i / N * Math.PI * 2, px = x + e(Math.cos(a)) * w / 2 * k, py = y + e(Math.sin(a)) * h / 2 * k; return [px, py, S.faceXY(px, py, front) + (front ? 1 : -1) * (d < 0 ? d : off * d)]; };
  for (let i = 0; i < N; i++) for (let j = 0; j < R.length - 1; j++) { const a = pt(i, R[j]), b = pt(i + 1, R[j]), c = pt(i + 1, R[j + 1]), d = pt(i, R[j + 1]); for (const p of (front ? [a, b, c, a, c, d] : [a, c, b, a, d, c])) pos.push(...p); }
  return P.add(geoOf(pos), col, paint, glow);
}
// six characters and the state's coloured header, raised off the plate
function plateText(P, S, front, y, tag, off = 0.012) {
  const fl = front ? 1 : -1, zo = fl * (off + 0.0025);   // read from outside: the back runs the other way
  // (strokes are thinner than facePatch allows, which is why the letters used to be all dashes)
  const add = (x0, x1, y0, y1, c) => { const q = (x, y) => [x, y, S.faceXY(x, y, front) + zo], l = Math.min(x0 * fl, x1 * fl), h = Math.max(x0 * fl, x1 * fl), a = q(l, y0), b = q(h, y0), d = q(l, y1), e = q(h, y1); P.add(geoOf((front ? [a, b, e, a, e, d] : [a, e, b, a, d, e]).flat()), c).userData.tag = tag; };
  add(-0.145, 0.145, y + 0.031, y + 0.042, [0.1, 0.36, 0.42]);
  const INK = [0.07, 0.1, 0.24], SEG = { a: [-.014, .014, .017, .025], f: [-.014, -.006, -.004, .025], e: [-.014, -.006, -.034, -.004], b: [.006, .014, -.004, .025], c: [.006, .014, -.034, -.004], d: [-.014, .014, -.034, -.026], g: [-.014, .014, -.008, 0], m: [-.004, .004, -.034, .025] };
  // every model has a number of its own, out of characters that can't be taken for each other backwards
  const L = ["abefg", "def", "bcefg", "aefg", "am", "bcdef", "adefg"], D = ["bcfg", "abc", "abdeg", "acdefg", "abcdefg", "abcfg"]; let n = Math.floor(Math.abs(S.hw * 9973 + S.faceXY(0, .6, true) * 7919) * 10); const pickOf = (l) => { n = (Math.imul(n, 1103515245) + 12345) & 0x7fffffff; return l[(n >> 8) % l.length]; };
  [L, L, L, D, D, D].map((l) => [...pickOf(l)]).forEach((ch, i) => { const x = (i - 2.5) * 0.042 + (i > 2 ? .008 : -.008); for (const k of ch) { const [a, b, c, d] = SEG[k]; add(x + a, x + b, y + c, y + d, INK); } });
}
// a band round the nose or tail at heights y0..y1 (a bumper): across the face and round each corner onto the side,
// standing proud by out, its top and bottom edges rolled back onto the body
function wrap(S, P, front, y0, y1, out, col, paint, lod = 0, back = 0.42) {
  const E = front ? S.nose : S.tail, sg = front ? 1 : -1, ym = (y0 + y1) / 2, edge = front ? S.edgeN : S.edgeT, zone = front ? S.zoneN : S.zoneT;
  const sidePt = (t) => { const zN = edge - sg * zone * (1 - t), hwz = S.hw * (1 - E.round * t ** 2.4), x = S.sx(ym, hwz); return [x, zN + (S.face(ym, front) - edge) * t ** 1.5 - sg * (E.bowF || 0) * t * t * (x / hwz) ** 2]; };
  const ts = [], nk = lod ? 4 : 8; for (let t = clamp01(1 - back / zone); t < 0.995; t += lod ? 0.3 : 0.14) ts.push(t);
  let path = [];
  for (const t of ts) path.push(sidePt(t));
  const xe = sidePt(1)[0]; for (let k = 0; k <= nk; k++) { const x = xe * (1 - 2 * k / nk); path.push([x, S.faceXY(x, ym, front)]); }
  for (const t of ts.slice().reverse()) { const [x, z] = sidePt(t); path.push([-x, z]); }
  if (!front) path = path.reverse();   // so the outside is always on the path's right
  const prof = lod ? [[y0, -0.008], [y0 + 0.04, out], [y1 - 0.035, out], [y1, -0.008]] : [[y0, -0.008], [y0 + 0.025, out * 0.7], [y0 + 0.055, out], [y1 - 0.045, out], [y1 - 0.014, out * 0.7], [y1, -0.008]];
  const N = path.map((p, i) => { const a = path[Math.max(0, i - 1)], b = path[Math.min(path.length - 1, i + 1)], dx = b[0] - a[0], dz = b[1] - a[1], L = Math.hypot(dx, dz) || 1; return [dz / L, -dx / L]; });
  const V = (i, r) => [path[i][0] + N[i][0] * prof[r][1], prof[r][0], path[i][1] + N[i][1] * prof[r][1]], pos = [];
  for (let i = 0; i < path.length - 1; i++) for (let r = 0; r < prof.length - 1; r++) { const A = V(i, r), B = V(i + 1, r), C = V(i + 1, r + 1), D = V(i, r + 1); for (const p of [A, D, C, A, C, B]) pos.push(...p); }
  // Return the lower bumper edge into the pan, including the rounded corners.
  for (let i=0;i<path.length-1;i++) {
    const a=V(i,0), b=V(i+1,0), inside=p=>[p[0]*.84,p[1]+.018,p[2]-sg*.15];
    const c=inside(b), d=inside(a);
    for (const p of [a,b,c,a,c,d]) pos.push(...p);
  }
  return P.add(geoOf(pos), col, paint);
}
// a wheel arch's liner: a half drum over the wheel, open to it, its inner wall, and walls fore and aft down to the
// tray (so you never see into the shell past the wheel); out: the same tub seen from inside the car, a little outside it
function archLiner(m, S, az, s, out = false, N = 8) {
  const r = S.archR * 0.985 + (out ? 0.012 : 0), xo = S.hw - 0.04, xi = S.hw - 0.4 - (out ? 0.01 : 0), pos = [], y0 = m.clear + 0.03;
  const P = (a, x) => { const z = az - r * Math.cos(a); return [x, Math.min(m.wheelR + r * Math.sin(a), S.topAt(z) - 0.15), z]; };
  const tris = [];
  for (let k = 0; k < N; k++) {
    const a0 = Math.PI * k / N, a1 = Math.PI * (k + 1) / N, A = P(a0, xi), B = P(a0, xo), C = P(a1, xo), D = P(a1, xi), Cn = [xi, m.wheelR, az];
    tris.push([A, B, C], [A, C, D], [Cn, A, D]);
  }
  for (const [z, f] of [[az - r, 1], [az + r, -1]]) {   // the walls below the axle, fore and aft
    const a = [xi, y0, z], b = [xo, y0, z], c = [xo, m.wheelR, z], d = [xi, m.wheelR, z];
    tris.push(...(f > 0 ? [[a, b, c], [a, c, d]] : [[a, c, b], [a, d, c]]));
  }
  { const a = [xi, y0, az - r], b = [xi, y0, az + r], c = [xi, m.wheelR, az + r], d = [xi, m.wheelR, az - r]; tris.push([a, c, b], [a, d, c]); }   // and the inner wall's lower half
  for (const t of tris) for (const p of ((s > 0) !== out ? t : [t[0], t[2], t[1]])) pos.push(s * p[0], p[1], p[2]);
  return pos;
}

class Parts {
  constructor() { this.list = []; }
  // geo: any geometry; col: [r,g,b]; paint 0/1; glow 0/1; shell: true if it should take dents (subdivided)
  add(geo, col, paint = 0, glow = 0, shell = false) { const g = geo.index ? geo.toNonIndexed() : geo; g.userData = { col, paint, glow, shell }; this.list.push(g); return g; }
  pos(pos, col, paint = 0, glow = 0, shell = false) { return pos.length ? this.add(geoOf(pos), col, paint, glow, shell) : null; }
  box(w, h, d, x, y, z, col, paint = 0, glow = 0, shell = false) { return this.add(new THREE.BoxGeometry(w, h, d).translate(x, y, z), col, paint, glow, shell); }
  // a bar from a to b (vectors), square section t
  bar(a, b, t, col, paint = 0, shell = false) {
    const d = new THREE.Vector3().subVectors(b, a), L = d.length(), g = new THREE.BoxGeometry(t, t, L);
    const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 0, 1), d.clone().normalize());
    g.applyQuaternion(q).translate((a.x + b.x) / 2, (a.y + b.y) / 2, (a.z + b.z) / 2); return this.add(g, col, paint, 0, shell);
  }
  // a flat polygon (world points)
  poly(pts, col, paint = 0, glow = 0) {
    const pos = []; for (let i = 1; i < pts.length - 1; i++) for (const p of [pts[0], pts[i], pts[i + 1]]) pos.push(p.x, p.y, p.z);
    return this.add(geoOf(pos), col, paint, glow);
  }
  // an 8-vertex prism (bot quad b0..b3 -> top quad t0..t3), wound outward
  prism(b0, b1, b2, b3, t0, t1, t2, t3, col, paint = 0, glow = 0, shell = false) {
    const pos = [];
    const q = (a, b, c, d) => { for (const p of [a, c, b, a, d, c]) pos.push(p.x, p.y, p.z); };
    q(b0, b1, t1, t0); q(b1, b2, t2, t1); q(b2, b3, t3, t2); q(b3, b0, t0, t3);
    q(t0, t1, t2, t3); q(b3, b2, b1, b0);
    return this.add(geoOf(pos), col, paint, glow, shell);
  }
}

// split long triangles so a shell is fine enough to dent (and every car is the same, dented or not)
function subdivide(g, maxEdge) {
  const P = Array.from(g.attributes.position.array), out = [];
  const tri = (a, b, c, depth) => {
    const d = (p, q) => Math.hypot(p[0] - q[0], p[1] - q[1], p[2] - q[2]), ab = d(a, b), bc = d(b, c), ca = d(c, a), mx = Math.max(ab, bc, ca);
    if (mx <= maxEdge || depth > 7) { out.push(...a, ...b, ...c); return; }
    const mid = (p, q) => [(p[0] + q[0]) / 2, (p[1] + q[1]) / 2, (p[2] + q[2]) / 2];
    if (mx === ab) { const m = mid(a, b); tri(a, m, c, depth + 1); tri(m, b, c, depth + 1); }
    else if (mx === bc) { const m = mid(b, c); tri(a, b, m, depth + 1); tri(a, m, c, depth + 1); }
    else { const m = mid(c, a); tri(a, b, m, depth + 1); tri(m, b, c, depth + 1); }
  };
  for (let i = 0; i < P.length; i += 9) tri(P.slice(i, i + 3), P.slice(i + 3, i + 6), P.slice(i + 6, i + 9), 0);
  const ng = new THREE.BufferGeometry(); ng.setAttribute("position", new THREE.Float32BufferAttribute(out, 3)); ng.userData = g.userData; return ng;
}
// bake a list of parts into one geometry: position, normal, uv, color (with lower-body AO), aPaint, aGlow
/* High: the cabin is built of straight pillars and flat glass, then bent as one piece, so everything in it still meets:
   sides that belly out, screens curved in plan and profile, a roof that rolls off at its edges */
let BEND = null;
function cabinBend(m, hb, hr, lod) {
  const c = m.cab, H = c.roof - c.belt, mid = (c.zrf + c.zrr) / 2, half = (c.zrf - c.zrr) / 2, sm = (a, b, x) => { x = Math.max(0, Math.min(1, (x - a) / (b - a))); return x * x * (3 - 2 * x); };
  const back = m.cargo || m.bed || c.flatBack ? 0 : 1, side = m.cargo ? .015 : .05;
  return { floor: c.belt + .02, edge: lod ? .45 : .17, f: (p, i) => {
    const y = p[i + 1]; if (y <= c.belt) return;
    const t = Math.min(1, (y - c.belt) / H), b = 4 * t * (1 - t), z = p[i + 2], u = Math.min(1.1, Math.abs(p[i]) / hb), w = sm(0, .4, t), F = sm(mid, c.zrf, z), R = back * sm(mid, c.zrr, z);
    p[i] *= 1 + side * b;
    p[i + 2] += F * (.03 * b - .13 * u * u * w) - R * (.03 * b - .1 * u * u * w);
    if (y < c.roof + .06) p[i + 1] -= sm(.75, 1, t) * (.034 * sm(hr * .7, hr, Math.abs(p[i])) + (m.cargo ? 0 : .028) * Math.min(1, Math.abs(z - mid) / half) ** 4);
  } };
}
function bake(list, maxEdge) {
  const geos = list.map((g) => {
    let h = g;
    if (BEND) { g.computeBoundingBox(); if (g.boundingBox.max.y > BEND.floor) { h = subdivide(h.index ? h.toNonIndexed() : h, BEND.edge); const p = h.attributes.position.array; for (let i = 0; i < p.length; i += 3) BEND.f(p, i); } }
    if (g.userData.shell && maxEdge) h = subdivide(h, maxEdge); if (h.index) h = h.toNonIndexed(); h.userData = g.userData; return h; });
  let n = 0; for (const g of geos) n += g.attributes.position.count;
  const pos = new Float32Array(n * 3), col = new Float32Array(n * 3), uv = new Float32Array(n * 2), paint = new Float32Array(n), glow = new Float32Array(n), shell = new Uint8Array(n), ranges = []; let o = 0;
  for (const g of geos) {
    const p = g.attributes.position.array, c = g.userData.col, k = g.attributes.position.count, gl = g.userData.glow;
    pos.set(p, o * 3);
    // Cache bounds for the damage pass while summing the part centre.
    let cx=0, cy=0, cz=0, x0=Infinity, x1=-Infinity, z0=Infinity, z1=-Infinity;
    for (let j=0;j<p.length;j+=3) {
      const x=p[j], z=p[j+2];
      cx+=x; cy+=p[j+1]; cz+=z;
      if (maxEdge) {
        x0=Math.min(x0,x); x1=Math.max(x1,x);
        z0=Math.min(z0,z); z1=Math.max(z1,z);
      }
    }
    const range={start:o,count:k,c:[cx/k,cy/k,cz/k],glow:gl,tag:g.userData.tag || null};
    if (maxEdge) Object.assign(range,{x0,x1,z0,z1});
    ranges.push(range);
    // compute tri-planar box UVs + subtle vertical lower-chassis AO per triangle
    for (let i = 0; i < k; i += 3) {
      const ax = p[i * 3], ay = p[i * 3 + 1], az = p[i * 3 + 2];
      const bx = p[(i + 1) * 3] - ax, by = p[(i + 1) * 3 + 1] - ay, bz = p[(i + 1) * 3 + 2] - az;
      const cx2 = p[(i + 2) * 3] - ax, cy2 = p[(i + 2) * 3 + 1] - ay, cz2 = p[(i + 2) * 3 + 2] - az;
      const nx = Math.abs(by * cz2 - bz * cy2), ny = Math.abs(bz * cx2 - bx * cz2), nz = Math.abs(bx * cy2 - by * cx2);
      for (let j = 0; j < 3; j++) {
        const vi = i + j, vx = p[vi * 3], vy = p[vi * 3 + 1], vz = p[vi * 3 + 2];
        const ao = gl > 0.5 ? 1.0 : (0.64 + 0.36 * Math.max(0, Math.min(1, (vy - 0.16) / 0.62)));
        col[(o + vi) * 3] = c[0] * ao; col[(o + vi) * 3 + 1] = c[1] * ao; col[(o + vi) * 3 + 2] = c[2] * ao;
        paint[o + vi] = g.userData.paint; glow[o + vi] = gl; shell[o + vi] = g.userData.shell ? 1 : 0;
        if (ny >= nx && ny >= nz) { uv[(o + vi) * 2] = vx * 0.55 + 0.5; uv[(o + vi) * 2 + 1] = vz * 0.55 + 0.5; }
        else if (nx >= nz) { uv[(o + vi) * 2] = vz * 0.55 + 0.5; uv[(o + vi) * 2 + 1] = vy * 0.65; }
        else { uv[(o + vi) * 2] = vx * 0.55 + 0.5; uv[(o + vi) * 2 + 1] = vy * 0.65; }
      }
    }
    o += k;
  }
  const out = new THREE.BufferGeometry();
  out.setAttribute("position", new THREE.BufferAttribute(pos, 3)); out.setAttribute("color", new THREE.BufferAttribute(col, 3));
  out.setAttribute("uv", new THREE.BufferAttribute(uv, 2));
  out.setAttribute("aPaint", new THREE.BufferAttribute(paint, 1)); out.setAttribute("aGlow", new THREE.BufferAttribute(glow, 1));
  if (GFX.hd) creaseNormals(out); else out.computeVertexNormals();
  out.computeBoundingSphere(); out.userData.shell = shell; out.userData.ranges = ranges;
  return out;
}

// the passenger's door: the driver's, mirrored across the car (and turned right side out again)
function mirrorX(g) {
  const out = new THREE.BufferGeometry();
  for (const n of ["position", "color", "uv", "aPaint", "aGlow"]) out.setAttribute(n, g.attributes[n].clone());
  const P = out.attributes.position, A = P.array; for (let i = 0; i < P.count; i++) A[i * 3] = -A[i * 3];
  for (const n of ["position", "color", "uv", "aPaint", "aGlow"]) { const at = out.attributes[n], k = at.itemSize, a = at.array; for (let t = 0; t < at.count; t += 3) for (let j = 0; j < k; j++) { const x = a[(t + 1) * k + j]; a[(t + 1) * k + j] = a[(t + 2) * k + j]; a[(t + 2) * k + j] = x; } }
  if (GFX.hd) creaseNormals(out); else out.computeVertexNormals();
  out.computeBoundingSphere();
  const sh = g.userData.shell, sh2 = new Uint8Array(sh.length); for (let t = 0; t < sh.length; t += 3) { sh2[t] = sh[t]; sh2[t + 1] = sh[t + 2]; sh2[t + 2] = sh[t + 1]; }
  out.userData = { shell: sh2, ranges: g.userData.ranges.map((r) => ({ ...r, ...(r.x0===undefined?{}:{x0:-r.x1,x1:-r.x0}), c: [-r.c[0], r.c[1], r.c[2]] })) };
  return out;
}


/* the model's geometry: { body, glass, door (the driver's door, for the moved-apart copy), lamps, seat, ... }.
   lod 1 is the far version: the same shell in fewer, longer pieces, and nothing you'd only see up close (the cabin's
   insides, wipers, handles); it's drawn past mid range and never dented */
const CACHE = new Map();
const LOD = [{ step: 0.22, arch: 10, ns: 5, cols: 5, liner: 8, zone: [0.2, 0.4, 0.58, 0.74, 0.87, 0.96, 1] }, { step: 0.55, arch: 5, ns: 2, cols: 2, liner: 4, zone: [0.55, 1] }];
export function buildModel(m, fine = 0.22, lod = 0) {
  if (GFX.hd) Object.assign(LOD[0], { arch: 16, ns: 8, cols: 8 });
  const key = m.id + ":" + fine + ":" + lod; if (CACHE.has(key)) return CACHE.get(key);
  const P = new Parts(), G = new Parts(), D = new Parts(), DG = new Parts(), c = m.cab, hw = m.W / 2, S = shellOf(m), Q = LOD[lod], near = !lod;
  const swat = m.livery === "swat", police = m.livery === "police" || swat, taxi = m.livery === "taxi";
  const BODY = swat ? [0.06, 0.065, 0.08] : police ? [0.07, 0.075, 0.09] : taxi ? [0.92, 0.72, 0.12] : [1, 1, 1], PAINT = police || taxi ? 0 : 1, DOORC = swat ? [0.09, 0.095, 0.11] : police ? [0.92, 0.92, 0.9] : BODY;
  const SHUT = [0.035, 0.035, 0.04], INNER = [0.14, 0.14, 0.15], CARD = [0.22, 0.21, 0.2];
  BEND = GFX.hd ? cabinBend(m, S.xe, hw - c.inset, lod) : null;
  const zEnd = S.nose.z, zTail = S.tail.z, V = (x, y, z) => new THREE.Vector3(x, y, z), hr = hw - c.inset, hb = S.xe, xin = S.xe - S.rim;
  const zs = (z0, z1) => stations(m, S, z0, z1, Q), solid = { ns: Q.ns, lod }, tub = { ns: Q.ns, lod, tub: m.clear + 0.18 };
  const faceN = (x, y) => S.faceXY(x, y, true), faceT = (x, y) => S.faceXY(x, y, false);
  const hood = new Parts(), trunk = new Parts(), rear = new Parts();
  const rearGlass = new Parts(), hatchGlass = new Parts(), bay = new Parts(), luggage = new Parts();
  const panels = [];
  // Outer rails stay on the car. Use the actual curved crown for both skins of each lid.
  function deck(R, lid) {
    const cut = Q.ns + (lod ? 2 : 3);
    if (near && fine) {
      const liner = R.map(r=>r.slice(0,cut+1)).reverse();
      (lid===hood ? bay : luggage).pos(skin(liner,[1,-1]),INNER);
    }
    const top = R.map(r => r.slice(cut));
    P.pos(skin(R.map(r => r.slice(0,cut+1)), [1,-1]), BODY, PAINT, 0, true);
    lid.pos(skin(top,[1,-1]), BODY, PAINT, 0, true);
    if (!near) return;
    const underside = top.map(r => r.map(([x,y,z]) => [x,y-.027,z]));
    if (fine) lid.pos(skin(underside.slice().reverse(),[1,-1]), INNER);
    for (const side of [-1,1]) {
      const v = ([x,y,z]) => V(side*x,y-.006,z);
      for (let i=1;i<top.length;i++) {
        const start=v(top[i-1][0]), end=v(top[i][0]);
        start.y+=.011; end.y+=.011;
        const seam=[start,end,V(end.x-side*.014,end.y,end.z),V(start.x-side*.014,start.y,start.z)];
        lid.poly(side>0?seam.reverse():seam,TRIM);
        if (!fine) continue;
        lid.poly(side>0?[start,end,v(underside[i][0]),v(underside[i-1][0])]:[end,start,v(underside[i-1][0]),v(underside[i][0])],TRIM);
        const a = v(top[i-1][1]), b = v(top[i][1]);
        a.y -= .028; b.y -= .028;
        lid.bar(a,b,.028,CARD);
      }
      if (fine) for (const row of [top[0],top.at(-1)]) for (let i=1;i<row.length;i++)
        lid.bar(v(row[i-1]),v(row[i]),.023,TRIM);
    }
  }
  // Clip the curved rear face around a rectangular cargo opening. Preserve
  // triangle winding and lamp posts, including on the coarse traffic mesh.
  const gateW = m.lamps.tail[2] - .155;
  const gateY = m.bed ? m.bed.floor : m.cargo ? .69 : c.belt-.2;
  const gateTop = c.roof-.12;
  function gate(pos, col, paint, inner=false) {
    const fixed = [], moving = [];
    const emit = (dst, poly) => {
      for (let j=2;j<poly.length;j++) dst.push(...poly[0],...poly[j-1],...poly[j]);
    };
    for (let i=0;i<pos.length;i+=9) {
      let poly = [pos.slice(i,i+3),pos.slice(i+3,i+6),pos.slice(i+6,i+9)];
      for (const [axis,sign,limit] of [[0,1,gateW],[0,-1,gateW],[1,-1,-gateY],[1,1,gateTop]]) {
        const a=[], b=[];
        for (let k=0;k<poly.length;k++) {
          const v=poly[k], w=poly[(k+1)%poly.length], d=sign*v[axis]-limit, e=sign*w[axis]-limit;
          (d<=0?a:b).push(v);
          if ((d>0)!==(e>0)) {
            const pt=v.map((x,n)=>x+(w[n]-x)*d/(d-e));
            a.push(pt); b.push(pt);
          }
        }
        emit(fixed,b); poly=a;
      }
      emit(moving,poly);
    }
    P.pos(fixed,col,paint,0,true);
    if (!inner) trunk.pos(moving,col,paint,0,true);
  }
  // the nose: from the windscreen's foot forward, closed by its face; the firewall behind the dash
  { const R = rings(m, S, zs(c.zf, S.edgeN), solid);
    deck(R,hood); P.pos(endCap(R[R.length - 1], true, faceN, Q.cols), BODY, PAINT, 0, true);
    P.pos(endCap(R[0], false, null, 2), DASH); P.pos(endCap(R[0], true, null, 2), SHUT); }
  // the tail: a saloon's boot or a hatch's tail, the van's cargo box (its front is the bulkhead behind the seats), or a
  // pickup's tailgate, bed (a tub) and the bulkhead behind the cab
  if (m.bed) {
    const zg = S.edgeT + Math.min(0.07, S.zoneT * 0.4), Rg = rings(m, S, [S.edgeT, S.edgeT + (zg - S.edgeT) * 0.5, zg], solid);
    gate(skin(Rg,[1,-1]),BODY,PAINT);
    gate(endCap(Rg[0],false,faceT,Q.cols),BODY,PAINT);
    gate(endCap(Rg.at(-1),true,null,3),BODY,PAINT);
    const rimAt = (z) => S.topAt(z), Rb = rings(m, S, zs(zg, m.bed.z1), { ns: Q.ns, lod, tub: m.bed.floor, rimAt });
    P.pos(skin(Rb, [1, -1], true), BODY, PAINT, 0, true);
    const Rh = rings(m, S, [m.bed.z1, c.zr], solid);
    P.pos(skin(Rh, [1, -1]), BODY, PAINT, 0, true); P.pos(endCap(Rh[0], false, null, 3), BODY, PAINT); P.pos(endCap(Rh[1], true, null, 2), INNER);
    const fx = xin - 0.01; P.box(2 * fx * (1 - S.tail.round * 0.6), 0.03, m.bed.z1 - zg, 0, m.bed.floor + 0.005, (m.bed.z1 + zg) / 2, [0.16, 0.16, 0.17]);   // the bed's floor (a liner)
    for (let z = zg + 0.2; z < m.bed.z1 - 0.1; z += 0.28) P.box(2 * fx * 0.8, 0.012, 0.035, 0, m.bed.floor + 0.026, z, [0.1, 0.1, 0.11]);   // its ribs
  } else {
    const R = rings(m, S, zs(S.edgeT, c.zr), solid);
    if (m.cargo) P.pos(skin(R,[1,-1]),BODY,PAINT,0,true);
    else deck(R,trunk);
    const end=endCap(R[0],false,faceT,Q.cols);
    if (m.cargo || c.hatch) gate(end,BODY,PAINT);
    else P.pos(end,BODY,PAINT,0,true);
    for (const front of [true,false]) {
      const wall=endCap(R.at(-1),front,null,3);
      if (c.hatch) gate(wall,INNER,0,true);
      else P.pos(wall,front ? INNER : SHUT);
    }
  }
  // the cabin's sides, a tub cut at the shut lines: the rear quarter (and a rear door), and the front door, its own part
  // (the passenger's is the driver's mirrored). Each piece is closed at its ends, so a gap between two reads as a shut line
  const zDoor0 = c.zB !== undefined ? c.zB : (c.zr + c.zf) / 2, zDoor = zDoor0, G2 = 0.0035;
  const zRearSeam = c.zB2 ?? Math.max(c.zr + .14, m.axle[1] + .12), four = m.doors === 4 && c.zB !== undefined && !m.cargo;
  const tubPiece = (Pt, z0, z1, sides, col) => {
    if (z1 - z0 < 0.05) return;
    const R = rings(m, S, zs(z0, z1), tub);
    Pt.pos(skin(R, sides, true), col, PAINT, 0, true);
    for (const s of sides) { Pt.pos(tubEnd(R[0], false, s), col, PAINT); Pt.pos(tubEnd(R[R.length - 1], true, s), col, PAINT); }
  };
  const cuts = four && zDoor0 - zRearSeam > 0.28 ? [[c.zr, zRearSeam - G2, BODY], [zRearSeam + G2, zDoor0 - G2, DOORC]] : [[c.zr, zDoor0 - G2, BODY]];
  tubPiece(P, cuts[0][0], cuts[0][1], [1,-1], BODY);
  if (four) tubPiece(rear, zRearSeam+G2, zDoor-G2, [1], DOORC);
  const dz0 = zDoor0 + G2, dz1 = c.zf - G2;
  tubPiece(D, dz0, dz1, [1], DOORC);
  // dark behind each shut line (and the sill in the door's opening, the floor)
  for (const z of [zDoor0, c.zf].concat(cuts.length > 1 ? [zRearSeam] : [])) for (const s of [-1, 1]) P.box(0.02, c.belt - m.clear - 0.09, 0.02, s * (hw - 0.09), (c.belt + m.clear + 0.03) / 2, z, SHUT);
  for (const s of [-1, 1]) { const x0 = xin + 0.01, x1 = S.sx(m.clear + 0.1) - 0.03; P.box(x1 - x0, 0.1, dz1 - dz0 - 0.02, s * (x0 + x1) / 2, m.clear + 0.13, (dz0 + dz1) / 2, [0.12, 0.12, 0.13]); }
  { const flZ0 = Math.max(c.zr, m.axle[1] + m.wheelR + 0.08), flZ1 = Math.min(c.zf, m.axle[0] - m.wheelR - 0.08);
    if (flZ1 - flZ0 > 0.2) P.box(2 * xin - 0.02, 0.1, flZ1 - flZ0, 0, m.clear + 0.13, (flZ0 + flZ1) / 2, INNER); }
  // underneath: the wheel arches' liners and a tray under the nose and tail (so the shell never reads hollow)
  for (const az of m.axle) for (const s of [-1, 1]) { P.pos(archLiner(m, S, az, s, false, Q.liner), SHUT); if (near) P.pos(archLiner(m, S, az, s, true, Q.liner), INNER); }
  // Close the chin and valance all the way to the bowed face of the bumper.
  for (const front of [true,false]) {
    const f=front ? 1 : -1, edge=front?S.edgeN:S.edgeT;
    const start=m.axle[front?0:1]+f*S.archR;
    const rows=rings(m,S,zs(Math.min(start,edge),Math.max(start,edge)),solid);
    if (!front) rows.reverse();
    const lip=rows.at(-1)[0], y=lip[1], outline=rows.map(row=>row[0]);
    for(let k=1;k<=6;k++) {
      const x=lip[0]*(1-k/6);
      outline.push([x,y,S.faceXY(x,y,front)]);
    }
    for(const side of [-1,1]) {
      const fan=[V(0,m.clear+.032,start),...outline.map(([x,h,z])=>V(side*x,h,z))];
      P.poly(side===f?fan:fan.reverse(),SHUT);
    }
  }
  // the greenhouse: pillars standing on the rim under the windows, cant rails, the roof
  const roofF = c.zrf, roofR = c.zrr;
  const pillar = (s, zb0, zb1, zt0, zt1, col, paint = 0, shell = false) => {
    const xbO = s * hb, xbI = s * (hb - 0.06), xtO = s * hr, xtI = s * (hr - 0.06), yb = c.belt - 0.002, yt = c.roof;
    if (s > 0) P.prism(V(xbO, yb, zb0), V(xbO, yb, zb1), V(xbI, yb, zb1), V(xbI, yb, zb0), V(xtO, yt, zt0), V(xtO, yt, zt1), V(xtI, yt, zt1), V(xtI, yt, zt0), col, paint, 0, shell);
    else P.prism(V(xbO, yb, zb1), V(xbO, yb, zb0), V(xbI, yb, zb0), V(xbI, yb, zb1), V(xtO, yt, zt1), V(xtO, yt, zt0), V(xtI, yt, zt0), V(xtI, yt, zt1), col, paint, 0, shell);
  };
  const rail = (s, z0, z1, col, paint = 0, shell = false) => {
    const xO = s * hr, xI = s * (hr - 0.06), yT = c.roof, yB = c.roof - 0.055;
    if (s > 0) P.prism(V(xO, yB, z0), V(xO, yB, z1), V(xI, yB, z1), V(xI, yB, z0), V(xO, yT, z0), V(xO, yT, z1), V(xI, yT, z1), V(xI, yT, z0), col, paint, 0, shell);
    else P.prism(V(xO, yB, z1), V(xO, yB, z0), V(xI, yB, z0), V(xI, yB, z1), V(xO, yT, z1), V(xO, yT, z0), V(xI, yT, z0), V(xI, yT, z1), col, paint, 0, shell);
  };
  for (const s of [-1, 1]) {
    pillar(s, c.zf - 0.1, c.zf, roofF - 0.09, roofF, BODY, PAINT, true);   // A-pillar
    if (!m.cargo) pillar(s, c.zr, c.zr + (c.flatBack ? 0.11 : 0.2), roofR, roofR + (c.flatBack ? 0.1 : 0.18), BODY, PAINT, true);   // C-pillar
    if (c.zB !== undefined && !c.flatBack) pillar(s, c.zB - 0.045, c.zB + 0.045, c.zB - 0.04, c.zB + 0.045, TRIM);   // B-pillar
    if (four && zRearSeam-c.zr>.24) pillar(s,zRearSeam-.03,zRearSeam+.03,zRearSeam-.03,zRearSeam+.03,TRIM);   // D-pillar (estate)
    rail(s, roofR, roofF, BODY, PAINT, true);
  }
  { // the roof: crowned side to side and a little end to end, its edges turned down onto the rails
    const seg = lod ? 3 : 6, crown = m.cargo ? 0.02 : 0.034, sag = m.cargo ? 0 : 0.012, pos = [], zsR = [roofR, roofR + (roofF - roofR) * 0.5, roofF];
    const y = (x, z) => c.roof + (1 - (x / hr) ** 2) * (crown + sag * (1 - ((2 * (z - roofR) / (roofF - roofR)) - 1) ** 2));
    for (let k = 0; k < zsR.length - 1; k++) for (let i = 0; i < seg; i++) {
      const x0 = -hr + 2 * hr * i / seg, x1 = -hr + 2 * hr * (i + 1) / seg, z0 = zsR[k], z1 = zsR[k + 1];
      for (const [x, z] of [[x0, z0], [x1, z1], [x1, z0], [x0, z0], [x0, z1], [x1, z1]]) pos.push(x, y(x, z), z);
    }
    // the headers over the windscreen and the back window, up to the crown
    for (const [z, f] of [[roofF, 1], [roofR, -1]]) for (let i = 0; i < seg; i++) {
      const x0 = -hr + 2 * hr * i / seg, x1 = -hr + 2 * hr * (i + 1) / seg, yb = c.roof - 0.05, a = [x0, yb, z], b = [x1, yb, z], cc = [x1, y(x1, z), z], d = [x0, y(x0, z), z];
      for (const p of (f > 0 ? [a, b, cc, a, cc, d] : [a, cc, b, a, d, cc])) pos.push(...p);
      const zi = z - f * 0.06, a2 = [x0, yb, zi], b2 = [x1, yb, zi];   // and its underside
      for (const p of (f > 0 ? [a, a2, b2, a, b2, b] : [a, b2, a2, a, b, b2])) pos.push(...p);
    }
    P.pos(pos, BODY, PAINT, 0, true);
    if (near) P.box(hr * 2 - 0.08, 0.03, roofF - roofR - 0.04, 0, c.roof - 0.03, (roofF + roofR) / 2, [0.2, 0.2, 0.21]);   // headliner
  }
  // glass: windscreen, back window, side windows, inside the pillars
  const gl = (x, y, z) => V(x, y, z);
  const lerpTop = (z) => { if (z >= roofF) return c.belt + (c.roof - c.belt) * Math.max(0, 1 - (z - roofF) / Math.max(0.01, c.zf - roofF)); if (z <= roofR) return c.belt + (c.roof - c.belt) * Math.max(0, 1 - (roofR - z) / Math.max(0.01, roofR - c.zr)); return c.roof; };
  const side = (s, z0, z1, top0, top1) => {
    const xa = s * (hb - 0.022), xb = s * (hr - 0.022);
    return [gl(xa, c.belt + 0.01, z0), gl(xa, c.belt + 0.01, z1), gl(xb, top1, Math.min(z1, roofF - 0.02)), gl(xb, top0, Math.max(z0, roofR + 0.02))];
  };
  G.poly([gl(-(hb - 0.04), c.belt + 0.01, c.zf - 0.02), gl(hb - 0.04, c.belt + 0.01, c.zf - 0.02), gl(hr - 0.04, c.roof - 0.035, roofF - 0.01), gl(-(hr - 0.04), c.roof - 0.035, roofF - 0.01)], [1, 1, 1]);
  if (!m.cargo) (c.hatch ? hatchGlass : G).poly([gl(-(hr - 0.04), c.roof - 0.035, roofR + 0.01), gl(hr - 0.04, c.roof - 0.035, roofR + 0.01), gl(hb - 0.05, c.belt + 0.01, c.zr + 0.02), gl(-(hb - 0.05), c.belt + 0.01, c.zr + 0.02)], [1, 1, 1]);
  // a side window that fills the whole opening: along the belt, up each end, and under the roof line, following the
  // C-pillar's slope (and the roof's corners)
  const pane = (s, z0, z1) => {
    const yb = c.belt + 0.01, top = (z) => Math.max(yb, Math.min(c.roof, lerpTop(z)) - 0.04), pts = [[z0, yb], [z1, yb], [z1, top(z1)]];
    for (const k of [roofF, roofR]) if (k < z1 - 0.01 && k > z0 + 0.01) pts.push([k, top(k)]);
    pts.push([z0, top(z0)]);
    const out = []; for (const [z, y] of pts) { const u = (y - c.belt) / Math.max(0.01, c.roof - c.belt), x = (hb - 0.022) + ((hr - 0.022) - (hb - 0.022)) * u; const p = gl(s * x, y, z); if (!out.length || out[out.length - 1].distanceTo(p) > 1e-4) out.push(p); }
    return out;
  };
  for (const s of [-1, 1]) {
    if (s > 0) DG.poly(side(s, zDoor + 0.03, c.zf - 0.06, lerpTop(zDoor) - 0.04, c.roof - 0.04), [1, 1, 1]);
    if (!m.cargo && zDoor - c.zr > 0.4) {
      const z0 = four ? zRearSeam+.026 : c.zr+.14, z1 = zDoor-.03;
      if (!four) G.poly(pane(s,z0,z1),[1,1,1]);
      else if (s>0) {
        const points = pane(s,z0,z1);
        rearGlass.poly(points,[1,1,1]);
        for (let j=1;j<points.length;j++) rear.bar(points[j],points[(j+1)%points.length],.026,TRIM);
        const middle=(z0+z1)/2;
        rear.box(.05,.045,.32,xin-.018,c.belt-.19,middle,CARD);
        rear.box(.026,.03,.15,S.sx(c.belt-.116)+.012,c.belt-.116,z0+.14,CHROME);
      }
      if (four && zRearSeam-c.zr>.24) G.poly(pane(s, c.zr + 0.12, zRearSeam - 0.03), [1, 1, 1]);
    }
  }
  // the driver's door: its card and armrest inside, the window frame, the handle and the mirror
  if (near) { D.box(0.016, Math.max(0.1, c.belt - m.clear - 0.3), dz1 - dz0 - 0.08, xin - 0.009, (c.belt + m.clear + 0.18) / 2, (dz0 + dz1) / 2, CARD); D.box(0.065, 0.05, 0.42, xin - 0.04, c.belt - 0.28, zDoor + 0.45, [0.15, 0.14, 0.14]); }
  {
    const hb2 = hb - 0.028, hr2 = hr - 0.028, top0 = Math.min(lerpTop(dz0 + 0.02), c.roof) - 0.035;
    const xTop0 = hb2 + (hr2 - hb2) * Math.min(1, Math.max(0, (top0 - c.belt) / Math.max(0.01, c.roof - c.belt)));
    const rp0 = V(hb2, c.belt + 0.005, dz0 + 0.025), rp1 = V(xTop0, top0, dz0 + 0.025), fr1 = V(hr2, c.roof - 0.035, roofF - 0.02), fr0 = V(hb2, c.belt + 0.005, dz1 - 0.05);
    D.bar(rp0, rp1, 0.022, TRIM); D.bar(rp1, fr1, 0.022, TRIM); D.bar(fr1, fr0, 0.02, TRIM);
  }
  const hx0 = S.sx(c.belt - 0.12);
  if (near) D.box(0.026, 0.028, 0.15, hx0 + 0.012, c.belt - 0.12, zDoor + 0.18, police ? TRIM : CHROME);   // handle
  if (GFX.hd && near) {   // a rounded shell, blunt at the glass
    const g = new THREE.SphereGeometry(1, 14, 10), p = g.attributes.position; for (let i = 0; i < p.count; i++) { const q = (v) => Math.sign(v) * Math.abs(v) ** .55; p.setXYZ(i, q(p.getX(i)) * .088, q(p.getY(i)) * .056, p.getZ(i) < 0 ? p.getZ(i) * .012 : p.getZ(i) * .078); }
    D.add(g.toNonIndexed().translate(hw + 0.075, c.belt + 0.06, c.zf - 0.1), police ? TRIM : BODY, police ? 0 : PAINT).userData.tag = "mirror";
  } else D.box(0.16, 0.085, 0.07, hw + 0.07, c.belt + 0.055, c.zf - 0.09, police ? TRIM : BODY, police ? 0 : PAINT).userData.tag = "mirror";
  D.box(hw - hb + 0.012, 0.04, 0.045, (hw + hb - 0.012) / 2, c.belt + 0.04, c.zf - 0.09, TRIM).userData.tag = "mirror";   // its arm, off the rim
  // bumpers: bands round each end, the coupe's in its paint
  const painted = !police && (m.kind === "coupe" || (GFX.hd && !m.cargo && !m.bed)), bumpC = painted ? BODY : TRIM, bumpP = painted ? PAINT : 0, BO = m.cargo || m.bed ? 0.05 : 0.035;
  const yB0 = m.clear + 0.02, yB1 = m.clear + (m.cargo || m.bed ? 0.26 : 0.21);
  wrap(S, P, true, yB0, yB1, BO, bumpC, bumpP, lod).userData.tag = "bumperF";
  wrap(S, P, false, yB0, yB1, BO, bumpC, bumpP, lod).userData.tag = "bumperR";
  if (GFX.hd && painted) {   // the black lower lip and the rubbing strip that a painted bumper has
    for (const [front, t] of [[true, "bumperF"], [false, "bumperR"]]) { wrap(S, P, front, yB0 - 0.005, yB0 + 0.075, BO + 0.012, TRIM, 0, lod).userData.tag = t; wrap(S, P, front, yB0 + 0.125, yB0 + 0.147, BO + 0.008, TRIM, 0, lod).userData.tag = t; }
  }
  // plates: on the face over the front bumper and under the boot lid
  const onBumper = GFX.hd && near && !m.cargo && !m.bed, pOff = onBumper ? BO + 0.024 : 0.012, py = onBumper ? (yB0 + yB1) / 2 + 0.02 : yB1 + 0.07, ty0 = m.lamps.tail[1] - 0.2;
  const plateF = facePatch(P, S, true, -0.16, 0.16, py - 0.05, py + 0.05, pOff, [0.92, 0.9, 0.84]); if (plateF) { plateF.userData.tag = "bumperF"; if (near && GFX.hd) plateText(P, S, true, py, "bumperF", pOff); }
  const plateR = facePatch(m.cargo && ty0-.05>gateY ? trunk : P, S, false, -0.16, 0.16, ty0 - 0.05, ty0 + 0.05, 0.012, [0.92, 0.9, 0.84]); if (plateR) { plateR.userData.tag = "plateR"; if (near && GFX.hd) plateText(m.cargo && ty0-.05>gateY ? trunk : P, S, false, ty0, "plateR"); }
  if (GFX.hd && near && !m.cargo && !m.bed && !c.hatch) {   // the boot lid's shut lines, its lip, and the recess the plate sits in
    const seam = (x0, x1, y0, y1) => facePatch(P, S, false, x0, x1, y0, y1, 0.0025, [0.02, 0.02, 0.022]), xl = Math.max(0.3, m.lamps.tail[2] - 0.26), yl = yB1 + 0.025, yt = S.tail.top - 0.05;
    for (const sd of [-1, 1]) seam(sd * xl - 0.0055, sd * xl + 0.0055, yl, yt); seam(-xl, xl, yl - 0.0055, yl + 0.0055);
    pod(P, S, false, 0, ty0 + 0.004, 0.44, 0.155, 0.004, BODY.map((v) => v * 0.34), 0, PAINT, 0.3); pod(P, S, false, 0, ty0 + 0.082, 0.4, 0.02, 0.02, CHROME, 0, 0, 0.3);
    for (const sd of [-1, 1]) pod(P, S, false, sd * 0.1, ty0 + 0.066, 0.05, 0.012, 0.014, [0.8, 0.8, 0.74], 0, 0, 0.4);
  }
  // the rocker's trim between the arches (a sport car has skirts instead)
  if (!(STYLE[m.id] || {}).sport) {
    const z0 = m.axle[1] + S.archR + 0.02, z1 = m.axle[0] - S.archR - 0.02, y = m.clear + 0.035;
    if (z1 - z0 > 0.2) for (const s of [-1, 1]) P.box(0.03, 0.05, z1 - z0, s * (S.sx(y) + 0.008), y, (z0 + z1) / 2, TRIM);
  }
  if (GFX.hd && near) { const y = m.clear + 0.045, z = S.faceXY(-hw * 0.55, m.clear + 0.05, false) - 0.02; P.add(new THREE.CylinderGeometry(0.034, 0.034, 0.16, 18, 1, true).rotateX(Math.PI / 2).translate(-hw * 0.55, y, z), [0.42, 0.42, 0.44]); P.add(new THREE.CylinderGeometry(0.029, 0.029, 0.004, 18).rotateX(Math.PI / 2).translate(-hw * 0.55, y, z - 0.055), [0.02, 0.02, 0.02]); }
  else P.add(new THREE.CylinderGeometry(0.032, 0.032, 0.18, 6).rotateX(Math.PI / 2).translate(-hw * 0.55, m.clear + 0.05, S.faceXY(-hw * 0.55, m.clear + 0.05, false) - 0.04), [0.3, 0.3, 0.32]);
  // the maker's face: grille, lamps, badges (per brand)
  const [, hy, hx] = m.lamps.head, [, ty, tx] = m.lamps.tail;
  const gY = hy - 0.02, fz = (y) => faceN(0, y) + 0.008, rz = (y) => faceT(0, y) - 0.008;
  const lampBox = fascia(m, S, P, { near, fine, hw, gY, fz, rz, hx, hy, tx, ty, police, BO, yB0, yB1 }), tX = tx + lampBox.tail[2], tY = ty + lampBox.tail[3], tZ = faceT(tX, tY) - 0.02, lampZ = lampBox.tail[4];
  // liveries: the cruiser's bar mount, push bar and door shields (on D so they swing with the doors), the cab's roof sign and door stripe
  if (police) {
    const barZ=(roofF+roofR)/2;
    P.box(1.3, .06, .28, 0, c.roof+.05, barZ, TRIM);
    // Smoked lens housings remain visible between flashes. Raised ribs
    // on the close model divide each bank into individual LED modules.
    P.box(1.19,.112,.20,0,c.roof+.131,barZ,[.09,.104,.13]);
    if (near) {
      P.box(1.23,.018,.25,0,c.roof+.197,barZ,TRIM);
      for (let i=-3;i<=3;i++) P.box(.018,.115,.233,i*.185,c.roof+.133,barZ,TRIM);
      for (const side of [-1,1]) {
        P.box(.1,.035,.035,side*.54,c.roof+.027,barZ-.12,CHROME);
        P.box(.12,.05,.235,side*.075,c.roof+.13,barZ,[.7,.76,.81]);
      }
    }
    for (const h of [.21,.42]) P.box(m.W-.36,.063,.078,0,m.clear+h,zEnd+BO+.12,TRIM); for (const s of [-1, 1]) P.box(0.08, 0.36, 0.16, s * 0.5, m.clear + 0.34, zEnd + BO + 0.05, [0.04, 0.04, 0.045]);
    const badgeY = swat ? c.belt - 0.19 : c.belt - 0.32, badgeH = swat ? 0.18 : 0.22;
    D.box(0.02, badgeH, 0.26, S.sx(badgeY) + 0.012, badgeY, Math.min(dz1 - 0.22, Math.max(dz0 + 0.22, zDoor + 0.42)), [0.78, 0.62, 0.2]);
  }
  if (taxi) {
    P.box(0.62, 0.2, 0.26, 0, c.roof + 0.12, (roofF + roofR) / 2, [1, 0.92, 0.5], 0, 1);
    P.box(0.68, 0.04, 0.3, 0, c.roof + 0.02, (roofF + roofR) / 2, TRIM);
    if (GFX.hd && near) for (const sg of [-1, 1]) {   // TAXI, front and back
      const zs = (roofF + roofR) / 2 + sg * 0.133, y = c.roof + 0.122, K = [0.03, 0.03, 0.035];
      const bar = (i, x, dy, w, h, a = 0) => P.add(new THREE.BoxGeometry(w, h, 0.006).rotateZ(a * sg).translate(sg * ((i - 1.5) * 0.13 + x), y + dy, zs), K);
      bar(0, 0, 0.05, 0.095, 0.022); bar(0, 0, -0.006, 0.024, 0.11);
      bar(1, -0.022, 0, 0.022, 0.126, -0.33); bar(1, 0.022, 0, 0.022, 0.126, 0.33); bar(1, 0, -0.018, 0.05, 0.018);
      bar(2, 0, 0, 0.022, 0.138, -0.6); bar(2, 0, 0, 0.022, 0.138, 0.6); bar(3, -0.02, 0, 0.024, 0.122);
    }
    const y = c.belt - 0.28, x = S.sx(y) + 0.012, td0 = dz0 + 0.04, td1 = dz1 - 0.04;
    if (td1 - td0 > 0.15) D.box(0.02, 0.1, td1 - td0, x, y, (td0 + td1) / 2, [0.08, 0.08, 0.08]);
    const tr0 = Math.max(zRearSeam+.02, m.axle[1] + S.archR + 0.04), tr1 = zDoor0 - 0.03;
    if (tr1 - tr0 > 0.15) rear.box(0.02, 0.1, tr1 - tr0, x, y, (tr0 + tr1) / 2, [0.08, 0.08, 0.08]);
  }
  // inside: the dash, the wheel, the seats, the console (seen through the glass)
  const [sx, sy, sz] = m.seat, [wx, wy, wz] = m.wheelAt;
  if (near) {
    P.box(2 * xin - 0.02, 0.22, 0.42, 0, c.belt - 0.06, c.zf - 0.24, DASH);
    P.box(2 * xin - 0.06, 0.04, 0.48, 0, c.belt + 0.06, c.zf - 0.28, [0.07, 0.07, 0.08]);
    P.box(.33,.082,.08,wx,c.belt+.082,c.zf-.43,TRIM);
    for (const off of [-.09,0,.09]) P.box(.055,.016,.012,wx+off,c.belt+.086,c.zf-.474,[.3,.52,.41],0,.25);   // the clocks, lit
    P.add(new THREE.TorusGeometry(0.17, 0.022, 4, 12).rotateX(-0.42).translate(wx, wy, wz), RUBBER);
    P.add(new THREE.CylinderGeometry(0.025, 0.025, 0.36, 5).rotateX(Math.PI / 2 - 0.42).translate(wx, wy - 0.06, wz + 0.17), RUBBER);
    P.box(0.22, 0.2, 0.7, 0, m.clear + 0.26, (c.zf + sz) / 2 - 0.1, [0.13, 0.13, 0.14]);   // console
  }
  const seatC = police ? [0.12, 0.12, 0.13] : [0.32, 0.28, 0.24];
  for (const s of [-1, 1]) {
    P.box(0.5, 0.14, 0.52, s * sx, sy - 0.08, sz, seatC); P.box(0.48, 0.5, 0.1, s * sx, sy + 0.26, sz - 0.33, seatC);
    if (near) { P.bar(V(s * sx, sy - 0.02, sz - 0.26), V(s * sx, sy + 0.56, sz - 0.4), 0.1, seatC); P.box(0.26, 0.14, 0.1, s * sx, sy + 0.62, sz - 0.42, seatC); }
  }
  if (near && m.doors === 4 && !m.cargo && c.zr < sz - 0.8) { const bz = Math.max(c.zr + 0.4, sz - 0.95); P.box(2 * xin - 0.04, 0.14, 0.5, 0, sy - 0.1, bz, seatC); P.box(2 * xin - 0.04, 0.46, 0.1, 0, sy + 0.18, bz - 0.28, seatC); }
  details(m, P, D, V, { hood, trunk, rear, S, c, hw, hr, hb, zEnd, zTail, dz0, dz1, roofF, roofR, BODY, PAINT, police, rz, near });
  // Running gear and folded steel floor, visible when the car rolls.
  const [front,rearAxle] = m.axle, base = m.clear, mid = (front+rearAxle)/2;
  const steel=[.235,.225,.21], iron=[.105,.115,.12], alloy=[.48,.48,.46];
  P.box(m.track-.42,.07,m.L-.51,0,base+.074,0,TRIM);
  if (near) {
    for (const sign of [-1,1]) {
      P.box(.103,.087,front-rearAxle+.56,sign*.411,base+.02,mid,iron);
      P.box(.024,.018,front-rearAxle-.16,sign*.411,base-.028,mid,steel);
      for (const z of m.axle) P.bar(V(sign*.32,base,z-.22),V(sign*(m.track/2-.1),m.wheelR,z),.067,iron);
      // Bright blade along the window sill, interrupted at every shut line.
      for (const [part,start,end] of [[D,dz0,dz1], [rear,zRearSeam,zDoor]]) {
        if (sign<0 || (part===rear && !four)) continue;
        part.box(.022,.019,end-start-.05,hb-.012,c.belt+.006,(start+end)/2,police?TRIM:alloy);
      }
      // Upper and lower shoulder bolsters, leather inset and headrest posts.
      for (const edge of [-1,1]) {
        P.box(.067,.4,.126,sign*sx+edge*.206,sy+.208,sz-.273,INNER);
        P.box(.016,.147,.016,sign*sx+edge*.079,sy+.525,sz-.36,CHROME);
      }
      P.box(.29,.32,.045,sign*sx,sy+.232,sz-.267,m.kind==="coupe"?[.34,.112,.074]:CARD);
      // Mirror lens sits inside the housing, facing rearward.
      if (sign>0) {
        const lens = (x,y)=>V(hw+.07+x,c.belt+.055+y,c.zf-.129);
        DG.poly([lens(-.066,-.031),lens(.066,-.031),lens(.066,.031),lens(-.066,.031)],[3,3,3]).userData.tag="lens";
      }
    }
    for (const z of m.axle) {
      P.box(.35,.158,.286,0,base+.037,z,iron);
      P.add(new THREE.CylinderGeometry(.047,.047,m.track,8).rotateZ(Math.PI/2).translate(0,m.wheelR,z),steel);
    }
    for (let i=0;i<4;i++) P.box(.8,.05,.062,0,base+.02,rearAxle+.52+i*.46,iron);
    P.bar(V(0,base-.005,rearAxle),V(0,base-.005,front),.075,steel);
    P.bar(V(-.24,base-.017,front),V(-.24,base-.017,rearAxle+.32),.051,alloy);
    P.bar(V(-.24,base-.017,rearAxle+.32),V(-hw*.55,base+.05,zTail),.05,alloy);
    P.box(.236,.119,.44,-.36,base+.009,rearAxle-.26,steel);
    P.box(.215,.078,.32,.21,base-.005,front-.18,steel);
    // Belt crease and lower valance vary with the body style.
    const utility = m.cargo || m.bed || m.kind==="SUV";
    const sport = m.kind==="coupe";
    const skirtY = base+.156, shoulderY = c.belt-.061;
    for (const [panel,from,to] of [[D,dz0,dz1],[rear,zRearSeam,zDoor]]) {
      if (panel===rear && !four) continue;
      panel.box(.02,.014,to-from-.036,S.sx(shoulderY)-.004,shoulderY,(from+to)/2,police?TRIM:BODY,PAINT);
      const lo=Math.max(from+.025,rearAxle+S.archR+.01), hi=Math.min(to-.025,front-S.archR-.01);
      if (hi>lo) panel.box(.023,utility ? .086 : .027,hi-lo,S.sx(skirtY)+.006,skirtY,(hi+lo)/2,utility?TRIM:BODY,utility?0:PAINT);
      if (taxi) for (let i=0;i<10;i++) panel.box(.012,.046,.046,S.sx(c.belt-.28)+(GFX.hd?.019:.025),c.belt-.28+(i%2?-.024:.024),from+.12+i*.054,BODY);
    }
    if (utility) {
      for (const side of [-1,1]) {
        P.box(.127,.048,front-rearAxle-2*S.archR,side*hw,base+.008,mid,iron);
        for (const z of m.axle) {
          const lip=[];
          for (let i=0;i<=10;i++) {
            const a=i*Math.PI/10;
            for (const r of [S.archR,S.archR+.044]) {
              const y=m.wheelR+r*.975*Math.sin(a);
              lip.push([side*(S.sx(y)+.012),y,z+r*Math.cos(a)]);
            }
          }
          const strip=[];
          for (let i=0;i<20;i+=2) for(const j of side>0?[0,1,2,2,1,3]:[2,1,0,3,1,2]) strip.push(...lip[i+j]);
          P.pos(strip,iron);
        }
      }
    }
    if (sport || m.id==="osprey") {
      for (const side of [-1,1]) {
        const x=side*(sport ? .32 : .415), stripe = sport ? BODY : iron;
        const profile = rings(m,S,zs(c.zf,S.edgeN-.12),solid);
        const point = row => V(x,row.at(-1)[1]-.002,row.at(-1)[2]);
        for (let i=1;i<profile.length;i++) hood.bar(point(profile[i-1]),point(profile[i]),.018,stripe,sport?PAINT:0);
      }
    }
    if (m.id==="heron" || m.id==="osprey")
      for (const z of [roofR+.23,roofF-.23]) P.box(2*hr-.17,.03,.066,0,c.roof+.097,z,TRIM);

    // Flush outer intakes, sill inserts and split light signatures.
    const lowY = (yB1+hy-.1)/2;
    if (lowY>yB1+.026) facePatch(P,S,true,-.34,.34,yB1+.01,lowY+.024,.018,SHUT);
    for (const sign of [-1,1]) {
      const x = sign*hx;
      facePatch(P,S,true,x-.111,x+.111,hy+.038,hy+.054,.042,[.9,.96,1],1).userData.tag="head"+(sign>0?0:1);
      const xt = sign*tx;
      if (!GFX.hd) facePatch(P,S,false,xt-.117,xt+.117,ty-.012,ty+.012,.041,[.9,.044,.015],.6).userData.tag="tail"+(sign>0?0:1);
    }
  }
  // Only the moveable meshes can expose the engine and luggage compartment.
  if (near && fine) {
    const ez=(c.zf+S.edgeN)/2, depth=S.edgeN-c.zf, y=S.nose.top-.14;
    bay.box(1.24,.05,depth,0,y-.235,ez,SHUT);
    bay.box(.54,.23,depth*.64,0,y-.105,ez,iron);
    bay.box(.36,.055,depth*.55,0,y+.026,ez,police?steel:m.kind==="coupe"?[.55,.075,.04]:alloy);
    for(let i=-2;i<=2;i++) bay.box(.017,.02,depth*.41,i*.06,y+.056,ez,TRIM);
    bay.box(.24,.19,.3,.395,y-.094,ez-.13,DASH);
    bay.box(.068,.028,.056,.45,y+.013,ez-.22,[.78,.042,.029]);
    bay.box(1.04,.165,.064,0,y-.088,ez+depth*.42,iron);
    bay.add(new THREE.CylinderGeometry(.077,.095,.141,8).translate(-.42,y-.042,ez-.142),[.74,.72,.63]);
    bay.add(new THREE.CylinderGeometry(.052,.052,.038,8).translate(-.42,y+.04,ez-.142),[.94,.63,.04]);
    for(const sign of [-1,1]) {
      bay.bar(V(sign*.17,y,ez+.08),V(sign*.38,y-.05,ez+.18),.068,RUBBER);
      bay.bar(V(sign*.38,y-.05,ez+.18),V(sign*.38,y-.09,ez+depth*.39),.058,RUBBER);
      bay.box(.065,.22,depth,sign*.57,y-.12,ez,iron);
    }
    if (!m.bed) {
      const back = S.edgeT+.035, stop = c.hatch ? sz-1.24 : c.zr, floor = m.cargo || c.hatch ? gateY : c.belt-.34;
      const len=stop-back, center=(stop+back)/2;
      luggage.box(gateW*2+.12,.06,len,0,floor-.027,center,INNER);
      for (let j=-3;j<=3;j++) luggage.box(.018,.01,len*.94,j*gateW*.23,floor+.006,center,TRIM);
      for (const sign of [-1,1]) {
        luggage.box(.047,(m.cargo?gateTop:c.belt)-floor,len,sign*(gateW+.027),((m.cargo?gateTop:c.belt)+floor)/2,center,TRIM);
        luggage.box(.163,.15,.43,sign*(gateW-.07),floor+.075,center,INNER);
      }
      luggage.box(.136,.022,.04,0,floor+.015,back+.06,CHROME);
    }
  }
  if (m.cargo || m.bed || c.hatch) {
    const top = m.cargo ? gateTop : S.tail.top-.03;
    for (const sign of [-1,1]) trunk.bar(V(sign*gateW,gateY,rz(gateY)),V(sign*gateW,top,rz(top)),.018,TRIM);
    trunk.box(.212,.044,.033,0,top-.067,rz(top-.067)-.01,TRIM);
    if (m.cargo) trunk.box(gateW*2-.06,gateTop-gateY-.04,.034,0,(gateTop+gateY)/2,zTail+.071,INNER);
    if (c.hatch) for (const sign of [-1,1]) trunk.bar(V(sign*(hb-.045),c.belt,c.zr),V(sign*(hr-.038),c.roof-.02,roofR),.041,TRIM);
  }
  function panel(key, parts, pivot, axis, angle, windows, interior) {
    const body = bake(parts.list, lod ? 0 : fine);
    const glass = windows?.list.length ? bake(windows.list,0) : null;
    const insert = interior?.list.length && fine ? bake(interior.list,0) : null;
    panels.push({key,body,glass,pivot,axis,angle,insert});
  }
  panel("hood",hood,V(0,c.belt,c.zf),"x",-1.18,null,bay);
  const hinge = m.bed ? V(0,gateY,zTail) : m.cargo ? V(0,gateTop,zTail) :
    c.hatch ? V(0,c.roof,roofR) : V(0,c.belt,c.zr);
  panel("trunk",trunk,hinge,"x",m.bed?-1.51:m.cargo?1.68:c.hatch?1.92:1.19,hatchGlass,luggage);
  if (four) {
    panel("rear",rear,V(hw,0,zDoor),"y",-1.09,rearGlass);
    const left=panels.at(-1);
    panels.push({...left,key:"rear2",body:mirrorX(left.body),glass:mirrorX(left.glass),pivot:V(-hw,0,zDoor),angle:1.09});
  }
  const body = bake(P.list, lod ? 0 : fine), glass = bake(G.list, 0), door = bake(D.list, lod ? 0 : fine), doorGlass = bake(DG.list, 0);
  BEND = null;
  const out = { m, panels, body, glass, door, doorGlass, door2: mirrorX(door), doorGlass2: mirrorX(doorGlass), hinge: new THREE.Vector3(hw, 0, c.zf - 0.02), hinge2: new THREE.Vector3(-hw, 0, c.zf - 0.02), zDoor,
    seat: new THREE.Vector3(sx, sy, sz), wheel: new THREE.Vector3(wx, wy, wz),
    wheels: [[m.track / 2, m.axle[0]], [-m.track / 2, m.axle[0]], [m.track / 2, m.axle[1]], [-m.track / 2, m.axle[1]]],
    tails: [[tX, tY, lampZ], [-tX, tY, lampZ]], tailBox: lampBox.tail, ind: [lampBox.indF, [tX, tY, tZ]], half: [hw, Math.max(zEnd, -zTail) + BO], height: c.roof };
  CACHE.set(key, out); return out;
}

/* the touches that make each model itself: wipers, the fuel filler (where the tank is), repeaters, and per model a
   spoiler and scoop, flares and a roll bar, roof rails, rub strips, the police spotlight... */
function details(m, P, D, V, o) {
  const { S, c, hw, hr, hb, zEnd, zTail, dz0, dz1, roofF, roofR, BODY, PAINT, police, rz, near } = o;
  const ST = STYLE[m.id] || {}, DARK = [0.035, 0.035, 0.04], R = m.wheelR, AMBER = [1, 0.55, 0.1], dim = BODY.map((x) => x * 0.82);
  // a strip along the side at height y, split round both arches, its front-door length on D so it swings with the door
  const sideStrip = (y, h, thick, col) => {
    const rArch = S.archR + 0.04, x = S.sx(y) + thick * 0.5 + 0.004;
    const zR0 = m.axle[1] - rArch, zR1 = m.axle[1] + rArch, zF0 = m.axle[0] - rArch, zF1 = m.axle[0] + rArch;
    const segP = (a, b) => { if (b - a > 0.14) for (const s of [-1, 1]) P.box(thick, h, b - a, s * x, y, (a + b) / 2, col); };
    const segD = (a, b) => { if (b - a > 0.14) D.box(thick, h, b - a, x, y, (a + b) / 2, col); };
    segP(S.edgeT + S.zoneT * 0.6, zR0);
    if (dz0 - zR1 > .14) {
      const end = Math.min(dz0-.02,zF0);
      if (m.doors===4) o.rear.box(thick,h,end-zR1,x,y,(end+zR1)/2,col);
      else segP(zR1,end);
    }
    segD(Math.max(dz0 + 0.02, zR1), Math.min(dz1 - 0.02, zF0));
    segP(zF1, S.edgeN - S.zoneN * 0.6);
  };
  if (near) {   // wipers, parked at the foot of the windscreen
    P.bar(V(hb * 0.72, c.belt + 0.03, c.zf - 0.08), V(0.02, c.belt + 0.05, c.zf - 0.11), 0.022, TRIM);
    P.bar(V(-0.08, c.belt + 0.03, c.zf - 0.08), V(-hb * 0.76, c.belt + 0.05, c.zf - 0.11), 0.022, TRIM);
  }
  // the fuel filler, on the passenger's rear quarter: right over the tank
  const fillerZ = Math.max(S.edgeT+.29, m.axle[1] - R - .14), fillerY = c.belt-.16;
  if (GFX.hd) { const q=[]; for (let k=0;k<4;k++) { const y0=fillerY-.068+k*.034, y1=y0+.034, a=[-S.sx(y0)-.004,y0], b=[-S.sx(y1)-.004,y1], z0=fillerZ-.072, z1=fillerZ+.072; q.push(...a,z0,...a,z1,...b,z1,...a,z0,...b,z1,...b,z0); } P.pos(q,dim,PAINT).userData.tag="fuelcap"; }
  else P.box(.019,.136,.145,-S.sx(fillerY)-.007,fillerY,fillerZ,dim,PAINT).userData.tag="fuelcap";
  const markerY = c.belt-.09;
  D.box(.02,.032,.085,S.sx(markerY)+.008,markerY,dz1-.12,AMBER,0,1);
  if (ST.chrome) sideStrip(m.clear + 0.42, 0.024, 0.014, CHROME);
  if (ST.antenna) P.bar(V(-hr * 0.5, c.roof, roofR + 0.12), V(-hr * 0.5, c.roof + 0.42, roofR - 0.05), 0.012, TRIM);
  if (ST.spot) { const x = S.sx(c.belt) + 0.05; D.add(new THREE.CylinderGeometry(0.065, 0.065, 0.11, 8).rotateX(Math.PI / 2).translate(x, c.belt + 0.12, c.zf - 0.18), CHROME); D.box(0.09, 0.09, 0.01, x, c.belt + 0.12, c.zf - 0.12, [1, 0.97, 0.88], 0, 1); for (const s of [-1, 1]) P.bar(V(s * hr * 0.5, c.roof, roofR + 0.2), V(s * hr * 0.5, c.roof + 0.52, roofR + 0.1), 0.012, TRIM); }
  if (ST.sport) {   // the Moray: a lip spoiler on the deck, a bonnet scoop, a splitter, skirts, twin pipes
    const zs = zTail + 0.3, ys = S.topAt(zs); o.trunk.box(2 * hb - 0.06, 0.04, 0.18, 0, ys + 0.018, zs, BODY, PAINT, 0, true);
    const zk = 1.2, yk = S.topAt(zk); o.hood.box(0.5, 0.05, 0.46, 0, yk + 0.02, zk, BODY, PAINT, 0, true); o.hood.box(0.4, 0.035, 0.02, 0, S.topAt(zk + 0.23) + 0.03, zk + 0.235, DARK);
    P.box(m.W - 0.36, 0.022, 0.1, 0, m.clear + 0.01, S.faceXY(0, m.clear, true) + 0.0, DARK);
    const sy = m.clear + 0.07, sxk = S.sx(sy) + 0.016;
    for (const s of [-1, 1]) P.box(0.04, 0.1, m.axle[0] - m.axle[1] - 2 * S.archR - 0.06, s * sxk, sy, (m.axle[0] + m.axle[1]) / 2, DARK);
    P.add(new THREE.CylinderGeometry(0.04, 0.04, 0.18, 8).rotateX(Math.PI / 2).translate(hw * 0.55, m.clear + 0.05, S.faceXY(hw * 0.55, m.clear + 0.05, false) - 0.04), CHROME);
  }
  if (ST.truck) {   // the Tarpon: a roll bar over the bed, a hitch, mud flaps
    const bz = m.bed.z1 - 0.18, x = hb - 0.1, y0 = S.topAt(bz); for (const s of [-1, 1]) P.bar(V(s * x, y0 - 0.02, bz), V(s * x, 1.62, bz), 0.065, DARK); P.bar(V(-x, 1.62, bz), V(x, 1.62, bz), 0.065, DARK);
    for (const s of [-1, 1]) P.box(0.18, 0.11, 0.07, s * 0.38, 1.66, bz + 0.04, [1, 0.97, 0.88], 0, 0);
    P.box(0.08, 0.08, 0.22, 0, m.clear + 0.08, zTail - 0.11, DARK);
  }
  if (ST.van) {   // the Pelican and SWAT van: rub strips and roof vent
    sideStrip(m.clear + 0.45, 0.065, 0.024, DARK);

    P.box(0.48, 0.07, 0.48, 0, c.roof + 0.04, -1.2, [0.7, 0.7, 0.72]);

  }
  if (ST.truck || ST.van) for (const s of [-1, 1]) P.box(0.28, 0.24, 0.02, s * m.track / 2, m.clear + 0.08, m.axle[1] - S.archR - 0.06, DARK);
  if (ST.rails) for (const s of [-1, 1]) { P.bar(V(s * (hr - 0.1), c.roof + 0.075, roofR + 0.14), V(s * (hr - 0.1), c.roof + 0.075, roofF - 0.14), 0.03, CHROME); for (const z of [roofR + 0.16, roofF - 0.16]) P.box(0.035, 0.07, 0.055, s * (hr - 0.1), c.roof + 0.04, z, TRIM); }
  if (ST.hatch) { o.trunk.box(hr * 2 - 0.06, 0.035, 0.18, 0, c.roof - 0.01, roofR - 0.06, BODY, PAINT, 0, true); if (near) o.trunk.bar(V(0.05, c.belt + 0.08, c.zr + 0.04), V(-0.32, c.belt + 0.22, c.zr + 0.02), 0.018, TRIM); }
}

/* ---------------- brands ---------------- */
// the island's makers, all made up. Each has its own face: grille, headlamps, tail lamps and a badge in its colour
export const BRANDS = {
  varo:    { name: "Varo",    badge: [0.22, 0.38, 0.72], grille: "bars",  head: "rect",  tail: "block" },
  pico:    { name: "Pico",    badge: [0.78, 0.14, 0.1],  grille: "slot",  head: "twin",  tail: "tall" },
  halvard: { name: "Halvard", badge: [0.8, 0.66, 0.3],   grille: "crate", head: "quad",  tail: "bar" },
  bulwark: { name: "Bulwark", badge: [0.66, 0.67, 0.7],  grille: "truck", head: "round", tail: "tall" },
  ardent:  { name: "Ardent",  badge: [0.9, 0.52, 0.12],  grille: "none",  head: "slim",  tail: "bar" },
  ostra:   { name: "Ostra",   badge: [0.2, 0.58, 0.52],  grille: "band",  head: "round", tail: "tall" }
};
// "Ardent Moray": the maker and the model, for the HUD and the garage
export const carName = (m) => (m ? `${(BRANDS[m.brand] || {}).name || ""} ${m.name}`.trim() : "car");
function fascia(m, S, P, o) {
  const { hw, gY, fz, rz, hx, hy, tx, ty, police, BO, yB1 } = o, B = BRANDS[m.brand] || BRANDS.varo;
  const DARK = [0.04, 0.04, 0.045], LENS = [1, 0.96, 0.86], RED = [0.45, 0.04, 0.03], AMBER = [1, 0.55, 0.1], REV = [0.86, 0.86, 0.82];
  const tag = (g, t) => { if (g) g.userData.tag = t; return g; }, sd = (s) => (s > 0 ? 0 : 1);
  // a patch on the face, centred at (x, y), w by h, standing off it by off
  const F = (front, x, y, w, h, off, col, glow = 0, t = null, paint = 0) => tag(facePatch(P, S, front, x - w / 2, x + w / 2, y - h / 2, y + h / 2, off, col, glow, paint), t);
  // the same for lamps: on High up close a domed lens with round corners
  const hd = GFX.hd && o.near, L = hd ? (front, x, y, w, h, off, col, glow = 0, t = null) => tag(pod(P, S, front, x, y, w, h, off, col, glow), t) : F;
  const gw = Math.max(0.3, 2 * hx - 0.44), badge = police ? CHROME : B.badge;
  // The removable trim covers a crash beam and radiator. Only the fine
  // mesh needs these layers, which share the body draw call.
  if (o.fine) {
    for (const front of [true,false]) {
      const y=(o.yB0+yB1)*.5;
      F(front,0,y,hw*1.54,.115,.01,DARK);
      for (const x of [-hw*.5,hw*.5]) F(front,x,y,.13,.092,.018,[.15,.15,.16]);
    }
    for (const side of [-1,1]) {
      F(true,side*hx,hy,.25,B.head==="slim"?.056:.11,.005,DARK);
      F(false,side*tx,ty,B.tail==="tall"?.16:.32,.105,.005,DARK);
    }
    const h=B.grille==="none"?.015:B.grille==="slot"?.04:.117;
    const y=gY+(B.grille==="slot"?.03:0);
    F(true,0,y,gw*.78,h,.005,[.018,.019,.021]);
    if (h>.1) for (const dy of [-.036,0,.036]) F(true,0,y+dy,gw*.76,.008,.008,[.115,.115,.12]);
  }
  // the grille
  if (B.grille === "bars") {
    F(true, 0, gY, gw, 0.13, 0.01, DARK, 0, "grille");
    for (const k of [0.04, 0, -0.04]) F(true, 0, gY + k, gw - 0.02, 0.012, 0.02, CHROME, 0, "grille");
  } else if (B.grille === "slot") {
    F(true, 0, gY + 0.03, gw * 0.9, 0.05, 0.01, DARK, 0, "grille"); F(true, 0, gY + 0.064, gw * 0.9 + 0.04, 0.012, 0.018, CHROME, 0, "grille");
  } else if (B.grille === "crate") {
    F(true, 0, gY, gw, 0.16, 0.01, DARK, 0, "grille");
    for (const y of [0.075, -0.075]) F(true, 0, gY + y, gw + 0.03, 0.016, 0.02, CHROME, 0, "grille");
    for (const x of [-1, 1]) F(true, x * (gw / 2 + 0.007), gY, 0.016, 0.134, 0.02, CHROME, 0, "grille");
    for (let i = 1; i < 8; i++) F(true, -gw / 2 + gw * i / 8, gY, 0.01, 0.13, 0.018, CHROME, 0, "grille");
  } else if (B.grille === "truck") {
    F(true, 0, gY, gw + 0.04, 0.24, 0.01, DARK, 0, "grille");
    for (const y of [0.06, -0.06]) F(true, 0, gY + y, gw + 0.02, 0.035, 0.02, CHROME, 0, "grille");
    F(true, 0, gY, 0.05, 0.25, 0.024, CHROME, 0, "grille");
  } else if (B.grille === "band") {
    F(true, 0, gY, 2 * hx + 0.3, 0.19, 0.01, DARK, 0, "grille");
    for (const k of [0.03, -0.03]) F(true, 0, gY + k, gw, 0.01, 0.018, [0.2, 0.2, 0.22], 0, "grille");
  } else F(true, 0, gY, gw * 0.8, 0.022, 0.01, DARK, 0, "grille");   // none: a slit in the nose, the air in through the bumper
  if (B.grille === "slot" || B.grille === "none") {   // the lower intake, in the bumper's face
    const y = (o.yB0 + yB1) / 2, iw = B.grille === "none" ? m.W * 0.5 : gw * 0.8;
    F(true, 0, y, iw, 0.07, BO + 0.008, DARK, 0, "bumperF");
    if (B.grille === "none") for (const x of [-1, 1]) F(true, x * (hw - 0.34), y, 0.16, 0.05, BO + 0.008, DARK, 0, "bumperF");
  }
  // the badge, proud of the grille (on the nose over the slit for a car with none)
  { const by = B.grille === "none" ? gY + 0.07 : gY, bz = fz(by) + 0.03;
    tag(P.box(0.1, 0.055, 0.02, 0, by, bz, badge), "grille"); tag(P.box(0.06, 0.018, 0.022, 0, by, bz + 0.003, CHROME), "grille"); }
  // headlamps (a lens that lights up, in a housing) and the indicator under each
  const hzAt = (x, y) => S.faceXY(x, y, true);
  for (const s of [-1, 1]) {
    const x = s * hx, h = "head" + sd(s), hb = "headB" + sd(s);
    if (B.head === "twin") { L(true, x, hy, 0.42, 0.15, 0.01, DARK, 0, hb); L(true, x + s * 0.08, hy, 0.2, 0.11, 0.02, LENS, 1, h); L(true, x - s * 0.1, hy, 0.12, 0.09, 0.02, LENS, 1, h); }
    else if (B.head === "quad") { L(true, x, hy, 0.4, 0.15, 0.01, CHROME, 0, hb); for (const k of [-1, 1]) L(true, x + k * 0.095, hy, 0.15, 0.12, 0.02, LENS, 1, h); }
    else if (B.head === "round") {
      L(true, x, hy, 0.28, 0.25, 0.01, DARK, 0, hb);
      const z = hzAt(x, hy);
      tag(P.add(new THREE.CylinderGeometry(0.105, 0.105, 0.03, 12).rotateX(Math.PI / 2).translate(x, hy, z + 0.02), LENS, 0, 1), h);
      tag(P.add(new THREE.TorusGeometry(0.112, 0.016, 4, 12).translate(x, hy, z + 0.032), CHROME), hb);
    } else if (B.head === "slim") {
      L(true, x, hy + 0.02, 0.46, 0.1, 0.01, DARK, 0, hb); L(true, x, hy + 0.02, 0.42, 0.065, 0.02, LENS, 1, h);
      L(true, x, hy - 0.045, 0.3, 0.018, 0.016, LENS, 1, h);   // the running-light strip under it
    } else { L(true, x, hy, 0.38, 0.15, 0.01, CHROME, 0, hb); L(true, x, hy, 0.34, 0.12, 0.02, LENS, 1, h); }
    L(true, x, hy - 0.115, 0.16, 0.045, 0.016, AMBER, 0, "sigF" + sd(s));
  }
  // tail lamps (the brake lights are fleet's): a reversing lamp in each, a dark housing round it
  let tw = 0.36, th = 0.11, dx = 0, dy = 0;
  for (const s of [-1, 1]) {
    const x = s * tx, t = "tail" + sd(s), tb = "tailB" + sd(s);
    if (B.tail === "tall") { L(false, x, ty, 0.21, 0.34, 0.01, DARK, 0, tb); L(false, x, ty + 0.03, hd ? 0.12 : 0.17, hd ? 0.17 : 0.22, hd ? 0.012 : 0.02, RED, 0, t); L(false, x, ty - 0.11, 0.13, 0.06, 0.02, REV, 0, tb); tw = 0.17; th = 0.22; dy = 0.03; }
    else if (B.tail === "bar") { L(false, x, ty, 0.38, 0.13, 0.01, DARK, 0, tb); L(false, x + s * 0.05, ty, hd ? 0.18 : 0.26, hd ? 0.06 : 0.1, hd ? 0.012 : 0.02, RED, 0, t); L(false, x - s * 0.14, ty, 0.08, 0.08, 0.02, REV, 0, tb); tw = 0.26; th = 0.1; dx = 0.05; }
    else { L(false, x, ty, 0.44, 0.17, 0.01, DARK, 0, tb); L(false, x + s * 0.05, ty, hd ? 0.22 : 0.3, hd ? 0.09 : 0.14, hd ? 0.012 : 0.02, RED, 0, t); L(false, x - s * 0.15, ty, 0.1, 0.1, 0.02, REV, 0, tb); tw = 0.3; th = 0.14; dx = 0.05; }
  }
  if (B.tail === "bar") F(false, 0, ty, 2 * tx - 0.38, 0.05, 0.014, [0.32, 0.03, 0.03]);   // the light bar across the tail
  { const by = B.tail === "bar" ? ty - 0.09 : ty; if (hd) { pod(P, S, false, 0, by, 0.105, 0.042, 0.012, CHROME, 0, 0, 1); pod(P, S, false, 0, by, 0.085, 0.028, 0.0145, badge, 0, 0, 1); } else P.box(0.12, 0.05, 0.02, 0, by, rz(by) - 0.02, badge); }   // the badge on the tail
  const yi = hy - 0.115;
  // the brake lamp is a slab over the lens: cut to the body like the lens is, turned to follow the tail, and stood off its curve
  const cy = ty + dy, lim = Math.min(S.sx(cy - th / 2, S.hwEnd(false)), S.sx(cy + th / 2, S.hwEnd(false))) - 0.035;
  const x0 = tx + dx - tw / 2, x1 = Math.max(x0 + 0.05, Math.min(tx + dx + tw / 2, lim)), za = S.faceXY(x0, cy, false), zb = S.faceXY(x1, cy, false);
  let out = 0; for (let i = 0; i <= 4; i++) for (const y of [cy - th / 2, cy, cy + th / 2]) out = Math.min(out, S.faceXY(x0 + (x1 - x0) * i / 4, y, false) - za - (zb - za) * i / 4);
  tw = Math.hypot(x1 - x0, zb - za); dx = (x0 + x1) / 2 - tx;
  return { tail: [tw, th, dx, dy, (za + zb) / 2 + out - 0.045, -Math.atan2(zb - za, x1 - x0)], indF: [hx, yi, S.faceXY(hx, yi, true) + 0.006] };
}

// the wheels the garage fits (the first is each model's own)
export const WHEEL_STYLES = [["", "Stock"], ["alloy", "Five-spoke"], ["blackAlloy", "Black five-spoke"], ["sport", "Fine spoke"], ["mesh", "Mesh"], ["dish", "Deep dish"], ["star", "Gold star"], ["steel", "Steelies"]];
/* the garage's kit: a lip spoiler (1) or a wing on stands (2) at the tail, or over the hatch on a hatchback or estate.
   In the car's paint (aPaint) with dark stands. Not offered on vans and pickups (null) */
const KITS = new Map();
export const kitFits = (m) => !m.cargo && !m.bed && !m.livery;
export function kitGeometry(m, kit) {
  if (!kit || !kitFits(m)) return null;
  const key = m.id + ":" + kit; if (KITS.has(key)) return KITS.get(key);
  const P = new Parts(), c = m.cab, hw = m.W / 2, S = shellOf(m), zTail = S.tail.z, DARK = [0.05, 0.05, 0.055], BODY = [1, 1, 1], topAt = S.topAt;
  if (c.hatch) {   // over the hatch, off the back of the roof
    const z = c.zrr - 0.08, y = c.roof + 0.02, w = 2 * (hw - c.inset) - 0.1;
    if (kit === 1) P.box(w, 0.04, 0.26, 0, y + 0.01, z - 0.06, BODY, 1);
    else { P.box(w + 0.06, 0.035, 0.3, 0, y + 0.12, z - 0.12, BODY, 1); for (const s of [-1, 1]) P.box(0.04, 0.12, 0.12, s * (w / 2 - 0.08), y + 0.05, z - 0.06, DARK); }
  } else {
    const z = zTail + 0.22, y = topAt(z);
    if (kit === 1) P.box(m.W - 0.3, 0.05, 0.2, 0, y + 0.03, z, BODY, 1);
    else {
      P.box(m.W - 0.12, 0.035, 0.28, 0, y + 0.3, z - 0.02, BODY, 1);   // the blade
      for (const s of [-1, 1]) { P.box(0.03, 0.14, 0.32, s * (hw - 0.04), y + 0.3, z - 0.02, BODY, 1); P.box(0.05, 0.27, 0.1, s * (hw - 0.38), y + 0.14, z, DARK); }   // end plates, stands
    }
  }
  const g = bake(P.list, 0); KITS.set(key, g); return g;
}

/* the garage's other parts, each a small mesh of its own laid on the shell (it stands off what it sits on, so nothing
   z-fights). kind: front (1 lip splitter, 2 race splitter with canards), skirt (1 side skirts), hood (1 scoop,
   2 vents), exhaust (1 twin tips, 2 quad tips), roof (1 rack, 2 light bar). Paint where it's body (aPaint), else dark */
const PARTS = new Map();
export const PART_KINDS = {
  front: ["Stock", "Lip splitter", "Race splitter"], skirt: ["Stock", "Side skirts"], hood: ["Stock", "Scoop", "Vents"],
  exhaust: ["Stock", "Twin tips", "Quad tips"], roof: ["Stock", "Roof rack", "Light bar"]
};
export function partFits(m, kind) { return !m.livery && (kind !== "roof" || !m.bed) && (kind !== "hood" || !m.cargo); }
export function partGeometry(m, kind, v) {
  if (!v || !PART_KINDS[kind] || !partFits(m, kind)) return null;
  const key = m.id + ":" + kind + ":" + v; if (PARTS.has(key)) return PARTS.get(key);
  const P = new Parts(), c = m.cab, hw = m.W / 2, S = shellOf(m), BODY = [1, 1, 1], DARK = [0.05, 0.05, 0.055], V = (x, y, z) => new THREE.Vector3(x, y, z);
  const BO = m.cargo || m.bed ? 0.05 : 0.035, yB0 = m.clear + 0.02;
  // the bonnet's top along the middle at z (the same drop the shell takes toward the nose)
  const hy = (z) => { const t = clamp01((z - (S.edgeN - S.zoneN)) / S.zoneN); return S.topAt(z) - (S.nose.drop || 0) * t * t; };
  if (kind === "front") {
    const zf = S.faceXY(0, yB0, true) + BO, w = 2 * S.sx(yB0, S.hwEnd(true)) - 0.2;
    P.box(w, 0.025, 0.16 + 0.06 * v, 0, yB0 - 0.02, zf - 0.04 + 0.03 * v, DARK);
    if (v === 2) for (const s of [-1, 1]) {
      const x = s * (w / 2 - 0.02), y = yB0 + 0.12, z = S.faceXY(x, y, true) + BO * 0.5;
      P.box(0.16, 0.018, 0.12, x, y, z, DARK); P.box(0.14, 0.018, 0.1, x, y + 0.08, z - 0.01, DARK);   // canards
      P.box(0.02, 0.08, 0.2, x, yB0 + 0.015, zf, DARK);   // the splitter's end plates
    }
  } else if (kind === "skirt") {
    const z0 = m.axle[1] + S.archR + 0.04, z1 = m.axle[0] - S.archR - 0.04, y = m.clear + 0.07;
    if (z1 - z0 > 0.3) for (const s of [-1, 1]) {
      const x = S.sx(y + 0.05) + 0.022;
      P.box(0.05, 0.12, z1 - z0, s * x, y, (z0 + z1) / 2, BODY, 1);
      P.box(0.03, 0.03, z1 - z0 - 0.02, s * (x + 0.02), y - 0.055, (z0 + z1) / 2, DARK);
    }
  } else if (kind === "hood") {
    const z0 = c.zf + 0.28, z1 = Math.min(S.edgeN - S.zoneN * 0.3, z0 + 0.95);
    if (z1 - z0 > 0.3) {
      if (v === 1) {   // a scoop: low at the front, its open mouth at the back
        const w = Math.min(0.72, hw * 0.8), a = hy(z0), b = hy(z1), sink = 0.03;
        P.prism(V(-w / 2, a - sink, z0), V(w / 2, a - sink, z0), V(w / 2 * 0.8, b - sink, z1), V(-w / 2 * 0.8, b - sink, z1),
          V(-w / 2, a + 0.1, z0), V(w / 2, a + 0.1, z0), V(w / 2 * 0.8, b + 0.012, z1), V(-w / 2 * 0.8, b + 0.012, z1), BODY, 1);
        P.box(w - 0.1, 0.06, 0.012, 0, a + 0.05, z0 - 0.007, DARK);   // its mouth, facing the windscreen
      } else for (const s of [-1, 1]) {   // two vents, louvres in the bonnet
        const x = s * hw * 0.42, zc = (z0 + z1) / 2, L = (z1 - z0) * 0.6;
        for (let k = 0; k < 4; k++) { const z = zc - L / 2 + L * (k + 0.5) / 4; P.box(0.34, 0.02, 0.05, x, hy(z) + 0.012, z, DARK); }
      }
    }
  } else if (kind === "exhaust") {
    const y = m.clear + 0.06, CH = [0.72, 0.73, 0.76], xs = v === 2 ? [-0.36, -0.22, 0.22, 0.36] : [-0.28, 0.28];
    for (const x of xs) {
      const z = S.faceXY(x, y, false) - BO - 0.03;
      P.add(new THREE.CylinderGeometry(0.048, 0.048, 0.2, 8).rotateX(Math.PI / 2).translate(x, y, z + 0.06), CH);
      P.add(new THREE.CircleGeometry(0.036, 8).rotateY(Math.PI).translate(x, y, z - 0.04 - 0.002), DARK);
    }
  } else if (kind === "roof") {
    const hr = hw - c.inset, y = c.roof + 0.02, z0 = c.zrr + 0.12, z1 = c.zrf - 0.08;
    if (v === 1) {
      for (const s of [-1, 1]) { P.box(0.04, 0.05, z1 - z0, s * (hr - 0.12), y + 0.05, (z0 + z1) / 2, DARK); for (const z of [z0 + 0.05, z1 - 0.05]) P.box(0.05, 0.05, 0.05, s * (hr - 0.12), y + 0.015, z, DARK); }
      for (let k = 0; k < 3; k++) P.box(2 * (hr - 0.12) + 0.06, 0.03, 0.04, 0, y + 0.09, z0 + 0.1 + (z1 - z0 - 0.2) * k / 2, DARK);
    } else {
      const zb = z1 - 0.05;
      P.box(2 * hr - 0.3, 0.08, 0.1, 0, y + 0.1, zb, DARK);
      for (const s of [-1, 1]) P.box(0.04, 0.1, 0.06, s * (hr - 0.25), y + 0.035, zb, DARK);
      for (let k = 0; k < 4; k++) P.box(0.16, 0.05, 0.012, (k - 1.5) * ((2 * hr - 0.5) / 4), y + 0.1, zb + 0.056, [1, 0.97, 0.86], 0, 1);
    }
  }
  const g = P.list.length ? bake(P.list, 0) : null; PARTS.set(key, g); return g;
}

/* a wheel: tyre, rim, the hub (radius 1, width 0.62, axle along x). Three kinds: alloy (five spokes), steel (a
   pressed wheel with a hubcap), sport (fine spokes, a polished lip); steelBlack the police's plain black steel */
const WHEEL = {};
export function wheelGeometry(style = "alloy") {
  if (WHEEL[style]) return WHEEL[style];
  const P = new Parts(), black = style === "steelBlack", steel = style === "steel" || black;
  // Rounded shoulders on the tyre, raised rim and inset brake rotor.
  const profile = [[.91,-.31],[1,-.244],[1,.244],[.91,.31]].map(([r,y])=>new THREE.Vector2(r,y));
  const round = GFX.hd ? 36 : 18;
  P.add(new THREE.LatheGeometry(profile,round).rotateZ(Math.PI/2),[.036,.038,.042]);
  P.add(new THREE.RingGeometry(.625,.677,round).rotateY(Math.PI/2).translate(.325,0,0),black?TRIM:CHROME);
  P.add(new THREE.CircleGeometry(.636,round).rotateY(Math.PI/2).translate(.195,0,0),TRIM);
  for (const s of [-1, 1]) P.add(new THREE.RingGeometry(style === "sport" ? 0.74 : 0.66, .91, round, 1).rotateY(s * Math.PI / 2).translate(s * 0.31, 0, 0), [0.08, 0.08, 0.085]);
  if (style === "sport") {
    for (const s of [-1, 1]) { P.add(new THREE.RingGeometry(0.66, 0.74, 14, 1).rotateY(s * Math.PI / 2).translate(s * 0.3, 0, 0), [0.82, 0.83, 0.86]); P.add(new THREE.CircleGeometry(0.66, 12).rotateY(s * Math.PI / 2).translate(s * 0.22, 0, 0), [0.1, 0.1, 0.11]); }
    for (let k = 0; k < 10; k++) { const a = k / 10 * Math.PI * 2; P.add(new THREE.BoxGeometry(0.06, 0.6, 0.05).translate(0, 0.33, 0).rotateX(a).translate(0.27, 0, 0), [0.74, 0.75, 0.78]); }
  } else if (steel) {
    const rim = black ? [0.07, 0.07, 0.075] : [0.42, 0.43, 0.45];
    for (const s of [-1, 1]) P.add(new THREE.CircleGeometry(0.66, 12).rotateY(s * Math.PI / 2).translate(s * 0.27, 0, 0), rim);
    if (!black) for (const s of [-1, 1]) { P.add(new THREE.CylinderGeometry(0.5, 0.56, 0.06, 12).rotateZ(Math.PI / 2).translate(s * 0.3, 0, 0), [0.72, 0.73, 0.76]); for (let k = 0; k < 6; k++) { const a = k / 6 * Math.PI * 2; P.box(0.02, 0.1, 0.06, s * 0.335, Math.sin(a) * 0.36, Math.cos(a) * 0.36, [0.2, 0.2, 0.22]); } }
    else for (let k = 0; k < 5; k++) { const a = k / 5 * Math.PI * 2; P.box(0.04, 0.06, 0.06, 0.31, Math.sin(a) * 0.2, Math.cos(a) * 0.2, [0.5, 0.5, 0.52]); }
  } else if (style === "mesh") {   // a cross-laced mesh with a polished lip
    for (const s of [-1, 1]) { P.add(new THREE.RingGeometry(0.62, 0.68, 14, 1).rotateY(s * Math.PI / 2).translate(s * 0.3, 0, 0), [0.84, 0.85, 0.88]); P.add(new THREE.CircleGeometry(0.62, 12).rotateY(s * Math.PI / 2).translate(s * 0.22, 0, 0), [0.09, 0.09, 0.1]); }
    for (let k = 0; k < 16; k++) { const a = k / 16 * Math.PI * 2; for (const t of [0.35, -0.35]) P.add(new THREE.BoxGeometry(0.03, 0.58, 0.03).translate(0, 0.3, 0).rotateZ(0).rotateX(a).applyMatrix4(new THREE.Matrix4().makeRotationX(t * 0.5)).translate(0.27, 0, 0), [0.66, 0.67, 0.7]); }
  } else if (style === "dish") {   // a deep polished dish, six round vents
    for (const s of [-1, 1]) { P.add(new THREE.CylinderGeometry(0.66, 0.6, 0.1, 14).rotateZ(Math.PI / 2).translate(s * 0.27, 0, 0), [0.8, 0.81, 0.84]); for (let k = 0; k < 6; k++) { const a = k / 6 * Math.PI * 2; P.add(new THREE.CylinderGeometry(0.09, 0.09, 0.02, 8).rotateZ(Math.PI / 2).translate(s * 0.325, Math.sin(a) * 0.4, Math.cos(a) * 0.4), [0.06, 0.06, 0.07]); } }
  } else if (style === "star") {   // six fat gold spokes on black
    for (const s of [-1, 1]) P.add(new THREE.CircleGeometry(0.66, 12).rotateY(s * Math.PI / 2).translate(s * 0.25, 0, 0), [0.06, 0.06, 0.065]);
    for (let k = 0; k < 6; k++) { const a = k / 6 * Math.PI * 2; P.add(new THREE.BoxGeometry(0.1, 0.56, 0.17).translate(0, 0.3, 0).rotateX(a).translate(0.3, 0, 0), [0.78, 0.62, 0.26]); }
  } else {   // alloy (five spokes), or black alloy
    const dark = style === "blackAlloy";
    for (const s of [-1, 1]) P.add(new THREE.CircleGeometry(0.66, 10).rotateY(s * Math.PI / 2).translate(s * 0.212, 0, 0), dark ? [.043,.045,.05] : [.145,.158,.175]);
    for (let k = 0; k < 5; k++) { const a = k / 5 * Math.PI * 2; P.add(new THREE.BoxGeometry(0.08, 0.56, 0.12).translate(0, 0.3, 0).rotateX(a).translate(0.3, 0, 0), dark ? [0.13, 0.13, 0.14] : [0.7, 0.71, 0.74]); }
  }
  for (let j=0;j<5;j++) {
    const a=2*Math.PI*j/5;
    P.box(.019,.043,.043,.359,.108*Math.cos(a),.108*Math.sin(a),black?CHROME:TRIM);
  }
  P.add(new THREE.CylinderGeometry(0.15, 0.15, 0.71, 6).rotateZ(Math.PI / 2), [0.32, 0.32, 0.34]);   // proud of the spoke/hubcap faces (covers where the spokes overlap; no shared plane)
  WHEEL[style] = bake(P.list, 0); return WHEEL[style];
}

// shared 64x64 clean PS1 automotive paint sheen texture (uniform subtle vertical shading, no noisy stripes)
let CAR_TEX = null;
function carTex() {
  if (CAR_TEX) return CAR_TEX;
  if (typeof document === "undefined") return null;
  const c = document.createElement("canvas"); c.width = c.height = 64;
  const g = c.getContext && c.getContext("2d");
  if (!g) return null;
  const gr = g.createLinearGradient(0, 0, 0, 64);
  gr.addColorStop(0.0, "#f2f3f5");
  gr.addColorStop(0.28, "#eceef0");
  gr.addColorStop(0.58, "#e2e4e6");
  gr.addColorStop(1.0, "#d2d4d8");
  g.fillStyle = gr;
  g.fillRect(0, 0, 64, 64);

  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.colorSpace = THREE.SRGBColorSpace;
  t.magFilter = THREE.LinearFilter;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  CAR_TEX = t;
  return t;
}

/* materials. The body: lambert, flat, textured with weathered PS1 grit, vertex colours times paint where aPaint is set,
   and lamps lighting themselves. The glass: dark murky PS1 tinted Lambert (no shiny Phong plastic). */
export function bodyMaterial(instanced) {
  if (GFX.hd) return hdBody(instanced);
  const tex = carTex();
  const m = new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true, ...(tex ? { map: tex } : {}) });
  const u = { uPaint: { value: new THREE.Color(1, 1, 1) }, uGlow: { value: 1 } }; m.userData.u = u;
  m.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, u, daylight);
    sh.fragmentShader=probe+sh.fragmentShader;
    sh.vertexShader = sh.vertexShader.replace("#include <common>", "#include <common>\nattribute float aPaint; attribute float aGlow; varying float vGlow; varying float vCoat; uniform vec3 uPaint;")
      .replace("#include <color_vertex>", `#include <color_vertex>
        vGlow = aGlow; vCoat = aPaint;
        #ifdef USE_INSTANCING_COLOR
          vColor.xyz = color.xyz * mix(vec3(1.0), instanceColor.xyz, aPaint);
        #else
          vColor.xyz = color.xyz * mix(vec3(1.0), uPaint, aPaint);
        #endif`);
    sh.fragmentShader = sh.fragmentShader.replace("#include <common>", "#include <common>\nvarying float vGlow; varying float vCoat; uniform float uGlow;")
      .replace("#include <emissivemap_fragment>", "#include <emissivemap_fragment>\n totalEmissiveRadiance += vColor.rgb * vGlow * uGlow * 1.25;")
      .replace("#include <opaque_fragment>", `float rim = 1.0 - abs(dot(normal,normalize(vViewPosition)));
        vec3 reflected=inverseTransformDirection(reflect(-normalize(vViewPosition),normal),viewMatrix);
        float shine=pow(max(0.,dot(reflected,coastSun)),96.);
        outgoingLight += vCoat*(skyProbe(reflected)*(.045+.34*rim*rim*rim+.07*coastRain)+coastLight*shine*.85);
        #include <opaque_fragment>`);

  };
  m.customProgramCacheKey = () => "carbody2" + (instanced ? "i" : "");
  return m;
}
export function glassMaterial() {
  if (GFX.hd) return hdGlass();
  const glass = new THREE.MeshLambertMaterial({ color: 0x222c31, transparent: true, opacity: 0.72, depthWrite: false, side: THREE.DoubleSide, forceSinglePass: true, vertexColors: true });
  glass.onBeforeCompile = shader => {
    Object.assign(shader.uniforms,daylight);
    shader.fragmentShader = probe+shader.fragmentShader.replace("#include <opaque_fragment>", `
      float grazing = 1.0 - abs(dot(normal, normalize(vViewPosition)));
      vec3 reflected=inverseTransformDirection(reflect(-normalize(vViewPosition),normal),viewMatrix);
      vec3 mirror=skyProbe(reflected); outgoingLight += mix(vec3(dot(mirror,vec3(.3,.59,.11))),mirror,.4)*(.1+.42*grazing*grazing);
      diffuseColor.a = .34+.55*grazing;
      #include <opaque_fragment>`);
  };
  return glass;
}
export function wheelMaterial() {
  if (GFX.hd) return hdWheel();
  return new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true }); }

// A closed, opaque version for cars below about 45 pixels across. Reuse
// the real side profile, roof rake, wheelbase and livery. A separate wheel
// batch keeps tyres rotating without drawing brake rotors at this distance.
export function distantBody(m) {
  const p=new Parts(), c=m.cab, w=m.W*.49, roof=w-c.inset;
  const paint=m.livery ? 0 : 1;
  const body=m.livery==="taxi" ? [.94,.68,.09] : m.livery ? [.1,.11,.14] : [1,1,1];
  const hull=new THREE.Shape(m.outline.map(([z,y])=>new THREE.Vector2(-z,y)));
  p.add(new THREE.ExtrudeGeometry(hull,{depth:w*2,bevelEnabled:false}).translate(0,0,-w).rotateY(Math.PI/2),body,paint);
  const glass=[.073,.115,.148], h=c.roof-.045;
  const panel=(a,b,c,d)=>p.pos([...a,...b,...c,...a,...c,...d],glass);
  const l=[-w,c.belt,c.zf], r=[w,c.belt,c.zf], a=[-roof,h,c.zrf], b=[roof,h,c.zrf];
  const j=[-w,c.belt,c.zr], k=[w,c.belt,c.zr], f=[-roof,h,c.zrr], g=[roof,h,c.zrr];
  panel(l,r,b,a); panel(k,j,f,g); panel(r,k,g,b); panel(j,l,a,f);
  p.box(roof*2,.055,c.zrf-c.zrr,0,h+.026,(c.zrf+c.zrr)*.5,body,paint);
  for (const side of [-1,1]) {
    if (m.livery==="police") p.box(.026,.6,1.1,side*w,.62,.06,[.84,.84,.83]);
    for (const end of ["head","tail"]) {
      const [z,y,x]=m.lamps[end];
      p.box(.33,.12,.09,side*x,y,z,end==="head" ? [.81,.84,.8] : [.65,.02,.016],0,.44);
    }
  }
  return bake(p.list,0);
}

export function distantWheel() {
  const p=new Parts();
  p.add(new THREE.CylinderGeometry(1,1,.62,10).rotateZ(Math.PI/2),[.032,.034,.039]);
  p.add(new THREE.CircleGeometry(.62,10).rotateY(Math.PI/2).translate(.32,0,0),[.32,.34,.36]);
  return bake(p.list,0);
}
