/* Z-fight scanner. Builds the real city (and every interior kind), then renders an ID buffer
   (mesh, triangle, instance, view depth) from many viewpoints and depth-peels a second layer.
   A pixel where the nearest two DIFFERENT, near-parallel triangles are closer together than the
   depth buffer can separate at that distance is a z-fight. Pairs are verified on the CPU
   (real 2D overlap in their plane, so shared edges/seams are ignored) and reported with
   world position, material colour/texture and owning object.

   Driven by tools/zfight/run.js (Playwright). See CLAUDE.md "Z-fighting / coplanar surfaces". */
import * as THREE from "three";
import { buildWorld } from "../../game/world.js?v=dev";
import { Interiors } from "../../game/interiors.js?v=dev";
import { HomeLife } from "../../game/homelife.js?v=dev";
import { MODELS, buildModel, bodyMaterial, glassMaterial, wheelGeometry, wheelMaterial } from "../../game/carmodels.js?v=dev";

// tag every material with the game source line that created it (for readable reports)
Error.stackTraceLimit = 30;
const _sv = THREE.Material.prototype.setValues;
THREE.Material.prototype.setValues = function (v) {
  if (!this.userData.born) {
    const st = (new Error().stack || "").split("\n").map((l) => l.match(/game\/([\w/]+\.js)[^:]*:(\d+)/)).filter(Boolean);
    const f = st.filter((m) => !/ps1\.js/.test(m[1])).slice(0, 2); if (f.length) this.userData.born = f.map((m) => m[1] + ":" + m[2]).join("<");
  }
  return _sv.call(this, v);
};
const W = 400, H = 225, DEPTH_BITS = 24;
const renderer = new THREE.WebGLRenderer({ antialias: false });
renderer.setSize(W, H); renderer.setPixelRatio(1); document.body.appendChild(renderer.domElement);
const mkRT = () => new THREE.WebGLRenderTarget(W, H, { type: THREE.FloatType, format: THREE.RGBAFormat, minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter, depthBuffer: true });
const rt1 = mkRT(), rt2 = mkRT();
const buf1 = new Float32Array(W * H * 4), buf2 = new Float32Array(W * H * 4);

const VS = `
attribute float triId;
flat varying float vTri; flat varying float vInst; varying float vZ; varying vec2 vUv;
uniform mat3 uvT;
void main(){
  vTri = triId; vec4 p = vec4(position, 1.0);
#ifdef USE_INSTANCING
  p = instanceMatrix * p; vInst = float(gl_InstanceID);
#else
  vInst = 0.0;
#endif
  vUv = (uvT * vec3(uv, 1.0)).xy;
  vec4 mv = modelViewMatrix * p; vZ = -mv.z; gl_Position = projectionMatrix * mv;
}`;
const FS = `
flat varying float vTri; flat varying float vInst; varying float vZ; varying vec2 vUv;
uniform float meshId; uniform float aTest; uniform sampler2D amap; uniform float peel; uniform sampler2D first; uniform vec2 res;
void main(){
  if (aTest > 0.0 && texture2D(amap, vUv).a < aTest) discard;
  if (peel > 0.5) {
    vec4 f = texture2D(first, gl_FragCoord.xy / res);
    if (f.x == meshId && f.y == vTri && f.z == vInst) discard;
  }
  gl_FragColor = vec4(meshId, vTri, vInst, vZ);
}`;

const registry = [];   // id -> { obj, geoNI (world-less triangles), label }
const proxies = new THREE.Scene();
const dummyTex = new THREE.DataTexture(new Uint8Array([255, 255, 255, 255]), 1, 1); dummyTex.needsUpdate = true;

function describe(obj, mat) {
  const path = []; let o = obj; while (o && path.length < 4) { if (o.name) path.push(o.name); o = o.parent; }
  const col = mat.color ? "#" + mat.color.getHexString() : "";
  const tex = mat.map ? (mat.map.name || (mat.map.image && mat.map.image.width ? `tex${mat.map.image.width}x${mat.map.image.height}` : "tex")) : "";
  const po = mat.polygonOffset ? `po(${mat.polygonOffsetFactor},${mat.polygonOffsetUnits})` : "";
  return [mat.userData.born || "", obj.type, path.join("<"), mat.name, mat.type, col, tex, po, mat.transparent ? "transp" : "", mat.depthWrite === false ? "noDW" : "", mat.side === THREE.DoubleSide ? "2side" : ""].filter(Boolean).join(" ");
}

function proxyFor(obj, mat, start, count) {
  let g = obj.geometry; if (!g || !g.attributes.position) return;
  const ni = g.index ? g.toNonIndexed() : g;
  const pos = ni.attributes.position, uv = ni.attributes.uv;
  const t0 = Math.floor(start / 3), t1 = Math.min(pos.count / 3, Math.floor((start + count) / 3));
  const n = t1 - t0; if (n <= 0) return;
  const P = new Float32Array(n * 9), U = new Float32Array(n * 6), T = new Float32Array(n * 3);
  for (let t = 0; t < n; t++) for (let k = 0; k < 3; k++) {
    const s = (t0 + t) * 3 + k, d = t * 3 + k;
    P[d * 3] = pos.getX(s); P[d * 3 + 1] = pos.getY(s); P[d * 3 + 2] = pos.getZ(s);
    if (uv) { U[d * 2] = uv.getX(s); U[d * 2 + 1] = uv.getY(s); }
    T[d] = t;
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.BufferAttribute(P, 3));
  geo.setAttribute("uv", new THREE.BufferAttribute(U, 2));
  geo.setAttribute("triId", new THREE.BufferAttribute(T, 1));
  const id = registry.length + 1;
  const useA = (mat.alphaTest > 0 || (mat.transparent && mat.map)) && mat.map;
  const m = new THREE.ShaderMaterial({
    vertexShader: VS, fragmentShader: FS, side: mat.side,
    polygonOffset: !!mat.polygonOffset, polygonOffsetFactor: mat.polygonOffsetFactor || 0, polygonOffsetUnits: mat.polygonOffsetUnits || 0,
    uniforms: {
      meshId: { value: id }, aTest: { value: useA ? Math.max(0.3, mat.alphaTest || 0) : 0 }, amap: { value: useA ? mat.map : dummyTex },
      uvT: { value: useA ? (mat.map.updateMatrix(), mat.map.matrix.clone()) : new THREE.Matrix3() },
      peel: { value: 0 }, first: { value: rt1.texture }, res: { value: new THREE.Vector2(W, H) }
    }
  });
  const px = obj.isInstancedMesh ? new THREE.InstancedMesh(geo, m, obj.count) : new THREE.Mesh(geo, m);
  if (obj.isInstancedMesh) { px.instanceMatrix = obj.instanceMatrix; px.count = obj.count; }
  px.matrixAutoUpdate = false; px.matrix.copy(obj.matrixWorld); px.matrixWorld.copy(obj.matrixWorld); px.frustumCulled = false;
  px.userData.src = obj;
  proxies.add(px);
  registry.push({ obj, mat, P, n, label: describe(obj, mat), world: obj.matrixWorld.clone() });
}

function shownInTree(o) { for (; o; o = o.parent) if (!o.visible) return false; return true; }
function collect(root, filter) {
  root.updateMatrixWorld(true);
  root.traverse((o) => {
    if (!(o.isMesh) || o.isSkinnedMesh || !shownInTree(o)) return;
    if (filter && !filter(o)) return;
    const mats = Array.isArray(o.material) ? o.material : [o.material];
    const ok = (m) => m && m.visible !== false && m.depthTest !== false && m.colorWrite !== false && !(m.transparent && m.opacity === 0) && m.blending !== THREE.AdditiveBlending;
    const g = o.geometry, cnt = g.index ? g.index.count : g.attributes.position.count;
    if (Array.isArray(o.material) && g.groups.length) { for (const gr of g.groups) { const m = o.material[gr.materialIndex]; if (ok(m)) proxyFor(o, m, gr.start, Math.min(gr.count, cnt - gr.start)); } }
    else if (ok(mats[0])) { const dr = g.drawRange; proxyFor(o, mats[0], dr.start, Math.min(dr.count, cnt - dr.start)); }
  });
}
function clearProxies() { for (const p of [...proxies.children]) { p.geometry.dispose(); p.material.dispose(); proxies.remove(p); } registry.length = 0; }

/* ---------- one view ---------- */
const pairs = new Map(), _v = new THREE.Vector3(), _fwd = new THREE.Vector3();
const cam = new THREE.PerspectiveCamera(70, W / H, 0.2, 2200);
function setPeel(v) { for (const p of proxies.children) { p.material.uniforms.peel.value = v; p.material.uniforms.first.value = v ? rt1.texture : dummyTex; } }
function shoot(pos, yaw, pitch, tag) {
  cam.position.copy(pos); cam.rotation.set(pitch, yaw, 0, "YXZ"); cam.updateMatrixWorld(); cam.updateProjectionMatrix();
  setPeel(0); renderer.setRenderTarget(rt1); renderer.setClearColor(0x000000, 0); renderer.clear(); renderer.render(proxies, cam);
  renderer.readRenderTargetPixels(rt1, 0, 0, W, H, buf1);
  setPeel(1); renderer.setRenderTarget(rt2); renderer.clear(); renderer.render(proxies, cam);
  renderer.readRenderTargetPixels(rt2, 0, 0, W, H, buf2);
  renderer.setRenderTarget(null);
  const n = cam.near, scale = 1 / (n * Math.pow(2, DEPTH_BITS)); cam.getWorldDirection(_fwd);
  for (let i = 0; i < W * H; i++) {
    const a = i * 4; if (!buf1[a] || !buf2[a]) continue;
    const z1 = buf1[a + 3], z2 = buf2[a + 3];
    const step = z1 * z1 * scale;                 // depth-buffer resolution at this distance
    const tol = Math.max(step * 4, z1 * 2e-5);    // + rasteriser interpolation slack
    if (Math.abs(z2 - z1) > tol) continue;
    const k1 = buf1[a] + ":" + buf1[a + 1] + ":" + buf1[a + 2], k2 = buf2[a] + ":" + buf2[a + 1] + ":" + buf2[a + 2];
    const key = k1 < k2 ? k1 + "|" + k2 : k2 + "|" + k1;
    let e = pairs.get(key); if (!e) pairs.set(key, e = { px: 0, tags: new Set(), zmin: 1e9, pts: [] });
    e.px++; if (e.tags.size < 4) e.tags.add(tag); e.zmin = Math.min(e.zmin, z1);
    if (e.pts.length < 24 && (e.px % 3 === 1 || e.px < 8)) {   // world point of this pixel, to reject seam pixels later
      const px = i % W, py = (i / W) | 0;
      _v.set((px + 0.5) / W * 2 - 1, (py + 0.5) / H * 2 - 1, 0.5).unproject(cam).sub(cam.position).normalize();
      const k = z1 / _v.dot(_fwd); e.pts.push(cam.position.clone().addScaledVector(_v, k));
    }
  }
}

/* ---------- CPU verification ---------- */
const _m = new THREE.Matrix4();
function tri(rec, t, inst) {
  const M = rec.world.clone();
  if (rec.obj.isInstancedMesh) { rec.obj.getMatrixAt(inst, _m); M.multiply(_m); }
  const v = []; for (let k = 0; k < 3; k++) v.push(new THREE.Vector3(rec.P[t * 9 + k * 3], rec.P[t * 9 + k * 3 + 1], rec.P[t * 9 + k * 3 + 2]).applyMatrix4(M));
  return v;
}
function overlapArea(A, B, nrm) {
  // project both onto the plane of A, clip B by A (Sutherland-Hodgman), return area
  const ax = Math.abs(nrm.x), ay = Math.abs(nrm.y), az = Math.abs(nrm.z);
  const pr = ax > ay && ax > az ? (v) => [v.y, v.z] : ay > az ? (v) => [v.x, v.z] : (v) => [v.x, v.y];
  const a = A.map(pr), b = B.map(pr);
  const area = (p) => { let s = 0; for (let i = 0; i < p.length; i++) { const q = p[i], r = p[(i + 1) % p.length]; s += q[0] * r[1] - r[0] * q[1]; } return s / 2; };
  if (area(a) < 0) a.reverse(); let poly = area(b) < 0 ? b.slice().reverse() : b;
  for (let i = 0; i < 3 && poly.length; i++) {
    const p = a[i], q = a[(i + 1) % 3], out = [];
    const side = (v) => (q[0] - p[0]) * (v[1] - p[1]) - (q[1] - p[1]) * (v[0] - p[0]);
    for (let j = 0; j < poly.length; j++) {
      const c = poly[j], d = poly[(j + 1) % poly.length], sc = side(c), sd = side(d);
      if (sc >= 0) out.push(c);
      if ((sc >= 0) !== (sd >= 0)) { const t = sc / (sc - sd); out.push([c[0] + (d[0] - c[0]) * t, c[1] + (d[1] - c[1]) * t]); }
    }
    poly = out;
  }
  const pa = poly.length >= 3 ? Math.abs(area(poly)) : 0;
  const s = Math.max(ax, ay, az); return pa / s;   // undo projection shrink
}
function inTri(p, T, n, m) {   // p inside triangle T (in its plane) by at least m metres
  for (let i = 0; i < 3; i++) {
    const a = T[i], b = T[(i + 1) % 3], c = T[(i + 2) % 3];
    const e = new THREE.Vector3().subVectors(b, a), inw = new THREE.Vector3().crossVectors(n, e).normalize();
    if (inw.dot(new THREE.Vector3().subVectors(c, a)) < 0) inw.negate();
    if (inw.dot(new THREE.Vector3().subVectors(p, a)) < m) return false;
  }
  return true;
}
function report(scope) {
  const out = [];
  for (const [key, e] of pairs) {
    if (e.px < 3) continue;
    const [k1, k2] = key.split("|").map((k) => k.split(":").map(Number));
    const r1 = registry[k1[0] - 1], r2 = registry[k2[0] - 1]; if (!r1 || !r2) continue;
    const po = (m) => (m.polygonOffset ? (m.polygonOffsetFactor || 0) * 1000 + (m.polygonOffsetUnits || 0) : 0);
    if (po(r1.mat) !== po(r2.mat)) continue;                              // polygonOffset already orders them
    const A = tri(r1, k1[1], k1[2]), B = tri(r2, k2[1], k2[2]);
    const n1 = new THREE.Vector3().subVectors(A[1], A[0]).cross(new THREE.Vector3().subVectors(A[2], A[0])).normalize();
    const n2 = new THREE.Vector3().subVectors(B[1], B[0]).cross(new THREE.Vector3().subVectors(B[2], B[0])).normalize();
    const dot = n1.dot(n2); if (Math.abs(dot) < 0.985) continue;         // intersecting, not layered
    const gap = Math.abs(n1.dot(B[0]) - n1.dot(A[0]));
    const ov = overlapArea(A, B, n1); if (ov < 2e-4) continue;           // seam / shared edge only
    const inside = e.pts.filter((p) => inTri(p, A, n1, 0.004) && inTri(p, B, n2, 0.004)).length;
    if (inside < 2) continue;                                            // only seam pixels on a shared border
    const c = new THREE.Vector3(); for (const v of [...A, ...B]) c.add(v); c.multiplyScalar(1 / 6);
    out.push({ scope, px: e.px, inside, gap: +gap.toFixed(4), ov: +ov.toFixed(4), zmin: +e.zmin.toFixed(1), dot: +dot.toFixed(3),
      at: [+c.x.toFixed(2), +c.y.toFixed(2), +c.z.toFixed(2)], n: [+n1.x.toFixed(2), +n1.y.toFixed(2), +n1.z.toFixed(2)],
      a: r1.label, b: r2.label, ta: A.map((v) => v.toArray().map((x) => +x.toFixed(3))), tb: B.map((v) => v.toArray().map((x) => +x.toFixed(3))), tags: [...e.tags] });
  }
  pairs.clear();
  return out;
}

/* ---------- drive ---------- */
const scene = new THREE.Scene();
const tick = () => new Promise((r) => setTimeout(r, 0));
window.ZF = { ready: false };
(async () => {
  const world = await buildWorld(scene, {});
  window.ZF.world = world; window.ZF.scene = scene;
  window.ZF.ready = true;

  window.ZF.exterior = async ({ step = 48, heights = [1.7, 7], yaws = 4, aerial = true, limit = 1e9, only = null } = {}) => {
    clearProxies(); collect(scene); let tris = 0; for (const r of registry) tris += r.n * (r.obj.isInstancedMesh ? r.obj.count : 1);
    cam.near = 0.2; cam.far = 2200;
    const pts = [];
    for (const e of world.map.roads) {
      const p = e.pts; let acc = step;
      for (let i = 1; i < p.length; i++) {
        const ax = p[i - 1].x ?? p[i - 1][0], az = p[i - 1].z ?? p[i - 1][1], bx = p[i].x ?? p[i][0], bz = p[i].z ?? p[i][1];
        const L = Math.hypot(bx - ax, bz - az);
        for (let s = 0; s < L; s += 1) { acc += 1; if (acc >= step) { acc = 0; pts.push([ax + (bx - ax) * s / L, az + (bz - az) * s / L]); } }
      }
    }
    let views = 0;
    for (const [x, z] of pts.slice(0, limit)) {
      if (only && (x < only[0] || x > only[2] || z < only[1] || z > only[3])) continue;
      const y0 = world.heightAt(x, z) || 0;
      for (const h of heights) for (let k = 0; k < yaws; k++) { shoot(new THREE.Vector3(x, y0 + h, z), k * Math.PI * 2 / yaws + 0.3, h > 3 ? -0.25 : -0.06, `ext ${x.toFixed(0)},${z.toFixed(0)} h${h}`); views++; }
      if (views % 16 === 0) await tick();
    }
    if (aerial) {
      const E = world.EDGE; const cx = (E.w + E.e) / 2, cz = (E.n + E.s) / 2;
      for (const [hgt, r] of [[60, 250], [140, 450], [260, 700]]) for (let k = 0; k < 8; k++) {
        const a = k * Math.PI / 4, x = cx + Math.sin(a) * r, z = cz + Math.cos(a) * r;
        shoot(new THREE.Vector3(x, hgt, z), a, -Math.atan2(hgt, r), `aerial h${hgt} a${k}`); views++;
      }
    }
    return { views, tris, meshes: registry.length, found: report("exterior") };
  };

  window.ZF.cars = async () => {
    const g = new THREE.Group(); scene.add(g);
    MODELS.forEach((m, i) => {
      const B = buildModel(m), c = new THREE.Group(), bm = bodyMaterial(false);
      c.add(new THREE.Mesh(B.body, bm), new THREE.Mesh(B.glass, glassMaterial()), new THREE.Mesh(B.door, bm), new THREE.Mesh(B.doorGlass, glassMaterial()));
      for (const [x, z] of B.wheels) { const w = new THREE.Mesh(wheelGeometry(), wheelMaterial()); w.scale.setScalar(m.wheelR); w.position.set(x, m.wheelR, z); c.add(w); }
      c.name = m.id; c.position.set(5000 + i * 20, 0, 5000); g.add(c);
    });
    clearProxies(); collect(g); cam.near = 0.2; cam.far = 2200; let views = 0;
    for (let i = 0; i < MODELS.length; i++) for (let k = 0; k < 16; k++) for (const [r, h] of [[3.2, 1.4], [6, 2.6], [2.2, 0.6]]) {
      const a = k * Math.PI / 8, cx = 5000 + i * 20;
      shoot(new THREE.Vector3(cx + Math.sin(a) * r, h, 5000 + Math.cos(a) * r), a, -Math.atan2(h - 0.8, r), `car ${MODELS[i].id} a${k} r${r}`); views++;
    }
    scene.remove(g);
    return { views, found: report("cars") };
  };

  window.ZF.interiors = async ({ perKind = 2, kinds = null } = {}) => {
    const iv = Object.create(Interiors.prototype);
    Object.assign(iv, { scene, world, mats: new Map(), solid: [], fans: [], tvs: [], people: [], breachCops: [], npcs: [], peds: null, police: null,
      player: { pos: new THREE.Vector3(), vel: new THREE.Vector3() }, rig: {}, hud: {}, sfx: {}, root: document.createElement("div"), camera: null, life: null, list: world.entrances, heightAt0: world.heightAt });
    try { iv.life = new HomeLife({ interiors: iv, player: iv.player, hud: {}, sfx: {}, camera: null }); } catch (e) { /* safehouse dressing optional */ }
    const byKind = new Map();
    for (const e of world.entrances) { const k = e.home ? "home" : e.kind; if (!byKind.has(k)) byKind.set(k, []); byKind.get(k).push(e); }
    const results = [], errors = [];
    let views = 0;
    for (const [k, list] of byKind) {
      if (kinds && !kinds.includes(k)) continue;
      const picks = list.length <= perKind ? list : [list[0], ...list.slice(1).sort((a, b) => (b.u1 - b.u0) * b.depth - (a.u1 - a.u0) * a.depth).slice(0, perKind - 1)];
      for (const e of picks) {
        try { iv.enter(e); } catch (err) { errors.push(`${k}: ${err.message}`); try { iv.clear(); } catch (e2) { /* */ } iv.inside = null; continue; }
        const I = iv.inside; scene.updateMatrixWorld(true);
        for (const [key, m] of iv.mats) m.name = "layer:" + key;
        iv.group.traverse((o) => { if (o.material && !o.material.name) o.material.name = o.material.map ? "board/plaque" : "unnamed"; });
        clearProxies(); collect(iv.group);
        cam.near = 0.08; cam.far = 2200;
        for (let x = 0.8; x < I.w; x += Math.max(1.6, I.w / 6)) for (let z = 0.9; z < I.d; z += Math.max(1.6, I.d / 5)) {
          if (I.nav && !I.nav.free(...I.nav.cell(x, z))) continue;   // only where the player can stand (no cameras inside props)
          for (let j = 0; j < 4; j++) { shoot(new THREE.Vector3(I.ox + x, 1.6, I.oz + z), j * Math.PI / 2, -0.15, `${k} ${e.seed} @${x.toFixed(1)},${z.toFixed(1)}`); views++; }
          shoot(new THREE.Vector3(I.ox + x, 1.6, I.oz + z), 0.4, -1.1, `${k} ${e.seed} down@${x.toFixed(1)},${z.toFixed(1)}`);
          shoot(new THREE.Vector3(I.ox + x, 1.6, I.oz + z), 0.4, 1.0, `${k} ${e.seed} up@${x.toFixed(1)},${z.toFixed(1)}`); views += 2;
        }
        for (const f of report(`interior:${k}`)) { f.local = [+(f.at[0] - I.ox).toFixed(2), +f.at[1].toFixed(2), +(f.at[2] - I.oz).toFixed(2)]; f.room = [I.w, I.d, I.H]; results.push(f); }
        try { iv.clear(); } catch (err) { errors.push(`clear ${k}: ${err.message}`); }
        iv.inside = null; await tick();
      }
    }
    return { views, kinds: [...byKind.keys()], errors, found: results };
  };
})().catch((e) => { window.ZF.error = String(e && e.stack || e); });
