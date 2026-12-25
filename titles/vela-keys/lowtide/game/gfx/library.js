/* The scanned surface library: sixteen CC0 materials in two compressed texture
   arrays, so a whole street samples two textures. Built by tools/surfaces. */
import * as THREE from "three";
import { KTX2Loader } from "three/addons/loaders/KTX2Loader.js";
import { GFX } from "./mode.js?v=dev";

const DIR = new URL("../../assets/surfaces/", import.meta.url);

export function stack(list, colorSpace) {
  const first = list[0], mips = first.mipmaps.map((m, level) => {
    const size = m.data.byteLength, data = new Uint8Array(size * list.length);
    list.forEach((t, i) => data.set(new Uint8Array(t.mipmaps[level].data.buffer, t.mipmaps[level].data.byteOffset, size), i * size));
    return { data, width: m.width, height: m.height };
  });
  const t = new THREE.CompressedArrayTexture(mips, first.image.width, first.image.height, list.length, first.format, first.type);
  t.colorSpace = colorSpace; t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.minFilter = THREE.LinearMipmapLinearFilter; t.magFilter = THREE.LinearFilter; t.anisotropy = colorSpace === THREE.SRGBColorSpace ? 4 : 2;
  t.needsUpdate = true;
  for (const s of list) s.dispose();
  return t;
}

// One transcoder for every texture the High look loads.
let shared = null, users = 0;
export function transcoder(renderer) {
  users++; shared ||= new KTX2Loader().setTranscoderPath(new URL("../../vendor/three/addons/libs/basis/", import.meta.url).href).detectSupport(renderer);
  return { load: (url) => shared.loadAsync(url), done() { if (!--users) { shared.dispose(); shared = null; } } };
}
export async function loadSurfaces(renderer) {
  const ktx = transcoder(renderer), spec = await (await fetch(new URL("surfaces.json", DIR))).json();
  try {
    const get = (kind) => Promise.all(spec.layers.map((l) => ktx.load(new URL(l.name + "." + kind + ".ktx2", DIR).href)));
    const [a, n] = await Promise.all([get("a"), get("n")]);
    GFX.albedo.value = stack(a, THREE.SRGBColorSpace);
    GFX.normal.value = stack(n, THREE.NoColorSpace);
    GFX.layers = Object.fromEntries(spec.layers.map((l, i) => [l.name, { ...l, i }]));
  } finally { ktx.done(); }
}
