/* Street props on High. Scanned models (CC0, built by tools/surfaces/props.mjs)
   share one material and two texture arrays; the rest is modelled here at the
   size the collision grid already gives it. */
import * as THREE from "three";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { MeshoptDecoder } from "three/addons/libs/meshopt_decoder.module.js";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import { daylight } from "../city/surfaces.js?v=dev";
import { seeded } from "../../lge/runtime.js?v=dev";
import { stack, transcoder } from "./library.js?v=dev";

const DIR = new URL("../../assets/props/", import.meta.url), GEO = {}, tex = { a: { value: null }, n: { value: null } };
export async function loadProps(renderer) {
  const ktx = transcoder(renderer), spec = await (await fetch(new URL("props.json", DIR))).json();
  const load = (k) => Promise.all(Array.from({ length: spec.layers }, (_, i) => ktx.load(new URL(i + "." + k + ".ktx2", DIR).href)));
  try {
    const [g, a, n] = await Promise.all([new GLTFLoader().setMeshoptDecoder(MeshoptDecoder).loadAsync(new URL("props.glb", DIR).href), load("a"), load("n")]);
    tex.a.value = stack(a, THREE.SRGBColorSpace); tex.n.value = stack(n, THREE.NoColorSpace); g.scene.updateMatrixWorld(true);
    for (const p of spec.props) {
      const m = g.scene.getObjectByName(p.name), src = m.geometry, q = new THREE.BufferGeometry();
      // quantized in the file; plain floats here so parts can be merged and turned
      for (const [k, s] of [["position", 3], ["normal", 3], ["uv", 2]]) { const at = src.attributes[k], arr = new Float32Array(at.count * s); for (let i = 0; i < at.count; i++) for (let j = 0; j < s; j++) arr[i * s + j] = at.getComponent(i, j); q.setAttribute(k, new THREE.BufferAttribute(arr, s)); }
      q.setIndex(src.index.clone()); q.applyMatrix4(m.matrixWorld);
      q.setAttribute("aLayer", new THREE.BufferAttribute(new Float32Array(src.attributes.position.count).fill(p.layer), 1)); GEO[p.name] = q;
    }
  } finally { ktx.done(); }
}
export const prop = (name) => GEO[name].clone();
export const cluster = (list) => mergeGeometries(list.map(([name, x, y, z, a = 0, s = 1, tilt = 0]) => prop(name).rotateX(tilt).rotateY(a).scale(s, s, s).translate(x, y, z)));

let mat = null;
export function propMaterial() {
  if (mat) return mat;
  mat = new THREE.MeshStandardMaterial({ side: THREE.DoubleSide });
  mat.onBeforeCompile = (s) => {
    s.uniforms.pA = tex.a; s.uniforms.pN = tex.n; s.uniforms.coastRain = daylight.coastRain;
    s.vertexShader = "attribute float aLayer; varying vec3 vP;\n" + s.vertexShader.replace("#include <begin_vertex>", "#include <begin_vertex>\nvP=vec3(uv,aLayer);");
    s.fragmentShader = "varying vec3 vP; uniform highp sampler2DArray pA,pN; uniform float coastRain;\n" + s.fragmentShader
      .replace("#include <map_fragment>", "vec4 pc=texture(pA,vP), pn=texture(pN,vP); if(pc.a<.4)discard; diffuseColor.rgb*=pc.rgb;")
      .replace("#include <roughnessmap_fragment>", "float roughnessFactor=mix(pn.z,pn.z*.45,coastRain);").replace("#include <metalnessmap_fragment>", "float metalnessFactor=pn.w;")
      .replace("#include <normal_fragment_maps>", `{ vec3 dp1=dFdx(-vViewPosition),dp2=dFdy(-vViewPosition); vec2 d1=dFdx(vP.xy),d2=dFdy(vP.xy);
        vec3 a=cross(dp2,normal),b=cross(normal,dp1); vec3 T=a*d1.x+b*d2.x,B=a*d1.y+b*d2.y; float inv=inversesqrt(max(max(dot(T,T),dot(B,B)),1e-20));
        vec2 t=pn.xy*2.-1.; normal=normalize(T*inv*t.x+B*inv*t.y+normal*sqrt(max(.05,1.-dot(t,t)))); }`);
  };
  mat.customProgramCacheKey = () => "hd-prop"; return mat;
}

/* Painted metal and plastic: vertex colour, chips and streaks from world space.
   A vertex's alpha channel isn't used; `aMetal` says how bare the metal is. */
let paint = null;
export function paintMaterial() {
  if (paint) return paint;
  paint = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: .5 });
  paint.onBeforeCompile = (s) => {
    s.uniforms.coastRain = daylight.coastRain;
    s.vertexShader = "attribute float aMetal; varying float vMetal; varying vec3 vLoc;\n" + s.vertexShader.replace("#include <begin_vertex>", "#include <begin_vertex>\nvMetal=aMetal; vLoc=position;\n#ifdef USE_INSTANCING\n vLoc+=fract(instanceMatrix[3].xyz*.37)*7.;\n#endif");
    s.fragmentShader = `varying float vMetal; varying vec3 vLoc; uniform float coastRain;
      float qh(vec3 p){p=fract(p*.3183+.1);p*=17.;return fract(p.x*p.y*p.z*(p.x+p.y+p.z));}
      float qn(vec3 p){vec3 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);return mix(mix(mix(qh(i),qh(i+vec3(1,0,0)),f.x),mix(qh(i+vec3(0,1,0)),qh(i+vec3(1,1,0)),f.x),f.y),mix(mix(qh(i+vec3(0,0,1)),qh(i+vec3(1,0,1)),f.x),mix(qh(i+vec3(0,1,1)),qh(i+vec3(1,1,1)),f.x),f.y),f.z);}
      ` + s.fragmentShader
      .replace("#include <color_fragment>", `#include <color_fragment>
        float streak=qn(vLoc*vec3(9.,1.1,9.)), spot=qn(vLoc*13.)*.6+qn(vLoc*31.)*.4, chip=smoothstep(.76,.82,spot)*(1.-vMetal);
        diffuseColor.rgb*=.78+.34*streak; diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.13,.062,.03)*(.6+.8*streak),chip*.8);`)
      .replace("#include <roughnessmap_fragment>", "float roughnessFactor=mix(mix(.5+.25*streak,.34,vMetal),.18,coastRain*.6); roughnessFactor=mix(roughnessFactor,.9,chip);")
      .replace("#include <metalnessmap_fragment>", "float metalnessFactor=vMetal*.9;");
  };
  paint.customProgramCacheKey = () => "hd-paint"; return paint;
}
const part = (g, color, metal = 0) => {
  g = g.index ? g.toNonIndexed() : g; const n = g.attributes.position.count, c = new THREE.Color(color), a = new Float32Array(n * 3); for (let i = 0; i < n; i++) c.toArray(a, i * 3);
  g.setAttribute("color", new THREE.BufferAttribute(a, 3)); g.setAttribute("aMetal", new THREE.BufferAttribute(new Float32Array(n).fill(metal), 1)); return g;
};
const box = (w, h, d, x, y, z) => new THREE.BoxGeometry(w, h, d).translate(x, y, z), cyl = (r0, r1, h, x, y, z, n = 14) => new THREE.CylinderGeometry(r0, r1, h, n).translate(x, y, z);

export function lampPost() {
  const C = 0x23292b, curve = new THREE.CubicBezierCurve3(new THREE.Vector3(0, 6.2, 0), new THREE.Vector3(0, 6.95, .05), new THREE.Vector3(0, 7.0, .5), new THREE.Vector3(0, 6.93, 1.3));
  const base = new THREE.LatheGeometry([[.2, 0], [.2, .1], [.165, .14], [.165, .62], [.135, .72], [.115, .76], [.095, .95], [.075, 3.6], [.062, 6.3], [0, 6.34]].map((p) => new THREE.Vector2(...p)), 16);
  return mergeGeometries([part(base, C), part(new THREE.TubeGeometry(curve, 14, .042, 8), C), part(cyl(.1, .1, .05, 0, 3.2, 0), C), part(new THREE.SphereGeometry(.2, 16, 8, 0, 6.3, 0, 1.6).scale(.95, .6, 1.9).translate(0, 6.86, 1.5), C),
    part(box(.012, .26, .12, .163, .4, 0), 0x3a4143)]);
}
export const lampLens = () => new THREE.SphereGeometry(.165, 14, 7, 0, 6.3, 1.57, 1.57).scale(.95, .32, 1.85).translate(0, 6.865, 1.5);

export function dumpster() {
  const G = 0x24503a, D = 0x1b1d1e, l = [part(box(1.86, .98, 1.06, 0, .66, 0), G), part(box(1.94, .09, 1.15, 0, 1.13, 0), G)];
  for (let i = -3; i <= 3; i++) for (const s of [-1, 1]) l.push(part(box(.07, .86, .05, i * .28, .64, s * .55), G));
  for (const s of [-1, 1]) { l.push(part(box(.94, .045, 1.18, s * .475, 0, 0).rotateX(.09).translate(0, 1.24, 0), D), part(box(.16, .16, .7, s * .99, .82, 0), G)); for (const t of [-1, 1]) l.push(part(cyl(.08, .08, .06, 0, 0, 0).rotateZ(Math.PI / 2).translate(s * .75, .08, t * .42), D)); }
  return mergeGeometries(l);
}
export function shelter() {
  const C = 0x31383c, l = [part(box(3.1, .07, 1.25, 0, 2.4, 0), C), part(box(3.1, .16, .04, 0, 2.38, -.62), 0x1f6f78), part(box(1.9, .05, .4, 0, .48, .28), 0x8b8f92, 1)];
  for (const x of [-1.45, 0, 1.45]) l.push(part(box(.06, 2.4, .06, x, 1.2, .54), C)); for (const x of [-1.45, 1.45]) l.push(part(box(.06, 2.4, .06, x, 1.2, -.46), C), part(box(.05, .05, 1, x, .3, .04), C));
  for (const y of [.25, 2.2]) l.push(part(box(2.9, .05, .04, 0, y, .54), C)); for (const x of [-.7, .7]) l.push(part(box(.05, .48, .3, x, .24, .3), C));
  return mergeGeometries(l);
}
export const shelterGlass = () => mergeGeometries([box(2.85, 1.9, .012, 0, 1.22, .54), box(.012, 1.9, .94, -1.45, 1.27, .04)]);
export function streetSign() {
  return mergeGeometries([part(cyl(.032, .038, 2.95, 0, 1.47, 0, 10), 0x8d9396, 1), part(box(.92, .2, .018, .1, 2.78, 0), 0x0e5c3c), part(box(.94, .008, .022, .1, 2.882, 0), 0xe8ece8), part(box(.94, .008, .022, .1, 2.678, 0), 0xe8ece8), part(box(.018, .2, .8, 0, 2.99, .06), 0x0e5c3c)]);
}
export function signalPost(SH) {
  const C = 0x1d2224, Y = 0x24282a, l = [part(new THREE.LatheGeometry([[.21, 0], [.21, .3], [.15, .4], [.12, .5], [.085, 5.9], [0, 5.93]].map((p) => new THREE.Vector2(...p)), 14), C),
    part(new THREE.CylinderGeometry(.045, .08, 4.7, 10).rotateX(Math.PI / 2 - .025).translate(0, 5.76, 2.3), C), part(box(.05, .3, .05, 0, 5.6, SH.z), C), part(box(.24, 1.06, .34, 0, 4.92, SH.z), Y), part(box(.02, 1.36, .66, -.13, 4.92, SH.z), Y),
    part(box(.3, .72, .28, -.03, 2.7, .25), 0x5c6366), part(box(.09, .16, .12, .12, 1.15, 0), 0xb99022)];
  for (const y of SH.y) { l.push(part(new THREE.CylinderGeometry(.135, .135, .2, 18, 1, true, -.6, 4.3).rotateZ(-Math.PI / 2).rotateX(Math.PI / 2).translate(SH.x + .06, y, SH.z), Y)); l.push(part(new THREE.CircleGeometry(.125, 18).rotateY(Math.PI / 2).translate(SH.x - .035, y, SH.z), 0x101213)); }
  return mergeGeometries(l);
}
export const signalLens = (SH, y) => new THREE.SphereGeometry(.112, 16, 8, 0, 6.3, 0, 1.3).rotateZ(-Math.PI / 2).scale(.45, 1, 1).translate(SH.x - .045, y, SH.z);
export const pole = () => mergeGeometries([part(cyl(.1, .15, 10, 0, 5, 0, 12), 0x54432f), part(box(2, .11, .1, 0, 9.2, .1), 0x4b3b2a), part(cyl(.17, .17, .6, .3, 8.3, .22), 0x6c7377, .6), ...[-.85, -.45, .45, .85].map((x) => part(cyl(.035, .05, .13, x, 9.32, .1, 8), 0x9fb0b4))]);

/* Small things people leave about, set against walls and off the walking line.
   Placement is seeded and has no collision, so the map everyone shares is unchanged. */
export function dress({ entrances, dumpsters, districtAt, heightAt, roads }) {
  const r = seeded(7741), out = { cafe: [], planter: [], trash: [], crates: [], board: [], manhole: [], aircon: [] };
  for (const e of entrances) {
    if (!e.frame || e.homeLot || e.face === "none" || e.roller) continue;
    const s = Math.sin(e.yaw), c = Math.cos(e.yaw), at = (u, v) => ({ x: e.x + u * c + v * s, z: e.z - u * s + v * c, a: e.yaw, y: heightAt(e.x + u * c + v * s, e.z - u * s + v * c) }), d = districtAt(e.x, e.z), side = e.seed % 2 ? 1 : -1;
    out.planter.push(at(1.75 * side, .95)); if (r() < .45) out.planter.push(at(-1.75 * side, .95));
    if (d === "tideline" && r() < .5) out.cafe.push(at(3.5 * side, 1.15)); if (r() < .3 && d !== "port") out.board.push(at(-1.5 * side, 1.7));
    if (r() < .28) out.crates.push(at(-2.7 * side, .75));
  }
  for (const d of dumpsters) { const a = d.a, k = r() < .5 ? 1 : -1; out.trash.push({ x: d.x + Math.cos(a) * 1.45 * k, z: d.z - Math.sin(a) * 1.45 * k, a: r() * 6 }); if (r() < .4) out.crates.push({ x: d.x - Math.cos(a) * 1.6 * k, z: d.z + Math.sin(a) * 1.6 * k, a: r() * 6 }); }
  for (const p of roads) out.manhole.push(p);
  return out;
}
/* The sides and backs of buildings, and the empty ground between them: drains, air conditioners, meter boxes, junk and weeds.
   Only where nobody drives, and off every door's path. Not solid (see DECISIONS). */
export function alleys({ buildings, lawns, entrances, roads, lots, surfaceAt, heightAt, solidAt }) {
  const r = seeded(9107), out = { pipe: [], aircon: [], meter: [], junk: [], tyres: [], weeds: [], trash: [], crates: [] }, cell = new Map(), C = 24, key = (x, z) => Math.floor(x / C) + "," + Math.floor(z / C);
  const put = (x, z, o) => { const k = key(x, z); let l = cell.get(k); if (!l) cell.set(k, l = []); l.push(o); }, near = (x, z, f) => { for (let i = -1; i < 2; i++) for (let j = -1; j < 2; j++) for (const o of cell.get(key(x + i * C, z + j * C)) || []) if (f(o)) return true; return false; };
  for (const p of roads) put(p.x, p.z, { x: p.x, z: p.z, r: p.r });
  for (const e of entrances) put(e.x, e.z, { x: e.x, z: e.z, r: 4.2 });
  const inPoly = (P, x, z) => { let c = false; for (let i = 0, j = P.length - 1; i < P.length; j = i++) if ((P[i].z > z) !== (P[j].z > z) && x < (P[j].x - P[i].x) * (z - P[i].z) / (P[j].z - P[i].z) + P[i].x) c = !c; return c; };
  const boxes = buildings.map((b) => { const X = b.pts.map((p) => p.x), Z = b.pts.map((p) => p.z); return { P: b.pts, x0: Math.min(...X), x1: Math.max(...X), z0: Math.min(...Z), z1: Math.max(...Z) }; });
  const inside = (x, z) => boxes.some((b) => x > b.x0 && x < b.x1 && z > b.z0 && z < b.z1 && inPoly(b.P, x, z)), blocked = (x, z) => near(x, z, (o) => Math.hypot(o.x - x, o.z - z) < o.r);
  for (const b of buildings) {
    const P = b.pts, cx = P.reduce((s, p) => s + p.x, 0) / P.length, cz = P.reduce((s, p) => s + p.z, 0) / P.length, y0 = b.base || 0;
    for (let i = 0; i < P.length; i++) {
      const p = P[i], q = P[(i + 1) % P.length], L = Math.hypot(q.x - p.x, q.z - p.z); if (L < 5) continue;
      const tx = (q.x - p.x) / L, tz = (q.z - p.z) / L; let nx = tz, nz = -tx; if ((p.x - cx) * nx + (p.z - cz) * nz < 0) { nx = -nx; nz = -nz; }
      const a = Math.atan2(nx, nz);
      for (let t = 1.1; t < L - .8; t += 1.9 + r() * 1.5) {
        const X = p.x + tx * t, Z = p.z + tz * t, at = (v, u = 0) => ({ x: X + nx * v + tx * u, z: Z + nz * v + tz * u, a }), g = at(1);
        if (blocked(g.x, g.z) || inside(g.x, g.z) || surfaceAt(g.x, g.z) === "water") continue;
        const k = r(), y = heightAt(g.x, g.z);
        if (Math.abs(y - y0) > .6) continue;
        // a building's outline can be its whole lot: things that hang on a wall need one behind them, all the way up
        const w = at(-.3), wall = (h) => solidAt(w.x, w.z, y + h);
        if (k < .4 && !wall(1)) continue;
        if (k < .16 && b.h > 4) { if (wall(3.4)) out.pipe.push({ ...at(.09), y, sy: (wall(6.2) ? Math.min(b.h - 1.2, 6.3) : 3.2) - (y - y0) }); }
        else if (k < .3 && b.h > 5) for (let h = 2.45; h < Math.min(b.h - 1.2, 9); h += 3.2) { if (r() < .7 && wall(h + .6)) out.aircon.push({ ...at(.2), y: y + h, s: .8 }); }
        else if (k < .4) out.meter.push({ ...at(.24), y });
        else if (lawns.has(b) && k < .63) continue;   // nobody dumps tyres on their own lawn
        else if (k < .47) out.junk.push({ ...at(.5), y, a: a + r() - .5 });
        else if (k < .52) out.tyres.push({ ...at(.5), y, a: r() * 6 });
        else if (k < .58) out.trash.push({ ...at(.6), y, a: r() * 6 });
        else if (k < .63) out.crates.push({ ...at(.5), y });
        else if (k < .86) out.weeds.push({ ...at(.14 + r() * .25), y: y - .02, a: r() * 6, s: .5 + r() * .8 });
      }
    }
    // the ground past the walls: scattered growth, thicker away from where people walk
    for (let i = 0; i < 7; i++) {
      const an = r() * 6.283, d = 9 + r() * 17, x = cx + Math.cos(an) * d, z = cz + Math.sin(an) * d;
      if (!/grass|stone/.test(surfaceAt(x, z)) || Math.hypot(x - 10, z - 14) < 24 || inside(x, z) || blocked(x, z) || lots.some((P) => inPoly(P, x, z))) continue;
      for (let j = 0, n = 1 + (r() * 4 | 0); j < n; j++) { const X = x + r() * 1.6 - .8, Z = z + r() * 1.6 - .8; if (!inside(X, Z)) out.weeds.push({ x: X, z: Z, y: heightAt(X, Z) - .02, a: r() * 6, s: .4 + r() * .9 }); }
    }
  }
  return out;
}
/* What the open ground between buildings is, a texel a metre: red is poured concrete (round every building, all of Downtown), green
   the tarmac that joins a car park to its street, blue rough grass, and black the bare grit of the port and the tracks people have
   worn cutting across. Also the kerbs round the car parks and the stop at the head of each bay. */
export function yards({ X0, Z0, X1, Z1, buildings, lawns, lots, bays, edges, at, districtAt, heightAt }) {
  const r = seeded(3301), W = Math.ceil(X1 - X0), H = Math.ceil(Z1 - Z0), cv = document.createElement("canvas"); cv.width = W; cv.height = H; const g = cv.getContext("2d", { willReadFrequently: true });
  const S = 8, KIND = { downtown: "#f00", port: "#000", beach: "#000", pier: "#000" };
  for (let j = 0; j < H; j += S) for (let i = 0; i < W; i += S) { const d = districtAt(X0 + i + S / 2, Z0 + j + S / 2); g.fillStyle = KIND[d] || "#00f"; g.fillRect(i, j, S, S); }
  const inPoly = (P, x, z) => { let c = false; for (let i = 0, j = P.length - 1; i < P.length; j = i++) if ((P[i].z > z) !== (P[j].z > z) && x < (P[j].x - P[i].x) * (z - P[i].z) / (P[j].z - P[i].z) + P[i].x) c = !c; return c; };
  const box = buildings.map((b) => { const X = b.pts.map((p) => p.x), Z = b.pts.map((p) => p.z); return [Math.min(...X), Math.max(...X), Math.min(...Z), Math.max(...Z), b.pts]; }), hit = (x, z) => box.some((b) => x > b[0] - 1 && x < b[1] + 1 && z > b[2] - 1 && z < b[3] + 1 && inPoly(b[4], x, z));
  const road = []; for (const e of edges) for (let t = e.s0; t < e.s1; t += 3) { const p = at(e.pl, t); road.push([p.x, p.z, e.w / 2]); }
  const toRoad = (x, z, far) => road.filter((p) => Math.hypot(p[0] - x, p[1] - z) < far).sort((a, b) => Math.hypot(a[0] - x, a[1] - z) - Math.hypot(b[0] - x, b[1] - z)), clear = (x, z, X, Z) => { const n = Math.ceil(Math.hypot(X - x, Z - z)); for (let i = 1; i <= n; i++) if (hit(x + (X - x) * i / n, z + (Z - z) * i / n)) return false; return true; };
  const line = (pts, w, c) => { g.strokeStyle = c; g.lineWidth = w; g.lineCap = g.lineJoin = "round"; g.beginPath(); pts.forEach(([x, z], i) => (i ? g.lineTo(x - X0, z - Z0) : g.moveTo(x - X0, z - Z0))); g.stroke(); };
  // tracks: from the back of a building to a street on its far side, never quite straight
  for (const b of box) {
    const cx = (b[0] + b[1]) / 2, cz = (b[2] + b[3]) / 2, near = toRoad(cx, cz, 70)[0]; if (!near) continue;
    const dx = cx - near[0], dz = cz - near[1], L = Math.hypot(dx, dz) || 1, R = Math.hypot(b[1] - b[0], b[3] - b[2]) / 2 + 1.5, x = cx + dx / L * R, z = cz + dz / L * R; if (hit(x, z)) continue;
    const t = toRoad(x, z, 60).find((p) => (p[0] - x) * dx + (p[1] - z) * dz > 0 && clear(x, z, p[0], p[1])); if (!t) continue;
    const l = Math.hypot(t[0] - x, t[1] - z), px = (t[1] - z) / l, pz = -(t[0] - x) / l, k = (r() - .5) * l * .22, q = (f, o) => [x + (t[0] - x) * f + px * o, z + (t[1] - z) * f + pz * o]; line([q(0, 0), q(.3, k), q(.65, k * .8), q(1, 0)], 1.5, "#000");
  }
  for (const b of buildings) { if (lawns.has(b)) continue; g.fillStyle = g.strokeStyle = "#f00"; g.lineWidth = 4.6; g.lineJoin = "miter"; g.beginPath(); b.pts.forEach((p, i) => (i ? g.lineTo(p.x - X0, p.z - Z0) : g.moveTo(p.x - X0, p.z - Z0))); g.closePath(); g.fill(); g.stroke(); }
  const kerb = [], stop = [];
  for (const l of lots) {
    const mid = [[l.u0, (l.v0 + l.v1) / 2, 0], [l.u1, (l.v0 + l.v1) / 2, 1], [(l.u0 + l.u1) / 2, l.v1, 2]].map(([u, v, k]) => { const p = l.F.p(u, v, 0); return [p[0], p[2], k]; }); let best = null;
    for (const m of mid) { const t = toRoad(m[0], m[1], 60).slice(0, 40).find((p) => clear(m[0], m[1], p[0], p[1])); if (t) { const d = Math.hypot(t[0] - m[0], t[1] - m[1]); if (!best || d < best.d) best = { m, t, d }; } }
    if (best) line([[best.m[0], best.m[1]], [best.t[0], best.t[1]]], 5.6, "#0f0");
    const side = (u0, v0, u1, v1, open) => { const L = Math.hypot(u1 - u0, v1 - v0), n = Math.round(L / 1.5); for (let i = 0; i < n; i++) { const f = (i + .5) / n; if (open && Math.abs(f - .5) * L < 3.6) continue; const p = l.F.p(u0 + (u1 - u0) * f, v0 + (v1 - v0) * f, 0), q = l.F.p(u1, v1, 0), o = l.F.p(u0, v0, 0); if (hit(p[0], p[2])) continue; kerb.push({ x: p[0], z: p[2], y: heightAt(p[0], p[2]), a: Math.atan2(-(q[2] - o[2]), q[0] - o[0]), s: L / n / 1.5 }); } };
    if (!l.F || l.avoid) continue; const o = best ? best.m[2] : -1;
    side(l.u0, l.v0, l.u1, l.v0); side(l.u0, l.v0, l.u0, l.v1, o === 0); side(l.u1, l.v0, l.u1, l.v1, o === 1); side(l.u0, l.v1, l.u1, l.v1, o === 2);
  }
  for (const { l, cu } of bays) { const p = l.F.p(cu, l.v0 + .62, 0), n = l.F.p(cu + 1, l.v0 + .62, 0); stop.push({ x: p[0], z: p[2], y: heightAt(p[0], p[2]), a: Math.atan2(-(n[2] - p[2]), n[0] - p[0]) }); }
  return { canvas: cv, kerb, stop };
}
export const kerbstone = () => new THREE.BoxGeometry(1.49, .2, .16, 1, 1, 1).translate(0, .06, 0);
export const drainMaterial = () => new THREE.MeshStandardMaterial({ color: 0x7b7a74, roughness: .62, metalness: .25 });
export const ALLEY = {
  pipe: () => mergeGeometries([cyl(.055, .055, 1, 0, .5, 0, 8), ...[.12, .5, .88].map((y) => box(.17, .004, .12, 0, y, -.02))]),
  aircon: () => prop("aircon"), meter: () => cluster([["utility1", 0, 0, 0]]), junk: () => cluster([["box", 0, 0, 0, .3, 1.2], ["box", .5, 0, .1, 1.1], ["crate", .1, .41, 0, .6]]),
  tyres: () => cluster([["tyre", 0, 0, 0], ["tyre", .1, 0, .35, 1]]), weeds: () => cluster([["shrub", 0, 0, 0, 0, 1.1]]), trash: () => SETS.trash(), crates: () => SETS.crates()
};
/* Beach things. They take the instance's colour, but for the parts marked with aMetal = 1 (white stripes, frames). */
export function cloth() {
  const m = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: .86, side: THREE.DoubleSide });
  m.onBeforeCompile = (s) => { s.vertexShader = "attribute float aMetal;\n" + s.vertexShader.replace("#include <color_vertex>", "#include <color_vertex>\n#ifdef USE_INSTANCING_COLOR\n vColor.rgb = mix(vColor.rgb, color.rgb, aMetal);\n#endif"); };
  m.customProgramCacheKey = () => "hdcloth"; return m;
}
export const BEACH = {
  umbrella: () => { const G = [part(cyl(.022, .022, 2.35, 0, 1.17, 0, 8), 0xd9d6cc, 1)], N = 8, w = new THREE.Color(0xf1ece0), k = new THREE.Color(0xffffff);
    for (let i = 0; i < N; i++) for (const under of [0, 1]) { const pos = [], P = (f, t) => { const a = (i + f) / N * 6.2832, sag = Math.cos((f - .5) * Math.PI), R = 1.35 * t * (1 - .045 * sag * t); return [Math.cos(a) * R, 2.42 - .52 * t ** 1.7 - (t > 1 ? .13 : 0) - (under ? .006 : 0), Math.sin(a) * R]; };
      const T = [0, .35, .7, 1], F = [0, .25, .5, .75, 1], q = (a, b, c, d) => pos.push(...(under ? [a, b, c, a, c, d] : [a, c, b, a, d, c]).flat());
      for (let j = 0; j < 4; j++) { for (let t = 0; t < 3; t++) q(P(F[j], T[t]), P(F[j + 1], T[t]), P(F[j + 1], T[t + 1]), P(F[j], T[t + 1])); const A = P(F[j], 1), B = P(F[j + 1], 1), dn = (p, f) => [p[0] * 1.01, p[1] - .07 - .06 * Math.sin(f * Math.PI), p[2] * 1.01]; q(A, B, dn(B, F[j + 1]), dn(A, F[j])); }
      const g = new THREE.BufferGeometry(); g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute("uv", new THREE.Float32BufferAttribute(new Float32Array(pos.length / 3 * 2), 2)); g.computeVertexNormals(); g.setIndex([...Array(pos.length / 3).keys()]); G.push(part(g, (i % 2 ? w : k).getHex(), i % 2)); }
    return mergeGeometries(G); },
  towel: () => { const g = new THREE.PlaneGeometry(.85, 1.75, 8, 16).rotateX(-Math.PI / 2).toNonIndexed(), p = g.attributes.position, c = [], m = []; for (let i = 0; i < p.count; i++) { const x = p.getX(i), z = p.getZ(i); p.setY(i, .022 + .016 * Math.sin(x * 9 + z * 5) * Math.sin(z * 7) + (Math.abs(z) > .84 ? -.02 : 0)); const s = Math.abs(((z + 2) * 4.6) % 1 - .5) < .17 || Math.abs(z) > .76; c.push(...(s ? [.86, .84, .78] : [1, 1, 1])); m.push(s ? 1 : 0); } const q = part(g, 0xffffff); q.setAttribute("color", new THREE.Float32BufferAttribute(c, 3)); q.setAttribute("aMetal", new THREE.Float32BufferAttribute(m, 1)); q.computeVertexNormals(); return q; },
  lounger: () => { const W = 0xe9e6dc, l = []; for (const s of [-1, 1]) { l.push(part(box(.035, .05, 1.25, s * .3, .3, .28), W, 1)); l.push(part(box(.035, .05, .74, 0, 0, 0).rotateX(.72).translate(s * .3, .53, -.6), W, 1)); for (const z of [-.25, .8]) l.push(part(box(.035, .3, .035, s * .3, .15, z), W, 1)); }
    for (let i = 0; i < 13; i++) l.push(part(box(.58, .014, .07, 0, .325, -.3 + i * .096), 0xffffff)); for (let i = 0; i < 7; i++) l.push(part(box(.58, .07, .014, 0, 0, 0).rotateX(.72 - Math.PI / 2).translate(0, .36 + i * .066, -.38 - i * .075), 0xffffff)); return mergeGeometries(l); },
  cooler: () => mergeGeometries([part(box(.52, .3, .32, 0, .17, 0), 0xffffff), part(box(.54, .07, .34, 0, .355, 0), 0xeeece4, 1), part(box(.36, .025, .025, 0, .43, 0), 0xd8d6ce), part(box(.02, .08, .025, .17, .4, 0), 0xd8d6ce), part(box(.02, .08, .025, -.17, .4, 0), 0xd8d6ce)])
};
/* Who has set up where: a towel or a pair of loungers in each umbrella's shade, some with a cool box. */
export function beachDay(umbrellas, heightAt) {
  const r = seeded(5150), HUE = [0xb8402f, 0x2c6c94, 0xe0b04a, 0x2f8273, 0xc9718a, 0x4b5a9c], out = { towel: [], lounger: [], cooler: [] }, pick = () => HUE[r() * HUE.length | 0];
  for (const u of umbrellas) { const a = (r() - .5) * .5, ca = Math.cos(a), sa = Math.sin(a), at = (x, z, o) => { const X = u.x + x * ca + z * sa, Z = u.z - x * sa + z * ca; return { x: X, z: Z, y: heightAt(X, Z), a: a + (r() - .5) * .16, ...o }; }, c = pick();
    if (r() < .45) { out.lounger.push(at(-.55, .2, { c })); if (r() < .8) out.lounger.push(at(.62, .15, { c })); } else { out.towel.push(at(-.6, .35, { c })); if (r() < .7) out.towel.push(at(.65, .2, { c: pick() })); }
    if (r() < .5) out.cooler.push(at(.1, -1, { c: [0x2f6fa5, 0xb13a30, 0xe8e4d8][r() * 3 | 0] })); if (r() < .4) out.towel.push(at(2.4 + r() * 2, r() * 3 - 1, { c: pick() })); }
  return out;
}
export const SETS = {
  cafe: () => cluster([["table", 0, 0, 0], ["chair", .72, 0, .05, -1.5], ["chair", -.7, 0, -.1, 1.75]]),
  planter: () => mergeGeometries([cluster([["planter", 0, 0, 0]]), ...[-.3, -.1, .12, .31].map((x, i) => cluster([["shrub", x, .3, (i % 2 - .5) * .1, i * 2.1, 1.35 + i % 2 * .3]]))]),
  trash: () => cluster([["trashbag", 0, 0, 0, 0, 1.25], ["trashbag", .5, 0, .22, 2.2, 1.05], ["trashbag", .2, .42, .1, 4, .95], ["box", -.55, 0, .12, .5, 1.1]]),
  crates: () => cluster([["crate", 0, 0, 0], ["crate", .02, .24, 0, .12], ["crate", .56, 0, .05, .3], ["box", .56, .25, .05, .8]]),
  board: () => prop("board"), manhole: () => prop("manhole").translate(0, -.052, 0)
};

/* Shipping containers: pressed steel ribs, corner posts, doors with locking bars at one end, faded paint, rust from the seams.
   All of it in the shader, so a stack costs what plain boxes did. */
export function containerMaterial() {
  const m = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: .62, metalness: .1 });
  m.onBeforeCompile = (s) => {
    s.vertexShader = s.vertexShader.replace("#include <common>", "#include <common>\nvarying vec3 vO, vOn, vTx, vTz; varying float vId;")
      .replace("#include <begin_vertex>", `#include <begin_vertex>
        vO = position; vOn = normal; vId = fract( instanceMatrix[3].x * .137 + instanceMatrix[3].z * .311 + instanceMatrix[3].y * .73 );
        vTx = normalize( normalMatrix * mat3( instanceMatrix ) * vec3( 1., 0., 0. ) ); vTz = normalize( normalMatrix * mat3( instanceMatrix ) * vec3( 0., 0., 1. ) );`);
    s.fragmentShader = s.fragmentShader.replace("#include <common>", `#include <common>
      varying vec3 vO, vOn, vTx, vTz; varying float vId; float steel = 0., rib = 0.;
      float cH( vec2 p ) { return fract( sin( dot( p, vec2( 41.3, 289.1 ) ) ) * 43758.5 ); }
      float cN( vec2 p ) { vec2 i = floor( p ), f = fract( p ); f = f * f * ( 3. - 2. * f ); return mix( mix( cH( i ), cH( i + vec2( 1., 0. ) ), f.x ), mix( cH( i + vec2( 0., 1. ) ), cH( i + 1. ), f.x ), f.y ); }`)
      .replace("#include <color_fragment>", `#include <color_fragment>
        { bool side = abs( vOn.z ) > .5, end = abs( vOn.x ) > .5; float u = side ? vO.x : vO.z, hw = side ? 6.1 : 1.22, v = vO.y + 1.295, fw = fwidth( u );
          float frame = max( smoothstep( hw - .17, hw - .15, abs( u ) ), max( smoothstep( .16, .14, v ), smoothstep( 2.46, 2.48, v ) ) ); if ( ! side && ! end ) frame = 0.;
          float fade = 1. - smoothstep( .05, .16, fw ), door = end && vOn.x > 0. ? 1. : 0., ph = u / ( door > .5 ? .6 : .276 ), t = fract( ph );
          float flank = smoothstep( .0, .08, t ) * smoothstep( .3, .22, t ) - smoothstep( .5, .58, t ) * smoothstep( .8, .72, t ), low = smoothstep( .22, .3, t ) * smoothstep( .58, .5, t );
          rib = ( 1. - frame ) * fade * ( door > .5 ? 0. : flank ); float shade = mix( 1., .74, low * fade * ( 1. - frame ) * ( 1. - door ) );
          if ( door > .5 ) { float bar = min( abs( abs( u ) - .32 ), abs( abs( u ) - .86 ) ); shade *= mix( 1., .45, smoothstep( .012 + fw, .0, abs( u ) ) ) * mix( .7, 1., smoothstep( .02, .05 + fw, bar ) ); steel = smoothstep( .025 + fw * .5, .02, bar ) * step( .1, v ) * step( v, 2.5 ); shade *= mix( 1., .6, smoothstep( .02, .0, abs( v - 1.05 ) ) * step( bar, .22 ) ); }
          if ( ! side && ! end ) shade *= .85;
          float n = cN( vec2( u * 1.3 + vId * 40., v * 1.1 ) ) * .6 + cN( vec2( u * 6. + vId * 90., v * 4. ) ) * .4, run = cN( vec2( u * 9. + vId * 70., v * .5 ) );
          diffuseColor.rgb = mix( diffuseColor.rgb, vec3( dot( diffuseColor.rgb, vec3( .3, .6, .1 ) ) ) * 1.15 + .02, .18 + .3 * vId ) * shade * mix( .82, 1.1, n );
          float rust = smoothstep( .7, .95, n + .13 * frame + .14 * smoothstep( .4, .0, v ) + .16 * vId * vId ) + .6 * smoothstep( .7, .9, run ) * smoothstep( 1.1, 2.5, v );
          diffuseColor.rgb = mix( diffuseColor.rgb, vec3( .15, .06, .028 ) * ( .6 + n ), clamp( rust, 0., .8 ) );
          diffuseColor.rgb = mix( diffuseColor.rgb, vec3( .3, .31, .32 ), steel * .8 );
          // the number stencilled by the doors, and a line's stripe on some
          if ( side && fade > .2 ) { vec2 q = vec2( vOn.z > 0. ? u - 4. : - u - 4., v - 2.1 ) / vec2( .13, .2 ); vec2 c = floor( q ), f = fract( q ); if ( c.y == 0. && c.x >= 0. && c.x < 11. && c.x != 4. ) { vec2 g = floor( f * vec2( 5., 6. ) ); float ink = step( .42, cH( g + c * 7. + vId * 31. ) ) * step( g.x, 3. ) * step( 1., g.y ); diffuseColor.rgb = mix( diffuseColor.rgb, vec3( .72 ), ink * .75 * fade ); }
            if ( vId > .55 ) { float b = smoothstep( .3, .29, abs( v - 1.35 ) ) * step( abs( u ), 3.4 ); diffuseColor.rgb = mix( diffuseColor.rgb, vec3( .66, .66, .62 ) * shade, b * .7 * ( 1. - clamp( rust, 0., 1. ) ) ); } } }`)
      .replace("#include <roughnessmap_fragment>", "float roughnessFactor = roughness - steel * .3;")
      .replace("#include <normal_fragment_maps>", "normal = normalize( normal + ( abs( vOn.z ) > .5 ? vTx : vTz ) * rib * .75 );");
  };
  m.customProgramCacheKey = () => "hd-container"; return m;
}
