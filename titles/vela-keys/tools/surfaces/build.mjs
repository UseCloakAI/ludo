/* Bakes the High graphics surface library: lowtide/assets/surfaces/<name>.{a,n}.ktx2 + surfaces.json
   node tools/surfaces/build.mjs [name ...]        (from titles/vela-keys; SURF_DEPS=<dir with ktx2-encoder and sharp installed>)

   Sources are CC0 scans from ambientCG, fetched into ~/.cache/vela-surfaces. For every surface:
   a = colour + height (ETC1S), n = normal x, normal y, roughness, occlusion (UASTC, zstd).
   All are 1024 px with mips so the game can stack them into two texture arrays; the GPU gets ASTC, BC7 or ETC2. */
import { createRequire } from "node:module"; import { execFileSync, spawn } from "node:child_process";
import fs from "node:fs"; import os from "node:os"; import path from "node:path"; import { fileURLToPath, pathToFileURL } from "node:url";
const here = path.dirname(fileURLToPath(import.meta.url)), OUT = path.resolve(here, "../../lowtide/assets/surfaces"), CACHE = path.join(os.homedir(), ".cache/vela-surfaces");
const DEPS = process.env.SURF_DEPS || path.join(os.homedir(), ".cache/vela-surfaces-deps"), req = createRequire(path.join(DEPS, "x.js"));
// name, ambientCG id, metres one tile covers
export const SET = [
  ["asphalt", "Asphalt031", 2.2], ["worn", "Road015C", 6.5], ["walk", "Concrete042A", 3], ["stucco", "PaintedPlaster017", 2.6],
  ["brick", "Bricks097", 2.1], ["concrete", "Concrete031", 3.4], ["planks", "Planks023A", 1.7], ["gravel", "Gravel043", 1.6],
  ["rooftile", "RoofingTiles014B", 2.4], ["corrugated", "CorrugatedSteel005", 2], ["sand", "Ground093C", 2.6], ["grass", "Grass004", 1.9],
  ["siding", "WoodSiding009", 1.5], ["shingle", "RoofingTiles015A", 2.4], ["paving", "PavingStones070", 2.4], ["bark", "Bark014", 1]
];
// busy or seldom seen up close: squeezed harder, to keep the whole set under 25 MB
const ROUGH = new Set(["bark", "gravel", "grass", "rooftile", "paving", "worn", "shingle", "siding", "planks", "corrugated"]);
async function one(name) {
  const [, id] = SET.find((s) => s[0] === name), dir = path.join(CACHE, id), sharp = req("sharp");
  const { encodeToKTX2 } = await import(pathToFileURL(path.join(DEPS, "node_modules/ktx2-encoder/dist/node/index.js")).href);
  if (!fs.existsSync(path.join(dir, id + "_1K-JPG_Color.jpg"))) {
    fs.mkdirSync(dir, { recursive: true }); const z = path.join(dir, "z.zip");
    execFileSync("curl", ["-sfL", "-o", z, `https://ambientcg.com/get?file=${id}_1K-JPG.zip`]); execFileSync("python3", ["-I", "-c", "import zipfile,sys;zipfile.ZipFile(sys.argv[1]).extractall(sys.argv[2])", z, dir]);
  }
  const f = (k) => path.join(dir, `${id}_1K-JPG_${k}.jpg`), N = 1024;
  const px = async (k, ch) => (fs.existsSync(f(k)) ? sharp(f(k)).resize(N, N, { fit: "fill" }).removeAlpha().toColourspace("srgb").raw().toBuffer() : Buffer.alloc(N * N * 3, 255));
  const [col, nor, rough, ao, disp] = await Promise.all(["Color", "NormalGL", "Roughness", "AmbientOcclusion", "Displacement"].map((k) => px(k)));
  let lo = 255, hi = 0; for (let i = 0; i < disp.length; i += 3) { lo = Math.min(lo, disp[i]); hi = Math.max(hi, disp[i]); }
  const a = Buffer.alloc(N * N * 4), n = Buffer.alloc(N * N * 4), lin = (v) => { v /= 255; return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; }, mean = [0, 0, 0]; let mr = 0;
  for (let i = 0; i < N * N; i++) {
    for (let k = 0; k < 3; k++) { a[i * 4 + k] = col[i * 3 + k]; mean[k] += lin(col[i * 3 + k]); }
    a[i * 4 + 3] = hi > lo ? Math.round((disp[i * 3] - lo) / (hi - lo) * 255) : 128;
    n[i * 4] = nor[i * 3]; n[i * 4 + 1] = nor[i * 3 + 1]; n[i * 4 + 2] = rough[i * 3]; n[i * 4 + 3] = ao[i * 3]; mr += rough[i * 3] / 255;
  }
  const raw = (b) => ({ imageDecoder: async () => ({ data: new Uint8Array(b), width: N, height: N }), generateMipmap: true });
  const A = await encodeToKTX2(new Uint8Array(4), { ...raw(a), isUASTC: false, qualityLevel: 200, compressionLevel: 2, isPerceptual: true, isSetKTX2SRGBTransferFunc: true });
  const B = await encodeToKTX2(new Uint8Array(4), { ...raw(n), isUASTC: true, needSupercompression: true, enableRDO: true, rdoQualityLevel: ROUGH.has(name) ? 10 : 2, isPerceptual: false, isSetKTX2SRGBTransferFunc: false, uastcLDRQualityLevel: 1 });
  fs.mkdirSync(OUT, { recursive: true }); fs.writeFileSync(path.join(OUT, name + ".a.ktx2"), A); fs.writeFileSync(path.join(OUT, name + ".n.ktx2"), B);
  fs.writeFileSync(path.join(CACHE, name + ".json"), JSON.stringify({ mean: mean.map((v) => +(v / N / N).toFixed(4)), rough: +(mr / N / N).toFixed(3) }));
  console.log(name, id, (A.length / 1024) | 0, "KB +", (B.length / 1024) | 0, "KB");
}
const args = process.argv.slice(2);
if (args[0] === "--one") await one(args[1]);
else {
  const todo = args.length ? args : SET.map((s) => s[0]), me = fileURLToPath(import.meta.url);
  await Promise.all([0, 1, 2, 3].map(async () => { while (todo.length) { const n = todo.shift(); await new Promise((ok, no) => { const c = spawn(process.execPath, [me, "--one", n], { stdio: ["ignore", "pipe", "inherit"] }).on("exit", (c) => (c ? no(new Error(n)) : ok())); c.stdout.on("data", (d) => { for (const l of String(d).split("\n")) if (/KB \+/.test(l)) console.log(l); }); }); } }));
  fs.writeFileSync(path.join(OUT, "surfaces.json"), JSON.stringify({ size: 1024, layers: SET.map(([name, id, metres]) => ({ name, id, metres, ...JSON.parse(fs.readFileSync(path.join(CACHE, name + ".json"))) })) }, null, 1));
}
