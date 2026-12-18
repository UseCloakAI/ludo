import { test } from "node:test";
import assert from "node:assert/strict";
import * as THREE from "three";

import { CollisionGrid } from "../../../lge/grid.js?v=dev";
import { BONE_DEFS, computeMetrics } from "../lowtide/game/ps1char_geo.js?v=dev";
import {
  buildFlayedBodyGeometry,
  buildFlayedBoneOverlay,
  buildFlayedFasciaStrips,
  buildFlayedRig,
  SkinnedHallucination
} from "../lowtide/game/horror_skinned.js?v=dev";
import { findStalkerCover, HorrorStalkers } from "../lowtide/game/horror_stalker.js?v=dev";
import { MentalState } from "../lowtide/game/mental.js?v=dev";

// Minimal ray-box Grid matching world.js Grid.hitInto semantics for cover & LOS verification
class TestGrid extends CollisionGrid {
  hitInto(a, b, glass = false, out = { t: 1, nx: 0, ny: 0, nz: 0 }) {
    let best = 1;
    for (const o of this.all) {
      let ax = a.x, az = a.z, bx = b.x, bz = b.z, x0, z0, x1, z1;
      if (o.ob) {
        const adx = a.x - o.cx, adz = a.z - o.cz;
        const bdx = b.x - o.cx, bdz = b.z - o.cz;
        ax = adx * o.cs + adz * o.sn; az = -adx * o.sn + adz * o.cs;
        bx = bdx * o.cs + bdz * o.sn; bz = -bdx * o.sn + bdz * o.cs;
        x0 = -o.hx; x1 = o.hx; z0 = -o.hz; z1 = o.hz;
      } else {
        x0 = o.x0; x1 = o.x1; z0 = o.z0; z1 = o.z1;
      }
      const h = (glass && o.car) ? Math.min(o.h, 0.95) : o.h;
      const y0 = o.y0 ?? -20;
      let t0 = 0, t1 = 1, ok = true;
      for (const [p0, p1, lo, hi] of [[ax, bx, x0, x1], [a.y, b.y, y0, h], [az, bz, z0, z1]]) {
        const d = p1 - p0;
        if (Math.abs(d) < 1e-9) { if (p0 < lo || p0 > hi) { ok = false; break; } }
        else {
          let u = (lo - p0) / d, v = (hi - p0) / d;
          if (u > v) { const tmp = u; u = v; v = tmp; }
          if (u > t0) t0 = u;
          if (v < t1) t1 = v;
          if (t0 > t1) { ok = false; break; }
        }
      }
      if (ok && t0 >= 0 && t0 < best) best = t0;
    }
    out.t = best;
    return out;
  }
}

function makeCam(px, py, pz, lookX, lookY, lookZ) {
  const cam = new THREE.PerspectiveCamera(70, 16 / 9, 0.1, 500);
  cam.position.set(px, py, pz);
  cam.lookAt(lookX, lookY, lookZ);
  cam.updateMatrixWorld(true);
  cam.updateProjectionMatrix();
  return cam;
}

function assertValidSkinnedGeo(geo, label) {
  const pos = geo.attributes.position;
  const si = geo.attributes.skinIndex;
  const sw = geo.attributes.skinWeight;
  const nrm = geo.attributes.normal;
  assert.ok(pos && pos.count > 24, `${label} should have geometry vertices`);
  assert.equal(si.count, pos.count);
  assert.equal(sw.count, pos.count);
  assert.equal(nrm.count, pos.count);
  for (let i = 0; i < pos.count; i++) {
    assert.ok(Number.isFinite(pos.getX(i)) && Number.isFinite(pos.getY(i)) && Number.isFinite(pos.getZ(i)), `${label} finite pos`);
    const sum = sw.getX(i) + sw.getY(i) + sw.getZ(i) + sw.getW(i);
    assert.ok(Math.abs(sum - 1) < 1e-3, `${label} normalized skin weights (${sum})`);
    for (let k = 0; k < 4; k++) {
      const idx = si.getComponent(i, k);
      assert.ok(idx >= 0 && idx < BONE_DEFS.length, `${label} valid bone index ${idx}`);
    }
  }
}

test("vivid skinned body geometry and 3D anatomical overlays have valid rig weights and structure", () => {
  const M = computeMetrics({ sex: 0.72, muscle: 0.74, weight: 0.24, height: 0.74 });
  assertValidSkinnedGeo(buildFlayedBodyGeometry(M), "flayed_body");
  assertValidSkinnedGeo(buildFlayedBoneOverlay(M), "flayed_bones");
  assertValidSkinnedGeo(buildFlayedFasciaStrips(M), "flayed_fascia");

  const rig = buildFlayedRig({ motion: null });
  assert.equal(rig.meshes.length, 4);
  assert.ok(rig.eyeL && rig.eyeR, "3D bloodshot eyeballs mounted");
  assert.ok(rig.drips && rig.dripState.length === 48, "pooled arterial blood drip emitter mounted");
  assert.ok(rig.act.idle && rig.act.walk && rig.act.run, "fallback/retargeted clips present");
});

test("findStalkerCover finds occluded building corner cover and parked car cover with clear peek LOS", () => {
  // 1) Building corner test: building box at x=[4..14], z=[14..24] relative to player at (0, 0, 0)
  const bGrid = new TestGrid(16);
  bGrid.box(4, 14, 14, 24, 10, -2);
  const bWorld = {
    grid: bGrid,
    heightAt: () => 0,
    waterAt: () => null,
    map: {
      buildings: [{
        h: 10,
        pts: [{ x: 4, z: 14 }, { x: 14, z: 14 }, { x: 14, z: 24 }, { x: 4, z: 24 }]
      }]
    }
  };
  const bCover = findStalkerCover({
    world: bWorld,
    playerPos: { x: 0, y: 0, z: 0 },
    camYaw: 0,
    desiredDist: 16,
    minDist: 8,
    maxDist: 36
  });
  assert.ok(bCover, "should find a building corner cover spot");
  assert.equal(bCover.kind, "building");
  // Verify hide is blocked and peek is clear
  assert.ok(bGrid.hitInto(new THREE.Vector3(bCover.hideX, 1.28, bCover.hideZ), new THREE.Vector3(0, 1.48, 0), false).t < 0.95);
  assert.ok(bGrid.hitInto(new THREE.Vector3(bCover.peekX, 1.48, bCover.peekZ), new THREE.Vector3(0, 1.48, 0), true).t >= 0.95);

  // 2) Parked car cover test: sedan parked sideways across sightline at (0, 0, 15)
  const cGrid = new TestGrid(16);
  const car = { x: 0, y: 0, z: 15, a: Math.PI / 2, vx: 0, vz: 0, S: { hw: 0.95, hl: 2.2 } };
  car.obb = cGrid.obb(car.x, car.z, 0.95, 2.2, -car.a, 1.55, -1);
  car.obb.car = car;
  const cWorld = {
    grid: cGrid,
    heightAt: () => 0,
    waterAt: () => null,
    map: { buildings: [] }
  };
  const cCover = findStalkerCover({
    world: cWorld,
    vehicles: { all: () => [car] },
    playerPos: { x: 0, y: 0, z: 0 },
    camYaw: 0,
    desiredDist: 16,
    minDist: 8,
    maxDist: 36
  });
  assert.ok(cCover, "should find a parked car cover spot");
  assert.equal(cCover.kind, "car");
  // Crouch height behind car is occluded, standing peek sees player
  assert.ok(cGrid.hitInto(new THREE.Vector3(cCover.hideX, 0.80, cCover.hideZ), new THREE.Vector3(0, 1.48, 0), false).t < 0.95);
  assert.ok(cGrid.hitInto(new THREE.Vector3(cCover.peekX, 1.56, cCover.peekZ), new THREE.Vector3(0, 1.48, 0), true).t >= 0.95);
});

test("HorrorStalkers peek from behind cover, vanish when non-aggressive, and only rarely chase & catch when aggressive", () => {
  const grid = new TestGrid(16);
  const car = { x: 0, y: 0, z: 14, a: Math.PI / 2, vx: 0, vz: 0, S: { hw: 0.95, hl: 2.2 } };
  car.obb = grid.obb(car.x, car.z, 0.95, 2.2, -car.a, 1.55, -1);
  car.obb.car = car;
  const world = { grid, heightAt: () => 0, waterAt: () => null, map: { buildings: [] } };
  const player = { pos: new THREE.Vector3(0, 0, 0), vel: new THREE.Vector3(), yaw: 0, speed: 0 };
  const camera = makeCam(0, 1.5, 0, 0, 1.4, 15);
  const rig = { shake: 0 };
  const events = [];
  const sfx = {
    violinScreech: (style) => events.push("violin:" + style),
    violinChasePulse: () => events.push("chasePulse"),
    ghostStep: () => {}
  };
  const life = { health: 100, down: false, damage: (amt) => { life.health -= amt; events.push("dmg:" + amt); } };
  let chaseStarts = 0;

  const stalkers = new HorrorStalkers({
    scene: null, world, player, camera, sfx, rig, vehicles: { all: () => [car] }, life,
    onScare: (kind) => events.push("scare:" + kind),
    canChase: () => chaseStarts === 0,
    onChaseStart: () => { chaseStarts++; }
  });

  // 1) Normal (non-aggressive) stalker peeks, fires violin stalk sting, and slips away without chasing
  assert.equal(stalkers.spawn({ depth: 0.85, immediateChase: false }), true);
  let ag = stalkers.agents[0];
  ag.aggressive = false;
  ag.maxSpots = 1;
  for (let i = 0; i < 60 && ag.active; i++) stalkers.update(0.05, { inCar: false });
  assert.ok(events.includes("violin:stalk"), `expected stalk violin sting, got ${events}`);
  assert.equal(chaseStarts, 0, "non-aggressive stalker should vanish instead of chasing");
  assert.equal(ag.active, false, "non-aggressive stalker should deactivate after vanishing");

  // 2) Rare aggressive stalker escalates to chase and triggers climax catch
  events.length = 0;
  assert.equal(stalkers.spawn({ depth: 0.85, immediateChase: false }), true);
  ag = stalkers.agents[0];
  ag.aggressive = true;
  ag.maxSpots = 1;
  for (let i = 0; i < 45; i++) stalkers.update(0.05, { inCar: false });
  assert.equal(ag.fsm.currentName, "chase", `expected escalation to chase, got ${ag.fsm.currentName}`);
  assert.equal(chaseStarts, 1, "onChaseStart should fire once when chase begins");
  assert.ok(events.some((e) => e === "violin:psycho" || e === "violin:shriek"), "expected chase violin screech");

  for (let i = 0; i < 120 && ag.active; i++) stalkers.update(0.05, { inCar: false });
  assert.ok(events.includes("chasePulse"), "expected escalating violin chase pulses");
  assert.ok(events.includes("violin:climax"), "expected climax violin scream on catch");
  assert.ok(life.health < 100 && rig.shake > 0.5, "catch should shake camera and apply shock damage");
});

test("SkinnedHallucination behind_you breathes behind neck, screeches on turn-around, and chases", () => {
  const grid = new TestGrid(16);
  const world = { grid, heightAt: () => 0, waterAt: () => null, props: { lamps: [] } };
  const scene = new THREE.Scene();
  const player = { pos: new THREE.Vector3(0, 0, 0), vel: new THREE.Vector3(), yaw: 0, speed: 0 };
  // Player initially looking +Z; behind_you spawns toward -Z
  const camera = makeCam(0, 1.5, 0, 0, 1.5, 10);
  const rig = { shake: 0 };
  const sfxLog = [];
  const sfx = {
    horrorBreath: () => sfxLog.push("breath"),
    violinScreech: (style) => sfxLog.push("violin:" + style),
    violinChasePulse: () => sfxLog.push("pulse"),
    wetDrip: () => sfxLog.push("drip"),
    ghostStep: () => {}
  };

  const skinned = new SkinnedHallucination({
    scene, world, player, camera, sfx, rig,
    onScare: (k) => sfxLog.push("scare:" + k)
  });

  assert.equal(skinned.spawn("behind_you", 0.8), true);
  assert.ok(sfxLog.includes("breath"), "behind_you should breathe behind player neck");
  assert.ok(skinned.z < -2, `expected behind player (-Z), got z=${skinned.z}`);

  // Player spins around to look straight at the skinned body!
  camera.lookAt(skinned.x, 1.4, skinned.z);
  camera.updateMatrixWorld(true);
  for (let i = 0; i < 12; i++) skinned.update(0.05, { night: 1 });
  assert.equal(skinned.noticed, true);
  assert.ok(sfxLog.includes("violin:climax"), `expected climax violin reveal, got ${sfxLog}`);
  assert.ok(rig.shake >= 0.5);

  // Also test skinned chase mode
  skinned.hide();
  assert.equal(skinned.spawn("chase", 0.9, { spot: { x: 0, y: 0, z: 12 } }), true);
  const d0 = Math.hypot(skinned.x - player.pos.x, skinned.z - player.pos.z);
  for (let i = 0; i < 25; i++) skinned.update(0.05, { night: 1 });
  const d1 = Math.hypot(skinned.x - player.pos.x, skinned.z - player.pos.z);
  assert.ok(d1 < d0 - 4, `skinned pursuer should close distance aggressively (${d0.toFixed(1)} -> ${d1.toFixed(1)})`);
});

test("MentalState removes old pre-update horror events, keeps chases rare, and responds to gore & rest", () => {
  const sfxLog = [];
  const sfx = {
    mental: () => sfxLog.push("mental"),
    violinScreech: (st) => sfxLog.push("violin:" + st),
    horrorBreath: () => sfxLog.push("breath")
  };
  const m = new MentalState({ sfx });
  m.score = -65;
  m._gap = 40;
  m._cd.skinned = 40;
  const chaseBefore = m._cd.chase;
  m.recordGore({}, "torso_bisect", 1);
  m._t += 2; m._flushPending();   // a felt shift lands a beat after the act
  assert.ok(m._gap < 25 && m._cd.skinned < 25, "brutal gore accelerates stalker/skinned timers");
  assert.equal(m._cd.chase, chaseBefore, "brutal gore does not spam chases");

  // New horror events work; old pre-update events are completely removed
  assert.equal(m.debugEvent("violin"), true);
  assert.ok(sfxLog.some((e) => e.startsWith("violin:")), "debug violin event fires violin screech");
  assert.equal(m.debugEvent("watcher"), false);
  assert.equal(m.debugEvent("psst"), false);
  assert.equal(m.debugEvent("footsteps"), false);
  assert.equal(m.debugEvent("voice"), false);

  // Global chase cooldown resets long after any chase starts
  m._chaseCd = 0;
  m._markChase();
  assert.ok(m._chaseCd >= 240, `expected long global chase cooldown, got ${m._chaseCd}`);

  const info = m.getDebugInfo();
  assert.equal(typeof info.dread, "number");
  assert.ok(Array.isArray(info.stalkers));

  m.rest(2.0);
  assert.equal(m.stalkers.activeCount(), 0);
  assert.equal(m.skinned.active, false);
});

test("composure keeps legacy standing and slows gains and losses equally", () => {
  for (const sign of [-1, 1]) {
    const m = new MentalState();
    m.shift(sign * 4, { silent: true });
    assert.equal(m.score, sign);
    assert.equal(m.getState().score, sign * 4);
    m.score = sign * 75;
    assert.equal(m.getState().score, sign * 300);
    m.shift(sign * 4, { silent: true });
    assert.ok(Math.abs(m.score) > 75 && Math.abs(m.score) < 76);
    m.shift(sign * 1000, { silent: true });
    assert.equal(m.getState().score, sign * 400);
  }
});
