/* High's palms, street trees and shrubs: real frond and leaf cut-outs, enough
   of them to have volume, lit through from behind the way leaves are. */
import * as THREE from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import { seeded } from "../../lge/runtime.js?v=dev";
import { breeze } from "../city/garden.js?v=dev";

let atlas = null;
export async function loadLeaves() {
  atlas = await new THREE.TextureLoader().loadAsync(new URL("../../assets/foliage/leaves.webp", import.meta.url).href);
  atlas.colorSpace = THREE.SRGBColorSpace; atlas.anisotropy = 4; atlas.userData.smoothTerrain = true;
}

let mats = {};
export function leafMaterial(palm) {
  if (mats[palm]) return mats[palm];
  const m = new THREE.MeshLambertMaterial({ map: atlas, alphaTest: .42, alphaToCoverage: true, side: THREE.DoubleSide });
  m.onBeforeCompile = (s) => {
    s.uniforms.uBreeze = breeze;
    s.vertexShader = "uniform vec2 uBreeze; varying float vDeep; attribute float aDeep;\n" + s.vertexShader.replace("#include <begin_vertex>", `
      #include <begin_vertex>
      vDeep=aDeep;
      #ifdef USE_INSTANCING
        float phase=dot(instanceMatrix[3].xz,vec2(.19,.34))+uBreeze.x*1.73;
        ${palm ? `float reach=clamp(length(position.xz)*.25,0.,1.); reach*=reach*step(8.,position.y);
        transformed.x+=uBreeze.y*(sin(phase+position.z*.8)+.45*sin(phase*1.59+position.x))*1.7*reach;
        transformed.y+=uBreeze.y*sin(phase*1.9+position.x*1.3+position.z*2.1)*1.3*reach;`
      : `transformed.xz+=uBreeze.y*vec2(sin(phase+position.y*.9+position.x),cos(phase*.83+position.z*1.2))*.5*smoothstep(1.,6.,position.y);
        transformed+=normal*uBreeze.y*.25*sin(phase*3.1+position.x*5.+position.y*4.);`}
      #endif`);
    s.fragmentShader = "varying float vDeep;\n" + s.fragmentShader
      .replace("#include <map_fragment>", `#include <map_fragment>
        // keep thin leaves from dissolving in the mips
        { vec2 tx=vMapUv*1024.; float lod=.5*log2(max(dot(dFdx(tx),dFdx(tx)),dot(dFdy(tx),dFdy(tx)))+1e-4); diffuseColor.a*=1.+max(0.,lod)*.32; }`)
      .replace("#include <normal_fragment_begin>", THREE.ShaderChunk.normal_fragment_begin.replace("normal *= faceDirection;", ""))
      .replace("#include <aomap_fragment>", `
        #if NUM_DIR_LIGHTS > 0
        { vec3 sl=directionalLights[0].direction; float back=max(0.,dot(-normal,sl))*.6+.25*pow(max(0.,dot(-geometryViewDir,sl)),4.);
          reflectedLight.directDiffuse+=directionalLights[0].color*sunSeen*back*diffuseColor.rgb*vec3(1.25,1.3,.45)*.42*RECIPROCAL_PI*(.4+.6*vDeep);
          vec3 hv=normalize(sl+geometryViewDir); reflectedLight.directDiffuse+=directionalLights[0].color*sunSeen*pow(max(0.,dot(normal,hv)),18.)*.035; }
        #endif
        reflectedLight.indirectDiffuse*=mix(.28,1.05,vDeep); reflectedLight.directDiffuse*=mix(.55,1.,vDeep);`);
  };
  m.customProgramCacheKey = () => palm ? "hd-frond" : "hd-leaf";
  return mats[palm] = m;
}

const withDeep = (g, f) => { const p = g.attributes.position, a = new Float32Array(p.count); for (let i = 0; i < p.count; i++) a[i] = f(p.getX(i), p.getY(i), p.getZ(i)); g.setAttribute("aDeep", new THREE.BufferAttribute(a, 1)); return g; };

export function palmCrown(seed = 11, top = [.9, 9, 0]) {
  const r = seeded(seed), fronds = [], N = 24;
  for (let f = 0; f < N; f++) {
    const young = f / N, lift = 1.15 - young * 1.75 + (r() - .5) * .2, L = 3.5 + r() * .8 - (young > .85 ? .7 : 0), W = 1.16;
    const g = new THREE.PlaneGeometry(W * 2, 1, 2, 9), p = g.attributes.position, uv = g.attributes.uv, n = g.attributes.normal;
    let y = 0, z = 0, a = lift;
    const line = []; for (let i = 0; i <= 9; i++) { line.push([z, y, a]); z += Math.cos(a) * L / 9; y += Math.sin(a) * L / 9; a -= .125 + .055 * i * (.7 + r() * .3); }
    for (let k = 0; k < p.count; k++) {
      const col = k % 3 - 1, row = 9 - Math.floor(k / 3), [zz, yy, aa] = line[row], fold = .34 - .5 * row / 9;
      // leaflets hang either side of the rib
      p.setXYZ(k, col * W * .9, yy + Math.abs(col) * fold * W * .8 * Math.cos(aa), zz - Math.abs(col) * fold * W * .4 * Math.sin(aa));
      uv.setXY(k, .25 + col * .235, row / 9 * .985);
      const nn = new THREE.Vector3(col * .55, 1.1, -.25 - Math.sin(aa) * .5).normalize(); n.setXYZ(k, nn.x, nn.y, nn.z);
    }
    g.rotateZ((r() - .5) * .5).rotateY(f * 2.39996 + r() * .25).translate(...top);
    fronds.push(withDeep(g, () => .45 + .55 * (1 - young) + .1 * r()));
  }
  return mergeGeometries(fronds);
}
export function palmTrunk() {
  const g = new THREE.CylinderGeometry(.15, .2, 9.1, 12, 26).translate(0, 4.55, 0), p = g.attributes.position;
  for (let k = 0; k < p.count; k++) {
    const y = p.getY(k), t = y / 9, flare = 1 + 1.15 * Math.exp(-y * 1.9) + .5 * Math.exp(-(9.1 - y) * 2.6), ring = 1 + .035 * Math.sin(y * 21);
    p.setX(k, p.getX(k) * flare * ring + t * t * .9); p.setZ(k, p.getZ(k) * flare * ring);
  }
  g.computeVertexNormals(); return g;
}

// A canopy is a few overlapping lobes, each shingled with branch cards.
export function treeCrown(seed = 5) {
  const r = seeded(seed), cards = [], lobes = [[0, 4.7, 0, 1.9], [1.25, 4.2, .5, 1.45], [-1.1, 4.1, .7, 1.4], [.2, 4.05, -1.25, 1.45], [-.5, 5.6, -.2, 1.25], [.7, 3.6, 1.2, 1.05], [-1.2, 3.7, -.8, 1.05]];
  for (const [cx, cy, cz, R] of lobes) {
    const n = Math.round(R * R * 7);
    for (let i = 0; i < n; i++) {
      const u = 1 - 2 * (i + .5) / n, a = i * 2.39996 + r(), s = Math.sqrt(1 - u * u), rad = R * (.62 + .3 * r());
      const d = new THREE.Vector3(Math.cos(a) * s, u, Math.sin(a) * s), g = new THREE.PlaneGeometry(1.65, 1.5).translate(0, .28, 0), v = r() < .5 ? 0 : .5;
      const uv = g.attributes.uv; for (let k = 0; k < 4; k++) uv.setXY(k, .502 + uv.getX(k) * .496, v + .002 + uv.getY(k) * .496);
      g.rotateZ((r() - .5) * 2.6).rotateX(-1.1 + r() * 1.1);
      const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, .5, .87).normalize(), d); g.applyQuaternion(q).translate(cx + d.x * rad, cy + d.y * rad * .82, cz + d.z * rad);
      const nm = g.attributes.normal, p = g.attributes.position;
      for (let k = 0; k < 4; k++) { const w = new THREE.Vector3(p.getX(k) - cx * .5, (p.getY(k) - 3.9) * .95 + .35, p.getZ(k) - cz * .5).normalize(); nm.setXYZ(k, w.x, w.y, w.z); }
      cards.push(withDeep(g, (x, y, z) => Math.min(1, Math.max(.12, (Math.hypot(x, (y - 4.5) * 1.1, z) - .7) / 1.9 * .75 + (y - 3) * .1))));
    }
  }
  return mergeGeometries(cards);
}
export function treeTrunk(seed = 3) {
  const r = seeded(seed), parts = [], limb = (x, y, z, a, tilt, L, r0, r1) => {
    const g = new THREE.CylinderGeometry(r1, r0, L, 8, 3).translate(0, L / 2, 0), p = g.attributes.position; for (let k = 0; k < p.count; k++) { const t = p.getY(k) / L; p.setX(k, p.getX(k) + Math.sin(t * 3 + a) * .07 * L * .3); }
    parts.push(g.rotateZ(tilt).rotateY(a).translate(x, y, z)); };
  limb(0, -.1, 0, 0, 0, 2.7, .2, .13); parts[0].translate(0, 0, 0);
  for (let i = 0; i < 6; i++) limb(0, 1.9 + i * .13, 0, i * 1.05 + r() * .4, .45 + r() * .4, 2.1 + r() * .7, .085, .03);
  const p = parts[0].attributes.position; for (let k = 0; k < p.count; k++) { const f = 1 + 1.3 * Math.exp(-(p.getY(k) + .1) * 4); p.setX(k, p.getX(k) * f); p.setZ(k, p.getZ(k) * f); }
  const g = mergeGeometries(parts); g.computeVertexNormals(); return g;
}
export function shrubCrown() {
  const r = seeded(9), cards = [];
  for (let i = 0; i < 20; i++) {
    const a = i * 2.39996, u = .15 + .85 * (i / 20), g = new THREE.PlaneGeometry(.95, .85).translate(0, .32, 0), uv = g.attributes.uv, v = i % 2 ? 0 : .5;
    for (let k = 0; k < 4; k++) uv.setXY(k, .502 + uv.getX(k) * .496, v + .002 + uv.getY(k) * .496);
    g.rotateX(.95 * u * (.7 + r() * .5)).rotateY(a).translate(Math.sin(a) * .18 * u, .02, Math.cos(a) * .18 * u);
    const p = g.attributes.position, n = g.attributes.normal; for (let k = 0; k < 4; k++) { const w = new THREE.Vector3(p.getX(k), p.getY(k) + .1, p.getZ(k)).normalize(); n.setXYZ(k, w.x, w.y, w.z); }
    cards.push(withDeep(g, (x, y) => Math.min(1, .25 + y * .9)));
  }
  return mergeGeometries(cards);
}
