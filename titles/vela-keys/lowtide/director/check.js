/* Checks every shot while a film is being simulated, in every shape it is made in, so a bad frame is caught before hours of
   rendering: the subject has left the picture, the camera is inside something, something stands in front of the lens.
   A shot opts in with film.shot(t, rig, { subject }) and out of the "in the way" checks with { clear: false } (a camera bolted to
   the car, for one). The render tool prints the report, and
   once the frames exist tools/cine/cuts.mjs compares the brightness either side of each cut. */
import * as THREE from "three";
import { where } from "./actors.js?v=dev";

const _v = new THREE.Vector3(), _p = new THREE.Vector3(), _q = new THREE.Quaternion();

// where a point lands in a picture: x and y from -1 to 1 inside the frame, z the distance in front of the lens
export function project(point, pose, aspect) {
  _v.copy(point).sub(pose.pos).applyQuaternion(_q.copy(pose.quat).invert());
  const t = Math.tan(THREE.MathUtils.degToRad(pose.fov) / 2), z = -_v.z;
  return { x: _v.x / (Math.max(1e-6, z) * t * aspect), y: _v.y / (Math.max(1e-6, z) * t), z };
}
// a car as a box: is the point inside it, or (with `to`) does the line between the two pass through it?
export function throughCar(car, from, to = null) {
  const s = Math.sin(car.a), k = Math.cos(car.a), local = (p) => { const x = p.x - car.x, z = p.z - car.z; return [x * k - z * s, p.y - (car.y || 0), x * s + z * k]; };
  const hi = [car.S.hw, car.m.cab.roof, car.S.hl], lo = [-car.S.hw, 0.15, -car.S.hl], a = local(from);
  if (!to) return a.every((v, i) => v > lo[i] && v < hi[i]);
  const b = local(to); let t0 = 0, t1 = 1;
  for (let i = 0; i < 3; i++) {
    const d = b[i] - a[i]; if (Math.abs(d) < 1e-9) { if (a[i] < lo[i] || a[i] > hi[i]) return false; continue; }
    const u = (lo[i] - a[i]) / d, v = (hi[i] - a[i]) / d; t0 = Math.max(t0, Math.min(u, v)); t1 = Math.min(t1, Math.max(u, v)); if (t0 > t1) return false;
  }
  return true;
}

export class ShotCheck {
  constructor(film) { this.film = film; this.log = new Map(); }
  // poses: what film.poses() worked out for this step
  step(t, poses) {
    const { api } = this.film, cars = api.vehicles.all().filter((c) => c.S && !c.hidden);
    for (const P of poses) {
      if (!P) continue;
      const shot = P.shot.shot, key = shot.t + "|" + P.view.name; let R = this.log.get(key);
      if (!R) this.log.set(key, R = { t: shot.t, name: shot.name, view: P.view.name, frames: 0, seen: 0, inside: 0, blocked: 0, asked: !!shot.subject });
      R.frames++;
      if (shot.clear !== false && (cars.some((c) => throughCar(c, P.pos)) || P.pos.y < api.world.heightAt(P.pos.x, P.pos.z) + 0.02)) R.inside++;
      if (!shot.subject) continue;
      const car = shot.subject.car || (shot.subject.S ? shot.subject : null); where(shot.subject, this.film, _p); if (car) _p.set(car.x, (car.y || 0) + 0.8, car.z);
      const s = project(_p, P, P.view.w / P.view.h); if (s.z <= 0 || Math.abs(s.x) > 1.05 || Math.abs(s.y) > 1.05) { if (!car || Math.hypot(P.pos.x - car.x, P.pos.z - car.z) > car.S.hl + 3) continue; }
      R.seen++;
      if (shot.clear !== false && cars.some((c) => c !== car && throughCar(c, P.pos, _p))) R.blocked++;
    }
  }
  // what a person should look at before rendering. limits: the share of a shot's frames each problem may take up
  problems(limits = {}) {
    const L = Object.assign({ unseen: 0.3, inside: 0, blocked: 0.35 }, limits), out = [];
    for (const R of [...this.log.values()].sort((a, b) => a.t - b.t)) {
      const at = `${R.t.toFixed(2)} s ${R.name || "shot"} (${R.view})`, pc = (n) => Math.round(100 * n / R.frames) + "% of its frames";
      if (R.asked && 1 - R.seen / R.frames > L.unseen) out.push(`${at}: the subject is out of the picture for ${pc(R.frames - R.seen)}`);
      if (R.inside / R.frames > L.inside) out.push(`${at}: the camera is inside a car or the ground for ${pc(R.inside)}`);
      if (R.blocked / R.frames > L.blocked) out.push(`${at}: something stands between the lens and the subject for ${pc(R.blocked)}`);
    }
    return out;
  }
}
