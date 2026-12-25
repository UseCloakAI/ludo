/* The sun and moon on High: four cascaded shadow maps in one depth atlas,
   received by every lit material through one shader chunk. Near cascades
   redraw every frame; the far ones only when the view or the light has moved,
   so a standing camera pays for one small pass.

   install() must run before anything compiles: it edits Three's shader chunks. */
import * as THREE from "three";
import { CasterBatch } from "../city/sunlight.js?v=dev";

const N = 4;
const REACH = [15, 48, 150, 460];      // metres of view depth each cascade covers
const EVERY = [1, 2, 5, 14];           // frames between redraws while moving
const depth = new THREE.DepthTexture(4, 4, THREE.UnsignedIntType);
depth.compareFunction = THREE.LessEqualCompare;
depth.minFilter = depth.magFilter = THREE.LinearFilter;

export const SUN = {
  M: Array.from({ length: N }, () => new THREE.Matrix4()),   // view space -> atlas uv + depth
  P: Array.from({ length: N }, () => new THREE.Vector4()),   // texel in metres, tile origin, strength
  on: [new THREE.Vector4(0, 0, 0, 0)],                       // strength, pcf radius, atlas texel, spare
  map: [depth]
};

export function install() {
  for (const id of ["lambert", "phong", "standard", "physical", "toon"]) {
    const u = THREE.ShaderLib[id].uniforms;
    u.csmM = { value: SUN.M }; u.csmP = { value: SUN.P }; u.csmOn = { value: SUN.on }; u.csmMap = { value: SUN.map };
  }
  const C = THREE.ShaderChunk;
  C.lights_pars_begin += `
uniform mat4 csmM[${N}]; uniform vec4 csmP[${N}]; uniform vec4 csmOn[1];
uniform highp sampler2DShadow csmMap[1];
float csmTap(vec3 q, vec4 p, float r) {
  // eight fixed taps on a disc; hardware compares and filters each one
  vec2 lo = p.yz + csmOn[0].z * 1.5, hi = p.yz + .5 - csmOn[0].z * 1.5;
  #define CSM(a,b) texture(csmMap[0], vec3(clamp(q.xy + vec2(a,b) * r, lo, hi), q.z))
  return (CSM(-.33,.19)+CSM(.41,.33)+CSM(.12,-.46)+CSM(-.58,-.38)+CSM(-.22,.83)+CSM(.87,-.12)+CSM(.55,-.8)+CSM(-.92,.21)) * .125;
}
float sunShade(vec3 pos, vec3 n, vec3 l) {
  if (csmOn[0].x <= 0.) return 1.;
  float slope = 1. - clamp(dot(n, l), 0., 1.);
  float lit = 1., left = 1.;
  for (int i = 0; i < ${N}; i++) {
    vec4 p = csmP[i];
    vec3 q = (csmM[i] * vec4(pos + n * (.012 + p.x * (1.2 + 2.6 * slope)), 1.)).xyz;
    vec2 e = abs(q.xy - p.yz - .25);
    float edge = max(e.x, e.y);
    if (edge < .247 && q.z > 0. && q.z < 1.) {
      float w = left * (1. - smoothstep(.222, .247, edge));
      float r = csmOn[0].z * (i == 0 ? 2.4 : i == 1 ? 1.7 : 1.35);
      lit -= w * (1. - csmTap(q, p, r));
      left -= w;
      if (left < .01) break;
    }
  }
  return mix(1., lit, csmOn[0].x);
}
`;
  // the sun is always the first directional light added to the scene
  C.lights_fragment_begin = C.lights_fragment_begin.replace(
    "getDirectionalLightInfo( directionalLight, directLight );",
    `getDirectionalLightInfo( directionalLight, directLight );
		#if UNROLLED_LOOP_INDEX == 0
		sunSeen = sunShade( geometryPosition, geometryNormal, directLight.direction );
		directLight.color *= sunSeen;
		#endif`).replace("IncidentLight directLight;", "IncidentLight directLight; float sunSeen = 1.;");
  // one ambient for every material: the sky light. The environment map only reflects.
  C.envmap_physical_pars_fragment = C.envmap_physical_pars_fragment.replace(
    "return PI * envMapColor.rgb * envMapIntensity;", "return vec3( 0.0 );");
}

const v = new THREE.Vector3(), right = new THREE.Vector3(), up = new THREE.Vector3(), eye = new THREE.Vector3(), look = new THREE.Vector3();
// the caster is a rougher shell than the car it stands in for: keep it inside, or it stripes the bonnet
const shrink = new THREE.Matrix4().makeScale(.94, .925, .965);
const m4 = new THREE.Matrix4(), bias = new THREE.Matrix4();

// Instances near one cascade, copied from the owner's slots so broken lamps
// and moved props keep their shadows honest.
class InstanceCaster {
  constructor(source, material) {
    this.source = source;
    source.geometry.boundingSphere || source.geometry.computeBoundingSphere();
    this.draw = new THREE.InstancedMesh(source.geometry, material, source.instanceMatrix.count);
    this.draw.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.draw.frustumCulled = this.draw.matrixAutoUpdate = false;
    this.reach = source.geometry.boundingSphere.radius + source.geometry.boundingSphere.center.length();
  }
  gather(cx, cz, r) {
    const a = this.source.instanceMatrix.array, out = this.draw.instanceMatrix.array;
    let n = 0; r = (r + this.reach) ** 2;
    for (let i = 0, c = this.source.count * 16; i < c; i += 16) {
      const x = a[i + 12] - cx, z = a[i + 14] - cz;
      if (x * x + z * z > r || a[i + 13] < -40 || (a[i] === 0 && a[i + 1] === 0 && a[i + 2] === 0)) continue;
      for (let k = 0; k < 16; k++) out[n + k] = a[i + k];
      n += 16;
    }
    this.draw.count = n / 16;
    if (n) { this.draw.instanceMatrix.clearUpdateRanges(); this.draw.instanceMatrix.addUpdateRange(0, n); this.draw.instanceMatrix.needsUpdate = true; }
    return n > 0;
  }
}

export class SunShadows {
  constructor() {
    const solid = { colorWrite: false, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: 1.6, polygonOffsetUnits: 2 };
    this.solid = new THREE.MeshBasicMaterial(solid);
    this.leafy = new Map(); this.solidOpts = solid;
    this.scene = new THREE.Scene(); this.scene.matrixWorldAutoUpdate = false;
    this.cams = REACH.map(() => new THREE.OrthographicCamera(-1, 1, 1, -1, 1, 2));
    this.state = REACH.map(() => ({ age: 1e9, at: new THREE.Vector3(1e9, 0, 0), dir: new THREE.Vector3(), world: new THREE.Matrix4(), frustum: new THREE.Frustum() }));
    this.cars = new Map(); this.calls = this.triangles = 0; this.size = 0;
    this.collect = (m) => { if (m.isSkinnedMesh && m.material.visible) this.scene.children.push(m); };
    this.collectSolid = (m) => { if (m.isMesh && !m.isSkinnedMesh && m.material.visible !== false && !m.material.transparent) this.scene.children.push(m); };
  }
  prepare(renderer, size) {
    if (this.size === size) return true;
    this.size = size;
    this.target?.dispose();
    depth.dispose(); depth.image.width = depth.image.height = size * 2;
    this.target = new THREE.WebGLRenderTarget(size * 2, size * 2, { format: THREE.RedFormat, minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter, depthTexture: depth });
    for (const s of this.state) s.age = 1e9;
    return true;
  }
  off() { SUN.on[0].x = 0; }

  leaf(src) {
    let m = this.leafy.get(src);
    if (!m) this.leafy.set(src, m = new THREE.MeshBasicMaterial({ ...this.solidOpts, map: src.map, alphaTest: src.alphaTest }));
    return m;
  }

  // Casters that stand still, once.
  setup(world, extra) {
    this.batches = world.surfaces.batches.filter((b) => b.mesh.userData.batch.detail).map((b) => ({ src: b, per: REACH.map(() => new CasterBatch(b, this.solid)) }));
    this.inst = [...world.instances, ...extra].filter((s) => s?.isInstancedMesh && s.count && !s.material.transparent && !s.userData.noShadow)
      .map((s) => new InstanceCaster(s, s.material.alphaTest ? this.leaf(s.material) : this.solid));
    this.solids = world.solids || [];
  }

  place(i, view, dir) {
    const cam = this.cams[i], far = REACH[i], near = i ? REACH[i - 1] * .82 : 0.2;
    // smallest sphere around this slice of the view, so its size never changes as you turn
    const t = Math.tan(THREE.MathUtils.degToRad(view.fov * .5)), k = t * t * (1 + view.aspect * view.aspect);
    let mid = Math.min(far, (near + far) * .5 * (1 + k)), r = Math.sqrt((far - mid) ** 2 + far * far * k);
    r = Math.ceil(r * 1.04);
    view.getWorldDirection(look);
    v.copy(view.position).addScaledVector(look, mid);
    const back = Math.max(140, r * 1.6);
    cam.left = cam.bottom = -r; cam.right = cam.top = r; cam.near = 1; cam.far = back * 2 + r;
    cam.position.copy(v).addScaledVector(dir, back); cam.up.set(0, 1, 0); cam.lookAt(v);
    right.set(1, 0, 0).applyQuaternion(cam.quaternion); up.set(0, 1, 0).applyQuaternion(cam.quaternion);
    const texel = 2 * r / this.size, x = right.dot(cam.position), y = up.dot(cam.position);
    cam.position.addScaledVector(right, Math.round(x / texel) * texel - x).addScaledVector(up, Math.round(y / texel) * texel - y);
    cam.updateProjectionMatrix(); cam.updateMatrixWorld();
    const s = this.state[i], tx = i % 2, ty = i >> 1;
    s.r = r; s.x = v.x; s.z = v.z;
    // clip -> this tile of the atlas
    bias.set(.25, 0, 0, .25 + .5 * tx, 0, .25, 0, .25 + .5 * ty, 0, 0, .5, .5, 0, 0, 0, 1);
    m4.multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse);
    s.frustum.setFromProjectionMatrix(m4);
    s.world.multiplyMatrices(bias, m4);
    SUN.P[i].set(texel, .5 * tx, .5 * ty, 0);
  }

  draw(renderer, view, dir, strength, { player, peds, vehicles, loose }) {
    const list = this.scene.children, prev = renderer.getRenderTarget(), auto = renderer.autoClear;
    SUN.on[0].set(strength, 1, 1 / (this.size * 2), 0);
    this.calls = this.triangles = 0;
    view.updateMatrixWorld();
    eye.copy(view.position); view.getWorldDirection(look);
    renderer.autoClear = false;
    try {
      let drawn = 0;
      for (let i = 0; i < N; i++) {
        const s = this.state[i];
        s.age++;
        v.copy(eye).addScaledVector(look, REACH[i] * .5);
        const moved = v.distanceTo(s.at) > REACH[i] * .035 || s.dir.distanceToSquared(dir) > 4e-6 * (1 + i * 3);
        const fresh = s.age > 1e8;
        if (!fresh && i && (s.age < EVERY[i] || (!moved && s.age < EVERY[i] * 12) || drawn > 1)) continue;
        if (!fresh && i === 0 && s.age < 1) continue;
        s.age = 0; s.at.copy(v); s.dir.copy(dir); drawn++;
        this.place(i, view, dir);
        list.length = 0;
        for (const b of this.batches) { const c = b.per[i]; c.update(s.frustum); if (c.mesh.visible) list.push(c.mesh); }
        for (const c of this.inst) if (c.reach > (i === 3 ? 2.4 : i === 2 ? .8 : 0) && c.gather(s.x, s.z, s.r)) list.push(c.draw);
        for (const m of this.solids) if (m.visible) list.push(m);
        const T = this.target, n = this.size;
        T.viewport.set((i % 2) * n, (i >> 1) * n, n, n); T.scissor.copy(T.viewport); T.scissorTest = true;
        renderer.setRenderTarget(T); renderer.clear(false, true, false);
        // foliage keeps its cut-out material, everything else is one plain depth write
        const cam = this.cams[i];
        this.pass(renderer, cam);
        if (i < 3) {
          list.length = 0;
          const near = s.r + 6;
          if (i < 2) {
            player.model?.traverseVisible(this.collect);
            if (peds) for (const pd of peds.peds) { const g = pd.h.group; if (g.visible && Math.hypot(g.position.x - s.x, g.position.z - s.z) < Math.min(near, 42)) g.traverseVisible(this.collect); }
            if (loose) for (const o of loose) if (o.visible) { o.traverseVisible(this.collect); o.traverseVisible(this.collectSolid); }
          }
          this.carsFor(vehicles, s.x, s.z, near);
          this.scene.overrideMaterial = this.solid;
          this.pass(renderer, cam);
          this.scene.overrideMaterial = null;
        }
      }
    } finally {
      this.target.scissorTest = false; list.length = 0; this.scene.overrideMaterial = null;
      renderer.autoClear = auto; renderer.setRenderTarget(prev);
    }
    // the view moves every frame even where a cascade doesn't
    for (let i = 0; i < N; i++) SUN.M[i].multiplyMatrices(this.state[i].world, view.matrixWorld);
  }
  pass(renderer, cam) {
    if (!this.scene.children.length) return;
    renderer.render(this.scene, cam);
    this.calls += renderer.info.render.calls; this.triangles += renderer.info.render.triangles;
  }
  carsFor(vehicles, x, z, r) {
    const fleet = vehicles.fleet;
    for (const b of this.cars.values()) b.count = 0;
    for (const c of vehicles.all()) {
      if (c.hidden || !c.m || Math.abs(c.x - x) > r || Math.abs(c.z - z) > r) continue;
      let b = this.cars.get(c.m.id);
      if (!b) {
        b = new THREE.InstancedMesh(fleet.byId[c.m.id].distant.geometry, this.solid, 96);
        b.instanceMatrix.setUsage(THREE.DynamicDrawUsage); b.frustumCulled = false; b.count = 0; this.cars.set(c.m.id, b);
      }
      if (b.count < 96) b.setMatrixAt(b.count++, fleet.matrix(c, m4).multiply(shrink));
    }
    for (const b of this.cars.values()) if (b.count) { b.instanceMatrix.needsUpdate = true; this.scene.children.push(b); }
  }
}
