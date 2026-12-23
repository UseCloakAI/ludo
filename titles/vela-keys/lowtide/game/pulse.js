/* LGE: Pulse in Vela Keys: the glue between the engine modules (lge/pulse/ragdoll.js, lge/pulse/animate.js) and the game.

   Owns: wiring the Pulse ragdolls into rig.js (solver passes per tier, car roofs, water), the quality tier, the per-frame
   budget tick, every person's Injuries (hits in, limp out), putting an active controller on a person's ragdoll,
   the get-up handback (blend from the ragdoll pose into the walk clips) and the "Ragdolls" setting.
   peds.js calls these; nothing here walks the peds list. Off (setting "Classic") everything falls back to the
   plain ragdolls and the old get-up snap, exactly as before. */
import { arsaHit, arsaStats } from "./arsa.js?v=dev";
import { groundPose } from "./groundpose.js?v=dev";
import { debugOverlay } from "../lge/runtime.js?v=dev";
import { Ragdoll, roofAt, findBones } from "./rig.js?v=dev";
import { Pulse as Core, Active, Injuries, buoy, snapshot, blendIn, boneList, pointsOf, shove } from "../lge/pulse/ragdoll.js?v=dev";
import { Animator } from "../lge/pulse/animate.js?v=dev";

Core.Ragdoll = Ragdoll; Core.roofAt = roofAt; Ragdoll.metrics = Core;
Ragdoll.water = r => { if (enabled) buoy(r); else { r.wet = r._wq = 0; } };

const setting = () => { const S = typeof window !== "undefined" && window.LT_SET; const v = S ? S.get("ragdoll") : null; return v !== "off"; };
let enabled = setting(), nextCrowdThud = 0;
const R = Math.random;
// the animated (idle and reaction) layer: how near, and how many a frame, by quality tier
const ANIM = [{ near: 24, max: 24 }, { near: 16, max: 12 }, { near: 10, max: 6 }];
let animTier = 0, animN = 0, animMs = 0, animSeed = 1;
const now = typeof performance !== "undefined" ? () => performance.now() : () => Date.now();
const S = { speed: 0, exert: 0, fear: 0, inj: null, looking: false, busy: false, apply: false };

export const Pulse = {
  budget: Core,
  label: Core.label,
  get on() { return setting(); },
  // quality tier from main.js: 0 high, 1 low, 2 very low
  setTier(t) { Core.setTier(t); animTier = Math.max(0, Math.min(2, t | 0)); },
  stats() { return { ...Core.stats(), arsa: { ...arsaStats }, anim: animN, animMs: +animMs.toFixed(3) }; },
  // once per peds update: budget governor, where the camera is, and everyone's injuries running on (bleeding, pain fading)
  frame(dt, ear, peds) {
    enabled = setting();
    if (!enabled) for (const c of Core.live) c.demote();
    Core.ear = ear; Core.frame(); animN = 0; animMs *= 0.9;
    for (let i = 0; i < peds.length; i++) { const pd = peds[i]; if (pd.inj && (!pd.dead || pd.inj.dieT < pd.inj.dying)) pd.inj.tick(dt); }
  },
  // Keep a pile-up from starting a voice per body. The player always
  // gets a separate channel and does not use the crowd cooldown.
  step(r, dt, sfx, ear) {
    if (!r.step(dt)) return false;
    if (r.landingSpeed && sfx?.bodyFall) {
      const h = r.p[0], dist = ear ? Math.hypot(h.x-ear.x, h.z-ear.z) : 0;
      if (dist < 32 && (!ear || performance.now() >= nextCrowdThud)) {
        if (ear) nextCrowdThud = performance.now() + 75;
        const surface = h.y > r.gY + .95 ? "metal" : r.w.surfaceAt?.(h.x,h.z);
        sfx.bodyFall(r.landingSpeed, surface, dist);
      }
    }
    return true;
  },
  injuries(pd) { return Injuries.of(pd); },
  // a hit lands: what it does to the body part (damage, a break, bleeding, pain), where the wound sits
  hurt(pd, hit, zone) {
    const inj = Injuries.of(pd);
    const kind = hit.blast ? "blast" : hit.car ? "car" : hit.blade ? "blade" : hit.melee ? "blunt" : hit.fall ? "fall" : "bullet";
    let pts = pd.rag ? pd.rag.p : null;
    if (!pts && pd.B && hit.point) { pd.h.group.updateMatrixWorld(true); pts = pointsOf(pd.B); }
    const energy = hit.car ? hit.speed || 0 : hit.force || 0;
    inj.add(zone, hit.damage || 0, kind, hit.point || null, pts, energy);
    return inj;
  },
  /* the push a hit gives the ragdoll, as momentum (N s): a round moves the limb it hits, a punch or a kick
     moves more of the body; cars and blasts keep their own big shove (rig.js) */
  shove(pd, hit, zone) {
    const r = pd.rag; if (!r || !hit || !hit.point || !hit.dir) return;
    const f = hit.force || 3.8, J = hit.melee ? (hit.blade ? 1.6 : 3.2) * f : 1.3 * f;
    arsaHit(r, zone || hit.zone, f);
    shove(r, hit.point, hit.dir, J, zone || hit.zone);
  },
  // a hit that the body takes standing: no throw, just the momentum, then the muscles react
  calmHit(hit) { return { calm: true, zone: hit && hit.zone }; },
  // is there room for one more active body (near enough to be worth it)?
  can(pd, near = 70) {
    if (!setting() || !pd.B) return false;
    const e = Core.ear, g = pd.rag ? pd.rag.p[0] : pd.h.group.position;
    if (e && Math.hypot(g.x - e.x, g.z - e.z) > near) return false;
    return !!(pd.rag?.ctl?.on || Core.canClaim(g));
  },
  /* muscles on pd's ragdoll. o: { state, dying (secs), hard (impact speed), alive }. Returns the controller, or
     null when there's no slot (the ragdoll stays passive, as it always was) */
  drive(pd, o = {}) {
    const r = pd.rag; if (!r || !setting()) return null;
    if (r.ctl && r.ctl.on) {
      const c = r.ctl;
      if (o.dying) c.inj.kill(o.dying);
      if (o.alive === false) c.alive = false;
      if (o.hard) { c.hard = Math.max(c.hard, o.hard); if (o.hard > 4 && (c.state === "balance" || c.state === "stood")) c.go("fall"); }
      return c;
    }
    const c = new Active(r, { inj: Injuries.of(pd), state: o.state, dying: o.dying, hard: o.hard, alive: o.alive, priority: o.priority, owner: pd });
    if (!c.on) { r.ctl = null; return null; }
    return c;
  },
  ctl(pd) { const c = pd.rag && pd.rag.ctl; return c && c.on ? c : null; },
  // gone limp (knocked out, dead on the spot): the controller lets go
  limp(pd) { const c = this.ctl(pd); if (c) c.alive = false; },
  // dying where they are, over secs: the reflexes run down with them
  kill(pd, secs) { const c = this.ctl(pd); if (c) c.inj.kill(secs); return !!c; },
  /* while knocked down (pd.down): "up" when they're standing again (hand back), "incap" when they can't get up,
     "wait" while they're getting there, null when Pulse isn't driving (the timer decides, as before) */
  down(pd, dt) {
    const c = this.ctl(pd); if (!c) return null;
    pd.downT = (pd.downT || 0) + dt;
    if ((c.state === "stood" && c.t > 0.9 && !(c.inj.t - (c.inj.hitT ?? -9) < 0.8)) || (c.state === "balance" && c.risen)) return "up";   // settled (past the flinch), or up off the ground   // standing again, or up off the ground: the clips take it from here
    if (c.state === "swim" || c.state === "air") return "wait";
    if (pd.downT > 14) return null;   // it isn't working out: the old snap
    if ((c.state === "ground" || c.state === "fall") && pd.down <= 0) {
      if (!c.canRise()) return "incap";
      c.rise(); return "wait";
    }
    if (c.state === "kneel" && pd.down <= 0) { if (!c.canRise()) return "incap"; c.rise(); return "wait"; }
    if (c.state === "rise" || c.state === "balance" || c.state === "kneel") return "wait";
    return pd.down > 0 ? "wait" : null;
  },
  // the worst-hurt limb (for an incapacitation that came out of the physics, not a single hit)
  worst(pd) {
    const inj = pd.inj; if (!inj) return "legL";
    let z = "legL", d = -1; for (const k of ["legL", "legR", "armL", "armR"]) { const p = inj.part[k], v = p.dmg + p.frac; if (v > d) { d = v; z = k; } }
    return z;
  },
  /* handing a ragdoll back to the clips: stand the group where the body is, facing where it faces, and remember
     the ragdoll pose so the clip blends in from it instead of snapping */
  handback(pd, g, ground) {
    const r = pd.rag, c = this.ctl(pd); if (!r || !pd.B) return;
    const h = r.p[0];
    let fx = 0, fz = 0;
    if (c) { fx = c.fy.x; fz = c.fy.z; }
    else { const P = r.p, ax = P[15].x - P[11].x, az = P[15].z - P[11].z; fx = az; fz = -ax; }   // the hips' facing (up x right)
    const yaw = fx || fz ? Math.atan2(fx, fz) : g.rotation.y;
    const standing = c && (c.state === "stood" || c.state === "balance");
    const S = snapshot(boneList(pd.B));
    g.position.set(h.x, ground, h.z); g.rotation.y = yaw;
    const low = Math.max(0, Math.min(1, 1 - (h.y - ground) / 0.95));
    pd.blend = { S, B: pd.B, world: r.w, t: 0, dur: standing ? 0.3 : 0.35 + low * 0.5 };
    if (c) c.release();
    pd.downT = 0; pd.anim?.reset();
  },
  // after the clip posed the bones (pd.mixed): ease the handback in
  settle(pd, g, dt) {
    const b = pd.blend; if (!b) return;
    b.t += dt;
    if (pd.mixed !== false) { g.updateMatrixWorld(true); blendIn(b.S, b.t / b.dur); if (b.B) groundPose(b.B, b.world); }
    if (b.t >= b.dur) pd.blend = null;
  },
  // walking hurt: how hard the limp is (0..1) on the injured side, from the injuries (null when unhurt)
  limpOf(pd) { return pd.inj ? pd.inj.limp() : null; },
  reset(pd) { this.ctl(pd)?.release(); pd.inj = null; pd.blend = null; pd.downT = 0; pd.anim?.reset(); },
  /* ---- the animated layer (lge/pulse/animate.js): idle life and reactions on top of the clips ---- */
  anim(pd, g) {
    if (pd.anim) return pd.anim.ok ? pd.anim : null;
    const B = pd.B || (pd.B = findBones(g)); if (!B) return null;
    pd.anim = new Animator(g, B, animSeed++);
    return pd.anim.ok ? pd.anim : null;
  },
  /* right after the mixer, before the game's own posing (glance, hands up, phone): d is how far from the camera,
     o: { speed, exert, fear, looking, busy } */
  animate(pd, g, dt, d, o) {
    const T = ANIM[animTier];
    if (!enabled || pd.dead || pd.rag || pd.down > 0 || pd.incap || pd.ko || !g.visible || d > T.near || animN >= T.max) { pd.anim?.release(); return false; }
    const a = this.anim(pd, g); if (!a) return false;
    const t0 = now(); animN++;
    S.speed = o.speed || 0; S.exert = o.exert || 0; S.fear = o.fear || 0; S.looking = !!o.looking; S.busy = !!o.busy;
    S.inj = pd.inj || null; S.apply = pd.mixed !== false;
    a.update(dt, S);
    animMs += (now() - t0) * 0.1;
    return true;
  },
  // a hit that doesn't floor them (no ragdoll slot, or not worth one): the body still takes it
  react(pd, hit, zone) {
    if (!setting() || !hit) return;
    const a = this.anim(pd, pd.h.group); if (!a) return;
    const d = hit.dir, k = Math.min(1.5, (hit.force || 3.5) / 4 + (hit.damage || 0) / 80);
    if (d) a.hit(d.x, d.z, zone || hit.zone || "chest", k);
    else a.startle(Math.min(1, k));
  },
  // shoved or brushed past: (dx, dz) the way they're pushed, k 0..1
  bump(pd, dx, dz, k) { if (!setting()) return; const a = this.anim(pd, pd.h.group); if (a) a.bump(dx, dz, k); },
  // the dying time for a wound in zone (secs): how long the body fights before it goes
  dyingSecs(zone) {
    return zone === "neck" ? 1.6 + R() * 1.6 : zone === "pelvis" ? 3 + R() * 3 : zone === "chest" ? 2 + R() * 2.5 : 1.2 + R() * 1.5;
  }
};

// Opt in with ?lgeStats in a development URL.
if (typeof location !== "undefined" && new URLSearchParams(location.search).has("lgeStats")) {
  debugOverlay(() => Pulse.stats());
}
