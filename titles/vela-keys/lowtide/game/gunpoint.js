import { source } from "./acoustics.js?v=dev";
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
  constructor({ scene, world, player, peds, arsenal, hud, root, sfx, fx, life, rig, say, voice, police, vehicles, mental, threats }) {
    Object.assign(this, { scene, world, player, peds, arsenal, hud, root, sfx: sfx || {}, fx, life, rig, say, police, vehicles, mental, threats });
    this.s = null;          // the struggle
    this.shooters = [];     // people holding your gun
    this.ground = [];       // guns on the ground: { m, id, vx, vy, vz, spin, rest, t }
    this.cool = 0;          // nobody else tries for a while after one did
    this.el = null;
    this._hitAnimT = 0;
    this._pool = { pistol: [], shotgun: [] };
  }
  acquireGun(id) {
    const key = id === "shotgun" ? "shotgun" : "pistol";
    const m = this._pool[key].pop() || (key === "shotgun" ? shotgunModel() : pistolModel());
    m.scale.setScalar(1); m.rotation.set(0, 0, 0); m.visible = false;
    this.scene.add(m);
    return m;
  }
  releaseGun(id, m) {
    if (!m) return;
    this.scene.remove(m); m.visible = false;
    const key = id === "shotgun" ? "shotgun" : "pistol";
    if (this._pool[key].length < 4) this._pool[key].push(m);
  }
  get busy() { return !!this.s; }
  // peds.js: may this one go for the gun now?
  canGrab() {
    const w = this.arsenal.weapon;
    const driving = !!(this.vehicles && this.vehicles.driving);
    const dead = !!(this.life && (this.life.dead || this.life.busted || this.life.down));
    return !this.s && this.cool <= 0 && !!(w && !w.melee) && !this.player.swim && !driving && !dead;
  }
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
    if (this._hitAnimT > 0) {
      this._hitAnimT -= dt;
      if (this._hitAnimT <= 0 && this.el) this.el.classList.remove("hit");
    }
    const s = this.s;
    if (s) {
      const pd = s.pd;
      s.t += dt; s.idle += dt;
      const deadOrCar = !!(this.life && (this.life.dead || this.life.busted || this.life.down)) || !!(this.vehicles && this.vehicles.driving);
      if (pd.gp !== s.gp || pd.dead || pd.incap || pd.ko || pd.down > 0 || this.player.swim || deadOrCar) { this.end(null); }
      else {
        const press = input.hit("Mouse0") || input.hit("KeyE") || input.hit("PadA") || input.hit("PadX");
        if (press) {
          s.fill += 0.075 + R() * 0.04; s.idle = 0; s.hitT = 0.12;
          if (this.el) { this.el.classList.add("hit"); this._hitAnimT = 0.11; }
          if (this.rig) this.rig.shake = Math.max(this.rig.shake || 0, 0.12);
          if (R() < 0.25 && this.sfx.punch) this.sfx.punch("fist", 1.5);
        }
        s.fill -= s.push * dt * (0.8 + 0.4 * Math.sin(s.t * 5.3));   // they shove back, in surges
        s.fill = Math.max(0, s.fill);
        this.ringTo(s.fill, s.idle > IDLE_LOSE * 0.55);
        if (s.fill >= 1) this.end("won");
        else if (s.idle >= IDLE_LOSE || s.t > 9) {
          // Utility-informed take-vs-throw decision: braver civilians stand and shoot; an unnerving player aura nudges them to toss and run
          const aura = this.mental && this.mental.getSocialAura ? this.mental.getSocialAura() : 0;
          const takeOdds = Math.max(0.1, Math.min(0.55, 0.16 + (pd.brave ?? 0.5) * 0.26 + aura * 0.08));
          this.end(R() < takeOdds ? "taken" : "thrown");
        }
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
    _away.set(g.x - P.x, 0, g.z - P.z); if (_away.lengthSq() < 1e-4) _away.set(0, 0, 1); _away.normalize();
    if (how === "won") {
      // torn free: they stumble back and bolt
      pd.gp = { mode: "fled", fromGunpoint: true }; pd.stagger = 0.35; pd.fear = { x: P.x, z: P.z, t: 14 }; pd.cower = 0;
      if (this.sfx.punch) this.sfx.punch("fist", 0);
      if (this.rig) this.rig.shake = Math.max(this.rig.shake || 0, 0.4);
      this.line(pick(LOST), pd);
      return;
    }
    // they've got it: out of your hands either way
    const id = s.w.id, lost = this.arsenal.lose ? this.arsenal.lose(id) : null;
    if (!lost) { pd.gp = { mode: "fled", fromGunpoint: true }; pd.fear = { x: P.x, z: P.z, t: 14 }; return; }
    if (how === "thrown") {
      // flung off to one side; they run the other way
      _side.set(-_away.z, 0, _away.x).multiplyScalar(R() < 0.5 ? 1 : -1);
      _dir.copy(_side).multiplyScalar(0.8).addScaledVector(_away, -0.15 + R() * 0.6).normalize();
      this.drop(id, g.x, g.y + 1.3, g.z, _dir.x * (5.5 + R() * 3), 3.2 + R() * 1.5, _dir.z * (5.5 + R() * 3));
      pd.gp = { mode: "fled", fromGunpoint: true }; pd.fear = { x: P.x, z: P.z, t: 16 }; pd.pause = 0.25;
      this.line(pick(THROW), pd);
      if (this.hud.tip) this.hud.tip("They threw your " + lost.name + ". Walk over it to pick it back up.", 3500);
      return;
    }
    // taken: they step back with it and open up on you
    const m = this.acquireGun(id);
    pd.gp = {
      mode: "shooter", id, m, shots: (id === "shotgun" ? 2 : 3) + ((R() * 4) | 0), next: 0.55 + R() * 0.4,
      t: 0, aim: 0, blockedT: 0, strafeDir: R() < 0.5 ? 1 : -1, muzzle: new THREE.Vector3(),
      pose: (p, g2, B, dt) => this.poseAim(p, g2, B, dt)
    };
    pd.pause = Math.max(pd.pause || 0, 0.5); pd.hands = 0;
    this.shooters.push({ pd, gp: pd.gp });
    this.line(pick(TAKEN), pd);
  }

  /* ---- someone with your gun ---- */
  updateShooters(dt) {
    const P = this.player.pos;
    const car = this.vehicles && this.vehicles.car;
    const tx = car ? car.x : P.x, ty = (car ? (car.y || 0) + 1.15 : P.y + 1.25), tz = car ? car.z : P.z;
    for (let i = this.shooters.length - 1; i >= 0; i--) {
      const e = this.shooters[i], pd = e.pd, gp = e.gp;
      const g = pd.h.group.position, dx = tx - g.x, dz = tz - g.z, d = Math.hypot(dx, dz) || 1;
      const gone = pd.gp !== gp || pd.dead || pd.incap || pd.ko || pd.down > 0 || !pd.h.group.visible;
      if (gone || gp.shots <= 0 || d > 32 || (this.life && (this.life.down || this.life.dead || this.life.busted))) {
        this.release(pd, gp, gone); this.shooters.splice(i, 1); continue;
      }
      pd.pause = Math.max(pd.pause || 0, 0.15);
      gp.t += dt; gp.aim = Math.min(1, gp.aim + dt * 4);
      // Mandatory LOS check so shooters never fire through walls or buildings
      _a.set(g.x, g.y + 1.4, g.z); _l.set(tx, ty, tz);
      const hasLos = this.world.grid.hitInto(_a, _l, true, _hitRes).t >= 0.96;
      if (!hasLos) {
        gp.blockedT += dt;
        // Strafe laterally trying to step around cover; panic-drop if blocked > 2.5 s
        const sx = (-dz / d) * gp.strafeDir, sz = (dx / d) * gp.strafeDir;
        _qPt.x = g.x + sx * 2.1 * dt; _qPt.z = g.z + sz * 2.1 * dt;
        this.world.grid.resolve(_qPt, 0.35, g.y, 1.8);
        if (Math.hypot(_qPt.x - g.x, _qPt.z - g.z) < 0.005) gp.strafeDir *= -1;
        g.x = _qPt.x; g.z = _qPt.z; g.y = this.world.heightAt(g.x, g.z);
        if (gp.blockedT > 2.5) { this.release(pd, gp, false); this.shooters.splice(i, 1); }
        continue;
      }
      gp.blockedT = 0;
      if ((gp.next -= dt) <= 0 && gp.aim > 0.8) {
        this.fire(pd, d, tx, ty, tz, car);
        gp.shots--;
        gp.next = (gp.id === "shotgun" ? 0.95 : 0.45) + R() * 0.5;
      }
    }
  }
  fire(pd, d, tx, ty, tz, car) {
    const gp = pd.gp, P = this.player.pos, sg = gp.id === "shotgun";
    const gpos = pd.h.group.position;
    const m = gp.muzzle && gp.muzzle.lengthSq() > 0 ? gp.muzzle : _a.set(gpos.x, gpos.y + 1.4, gpos.z);
    if (sg ? this.sfx.boom : this.sfx.shot) (sg ? this.sfx.boom : this.sfx.shot)(d, 0, source(this.world,m,true));
    _dir.set(tx - m.x, 0, tz - m.z);
    if (_dir.lengthSq() > 1e-6) _dir.normalize(); else _dir.set(0, 0, 1);
    if (this.fx) {
      this.fx.puff(m, _puffVel.set(0, 0.3, 0), 0.25, 0.6, 0xb8b2a8, 0.3);
      this.fx.sparks(m, 3, _dir, 2, 0xffd080, 0.08);
    }
    if (this.rig) this.rig.shake = Math.max(this.rig.shake || 0, d < 6 ? 0.35 : 0.15);
    // Alert crowd, police, and shared ThreatBus to stolen-gun gunfire
    if (this.peds && this.peds.alarm) this.peds.alarm(gpos.x, gpos.z, 45, true, "gun");
    if (this.police && this.police.crime) this.police.crime("shots", gpos);
    if (this.threats && this.threats.emit) this.threats.emit(gpos.x, gpos.z, "gunshot", 0.9, 45, this.threats.time, 0);
    // Double-check LOS from muzzle to target before applying damage
    _l.set(tx, ty, tz);
    if (this.world.grid.hitInto(m, _l, true, _hitRes).t < 0.96) return;
    // they mean it: chest, sometimes the head. Shaking, untrained: not every round lands, and less the further and faster you are
    const head = R() < 0.32;
    const spd = car ? Math.hypot(car.vx || 0, car.vz || 0) : (this.player.speed || 0);
    const moving = spd > 3;
    const odds = (sg ? (d < 12 ? 0.8 - d * 0.04 : 0.12) : 0.62 * Math.max(0.15, 1 - d / 26)) * (moving ? 0.55 : 1) * (head ? 0.6 : 1);
    if (car) {
      const carDmg = sg ? 26 : 16;
      if (R() < Math.min(0.85, odds * 1.25) && this.vehicles && this.vehicles.hurt) this.vehicles.hurt(car, carDmg);
      if (R() < odds * 0.4 && this.life) {
        this.life.damage(sg ? 18 : 12, { point: _hitPos.set(tx, ty, tz).clone(), dir: _dir.clone(), force: 1.5, cause: "bullet", zone: "chest" });
      }
      return;
    }
    if (R() < odds && this.life) {
      const dmg = (sg ? 30 + 30 * Math.max(0, 1 - d / 12) : 24 + R() * 10) * (head ? 2.2 : 1);
      this.life.damage(dmg, { point: _hitPos.set(P.x, P.y + (head ? 1.62 : 1.25), P.z).clone(), dir: _dir.clone(), force: sg ? 5 : 2, cause: "bullet", zone: head ? "head" : "chest" });
    } else if (this.fx) {
      _hitPos.set(P.x + (R() - 0.5) * 2.5, 0, P.z + (R() - 0.5) * 2.5);
      _hitPos.y = this.world.heightAt(_hitPos.x, _hitPos.z);
      this.fx.puff(_hitPos, _puffVel.set(0, 0.6, 0), 0.25, 0.6, 0x9a948a, 0.5);
      this.fx.sparks(_hitPos, 4, _u.set(0, 1, 0), 2, 0xffb050, 0.15);
      if (this.sfx.impact) this.sfx.impact("hard", 2 + R() * 3, 0, source(this.world,_hitPos));
      this.sfx.miss?.(source(this.world,_hitPos));
    }
  }
  // out of rounds, hit, or you're gone: the gun hits the ground where they are
  release(pd, gp, gone) {
    const g = pd.h.group.position;
    if (gp.m) { this.releaseGun(gp.id, gp.m); gp.m = null; }
    this.drop(gp.id, g.x, g.y + (gone ? 0.5 : 1.1), g.z, (R() - 0.5) * 2, 1.5, (R() - 0.5) * 2);
    if (!gone) { pd.gp = { mode: "fled", fromGunpoint: true }; pd.fear = { x: this.player.pos.x, z: this.player.pos.z, t: 16 }; this.line(pick(DROP), pd); }
    else if (pd.gp === gp) pd.gp = null;
  }

  /* ---- a gun on the ground: walk over it to take it back ---- */
  drop(id, x, y, z, vx, vy, vz) {
    const m = this.acquireGun(id);
    m.visible = true; m.scale.setScalar(1.15);
    m.position.set(x, y, z); m.rotation.set(0, R() * Math.PI * 2, Math.PI / 2);
    this.ground.push({ m, id, vx, vy, vz, spin: (R() - 0.5) * 14, rest: false, t: 0 });
  }
  updateGround(dt) {
    const P = this.player.pos;
    for (let i = this.ground.length - 1; i >= 0; i--) {
      const q = this.ground[i], m = q.m; q.t += dt;
      if (!q.rest) {
        const ox = m.position.x, oz = m.position.z;
        q.vy -= 14 * dt;
        _qPt.x = ox + q.vx * dt; _qPt.z = oz + q.vz * dt;
        this.world.grid.resolve(_qPt, 0.18, m.position.y, 0.3);
        // Bounce horizontally off walls instead of tunneling inside buildings
        if (Math.abs(_qPt.x - (ox + q.vx * dt)) > 0.02) q.vx *= -0.45;
        if (Math.abs(_qPt.z - (oz + q.vz * dt)) > 0.02) q.vz *= -0.45;
        // Avoid landing inside deep water
        if (this.world.waterAt && this.world.waterAt(_qPt.x, _qPt.z) > 0.45) {
          _qPt.x = ox; _qPt.z = oz; q.vx *= -0.5; q.vz *= -0.5;
        }
        m.position.x = _qPt.x; m.position.y += q.vy * dt; m.position.z = _qPt.z; m.rotation.y += q.spin * dt;
        const gy = this.world.heightAt(m.position.x, m.position.z) + 0.03;
        if (m.position.y <= gy) {
          m.position.y = gy;
          if (q.vy < -3) { q.vy *= -0.3; q.vx *= 0.5; q.vz *= 0.5; q.spin *= 0.5; if (this.sfx.impact) this.sfx.impact("hard", Math.hypot(P.x - m.position.x, P.z - m.position.z), 0); }
          else { q.rest = true; m.rotation.x = 0; m.rotation.z = Math.PI / 2; }
        }
      }
      const dist = Math.hypot(P.x - m.position.x, P.z - m.position.z);
      // Auto-recover if player moved far away across the island so the gun is never permanently lost
      if (dist > 140) {
        this.releaseGun(q.id, m); this.ground.splice(i, 1);
        if (this.arsenal.regain) this.arsenal.regain(q.id, true);
        continue;
      }
      if (q.t > 0.5 && dist < 1.1 && Math.abs(P.y - m.position.y) < 1.8 && !this.player.swim) {
        this.releaseGun(q.id, m); this.ground.splice(i, 1);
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
    ik(B.armR, _tR.copy(T).addScaledVector(RT, 0.05), _p.set(0, -1, 0).addScaledVector(RT, 0.8), 1);
    ik(B.armL, _tL.copy(T).addScaledVector(RT, -0.05), _p.set(0, -1, 0).addScaledVector(RT, -0.8), 1);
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
    ik(B.armL, _tL.copy(T).addScaledVector(RT, 0.05).addScaledVector(_u, -0.03), _p.set(0, -1, 0).addScaledVector(RT, 0.8), k);
    g.rotation.y = Math.atan2(P.x - g.position.x, P.z - g.position.z);
    g.updateMatrixWorld(true);
    const hand = wpos(B.armR[2], _h);
    gp.m.position.copy(hand).addScaledVector(aim, gp.id === "shotgun" ? -0.12 : 0.05); gp.m.lookAt(_l.copy(gp.m.position).add(aim)); gp.m.visible = true;
    gp.muzzle.copy(gp.m.position).addScaledVector(aim, gp.id === "shotgun" ? 0.85 : 0.18);
  }
  // a respawn / leaving the street: nothing carries over (your guns come back with you)
  reset() {
    if (this.s) this.end(null);
    for (const e of this.shooters) { if (e.gp.m) this.releaseGun(e.gp.id, e.gp.m); if (e.pd.gp === e.gp) e.pd.gp = null; if (this.arsenal.regain) this.arsenal.regain(e.gp.id, true); }
    this.shooters.length = 0;
    for (const q of this.ground) { this.releaseGun(q.id, q.m); if (this.arsenal.regain) this.arsenal.regain(q.id, true); }
    this.ground.length = 0;
  }
}
const _a = new THREE.Vector3(), _f = new THREE.Vector3(), _r = new THREE.Vector3(), _t = new THREE.Vector3(), _u = new THREE.Vector3(), _p = new THREE.Vector3(), _h = new THREE.Vector3(), _l = new THREE.Vector3();
const _tL = new THREE.Vector3(), _tR = new THREE.Vector3(), _away = new THREE.Vector3(), _side = new THREE.Vector3(), _dir = new THREE.Vector3(), _hitPos = new THREE.Vector3(), _puffVel = new THREE.Vector3();
const _hitRes = { t: 1, n: null, box: null };
const _qPt = { x: 0, z: 0 };
