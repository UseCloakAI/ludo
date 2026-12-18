/* Cover-Stalking & Chasing Horror NPC System for The Vela Keys.
   Spawns up to 2 pooled PS1 humanoid stalkers that:
   - Shadow the player from behind actual city buildings and parked/stopped cars
   - Physically lean out around building corners or rise behind car hoods/trunks
     to stare motionless at the player with unnatural head tilts
   - Fire directional horror violin stings on eye contact, violently duck back
     behind cover and bound to closer cars/buildings when spotted early
   - Escalate into relentless, corner-steering screaming chases with Psycho /
     Penderecki violin screeches, racing heartbeat pulses, and predatory lunges */
import * as THREE from "three";
import { HFSM } from "../lge/ai.js?v=dev";
import { Human, loadHumanData } from "./human.js?v=dev";

const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const lerp = (a, b, t) => a + (b - a) * t;

const _vA = new THREE.Vector3();
const _vB = new THREE.Vector3();
const _vFwd = new THREE.Vector3();
const _qTmp = new THREE.Quaternion();
const _eTmp = new THREE.Euler();
const _qPt = { x: 0, z: 0 };
const _hitRes = { t: 1, nx: 0, ny: 0, nz: 0 };

const STEER_ANGLES = [0.48, -0.48, 0.96, -0.96, 1.48, -1.48, 2.05, -2.05];

// Distinct eerie stalker archetypes (gaunt, weathered, uncanny real people on the street)
const STALKER_PRESETS = [
  {
    sex: 1.0, age: 41, muscle: 0.48, weight: 0.22, height: 0.86, proportions: 0.72,
    african: 0, asian: 0, caucasian: 1, skinColor: "#c9bfb5", tone: -0.08,
    detail: { face_width: -0.16, face_length: 0.16, face_fullness: -0.68, cheekbones: 0.76, jaw: 0.35, eye_size: 0.18, eye_tilt: -0.14, brow_height: -0.35, neck: -0.12 },
    eyes: "grey", eyeShape: "wide", brows: "thin", browColor: "#171412",
    expression: "serious", facialHair: "stubble", freckles: false, blush: 0.0, underEye: 0.95,
    hair: "short03", hairColor: "#171412",
    outfit: "male_casualsuit01", topColor: "#14161a", pantsColor: "#111317",
    shoes: "shoes04", hat: null
  },
  {
    sex: 0.0, age: 36, muscle: 0.35, weight: 0.18, height: 0.78, proportions: 0.68,
    african: 0, asian: 0.25, caucasian: 0.75, skinColor: "#cbc4bc", tone: -0.05,
    detail: { face_width: -0.18, face_length: 0.14, face_fullness: -0.72, cheekbones: 0.68, jaw: -0.1, eye_size: 0.24, eye_tilt: -0.10, brow_height: -0.25, neck: -0.16 },
    eyes: "brown", eyeShape: "wide", brows: "thin", browColor: "#171412",
    expression: "neutral", facialHair: "none", freckles: false, blush: 0.0, underEye: 0.96,
    hair: "long01", hairColor: "#141212",
    outfit: "female_casualsuit02", topColor: "#18151a", pantsColor: "#121318",
    shoes: "shoes03", hat: null
  }
];

function isWaterDeep(world, x, z) {
  if (!world || !world.waterAt) return false;
  const w = world.waterAt(x, z);
  if (!w) return false;
  if (typeof w === "number") return true;
  return (w.y - (w.bed ?? w.y - 2)) > 0.45;
}

function losClear(world, ax, ay, az, bx, by, bz, glass = false) {
  if (!world || !world.grid) return true;
  _vA.set(ax, ay, az);
  _vB.set(bx, by, bz);
  return world.grid.hitInto(_vA, _vB, glass, _hitRes).t >= 0.95;
}

function spotClear(world, x, z, refY, radius = 0.36) {
  if (isWaterDeep(world, x, z)) return null;
  const y = world && world.heightAt ? world.heightAt(x, z) : refY;
  if (Math.abs(y - refY) > 5.5) return null;
  if (world && world.grid) {
    _qPt.x = x; _qPt.z = z;
    world.grid.resolve(_qPt, radius, y + 0.25, 1.8);
    if (Math.hypot(_qPt.x - x, _qPt.z - z) > 0.45) return null;
  }
  return y;
}

/* ============================================================================
   COVER DISCOVERY: REAL BUILDING CORNERS & PARKED/STOPPED CARS
   Returns { kind: "building"|"car", hideX, hideZ, peekX, peekZ, y,
             peekSide: -1|1, dist, score, carRef } or null.
   ============================================================================ */
export function findStalkerCover({
  world,
  vehicles,
  playerPos,
  camYaw = 0,
  fromX = null,
  fromZ = null,
  desiredDist = 18,
  minDist = 8.5,
  maxDist = 42,
  preferKind = null,
  avoidX = null,
  avoidZ = null,
  playerCar = null
} = {}) {
  if (!world || !playerPos) return null;
  const px = playerPos.x, py = playerPos.y || 0, pz = playerPos.z;
  const eyeY = py + 1.48;
  const fx = Math.sin(camYaw), fz = Math.cos(camYaw);

  let best = null;
  let bestScore = -Infinity;

  const evalCandidate = (kind, hx, hz, pkx, pkz, peekSide, carRef = null) => {
    const d = Math.hypot(hx - px, hz - pz);
    if (d < minDist || d > maxDist) return;
    if (avoidX !== null && avoidZ !== null && Math.hypot(hx - avoidX, hz - avoidZ) < 6.0) return;

    const hy = spotClear(world, hx, hz, py, 0.34);
    if (hy === null) return;
    const py2 = spotClear(world, pkx, pkz, py, 0.32);
    if (py2 === null) return;

    // 1) Hide position MUST be occluded from the player (crouch height behind car, chest height behind building)
    const hideCheckY = kind === "car" ? hy + 0.80 : hy + 1.28;
    const hideHidden = !losClear(world, hx, hideCheckY, hz, px, eyeY, pz, false);
    if (!hideHidden) return;

    // 2) Peek position MUST have a clear sightline to the player's eyes!
    const peekCheckY = kind === "car" ? py2 + 1.56 : py2 + 1.48;
    const peekSees = losClear(world, pkx, peekCheckY, pkz, px, eyeY, pz, true);
    if (!peekSees) return;

    // Score: ideal stalking distance, travel closeness, peripheral/ahead-flank horror geometry, kind variety
    let score = 48 - Math.abs(d - desiredDist) * 1.9;
    if (fromX !== null && fromZ !== null) {
      const travel = Math.hypot(hx - fromX, hz - fromZ);
      if (travel < 2.2) score -= 24; // avoid reusing exact same spot
      else score -= travel * 0.45;
    }

    // Prefer peripheral / flanking angles (~35°..150° from look direction) so the player catches them peeking/darting
    const toDx = (pkx - px) / (Math.hypot(pkx - px, pkz - pz) || 1);
    const toDz = (pkz - pz) / (Math.hypot(pkx - px, pkz - pz) || 1);
    const dot = toDx * fx + toDz * fz;
    if (dot > -0.35 && dot < 0.88) score += 14;
    else if (dot >= 0.88) score += 5; // straight ahead peeking around a corner/car ahead is also tense!
    else score += 9;                  // behind-back ambush cover

    if (preferKind && kind === preferKind) score += 8;
    score += Math.random() * 6; // subtle unpredictability

    if (score > bestScore) {
      bestScore = score;
      best = { kind, hideX: hx, hideZ: hz, peekX: pkx, peekZ: pkz, y: hy, peekSide, dist: d, score, carRef };
    }
  };

  // --- 1. PARKED & STOPPED CARS (vehicles.all() / vehicles.cars / world.cars.list) ---
  const carList = (vehicles && vehicles.all ? vehicles.all() : null)
    || (vehicles && vehicles.cars)
    || (world.cars && world.cars.list)
    || [];

  for (let i = 0; i < carList.length; i++) {
    const c = carList[i];
    if (!c || c.hidden || c.wreck || c === playerCar) continue;
    // Only hide behind stationary/slow cars
    if (Math.hypot(c.vx || 0, c.vz || 0) > 2.2) continue;
    const cd = Math.hypot(c.x - px, c.z - pz);
    if (cd < minDist - 2 || cd > maxDist + 3) continue;

    const hw = (c.S && c.S.hw) || 0.95;
    const hl = (c.S && c.S.hl) || 2.2;
    const a = c.a || 0;
    // Car forward axis & right axis matching vehicles/world OBB convention (-c.a)
    const fwdX = Math.sin(a), fwdZ = Math.cos(a);
    const rightX = Math.cos(a), rightZ = -Math.sin(a);

    // Direction from player to car -> far side of car is opposite player
    const ax = c.x - px, az = c.z - pz, al = Math.hypot(ax, az) || 1;
    const awayX = ax / al, awayZ = az / al;

    // Candidate A & B: crouched behind the far side of the car, peeking over/past front or rear bumper
    const sideDot = awayX * rightX + awayZ * rightZ;
    const sideSgn = sideDot >= 0 ? 1 : -1;
    const fwdDot = awayX * fwdX + awayZ * fwdZ;
    const endSgn = fwdDot >= 0 ? 1 : -1;

    // Far-flank crouch behind middle/end of car, peeking past front or rear end
    for (const endDir of [-1, 1]) {
      const hx = c.x + rightX * sideSgn * (hw + 0.68) + fwdX * endDir * (hl * 0.42);
      const hz = c.z + rightZ * sideSgn * (hw + 0.68) + fwdZ * endDir * (hl * 0.42);
      const pkx = c.x + rightX * sideSgn * (hw + 0.72) + fwdX * endDir * (hl + 0.35);
      const pkz = c.z + rightZ * sideSgn * (hw + 0.72) + fwdZ * endDir * (hl + 0.35);
      evalCandidate("car", hx, hz, pkx, pkz, endDir * sideSgn, c);
    }

    // Far-bumper crouch behind trunk/hood, rising up to peer over car or leaning laterally past corner
    const bhx = c.x + fwdX * endSgn * (hl + 0.68);
    const bhz = c.z + fwdZ * endSgn * (hl + 0.68);
    evalCandidate("car", bhx, bhz, bhx + rightX * 0.75, bhz + rightZ * 0.75, 1, c);
    evalCandidate("car", bhx, bhz, bhx - rightX * 0.75, bhz - rightZ * 0.75, -1, c);
  }

  // --- 2. BUILDING CORNERS (world.map.buildings polygon footprints) ---
  const bldgs = world.map && world.map.buildings;
  if (bldgs && bldgs.length) {
    for (let i = 0; i < bldgs.length; i++) {
      const b = bldgs[i];
      const pts = b && b.pts;
      if (!pts || pts.length < 3 || (b.h !== undefined && b.h < 2.2)) continue;
      // Fast coarse reject using first vertex
      if (Math.abs(pts[0].x - px) > maxDist + 34 || Math.abs(pts[0].z - pz) > maxDist + 34) continue;

      // Building center for outward normal determination
      let cx = 0, cz = 0;
      for (let k = 0; k < pts.length; k++) { cx += pts[k].x; cz += pts[k].z; }
      cx /= pts.length; cz /= pts.length;

      for (let k = 0; k < pts.length; k++) {
        const cur = pts[k];
        const cd = Math.hypot(cur.x - px, cur.z - pz);
        if (cd < minDist - 2 || cd > maxDist + 2) continue;

        const prev = pts[(k + pts.length - 1) % pts.length];
        const next = pts[(k + 1) % pts.length];

        // Test both wall edges meeting at corner `cur`: tuck behind wall, peek past corner!
        for (const nb of [prev, next]) {
          let ex = nb.x - cur.x, ez = nb.z - cur.z;
          const el = Math.hypot(ex, ez);
          if (el < 2.0) continue;
          ex /= el; ez /= el;

          // Outward perpendicular normal of this wall face (pointing away from building center)
          let nx = -ez, nz = ex;
          if (nx * (cur.x - cx) + nz * (cur.z - cz) < 0) { nx = -nx; nz = -nz; }

          // Hide spot: 0.78m out from wall, 1.05m tucked back from corner along wall edge
          const hx = cur.x + nx * 0.78 + ex * 1.05;
          const hz = cur.z + nz * 0.78 + ez * 1.05;
          // Peek spot: 0.78m out from wall, 0.58m past the corner into the street/alley
          const pkx = cur.x + nx * 0.80 - ex * 0.58;
          const pkz = cur.z + nz * 0.80 - ez * 0.58;

          // Determine lean direction relative to line-of-sight from hide to player
          const ldx = px - hx, ldz = pz - hz;
          const cross = ldx * (pkz - hz) - ldz * (pkx - hx);
          const peekSide = cross >= 0 ? 1 : -1;

          evalCandidate("building", hx, hz, pkx, pkz, peekSide, null);
        }
      }
    }
  }

  // --- 3. FALLBACK WALL-CORNER PROBES (works even in alleys, shipping containers, or test grids) ---
  if (!best && world.grid) {
    const rays = 14;
    for (let k = 0; k < rays; k++) {
      const a = camYaw + (k / rays) * Math.PI * 2 + 0.15;
      const dist = clamp(desiredDist + ((k % 3) - 1) * 5, minDist, maxDist);
      const hx = px + Math.sin(a) * dist;
      const hz = pz + Math.cos(a) * dist;
      // Perpendicular lateral peek candidates
      const lx = Math.cos(a), lz = -Math.sin(a);
      evalCandidate("building", hx, hz, hx + lx * 1.45, hz + lz * 1.45, 1, null);
      evalCandidate("building", hx, hz, hx - lx * 1.45, hz - lz * 1.45, -1, null);
    }
  }

  return best;
}

/* ============================================================================
   INDIVIDUAL STALKER AGENT (HFSM + Procedural Peek Lean + Corner-Steering)
   ============================================================================ */
class StalkerAgent {
  constructor(id, preset, sys) {
    this.id = id;
    this.preset = preset;
    this.sys = sys;

    this.human = null;
    this.mixer = null;
    this.act = {};
    this.bones = {};

    this.active = false;
    this.depth = 0.6;
    this.aggressive = false;
    this.x = 0; this.y = 0; this.z = 0;
    this.yaw = 0;
    this.speed = 0;
    this.wW = 0; this.rW = 0;
    this.cover = null;          // current { kind, hideX, hideZ, peekX, peekZ, y, peekSide, carRef }
    this.lastCoverKind = null;
    this.spotCount = 0;
    this.maxSpots = 2;
    this.lifeT = 0;
    this.maxLife = 52;
    this.seenT = 0;
    this.awayT = 0;
    this.los = false;
    this.losT = 0;
    this.peekAmt = 0;           // 0 = tucked hidden, 1 = fully leaning/peeking out
    this.crouchAmt = 0;         // 0 = standing, 1 = crouched low behind a car
    this.holdT = 0;             // freeze-lock eye-contact timer when spotted
    this.spasmT = 0;
    this.spasmCd = 1.4;
    this.headTilt = (Math.random() < 0.5 ? 1 : -1) * (0.24 + Math.random() * 0.16);
    this.stepT = 0;
    this.chasePulseT = 0;
    this.chaseScreechCd = 0;
    this.chaseT = 0;
    this.maxChaseT = 18;
    this.lungeT = 0;
    this.fadeT = 0;
    this.repathT = 0;
    this.stuckT = 0;
    this.lastX = 0; this.lastZ = 0;
    this.steerOff = 0;
    this.steerSide = 1;
    this.steerHold = 0;
    this.inViewNow = false;

    this.fsm = new HFSM({
      shadow: {
        enter: (a) => {
          a.holdT = 0;
          a.repathT = 0;
          a.stuckT = 0;
        },
        update: (a, dt) => a._tickShadow(dt)
      },
      peek: {
        enter: (a) => {
          a.holdT = 0;
          a.seenT = 0;
          a.awayT = 0;
          a.peekAmt = 0;
          a.crouchAmt = a.cover && a.cover.kind === "car" ? 1 : 0;
        },
        update: (a, dt) => a._tickPeek(dt)
      },
      duck_hide: {
        enter: (a) => {
          a.holdT = 0;
        },
        update: (a, dt) => a._tickDuckHide(dt)
      },
      chase: {
        enter: (a) => {
          a.chaseT = 0;
          a.chasePulseT = 0.55;
          a.chaseScreechCd = 3.2;
          a.crouchAmt = 0;
          a.peekAmt = 0;
          a.spasmT = 0.45;
          if (a.sys.onChaseStart) a.sys.onChaseStart(a);
          const pan = a.sys._panTo(a.x, a.z);
          if (a.sys.sfx.violinScreech) {
            a.sys.sfx.violinScreech(Math.random() < 0.58 ? "psycho" : "shriek", 0.90 + a.depth * 0.25, pan);
          }
          if (a.sys.rig) a.sys.rig.shake = Math.max(a.sys.rig.shake || 0, 0.36);
          if (a.sys.onScare) a.sys.onScare("chase", 0.72 + a.depth * 0.28);
        },
        update: (a, dt) => a._tickChase(dt)
      },
      lunge_catch: {
        enter: (a) => {
          a.lungeT = 0;
          a.spasmT = 0.5;
          a._applyCatchImpact();
        },
        update: (a, dt) => {
          a.lungeT += dt;
          const px = a.sys.player.pos.x, pz = a.sys.player.pos.z;
          a.yaw = Math.atan2(px - a.x, pz - a.z);
          a._animate(dt, 0, true);
          if (a.lungeT >= 0.42) return "vanish";
        }
      },
      vanish: {
        enter: (a) => {
          a.fadeT = 0;
        },
        update: (a, dt) => {
          a.fadeT += dt;
          const k = Math.max(0, 1 - a.fadeT / 0.42);
          if (a.human && a.human.group) {
            a.human.group.visible = k > 0 && (Math.sin(a.fadeT * 62) > -0.35);
            a.human.group.position.set(
              a.x + (Math.random() - 0.5) * 0.10 * (1 - k),
              a.y,
              a.z + (Math.random() - 0.5) * 0.10 * (1 - k)
            );
          }
          if (k <= 0) a.deactivate();
        }
      }
    }, "shadow");
  }

  ensureRig(humanData) {
    if (this.human || !this.sys.scene) return !!this.human;
    const h = new Human(humanData || { motion: null }, this.preset, { lod: false });
    h.group.name = "horror_stalker_" + this.id;
    h.group.traverse((m) => {
      if (!m.isMesh) return;
      m.receiveShadow = false;
      m.castShadow = true;
      if (m.name === "outfit" && m.material) {
        m.material = m.material.clone();
        m.material.color.multiplyScalar(0.55); // shadowy weathered clothes
      }
    });
    const mixer = new THREE.AnimationMixer(h.group);
    const act = {};
    for (const c of h.clips) {
      act[c.name] = mixer.clipAction(c);
      act[c.name].play();
      act[c.name].setEffectiveWeight(0);
    }
    if (act.idle) act.idle.setEffectiveWeight(1);

    const byName = (n) => h.bones.find((b) => b.name === n) || null;
    this.bones = {
      root: byName("root"),
      spine04: byName("spine04"),
      spine03: byName("spine03"),
      spine02: byName("spine02"),
      neck: byName("neck01"),
      head: byName("head"),
      armL: byName("upperarm01_L"),
      armR: byName("upperarm01_R")
    };
    this.human = h;
    this.mixer = mixer;
    this.act = act;
    h.group.visible = false;
    this.sys.scene.add(h.group);
    return true;
  }

  deactivate() {
    this.active = false;
    this.cover = null;
    this.fsm.exitAll(this);
    if (this.human && this.human.group) this.human.group.visible = false;
  }

  spawn({ depth = 0.65, immediateChase = false, preferKind = null, avoid = null } = {}) {
    const sys = this.sys;
    if (!sys.player || !sys.world) return false;
    if (sys.scene && !this.ensureRig(sys._humanData)) return false;

    const camYaw = sys._cameraYaw();
    const cover = findStalkerCover({
      world: sys.world,
      vehicles: sys.vehicles,
      playerPos: sys.player.pos,
      camYaw,
      desiredDist: immediateChase ? 15 : (21 - depth * 5),
      minDist: immediateChase ? 10 : 11,
      maxDist: 38,
      preferKind,
      avoidX: avoid ? avoid.x : null,
      avoidZ: avoid ? avoid.z : null,
      playerCar: sys.vehicles ? sys.vehicles.car : null
    });
    if (!cover) return false;

    this.active = true;
    this.depth = clamp(depth, 0.2, 1);
    const chaseAllowed = !sys.canChase || sys.canChase();
    this.aggressive = immediateChase || (chaseAllowed && depth > 0.55 && Math.random() < (0.05 + depth * 0.10));
    this.cover = cover;
    this.lastCoverKind = cover.kind;
    this.x = cover.hideX;
    this.y = cover.y;
    this.z = cover.hideZ;
    this.lastX = this.x; this.lastZ = this.z;
    this.yaw = Math.atan2(sys.player.pos.x - this.x, sys.player.pos.z - this.z);
    this.speed = 0;
    this.spotCount = 0;
    this.maxSpots = immediateChase ? 0 : (2 + (Math.random() < 0.45 ? 1 : 0));
    this.lifeT = 0;
    this.maxLife = 48 + depth * 18;
    this.maxChaseT = 15 + depth * 7;
    this.seenT = 0; this.awayT = 0; this.los = false; this.losT = 0;
    this.peekAmt = 0;
    this.crouchAmt = cover.kind === "car" ? 1 : 0;
    this.headTilt = (Math.random() < 0.5 ? 1 : -1) * (0.26 + Math.random() * 0.18);
    this.steerOff = 0; this.steerHold = 0;
    this.wW = 0; this.rW = 0;

    if (this.human && this.human.group) {
      this.human.group.position.set(this.x, this.y, this.z);
      this.human.group.rotation.set(0, this.yaw, 0);
      this.human.group.visible = true;
    }

    this.fsm.enter(this, immediateChase ? "chase" : "peek");
    return true;
  }

  _pickNextCover(desiredDist) {
    const sys = this.sys;
    const other = sys.otherActive(this);
    // Alternate between buildings and cars when possible so the stalker darts between both!
    const prefer = this.lastCoverKind === "building" ? "car" : "building";
    const c = findStalkerCover({
      world: sys.world,
      vehicles: sys.vehicles,
      playerPos: sys.player.pos,
      camYaw: sys._cameraYaw(),
      fromX: this.x,
      fromZ: this.z,
      desiredDist,
      minDist: 7.5,
      maxDist: 38,
      preferKind: prefer,
      avoidX: other ? other.x : null,
      avoidZ: other ? other.z : null,
      playerCar: sys.vehicles ? sys.vehicles.car : null
    });
    if (c) {
      this.cover = c;
      this.lastCoverKind = c.kind;
      return true;
    }
    return false;
  }

  _steerToward(gx, gz, speed, dt) {
    const world = this.sys.world;
    const dx = gx - this.x, dz = gz - this.z;
    const gd = Math.hypot(dx, dz);
    if (gd < 0.05) { this.speed = 0; return gd; }

    let dirA = Math.atan2(dx, dz);
    if (world && world.grid) {
      const grid = world.grid;
      const y0 = this.y + 0.85;
      const probeLen = Math.min(gd, 3.0);
      _vA.set(this.x, y0, this.z);
      _vB.set(this.x + Math.sin(dirA) * probeLen, y0, this.z + Math.cos(dirA) * probeLen);
      if (grid.hitInto(_vA, _vB, false, _hitRes).t < 0.94) {
        let bestOff = this.steerOff, bestScore = -1;
        for (let i = 0; i < STEER_ANGLES.length; i++) {
          const off = STEER_ANGLES[i];
          const candA = dirA + off;
          _vB.set(this.x + Math.sin(candA) * 3.4, y0, this.z + Math.cos(candA) * 3.4);
          const t = grid.hitInto(_vA, _vB, false, _hitRes).t;
          const bias = (this.steerHold > 0 && Math.sign(off) === this.steerSide) ? 0.24 : 0;
          const sc = t - Math.abs(off) * 0.14 + bias;
          if (sc > bestScore) { bestScore = sc; bestOff = off; }
        }
        this.steerOff = bestOff;
        this.steerSide = Math.sign(bestOff) || 1;
        this.steerHold = 0.52;
      } else {
        this.steerHold = Math.max(0, this.steerHold - dt);
        this.steerOff *= Math.exp(-dt * 8);
      }
      dirA += this.steerOff;
    }

    const effSpeed = gd < 1.2 ? speed * Math.max(0.35, gd / 1.2) : speed;
    this.speed = effSpeed;
    this.x += Math.sin(dirA) * effSpeed * dt;
    this.z += Math.cos(dirA) * effSpeed * dt;

    if (world && world.grid) {
      _qPt.x = this.x; _qPt.z = this.z;
      world.grid.resolve(_qPt, 0.34, this.y + 0.25, 1.8);
      this.x = _qPt.x; this.z = _qPt.z;
    }
    if (world && world.heightAt) {
      this.y = world.heightAt(this.x, this.z);
    }
    // Smooth yaw toward heading
    const dYaw = Math.atan2(Math.sin(dirA - this.yaw), Math.cos(dirA - this.yaw));
    this.yaw += dYaw * Math.min(1, dt * 11);

    // Directional footsteps when moving near the player
    this.stepT -= dt;
    const pDist = Math.hypot(this.sys.player.pos.x - this.x, this.sys.player.pos.z - this.z);
    if (this.stepT <= 0 && effSpeed > 1.2 && pDist < 22 && this.sys.sfx.ghostStep) {
      this.stepT = effSpeed > 4.2 ? 0.26 : 0.42;
      this.sys.sfx.ghostStep(clamp(1 - pDist / 22, 0.18, 0.95), this.sys._panTo(this.x, this.z));
    }
    return Math.hypot(gx - this.x, gz - this.z);
  }

  _tickShadow(dt) {
    const sys = this.sys, P = sys.player.pos;
    const pDist = Math.hypot(P.x - this.x, P.z - this.z);
    if (pDist > 58 || this.lifeT > this.maxLife) return "vanish";

    if (!this.cover) {
      const targetDist = Math.max(10, 18 - this.spotCount * 3.5);
      if (!this._pickNextCover(targetDist)) return "vanish";
    }

    // If player walked right up on the stalker while moving between cover -> vanish unless rare aggressive stalker
    if (pDist < 7.2 && this.los) {
      return (this.aggressive && (!sys.canChase || sys.canChase())) ? "chase" : "vanish";
    }

    // Re-evaluate cover if player moved far from it
    this.repathT += dt;
    if (this.repathT > 2.2) {
      this.repathT = 0;
      const cDist = Math.hypot(this.cover.hideX - P.x, this.cover.hideZ - P.z);
      if (cDist > 34 || cDist < 6.5) {
        this._pickNextCover(Math.max(10, 16 - this.spotCount * 3));
      }
    }

    // Move FAST when out of player's view (creepy predator cover-bounding), duck-sprint when glimpsed!
    const spd = this.inViewNow ? (4.1 + this.depth * 0.8) : (5.2 + this.depth * 1.1);
    const rem = this._steerToward(this.cover.hideX, this.cover.hideZ, spd, dt);

    // Stuck guard: if stuck against geometry, pick fresh cover or vanish cleanly
    const moved = Math.hypot(this.x - this.lastX, this.z - this.lastZ);
    this.lastX = this.x; this.lastZ = this.z;
    if (moved < spd * dt * 0.18) this.stuckT += dt; else this.stuckT = 0;
    if (this.stuckT > 1.35) {
      this.stuckT = 0;
      if (!this._pickNextCover(13)) return "vanish";
    }

    // Crouch slightly as it ducks behind a car
    const wantCrouch = this.cover.kind === "car" && rem < 2.2 ? 0.75 : 0;
    this.crouchAmt += (wantCrouch - this.crouchAmt) * Math.min(1, dt * 6);
    this._animate(dt, this.speed, false);

    if (rem < 0.75) return "peek";
  }

  _tickPeek(dt) {
    const sys = this.sys, P = sys.player.pos;
    if (!this.cover) return "shadow";
    const c = this.cover;
    const pDist = Math.hypot(P.x - this.x, P.z - this.z);
    if (pDist > 48 || this.lifeT > this.maxLife) return "vanish";

    // If the car we're hiding behind starts driving off, slip to next cover or vanish
    if (c.kind === "car" && c.carRef && Math.hypot(c.carRef.vx || 0, c.carRef.vz || 0) > 2.5) {
      return this._pickNextCover(15) ? "shadow" : "vanish";
    }

    // Player walked too far past our cover -> shadow them to a closer building or car!
    if (pDist > 30 && !this.los) {
      if (this._pickNextCover(16)) return "shadow";
    }

    // Smoothly lean out past building corner OR rise from crouch behind car to stare at player
    const targetPeek = this.holdT > 0 ? 1.0 : 0.88;
    this.peekAmt += (targetPeek - this.peekAmt) * Math.min(1, dt * 2.4);
    const wantCrouch = c.kind === "car" ? lerp(0.95, 0.22, this.peekAmt) : 0;
    this.crouchAmt += (wantCrouch - this.crouchAmt) * Math.min(1, dt * 4.5);

    // Position slides subtly partway from hide -> peek so half their body leans around the building/car edge!
    const frac = c.kind === "building" ? this.peekAmt * 0.62 : this.peekAmt * 0.42;
    this.x = lerp(c.hideX, c.peekX, frac);
    this.z = lerp(c.hideZ, c.peekZ, frac);
    if (sys.world && sys.world.heightAt) this.y = sys.world.heightAt(this.x, this.z);

    // Lock gaze directly on the player
    const targetYaw = Math.atan2(P.x - this.x, P.z - this.z);
    const dYaw = Math.atan2(Math.sin(targetYaw - this.yaw), Math.cos(targetYaw - this.yaw));
    this.yaw += dYaw * Math.min(1, dt * 9);

    this._animate(dt, 0, false);

    const canEscalate = this.aggressive && (!sys.canChase || sys.canChase());

    // If player walks right up on their hiding spot (< 7.5m): slip away, or rare ambush chase if aggressive
    if (pDist < 7.5) {
      this.spotCount++;
      return canEscalate ? "chase" : "vanish";
    }

    // Eye-contact detection!
    if (this.los && this.inViewNow && this.peekAmt > 0.42) {
      if (this.holdT === 0) {
        this.spotCount++;
        // Fire sharp directional violin stalk sting right where they're peeking!
        if (sys.sfx.violinScreech) {
          sys.sfx.violinScreech("stalk", 0.72 + this.depth * 0.3, sys._panTo(this.x, this.z));
        }
        if (sys.onScare) sys.onScare("stalk", 0.38 + this.depth * 0.25);
        this.spasmT = 0.28;
      }
      this.holdT += dt;
      // Hold eerie eye contact for a beat, then duck behind cover to relocate (or rarely chase if aggressive)
      const freezeDur = this.spotCount >= this.maxSpots ? 0.38 : 0.50;
      if (this.holdT >= freezeDur) {
        if (this.spotCount >= this.maxSpots) {
          return canEscalate ? "chase" : "vanish";
        }
        return "duck_hide";
      }
    } else if (this.holdT > 0) {
      // Player spotted them and looked away -> duck and relocate closer (or vanish/rare chase at maxSpots)
      if (this.spotCount >= this.maxSpots) return canEscalate ? "chase" : "vanish";
      return "duck_hide";
    } else if (this.fsm.stateTime > 9.5) {
      // Player never noticed them peeking -> relocate closer!
      if (this._pickNextCover(Math.max(10, pDist - 5))) return "shadow";
    }
  }

  _tickDuckHide(dt) {
    const c = this.cover;
    this.holdT += dt;
    this.peekAmt = Math.max(0, this.peekAmt - dt * 5.2);
    if (c) {
      const frac = c.kind === "building" ? this.peekAmt * 0.62 : this.peekAmt * 0.42;
      this.x = lerp(c.hideX, c.peekX, frac);
      this.z = lerp(c.hideZ, c.peekZ, frac);
      if (c.kind === "car") this.crouchAmt = Math.min(1, this.crouchAmt + dt * 6.5);
    }
    this._animate(dt, 0, false);

    if (this.holdT >= 0.38) {
      // Dart from this building/car to a CLOSER car/building, or slip away if no cover exists
      const pDist = Math.hypot(this.sys.player.pos.x - this.x, this.sys.player.pos.z - this.z);
      const nextDist = clamp(pDist * 0.68, 9.5, 19);
      if (this._pickNextCover(nextDist)) return "shadow";
      return "vanish";
    }
  }

  _tickChase(dt) {
    const sys = this.sys, P = sys.player.pos;
    this.chaseT += dt;
    const pDist = Math.hypot(P.x - this.x, P.z - this.z);

    // Sprint relentlessly after player (fast enough to create genuine panic, escapable by sprinting/car)
    const chaseSpeed = 5.55 + this.depth * 1.15 + (pDist < 8 ? 0.35 : 0);
    this._steerToward(P.x, P.z, chaseSpeed, dt);

    // Escalating violin chase pulses + heartbeat as distance shrinks
    const prox = clamp(1 - pDist / 26, 0, 1);
    this.chasePulseT -= dt;
    if (this.chasePulseT <= 0) {
      this.chasePulseT = lerp(1.22, 0.38, prox);
      if (sys.sfx.violinChasePulse) sys.sfx.violinChasePulse(prox, sys._panTo(this.x, this.z));
      if (sys.rig && prox > 0.45) sys.rig.shake = Math.max(sys.rig.shake || 0, prox * 0.24);
    }
    // Mid-chase extra piercing violin screech if closing in hot from behind!
    this.chaseScreechCd -= dt;
    if (this.chaseScreechCd <= 0 && pDist < 9.5) {
      this.chaseScreechCd = 5.5;
      if (sys.sfx.violinScreech) sys.sfx.violinScreech("psycho", 0.85, sys._panTo(this.x, this.z));
      if (sys.onScare) sys.onScare("chase", 0.6);
    }

    this._animate(dt, this.speed, true);

    // Caught the player on foot!
    if (pDist < 1.45 && !sys.inCar) {
      return "lunge_catch";
    }

    // If player jumped into a car and sped away, or broke far away, or chase timed out
    if (pDist > 44 || this.chaseT > this.maxChaseT || (sys.inCar && pDist > 24 && (sys.player.speed || 0) > 8)) {
      return "vanish";
    }
  }

  _applyCatchImpact() {
    const sys = this.sys, P = sys.player.pos;
    if (sys.sfx.violinScreech) sys.sfx.violinScreech("climax", 1.15, 0);
    if (sys.rig) sys.rig.shake = Math.max(sys.rig.shake || 0, 0.88);
    if (sys.onScare) sys.onScare("climax", 1.0);

    const dx = P.x - this.x, dz = P.z - this.z, len = Math.hypot(dx, dz) || 1;
    if (sys.player.vel) {
      sys.player.vel.x += (dx / len) * 5.2;
      sys.player.vel.z += (dz / len) * 5.2;
    }
    if (sys.life && !sys.life.down && sys.life.health > 20) {
      sys.life.damage(14, {
        point: _vA.set(P.x, P.y + 1.3, P.z),
        dir: _vB.set(dx / len, 0.12, dz / len),
        force: 2.0,
        cause: "stalker"
      });
    }
    if (sys.onCatch) sys.onCatch(this);
  }

  _animate(dt, speed, chasing) {
    if (!this.human || !this.mixer) return;

    const targetRun = speed > 2.8 ? 1 : 0;
    const targetWalk = speed > 0.25 && speed <= 2.8 ? 1 : 0;
    this.rW += (targetRun - this.rW) * Math.min(1, dt * 9);
    this.wW += (targetWalk - this.wW) * Math.min(1, dt * 9);
    const idleW = Math.max(0, 1 - this.rW - this.wW);

    if (this.act.idle) this.act.idle.setEffectiveWeight(idleW);
    if (this.act.walk) this.act.walk.setEffectiveWeight(this.wW);
    if (this.act.run) {
      this.act.run.setEffectiveWeight(this.rW);
      this.act.run.timeScale = chasing ? 1.36 : 1.14;
    }
    this.mixer.update(dt);

    const bm = this.bones;
    // Crouch drop when hiding behind a parked car
    const dropY = -this.crouchAmt * 0.44;
    const g = this.human.group;
    g.position.set(this.x, this.y + dropY, this.z);
    g.rotation.set(0, this.yaw, 0);

    // Building-corner lean: physically tilt upper spine & head around the corner edge!
    const cornerLean = (this.cover && this.cover.kind === "building" && !chasing)
      ? this.peekAmt * this.cover.peekSide * 0.34
      : 0;
    const hunch = chasing ? 0.28 : this.crouchAmt * 0.38;
    if (bm.spine03) {
      _qTmp.setFromEuler(_eTmp.set(hunch * 0.5, 0, cornerLean * 0.55));
      bm.spine03.quaternion.multiply(_qTmp);
    }
    if (bm.spine02) {
      _qTmp.setFromEuler(_eTmp.set(hunch * 0.65, 0, cornerLean * 0.65));
      bm.spine02.quaternion.multiply(_qTmp);
    }

    // Uncanny horror head tilt + sudden spasm twitches when spotted or chasing
    this.spasmCd -= dt;
    if (this.spasmCd <= 0 && (chasing || this.holdT > 0)) {
      this.spasmT = 0.16 + Math.random() * 0.22;
      this.spasmCd = chasing ? (0.55 + Math.random() * 0.85) : 1.6;
    }
    let jYaw = 0, jRoll = this.headTilt;
    if (this.spasmT > 0) {
      this.spasmT -= dt;
      jYaw = (Math.random() - 0.5) * 0.72;
      jRoll += (Math.random() - 0.5) * 0.78;
    }
    if (bm.head) {
      _qTmp.setFromEuler(_eTmp.set(chasing ? -0.14 : 0.08, jYaw, jRoll + cornerLean * 0.45));
      bm.head.quaternion.multiply(_qTmp);
    }

    // Reaching/lunging arms as the chaser closes within 7m
    if (chasing && bm.armL && bm.armR) {
      const pDist = Math.hypot(this.sys.player.pos.x - this.x, this.sys.player.pos.z - this.z);
      const reach = clamp((7.5 - pDist) / 4.8, 0.15, 1);
      _qTmp.setFromEuler(_eTmp.set(-1.05 * reach, 0.25 * reach, -0.22 * reach));
      bm.armL.quaternion.multiply(_qTmp);
      _qTmp.setFromEuler(_eTmp.set(-1.05 * reach, -0.25 * reach, 0.22 * reach));
      bm.armR.quaternion.multiply(_qTmp);
    }
  }

  onShot(pos, hit) {
    if (!this.active || this.fsm.currentName === "vanish" || !pos || !hit || !hit.point) return false;
    const bx = this.x, by = this.y + 1.15 - this.crouchAmt * 0.35, bz = this.z;
    const dx = hit.point.x - pos.x, dy = hit.point.y - pos.y, dz = hit.point.z - pos.z;
    const lenSq = dx * dx + dy * dy + dz * dz || 1;
    const t = clamp(((bx - pos.x) * dx + (by - pos.y) * dy + (bz - pos.z) * dz) / lenSq, 0, 1);
    const cx = pos.x + dx * t - bx, cy = pos.y + dy * t - by, cz = pos.z + dz * t - bz;
    if (cx * cx + cy * cy + cz * cz > 1.35) return false;

    const pan = this.sys._panTo(this.x, this.z);
    if (this.sys.sfx.violinScreech) this.sys.sfx.violinScreech("shriek", 0.9, pan);
    if (this.sys.onScare) this.sys.onScare("glitch", 0.72);
    // Shooting a stalker dissolves them into thin air; only rare aggressive stalkers snap into a chase
    if ((this.fsm.currentName === "peek" || this.fsm.currentName === "shadow") &&
        this.aggressive && (!this.sys.canChase || this.sys.canChase()) && Math.random() < 0.25) {
      this.fsm.transition("chase", this);
    } else {
      this.fsm.transition("vanish", this);
    }
    return true;
  }

  update(dt) {
    if (!this.active) return;
    this.lifeT += dt;

    // Staggered frustum & LOS check (~8 Hz)
    this.losT -= dt;
    if (this.losT <= 0) {
      this.losT = 0.12;
      const checkY = this.y + 1.48 - this.crouchAmt * 0.35;
      this.inViewNow = this.sys._inView(this.x, checkY, this.z);
      this.los = this.inViewNow && this.sys._losFromCam(this.x, checkY, this.z);
    } else {
      this.inViewNow = this.sys._inView(this.x, this.y + 1.48 - this.crouchAmt * 0.35, this.z);
    }
    if (this.los) { this.seenT += dt; this.awayT = 0; }
    else { this.awayT += dt; }

    this.fsm.update(this, dt);
  }
}

/* ============================================================================
   HORROR STALKER SYSTEM (Manages up to 2 pooled Cover-Stalking & Chasing NPCs)
   ============================================================================ */
export class HorrorStalkers {
  constructor({ scene, world, player, camera, sfx, rig, vehicles, life, onScare, onCatch, canChase, onChaseStart } = {}) {
    this.scene = scene || null;
    this.world = world || null;
    this.player = player || null;
    this.camera = camera || null;
    this.sfx = sfx || {};
    this.rig = rig || null;
    this.vehicles = vehicles || null;
    this.life = life || null;
    this.onScare = onScare || null;
    this.onCatch = onCatch || null;
    this.canChase = canChase || null;
    this.onChaseStart = onChaseStart || null;

    this.inCar = false;
    this._humanData = null;
    this._loading = false;
    this.agents = STALKER_PRESETS.map((preset, i) => new StalkerAgent(i, preset, this));

    if (this.scene) this._preload();
  }

  _preload() {
    if (this._loading || this._humanData) return;
    this._loading = true;
    loadHumanData().then((D) => {
      this._humanData = D;
    }).catch(() => {
      this._humanData = { motion: null };
    });
  }

  _cameraYaw() {
    if (!this.camera) return (this.player && this.player.yaw) || 0;
    this.camera.getWorldDirection(_vFwd);
    _vFwd.y = 0;
    if (_vFwd.lengthSq() < 1e-4) return (this.player && this.player.yaw) || 0;
    return Math.atan2(_vFwd.x, _vFwd.z);
  }

  _panTo(x, z) {
    if (!this.camera || !this.player) return 0;
    this.camera.getWorldDirection(_vFwd);
    const fx = _vFwd.x, fz = _vFwd.z, fl = Math.hypot(fx, fz) || 1;
    const rx = -fz / fl, rz = fx / fl;
    const dx = x - this.player.pos.x, dz = z - this.player.pos.z, d = Math.hypot(dx, dz) || 1;
    return clamp(((dx * rx + dz * rz) / d) * Math.min(1, d / 3), -0.9, 0.9);
  }

  _inView(x, y, z) {
    if (!this.camera) return false;
    const v = _vA.set(x, y, z).project(this.camera);
    return v.z > -1 && v.z < 1 && Math.abs(v.x) < 1.0 && Math.abs(v.y) < 1.05;
  }

  _losFromCam(x, y, z) {
    if (!this.world || !this.world.grid || !this.camera) return true;
    this.camera.getWorldPosition(_vB);
    return losClear(this.world, _vB.x, _vB.y, _vB.z, x, y, z, true);
  }

  otherActive(self) {
    for (let i = 0; i < this.agents.length; i++) {
      const a = this.agents[i];
      if (a !== self && a.active) return a;
    }
    return null;
  }

  activeCount() {
    let n = 0;
    for (let i = 0; i < this.agents.length; i++) if (this.agents[i].active) n++;
    return n;
  }

  anyChasing() {
    for (let i = 0; i < this.agents.length; i++) {
      const a = this.agents[i];
      if (a.active && (a.fsm.currentName === "chase" || a.fsm.currentName === "lunge_catch")) return true;
    }
    return false;
  }

  spawn({ depth = 0.65, immediateChase = false, preferKind = null } = {}) {
    let free = null;
    for (let i = 0; i < this.agents.length; i++) {
      if (!this.agents[i].active) { free = this.agents[i]; break; }
    }
    if (!free) return false;
    const avoid = this.otherActive(free);
    return free.spawn({ depth, immediateChase, preferKind, avoid });
  }

  hideAll() {
    for (let i = 0; i < this.agents.length; i++) this.agents[i].deactivate();
  }

  onShot(pos, hit) {
    let hitAny = false;
    for (let i = 0; i < this.agents.length; i++) {
      if (this.agents[i].onShot(pos, hit)) hitAny = true;
    }
    return hitAny;
  }

  update(dt, { forceHide = false, inCar = false } = {}) {
    this.inCar = !!inCar;
    if (forceHide || !this.player) {
      this.hideAll();
      return;
    }
    for (let i = 0; i < this.agents.length; i++) {
      if (this.agents[i].active) this.agents[i].update(dt);
    }
  }

  getDebugInfo() {
    const list = [];
    for (let i = 0; i < this.agents.length; i++) {
      const a = this.agents[i];
      if (!a.active) continue;
      const d = this.player ? Math.round(Math.hypot(a.x - this.player.pos.x, a.z - this.player.pos.z)) : 0;
      list.push(`#${a.id}:${a.fsm.currentName}(${a.cover ? a.cover.kind : "open"},${d}m)`);
    }
    return list;
  }
}
