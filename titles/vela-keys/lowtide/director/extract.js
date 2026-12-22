/* Director Mode scene extractor: hands the live game world to the film renderer (tools/cine), one step at a time.

   Nothing is rebuilt or replaced here. Every triangle, position, paint colour, lamp and texture is read from
   the running game after a simulation step: the whole street (not just what the game's camera would draw), every car
   with its dents, open doors and turning wheels, everyone's skinned pose, smoke, fire, sparks, the sky's own shader
   and the lights the game itself keeps. The film renderer only decides how light moves between them.

   Records are 32-bit words, so the renderer can map a file straight into memory:
     geo/<id>.bin     one shape: positions, normals, uvs, vertex colours, extras
     tex/<id>.bin     one picture: width, height, RGBA rows from the bottom up
     sky/<id>.bin     the game's sky as a cube of linear light
     frame/<n>.bin    one step: cameras, sun, lights, instances, posed people, sprites
     materials.txt    one line per material */
import * as THREE from "three";
import { NIGHT } from "../game/nightlights.js?v=dev";

// what a surface is, for the film renderer (keep in step with tools/cine/scene.hpp)
export const KIND = { MATTE: 0, PAINT: 1, CARGLASS: 2, WHEEL: 3, ROAD: 4, WALK: 5, FACADE: 6, SIGN: 7, GLOW: 8, LEAF: 9, SKIN: 10, CLOTH: 11, GLASS: 12, WATER: 13, METAL: 14, GROUND: 15, SAND: 16, HAIR: 17, SHARD: 18 };
const REC = { CAMERA: 1, SUN: 2, LIGHTS: 3, INST: 4, POSED: 5, SPRITES: 6, LOOK: 7, WATER: 8, MARKS: 9 };

const _m = new THREE.Matrix4(), _n = new THREE.Matrix4(), _c = new THREE.Color(), _v = new THREE.Vector3(), _w = new THREE.Vector3();

// a growing list of words; floats and integers share it
class Words {
  constructor(n = 1 << 16) { this.b = new ArrayBuffer(n * 4); this.f = new Float32Array(this.b); this.u = new Uint32Array(this.b); this.n = 0; }
  need(k) { if (this.n + k <= this.f.length) return; let s = this.f.length; while (s < this.n + k) s *= 2; const b = new ArrayBuffer(s * 4); new Uint32Array(b).set(this.u.subarray(0, this.n)); this.b = b; this.f = new Float32Array(b); this.u = new Uint32Array(b); }
  float(...v) { this.need(v.length); for (const x of v) this.f[this.n++] = x; return this; }
  int(...v) { this.need(v.length); for (const x of v) this.u[this.n++] = x >>> 0; return this; }
  floats(a, n = a.length) { this.need(n); this.f.set(n === a.length ? a : a.subarray(0, n), this.n); this.n += n; return this; }
  ints(a) { this.need(a.length); this.u.set(a, this.n); this.n += a.length; return this; }
  // a record: type, length, body
  begin(type) { this.int(type, 0); this.at = this.n; return this; }
  end() { this.u[this.at - 1] = this.n - this.at; return this; }
  done() { return new Uint8Array(this.b, 0, this.n * 4); }
}

const hash = (s) => { let h = 2166136261; for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619); return h >>> 0; };

/* The lettering on signs is painted small for the game. The game's own painter runs again at a larger scale: its drawing
   calls are noted as the city loads and replayed on a bigger sheet, so the art and the spelling are the game's, only sharper. */
export function recordSigns() {
  const sheets = [], get = HTMLCanvasElement.prototype.getContext, sizes = new Set(["512x320", "256x192"]);
  HTMLCanvasElement.prototype.getContext = function (kind, ...a) {
    const g = get.call(this, kind, ...a);
    if (kind !== "2d" || !g || !sizes.has(this.width + "x" + this.height) || this.__plain) return g;
    const log = []; sheets.push({ w: this.width, h: this.height, log });
    return new Proxy(g, {
      get(t, k) { const v = t[k]; if (typeof v !== "function") return v; return (...p) => { if (!/^(get|measure|create)/.test(k)) log.push([k, p]); return v.apply(t, p); }; },
      set(t, k, v) { log.push([k, v, 1]); t[k] = v; return true; }
    });
  };
  return {
    stop() { HTMLCanvasElement.prototype.getContext = get; },
    // the nth sheet of a size, painted again `s` times larger
    big(w, h, n, s = 8) {
      const S = sheets.filter((q) => q.w === w && q.h === h)[n]; if (!S || !S.log.length) return null;
      const c = document.createElement("canvas"); c.width = w * s; c.height = h * s; c.__plain = true;
      const g = get.call(c, "2d"); g.scale(s, s);
      for (const [k, v, set] of S.log) { if (set) g[k] = v; else g[k](...v); }
      return c;
    }
  };
}

export class Extractor {
  // save(name, bytes) stores one file; signs is what recordSigns() noted
  constructor(rt, save, signs) {
    this.rt = rt; this.save = save; this.signs = signs; this.api = rt.api; this.g = rt.g; this.scene = rt.api.__gfx.scene;
    this.geos = new Map(); this.mats = new Map(); this.texs = new Map(); this.skies = new Map(); this.matLines = [];
    this.pending = []; this.counts = { geo: 0, tex: 0, sky: 0 };
    this.reach = 150;   // how far away people are still posed
    // a view that takes in everything around the real camera and never drops a car to its light model
    const cam = this.wide = new THREE.PerspectiveCamera(60, 1, 0.2, 4200);
    cam.projectionMatrix.set(9, 0, 0, 0, 0, 9, 0, 0, 0, 0, -1, 0, 0, 0, 0, 1e5); cam.projectionMatrixInverse.copy(cam.projectionMatrix).invert(); cam.updateProjectionMatrix = () => {};
    this.fleetMeshes = () => new Set([...rt.api.vehicles.fleet.meshes]);
    this.surface = new Map((rt.api.world.surfaces.batches || []).map((b) => [b.mesh, b]));
    this.order = [...this.surface.keys()];
  }
  file(name, bytes) { this.pending.push(this.save(name, bytes)); }
  async flush() { const p = this.pending; this.pending = []; await Promise.all(p); }

  /* ---- pictures ---- */
  texture(t, swap = null) {
    if (!t && !swap) return -1;
    const key = t ? t.uuid : swap;
    if (this.texs.has(key)) return this.texs.get(key);
    const src = swap || t.image, id = this.counts.tex++; this.texs.set(key, id);
    const w = src.width, h = src.height, out = new Uint8Array(8 + w * h * 4); new Uint32Array(out.buffer, 0, 2).set([w, h]);
    let data;
    if (src.data) data = src.data;
    else { const c = document.createElement("canvas"); c.width = w; c.height = h; c.__plain = true; const g = c.getContext("2d", { willReadFrequently: true }); g.drawImage(src, 0, 0); data = g.getImageData(0, 0, w, h).data; }
    const flip = swap ? true : t.flipY && !src.data;
    for (let y = 0; y < h; y++) out.set(data.subarray((flip ? h - 1 - y : y) * w * 4, (flip ? h - y : y + 1) * w * 4), 8 + y * w * 4);
    this.file(`tex/${id}.bin`, out);
    return id;
  }

  /* ---- materials ---- */
  kindOf(m, o) {
    const key = m.customProgramCacheKey ? m.customProgramCacheKey() : "", F = this.api.vehicles.fleet;
    if (o.isSkinnedMesh || o.userData.rider) return { head: KIND.SKIN, body: KIND.SKIN, hair: KIND.HAIR }[o.name] ?? KIND.CLOTH;
    if (/^carbody2/.test(key)) return KIND.PAINT;
    if (m === F.glassMat || Object.values(F.tints || {}).includes(m)) return KIND.CARGLASS;
    if (Object.values(F.wheelSets).some((w) => w.im.material === m)) return KIND.WHEEL;
    if (/tidal-sand/.test(key)) return KIND.SAND;
    if (/street-sheen/.test(key)) return KIND.ROAD;
    if (/frond-wind|leaf-wind/.test(key)) return KIND.LEAF;
    if (m.name === "signs" || m.name === "blades") return KIND.SIGN;
    if (m.name === "glass") return KIND.GLASS;
    if (m.name === "water") return KIND.WATER;
    if (m.name === "metal") return KIND.METAL;
    if (F.shards && o === F.shards.mesh) return KIND.SHARD;
    if (m.isMeshBasicMaterial) return KIND.GLOW;
    const n = this.order.indexOf(o);
    if (n === 1) return KIND.WALK;
    if (o.userData.batch?.ground) return KIND.GROUND;
    return KIND.MATTE;
  }
  material(m, o) {
    if (this.mats.has(m.uuid)) return this.mats.get(m.uuid);
    let kind = this.kindOf(m, o), win = null, cells = [1, 1], room = [4, 3, 4];
    if (m.onBeforeCompile && m.name) {   // a wall with windows keeps its window mask in its shader's own uniforms
      const sh = { uniforms: {}, vertexShader: "", fragmentShader: "" };
      try { m.onBeforeCompile(sh); } catch (e) { /* not that kind of material */ }
      if (sh.uniforms.uWin) { kind = KIND.FACADE; win = sh.uniforms.uWin.value; cells = sh.uniforms.uCells.value.toArray(); room = sh.uniforms.uRoom.value.toArray(); }
    }
    const S = this.signs, big = (w, h, n) => S && S.big(w, h, n);
    const swap = m.name === "signs" ? [big(512, 320, 0), big(512, 320, 1)] : m.name === "blades" ? [big(256, 192, 0), big(256, 192, 1)] : [null, null];
    const id = this.mats.size; this.mats.set(m.uuid, id);
    const map = this.tex2(m.map, swap[0]), emi = this.tex2(m.emissiveMap, swap[1]), wm = this.texture(win), c = m.color || _c.set(0xffffff), e = m.emissive || { r: 0, g: 0, b: 0 }, k = m.emissiveIntensity ?? 1;
    this.matLines.push([id, kind, map, emi, wm, c.r, c.g, c.b, e.r * k, e.g * k, e.b * k, m.alphaTest || 0, m.transparent ? m.opacity : 1, m.side === THREE.DoubleSide ? 1 : 0, cells[0], cells[1], room[0], room[1], room[2], (m.name || o.name || m.type).replace(/\s+/g, "_") || "-"].join(" "));
    this.matsDirty = true;
    return id;
  }
  tex2(t, big) { return t && big ? this.bigTex(t, big) : this.texture(t); }
  bigTex(t, c) { if (this.texs.has(t.uuid)) return this.texs.get(t.uuid); const id = this.texture(null, c); this.texs.set(t.uuid, id); return id; }

  /* ---- shapes ---- */
  geometry(g, o) {
    const A = g.attributes, B = this.surface.get(o), key = g.uuid + ":" + (B ? 0 : A.position.version);
    if (this.geos.has(key)) return this.geos.get(key);
    const id = this.counts.geo++; this.geos.set(key, id);
    let index = null;
    if (B) { let n = 0; for (const c of B.cells) n += c.indices.length; index = new Uint32Array(n); n = 0; for (const c of B.cells) { index.set(c.indices, n); n += c.indices.length; } }
    else {
      const r = g.drawRange, all = g.index ? g.index.count : A.position.count, n0 = r.start || 0, n1 = Math.min(all, r.count === Infinity ? all : n0 + r.count);
      index = new Uint32Array(Math.max(0, n1 - n0)); for (let i = n0; i < n1; i++) index[i - n0] = g.index ? g.index.getX(i) : i;
    }
    this.file(`geo/${id}.bin`, this.shape(A, index, !!B));
    return id;
  }
  shape(A, index, city) {
    const nv = A.position.count, w = new Words(16 + nv * 14 + index.length), has = (k) => (A[k] ? 1 : 0);
    // vertices, indices, then which of: normals, uvs, colours, paint and glow, building number
    w.int(nv, index.length, has("normal"), has("uv"), has("color"), has("aPaint"), has("aBld"));
    const put = (a, k) => { if (!a) return; if (a.array instanceof Float32Array && !a.isInterleavedBufferAttribute && a.itemSize === k) return w.floats(a.array, nv * k); for (let i = 0; i < nv; i++) for (let j = 0; j < k; j++) w.float(a.getComponent(i, j)); };
    let pos = A.position;
    if (city) {
      // the road is laid 4 cm under the tyres (paint and discs just above it), which a real reflection gives away:
      // in the film it comes up to meet them, its layers still in order
      const P = new Float32Array(nv * 3); for (let i = 0; i < nv; i++) { const y = pos.getY(i), up = !A.normal || A.normal.getY(i) > 0.9; P[i * 3] = pos.getX(i); P[i * 3 + 1] = up && y > -0.045 && y < -0.005 ? -0.003 + (y + 0.04) * 0.08 : y; P[i * 3 + 2] = pos.getZ(i); }
      pos = { array: P, itemSize: 3 };
    }
    put(pos, 3); put(A.normal, 3); put(A.uv, 2); put(A.color, 3);
    if (A.aPaint) { put(A.aPaint, 1); put(A.aGlow, 1); }
    put(A.aBld, 1); w.ints(index);
    return w.done().slice();
  }

  /* ---- one step ---- */
  inst(w, geo, mat, key, M, col, lit = 1) {
    const e = M.elements;
    w.begin(REC.INST).int(geo, mat, key).float(e[0], e[1], e[2], e[4], e[5], e[6], e[8], e[9], e[10], e[12], e[13], e[14], col.r, col.g, col.b, lit).end();
  }
  cars(w, cars, render, cam) {
    const F = this.api.vehicles.fleet, white = { r: 1, g: 1, b: 1 };
    this.headlamps = []; this.beacons = [];
    // light bars flash and broken glass falls on the simulation's clock, whichever steps are written down
    const now = this.rt.time, gone = Math.max(0, now - (this.last ?? now)); F.t = now; F.shards?.tick(Math.min(0.1, gone)); this.last = now;
    for (const c of cars) if (gone) c.detail?.advanceDent(gone);   // metal folds over a few hundredths of a second, on that clock too
    const nf = F.nf; F.nf = Math.max(nf, 0.75);   // lamps are lamps at any hour; how much they show is the renderer's business
    const flat = (im) => im === F.shadows || im === F.halos;
    for (const c of cars) {
      if (this.hide?.(c)) continue;
      const id = (c.__film ||= ++Extractor.serial);
      NIGHT.cars.length = 0; NIGHT.barCount = 0;
      render([c], cam, 0); this.lit = c.lightsOn && !c.charred ? 1 : 0.03;
      if (c.detail && c.detail.group.visible) this.walk(w, c.detail.group, "c" + id);
      for (const im of F.meshes) if (!flat(im) && !(im.userData.rider && im.material.isMeshBasicMaterial))   // nor the painted shadow a passenger brings along
        for (let i = 0; i < im.count; i++) {
        if (im.material === F.brakes.material) { im.getMatrixAt(i, _m); im.getColorAt(i, _c); const k = c.brake ? 9 : 2.6; _c.multiplyScalar(k); if (c.brake) { _c.g *= 0.12; _c.b *= 0.1; }   // bright enough to burn out: keep it red, not white
          this.inst(w, this.geometry(im.geometry, im), this.material(im.material, im), hash(id + "b" + i), _m, _c, c.brake ? 1 : this.lit); continue; }
        im.getMatrixAt(i, _m); if (_m.elements[0] === 0 && _m.elements[5] === 0) continue; if (im.instanceColor) im.getColorAt(i, _c);
        if (im === F.barR || im === F.barB) this.beacons.push({ x: _m.elements[12], y: _m.elements[13] + 0.12, z: _m.elements[14], r: im === F.barR ? 1 : 0.02, g: im === F.barR ? 0.015 : 0.13, b: im === F.barR ? 0.01 : 1, k: 1 });
        this.inst(w, this.geometry(im.geometry, im), this.material(im.material, im), hash(id + im.geometry.uuid + i), _m, im.instanceColor ? _c : white, this.lit);
      }
      for (const h of NIGHT.cars) this.headlamps.push({ x: h.x, y: h.y, z: h.z, dx: h.dx, dy: h.dy, dz: h.dz, k: h.k });
    }
    this.lit = 1; F.nf = nf; NIGHT.cars.length = 0; NIGHT.barCount = 0;
    for (const im of F.meshes) im.count = 0;   // drawn again next frame by the game's own pass
  }
  // everything under a node that shows: rigid parts as instances, people as posed skin
  walk(w, root, tag) {
    root.updateWorldMatrix(true, false);
    const go = (o) => {
      if (!o.visible) return;
      if (o.matrixAutoUpdate) o.updateMatrix();
      if (o.parent) o.matrixWorld.multiplyMatrices(o.parent.matrixWorld, o.matrix); else o.matrixWorld.copy(o.matrix);
      if (o.isSprite) this.sprite(o); else if (o.isPoints) this.points(o); else if (o.isMesh) this.mesh(w, o, tag);
      for (const c of o.children) go(c);
    };
    go(root);
  }
  mesh(w, o, tag) {
    const g = o.geometry, m0 = Array.isArray(o.material) ? o.material[0] : o.material;
    if (!g || !g.attributes.position || !m0) return;
    if (m0.isShaderMaterial) return;                                   // sky, sea, rain and lights in the air: handled on their own
    if (m0.isMeshBasicMaterial && m0.transparent && !(this.api.vehicles.fleet.shards?.mesh === o)) return;   // painted shadows and halos: the renderer makes real ones
    if (m0.transparent && m0.opacity < 0.02) return;
    const mat = this.material(m0, o), col = { r: 1, g: 1, b: 1 };
    if (m0.userData.u?.uPaint) { const p = m0.userData.u.uPaint.value; col.r = p.r; col.g = p.g; col.b = p.b; }
    if (o.isSkinnedMesh) {
      _v.setFromMatrixPosition(o.matrixWorld); if (_v.distanceTo(this.eye) > this.reach) return;
      const geo = this.geometry(g, o), n = g.attributes.position.count;
      o.skeleton.update();
      w.begin(REC.POSED).int(geo, mat, hash(o.uuid), n); w.need(n * 3);
      for (let i = 0; i < n; i++) { o.getVertexPosition(i, _v).applyMatrix4(o.matrixWorld); w.f[w.n++] = _v.x; w.f[w.n++] = _v.y; w.f[w.n++] = _v.z; }
      w.end(); return;
    }
    const geo = this.geometry(g, o), k = tag + o.uuid;
    if (o.isInstancedMesh) {
      for (let i = 0; i < o.count; i++) {
        o.getMatrixAt(i, _m); _m.premultiply(o.matrixWorld); if (_m.elements[0] === 0 && _m.elements[1] === 0 && _m.elements[2] === 0) continue;
        if (o.instanceColor) o.getColorAt(i, _c);
        this.inst(w, geo, mat, 0, _m, o.instanceColor ? _c : col);    // key 0: stands still
      }
    } else this.inst(w, geo, mat, this.surface.has(o) ? 0 : hash(k), o.matrixWorld, col, this.lit);
  }
  sprite(o) {
    const m = o.material; if (m.opacity < 0.01 || !m.map || m.depthTest === false) return;
    _v.setFromMatrixPosition(o.matrixWorld); _w.setFromMatrixScale(o.matrixWorld);
    this.sprites.push([_v.x, _v.y, _v.z, _w.x, _w.y, m.rotation || 0, m.color.r, m.color.g, m.color.b, m.opacity, m.blending === THREE.AdditiveBlending ? 1 : 0, this.texture(m.map), hash(o.uuid)]);
  }
  points(o) {
    const p = o.geometry.attributes.position, c = o.geometry.attributes.color, m = o.material; if (!m.isPointsMaterial) return;
    const add = m.blending === THREE.AdditiveBlending ? 1 : 0, r = o.geometry.drawRange, n = Math.min(p.count, r.count === Infinity ? p.count : r.count);
    for (let i = 0; i < n; i++) {
      _v.fromBufferAttribute(p, i); if (_v.y < -50) continue; _v.applyMatrix4(o.matrixWorld);
      const R = c ? c.getX(i) : 1, G = c ? c.getY(i) : 1, B = c ? c.getZ(i) : 1; if (add && R + G + B < 0.01) continue;
      this.sprites.push([_v.x, _v.y, _v.z, m.size, m.size, 0, R * m.color.r, G * m.color.g, B * m.color.b, m.opacity, add, -1, (hash(o.uuid) + i) >>> 0]);
    }
  }
  // the game's sky, evaluated by its own shader into a cube of linear light
  sky() {
    const S = this.g.sky, dome = this.dome ||= this.scene.children.find((o) => o.isMesh && o.material.isShaderMaterial && o.material.uniforms.uCloudCov && o.material.uniforms.uSunDir && !o.material.transparent);
    if (!dome) return -1;
    const u = dome.material.uniforms, v = [];
    for (const k in u) { const x = u[k].value; if (x == null || k === "uTime") continue; if (typeof x === "number") v.push(x.toFixed(2)); else if (x.isColor) v.push(x.r.toFixed(2), x.g.toFixed(2), x.b.toFixed(2)); else if (x.isVector3) v.push(x.x.toFixed(2), x.y.toFixed(2), x.z.toFixed(2)); }
    const key = v.join(",");
    if (this.skies.has(key)) return this.skies.get(key);
    const id = this.counts.sky++; this.skies.set(key, id);
    const N = 512, R = this.rt.renderer, rt = this.skyRT ||= new THREE.WebGLRenderTarget(N, N, { type: THREE.FloatType, depthBuffer: false }), cam = new THREE.PerspectiveCamera(90, 1, 0.1, 1e5), scene = new THREE.Scene();
    const mesh = new THREE.Mesh(dome.geometry, dome.material); mesh.frustumCulled = false; scene.add(mesh); mesh.scale.copy(dome.scale);
    const w = new Words(1 + N * N * 18), px = new Float32Array(N * N * 4); w.int(N);
    const keep = { tm: R.toneMapping, rt: R.getRenderTarget() }; R.toneMapping = THREE.NoToneMapping;
    for (const [d, up] of [[[1, 0, 0], [0, 1, 0]], [[-1, 0, 0], [0, 1, 0]], [[0, 1, 0], [0, 0, 1]], [[0, -1, 0], [0, 0, 1]], [[0, 0, 1], [0, 1, 0]], [[0, 0, -1], [0, 1, 0]]]) {
      cam.up.set(...up); cam.position.set(0, 0, 0); cam.lookAt(d[0], d[1], d[2]); cam.updateMatrixWorld(true);
      R.setRenderTarget(rt); R.clear(); R.render(scene, cam); R.readRenderTargetPixels(rt, 0, 0, N, N, px);
      w.need(N * N * 3); for (let i = 0; i < N * N; i++) { w.f[w.n++] = px[i * 4]; w.f[w.n++] = px[i * 4 + 1]; w.f[w.n++] = px[i * 4 + 2]; }
    }
    R.setRenderTarget(keep.rt); R.toneMapping = keep.tm; void S;
    this.file(`sky/${id}.bin`, w.done().slice());
    return id;
  }
  // the current step, for a list of cameras: [{ pos, quat, fov, aspect, focus, fstop, prev }]
  frame(n, cams, look) {
    const w = this.w ||= new Words(1 << 20); w.n = 0; this.sprites = [];
    const g = this.g, F = this.api.vehicles.fleet, scene = this.scene, S = g.sky;
    this.eye = cams[0].pos;
    // let the game bring its view up to date around the camera (sky, props, cars), without drawing anything
    const render = F.render, vis = scene.visible; let cars = [];
    this.wide.position.copy(cams[0].pos); this.wide.quaternion.identity(); this.wide.updateMatrixWorld(true);
    F.render = (list) => { cars = list; };
    scene.visible = false;
    try { g.draw(this.wide); } finally { F.render = render; scene.visible = vis; }
    w.int(0x56454c41, 2);
    for (const c of cams) {
      const put = (p) => { const e = _n.makeRotationFromQuaternion(p.quat).elements; w.float(p.pos.x, p.pos.y, p.pos.z, e[0], e[1], e[2], e[4], e[5], e[6], -e[8], -e[9], -e[10], Math.tan(THREE.MathUtils.degToRad(p.fov) / 2)); };
      w.begin(REC.CAMERA); put(c); put(c.prev || c); w.float(c.aspect, c.focus || 0, c.fstop || 0).end();
    }
    _v.subVectors(S.sun.position, S.sun.target.position).normalize();
    const L = scene.children.filter((o) => o.isLight), hemi = L.find((o) => o.isHemisphereLight), amb = L.find((o) => o.isAmbientLight);
    w.begin(REC.SUN).float(_v.x, _v.y, _v.z, S.sun.color.r * S.sun.intensity, S.sun.color.g * S.sun.intensity, S.sun.color.b * S.sun.intensity)
      .float(hemi.color.r * hemi.intensity, hemi.color.g * hemi.intensity, hemi.color.b * hemi.intensity, hemi.groundColor.r * hemi.intensity, hemi.groundColor.g * hemi.intensity, hemi.groundColor.b * hemi.intensity)
      .float(amb.color.r * amb.intensity, amb.color.g * amb.intensity, amb.color.b * amb.intensity)
      .float(scene.fog.color.r, scene.fog.color.g, scene.fog.color.b, scene.fog.density, S.nightFactor || 0, this.api.boulevard.wet ?? S.wetness ?? 0, S.rainLevel || 0).int(this.sky()).end();
    this.cars(w, cars, render.bind(F), this.wide);
    // the street and everyone in it
    const skip = this.fleetMeshes(); for (const c of cars) if (c.detail) skip.add(c.detail.group);
    for (const o of scene.children) {
      if (skip.has(o) || o.isLight) continue;
      if (this.surface.has(o)) { this.inst(w, this.geometry(o.geometry, o), this.material(o.material, o), 0, o.matrixWorld, { r: 1, g: 1, b: 1 }); continue; }
      if (o.visible) this.walk(w, o, "");
    }
    // lamps
    const lights = [];
    for (const p of NIGHT.lamps) if (!(p.L && p.L.obj && p.L.obj.broken) && _v.set(p.x, p.y ?? this.api.world.heightAt(p.x, p.z) + 6.7, p.z).distanceTo(this.eye) < 170) lights.push([_v.x, _v.y, _v.z, 0, -1, 0, 0.1, 1, 0.72, 0.42, 0]);
    for (const h of this.headlamps) lights.push([h.x, h.y, h.z, h.dx, h.dy, h.dz, 0.84, h.k, 0.92 * h.k, 0.78 * h.k, 1]);
    for (const b of this.beacons) lights.push([b.x, b.y, b.z, 0, 0, 0, -2, b.r * b.k, b.g * b.k, b.b * b.k, 2]);
    for (const l of L) if (l.isPointLight && l.intensity > 0.01) lights.push([l.position.x, l.position.y, l.position.z, 0, 0, 0, -2, l.color.r * l.intensity, l.color.g * l.intensity, l.color.b * l.intensity, 3]);
    w.begin(REC.LIGHTS).int(lights.length); for (const l of lights) w.float(...l); w.end();
    w.begin(REC.SPRITES).int(this.sprites.length); for (const s of this.sprites) { w.float(...s.slice(0, 12)); w.int(s[12]); } w.end();
    const T = this.tracks ||= scene.children.find((o) => o.isMesh && o.geometry.attributes.track);
    if (T && T.geometry.drawRange.count > 0 && T.geometry.drawRange.count !== Infinity) {
      const P = T.geometry.attributes.position.data.array, I = T.geometry.index, q = T.geometry.drawRange, clock = T.material.uniforms.clock.value;
      w.begin(REC.MARKS).float(clock).int(q.count / 6); for (let i = q.start / 6; i < (q.start + q.count) / 6; i++) { const v = I.getX(i * 6) * 6; w.floats(P.subarray(v, v + 24), 24); } w.end();
    }
    w.begin(REC.WATER).float(this.rt.time).end();
    const names = Object.keys(look); w.begin(REC.LOOK).int(names.length); for (const k of names) w.int(hash(k)).float(+look[k]); w.end();
    this.file(`frame/${String(n).padStart(5, "0")}.bin`, w.done().slice());
    if (this.matsDirty) { this.matsDirty = false; this.file("materials.txt", new TextEncoder().encode(this.matLines.join("\n") + "\n")); }
    return this.flush();
  }
}
Extractor.serial = 0;
