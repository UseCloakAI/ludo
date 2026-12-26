/* What people are made of, for the renderer: geometry from shape.js, and the materials. */
import * as THREE from "three";
import { Pack, shapeBody, buildRig, wear, fringe, tuck, beardShape, normals, boneMap } from "./shape.js?v=dev";

/* Pictures. Until one has arrived its texture is a single dot of `dot`, the colour it averages to, so nobody is ever seen
   black. size: the widest a picture may be; small computers get small ones. */
export const PICTURES = { size: 2048 };
const texCache = new Map(), waiting = new Set();
export async function picture(url, size, flip = true) {
  const blob = await fetch(url).then((r) => { if (!r.ok) throw new Error(r.status + " " + url); return r.blob(); }), o = { imageOrientation: flip ? "flipY" : "from-image", premultiplyAlpha: "none", colorSpaceConversion: "none" };
  let im = await createImageBitmap(blob, o); if (im.width > size) { const w = size, h = Math.max(1, Math.round(im.height * size / im.width)); const small = await createImageBitmap(im, { resizeWidth: w, resizeHeight: h, resizeQuality: "high", premultiplyAlpha: "none", colorSpaceConversion: "none" }); im.close(); im = small; }
  return im;
}
export function texture(pack, path, srgb = true, dot = [0.5, 0.5, 0.5]) {
  const size = PICTURES.size, key = path + srgb + size; if (texCache.has(key)) return texCache.get(key);
  const c = document.createElement("canvas"); c.width = c.height = 1; const x = c.getContext("2d"), col = new THREE.Color(...dot); x.fillStyle = srgb ? "#" + col.getHexString() : `rgb(${dot.map((v) => Math.round(v * 255))})`; x.fillRect(0, 0, 1, 1);
  const t = new THREE.Texture(c); t.flipY = false; t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace; t.anisotropy = 4; t.wrapS = t.wrapT = THREE.RepeatWrapping; t.needsUpdate = true;
  const job = picture(new URL(path, pack.base_url).href, size).then((im) => { t.dispose(); t.image = im; t.needsUpdate = true; }, (e) => { texCache.delete(key); console.warn("Vela Keys: picture missing", path, e); }).finally(() => waiting.delete(job));
  waiting.add(job); texCache.set(key, t); return t;
}
// everything asked for so far has arrived
export const pictures = async () => { while (waiting.size) await Promise.all(waiting); };

export async function loadPack(base) {
  const unzip = (r) => new Response(r.body.pipeThrough(new DecompressionStream("gzip"))).arrayBuffer(), get = async (n) => { const r = await fetch(new URL(n, base)); if (!r.ok) throw new Error(r.status + " " + n); return r; };
  const [meta, bin] = await Promise.all([get("people.json?v=dev").then((r) => r.json()), get("people.pak?v=dev").then(unzip)]);
  const pack = new Pack(meta, bin); pack.base_url = base; return pack;
}

/* ---- materials ---- */
export const lin = (hex) => { const c = new THREE.Color(hex); return [c.r, c.g, c.b]; };
export const ratio = (want, mean, top = 6) => want.map((x, i) => Math.min(top, x / Math.max(0.004, mean[i])));

// skin colours are picked on a flat swatch; under a sun the palest of them blow out to chalk, so they come down and keep their blood
export const skinTone = (hex) => { const c = lin(hex), l = c[0] * 0.3 + c[1] * 0.6 + c[2] * 0.1, k = l > 0.32 ? (0.32 + (l - 0.32) * 0.42) / l : 1; const r = c[0] * k; return [r, Math.min(c[1] * k, r * 0.65), Math.min(c[2] * k, r * 0.49)]; };

// hair is never as colourful as its swatch
export const hairTone = (hex) => { const c = lin(hex), l = c[0] * 0.3 + c[1] * 0.6 + c[2] * 0.1; return c.map((v, i) => Math.min(0.62, v + (l * [1.35, 0.95, 0.55][i] - v) * 0.22)); };

// light goes a little way into skin: it reaches past the shadow line, and red goes furthest
const SKIN_LIGHT = THREE.ShaderChunk.lights_physical_pars_fragment.replace("reflectedLight.directDiffuse += irradiance * BRDF_Lambert( material.diffuseColor );", `
  vec3 soft = vec3( 0.34, 0.13, 0.08 ); vec3 wrapped = clamp( ( vec3( dot( geometryNormal, directLight.direction ) ) + soft ) / ( 1.0 + soft ), 0.0, 1.0 );
  reflectedLight.directDiffuse += wrapped * directLight.color * BRDF_Lambert( material.diffuseColor );`);
// hair shines in a band across the strands, not in a spot
const HAIR_LIGHT = THREE.ShaderChunk.lights_physical_pars_fragment.replace("reflectedLight.directSpecular += irradiance * BRDF_GGX( directLight.direction, geometryViewDir, geometryNormal, material );", `
  vec3 strand = normalize( vStrand - geometryNormal * dot( vStrand, geometryNormal ) ), hv = normalize( directLight.direction + geometryViewDir );
  float a1 = dot( normalize( strand + geometryNormal * 0.12 ), hv ), a2 = dot( normalize( strand - geometryNormal * 0.16 ), hv ), lit = smoothstep( -0.2, 0.6, dot( geometryNormal, directLight.direction ) );
  reflectedLight.directSpecular += directLight.color * gloss * lit * ( pow( max( 0.0, 1.0 - a1 * a1 ), 70.0 ) * 0.022 + material.diffuseColor * pow( max( 0.0, 1.0 - a2 * a2 ), 16.0 ) * 0.16 );`);

/* Low quality swaps every shiny material for a plain one (main.js liteMat), and takes ours if there is one already waiting.
   Kept off the list of things that get copied, or a copy of the material would try to write it out as text. */
function plain(m) {
  let l = null; Object.defineProperty(m.userData, "lite", { enumerable: false, configurable: true, set(v) { l = v; }, get() {
    if (!l) {
      l = new THREE.MeshLambertMaterial({ map: m.map, color: m.color.clone(), vertexColors: m.vertexColors, alphaTest: m.alphaTest, transparent: m.transparent, depthWrite: m.depthWrite, side: m.side, polygonOffset: m.polygonOffset, polygonOffsetFactor: m.polygonOffsetFactor });
      Object.defineProperty(l.userData, "hi", { enumerable: false, value: m }); if (m.userData.u) { l.userData.u = m.userData.u; l.onBeforeCompile = m.onBeforeCompile; l.customProgramCacheKey = () => "plain skin"; }
    }
    return l;
  } }); return m;
}
export const AGES = [["young", 42], ["middleage", 62], ["old", 999]];
// which photograph of skin: the one that's nearest their shade already, so it's never dyed far
export const skinId = (p, tone) => {
  const tail = p.sex > 0.5 ? "male" : "female", age = AGES.find((a) => (p.age ?? 30) < a[1])[0], id = (r) => `${age}_${r}_${tail}`, want = p.skinColor && skinTone(p.skinColor), races = ["caucasian", "asian", "african"];
  const far = (r) => { let d = 0; for (let i = 0; i < 3; i++) d += Math.log(want[i] / Math.max(0.004, tone[id(r)][i])) ** 2; return d - 0.12 * (p[r] || 0); };
  return id(races.reduce((a, r) => (want ? far(r) < far(a) : (p[r] || 0) > (p[a] || 0)) ? r : a));
};
export const BEARDS = { none: 0, stubble_light: 0.22, stubble: 0.42, goatee: 0.6, mustache: 0.6, beard: 0.8 };
export function skinMaterial(pack, p) {
  const id = skinId(p, pack.meta.tone), m = new THREE.MeshStandardMaterial({ map: texture(pack, pack.meta.skins[id], true, pack.meta.tone[id]), roughness: 0.5, metalness: 0 });
  if (p.skinColor) m.color.setRGB(...ratio(skinTone(p.skinColor), pack.meta.tone[id], 4));
  const beard = BEARDS[p.facialHair] || 0, hairless = !p.hair || p.hair === "none";
  const U = m.userData.u = { pores: { value: texture(pack, pack.meta.fabrics.pores, false, [0.5, 0.5, 1]) }, hairTint: { value: new THREE.Color(p.hairColor || "#2a1d14") }, beardTint: { value: new THREE.Color(p.browColor || p.hairColor || "#2a1d14") }, beard: { value: beard }, scalp: { value: hairless ? 0.25 : 0.86 },
    lipTint: { value: new THREE.Color(p.lipColor || "#ffffff") }, blush: { value: p.blush || 0 }, tone: { value: p.tone || 0 } };
  m.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, U);
    s.vertexShader = s.vertexShader.replace("#include <common>", "#include <common>\nattribute vec4 paint; varying vec4 vPaint;").replace("#include <begin_vertex>", "#include <begin_vertex>\nvPaint = paint;");
    s.fragmentShader = s.fragmentShader.replace("#include <common>", "#include <common>\nvarying vec4 vPaint; uniform sampler2D pores; uniform vec3 hairTint, beardTint, lipTint; uniform float beard, scalp, blush, tone;")
      .replace("#include <map_fragment>", `#include <map_fragment>
  vec3 grain = texture2D( pores, vMapUv * 46.0 ).xyz * 2.0 - 1.0; float stub = smoothstep( 0.35, 0.75, texture2D( pores, vMapUv * 31.0 ).z * 0.5 + texture2D( pores, vMapUv.yx * 57.0 ).x );
  float bg = vPaint.g * beard, sg = vPaint.a * scalp, grow = max( bg, sg ); diffuseColor.rgb = mix( diffuseColor.rgb, hairTint * ( 0.55 + 0.45 * stub ), sg * ( 0.62 + 0.38 * stub ) );
  diffuseColor.rgb = mix( diffuseColor.rgb, beardTint * ( 0.35 + 0.5 * stub ), clamp( bg * ( 0.35 + 1.1 * stub ), 0.0, 0.95 ) );
  diffuseColor.rgb = mix( diffuseColor.rgb, diffuseColor.rgb * lipTint, vPaint.b );
  diffuseColor.rgb *= exp2( tone * 0.7 );
  float cave = vPaint.r; vec3 shade = pow( vec3( cave ), vec3( 0.95, 1.12, 1.2 ) );`)   // creases in skin go red before they go dark
      .replace("#include <roughnessmap_fragment>", "float roughnessFactor = roughness + ( 1.0 - grain.z ) * 0.5 - vPaint.b * 0.16 + grow * 0.3 + ( 1.0 - cave ) * 0.3;")
      .replace("#include <normal_fragment_maps>", `{ vec3 q0 = dFdx( - vViewPosition ), q1 = dFdy( - vViewPosition ); vec2 s0 = dFdx( vMapUv ), s1 = dFdy( vMapUv ); vec3 T = normalize( q0 * s1.y - q1 * s0.y + 1e-9 ), Bn = normalize( q1 * s0.x - q0 * s1.x + 1e-9 );
  float near = clamp( 1.6 - vViewPosition.z * 0.55, 0.0, 1.0 ); normal = normalize( normal + ( T * grain.x + Bn * grain.y ) * 0.30 * near ); }`)
      .replace("#include <aomap_fragment>", "reflectedLight.indirectDiffuse *= shade; reflectedLight.directDiffuse *= mix( vec3( 1.0 ), shade, 0.45 ); reflectedLight.indirectSpecular *= cave * cave; reflectedLight.directSpecular *= cave;")
      .replace("#include <lights_physical_pars_fragment>", SKIN_LIGHT);
  };
  m.customProgramCacheKey = () => "skin"; return plain(m);
}
export function clothMaterial(pack, item, fabric) {
  const m = new THREE.MeshStandardMaterial({ map: texture(pack, item.tex.map, true, Array.isArray(item.mean[0]) ? item.mean[0] : item.mean), roughness: 0.88, metalness: 0, vertexColors: true, side: THREE.DoubleSide });
  if (item.tex.normalMap) { m.normalMap = texture(pack, item.tex.normalMap, false, [0.5, 0.5, 1]); }
  if (item.tex.aoMap) { m.aoMap = texture(pack, item.tex.aoMap, false, [1, 1, 1]); m.aoMapIntensity = 0.9; }
  if (fabric && m.normalMap) {
    const weave = { value: texture(pack, pack.meta.fabrics[fabric], false, [0.5, 0.5, 1]) };
    m.onBeforeCompile = (s) => { s.uniforms.weave = weave; s.fragmentShader = s.fragmentShader.replace("#include <normalmap_pars_fragment>", "#include <normalmap_pars_fragment>\nuniform sampler2D weave;")
      .replace("#include <normal_fragment_maps>", THREE.ShaderChunk.normal_fragment_maps.replace("mapN.xy *= normalScale;", "mapN.xy = mapN.xy * normalScale + ( texture2D( weave, vNormalMapUv * 22.0 ).xy * 2.0 - 1.0 ) * 0.55;")); };
    m.customProgramCacheKey = () => "weave";
  }
  return plain(m);
}
// soft: only the wisps at the edges, drawn over what's behind them. The solid part is drawn first, cut out hard
export function hairMaterial(pack, item, hex, soft = false) {
  const m = new THREE.MeshStandardMaterial({ map: texture(pack, item.tex.map, true, item.mean), roughness: 0.82, side: THREE.DoubleSide, ...(soft ? { transparent: true, depthWrite: false, alphaTest: 0.02 } : { alphaTest: 0.6 }) });
  if (hex) m.color.setRGB(...ratio(hairTone(hex), item.mean, 9));
  m.onBeforeCompile = (s) => {
    s.vertexShader = s.vertexShader.replace("#include <common>", "#include <common>\nvarying vec3 vStrand;").replace("#include <project_vertex>", "#include <project_vertex>\nvStrand = normalize( ( modelViewMatrix * vec4( 0.0, 1.0, -0.25, 0.0 ) ).xyz );");
    s.fragmentShader = s.fragmentShader.replace("#include <common>", "#include <common>\nvarying vec3 vStrand; uniform float gloss;").replace("#include <lights_physical_pars_fragment>", HAIR_LIGHT); s.uniforms.gloss = { value: item.id === "afro01" ? 0.08 : 0.8 };
  };
  m.customProgramCacheKey = () => "hair"; return plain(m);
}

/* ---- geometry ---- */
function geometry(pack, d, P, map, index, grow) {
  const g = new THREE.BufferGeometry(), rv = pack.get(d.rv), n = rv.length, pos = new Float32Array(n * 3), nor = new Int8Array(n * 4), N = normals(P, rv, pack.get(d.index));
  for (let i = 0; i < n; i++) for (let a = 0; a < 3; a++) { pos[i * 3 + a] = P[rv[i] * 3 + a]; nor[i * 4 + a] = Math.round(N[rv[i] * 3 + a] * 127); }
  g.setAttribute("position", new THREE.BufferAttribute(pos, 3)); g.setAttribute("normal", new THREE.BufferAttribute(nor, 4, true)); g.setAttribute("uv", new THREE.BufferAttribute(pack.get(d.uv), 2));
  const si = pack.get(d.skinIndex), out = new Uint8Array(si.length); for (let i = 0; i < si.length; i++) out[i] = map[si[i]];
  g.setAttribute("skinIndex", new THREE.BufferAttribute(out, 4)); g.setAttribute("skinWeight", new THREE.BufferAttribute(pack.get(d.skinWeight), 4, true));
  if (d.paint) { let q = pack.get(d.paint); if (grow) { q = q.slice(); for (let i = 0; i < n; i++) q[i * 4 + 1] *= grow(pos[i * 3], pos[i * 3 + 1], pos[i * 3 + 2]); } g.setAttribute("paint", new THREE.BufferAttribute(q, 4, true)); }
  g.setIndex(new THREE.BufferAttribute(index, 1)); return g;
}
/* A beard is hair, not paint: the skin it grows on, drawn again in thin layers going outwards, each keeping only the dots
   where a hair passes through it. One draw. The paint underneath stays, as the shadow at the roots. */
const LENGTH = { stubble_light: 0.0009, stubble: 0.0018, goatee: 0.0062, mustache: 0.0058, beard: 0.0078 }, LAYERS = 8;
function beardGeometry(b, head, length) {
  const A = b.attributes, on = [], at = new Map(), tri = []; for (let i = 0; i < head.length; i += 3) if (Math.max(A.paint.getY(head[i]), A.paint.getY(head[i + 1]), A.paint.getY(head[i + 2])) > 0.06) for (let k = 0; k < 3; k++) { const v = head[i + k]; if (!at.has(v)) { at.set(v, on.length); on.push(v); } tri.push(at.get(v)); }
  const n = on.length, N = n * LAYERS, pos = new Float32Array(N * 3), nor = new Float32Array(N * 3), uv = new Float32Array(N * 2), hair = new Float32Array(N * 2), si = new Uint8Array(N * 4), sw = new Uint8Array(N * 4), index = new Uint32Array(tri.length * LAYERS);
  for (let l = 0, o = 0; l < LAYERS; l++) {
    const k = (l + 1) / LAYERS; for (let i = 0; i < n; i++, o++) {
      const v = on[i], g = A.paint.getY(v), h = length * k * Math.min(1, g * 1.4), q = [A.normal.getX(v), A.normal.getY(v), A.normal.getZ(v)];
      pos[o * 3] = A.position.getX(v) + q[0] * h; pos[o * 3 + 1] = A.position.getY(v) + q[1] * h - h * k * 0.75; pos[o * 3 + 2] = A.position.getZ(v) + q[2] * h; nor.set(q, o * 3); uv[o * 2] = A.uv.getX(v); uv[o * 2 + 1] = A.uv.getY(v); hair[o * 2] = k; hair[o * 2 + 1] = g;
      for (let a = 0; a < 4; a++) { si[o * 4 + a] = A.skinIndex.array[v * 4 + a]; sw[o * 4 + a] = A.skinWeight.array[v * 4 + a]; }
    }
    for (let i = 0; i < tri.length; i++) index[l * tri.length + i] = tri[i] + l * n;
  }
  const g = new THREE.BufferGeometry(), set = (m, a, s, u) => g.setAttribute(m, new THREE.BufferAttribute(a, s, u)); set("position", pos, 3); set("normal", nor, 3); set("uv", uv, 2); set("hair", hair, 2); set("skinIndex", si, 4); set("skinWeight", sw, 4, true); g.setIndex(new THREE.BufferAttribute(index, 1)); return g;
}
function beardMaterial(p) {
  const c = hairTone(p.browColor || p.hairColor || "#2a1d14"), m = new THREE.MeshLambertMaterial({ transparent: true, opacity: 0.01, color: new THREE.Color(...c.map((v, i) => v * 1.5 + [0.012, 0.008, 0.005][i])) })   // drawn solid all the same (below): Director's film renderer leaves out what's this faint, and can't tell hair from the gaps
   , full = { value: { stubble_light: 0.34, stubble: 0.6 }[p.facialHair] || 1 };
  m.onBeforeCompile = (s) => {
    s.uniforms.full = full; s.vertexShader = s.vertexShader.replace("#include <common>", "#include <common>\nattribute vec2 hair; varying vec2 vHair; varying vec2 vAt;").replace("#include <begin_vertex>", "#include <begin_vertex>\nvHair = hair; vAt = uv;");
    s.fragmentShader = s.fragmentShader.replace("#include <common>", "#include <common>\nvarying vec2 vHair; varying vec2 vAt; uniform float full; float dot2( vec2 p ) { return fract( sin( dot( p, vec2( 127.1, 311.7 ) ) ) * 43758.5453 ); }")
      .replace("#include <map_fragment>", `vec2 q = vAt * vec2( 900.0, 620.0 ), c = floor( q ), f = fract( q ) - 0.5; float r = dot2( c ), r2 = dot2( c + 17.0 ); f += ( vec2( r, r2 ) - 0.5 ) * 0.5;
  if ( r2 > smoothstep( 0.04, 0.55, vHair.y ) * full || vHair.x > 0.45 + 0.55 * r || length( f ) > 0.46 * ( 1.05 - vHair.x * 0.75 ) ) discard;
  // stubble: a hair narrower than a pixel would fill all of it and read as a black speck, so from there the paint below does the work
  float fine = max( length( dFdx( q ) ), length( dFdy( q ) ) ); diffuseColor.a = full < 1.0 ? 0.85 * ( 1.0 - smoothstep( 0.35, 1.1, fine ) ) : 1.0; if ( diffuseColor.a < 0.02 ) discard;
  diffuseColor.rgb *= ( 0.55 + 0.75 * vHair.x ) * ( 0.6 + 0.8 * r );`);
  }; m.customProgramCacheKey = () => "beard"; return m;
}
function cutAbove(pack, d, P, index, y, whole) { const rv = pack.get(d.rv), o = []; for (let i = 0; i < index.length; i += 3) if ([0, 1, 2][whole ? "every" : "some"]((k) => P[rv[index[i + k]] * 3 + 1] < y)) o.push(index[i], index[i + 1], index[i + 2]); return new Uint16Array(o); }
const join = (a, b) => { const o = new (a.constructor)(a.length + b.length); o.set(a); o.set(b, a.length); return o; };

export function buildPerson(pack, p, { level = 0, rig = level === 0 ? "full" : level === 1 ? "hands" : "core" } = {}) {
  const V = shapeBody(pack, p), R = buildRig(pack, V, rig), map = boneMap(pack, rig), group = new THREE.Group(), m4 = new THREE.Matrix4(), M = pack.meta;
  const set = (m, r, t) => m.set(r[0], r[1], r[2], t[0], r[3], r[4], r[5], t[1], r[6], r[7], r[8], t[2], 0, 0, 0, 1);
  const bones = R.bones.map((b) => { const o = new THREE.Bone(); o.name = b.name; o.position.set(...b.offset); o.quaternion.setFromRotationMatrix(set(m4, b.rest, [0, 0, 0])); return o; });
  R.bones.forEach((b, i) => { if (b.parent >= 0) bones[b.parent].add(bones[i]); }); group.add(bones[0]);
  const skeleton = new THREE.Skeleton(bones, R.bones.map((b) => set(new THREE.Matrix4(), b.bind, b.bindAt).invert())), meshes = {};
  const add = (name, g, mat) => { const o = new THREE.SkinnedMesh(g, mat); o.name = name; o.bindMode = "attached"; o.skeleton = skeleton; o.frustumCulled = false; o.castShadow = o.receiveShadow = true; group.add(o); meshes[name] = o; return o; };
  const item = (kind, id) => M.proxies.find((q) => q.kind === kind && q.id === id) || M.proxies.find((q) => q.kind === kind), lod = (it) => it.lod[level] && pack.get(it.lod[level]);
  const outfit = item("outfit", p.outfit), skin = skinMaterial(pack, p);
  add("body", geometry(pack, M.body, V, map, join(pack.get(M.body.head[level]), pack.get(M.body.skin[outfit.id][level])), beardShape(pack, V, p.facialHair)), skin);
  if (level === 0 && BEARDS[p.facialHair]) { const o = add("beard", beardGeometry(meshes.body.geometry, pack.get(M.body.head[0]), LENGTH[p.facialHair]), beardMaterial(p)); o.castShadow = false; }
  const worn = (kind, it, mat) => { let idx = lod(it); if (kind === "shoes" && outfit.hem < 0.3) idx = cutAbove(pack, it, wear(pack, it, V), idx, Math.max(0.085, outfit.hem + 0.03), level > 1); if (idx) return add(kind, geometry(pack, it, kind === "hair" ? fringe(pack, it, wear(pack, it, V), V) : kind === "shoes" ? tuck(pack, wear(pack, it, V), V, outfit.hem) : wear(pack, it, V), map, idx), mat); };
  const cloth = (kind, it, colors, fabric) => {
    const o = worn(kind, it, clothMaterial(pack, it, fabric)), part = it.part && pack.get(it.part), n = o.geometry.attributes.position.count, c = new Float32Array(n * 3).fill(1);
    const mul = colors.map((hex, k) => (hex ? ratio(lin(hex), it.mean[k]) : [1, 1, 1])); if (part) for (let i = 0; i < n; i++) c.set(mul[part[i]], i * 3);
    o.geometry.setAttribute("color", new THREE.BufferAttribute(c, 3));
  };
  cloth("outfit", outfit, [p.topColor, p.pantsColor], "jersey"); cloth("shoes", item("shoes", p.shoes), [], null);
  if (p.hair && p.hair !== "none") {
    const it = item("hair", p.hair), o = worn("hair", it, hairMaterial(pack, it, p.hairColor)), a = o.geometry.attributes, up = [0, 0.001, 0.006, 0.012][level];
    for (let i = 0; i < a.position.count; i++) a.position.setXYZ(i, a.position.getX(i) + a.normal.getX(i) * up, a.position.getY(i) + a.normal.getY(i) * up, a.position.getZ(i) + a.normal.getZ(i) * up);   // fewer triangles cut corners: keep the scalp under them
    const w = new THREE.SkinnedMesh(o.geometry, hairMaterial(pack, it, p.hairColor, true)); w.name = "wisps"; w.bindMode = "attached"; w.skeleton = skeleton; w.frustumCulled = false; w.renderOrder = 2; o.add(w);
  }
  if (p.hat) cloth("hat", item("hat", p.hat), [], null);
  // eyes are wet balls: smooth round normals whatever the triangles do, and a sharp shine. Teeth share the picture
  const wet = new THREE.MeshStandardMaterial({ map: texture(pack, M.eyeColors[p.eyes] || M.eyeColors.brown), roughness: 0.07, envMapIntensity: 0.8 }), eyes = worn("eyes", item("eyes"), wet);
  // eyes sit in the shade of the lids, and irises are never as bright as a picture of one
  wet.onBeforeCompile = (s) => { s.fragmentShader = s.fragmentShader.replace("#include <map_fragment>", `#include <map_fragment>
  if ( vMapUv.x < 0.5 ) { vec2 e = vec2( vMapUv.x * 4.0 - 1.0, vMapUv.y * 2.0 - 1.0 ); diffuseColor.rgb *= mix( 0.42, 0.86, smoothstep( 0.42, -0.12, e.y ) ) * mix( 1.0, 0.62, smoothstep( 0.42, 0.85, abs( e.x ) ) );
    if ( length( e ) < 0.42 ) diffuseColor.rgb = mix( vec3( dot( diffuseColor.rgb, vec3( 0.3, 0.6, 0.1 ) ) ), diffuseColor.rgb, 0.72 ) * 0.8; }`); }; wet.customProgramCacheKey = () => "eye";
  if (eyes) { const g = eyes.geometry, q = g.attributes.position, nn = g.attributes.normal, c = ["eye_L", "eye_R"].map((n) => (n in R.index ? R.bones[R.index[n]].bindAt : null)); if (c[0]) for (let i = 0; i < q.count; i++) { const e = q.getX(i) > 0 ? c[0] : c[1], v = new THREE.Vector3(q.getX(i) - e[0], q.getY(i) - e[1], q.getZ(i) - e[2]).normalize(); nn.setXYZ(i, v.x, v.y, v.z); } }
  const bw = item("brows", p.brows), brow = new THREE.MeshStandardMaterial({ map: texture(pack, bw.tex.map), roughness: 0.8, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2 });
  if (p.browColor) brow.color.setRGB(...ratio(lin(p.browColor), bw.mean, 9)); worn("brows", bw, brow);
  const la = item("lashes"); worn("lashes", la, new THREE.MeshStandardMaterial({ map: texture(pack, la.tex.map), color: 0x222222, roughness: 0.8, transparent: true, depthWrite: false, side: THREE.DoubleSide }));
  worn("teeth", item("teeth"), wet);
  return { group, bones, byName: Object.fromEntries(bones.map((b) => [b.name, b])), skeleton, meshes, rig: R, V };
}
