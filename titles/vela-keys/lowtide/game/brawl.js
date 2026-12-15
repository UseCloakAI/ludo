/* Fist fighting, the parts the clips don't do. peds.js and weapons.js call these.

   Owns:
   - hit reactions: a punch rocks a person (head snaps, torso twists, a step back) and they keep their feet.
     No ragdoll for a plain punch any more; LGE: Pulse Reflex still takes bats, blades, rounds and cars.
   - the get-up after a brawl knockdown (a kick, a takedown, a tackle, a haymaker): an authored, eased move from
     where the ragdoll came to rest, chosen by how they lie. On their back: sit up, tuck a leg, roll onto one knee,
     stand. Face down: push up, hands and knees, one knee, stand. The clip blends in from the ragdoll's pose first.
   - being held in a chokehold: stood in front of the player, pulling at the arm round their neck, legs going.

   The poses are Body (body.js) on top of the mixer, applied after it each frame, so nothing piles up.
   Cheap: nothing here runs unless someone is reacting, getting up or held. */
import * as THREE from "three";
import { Body, ss } from "./body.js?v=dev";
import { Pulse } from "./pulse.js?v=dev";
import { findBones, wpos } from "./rig.js?v=dev";
import { blendIn } from "../lge/pulse/reflex.js?v=dev";

const X = new THREE.Vector3(1, 0, 0), Y = new THREE.Vector3(0, 1, 0), Z = new THREE.Vector3(0, 0, 1), UP = new THREE.Vector3(0, 1, 0);
const _a = new THREE.Vector3(), _b = new THREE.Vector3(), _c = new THREE.Vector3(), _d = new THREE.Vector3(), _e = new THREE.Vector3();
const _hip = new THREE.Vector3(), _O = new THREE.Vector3(), _f = new THREE.Vector3(), _r = new THREE.Vector3(), _pole = new THREE.Vector3();
const R = Math.random, clamp = (v, a, b) => Math.max(a, Math.min(b, v));

/* The clips only move a few bones (arms, legs, spine03, head); everything else keeps whatever was last written to
   it, and the rest pose of these people is every bone at identity (human.js). So before any pose here, the bones no
   clip writes go back to rest, and the hips to their bind spot: otherwise a lean or a pelvis turn adds up frame on frame. */
const _free = new WeakMap();
function rest(pd, B) {
  let L = _free.get(pd.h);
  if (!L) {
    const anim = new Set();
    for (const a of Object.values(pd.act || {})) if (a && a.getClip) for (const t of a.getClip().tracks) anim.add(t.name.split(".")[0]);
    const bones = pd.h.bones, ri = bones.findIndex((b) => b.name === "root");
    L = { bones: bones.filter((b) => !anim.has(b.name)), root: ri >= 0 ? bones[ri] : null, root0: ri >= 0 && pd.h.heads ? pd.h.heads[ri].clone() : (B.root0 ? B.root0.clone() : null) };
    _free.set(pd.h, L);
  }
  for (const b of L.bones) b.quaternion.identity();
  if (L.root && L.root0) L.root.position.copy(L.root0);
  B.reset();
  return L.root0;
}

/* ---------------- hit reactions ---------------- */
// a punch landed on pd: hit.dir is the way the blow travelled; heavy and the third of a combo rock them harder
export function hitReact(pd, hit, zone) {
  const g = pd.h.group, y = g.rotation.y, fx = Math.sin(y), fz = Math.cos(y), rx = -fz, rz = fx;
  const d = hit.dir || _a.set(fx, 0, fz), dl = Math.hypot(d.x, d.z) || 1, dx = d.x / dl, dz = d.z / dl;
  const k = clamp((hit.force || 3.2) / 5.2, 0.55, 1.25) * (0.85 + R() * 0.3);
  const head = zone === "head" || zone === "neck" || (hit.point && hit.point.y - g.position.y > 1.42);
  pd.react = {
    t: 0, dur: 0.42 + k * 0.16, k, head,
    side: Math.sign(dx * rx + dz * rz) || (R() < 0.5 ? 1 : -1),   // +: the blow went toward their right
    back: dx * fx + dz * fz < 0.2 ? 1 : -1,                        // from the front it snaps them back; from behind, forward
    px: dx, pz: dz, push: 0.16 + k * 0.2, moved: 0
  };
  const f = pd.free;
  if (f && f.punch) { f.punch = 0; f.hit = true; }                 // a punch of theirs that was coming is gone
  if (f && f.mode === "fight") f.cd = Math.max(f.cd || 0, pd.react.dur * 0.8 + R() * 0.25);
}
// each frame while pd.react: the step back (always), the pose (only on a frame the mixer posed them)
export function react(pd, g, dt, world, animate = true) {
  const rc = pd.react; if (!rc) return;
  rc.t += dt;
  if (rc.t >= rc.dur) { pd.react = null; return; }
  // the step back: most of it in the first quarter second, out of walls
  const want = rc.push * ss(0, 0.26, rc.t), step = want - rc.moved;
  if (step > 1e-4 && world) {
    _a.set(g.position.x + rc.px * step, g.position.y, g.position.z + rc.pz * step);
    world.grid.resolve(_a, 0.3, g.position.y + 0.2, 1.6);
    const wq = world.waterAt && world.waterAt(_a.x, _a.z);
    if (!(wq && wq.y - wq.bed > 0.9)) g.position.set(_a.x, world.heightAt(_a.x, _a.z), _a.z);
    rc.moved = want;
  }
  if (!animate || pd.dead || pd.ko || pd.incap || pd.down > 0 || !g.visible) return;
  const B = Body.of(g, pd.h.bones); if (!B || !B.ok) return;
  rest(pd, B);
  // the snap (fast), then they come back to it (slower), a little overshoot on the way
  const t = rc.t, u = t / rc.dur, env = ss(0, 0.055, t) * (1 - ss(0.1, 1, u)), back = -0.12 * Math.sin(Math.PI * ss(0.45, 1, u)) * (1 - ss(0.85, 1, u));
  const k = rc.k * env, s = rc.side;
  B.lean(-rc.back * (0.3 * k) + back * rc.k * 0.4, 0.2);
  B.turn("spine04", Y, -s * 0.22 * k); B.turn("spine03", Y, -s * 0.16 * k);
  B.turn("spine04", Z, s * 0.08 * k);
  if (rc.head) { B.turn("neck01", Y, -s * 0.3 * k); B.turn("head", Y, -s * 0.38 * k); B.turn("head", Z, s * 0.22 * k); B.turn("head", X, -rc.back * 0.32 * k); }
  else { B.lean(0.28 * k * (rc.back > 0 ? 1 : 0), 0.4); B.turn("head", Y, -s * 0.14 * k); }   // to the body: they fold a little round it
}

/* ---------------- the get-up ---------------- */
// param vector: hip (z fwd, x right, y up), pelvis, lean, left foot zxy, right foot zxy, left hand zxy, right hand zxy,
// leg weight, hand weights L R, hip weight, knee pole up-ness L R. Lengths in metres for a 0.95 m hip; heights scale.
const HZ = 0, HX = 1, HY = 2, PEL = 3, LEAN = 4, LF = 5, RF = 8, LH = 11, RH = 14, LEGW = 17, LHW = 18, RHW = 19, HIPW = 20, LKP = 21, RKP = 22;
// on their back: sit up with the hands behind, tuck a foot, over onto one knee, up
const SUPINE = [
  [0.0, [-0.48, 0, 0.13, -1.5, 0, 0.38, -0.13, 0.08, 0.38, 0.13, 0.08, -0.63, -0.34, 0.06, -0.63, 0.34, 0.06, 0.8, 0.45, 0.45, 1, 1, 1]],
  [0.6, [-0.46, 0, 0.14, -1.42, 1.2, -0.02, -0.15, 0.08, 0.06, 0.15, 0.08, -0.78, -0.26, 0.05, -0.78, 0.26, 0.05, 1, 1, 1, 1, 1, 1]],
  [1.12, [-0.22, -0.05, 0.4, -0.55, 1.0, -0.55, -0.14, 0.09, 0.12, 0.16, 0.08, -0.2, -0.42, 0.05, 0.08, 0.3, 0.34, 1, 1, 0.6, 1, 0.05, 0.8]],
  [1.58, [0.0, -0.02, 0.56, -0.05, 0.42, -0.46, -0.13, 0.1, 0.36, 0.15, 0.08, 0.05, -0.28, 0.58, 0.3, 0.2, 0.52, 1, 0.25, 0.9, 1, -0.2, 0.6]],
  [2.02, [0.03, 0, 0.84, 0, 0.26, -0.13, -0.12, 0.08, 0.13, 0.13, 0.08, 0.05, -0.28, 0.7, 0.2, 0.2, 0.64, 0.85, 0, 0.45, 1, 0.3, 0.3]],
  [2.45, [0, 0, 0.95, 0, 0, -0.02, -0.11, 0.08, 0.02, 0.11, 0.08, 0.05, -0.28, 0.75, 0.05, 0.28, 0.75, 0, 0, 0, 0, 0.3, 0.3]]
];
// face down: push up, back onto the knees (hands and knees), one foot through, up
const PRONE = [
  [0.0, [-0.2, 0, 0.15, 1.5, 0, -1.12, -0.13, 0.07, -1.12, 0.13, 0.07, 0.26, -0.32, 0.05, 0.26, 0.32, 0.05, 0.75, 0.55, 0.55, 1, -1, -1]],
  [0.5, [-0.22, 0, 0.27, 1.25, -0.25, -1.14, -0.13, 0.1, -1.14, 0.13, 0.1, 0.25, -0.3, 0.04, 0.25, 0.3, 0.04, 0.9, 1, 1, 1, -1, -1]],
  [1.05, [-0.25, 0, 0.52, 0.15, 1.15, -0.68, -0.13, 0.08, -0.68, 0.13, 0.08, 0.32, -0.22, 0.04, 0.32, 0.22, 0.04, 1, 1, 1, 1, -0.5, -0.5]],
  [1.6, [-0.05, -0.02, 0.56, -0.05, 0.45, -0.5, -0.13, 0.1, 0.32, 0.15, 0.08, 0.1, -0.3, 0.4, 0.27, 0.2, 0.52, 1, 0.2, 0.9, 1, -0.5, 0.6]],
  [2.05, [0.03, 0, 0.84, 0, 0.26, -0.13, -0.12, 0.08, 0.13, 0.13, 0.08, 0.05, -0.28, 0.7, 0.2, 0.2, 0.64, 0.85, 0, 0.45, 1, 0.3, 0.3]],
  [2.5, [0, 0, 0.95, 0, 0, -0.02, -0.11, 0.08, 0.02, 0.11, 0.08, 0.05, -0.28, 0.75, 0.05, 0.28, 0.75, 0, 0, 0, 0, 0.3, 0.3]]
];
const NP = 23, _v = new Float32Array(NP);
const cr = (p0, p1, p2, p3, u) => { const u2 = u * u, u3 = u2 * u; return 0.5 * (2 * p1 + (p2 - p0) * u + (2 * p0 - 5 * p1 + 4 * p2 - p3) * u2 + (3 * p1 - p0 - 3 * p2 + p3) * u3); };
// Catmull-Rom through the keys (C1, so no stop at each key), plus where in which segment we are
export function sample(keys, t, out = _v) {
  const n = keys.length; let i = 0;
  while (i < n - 2 && t > keys[i + 1][0]) i++;
  const a = keys[Math.max(0, i - 1)][1], b = keys[i][1], c = keys[i + 1][1], d = keys[Math.min(n - 1, i + 2)][1];
  const u = clamp((t - keys[i][0]) / (keys[i + 1][0] - keys[i][0]), 0, 1);
  for (let k = 0; k < NP; k++) out[k] = cr(a[k], b[k], c[k], d[k], u);
  for (const k of [LEGW, LHW, RHW, HIPW]) out[k] = clamp(out[k], 0, 1);
  out.seg = i; out.u = u;
  return out;
}
export const GETUP = { supine: SUPINE, prone: PRONE };
// lying still enough to get up from (the ragdoll's hips low)
export function lying(pd, world) {
  const r = pd.rag; if (!r) return false;
  const h = r.p[0]; return h.y - world.heightAt(h.x, h.z) < 0.55;
}
// from the ragdoll to the authored move: which way up they lie, where they'll stand, facing where
const BLEND = 0.45;
export function startGetup(pd, world) {
  const r = pd.rag, g = pd.h.group, P = r.p;
  const hips = P[0], neck = P[3];
  _a.copy(neck).sub(hips); _b.copy(P[8]).sub(P[5]); _c.crossVectors(_a, _b);   // up the spine x across the shoulders = the way the chest faces
  const supine = _c.y > 0;
  // the way the spine lies decides it (legs can be curled anywhere): on their back they come up facing away from
  // their head, face down toward it
  // (face down: half by the spine, half by the legs, so a body bent at the hips needs the least swing to come round)
  _a.set(neck.x - hips.x, 0, neck.z - hips.z); _b.set(hips.x - (P[13].x + P[17].x) / 2, 0, hips.z - (P[13].z + P[17].z) / 2);
  if (_a.lengthSq() > 1e-6) _a.normalize(); if (_b.lengthSq() > 1e-6) _b.normalize();
  if (supine) _f.copy(_a).negate(); else { _f.copy(_a).add(_b); if (_f.lengthSq() < 1e-4) _f.copy(_a); }
  if (_f.lengthSq() < 1e-6) _f.set(Math.sin(g.rotation.y), 0, Math.cos(g.rotation.y)); _f.normalize();
  const keys = supine ? SUPINE : PRONE, back = -keys[0][1][HZ];
  const ox = hips.x + _f.x * back, oz = hips.z + _f.z * back, ground = world.heightAt(ox, oz);
  Pulse.handback(pd, g, ground);   // snapshot of the ragdoll pose; the move blends in from it
  g.position.set(ox, ground, oz); g.rotation.y = Math.atan2(_f.x, _f.z);
  // this frame shows the ragdoll pose as it was (the group moved under it); the trunk then eases out of it by
  // rotation, the hands and feet by position (a rotation blend swings a limb through the floor)
  const bend = (t, k, a) => k.clone().sub(t.clone().add(a).multiplyScalar(0.5)).normalize();   // which way that knee points
  const from = { L: P[13].clone(), R: P[17].clone(), hL: P[7].clone(), hR: P[10].clone(), kL: bend(P[11], P[12], P[13]), kR: bend(P[15], P[16], P[17]) };
  if (pd.blend) { g.updateMatrixWorld(true); blendIn(pd.blend.S, 0); pd.blend.S = pd.blend.S.slice(0, 5); pd.blend.dur = BLEND; }
  pd.rag = null; pd.down = 0; pd.vx = pd.vz = 0;
  pd.getup = { t: 0, keys, len: keys[keys.length - 1][0], supine, H: 0, from };
}
const _feet = { L: new THREE.Vector3(), R: new THREE.Vector3() }, _hands = { L: new THREE.Vector3(), R: new THREE.Vector3() };
const _handW = { L: 0, R: 0 }, _po = {};
let v0 = null;
// one frame of getting up (the clips run under it: idle, so the hand-off at the end is onto a standing pose). true when done
export function getupStep(pd, g, dt) {
  const G = pd.getup; G.t += dt;
  const A = pd.act; pd.wW = pd.rW = pd.cW = 0;
  A.walk.setEffectiveWeight(0); A.run.setEffectiveWeight(0); if (A.sneak_pose) A.sneak_pose.setEffectiveWeight(0); A.idle.setEffectiveWeight(1);
  pd.mixer.update(dt); pd.mixed = true;
  g.visible = true;
  const B = Body.of(g, pd.h.bones);
  if (B && B.ok) {
    const r0 = rest(pd, B), root = B.B.root;
    // the standing hip, where the move ends (the bind pose's hips, in the world)
    root.parent.updateWorldMatrix(true, false);
    const S = root.parent.localToWorld(_d.copy(r0));
    if (!G.H) G.H = clamp(S.y - g.position.y, 0.7, 1.2);
    const sc = G.H / 0.95, v = sample(G.keys, Math.min(G.t, G.len)); v0 = v;
    const y = g.rotation.y; _f.set(Math.sin(y), 0, Math.cos(y)); _r.set(-_f.z, 0, _f.x); _O.copy(g.position);
    const at = (out, z, x, h) => out.copy(_O).addScaledVector(_f, z * sc).addScaledVector(_r, x * sc).addScaledVector(UP, h * sc);
    at(_hip, v[HZ], v[HX], v[HY]); _hip.lerp(S, 1 - v[HIPW]);
    // a stepping foot comes up off the ground between keys (only once the hips are up: lying, they slide)
    const seg = v.seg, k0 = G.keys[seg][1], k1 = G.keys[seg + 1][1], upright = k0[HY] > 0.3 && k1[HY] > 0.3;
    const lift = (o) => { if (!upright) return 0; const dz = k1[o] - k0[o], dx = k1[o + 1] - k0[o + 1], dist = Math.hypot(dz, dx); return dist > 0.08 ? Math.min(0.14, dist * 0.35) * Math.sin(Math.PI * v.u) : 0; };
    at(_feet.L, v[LF], v[LF + 1], v[LF + 2] + lift(LF)); at(_feet.R, v[RF], v[RF + 1], v[RF + 2] + lift(RF));
    at(_hands.L, v[LH], v[LH + 1], v[LH + 2]); at(_hands.R, v[RH], v[RH + 1], v[RH + 2]);
    _handW.L = v[LHW]; _handW.R = v[RHW];
    const e = ss(0, BLEND, G.t), F = G.from;
    if (F && e < 1) {   // out of where the ragdoll left them: limbs by position
      _feet.L.lerpVectors(F.L, _feet.L, e); _feet.R.lerpVectors(F.R, _feet.R, e);
      for (const sd of ["L", "R"]) {
        const w = _handW[sd], src = sd === "L" ? F.hL : F.hR;
        if (w < 0.999) _hands[sd].lerpVectors(B.pos("wrist_" + sd), _hands[sd], w);   // the clip's hand where the key leaves it free
        _hands[sd].lerpVectors(src, _hands[sd], e); _handW[sd] = Math.max(w, 1 - e);
      }
    }
    _po.hip = _hip; _po.hipW = 1; _po.pelvis = v[PEL]; _po.lean = v[LEAN]; _po.keepHead = 0.55; _po.hands = _hands; _po.handW = _handW; _po.grip = 0;
    B.place(_po);
    // legs: each knee its own way (the kneeling one down and forward, the planted one up)
    const lw = Math.max(v[LEGW], 1 - ss(0, BLEND, G.t));
    for (const s of ["L", "R"]) {
      const kp = s === "L" ? v[LKP] : v[RKP];
      _pole.copy(_f).addScaledVector(UP, kp).addScaledVector(_r, (s === "R" ? 1 : -1) * 0.2);
      B.solve("upperleg01_" + s, "lowerleg01_" + s, "foot_" + s, _feet[s], _pole, lw);
    }
  }
  if (pd.blend) {   // the first moments: the trunk eases out of the ragdoll's pose, then the limbs go back on their marks
    Pulse.settle(pd, g, dt);
    if (B && B.ok) {
      const lw = Math.max(v0[LEGW], 1 - ss(0, BLEND, G.t));
      for (const s of ["L", "R"]) {
        _pole.copy(_f).addScaledVector(UP, s === "L" ? v0[LKP] : v0[RKP]).addScaledVector(_r, (s === "R" ? 1 : -1) * 0.2);
        if (G.from) {   // knees turn the way the ragdoll left them (face down: out to the side, never into the floor), then the move's way
          const kr = s === "L" ? G.from.kL : G.from.kR;
          _e.copy(kr); if (!G.supine) { _e.y = Math.max(_e.y, 0); _e.addScaledVector(_r, (s === "R" ? 1 : -1) * 0.8).normalize(); }
          _pole.normalize().lerp(_e, 1 - ss(0, BLEND, G.t));
        }
        B.solve("upperleg01_" + s, "lowerleg01_" + s, "foot_" + s, _feet[s], _pole, lw);
        // a knee that would go through the floor draws the foot up instead (eased, so the leg doesn't flick)
        const y0 = _feet[s].y; let need = 0;
        for (let n = 0; n < 2; n++) {
          const under = g.position.y + 0.05 - B.pos("lowerleg01_" + s).y; if (under <= 0.01) break;
          need += under * 1.6; _feet[s].y = y0 + need; B.solve("upperleg01_" + s, "lowerleg01_" + s, "foot_" + s, _feet[s], _pole, lw);
        }
        const Lf = G.lift || (G.lift = { L: 0, R: 0 }), was = Lf[s];
        Lf[s] += clamp(need - was, -dt * 1.2, dt * 2.4);
        if (Math.abs(Lf[s] - need) > 0.005) { _feet[s].y = y0 + Lf[s]; B.solve("upperleg01_" + s, "lowerleg01_" + s, "foot_" + s, _feet[s], _pole, lw); }
        if (_handW[s] > 0.001) B.arm(s, _hands[s], B.armPole(s, 0.6), _handW[s]);
      }
    }
  }
  if (G.t >= G.len) {
    if (B && B.ok) rest(pd, B);
    pd.getup = null; return true;
  }
  return false;
}

/* ---------------- held in a chokehold ---------------- */
export const CHOKE_SECS = 3.6;
const pbones = new WeakMap();
function playerBones(player) { const m = player.model; if (!m) return null; let b = pbones.get(m); if (b === undefined) { b = findBones(m); pbones.set(m, b); } return b; }
const _ch = { L: new THREE.Vector3(), R: new THREE.Vector3() }, _cw = { L: 1, R: 1 }, _cf = { L: new THREE.Vector3(), R: new THREE.Vector3() }, _cp = {};
// stood in front of the player, their back to the player's chest, pulled back onto them; the struggle fades as they go
export function heldStep(pd, g, dt, player, world) {
  const H = pd.held; H.t += dt;
  const y = player.yaw, fx = Math.sin(y), fz = Math.cos(y), P = player.pos;
  _a.set(P.x + fx * 0.34, P.y, P.z + fz * 0.34);
  world.grid.resolve(_a, 0.22, P.y + 0.2, 1.6);
  // pulled in from where they stood, over the first quarter second (no snap into place)
  if (!H.p0) { H.p0 = g.position.clone(); H.y0 = g.rotation.y; }
  const pin = ss(0, 0.28, H.t), dy = Math.atan2(Math.sin(y - H.y0), Math.cos(y - H.y0));
  _a.x = H.p0.x + (_a.x - H.p0.x) * pin; _a.z = H.p0.z + (_a.z - H.p0.z) * pin;
  g.position.set(_a.x, world.heightAt(_a.x, _a.z), _a.z); g.rotation.y = H.y0 + dy * pin; g.visible = true;
  pd.vx = pd.vz = 0;
  const A = pd.act; pd.wW = pd.rW = pd.cW = 0;
  A.walk.setEffectiveWeight(0); A.run.setEffectiveWeight(0); if (A.sneak_pose) A.sneak_pose.setEffectiveWeight(0); A.idle.setEffectiveWeight(1);
  pd.mixer.update(dt); pd.mixed = true;
  const B = Body.of(g, pd.h.bones), pB = playerBones(player); if (!B || !B.ok) return;
  const r0 = rest(pd, B);
  const k = 1 - ss(0.3, 1, H.t / CHOKE_SECS), t = H.t, s = H.seed;   // fight left in them
  // dropped a little: the hips sag back onto the player (from the bind pose, so it never adds up frame on frame)
  if (r0) { B.B.root.position.copy(r0); B.B.root.position.y -= 0.05 * (1 - k * 0.5); g.updateMatrixWorld(true); }
  const { f, r } = B.dirs();
  // the hands: pulling down on the forearm across the throat (the elbow on their right, the wrist on their left)
  if (pB) {
    const E = wpos(pB.armR[1], _b), W = wpos(pB.armR[2], _c);
    _ch.R.copy(E).lerp(W, 0.3).addScaledVector(UP, -0.02 * Math.sin(t * 9 + s));
    _ch.L.copy(E).lerp(W, 0.82).addScaledVector(UP, -0.02 * Math.sin(t * 8 + s * 2));
  } else { const n = B.pos("neck01"); _ch.L.copy(n).addScaledVector(f, 0.08).addScaledVector(r, -0.08); _ch.R.copy(n).addScaledVector(f, 0.08).addScaledVector(r, 0.08); }
  _cw.L = _cw.R = 0.65 + 0.35 * k;
  // legs: kicking and scrabbling for footing, less and less
  const g0 = g.position.y;
  for (const side of ["L", "R"]) {
    const sg = side === "R" ? 1 : -1, ph = t * (side === "R" ? 6.3 : 7.1) + s * (sg + 2);
    const kick = Math.max(0, Math.sin(ph)) * k;
    _cf[side].copy(g.position).addScaledVector(f, 0.12 + 0.22 * kick).addScaledVector(r, sg * (0.13 + 0.05 * Math.sin(ph * 0.7))).setY(g0 + 0.08 + 0.2 * kick);
  }
  _cp.hip = null; _cp.lean = -0.32 - 0.12 * Math.sin(t * 5 + s) * k; _cp.keepHead = 0.1; _cp.twist = 0.18 * Math.sin(t * 3.3 + s) * k;
  _cp.feet = _cf; _cp.legW = 0.55 * k + 0.1; _cp.hands = _ch; _cp.handW = _cw; _cp.grip = 0.8; _cp.tilt = 0.12 * Math.sin(t * 4 + s) * k;
  B.place(_cp);
  B.turn("head", X, -0.25 - 0.1 * (1 - k));   // chin forced up
}
