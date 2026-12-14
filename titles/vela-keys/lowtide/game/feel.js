/* What the game feels like in your hands: turns what's happening into haptics,
   trigger resistance and the light bar, through window.LT_PAD (js/pad.js).

   Driving   the engine's firing pulse (pitch follows the revs), the road under
             the tyres (fine asphalt grain, tar seams, loose sand, pier planks
             thumping at the rate you cross them), kerbs and landings per wheel,
             a clunk on every gear change, wheelspin, tyre scrub in a drift, ABS
             chatter and the rev limiter. Throttle and brake triggers push back;
             wheelspin and the limiter buzz the throttle, ABS the brake, and a gear
             change kicks the throttle.
   On foot   very slight footsteps that change with the ground (a dry tick on
             stone, a hollow knock on wood, a soft shuffle in sand), alternating
             feet, and a thump when you land.
   Weapons   the aim trigger takes up a little, the fire trigger breaks like a sear
             (heavier on the shotgun), goes slack on an empty mag and while
             reloading; every shot kicks.
   Health    hits land on the side they came from, and below a third of your
             health the heartbeat comes through the pad, stronger as it gets
             worse. The light bar runs from tide to gold to coral with your health,
             pulses with the heartbeat, flashes red and blue while you're wanted,
             and the player LEDs count your stars.

   Only the subtle layers are DualSense-only; Xbox and other pads get the big
   events as rumble. */
const clamp = (x, a, b) => (x < a ? a : x > b ? b : x);
const mix = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
const TIDE = [25, 195, 177], GOLD = [255, 211, 110], CORAL = [255, 80, 50], RED = [255, 10, 20], BLUE = [20, 40, 255];
const CAR_LAYERS = ["engine", "road", "spin", "scrub", "abs", "lim"];

export class Feel {
  constructor(o) {
    Object.assign(this, o);   // { world, player, vehicles, life, arsenal, interiors, homeLife, police (getter), sfx }
    this.prevGear = null; this.prevHp = 100; this.prevPh = 0; this.bumpPrev = [0, 0, 0, 0];
    this.plank = 0; this.seam = 6; this.foot = 1; this.t = 0; this.wasAir = false;
    this.wrap(o.sfx);
  }
  get P() { return window.LT_PAD; }

  // the sound effects are where the game already announces its events: feel them too
  wrap(sfx) {
    if (!sfx || sfx.__feel) return; sfx.__feel = true;
    const self = this, tap = (o) => self.P && self.P.tap(o);
    const hook = (k, f) => { const orig = sfx[k]; if (typeof orig !== "function") return; sfx[k] = function () { try { f.apply(null, arguments); } catch (e) { /* never break the sound */ } return orig.apply(this, arguments); }; };
    hook("step", (vol, surface) => {
      if (self.vehicles && self.vehicles.driving) return;
      const v = vol || 0.6, pan = (self.foot = -self.foot) * 0.55;
      if (v > 1.0) { tap({ f: 48, f1: 30, a: clamp(0.18 * v, 0, 0.6), dur: 0.13, type: "noise" }); return; }   // a landing
      if (surface === "wood") { tap({ f: 115, f1: 85, a: 0.11 * v, dur: 0.05, pan, hd: true }); tap({ f: 230, a: 0.035 * v, dur: 0.02, type: "noise", pan, hd: true }); }
      else if (surface === "sand") tap({ f: 60, a: 0.07 * v, dur: 0.08, atk: 0.015, type: "noise", pan, hd: true });
      else { tap({ f: 200, f1: 150, a: 0.075 * v, dur: 0.022, pan, hd: true }); tap({ f: 55, a: 0.045 * v, dur: 0.035, pan, hd: true }); }
    });
    hook("shot", (dist) => {
      const d = dist || 0;
      if (d < 3) { tap({ f: 60, f1: 32, a: 0.85, dur: 0.11, type: "noise" }); tap({ f: 190, a: 0.5, dur: 0.03, type: "click" }); }
      else if (d < 45) tap({ f: 45, a: 0.22 / (1 + d / 7), dur: 0.08, type: "noise", hd: true });
    });
    hook("boom", (dist) => {
      const d = dist || 0;
      if (d < 3) { tap({ f: 42, f1: 22, a: 1, dur: 0.22, type: "noise" }); tap({ f: 150, a: 0.6, dur: 0.04, type: "click" }); }
      else if (d < 60) tap({ f: 38, a: 0.35 / (1 + d / 8), dur: 0.14, type: "noise" });
    });
    hook("explosion", (dist) => { const a = 1 / (1 + (dist || 0) / 12); if (a > 0.05) tap({ f: 34, f1: 18, a, dur: 0.5 + a * 0.6, atk: 0.01, type: "noise" }); });
    hook("crash", (v) => { if (!(v > 0.04)) return; tap({ f: 45, f1: 24, a: clamp(v * 1.2, 0, 1), dur: 0.14 + v * 0.3, type: "noise" }); tap({ f: 120, a: v * 0.55, dur: 0.05, type: "click" }); });
    hook("impact", (kind, dist) => { if ((dist || 0) < 0.5 && kind === "flesh") tap({ f: 70, a: 0.35, dur: 0.06, type: "noise" }); });
    hook("punch", (kind, dist) => { if (!dist) tap({ f: kind === "bat" ? 55 : 80, a: kind === "bat" ? 0.7 : 0.45, dur: 0.07, type: "noise" }); });
    hook("swing", (kind, dist) => { if (!dist) tap({ f: 150, f1: 80, a: 0.1, dur: 0.12, atk: 0.04, type: "noise", hd: true }); });
    hook("reload", () => { tap({ f: 220, a: 0.18, dur: 0.015, type: "click", hd: true }); tap({ f: 160, a: 0.25, dur: 0.02, type: "click", delay: 0.2 }); });
    hook("pump", () => { tap({ f: 90, a: 0.35, dur: 0.05, type: "noise" }); tap({ f: 200, a: 0.2, dur: 0.02, type: "click", delay: 0.12, hd: true }); });
    hook("shellIn", () => tap({ f: 230, a: 0.14, dur: 0.015, type: "click", hd: true }));
    hook("draw", () => tap({ f: 180, a: 0.12, dur: 0.02, type: "click", hd: true }));
    hook("dry", () => tap({ f: 260, a: 0.16, dur: 0.012, type: "click", hd: true }));
    hook("door", () => tap({ f: 50, a: 0.3, dur: 0.09, type: "noise" }));
    hook("glass", () => tap({ f: 420, a: 0.22, dur: 0.12, type: "noise", hd: true }));
    hook("wantedUp", () => { tap({ f: 90, a: 0.3, dur: 0.08 }); tap({ f: 90, a: 0.3, dur: 0.08, delay: 0.15 }); });
    hook("wasted", () => tap({ f: 30, f1: 16, a: 0.8, dur: 1.4, atk: 0.02, type: "noise" }));
    // fast travel: switch beat thump + crisp shutter tick, aerial glide swell, and touchdown impact
    hook("switchHop", (up, k) => {
      const idx = Math.max(0, Math.min(2, k || 0));
      tap({ f: up ? 76 - idx * 6 : 64 + idx * 5, f1: 32, a: 0.42 + idx * 0.1, dur: 0.14, atk: 0.004, type: "noise" });
      tap({ f: 220, a: 0.22, dur: 0.016, type: "click", hd: true });
    });
    hook("glideWhoosh", (dur) => tap({ f: 52, f1: 42, a: 0.14, dur: Math.min(1.8, (dur || 1.4) * 0.75), atk: 0.25, type: "noise", hd: true }));
    hook("switchLand", () => {
      tap({ f: 56, f1: 24, a: 0.72, dur: 0.24, atk: 0.004, type: "noise" });
      tap({ f: 190, a: 0.3, dur: 0.02, type: "click", hd: true });
    });
    // the menus: tiny ticks, DualSense only
    hook("move", () => tap({ f: 210, a: 0.06, dur: 0.012, type: "click", hd: true }));
    hook("tab", () => tap({ f: 180, a: 0.08, dur: 0.015, type: "click", hd: true }));
    hook("select", () => tap({ f: 140, a: 0.14, dur: 0.025, hd: true }));
    hook("back", () => tap({ f: 100, a: 0.1, dur: 0.025, hd: true }));
  }

  surface(x, z) {
    const w = this.world;
    if (w.districtAt && w.districtAt(x, z) === "pier") return "wood";
    return w.heightAt(x, z) < -0.05 ? "sand" : "asphalt";
  }

  update(dt) {
    const P = this.P; if (!P) return;
    this.t += dt;
    const L = this.life, V = this.vehicles, I = this.interiors, H = this.homeLife;
    const dead = !!(L && (L.dead || L.busted)), car = !!(V && V.driving && V.car);
    const ui = !!(I && (I.shopMenu || I.watching)) || !!(H && H.active) || !!(V && V.customsOpen);
    P.frame(dead ? "dead" : ui ? "ui" : car ? "car" : "foot");
    if (car && !dead) this.drive(dt, V.car, V.ctl || {}); else { for (const k of CAR_LAYERS) P.layer(k, 60, 0); this.prevGear = null; }
    if (!car) this.onFoot(dead || ui);
    this.health(dt, dead);
  }

  drive(dt, c, ctl) {
    const P = this.P, sp = Math.hypot(c.vx || 0, c.vz || 0), fwd = (c.vx || 0) * Math.sin(c.a) + (c.vz || 0) * Math.cos(c.a);
    const surf = this.surface(c.x, c.z), wet = this.vehicles.env && this.vehicles.env.wetness || 0, air = (c.airT || 0) > 0.05;
    // the engine: the firing pulse of a four (two a rev), louder on the throttle, rough when it misfires
    const dead = c.stalled || (c.health ?? 100) <= 0;
    P.layer("engine", clamp((c.rpm || 850) / 30, 20, 230), dead ? 0 : 0.03 + 0.07 * (ctl.thr || 0) + (c.miss > 0 ? 0.12 : 0), 0, c.miss > 0 ? "click" : "sine", true);
    // the road
    const k = air ? 0 : 1;
    if (surf === "sand") P.layer("road", 55, k * Math.min(0.35, 0.04 + sp * 0.02), 0, "noise");
    else if (surf === "wood") {
      P.layer("road", 160, k * Math.min(0.05, sp * 0.003), 0, "noise", true);
      this.plank += sp * dt / 0.32;
      if (this.plank >= 1 && !air) { this.plank %= 1; if (sp < 22) P.tap({ f: 95, a: Math.min(0.28, 0.06 + sp * 0.012), dur: 0.03, hd: true }); }
    } else {
      P.layer("road", 140, k * Math.min(0.08, sp * 0.0035) * (1 - 0.35 * wet), 0, "noise", true);
      // tar seams and patches: front axle, then the rear a wheelbase later
      this.seam -= sp * dt;
      if (this.seam <= 0) {
        this.seam = 7 + Math.random() * 14;
        if (sp > 3 && !air) { const a = Math.min(0.22, sp * 0.01); P.tap({ f: 70, a, dur: 0.03, hd: true }); P.tap({ f: 70, a: a * 0.8, dur: 0.03, delay: Math.min(0.4, 2.7 / sp), hd: true }); }
      }
    }
    // kerbs, potholes and landings, felt on the side of the wheel that took them
    const b = c.bump || [0, 0, 0, 0];
    for (let i = 0; i < 4; i++) {
      if (b[i] > this.bumpPrev[i] + 0.12) P.tap({ f: 48, a: Math.min(1, b[i] * 0.8), dur: 0.08, type: "noise", pan: i % 2 ? 0.6 : -0.6 });
      this.bumpPrev[i] = b[i];
    }
    if (this.wasAir && !air) P.tap({ f: 40, f1: 25, a: 0.6, dur: 0.15, type: "noise" });
    this.wasAir = air;
    // gear changes: a clunk, and a kick through the throttle
    if (this.prevGear !== null && c.gear !== this.prevGear && c.gear > 0 && this.prevGear > 0 && Math.abs(fwd) > 1) {
      const up = c.gear > this.prevGear;
      P.tap({ f: up ? 75 : 60, f1: 40, a: up ? 0.38 : 0.3, dur: 0.06 }); P.tap({ f: 210, a: 0.12, dur: 0.012, type: "click", hd: true });
      P.triggerPulse("r", { mode: "vibration", pos: 1, amp: 8, freq: 30, buzz: 0.6 }, 70);
    }
    this.prevGear = c.gear;
    // the tyres: wheelspin, scrub in a slide, ABS
    const spin = clamp(c.spinR || 0, 0, 1), slide = clamp(Math.max(0, (c.slipR || 0) - 0.12) * 2 + (c.drift || 0) * 0.6, 0, 1) * Math.min(1, sp / 8);
    const beta = sp > 3 ? Math.atan2((c.vx || 0) * Math.cos(c.a) - (c.vz || 0) * Math.sin(c.a), Math.abs(fwd) + 0.1) : 0;
    P.layer("spin", 150 + spin * 70, spin * 0.45, 0, "noise");
    P.layer("scrub", 85, slide * 0.32 * (surf === "sand" ? 0.6 : 1), clamp(beta * 1.5, -0.7, 0.7), "noise");
    const abs = (c.abs || 0) > 0.1;
    P.layer("abs", 16, abs ? 0.22 : 0, 0, "click");
    const lim = (c.limiter || 0) > 0;
    P.layer("lim", 24, lim ? 0.16 : 0, 0, "click");
    // the pedals
    // throttle: next to no resistance, then a light wall over the last 30% (PEDAL_WALL in vehicles.js) to push through to floor it.
    // brake: firm and building steadily all the way down, no hard stop at the end
    let R = dead ? { mode: "off" } : { mode: "feedback", zones: [0, 0, 0, 0, 0, 0, 1, 4, 5, 5] }, Lt = { mode: "feedback", zones: [0, 1, 2, 2, 3, 3, 4, 4, 5, 5] };
    if (!dead && spin > 0.15) R = { mode: "vibration", pos: 1, amp: Math.round(2 + spin * 6), freq: 38, buzz: spin * 0.7 };
    else if (!dead && lim) R = { mode: "vibration", pos: 1, amp: 5, freq: 24, buzz: 0.4 };
    if (abs) Lt = { mode: "vibration", pos: 2, amp: 6, freq: 16, buzz: 0.5 };
    P.triggers(Lt, R);
  }

  onFoot(off) {
    const P = this.P, A = this.arsenal, w = A && A.weapon;
    P.fireAt && P.fireAt(0.3);
    if (off || !A) { P.triggers({ mode: "off" }, { mode: "off" }); return; }
    if (!w) { P.triggers({ mode: "off" }, { mode: "off" }); return; }
    if (w.melee) { P.triggers({ mode: "off" }, { mode: "feedback", pos: 3, str: w.blade ? 2 : 3 }); return; }
    const L = { mode: "feedback", pos: 2, str: 1 };   // aim: just a little take-up
    let R;
    if (A.reloading > 0 || w.ammo <= 0) R = { mode: "off" };   // slack: nothing to pull against
    else if (w.id === "shotgun") R = { mode: "weapon", start: 3, end: 7, str: 8 };
    else if (w.id === "pistol") R = { mode: "weapon", start: 4, end: 6, str: 6 };
    else R = { mode: "weapon", start: 4, end: 6, str: 5 };
    // the shot goes off only once the trigger has broken through its resistance (just past the end zone)
    if (R.mode === "weapon" && P.fireAt) P.fireAt((R.end + 0.8) / 10);
    P.triggers(L, R);
  }

  health(dt, dead) {
    const P = this.P, L = this.life; if (!L) return;
    // hits
    if (L.health < this.prevHp - 0.5 && !dead) {
      const drop = this.prevHp - L.health;
      P.tap({ f: 55, f1: 35, a: clamp(0.25 + drop / 40, 0, 1), dur: 0.12 + Math.min(0.2, drop / 200), type: "noise", pan: (Math.random() - 0.5) * 1.2 });
    }
    this.prevHp = L.health;
    // the heartbeat: on the same beat as the screen and the sound, stronger and longer as you weaken
    const low = L.lowHp || 0;
    if (low > 0.02 && !dead) {
      if ((L.beatPh || 0) < this.prevPh) {
        const a = 0.3 + 0.55 * low, d = 0.08 + 0.05 * low;
        P.tap({ f: 50, f1: 36, a, dur: d, atk: 0.008 }); P.tap({ f: 42, f1: 30, a: a * 0.7, dur: d * 1.1, atk: 0.008, delay: 0.18 });
      }
      this.prevPh = L.beatPh || 0;
    } else this.prevPh = 0.99;
    // the light bar
    const pol = this.police, stars = pol ? pol.level | 0 : 0;
    const hp = clamp(L.health / 100, 0, 1);
    let col = hp > 0.6 ? mix(GOLD, TIDE, (hp - 0.6) / 0.4) : mix(CORAL, GOLD, Math.max(0, (hp - 0.25) / 0.35));
    if (low > 0.02) col = mix(col, RED, clamp(0.35 + 0.65 * (L.beat || 0), 0, 1) * low);
    if (stars > 0) { const ph = Math.floor(this.t * (3 + stars)) % 2; col = mix(col, ph ? RED : BLUE, 0.75); }
    if (dead) col = [50, 0, 4];
    const indoors = !!(this.interiors && this.interiors.inside);
    P.light(col[0], col[1], col[2], indoors ? 1 : 0);
    P.leds(stars);
  }
}
