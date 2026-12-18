// Short overlay on top of the current animation. Respect the pedestrian mixer’s LOD.
import { Vector3 } from "three";
import { Body, ss } from "./body.js?v=dev";

const X = new Vector3(1, 0, 0);
export function startle(pd, distance) {
  if (distance > 24 || pd.flinch > .22 || pd.dead || pd.ko || pd.incap ||
      pd.down > 0 || pd.armed || pd.breachCop || !pd.h.group.visible) return;
  pd.flinch = .52;
  pd.shock = 1 - distance / 32;
}

export function flinch(pd, dt, animate = true) {
  if (!(pd.flinch > 0)) return;
  pd.flinch = Math.max(0, pd.flinch - dt);
  if (!animate || pd.dead || pd.ko || pd.incap || pd.down > 0 || !pd.h.group.visible) return;
  const B = Body.of(pd.h.group, pd.h.bones);
  if (!B?.ok) return;
  const t = .52 - pd.flinch;
  const k = ss(0, .07, t) * (1 - ss(.1, .52, t)) * pd.shock;
  B.lean(.38 * k, .15);
  B.turn("head", X, .19 * k);
  if (pd.pose || pd.calling) return;
  const { f, r } = B.dirs();
  for (const side of ["L", "R"]) {
    const ear = B.pos("head").addScaledVector(r, side === "L" ? -.13 : .13).addScaledVector(f, .09);
    B.arm(side, ear, B.armPole(side, .5), k);
  }
}

// Project the approaching bumper onto the walker's path. Commit to a side
// for the whole escape step so a steering correction can't flip it twice.
export function evadeTraffic(pd, cars, hx, hz, now) {
  if (pd.dodgeUntil > now || pd.calling || pd.hands > 0 || pd.stagger > 0 || pd.cower > 0) return false;
  const p = pd.h.group.position;
  let threat, soonest = 1.05, forward, lateral, distance;
  for (const car of cars) {
    const dx = p.x - car.x, dz = p.z - car.z;
    if (Math.abs(dx) > 55 || Math.abs(dz) > 55 || Math.abs(p.y - (car.y ?? p.y)) > 2) continue;
    const vx = car.vx ?? Math.sin(car.a) * car.speed;
    const vz = car.vz ?? Math.cos(car.a) * car.speed;
    const speed = Math.hypot(vx, vz);
    if (!(speed > 5)) continue;
    const along = (dx*vx + dz*vz)/speed;
    const eta = (along - (car.m?.L ?? 4.5)/2)/speed;
    if (eta < 0 || eta >= soonest) continue;
    const offset = (dx*vz - dz*vx)/speed;
    const stride = (hx*vz - hz*vx)/speed;
    const predicted = offset + stride * (pd.pause > 0 ? 0 : pd.fear ? pd.run : pd.speed) * eta;
    const width = (car.m?.W ?? 2)/2 + .42;
    if (Math.abs(predicted) > width && predicted*offset >= 0) continue;
    const side = Math.sign(offset) || Math.sign(stride) || 1;
    forward = side * stride;
    lateral = -side * (hz*vz + hx*vx)/speed;
    threat = car;
    soonest = eta;
    distance = along;
  }
  if (!threat) return false;
  startle(pd, Math.min(distance, 20));
  pd.dodgeUntil = now + soonest + .55;
  pd.pause = 0;
  pd.stare = null;
  if (!pd.fear) pd.fear = {x:threat.x, z:threat.z, t:2.6};
  const turn = forward < -.35;
  if (Math.abs(lateral) > .35) {
    pd.nudge = (turn ? -1 : 1) * Math.sign(lateral) * .9;
    pd.nudgeT = soonest + .45;
  }
  return turn;
}
