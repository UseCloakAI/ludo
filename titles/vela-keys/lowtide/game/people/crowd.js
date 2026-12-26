/* People in the street, one draw each. Every picture they wear is a layer of one texture array, so they all share one
   material whatever they look like: what differs is in the geometry (which layer, and what each point is dyed).

   uv: the whole part of u is the layer, the rest is where on it. color: the dye, stored as sqrt(dye / 8). */
import * as THREE from "three";
import { picture } from "./look.js?v=dev";
import { GFX } from "../gfx/mode.js?v=dev";

// what each point is made of, in the colour's alpha, so High can light skin, hair, eyes and cloth differently. Eyes count up from 90: a number of their own each
export const KIND = { skin: 255, brows: 230, outfit: 204, hat: 179, hair: 153, eyes: 90, shoes: 51 };
export const CLOCK = { value: 0 };   // seconds, for blinking

const slots = new Map();   // picture -> { layer, x, y, w }
let stack = null, layers = 0, faces = null;
const FACE = [0.13, 0.355, 0.36];   // the part of a skin picture that's the face: left, top, width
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
  const nf = Object.keys(pack.meta.skins).length, F = 512, face = GFX.hd ? new Uint8Array(F * F * 4 * nf) : null, skins = new Set(Object.values(pack.meta.skins));
  const work = [...slots], c = document.createElement("canvas"); c.width = c.height = size; const x = c.getContext("2d", { willReadFrequently: true });
  const lane = async () => { for (let job; (job = work.pop());) {
    const [url, s] = job; if (url === "white") { const w = Math.round(s.w * size); for (let r = 0; r < w; r++) data.fill(255, (s.layer * size * size + (Math.round(s.y * size) + r) * size + Math.round(s.x * size)) * 4, (s.layer * size * size + (Math.round(s.y * size) + r) * size + Math.round(s.x * size) + w) * 4); continue; }
    const im = await picture(new URL(url, pack.base_url).href, 4096), w = Math.round(s.w * size), X = Math.round(s.x * size), Y = Math.round(s.y * size);
    x.clearRect(0, 0, w, w); x.imageSmoothingQuality = "high"; x.drawImage(im, 0, 0, w, w); const d = x.getImageData(0, 0, w, w).data;
    if (face && skins.has(url)) { const q = document.createElement("canvas"); q.width = q.height = F; const y = q.getContext("2d", { willReadFrequently: true }); y.imageSmoothingQuality = "high"; y.drawImage(im, FACE[0] * im.width, FACE[1] * im.height, FACE[2] * im.width, FACE[2] * im.height, 0, 0, F, F); face.set(y.getImageData(0, 0, F, F).data, s.layer * F * F * 4); }
    im.close();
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
  if (face) { faces = new THREE.DataArrayTexture(face, F, F, nf); faces.colorSpace = THREE.SRGBColorSpace; faces.generateMipmaps = true; faces.minFilter = THREE.LinearMipmapLinearFilter; faces.magFilter = THREE.LinearFilter; faces.anisotropy = 4; faces.needsUpdate = true; }
  return stack;
}

// on High an eye's colour is its lid's; everywhere it's drawn as a ball of its own
const EYES = "float kind = color.a * 255.0; vColor.a = 1.0; vEye = kind > 88.0 && kind < 120.0 ? 1.0 : 0.0; if ( vEye > 0.5 ) { vLid = vColor.rgb; vSeed = kind; vColor.rgb = vec3( 0.55 ); }";
// clothes are drawn as if they were a little nearer, so a thigh or an elbow just under the cloth never pokes through it
const OVER = "if ( color.a * 255.0 > 200.0 && color.a * 255.0 < 208.0 ) { vec4 nr = projectionMatrix * vec4( mvPosition.xyz * ( 1.0 - 0.035 / max( 0.2, length( mvPosition.xyz ) ) ), 1.0 ); gl_Position.z = nr.z / nr.w * gl_Position.w; }";
// a class, not a patched material: copies made for scorched bodies and people in cars have to work too
export class CrowdMaterial extends THREE.MeshLambertMaterial {
  constructor(o) { super({ vertexColors: true, side: THREE.DoubleSide, alphaTest: 0.4, ...o }); }
  customProgramCacheKey() { return "crowd"; }
  onBeforeCompile(s) {
    s.uniforms.stack = { value: stack };
    s.vertexShader = s.vertexShader.replace("#include <common>", "#include <common>\nvarying highp vec2 vPic; flat varying float vLayer; flat varying float vEye, vSeed; flat varying vec3 vLid; ").replace("#include <color_vertex>", `vColor = color; vColor.rgb = color.rgb * color.rgb * ${DYE}.0; vLayer = floor( uv.x ); vPic = vec2( fract( uv.x ), uv.y ); ${EYES}`).replace("#include <project_vertex>", "#include <project_vertex>\n" + OVER);
    s.fragmentShader = s.fragmentShader.replace("#include <common>", "#include <common>\nvarying highp vec2 vPic; flat varying float vLayer; uniform mediump sampler2DArray stack;")
      .replace("#include <map_fragment>", "diffuseColor *= texture( stack, vec3( vPic, vLayer ) );");
  }
}

/* High: the same mesh and the same one material, but skin lets a little light in and has a sheen, hair shines in a band across the strands, eyes
   are wet, look about and blink, and cloth is matt with the relief its picture shows. */
const light = THREE.ShaderChunk.lights_physical_pars_fragment.replace("reflectedLight.directDiffuse += irradiance * BRDF_Lambert( material.diffuseColor );", `
  vec3 soft = vec3( 0.34, 0.13, 0.08 ) * isSkin; reflectedLight.directDiffuse += clamp( ( vec3( dot( geometryNormal, directLight.direction ) ) + soft ) / ( 1.0 + soft ), 0.0, 1.0 ) * directLight.color * BRDF_Lambert( material.diffuseColor );`)
  .replace("reflectedLight.directSpecular += irradiance * BRDF_GGX( directLight.direction, geometryViewDir, geometryNormal, material );", `
  if ( isHair > 0.5 ) { vec3 strand = normalize( vStrand - geometryNormal * dot( vStrand, geometryNormal ) ), hv = normalize( directLight.direction + geometryViewDir );
    float a1 = dot( normalize( strand + geometryNormal * ( 0.12 + lock ) ), hv ), a2 = dot( normalize( strand - geometryNormal * ( 0.16 - lock ) ), hv ), lit = smoothstep( -0.2, 0.6, dot( geometryNormal, directLight.direction ) );
    reflectedLight.directSpecular += directLight.color * lit * ( pow( max( 0.0, 1.0 - a1 * a1 ), 70.0 ) * 0.03 + material.diffuseColor * pow( max( 0.0, 1.0 - a2 * a2 ), 16.0 ) * 0.24 ); }
  else reflectedLight.directSpecular += irradiance * BRDF_GGX( directLight.direction, geometryViewDir, geometryNormal, material );`);
export class CrowdMaterialHD extends THREE.MeshStandardMaterial {
  constructor(o) { super({ vertexColors: true, side: THREE.DoubleSide, alphaTest: 0.4, roughness: 1, metalness: 0, ...o }); let l = null; Object.defineProperty(this.userData, "lite", { enumerable: false, configurable: true, set(v) { l = v; }, get: () => { if (!l) { l = new CrowdMaterial(); Object.defineProperty(l.userData, "hi", { enumerable: false, value: this }); } return l; } }); }
  customProgramCacheKey() { return "crowd-hd"; }
  onBeforeCompile(s) {
    Object.assign(s.uniforms, { stack: { value: stack }, faces: { value: faces }, clock: CLOCK });
    s.vertexShader = s.vertexShader.replace("#include <common>", "#include <common>\nvarying highp vec2 vPic; flat varying float vLayer; flat varying float vEye, vSeed; flat varying vec3 vLid; varying float vKind; varying vec3 vStrand;")
      .replace("#include <color_vertex>", `vColor = color; vColor.rgb = color.rgb * color.rgb * ${DYE}.0; vLayer = floor( uv.x ); vPic = vec2( fract( uv.x ), uv.y ); vKind = color.a * 255.0; ${EYES}`)
      .replace("#include <project_vertex>", "#include <project_vertex>\nvStrand = normalize( ( modelViewMatrix * vec4( 0.0, 1.0, 0.0, 0.0 ) ).xyz );\n" + OVER);
    s.fragmentShader = s.fragmentShader.replace("#include <common>", `#include <common>
      varying highp vec2 vPic; flat varying float vLayer; flat varying float vEye, vSeed; flat varying vec3 vLid; varying float vKind; varying vec3 vStrand; uniform mediump sampler2DArray stack, faces; uniform float clock;
      float isSkin = 0.0, isHair = 0.0, lock = 0.0, relief = 0.0, rough = 0.9, shut = 0.0;
      float hsh( float n ) { return fract( sin( n * 12.9898 ) * 43758.5453 ); }`)
      .replace("#include <map_fragment>", `
      vec4 tx = texture( stack, vec3( vPic, vLayer ) ); isSkin = step( 242.0, vKind ); isHair = step( 141.0, vKind ) * step( vKind, 166.0 ) * ( 1.0 - vEye );
      if ( vEye > 0.5 ) {
        // a glance somewhere else every second or two, and a blink every few
        float t = clock * 0.62 + vSeed * 3.7, n = floor( t ), k = smoothstep( 0.0, 0.05, fract( t ) ); vec2 g0 = vec2( hsh( n - 1.0 + vSeed ), hsh( n + 6.0 + vSeed ) ), g1 = vec2( hsh( n + vSeed ), hsh( n + 7.0 + vSeed ) ); vec2 look = ( mix( g0, g1, k ) - 0.5 ) * vec2( 0.3, 0.14 );
        vec2 cell = floor( vPic * 4.0 ), l = ( vPic * 4.0 - cell - 0.012 ) / 0.976; vec2 e = vec2( l.x * 4.0 - 1.0, l.y * 2.0 - 1.0 );
        if ( l.x < 0.5 ) {
          vec2 q = e - look * smoothstep( 1.0, 0.55, length( e ) ); tx = texture( stack, vec3( ( cell + vec2( ( q.x + 1.0 ) * 0.25, ( q.y + 1.0 ) * 0.5 ) * 0.976 + 0.012 ) * 0.25, vLayer ) );
          if ( length( q ) < 0.42 ) tx.rgb = mix( vec3( dot( tx.rgb, vec3( 0.3, 0.6, 0.1 ) ) ), tx.rgb, 0.7 ) * 0.8;
          tx.rgb *= mix( 0.34, 1.35, smoothstep( 0.42, -0.12, e.y ) ) * mix( 1.0, 0.62, smoothstep( 0.42, 0.85, abs( e.x ) ) );
          float b = clock * 0.27 + vSeed * 0.61, w = fract( b ) / 0.27; shut = smoothstep( 0.0, 0.07, w ) * ( 1.0 - smoothstep( 0.1, 0.2, w ) ); float lid = mix( 0.62, -0.62, shut ) - 0.12 * e.x * e.x;
          float cover = smoothstep( lid - 0.05, lid + 0.05, e.y ) * step( 0.02, shut ); shut = cover;
        }
        rough = mix( 0.09, 0.55, shut );
        diffuseColor.rgb = mix( tx.rgb * vColor.rgb, mix( vLid, dot( vLid, vec3( 0.3, 0.6, 0.1 ) ) * vec3( 1.25, 0.93, 0.77 ), 0.34 ) * ( 0.6 - 0.25 * smoothstep( 0.1, 0.0, abs( e.y + 0.55 ) ) ), shut );
      } else {
        if ( isSkin > 0.5 ) {
          vec2 f = ( vPic - vec2( ${FACE[0]}, ${FACE[1]} ) ) / ${FACE[2]}, m = smoothstep( vec2( 0.0 ), vec2( 0.05 ), f ) * smoothstep( vec2( 1.0 ), vec2( 0.95 ), f ); vec3 fine = texture( faces, vec3( f, vLayer ) ).rgb; tx.rgb = mix( tx.rgb, fine, m.x * m.y );
        }
        diffuseColor *= tx; relief = dot( tx.rgb, vec3( 0.3, 0.6, 0.1 ) );
        rough = isSkin > 0.5 ? 0.6 - 0.35 * relief : isHair > 0.5 ? 0.75 : vKind < 70.0 ? 0.5 : 0.93; lock = isHair * clamp( relief - 0.2, -0.2, 0.2 ) * 0.25;
      }`)
      // (the colour is already in: only the eyes and the picture had to be mixed by hand)
      .replace("#include <color_fragment>", "if ( vEye < 0.5 ) diffuseColor.rgb *= vColor.rgb; if ( isSkin > 0.5 ) { float y = dot( diffuseColor.rgb, vec3( 0.3, 0.6, 0.1 ) ); diffuseColor.rgb = mix( diffuseColor.rgb, y * vec3( 1.25, 0.93, 0.77 ), 0.34 ); }")
      .replace("#include <roughnessmap_fragment>", "float roughnessFactor = rough;")
      .replace("#include <normal_fragment_maps>", `if ( vEye < 0.5 ) {
        // the picture's own light and dark as a surface: creases, seams, pores
        vec3 px = dFdx( - vViewPosition ), py = dFdy( - vViewPosition ); vec3 r1 = cross( py, normal ), r2 = cross( normal, px ); float det = dot( px, r1 ) * faceDirection, amt = isSkin > 0.5 ? 0.0016 : isHair > 0.5 ? 0.002 : 0.012;
        vec2 dh = clamp( vec2( dFdx( relief ), dFdy( relief ) ), -0.1, 0.1 ) * amt * clamp( 1.6 - vViewPosition.z * 0.12, 0.0, 1.0 ); vec3 grad = sign( det ) * ( dh.x * r1 + dh.y * r2 ); normal = normalize( abs( det ) * normal - grad );
      }`)
      // cloth and hair hardly mirror anything, and skin less than plastic does
      .replace("#include <lights_physical_fragment>", "#include <lights_physical_fragment>\n material.specularColor *= vEye > 0.5 ? 0.45 : isSkin > 0.5 ? 0.7 : isHair > 0.5 ? 0.3 : vKind < 70.0 ? 0.8 : 0.22;")
      .replace("#include <lights_physical_pars_fragment>", light);
  }
}
let shared = null; export const crowdMaterial = () => shared ||= GFX.hd ? new CrowdMaterialHD() : new CrowdMaterial();
