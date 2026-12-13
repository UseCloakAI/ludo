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

const LINES = ["DEAD"];
export const HOSPITAL = HOSPITAL_POS;   // Marlowe General, authored landmark on Salt Street
const BILL = 150, BAIL = 300;

// WebAudio low-health lub-dub heartbeat pulse (respects LT_SET master/sfx volume)
let _hbAC = null;
function playHeartbeat(intensity) {
  try {
    const S = window.LT_SET;
    const vol = S ? ((S.get("master") ?? 100) / 100) * ((S.get("sfx") ?? 100) / 100) : 1;
    if (vol <= 0.01) return;
    const AC = window.AudioContext || window.webkitAudioContext; if (!AC) return;
    if (!_hbAC) _hbAC = new AC();
    if (_hbAC.state === "suspended") _hbAC.resume();
    const ac = _hbAC, t = ac.currentTime;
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

export class Life {
  constructor({ player, world, rig, hud, root, blit, sfx, vehicles }) {
    Object.assign(this, { player, world, rig, hud, root, blit, sfx: sfx || {}, vehicles });
    this.health = 100; this.armor = 0; this.dead = false; this.rag = null; this.t = 0; this.knock = 0; this.timeScale = 1; this.grey = 0; this.iframes = 0;
    this.lowHp = 0; this.beatPh = 0; this.beat = 0; this.travel = null;
    this.el = root.querySelector(".wasted"); this.bar = root.querySelector(".health i");
  }
  addArmor(amt) {
    this.armor = Math.max(0, Math.min(100, this.armor + amt));
    this.sync();
  }
  // amount: health to take. hit: { point, dir (THREE.Vector3), force, cause }
  damage(amount, hit = {}) {
    if (this.dead || this.busted || amount <= 0 || this.iframes > 0) return;
    let hpDmg = amount;
    if (this.armor > 0) {
      const absorb = Math.min(this.armor, amount * 0.8);
      this.armor = Math.max(0, this.armor - absorb);
      hpDmg = Math.max(0, amount - absorb);
    }
    this.health = Math.max(0, this.health - hpDmg); this.sync();
    this.regen = 0;   // being hurt restarts the wait before health creeps back
    if (this.gore && !(this.vehicles && this.vehicles.driving)) this.gore.hit(hit.point || this.player.pos.clone().setY(this.player.pos.y + 1.1), hit.dir || new THREE.Vector3(0, 0, 1), Math.min(2.5, 0.6 + amount / 30));
    if (this.sfx.grunt && this.health > 0) this.sfx.grunt({ female: true, pitch: 1 }, 0);
    if (this.rig) this.rig.shake = Math.max(this.rig.shake || 0, Math.min(1, amount / 40));
    if (this.vehicles && this.vehicles.driving && this.health <= 0) this.vehicles.exit(true);
    if (this.health <= 0) return this.die(hit);
    if ((hit.force || 0) > 5 && !(this.vehicles && this.vehicles.driving)) this.fling(hit, 2.2);   // knocked flat, then up again
  }
  sync() {
    if (this.bar) { this.bar.style.transform = `scaleX(${this.health / 100})`; this.bar.parentElement.classList.toggle("low", this.health < 30); }
    if (this.hud && this.hud.setArmor) this.hud.setArmor(this.armor);
  }
  ragdoll(hit) {
    const P = this.player; if (!P.model) return false;
    P.B = P.B || findBones(P.model); if (!P.B) return false;
    P.model.updateMatrixWorld(true);
    const dir = hit.dir || new THREE.Vector3(0, 0, 1);
    this.rag = new Ragdoll(P.B, this.world, new THREE.Vector3(P.vel.x, 0, P.vel.z), { point: hit.point || P.pos.clone().setY(P.pos.y + 1), dir, force: hit.force || 5 });
    return true;
  }
  fling(hit, secs) { if (this.ragdoll(hit)) { this.knock = secs; this.player.vel.set(0, 0, 0); } }
  die(hit) {
    this.dead = true; this.t = 0;
    if (!this.rag) this.ragdoll(hit);
    if (this.gore) this.gore.pool(() => (this.rag ? this.rag.p[0] : null));
    if (this.sfx.rattle) setTimeout(() => this.sfx.rattle({ female: true, pitch: 1 }, 0), 500);
    this.line = LINES[0];
    if (this.el) { this.el.querySelector("b").textContent = "DEAD"; this.el.classList.add("on"); }
    if (this.sfx.wasted) this.sfx.wasted();
  }
  // arrested: the world slows and drains like a death, ARRESTED, then fast-travels from the arrest spot to the station
  bust() {
    if (this.dead || this.busted) return;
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
      if (this.rag.step(sim)) this.rag.pose();
      const h = this.rag.p[0]; P.pos.set(h.x, Math.max(this.world.heightAt(h.x, h.z), h.y - 0.9), h.z);
    }
    if (this.knock > 0 && !this.dead) {
      this.knock -= dt;
      if (this.knock <= 0) { this.rag = null; P.vel.set(0, 0, 0); P.pos.y = this.world.heightAt(P.pos.x, P.pos.z); }   // up again; the clips take the bones back
    }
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
      if (this.beatPh < prevPh) playHeartbeat(this.lowHp);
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
  respawn() {
    const P = this.player, jail = !!this.busted, at = jail ? STATION : HOSPITAL, H = { x: at.x, z: at.z, yaw: HOSPITAL.yaw };
    // the pavement nearest the door (never inside a wall)
    let best = Infinity; for (const l of this.world.lanes) for (let s = 0; s < l.L; s += 4) { const p = lanePoint(l, s), d = Math.hypot(p.x - at.x, p.z - at.z); if (d < best) { best = d; H.x = p.x; H.z = p.z; } }
    this.busted = false; if (this.el) this.el.classList.remove("busted", "on");
    if (this.vehicles && this.vehicles.driving) this.vehicles.exit(true);
    if (this.onRespawn) this.onRespawn(jail);
    this.dead = false; this.rag = null; this.knock = 0; this.health = 100; this.iframes = 3; this.lowHp = 0; this.beat = 0; this.sync();
    if (P.model) P.model.visible = true;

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
