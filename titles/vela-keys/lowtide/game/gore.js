/* High-fidelity gore system:
   - Directional blood sprays, mist, wall/ground splats, and spreading pools.
   - Persistent bone-attached 3D bullet holes (headshots leave a dark crimson cavity
     locked directly onto the skull; body/limb shots leave bloodied entry wounds).
   - Decapitation (shotgun headshots & close blasts): vanishes the head mesh/parts,
     attaches a ragged bloody neck stump with exposed white cervical spine, fires
     bouncing skull/flesh gib chunks, and pumps a pulsing arterial neck fountain.
   - Exploded/charred bodies: scorches skin and clothing materials, spawns blast
     gibs, adds shrapnel wounds, and emits rising smoke from charred corpses.
   - Fully pooled/shared geometries & clean clearBody(pd) restoration on respawn. */
import { GFX } from "./gfx/mode.js?v=dev";
import * as THREE from "three";
import { flat } from "./ps1.js?v=dev";
import { clone as cloneRig } from "three/addons/utils/SkeletonUtils.js";

/* where each part comes off: the bone that collapses, where the stump sits, the ragdoll points that go with it */
const CUTS = {
  armL: { distal: { bone: (B) => B.armL[1], end: (B) => B.armL[3], gone: ["haL"], pivot: "elL", stump: 0.55 },
          root: { bone: (B) => B.armL[0], end: (B) => B.armL[3], gone: ["elL", "haL"], pivot: "shL", stump: 0.85 } },
  armR: { distal: { bone: (B) => B.armR[1], end: (B) => B.armR[3], gone: ["haR"], pivot: "elR", stump: 0.55 },
          root: { bone: (B) => B.armR[0], end: (B) => B.armR[3], gone: ["elR", "haR"], pivot: "shR", stump: 0.85 } },
  legL: { distal: { bone: (B) => B.legL[1], end: (B) => B.legL[3], gone: ["anL", "toL"], pivot: "knL", stump: 0.85 },
          root: { bone: (B) => B.legL[0], end: (B) => B.legL[3], gone: ["knL", "anL", "toL"], pivot: "thL", stump: 1.35 } },
  legR: { distal: { bone: (B) => B.legR[1], end: (B) => B.legR[3], gone: ["anR", "toR"], pivot: "knR", stump: 0.85 },
          root: { bone: (B) => B.legR[0], end: (B) => B.legR[3], gone: ["knR", "anR", "toR"], pivot: "thR", stump: 1.35 } },
  head: { root: { bone: (B) => B.head, end: null, gone: ["top"], pivot: "neck", stump: 1 } },
  torso: { root: { bone: (B) => B.chest, end: (B) => B.neck, gone: ["chest", "neck", "top", "shL", "elL", "haL", "shR", "elR", "haR"], pivot: "spine", stump: 1.6 } }
};
const PH = 1 / 60;

// Paint once at load. A darker rim, translucent edges and satellite
// droplets stay readable at close range without extra particle draws.
function splatTex(seed, pool = false) {
  const c = document.createElement("canvas"); c.width = c.height = 128;
  const g = c.getContext("2d");
  let s = seed;
  const R = () => (s = (s * 16807) % 2147483647) / 2147483647;
  g.translate(64,64);
  const fill = g.createRadialGradient(-6,-8,2,0,0,54);
  fill.addColorStop(0,"#420509"); fill.addColorStop(.65,"#790d11");
  fill.addColorStop(1,"#3e0508d0");
  g.fillStyle = fill;
  g.beginPath();
  for (let i=0;i<96;i++) {
    const a = i*Math.PI/48;
    const r = (pool ? 45 : 22) + 4*Math.sin(3*a) + 4*Math.cos(7*a) + R()*(pool ? 4 : 18);
    g.lineTo(Math.cos(a)*r,Math.sin(a)*r*.84);
  }
  g.closePath(); g.fill();
  for (let i=0;i<(pool ? 22 : 72);i++) {
    const a = R()*Math.PI*2, d = pool ? 42+R()*16 : 21+R()*37;
    g.fillStyle = i%3 ? "#71090dda" : "#49060adc";
    g.beginPath(); g.ellipse(Math.cos(a)*d,Math.sin(a)*d,.7+R()*4,.6+R()*1.4,a,0,Math.PI*2); g.fill();
  }
  if (pool) {
    g.strokeStyle="#d992794f"; g.lineWidth=1.4;
    for (let i=0;i<5;i++) {
      g.beginPath(); g.ellipse(-12+i*6,-14+R()*12,12,4,.15,3.4,4.35); g.stroke();
    }
  }
  return srgb(new THREE.CanvasTexture(c));
}
// the colours above are the colours meant: unlabelled, dark red came out pink
const srgb = (t) => { t.colorSpace = THREE.SRGBColorSpace; return t; };
// one drop: round, not a square of light
function dropTex() { const c = document.createElement("canvas"); c.width = c.height = 32; const g = c.getContext("2d"), f = g.createRadialGradient(16, 16, 4, 16, 16, 15); f.addColorStop(0, "#fff"); f.addColorStop(.7, "#ffffffe0"); f.addColorStop(1, "#fff0"); g.fillStyle = f; g.fillRect(0, 0, 32, 32); return new THREE.CanvasTexture(c); }

function woundTex(isHead) {
  const c = document.createElement("canvas"); c.width = c.height = 64; const g = c.getContext("2d");
  const r = 32;
  // ragged blood halo
  const halo = g.createRadialGradient(r, r, 3, r, r, r);
  halo.addColorStop(0, "rgba(65,4,6,0.98)");
  halo.addColorStop(0.35, "rgba(110,8,10,0.9)");
  halo.addColorStop(0.68, "rgba(85,6,8,0.42)");
  halo.addColorStop(1, "rgba(70,4,6,0)");
  g.fillStyle = halo; g.fillRect(0, 0, 64, 64);
  // short blood trickle streaks downward (+y on canvas)
  g.fillStyle = "rgba(95,6,8,0.78)";
  g.beginPath(); g.moveTo(r - 3, r + 4); g.lineTo(r + 3, r + 4); g.lineTo(r + 1.5, r + (isHead ? 26 : 18)); g.lineTo(r - 1.5, r + (isHead ? 24 : 16)); g.closePath(); g.fill();
  // deep dark entry cavity
  const core = g.createRadialGradient(r, r, 0, r, r, isHead ? 10 : 8);
  core.addColorStop(0, "rgba(4,0,1,1)");
  core.addColorStop(0.65, "rgba(22,2,3,0.98)");
  core.addColorStop(1, "rgba(70,5,7,0)");
  g.fillStyle = core; g.beginPath(); g.arc(r, r, isHead ? 10 : 8, 0, 6.29); g.fill();
  return srgb(new THREE.CanvasTexture(c));
}

function slashTex() {
  const c = document.createElement("canvas"); c.width = c.height = 64; const g = c.getContext("2d");
  // wide blood stain around the gash
  const grd = g.createRadialGradient(32, 32, 4, 32, 32, 30);
  grd.addColorStop(0, "rgba(115,8,10,0.92)");
  grd.addColorStop(0.55, "rgba(80,5,7,0.55)");
  grd.addColorStop(1, "rgba(60,4,6,0)");
  g.fillStyle = grd; g.fillRect(0, 0, 64, 64);
  // ragged diagonal crimson slash
  g.save(); g.translate(32, 32); g.rotate(-0.42);
  g.fillStyle = "rgba(130,10,14,0.96)";
  g.beginPath(); g.moveTo(-26, 0); g.quadraticCurveTo(0, -7, 26, 0); g.quadraticCurveTo(0, 7, -26, 0); g.fill();
  g.fillStyle = "rgba(18,1,2,1)";
  g.beginPath(); g.moveTo(-22, 0); g.quadraticCurveTo(0, -3.5, 22, 0); g.quadraticCurveTo(0, 3.5, -22, 0); g.fill();
  g.restore();
  // blood runs dripping down
  g.fillStyle = "rgba(95,6,8,0.75)";
  for (const [x, w, l] of [[24, 2.5, 22], [33, 3, 27], [41, 2, 18]]) {
    g.beginPath(); g.moveTo(x - w, 34); g.lineTo(x + w, 34); g.lineTo(x + w * 0.4, 34 + l); g.lineTo(x - w * 0.4, 34 + l); g.closePath(); g.fill();
  }
  return srgb(new THREE.CanvasTexture(c));
}

/* how much gore (Settings > Gore). full: everything; medium: blood only, less of it, no gibs or dismemberment;
   low: wounds and a few droplets, barely any pooling; confetti: confetti sprays out of wounds and piles up instead
   of pooling (and the weapons turn into toys, weapons.js); none: nothing at all */
export const GORE_MODES = {
  full: { blood: 1, pool: 1, splat: 1, gibs: true, dis: true, wounds: true, char: true },
  medium: { blood: 0.55, pool: 0.5, splat: 0.55, gibs: false, dis: false, wounds: true, char: true },
  low: { blood: 0.3, pool: 0.12, splat: 0.2, gibs: false, dis: false, wounds: true, char: true },
  confetti: { blood: 1, pool: 0.75, splat: 1, gibs: true, dis: false, wounds: false, char: false, conf: true },
  none: { off: true, blood: 0, pool: 0, splat: 0 }
};
const CONF = [0xff3b6b, 0xffd23f, 0x3bd6ff, 0x7dff5a, 0xb15cff, 0xff8a2a, 0xffffff].map((h) => new THREE.Color(h));
const confColor = () => CONF[(Math.random() * CONF.length) | 0];
function confettiTex(seed, pile) {
  const c = document.createElement("canvas"); c.width = c.height = 32; const g = c.getContext("2d");
  let s = seed; const R = () => (s = (s * 16807) % 2147483647) / 2147483647, cols = ["#ff3b6b", "#ffd23f", "#3bd6ff", "#7dff5a", "#b15cff", "#ff8a2a", "#ffffff"];
  for (let i = 0; i < (pile ? 120 : 40); i++) {
    const a = R() * 6.28, d = pile ? Math.sqrt(R()) * 14 : R() * 13, x = 16 + Math.cos(a) * d, y = 16 + Math.sin(a) * d;
    g.fillStyle = cols[(R() * cols.length) | 0]; g.fillRect(x | 0, y | 0, 1 + (R() * 2 | 0), 1 + (R() * 2 | 0));
  }
  return srgb(new THREE.CanvasTexture(c));
}

const _wPos = new THREE.Vector3(), _wQuat = new THREE.Quaternion(), _lPos = new THREE.Vector3(), _lNorm = new THREE.Vector3();
const _zAxis = new THREE.Vector3(0, 0, 1), _tmpQ = new THREE.Quaternion(), _tmpE = new THREE.Euler(), _tmpS = new THREE.Vector3();
const HEAD_SLOTS = ["hair", "eyes", "brows", "lashes", "hat"];

export class Gore {
  constructor(scene, world) {
    this.scene = scene; this.world = world;
    // airborne blood droplets
    const N = 680, g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.BufferAttribute(new Float32Array(N * 3).fill(-999), 3));
    g.setAttribute("color", new THREE.BufferAttribute(new Float32Array(N * 3).fill(0.43), 3));
    this.drops = { N, k: 0, g, list: Array.from({ length: N }, () => ({ p: new THREE.Vector3(0, -999, 0), v: new THREE.Vector3(), life: 0, conf: false, ph: 0 })) };
    const pts = new THREE.Points(g, new THREE.PointsMaterial({ color: 0xffffff, vertexColors: true, map: dropTex(), size: GFX.hd ? 0.017 : 0.036, transparent: true, opacity: 0.95, depthWrite: false }));
    pts.frustumCulled = false; scene.add(pts); this.pts = pts;
    // confetti mode: its own splats (flecks) and piles (instead of blood pools)
    this.confSplats = new THREE.InstancedMesh(new THREE.PlaneGeometry(1, 1), new THREE.MeshLambertMaterial({ map: confettiTex(11, false), transparent: true, depthWrite: false, ...flat(-4) }), 110);
    this.confSplats.count = 0; this.csi = 0; this.confSplats.frustumCulled = false; this.confSplats.renderOrder = 2; scene.add(this.confSplats);
    this.confPoolMat = new THREE.MeshLambertMaterial({ map: confettiTex(29, true), transparent: true, depthWrite: false, ...flat(-5) });
    this.M = GORE_MODES.full; this._mode = "full";

    // physical bouncing gibs (skull shards, flesh chunks, bone splinters, exploded debris)
    const GN = 128;
    this.gibMesh = new THREE.InstancedMesh(new THREE.IcosahedronGeometry(0.03, GFX.hd ? 1 : 0), new THREE.MeshLambertMaterial({ color: 0xffffff, flatShading: true }), GN);
    this.gibMesh.count = GN; this.gibMesh.frustumCulled = false; this.gibMesh.castShadow = false;
    const zeroM = new THREE.Matrix4().makeScale(0, 0, 0), col = new THREE.Color(0x6a0a0c);
    for (let i = 0; i < GN; i++) { this.gibMesh.setMatrixAt(i, zeroM); this.gibMesh.setColorAt(i, col); }
    this.gibMesh.instanceMatrix.needsUpdate = true;
    if (this.gibMesh.instanceColor) this.gibMesh.instanceColor.needsUpdate = true;
    scene.add(this.gibMesh);
    this.gibs = {
      N: GN, k: 0,
      list: Array.from({ length: GN }, () => ({ p: new THREE.Vector3(0, -999, 0), v: new THREE.Vector3(), r: new THREE.Euler(), w: new THREE.Vector3(), s: new THREE.Vector3(1, 1, 1), life: 0, rest: true, bounces: 0 }))
    };

    // splats: instanced quads laid on walls and ground
    this.maxSplats = 200;
    this.splats = new THREE.InstancedMesh(new THREE.PlaneGeometry(1, 1), new THREE.MeshLambertMaterial({ map: splatTex(7), transparent: true, depthWrite: false, ...flat(-4) }), this.maxSplats);
    this.splats.count = 0; this.si = 0; this.splats.frustumCulled = false; this.splats.renderOrder = 2; scene.add(this.splats);
    this.poolMat = new THREE.MeshLambertMaterial({ map: splatTex(31, true), transparent: true, depthWrite: false, ...flat(-5) });
    this.poolGeo = new THREE.PlaneGeometry(2,2).rotateX(-Math.PI/2);
    this.pools = [];
    this.fountains = []; // active arterial neck/limb/waist spurts { pd, bone, t, cd }
    this.smokers = [];   // smoking charred/exploded bodies { pd, t, cd }

    // shared wound & neck-stump geometries/materials (zero leaks on ped recycle)
    this.woundGeo = new THREE.PlaneGeometry(1, 1);
    this.headWoundMat = new THREE.MeshLambertMaterial({ map: woundTex(true), transparent: true, depthWrite: false, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4 });
    this.bodyWoundMat = new THREE.MeshLambertMaterial({ map: woundTex(false), transparent: true, depthWrite: false, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4 });
    this.slashWoundMat = new THREE.MeshLambertMaterial({ map: slashTex(), transparent: true, depthWrite: false, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4 });
    this.stumpMat = new THREE.MeshLambertMaterial({ color: 0x5c080a, flatShading: true });
    this.meatMat = new THREE.MeshLambertMaterial({ color: 0x5a0c0e, flatShading: true });
    this.boneMat = new THREE.MeshLambertMaterial({ color: 0xded6c4, flatShading: true });
    this.cavityMat = new THREE.MeshBasicMaterial({ color: 0x180203 });
    this.stumpGeos = {
      collar: new THREE.CylinderGeometry(0.056, 0.068, 0.07, 8),
      spine: new THREE.CylinderGeometry(0.017, 0.02, 0.065, 6),
      cavity: new THREE.CircleGeometry(0.048, 8).rotateX(-Math.PI / 2),
      chunk: new THREE.DodecahedronGeometry(0.022, 0)
    };

    this._m = new THREE.Matrix4(); this._q = new THREE.Quaternion(); this._z = new THREE.Vector3(0, 0, 1);
  }

  set mode(m) { this._mode = GORE_MODES[m] ? m : "full"; this.M = GORE_MODES[this._mode]; this.pts.material.size = this.M.conf ? 0.12 : 0.075; }
  get mode() { return this._mode; }
  get dismember() { return !!this.M.dis; }
  get confetti() { return !!this.M.conf; }

  // blood burst at impact point (or confetti, or less blood, or nothing: see GORE_MODES)
  sound(kind,p,level=1) {
    if (!this.sfx?.gore || this.M.off || this.M.conf || !p) return;
    this.sfx.gore(kind, level, {x:p.x,y:p.y,z:p.z});
  }
  hit(point, dir, amount = 1, fx) {
    const M = this.M; if (M.off) return;
    amount *= M.blood;
    this.sound("entry",point,Math.min(1.25,amount));
    const D = this.drops, n = Math.round(16 * amount * (M.conf ? 1.6 : 1)), d = dir.clone().setY(Math.max(dir.y, 0)).normalize(), ca = D.g.attributes.color;
    for (let i = 0; i < n; i++) {
      const idx = D.k++ % D.N, q = D.list[idx];
      q.p.copy(point); q.conf = !!M.conf; q.ph = Math.random() * 6.28;
      if (q.conf) { const c = confColor(); ca.setXYZ(idx, c.r, c.g, c.b); } else { const r = 0.085 + Math.random() * 0.07; ca.setXYZ(idx, r, r * 0.05, r * 0.06); }
      const back = Math.random() < 0.32 ? -0.65 : 1;
      q.v.set(d.x * back * (2.2 + Math.random() * 4.5) + (Math.random() - 0.5) * 2.4, 0.6 + Math.random() * 2.8, d.z * back * (2.2 + Math.random() * 4.5) + (Math.random() - 0.5) * 2.4);
      q.life = q.conf ? 3.2 : 1.7;
      if (q.conf) q.v.multiplyScalar(1.15).setY(q.v.y + 1.5);
    }
    ca.needsUpdate = true;
    if (fx && !M.conf) fx.puff(point, d.clone().multiplyScalar(0.8), 0.35 + amount * 0.22, 0.52, 0x5a0808, 0.72 * Math.min(1, M.blood + 0.2));
    const end = point.clone().addScaledVector(d, 3.8), h = this.world.grid.hit(point, end);
    if (h.t < 1) this.splat(point.clone().lerp(end, h.t), new THREE.Vector3(h.nx, h.ny, h.nz), 0.6 + amount * 0.42);
    const gp = point.clone().addScaledVector(d, 0.7 + Math.random() * 1.1); gp.y = this.world.heightAt(gp.x, gp.z);
    this.splat(gp, new THREE.Vector3(0, 1, 0), 0.5 + amount * 0.35);
  }

  // spawn physical bouncing flesh/skull/charred gib chunks
  spawnGibs(point, dir, count = 10, kind = "head") {
    if (!this.M.gibs) return;
    const conf = !!this.M.conf;
    const G = this.gibs, c = new THREE.Color();
    const baseDir = dir ? dir.clone().normalize() : new THREE.Vector3(0, 1, 0);
    for (let i = 0; i < count; i++) {
      const idx = G.k++ % G.N, q = G.list[idx];
      q.p.copy(point).add(new THREE.Vector3((Math.random() - 0.5) * 0.14, (Math.random() - 0.5) * 0.14, (Math.random() - 0.5) * 0.14));
      const spd = kind === "blast" ? 4.5 + Math.random() * 7.5 : 2.8 + Math.random() * 5.2;
      q.v.set(
        baseDir.x * spd * 0.75 + (Math.random() - 0.5) * spd * 1.1,
        1.6 + Math.random() * (kind === "blast" ? 5.5 : 3.6),
        baseDir.z * spd * 0.75 + (Math.random() - 0.5) * spd * 1.1
      );
      q.r.set(Math.random() * 6.28, Math.random() * 6.28, Math.random() * 6.28);
      q.w.set((Math.random() - 0.5) * 18, (Math.random() - 0.5) * 18, (Math.random() - 0.5) * 18);
      const sx = 0.55 + Math.random() * 0.95, sy = 0.4 + Math.random() * 0.7, sz = 0.55 + Math.random() * 0.95;
      q.s.set(sx, sy, sz);
      q.life = 14 + Math.random() * 6; q.rest = false; q.bounces = 0; q.i = idx;
      if (conf) { q.s.set(0.9 + Math.random(), 0.12, 0.6 + Math.random() * 0.6); c.copy(confColor()); q.life = 30; }   // paper chips, not flesh
      else if (kind === "head" && i % 4 === 0) c.setHex(0xd6ccb8);       // pale skull shard
      else if (kind === "head" && i % 5 === 1) c.setHex(0x5e1a1e);
      else if (kind === "blast" && i % 2 === 0) c.setHex(0x281414); // charred meat
      else c.setHex(i % 2 ? 0x6c0a0d : 0x4a0608);                   // dark crimson flesh
      this.gibMesh.setColorAt(idx, c);
    }
    if (this.gibMesh.instanceColor) this.gibMesh.instanceColor.needsUpdate = true;
    this.gibMesh.instanceMatrix.needsUpdate = true;
  }

  // attach a persistent 3D bullet wound / headshot cavity directly onto the struck bone
  wound(pd, bone, worldPos, worldNormal, kind = "body") {
    if (!pd || !bone || !worldPos || !this.M.wounds) return;
    if (kind === "head" && pd.headless) return;
    if (kind !== "slash") {
      const B=pd.B || {};
      this.sound(kind==="head" || bone===B.head ? "skull" : bone===B.neck ? "neck" :
        bone===B.chest || bone===B.spine ? "ribs" : "limb",worldPos,.8);
    }
    pd.wounds = pd.wounds || [];
    if (pd.wounds.length >= 6) {
      const old = pd.wounds.shift();
      if (old.parent) old.parent.remove(old);
    }
    bone.updateMatrixWorld(true);
    _lPos.copy(worldPos);
    bone.worldToLocal(_lPos);
    bone.getWorldQuaternion(_wQuat);
    _lNorm.copy(worldNormal || _zAxis).normalize().applyQuaternion(_wQuat.invert());
    if (_lNorm.lengthSq() < 1e-6) _lNorm.set(0, 0, 1);
    else _lNorm.normalize();
    // keep the decal sitting right on the surface so it never hides inside the skull/torso
    const maxR = kind === "head" ? 0.105 : 0.14;
    if (_lPos.length() > maxR) _lPos.setLength(maxR);
    _lPos.addScaledVector(_lNorm, kind === "head" ? 0.014 : 0.012);

    const mesh = new THREE.Mesh(this.woundGeo, kind === "head" ? this.headWoundMat : kind === "slash" ? this.slashWoundMat : this.bodyWoundMat);
    const sz = kind === "head" ? 0.046 + Math.random() * 0.014 : kind === "slash" ? 0.14 + Math.random() * 0.05 : 0.058 + Math.random() * 0.02;
    mesh.scale.set(sz, sz, 1);
    mesh.position.copy(_lPos);
    mesh.quaternion.setFromUnitVectors(_zAxis, _lNorm);
    mesh.rotateZ(Math.random() * 6.28);
    mesh.renderOrder = 3;
    bone.add(mesh);
    pd.wounds.push(mesh);
  }

  // shotgun / close explosion decapitation: vanishes head, adds bloody neck stump + exposed spine + gibs + arterial fountain
  decapitate(pd, dir, point, fx, whole = false) {
    if (!pd || pd.headless || !pd.B) return;
    if (!this.M.dis) { if (point) this.hit(point, dir || new THREE.Vector3(0, 1, 0), 2, fx); return; }
    this.sound("sever",point);
    this.sound("neck",point);
    pd.headless = true;
    if (pd.rag && pd.rag.cut) pd.rag.cut(["top"], "neck");
    // collapse head bone so skinned head geometry shrinks cleanly inside the neck stump
    if (pd.B.head) pd.B.head.scale.setScalar(0.001);
    // hide head accessories & hair
    if (pd.h && pd.h.parts) {
      for (const slot of HEAD_SLOTS) if (pd.h.parts[slot] && pd.h.parts[slot].mesh) pd.h.parts[slot].mesh.visible = false;
    }
    if (pd.helmet) pd.helmet.visible = false;
    // remove any existing wounds on the now-destroyed head
    if (pd.wounds && pd.B.head) {
      pd.wounds = pd.wounds.filter((w) => { if (w.parent === pd.B.head) { pd.B.head.remove(w); return false; } return true; });
    }
    // build/attach ragged bloody neck stump to neck01
    if (!pd.neckStump) {
      const st = new THREE.Group();
      const collar = new THREE.Mesh(this.stumpGeos.collar, this.stumpMat); collar.position.y = 0.03; st.add(collar);
      const cav = new THREE.Mesh(this.stumpGeos.cavity, this.cavityMat); cav.position.y = 0.066; st.add(cav);
      const spine = new THREE.Mesh(this.stumpGeos.spine, this.boneMat); spine.position.set(0, 0.07, -0.015); st.add(spine);
      for (let i = 0; i < 6; i++) {
        const a = (i / 6) * Math.PI * 2;
        const ch = new THREE.Mesh(this.stumpGeos.chunk, i % 2 ? this.meatMat : this.stumpMat);
        ch.position.set(Math.cos(a) * 0.045, 0.058 + (i % 2) * 0.015, Math.sin(a) * 0.045);
        ch.scale.set(0.8 + (i % 3) * 0.3, 1.1, 0.8);
        st.add(ch);
      }
      pd.neckStump = st;
      pd.B.neck.add(st);
    }
    pd.neckStump.visible = true;

    const pt = point || _wPos.setFromMatrixPosition(pd.B.neck.matrixWorld);
    this.hit(pt, dir || new THREE.Vector3(0, 1, 0), whole ? 2.4 : 3.6, fx);
    this.spawnGibs(pt, dir, whole ? 4 : 16, whole ? "flesh" : "head");
    if (fx) {
      fx.puff(pt, (dir || new THREE.Vector3(0, 1, 0)).clone().multiplyScalar(1.3), 0.85, 1.1, 0x5c0608, 0.85);
      fx.sparks(pt, 16, dir || new THREE.Vector3(0, 1, 0), 4.2, 0x520608, 0.65);
    }
    // pulsing arterial blood fountain from neck stump
    this.fountains.push({ pd, bone: pd.neckStump, t: 4.2, cd: 0, fx });
  }

  /* ---- dismemberment ----
     sever(pd, part, at): part "armL" | "armR" | "legL" | "legR" | "head" | "torso"; at "distal" (below the elbow/knee) or "root".
     The real body part comes away: the person's own rig is cloned (clothes, skin, hair, the lot), everything but the
     part collapsed to nothing, and the piece tumbles as a two-point body. The body keeps a ragged stump that pumps. */
  sever(pd, part, at = "distal", o = {}) {
    if (!pd || !pd.B || !pd.h) return false;
    if (!this.M.dis) return false;
    pd.cuts = pd.cuts || {}; pd.cutBones = pd.cutBones || []; pd.stumps = pd.stumps || [];
    // progressive dismemberment: hacking an already-distal limb upgrades cleanly to root
    if (part !== "head" && part !== "torso" && pd.cuts[part] === "distal") at = "root";
    const spec = CUTS[part] && (CUTS[part][at] || CUTS[part].root); if (!spec) return false;
    if (part === "head" ? pd.headless : part === "torso" ? pd.bisected : (pd.cuts[part] === "root" || pd.cuts[part] === at)) return false;
    if (pd.bisected && (part === "head" || part === "armL" || part === "armR")) return false;
    const B = pd.B, bone = spec.bone(B), fx = o.fx, dir = o.dir ? o.dir.clone() : new THREE.Vector3(0, 0.3, 1);
    if (!bone) return false;
    pd.h.group.updateMatrixWorld(true);
    const cutAt = new THREE.Vector3().setFromMatrixPosition(bone.matrixWorld);
    // the piece, before anything on the body changes
    if (!o.noPiece) this.piece(pd, bone, spec, cutAt, dir, Object.assign({ part }, o));
    if (part === "head") { this.decapitate(pd, dir, cutAt, fx, true); pd.hackCount = (pd.hackCount || 0) + 1; return true; }
    this.sound(o.crush ? "crush" : "sever",cutAt);
    pd.cuts[part] = at;
    pd.hackCount = (pd.hackCount || 0) + 1;
    if (part === "torso") {
      pd.bisected = true;
      // hide any head/upper accessories on the remaining lower half so nothing floats
      if (pd.h && pd.h.parts) {
        for (const slot of HEAD_SLOTS) if (pd.h.parts[slot] && pd.h.parts[slot].mesh) pd.h.parts[slot].mesh.visible = false;
      }
      if (pd.helmet) pd.helmet.visible = false;
      if (pd.neckStump) pd.neckStump.visible = false;
      this.fountains = this.fountains.filter((f) => f.pd !== pd);
    }
    if (!pd.cutBones.includes(bone)) pd.cutBones.push(bone);
    bone.scale.setScalar(0.001);
    if (pd.rag) { pd.rag.cut(spec.gone, spec.pivot); pd.rag.cutBones = pd.cutBones; }
    // the stump: on the bone above, where the cut bone starts, facing out along the limb
    const st = this.stump(spec.stump); st.position.copy(bone.position); bone.parent.add(st); pd.stumps.push(st);
    if (pd.wounds) pd.wounds = pd.wounds.filter((w) => { let p = w.parent; while (p && p !== bone) p = p.parent; if (p === bone) { w.parent.remove(w); return false; } return true; });
    this.hit(cutAt, dir, part === "torso" ? 3.8 : 2.5, fx);
    this.spawnGibs(cutAt, dir, part === "torso" ? 16 : o.crush ? 10 : 6, part === "torso" ? "head" : "flesh");
    if (fx) fx.puff(cutAt, dir.clone().multiplyScalar(0.9), part === "torso" ? 0.85 : 0.55, 0.9, 0x5c0608, 0.82);
    this.fountains.push({ pd, bone: st, t: part === "torso" ? 5.0 : part.startsWith("leg") ? 3.8 : 2.8, cd: 0, fx, weak: at === "distal" });
    return true;
  }

  // repeated hacking/chopping into a corpse or torso: sprays directional arterial blood, leaves slash gashes & flings meat/bone chunks
  hack(pd, bone, point, dir, fx) {
    if (!pd || this.M.off) return;
    pd.hackCount = (pd.hackCount || 0) + 1;
    const d = dir ? dir.clone().normalize() : new THREE.Vector3(0, 0.4, 1);
    this.hit(point, d, 2.4, fx);
    this.spawnGibs(point, d, 8, "flesh");
    if (bone) this.wound(pd, bone, point, d.clone().negate(), "slash");
    const g = this.world.heightAt(point.x, point.z);
    for (let i = 0; i < 3; i++) {
      const a = Math.random() * 6.28, r = 0.25 + Math.random() * 0.65;
      this.splat(new THREE.Vector3(point.x + Math.cos(a) * r, g, point.z + Math.sin(a) * r), new THREE.Vector3(0, 1, 0), 0.35 + Math.random() * 0.38);
    }
    if (fx && !this.M.conf) fx.puff(point, d.clone().multiplyScalar(1.0), 0.6, 0.85, 0x5c0608, 0.8);
  }

  // repeated blunt beating (fists / bat) on a downed or dead body: heavy bruising, blood spray, pulp wounds, and flesh chunks
  pulp(pd, bone, point, dir, fx, heavy = false) {
    if (!pd || this.M.off) return;
    pd.hackCount = (pd.hackCount || 0) + 1;
    const d = dir ? dir.clone().normalize() : new THREE.Vector3(0, 0.4, 1);
    this.hit(point, d, heavy ? 2.2 : 1.5, fx);
    this.spawnGibs(point, d, heavy ? 7 : 4, "flesh");
    if (bone) this.wound(pd, bone, point, d.clone().negate(), heavy ? "head" : "body");
    const g = this.world.heightAt(point.x, point.z);
    const n = heavy ? 3 : 2;
    for (let i = 0; i < n; i++) {
      const a = Math.random() * 6.28, r = 0.18 + Math.random() * 0.55;
      this.splat(new THREE.Vector3(point.x + Math.cos(a) * r, g, point.z + Math.sin(a) * r), new THREE.Vector3(0, 1, 0), 0.3 + Math.random() * 0.34);
    }
    if (fx && !this.M.conf) fx.puff(point, d.clone().multiplyScalar(0.75), heavy ? 0.55 : 0.4, 0.75, 0x5c0608, 0.7);
  }

  stump(scale) {
    const st = new THREE.Group();
    const collar = new THREE.Mesh(this.stumpGeos.collar, this.stumpMat); collar.position.y = 0.012; st.add(collar);
    const cav = new THREE.Mesh(this.stumpGeos.cavity, this.meatMat); cav.position.y = 0.048; st.add(cav);
    const bn = new THREE.Mesh(this.stumpGeos.spine, this.boneMat); bn.position.y = 0.05; st.add(bn);
    for (let i = 0; i < 5; i++) {
      const a = (i / 5) * Math.PI * 2 + Math.random(), ch = new THREE.Mesh(this.stumpGeos.chunk, i % 2 ? this.meatMat : this.stumpMat);
      ch.position.set(Math.cos(a) * 0.042, 0.04 + Math.random() * 0.02, Math.sin(a) * 0.042); ch.scale.set(0.8 + Math.random() * 0.6, 1.2, 0.8); st.add(ch);
    }
    st.scale.setScalar(scale); return st;
  }
  // the part itself: a clone of the whole rig with everything but this bone's chain shrunk away
  piece(pd, bone, spec, cutAt, dir, o) {
    // the rig's userData holds its Body (bones and the group itself), which three copies with JSON and
    // throws on as circular: clone without it, then put it back
    const src = pd.h.group, ud = src.userData; src.userData = {};
    let c; try { c = cloneRig(src); } finally { src.userData = ud; }
    const by = {};
    c.traverse((n) => { if (n.isBone) by[n.name] = n; if (n.isMesh) { n.frustumCulled = false; n.castShadow = false; } });
    // only what's skinned to the rig (or hangs off a bone) comes with it: no blob shadows, phones, held props
    for (const ch of c.children) if (!ch.isBone && !ch.isSkinnedMesh) ch.visible = false;
    const kept = by[bone.name]; if (!kept) return;
    let root = kept; while (root.parent && root.parent.isBone) root = root.parent;
    // anything already gone from this body stays gone on the piece too
    for (const b of pd.cutBones || []) if (by[b.name]) by[b.name].scale.setScalar(0.001);
    if (pd.headless && by[pd.B.head.name] && bone !== pd.B.head) by[pd.B.head.name].scale.setScalar(0.001);
    root.scale.multiplyScalar(0.001);
    c.updateMatrixWorld(true);
    const ws = new THREE.Vector3(); bone.getWorldScale(ws); const ps = new THREE.Vector3(); kept.parent.getWorldScale(ps);
    kept.scale.set(ws.x / ps.x, ws.y / ps.y, ws.z / ps.z);
    // a raw end on the piece where it came away
    const cap = this.stump(spec.stump * 0.9); cap.rotation.x = Math.PI; cap.position.y = -0.008; kept.add(cap);
    c.updateMatrixWorld(true);
    // kept shifted toward root when root.scale shrank to 0.001; center c on kept's actual world position so the piece sits exactly on P.a
    const keptAt = new THREE.Vector3().setFromMatrixPosition(kept.matrixWorld);
    // two points: the cut, and the far end (the fingertips, the toes, the crown)
    const a = cutAt.clone(), b = new THREE.Vector3();
    if (spec.end) b.setFromMatrixPosition(spec.end(pd.B).matrixWorld);
    else { const nk = new THREE.Vector3().setFromMatrixPosition(pd.B.neck.matrixWorld); b.copy(a).addScaledVector(a.clone().sub(nk).normalize(), 0.22); }
    if (b.distanceToSquared(a) < 1e-4) b.copy(a).add(new THREE.Vector3(0, 0.2, 0));
    const holder = new THREE.Group(); holder.position.copy(a); c.position.sub(keptAt); holder.add(c); this.scene.add(holder);
    const v = (o.vel ? o.vel.clone() : new THREE.Vector3()).addScaledVector(dir.clone().setY(Math.max(0.25, dir.y)).normalize(), o.speed ?? 3.2);
    const P = { holder, clone: c, pd, part: o.part || (spec.end ? "limb" : "head"), a, b, oa: a.clone().addScaledVector(v, -PH), ob: b.clone().addScaledVector(v, -PH).add(new THREE.Vector3((Math.random() - 0.5) * 0.04, -0.02, (Math.random() - 0.5) * 0.04)),
      L: a.distanceTo(b), axis: b.clone().sub(a).normalize(), roll: (Math.random() - 0.5) * 14, life: 120, drip: 0, splat: false, head: !spec.end, torso: o.part === "torso", acc: 0, stowedIn: null };
    this.parts = this.parts || [];
    this.parts.push(P);
    while (this.parts.length > 24) { const k = this.parts.findIndex((q) => !q.held && !q.stowedIn); if (k < 0) break; this.dropPiece(this.parts.splice(k, 1)[0]); }
  }
  // a piece in someone's hand: put its two ends exactly here (no physics while held)
  placePiece(P, a, b) {
    P.a.copy(a); P.b.copy(b); P.oa.copy(a); P.ob.copy(b); P.rest = 0; P.life = 120;
    const ax = _tmpS.copy(b).sub(a).normalize();
    _tmpQ.setFromUnitVectors(P.axis, ax); P.holder.quaternion.premultiply(_tmpQ); P.axis.copy(ax);
    P.holder.position.copy(P.a);
  }
  // let go of it at velocity v (and a tumble)
  throwPiece(P, v, spin = 3) {
    P.held = false; P.stowedIn = null; P.holder.visible = true; P.rest = 0; P.splat = false; P.pooled = false; P.acc = 0;
    P.oa.copy(P.a).addScaledVector(v, -PH);
    P.ob.copy(P.b).addScaledVector(v, -PH).add(new THREE.Vector3((Math.random() - 0.5) * spin, Math.random() * spin, (Math.random() - 0.5) * spin).multiplyScalar(PH));
    P.roll = (Math.random() - 0.5) * 16;
  }
  stowPiece(P, car) {
    P.held = false; P.stowedIn = car; P.holder.visible = false; P.rest = 10; P.life = 120;
  }
  unstowPiece(P, pos) {
    P.stowedIn = null; P.holder.visible = true; P.rest = 0; P.life = 120; P.acc = 0;
    const b = pos.clone().addScaledVector(P.axis, P.L);
    this.placePiece(P, pos, b);
  }
  dropPiece(P) {
    this.scene.remove(P.holder);
    P.clone.traverse((n) => { if (n.isSkinnedMesh && n.skeleton) n.skeleton.dispose(); });
  }

  /* ---- under the wheels ---- */
  // the head goes under a tyre: popped flat, skull and brain across the road
  crushHead(pd, dir, fx) {
    if (!pd || pd.headless || !pd.B) return;
    const at = new THREE.Vector3().setFromMatrixPosition(pd.B.head.matrixWorld);
    this.sound("crush",at);
    this.decapitate(pd, dir, at, fx);
    const g = this.world.heightAt(at.x, at.z), up = new THREE.Vector3(0, 1, 0);
    for (let i = 0; i < 6; i++) { const a = Math.random() * 6.28, r = 0.2 + Math.random() * 0.7; this.splat(new THREE.Vector3(at.x + Math.cos(a) * r + dir.x * r, g, at.z + Math.sin(a) * r + dir.z * r), up.clone(), 0.4 + Math.random() * 0.4); }
    this.spawnGibs(new THREE.Vector3(at.x, g + 0.05, at.z), dir.clone().setY(0.1), 10, "head");
  }
  // a limb under a tyre: mangled and broken the first time (or at low speed), torn off at speed
  crushLimb(pd, limb, at, dir, speed, fx) {
    if (!pd || !pd.B || !CUTS[limb]) return false;
    if (!this.M.dis) { const p = new THREE.Vector3().setFromMatrixPosition(CUTS[limb].distal.bone(pd.B).matrixWorld); this.hit(p, dir, 1.2, fx); return false; }
    pd.mangled = pd.mangled || {};
    if (speed > 7 || (pd.mangled[limb] && speed > 3.5)) return this.sever(pd, limb, at, { dir, speed: Math.min(6, speed * 0.4), fx, crush: true });
    if (!pd.mangled[limb]) {
      pd.mangled[limb] = true;
      const spec = CUTS[limb].distal, bone = spec.bone(pd.B);
      pd.squashed = pd.squashed || []; pd.squashed.push(bone); bone.scale.set(1.25, 1, 0.5);
      if (pd.rag) pd.rag.broken[limb] = true;
      const p = new THREE.Vector3().setFromMatrixPosition(bone.matrixWorld);
      this.sound("crush",p);
      this.wound(pd, bone, p, new THREE.Vector3(0, 1, 0), "body");
      this.wound(pd, spec.bone(pd.B).parent, p, new THREE.Vector3(0, 1, 0), "body");
      this.hit(p, dir, 1.6, fx);
      this.splat(new THREE.Vector3(p.x, this.world.heightAt(p.x, p.z), p.z), new THREE.Vector3(0, 1, 0), 0.75);
      this.spawnGibs(p, dir, 3, "flesh");
    }
    return false;
  }
  // the chest or pelvis under a tyre
  crushTorso(pd, at, dir, fx) {
    if (!pd || !pd.B) return;
    const g = this.world.heightAt(at.x, at.z), up = new THREE.Vector3(0, 1, 0);
    this.sound("crush",at);
    this.hit(at, dir.clone().setY(0.2), 2.6, fx);
    for (let i = 0; i < 3; i++) this.splat(new THREE.Vector3(at.x + dir.x * (0.4 + i * 0.5), g, at.z + dir.z * (0.4 + i * 0.5)), up.clone(), 0.55 + Math.random() * 0.4);
    this.spawnGibs(at, dir.clone().setY(0.15), 6, "flesh");
    this.wound(pd, pd.B.chest, at, up, "body"); this.wound(pd, pd.B.spine, at, up, "body");
    if (!pd.torsoCrushed) { pd.torsoCrushed = true; this.pool(() => (pd.rag ? pd.rag.p[2] : null)); }
  }

  // exploded / charred body: scorched dark skin & clothes, blast gibs, shrapnel wounds, rising smoke
  charBody(pd, blastOrigin, dist = 3, fx) {
    if (!pd || !pd.h || this.M.off) return;
    pd.exploded = true;
    if (!pd._origMats && this.M.char) {
      pd._origMats = [];
      pd.h.group.traverse((m) => {
        if (!m.isMesh || !m.material) return;
        const mat = m.material;
        if ((mat === pd.h.bodyMat || (mat.userData && mat.userData.hi === pd.h.bodyMat)) && pd.h.bodyMat && pd.h.bodyMat.userData && pd.h.bodyMat.userData.u) {
          const u = pd.h.bodyMat.userData.u;
          pd._origMats.push({ mat, u, tone: u.tone.value, color: mat.color ? mat.color.getHex() : null });
          u.tone.value = -2.2; // deep charred skin tone
          if (mat.color) mat.color.setHex(0x3a201c);
        } else if (mat.color && (m.name === "body" || m.name === "head" || m.name === "outfit" || m.name === "shoes" || m.name === "hair")) {
          // clone material before charring so other NPCs aren't affected
          const cloned = mat.clone();
          pd._origMats.push({ mesh: m, origMat: mat, clonedMat: cloned });
          cloned.color.multiplyScalar(0.22);
          cloned.color.r = Math.min(1, cloned.color.r + 0.08);
          m.material = cloned;
        }
      });
    }
    const at = pd.B ? _wPos.setFromMatrixPosition(pd.B.chest.matrixWorld).clone() : pd.h.group.position.clone().setY(pd.h.group.position.y + 1);
    const outDir = blastOrigin ? at.clone().sub(new THREE.Vector3(blastOrigin.x, at.y - 0.5, blastOrigin.z)).normalize() : new THREE.Vector3(0, 1, 0);
    this.hit(at, outDir, dist < 4.5 ? 3.2 : 1.8, fx);
    if (dist < 5.5) this.spawnGibs(at, outDir, dist < 3.5 ? 14 : 7, "blast");
    if (pd.B) {
      this.wound(pd, pd.B.chest, at, outDir, "body");
      if (dist < 3.4 && !pd.headless) this.decapitate(pd, outDir, _wPos.setFromMatrixPosition(pd.B.neck.matrixWorld).clone(), fx);
    }
    this.smokers.push({ pd, t: 8.5, cd: 0, fx });
  }

  // cleanly undo decapitation, wounds, and charring when a pooled ped/cop revives or despawns
  clearBody(pd) {
    if (!pd) return;
    if (pd.B && pd.B.head) pd.B.head.scale.set(1, 1, 1);
    if (pd.h && pd.h.parts) {
      for (const slot of HEAD_SLOTS) if (pd.h.parts[slot] && pd.h.parts[slot].mesh) pd.h.parts[slot].mesh.visible = true;
    }
    if (pd.helmet) pd.helmet.visible = !!pd.swat;
    if (pd.neckStump) pd.neckStump.visible = false;
    if (pd.wounds) {
      for (const w of pd.wounds) if (w.parent) w.parent.remove(w);
      pd.wounds.length = 0;
    }
    if (pd._origMats) {
      for (const r of pd._origMats) {
        if (r.mesh) { r.mesh.material = r.origMat; if (r.clonedMat) r.clonedMat.dispose(); }
        else if (r.mat) {
          if (r.u && r.u.tone) r.u.tone.value = r.tone;
          else if (r.mat.userData && r.mat.userData.u) r.mat.userData.u.tone.value = r.tone;
          if (r.color !== null && r.mat.color) r.mat.color.setHex(r.color);
        }
      }
      pd._origMats = null;
    }
    if (pd.cutBones) { for (const b of pd.cutBones) b.scale.set(1, 1, 1); pd.cutBones.length = 0; }
    if (pd.squashed) { for (const b of pd.squashed) b.scale.set(1, 1, 1); pd.squashed.length = 0; }
    if (pd.stumps) { for (const s of pd.stumps) if (s.parent) s.parent.remove(s); pd.stumps.length = 0; }
    pd.cuts = null; pd.mangled = null; pd.torsoCrushed = false; pd.bisected = false; pd.hackCount = 0;
    if (this.parts) this.parts = this.parts.filter((P) => { if (P.pd === pd) { if (P.held || P.stowedIn) { P.pd = null; return true; } this.dropPiece(P); return false; } return true; });
    pd.headless = false; pd.exploded = false;
    this.fountains = this.fountains.filter((f) => f.pd !== pd);
    this.smokers = this.smokers.filter((s) => s.pd !== pd);
  }

  splat(p, n, size, flow) {
    const M = this.M; if (M.off || Math.random() > M.splat) return;
    if (M.conf) {   // a scatter of confetti on the wall / the ground
      const m = this._m, q = this._q.setFromUnitVectors(this._z, n.lengthSq() ? n.normalize() : n.set(0, 1, 0));
      q.multiply(new THREE.Quaternion().setFromAxisAngle(this._z, Math.random() * 6.28));
      m.compose(p.clone().addScaledVector(n, 0.02), q, new THREE.Vector3(size * 1.2, size * 1.2, size * 1.2));
      this.confSplats.setMatrixAt(this.csi % 110, m); this.csi++; this.confSplats.count = Math.min(110, this.csi); this.confSplats.instanceMatrix.needsUpdate = true; return;
    }
    const maxS = this.maxSplats || 110;
    const m = this._m, q = this._q.setFromUnitVectors(this._z, n.lengthSq() ? n.normalize() : n.set(0, 1, 0));
    const streak = flow && Math.hypot(flow.x, flow.z) > 1;
    const angle = streak ? Math.atan2(-flow.z, flow.x) : Math.random() * 6.28;
    q.multiply(new THREE.Quaternion().setFromAxisAngle(this._z, angle));
    const width = streak ? .32 : .55 + Math.random() * .45;
    m.compose(p.clone().addScaledVector(n, .02), q, new THREE.Vector3(size, size * width, size));
    this.splats.setMatrixAt(this.si % maxS, m); this.si++; this.splats.count = Math.min(maxS, this.si); this.splats.instanceMatrix.needsUpdate = true;
  }

  pool(at) {
    const M = this.M; if (M.off || M.pool <= 0) return;
    const mesh = new THREE.Mesh(this.poolGeo, M.conf ? this.confPoolMat : this.poolMat); mesh.scale.setScalar(0.01); mesh.renderOrder = 2; this.scene.add(mesh);
    mesh.visible = false;
    mesh.rotation.y = Math.random()*Math.PI*2;
    this.pools.push({ mesh, at, marks: 0, t: 0, size: (0.9 + Math.random() * 0.65) * M.pool });
    if (this.pools.length > 24) { const o = this.pools.shift(); this.scene.remove(o.mesh); }
  }

  snapshotNear(x, z, r) {
    const m = this._m, p = new THREE.Vector3(), splats = [], pools = [];
    for (let i = 0; i < this.splats.count; i++) {
      this.splats.getMatrixAt(i, m); p.setFromMatrixPosition(m);
      const e = m.elements, sc = Math.hypot(e[0], e[1], e[2]);
      if (sc > 1e-4 && Math.hypot(p.x - x, p.z - z) < r) splats.push(m.clone());
    }
    for (const P of this.pools) { if (!P.mesh.visible) continue; const q = P.mesh.position; if (Math.hypot(q.x - x, q.z - z) < r) pools.push({ x: q.x, y: q.y, z: q.z, angle: P.mesh.rotation.y, s: P.size }); }
    return { splats, pools };
  }

  restore(snap) {
    if (this.M.off || this.M.conf) return;
    const maxS = this.maxSplats || 110;
    for (const m of snap.splats) { this.splats.setMatrixAt(this.si % maxS, m); this.si++; }
    this.splats.count = Math.min(maxS, this.si); this.splats.instanceMatrix.needsUpdate = true;
    for (const q of snap.pools) {
      const mesh = new THREE.Mesh(this.poolGeo, this.poolMat); mesh.position.set(q.x, q.y, q.z); mesh.rotation.y = q.angle || 0; mesh.scale.setScalar(q.s); mesh.renderOrder = 2; this.scene.add(mesh); this.pools.push({ mesh, at: null, t: 99, size: q.s });
      while (this.pools.length > 24) { const o = this.pools.shift(); this.scene.remove(o.mesh); }
    }
  }

  clearNear(x, z, r) {
    const m = this._m, p = new THREE.Vector3(), zero = new THREE.Matrix4().makeScale(0, 0, 0);
    for (let i = 0; i < this.splats.count; i++) { this.splats.getMatrixAt(i, m); p.setFromMatrixPosition(m); if (Math.hypot(p.x - x, p.z - z) < r) this.splats.setMatrixAt(i, zero); }
    for (let i = 0; i < this.confSplats.count; i++) { this.confSplats.getMatrixAt(i, m); p.setFromMatrixPosition(m); if (Math.hypot(p.x - x, p.z - z) < r) this.confSplats.setMatrixAt(i, zero); }
    this.confSplats.instanceMatrix.needsUpdate = true;
    this.splats.instanceMatrix.needsUpdate = true;
    this.pools = this.pools.filter((P) => { const q = P.mesh.position; if (Math.hypot(q.x - x, q.z - z) < r) { this.scene.remove(P.mesh); return false; } return true; });
    for (const q of this.drops.list) if (Math.hypot(q.p.x - x, q.p.z - z) < r) { q.life = 0; q.p.y = -999; }
    for (let i = 0; i < this.gibs.N; i++) {
      const g = this.gibs.list[i];
      if (Math.hypot(g.p.x - x, g.p.z - z) < r) { g.life = 0; g.rest = true; g.p.y = -999; this.gibMesh.setMatrixAt(i, zero); }
    }
    this.gibMesh.instanceMatrix.needsUpdate = true;
  }

  update(dt) {
    // 1. airborne blood droplets (only upload GPU buffer when active)
    let dropDirty = false, dropSound = false, gibSound = false;
    const D = this.drops, pa = D.g.attributes.position, ca = D.g.attributes.color;
    for (let i = 0; i < D.N; i++) {
      const q = D.list[i];
      if (q.life > 0) {
        dropDirty = true;
        q.life -= dt;
        if (q.conf) { q.v.multiplyScalar(Math.exp(-1.6 * dt)); q.v.y -= 2.4 * dt; q.ph += dt * 7; q.v.x += Math.sin(q.ph) * dt * 1.4; q.v.z += Math.cos(q.ph * 0.8) * dt * 1.4; }
        else q.v.y -= 9.8 * dt;
        q.p.addScaledVector(q.v, dt);
        const g = this.world.heightAt(q.p.x, q.p.z);
        if (q.p.y <= g && !dropSound && !q.conf) { this.sound("drop",q.p); dropSound=true; }
        if (q.p.y <= g) { if (Math.random() < (q.conf ? 0.12 : 0.22)) this.splat(new THREE.Vector3(q.p.x, g, q.p.z), new THREE.Vector3(0, 1, 0), 0.18 + Math.random() * 0.24, q.v); q.life = 0; }
        if (q.life <= 0) q.p.y = -999;
        pa.setXYZ(i, q.p.x, q.p.y, q.p.z);
      }
    }
    if (dropDirty) pa.needsUpdate = true;

    // 2. bouncing physical gib chunks
    let gibDirty = false;
    const G = this.gibs;
    for (let i = 0; i < G.N; i++) {
      const q = G.list[i];
      if (q.life <= 0) continue;
      q.life -= dt;
      if (q.life <= 0) {
        this._m.makeScale(0, 0, 0); this.gibMesh.setMatrixAt(i, this._m); gibDirty = true; continue;
      }
      if (!q.rest) {
        q.v.y -= 9.8 * dt; q.p.addScaledVector(q.v, dt);
        q.r.x += q.w.x * dt; q.r.y += q.w.y * dt; q.r.z += q.w.z * dt;
        const gy = this.world.heightAt(q.p.x, q.p.z) + 0.035;
        if (q.p.y < gy) {
          q.p.y = gy;
          if (!gibSound && q.v.y < -1) { this.sound("gib",q.p,q.s.length()*.55); gibSound=true; }
          if (q.v.y < -1.0 && Math.random() < 0.65) this.splat(new THREE.Vector3(q.p.x, gy - 0.02, q.p.z), new THREE.Vector3(0, 1, 0), 0.22 + Math.random() * 0.22);
          q.v.y *= -0.32; q.v.x *= 0.48; q.v.z *= 0.48; q.w.multiplyScalar(0.45); q.bounces++;
          if (q.bounces > 3 || (Math.abs(q.v.y) < 0.25 && Math.hypot(q.v.x, q.v.z) < 0.25)) q.rest = true;
        }
        _tmpQ.setFromEuler(q.r); this._m.compose(q.p, _tmpQ, q.s);
        this.gibMesh.setMatrixAt(i, this._m); gibDirty = true;
      }
    }
    if (gibDirty) this.gibMesh.instanceMatrix.needsUpdate = true;
    this.gibMesh.visible = G.list.some((q) => q.life > 0);   // nothing to draw most of the time

    // 3. arterial neck/limb/waist fountains on severed bodies (pulsing spurt!)
    let colDirty = false;
    for (let i = this.fountains.length - 1; i >= 0; i--) {
      const f = this.fountains[i];
      f.t -= dt; f.cd -= dt;
      if (f.t <= 0 || !f.pd || !f.pd.h || !f.pd.h.group.visible || f.pd.stowedIn || !f.bone || !f.bone.parent) { this.fountains.splice(i, 1); continue; }
      if (f.cd <= 0) {
        f.cd = 0.06;
        const pulse = 0.55 + 0.45 * Math.sin(f.t * 14);
        f.bone.updateMatrixWorld(true);
        _wPos.setFromMatrixPosition(f.bone.matrixWorld);
        f.bone.getWorldQuaternion(_wQuat);
        const upDir = _lNorm.set(0, 1, 0).applyQuaternion(_wQuat).normalize();
        if (pulse>.74 && !f.sounding) this.sound("pulse",_wPos,pulse*Math.min(1,f.t/1.5));
        f.sounding=pulse>.74;
        const cnt = Math.max(1, Math.round((f.weak ? 2 : 3) * pulse * Math.min(1, f.t / 1.2)));
        for (let k = 0; k < cnt; k++) {
          const idx = D.k++ % D.N, q = D.list[idx];
          q.p.copy(_wPos); q.conf = false;
          ca.setXYZ(idx, 0.42 + Math.random() * 0.1, 0.025, 0.035); colDirty = true;
          const sp = (1.6 + Math.random() * 2.2) * pulse * Math.min(1, f.t / 1.5);
          q.v.set(upDir.x * sp + (Math.random() - 0.5) * 0.9, Math.abs(upDir.y) * sp + 0.9 + Math.random() * 1.1, upDir.z * sp + (Math.random() - 0.5) * 0.9);
          q.life = 1.2;
        }
      }
    }
    if (colDirty) ca.needsUpdate = true;

    // 4. rising smoke from charred/exploded bodies
    for (let i = this.smokers.length - 1; i >= 0; i--) {
      const s = this.smokers[i];
      s.t -= dt; s.cd -= dt;
      if (s.t <= 0 || !s.pd || !s.pd.h || !s.pd.h.group.visible || s.pd.stowedIn) { this.smokers.splice(i, 1); continue; }
      if (s.cd <= 0 && s.fx) {
        s.cd = 0.22 + Math.random() * 0.16;
        const pos = s.pd.rag ? s.pd.rag.p[0].clone() : s.pd.h.group.position.clone().setY(s.pd.h.group.position.y + 0.5);
        s.fx.puff(pos, new THREE.Vector3((Math.random() - 0.5) * 0.3, 0.9 + Math.random() * 0.5, (Math.random() - 0.5) * 0.3), 0.75, 1.3, 0x22201e, 0.45 * Math.min(1, s.t / 3));
      }
    }

    // 5. severed parts: a two-point body each, tumbling, bleeding from the cut end, then still
    if (this.parts) for (let i = this.parts.length - 1; i >= 0; i--) {
      const P = this.parts[i];
      if (P.held || P.stowedIn) continue;
      if ((P.life -= dt) <= 0) { this.dropPiece(P); this.parts.splice(i, 1); continue; }
      if (P.rest > 3) continue;
      P.acc = Math.min(P.acc + dt, 0.1); let moving = 0;
      while (P.acc >= PH) {
        P.acc -= PH;
        for (const [p, o] of [[P.a, P.oa], [P.b, P.ob]]) { const vx = (p.x - o.x) * 0.995, vy = (p.y - o.y) * 0.995, vz = (p.z - o.z) * 0.995; o.copy(p); p.x += vx; p.y += vy - 9.8 * PH * PH; p.z += vz; moving += vx * vx + vy * vy + vz * vz; }
        for (let it = 0; it < 3; it++) {
          const d = _tmpS.copy(P.b).sub(P.a), l = d.length() || 1e-6, k = (l - P.L) / l * 0.5; P.a.addScaledVector(d, k); P.b.addScaledVector(d, -k);
          for (const [p, o, r] of [[P.a, P.oa, P.head ? 0.08 : P.torso ? 0.11 : 0.05], [P.b, P.ob, P.head ? 0.09 : P.torso ? 0.1 : 0.045]]) {
            const gy = this.world.heightAt(p.x, p.z) + r;
            if (p.y < gy) {
              const vy = p.y - o.y; p.y = gy; o.y = p.y + vy * 0.35;   // bounce a little
              o.x = p.x - (p.x - o.x) * 0.8; o.z = p.z - (p.z - o.z) * 0.8;   // and scrape
              if (!P.splat && vy < -0.03) { P.splat = true; this.sound("gib",p,1.5); this.splat(new THREE.Vector3(p.x, gy - r, p.z), new THREE.Vector3(0, 1, 0), 0.4); }
            }
            _wPos.copy(p); this.world.grid.resolve(_wPos, r, p.y, 0.1); p.x = _wPos.x; p.z = _wPos.z;
          }
        }
      }
      P.rest = moving < 1e-6 ? (P.rest || 0) + dt : 0;
      // turn the holder: follow the axis, and spin about it while it's moving (a head rolls)
      const ax = _tmpS.copy(P.b).sub(P.a).normalize();
      _tmpQ.setFromUnitVectors(P.axis, ax); P.holder.quaternion.premultiply(_tmpQ); P.axis.copy(ax);
      const sp = Math.hypot(P.a.x - P.oa.x, P.a.z - P.oa.z) / PH, onG = P.a.y - this.world.heightAt(P.a.x, P.a.z) < 0.12;
      const spin = onG ? sp / (P.head ? 0.1 : 0.06) * (P.roll > 0 ? 1 : -1) : P.roll; if (onG) P.roll *= 0.9;
      _wQuat.setFromAxisAngle(ax, spin * dt * (P.head ? 1 : 0.25)); P.holder.quaternion.premultiply(_wQuat);
      P.holder.position.copy(P.a);
      // the cut end bleeds for a while
      if (P.life > 108 && (P.drip -= dt) <= 0) {
        P.drip = 0.07;
        const idx = D.k++ % D.N, q = D.list[idx]; q.p.copy(P.a); q.conf = false;
        ca.setXYZ(idx, 0.4, 0.025, 0.035); ca.needsUpdate = true;
        q.v.set((Math.random() - 0.5) * 0.8, 0.4 + Math.random() * 0.8, (Math.random() - 0.5) * 0.8).addScaledVector(ax, -1.2); q.life = 1.2;
        if (onG && Math.random() < 0.3) this.splat(new THREE.Vector3(P.a.x, this.world.heightAt(P.a.x, P.a.z), P.a.z), new THREE.Vector3(0, 1, 0), 0.2 + Math.random() * 0.2);
      }
      if (P.rest > 0.4 && !P.pooled) { P.pooled = true; const at = P.a.clone(); this.pool(() => at); }
    }

    this.updatePools(dt);
  }

  updatePools(dt) {
    for (const P of this.pools) {
      if (P.t >= 12.2) continue;
      P.t += dt;
      const p = P.at && P.at();
      if (P.t >= 3) P.at = null;
      const mesh = P.mesh, last = mesh.position;
      if (p) {
        const ground = this.world.heightAt(p.x, p.z);
        const dx = p.x - last.x, dz = p.z - last.z;
        const distance = Math.hypot(dx,dz);
        // Leave fixed contact marks while a body slides. Never connect
        // teleports, airborne motion or two different street levels.
        if (p.y - ground < .85 && p.y - ground > -.45) {
          if (!mesh.visible) {
            last.set(p.x,ground+.03,p.z);
            mesh.visible = true;
          } else if (distance > .24) {
            if (distance > 3 || Math.abs(ground-last.y) > .45) P.at = null;
            else {
              if (P.marks < 8 && mesh.material === this.poolMat && this.M.pool === 1) {
                this.splat(last, _tmpS.set(0,1,0), Math.min(1.15,distance+.24),
                  {x:2*dx/distance,z:2*dz/distance});
                P.marks++;
              }
              last.set(p.x,ground+.03,p.z);
            }
          }
        }
      }
      if (!mesh.visible) continue;
      const k = Math.max(0, Math.min(1, (P.t - 1.2) / 11));
      const radius = .01 + P.size*Math.sqrt(k);
      mesh.scale.set(radius,1,radius*(.75+.25*k));
    }
  }
}
