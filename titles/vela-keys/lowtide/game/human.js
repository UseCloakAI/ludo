/* Custom-Built Low-Poly PS1 Character Engine (Pure Code — Zero MakeHuman / Zero AI Textures).
   Produces fully customizable, authentic indie PS1 horror / retro crime characters
   with sculpted low-poly faces, hand-coded pixel-art realistic eyes, eyebrows, nose,
   lips, facial hair, 14 faceted hairstyles, 12 outfits, 6 shoes, 3 hats, and full
   Mixamo motion.json animation retargeting + 19-point ragdoll / IK bone hierarchy. */
import { finishClip } from "./motion.js?v=dev";
import * as THREE from "three";
import {
  BONE_DEFS, B, computeMetrics, heightMeters, formatFeetInches,
  buildHeadGeometry, buildHairGeometry, buildBodyGeometry,
  buildOutfitGeometry, buildShoesGeometry, buildHatGeometry,
  HAIR_STYLES, HAT_STYLES
} from "./ps1char_geo.js?v=dev";
import {
  SKIN_SWATCHES, EYE_COLORS, HAIR_SWATCHES, BROW_SWATCHES,
  CLOTH_SWATCHES, PANTS_SWATCHES, OUTFIT_DEFS, SHOE_DEFS,
  paintFaceTexture, paintSkinTexture, paintHairTexture,
  paintOutfitTexture, paintShoesTexture, paintHatTexture
} from "./ps1char_tex.js?v=dev";

export {
  SKIN_SWATCHES, EYE_COLORS, HAIR_SWATCHES, BROW_SWATCHES,
  CLOTH_SWATCHES, PANTS_SWATCHES, OUTFIT_DEFS, SHOE_DEFS,
  HAIR_STYLES, HAT_STYLES, heightMeters, formatFeetInches
};

const BASE = new URL("../assets/human/", import.meta.url);
const url = (p) => new URL(p, BASE).href;
let DATA = null, DATA_P = null;

export const BROW_STYLES = [
  { id: "straight", label: "Straight" },
  { id: "natural",  label: "Natural" },
  { id: "arched",   label: "Arched" },
  { id: "angled",   label: "Angled" },
  { id: "thick",    label: "Full / Thick" },
  { id: "thin",     label: "Fine / Thin" }
];

export const EYE_SHAPES = [
  { id: "sharp",  label: "Sharp / Hunter" },
  { id: "almond", label: "Almond" },
  { id: "wide",   label: "Wide" },
  { id: "hooded", label: "Hooded" },
  { id: "narrow", label: "Narrow" }
];

export const EXPRESSIONS = [
  { id: "neutral",      label: "Neutral" },
  { id: "slight_smile", label: "Warm Smile" },
  { id: "smirk",        label: "Confident Smirk" },
  { id: "serious",      label: "Serious" }
];

export const FACIAL_HAIR_STYLES = [
  { id: "none",          label: "Clean Shaven" },
  { id: "stubble_light", label: "Light Stubble" },
  { id: "stubble",       label: "Heavy Stubble" },
  { id: "goatee",        label: "Goatee" },
  { id: "mustache",      label: "Mustache" },
  { id: "beard",         label: "Short Beard" }
];

export const LOCAL_SLIDERS = [
  { key: "face_width",    group: "face", label: "Face width" },
  { key: "face_length",   group: "face", label: "Face length" },
  { key: "face_fullness", group: "face", label: "Cheek fullness" },
  { key: "cheekbones",    group: "face", label: "Cheekbones" },
  { key: "jaw",           group: "face", label: "Jawline" },
  { key: "chin",          group: "face", label: "Chin length" },
  { key: "chin_width",    group: "face", label: "Chin width" },
  { key: "eye_size",      group: "face", label: "Eye size" },
  { key: "eye_spacing",   group: "face", label: "Eye spacing" },
  { key: "eye_tilt",      group: "face", label: "Eye tilt" },
  { key: "brow_height",   group: "face", label: "Brow height" },
  { key: "brow_thickness",group: "face", label: "Brow thickness" },
  { key: "nose_width",    group: "face", label: "Nose width" },
  { key: "nose_length",   group: "face", label: "Nose length" },
  { key: "nose_bridge",   group: "face", label: "Nose bridge" },
  { key: "mouth_width",   group: "face", label: "Mouth width" },
  { key: "upper_lip",     group: "face", label: "Upper lip" },
  { key: "lower_lip",     group: "face", label: "Lower lip" },
  { key: "ears",          group: "face", label: "Ear size" },
  { key: "shoulders",     group: "body", label: "Shoulder breadth" },
  { key: "neck",          group: "body", label: "Neck thickness" }
];

function buildMeta() {
  const proxies = [
    ...HAIR_STYLES.map((x) => ({ kind: "hair", id: x.id, label: x.label })),
    ...BROW_STYLES.map((x) => ({ kind: "brows", id: x.id, label: x.label })),
    ...Object.entries(OUTFIT_DEFS).map(([id, d]) => ({ kind: "outfit", id, label: d.label })),
    ...Object.entries(SHOE_DEFS).map(([id, d]) => ({ kind: "shoes", id, label: d.label })),
    ...HAT_STYLES.map((x) => ({ kind: "hat", id: x.id, label: x.label }))
  ];
  return {
    proxies,
    eyeColors: Object.fromEntries(Object.entries(EYE_COLORS).map(([k, v]) => [k, v.label])),
    local: LOCAL_SLIDERS
  };
}

export function loadHumanData() {
  if (DATA) return Promise.resolve(DATA);
  if (DATA_P) return DATA_P;
  DATA_P = (async () => {
    let motion = null;
    try {
      const r = await fetch(url("motion.json?v=dev"));
      if (r.ok) motion = await r.json();
    } catch (e) { /* offline / test mode uses clean procedural clips */ }
    DATA = { meta: buildMeta(), motion };
    return DATA;
  })();
  return DATA_P;
}

/* ---------------- defaults & example characters ---------------- */
// Example requested character: White male, exact 6'0" (1.829m), blonde hair, blue eyes, attractive sculpted features
export const EXAMPLE_BLONDE_MALE = {
  name: "Cole Mercer",
  sex: 1.0, age: 27, muscle: 0.68, weight: 0.42, height: 0.664, proportions: 0.72,
  african: 0, asian: 0, caucasian: 1, skinColor: "#dab79a", tone: 0.02,
  detail: {
    face_width: -0.06, face_length: 0.08, face_fullness: -0.32,
    cheekbones: 0.56, jaw: 0.46, chin: 0.16, chin_width: 0.08,
    eye_size: 0.02, eye_spacing: 0.02, eye_tilt: 0.14,
    brow_height: -0.22, brow_thickness: 0.12,
    nose_width: -0.14, nose_length: 0.06, nose_bridge: 0.34,
    mouth_width: 0.04, upper_lip: 0.02, lower_lip: 0.12,
    shoulders: 0.34, neck: 0.18
  },
  eyes: "blue", eyeShape: "sharp",
  brows: "straight", browColor: "#755d42",
  expression: "neutral", facialHair: "stubble_light", freckles: false, blush: 0.06, underEye: 0.16,
  hair: "short05", hairColor: "#b89a64",
  outfit: "male_casualsuit01", topColor: "#1f2329", pantsColor: "#253342",
  shoes: "shoes01", hat: null
};

// Story Mode protagonist default
export const HOLLIS = {
  sex: 0.0, age: 34, muscle: 0.54, weight: 0.44, height: 0.42, proportions: 0.65,
  african: 0.15, asian: 0.1, caucasian: 0.75, skinColor: "#d8a682", tone: 0,
  detail: { face_fullness: -0.18, cheekbones: 0.38, jaw: 0.14, nose_bridge: 0.15, eye_tilt: 0.14, lower_lip: 0.18 },
  eyes: "brownlight", eyeShape: "almond", brows: "arched", browColor: "#3d2b1f",
  expression: "neutral", facialHair: "none", freckles: false, blush: 0.18, underEye: 0.14,
  hair: "ponytail01", hairColor: "#3d291d", outfit: "male_casualsuit05", shoes: "shoes02", hat: null
};

export const STORY_EDITABLE = ["hair", "hairColor", "outfit", "topColor", "pantsColor", "shoes", "hat"];
export function lockStory(p) {
  const out = JSON.parse(JSON.stringify(HOLLIS));
  if (p) for (const k of STORY_EDITABLE) if (k in p) out[k] = p[k];
  return out;
}

export const SWATCHES = {
  skin: SKIN_SWATCHES.map((s) => s.hex),
  hair: HAIR_SWATCHES,
  brow: BROW_SWATCHES,
  cloth: CLOTH_SWATCHES,
  pants: PANTS_SWATCHES
};

/* ---------------- animation clips: Mixamo motion.json -> this skeleton ---------------- */
const MAP = { Hips: "root", Spine: "spine04", Spine1: "spine03", Spine2: "spine02", Neck: "neck01", Head: "head" };
for (const [s, t] of [["Left", "L"], ["Right", "R"]]) {
  Object.assign(MAP, {
    [s + "Shoulder"]: "clavicle_" + t, [s + "Arm"]: "upperarm01_" + t, [s + "ForeArm"]: "lowerarm01_" + t,
    [s + "Hand"]: "wrist_" + t, [s + "HandMiddle1"]: "finger3-1_" + t,
    [s + "UpLeg"]: "upperleg01_" + t, [s + "Leg"]: "lowerleg01_" + t, [s + "Foot"]: "foot_" + t, [s + "ToeBase"]: "toe1-1_" + t
  });
}
const NEXT = {
  Spine: "Spine1", Spine1: "Spine2", Spine2: "Neck", Neck: "Head", Head: "HeadTop_End",
  Shoulder: "Arm", Arm: "ForeArm", ForeArm: "Hand", Hand: "HandMiddle1",
  UpLeg: "Leg", Leg: "Foot", Foot: "ToeBase", ToeBase: "Toe_End"
};
function srcChild(name) {
  const side = name.startsWith("Left") ? "Left" : name.startsWith("Right") ? "Right" : "", n = name.slice(side.length);
  return NEXT[n] ? side + NEXT[n] : null;
}

// Clean procedural fallback clips (arms down naturally in idle, smooth stride in walk/run)
function buildFallbackClips(H) {
  const bones = H.bones, q = new THREE.Quaternion(), e = new THREE.Euler();
  const qArr = (fn, n) => {
    const out = new Float32Array(n * 4);
    for (let i = 0; i < n; i++) { fn(i / (n - 1), q, e); q.toArray(out, i * 4); }
    return out;
  };
  const makeClip = (name, dur, spec) => {
    const n = 16, times = Array.from({ length: n }, (_, i) => (i / (n - 1)) * dur);
    const tracks = [];
    for (const [bname, fn] of Object.entries(spec)) {
      if (bones.some((b) => b.name === bname)) tracks.push(new THREE.QuaternionKeyframeTrack(bname + ".quaternion", times, qArr(fn, n)));
    }
    return new THREE.AnimationClip(name, dur, tracks);
  };
  // Relaxed natural standing idle (arms gently down at sides with breathing sway)
  const idleSpec = {
    upperarm01_L: (u, q, e) => q.setFromEuler(e.set(0.06, 0.08, -1.32 + Math.sin(u * Math.PI * 2) * 0.025)),
    lowerarm01_L: (u, q, e) => q.setFromEuler(e.set(0, 0.22, -0.06)),
    upperarm01_R: (u, q, e) => q.setFromEuler(e.set(0.06, -0.08, 1.32 - Math.sin(u * Math.PI * 2) * 0.025)),
    lowerarm01_R: (u, q, e) => q.setFromEuler(e.set(0, -0.22, 0.06)),
    spine03:      (u, q, e) => q.setFromEuler(e.set(Math.sin(u * Math.PI * 2) * 0.015, 0, 0)),
    head:         (u, q, e) => q.setFromEuler(e.set(-0.02, Math.sin(u * Math.PI * 2) * 0.04, 0))
  };
  const walkSpec = {
    upperarm01_L: (u, q, e) => q.setFromEuler(e.set(0.05, Math.sin(u * Math.PI * 2) * 0.35, -1.36)),
    lowerarm01_L: (u, q, e) => q.setFromEuler(e.set(0, 0.25, 0)),
    upperarm01_R: (u, q, e) => q.setFromEuler(e.set(0.05, Math.sin(u * Math.PI * 2) * 0.35, 1.36)),
    lowerarm01_R: (u, q, e) => q.setFromEuler(e.set(0, -0.25, 0)),
    upperleg01_L: (u, q, e) => q.setFromEuler(e.set(Math.sin(u * Math.PI * 2) * 0.42, 0, 0)),
    lowerleg01_L: (u, q, e) => q.setFromEuler(e.set(Math.max(0, -Math.cos(u * Math.PI * 2)) * 0.55, 0, 0)),
    upperleg01_R: (u, q, e) => q.setFromEuler(e.set(-Math.sin(u * Math.PI * 2) * 0.42, 0, 0)),
    lowerleg01_R: (u, q, e) => q.setFromEuler(e.set(Math.max(0, Math.cos(u * Math.PI * 2)) * 0.55, 0, 0))
  };
  return [
    makeClip("idle", 2.6, idleSpec),
    makeClip("walk", 0.96, walkSpec),
    makeClip("run", 0.68, walkSpec)
  ];
}

export function buildClips(D, H) { const it = clipsOf(D, H); for (;;) { const s = it.next(); if (s.done) return s.value; } }
// (one clip at a time, for somebody being made while the game's running)
function* clipsOf(D, H) {
  const mo = D && D.motion;
  if (!mo || !mo.clips) return buildFallbackClips(H);
  const si = Object.fromEntries(mo.bones.map((b, i) => [b, i])), v3 = (a) => new THREE.Vector3(a[0], a[1], a[2]);
  const bones = H.bones, idx = Object.fromEntries(bones.map((b, i) => [b.name, i]));
  const src = new Array(bones.length).fill(-1), A = bones.map(() => new THREE.Quaternion());
  for (const [s, t] of Object.entries(MAP)) {
    if (!(t in idx) || !(s in si)) continue;
    const b = idx[t]; src[b] = si[s];
    const c = srcChild(s);
    if (!c || !(c in si)) continue;
    const dS = v3(mo.rest[si[c]]).sub(v3(mo.rest[si[s]])).normalize();
    const dT = H.tails[b].clone().sub(H.heads[b]).normalize();
    A[b].setFromUnitVectors(dT, dS);
  }
  const ratio = H.heads[0].y / (mo.hipRest || 1.04);
  const W = bones.map(() => new THREE.Quaternion()), tmp = new THREE.Quaternion(), idQ = new THREE.Quaternion();
  const made = [];
  for (const clip of mo.clips) {
    const n = clip.frames, times = Array.from({ length: n }, (_, i) => Math.min(clip.duration, i / clip.fps));
    const vals = bones.map(() => new Float32Array(n * 4)), hip = new Float32Array(n * 3);
    for (let f = 0; f < n; f++) {
      bones.forEach((b, i) => {
        const p = H.parents[i], Wp = p < 0 ? null : W[p];
        if (src[i] >= 0) { const q = clip.q[src[i]]; W[i].set(q[f * 4], q[f * 4 + 1], q[f * 4 + 2], q[f * 4 + 3]).multiply(A[i]); }
        else if (Wp) W[i].copy(Wp); else W[i].identity();
        tmp.copy(Wp || idQ).invert().multiply(W[i]);
        tmp.toArray(vals[i], f * 4);
      });
      hip[f * 3] = bones[0].position.x;
      hip[f * 3 + 1] = bones[0].position.y + clip.hipsY[f] * ratio;
      hip[f * 3 + 2] = bones[0].position.z;
    }
    const tracks = [];
    bones.forEach((b, i) => {
      if (src[i] >= 0 || (H.parents[i] >= 0 && src[H.parents[i]] >= 0)) {
        tracks.push(new THREE.QuaternionKeyframeTrack(b.name + ".quaternion", times, vals[i]));
      }
    });
    tracks.push(new THREE.VectorKeyframeTrack(bones[0].name + ".position", times, hip));
    made.push(finishClip(new THREE.AnimationClip(clip.name, clip.duration, tracks), H.height)); yield;
  }
  return made;
}

/* ---------------- random citizen generator ---------------- */
export function randomPerson(R = Math.random) {
  const g = () => (R() + R() + R()) / 3, pick = (a) => a[(R() * a.length) | 0];
  const male = R() < 0.5 ? 0 : 1;
  const age = Math.round(21 + R() * R() * 52);
  const skin = pick(SKIN_SWATCHES).hex;
  const hairIds = male ? ["short01", "short02", "short03", "short04", "short05", "medium01", "buzz01", "bald"]
                       : ["bob01", "bob02", "ponytail01", "braid01", "long01", "long02", "medium01", "short04"];
  const outfitIds = male ? ["male_casualsuit01", "male_casualsuit02", "male_casualsuit03", "male_casualsuit05", "male_casualsuit06", "male_elegantsuit01", "male_worksuit01"]
                         : ["female_casualsuit01", "female_casualsuit02", "female_sportsuit01", "female_elegantsuit01", "female_dress01", "male_casualsuit05"];
  const hairColor = age > 58 && R() < 0.6 ? pick(["#8d8c88", "#d8d5ce"]) : pick(HAIR_SWATCHES.slice(0, 10));
  const detail = {};
  for (const l of LOCAL_SLIDERS) detail[l.key] = (g() - 0.5) * 0.7;
  return {
    sex: male, age, muscle: 0.30 + g() * 0.45, weight: 0.25 + g() * 0.50,
    height: (male ? 0.45 : 0.22) + g() * 0.36, proportions: 0.6,
    african: 0, asian: 0, caucasian: 1, skinColor: skin, tone: (R() - 0.5) * 0.22,
    detail,
    eyes: pick(Object.keys(EYE_COLORS)),
    eyeShape: pick(EYE_SHAPES).id,
    brows: pick(BROW_STYLES).id,
    browColor: pick(BROW_SWATCHES.slice(0, 6)),
    expression: pick(EXPRESSIONS).id,
    facialHair: male && R() < 0.48 ? pick(FACIAL_HAIR_STYLES.slice(1)).id : "none",
    freckles: R() < 0.14, blush: male ? 0.1 : 0.22, underEye: 0.12 + R() * 0.22,
    hair: pick(hairIds), hairColor,
    outfit: pick(outfitIds),
    topColor: R() < 0.45 ? pick(CLOTH_SWATCHES) : null,
    pantsColor: R() < 0.45 ? pick(PANTS_SWATCHES) : null,
    shoes: pick(Object.keys(SHOE_DEFS)),
    hat: R() < 0.10 ? pick(HAT_STYLES).id : null
  };
}

/* ---------------- the PS1 Human class ---------------- */
export class Human {
  constructor(D, params, opts = {}) {
    this.D = D || { meta: buildMeta(), motion: null };
    this.lite = !!opts.lod;
    this.p = JSON.parse(JSON.stringify(params || HOLLIS));
    this.group = new THREE.Group();
    this.group.name = "human";

    this.bones = BONE_DEFS.map((b) => { const o = new THREE.Bone(); o.name = b.name; return o; });
    this.parents = BONE_DEFS.map((b) => b.parent);
    this.bones.forEach((b, i) => { const p = this.parents[i]; (p < 0 ? this.group : this.bones[p]).add(b); });
    this.skeleton = new THREE.Skeleton(this.bones, this.bones.map(() => new THREE.Matrix4()));
    this.heads = this.bones.map(() => new THREE.Vector3());
    this.tails = this.bones.map(() => new THREE.Vector3());

    this.parts = {};
    this._texes = [];
    this.bodyMat = new THREE.MeshLambertMaterial({ color: 0xffffff });
    this.headMat = new THREE.MeshLambertMaterial({ color: 0xffffff });
    this.body = null;

    if (!opts.later) this.update(this.p, true);
  }
  // the same person, made a piece at a time: a few milliseconds of it a frame, so nobody turning up costs you a hitch
  static async slowly(D, params, opts = {}, ms = 5) {
    const h = new Human(D, params, { ...opts, later: true }); let t = performance.now();
    for (const _ of h.build(h.p)) if (performance.now() - t > ms) { await new Promise((r) => requestAnimationFrame(r)); t = performance.now(); }
    return h;
  }

  _clearMeshes() {
    for (const key of Object.keys(this.parts)) {
      const pt = this.parts[key];
      if (pt && pt.mesh) {
        this.group.remove(pt.mesh);
        pt.mesh.geometry.dispose();
        if (pt.mesh.material && pt.mesh.material !== this.bodyMat && pt.mesh.material !== this.headMat) {
          pt.mesh.material.dispose();
        }
      }
      delete this.parts[key];
    }
    if (this.body) { this.group.remove(this.body); this.body.geometry.dispose(); this.body = null; }
    for (const t of this._texes) if (t && t.dispose) t.dispose();
    this._texes = [];
  }

  _addSkinned(name, geo, mat, doubleSide = false) {
    if (!geo) return null;
    if (doubleSide) mat.side = THREE.DoubleSide;
    const m = new THREE.SkinnedMesh(geo, mat);
    m.name = name;
    m.bind(this.skeleton, new THREE.Matrix4());
    m.frustumCulled = false;
    m.castShadow = true;
    m.receiveShadow = false;
    this.group.add(m);
    return m;
  }

  update(params, rebuildParts = true) { for (const _ of this.build(params)); return this; }
  *build(params) {
    const p = this.p = JSON.parse(JSON.stringify(params || this.p));
    this._clearMeshes();

    // 1) Compute parametric skeleton & body metrics
    const M = computeMetrics(p);
    M.lite = this.lite;
    this.height = M.H;
    this.ground = 0;

    for (let i = 0; i < this.bones.length; i++) {
      this.heads[i].copy(M.heads[i]);
      this.tails[i].copy(M.tails[i]);
      const par = this.parents[i];
      this.bones[i].position.copy(this.heads[i]).sub(par < 0 ? new THREE.Vector3() : this.heads[par]);
      this.bones[i].quaternion.identity();
      this.skeleton.boneInverses[i].makeTranslation(-this.heads[i].x, -this.heads[i].y, -this.heads[i].z);
    }

    // 2) Paint pure-code low-res PS1 textures (96x96 face, 32x32 skin, 64x64 hair/outfit, 32x32 shoes/hat)
    const faceTex = paintFaceTexture(p, this.lite); yield;
    const skinTex = paintSkinTexture(p);
    const outfitTex = paintOutfitTexture(p);
    const shoesTex = paintShoesTexture(p.shoes);
    this._texes.push(faceTex, skinTex, outfitTex, shoesTex); yield;

    this.bodyMat.map = skinTex; this.bodyMat.color.setHex(0xffffff); this.bodyMat.needsUpdate = true;
    this.headMat.map = faceTex; this.headMat.color.setHex(0xffffff); this.headMat.needsUpdate = true;

    // 3) Build & bind sculpted low-poly PS1 meshes
    this.body = this._addSkinned("body", buildBodyGeometry(M, p.outfit), this.bodyMat); yield;

    const headMesh = this._addSkinned("head", buildHeadGeometry(M), this.headMat);
    if (headMesh) this.parts.head = { mesh: headMesh, id: "head" }; yield;

    const outfitMat = new THREE.MeshLambertMaterial({ map: outfitTex, color: 0xffffff, side: THREE.DoubleSide });
    const outfitMesh = this._addSkinned("outfit", buildOutfitGeometry(M, p.outfit), outfitMat, true);
    if (outfitMesh) this.parts.outfit = { mesh: outfitMesh, id: p.outfit }; yield;

    const shoesMat = new THREE.MeshLambertMaterial({ map: shoesTex, color: 0xffffff });
    const shoesMesh = this._addSkinned("shoes", buildShoesGeometry(M), shoesMat);
    if (shoesMesh) this.parts.shoes = { mesh: shoesMesh, id: p.shoes }; yield;

    const hairGeo = buildHairGeometry(M, p.hair);
    if (hairGeo) {
      const hairTex = paintHairTexture(p.hairColor);
      this._texes.push(hairTex);
      const hairMat = new THREE.MeshLambertMaterial({ map: hairTex, color: 0xffffff, side: THREE.DoubleSide });
      const hairMesh = this._addSkinned("hair", hairGeo, hairMat, true);
      if (hairMesh) this.parts.hair = { mesh: hairMesh, id: p.hair };
    }

    const hatGeo = buildHatGeometry(M, p.hat);
    if (hatGeo) {
      const hatTex = paintHatTexture(p.hat);
      this._texes.push(hatTex);
      const hatMat = new THREE.MeshLambertMaterial({ map: hatTex, color: 0xffffff, side: THREE.DoubleSide });
      const hatMesh = this._addSkinned("hat", hatGeo, hatMat, true);
      if (hatMesh) this.parts.hat = { mesh: hatMesh, id: p.hat };
    }

    // 4) Retarget animations cleanly to this skeleton
    yield; this.clips = yield* clipsOf(this.D, this);
  }

  headPosition() {
    const i = B.head;
    return this.heads[i].clone();
  }

  dispose() {
    this._clearMeshes();
    if (this.bodyMat) this.bodyMat.dispose();
    if (this.headMat) this.headMat.dispose();
    if (this.skeleton && this.skeleton.dispose) this.skeleton.dispose();
  }
}

export async function createHuman(params, slowly = false) {
  const D = await loadHumanData();
  const p = Object.assign(JSON.parse(JSON.stringify(HOLLIS)), params || {});
  p.detail = Object.assign({}, HOLLIS.detail, (params && params.detail) || {});
  return slowly ? Human.slowly(D, p) : new Human(D, p);
}
