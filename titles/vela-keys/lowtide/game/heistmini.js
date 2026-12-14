/* The bank's three mini-games (heist.js opens them; the world keeps running behind them, so a guard can
   still walk in on you). One button does the work on every input: E / Space / click on keyboard and mouse,
   Triangle / Cross / R2 on a controller. Up and down (W S, arrows, the d-pad or the left stick) move a cursor;
   F / Backspace / Circle walks away.

   - snap: the snap gun. A needle sweeps the lock; hit it inside the green to seat each pin. A miss drops one.
   - drill: hold to lean on the drill. Keep the pressure in the green band (it wanders) to cut; too hard and
     the bit heats up and jams for a moment.
   - wipe: the security PC. Log in (tap to type), delete every camera's clip, then empty the recycle bin.

   Plain DOM, no canvas, a few style writes a frame: costs nothing on a Chromebook. */
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const tap = (o) => { const P = typeof window !== "undefined" && window.LT_PAD; if (P && P.tap) try { P.tap(o); } catch (e) { /* */ } };

export class Mini {
  constructor(kind, o) {
    Object.assign(this, o);   // input, sfx, root, done(ok), cams (wipe: clip names), loud(k) (drill: the noise it makes)
    this.kind = kind; this.t = 0; this.over = false; this.stickY = 0;
    const el = this.el = document.createElement("div"); el.className = "hmini";
    (this.root || document.body).appendChild(el);
    this[kind + "Init"]();
  }
  // the one button, the cursor, walking away
  act() { const I = this.input; return I.hit("KeyE") || I.hit("Space") || I.hit("Mouse0") || I.hit("Enter"); }
  held() { return this.input.down("KeyE", "Space", "Mouse0", "Enter"); }
  quit() { const I = this.input; return I.hit("KeyF") || I.hit("Backspace"); }
  nav() {
    const I = this.input, p = I.pad && I.pad.on ? I.pad.ly : 0;
    let d = 0;
    if (I.hit("KeyW") || I.hit("ArrowUp") || I.hit("KeyL")) d = -1;
    else if (I.hit("KeyS") || I.hit("ArrowDown") || I.hit("KeyG")) d = 1;
    const s = p < -0.6 ? -1 : p > 0.6 ? 1 : 0;
    if (s && s !== this.stickY) d = s;
    this.stickY = s;
    return d;
  }
  glyph() {
    const I = this.input, k = I.pad && I.pad.on ? I.pad.kind : null;
    return k === "dualsense" || k === "dualshock" ? ["△", "○"] : k === "xbox" || k === "generic" ? ["Y", "B"] : ["E", "F"];
  }
  foot(text) { const [a, b] = this.glyph(); return `<div class="hm-foot">${text.replace("{A}", a)} · ${b} walk away</div>`; }
  finish(ok) {
    if (this.over) return; this.over = true;
    if (this.drillSfx) { this.drillSfx.stop(); this.drillSfx = null; }
    this.el.remove();
    if (this.done) this.done(ok);
  }
  step(dt) {
    if (this.over) return false;
    this.t += dt;
    if (this.quit()) { this.finish(false); return false; }
    this[this.kind + "Step"](Math.min(0.1, dt));
    return !this.over;
  }

  /* ---------- the snap gun ---------- */
  snapInit() {
    this.pins = 5; this.set = 0; this.x = 0; this.dir = 1; this.cool = 0; this.newZone();
    this.el.innerHTML = `<h3>Snap gun</h3><div class="pins">${"<s></s>".repeat(this.pins)}</div><div class="bar"><b></b><u></u></div>` + this.foot("{A} snap when the needle's in the green");
    this.ePins = [...this.el.querySelectorAll(".pins s")]; this.eZone = this.el.querySelector(".bar b"); this.eNeedle = this.el.querySelector(".bar u");
    this.drawPins();
  }
  newZone() { const wd = 0.2 - this.set * 0.022; this.zw = wd; this.z0 = 0.08 + Math.random() * (0.84 - wd); }
  drawPins() {
    this.ePins.forEach((p, i) => { p.classList.toggle("on", i < this.set); p.classList.toggle("cur", i === this.set); });
    this.eZone.style.left = (this.z0 * 100).toFixed(1) + "%"; this.eZone.style.width = (this.zw * 100).toFixed(1) + "%";
  }
  snapStep(dt) {
    const sp = 0.7 + this.set * 0.16;
    this.x += this.dir * sp * dt;
    if (this.x > 1) { this.x = 1; this.dir = -1; } else if (this.x < 0) { this.x = 0; this.dir = 1; }
    this.eNeedle.style.left = (this.x * 100).toFixed(1) + "%";
    if ((this.cool -= dt) > 0) return;
    if (!this.act()) return;
    this.cool = 0.18;
    if (this.x >= this.z0 && this.x <= this.z0 + this.zw) {
      this.set++;
      if (this.sfx.snap) this.sfx.snap("set");
      tap({ f: 220, a: 0.5, dur: 0.04, hd: true });
      if (this.set >= this.pins) { if (this.sfx.snap) this.sfx.snap("open"); tap({ f: 90, a: 0.7, dur: 0.12 }); this.drawPins(); this.finish(true); return; }
    } else {
      this.set = Math.max(0, this.set - 1);
      if (this.sfx.snap) this.sfx.snap("miss");
      tap({ f: 60, a: 0.6, dur: 0.1, type: "noise" });
    }
    this.newZone(); this.drawPins();
  }

  /* ---------- the vault drill ---------- */
  drillInit() {
    this.p = 0; this.prog = 0; this.heat = 0; this.jam = 0; this.band = 0.5; this.bandV = 0.12; this.bw = 0.22;
    this.el.innerHTML = `<h3>Drill the vault lock</h3>
      <div>Pressure</div><div class="bar dp"><b></b><u></u></div>
      <div>Through the lock</div><div class="bar dg"><i></i></div>
      <div>Bit heat</div><div class="bar dh"><i style="background:#ff6a3a"></i></div>` + this.foot("Hold {A} to lean on it, ease off to back down");
    this.eBand = this.el.querySelector(".dp b"); this.eP = this.el.querySelector(".dp u");
    this.eProg = this.el.querySelector(".dg i"); this.eHeat = this.el.querySelector(".dh i"); this.eH = this.el.querySelector("h3");
    this.drillSfx = this.sfx.drill ? this.sfx.drill() : null;
  }
  drillStep(dt) {
    // the sweet spot drifts
    this.band += this.bandV * dt;
    if (this.band < 0.25 || this.band > 0.8) this.bandV = -this.bandV;
    if (Math.random() < dt * 0.4) this.bandV = (Math.random() < 0.5 ? -1 : 1) * (0.06 + Math.random() * 0.14);
    this.band = clamp(this.band, 0.25, 0.8);
    const on = this.held() && this.jam <= 0;
    this.p = clamp(this.p + (on ? 0.75 : -0.9) * dt, 0, 1);
    const lo = this.band - this.bw / 2, hi = this.band + this.bw / 2, inBand = this.p >= lo && this.p <= hi;
    if (this.jam > 0) {
      this.jam -= dt; this.heat = Math.max(0, this.heat - dt * 0.35);
      if (this.jam <= 0) this.eH.textContent = "Drill the vault lock";
    } else {
      if (inBand) this.prog += dt / 16;
      else if (this.p > hi) this.heat += dt * (0.35 + (this.p - hi) * 1.6);
      if (!(this.p > hi)) this.heat = Math.max(0, this.heat - dt * 0.18);
      if (this.heat >= 1) { this.jam = 2.5; this.heat = 1; this.eH.textContent = "Bit jammed: let it cool"; if (this.sfx.snap) this.sfx.snap("miss"); tap({ f: 50, a: 0.8, dur: 0.25, type: "noise" }); }
    }
    const load = this.jam > 0 ? 0 : this.p;
    if (this.drillSfx) this.drillSfx.set(load, this.jam > 0);
    if (load > 0.05 && (this.buzz = (this.buzz || 0) - dt) <= 0) { this.buzz = 0.09; tap({ f: inBand ? 120 : 80, a: 0.12 + load * 0.25, dur: 0.08, type: inBand ? "sine" : "noise", hd: true }); }
    if (this.loud) this.loud(load, dt);
    this.eBand.style.left = (lo * 100).toFixed(1) + "%"; this.eBand.style.width = (this.bw * 100).toFixed(1) + "%";
    this.eP.style.left = (this.p * 100).toFixed(1) + "%";
    this.eProg.style.width = (Math.min(1, this.prog) * 100).toFixed(1) + "%";
    this.eHeat.style.width = (Math.min(1, this.heat) * 100).toFixed(1) + "%";
    if (this.prog >= 1) this.finish(true);
  }

  /* ---------- the security PC: delete the footage ---------- */
  wipeInit() {
    this.stage = "login"; this.typed = 0; this.pw = 10; this.sel = 0; this.busy = 0;
    this.clips = (this.cams || ["CAM 1"]).map((n) => ({ n, gone: false })); this.bin = false;
    this.el.innerHTML = `<h3>KF-SEC footage server</h3><div class="term"></div><div class="bar"><i style="width:0"></i></div><div class="hm-f"></div>`;
    this.eTerm = this.el.querySelector(".term"); this.eBar = this.el.querySelector(".bar i"); this.eF = this.el.querySelector(".hm-f");
    this.draw();
  }
  rows() { return [...this.clips.map((c) => (c.gone ? "  [deleted] " : "  ") + c.n), "  EMPTY RECYCLE BIN"]; }
  draw() {
    if (this.stage === "login") {
      this.eTerm.textContent = `KEYS FEDERAL · VIDEO RETENTION v4.2\n\nUSER: secdesk\nPASS: ${"*".repeat(this.typed)}${this.typed < this.pw ? "_" : ""}\n\n`;
      this.eF.innerHTML = this.foot("Tap {A} to type the password");
      return;
    }
    if (this.stage === "done") { this.eTerm.textContent = "RECYCLE BIN EMPTIED\n\n0 clips on record.\nRetention: none."; this.eF.innerHTML = ""; return; }
    const R = this.rows(), left = this.clips.filter((c) => !c.gone).length;
    this.eTerm.innerHTML = "TODAY'S CLIPS · " + left + " ON RECORD\n\n" + R.map((r, i) => {
      const gone = i < this.clips.length && this.clips[i].gone, cls = (i === this.sel ? "sel " : "") + (gone ? "gone" : "");
      return `<span class="${cls}">${r.replace(/&/g, "&amp;").replace(/</g, "&lt;")}</span>`;
    }).join("\n");
    this.eF.innerHTML = this.foot(left ? "Up/down pick · {A} delete the clip" : "{A} on EMPTY RECYCLE BIN to finish");
  }
  wipeStep(dt) {
    if (this.stage === "login") {
      if (this.act()) {
        this.typed = Math.min(this.pw, this.typed + 2);
        if (this.sfx.key) { this.sfx.key(); setTimeout(() => this.sfx.key && this.sfx.key(), 60); }
        tap({ f: 180, a: 0.18, dur: 0.02, hd: true });
        this.draw();
        if (this.typed >= this.pw) { this.stage = "list"; this.wait = 0.35; }
      }
      return;
    }
    if (this.stage === "done") { if ((this.wait -= dt) <= 0) this.finish(true); return; }
    if (this.wait > 0) { this.wait -= dt; if (this.wait <= 0) this.draw(); return; }
    if (this.busy > 0) {   // a delete running
      this.busy -= dt; this.eBar.style.width = ((1 - this.busy / this.busyT) * 100).toFixed(0) + "%";
      if (this.busy <= 0) {
        this.eBar.style.width = "0";
        if (this.sel < this.clips.length) { this.clips[this.sel].gone = true; const n = this.clips.findIndex((c) => !c.gone); this.sel = n >= 0 ? n : this.clips.length; }
        else { this.stage = "done"; this.wait = 0.9; }
        if (this.sfx.key) this.sfx.key();
        this.draw();
      }
      return;
    }
    const d = this.nav();
    if (d) { this.sel = (this.sel + d + this.clips.length + 1) % (this.clips.length + 1); if (this.sfx.key) this.sfx.key(); this.draw(); }
    if (this.act()) {
      const last = this.sel >= this.clips.length;
      if (last && this.clips.some((c) => !c.gone)) { if (this.sfx.snap) this.sfx.snap("miss"); this.eF.innerHTML = this.foot("Delete every clip first"); return; }
      if (!last && this.clips[this.sel].gone) return;
      this.busy = this.busyT = last ? 1.2 : 0.7;
      if (this.sfx.key) this.sfx.key();
      tap({ f: 160, a: 0.2, dur: 0.03, hd: true });
    }
  }
}
