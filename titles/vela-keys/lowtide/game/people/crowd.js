/* People in the street, one draw each. Every picture they wear is a layer of one texture array, so they all share one
   material whatever they look like: what differs is in the geometry (which layer, and what each point is dyed).

   uv: the whole part of u is the layer, the rest is where on it. color: the dye, stored as sqrt(dye / 8). */
import * as THREE from "three";
import { picture } from "./look.js?v=dev";

const slots = new Map();   // picture -> { layer, x, y, w }
let stack = null, layers = 0;
const DYE = 8;
export const dye = (v) => Math.round(Math.sqrt(Math.min(DYE, Math.max(0, v)) / DYE) * 255);

function lay(meta) {   // skins and clothes get a layer each, the rest share
  const whole = [...Object.values(meta.skins)], quarter = [], small = [...Object.values(meta.eyeColors)];
  for (const p of meta.proxies) if (p.tex.map) (p.kind === "outfit" ? whole : p.kind === "brows" ? small : p.kind === "lashes" || p.kind === "teeth" ? [] : quarter).push(p.tex.map);
  small.push("white"); slots.clear(); layers = 0;
  for (const u of new Set(whole)) slots.set(u, { layer: layers++, x: 0, y: 0, w: 1 });
  for (const [list, n] of [[quarter, 2], [small, 4]]) { let i = 0; for (const u of new Set(list)) { const k = i++ % (n * n); if (!k) layers++; slots.set(u, { layer: layers - 1, x: (k % n) / n, y: Math.floor(k / n) / n, w: 1 / n }); } }
}
// where a picture went: [layer, x, y, width], a little inside its edge so its neighbours never show
export function tile(url) { const s = slots.get(url); if (!s) return [0, 0, 0, 0]; const e = s.w < 1 ? s.w * 0.012 : 0.002; return [s.layer, s.x + e, s.y + e, s.w - 2 * e]; }

export async function loadStack(pack, size) {
  lay(pack.meta); const data = new Uint8Array(size * size * 4 * layers), mean = new Map(), solid = new Set(); for (const p of pack.meta.proxies) if (p.kind === "hair" || p.kind === "brows") { mean.set(p.tex.map, p.mean); if (p.kind === "brows") solid.add(p.tex.map); }
  const work = [...slots], c = document.createElement("canvas"); c.width = c.height = size; const x = c.getContext("2d", { willReadFrequently: true });
  const lane = async () => { for (let job; (job = work.pop());) {
    const [url, s] = job; if (url === "white") { const w = Math.round(s.w * size); for (let r = 0; r < w; r++) data.fill(255, (s.layer * size * size + (Math.round(s.y * size) + r) * size + Math.round(s.x * size)) * 4, (s.layer * size * size + (Math.round(s.y * size) + r) * size + Math.round(s.x * size) + w) * 4); continue; }
    const im = await picture(new URL(url, pack.base_url).href, 4096), w = Math.round(s.w * size), X = Math.round(s.x * size), Y = Math.round(s.y * size);
    x.clearRect(0, 0, w, w); x.imageSmoothingQuality = "high"; x.drawImage(im, 0, 0, w, w); im.close(); const d = x.getImageData(0, 0, w, w).data;
    const m = mean.get(url), bg = m ? new THREE.Color(...m).convertLinearToSRGB().toArray().map((v) => v * 255) : [70, 60, 50];   // clear pixels take the strands' colour, or edges go dark further off
    for (let i = 0; i < d.length; i += 4) if (d[i + 3] < 24) { d[i] = bg[0]; d[i + 1] = bg[1]; d[i + 2] = bg[2]; }
    if (solid.has(url)) {   // brows: single hairs are too fine to show at this size and break into dots, so one soft shape
      const a = new Uint8Array(w * w), R = Math.max(1, Math.round(w / 100)), n = (2 * R + 1) ** 2; for (let i = 0; i < a.length; i++) a[i] = d[i * 4 + 3];
      for (let r = 0; r < w; r++) for (let q = 0; q < w; q++) { let t = 0; for (let v = -R; v <= R; v++) for (let u = -R; u <= R; u++) t += a[Math.min(w - 1, Math.max(0, r + v)) * w + Math.min(w - 1, Math.max(0, q + u))]; const i = (r * w + q) * 4; d[i] = bg[0]; d[i + 1] = bg[1]; d[i + 2] = bg[2]; d[i + 3] = t / n; }
    }
    for (let r = 0; r < w; r++) data.set(d.subarray(r * w * 4, (r + 1) * w * 4), (s.layer * size * size + (Y + r) * size + X) * 4);
  } };
  await Promise.all([lane(), lane(), lane(), lane()]);
  stack = new THREE.DataArrayTexture(data, size, size, layers); stack.colorSpace = THREE.SRGBColorSpace; stack.generateMipmaps = true; stack.minFilter = THREE.LinearMipmapLinearFilter; stack.magFilter = THREE.LinearFilter; stack.anisotropy = 2; stack.needsUpdate = true;
  return stack;
}

// a class, not a patched material: copies made for scorched bodies and people in cars have to work too
export class CrowdMaterial extends THREE.MeshLambertMaterial {
  constructor(o) { super({ vertexColors: true, side: THREE.DoubleSide, alphaTest: 0.4, ...o }); }
  customProgramCacheKey() { return "crowd"; }
  onBeforeCompile(s) {
    s.uniforms.stack = { value: stack };
    s.vertexShader = s.vertexShader.replace("#include <common>", "#include <common>\nvarying highp vec2 vPic; flat varying float vLayer;").replace("#include <color_vertex>", `vColor = color; vColor.rgb = color.rgb * color.rgb * ${DYE}.0; vLayer = floor( uv.x ); vPic = vec2( fract( uv.x ), uv.y );`);
    s.fragmentShader = s.fragmentShader.replace("#include <common>", "#include <common>\nvarying highp vec2 vPic; flat varying float vLayer; uniform mediump sampler2DArray stack;")
      .replace("#include <map_fragment>", "diffuseColor *= texture( stack, vec3( vPic, vLayer ) );");
  }
}
let shared = null; export const crowdMaterial = () => shared ||= new CrowdMaterial();
