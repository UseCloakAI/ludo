/* Mental State (Honor) & Reworked Horror System:
   Tracks the player's psychological composure from -100 (Fractured) to +100 (Lucid),
   deliberately difficult to push to extremes so it genuinely reflects sustained behavior.
   Features:
   - Spring-damped on-brand HUD meter, micro-tip notifications, impact SFX on brutal acts
   - Dynamic crime memory, agitation, passive composure recovery, and spree tracking
   - Reworked multi-layered Horror Director driven by dread, night, isolation, corpses,
     and recent atrocities:
       stalker:       real PS1 NPCs that shadow you from behind city buildings and parked cars,
                      physically lean around corners or rise behind car hoods, snap back when
                      spotted, reposition closer, and erupt into relentless chases
       chase:         aggressive ambush stalker bursting from cover with Psycho/Penderecki
                      violin screeches, racing heartbeat pulses, and predatory lunges
       skinned:       vivid 3D anatomical flayed body hallucinations (striated muscle fibers,
                      exposed curved ribcage, lidless bloodshot eyeballs, lipless grinning teeth,
                      hanging fascia strips, wet blood drips) appearing under lamps, beside cars,
                      or right behind your neck after ragged breathing
       skinned_chase: erratic, twitching skinned body hallucination sprinting after you
       violin_ambush: close ragged breathing followed by a piercing horror violin shriek
       follow/psst/voice: subtle supporting terror beats that can chain into physical reveals
   - Chromebook-safe: max 2 pooled stalker rigs + 1 pooled skinned body rig, staggered LOS rays,
     zero per-frame allocations, zero dynamic lights, no per-frame DOM writes */
import { UtilityScorer, Curves, clamp01 } from "../lge/ai.js?v=dev";
import { HorrorStalkers } from "./horror_stalker.js?v=dev";
import { SkinnedHallucination } from "./horror_skinned.js?v=dev";

// Saves, social reactions and horror thresholds use the original normalized scale.
const POINTS_PER_UNIT = 4;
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
  "Behind the car.",
  "Look at the corner.",
  "Run.",
  "Do not turn around.",
  "It followed you here."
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
  "Put my skin back.",
  "Where is my face?",
  "You kept cutting.",
  "It still hurts.",
  "Look at what is left of me."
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
  "They are right behind that car.",
  "Your hands will not come clean.",
  "Start running.",
  "We are still right behind you.",
  "Turn around. Look at me.",
  "Do you hear the strings?"
];

const pick = (arr) => arr[(Math.random() * arr.length) | 0];

// Context-aware Utility AI for the Reworked Horror Director
// Prioritizes active physical stalkers, chases, vivid skinned body hallucinations, and violin terror
const DIRECTOR_SCORER = new UtilityScorer([
  {
    name: "stalker", weight: 1.48,
    considerations: [
      { input: (c) => (c.stalkerReady ? 1 : 0) },
      { input: (c) => c.depth, curve: (x) => Curves.linear(x, 0.82, 0.18) },
      { input: (c) => 0.45 + 0.55 * c.isolation },
      { input: (c) => 0.6 + 0.4 * c.night }
    ]
  },
  {
    name: "skinned", weight: 1.52,
    considerations: [
      { input: (c) => (c.skinnedReady ? 1 : 0) },
      { input: (c) => c.depth, curve: (x) => Curves.linear(x, 0.86, 0.14) },
      { input: (c) => 0.45 + 0.35 * c.night + 0.2 * c.nearDead },
      { input: (c) => 0.55 + 0.45 * c.isolation }
    ]
  },
  {
    name: "chase", weight: 1.38,
    considerations: [
      { input: (c) => (c.chaseReady ? 1 : 0) },
      { input: (c) => c.depth, curve: (x) => Curves.poly(x, 1.25) },
      { input: (c) => 0.45 + 0.55 * c.isolation },
      { input: (c) => 0.55 + 0.45 * c.night }
    ]
  },
  {
    name: "skinned_chase", weight: 1.32,
    considerations: [
      { input: (c) => (c.skinnedChaseReady ? 1 : 0) },
      { input: (c) => c.depth, curve: (x) => Curves.poly(x, 1.45) },
      { input: (c) => 0.5 + 0.5 * c.night }
    ]
  },
  {
    name: "violin_ambush", weight: 1.05,
    considerations: [
      { input: (c) => (c.violinReady ? 1 : 0) },
      { input: (c) => c.depth, curve: (x) => Curves.linear(x, 0.85, 0.15) },
      { input: (c) => 0.45 + 0.55 * c.stillness }
    ]
  },
  {
    name: "follow", weight: 0.78,
    considerations: [
      { input: (c) => (c.followReady ? 1 : 0) },
      { input: (c) => c.depth, curve: (x) => Curves.linear(x, 0.8, 0.2) },
      { input: (c) => 0.4 + 0.6 * c.isolation }
    ]
  },
  {
    name: "psst", weight: 0.72,
    considerations: [
      { input: (c) => (c.psstReady ? 1 : 0) },
      { input: (c) => c.depth, curve: (x) => Curves.linear(x, 0.85, 0.15) },
      { input: (c) => 0.45 + 0.55 * c.stillness }
    ]
  },
  {
    name: "voice", weight: 0.68,
    considerations: [
      { input: (c) => (c.voiceReady ? 1 : 0) },
      { input: (c) => c.depth, curve: (x) => Curves.poly(x, 1.55) },
      { input: (c) => 0.5 + 0.5 * c.isolation }
    ]
  }
]);

export function mentalTier(score) {
  for (const t of TIERS) if (score >= t.min) return t;
  return TIERS[TIERS.length - 1];
}

export class MentalState {
  constructor({ root, hud, sfx, rig, scene, world, player, camera, voice, peds, vehicles, life, canvas } = {}) {
    this.root = root; this.hud = hud; this.sfx = sfx || {}; this.rig = rig;
    this.scene = scene || null; this.world = world || null; this.player = player || null;
    this.camera = camera || null; this.voice = voice || null; this.peds = peds || null;
    this.vehicles = vehicles || null; this.life = life || null;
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


    this._dreadPulseT = 0;
    this._glitchT = 0;
    this._scareT = 0;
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

    // Reworked Horror Director state
    this._t = 0;
    this._night = 0;
    this.dread = 0;            // 0..1 slow tension gauge
    this._grace = this.score <= -50 ? 8 : 18;
    this._gap = 0;
    this._cd = {
      stalker: 14 + Math.random() * 14,
      skinned: 22 + Math.random() * 18,
      chase: 42 + Math.random() * 24,
      skinned_chase: 75 + Math.random() * 35,
      violin_ambush: 36 + Math.random() * 24,
      follow: 65 + Math.random() * 35,
      psst: 80 + Math.random() * 40,
      voice: 95 + Math.random() * 50
    };
    this._later = null;        // delayed chained beat (e.g., breath -> violin shriek or skinned reveal)
    this._lastLine = "";
    this._lastEvent = "none";
    this._vig = -1;
    this._deadT = 0; this._nearDead = false; this._isolated = 0.5;
    this._follow = null;
    this._dirCtx = {
      stalkerReady: false, skinnedReady: false, chaseReady: false, skinnedChaseReady: false,
      violinReady: false, followReady: false, psstReady: false, voiceReady: false,
      depth: 0, isolation: 0.5, night: 0, stillness: 0.5, nearDead: 0
    };
    if (this.canvas && this.canvas.style.filter) this.canvas.style.filter = "";

    // Pooled 3D horror subsystems (lazy-build meshes only when horror fires!)
    this.skinned = new SkinnedHallucination({
      scene: this.scene, world: this.world, player: this.player, camera: this.camera,
      sfx: this.sfx, rig: this.rig, vehicles: this.vehicles, life: this.life,
      onScare: (kind, k) => this._triggerScare(kind, k)
    });
    this.stalkers = new HorrorStalkers({
      scene: this.scene, world: this.world, player: this.player, camera: this.camera,
      sfx: this.sfx, rig: this.rig, vehicles: this.vehicles, life: this.life,
      onScare: (kind, k) => this._triggerScare(kind, k),
      onCatch: () => {
        // At deep instability, getting caught by a stalker can leave a split-second skinned body flash!
        const depth = clamp01((-this.score - 18) / 82);
        if (depth > 0.45 && !this.skinned.active) {
          this._later = { t: 0.52, fn: () => this.skinned.spawn("behind_you", depth) };
        }
      }
    });

    if (typeof window !== "undefined" && window.addEventListener) {
      window.addEventListener("pagehide", () => this._flushSave());
    }
    this._buildDom();
  }

  _buildDom() {
    if (!this.root) return;
    // Persistent psychological vignette (activates at negative mental states)
    const psyche = document.createElement("div");
    psyche.className = "mental-psyche";
    psyche.setAttribute("aria-hidden", "true");
    this.root.appendChild(psyche);
    this.psycheEl = psyche;

    // Dread edge vignette pulse (for severe acts & active terror)
    const dread = document.createElement("div");
    dread.className = "mental-dread";
    dread.setAttribute("aria-hidden", "true");
    this.root.appendChild(dread);
    this.dreadEl = dread;

    // Brief violent crimson scare flash overlay (climax lunges / close skinned reveals)
    const scare = document.createElement("div");
    scare.className = "mental-scare";
    scare.setAttribute("aria-hidden", "true");
    this.root.appendChild(scare);
    this.scareEl = scare;

    // On-brand top-right HUD widget placed right near the cash counter (.hud-tr)
    const tr = this.root.querySelector(".hud-tr") || this.root;
    const wrap = document.createElement("div");
    wrap.className = "mental-hud";
    wrap.setAttribute("aria-live", "polite");
    // an eye: on a loss it snaps wide, the pupil pins and a crack runs through it; steadied, it blinks and the crack is gone
    wrap.innerHTML = `<svg viewBox="0 0 48 48" aria-hidden="true">
      <g class="mh-eye">
        <path class="mh-lid" d="M4 24Q24 5 44 24Q24 43 4 24Z"/>
        <circle class="mh-iris" cx="24" cy="24" r="8.2"/>
        <circle class="mh-pupil" cx="24" cy="24" r="3.8"/>
        <path class="mh-crack" pathLength="1" d="M27 10L23 16L27 20.5L21 27L25 31L22.5 38"/>
        <path class="mental-glint" d="M20.5 20.5Q21.5 18.6 23.4 18.4"/>
      </g>
    </svg><span></span>`;
    tr.appendChild(wrap);
    this.el = wrap;
    this.eye = wrap.querySelector(".mh-eye");
    this.pupil = wrap.querySelector(".mh-pupil");
    this.crack = wrap.querySelector(".mh-crack");
    this.glint = wrap.querySelector(".mental-glint");
    this.description = wrap.querySelector("span");
  }

  _showChange(loss, reason, tier) {
    if (!this.el) return;
    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    this.description.textContent = [tier.label, reason].filter(Boolean).join(". ");
    this.el.classList.toggle("loss", loss);
    this.el.getAnimations({ subtree: true }).forEach(a => a.cancel());
    const duration = loss ? 2300 : 1900;
    this.el.animate([
      { opacity: 0, transform: reduced ? "none" : "translateY(4px) scale(.8)" },
      { opacity: 1, transform: "none", offset: .1 },
      { opacity: 1, transform: "none", offset: .7 },
      { opacity: 0, transform: reduced ? "none" : `translateY(${loss ? 4 : -5}px)` }
    ], { duration, easing: "linear" });
    const ease = "cubic-bezier(.2,.72,.26,1)", hold = { fill: "forwards" };
    if (reduced) {   // no motion: the end state only
      this.crack.animate([{ strokeDashoffset: loss ? 0 : 1 }], { duration: 1, ...hold });
      this.pupil.animate([{ transform: loss ? "scale(.5)" : "none" }], { duration: 1, ...hold });
      return;
    }
    if (loss) {
      // a jolt: the eye flies open, the pupil pins, the crack runs top to bottom, a shudder, then it sags
      this.eye.animate([
        { transform: "none" }, { transform: "scale(1.06,1.22)", offset: .14 }, { transform: "translateX(-1.6px) scale(1.04,1.16)", offset: .3 },
        { transform: "translateX(1.4px) scale(1.04,1.14)", offset: .42 }, { transform: "translateX(-.6px) scale(1.02,1.08)", offset: .55 }, { transform: "scale(1,.86)" }
      ], { duration: 900, easing: ease, ...hold });
      this.pupil.animate([{ transform: "none" }, { transform: "scale(.42)", offset: .22 }, { transform: "scale(.5)" }], { duration: 700, easing: ease, ...hold });
      this.crack.animate([{ strokeDashoffset: 1 }, { strokeDashoffset: 1, offset: .18 }, { strokeDashoffset: 0 }], { duration: 620, easing: "cubic-bezier(.6,0,.4,1)", ...hold });
      this.glint.animate([{ opacity: .78 }, { opacity: 0, offset: .25 }, { opacity: 0 }], { duration: 600, ...hold });
    } else {
      // it starts cracked and pinned, blinks, and opens clear: the crack is gone and the pupil eases back
      this.eye.animate([
        { transform: "scale(1,.86)" }, { transform: "scale(1,.86)", offset: .22 }, { transform: "scale(1.02,.08)", offset: .42 },
        { transform: "scale(1,1.06)", offset: .66 }, { transform: "none" }
      ], { duration: 950, easing: ease, ...hold });
      this.crack.animate([{ strokeDashoffset: 0, opacity: 1 }, { strokeDashoffset: 0, opacity: 1, offset: .4 }, { strokeDashoffset: 0, opacity: 0, offset: .42 }, { strokeDashoffset: 1, opacity: 0 }], { duration: 950, ...hold });
      this.pupil.animate([{ transform: "scale(.5)" }, { transform: "scale(.5)", offset: .42 }, { transform: "scale(1.12)", offset: .7 }, { transform: "none" }], { duration: 950, easing: ease, ...hold });
      this.glint.animate([{ opacity: 0 }, { opacity: 0, offset: .6 }, { opacity: .9, offset: .75 }, { opacity: .78 }], { duration: 950, ...hold });
    }
  }

  _triggerScare(kind, intensity = 0.7) {
    if (this.psycheEl) {
      this.psycheEl.classList.remove("glitch");
      this.psycheEl.classList.add("glitch");
      this._glitchT = 0.42;
    }
    if (this.dreadEl && (kind === "chase" || kind === "reveal" || kind === "climax" || kind === "glitch")) {
      this.dreadEl.classList.remove("pulse", "extreme");
      this.dreadEl.classList.add("pulse");
      if (kind === "climax" || intensity > 0.85) this.dreadEl.classList.add("extreme");
      this._dreadPulseT = kind === "climax" ? 2.1 : 1.35;
    }
    if (this.scareEl && (kind === "climax" || kind === "reveal" || kind === "chase")) {
      this.scareEl.classList.remove("flash", "climax");
      this.scareEl.classList.add(kind === "climax" ? "climax" : "flash");
      this._scareT = kind === "climax" ? 0.88 : 0.58;
    }
  }

  _save() {
    this._saveDirty = true;
  }
  _flushSave() {
    if (!this._saveDirty) return;
    this._saveDirty = false;
    this._saveT = 0;
    try {
      localStorage.setItem(STORAGE_KEY, this.score.toFixed(5));
      localStorage.setItem(MEM_KEY, JSON.stringify(this.mem));
    } catch (e) { /* */ }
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
    this.stalkers.hideAll();
    this.skinned.hide();
    if (this.score < 20) this.shift(calmBonus, { reason: "Rested — mind steadied", severity: 1, silent: false });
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
      score: Math.round(this.score * POINTS_PER_UNIT),
      raw: this.score,
      aura: this.getSocialAura(),
      label: tier.label,
      color: tier.color,
      pct: Math.max(0, Math.min(100, Math.round(((this.score + 100) / 200) * 100)))
    };
  }

  getDebugInfo() {
    return {
      dread: +this.dread.toFixed(2),
      stalkers: this.stalkers.getDebugInfo(),
      skinned: this.skinned.active ? `${this.skinned.mode}${this.skinned.lunging ? ":LUNGE" : ""}` : "off",
      lastEvent: this._lastEvent
    };
  }

  // a felt shift lands a beat after the act that caused it (it sinks in): queued here, applied by update().
  // Silent drift has nothing to feel and applies at once.
  shift(delta, opts = {}) {
    if (!delta) return;
    if (opts.silent) return this._apply(delta, opts);
    (this._pending || (this._pending = [])).push({ at: this._t + 0.85 + Math.random() * 0.45, delta, opts });
  }
  _flushPending() {
    const q = this._pending; if (!q || !q.length) return;
    for (let i = 0; i < q.length; i++) if (q[i].at <= this._t) { const e = q.splice(i--, 1)[0]; this._apply(e.delta, e.opts); }
  }
  // apply a mental state shift with progressive extremity resistance, animation, and escalating horror SFX
  _apply(delta, { reason = "", severity = 0, silent = false } = {}) {
    if (!delta) return;
    const prev = this.score;
    const extremity = Math.abs(this.score) / 100;
    const sameSide = (delta > 0 && this.score > 0) || (delta < 0 && this.score < 0);
    const resist = sameSide ? Math.max(0.24, 1 - 0.72 * extremity * extremity) : 1;
    const scaled = delta * resist / POINTS_PER_UNIT;
    this.score = Math.max(-100, Math.min(100, this.score + scaled));
    this._save();

    const isNeg = delta < 0;
    const nowSec = this._t;
    if (isNeg) {
      this.lastViolenceAt = nowSec;
      this.calmAccum = 0;
      this.agitation = Math.min(1, this.agitation + 0.14 + (severity || 1) * 0.11);
      // Brutal acts actively draw horror stalkers and skinned hallucinations sooner!
      if (severity >= 3) {
        this._grace = Math.min(this._grace, 4);
        this._gap *= 0.45;
        this._cd.skinned *= 0.5;
        this._cd.stalker *= 0.55;
        this._cd.chase *= 0.6;
      }
    } else {
      this.agitation = Math.max(0, this.agitation - 0.22);
    }

    if (silent) return;
    const tier = mentalTier(this.score);

    if (!this.tipped && this.hud && this.hud.tipOnce) {
      this.tipped = true;
      this.hud.tipOnce("mental", "Your Mental State shifts with how you handle people. Restraint steadies it; brutality fractures it.");
    }

    if (this.sfx && this.sfx.mental && (nowSec - this.lastSoundAt > (severity >= 3 ? 0.55 : 0.25))) {
      this.lastSoundAt = nowSec;
      this.sfx.mental(delta, severity, this.score);
    }

    if (isNeg && severity >= 4 && this.rig) {
      this.rig.shake = Math.max(this.rig.shake || 0, 0.34);
    }

    if (isNeg && severity >= 4 && this.dreadEl) {
      this.dreadEl.classList.add("pulse");
      this._dreadPulseT = 0.85;
    }

    this._showChange(isNeg, reason, tier);
  }

  _stepMeter(dt) {
    if (this._dreadPulseT > 0) {
      this._dreadPulseT -= dt;
      if (this._dreadPulseT <= 0 && this.dreadEl) this.dreadEl.classList.remove("pulse", "extreme");
    }
    if (this._glitchT > 0) {
      this._glitchT -= dt;
      if (this._glitchT <= 0 && this.psycheEl) this.psycheEl.classList.remove("glitch");
    }
    if (this._scareT > 0) {
      this._scareT -= dt;
      if (this._scareT <= 0 && this.scareEl) this.scareEl.classList.remove("flash", "climax");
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

    if (this.lastGorePd === pd && now - this.lastGoreAt < 0.2) { this._save(); return; }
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

  onPlayerShot(pos, hit) {
    if (this.skinned && this.skinned.onShot(pos, hit)) return true;
    if (this.stalkers && this.stalkers.onShot(pos, hit)) return true;
    return false;
  }

  /* ---- frame update: spring meter, debounced save, dread, active horror entities, and Utility AI director ---- */
  update(dt, { indoors = false, paused = false, inCar = false, night = 0, swimming = false } = {}) {
    if (!dt || dt <= 0) return;
    this._stepMeter(dt);
    if (this._saveDirty) {
      this._saveT += dt;
      if (this._saveT >= 5) this._flushSave();
    }
    if (paused) {
      if (this.psycheEl && this._vig !== 0) { this._vig = 0; this.psycheEl.style.opacity = "0"; }
      this.stalkers.hideAll();
      this.skinned.hide();
      this._follow = null;
      return;
    }

    this._t += dt;
    this._flushPending();
    this._night = night;

    // 1. Decay temporary agitation and allow very slow passive steadying after long calm periods
    this.agitation = Math.max(0, this.agitation - dt * 0.025);
    if (this._t - this.lastViolenceAt > 50 && this.score < -18) {
      this.calmAccum += dt;
      if (this.calmAccum >= 28) {
        this.calmAccum = 0;
        this.shift(0.35, { silent: true });
      }
    }

    // 2. Depth (0 above -18, 1 at -100) and dread gauge
    const depth = clamp01((-this.score - 18) / 82);
    this._deadT -= dt;
    if (this._deadT <= 0) {
      this._deadT = 2;
      this._scanEnv(depth > 0);
    }
    let target = depth > 0
      ? depth * (0.48 + 0.32 * night + (this._nearDead ? 0.16 : 0)) + this.agitation * 0.16 * depth
      : 0;
    if (this.stalkers.anyChasing() || (this.skinned.active && this.skinned.mode === "chase")) target += 0.28;
    else if (this.stalkers.activeCount() > 0 || this.skinned.active) target += 0.14;
    target = Math.min(1, target);
    this.dread += (target - this.dread) * Math.min(1, dt * (target > this.dread ? 0.14 : 0.035));

    // 3. Screen-edge psyche vignette (only writes style on quantized step change)
    if (this.psycheEl) {
      const v = Math.round(Math.min(0.62, this.dread * 0.64) * 50) / 50;
      if (v !== this._vig) { this._vig = v; this.psycheEl.style.opacity = String(v); }
    }

    const outside = !indoors && !inCar && !swimming;
    const slowCar = inCar && !indoors && !swimming && ((this.player && this.player.speed) || 0) < 11;

    // Update active 3D stalkers & skinned body hallucinations
    this.stalkers.update(dt, { forceHide: indoors || swimming, inCar });
    this.skinned.update(dt, { forceHide: indoors || swimming, night });
    this._tickFollow(dt);
    if (this._later) {
      this._later.t -= dt;
      if (this._later.t <= 0) { const fn = this._later.fn; this._later = null; fn(); }
    }

    // 4. Context-aware Utility AI Horror Director
    if (depth <= 0) return;
    if (this._grace > 0) { this._grace -= dt; return; }

    const rate = (0.72 + depth * 1.05) * (0.78 + 0.58 * night) * (1 + this.agitation * 0.45);
    for (const k in this._cd) this._cd[k] = Math.max(0, this._cd[k] - dt * rate);
    if (this._gap > 0) { this._gap -= dt; return; }
    if (this._follow || this._later) return;

    const activeStalkers = this.stalkers.activeCount();
    const maxStalkers = this.score <= -70 ? 2 : 1;
    const busyChase = this.stalkers.anyChasing() || (this.skinned.active && this.skinned.mode === "chase");
    if (busyChase) return;

    const spd = (this.player && this.player.speed) || 0;
    const dctx = this._dirCtx;
    dctx.stalkerReady = this._cd.stalker <= 0 && outside && activeStalkers < maxStalkers && this.score <= -20;
    dctx.skinnedReady = this._cd.skinned <= 0 && (outside || slowCar) && !this.skinned.active && (this.score <= -28 || (this._nearDead && this.score <= -20));
    dctx.chaseReady = this._cd.chase <= 0 && outside && activeStalkers < maxStalkers && this.score <= -42;
    dctx.skinnedChaseReady = this._cd.skinned_chase <= 0 && outside && !this.skinned.active && this.score <= -58;
    dctx.violinReady = this._cd.violin_ambush <= 0 && !inCar && this.score <= -32;
    dctx.followReady = this._cd.follow <= 0 && outside && spd > 0.8 && this.score <= -30;
    dctx.psstReady = this._cd.psst <= 0 && !inCar && this.score <= -32;
    dctx.voiceReady = this._cd.voice <= 0 && this.score <= -62;

    if (!dctx.stalkerReady && !dctx.skinnedReady && !dctx.chaseReady && !dctx.skinnedChaseReady &&
        !dctx.violinReady && !dctx.followReady && !dctx.psstReady && !dctx.voiceReady) return;

    dctx.depth = depth;
    dctx.isolation = this._isolated;
    dctx.night = night;
    dctx.stillness = clamp01(1 - spd / 3.5);
    dctx.nearDead = this._nearDead ? 1 : 0;

    const best = DIRECTOR_SCORER.evaluate(dctx);
    let fired = best && best.score > 0 ? best.name : null;

    if (fired === "stalker") {
      if (!this.stalkers.spawn({ depth, immediateChase: false })) { this._cd.stalker = 6; fired = null; }
    } else if (fired === "chase") {
      if (!this.stalkers.spawn({ depth, immediateChase: true })) { this._cd.chase = 8; fired = null; }
    } else if (fired === "skinned") {
      const mode = slowCar ? "car_flash" : (Math.random() < 0.45 ? "behind_you" : "lurker");
      if (!this.skinned.spawn(mode, depth)) { this._cd.skinned = 6; fired = null; }
    } else if (fired === "skinned_chase") {
      if (!this.skinned.spawn("chase", depth)) { this._cd.skinned_chase = 8; fired = null; }
    } else if (fired === "violin_ambush") {
      this._violinAmbush(depth);
    } else if (fired === "follow") {
      this._startFollow(depth);
    } else if (fired === "psst") {
      this._psst(depth);
    } else if (fired === "voice") {
      this._whisper(depth, null);
    }

    if (fired) {
      this._lastEvent = fired;
      this._after(fired, depth);
    }
  }

  _after(kind, depth) {
    const b = {
      stalker:       [85, 38],
      skinned:       [95, 42],
      chase:         [140, 62],
      skinned_chase: [175, 78],
      violin_ambush: [115, 52],
      follow:        [150, 75],
      psst:          [165, 85],
      voice:         [195, 95]
    }[kind] || [120, 60];
    this._cd[kind] = (b[0] + (b[1] - b[0]) * depth) * (0.8 + Math.random() * 0.4);
    this._gap = Math.max(16, 48 - depth * 28 + Math.random() * 14);
  }

  // Debug menu: immediately fire any horror event on demand
  debugEvent(kind) {
    const depth = Math.max(0.7, clamp01((-this.score - 18) / 82));
    this._grace = 0;
    this._lastEvent = kind;
    if (kind === "stalker" || kind === "watcher") {
      this.stalkers.hideAll();
      return this.stalkers.spawn({ depth, immediateChase: false });
    }
    if (kind === "chase") {
      this.stalkers.hideAll();
      return this.stalkers.spawn({ depth, immediateChase: true });
    }
    if (kind === "skinned") {
      this.skinned.hide();
      return this.skinned.spawn("lurker", depth) || this.skinned.spawn("behind_you", depth);
    }
    if (kind === "skinned_chase") {
      this.skinned.hide();
      return this.skinned.spawn("chase", depth);
    }
    if (kind === "violin") {
      if (this.sfx.violinScreech) this.sfx.violinScreech(Math.random() < 0.5 ? "psycho" : "shriek", 0.95, 0);
      if (this.rig) this.rig.shake = Math.max(this.rig.shake || 0, 0.42);
      this._triggerScare("reveal", 0.85);
      return true;
    }
    if (kind === "psst") return this._psst(depth);
    if (kind === "footsteps") return this._startFollow(depth);
    if (kind === "voice") return this._whisper(depth, null);
    return false;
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
        if (dx * dx + dz * dz < 225) liveNear++;
      }
    }
    this._isolated = liveNear === 0 ? 1 : liveNear === 1 ? 0.55 : 0.18;
  }

  _pickHallucinationLine() {
    const pool = [...LINES_PARANOIA];
    const now = Date.now(), last = this.mem.last || {};
    const addWeighted = (count, ts, lines) => {
      if (count <= 0) return;
      pool.push(...lines);
      if (ts && now - ts < 900000) pool.push(...lines);
    };
    addWeighted(this.mem.innocents, last.innocents, LINES_INNOCENT);
    addWeighted(this.mem.dismembers + this.mem.decaps, last.gore, LINES_GORE);
    addWeighted(this.mem.stowed, last.stowed, LINES_STOWED);
    addWeighted(this.mem.helpless, last.helpless, LINES_HELPLESS);
    addWeighted(this.mem.roadkills, last.roadkills, LINES_ROADKILL);
    if (this.score <= -72) pool.push(...LINES_FRACTURED);
    let line = pick(pool);
    if (line === this._lastLine && pool.length > 1) line = pick(pool);
    this._lastLine = line;
    return line;
  }

  /* ---- violin ambush: close wet breathing -> sudden piercing violin shriek ---- */
  _violinAmbush(depth) {
    const side = Math.random() < 0.5 ? -1 : 1;
    const pan = side * (0.65 + Math.random() * 0.25);
    if (this.sfx.horrorBreath) this.sfx.horrorBreath(pan, 0.72 + depth * 0.3);
    this._later = {
      t: 1.05 + Math.random() * 0.45,
      fn: () => {
        if (this.sfx.violinScreech) {
          this.sfx.violinScreech(Math.random() < 0.52 ? "psycho" : "shriek", 0.8 + depth * 0.28, pan * 0.7);
        }
        if (this.rig) this.rig.shake = Math.max(this.rig.shake || 0, 0.3 + depth * 0.2);
        this._triggerScare("reveal", 0.65 + depth * 0.3);
      }
    };
    return true;
  }

  /* ---- pssst (at deeper dread, baits you into turning into a skinned hallucination or stalker!) ---- */
  _psst(depth) {
    if (!this.sfx.psst) return false;
    const side = Math.random() < 0.5 ? -1 : 1;
    this.sfx.psst(side * (0.7 + Math.random() * 0.25), 0.55 + depth * 0.35, depth > 0.6 && Math.random() < 0.35);
    if (depth > 0.45 && !this.skinned.active && Math.random() < 0.55) {
      this._later = { t: 0.35, fn: () => this.skinned.spawn("behind_you", depth) };
    }
    return true;
  }

  /* ---- quiet haunted memory voice ---- */
  _whisper(depth, pan) {
    if (!this.voice || !this.voice.speakHallucination) return false;
    const p = typeof pan === "number" ? pan : (Math.random() < 0.5 ? -1 : 1) * (0.6 + Math.random() * 0.3);
    this.voice.speakHallucination(this._pickHallucinationLine(), { depth, pan: p, vol: 0.55 + depth * 0.2 });
    return true;
  }

  /* ---- phantom footsteps following yours (can chain into a behind-you skinned reveal when you stop!) ---- */
  _startFollow(depth) {
    this._follow = {
      left: 5 + ((Math.random() * 5) | 0), q: [], quietT: 0, tail: false,
      pan: (Math.random() - 0.5) * 0.5, vol: 0.55 + depth * 0.4, depth
    };
    return true;
  }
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
    if (f.quietT > 0.7 && !f.tail) {
      f.tail = true; f.left = 0; f.q.push(0.45);
      // When you stop walking and hear that one extra footstep behind you, a skinned body may be standing there!
      if (f.depth > 0.45 && !this.skinned.active && Math.random() < 0.65) {
        this._later = { t: 0.5, fn: () => this.skinned.spawn("behind_you", f.depth) };
      }
    }
    if ((f.left <= 0 && !f.q.length && f.quietT > 0.5) || f.quietT > 5) this._follow = null;
  }
}
