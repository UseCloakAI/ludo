/* Fast travel — a satellite switch, voiced & graded for Offshore (Vela Keys).
   Pick a spot on the pause map (snaps to the nearest clear street if you pick a
   roof or wall). The switch runs in a tight, deliberate rhythmic cadence: three crisp
   ascending step-cuts (street -> district -> satellite above a 3D cloud deck),
   a silky high-altitude pan across the island, and three descending step-cuts
   slamming back behind your shoulders with a clean elastic settle. Every beat
   keeps the signature optical lens distortion (spring-driven Brown-Conrady
   pincushion <-> barrel), radial chromatic prism split, zoom/streak smear,
   Offshore Tide-tinted exposure bloom, brief satellite scan shimmer, and
   tightly synced D-minor WebAudio SFX. Zero per-frame allocations and pre-warmed
   cloud/city-light geometry for locked 60 FPS across all quality tiers. */
import * as THREE from "three";
import { inPoly } from "./city/roads.js?v=dev";
import { CityLights } from "./citylights.js?v=dev";
import { lanePoint, beachY, promenade, SEA, PIER, DISTRICT_NAMES, inMarina, bridgeDeckY } from "./world.js?v=dev";

export const COOLDOWN = 30;   // seconds between trips
const V = THREE.Vector3;
// crisp step-cut snap: rockets out immediately and eases smoothly into the floating hold
const snapOut = (t) => (t >= 1 ? 1 : 1 - Math.pow(1 - t, 4.2));
const linear = (t) => (t >= 1 ? 1 : t <= 0 ? 0 : t);
const smoother = (t) => t * t * t * (t * (6 * t - 15) + 10);   // C2 quintic in-out for the satellite glide
const wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a));
const decay = (k, dt) => 1 - Math.exp(-k * dt);   // frame-rate independent approach
const SPRING_H = 1 / 120;

// Offshore brand switch tints (character-colour flash)
const TINT_TIDE = new THREE.Color(0.18, 0.88, 0.82);   // Offshore Tide (#19C3B1 luminous)
const TINT_GOLD = new THREE.Color(0.96, 0.84, 0.52);   // Riviera Gold touchdown kiss
const TINT_COP_B = new THREE.Color(0.24, 0.54, 1.0);   // Precinct Blue (arrested switch)
const TINT_COP_R = new THREE.Color(0.95, 0.26, 0.30);  // Siren Coral-Red (arrested switch)

// camera boom: focus point, orbit yaw/pitch, and distance (log-interpolated so altitude steps feel uniform)
const boom = (f, yaw, pitch, dist) => ({ f, yaw, pitch, dist });
function fromCam(pos, dir, focus) {
  const t = Math.max(2, Math.min(30, new V().subVectors(focus, pos).dot(dir)));
  return boom(
    pos.clone().addScaledVector(dir, t),
    Math.atan2(-dir.x, -dir.z),
    Math.asin(Math.max(-1, Math.min(1, -dir.y))),
    t
  );
}

/* Single-draw-call 3D high-altitude cloud deck (2 stacked horizontal quads, 4 tris).
   The camera punches right through both layers on Beat 2 -> 3 and Drop 1, with
   smooth vertical proximity fade so there is zero clipping pop and full 3D parallax. */
class CloudDeck {
  constructor(scene) {
    this.scene = scene;
    this.mesh = null;
    this.alpha = 0;
  }
  build() {
    if (this.mesh) return;
    const S = 1750, ys = [172, 244];
    const pos = [], layer = [], idx = [];
    ys.forEach((y, li) => {
      const b = li * 4;
      pos.push(-S, y, -S, S, y, -S, S, y, S, -S, y, S);
      layer.push(li, li, li, li);
      idx.push(b, b + 1, b + 2, b, b + 2, b + 3);
    });
    const geo = new THREE.BufferGeometry();
    geo.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
    geo.setAttribute("aLayer", new THREE.Float32BufferAttribute(layer, 1));
    geo.setIndex(idx);
    const mat = new THREE.ShaderMaterial({
      uniforms: {
        uTime: { value: 0 },
        uAlpha: { value: 0 },
        uCov: { value: 0.45 },
        uFast: { value: 0 },
        uCol: { value: new THREE.Color(0.92, 0.95, 1.0) },
        uRim: { value: new THREE.Color(1.0, 0.78, 0.68) }
      },
      vertexShader: `
        attribute float aLayer;
        varying vec3 vWorld;
        varying float vLayer;
        void main(){
          vec4 wp = modelMatrix * vec4(position, 1.0);
          vWorld = wp.xyz;
          vLayer = aLayer;
          gl_Position = projectionMatrix * viewMatrix * wp;
        }`,
      fragmentShader: `
        uniform float uTime, uAlpha, uCov, uFast;
        uniform vec3 uCol, uRim;
        varying vec3 vWorld;
        varying float vLayer;
        float h21(vec2 p){
          vec3 q = fract(p.xyx * 0.1031);
          q += dot(q, q.yzx + 33.33);
          return fract((q.x + q.y) * q.z);
        }
        float vn(vec2 p){
          vec2 i = floor(p), f = fract(p), u = f * f * (3.0 - 2.0 * f);
          return mix(
            mix(h21(i), h21(i + vec2(1.0, 0.0)), u.x),
            mix(h21(i + vec2(0.0, 1.0)), h21(i + vec2(1.0, 1.0)), u.x),
            u.y
          );
        }
        void main(){
          // smooth proximity fade when flying straight through a cloud plane (zero hard pop)
          float dy = abs(cameraPosition.y - vWorld.y);
          float nearFade = smoothstep(8.0, 56.0, dy);
          float distXZ = length(vWorld.xz - cameraPosition.xz);
          float farFade = 1.0 - smoothstep(460.0, 1450.0, distXZ);
          // keep a semi-clear eye directly beneath the satellite so Vela Keys reads crisply while clouds billow around it
          float centerWin = mix(0.68, 1.0, smoothstep(35.0, 230.0, distXZ));
          vec2 p = vWorld.xz * (vLayer < 0.5 ? 0.0030 : 0.0020) + vec2(uTime * (0.026 + vLayer * 0.015), uTime * 0.009 + vLayer * 13.7);
          float n = vn(p) * 0.58 + vn(p * 2.15 + vec2(4.2, -3.1)) * 0.28;
          if (uFast < 0.5) n += vn(p * 4.4 + vec2(-7.3, 5.9)) * 0.14;
          else n += 0.07;
          float thr = mix(0.44, 0.26, uCov);
          float wisp = smoothstep(thr, thr + 0.26, n);
          float a = wisp * uAlpha * nearFade * farFade * centerWin * (vLayer < 0.5 ? 0.70 : 0.52);
          if (a < 0.004) discard;
          vec3 col = mix(uCol, uRim, smoothstep(0.40, 0.84, n) * 0.45);
          gl_FragColor = vec4(col, a);
        }`,
      transparent: true,
      depthWrite: false,
      depthTest: true,
      side: THREE.DoubleSide,
      fog: false
    });
    const m = new THREE.Mesh(geo, mat);
    m.frustumCulled = false;
    m.renderOrder = 4;
    m.visible = false;
    this.scene.add(m);
    this.mesh = m;
  }
  set(k, t, sky, fast) {
    if (!this.mesh && k > 0.01) this.build();
    if (!this.mesh) return;
    this.alpha += (k - this.alpha) * 0.28;
    const u = this.mesh.material.uniforms;
    u.uAlpha.value = this.alpha;
    u.uTime.value = t;
    u.uFast.value = fast ? 1 : 0;
    if (sky) {
      const n = sky.nightFactor || 0;
      const cov = typeof sky.cloudCov === "number" ? sky.cloudCov : 0.45;
      u.uCov.value = Math.max(0.38, Math.min(0.88, cov));
      // day: crisp coastal white; dusk: warm Riviera peach/lavender; night: moody silver-blue (subtle so CityLights pop)
      const dusk = Math.max(0, 1 - Math.abs(n - 0.42) * 2.6);
      u.uCol.value.setRGB(
        0.94 * (1 - n * 0.52) + dusk * 0.08,
        0.96 * (1 - n * 0.46) - dusk * 0.04,
        1.00 * (1 - n * 0.36) - dusk * 0.03
      );
      u.uRim.value.setRGB(
        1.00 * (1 - n * 0.52) + dusk * 0.14,
        0.90 * (1 - n * 0.48) - dusk * 0.06,
        0.84 * (1 - n * 0.34) - dusk * 0.05
      );
      u.uAlpha.value = this.alpha * (1 - n * 0.38);
    }
    this.mesh.visible = u.uAlpha.value > 0.008;
  }
}

export class Travel {
  constructor(o) {
    Object.assign(this, o);   // world, player, rig, camera, blit, sfx, hud, vehicles, life, setFog, onArrive, isFast
    this.active = false; this.ready = 0; this.segs = []; this.t = 0; this.alt = 0; this.clock = 0;
    this.lights = this.scene ? new CityLights(this.scene, this.world) : null;
    this.clouds = this.scene ? new CloudDeck(this.scene) : null;
    // reusable scratch vectors — zero per-frame allocations inside update()
    this._f = new V(); this._pos = new V(); this._prevPos = new V(); this._hasPrev = false; this._dir = new V();
    this._tint = TINT_TIDE.clone(); this._tintTarget = TINT_TIDE.clone();
    this._savedFar = null; this._savedSkyScale = null;
    this.fx = {
      flash: 0, ab: 0, desat: 0, vig: 0, fov: 0, fovK: 0,
      lens: 0, lensV: 0, zoom: 0, streak: 0, tilt: 0, grade: 0,
      expo: 0, tear: 0, stat: 0, roll: 0, rollV: 0, shake: 0,
      pre: 0, lift: 0, bx: 0, by: 0,
      gradeT: 0, desatT: 0, vigT: 0
    };
  }
  // pre-build aerial geometry during load warm-up so the very first fast travel has zero frame hitch
  warm() {
    if (this.lights && !this.lights.points) this.lights.build();
    if (this.clouds && !this.clouds.mesh) this.clouds.build();
    return [this.lights && this.lights.points, this.clouds && this.clouds.mesh].filter(Boolean);
  }
  get cooldown() { return Math.max(0, this.ready - performance.now() / 1000); }
  // why you can't go right now (null: you can)
  blocked() {
    if (this.active) return "Already on the way";
    if (this.life && (this.life.dead || this.life.knock > 0)) return "Not while you're down";
    if (this.vehicles && this.vehicles.driving) return "Get out of the car first";
    if (this.interiors && (this.interiors.inside || this.interiors.fadeT > 0)) return "Step outside first";
    if (this.police && this.police.wanted) return "Not while the police are after you";
    const c = this.cooldown; if (c > 0) return "Fast travel recharging " + Math.floor(c / 60) + ":" + String(Math.ceil(c % 60) % 60).padStart(2, "0");
    return null;
  }
  // is there room to stand here (not in a wall, a car or a post)?
  free(x, z) {
    const W = this.world, y = W.heightAt(x, z);
    for (const [ox, oz] of [[0, 0], [1.2, 0], [-1.2, 0], [0, 1.2], [0, -1.2]]) {
      const q = { x: x + ox, z: z + oz }; W.grid.resolve(q, 0.45, y + 0.2, 1.6);
      if (Math.abs(q.x - x - ox) + Math.abs(q.z - z - oz) > 0.02) return false;
    }
    return true;
  }
  ground(x, z) {
    const W = this.world;
    if (bridgeDeckY(x, z) !== null && x < 652) return "Mainland Viaduct";
    if (x > PIER.x0 && x < PIER.x1 && z > PIER.z0 && z < PIER.z1) return "The pier";
    if (inMarina(x, z)) return null;
    if (z > promenade(x)) return beachY(x, z) > SEA + 0.25 ? "The beach" : null;
    if (!inPoly(x, z, W.outline)) return null;
    return W.mask.get(x, z) ? "Street" : "Open ground";
  }
  // where a pick at (x, z) would land you
  check(x, z) {
    const P = this.player.pos, name = (gx, gz) => DISTRICT_NAMES[this.world.districtAt(gx, gz)] || "Vela Keys";
    const out = (gx, gz, kind, snapped) => ({ ok: true, x: gx, z: gz, kind, snapped, name: name(gx, gz), dist: Math.hypot(gx - P.x, gz - P.z) });
    const kind = this.ground(x, z);
    if (kind && this.free(x, z)) return out(x, z, kind, false);
    // a roof, a wall, a car park wall, the water's edge: the nearest pavement that's clear
    let best = null, bd = 45;
    for (const l of this.world.lanes) for (let s = 0; s <= l.L; s += 2) {
      const p = lanePoint(l, s), d = Math.hypot(p.x - x, p.z - z);
      if (d < bd && this.free(p.x, p.z)) { bd = d; best = p; }
    }
    if (best) return out(best.x, best.z, "Street", true);
    const sea = !kind && !inPoly(x, z, this.world.outline);
    return { ok: false, x, z, reason: sea ? "That's the sea. Pick somewhere on land." : "Nowhere to land there. Pick a street or open ground." };
  }
  start(spot, done, force = false) {
    if ((!force && this.blocked()) || !spot || !spot.ok) return false;
    const cam = this.camera, P = this.player, s = { x: P.pos.x, z: P.pos.z }, d = { x: spot.x, z: spot.z };
    cam.getWorldDirection(this._dir);
    const far = Math.hypot(d.x - s.x, d.z - s.z);
    const heading = far > 1 ? Math.atan2(d.x - s.x, d.z - s.z) : P.yaw;
    const back = heading + Math.PI;
    const y0 = P.pos.y, yd = this.world.heightAt(d.x, d.z);
    const k0 = fromCam(cam.position, this._dir, new V(s.x, y0 + 1.2, s.z));
    // align smoothly to trip direction across the 3 hard-cut shots so every aerial frame stays rock-steady
    const yTop = k0.yaw + wrap(back - k0.yaw), sw = (f) => k0.yaw + (yTop - k0.yaw) * f;
    const s1 = new V(s.x, y0 + 1, s.z), s0 = new V(s.x, y0, s.z), d0 = new V(d.x, yd, d.z);
    // True hard-cut 3-tier satellite altitudes:
    // Shot 1 (Street/Roof, 42m -> 54m, 80°), Shot 2 (District, 152m -> 178m, 86°), Shot 3 (Satellite above clouds, 415m -> 435m, 88.5° top-down)
    const u1a = boom(s1, sw(0.35), 1.38, 42),  u1b = boom(s1, sw(0.35), 1.40, 54);
    const u2a = boom(s0, sw(0.72), 1.49, 152), u2b = boom(s0, sw(0.72), 1.50, 178);
    const u3a = boom(s0, yTop,     1.54, 415), u3b = boom(s0, yTop,     1.54, 435);
    const g1a = boom(d0, yTop,     1.54, 435), g1b = boom(d0, yTop,     1.54, 416);
    const glideDur = Math.min(2.3, Math.max(0.85, 0.55 + far / 340));
    const seg = (from, to, dur, ease, cue, rise, cut) => this.segs.push({ from, to, dur, ease, cue, rise: rise || 0, risen: false, cut: !!cut });
    this.segs = []; this.t = 0; this.i = -1; this.done = done; this.spot = spot; this.heading = heading;
    this._hasPrev = false; this._acc = 0;
    this._policeTint = spot.tint === "police";
    this._tint.copy(this._policeTint ? TINT_COP_B : TINT_TIDE);
    this._tintTarget.copy(this._tint);
    // Exact deliberate cadence: inhale -> 3 hard-cut ascending shots (~0.82s beats) -> satellite glide -> 2 hard-cut descending shots (~0.77s beats) -> shoulder dive-in -> settle
    seg(k0,  k0,  0.16, null,     "pre",   0.16, false);
    seg(u1a, u1b, 0.82, linear,   "up0",   0.18, true);
    seg(u2a, u2b, 0.82, linear,   "up1",   0.18, true);
    seg(u3a, u3b, 0.62, linear,   "up2",   0,    true);
    seg(u3b, g1a, glideDur, smoother, "glide", 0, false);
    seg(g1a, g1b, 0.34, linear,   "arrive", 0.18, false);
    seg("d2a", "d2b", 0.78, linear, "down0", 0.18, true);
    seg("d1a", "d1b", 0.76, linear, "down1", 0.18, true);
    seg("d0",  "end", 0.42, snapOut, "land",  0,   true);
    seg("end", "end", 0.18, null,   "settle", 0,   false);
    this.active = true; this.from = k0;
    // ensure Low/Very Low far plane & sky dome never clip Vela Keys from 435m satellite altitude
    this._savedFar = cam.far;
    if (cam.far < 1950) { cam.far = 1950; cam.updateProjectionMatrix(); }
    if (this.sky && this.sky.sky) {
      this._savedSkyScale = this.sky.sky.scale.x;
      if (this._savedSkyScale < 0.80) this.sky.sky.scale.setScalar(0.80);
    }
    if (this.blit) {
      this.blit.mat.uniforms.uTravel.value = 1;
      if (this.blit.mat.uniforms.uSwitchTint) this.blit.mat.uniforms.uSwitchTint.value.copy(this._tint);
    }
    if (this.sfx && this.sfx.duckAll) this.sfx.duckAll(glideDur + 7.5);
    if (this.hud && this.hud.root) this.hud.root.classList.add("travel");
    return true;
  }
  // move the player out of sight below and precompute the exact descent shots into the follow rig
  arrive() {
    const P = this.player, sp = this.spot;
    P.pos.set(sp.x, this.world.heightAt(sp.x, sp.z), sp.z);
    if (this.world.grid) this.world.grid.resolve(P.pos, 0.45);
    P.pos.y = this.world.heightAt(P.pos.x, P.pos.z); P.vel.set(0, 0, 0); P.yaw = this.heading;
    if (P.model) { P.model.position.copy(P.pos); P.model.rotation.y = P.yaw; }
    // compute exact landing follow-camera pose behind the player
    this.rig.yaw = this.heading + Math.PI; this.rig.pitch = 0.18; this.rig.cur = null;
    const save = this.camera.position.clone(), q = this.camera.quaternion.clone(), fov = this.camera.fov;
    this.rig.update(1 / 60, { take: () => [0, 0] }, P);
    this.camera.getWorldDirection(this._dir);
    const y0 = P.pos.y, end = fromCam(this.camera.position, this._dir, new V(P.pos.x, y0 + 1.2, P.pos.z));
    this.camera.position.copy(save); this.camera.quaternion.copy(q); this.camera.fov = fov; this.camera.updateProjectionMatrix();
    const g = this.segs.find((x) => x.cue === "glide").to, c = new V(P.pos.x, y0, P.pos.z), c1 = new V(P.pos.x, y0 + 1, P.pos.z);
    end.yaw = g.yaw + wrap(end.yaw - g.yaw);   // unwrap so the drop turns the short way
    const sw = (f) => g.yaw + (end.yaw - g.yaw) * f;
    this.keys = {
      d2a: boom(c,  sw(0.32), 1.50, 178), d2b: boom(c,  sw(0.32), 1.48, 152),
      d1a: boom(c1, sw(0.68), 1.40, 54),  d1b: boom(c1, sw(0.68), 1.36, 42),
      d0:  boom(c1, sw(0.92), 0.82, 16),  // final dive-in: hard-cuts just above the block then swoops behind the shoulder
      end
    };
    if (this.life) this.life.iframes = Math.max(this.life.iframes, 3);
  }
  cue(name, sg) {
    const S = this.sfx || {}, F = this.fx, shMul = this.rig ? (this.rig.shakeMul ?? 1) : 1;
    // reset previous-position tracker on hard teleport cuts so velocity motion blur doesn't spike from the instant jump
    if (sg && sg.cut) { this._hasPrev = false; F.bx = 0; F.by = 0; }
    const hop = (k, up, isLand) => {
      // unmistakable cut flash + crisp, critically-damped optical lens snap (no rubbery bounce)
      F.flash = isLand ? 0.68 : 0.60;
      F.ab = isLand ? 0.85 : 1.0;
      F.fovK = isLand ? 0.68 : 0.72;
      F.expo = isLand ? 0.95 : 1.1;
      F.tear = isLand ? 0.7 : 0.95;
      F.stat = isLand ? 0.78 : 0.98;
      F.zoom = isLand ? 0.82 : 0.95;
      F.streak = up ? 0.95 : -0.95;
      // critically damped optical lens pulse: clean barrel/pincushion punch that glides monotonically back to rest
      F.lensV = isLand ? -9.5 : (up ? 11.0 + k * 1.1 : -(9.8 + (2 - k) * 0.9));
      F.rollV = (k % 2 ? -1 : 1) * (isLand ? 0.12 : 0.20) * shMul;
      F.shake = (isLand ? 0.36 : 0.44) * shMul;
      F.pre = 0;
      if (this._policeTint) {
        this._tintTarget.copy(k === 1 ? TINT_COP_R : TINT_COP_B);
      } else {
        this._tintTarget.copy(isLand ? TINT_GOLD : TINT_TIDE);
      }
      if (S.switchHop) S.switchHop(up, k);
    };
    if (name === "pre") {
      F.gradeT = 0.18; F.desatT = 0.12; F.vigT = 0.16;
      return;
    }
    if (name === "up0") { F.gradeT = 0.48; F.desatT = 0.28; F.vigT = 0.26; hop(0, true, false); }
    else if (name === "up1") { F.gradeT = 0.82; F.desatT = 0.46; F.vigT = 0.36; hop(1, true, false); }
    else if (name === "up2") {
      F.gradeT = 1.00; F.desatT = 0.56; F.vigT = 0.44;
      hop(2, true, false);
      this.bed = S.skyBed ? S.skyBed() : null;
    }
    else if (name === "glide") { F.zoom = 0.22; if (S.glideWhoosh) S.glideWhoosh(sg.dur); }
    else if (name === "arrive") this.arrive();
    else if (name === "down0") {
      F.gradeT = 0.72; F.desatT = 0.38; F.vigT = 0.32;
      hop(2, false, false);
      if (this.bed) { this.bed.stop(); this.bed = null; }
    }
    else if (name === "down1") { F.gradeT = 0.36; F.desatT = 0.18; F.vigT = 0.20; hop(1, false, false); }
    else if (name === "land") {
      F.gradeT = 0.0; F.desatT = 0.0; F.vigT = 0.0;
      hop(0, false, true);
      if (S.switchLand) S.switchLand();
    }
    else if (name === "settle") {
      F.gradeT = 0.0; F.desatT = 0.0; F.vigT = 0.0; F.pre = 0;
    }
  }
  pose(k) { return typeof k === "string" ? this.keys[k] : k; }
  update(dt) {
    if (!this.active) return false;
    const cam = this.camera, F = this.fx;
    this.t += dt;
    while (this.i < 0 || (this.i < this.segs.length && this.t >= this.segs[this.i].dur)) {
      if (this.i >= 0) this.t -= this.segs[this.i].dur;
      this.i++;
      if (this.i >= this.segs.length) return this.finish();
      const sg = this.segs[this.i]; if (sg.cue) this.cue(sg.cue, sg);
    }
    const sg = this.segs[this.i], a = this.pose(sg.from), b = this.pose(sg.to);
    const u = Math.min(1, this.t / sg.dur), k = sg.ease ? sg.ease(u) : 1;
    // fire tight pre-cut reversed air-suck & subtle lens inhale at the tail of each shot right before the next hard cut
    let riseP = 0;
    if (sg.rise > 0) {
      const rem = sg.dur - this.t;
      if (rem <= sg.rise) {
        riseP = Math.max(0, Math.min(1, 1 - rem / sg.rise));
        if (!sg.risen) {
          sg.risen = true;
          const nx = this.segs[this.i + 1];
          if (nx && nx.cue && this.sfx && this.sfx.switchRise) this.sfx.switchRise(Math.max(0.1, rem), /^up/.test(nx.cue));
        }
      }
    }
    const f = this._f.copy(a.f).lerp(b.f, k);
    let yaw = a.yaw + (b.yaw - a.yaw) * k;
    let pitch = a.pitch + (b.pitch - a.pitch) * k;
    let dist = Math.exp(Math.log(a.dist) + (Math.log(b.dist) - Math.log(a.dist)) * k);
    let bankRoll = 0;
    if (sg.cue === "glide") {
      const arc = Math.sin(Math.PI * k);
      dist *= 1 + 0.05 * arc;
      pitch -= 0.04 * arc;
      bankRoll = 0.012 * Math.sin(Math.PI * 2 * k);
    }
    // subtle continuous aerial drift (scales with height, zero on settle so it locks cleanly to CamRig)
    const isSettle = sg.cue === "settle";
    const hang = isSettle ? 0 : Math.max(0, Math.min(1, (dist - 22) / 180));
    yaw += 0.012 * hang * Math.sin(this.clock * 0.42);
    pitch += 0.004 * hang * Math.sin(this.clock * 0.58 + 1.2);
    const cp = Math.cos(pitch);
    const pos = this._pos.set(
      f.x + Math.sin(yaw) * cp * dist,
      f.y + Math.sin(pitch) * dist,
      f.z + Math.cos(yaw) * cp * dist
    );
    // altitude factor (0 at ground, 1 at satellite height)
    const alt = Math.max(0, Math.min(1, (pos.y - 12) / 170));
    this.alt = alt;
    // critically damped optical lens distortion + camera roll springs (zeta >= 1.0: zero overshoot/bounce!)
    const baseLens = isSettle ? 0 : 0.068 * alt * alt - 0.075 * riseP * riseP;
    const lensK = isSettle ? 320 : 200, lensC = isSettle ? 38 : 29.5;
    const rollK = isSettle ? 180 : 110, rollC = isSettle ? 28 : 22.5;
    this._acc = Math.min(0.1, (this._acc || 0) + dt);
    while (this._acc >= SPRING_H) {
      this._acc -= SPRING_H;
      F.lensV += (-lensK * (F.lens - baseLens) - lensC * F.lensV) * SPRING_H;
      F.lens += F.lensV * SPRING_H;
      F.rollV += (-rollK * F.roll - rollC * F.rollV) * SPRING_H;
      F.roll += F.rollV * SPRING_H;
    }
    // clamp lens spring inside edge-safe optical window
    F.lens = Math.max(-0.38, Math.min(0.42, F.lens));

    const hadPrev = this._hasPrev;
    const prevX = hadPrev ? this._prevPos.x : pos.x;
    const prevY = hadPrev ? this._prevPos.y : pos.y;
    const prevZ = hadPrev ? this._prevPos.z : pos.z;
    this._prevPos.copy(pos);
    this._hasPrev = true;

    cam.position.copy(pos);
    cam.lookAt(f);
    const totalRoll = F.roll * 0.4 + bankRoll;
    if (Math.abs(totalRoll) > 1e-4) cam.rotateZ(totalRoll);
    if (F.shake > 0.01 && !isSettle) {
      const sh = F.shake * F.shake * 0.0045, c = this.clock;
      cam.rotateX(sh * Math.sin(c * 29));
      cam.rotateY(sh * Math.sin(c * 21 + 1.7));
    }
    this.clock += dt;

    // true screen-space motion blur from live camera velocity (skipped on the exact hard-cut teleport frame)
    if (dt > 1e-4 && hadPrev && !isSettle) {
      const vx = (pos.x - prevX) / dt, vy = (pos.y - prevY) / dt, vz = (pos.z - prevZ) / dt;
      cam.updateMatrixWorld();
      const m = cam.matrixWorld.elements;
      const dLook = Math.max(20, pos.distanceTo(f));
      const sx = (vx * m[0] + vy * m[1] + vz * m[2]) / dLook;
      const sy = (vx * m[4] + vy * m[5] + vz * m[6]) / dLook;
      const sz = (vx * m[8] + vy * m[9] + vz * m[10]) / dLook;
      const maxMb = sg.cue === "glide" ? 0.014 : 0.022;
      const mbScale = sg.cue === "glide" ? 0.018 : 0.024;
      const tx = Math.max(-maxMb, Math.min(maxMb, -sx * mbScale));
      const ty = Math.max(-maxMb, Math.min(maxMb, -sy * mbScale));
      const sm = decay(20, dt);
      F.bx = F.bx + (tx - F.bx) * sm;
      F.by = F.by + (ty - F.by) * sm;
      const zVel = Math.min(0.42, Math.abs(sz) * 0.13);
      if (zVel > F.zoom) F.zoom = zVel;
    } else if (isSettle) {
      const sm = decay(26, dt);
      F.bx *= 1 - sm; F.by *= 1 - sm;
    }

    // night city lights + 3D high-altitude cloud wisps
    const night = this.sky ? Math.max(0, Math.min(1, (this.sky.nightFactor - 0.12) / 0.5)) : 0;
    if (this.lights) this.lights.set(night * Math.min(1, alt * 1.65), this.clock, this.blit && this.blit.mat.uniforms.res.value.y);
    if (this.clouds) {
      const cloudAmt = Math.max(0, Math.min(1, (pos.y - 80) / 140));
      this.clouds.set(cloudAmt, this.clock, this.sky, this.isFast ? this.isFast() : false);
    }
    F.lift = night * alt;

    // stepped grade & crisp cut FX decays (~120-180ms punchy flash -> razor-sharp holds)
    const gRate = isSettle ? 20 : 16;
    F.desat += (F.desatT * (1 - 0.65 * night) - F.desat) * decay(gRate, dt);
    F.vig += (F.vigT - F.vig) * decay(gRate, dt);
    F.grade += (F.gradeT - F.grade) * decay(gRate, dt);
    F.tilt += ((isSettle ? 0 : alt * alt * 0.85) - F.tilt) * decay(7, dt);
    this._tint.lerp(this._tintTarget, decay(12, dt));

    F.flash = Math.max(0, F.flash - dt * 5.2);
    F.ab = Math.max(0, F.ab - dt * 4.2);
    F.fovK = Math.max(0, F.fovK - dt * 4.4);
    F.fov += (F.fovK - F.fov) * decay(22, dt);
    F.expo = Math.max(0, F.expo - dt * 6.0);
    F.tear = Math.max(0, F.tear - dt * 10.0);
    F.stat = Math.max(0, F.stat - dt * 7.8);
    F.zoom = Math.max(0, F.zoom - dt * 5.0);
    F.streak -= F.streak * decay(8.5, dt);
    F.shake = Math.max(0, F.shake - dt * 5.0);

    // crisp, firm FOV punch (no rubbery zoom-bounce) + subtle aerial wide-angle feel at satellite height
    const baseFov = this.rig.baseFov || 70;
    const fov = baseFov - 6.5 * F.fov * F.fov + (isSettle ? 0 : 4.2 * alt);
    if (Math.abs(cam.fov - fov) > 0.01) { cam.fov = fov; cam.updateProjectionMatrix(); }
    if (this.setFog) this.setFog(alt);
    this.apply();
    return true;
  }
  apply() {
    const u = this.blit && this.blit.mat.uniforms, F = this.fx; if (!u) return;
    u.uFlash.value = F.flash * F.flash;
    u.uAb.value = F.ab;
    u.uDesat.value = F.desat;
    u.uVig.value = F.vig;
    if (u.uBlurVec) u.uBlurVec.value.set(F.bx || 0, F.by || 0);
    if (!u.uTravel) return;
    u.uLens.value = F.lens;
    u.uZoom.value = F.zoom * F.zoom;
    u.uStreak.value = F.streak * Math.abs(F.streak);
    u.uLift.value = F.lift || 0;
    u.uTilt.value = F.tilt;
    u.uGrade.value = F.grade;
    u.uExpo.value = F.expo * F.expo;
    u.uTear.value = F.tear;
    if (u.uStatic) u.uStatic.value = F.stat * F.stat;
    if (u.uSwitchTint) u.uSwitchTint.value.copy(this._tint);
  }
  finish() {
    this.active = false; this.ready = performance.now() / 1000 + COOLDOWN; this._hasPrev = false; this._acc = 0;
    Object.assign(this.fx, {
      flash: 0, ab: 0, desat: 0, vig: 0, fov: 0, fovK: 0,
      lens: 0, lensV: 0, zoom: 0, streak: 0, tilt: 0, grade: 0,
      expo: 0, tear: 0, stat: 0, roll: 0, rollV: 0, shake: 0,
      pre: 0, lift: 0, bx: 0, by: 0, gradeT: 0, desatT: 0, vigT: 0
    });
    this.apply();
    if (this.blit) this.blit.mat.uniforms.uTravel.value = 0;
    this.alt = 0;
    if (this.lights) { this.lights.on = 0; this.lights.set(0, 0); }
    if (this.clouds) { this.clouds.alpha = 0; this.clouds.set(0, 0); }
    if (this._savedFar !== null) {
      this.camera.far = this._savedFar; this._savedFar = null;
      this.camera.fov = this.rig.baseFov || 70;
      this.camera.updateProjectionMatrix();
    }
    if (this._savedSkyScale !== null && this.sky && this.sky.sky) {
      this.sky.sky.scale.setScalar(this._savedSkyScale);
      this._savedSkyScale = null;
    }
    if (this.setFog) this.setFog(0);
    if (this.bed) { this.bed.stop(); this.bed = null; }
    this.rig.cur = null; this.rig.fov = this.rig.baseFov || 70;
    if (this.hud && this.hud.root) this.hud.root.classList.remove("travel");
    if (this.onArrive) this.onArrive(this.spot);
    const cb = this.done; this.done = null; if (cb) cb();
    return false;
  }
}
