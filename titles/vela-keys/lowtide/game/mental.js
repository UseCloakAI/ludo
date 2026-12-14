/* Mental State (Honor) System:
   Tracks the player's psychological composure from -100 (Fractured) to +100 (Lucid),
   deliberately difficult to push to extremes so it genuinely reflects sustained behavior.
   Features:
   - Spring-damped on-brand HUD meter, micro-tip notifications, impact SFX on brutal acts
   - Dynamic crime memory, agitation, passive composure recovery, and spree tracking
   - Horror that builds slowly instead of firing constantly. A "dread" level eases up with how far gone
     you are, the dark, and bodies nearby, and darkens the screen edges. A director spaces out rare events
     (one at a time, with a long quiet gap after each):
       the watcher: a tall still figure far off (30–60 m), placed out of view so it's simply there when you
         turn; it never moves; look away and it's gone; deep down it can come back closer
       pssst: a whisper in one ear trying to get your attention
       footsteps: a few steps that follow yours and stop a beat after you do
       a voice: at Fractured only, a quiet line about what you did
   - Cheap: one pooled silhouette (8 meshes), a line-of-sight ray every 0.3 s while it stands, no per-frame DOM writes */
import * as THREE from "three";
import { UtilityScorer, Curves, clamp01 } from "../lge/ai.js?v=dev";
import { lanePoint } from "./world.js?v=dev";

const _hitRes = { t: 1, n: null, box: null };
const _qPt = { x: 0, z: 0 };

const STORAGE_KEY = "lowtide_mental";
const MEM_KEY = "lowtide_mental_mem";

const TIERS = [
  { min: 60,   label: "Lucid",     color: "#5eead4", accent: "rgba(94,234,212,.55)" },
  { min: 20,   label: "Composed",  color: "#9fd8d2", accent: "rgba(159,216,210,.45)" },
  { min: -19,  label: "Steady",    color: "#e6dfd3", accent: "rgba(230,223,211,.35)" },
  { min: -49,  label: "Frayed",    color: "#e09f56", accent: "rgba(224,159,86,.45)" },
  { min: -79,  label: "Unstable",  color: "#d94a4a", accent: "rgba(217,74,74,.55)" },
  { min: -100, label: "Fractured", color: "#b51824", accent: "rgba(181,24,36,.75)" }
];

const LINES_PARANOIA = [
  "Behind you.",
  "Did you hear that?",
  "Someone is watching.",
  "Turn around.",
  "Do not look back.",
  "You are not alone."
];

const LINES_INNOCENT = [
  "Why did you do it?",
  "I did not even know you.",
  "You did not have to shoot.",
  "Look at what you did.",
  "I had nowhere to run.",
  "We were just walking home."
];

const LINES_GORE = [
  "Put me back together.",
  "Where are my hands?",
  "You kept cutting.",
  "It still hurts.",
  "I cannot feel my face."
];

const LINES_STOWED = [
  "Let me out of the trunk.",
  "It is so dark in here.",
  "Do not close the lid.",
  "I can still breathe."
];

const LINES_HELPLESS = [
  "I was already down.",
  "My hands were up.",
  "You looked right at me.",
  "I begged you to stop."
];

const LINES_ROADKILL = [
  "You did not even brake.",
  "Under the wheels.",
  "You never looked back."
];

const LINES_FRACTURED = [
  "They all know what you are.",
  "Your hands will not come clean.",
  "Do it again.",
  "We are still right behind you.",
  "Nobody is coming to save them.",
  "Listen to them."
];

const pick = (arr) => arr[(Math.random() * arr.length) | 0];

// Context-aware Utility AI for the Horror Director (isolation, night, stillness, dread depth)
const DIRECTOR_SCORER = new UtilityScorer([
  {
    name: "watcher", weight: 1.15,
    considerations: [
      { input: (c) => (c.watcherReady ? 1 : 0) },
      { input: (c) => c.depth, curve: (x) => Curves.linear(x, 0.9, 0.08) },
      { input: (c) => 0.4 + 0.6 * c.isolation },
      { input: (c) => 0.55 + 0.45 * c.night }
    ]
  },
  {
    name: "psst", weight: 1.0,
    considerations: [
      { input: (c) => (c.psstReady ? 1 : 0) },
      { input: (c) => c.depth, curve: (x) => Curves.linear(x, 0.85, 0.15) },
      { input: (c) => 0.45 + 0.55 * c.stillness }
    ]
  },
  {
    name: "follow", weight: 1.05,
    considerations: [
      { input: (c) => (c.followReady ? 1 : 0) },
      { input: (c) => c.depth, curve: (x) => Curves.linear(x, 0.8, 0.2) },
      { input: (c) => 0.35 + 0.65 * c.isolation },
      { input: (c) => 0.45 + 0.55 * c.night }
    ]
  },
  {
    name: "voice", weight: 1.1,
    considerations: [
      { input: (c) => (c.voiceReady ? 1 : 0) },
      { input: (c) => c.depth, curve: (x) => Curves.poly(x, 1.6) },
      { input: (c) => 0.5 + 0.5 * c.isolation }
    ]
  }
]);

export function mentalTier(score) {
  for (const t of TIERS) if (score >= t.min) return t;
  return TIERS[TIERS.length - 1];
}

export class MentalState {
  constructor({ root, hud, sfx, rig, scene, world, player, camera, voice, peds, canvas } = {}) {
    this.root = root; this.hud = hud; this.sfx = sfx || {}; this.rig = rig;
    this.scene = scene || null; this.world = world || null; this.player = player || null;
    this.camera = camera || null; this.voice = voice || null; this.peds = peds || null;
    this.canvas = canvas || null;

    this.score = 0;
    try {
      const saved = parseFloat(localStorage.getItem(STORAGE_KEY));
      if (Number.isFinite(saved)) this.score = Math.max(-100, Math.min(100, saved));
    } catch (e) { /* private mode */ }

    this.mem = { innocents: 0, decaps: 0, dismembers: 0, stowed: 0, helpless: 0, roadkills: 0, headshots: 0, last: {} };
    try {
      const m = JSON.parse(localStorage.getItem(MEM_KEY) || "null");
      if (m && typeof m === "object") Object.assign(this.mem, m);
      if (!this.mem.last || typeof this.mem.last !== "object") this.mem.last = {};
    } catch (e) { /* */ }

    this.shown = this.score;
    this.vel = 0;
    this.hideT = 0;
    this._meterActive = false;
    this._bumpT = 0;
    this._dreadPulseT = 0;
    this._saveDirty = false;
    this._saveT = 0;

    // Dynamic streak & agitation state (sim-time based so pausing never breaks streaks/cooldowns)
    this.headStreak = 0;
    this.lastHeadAt = -99;
    this.lastHeadPd = null;
    this.killSpree = 0;
    this.lastKillAt = -99;
    this.lastGorePd = null;
    this.lastGoreAt = -99;
    this.lastSoundAt = -99;
    this.lastViolenceAt = -99;
    this.agitation = 0;        // 0..1 temporary spike after violent acts
    this.calmAccum = 0;        // seconds of uninterrupted calm for slow passive steadying
    this.tipped = false;

    // Horror director & visual state
    this._t = 0;
    this._night = 0;
    this.dread = 0;            // 0..1, slow: what the screen edges and the odds of an event follow
    this._grace = 75;          // nothing in the first minute or so of a session
    this._gap = 0;             // quiet time left after the last event, before any other can happen
    this._cd = { watcher: 150 + Math.random() * 90, psst: 220 + Math.random() * 140, follow: 300 + Math.random() * 160, voice: 360 + Math.random() * 200 };
    this._next = null;         // a watcher coming back closer
    this._later = null;        // one delayed beat (a whisper after the last watcher)
    this._lastLine = "";
    this._vig = -1;            // last vignette opacity written (writes only on change)
    this._deadT = 0; this._nearDead = false; this._isolated = 0.5;
    this._fig = null;          // lazily built watcher silhouette
    this._follow = null;       // footsteps following yours
    this._vFwd = new THREE.Vector3();
    this._vA = new THREE.Vector3();
    this._vB = new THREE.Vector3();
    this._dirCtx = { watcherReady: false, psstReady: false, followReady: false, voiceReady: false, depth: 0, isolation: 0.5, night: 0, stillness: 0.5 };
    if (this.canvas && this.canvas.style.filter) this.canvas.style.filter = "";

    if (typeof window !== "undefined" && window.addEventListener) {
      window.addEventListener("pagehide", () => this._flushSave());
    }
    this._buildDom();
  }

  _buildDom() {
    if (!this.root) return;
    // Persistent psychological vignette (activates only at deep negative mental states)
    const psyche = document.createElement("div");
    psyche.className = "mental-psyche";
    psyche.setAttribute("aria-hidden", "true");
    this.root.appendChild(psyche);
    this.psycheEl = psyche;

    // Dread edge vignette pulse (for severe/extreme acts)
    const dread = document.createElement("div");
    dread.className = "mental-dread";
    dread.setAttribute("aria-hidden", "true");
    this.root.appendChild(dread);
    this.dreadEl = dread;

    // On-brand top-right HUD widget placed right near the cash counter (.hud-tr)
    const tr = this.root.querySelector(".hud-tr") || this.root;
    const wrap = document.createElement("div");
    wrap.className = "mental-hud";
    wrap.setAttribute("aria-live", "polite");
    wrap.innerHTML =
      '<div class="mental-head">' +
        '<span class="mental-delta"></span>' +
        '<b class="mental-tier">Steady</b>' +
      '</div>' +
      '<div class="mental-bar">' +
        '<i class="mental-fill-low"></i>' +
        '<i class="mental-fill-high"></i>' +
        '<i class="mental-ticks"></i>' +
        '<i class="mental-mid"></i>' +
        '<i class="mental-trail"></i>' +
        '<i class="mental-pin"></i>' +
      '</div>' +
      '<div class="mental-note"></div>';
    const cashWrap = tr.querySelector(".cash-wrap");
    if (cashWrap && cashWrap.nextSibling) tr.insertBefore(wrap, cashWrap.nextSibling);
    else tr.appendChild(wrap);
    this.el = wrap;
    this.noteEl = wrap.querySelector(".mental-note");
    this.trailEl = wrap.querySelector(".mental-trail");
    this.pinEl = wrap.querySelector(".mental-pin");
    this.fillLowEl = wrap.querySelector(".mental-fill-low");
    this.fillHighEl = wrap.querySelector(".mental-fill-high");
    this.tierEl = wrap.querySelector(".mental-tier");
    this.deltaEl = wrap.querySelector(".mental-delta");
    this._placePin(this.score);
  }

  _save() {
    this._saveDirty = true;
  }
  _flushSave() {
    if (!this._saveDirty) return;
    this._saveDirty = false;
    this._saveT = 0;
    try {
      localStorage.setItem(STORAGE_KEY, this.score.toFixed(2));
      localStorage.setItem(MEM_KEY, JSON.stringify(this.mem));
    } catch (e) { /* */ }
  }

  _placePin(val) {
    if (!this.pinEl) return;
    const pct = ((val + 100) / 200) * 100;
    this.pinEl.style.left = pct.toFixed(3) + "%";
    if (this.fillLowEl) {
      const w = val < 0 ? Math.min(50, (-val / 100) * 50) : 0;
      this.fillLowEl.style.width = w.toFixed(3) + "%";
    }
    if (this.fillHighEl) {
      const w = val > 0 ? Math.min(50, (val / 100) * 50) : 0;
      this.fillHighEl.style.width = w.toFixed(3) + "%";
    }
  }

  // Shared social aura (-1 fractured/unhinged .. +1 lucid/composed) read by peds, police, streetlife, gunpoint, homelife
  getSocialAura() {
    const base = Math.max(-1, Math.min(1, this.score / 100));
    return Math.max(-1, Math.min(1, base - this.agitation * 0.25));
  }

  // Sleeping / genuine calm at home clears agitation, gently steadies composure, and settles old crime memory
  rest(calmBonus = 1.6) {
    this.agitation = 0;
    this.calmAccum = 0;
    if (this.score < 20) this.shift(calmBonus, { reason: "Rested — mind steadied", severity: 1, silent: false });
    // Gentle reform decay on old memory counts when living steadily
    if (this.score > -20 && this.mem) {
      for (const k of ["innocents", "roadkills", "helpless", "stowed"]) {
        if (this.mem[k] > 0) this.mem[k] = Math.max(0, this.mem[k] - 1);
      }
      this._save();
    }
    this._flushSave();
  }

  getState() {
    const tier = mentalTier(this.score);
    return {
      score: Math.round(this.score),
      raw: this.score,
      aura: this.getSocialAura(),
      label: tier.label,
      color: tier.color,
      pct: Math.max(0, Math.min(100, Math.round(((this.score + 100) / 200) * 100)))
    };
  }

  // apply a mental state shift with progressive extremity resistance, animation, and escalating horror SFX
  shift(delta, { reason = "", severity = 0, silent = false } = {}) {
    if (!delta) return;
    const prev = this.score;
    const extremity = Math.abs(this.score) / 100;
    const sameSide = (delta > 0 && this.score > 0) || (delta < 0 && this.score < 0);
    // Stronger resistance as you push deeper into either extreme so reaching Unstable/Fractured or Lucid takes sustained play
    const resist = sameSide ? Math.max(0.24, 1 - 0.72 * extremity * extremity) : 1;
    const scaled = delta * resist;
    this.score = Math.max(-100, Math.min(100, this.score + scaled));
    this._save();

    const isNeg = delta < 0;
    const nowSec = this._t;
    if (isNeg) {
      this.lastViolenceAt = nowSec;
      this.calmAccum = 0;
      this.agitation = Math.min(1, this.agitation + 0.14 + (severity || 1) * 0.11);
    } else {
      this.agitation = Math.max(0, this.agitation - 0.22);
    }

    if (silent) {
      this.shown = this.score;
      this._placePin(this.score);
      return;
    }

    const tier = mentalTier(this.score);

    // One-time subtle tip explaining the system
    if (!this.tipped && this.hud && this.hud.tipOnce) {
      this.tipped = true;
      this.hud.tipOnce("mental", "Your Mental State shifts with how you handle people. Restraint steadies it; brutality fractures it.");
    }

    // Audio impact (throttled slightly on rapid multi-pellet hits so screeches don't stack harshly)
    if (this.sfx && this.sfx.mental && (nowSec - this.lastSoundAt > (severity >= 3 ? 0.55 : 0.25))) {
      this.lastSoundAt = nowSec;
      this.sfx.mental(delta, severity, this.score);
    }

    // Physical/camera impact on the worst acts only
    if (isNeg && severity >= 4 && this.rig) {
      this.rig.shake = Math.max(this.rig.shake || 0, 0.3);
    }

    // Dread edge vignette pulse (no synchronous layout reflow; toggled cleanly by sim timer)
    if (isNeg && severity >= 4 && this.dreadEl) {
      this.dreadEl.classList.add("pulse");
      this._dreadPulseT = 0.85;
    }

    if (!this.el) return;
    this.el.classList.remove("pos", "neg", "sev3", "sev4");
    this.el.classList.add("on", "bump", isNeg ? "neg" : "pos");
    this._bumpT = 0.22;
    if (isNeg && severity >= 3) this.el.classList.add("sev3");
    if (isNeg && severity >= 4) this.el.classList.add("sev4");
    this.el.style.setProperty("--m-col", tier.color);
    this.el.style.setProperty("--m-glow", tier.accent);

    if (this.noteEl) this.noteEl.textContent = reason;
    if (this.tierEl) { this.tierEl.textContent = tier.label; this.tierEl.style.color = tier.color; }
    if (this.deltaEl) {
      const arrows = Math.min(3, Math.max(1, severity || 1));
      this.deltaEl.textContent = isNeg ? "\u25BC".repeat(arrows) : "\u25B2";
      this.deltaEl.style.color = isNeg ? "#FF6B6B" : "#7CE3A1";
    }

    // Sharp delta sweep bar spanning from previous value to target value
    if (this.trailEl) {
      const p0 = ((prev + 100) / 200) * 100;
      const p1 = ((this.score + 100) / 200) * 100;
      this.trailEl.style.left = Math.min(p0, p1).toFixed(3) + "%";
      this.trailEl.style.width = Math.max(1.4, Math.abs(p1 - p0)).toFixed(3) + "%";
      this.trailEl.style.opacity = "1";
    }

    this.hideT = severity >= 3 ? 4.8 : 3.8;
    this._meterActive = true;
  }

  _stepMeter(dt) {
    if (this._bumpT > 0) {
      this._bumpT -= dt;
      if (this._bumpT <= 0 && this.el) this.el.classList.remove("bump");
    }
    if (this._dreadPulseT > 0) {
      this._dreadPulseT -= dt;
      if (this._dreadPulseT <= 0 && this.dreadEl) this.dreadEl.classList.remove("pulse", "extreme");
    }
    if (!this._meterActive) return;
    const step = Math.min(0.05, Math.max(0.001, dt));
    // Critically-damped spring toward target score
    const diff = this.score - this.shown;
    this.vel += diff * 120 * step;
    this.vel *= Math.exp(-15 * step);
    this.shown += this.vel * step;
    if (Math.abs(diff) < 0.04 && Math.abs(this.vel) < 0.04) { this.shown = this.score; this.vel = 0; }
    this._placePin(this.shown);

    // Fade trail smoothly once pin catches up
    if (this.trailEl && Math.abs(diff) < 0.8) {
      const op = Math.max(0, (parseFloat(this.trailEl.style.opacity) || 0) - step * 1.6);
      this.trailEl.style.opacity = op.toFixed(3);
    }

    this.hideT -= step;
    if (this.hideT <= 0 && Math.abs(diff) < 0.1) {
      this._meterActive = false;
      if (this.el) this.el.classList.remove("on", "sev3", "sev4");
    }
  }

  /* ---- gameplay event hooks ---- */
  recordDisable(pd, kind) {
    if (!pd || pd.mentalCounted) return;
    pd.mentalCounted = true;
    this.shift(1.5, { reason: kind === "ko" ? "Restraint — knocked out, not killed" : "Restraint — disabled non-lethally", severity: 1 });
  }

  recordDefuse(pd) {
    if (!pd || pd.mentalDefused) return;
    pd.mentalDefused = true;
    this.shift(1.8, { reason: "De-escalated — talked them down", severity: 1 });
  }

  recordCharity(reason = "Kindness — helped someone on the street") {
    this.shift(2.0, { reason, severity: 1 });
  }

  recordHeadshot(pd) {
    const now = this._t;
    if (now - this.lastHeadAt > 24) this.headStreak = 0;
    this.lastHeadAt = now;
    this.lastHeadPd = pd || null;
    this.headStreak++;
    this.mem.headshots++;
    if (this.headStreak === 3) {
      this.shift(-3.0, { reason: "Cold precision — 3 headshots in a row", severity: 1 });
    } else if (this.headStreak >= 4) {
      this.shift(-2.5, { reason: `Unflinching — ${this.headStreak}x headshot streak`, severity: 2 });
    }
  }

  recordGore(pd, kind, hackCount = 1) {
    this.lastGorePd = pd || null;
    this.lastGoreAt = this._t;
    this.mem.last.gore = Date.now();
    if (kind === "shotgun_decap") {
      this.mem.decaps++;
      this.shift(-6.5, { reason: "Brutal — head blown clean off", severity: 3 });
    } else if (kind === "blade_decap") {
      this.mem.decaps++;
      this.shift(-5.8, { reason: "Vicious — decapitation", severity: 3 });
    } else if (kind === "torso_bisect") {
      this.mem.dismembers++;
      this.shift(-9.5, { reason: "Unhinged — body cleaved in two", severity: 4 });
    } else if (kind === "limb_sever") {
      this.mem.dismembers++;
      if (hackCount <= 1) this.shift(-3.5, { reason: "Cruel — limb severed", severity: 2 });
      else if (hackCount === 2) this.shift(-7.0, { reason: "Butchery — dismembering a body", severity: 3 });
      else this.shift(-10.5, { reason: "Sadistic — hacking a body to pieces", severity: 4 });
    } else if (kind === "corpse_hack") {
      this.mem.dismembers++;
      if (hackCount >= 2) this.shift(-8.5, { reason: "Deranged — mutilating the remains", severity: 4 });
    }
  }

  recordKill(pd, { hostile = false, helpless = false, car = false } = {}) {
    if (!pd) return;
    const now = this._t;
    if (now - this.lastKillAt > 30) this.killSpree = 0;

    if (!hostile) {
      this.killSpree++;
      this.lastKillAt = now;
      this.mem.innocents++;
      this.mem.last.innocents = Date.now();
      if (car) { this.mem.roadkills++; this.mem.last.roadkills = Date.now(); }
    }
    if (helpless) { this.mem.helpless++; this.mem.last.helpless = Date.now(); }

    // Keep spree & memory updated without overwriting a simultaneous severe gore ding
    if (this.lastGorePd === pd && now - this.lastGoreAt < 0.2) { this._save(); return; }

    // Avoid double-popping on a 3x headshot streak unless the spree has escalated to Massacre+
    if (this.lastHeadPd === pd && now - this.lastHeadAt < 0.25 && this.headStreak >= 3 && this.killSpree < 4) {
      this._save();
      return;
    }

    if (!hostile && this.killSpree >= 5) {
      this.shift(-6.2, { reason: `Rampage — ${this.killSpree} innocents slaughtered`, severity: 4 });
      return;
    }
    if (!hostile && this.killSpree === 4) {
      this.shift(-4.8, { reason: "Massacre — 4 innocents dead", severity: 3 });
      return;
    }
    if (helpless) {
      this.shift(-3.8, { reason: "Merciless — executed the helpless", severity: 2 });
      return;
    }
    if (!hostile) {
      if (this.killSpree === 1) {
        this.shift(-1.4, { reason: car ? "Reckless — ran down an innocent" : "Cold — killed an innocent", severity: 1 });
      } else if (this.killSpree === 2) {
        this.shift(-2.0, { reason: car ? "Callous — vehicular slaughter" : "Ruthless — unprovoked killing", severity: 1 });
      } else if (this.killSpree === 3) {
        this.shift(-3.2, { reason: "Killing spree — 3 innocents dead", severity: 2 });
      }
    }
  }

  recordStow(kind) {
    this.mem.stowed++;
    this.mem.last.stowed = Date.now();
    if (kind === "body") this.shift(-1.2, { reason: "Calculated — body stowed in trunk", severity: 1 });
    else if (kind === "part") this.shift(-0.8, { reason: "Cold — remains stowed in trunk", severity: 1 });
  }

  /* ---- frame update: spring meter, debounced save, dread, and utility-scored horror director ---- */
  update(dt, { indoors = false, paused = false, inCar = false, night = 0, swimming = false } = {}) {
    if (!dt || dt <= 0) return;
    this._stepMeter(dt);
    if (this._saveDirty) {
      this._saveT += dt;
      if (this._saveT >= 5) this._flushSave();
    }
    if (paused) {
      if (this.psycheEl && this._vig !== 0) { this._vig = 0; this.psycheEl.style.opacity = "0"; }
      this._hideFig(); this._follow = null;
      return;
    }

    this._t += dt;
    this._night = night;

    // 1. Decay temporary agitation and allow very slow passive steadying after long calm periods
    this.agitation = Math.max(0, this.agitation - dt * 0.028);
    if (this._t - this.lastViolenceAt > 50 && this.score < -18) {
      this.calmAccum += dt;
      if (this.calmAccum >= 28) {
        this.calmAccum = 0;
        this.shift(0.35, { silent: true });
      }
    }

    // 2. How far gone (0 above -30, 1 at -100), and dread, which follows it slowly
    const depth = clamp01((-this.score - 30) / 70);
    this._deadT -= dt;
    if (this._deadT <= 0) {
      this._deadT = 2;
      this._scanEnv(depth > 0);
    }
    let target = depth > 0 ? depth * (0.5 + 0.3 * night + (this._nearDead ? 0.15 : 0)) + this.agitation * 0.12 * depth : 0;
    if (this._fig && this._fig.active && this._fig.noticed) target += 0.12;
    target = Math.min(1, target);
    this.dread += (target - this.dread) * Math.min(1, dt * (target > this.dread ? 0.05 : 0.025));

    // 3. The screen edges darken with it. No pulsing, and the style is only written when the value moves
    if (this.psycheEl) {
      const v = Math.round(Math.min(0.5, this.dread * 0.55) * 50) / 50;
      if (v !== this._vig) { this._vig = v; this.psycheEl.style.opacity = String(v); }
    }

    const outside = !indoors && !inCar && !swimming;
    if (this._fig && this._fig.active) this._updateFig(dt, !outside);
    this._tickFollow(dt);
    if (this._later) { this._later.t -= dt; if (this._later.t <= 0) { const fn = this._later.fn; this._later = null; fn(); } }

    // 4. Context-aware Utility Horror Director
    if (depth <= 0) { this._next = null; return; }
    if (this._grace > 0) { this._grace -= dt; return; }
    // a watcher you looked away from, standing closer this time
    if (this._next) {
      const n = this._next;
      n.t -= dt;
      if (n.t <= 0) {
        if (outside && !(this._fig && this._fig.active) && this._spawnFig(n.depth, n)) this._next = null;
        else if (++n.tries > 12) this._next = null;
        else n.t = 2.5;
      }
      return;
    }
    const rate = (0.6 + depth * 0.9) * (0.75 + 0.6 * night) * (1 + this.agitation * 0.3);
    for (const k in this._cd) this._cd[k] = Math.max(0, this._cd[k] - dt * rate);
    if (this._gap > 0) { this._gap -= dt; return; }
    if ((this._fig && this._fig.active) || this._follow || this._later) return;

    const spd = (this.player && this.player.speed) || 0;
    const dctx = this._dirCtx;
    dctx.watcherReady = this._cd.watcher <= 0 && outside && this.score <= -35;
    dctx.psstReady = this._cd.psst <= 0 && this.score <= -45 && !inCar;
    dctx.followReady = this._cd.follow <= 0 && this.score <= -55 && !inCar && !swimming && spd > 0.8;
    dctx.voiceReady = this._cd.voice <= 0 && this.score <= -70;
    if (!dctx.watcherReady && !dctx.psstReady && !dctx.followReady && !dctx.voiceReady) return;
    dctx.depth = depth;
    dctx.isolation = this._isolated;
    dctx.night = night;
    dctx.stillness = clamp01(1 - spd / 3.5);

    const best = DIRECTOR_SCORER.evaluate(dctx);
    let fired = best && best.score > 0 ? best.name : null;
    if (fired === "watcher" && !this._spawnFig(depth, null)) { this._cd.watcher = 5; fired = null; }
    else if (fired === "psst") this._psst(depth);
    else if (fired === "follow") this._startFollow(depth);
    else if (fired === "voice") this._whisper(depth, null);
    if (fired) this._after(fired, depth);
  }

  // the next of the same kind waits a long time; any kind waits for the quiet gap
  _after(kind, depth) {
    const b = { watcher: [360, 190], psst: [600, 320], follow: [520, 260], voice: [600, 300] }[kind];
    this._cd[kind] = (b[0] + (b[1] - b[0]) * depth) * (0.75 + Math.random() * 0.5);
    this._gap = 110 + Math.random() * 60 - depth * 30;
  }

  // debug menu: fire one now (as if at least Unstable)
  debugEvent(kind) {
    const depth = Math.max(0.6, clamp01((-this.score - 30) / 70));
    this._grace = 0;
    if (kind === "watcher") { this._hideFig(); return this._spawnFig(depth, null); }
    if (kind === "psst") return this._psst(depth);
    if (kind === "footsteps") return this._startFollow(depth);
    if (kind === "voice") return this._whisper(depth, null);
  }

  _scanEnv(checkCorpse) {
    this._nearDead = false;
    if (!this.peds || !this.peds.peds || !this.player) { this._isolated = 0.7; return; }
    const px = this.player.pos.x, pz = this.player.pos.z, list = this.peds.peds;
    let liveNear = 0;
    for (let i = 0; i < list.length; i++) {
      const pd = list[i];
      if (!pd || pd.stowedIn || pd.inCar) continue;
      if (pd.dead) {
        if (!checkCorpse || this._nearDead) continue;
        const g = pd.rag ? pd.rag.p[0] : pd.h && pd.h.group && pd.h.group.position;
        if (!g) continue;
        const dx = g.x - px, dz = g.z - pz;
        if (dx * dx + dz * dz < 100) this._nearDead = true;
      } else if (!pd.incap && !pd.ko && pd.h && pd.h.group && pd.h.group.visible) {
        const g = pd.h.group.position;
        const dx = g.x - px, dz = g.z - pz;
        if (dx * dx + dz * dz < 225) liveNear++;   // within 15 m
      }
    }
    this._isolated = liveNear === 0 ? 1 : liveNear === 1 ? 0.55 : 0.15;
  }

  _pickHallucinationLine() {
    const pool = [...LINES_PARANOIA];
    const now = Date.now(), last = this.mem.last || {};
    const addWeighted = (count, ts, lines) => {
      if (count <= 0) return;
      pool.push(...lines);
      // Recent atrocities (< 15 min) weigh twice as heavily in the player's mind
      if (ts && now - ts < 900000) pool.push(...lines);
    };
    addWeighted(this.mem.innocents, last.innocents, LINES_INNOCENT);
    addWeighted(this.mem.dismembers + this.mem.decaps, last.gore, LINES_GORE);
    addWeighted(this.mem.stowed, last.stowed, LINES_STOWED);
    addWeighted(this.mem.helpless, last.helpless, LINES_HELPLESS);
    addWeighted(this.mem.roadkills, last.roadkills, LINES_ROADKILL);
    if (this.score <= -78) pool.push(...LINES_FRACTURED);
    let line = pick(pool);
    if (line === this._lastLine && pool.length > 1) line = pick(pool);
    this._lastLine = line;
    return line;
  }

  /* ---- pssst ---- */
  _psst(depth) {
    if (!this.sfx.psst) return;
    const side = Math.random() < 0.5 ? -1 : 1;
    this.sfx.psst(side * (0.7 + Math.random() * 0.25), 0.55 + depth * 0.35, depth > 0.6 && Math.random() < 0.35);
  }

  /* ---- a quiet voice (Fractured only, or the debug menu) ---- */
  _whisper(depth, pan) {
    if (!this.voice || !this.voice.speakHallucination) return;
    const p = typeof pan === "number" ? pan : (Math.random() < 0.5 ? -1 : 1) * (0.6 + Math.random() * 0.3);
    this.voice.speakHallucination(this._pickHallucinationLine(), { depth, pan: p, vol: 0.55 + depth * 0.2 });
  }

  /* ---- footsteps that follow yours ---- */
  _startFollow(depth) {
    this._follow = { left: 5 + ((Math.random() * 5) | 0), q: [], quietT: 0, tail: false, pan: (Math.random() - 0.5) * 0.5, vol: 0.5 + depth * 0.4 };
  }
  // main.js calls this on each of your footsteps
  onStep() {
    const f = this._follow;
    if (!f) return;
    f.quietT = 0;
    if (f.left > 0) { f.left--; f.q.push(0.16 + Math.random() * 0.1); }
  }
  _tickFollow(dt) {
    const f = this._follow;
    if (!f) return;
    for (let i = f.q.length - 1; i >= 0; i--) {
      f.q[i] -= dt;
      if (f.q[i] <= 0) { f.q.splice(i, 1); if (this.sfx.ghostStep) this.sfx.ghostStep(f.vol, f.pan); }
    }
    f.quietT += dt;
    // you stopped: it takes one more step a beat later, then nothing
    if (f.quietT > 0.7 && !f.tail) { f.tail = true; f.left = 0; f.q.push(0.45); }
    if ((f.left <= 0 && !f.q.length && f.quietT > 0.5) || f.quietT > 5) this._follow = null;
  }

  /* ---- the watcher: one pooled silhouette ---- */
  _ensureFig() {
    if (this._fig || !this.scene) return this._fig;
    const g = new THREE.Group();
    g.visible = false;
    const mat = new THREE.MeshBasicMaterial({ color: 0x070709, transparent: true, opacity: 1, depthWrite: false, fog: true });
    const eyeMat = new THREE.MeshBasicMaterial({ color: 0xc9d2d8, transparent: true, opacity: 0, depthWrite: false, fog: false });
    const box = (w, h, d, x, y, z) => { const b = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat); b.position.set(x, y, z); g.add(b); return b; };
    // a little too tall and too thin, arms hanging past the hips, head forward and tipped
    box(0.36, 0.86, 0.2, 0, 1.36, 0);           // torso
    box(0.13, 1.0, 0.14, -0.1, 0.5, 0);         // legs
    box(0.13, 1.0, 0.14, 0.1, 0.5, 0);
    box(0.085, 1.12, 0.09, -0.25, 1.16, 0.02);  // arms
    box(0.085, 1.12, 0.09, 0.25, 1.16, 0.02);
    const head = new THREE.Group();
    head.position.set(0, 1.93, 0.05);
    head.add(new THREE.Mesh(new THREE.BoxGeometry(0.21, 0.27, 0.22), mat));
    const eL = new THREE.Mesh(new THREE.PlaneGeometry(0.03, 0.014), eyeMat), eR = new THREE.Mesh(eL.geometry, eyeMat);
    eL.position.set(-0.05, 0.02, 0.115); eR.position.set(0.05, 0.02, 0.115);
    head.add(eL, eR);
    g.add(head);
    this.scene.add(g);
    this._fig = {
      group: g, head, mat, eyeMat, active: false, x: 0, y: 0, z: 0,
      retreatX: 0, retreatZ: 0,
      life: 0, seenT: 0, awayT: 0, noticed: false, los: false, losT: 0, fade: -1, eyes: 0, depth: 0.5, chain: 0
    };
    return this._fig;
  }

  _hideFig() {
    if (!this._fig) return;
    this._fig.active = false;
    this._fig.group.visible = false;
  }

  _inView(x, y, z) {
    const v = this._vA.set(x, y + 1.2, z).project(this.camera);
    return v.z > -1 && v.z < 1 && Math.abs(v.x) < 1.02 && Math.abs(v.y) < 1.05;
  }

  // nothing solid between the camera and its chest
  _clear(x, y, z) {
    this.camera.getWorldPosition(this._vB);
    this._vA.set(x, y + 1.5, z);
    return this.world.grid.hitInto(this._vB, this._vA, false, _hitRes).t >= 0.98;
  }

  // Prefer sidewalk building-side corners / alley mouths instead of standing in open traffic lanes
  _pickArchitecturalSpot(px, pz, camA, depth, from) {
    const lanes = this.world.lanes;
    if (!from && lanes && lanes.length) {
      let best = null, bestScore = -1;
      for (let t = 0; t < 10; t++) {
        const l = lanes[(Math.random() * lanes.length) | 0];
        if (!l || l.L < 4) continue;
        // Prefer lane ends (street corners / alley mouths)
        const s = Math.random() < 0.7 ? (Math.random() < 0.5 ? 1.2 : Math.max(0, l.L - 1.2)) : Math.random() * l.L;
        const p = lanePoint(l, s);
        const x = p.x + p.ox * 1.05, z = p.z + p.oz * 1.05;
        const dx = x - px, dz = z - pz, dist = Math.hypot(dx, dz);
        if (dist < 24 || dist > 58) continue;
        // Must be behind or to the side of the camera
        const ang = Math.atan2(dx, dz);
        const dAng = Math.abs(Math.atan2(Math.sin(ang - camA), Math.cos(ang - camA)));
        if (dAng < 1.05) continue;
        if (this.world.waterAt && this.world.waterAt(x, z)) continue;
        const y = this.world.heightAt ? this.world.heightAt(x, z) : this.player.pos.y;
        if (Math.abs(y - this.player.pos.y) > 6) continue;
        _qPt.x = x; _qPt.z = z;
        this.world.grid.resolve(_qPt, 0.35, y + 0.5, 2.0);
        if (Math.hypot(_qPt.x - x, _qPt.z - z) > 0.12) continue;
        if (this._inView(x, y, z) || !this._clear(x, y, z)) continue;
        const score = 1 - Math.abs(dist - (38 - depth * 6)) / 30;
        if (score > bestScore) { bestScore = score; best = { x, y, z, rx: p.ox, rz: p.oz }; }
      }
      if (best) return best;
    }
    // Fallback radial placement (used for closer follow-up chains or open areas)
    for (let tries = 0; tries < 6; tries++) {
      let ang, dist;
      if (from) { ang = from.ang + (Math.random() - 0.5) * 0.3; dist = from.dist; }
      else { ang = camA + (Math.random() < 0.5 ? -1 : 1) * (1.1 + Math.random() * 1.9); dist = 32 + Math.random() * 26 - depth * 6; }
      const x = px + Math.sin(ang) * dist, z = pz + Math.cos(ang) * dist;
      if (this.world.waterAt && this.world.waterAt(x, z)) continue;
      const y = this.world.heightAt ? this.world.heightAt(x, z) : this.player.pos.y;
      if (Math.abs(y - this.player.pos.y) > 6) continue;
      _qPt.x = x; _qPt.z = z;
      this.world.grid.resolve(_qPt, 0.35, y + 0.5, 2.0);
      if (Math.hypot(_qPt.x - x, _qPt.z - z) > 0.05) continue;
      if (this._inView(x, y, z)) continue;
      if (!this._clear(x, y, z)) continue;
      // Retreat laterally perpendicular to camera sightline
      const side = Math.random() < 0.5 ? 1 : -1;
      return { x, y, z, rx: -Math.cos(ang) * side, rz: Math.sin(ang) * side };
    }
    return null;
  }

  // stand it somewhere you can't see right now but would if you turned: anchored near a sidewalk corner or alley
  _spawnFig(depth, from) {
    if (!this.scene || !this.player || !this.camera || !this.world || !this.world.grid) return false;
    const f = this._ensureFig();
    if (!f) return false;
    this.camera.getWorldDirection(this._vFwd);
    this._vFwd.y = 0;
    if (this._vFwd.lengthSq() < 1e-4) return false;
    this._vFwd.normalize();
    const camA = Math.atan2(this._vFwd.x, this._vFwd.z), px = this.player.pos.x, pz = this.player.pos.z;
    const spot = this._pickArchitecturalSpot(px, pz, camA, depth, from);
    if (!spot) return false;
    f.x = spot.x; f.y = spot.y; f.z = spot.z;
    f.retreatX = spot.rx; f.retreatZ = spot.rz;
    f.group.position.set(spot.x, spot.y, spot.z);
    f.group.rotation.y = Math.atan2(px - spot.x, pz - spot.z);
    f.head.rotation.set(0.12, 0, (Math.random() - 0.5) * 0.3);
    f.active = true; f.life = 0; f.seenT = 0; f.awayT = 0; f.noticed = false; f.los = false; f.losT = 0; f.fade = -1;
    f.depth = depth; f.chain = from ? from.chain : 0;
    f.eyes = this._night > 0.45 ? 0.5 : 0;   // faint eyes only after dark
    f.mat.opacity = 1; f.eyeMat.opacity = f.eyes;
    f.group.visible = true;
    return true;
  }

  _updateFig(dt, forceHide) {
    const f = this._fig;
    if (forceHide || !this.player || !this.camera) { this._hideFig(); return; }
    f.life += dt;
    const dx = f.x - this.player.pos.x, dz = f.z - this.player.pos.z, dist = Math.hypot(dx, dz);
    f.group.rotation.y = Math.atan2(-dx, -dz);   // it always faces you
    if (f.fade >= 0) {                          // walked up on it: slips sideways behind the corner as it fades
      f.fade += dt;
      f.x += f.retreatX * dt * 1.15;
      f.z += f.retreatZ * dt * 1.15;
      f.group.position.set(f.x, f.y, f.z);
      const k = Math.max(0, 1 - f.fade / 1.1);
      f.mat.opacity = k; f.eyeMat.opacity = k * f.eyes;
      if (k <= 0) this._hideFig();
      return;
    }
    f.losT -= dt;
    if (f.losT <= 0) { f.losT = 0.3; f.los = this._inView(f.x, f.y, f.z) && this._clear(f.x, f.y, f.z); }
    const seen = f.los && this._inView(f.x, f.y, f.z);
    if (seen) { f.seenT += dt; f.awayT = 0; } else f.awayT += dt;
    if (!f.noticed && f.seenT > 0.6) {
      f.noticed = true;
      if (this.sfx.dreadSwell) this.sfx.dreadSwell(0.45 + f.depth * 0.5);
    }
    if (f.depth > 0.6 && Math.random() < dt * 0.12) f.head.rotation.z = (Math.random() - 0.5) * 0.5;   // the odd slow tilt, deep down only
    if (dist < 13) { f.fade = 0; return; }
    if (f.noticed && f.awayT > 0.8) { this._figGone(dist); return; }
    if (!f.noticed && f.life > 32) {           // you never turned round: it'll be back
      this._hideFig();
      this._cd.watcher = Math.min(this._cd.watcher, 50 + Math.random() * 40);
    }
  }

  // you looked away and it's gone. Deep down, it can turn up again closer; after the closest one, a whisper
  _figGone(dist) {
    const f = this._fig;
    const ang = Math.atan2(f.x - this.player.pos.x, f.z - this.player.pos.z), depth = f.depth;
    this._hideFig();
    if (depth > 0.45 && f.chain < 2 && dist > 24 && Math.random() < 0.4 + depth * 0.2) {
      this._next = { t: 14 + Math.random() * 16, ang, dist: Math.max(17, dist * 0.62), chain: f.chain + 1, depth, tries: 0 };
    } else if (f.chain >= 1 && depth > 0.65 && Math.random() < 0.5) {
      this._later = { t: 2.5 + Math.random() * 2, fn: () => this._psst(depth) };
    }
  }
}
