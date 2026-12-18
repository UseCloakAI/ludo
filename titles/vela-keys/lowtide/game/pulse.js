/* LGE: Pulse Reflex in Vela Keys: the glue between the engine module (lge/pulse/reflex.js) and the game.

   Owns: wiring Reflex into rig.js (solver passes per tier, car roofs, water), the quality tier, the per-frame
   budget tick, every person's Injuries (hits in, limp out), putting an active controller on a person's ragdoll,
   the get-up handback (blend from the ragdoll pose into the walk clips) and the "Ragdolls" setting.
   peds.js calls these; nothing here walks the peds list. Off (setting "Classic") everything falls back to the
   plain ragdolls and the old get-up snap, exactly as before. */
import { debugOverlay } from "../lge/runtime.js?v=dev";
import { Ragdoll, roofAt } from "./rig.js?v=dev";
import { Reflex, Active, Injuries, buoy, snapshot, blendIn, boneList, pointsOf, shove } from "../lge/pulse/reflex.js?v=dev";

Reflex.Ragdoll = Ragdoll; Reflex.roofAt = roofAt; Ragdoll.metrics = Reflex;
Ragdoll.water = r => { if (enabled) buoy(r); else { r.wet = r._wq = 0; } };

const setting = () => { const S = typeof window !== "undefined" && window.LT_SET; const v = S ? S.get("ragdoll") : null; return v !== "off"; };
let enabled = setting(), nextCrowdThud = 0;
const R = Math.random;

export const Pulse = {
  budget: Reflex,
  label: Reflex.label,
  get on() { return setting(); },
  // quality tier from main.js: 0 high, 1 low, 2 very low
  setTier(t) { Reflex.setTier(t); },
  stats() { return Reflex.stats(); },
  // once per peds update: budget governor, where the camera is, and everyone's injuries running on (bleeding, pain fading)
  frame(dt, ear, peds) {
    enabled = setting();
    if (!enabled) for (const c of Reflex.live) c.demote();
    Reflex.ear = ear; Reflex.frame();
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
    shove(r, hit.point, hit.dir, J, zone || hit.zone);
  },
  // a hit that the body takes standing: no throw, just the momentum, then the muscles react
  calmHit(hit) { return { calm: true, zone: hit && hit.zone }; },
  // is there room for one more active body (near enough to be worth it)?
  can(pd, near = 70) {
    if (!setting() || !pd.B) return false;
    const e = Reflex.ear, g = pd.rag ? pd.rag.p[0] : pd.h.group.position;
    if (e && Math.hypot(g.x - e.x, g.z - e.z) > near) return false;
    return !!(pd.rag?.brain || pd.rag?.ctl?.on || Reflex.canClaim(g));
  },
  /* muscles on pd's ragdoll. o: { state, dying (secs), hard (impact speed), alive }. Returns the controller, or
     null when there's no slot (the ragdoll stays passive, as it always was) */
  drive(pd, o = {}) {
    const r = pd.rag; if (!r || !setting()) return null;
    r.brain?.detach();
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
  limp(pd) { pd.rag?.brain?.detach(); const c = this.ctl(pd); if (c) c.alive = false; },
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
    pd.blend = { S, t: 0, dur: standing ? 0.3 : 0.35 + low * 0.5 };
    r.brain?.detach();
    if (c) c.release();
    pd.downT = 0;
  },
  // after the clip posed the bones (pd.mixed): ease the handback in
  settle(pd, g, dt) {
    const b = pd.blend; if (!b) return;
    b.t += dt;
    if (pd.mixed !== false) { g.updateMatrixWorld(true); blendIn(b.S, b.t / b.dur); }
    if (b.t >= b.dur) pd.blend = null;
  },
  // walking hurt: how hard the limp is (0..1) on the injured side, from the injuries (null when unhurt)
  limpOf(pd) { return pd.inj ? pd.inj.limp() : null; },
  reset(pd) { pd.rag?.brain?.detach(); this.ctl(pd)?.release(); pd.inj = null; pd.blend = null; pd.downT = 0; },
  // the dying time for a wound in zone (secs): how long the body fights before it goes
  dyingSecs(zone) {
    return zone === "neck" ? 1.6 + R() * 1.6 : zone === "pelvis" ? 3 + R() * 3 : zone === "chest" ? 2 + R() * 2.5 : 1.2 + R() * 1.5;
  }
};

// Opt in with ?lgeStats in a development URL.
if (typeof location !== "undefined" && new URLSearchParams(location.search).has("lgeStats")) {
  debugOverlay(() => Pulse.stats());
}
