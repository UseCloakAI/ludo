import { setPanel } from "./carpanels.js?v=dev";
/* Picking things up off the street.
   Severed parts (gore.js pieces: heads, arms, legs): E picks the nearest one up in the right hand, hanging
   (a head by the hair); left click or E again winds back over the shoulder and throws it where you're
   looking. A thrown part that catches someone at speed staggers them (or puts them down).
   Bodies (any dead ragdoll): E hoists them into a fireman's carry over the right shoulder, legs in front,
   arms and head hanging down your back. You trudge (no sprint, no jump, no weapons). E again lowers them
   onto the ground in front of you; a body is only ever set down, never thrown.
   Chairs (this.chairs, put there by whoever builds one: homegarage.js): carrying a body (knocked out or dead) up to an
   empty one offers "Tie to chair"; they're sat in it, hands behind the back, and stay there (out cold, the clock on a
   knock-out stopped) until untied or you leave. The hook for what comes later: chair.who is the one tied, pd.bound
   the chair, and on("tie" / "untie", { pd, chair }). */
import * as THREE from "three";
import { ik, wpos, RAG } from "./rig.js?v=dev";

const REACH_PART = 1.7, REACH_BODY = 1.9, H = 1 / 90;
const _v = new THREE.Vector3(), _a = new THREE.Vector3(), _b = new THREE.Vector3(), _f = new THREE.Vector3(), _r = new THREE.Vector3(), _u = new THREE.Vector3(0, 1, 0);
const _c = new THREE.Vector3(), _p = new THREE.Vector3(), _t = new THREE.Vector3(), _d = new THREE.Vector3();

// the carried body, in the carrier's frame: [right, up, forward] from the feet
const SHOULDER = {
  hips: [0.13, 1.6, 0.02], spine: [0.11, 1.5, -0.16], chest: [0.09, 1.28, -0.26], neck: [0.08, 1.04, -0.3], top: [0.08, 0.86, -0.32],
  shR: [0.27, 1.22, -0.28], elR: [0.3, 0.98, -0.32], haR: [0.31, 0.74, -0.33],
  shL: [-0.1, 1.24, -0.27], elL: [-0.12, 1.0, -0.31], haL: [-0.13, 0.76, -0.32],
  thR: [0.23, 1.6, 0.06], knR: [0.24, 1.36, 0.34], anR: [0.25, 0.96, 0.4], toR: [0.25, 0.9, 0.52],
  thL: [0.03, 1.6, 0.06], knL: [0.04, 1.36, 0.36], anL: [0.05, 0.96, 0.42], toL: [0.05, 0.9, 0.54]
};
// tied in a chair, from the floor under the seat: [right, up, forward], forward being the way the chair faces.
// Hands behind the chair's back, ankles at its front legs, head dropped forward.
const SEAT = {
  hips: [0, 0.56, -0.08], spine: [0, 0.76, -0.12], chest: [0, 0.98, -0.12], neck: [0, 1.18, -0.05], top: [0, 1.29, 0.07],
  shR: [0.19, 1.1, -0.14], elR: [0.22, 0.86, -0.3], haR: [0.06, 0.66, -0.37],
  shL: [-0.19, 1.1, -0.14], elL: [-0.22, 0.86, -0.3], haL: [-0.06, 0.66, -0.37],
  thR: [0.1, 0.53, -0.05], knR: [0.13, 0.53, 0.38], anR: [0.15, 0.1, 0.36], toR: [0.15, 0.04, 0.49],
  thL: [-0.1, 0.53, -0.05], knL: [-0.13, 0.53, 0.38], anL: [-0.15, 0.1, 0.36], toL: [-0.15, 0.04, 0.49]
};
const RAG_E = Object.entries(RAG);
// laid on their back on the ground in front, head off to the right: [right, height above ground, forward]
const LAID = {
  hips: [0, 0.14, 0.95], spine: [0.22, 0.14, 0.95], chest: [0.44, 0.15, 0.95], neck: [0.64, 0.14, 0.95], top: [0.82, 0.13, 0.95],
  shR: [0.5, 0.12, 0.77], elR: [0.3, 0.1, 0.62], haR: [0.08, 0.09, 0.58],
  shL: [0.5, 0.12, 1.13], elL: [0.3, 0.1, 1.28], haL: [0.08, 0.09, 1.32],
  thR: [-0.03, 0.12, 0.85], knR: [-0.44, 0.1, 0.83], anR: [-0.86, 0.09, 0.82], toR: [-0.9, 0.2, 0.82],
  thL: [-0.03, 0.12, 1.05], knL: [-0.44, 0.1, 1.07], anL: [-0.86, 0.09, 1.08], toL: [-0.9, 0.2, 1.08]
};

export class Carry {
  constructor({ player, camera, gore, peds, world, root, sfx, arsenal }) {
    Object.assign(this, { player, camera, gore, peds, world, sfx: sfx || {}, arsenal });
    this.held = null;     // { kind: "part", P } | { kind: "body", pd, t, lower }
    this.throwT = 0;      // wind-up of a throw in progress
    this.flying = [];     // thrown parts still fast enough to hurt someone
    this.offer = null;
    this.chairs = [];     // { x, y (the floor), z, yaw (the way it faces), who, t }
    // our own E prompt (the cars have theirs)
    const src = root && root.querySelector(".prompt");
    if (src) { this.prompt = src.cloneNode(true); src.parentNode.appendChild(this.prompt); }
    this.label = document.createElement("span"); this.label.className = "carry-label";
    if (this.prompt) this.prompt.appendChild(this.label);
    // our arms go on after the weapons' (which do nothing while we hold something)
    const prev = player.afterPose;
    player.afterPose = (dt) => { if (prev) prev(dt); this.pose(dt); };
    this.on = null;
  }
  get holding() { return !!this.held; }
  get B() { return this.arsenal && this.arsenal.B; }

  // free: on foot and nothing else has the controls (not driving, talking, in a menu, down)
  update(dt, input, free, interiors) {
    this.offer = null;
    this.tickFlying(dt);
    this.syncStowed();
    this.tickBound(dt);
    const H0 = this.held;
    if (H0 && H0.kind === "body" && !((H0.pd.dead || H0.pd.ko || H0.pd.incap) && H0.pd.rag && H0.pd.h.group.visible)) this.release(true);
    if (H0 && H0.kind === "part" && !(this.gore.parts || []).includes(H0.P)) { this.held = null; this.player.burden = 0; }
    if (!free) { if (this.held) this.drop(); this.showPrompt(null); return false; }
    const h = this.held;
    if (h) {
      // animated stowing into a car trunk (body or severed part)
      if (h.stow) {
        this.showPrompt(null);
        const st = h.stow; st.t += dt;
        const tp = this.trunkPos(st.car);
        this.player.aimYaw = Math.atan2(tp.x - this.player.pos.x, tp.z - this.player.pos.z);
        input.keys.delete("Mouse0");
        if (st.t >= st.dur) this.finishStow();
        return true;
      }
      // face where you're throwing during the wind-up; otherwise walk where you like
      if (this.throwT > 0) { this.camera.getWorldDirection(_d); this.player.aimYaw = Math.atan2(_d.x, _d.z); } else this.player.aimYaw = null;
      // near a car trunk with space? offer [E] Stow in trunk
      const tr = this.nearTrunk(h.kind === "body" ? "body" : "part");
      if (h.kind === "part") {
        if (this.throwT > 0) { this.showPrompt(null); this.throwT += dt; if (this.throwT >= 0.2) this.throwPart(); return true; }
        if (tr) {
          this.showPrompt({ kind: "stow", at: tr.at, label: "Stow in trunk" });
          if (input.hit("KeyE")) { setPanel(tr.car,"trunk",true).hold=1.25; h.stow = { car: tr.car, t: 0, dur: 1.1 }; return true; }
          if (input.hit("Mouse0")) { this.throwT = 1e-4; if (this.sfx.swing) this.sfx.swing("bat", 0); return true; }
          return true;
        }
        this.showPrompt(null);
        if (input.hit("Mouse0") || input.hit("KeyE")) { this.throwT = 1e-4; if (this.sfx.swing) this.sfx.swing("bat", 0); }
        return true;
      }
      // a body: E ties them into a chair, or stows in a trunk if near one, else sets them down slowly
      if (h.lower) { this.showPrompt(null); h.lower += dt; if (h.lower >= 0.55) this.release(false); return true; }
      const ch = this.nearChair(false);
      if (ch) {
        this.showPrompt({ kind: "tie", at: new THREE.Vector3(ch.x, ch.y + 1.05, ch.z), label: "Tie to chair" });
        if (input.hit("KeyE")) this.tie(h.pd, ch);
        input.keys.delete("Mouse0");
        return true;
      }
      if (tr) {
        this.showPrompt({ kind: "stow", at: tr.at, label: "Stow in trunk" });
        if (input.hit("KeyE")) { setPanel(tr.car,"trunk",true).hold=1.45; h.stow = { car: tr.car, t: 0, dur: 1.3 }; return true; }
      } else {
        this.showPrompt(null);
        if (input.hit("KeyE")) h.lower = 1e-4;
      }
      input.keys.delete("Mouse0");
      return true;
    }
    // what's in reach (parts, dead/KO/incap bodies, or a car trunk with stowed contents)
    // Don't advertise or consume a pickup when the doorway owns E.
    const t = interiors?.exitNear() ? null : this.find();
    if (t && interiors?.preferInteraction(t.at)) {
      this.offer = null; this.showPrompt(null); return false;
    }
    this.offer = t; this.showPrompt(t);
    if (t && input.hit("KeyE")) { this.pick(t); return true; }
    return false;
  }

  // world position of a car's rear trunk lip
  trunkPos(c) {
    const hl = (c.S ? c.S.hl : (c.m ? c.m.L / 2 : 2.15)) + 0.12;
    const belt = c.m && c.m.cab ? c.m.cab.belt : 0.85;
    const sn = Math.sin(c.a), cs = Math.cos(c.a);
    return new THREE.Vector3(c.x - sn * hl, (c.y || 0) + belt - 0.08, c.z - cs * hl);
  }
  nearTrunk(mode) {
    if (!this.vehicles) return null;
    const P = this.player.pos; let best = null, bd = 2.45;
    for (const c of this.vehicles.all()) {
      if (c.wreck || c.hidden || !c.m || Math.abs(c.speed || 0) > 2.5 || c.ai) continue;   // not a car traffic will drive off and recycle
      if (Math.abs(c.x - P.x) > 6 || Math.abs(c.z - P.z) > 6) continue;
      const tr = c.trunk;
      if (mode === "body" && tr && tr.bodies.length >= 2) continue;
      if (mode === "part" && tr && tr.parts.length >= 6) continue;
      if (mode === "unload" && !(tr && (tr.bodies.length > 0 || tr.parts.length > 0))) continue;
      const at = this.trunkPos(c), d = Math.hypot(at.x - P.x, at.z - P.z);
      if (d < bd) { bd = d; best = { car: c, at, d }; }
    }
    return best;
  }
  finishStow() {
    const h = this.held; if (!h || !h.stow) return;
    const car = h.stow.car;
    car.trunk = car.trunk || { bodies: [], parts: [] };
    this.held = null; this.player.burden = 0; this.player.aimYaw = null;
    if (h.kind === "body") {
      const pd = h.pd;
      pd.carried = false; pd.stowedIn = car; pd.h.group.visible = false;
      if (pd.rag) pd.rag.sleep = 10;
      car.trunk.bodies.push(pd);
      if (this.sfx.trunk) this.sfx.trunk(); else if (this.sfx.door) this.sfx.door();
      if (this.on) this.on("stow:body", { pd, car });
    } else if (h.kind === "part") {
      const P = h.P;
      this.gore.stowPiece(P, car);
      car.trunk.parts.push(P);
      if (this.sfx.trunk) this.sfx.trunk(); else if (this.sfx.door) this.sfx.door();
      if (this.on) this.on("stow:part", { P, car });
    }
  }
  // keep stowed bodies synced with their car's location so they never drift or get culled
  syncStowed() {
    if (!this.vehicles) return;
    for (const c of this.vehicles.all()) {
      const tr = c.trunk; if (!tr) continue;
      if (c.wreck) { this.ejectTrunk(c); continue; }
      for (const pd of tr.bodies) {
        pd.h.group.position.set(c.x, c.y || 0, c.z);
        if (pd.rag) {   // move the whole body with the car, not just its hips (or it tears apart when the trunk is thrown open)
          const R = pd.rag, dx = c.x - R.p[0].x, dy = (c.y || 0) + 0.5 - R.p[0].y, dz = c.z - R.p[0].z;
          for (let i = 0; i < R.p.length; i++) { R.p[i].x += dx; R.p[i].y += dy; R.p[i].z += dz; if (R.o && R.o[i]) { R.o[i].x += dx; R.o[i].y += dy; R.o[i].z += dz; } if (R.good && R.good[i]) { R.good[i].x += dx; R.good[i].y += dy; R.good[i].z += dz; } }
        }
      }
    }
  }
  // if a car with stowed bodies/parts explodes, eject them cleanly
  ejectTrunk(c) {
    const tr = c.trunk; if (!tr) return;
    c.trunk = null;
    const tp = this.trunkPos(c);
    for (const pd of tr.bodies) {
      pd.stowedIn = null; pd.h.group.visible = true;
      const out = new THREE.Vector3(Math.random() - 0.5, 0.9, Math.random() - 0.5).normalize();
      if (pd.rag) {
        const off = tp.clone().sub(pd.rag.p[0]);
        for (let i = 0; i < pd.rag.p.length; i++) { pd.rag.p[i].add(off); pd.rag.o[i].copy(pd.rag.p[i]); }
        pd.rag.sleep = 0;
      }
      if (this.peds) this.peds.damage(pd, { point: tp.clone(), dir: out, damage: 9999, from: { x: c.x, z: c.z }, force: 10, blast: true, blastDist: 1.5 });
    }
    for (const P of tr.parts) {
      this.gore.unstowPiece(P, tp.clone().add(new THREE.Vector3((Math.random() - 0.5) * 0.4, 0.3, (Math.random() - 0.5) * 0.4)));
      this.gore.throwPiece(P, new THREE.Vector3((Math.random() - 0.5) * 6, 4 + Math.random() * 3, (Math.random() - 0.5) * 6), 6);
    }
  }

  find() {
    const P = this.player.pos; let best = null, bd = Infinity;
    if (this.gore.parts) for (const q of this.gore.parts) {
      if (q.held || q.stowedIn) continue;
      const mx = (q.a.x + q.b.x) / 2, mz = (q.a.z + q.b.z) / 2, d = Math.hypot(mx - P.x, mz - P.z);
      if (d < REACH_PART && Math.abs(q.a.y - P.y) < 1.6 && d < bd) { bd = d; best = { kind: "part", P: q, at: _v.set(mx, (q.a.y + q.b.y) / 2, mz).clone() }; }
    }
    if (this.peds) for (const pd of this.peds.peds) {
      if (!(pd.dead || pd.ko || pd.incap) || !pd.rag || pd.inCar || pd.carried || pd.stowedIn || !pd.h.group.visible) continue;
      // the closest point of the body: hips, chest or knees
      let d = Infinity, at = null;
      for (const i of [RAG.hips, RAG.chest, RAG.knL, RAG.knR]) { const p = pd.rag.p[i], k = Math.hypot(p.x - P.x, p.z - P.z); if (k < d) { d = k; at = p; } }
      if (d < REACH_BODY && Math.abs(pd.rag.p[0].y - P.y) < 1.4 && d + 0.25 < bd) { bd = d + 0.25; best = { kind: "body", pd, at: at.clone() }; }
    }
    if (!best) { const ch = this.nearChair(true); if (ch) best = { kind: "untie", chair: ch, at: new THREE.Vector3(ch.x, ch.y + 1.05, ch.z), label: "Untie" }; }
    if (!best) {
      const tr = this.nearTrunk("unload");
      if (tr) {
        const nB = tr.car.trunk.bodies.length, nP = tr.car.trunk.parts.length;
        best = { kind: "unload", car: tr.car, at: tr.at, label: nB > 0 ? "Unload body" : nP > 1 ? "Unload part (" + nP + ")" : "Unload part" };
      }
    }
    return best;
  }

  pick(t) {
    if (t.kind === "untie") { this.untie(t.chair); return; }
    if (t.kind === "unload") {
      const tr = t.car.trunk; if (!tr) return;
      setPanel(t.car,"trunk",true).hold=1.12;
      if (tr.bodies.length > 0) {
        const pd = tr.bodies.pop();
        pd.stowedIn = null; pd.carried = true; pd.h.group.visible = true;
        if (pd.rag) { pd.rag.beh = null; pd.rag.sleep = 0; }
        this.held = { kind: "body", pd, t: 0, lower: 0 }; this.player.burden = 1;
        if (this.sfx.trunk) this.sfx.trunk();
      } else if (tr.parts.length > 0) {
        const P = tr.parts.pop();
        this.gore.unstowPiece(P, this.trunkPos(t.car));
        P.held = true; this.held = { kind: "part", P }; this.throwT = 0;
        if (this.sfx.trunk) this.sfx.trunk();
      }
      return;
    }
    if (t.kind === "part") {
      t.P.held = true; this.held = { kind: "part", P: t.P }; this.throwT = 0;
      this.flying = this.flying.filter((f) => f.P !== t.P);
      if (this.on) this.on("carry:part");
    } else {
      const pd = t.pd; pd.carried = true; pd.rag.beh = null; pd.rag.sleep = 0;
      this.held = { kind: "body", pd, t: 0, lower: 0 }; this.player.burden = 1;
      if (this.on) this.on("carry:body");
    }
    if (this.sfx.punch) this.sfx.punch("fist", 0);
  }

  /* ---- chairs ---- */
  // the nearest chair in reach: an empty one (to tie someone in), or one with someone in it (to untie)
  nearChair(taken) {
    const P = this.player.pos; let best = null, bd = 1.6;
    for (const ch of this.chairs) {
      if (!!ch.who !== taken || Math.abs(ch.y - P.y) > 1.2) continue;
      const d = Math.hypot(ch.x - P.x, ch.z - P.z); if (d < bd) { bd = d; best = ch; }
    }
    return best;
  }
  tie(pd, ch) {
    this.held = null; this.player.burden = 0; this.player.aimYaw = null; this.showPrompt(null);
    pd.carried = true; pd.bound = ch; ch.who = pd; ch.t = 0;   // still "carried": peds.js leaves them be (and a knock-out's clock stops)
    if (pd.rag) pd.rag.beh = null;
    if (this.sfx.punch) this.sfx.punch("fist", 0);
    if (this.on) this.on("tie", { pd, chair: ch });
  }
  untie(ch) {
    const pd = ch.who; if (!pd) return;
    ch.who = null; pd.bound = null;
    this.held = { kind: "body", pd, t: 0, lower: 0 }; this.player.burden = 1;
    if (this.on) this.on("untie", { pd, chair: ch });
  }
  // the ones tied in chairs: sat there, a slow breath if they're alive; let go if they come round some other way or are cleared
  tickBound(dt) {
    for (const ch of this.chairs) {
      const pd = ch.who; if (!pd) continue;
      if (!((pd.dead || pd.ko || pd.incap) && pd.rag && pd.carried && !pd.stowedIn && pd.h.group.visible) || this.held && this.held.pd === pd) { ch.who = null; if (pd.bound === ch) pd.bound = null; continue; }
      ch.t += dt;
      const R = pd.rag, f = _f.set(Math.sin(ch.yaw), 0, Math.cos(ch.yaw)), r = _r.set(-f.z, 0, f.x), br = pd.dead ? 0 : Math.sin(ch.t * 1.6) * 0.012;
      for (const [name, i] of RAG_E) {
        const s = SEAT[name]; if (!s || R.gone[i]) continue;
        const up = name === "chest" || name === "neck" || name === "top" || name[0] === "s" && name[1] === "h" ? br : 0;
        R.p[i].set(ch.x + r.x * s[0] + f.x * s[2], ch.y + s[1] + up, ch.z + r.z * s[0] + f.z * s[2]); R.o[i].copy(R.p[i]);
      }
      for (const [g, pv] of R.pin) { R.p[g].copy(R.p[pv]); R.o[g].copy(R.o[pv]); }
      R.pose(!!pd.headless);
    }
  }

  // let go (a part just drops; a body slumps off)
  drop() {
    const h = this.held; if (!h) return;
    if (h.stow) { h.stow = null; this.player.aimYaw = null; }
    if (h.kind === "part") { this.gore.throwPiece(h.P, _v.copy(this.player.vel).multiplyScalar(0.5), 1); this.held = null; this.throwT = 0; }
    else this.release(true);
  }
  release(slump) {
    const h = this.held; this.held = null; this.player.burden = 0; if (!h || h.kind !== "body") return;
    const pd = h.pd; pd.carried = false;
    if (pd.rag) { pd.rag.sleep = 0; if (slump) for (let i = 0; i < pd.rag.o.length; i++) pd.rag.o[i].copy(pd.rag.p[i]).addScaledVector(this.player.vel, -H); }
  }

  throwPart() {
    const h = this.held; this.held = null; this.throwT = 0; this.player.aimYaw = null; if (!h) return;
    this.camera.getWorldDirection(_d);
    const head = h.P.head, sp = head ? 13 : 12;
    const v = _d.clone().multiplyScalar(sp).add(new THREE.Vector3(0, 2.6, 0)).addScaledVector(this.player.vel, 0.6);
    this.gore.throwPiece(h.P, v, head ? 2 : 5);
    this.flying.push({ P: h.P, t: 0, hit: new Set() });
    if (this.sfx.swing) this.sfx.swing("fist", 0);
    if (this.on) this.on("throw");
  }

  // a thrown part that's still moving fast: anyone it passes through takes the hit
  tickFlying(dt) {
    for (let i = this.flying.length - 1; i >= 0; i--) {
      const f = this.flying[i], P = f.P; f.t += dt;
      if (f.t > 2.5 || P.held || P.stowedIn || !(this.gore.parts || []).includes(P)) { this.flying.splice(i, 1); continue; }
      const vx = (P.a.x - P.oa.x) * 60, vy = (P.a.y - P.oa.y) * 60, vz = (P.a.z - P.oa.z) * 60, sp = Math.hypot(vx, vy, vz);
      if (sp < 4.5 || !this.peds) continue;
      for (const pd of this.peds.peds) {
        if (pd.dead || pd.inCar || pd.carried || pd.stowedIn || f.hit.has(pd) || !pd.h.group.visible) continue;
        const g = pd.rag ? pd.rag.p[0] : pd.h.group.position;
        let near = false;
        for (const q of [P.a, P.b]) if (Math.hypot(q.x - g.x, q.z - g.z) < 0.5 && q.y > g.y - 0.1 && q.y < g.y + 1.9) near = true;
        if (!near) continue;
        f.hit.add(pd);
        const dir = new THREE.Vector3(vx, 0, vz).normalize();
        const r = this.peds.damage(pd, { point: P.a.clone(), dir, damage: 6, from: this.player.pos.clone(), byPlayer: true, melee: true, blunt: 0.5, knock: sp > 9, force: Math.min(6, sp * 0.4) });
        if (this.sfx.punch) this.sfx.punch("fist", 0);
        if (this.peds.alarm) this.peds.alarm(g.x, g.z, 18, true, "fight");
        if (this.arsenal && this.arsenal.hud && this.arsenal.hud.hitmark && r !== "body") this.arsenal.hud.hitmark(r === "dead", false, r === "incap");
        // it bounces off them
        P.oa.lerp(P.a, 0.75); P.ob.lerp(P.b, 0.75);
      }
    }
  }

  // after the clips: arms, and the thing being held
  pose(dt) {
    const h = this.held, B = this.B; if (!h || !B) return;
    const pl = this.player, yaw = pl.yaw, f = _f.set(Math.sin(yaw), 0, Math.cos(yaw)), r = _r.set(-f.z, 0, f.x), up = _u;
    const chest = wpos(B.chest, _c);
    if (h.kind === "part") {
      if (h.stow) {
        const k = Math.min(1, h.stow.t / h.stow.dur), e = k * k * (3 - 2 * k);
        const tp = this.trunkPos(h.stow.car);
        const hand = _t.copy(chest).addScaledVector(r, 0.24 * (1 - e)).addScaledVector(f, 0.18 + 0.35 * e).addScaledVector(up, -0.32).lerp(tp, e * 0.85);
        ik(B.armR, hand, _p.set(0, -1, 0).addScaledVector(r, 0.8).addScaledVector(f, -0.3));
        const grip = wpos(B.armR[2], _a), P = h.P, L = P.L;
        this.gore.placePiece(P, grip, _b.copy(grip).addScaledVector(f, L * 0.7).addScaledVector(up, -L * 0.5));
        return;
      }
      // right hand: out to the side and a little forward, or cocked back over the shoulder for a throw
      const k = this.throwT > 0 ? Math.min(1, this.throwT / 0.2) : 0;
      const hand = _t.copy(chest).addScaledVector(r, 0.24 - 0.05 * k).addScaledVector(f, 0.18 - 0.55 * k).addScaledVector(up, -0.32 + 0.72 * k);
      ik(B.armR, hand, _p.set(0, -1, 0).addScaledVector(r, 0.8).addScaledVector(f, -0.3));
      const grip = wpos(B.armR[2], _a);
      const P = h.P, L = P.L;
      // a head hangs by the hair; a limb from the hand, the cut end down
      if (P.head) this.gore.placePiece(P, _b.copy(grip).addScaledVector(up, -L * 0.9).addScaledVector(f, 0.03), grip.addScaledVector(up, 0.02));
      else { const dn = _d.copy(up).multiplyScalar(-0.92).addScaledVector(f, 0.3 + k * -0.8).addScaledVector(up, k * 1.6).normalize(); this.gore.placePiece(P, grip, _b.copy(grip).addScaledVector(dn, L)); }
      return;
    }
    // a body over the shoulder (lowering to ground or stowing into a trunk)
    const pd = h.pd, R = pd.rag; if (!R) return;
    h.t += dt;
    const base = pl.pos;
    const sway = Math.sin(h.t * 5.5) * Math.min(1, pl.speed / 2) * 0.04, bob = Math.abs(Math.sin(h.t * 5.5)) * Math.min(1, pl.speed / 2) * 0.03;
    const stowK = h.stow ? Math.min(1, h.stow.t / h.stow.dur) : 0;
    const stowE = stowK * stowK * (3 - 2 * stowK);
    const tp = h.stow ? this.trunkPos(h.stow.car) : null;
    const k = h.lower ? Math.min(1, h.lower / 0.55) : 0, e = k * k * (3 - 2 * k);
    for (const [name, i] of Object.entries(RAG)) {
      if (R.gone[i]) continue;
      const s = SHOULDER[name], l = LAID[name];
      const ax = base.x + r.x * s[0] + f.x * s[2] + r.x * sway, ay = base.y + s[1] - bob, az = base.z + r.z * s[0] + f.z * s[2] + r.z * sway;
      if (tp) {
        // slide body smoothly from shoulder into trunk bay
        const tx = tp.x + r.x * (l[0] * 0.45), ty = tp.y - 0.12, tz = tp.z + r.z * (l[0] * 0.45);
        R.p[i].set(ax + (tx - ax) * stowE, ay + (ty - ay) * stowE, az + (tz - az) * stowE);
        R.o[i].copy(R.p[i]);
      } else {
        const lx = base.x + r.x * l[0] + f.x * l[2], lz = base.z + r.z * l[0] + f.z * l[2], ly = this.world.heightAt(lx, lz) + l[1];
        const p = R.p[i];
        p.set(ax + (lx - ax) * e, ay + (ly - ay) * e, az + (lz - az) * e);
        R.o[i].copy(p).addScaledVector(pl.vel, -H * (1 - k));
      }
    }
    for (const [g, pv] of R.pin) { R.p[g].copy(R.p[pv]); R.o[g].copy(R.o[pv]); }
    R.pose(!!pd.headless);
    // arms: wrapped over legs, lowering to ground, or pushing into trunk
    const kn = tp
      ? _t.copy(base).addScaledVector(r, 0.17).addScaledVector(f, 0.2 + 0.45 * stowE).setY(base.y + 1.38 - 0.48 * stowE)
      : _t.copy(base).addScaledVector(r, 0.17).addScaledVector(f, 0.2).setY(base.y + 1.38 - 1.0 * e);
    ik(B.armR, kn, _p.set(0, -1, 0).addScaledVector(r, 0.9));
    const th = tp
      ? _a.copy(base).addScaledVector(r, -0.08 * stowE).addScaledVector(f, 0.24 + 0.42 * stowE).setY(base.y + 1.2 - 0.38 * stowE)
      : _a.copy(base).addScaledVector(r, 0.02).addScaledVector(f, 0.24).setY(base.y + 1.2 - 0.9 * e);
    ik(B.armL, th, _p.set(0, -1, 0).addScaledVector(r, -0.9));
  }

  showPrompt(t) {
    const el = this.prompt; if (!el) return;
    if (!t) { if (this.pOn) { el.classList.remove("on"); this.pOn = false; } return; }
    _p.set(t.at.x, t.at.y + 0.45, t.at.z).project(this.camera);
    if (_p.z > 1) { el.classList.remove("on"); this.pOn = false; return; }
    el.style.transform = `translate(${((_p.x + 1) / 2 * innerWidth).toFixed(0)}px, ${((1 - _p.y) / 2 * innerHeight).toFixed(0)}px)`;
    const txt = t.label ? t.label : t.kind === "body" ? (t.pd && t.pd.ko ? "Pick up knocked out" : "Pick up") : t.P.head ? "Pick up head" : "Pick up";
    if (this.label.textContent !== txt) this.label.textContent = txt;
    if (!this.pOn) { el.classList.add("on"); this.pOn = true; if (this.on && (t.kind === "body" || t.kind === "part")) this.on("near-" + t.kind); }
  }
}
