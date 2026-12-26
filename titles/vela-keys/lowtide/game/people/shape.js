/* A person's body from their sliders: numbers in, positions, joints and skin weights out. No scene, no textures, so it
   runs in a worker or a test.

   The body is one base mesh plus shapes. Clothes, hair, eyes and brows hang off triangles of that mesh, so anything fits
   anybody. Levels of detail are shorter triangle lists over the same vertices: a person is shaped once for all of them.

   The rig keeps the game's rules (a T-pose with every bone unturned, arms along x, legs straight down, z forward), but the
   mesh is bound where it was sculpted, arms hanging. Shoulders and hips then bend least in the poses people spend their
   time in. */
const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const TYPES = { f32: Float32Array, i16: Int16Array, u16: Uint16Array, u32: Uint32Array, u8: Uint8Array, i8: Int8Array };

export class Pack {
  constructor(meta, buffer) {
    this.meta = meta; this.buffer = buffer; this.n = meta.nVerts;
    this.base = this.get(meta.base); this.macro = this.get(meta.macro.data);
    this.macroAt = Object.fromEntries(meta.macro.names.map((k, i) => [k, i]));
    this.items = {}; for (const p of meta.proxies) (this.items[p.kind] ||= {})[p.id] = p;
    this.sliders = Object.fromEntries(meta.local.map((l) => [l.key, l]));
  }
  // a list of numbers; those stored as whole steps of size k come back as ordinary ones
  get(d) { if (d.view) return d.view; const a = new TYPES[d.t](this.buffer, d.o, d.n); if (!d.k) return (d.view = a); const f = d.view = new Float32Array(d.n), k = d.k; for (let i = 0; i < d.n; i++) f[i] = a[i] * k; return f; }
}

export function heightMeters(p) { return 1.57 + clamp(p.height ?? 0.55, 0, 1) * 0.39; }

// how much of each whole-body shape goes in: everything is a product of sex, age, build and ancestry
export function macroWeights(p) {
  const out = {}, male = clamp(p.sex ?? 0.5, 0, 1), old = clamp(((p.age ?? 30) - 25) / 65, 0, 1);
  const split = (v) => { v = clamp(v ?? 0.5, 0, 1); return v > 0.5 ? [0, 2 - 2 * v, 2 * v - 1] : [1 - 2 * v, 2 * v, 0]; };
  const mus = split(p.muscle), wt = split(p.weight), tall = clamp(((p.height ?? 0.5) - 0.5) * 1.2, -1, 1), pr = clamp((p.proportions ?? 0.6) * 2 - 1, -1, 1);
  let race = [p.african || 0, p.asian || 0, p.caucasian || 0], sum = race[0] + race[1] + race[2];
  race = sum > 0 ? race.map((r) => r / sum) : [0, 0, 1];
  const M = ["minmuscle", "averagemuscle", "maxmuscle"], W = ["minweight", "averageweight", "maxweight"], R = ["african", "asian", "caucasian"];
  for (const [sx, s] of [["female", 1 - male], ["male", male]]) for (const [ag, a] of [["young", 1 - old], ["old", old]]) {
    const k = s * a; if (k <= 0) continue;
    M.forEach((m, i) => W.forEach((w, j) => { const v = k * mus[i] * wt[j]; if (v > 1e-4) out[`universal-${sx}-${ag}-${m}-${w}`] = v; }));
    R.forEach((r, i) => { if (race[i] > 1e-4) out[`${r}-${sx}-${ag}`] = k * race[i]; });
    if (tall) out[`height-${sx}-${ag}-${tall > 0 ? "max" : "min"}height`] = k * Math.abs(tall);
    if (pr) out[`proportions-${sx}-${ag}-${pr > 0 ? "ideal" : "uncommon"}proportions`] = k * Math.abs(pr);
  }
  return out;
}

function addSparse(V, pack, end, w) {
  const idx = pack.get(end.idx), d = pack.get(end.d), n = idx.length, k = w * end.scale;
  for (let i = 0; i < n; i++) { const v = idx[i] * 3; V[v] += d[i] * k; V[v + 1] += d[n + i] * k; V[v + 2] += d[2 * n + i] * k; }
}

// the face someone wears when nothing is happening. Lids always rest a little low: wide open reads as a stare
const MOODS = { neutral: { smile: 0.1, press: 0.12 }, slight_smile: { smile: 0.5, squint: 0.25 }, smirk: { smile: 0.28, squint: 0.3, press: 0.2, browDown: 0.12 }, serious: { browDown: 0.45, press: 0.25, squint: 0.2 } };
const LIDS = { sharp: 0.12, almond: 0.07, wide: 0.0, hooded: 0.2, narrow: 0.24 };
export function restFace(p) { const lid = LIDS[p.eyeShape] ?? 0.08; return { blinkL: lid, blinkR: lid, ...MOODS[p.expression], ...p.face }; }
export function addExpression(V, pack, name, w) { const e = (pack.exprs ||= Object.fromEntries(pack.meta.expr.map((x) => [x.name, x])))[name]; if (e && w) addSparse(V, pack, e, w); }

/* The sculpt this starts from scowls, has a tall forehead and sleepy eyes, and hardly tells men from women. This is our own
   base face, laid over it before anyone's sliders: [everyone, added for women, added for men]. */
const FACE_BASE = {
  brow_angle: [0.36, 0.08, 0], brow_height: [0, 0.16, -0.14], forehead: [-0.30, -0.06, 0], eye_opening: [0.14, 0.12, 0], eye_size: [0, 0.18, -0.04], eye_depth: [0, 0, 0.12], upper_lid: [0.1, 0.15, 0], brow_ridge: [0, -0.3, 0.42],
  face_width: [-0.06, -0.24, 0], face_length: [0, 0, 0.12], jaw: [0, -0.42, 0.34], chin_width: [0, -0.32, 0.22], chin: [0, -0.1, 0.12], cheekbones: [0.12, 0.16, 0.05], cheeks: [0, 0.05, -0.18], temples: [0, 0, 0.1],
  nose_width: [0, -0.22, 0.12], nose_length: [0, -0.12, 0.1], nose_bridge: [0, 0, 0.22], mouth_width: [0, -0.06, 0.1], upper_lip: [0, 0.18, -0.1], lower_lip: [0, 0.16, 0], mouth_corners: [0.08, 0.04, 0], neck: [0, -0.25, 0.15]
};
// how far each part of a face strays from that, from person to person. The rest of the list strays 0.42
const STRAY = { brow_angle: 0.2, forehead: 0.1, mouth_height: 0.18, double_chin: 0.12, jaw_drop: 0.1, underbite: 0.12, head_shape: 0.1, head_depth: 0.12, brow_height: 0.28, eye_opening: 0.22, eyelid_fold: 0.5, eye_bags: 0.3, mouth_corners: 0.2, cheeks: 0.3, chin_cleft: 0.5, smile_lines: 0.3, nose_width: 0.5, nose_profile: 0.55, nose_length: 0.45, jaw: 0.38, face_length: 0.16, ear_angle: 0.35 };
/* A whole face for a passer-by, whose own numbers only hint at one. The same person always gets the same face, on every
   computer, so it is worked out from what they already are. */
export function strangerFace(pack, p) {
  let h = 2166136261; for (const c of JSON.stringify([p.detail, p.skinColor, p.age, p.height])) h = Math.imul(h ^ c.charCodeAt(0), 16777619);
  const R = () => { h = Math.imul(h ^ (h >>> 15), 2246822519); h = Math.imul(h ^ (h >>> 13), 3266489917); h ^= h >>> 16; return (h >>> 0) / 4294967296; }, d = { ...p.detail };
  for (const l of pack.meta.local) if (l.group === "face") d[l.key] = clamp((+d[l.key] || 0) * 0.6 + (R() + R() + R() - 1.5) * 1.35 * (STRAY[l.key] ?? 0.42), -0.9, 0.9);
  const tall = Math.max(0, d.forehead || 0) + Math.max(0, d.face_length || 0); if (tall > 0.16) { if (d.forehead > 0) d.forehead *= 0.16 / tall; if (d.face_length > 0) d.face_length *= 0.16 / tall; }   // both raise the crown
  return d;
}

// the base mesh for these sliders, in metres, soles at y = 0, exactly as tall as they should be
export function shapeBody(pack, p) {
  const n = pack.n, V = new Float32Array(pack.base), D = pack.macro;
  for (const [name, w] of Object.entries(macroWeights(p))) {
    const t = pack.macroAt[name]; if (t === undefined) continue;
    const k = w * pack.meta.macro.scale[t], o = t * n * 3;
    for (let i = 0, v = 0; i < n; i++, v += 3) { V[v] += D[o + i] * k; V[v + 1] += D[o + n + i] * k; V[v + 2] += D[o + 2 * n + i] * k; }
  }
  const male = clamp(p.sex ?? 0.5, 0, 1), mine = p.detail || {};
  for (const key of new Set([...Object.keys(FACE_BASE), ...Object.keys(mine)])) {
    const f = FACE_BASE[key], s = pack.sliders[key], x = clamp((+mine[key] || 0) + (f ? f[0] + f[1] * (1 - male) + f[2] * male : 0), -1, 1); if (s && x) addSparse(V, pack, x < 0 ? s.lo : s.hi, Math.abs(x));
  }
  for (const [k, w] of Object.entries(restFace(p))) addExpression(V, pack, k, w);
  const rv = pack.get(pack.meta.body.rv); let lo = Infinity, hi = -Infinity;
  for (let i = 0; i < rv.length; i++) { const y = V[rv[i] * 3 + 1]; if (y < lo) lo = y; if (y > hi) hi = y; }
  const k = heightMeters(p) / (hi - lo);
  for (let i = 0; i < V.length; i += 3) { V[i] *= k; V[i + 1] = (V[i + 1] - lo) * k; V[i + 2] *= k; }
  return V;
}

// positions of something worn, from the body under it
export function wear(pack, item, V) {
  const refs = pack.get(item.refs), w = pack.get(item.w), off = pack.get(item.off), n = refs.length / 3, P = new Float32Array(n * 3);
  const s = item.scale.map((q, a) => (q ? Math.abs(V[q[0] * 3 + a] - V[q[1] * 3 + a]) / q[2] : 1));
  for (let i = 0; i < n; i++) for (let a = 0; a < 3; a++) {
    const j = i * 3;
    P[j + a] = w[j] * V[refs[j] * 3 + a] + w[j + 1] * V[refs[j + 1] * 3 + a] + w[j + 2] * V[refs[j + 2] * 3 + a] + off[j + a] * s[a];
  }
  return P;
}

// where a joint of the sculpt is
const jointAt = (pack, V, name) => { const S = pack.meta.skeleton, j = S.bones.find((b) => b.name === name).head, jv = pack.get(S.jointVerts), jo = pack.get(S.jointOffsets), o = [0, 0, 0]; for (let k = jo[j]; k < jo[j + 1]; k++) for (let a = 0; a < 3; a++) o[a] += V[jv[k] * 3 + a]; return o.map((x) => x / (jo[j + 1] - jo[j])); };
// how much of a beard this style grows at a point of the face: all of it, round the mouth, or above the lip
export function beardShape(pack, V, style) {
  const B = pack.meta.body, paint = pack.get(B.paint), rv = pack.get(B.rv), eye = jointAt(pack, V, "eye.L"); let lip = 0, n = 0; for (let i = 0; i < rv.length; i++) if (paint[i * 4 + 2] > 128) { lip += V[rv[i] * 3 + 1]; n++; }
  lip /= n || 1; const s = (p, q, x) => { x = clamp((x - p) / (q - p), 0, 1); return x * x * (3 - 2 * x); };
  // never on an earlobe, and it stops under the jaw
  const all = (x, y, z) => (1 - s(lip - 0.018, lip - 0.002, y) * (1 - s(eye[2] - 0.076, eye[2] - 0.067, z))) * s(lip - 0.098, lip - 0.066, y);
  if (style === "goatee") return (x, y, z) => (1 - s(0.026, 0.037, Math.abs(x))) * all(x, y, z);
  if (style === "mustache") return (x, y) => (1 - s(0.030, 0.038, Math.abs(x))) * s(lip - 0.004, lip + 0.003, y);
  return all;
}
// the sock end of a shoe goes up inside a trouser leg: drawn in towards the ankle, or it shows through a tight one
export function tuck(pack, P, V, hem) {
  if (hem > 0.3) return P; const j = [jointAt(pack, V, "foot.L"), jointAt(pack, V, "foot.R")];
  for (let i = 0; i < P.length; i += 3) { const k = clamp((P[i + 1] - hem + 0.012) / 0.02, 0, 1) * 0.3; if (!k) continue; const a = j[P[i] > 0 ? 0 : 1]; P[i] += (a[0] - P[i]) * k; P[i + 2] += (a[2] - P[i + 2]) * k; }
  return P;
}
// three of the hairstyles hang over an eye. Combed clear: it stops just above the brow. On a bob only the middle does, and the sides stay long
export function fringe(pack, item, P, V) {
  if (!/^(short03|bob01|bob02)$/.test(item.id)) return P;
  const e = jointAt(pack, V, "eye.L"), brow = e[1] + 0.034, front = e[2] - 0.035, s = (a, b, x) => { x = clamp((x - a) / (b - a), 0, 1); return x * x * (3 - 2 * x); };
  for (let i = 0; i < P.length; i += 3) {
    const f = s(front, front + 0.03, P[i + 2]); if (!f || Math.abs(P[i]) > 0.085) continue;
    const k = item.id === "short03" ? 0.86 : 0.93 * (1 - s(0.052, 0.068, Math.abs(P[i]))), line = brow + (item.id === "short03" ? 0 : Math.abs(P[i]) * -0.12); if (P[i + 1] < line) P[i + 1] += (line - P[i + 1]) * k * f;
  }
  return P;
}

// smooth normals over welded vertices, so a texture seam never shows as a crease
export function normals(P, rv, index) {
  const N = new Float32Array(P.length);
  for (let i = 0; i < index.length; i += 3) {
    const a = rv[index[i]] * 3, b = rv[index[i + 1]] * 3, c = rv[index[i + 2]] * 3;
    const x1 = P[b] - P[a], y1 = P[b + 1] - P[a + 1], z1 = P[b + 2] - P[a + 2], x2 = P[c] - P[a], y2 = P[c + 1] - P[a + 1], z2 = P[c + 2] - P[a + 2];
    const x = y1 * z2 - z1 * y2, y = z1 * x2 - x1 * z2, z = x1 * y2 - y1 * x2;
    for (const v of [a, b, c]) { N[v] += x; N[v + 1] += y; N[v + 2] += z; }
  }
  for (let i = 0; i < N.length; i += 3) { const l = Math.hypot(N[i], N[i + 1], N[i + 2]) || 1; N[i] /= l; N[i + 1] /= l; N[i + 2] /= l; }
  return N;
}

/* ---- the rig ---- */
const SIDES = ["L", "R"], SHOULDER = 0.88;
// game bone: [parent, joint it starts at (source bone), source bones whose skin it carries]. Order is parents first, and
// the first 26 are the skeleton every system in the game is written against.
const CORE = [
  ["root", null, "root", ["root", "spine05", "pelvis_L", "pelvis_R"]], ["spine04", "root", "spine04", ["spine04", "spine03"]], ["spine03", "spine04", "spine02", ["spine02"]],
  ["spine02", "spine03", "spine01", ["spine01"]], ["neck01", "spine02", "neck01", ["neck01", "neck02"]], ["head", "neck01", "head", ["head", "neck03"]]
];
for (const s of SIDES) CORE.push(
  ["clavicle_" + s, "spine02", "clavicle_" + s, ["clavicle_" + s, "shoulder01_" + s]], ["upperarm01_" + s, "clavicle_" + s, "upperarm01_" + s, ["upperarm02_" + s]],
  ["lowerarm01_" + s, "upperarm01_" + s, "lowerarm01_" + s, ["lowerarm01_" + s]], ["wrist_" + s, "lowerarm01_" + s, "wrist_" + s, ["wrist_" + s, "metacarpal1_" + s, "metacarpal3_" + s, "metacarpal4_" + s]],
  ["metacarpal2_" + s, "wrist_" + s, "metacarpal2_" + s, ["metacarpal2_" + s]], ["finger3-1_" + s, "metacarpal2_" + s, "finger3-1_" + s, ["finger3-1_" + s]]);
for (const s of SIDES) CORE.push(
  ["upperleg01_" + s, "root", "upperleg01_" + s, ["upperleg02_" + s]], ["lowerleg01_" + s, "upperleg01_" + s, "lowerleg01_" + s, ["lowerleg01_" + s, "lowerleg02_" + s]],
  ["foot_" + s, "lowerleg01_" + s, "foot_" + s, ["foot_" + s]], ["toe1-1_" + s, "foot_" + s, "toe1-1_" + s, ["toe1-1_" + s]]);
const ROLLS = [], HANDS = [], FACE = [["jaw", "head", "jaw", ["jaw"]]];
for (const s of SIDES) {
  ROLLS.push(["upperarmroll_" + s, "upperarm01_" + s, "upperarm01_" + s, ["upperarm01_" + s]], ["lowerarmroll_" + s, "lowerarm01_" + s, "lowerarm01_" + s, ["lowerarm02_" + s]],
    ["upperlegroll_" + s, "upperleg01_" + s, "upperleg01_" + s, ["upperleg01_" + s]]);
  for (let f = 1; f <= 5; f++) for (let k = 1; k <= 3; k++) if (f !== 3 || k > 1) HANDS.push([`finger${f}-${k}_${s}`, k > 1 ? `finger${f}-${k - 1}_${s}` : "wrist_" + s, `finger${f}-${k}_${s}`, [`finger${f}-${k}_${s}`]]);
  FACE.push(["eye_" + s, "head", "eye_" + s, ["eye_" + s]], ["lidtop_" + s, "head", "orbicularis03_" + s, ["orbicularis03_" + s]], ["lidlow_" + s, "head", "orbicularis04_" + s, ["orbicularis04_" + s]]);
}
export const RIGS = { core: CORE, hands: [...CORE, ...ROLLS, ...HANDS], full: [...CORE, ...ROLLS, ...HANDS, ...FACE] };

const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]], dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]], len = (a) => Math.hypot(...a), unit = (a) => { const l = len(a) || 1; return a.map((x) => x / l); };
// rotations here are 3x3, row major
const I3 = [1, 0, 0, 0, 1, 0, 0, 0, 1], T3 = (m) => [m[0], m[3], m[6], m[1], m[4], m[7], m[2], m[5], m[8]];
const mul = (a, b) => { const o = []; for (let r = 0; r < 3; r++) for (let c = 0; c < 3; c++) o.push(a[r * 3] * b[c] + a[r * 3 + 1] * b[c + 3] + a[r * 3 + 2] * b[c + 6]); return o; };
const app = (m, v) => [m[0] * v[0] + m[1] * v[1] + m[2] * v[2], m[3] * v[0] + m[4] * v[1] + m[5] * v[2], m[6] * v[0] + m[7] * v[1] + m[8] * v[2]];
const cols = (x, y, z) => [x[0], y[0], z[0], x[1], y[1], z[1], x[2], y[2], z[2]];
function between(a, b) {   // the shortest turn from a to b
  const v = cross(a, b), c = dot(a, b), k = 1 / (1 + c);
  return [v[0] * v[0] * k + c, v[0] * v[1] * k - v[2], v[0] * v[2] * k + v[1], v[0] * v[1] * k + v[2], v[1] * v[1] * k + c, v[1] * v[2] * k - v[0], v[0] * v[2] * k - v[1], v[1] * v[2] * k + v[0], v[2] * v[2] * k + c];
}

/* where every joint is. Returns for each bone: parent, at (T-pose position), rest (its turn in the T-pose, relative to its
   parent: only fingers have one, so that local x curls them into the palm), and the bind (position and turn in the pose
   the mesh was sculpted in). */
export function buildRig(pack, V, kind = "full") {
  const S = pack.meta.skeleton, jv = pack.get(S.jointVerts), jo = pack.get(S.jointOffsets), joint = (j) => {
    const o = [0, 0, 0]; for (let k = jo[j]; k < jo[j + 1]; k++) for (let a = 0; a < 3; a++) o[a] += V[jv[k] * 3 + a]; return o.map((x) => x / (jo[j + 1] - jo[j]));
  };
  const src = Object.fromEntries(S.bones.map((b) => [b.name.replace(".", "_"), b])), at = (n) => joint(src[n].head), end = (n) => joint(src[n].tail);
  const defs = RIGS[kind], index = Object.fromEntries(defs.map((d, i) => [d[0], i])), bones = defs.map(([name, parent, from]) => ({ name, parent: parent ? index[parent] : -1, bindAt: at(from), tail: end(from), bind: I3, world: I3, rest: I3, at: null }));
  const B = (n) => bones[index[n]], turn = (names, m) => { for (const n of names) if (n in index) B(n).bind = m; };
  for (const s of SIDES) {
    const x = [s === "L" ? 1 : -1, 0, 0], down = [0, -1, 0], P = (n) => B(n + "_" + s).bindAt;
    const hand = between(x, unit(sub(P("finger3-1"), P("wrist"))));
    turn(["upperarm01_" + s, "upperarmroll_" + s], between(x, unit(sub(P("lowerarm01"), P("upperarm01"))))); turn(["lowerarm01_" + s, "lowerarmroll_" + s], between(x, unit(sub(P("wrist"), P("lowerarm01")))));
    turn(["wrist_" + s, "metacarpal2_" + s, "finger3-1_" + s], hand);
    turn(["upperleg01_" + s, "upperlegroll_" + s], between(down, unit(sub(P("lowerleg01"), P("upperleg01"))))); turn(["lowerleg01_" + s], between(down, unit(sub(P("foot"), P("lowerleg01")))));
    if (kind === "core") continue;
    // fingers: x across the palm. The knuckle line gives it for the four; the thumb folds across it
    const across = unit(sub(at("finger2-1_" + s), at("finger5-1_" + s)));
    for (let f = 1; f <= 5; f++) for (let k = 1; k <= 3; k++) {
      const n = `finger${f}-${k}_${s}`; if (!(n in index)) continue;
      const d = unit(sub(end(n), at(n))), palm = unit(cross(across, d)), want = f === 1 ? unit(cross(d, unit(sub(at("finger5-1_" + s), at("finger1-2_" + s))))) : across.map((q) => q * (s === "L" ? -1 : 1));
      const cx = unit(sub(want, d.map((q) => q * dot(want, d)))); B(n).bind = cols(cx, d, cross(cx, d)); B(n).finger = true; B(n).palm = palm;
    }
  }
  // stand the T-pose up: each bone's offset from its parent, taken out of the parent's bind turn
  const straight = (b) => (b.finger ? null : I3);
  bones.forEach((b, i) => {
    const p = b.parent < 0 ? null : bones[b.parent];
    if (!p) { b.at = [...b.bindAt]; b.offset = b.at; return; }
    b.offset = app(T3(p.bind), sub(b.bindAt, p.bindAt));
    // the sculpt holds its shoulders up and out, ready for a T-pose. Someone standing around lets them hang
    if (/^upperarm01/.test(b.name)) b.offset = [b.offset[0] * SHOULDER, b.offset[1] - 0.012, b.offset[2]];
    b.world = straight(b) || mul(p.world, mul(T3(p.bind), b.bind));
    const f = /^finger([245])-1_(.)/.exec(b.name);   // the hands were sculpted with the fingers spread: at rest they sit closer to the middle one
    if (f && index["finger3-1_" + f[2]] !== undefined) { const m = B("finger3-1_" + f[2]), dir = (q) => [q[1], q[4], q[7]], mine = dir(b.world), mid = dir(mul(p.world, mul(T3(p.bind), m.bind))); b.world = mul(between(mine, unit(mine.map((q, a) => q * 0.45 + mid[a] * 0.55))), b.world); }
    b.rest = mul(T3(p.world), b.world);
    b.at = app(p.world, b.offset).map((q, a) => q + p.at[a]);
  });
  // straight legs are a touch longer than relaxed ones: lift the hips so the soles still meet the ground
  const up = B("foot_L").bindAt[1] - B("foot_L").at[1]; for (const b of bones) b.at[1] += up; bones[0].offset = bones[0].at;
  return { bones, index, kind };
}

// which game bone carries each source bone's skin, for a rig (bones it lacks fold into the nearest one it has)
export function boneMap(pack, kind) {
  const defs = RIGS[kind], idx = {}, src = pack.meta.skeleton.bones, name = (b) => b.name.replace(".", "_");
  for (const [i, d] of defs.entries()) for (const s of d[3]) idx[s] = i;
  const full = {}; for (const d of RIGS.full) for (const s of d[3]) full[s] = d[0];
  const parent = Object.fromEntries(RIGS.full.map((d) => [d[0], d[1]])), own = Object.fromEntries(defs.map((d, i) => [d[0], i]));
  return src.map((b) => { let n = name(b); if (n in idx) return idx[n]; n = full[n] || "root"; while (!(n in own)) n = parent[n]; return own[n]; });
}

/* The body with its hands at ease. A crowd member's rig stops at the knuckles, so the fingers stay as the mesh holds them: spread
   flat, as sculpted. This folds them the way a hanging hand does, once, before that mesh is made. */
const EASE = [[0.1, 0.22, 0.2], [0.22, 0.42, 0.26], [0.34, 0.5, 0.28], [0.44, 0.54, 0.3], [0.52, 0.56, 0.32]];
export function easeHands(pack, V) {
  const { bones, index } = buildRig(pack, V, "hands"), O = Float32Array.from(V), src = pack.meta.skeleton.bones.map((b) => b.name.replace(".", "_")), b = pack.meta.body, rv = pack.get(b.rv), SI = pack.get(b.skinIndex), SW = pack.get(b.skinWeight), done = new Uint8Array(V.length / 3), move = {};
  for (const s of SIDES) for (let f = 1; f <= 5; f++) for (let k = 1; k <= 3; k++) {
    const n = `finger${f}-${k}_${s}`, q = bones[index[n]]; if (!q) continue; const D = (m) => [m[1], m[4], m[7]], up = move[`finger${f}-${k - 1}_${s}`], a = EASE[f - 1][k - 1], c = Math.cos(a), sn = Math.sin(a);
    // about the knuckle: close toward the middle finger, then fold about the joint's own x, on top of what the joint before it did
    let r = mul(mul(q.bind, [1, 0, 0, 0, c, -sn, 0, sn, c]), T3(q.bind)); if (k === 1 && f !== 1 && f !== 3) { const mine = D(q.bind), mid = D(bones[index["finger3-1_" + s]].bind), w = f === 3 ? 0 : 0.6; r = mul(r, between(mine, unit(mine.map((x, i) => x * (1 - w) + mid[i] * w)))); }
    const at = up ? app(up.r, q.bindAt).map((x, i) => x + up.t[i]) : q.bindAt; if (up) r = mul(up.r, r); const t = sub(at, app(r, q.bindAt)); move[n] = { r, t };
  }
  for (let i = 0; i < rv.length; i++) {
    const v = rv[i]; if (done[v]) continue; done[v] = 1; let w = 0; const p = [V[v * 3], V[v * 3 + 1], V[v * 3 + 2]], o = [0, 0, 0];
    for (let j = 0; j < 4; j++) { const m = SW[i * 4 + j] && move[src[SI[i * 4 + j]]]; if (!m) continue; const k = SW[i * 4 + j] / 255, q = app(m.r, p); w += k; for (let a = 0; a < 3; a++) o[a] += k * (q[a] + m.t[a]); }
    if (w > 0) for (let a = 0; a < 3; a++) O[v * 3 + a] = o[a] + p[a] * (1 - w);
  }
  return O;
}
