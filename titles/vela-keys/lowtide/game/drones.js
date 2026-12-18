/* Five stars: the city turns on you.

   - A city-wide siren winds up and down over the whole island.
   - Police loudspeaker drones (blue and white, lights flashing, a searchlight under each) cruise the streets round
     you, broadcasting a wanted notice: who you are (as anyone would describe you: a woman or a man, about how old,
     the hair) and what you're wearing right now (change in the wardrobe and the description changes), and where
     you were last seen.
   - Strike drones: small, black, a warhead slung under them. One comes in high, finds you, and locks on: a red line
     on you and a beep that speeds up. Break the line (get under cover, or indoors) and it has to find you again.
     Then it dives at where you'll be. It steers all the way down until the last few metres: a sharp change of
     direction (or a dive behind something solid) right before it hits is how you live. It goes off where it lands.
     They can be shot down (they're small, and fast).

   The sixth star (hidden): earned at five by downing three strike drones, killing eight more officers, or staying
   in sight for four minutes. A command drone circles high above (shoot it down and it's back to five), hunter drones
   run low and act as eyes for the police, and they pulse: a one-second blue telegraph, then every engine within
   12 m dies for five seconds. Strikes come faster. The sky goes red. Three minutes without a new crime and it
   fades back to five.

   Everything here goes away when the stars drop below five. */
import * as THREE from "three";
import { createSpotlight, updateSpotlight, setSpotlightVisible, disposeSpotlight } from "./spotlight.js?v=dev";
import { describeCar } from "./carmodels.js?v=dev";
import { inVisionCone } from "./police.js?v=dev";

const _v = new THREE.Vector3(), _w = new THREE.Vector3(), _spOrigin = new THREE.Vector3(), _spTarget = new THREE.Vector3(), UP = new THREE.Vector3(0, 1, 0);
const _anchor = new THREE.Vector3(), _vT = new THREE.Vector3(), _vVel = new THREE.Vector3(), _vPrev = new THREE.Vector3();
const _vAim = new THREE.Vector3(), _vCur = new THREE.Vector3(), _vLook = new THREE.Vector3(), _camF = new THREE.Vector3(), _probe = new THREE.Vector3();
const _hitRes = { t: 1, n: null, box: null };
const pick = (a) => a[(Math.random() * a.length) | 0];
const DIRS = ["north", "north-east", "east", "south-east", "south", "south-west", "west", "north-west"];

// what you're wearing, in words (the wardrobe's names, and the rest)
const OUTFIT = {
  male_casualsuit01: "a leather bomber jacket and jeans", male_casualsuit05: "a field jacket and jeans",
  male_casualsuit03: "a striped shirt and chinos", male_casualsuit06: "a white t-shirt and jeans",
  female_casualsuit01: "a fitted t-shirt and jeans", female_casualsuit02: "a tank top and denim shorts",
  male_casualsuit02: "a knit sweater and jeans", female_sportsuit01: "a sport top and leggings",
  female_elegantsuit01: "a blouse, tie and skirt", female_dress01: "a retro dress",
  male_worksuit01: "a work shirt and cargo pants", male_elegantsuit01: "a dark suit and tie",
  male_casualsuit04: "a hooded top and jeans"
};
const HAIR = {
  afro01: "an afro", bob01: "a bob", bob02: "a layered bob", braid01: "a braid",
  long01: "long hair", long02: "long wavy hair", medium01: "medium wavy hair",
  ponytail01: "a ponytail", short01: "short parted hair", short02: "a crew cut",
  short03: "slicked back hair", short04: "curtained hair", short05: "tousled hair",
  buzz01: "a buzz cut", bald: "a shaved head"
};
const HAT = { fedora01: ", and a fedora", cap01: ", and a baseball cap", beanie01: ", and a knit beanie" };
const _hslTmp = { h: 0, s: 0, l: 0 }, _colTmp = new THREE.Color();
function hairColour(hex) {
  _colTmp.set(hex || "#2a1c14").getHSL(_hslTmp);
  const hsl = _hslTmp;
  if (hsl.s < 0.12 && hsl.l > 0.6) return "white"; if (hsl.s < 0.12 && hsl.l > 0.35) return "grey";
  if (hsl.l < 0.1) return "black"; if (hsl.h < 0.05 && hsl.s > 0.4 && hsl.l > 0.2) return "red"; if (hsl.l < 0.22) return "dark brown"; if (hsl.l < 0.36) return "brown"; if (hsl.l < 0.5) return "light brown"; return "blond";
}
// a description anyone would give
export function describe(p) {
  if (!p) return "a suspect in dark clothes";
  const woman = p.sex < 0.5, age = Math.round((p.age || 30) / 5) * 5, decade = age < 22 ? "about twenty" : age < 30 ? "in " + (woman ? "her" : "his") + " twenties" : age < 40 ? "in " + (woman ? "her" : "his") + " thirties" : age < 50 ? "in " + (woman ? "her" : "his") + " forties" : "about " + age;
  const col = hairColour(p.hairColor), hs = HAIR[p.hair] || "hair";
  const hair = p.hair === "bald" ? "a shaved head" : (/^an? /.test(hs) ? "a " + col + " " + hs.replace(/^an? /, "") : col + " " + hs);
  const clothes = OUTFIT[p.outfit] || "dark clothes", hat = (p.hat && HAT[p.hat]) || (p.hat ? ", and a hat" : "");
  return `${woman ? "a woman" : "a man"} ${decade}, with ${hair}, wearing ${clothes}${hat}`;
}

/* ---------------- shared drone assets (zero rebuilds on spawn) ---------------- */
let _SH = null;
function markShared(obj) { obj.userData = obj.userData || {}; obj.userData.shared = true; return obj; }
function sharedAssets() {
  if (_SH) return _SH;
  _SH = {
    matBlade: markShared(new THREE.MeshLambertMaterial({ color: 0x1a1a1c })),
    matDisc: markShared(new THREE.MeshBasicMaterial({ color: 0x9aa0a8, transparent: true, opacity: 0.18, depthWrite: false })),
    matWhite: markShared(new THREE.MeshLambertMaterial({ color: 0xe8e6e0, flatShading: true })),
    matNavy: markShared(new THREE.MeshLambertMaterial({ color: 0x1d2a4a, flatShading: true })),
    matHorn: markShared(new THREE.MeshLambertMaterial({ color: 0x2a2a2e, side: THREE.DoubleSide })),
    matRed: markShared(new THREE.MeshBasicMaterial({ color: 0xff2030 })),
    matBlue: markShared(new THREE.MeshBasicMaterial({ color: 0x2060ff })),
    matBlack: markShared(new THREE.MeshLambertMaterial({ color: 0x18181a, flatShading: true })),
    matHead: markShared(new THREE.MeshLambertMaterial({ color: 0x5a5a50 })),
    matBand: markShared(new THREE.MeshLambertMaterial({ color: 0xd9a020 })),
    matEyeRed: markShared(new THREE.MeshBasicMaterial({ color: 0xff1010 })),
    matCmdWhite: markShared(new THREE.MeshLambertMaterial({ color: 0xdedcd6, flatShading: true })),
    matCmdDark: markShared(new THREE.MeshLambertMaterial({ color: 0x23262c, flatShading: true })),
    matDome: markShared(new THREE.MeshLambertMaterial({ color: 0x111418 })),
    matHunter: markShared(new THREE.MeshLambertMaterial({ color: 0x2a2f38, flatShading: true })),
    matEyeBlue: markShared(new THREE.MeshBasicMaterial({ color: 0x40a0ff })),
    matLaser: markShared(new THREE.LineBasicMaterial({ color: 0xff2020, transparent: true, opacity: 0.85, depthWrite: false })),
    matDot: markShared(new THREE.MeshBasicMaterial({ color: 0xff2020, transparent: true, opacity: 0.8, depthWrite: false })),
    geoHub: markShared(new THREE.CylinderGeometry(0.05, 0.05, 0.08, 6)),
    geoPaBody: markShared(new THREE.BoxGeometry(0.9, 0.28, 1.1)),
    geoPaStripe: markShared(new THREE.BoxGeometry(0.92, 0.08, 1.12)),
    geoPaHorn: markShared(new THREE.CylinderGeometry(0.22, 0.08, 0.34, 8, 1, true).rotateX(Math.PI / 2)),
    geoPaLight: markShared(new THREE.BoxGeometry(0.2, 0.08, 0.1)),
    geoStrikeBody: markShared(new THREE.BoxGeometry(0.42, 0.16, 0.6)),
    geoStrikeHead: markShared(new THREE.CylinderGeometry(0.09, 0.09, 0.42, 8).rotateX(Math.PI / 2)),
    geoStrikeBand: markShared(new THREE.CylinderGeometry(0.095, 0.095, 0.06, 8).rotateX(Math.PI / 2)),
    geoStrikeEye: markShared(new THREE.BoxGeometry(0.1, 0.06, 0.06)),
    geoCmdBody: markShared(new THREE.BoxGeometry(1.6, 0.4, 2.2)),
    geoCmdBelly: markShared(new THREE.BoxGeometry(1.2, 0.3, 1.6)),
    geoCmdDome: markShared(new THREE.SphereGeometry(0.28, 10, 6)),
    geoCmdLight: markShared(new THREE.BoxGeometry(0.3, 0.1, 0.14)),
    geoHunterBody: markShared(new THREE.BoxGeometry(0.5, 0.18, 0.7)),
    geoHunterEye: markShared(new THREE.BoxGeometry(0.16, 0.07, 0.06)),
    geoDot: markShared(new THREE.CircleGeometry(0.18, 10).rotateX(-Math.PI / 2)),
    geoPulseRing: markShared(new THREE.RingGeometry(0.9, 1, 40).rotateX(-Math.PI / 2)),
    rotorCache: new Map()
  };
  return _SH;
}
function rotorGeos(arm, r) {
  const S = sharedAssets(), k = arm + "|" + r;
  let e = S.rotorCache.get(k);
  if (!e) {
    e = {
      arm: markShared(new THREE.BoxGeometry(0.05, 0.04, Math.hypot(arm, arm) * 1.02)),
      blade: markShared(new THREE.BoxGeometry(r * 2, 0.01, 0.06)),
      disc: markShared(new THREE.CircleGeometry(r, 12).rotateX(-Math.PI / 2))
    };
    S.rotorCache.set(k, e);
  }
  return e;
}

/* ---------------- models ---------------- */
function rotors(g, arm, r, mat) {
  const S = sharedAssets(), rg = rotorGeos(arm, r), list = [];
  for (const [x, z] of [[arm, arm], [-arm, arm], [arm, -arm], [-arm, -arm]]) {
    const a = new THREE.Mesh(rg.arm, mat); a.position.set(x / 2, 0, z / 2); a.rotation.y = Math.atan2(x, z); g.add(a);
    const hub = new THREE.Mesh(S.geoHub, mat); hub.position.set(x, 0.05, z); g.add(hub);
    const blade = new THREE.Mesh(rg.blade, S.matBlade); blade.position.set(x, 0.1, z); g.add(blade); list.push(blade);
    const disc = new THREE.Mesh(rg.disc, S.matDisc); disc.position.set(x, 0.11, z); g.add(disc);
  }
  return list;
}
function paDrone() {
  const S = sharedAssets(), g = new THREE.Group();
  g.add(new THREE.Mesh(S.geoPaBody, S.matWhite));
  const stripe = new THREE.Mesh(S.geoPaStripe, S.matNavy); stripe.position.y = 0.02; g.add(stripe);
  const horn = new THREE.Mesh(S.geoPaHorn, S.matHorn); horn.position.set(0, -0.25, 0.4); horn.rotation.x = 0.5; g.add(horn);
  g.userData.blades = rotors(g, 0.85, 0.42, S.matNavy);
  const red = new THREE.Mesh(S.geoPaLight, S.matRed), blue = new THREE.Mesh(S.geoPaLight, S.matBlue);
  red.position.set(0.25, 0.18, 0); blue.position.set(-0.25, 0.18, 0); g.add(red, blue); g.userData.lights = [red, blue];
  const spotlight = createSpotlight({ color: 0xdceeff, opacity: 0.14, spotOpacity: 0.28, radius: 2.6 });
  g.userData.spotlight = spotlight;
  g.userData.beam = spotlight.beam;
  return g;
}
function strikeDrone() {
  const S = sharedAssets(), g = new THREE.Group();
  g.add(new THREE.Mesh(S.geoStrikeBody, S.matBlack));
  const head = new THREE.Mesh(S.geoStrikeHead, S.matHead); head.position.set(0, -0.15, 0.05); g.add(head);
  const band = new THREE.Mesh(S.geoStrikeBand, S.matBand); band.position.set(0, -0.15, 0.18); g.add(band);
  g.userData.blades = rotors(g, 0.42, 0.2, S.matBlack);
  const eye = new THREE.Mesh(S.geoStrikeEye, S.matEyeRed); eye.position.set(0, 0, 0.31); g.add(eye); g.userData.eye = eye;
  return g;
}

function commandDrone() {
  const S = sharedAssets(), g = new THREE.Group();
  g.add(new THREE.Mesh(S.geoCmdBody, S.matCmdWhite));
  const belly = new THREE.Mesh(S.geoCmdBelly, S.matCmdDark); belly.position.y = -0.36; g.add(belly);
  const dome = new THREE.Mesh(S.geoCmdDome, S.matDome); dome.position.set(0, -0.62, 0.5); g.add(dome);
  g.userData.blades = rotors(g, 1.55, 0.7, S.matCmdDark);
  const red = new THREE.Mesh(S.geoCmdLight, S.matRed), blue = new THREE.Mesh(S.geoCmdLight, S.matBlue);
  red.position.set(0.45, 0.26, 0); blue.position.set(-0.45, 0.26, 0); g.add(red, blue); g.userData.lights = [red, blue];
  return g;
}
function hunterDrone() {
  const S = sharedAssets(), g = new THREE.Group();
  g.add(new THREE.Mesh(S.geoHunterBody, S.matHunter));
  const eye = new THREE.Mesh(S.geoHunterEye, S.matEyeBlue); eye.position.set(0, -0.02, 0.38); g.add(eye); g.userData.eye = eye;
  g.userData.blades = rotors(g, 0.5, 0.24, S.matHunter);
  return g;
}
function pulseRing() {
  const S = sharedAssets();
  const m = new THREE.Mesh(S.geoPulseRing, new THREE.MeshBasicMaterial({ color: 0x50a8ff, transparent: true, opacity: 0.7, depthWrite: false, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 }));
  m.renderOrder = 3; m.frustumCulled = false; return m;
}
const LOCKDOWN = [
  "Vela Keys is under lockdown. All bridges are closed. Remain indoors until further notice.",
  "Lockdown in effect. Command has the suspect. Every unit, close in.",
  "This is a citywide lockdown. Vehicles in the area may lose power. Stay off the roads."
];

export class Drones {
  constructor(o) {
    Object.assign(this, o);   // scene, world, player, police, vehicles, life, hud, sfx, say(text, dist), rig, root, low, describe(), interiors
    this.sfx = o.sfx || {}; this.on = false; this.pa = []; this.strikes = []; this.t = 0; this.annT = 4; this.spawnT = 6; this.k = 0;
    this.cmd = null; this.hunters = []; this.rings = []; this.dead = new Set(); this.six = null; this.pulsed = new Map();
    this._blips = []; this._blipPool = []; this._targets = []; this._targetPool = [];
    this.warn = document.createElement("div"); this.warn.className = "drone-warn"; this.warn.textContent = "DRONE LOCKED ON"; if (o.root) o.root.appendChild(this.warn);
  }
  setPerf(tier = 0) {
    this.low = tier >= 1;
    this.veryLow = tier >= 2;
  }
  makeLaser() {
    const S = sharedAssets();
    const lg = new THREE.BufferGeometry(); lg.setAttribute("position", new THREE.Float32BufferAttribute([0, 0, 0, 0, 0, 0], 3));
    const laser = new THREE.Line(lg, S.matLaser); laser.frustumCulled = false; laser.visible = false; this.scene.add(laser);
    const dot = new THREE.Mesh(S.geoDot, S.matDot); dot.visible = false; this.scene.add(dot);
    return { laser, dot };
  }
  // Exterior anchor that respects stealth LKP and never chases the (4200,4200) indoor room pocket
  anchorPos(indoors) {
    if (indoors) {
      const e = this.interiors && this.interiors.inside && this.interiors.inside.e;
      if (e) return _anchor.set(e.x, e.y || 0, e.z);
      if (this.police && this.police.last) return _anchor.set(this.police.last.x, 0, this.police.last.z);
    }
    if (this.police && !this.police.seen && this.police.last) {
      return _anchor.set(this.police.last.x, 0, this.police.last.z);
    }
    return _anchor.copy(this.player.pos);
  }
  targetInto(out) { const c = this.vehicles.car; return c ? out.set(c.x, (c.y || 0) + 0.9, c.z) : out.set(this.player.pos.x, this.player.pos.y + 1.0, this.player.pos.z); }
  targetVelInto(out) { const c = this.vehicles.car; return c ? out.set(c.vx || 0, 0, c.vz || 0) : out.set(this.player.vel.x, 0, this.player.vel.z); }
  get target() { return this.targetInto(_w); }
  get targetVel() { return this.targetVelInto(new THREE.Vector3()); }
  start() {
    this.on = true; this.annT = 3; this.spawnT = 7;
    this.siren = this.sfx.citySiren ? this.sfx.citySiren() : null; if (this.siren) this.siren.set(1);
    const A = this.anchorPos(!!(this.interiors && this.interiors.inside)), wantPa = this.veryLow ? 1 : this.low ? 2 : 3;
    // reuse any PA drones that were still climbing away instead of duplicating
    for (const d of this.pa) { if (d.leave) { d.leave = false; setSpotlightVisible(d.m.userData.spotlight, true); } }
    for (let i = this.pa.length; i < wantPa; i++) {
      const m = paDrone(), a = Math.random() * 6.28, r = 60 + Math.random() * 50; m.position.set(A.x + Math.cos(a) * r, 34 + Math.random() * 10, A.z + Math.sin(a) * r);
      this.scene.add(m); this.scene.add(m.userData.spotlight.beam); this.scene.add(m.userData.spotlight.spot); this.pa.push({ m, goal: m.position.clone(), t: 0, spT: 0 });
    }
    if (this.say) this.say("All units: Code Five. Citywide alert. Drone support is authorised.", 0, true);
  }
  stop() {
    this.on = false; if (this.siren) { this.siren.stop(); this.siren = null; }
    for (const d of this.pa) { d.leave = true; setSpotlightVisible(d.m && d.m.userData.spotlight, false); }
    for (const s of this.strikes) { s.leave = true; s.v.y = Math.max(s.v.y, 4); if (s.laser) s.laser.visible = false; if (s.dot) s.dot.visible = false; }
    this.warn.classList.remove("on"); this.sixOff(true); this.six = null;
  }
  // a wanted notice: who, what, where
  announce(d, indoors) {
    const A = this.anchorPos(indoors), v = this.targetVelInto(_vVel), sp = this.police && this.police.seen && !indoors ? Math.hypot(v.x, v.z) : 0;
    const desc = this.describe ? this.describe() : "a woman";
    const street = this.police && this.police.streetAt ? this.police.streetAt(A.x, A.z) : "the street";
    const dir = sp > 2 ? DIRS[((Math.round(Math.atan2(v.x, -v.z) / (Math.PI / 4)) % 8) + 8) % 8] : null;
    const carDesc = this.vehicles.car && this.police && this.police.carKnown !== false ? describeCar(this.vehicles.car) : null;
    const lines = [
      `Attention Vela Keys. An armed and dangerous suspect is at large: ${desc}. Last seen on ${street}. Do not approach. Stay indoors.`,
      `This is the Vela Keys Police Department. We are looking for ${desc}. ${dir ? `Heading ${dir} on ${street}.` : `Near ${street}.`} If you see this person, call 911.`,
      `Citywide alert. The suspect is ${desc}. Clear the streets. Lethal force is authorised.`,
      `${carDesc ? `The suspect is driving ${carDesc}. ` : ""}Suspect: ${desc}. ${street}. All residents remain indoors.`
    ];
    const text = this.police.level >= 6 && this.k % 2 ? LOCKDOWN[(this.k++ >> 1) % LOCKDOWN.length] : lines[this.k++ % lines.length], dist = d ? d.m.position.distanceTo(A) : 0;
    if (this.say) this.say(text, dist, false);
  }
  disposeObj(o) {
    if (!o) return;
    this.scene.remove(o);
    o.traverse((m) => {
      if (m.geometry && !(m.geometry.userData && m.geometry.userData.shared)) m.geometry.dispose();
      const ms = m.material ? (Array.isArray(m.material) ? m.material : [m.material]) : [];
      for (const mt of ms) if (mt && !(mt.userData && mt.userData.shared)) mt.dispose();
    });
  }
  update(dt, indoors) {
    this.t += dt;
    const want = this.police.level >= 5 && !this.life.dead && !this.life.busted;
    if (want && !this.on) this.start(); else if (!want && this.on) this.stop();
    if (this.siren) this.siren.set(indoors ? 0.35 : 1);
    const A = this.anchorPos(indoors), spCadence = this.veryLow ? 0.1 : this.low ? 0.05 : 0;
    // the loudspeakers: wandering the streets round the last known exterior area
    for (let i = this.pa.length - 1; i >= 0; i--) {
      const d = this.pa[i], m = d.m, spRig = m.userData.spotlight; d.t -= dt;
      if (d.leave) {
        m.position.y += dt * 12; setSpotlightVisible(spRig, false);
        if (m.position.y > 120) { this.disposeObj(m); disposeSpotlight(spRig, this.scene); this.pa.splice(i, 1); }
        continue;
      }
      if (d.t <= 0 || m.position.distanceTo(d.goal) < 3) {
        const a = Math.random() * 6.28, r = 25 + Math.random() * 70, gx0 = A.x + Math.cos(a) * r, gz0 = A.z + Math.sin(a) * r;
        const clearY = Math.max(this.world.heightAt(gx0, gz0) + 12, 28 + Math.random() * 12);
        d.goal.set(gx0, clearY, gz0); d.t = 14;
      }
      _v.copy(d.goal).sub(m.position); const dl = _v.length(); if (dl > 0.1) m.position.addScaledVector(_v, Math.min(1, 9 * dt / dl));
      const yawTo = Math.atan2(_v.x, _v.z), dyaw = Math.atan2(Math.sin(yawTo - m.rotation.y), Math.cos(yawTo - m.rotation.y));
      m.position.y += Math.sin(this.t * 1.3 + i) * 0.01; m.rotation.y += dyaw * Math.min(1, dt);
      this.animate(m, dt);
      const f = (this.t * 3 + i * 0.4) % 1; m.userData.lights[0].visible = f < 0.5; m.userData.lights[1].visible = f >= 0.5;
      // volumetric spotlight: sweeps the street below and stops cleanly on roofs/walls
      setSpotlightVisible(spRig, true);
      d.spT = (d.spT || 0) - dt;
      if (d.spT <= 0) {
        d.spT = spCadence;
        _spOrigin.set(m.position.x, m.position.y - 0.25, m.position.z);
        const swX = Math.sin(this.t * 0.45 + i * 1.7) * 9, swZ = Math.cos(this.t * 0.35 + i * 2.3) * 9;
        const gx = m.position.x + swX, gz = m.position.z + swZ;
        _spTarget.set(gx, this.world.heightAt(gx, gz), gz);
        updateSpotlight(spRig, _spOrigin, _spTarget, this.world, 2.6);
      }
    }
    if (this.on && (this.annT -= dt) <= 0) {
      this.annT = 26 + Math.random() * 8;
      let best = null, bd = Infinity;
      for (const d of this.pa) { if (d.leave) continue; const dd = d.m.position.distanceTo(A); if (dd < bd) { bd = dd; best = d; } }
      if (best) this.announce(best, indoors);
    }
    if (this.on) this.tickSix(dt, indoors);
    this.stepSix(dt, indoors);
    // strike drones (a quarter faster at six; capped strictly by perf tier)
    let activeStrikes = 0;
    for (let i = 0; i < this.strikes.length; i++) if (!this.strikes[i].leave) activeStrikes++;
    const maxStrikes = this.veryLow ? 1 : this.low ? 2 : 3;
    if (this.on && !indoors && (this.spawnT -= dt) <= 0 && activeStrikes < maxStrikes) {
      this.spawnT = (8 + Math.random() * 6) * (this.police.level >= 6 ? 0.75 : 1);
      this.spawn(indoors);
    }
    let locked = false;
    for (let i = this.strikes.length - 1; i >= 0; i--) {
      const s = this.strikes[i];
      if (this.stepStrike(s, dt, indoors)) locked = locked || (!s.leave && (s.state === "lock" || s.state === "tip"));
      else { this.disposeObj(s.m); this.disposeObj(s.laser); this.disposeObj(s.dot); if (s.whine) s.whine.stop(); this.strikes.splice(i, 1); }
    }
    this.warn.classList.toggle("on", locked);
  }
  animate(m, dt) { for (const b of m.userData.blades) b.rotation.y += dt * 40; }
  spawn(indoors) {
    const A = this.anchorPos(indoors), cam = this.rig.cam;
    cam.getWorldDirection(_camF); _camF.y = 0; if (_camF.lengthSq() > 1e-4) _camF.normalize(); else _camF.set(0, 0, -1);
    // from behind the camera's view, high up
    const a = Math.atan2(-_camF.x, -_camF.z) + (Math.random() - 0.5) * 1.6, r = 55 + Math.random() * 25, m = strikeDrone();
    const sx = A.x + Math.sin(a) * r, sz = A.z + Math.cos(a) * r;
    m.position.set(sx, Math.max(this.world.heightAt(sx, sz) + 18, 45 + Math.random() * 10), sz); this.scene.add(m);
    const { laser, dot } = this.makeLaser();
    this.strikes.push({
      m, laser, dot, v: new THREE.Vector3(), state: "approach", t: 0, lockT: 0, beepT: 0,
      losT: 0, losOk: false, lost: 0, errSet: false, err: new THREE.Vector3(),
      whine: this.sfx.whine ? this.sfx.whine() : null, hold: new THREE.Vector3()
    });
  }
  // Pick a building-cleared hold point with unobstructed sightline to the target when possible
  pickHoldPoint(s, anchor, target, outdoorsAndSeen) {
    const W = this.world, base = Math.random() * 6.28;
    let bestX = anchor.x + Math.cos(base) * 18, bestZ = anchor.z + Math.sin(base) * 18;
    let bestY = Math.max(W.heightAt(bestX, bestZ) + 8, anchor.y + 20 + Math.random() * 6);
    if (outdoorsAndSeen) {
      for (let k = 0; k < 4; k++) {
        const a = base + k * (Math.PI * 0.5);
        const hx = target.x + Math.cos(a) * 18, hz = target.z + Math.sin(a) * 18;
        const hy = Math.max(W.heightAt(hx, hz) + 8, target.y + 20 + (k & 1) * 4);
        _probe.set(hx, hy, hz);
        if (W.grid.hitInto(_probe, target, false, _hitRes).t >= 1) { bestX = hx; bestY = hy; bestZ = hz; break; }
      }
    }
    s.hold.set(bestX, bestY, bestZ);
  }
  // false once it's gone
  stepStrike(s, dt, indoors) {
    const m = s.m, W = this.world, Pol = this.police;
    const A = this.anchorPos(indoors);
    const T = indoors ? _vT.copy(A).setY(A.y + 1.0) : this.targetInto(_vT);
    s.t += dt; this.animate(m, dt);
    const dist = m.position.distanceTo(T), sp = s.v.length();
    if (s.whine) s.whine.set(sp, m.position.distanceTo(A));
    s.m.userData.eye.visible = s.state === "tip" || ((this.t * (s.state === "lock" ? 8 : 2)) % 1) < 0.5;
    if (s.laser) s.laser.visible = false; if (s.dot) s.dot.visible = false;
    if (s.leave || (indoors && s.state !== "dive")) {   // off: up and away (or back to approach outside the door)
      if (s.leave) { s.v.y = Math.max(s.v.y, 4) + dt * 8; m.position.addScaledVector(s.v, dt); return m.position.y < 140; }
      if (s.state === "tip") m.rotation.x = 0;
      s.state = "approach"; s.lockT = 0; s.lost = 0;
    }
    const losStep = this.veryLow ? 0.14 : this.low ? 0.08 : 0;
    const hasSight = () => {
      if (indoors) return false;
      return W.grid.hitInto(m.position, T, false, _hitRes).t >= 1;
    };
    if (s.state === "approach") {
      // to an unobstructed spot above and to one side of the target/LKP
      const canHunt = !indoors && (!Pol || Pol.seen || dist < 42);
      if (s.hold.lengthSq() === 0 || s.t % 3 < dt) this.pickHoldPoint(s, A, T, canHunt);
      _v.copy(s.hold).sub(m.position); const dl = _v.length();
      if (dl > 1e-4) _v.multiplyScalar(Math.min(20, dl * 1.2) / dl);
      s.v.lerp(_v, Math.min(1, dt * 2)); m.position.addScaledVector(s.v, dt);
      if (dl < 4 && !indoors && (!Pol || Pol.seen || dist < 40)) {
        if (hasSight()) { s.state = "lock"; s.lockT = 0; s.lost = 0; s.losT = 0; s.losOk = true; s.errSet = false; }
      }
    } else if (s.state === "lock") {
      // holding, the red line on you; break the line and it has to find you again
      s.v.multiplyScalar(1 - Math.min(1, dt * 3)); m.position.addScaledVector(s.v, dt);
      s.losT -= dt;
      if (s.losT <= 0) { s.losT = losStep; s.losOk = hasSight(); }
      if (!s.losOk) { s.lost = (s.lost || 0) + dt; if (s.lost > 0.6) { s.state = "approach"; s.lost = 0; s.lockT = Math.max(0, s.lockT - 1); } }
      else { s.lost = 0; s.lockT += dt; }
      const p = s.lockT / 2.4; s.beepT -= dt; if (s.beepT <= 0) { s.beepT = Math.max(0.07, 0.45 * (1 - p)); if (this.sfx.beep) this.sfx.beep(m.position.distanceTo(A), p > 0.75); }
      s.laser.visible = s.dot.visible = true; const pa = s.laser.geometry.attributes.position; pa.setXYZ(0, m.position.x, m.position.y - 0.15, m.position.z); pa.setXYZ(1, T.x, T.y, T.z); pa.needsUpdate = true;
      s.dot.position.set(T.x, W.heightAt(T.x, T.z) + 0.03, T.z);
      if (s.lockT >= 2.4) { s.state = "tip"; s.t = 0; if (this.sfx.beep) this.sfx.beep(0, true); }
    } else if (s.state === "tip") {
      // a beat as it noses over (the tell: get moving now)
      m.rotation.x = -Math.min(1, s.t / 0.4) * 1.1; s.laser.visible = s.dot.visible = true;
      const pa = s.laser.geometry.attributes.position; pa.setXYZ(0, m.position.x, m.position.y - 0.15, m.position.z); pa.setXYZ(1, T.x, T.y, T.z); pa.needsUpdate = true; s.dot.position.set(T.x, W.heightAt(T.x, T.z) + 0.03, T.z);
      if (s.t > 0.4) { s.state = "dive"; s.t = 0; }
      return true;
    } else if (s.state === "dive") {
      // at where you'll be, steering hard until the last few metres; then committed
      // (not a perfect shot: it under-leads you, and each dive carries its own error of up to a couple of metres)
      if (!s.errSet) { const a = Math.random() * 6.28, r = 0.6 + Math.random() * 1.6; s.err.set(Math.cos(a) * r, 0, Math.sin(a) * r); s.errSet = true; }
      const tHit = dist / Math.max(12, sp);
      this.targetVelInto(_vVel).multiplyScalar(Math.min(1.0, tHit) * 0.5);
      _vAim.copy(T).add(_vVel).add(s.err).sub(m.position);
      if (_vAim.lengthSq() > 1e-6) _vAim.normalize(); else _vAim.set(0, -1, 0);
      if (sp > 0.1) _vCur.copy(s.v).divideScalar(sp); else _vCur.copy(_vAim);
      if (dist > 22) { const turn = Math.min(1, dt * 1.6); _vCur.lerp(_vAim, turn).normalize(); }   // inside 22 m it's committed
      const speed = Math.min(30, Math.max(sp, 8) + dt * 36); s.v.copy(_vCur).multiplyScalar(speed);
      _vPrev.copy(m.position); m.position.addScaledVector(s.v, dt);
      _vLook.copy(m.position).add(s.v); m.lookAt(_vLook);
      // it goes off: on you, on the ground, on a wall
      const gy = W.heightAt(m.position.x, m.position.z) + 0.3;
      const hitWall = W.grid.hitInto(_vPrev, m.position, false, _hitRes).t < 1;
      if ((!indoors && m.position.distanceTo(T) < 1.3) || m.position.y < gy || hitWall || s.t > 6) { this.boom(m.position, 0.62); return false; }
      return true;
    }
    if (s.state !== "dive" && sp > 0.5) m.rotation.set(0, Math.atan2(s.v.x, s.v.z), 0);
    return true;
  }
  boom(at, harm) {
    if (this.vehicles.blast) this.vehicles.blast(at.x, at.y, at.z, 0.75, null, harm);
    if (this.rig) this.rig.shake = Math.max(this.rig.shake || 0, 1.2);
  }
  // on the radar: the loudspeakers (blue diamonds), the strike drones (red, flashing when they've got you)
  blips() {
    const out = this._blips, pool = this._blipPool;
    out.length = 0; let n = 0;
    const pushBlip = (x, z, drone, locked) => {
      let b = pool[n]; if (!b) b = pool[n] = { x: 0, z: 0, drone: "", locked: false };
      b.x = x; b.z = z; b.drone = drone; b.locked = !!locked;
      out.push(b); n++;
    };
    for (let i = 0; i < this.pa.length; i++) { const d = this.pa[i]; if (!d.leave) pushBlip(d.m.position.x, d.m.position.z, "pa", false); }
    for (let i = 0; i < this.strikes.length; i++) { const s = this.strikes[i]; if (!s.leave) pushBlip(s.m.position.x, s.m.position.z, "strike", s.state === "lock" || s.state === "tip" || s.state === "dive"); }
    if (this.cmd && !this.cmd.leave) pushBlip(this.cmd.m.position.x, this.cmd.m.position.z, "cmd", false);
    for (let i = 0; i < this.hunters.length; i++) { const h = this.hunters[i]; if (!h.leave) pushBlip(h.m.position.x, h.m.position.z, "hunter", h.pulse > 0); }
    return out;
  }
  // things the guns can hit (weapons.js): every drone; a strike drone goes up at one round, a loudspeaker takes four
  targets() {
    const out = this._targets, pool = this._targetPool;
    out.length = 0; let n = 0;
    const pushTarget = (c, r, hit) => {
      let e = pool[n]; if (!e) e = pool[n] = { c: null, r: 0, hit: null };
      e.c = c; e.r = r; e.hit = hit;
      out.push(e); n++;
    };
    for (let i = 0; i < this.strikes.length; i++) {
      const s = this.strikes[i]; if (s.leave) continue;
      if (!s._hit) s._hit = () => {
        const idx = this.strikes.indexOf(s); if (idx < 0) return;
        if (this.six) this.six.downed++;
        _v.copy(s.m.position); this.boom(_v, 0.25);
        this.disposeObj(s.m); this.disposeObj(s.laser); this.disposeObj(s.dot); if (s.whine) s.whine.stop();
        this.strikes.splice(idx, 1);
      };
      pushTarget(s.m.position, 0.55, s._hit);
    }
    for (let i = 0; i < this.pa.length; i++) {
      const d = this.pa[i]; if (d.leave) continue;
      if (!d._hit) d._hit = () => {
        d.hp = (d.hp ?? 4) - 1;
        if (this.sfx.impact) this.sfx.impact("hard", d.m.position.distanceTo(this.player.pos), 0);
        if (d.hp <= 0) {
          const idx = this.pa.indexOf(d); if (idx < 0) return;
          _v.copy(d.m.position); this.boom(_v, 0.3);
          this.disposeObj(d.m);
          if (d.m.userData.spotlight) disposeSpotlight(d.m.userData.spotlight, this.scene);
          this.pa.splice(idx, 1);
        }
      };
      pushTarget(d.m.position, 1.0, d._hit);
    }
    const c = this.cmd;
    if (c && !c.leave) {
      if (!c._hit) c._hit = () => {
        c.hp--;
        if (this.sfx.impact) this.sfx.impact("hard", c.m.position.distanceTo(this.player.pos), 0);
        if (c.hp <= 0) this.cmdDown();
      };
      pushTarget(c.m.position, 1.6, c._hit);
    }
    for (let i = 0; i < this.hunters.length; i++) {
      const h = this.hunters[i]; if (h.leave) continue;
      if (!h._hit) h._hit = () => {
        h.hp--;
        if (this.sfx.impact) this.sfx.impact("hard", h.m.position.distanceTo(this.player.pos), 0);
        if (h.hp <= 0) { _v.copy(h.m.position); this.boom(_v, 0.2); this.dropHunter(h); }
      };
      pushTarget(h.m.position, 0.6, h._hit);
    }
    return out;
  }

  /* ---------------- the sixth star ---------------- */
  // at five: watch for what earns the sixth
  tickSix(dt, indoors) {
    const P = this.police;
    if (P.level < 5) { this.six = null; return; }
    if (!this.six) this.six = { downed: 0, kills0: P.copKills, seenT: 0, lostT: 0, crimeN: P.crimeN || 0, quietT: 0 };
    const S = this.six;
    if (P.level === 5) {
      let hasHunters = false;
      for (let i = 0; i < this.hunters.length; i++) if (!this.hunters[i].leave) { hasHunters = true; break; }
      if (this.cmd || hasHunters) this.sixOff();
      if (P.seen) { S.seenT += dt; S.lostT = 0; } else if ((S.lostT += dt) > 10) S.seenT = 0;
      if (S.downed >= 3 || P.copKills - S.kills0 >= 8 || S.seenT >= 240) this.sixOn(indoors);
      return;
    }
    // at six: three quiet minutes and it fades to five
    if ((P.crimeN || 0) !== S.crimeN) { S.crimeN = P.crimeN || 0; S.quietT = 0; }
    if ((S.quietT += dt) >= 180) { this.sixOff(); P.setLevel(5); this.resetEarn(); if (this.say) this.say("Command, standing down the lockdown. Back to Code Five.", 0, true); return; }
    // the command drone holds the sky; the hunters keep their numbers
    if (!this.cmd) this.spawnCmd(indoors);
    const want = this.veryLow ? 1 : this.low ? 2 : 3;
    let activeHunters = 0;
    for (let i = 0; i < this.hunters.length; i++) if (!this.hunters[i].leave) activeHunters++;
    if ((this.hunterT = (this.hunterT || 0) - dt) <= 0 && activeHunters < want) { this.hunterT = 12; this.spawnHunter(indoors); }
  }
  resetEarn() { const S = this.six; if (S) { S.downed = 0; S.seenT = 0; S.lostT = 0; S.kills0 = this.police.copKills; } }
  sixOn(indoors) {
    const P = this.police; P.setLevel(6); P.commandUp = true;
    this.six.quietT = 0; this.six.crimeN = P.crimeN || 0; this.hunterT = 0;
    if (this.hud.tip) this.hud.tip("SIX STARS. Lockdown. Shoot down the command drone to drop back to five.", 5200);
    if (this.say) this.say("All units, all drones: lockdown authorised. Command is airborne.", 0, true);
    this.annT = 4; this.spawnCmd(indoors);
  }
  sixOff(now) {
    if (this.cmd) { this.cmd.leave = true; if (now) { this.disposeObj(this.cmd.m); this.cmd = null; } }
    for (const h of this.hunters) { h.leave = true; if (now) this.disposeObj(h.m); }
    if (now) this.hunters.length = 0;
    for (const r of this.rings) this.disposeObj(r.m); this.rings.length = 0;
    this.police.commandUp = false;
  }
  spawnCmd(indoors) {
    const A = this.anchorPos(indoors), m = commandDrone(), a = Math.random() * 6.28;
    m.position.set(A.x + Math.cos(a) * 160, 90, A.z + Math.sin(a) * 160); this.scene.add(m);
    this.cmd = { m, hp: 6, a };
  }
  cmdDown() {
    const c = this.cmd; if (!c) return;
    _v.copy(c.m.position); this.boom(_v, 0.2); this.disposeObj(c.m); this.cmd = null;
    if (this.police.level >= 6) {
      this.sixOff(); this.police.setLevel(5); this.resetEarn();
      if (this.hud.tip) this.hud.tip("Command drone down. Back to five stars.", 3200);
      if (this.say) this.say("We've lost command! Lockdown is off, back to Code Five.", 0, true);
    }
  }
  spawnHunter(indoors) {
    const A = this.anchorPos(indoors), m = hunterDrone(), a = Math.random() * 6.28;
    m.position.set(A.x + Math.cos(a) * 70, 30, A.z + Math.sin(a) * 70); this.scene.add(m);
    this.hunters.push({ m, hp: 2, a: Math.random() * 6.28, goal: new THREE.Vector3(), at: new THREE.Vector3(), pulseT: 6 + Math.random() * 5, pulse: 0, v: new THREE.Vector3() });
  }
  dropHunter(h) { const i = this.hunters.indexOf(h); if (i >= 0) this.hunters.splice(i, 1); this.disposeObj(h.m); }
  // a hunter as police eyes: directional downward vision cone + close under-belly sweep + clear glass-aware LOS
  sees(x, z, to, only = null) {
    if (this.police.level < 6) return null;
    for (let i = 0; i < this.hunters.length; i++) {
      const h = this.hunters[i];
      if (h.leave || (only && only!==h)) continue; const p = h.m.position;
      if (inVisionCone(p.x, p.z, h.m.rotation.y, x, z, 38, 0.22, 10) && this.world.grid.hitInto(p, to, true, _hitRes).t >= 1) return h;
    }
    return null;
  }
  stepSix(dt, indoors) {
    const Pol = this.police, anchor = this.anchorPos(indoors);
    const c = this.cmd;
    if (c) {
      const m = c.m; this.animate(m, dt);
      if (c.leave) { m.position.y += dt * 10; if (m.position.y > 160) { this.disposeObj(m); this.cmd = null; } }
      else {
        c.a += dt * 0.08; _v.set(anchor.x + Math.cos(c.a) * 90, 72, anchor.z + Math.sin(c.a) * 90).sub(m.position);
        const dl = _v.length(); if (dl > 0.1) m.position.addScaledVector(_v, Math.min(1, 14 * dt / dl));
        m.rotation.y = c.a + Math.PI;
        const f = (this.t * 2) % 1; m.userData.lights[0].visible = f < 0.5; m.userData.lights[1].visible = f >= 0.5;
      }
    }
    for (let i = this.hunters.length - 1; i >= 0; i--) {
      const h = this.hunters[i], m = h.m; this.animate(m, dt);
      if (h.leave) { m.position.y += dt * 10; if (m.position.y > 120) this.dropHunter(h); continue; }
      // low passes around the last-known point; indoors they hang over where you went in
      h.a += dt * (0.35 + i * 0.07);
      const r = Pol.seen && !indoors ? 16 : 30;
      const gx = anchor.x + Math.cos(h.a) * r, gz = anchor.z + Math.sin(h.a) * r;
      const gy = Math.max(this.world.heightAt(gx, gz) + 6, Math.max(this.world.heightAt(anchor.x, anchor.z), 0) + 12 + i * 2);
      h.goal.set(gx, gy, gz);
      _v.copy(h.goal).sub(m.position); const dl = _v.length();
      if (dl > 1e-4) _v.multiplyScalar(Math.min(16, dl * 1.5) / dl);
      h.v.lerp(_v, Math.min(1, dt * 2)); m.position.addScaledVector(h.v, dt);
      if (h.v.lengthSq() > 0.25) m.rotation.y = Math.atan2(h.v.x, h.v.z);
      // the pulse: only at a car you're in, after a one-second telegraph
      const car = this.vehicles.car;
      if (h.pulse > 0) {
        h.pulse -= dt; m.userData.eye.visible = (this.t * 10) % 1 < 0.5;
        if (h.pulse <= 0) this.firePulse(h);
      } else if ((h.pulseT -= dt) <= 0) {
        h.pulseT = 9 + Math.random() * 5;
        if (car && !indoors && Pol.seen && m.position.distanceTo(_w.set(car.x, car.y || 0, car.z)) < 34) {
          h.pulse = 1; h.at.set(car.x, this.world.heightAt(car.x, car.z) + 0.05, car.z);
          const ring = pulseRing(); ring.position.copy(h.at); ring.scale.setScalar(12); this.scene.add(ring); this.rings.push({ m: ring, t: 0, tele: true, h });
          if (this.sfx.beep) this.sfx.beep(m.position.distanceTo(anchor), true);
        }
      } else m.userData.eye.visible = true;
    }
    for (let i = this.rings.length - 1; i >= 0; i--) {
      const r = this.rings[i]; r.t += dt;
      if (r.tele) { r.m.material.opacity = 0.35 + 0.35 * ((r.t * 6) % 1); if (r.t > 1.05 || !this.hunters.includes(r.h)) { this.disposeObj(r.m); this.rings.splice(i, 1); } continue; }
      r.m.scale.setScalar(1 + r.t * 30); r.m.material.opacity = Math.max(0, 0.8 - r.t * 1.8);
      if (r.t > 0.45) { this.disposeObj(r.m); this.rings.splice(i, 1); }
    }
    // dead engines come back after five seconds
    for (const [car, t] of this.pulsed) {
      const left = t - dt;
      if (left > 0) { this.pulsed.set(car, left); car.stalled = true; continue; }
      this.pulsed.delete(car); car.pulseT = 0;
      if (!car.wreck && !(car.dmg && car.dmg.engine >= 100)) {
        car.stalled = false;
        if (car === this.vehicles.car && !this.vehicles.engine && this.sfx.engine) this.vehicles.engine = this.sfx.engine();
      }
    }
  }
  firePulse(h) {
    const at = h.at; if (!at) return;
    const ring = pulseRing(); ring.position.copy(at); this.scene.add(ring); this.rings.push({ m: ring, t: 0 });
    if (this.sfx.crash) this.sfx.crash(0.25);
    if (this.rig) this.rig.shake = Math.max(this.rig.shake || 0, 0.4);
    const cars = this.vehicles.all ? this.vehicles.all() : (this.vehicles.cars || []).concat(this.vehicles.car ? [this.vehicles.car] : []);   // traffic and cruisers too
    let hit = false;
    for (const c of cars) {
      if (!c || c.wreck || Math.hypot(c.x - at.x, c.z - at.z) > 12) continue;
      c.stalled = true; c.pulseT = 5; this.pulsed.set(c, 5); if (c.ai) c.stun = Math.max(c.stun || 0, 5);
      if (c === this.vehicles.car) hit = true;
    }
    if (hit) {
      // Tactical synergy: strike drones actively locking onto the stalled vehicle tighten their lock slightly
      for (let i = 0; i < this.strikes.length; i++) {
        const s = this.strikes[i];
        if (!s.leave && s.state === "lock") s.lockT = Math.min(2.1, s.lockT + 0.5);
      }
      if (this.hud.tip) this.hud.tip("Engine pulse: you're dead in the water for five seconds.", 2600);
    }
  }
  getDebugInfo() {
    let pa = 0, strikes = 0, locked = 0, hunters = 0;
    for (let i = 0; i < this.pa.length; i++) if (!this.pa[i].leave) pa++;
    for (let i = 0; i < this.strikes.length; i++) {
      const s = this.strikes[i];
      if (!s.leave) { strikes++; if (s.state === "lock" || s.state === "tip" || s.state === "dive") locked++; }
    }
    for (let i = 0; i < this.hunters.length; i++) if (!this.hunters[i].leave) hunters++;
    return { on: this.on, pa, strikes, locked, hunters, cmd: !!(this.cmd && !this.cmd.leave) };
  }
}
