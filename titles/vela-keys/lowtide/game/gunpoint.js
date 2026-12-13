/* Holding someone at gunpoint, when they don't just put their hands up. peds.js decides who reacts how (unaware
   from behind, ducking and running when they catch you, hands up head-on) and, now and then, sends a bold one
   for the gun: grab(pd). From there it's here:
   - the struggle: their hands on the gun, a ring round the attack button on screen. Each press pushes it your
     way (they push back, harder the tougher they are). Fill it and you tear it free; they shove off and run.
     Stop pressing for 1.5 s and they win it:
   - most of the time they throw it away (it lands a few metres off; walk over it to take it back) and run;
   - now and then they keep it, turn it on you and fire, aiming for the chest or the head (not every round
     lands), until it's empty, they're hit, or you're too far off; then they drop it and run.
   Cheap: nothing runs per frame unless a struggle, a gun in someone's hand or a gun on the ground exists. */
import * as THREE from "three";
import { findBones, ik, wpos } from "./rig.js?v=dev";
import { pistolModel, shotgunModel } from "./weapons.js?v=dev";

const R = Math.random, pick = (L) => L[(R() * L.length) | 0];
const GRAB = ["{Give me that!|Give me that!}", "Let go! Let go!", "{Gimme the fucking gun!|Give me the gun!}", "Not today!", "Drop it!", "Get off me!"];
const LOST = ["Okay! Okay! It's yours!", "{Fuck! Fuck!|No! No!}", "Alright, alright!", "Don't- don't shoot!"];
const THROW = ["Go get it!", "{Fuck you!|Screw you!}", "Not so tough now!", "Run! Run!"];
const TAKEN = ["Who's got the gun now?!", "{Back the fuck up!|Back up!}", "How do you like it?!", "Stay back! I'll shoot!", "Don't move!"];
const DROP = ["{Shit-|Oh God-}", "I- I can't-", "Oh God, oh God..."];
const IDLE_LOSE = 1.5;   // seconds without a press and they've got it

let styled = false;
function style() {
  if (styled) return; styled = true;
  const st = document.createElement("style");
  st.textContent =
    ".lt-qte{position:absolute;left:50%;top:58%;transform:translate(-50%,-50%) scale(.6);opacity:0;transition:opacity .15s,transform .2s cubic-bezier(.2,1.6,.4,1);pointer-events:none;z-index:30;width:116px;height:116px}" +
    ".lt-qte.on{opacity:1;transform:translate(-50%,-50%) scale(1)}" +
    ".lt-qte svg{position:absolute;inset:0;width:100%;height:100%;transform:rotate(-90deg)}" +
    ".lt-qte .bg{fill:rgba(7,9,12,.62);stroke:rgba(247,242,234,.22);stroke-width:7}" +
    ".lt-qte .fill{fill:none;stroke:#f7f2ea;stroke-width:7;stroke-linecap:round;transition:stroke-dashoffset .08s linear,stroke .2s}" +
    ".lt-qte.warn .fill{stroke:#ff5a4a}" +
    ".lt-qte .key{position:absolute;inset:0;display:flex;align-items:center;justify-content:center;font:800 15px/1 Chivo,Arial,sans-serif;color:#f7f2ea}" +
    ".lt-qte .key kbd{font-size:15px}" +
    ".lt-qte.hit .key{animation:ltqte .12s ease-out}" +
    "@keyframes ltqte{0%{transform:scale(1.22)}100%{transform:scale(1)}}" +
    ".lt-qte .lbl{position:absolute;top:100%;left:50%;transform:translateX(-50%);margin-top:8px;white-space:nowrap;font:700 12px/1 Chivo,Arial,sans-serif;letter-spacing:.12em;color:rgba(247,242,234,.8);text-transform:uppercase}";
  document.head.appendChild(st);
}

export class Holdup {
  constructor({ scene, world, player, peds, arsenal, hud, root, sfx, fx, life, rig, say, voice }) {
    Object.assign(this, { scene, world, player, peds, arsenal, hud, root, sfx: sfx || {}, fx, life, rig, say });
    this.s = null;          // the struggle
    this.shooters = [];     // people holding your gun
    this.ground = [];       // guns on the ground: { m, id, x, y, z, vy, t }
    this.cool = 0;          // nobody else tries for a while after one did
    this.el = null;
  }
  get busy() { return !!this.s; }
  // peds.js: may this one go for the gun now?
  canGrab() { const w = this.arsenal.weapon; return !this.s && this.cool <= 0 && !!(w && !w.melee) && !this.player.swim; }
  grab(pd) {
    if (!this.canGrab()) return false;
    const w = this.arsenal.weapon;
    this.s = { pd, gp: null, w, fill: 0.32, idle: 0, t: 0, push: 0.16 + (pd.brave ?? 0.5) * 0.22, hitT: 0 };
    pd.gp = this.s.gp = { mode: "grab", pose: (p, g, B, dt) => this.poseGrab(p, g, B, dt) };
    pd.hands = 0; pd.fear = null; pd.cower = 0; pd.pause = Math.max(pd.pause || 0, 0.2);
    this.cool = 40 + R() * 40;
    this.line(pick(GRAB), pd);
    if (this.sfx.punch) this.sfx.punch("fist", 0);
    if (this.rig) this.rig.shake = Math.max(this.rig.shake || 0, 0.35);
    this.show(true);
    return true;
  }
  line(t, pd) { if (this.say) this.say(t, pd); }

  /* ---- the ring ---- */
  show(on) {
    if (!this.el && on) {
      style();
      const el = this.el = document.createElement("div"); el.className = "lt-qte";
      el.innerHTML = '<svg viewBox="0 0 116 116"><circle class="bg" cx="58" cy="58" r="50"/><circle class="fill" cx="58" cy="58" r="50" stroke-dasharray="314.16" stroke-dashoffset="314.16"/></svg>' +
        '<div class="key"><kbd>Click</kbd></div><div class="lbl">Fight for it</div>';
      (this.root || document.body).appendChild(el);
      this.ring = el.querySelector(".fill");
    }
    if (this.el) this.el.classList.toggle("on", !!on);
  }
  ringTo(k, warn) {
    if (!this.ring) return;
    const off = (314.16 * (1 - Math.max(0, Math.min(1, k)))).toFixed(1);
    if (off !== this._off) { this._off = off; this.ring.setAttribute("stroke-dashoffset", off); }
    if (warn !== this._warn) { this._warn = warn; this.el.classList.toggle("warn", warn); }
  }

  update(dt, input) {
    if (this.cool > 0) this.cool -= dt;
    const s = this.s;
    if (s) {
      const pd = s.pd;
      s.t += dt; s.idle += dt;
      if (pd.gp !== s.gp || pd.dead || pd.incap || pd.ko || pd.down > 0 || this.player.swim) { this.end(null); }
      else {
        const press = input.hit("Mouse0") || input.hit("KeyE");
        if (press) {
          s.fill += 0.075 + R() * 0.04; s.idle = 0; s.hitT = 0.12;
          if (this.el) { this.el.classList.remove("hit"); void this.el.offsetWidth; this.el.classList.add("hit"); }
          if (this.rig) this.rig.shake = Math.max(this.rig.shake || 0, 0.12);
          if (R() < 0.25 && this.sfx.punch) this.sfx.punch("fist", 1.5);
        }
        s.fill -= s.push * dt * (0.8 + 0.4 * Math.sin(s.t * 5.3));   // they shove back, in surges
        s.fill = Math.max(0, s.fill);
        this.ringTo(s.fill, s.idle > IDLE_LOSE * 0.55);
        if (s.fill >= 1) this.end("won");
        else if (s.idle >= IDLE_LOSE || s.t > 9) this.end(R() < 0.28 ? "taken" : "thrown");
      }
    }
    if (this.shooters.length) this.updateShooters(dt);
    if (this.ground.length) this.updateGround(dt);
  }
  end(how) {
    const s = this.s; if (!s) return;
    this.s = null; this.show(false);
    const pd = s.pd, P = this.player.pos, g = pd.h.group.position;
    if (!how) { if (pd.gp === s.gp) pd.gp = null; return; }
    const away = new THREE.Vector3(g.x - P.x, 0, g.z - P.z); if (away.lengthSq() < 1e-4) away.set(0, 0, 1); away.normalize();
    if (how === "won") {
      // torn free: they stumble back and bolt
      pd.gp = { mode: "fled" }; pd.stagger = 0.35; pd.fear = { x: P.x, z: P.z, t: 14 }; pd.cower = 0;
      if (this.sfx.punch) this.sfx.punch("fist", 0);
      if (this.rig) this.rig.shake = Math.max(this.rig.shake || 0, 0.4);
      this.line(pick(LOST), pd);
      return;
    }
    // they've got it: out of your hands either way
    const id = s.w.id, lost = this.arsenal.lose ? this.arsenal.lose(id) : null;
    if (!lost) { pd.gp = { mode: "fled" }; pd.fear = { x: P.x, z: P.z, t: 14 }; return; }
    if (how === "thrown") {
      // flung off to one side; they run the other way
      const side = new THREE.Vector3(-away.z, 0, away.x).multiplyScalar(R() < 0.5 ? 1 : -1);
      const dir = side.multiplyScalar(0.8).addScaledVector(away, -0.15 + R() * 0.6).normalize();
      this.drop(id, g.x, g.y + 1.3, g.z, dir.x * (5.5 + R() * 3), 3.2 + R() * 1.5, dir.z * (5.5 + R() * 3));
      pd.gp = { mode: "fled" }; pd.fear = { x: P.x, z: P.z, t: 16 }; pd.pause = 0.25;
      this.line(pick(THROW), pd);
      if (this.hud.tip) this.hud.tip("They threw your " + lost.name + ". Walk over it to pick it back up.", 3500);
      return;
    }
    // taken: they step back with it and open up on you
    const m = id === "shotgun" ? shotgunModel() : pistolModel(); m.visible = false; this.scene.add(m);
    pd.gp = { mode: "shooter", id, m, shots: (id === "shotgun" ? 2 : 3) + ((R() * 4) | 0), next: 0.55 + R() * 0.4, t: 0, aim: 0,
      pose: (p, g2, B, dt) => this.poseAim(p, g2, B, dt) };
    pd.pause = Math.max(pd.pause || 0, 0.5); pd.hands = 0;
    this.shooters.push({ pd, gp: pd.gp });
    this.line(pick(TAKEN), pd);
  }

  /* ---- someone with your gun ---- */
  updateShooters(dt) {
    const P = this.player.pos;
    for (let i = this.shooters.length - 1; i >= 0; i--) {
      const e = this.shooters[i], pd = e.pd, gp = e.gp;
      const g = pd.h.group.position, d = Math.hypot(P.x - g.x, P.z - g.z);
      const gone = pd.gp !== gp || pd.dead || pd.incap || pd.ko || pd.down > 0 || !pd.h.group.visible;
      if (gone || gp.shots <= 0 || d > 32 || this.life && this.life.down) { this.release(pd, gp, gone); this.shooters.splice(i, 1); continue; }
      pd.pause = Math.max(pd.pause || 0, 0.15);
      gp.t += dt; gp.aim = Math.min(1, gp.aim + dt * 4);
      if ((gp.next -= dt) <= 0 && gp.aim > 0.8) { this.fire(pd, d); gp.shots--; gp.next = (gp.id === "shotgun" ? 0.95 : 0.45) + R() * 0.5; }
    }
  }
  fire(pd, d) {
    const gp = pd.gp, P = this.player.pos, sg = gp.id === "shotgun";
    const m = gp.muzzle || pd.h.group.position.clone().setY(pd.h.group.position.y + 1.4);
    if (sg ? this.sfx.boom : this.sfx.shot) (sg ? this.sfx.boom : this.sfx.shot)(d, 0);
    const dir = new THREE.Vector3(P.x - m.x, 0, P.z - m.z).normalize();
    if (this.fx) { this.fx.puff(m, new THREE.Vector3(0, 0.3, 0), 0.25, 0.6, 0xb8b2a8, 0.3); this.fx.sparks(m, 3, dir, 2, 0xffd080, 0.08); }
    if (this.rig) this.rig.shake = Math.max(this.rig.shake || 0, d < 6 ? 0.35 : 0.15);
    // they mean it: chest, sometimes the head. Shaking, untrained: not every round lands, and less the further and faster you are
    const head = R() < 0.32, moving = (this.player.speed || 0) > 3;
    const odds = (sg ? (d < 12 ? 0.8 - d * 0.04 : 0.12) : 0.62 * Math.max(0.15, 1 - d / 26)) * (moving ? 0.55 : 1) * (head ? 0.6 : 1);
    if (R() < odds && this.life) {
      const dmg = (sg ? 30 + 30 * Math.max(0, 1 - d / 12) : 24 + R() * 10) * (head ? 2.2 : 1);
      this.life.damage(dmg, { point: new THREE.Vector3(P.x, P.y + (head ? 1.62 : 1.25), P.z), dir, force: sg ? 5 : 2, cause: "bullet", zone: head ? "head" : "chest" });
    } else if (this.fx) {
      const q = new THREE.Vector3(P.x + (R() - 0.5) * 2.5, 0, P.z + (R() - 0.5) * 2.5); q.y = this.world.heightAt(q.x, q.z);
      this.fx.puff(q, new THREE.Vector3(0, 0.6, 0), 0.25, 0.6, 0x9a948a, 0.5); this.fx.sparks(q, 4, new THREE.Vector3(0, 1, 0), 2, 0xffb050, 0.15);
      if (this.sfx.impact) this.sfx.impact("hard", 2 + R() * 3, 0);
    }
  }
  // out of rounds, hit, or you're gone: the gun hits the ground where they are
  release(pd, gp, gone) {
    const g = pd.h.group.position;
    if (gp.m) { this.scene.remove(gp.m); gp.m = null; }
    this.drop(gp.id, g.x, g.y + (gone ? 0.5 : 1.1), g.z, (R() - 0.5) * 2, 1.5, (R() - 0.5) * 2);
    if (!gone) { pd.gp = { mode: "fled" }; pd.fear = { x: this.player.pos.x, z: this.player.pos.z, t: 16 }; this.line(pick(DROP), pd); }
    else if (pd.gp === gp) pd.gp = null;
  }

  /* ---- a gun on the ground: walk over it to take it back ---- */
  drop(id, x, y, z, vx, vy, vz) {
    const m = id === "shotgun" ? shotgunModel() : pistolModel(); m.visible = true; m.scale.setScalar(1.15); this.scene.add(m);
    m.position.set(x, y, z); m.rotation.set(0, R() * Math.PI * 2, Math.PI / 2);
    this.ground.push({ m, id, vx, vy, vz, spin: (R() - 0.5) * 14, rest: false, t: 0 });
  }
  updateGround(dt) {
    const P = this.player.pos;
    for (let i = this.ground.length - 1; i >= 0; i--) {
      const q = this.ground[i], m = q.m; q.t += dt;
      if (!q.rest) {
        q.vy -= 14 * dt; m.position.x += q.vx * dt; m.position.y += q.vy * dt; m.position.z += q.vz * dt; m.rotation.y += q.spin * dt;
        const gy = this.world.heightAt(m.position.x, m.position.z) + 0.03;
        if (m.position.y <= gy) {
          m.position.y = gy;
          if (q.vy < -3) { q.vy *= -0.3; q.vx *= 0.5; q.vz *= 0.5; q.spin *= 0.5; if (this.sfx.impact) this.sfx.impact("hard", Math.hypot(P.x - m.position.x, P.z - m.position.z), 0); }
          else { q.rest = true; m.rotation.x = 0; m.rotation.z = Math.PI / 2; }
        }
      }
      if (q.t > 0.5 && Math.hypot(P.x - m.position.x, P.z - m.position.z) < 1.1 && Math.abs(P.y - m.position.y) < 1.8 && !this.player.swim) {
        this.scene.remove(m); this.ground.splice(i, 1);
        const w = this.arsenal.regain ? this.arsenal.regain(q.id) : null;
        if (w && this.hud.tip) this.hud.tip("Got your " + w.name + " back.", 1800);
        if (this.sfx.draw) this.sfx.draw();
      }
    }
  }

  /* ---- poses (peds.js calls these after the clips have posed the bones) ---- */
  poseGrab(pd, g, B, dt) {
    const P = this.player.pos, s = this.s; if (!s || s.pd !== pd) return;
    // both hands on the gun, between you, yanked back and forth
    const sh = wpos(B.chest, _a), F = _f.set(P.x - sh.x, 0, P.z - sh.z); const d = F.length() || 1; F.divideScalar(d);
    const RT = _r.set(-F.z, 0, F.x), j = Math.sin(s.t * 17) * 0.05 + (s.hitT > 0 ? -0.08 : 0);
    if (s.hitT > 0) s.hitT -= dt;
    const T = _t.copy(sh).addScaledVector(F, Math.min(0.55, d * 0.5) + j).addScaledVector(_u.set(0, 1, 0), 0.08 + Math.cos(s.t * 13) * 0.04);
    ik(B.armR, T.clone().addScaledVector(RT, 0.05), _p.set(0, -1, 0).addScaledVector(RT, 0.8), 1);
    ik(B.armL, T.clone().addScaledVector(RT, -0.05), _p.set(0, -1, 0).addScaledVector(RT, -0.8), 1);
    g.rotation.y = Math.atan2(F.x, F.z);
  }
  poseAim(pd, g, B, dt) {
    const gp = pd.gp, P = this.player.pos; if (!gp || !gp.m) return;
    const sh = wpos(B.chest, _a), aim = _f.set(P.x - sh.x, P.y + 1.25 - sh.y, P.z - sh.z).normalize();
    const RT = _r.set(-aim.z, 0, aim.x).normalize();
    // shaky two-handed aim
    const k = gp.aim, wob = 0.02 + 0.02 * Math.sin(gp.t * 9);
    const T = _t.copy(sh).addScaledVector(aim, 0.48).addScaledVector(_u.set(0, 1, 0), 0.12 + wob).addScaledVector(RT, -0.04);
    ik(B.armR, T, _p.set(0, -1, 0).addScaledVector(RT, -0.8), k);
    ik(B.armL, T.clone().addScaledVector(RT, 0.05).addScaledVector(_u, -0.03), _p.set(0, -1, 0).addScaledVector(RT, 0.8), k);
    g.rotation.y = Math.atan2(P.x - g.position.x, P.z - g.position.z);
    g.updateMatrixWorld(true);
    const hand = wpos(B.armR[2], _h);
    gp.m.position.copy(hand).addScaledVector(aim, gp.id === "shotgun" ? -0.12 : 0.05); gp.m.lookAt(_l.copy(gp.m.position).add(aim)); gp.m.visible = true;
    gp.muzzle = (gp.muzzle || new THREE.Vector3()).copy(gp.m.position).addScaledVector(aim, gp.id === "shotgun" ? 0.85 : 0.18);
  }
  // a respawn / leaving the street: nothing carries over (your guns come back with you)
  reset() {
    if (this.s) this.end(null);
    for (const e of this.shooters) { if (e.gp.m) this.scene.remove(e.gp.m); if (e.pd.gp === e.gp) e.pd.gp = null; if (this.arsenal.regain) this.arsenal.regain(e.gp.id, true); }
    this.shooters.length = 0;
    for (const q of this.ground) { this.scene.remove(q.m); if (this.arsenal.regain) this.arsenal.regain(q.id, true); }
    this.ground.length = 0;
  }
}
const _a = new THREE.Vector3(), _f = new THREE.Vector3(), _r = new THREE.Vector3(), _t = new THREE.Vector3(), _u = new THREE.Vector3(), _p = new THREE.Vector3(), _h = new THREE.Vector3(), _l = new THREE.Vector3();
