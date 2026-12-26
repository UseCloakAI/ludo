/* A person in the game. Stands in for the class in human.js wherever the people pack has loaded, with the same fields, so
   everything written against that one (ragdolls, wounds, cars, police, the creator) works on these.

   Two makes: "whole" (you, the creator, anyone a scene is about): every part its own mesh with its own material, fingers,
   eyes and jaw on bones. "crowd" (opts.lod): one mesh, one shared material, 26 bones, three levels of detail that swap as
   they come and go. */
import * as THREE from "three";
import { shapeBody, easeHands, buildRig, wear, fringe, tuck, beardShape, normals, boneMap, addExpression, heightMeters, strangerFace } from "./shape.js?v=dev";
import { loadPack, buildPerson, pictures, PICTURES, skinId, BEARDS, lin, ratio, skinTone, hairTone } from "./look.js?v=dev";
import { Clearance } from "./clear.js?v=dev";
import { crowdMaterial, loadStack, tile, dye, KIND } from "./crowd.js?v=dev";
import { Clips } from "../../lge/pulse/graph.js?v=dev";
import { Moves, stubs } from "./moves.js?v=dev";
import { headgear, under } from "./hats.js?v=dev";

/* ---- what people saved before is called something else now ---- */
const HAIR = { bald: null, buzz01: null, short05: "short01", medium01: "bob02", long02: "long01" }, BROWS = { natural: "eyebrow001", straight: "eyebrow005", arched: "eyebrow002", angled: "eyebrow010", thick: "eyebrow008", thin: "eyebrow004" };
const EYES = { hazel: "brownlight", amber: "brownlight" }, OUTFITS = { female_dress01: "female_elegantsuit01" };
const TEES = ["#d9d6cf", "#23262b", "#6f7378", "#59603f", "#5a2b2e", "#26344d", "#a08d6c", "#7d94a6", "#8d4f3a", "#3f5a55", "#c9b27c", "#47414f"], TROUSERS = ["#2b3342", "#3a3d42", "#4f4f4d", "#1f2226", "#6b6f73", "#3c3d3b", "#6b6a66"], DARK_HAIR = ["#14110f", "#1c1512", "#251a14", "#2f2119"];
/* Passers-by are drawn from separate hats: a skin, some hair, some eyes, a shirt. Put them together the way people come:
   dark skin mostly with dark hair and brown eyes (some do dye it), brows a shade under the hair, and shirts in shirt colours. */
function together(p, q, street) {
  let h = 5381; for (const c of JSON.stringify([p.detail, p.age, p.skinColor])) h = (h * 33 ^ c.charCodeAt(0)) >>> 0; const R = (n) => ((h = Math.imul(h ^ (h >>> 15), 2654435761) >>> 0) >>> 8) % n, c = p.skinColor ? lin(p.skinColor) : [0.6, 0.4, 0.3], l = c[0] * 0.3 + c[1] * 0.6 + c[2] * 0.1;
  const grey = p.age > 58 && lin(p.hairColor || "#000000")[1] > 0.2; if (l < 0.24 && !grey && R(100) < 90) q.hairColor = DARK_HAIR[R(4)]; if (l < 0.24 && R(100) < 94) q.eyes = R(5) ? "brown" : "brownlight";
  const hair = lin(q.hairColor || "#2a1d14"), k = grey ? 0.55 : 0.5; q.browColor = "#" + new THREE.Color(Math.max(0.008, hair[0] * k), Math.max(0.006, hair[1] * k), Math.max(0.005, hair[2] * k)).getHexString();
  // two of the sets are loud enough to notice twice in a street: most people who'd wear them get something plainer
  if (street && !p.uniform && R(100) < 65) { if (q.outfit === "male_casualsuit05") q.outfit = "male_casualsuit0" + [1, 2, 4, 6][R(4)]; else if (q.outfit === "female_elegantsuit01") q.outfit = "female_casualsuit0" + (1 + R(2)); }
  if (!p.uniform && !p.pantsColor && R(100) < 55) q.pantsColor = TROUSERS[R(TROUSERS.length)];
  if (!p.uniform && !p.topColor && /casualsuit0[1246]|sportsuit/.test(q.outfit)) q.topColor = TEES[R(TEES.length)];
}
export function translate(p, street = false) {
  const q = { ...p, hair: p.hair in HAIR ? HAIR[p.hair] : p.hair, brows: BROWS[p.brows] || p.brows, eyes: EYES[p.eyes] || p.eyes, outfit: OUTFITS[p.outfit] || p.outfit };
  if (street && !p.african && !p.asian && p.skinColor) { const c = lin(p.skinColor), l = (c[0] + c[1] + c[2]) / 3, u = parseInt(p.skinColor.slice(3), 16) % 7 / 7; q.african = Math.max(0, Math.min(0.9, (0.3 - l) * 4)); q.asian = l > 0.3 ? u * 0.5 : 0; q.caucasian = Math.max(0.1, 1 - q.african - q.asian); }   // passers-by: a face that goes with the skin
  if (street) { together(p, q, street); if (p.sex > 0.5 && q.hair === "bob02") q.hair = "short03"; if (q.hair === "bob01" && (p.age | 0) % 3) q.hair = "bob02"; }   // a fringe over one eye is a look, not the fashion
  q.shaved = p.hair === "bald" ? 0 : p.hair === "buzz01" ? 0.8 : null; return q;
}

/* ---- loading ---- */
export async function loadPeople() {
  if (typeof document === "undefined" || typeof DecompressionStream === "undefined") return null;
  const set = globalThis.LT_SET, q = set?.get("quality") || "auto", small = !!set?.isChromebook || /\bCrOS\b/.test(navigator.userAgent || "") || q === "low" || q === "verylow";
  PICTURES.size = q === "verylow" ? 512 : small ? 1024 : 2048;
  const base = new URL("../../assets/people/", import.meta.url).href;
  const [pack, motion] = await Promise.all([loadPack(base), fetch(base + "motion.bin?v=dev").then((r) => { if (!r.ok) throw new Error(r.status + " motion.bin"); return r.arrayBuffer(); })]);
  await loadStack(pack, small ? 256 : 512); return { pack, clips: new Clips(motion), pictures };
}

/* ---- a crowd member's geometry ---- */
const WHITE = [1, 1, 1], one = (m) => (!m ? [0.25, 0.25, 0.25] : Array.isArray(m[0]) ? m[0] : m), mixc = (a, b, k) => [a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k, a[2] + (b[2] - a[2]) * k];
function pieces(pack, p, V, body = V) {
  const M = pack.meta, item = (kind, id) => pack.items[kind]?.[id] || M.proxies.find((q) => q.kind === kind), outfit = item("outfit", p.outfit), out = [];
  const put = (name, d, P, lod, url, dyes, mean) => out.push({ name, d, P, rv: pack.get(d.rv), N: normals(P, pack.get(d.rv), pack.get(d.index)), lod, tile: tile(url), dyes, mean });
  // skin: its shade, the shaved head or the shadow under the hair, beard, lips, and where light doesn't reach
  const id = skinId(p, M.tone), tone = M.tone[id], skin = p.skinColor ? ratio(skinTone(p.skinColor), tone, 4) : WHITE, b = M.body, paint = pack.get(b.paint), k = 2 ** ((p.tone || 0) * 0.7), beard = BEARDS[p.facialHair] || 0, scalp = p.shaved ?? (p.hair ? 0.86 : 0.25);
  const hair = ratio(lin(p.hairColor || "#2a1d14"), tone, 4), stubble = ratio(lin(p.browColor || p.hairColor || "#2a1d14"), tone, 4), n = pack.get(b.rv).length, c = new Float32Array(n * 3);
  const grow = beardShape(pack, V, p.facialHair), brv = pack.get(b.rv);
  for (let i = 0; i < n; i++) {
    const cave = paint[i * 4] / 255, g = paint[i * 4 + 1] ? paint[i * 4 + 1] / 255 * beard * grow(V[brv[i] * 3], V[brv[i] * 3 + 1], V[brv[i] * 3 + 2]) : 0, s = paint[i * 4 + 3] / 255 * scalp; let q = mixc(skin, hair, s * 0.8); q = mixc(q, stubble, Math.min(0.92, g * 1.25));
    c[i * 3] = q[0] * k * cave ** 0.8; c[i * 3 + 1] = q[1] * k * cave ** 0.95; c[i * 3 + 2] = q[2] * k * cave;
  }
  const skinOf = b.skin[outfit.id]; put("skin", b, body, [1, 2, 3].map((l) => [pack.get(b.head[l]), pack.get(skinOf[l])]), M.skins[id], c, tone);
  const lods = (it) => [1, 2, 3].map((l) => (it.lod[l] ? [pack.get(it.lod[l])] : []));
  const worn = (name, it, hexes) => {
    const P = name === "shoes" ? tuck(pack, wear(pack, it, V), V, outfit.hem) : wear(pack, it, V), part = it.part && pack.get(it.part), m = pack.get(it.rv).length, cl = new Float32Array(m * 3), dyes = [0, 1].map((j) => (hexes[j] ? denim(ratio(lin(hexes[j]), it.mean[j]), it.mean[j], p.uniform) : WHITE)); for (let i = 0; i < m; i++) cl.set(dyes[part ? part[i] : 0], i * 3);
    put(name, it, P, lods(it), it.tex.map, cl, one(it.mean)); return out[out.length - 1];
  };
  worn("outfit", outfit, [p.topColor, p.pantsColor]); const shoes = worn("shoes", item("shoes", p.shoes), []);
  if (outfit.hem < 0.3) { const y = Math.max(0.085, outfit.hem + 0.03); shoes.lod = shoes.lod.map(([ix], l) => [cut(ix, shoes, y, l > 0)]); }
  const hat = headgear(pack, V, p.hat);
  if (p.hair) {
    const it = item("hair", p.hair), P = fringe(pack, it, wear(pack, it, V), V), m = pack.get(it.rv).length, cl = new Float32Array(m * 3), h = p.hairColor ? ratio(hairTone(p.hairColor), it.mean, 8) : WHITE; for (let i = 0; i < m; i++) cl.set(h, i * 3);
    put("hair", it, P, lods(it), it.tex.map, cl, it.mean); const o = out[out.length - 1]; o.up = [0.001, 0.006, 0.012]; if (hat) o.lod = o.lod.map(([ix]) => [under(ix, o.rv, P, hat)]);
  }
  if (hat) out.push({ name: "hat", ...hat, lod: [[hat.index], [hat.index], [hat.index]] }); else if (p.hat) worn("hat", item("hat", p.hat), []);
  const eyes = item("eyes"); put("eyes", eyes, wear(pack, eyes, V), lods(eyes), M.eyeColors[p.eyes] || M.eyeColors.brown, Float32Array.from({ length: pack.get(eyes.rv).length * 3 }, (_, i) => skin[i % 3] * one(tone)[i % 3] * k), [0.5, 0.45, 0.42]);   // (their colour is the lid's)
  out[out.length - 1].seed = Math.floor(Math.abs(V[0] * 1e5 + (p.age || 0) * 7 + V[4] * 1e4)) % 28;
  const br = item("brows", p.brows), bd = p.browColor ? ratio(mixc(lin(p.browColor), p.skinColor ? skinTone(p.skinColor) : [0.4, 0.25, 0.18], 0.3), br.mean, 8) : WHITE, bn = pack.get(br.rv).length, bc = new Float32Array(bn * 3); for (let i = 0; i < bn; i++) bc.set(bd, i * 3);
  put("brows", br, wear(pack, br, V), [lods(br)[0], [], []], br.tex.map, bc, br.mean); out[out.length - 1].up = [0.0016, 0, 0]; return out;
}
function cut(ix, o, y, whole) { const r = []; for (let i = 0; i < ix.length; i += 3) { const a = o.P[o.rv[ix[i]] * 3 + 1] < y, b = o.P[o.rv[ix[i + 1]] * 3 + 1] < y, c = o.P[o.rv[ix[i + 2]] * 3 + 1] < y; if (whole ? a && b && c : a || b || c) r.push(ix[i], ix[i + 1], ix[i + 2]); } return Uint16Array.from(r); }

function weld(pack, list, level, map) {   // one mesh out of them all, with only the points this level uses
  let nv = 0, ni = 0; const seen = list.map((o) => { const at = new Int32Array(o.rv.length).fill(-1), from = []; for (const ix of o.lod[level]) { ni += ix.length; for (let i = 0; i < ix.length; i++) if (at[ix[i]] < 0) { at[ix[i]] = nv++; from.push(ix[i]); } } return { at, from }; });
  const pos = new Float32Array(nv * 3), nor = new Int8Array(nv * 4), uv = new Float32Array(nv * 2), col = new Uint8Array(nv * 4).fill(255), si = new Uint8Array(nv * 4), sw = new Uint8Array(nv * 4), index = nv > 65535 ? new Uint32Array(ni) : new Uint16Array(ni), parts = {}; let v = 0, t = 0;
  list.forEach((o, k) => {
    const { at, from } = seen[k], [L, X, Y, W] = o.tile, U = o.uv || pack.get(o.d.uv), S = o.skinIndex || pack.get(o.d.skinIndex), G = o.skinWeight || pack.get(o.d.skinWeight), up = o.up ? o.up[level] : 0; parts[o.name] = [v, v + from.length];
    for (const i of from) {
      const r = o.rv[i] * 3; for (let a = 0; a < 3; a++) { pos[v * 3 + a] = o.P[r + a] + o.N[r + a] * up; nor[v * 4 + a] = Math.round(o.N[r + a] * 127); col[v * 4 + a] = dye(o.dyes ? o.dyes[i * 3 + a] : 1); } col[v * 4 + 3] = (KIND[o.name] ?? 255) + (o.seed || 0);
      uv[v * 2] = L + Math.min(0.998, Math.max(0.0005, X + Math.min(1, Math.max(0, U[i * 2])) * W)); uv[v * 2 + 1] = Y + Math.min(1, Math.max(0, U[i * 2 + 1])) * W;
      for (let a = 0; a < 4; a++) { si[v * 4 + a] = o.mapped ? S[i * 4 + a] : map[S[i * 4 + a]]; sw[v * 4 + a] = G[i * 4 + a]; } v++;
    }
    for (const ix of o.lod[level]) for (let i = 0; i < ix.length; i++) index[t++] = at[ix[i]];
  });
  const g = new THREE.BufferGeometry(), set = (n, a, s, norm) => g.setAttribute(n, new THREE.BufferAttribute(a, s, norm)); set("position", pos, 3); set("normal", nor, 4, true); set("uv", uv, 2); set("color", col, 4, true); set("skinIndex", si, 4); set("skinWeight", sw, 4, true);
  g.setIndex(new THREE.BufferAttribute(index, 1)); g.userData.parts = parts; return g;
}

/* ---- the person ---- */
const NONE = new THREE.BufferGeometry(); NONE.setAttribute("position", new THREE.BufferAttribute(new Float32Array(0), 3));
const NEAR = [Infinity, 0.30, 0.085], v = new THREE.Vector3();
let seeds = 0;
// faded denim dyed a warm colour goes orange where it's pale: jeans only get lighter or darker, with a hint of the colour
function denim(k, mean, uniform) { if (uniform || mean[2] < mean[0] * 1.25) return k; const l = (k[0] + k[1] + k[2]) / 3; return k.map((v) => l + (v - l) * .2); }

export class Person {
  constructor(D, params, opts = {}) {
    this.D = D; this.people = D.people; this.crowd = !!opts.lod; this.lite = this.crowd; this.p = structuredClone(params); this.group = new THREE.Group(); this.group.name = "human"; this.parts = {}; this.level = 0; this.seed = seeds++;
    if (!opts.later) this.update(this.p);
  }
  update(params) { for (const _ of this.build(params)); return this; }
  // other clothes on the same person, keeping whatever colour theirs had been dyed
  dress(change) {
    const was = Object.entries(this.parts).map(([n, s]) => [n, s.mesh.material.color.clone()]); this.update({ ...this.p, ...change }); if (this.crowd) for (const [n, c] of was) this.parts[n]?.mesh.material.color.copy(c); return this;
  }
  // a step at a time, for somebody turning up while the game runs
  *build(params) {
    const { pack } = this.people, p = this.p = structuredClone(params || this.p), q = translate(p, this.crowd), old = this.bones; this._clear(); if (this.crowd) q.detail = strangerFace(pack, p);
    let R, V;
    if (this.crowd) { V = shapeBody(pack, q); yield; R = buildRig(pack, V, "core"); }
    else { const b = buildPerson(pack, { ...q, hair: q.hair || "none" }); R = b.rig; V = b.V; this.built = b; yield; }
    // bones: made once, moved for every new body, so whatever holds on to them (the graph, wounds, a gun) keeps them
    if (!old) { this.bones = this.built ? this.built.bones : R.bones.map((b) => { const o = new THREE.Bone(); o.name = b.name; return o; }); this.parents = R.bones.map((b) => b.parent); if (!this.built) this.bones.forEach((b, i) => { if (R.bones[i].parent >= 0) this.bones[R.bones[i].parent].add(b); }); this.group.add(this.bones[0]); this.skeleton = new THREE.Skeleton(this.bones, this.bones.map(() => new THREE.Matrix4())); this._rolls(); }
    const m = new THREE.Matrix4(), set = (r, t) => m.set(r[0], r[1], r[2], t[0], r[3], r[4], r[5], t[1], r[6], r[7], r[8], t[2], 0, 0, 0, 1);
    R.bones.forEach((b, i) => { this.bones[i].position.set(...b.offset); this.bones[i].quaternion.setFromRotationMatrix(set(b.rest, [0, 0, 0])); this.skeleton.boneInverses[i].copy(set(b.bind, b.bindAt)).invert(); });
    this.heads = R.bones.map((b) => new THREE.Vector3(...b.at)); this.tails = this.heads.map((h, i) => { const c = R.bones.findIndex((b) => b.parent === i); return c >= 0 ? this.heads[c].clone() : h.clone().addScaledVector(h.clone().sub(this.heads[Math.max(0, R.bones[i].parent)]).normalize(), 0.08); });
    this.height = heightMeters(p); this.ground = 0; yield;
    if (this.crowd) {
      const list = pieces(pack, q, V, easeHands(pack, V)), map = boneMap(pack, "core"); yield; this.levels = []; for (let l = 0; l < 3; l++) { this.levels.push(weld(pack, list, l, map)); yield; }
      this.body = this._mesh("body", this.levels[0], crowdMaterial()); this.bodyMat = this.headMat = this.body.material; this.level = 0; for (const n of ["head", "outfit", "shoes", "hair", "hat"]) if (n === "head" || list.some((o) => o.name === n)) this.parts[n] = { mesh: this._stand(n), id: p[n] || n }; this.tint = {};
    } else {
      const b = this.built; for (const [n, o] of Object.entries(b.meshes)) { o.skeleton = this.skeleton; this.group.add(o); if (n !== "body") this.parts[n] = { mesh: o, id: p[n] || n }; } this.body = b.meshes.body; this.bodyMat = this.headMat = this.body.material; this.parts.head = { mesh: this._stand("head"), id: "head" };
      const hat = headgear(pack, V, q.hat); if (hat) { const l = b.meshes.hat, g = weld(pack, [{ name: "hat", ...hat, lod: [[hat.index]] }], 0, null); if (l) l.visible = false; const o = this._mesh("hat", g, new THREE.MeshStandardMaterial({ color: hat.color, roughness: 0.95, side: THREE.DoubleSide })); this.parts.hat = { mesh: o, id: q.hat }; const h = b.meshes.hair; if (h) h.geometry.setIndex(new THREE.BufferAttribute(under(h.geometry.index.array, null, h.geometry.attributes.position.array, hat), 1)); }
      if (q.shaved != null) this.bodyMat.userData.u.scalp.value = q.shaved;
      this.jaw = this.bones.find((o) => o.name === "jaw"); this.built = null;
    }
    this.clips ||= stubs(); if (!this.moves) this.moves = new Moves(this, this.people.clips); this.moves.fit(q); yield;
    // arms go round this body, in these clothes
    (this.clear ||= new Clearance(this)).measure(this.crowd ? [{ geometry: this.levels[1] }] : [this.body, this.parts.outfit?.mesh].filter(Boolean)); yield;
  }
  _mesh(name, geo, mat) { const o = new THREE.SkinnedMesh(geo, mat); o.name = name; o.bindMode = "attached"; o.skeleton = this.skeleton; o.frustumCulled = false; o.castShadow = true; this.group.add(o); return o; }
  // a part of the one mesh, for code that dyes a uniform or hides a hat: its colour is read back in sync()
  _stand(name) { const o = new THREE.Mesh(NONE, new THREE.MeshLambertMaterial()); o.name = name; o.visible = false; o.layers.mask = 0; this.group.add(o); return o; }
  // forearms, upper arms and thighs share a twist along their length, worked out last, from wherever the pose ended up
  _rolls() {
    const at = (n) => this.bones.find((b) => b.name === n), list = []; for (const s of "LR") for (const [r, from, k, y] of [["lowerarmroll_", "wrist_", 0.5, 0], ["upperarmroll_", "upperarm01_", -0.5, 0], ["upperlegroll_", "upperleg01_", -0.5, 1]]) { const b = at(r + s); if (b) list.push([b, at(from + s), k, y]); }
    const up = this.skeleton.update, me = this; this.skeleton.update = function () {
      if (me.crowd) me.sync();
      me.clear?.apply();
      for (const [b, f, k, y] of list) { const q = f.quaternion; let a = 2 * Math.atan2(y ? q.y : q.x, q.w); a -= Math.round(a / (2 * Math.PI)) * 2 * Math.PI; a *= k * 0.5; b.quaternion.set(y ? 0 : Math.sin(a), y ? Math.sin(a) : 0, 0, Math.cos(a)); b.updateMatrix(); b.matrixWorld.multiplyMatrices(b.parent.matrixWorld, b.matrix); }
      up.call(this);
    };
  }
  // a uniform dyed navy, worn-out clothes: the stand-in's colour onto that part of the mesh
  sync() {
    for (const n of ["outfit", "shoes", "hat", "hair"]) {
      const s = this.parts[n]; if (!s) continue; const c = s.mesh.material.color, was = this.tint[n] ||= { r: 1, g: 1, b: 1, on: null }; if (was.r === c.r && was.g === c.g && was.b === c.b) continue; was.r = c.r; was.g = c.g; was.b = c.b;
      for (const g of this.levels) { const at = g.userData.parts[n]; if (!at) continue; const a = g.attributes.color, plain = (g.userData.plain ||= {})[n] ||= a.array.slice(at[0] * 4, at[1] * 4), k = [Math.sqrt(c.r), Math.sqrt(c.g), Math.sqrt(c.b)]; for (let i = 0; i < plain.length; i++) if ((i & 3) < 3) a.array[at[0] * 4 + i] = Math.min(255, plain[i] * k[i & 3]); a.needsUpdate = true; }
    }
  }
  // how tall they are on screen, as a share of it: which mesh to draw. A little slack so nobody flickers between two
  pick(tall, bias = 1) {
    if (!this.crowd) return; let l = this.level; const t = tall * bias; if (l < 2 && t < NEAR[l + 1] * 0.92) l++; else if (l > 0 && t > NEAR[l] * 1.08) l--; if (l !== this.level) { this.level = l; this.body.geometry = this.levels[l]; }
  }
  // the furthest level as plain colours, for a driver seen through the glass
  far() {
    this.sync(); const g = this.crowd ? this.levels[2] : this.body.geometry, a = g.attributes.color, o = g.clone(), n = g.attributes.position.count, c = new Float32Array(n * 3).fill(0.4), M = this.people.pack.meta, q = translate(this.p, this.crowd); if (!a || !this.crowd) { o.setAttribute("color", new THREE.BufferAttribute(c, 3)); return o; }
    const it = (k, id) => this.people.pack.items[k]?.[id]?.mean, mean = { skin: M.tone[skinId(q, M.tone)], outfit: one(it("outfit", q.outfit)), shoes: one(it("shoes", q.shoes)), hair: it("hair", q.hair), hat: one(it("hat", q.hat)), eyes: [0.5, 0.45, 0.42] };
    for (const [k, [s, e]] of Object.entries(g.userData.parts)) { const w = mean[k] || [0.25, 0.25, 0.25]; for (let i = s; i < e; i++) for (let j = 0; j < 3; j++) c[i * 3 + j] = (a.array[i * 4 + j] / 255) ** 2 * 8 * (Array.isArray(w) ? w[j] : 0.25); }
    o.deleteAttribute("uv"); o.setAttribute("color", new THREE.BufferAttribute(c, 3)); return o;
  }
  say(open) { if (this.jaw) this.jaw.quaternion.setFromAxisAngle(v.set(1, 0, 0), open * 0.24); }
  headPosition() { return this.heads[5].clone(); }
  _clear() {
    for (const s of Object.values(this.parts)) { this.group.remove(s.mesh); if (s.mesh.geometry !== NONE) s.mesh.geometry.dispose(); s.mesh.material.dispose(); } this.parts = {};
    if (this.body) { this.group.remove(this.body); if (!this.crowd) { this.body.geometry.dispose(); this.body.material.dispose(); } this.body = null; } for (const g of this.levels || []) g.dispose(); this.levels = null;
  }
  dispose() { this._clear(); this.moves?.release(); this.skeleton?.dispose(); }
}
export { addExpression };
