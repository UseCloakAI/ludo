/* High's street props: Poly Haven models (CC0) cut down to game weight, one GLB
   of meshes and one layer per prop in two texture arrays.
   SURF_DEPS=<dir with @gltf-transform, meshoptimizer, sharp, ktx2-encoder> node tools/surfaces/props.mjs <dir of downloaded models>
   Each model folder holds m.gltf (1k) as served by api.polyhaven.com/files/<id>. */
import { createRequire } from "node:module"; import fs from "node:fs"; import path from "node:path"; import { fileURLToPath, pathToFileURL } from "node:url";
const DEPS = process.env.SURF_DEPS, req = createRequire(path.join(DEPS, "x.js")), use = (m) => import(pathToFileURL(req.resolve(m)).href);
const sharp = req("sharp"), { MeshoptSimplifier, MeshoptEncoder } = await use("meshoptimizer");
const { NodeIO, Document, Primitive } = await use("@gltf-transform/core"), X = await use("@gltf-transform/extensions"), F = await use("@gltf-transform/functions");
const { encodeToKTX2 } = await import(pathToFileURL(path.join(DEPS, "node_modules/ktx2-encoder/dist/node/index.js")).href);
await MeshoptSimplifier.ready; await MeshoptEncoder.ready;
const SRC = path.resolve(process.argv[2]), OUT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../lowtide/assets/props"), N = 512;
// name, model, nodes to keep (regex), triangles, texture stem (regex)
const SET = [
  ["hydrant", "fire_hydrant", /^(?!.*aged)/, 1300, /^fire_hydrant_(?!aged)/], ["bin", "metal_trash_can", /^metal_trash_can(_handle.*)?$/, 900, /./], ["binlid", "metal_trash_can", /^metal_trash_can_lid$/, 420, /./],
  ["trashbag", "trashbag", /./, 420, /./], ["barrier", "concrete_road_barrier", /./, 420, /./], ["utility1", "utility_box_01", /./, 620, /./], ["utility2", "utility_box_02", /./, 760, /./],
  ["manhole", "water_manhole_cover", /./, 420, /./], ["aircon", "exterior_aircon_unit", /^exterior_aircon_unit$/, 900, /_01_/], ["planter", "planter_box_01", /./, 620, /./],
  ["table", "outdoor_table_chair_set_01", /_table$/, 700, /_table_/], ["chair", "outdoor_table_chair_set_01", /_chair_01$/, 950, /_chair_(?!.*table)/], ["box", "cardboard_box_01", /./, 300, /./],
  ["crate", "plastic_crate_02", /./, 700, /./], ["tyre", "old_tyre", /./, 420, /./], ["board", "standing_chalkboard_01", /./, 420, /_frame_/], ["shrub", "shrub_03", /_a$/, 1500, /./], ["power", "power_box_01", /./, 420, /./]
];
const io = new NodeIO().registerExtensions(X.ALL_EXTENSIONS), out = new Document(), buf = out.createBuffer(), scene = out.createScene(), index = [], layers = [];
fs.mkdirSync(OUT, { recursive: true });
const tex = async (dir, stem, kind) => { const f = fs.readdirSync(dir).find((n) => stem.test(n) && n.includes(kind)); return f ? sharp(path.join(dir, f)).resize(N, N).removeAlpha().raw().toBuffer() : null; };
for (const [name, id, keep, tris, stem] of SET) {
  const doc = await io.read(path.join(SRC, id, "m.gltf")), pos = [], nor = [], uv = [], idx = [];
  for (const node of doc.getRoot().listNodes()) {
    if (!node.getMesh() || !keep.test(node.getName())) continue;
    const M = node.getWorldMatrix(), P = (v, w) => [0, 1, 2].map((r) => M[r] * v[0] + M[4 + r] * v[1] + M[8 + r] * v[2] + w * M[12 + r]);
    for (const pr of node.getMesh().listPrimitives()) {
      const base = pos.length / 3, p = pr.getAttribute("POSITION"), n = pr.getAttribute("NORMAL"), t = pr.getAttribute("TEXCOORD_0"), v = [0, 0, 0], ix = pr.getIndices();
      for (let i = 0; i < p.getCount(); i++) { pos.push(...P(p.getElement(i, v), 1)); const q = P(n.getElement(i, v), 0), L = Math.hypot(...q) || 1; nor.push(q[0] / L, q[1] / L, q[2] / L); uv.push(...t.getElement(i, [0, 0])); }
      for (let i = 0; i < ix.getCount(); i++) idx.push(base + ix.getScalar(i));
    }
  }
  // stand it on the ground, centred
  let lo = [1e9, 1e9, 1e9], hi = [-1e9, -1e9, -1e9]; for (let i = 0; i < pos.length; i++) { lo[i % 3] = Math.min(lo[i % 3], pos[i]); hi[i % 3] = Math.max(hi[i % 3], pos[i]); }
  for (let i = 0; i < pos.length; i += 3) { pos[i] -= (lo[0] + hi[0]) / 2; pos[i + 1] -= lo[1]; pos[i + 2] -= (lo[2] + hi[2]) / 2; }
  const V = new Float32Array(pos.length / 3 * 5); for (let i = 0; i < pos.length / 3; i++) { V.set(nor.slice(i * 3, i * 3 + 3), i * 5); V.set(uv.slice(i * 2, i * 2 + 2), i * 5 + 3); }
  const I = new Uint32Array(idx), PF = new Float32Array(pos);
  let [S] = MeshoptSimplifier.simplifyWithAttributes(I, PF, 3, V, 5, [.4, .4, .4, .8, .8], null, tris * 3, .06, []);
  if (S.length > tris * 3 * 1.35) [S] = MeshoptSimplifier.simplifySloppy(I, PF, 3, null, tris * 3, .05);
  const [map, unique] = MeshoptEncoder.reorderMesh(S = new Uint32Array(S), true, true), P2 = new Float32Array(unique * 3), N2 = new Float32Array(unique * 3), U2 = new Float32Array(unique * 2);
  for (let i = 0; i < map.length; i++) { const k = map[i]; if (k === 0xffffffff) continue; for (let j = 0; j < 3; j++) { P2[k * 3 + j] = pos[i * 3 + j]; N2[k * 3 + j] = nor[i * 3 + j]; } U2[k * 2] = uv[i * 2]; U2[k * 2 + 1] = uv[i * 2 + 1]; }
  const acc = (a, t) => out.createAccessor().setArray(a).setType(t).setBuffer(buf);
  const prim = out.createPrimitive().setAttribute("POSITION", acc(P2, "VEC3")).setAttribute("NORMAL", acc(N2, "VEC3")).setAttribute("TEXCOORD_0", acc(U2, "VEC2")).setIndices(acc(new Uint16Array(S), "SCALAR"));
  scene.addChild(out.createNode(name).setMesh(out.createMesh(name).addPrimitive(prim)));
  const key = id + String(stem); let layer = layers.indexOf(key);
  if (layer < 0) {
    layer = layers.push(key) - 1; const d = path.join(SRC, id, "textures"), col = await tex(d, stem, "_diff_"), nr = await tex(d, stem, "_nor_gl_"), arm = await tex(d, stem, "_arm_"), al = await tex(d, stem, "_alpha_");
    const a = Buffer.alloc(N * N * 4), n = Buffer.alloc(N * N * 4);
    for (let i = 0; i < N * N; i++) { const ao = .35 + .65 * arm[i * 3] / 255; for (let k = 0; k < 3; k++) a[i * 4 + k] = col[i * 3 + k] * ao; a[i * 4 + 3] = al ? Math.min(252, al[i * 3]) : 252; n[i * 4] = nr[i * 3]; n[i * 4 + 1] = nr[i * 3 + 1]; n[i * 4 + 2] = arm[i * 3 + 1]; n[i * 4 + 3] = arm[i * 3 + 2]; }
    const raw = (b) => ({ imageDecoder: async () => ({ data: new Uint8Array(b), width: N, height: N }), generateMipmap: true });
    fs.writeFileSync(path.join(OUT, layer + ".a.ktx2"), await encodeToKTX2(new Uint8Array(4), { ...raw(a), isUASTC: false, qualityLevel: 190, compressionLevel: 2, isPerceptual: true, isSetKTX2SRGBTransferFunc: true }));
    fs.writeFileSync(path.join(OUT, layer + ".n.ktx2"), await encodeToKTX2(new Uint8Array(4), { ...raw(n), isUASTC: false, qualityLevel: 220, compressionLevel: 2, isPerceptual: false, isSetKTX2SRGBTransferFunc: false }));
  }
  index.push({ name, layer, size: hi.map((v, i) => +(v - lo[i]).toFixed(2)) }); console.log(name, S.length / 3, "tris", index.at(-1).size.join("x"));
}
await out.transform(F.meshopt({ encoder: MeshoptEncoder, level: "medium" }));
out.getRoot().listExtensionsUsed(); await new NodeIO().registerExtensions(X.ALL_EXTENSIONS).registerDependencies({ "meshopt.encoder": MeshoptEncoder }).write(path.join(OUT, "props.glb"), out);
fs.writeFileSync(path.join(OUT, "props.json"), JSON.stringify({ size: N, layers: layers.length, props: index }));
