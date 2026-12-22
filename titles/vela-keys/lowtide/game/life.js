/* Hollis's health, and what happens when it runs out. Cars that hit you and
   blasts that catch you take health; hard enough hits throw you as a ragdoll
   even if you live. At zero: the body goes limp (the same ragdoll the street
   gets), the world slows, the picture drains to grey, and a line drops in, in
   the spirit of the classic, but ours: CMON BRO..., BRUH, REALLY? Three seconds
   later (or sooner: Enter or Space) you wake outside Marlowe General with a bill. */
import * as THREE from "three";
import { findBones, Ragdoll } from "./rig.js?v=dev";
import { lanePoint, HOSPITAL_POS } from "./world.js?v=dev";
import { STATION } from "./police.js?v=dev";
import { FLOAT, SWIM_DEPTH } from "./player.js?v=dev";
import { Pulse } from "./pulse.js?v=dev";
import { cues, deciding } from "../sim/shared.js?v=dev";

const LINES = ["DEAD"];
export const HOSPITAL = HOSPITAL_POS;   // Marlowe General, authored landmark on Salt Street
const BILL = 150, BAIL = 300;
const _hitPt = new THREE.Vector3(), _hitDir = new THREE.Vector3(0, 0, 1);

// WebAudio low-health lub-dub heartbeat pulse (reuses shared LT AudioContext when available)
let _hbAC = null;
function playHeartbeat(intensity, sfx) {
  try {
    const S = window.LT_SET;
    const vol = S ? ((S.get("master") ?? 100) / 100) * ((S.get("sfx") ?? 100) / 100) : 1;
    if (vol <= 0.01) return;
    let ac = (sfx && sfx.ctx) || (window.LT && window.LT.ctx) || _hbAC;
    if (!ac) {
      const AC = window.AudioContext || window.webkitAudioContext; if (!AC) return;
      ac = _hbAC = new AC();
    }
    if (ac.state === "suspended") ac.resume();
    const t = ac.currentTime;
    const thump = (at, f0, f1, amp) => {
      const o = ac.createOscillator(), g = ac.createGain(), f = ac.createBiquadFilter();
      o.type = "sine"; o.frequency.setValueAtTime(f0, at); o.frequency.exponentialRampToValueAtTime(f1, at + 0.12);
      f.type = "lowpass"; f.frequency.setValueAtTime(110, at);
      g.gain.setValueAtTime(0.0001, at);
      g.gain.linearRampToValueAtTime(amp * vol * (0.45 + 0.55 * intensity), at + 0.018);
      g.gain.exponentialRampToValueAtTime(0.0001, at + 0.16);
      o.connect(f); f.connect(g); g.connect(ac.destination);
      o.start(at); o.stop(at + 0.18);
    };
    thump(t, 56, 34, 0.34);           // lub
    thump(t + 0.18, 46, 28, 0.24);    // dub
  } catch (e) { /* audio blocked */ }
}

// what everyone sees of it (H: whoever it happened to; sim/shared.js)
const at = (H) => H.player.pos;
const SHOW = {
  fling: cues.cue("hero.fling", (H, hit, secs) => H.life._fling(hit, secs), { at }),
  die: cues.cue("hero.die", (H, hit) => H.life._die(hit), { at }),
  bust: cues.cue("hero.bust", (H) => H.life._bust(), { at }),
  risen: cues.cue("hero.risen", (H) => H.life._risen(), { at })
};
export class Life {
  constructor({ player, world, rig, hud, root, blit, sfx, vehicles }) {
    this.owner = { life: this, player }; this.guard = 3;   // guard: seconds nothing can hurt you after waking up
    Object.assign(this, { player, world, rig, hud, root, blit, sfx: sfx || {}, vehicles });
    this.health = 100; this.armor = 0; this.dead = false; this.rag = null; this.t = 0; this.knock = 0; this.timeScale = 1; this.grey = 0; this.iframes = 0;
    this.lowHp = 0; this.beatPh = 0; this.beat = 0; this.travel = null;
    this._rattleTimer = 0;
    this._spawnCache = { hospital: null, station: null };
    this._barPct = -1; this._barLow = null; this._barArmor = -1;
    this.el = root.querySelector(".wasted"); this.bar = root.querySelector(".health i");
  }
  get hp() { return this.health; }
  get isWounded() { return this.health < 35 && !this.dead && !this.busted; }
  addArmor(amt) {
    this.armor = Math.max(0, Math.min(100, this.armor + amt));
    this.sync();
  }
  // A normal jump lands at 5 m/s. Only energy above a three-metre
  // drop on pavement can hurt Hollis. Soft ground absorbs part of the load.
  land(speed, surface, wet = false) {
    if (this.down || this.vehicles?.driving) return;
    if (surface === "water") {
      this.sfx.splash?.(Math.max(0, 6 - speed*.6));
      return;
    }
    const soft = surface === "sand" || surface === "grass";
    const v = speed * (soft ? .86 : 1);
    this.sfx.step?.(Math.min(1.4, .22 + speed*.115), surface, -.09, wet);
    if (v >= 7) this.sfx.bodyFall?.(v*.52, surface, 2);
    if (v <= 10.5 || this.iframes > 0) return;
    const p = this.player;
    const damage = Math.min(120, (v*v - 10.5*10.5)*.36);
    const point = p.pos.clone();
    point.y += .88;
    // Preserve horizontal momentum. Collapse at the hips in the direction
    // of travel without injecting the random sideways kick of a weapon hit.
    const dir = new THREE.Vector3(p.vel.x*.08, -1, p.vel.z*.08).normalize();
    const force = v >= 12 ? Math.min(9, v*.46) : 0;
    this.damage(damage, { cause:"fall", point, dir, force });
  }
  // amount: health to take. hit: { point, dir (THREE.Vector3), force, cause }
  damage(amount, hit = {}) {
    if (!deciding() || this.dead || this.busted || amount <= 0 || this.iframes > 0) return;
    let hpDmg = amount;
    if (this.armor > 0 && hit.cause !== "fall") {
      const absorb = Math.min(this.armor, amount * 0.8);
      this.armor = Math.max(0, this.armor - absorb);
      hpDmg = Math.max(0, amount - absorb);
    }
    this.health = Math.max(0, this.health - hpDmg); this.sync();
    this.regen = 0;   // being hurt restarts the wait before health creeps back
    if (this.gore && (hit.cause !== "fall" || amount >= 35 || !this.health) && !(this.vehicles && this.vehicles.driving)) {
      const pt = hit.point || _hitPt.set(this.player.pos.x, this.player.pos.y + 1.1, this.player.pos.z);
      this.gore.hit(pt, hit.dir || _hitDir, Math.min(2.5, 0.6 + amount / 30));
    }
    if (this.sfx.grunt && this.health > 0) this.sfx.grunt({ female: true, pitch: 1 }, 0);
    if (this.rig) this.rig.shake = Math.max(this.rig.shake || 0, Math.min(1, amount / 40));
    if (this.vehicles && this.vehicles.driving && this.health <= 0) this.vehicles.exit(true);
    if (this.health <= 0) return this.die(hit);
    if ((hit.force || 0) > 5 && !(this.vehicles && this.vehicles.driving)) this.fling(hit, 2.2);   // knocked flat, then up again
  }
  sync() {
    if (this.bar) {
      const pct = Math.round(this.health * 2) / 2;   // 0.5% steps avoid needless per-frame style churn during regen
      const low = this.health < 30;
      if (pct !== this._barPct) { this._barPct = pct; this.bar.style.transform = `scaleX(${pct / 100})`; }
      if (low !== this._barLow) { this._barLow = low; this.bar.parentElement.classList.toggle("low", low); }
    }
    const arm = Math.round(this.armor * 2) / 2;
    if (arm !== this._barArmor && this.hud && this.hud.setArmor) { this._barArmor = arm; this.hud.setArmor(this.armor); }
  }
  ragdoll(hit) {
    const P = this.player; if (!P.model) return false;
    P.B = P.B || findBones(P.model); if (!P.B) return false;
    P.model.updateMatrixWorld(true);
    const dir = hit.dir || _hitDir;
    this.rag = new Ragdoll(P.B, this.world, P.vel, { zone: hit.zone, point: hit.point || P.pos.clone().setY(P.pos.y + 1), dir, force: hit.force || 5, calm: hit.cause === "fall" });
    return true;
  }
  fling(hit, secs) { if (!this.dead && !this.busted) SHOW.fling(this.owner, hit, secs); }
  _fling(hit, secs) {
    if (this.dead || this.busted) return;
    const P = this.player;
    if (this.rag) {
      // A second impact must preserve the first impact's pose and momentum.
      this.rag.impulse(hit.point || this.rag.p[0], hit.dir || _hitDir, hit.force || 5, hit.zone);
    } else if (!this.ragdoll(hit)) return;
    P.blend = null;
    P.resetLanding?.();
    this.knock = Math.max(this.knock, secs);
    this.knockCause = hit.cause;
    this.recoveryWait = 0;
    P.vel.set(0, 0, 0);
    P.speed = P.lean = 0;
    const c = Pulse.drive(this, { state: "fall", hard: hit.force || 5, priority: 1 });
    if (c) {
      c.want = null;
      c.risen = false;
      c.go("fall");
    }
  }

  recover(dt) {
    const P = this.player, rag = this.rag, c = Pulse.ctl(this);
    this.knock = Math.max(0, this.knock - dt);
    // Start pushing up during the existing stun window. Keep the original
    // control lock identical across tiers and in Classic mode.
    if (c && this.knock <= 1.32 && !c.risen) c.rise();
    if (this.knock > 0) return;

    const gy = this.world.heightAt(P.pos.x, P.pos.z);
    const water = this.world.waterAt?.(P.pos.x, P.pos.z);
    const swimming = water && water.y - water.bed > SWIM_DEPTH && rag.p[0].y < water.y+.45;
    // Allow a short extension in midair. Never freeze controls waiting for
    // planted feet on a moving vehicle, a steep bank or deep water.
    const airborne = !swimming && rag.p[0].y > gy+1.35;
    if (airborne && this.recoveryWait < 1.25) {
      this.recoveryWait += dt;
      this.knock = .001;
      return;
    }
    const y = swimming ? water.y - FLOAT : airborne ? P.pos.y : gy;
    if (P.model && P.B) {
      this.B = P.B;
      Pulse.handback(this, P.model, y);
      P.blend = this.blend;
      P.yaw = P.model.rotation.y;
    }
    P.vel.set(0,0,0);
    if (airborne && c) P.vel.copy(c.vcom).clampLength(0,18);
    P.ground = !swimming && !airborne;
    P.pos.y = y;
    Pulse.reset(this);
    this.rag = null;
  }

  die(hit) { SHOW.die(this.owner, hit); }
  _die(hit) {
    this.health = 0;
    this.dead = true; this.t = 0;
    Pulse.reset(this); this.player.blend = null;
    if (!this.rag) this.ragdoll(hit);
    if (this.gore) this.gore.pool(() => (this.rag ? this.rag.p[0] : null));
    if (this._rattleTimer) { clearTimeout(this._rattleTimer); this._rattleTimer = 0; }
    if (this.sfx.rattle) this._rattleTimer = setTimeout(() => { this._rattleTimer = 0; if (this.dead) this.sfx.rattle({ female: true, pitch: 1 }, 0); }, 500);
    this.line = LINES[0];
    if (this.el) { this.el.querySelector("b").textContent = "DEAD"; this.el.classList.add("on"); }   // no death sting (Weston, Dec 15); ARRESTED keeps it
  }
  // arrested: the world slows and drains like a death, ARRESTED, then fast-travels from the arrest spot to the station
  bust() { if (!this.dead && !this.busted && deciding()) SHOW.bust(this.owner); }
  _bust() {
    if (this.dead || this.busted) return;
    Pulse.reset(this); this.player.blend = null;
    this.busted = true; this.t = 0; this.player.vel.set(0, 0, 0);
    if (this.el) { this.el.querySelector("b").textContent = "ARRESTED"; this.el.classList.add("on", "busted"); }
    if (this.sfx.wasted) this.sfx.wasted();
  }
  // true while the body is on the floor (the game shouldn't drive the player then)
  get down() { return this.dead || this.busted || this.knock > 0; }
  // dt: real time (timers); sim: the world's (slowed) time, for the body
  update(dt, input, sim = dt) {
    this.iframes = Math.max(0, this.iframes - dt);
    const P = this.player;
    if (this.rag) {
      this.inj?.tick(sim);
      if (Pulse.step(this.rag, sim, this.sfx)) this.rag.pose();
      const h = this.rag.p[0]; P.pos.set(h.x, Math.max(this.world.heightAt(h.x, h.z), h.y - 0.9), h.z);
    }
    if (this.knock > 0 && !this.dead && !this.busted && this.rag) this.recover(dt);
    // dying / arrested: slow time, drain the colour, then respawn / fast-travel to station
    const out = this.dead || this.busted;
    this.timeScale += ((out ? 0.3 : 1) - this.timeScale) * Math.min(1, dt * 4);
    this.grey += ((out ? 1 : 0) - this.grey) * Math.min(1, dt * 2.5);
    if (this.blit) this.blit.mat.uniforms.uGrey.value = this.grey;
    if (this.dead || this.busted) { this.t += dt; if (this.t > 3.2 || (this.t > 1.1 && input && (input.hit("Enter") || input.hit("Space")))) this.respawn(); }

    // low-health heartbeat screen warp, crimson vignette, and lub-dub pulse audio
    const wantLow = !out && this.health > 0 && this.health < 35 ? THREE.MathUtils.clamp((35 - this.health) / 30, 0, 1) : 0;
    this.lowHp += (wantLow - this.lowHp) * Math.min(1, dt * 4);
    if (this.lowHp > 0.02) {
      const bpm = 68 + this.lowHp * 42;
      const prevPh = this.beatPh;
      this.beatPh = (this.beatPh + dt * (bpm / 60)) % 1;
      if (this.beatPh < prevPh) playHeartbeat(this.lowHp, this.sfx);
      // lub (0.0) + dub (0.22) double-pulse envelope
      const lub = Math.exp(-this.beatPh * 16);
      const dub = this.beatPh > 0.2 ? Math.exp(-(this.beatPh - 0.2) * 18) * 0.72 : 0;
      this.beat = Math.min(1, lub + dub);
    } else {
      this.beat *= 1 - Math.min(1, dt * 8);
      this.beatPh = 0.98;
    }
    if (this.blit && this.blit.mat.uniforms.uLowHp) {
      this.blit.mat.uniforms.uLowHp.value = this.lowHp;
      this.blit.mat.uniforms.uBeat.value = this.beat;
    }

    // a little health back over time while nothing's hurting you
    if (!this.dead && !this.busted && this.health < 100 && this.iframes <= 0) { this.regen = (this.regen || 0) + dt; if (this.regen > 6) { this.health = Math.min(100, this.health + dt * 2); this.sync(); } }
    else this.regen = 0;
  }
  _nearestSpawn(jail) {
    const key = jail ? "station" : "hospital";
    if (this._spawnCache[key]) return this._spawnCache[key];
    const at = jail ? STATION : HOSPITAL;
    const H = { x: at.x, z: at.z, yaw: HOSPITAL.yaw };
    let best = Infinity;
    for (const l of this.world.lanes) for (let s = 0; s < l.L; s += 4) {
      const p = lanePoint(l, s), d = Math.hypot(p.x - at.x, p.z - at.z);
      if (d < best) { best = d; H.x = p.x; H.z = p.z; }
    }
    this._spawnCache[key] = H;
    return H;
  }
  // back on your feet, wherever that is
  _risen() {
    const P = this.player;
    this.busted = false; if (this.el) this.el.classList.remove("busted", "on");
    Pulse.reset(this); P.blend = null; P.resetLanding?.();
    this.dead = false; this.rag = null; this.knock = 0; this.health = 100; this.iframes = this.guard; this.lowHp = 0; this.beat = 0; this.sync();
    if (P.model) P.model.visible = true;
  }
  respawn() {
    if (!deciding()) return;
    const P = this.player, jail = !!this.busted, H = this._nearestSpawn(jail);
    if (this._rattleTimer) { clearTimeout(this._rattleTimer); this._rattleTimer = 0; }
    if (this.vehicles && this.vehicles.driving) this.vehicles.exit(true);
    if (this.onRespawn) this.onRespawn(jail);
    SHOW.risen(this.owner);

    // when arrested, animate from the arrest spot to the police station using the fast-travel switch!
    if (jail && this.travel && this.travel.start({ ok: true, x: H.x, z: H.z, name: STATION.name, tint: "police" }, () => {
      if (this.hud) {
        this.hud.addCash(-BAIL);
        if (this.hud.notify) this.hud.notify(STATION.name + " — Bail deducted: -$" + BAIL, 4500);
      }
    }, true)) {
      this.grey = 0; this.timeScale = 1;
      if (this.blit) this.blit.mat.uniforms.uGrey.value = 0;
      return;
    }

    P.pos.set(H.x, this.world.heightAt(H.x, H.z), H.z); if (this.world.grid) this.world.grid.resolve(P.pos, 0.45); P.pos.y = this.world.heightAt(P.pos.x, P.pos.z); P.vel.set(0, 0, 0); P.yaw = H.yaw;
    if (this.rig) { this.rig.yaw = H.yaw + Math.PI; this.rig.cur = null; }
    if (this.hud && jail) { this.hud.addCash(-BAIL); if (this.hud.notify) this.hud.notify(STATION.name + " — Bail deducted: -$" + BAIL, 4500); }
    else if (this.hud) { this.hud.addCash(-BILL); this.hud.subtitle(`Marlowe General. The bill was $${BILL}. They kept your watch.`); }
  }
}
