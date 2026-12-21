/* Director Mode editor: a dark production UI around the live viewport. It drives the same film the render
   tool does: play, pause, step, scrub (the city re-simulates from the start to the frame you pick, so every
   frame is the real one), a free camera, a shot library, an inspector for lenses and moves, and saving
   edits as JSON that the next run (or the render tool) applies. */
import * as THREE from "three";
import { RIGS, fovOf } from "./cameras.js?v=dev";

const $ = (s, r = document) => r.querySelector(s);
const el = (tag, cls, html) => { const e = document.createElement(tag); if (cls) e.className = cls; if (html !== undefined) e.innerHTML = html; return e; };
const fmt = (t) => t.toFixed(2) + " s";
const LIB = [
  ["Close-up on the host", "closeup", (f) => ({ target: f.host, focal: 55, dof: { focus: f.host, fstop: 1.8 } })],
  ["Orbit the host", "orbit", (f) => ({ target: () => f.host.head(), radius: 3.5, height: 0, speed: 0.2, focal: 40 })],
  ["Reveal: up to the island", "reveal", (f) => ({ target: () => f.host.head(), dur: 6, to: { dist: 360, height: 300, angle: 1.2 } })],
  ["Chase the car", "chase", (f) => ({ target: f.host.car || f.cast.find((c) => c.kind === "vehicle"), dist: 8, height: 2.3, focal: 28, handheld: 0.4 })],
  ["Drone over the car", "drone", (f) => ({ target: f.host.car || f.cast.find((c) => c.kind === "vehicle"), radius: 24, height: 18, speed: 0.15, drift: 1.2 })],
  ["Bumper cam", "mount", (f) => ({ target: f.host.car || f.cast.find((c) => c.kind === "vehicle"), offset: [0, 0.42, 2.55], look: [0, 0.65, 20], focal: 22 })],
  ["Through the windscreen", "interior", (f) => ({ target: f.host.car || f.cast.find((c) => c.kind === "vehicle"), offset: [-0.32, 1.28, 2.25], look: () => f.host.head(), focal: 30 })],
  ["Still from the free camera", "still", null]
];

export class Editor {
  constructor({ projects, current }) {
    this.projects = projects; this.current = current; this.undo = []; this.redo = []; this.sel = null;
    this.key = "director.edits." + current;
    this.edits = JSON.parse(localStorage.getItem(this.key) || '{"shots":{},"added":[]}');
    const q = new URLSearchParams(location.search); this.startAt = +q.get("t") || 0;
    const sel = $(".dm-project");
    for (const p of projects) { const o = el("option", "", p.title + " · " + p.format); o.value = p.id; if (p.id === current) o.selected = true; sel.appendChild(o); }
    sel.onchange = () => { location.search = "?project=" + sel.value; };
    document.querySelectorAll(".dm-top [data-act]").forEach((b) => (b.onclick = () => this.act(b.dataset.act)));
    $(".dm-load input").onchange = (e) => this.load(e.target.files[0]);
    addEventListener("keydown", (e) => this.key_(e));
  }
  attach(film) {
    this.film = film; film.preview = this;
    film.paused = !!this.startAt; film.skipTo = this.startAt;
    this.free = new RIGS.still(film, { at: [0, 0, 0], look: [0, 0, -1], fov: 45 });
    this.freeYaw = 0; this.freePitch = -0.1;
    this.lib(); this.wireFreeCam();
    // the project's own shots get applied edits once the script has scheduled them (the first frame)
    film.once(() => { this.applyEdits(); this.tree(); this.timeline(); });
    const tick = () => { this.playhead(); requestAnimationFrame(tick); }; requestAnimationFrame(tick);
  }
  /* ---- transport ---- */
  act(a) {
    const f = this.film;
    if (a === "play") { if (!f) return; f.paused = !f.paused; $('[data-act="play"]').textContent = f.paused ? "▶" : "❚❚"; }
    else if (a === "step") { if (f) { f.paused = true; f.stepOnce = true; } }
    else if (a === "restart") this.seek(0);
    else if (a === "hide") document.body.classList.toggle("dm-bare");
    else if (a === "freecam") { this.freeOn = !this.freeOn; f.override = this.freeOn ? this.free : null; if (this.freeOn) this.grabFree(); $('[data-act="freecam"]').classList.toggle("on", this.freeOn); }
    else if (a === "undo") this.history(this.undo, this.redo);
    else if (a === "redo") this.history(this.redo, this.undo);
    else if (a === "save") this.save();
  }
  // scrubbing: the simulation can't run backwards, so the page re-runs the scene from the start to t (without drawing)
  seek(t) { const q = new URLSearchParams(location.search); q.set("t", t.toFixed(2)); location.search = q.toString(); }
  key_(e) {
    if (e.target.matches("input, select, textarea")) return;
    if (e.code === "Space") { e.preventDefault(); this.act("play"); }
    else if (e.key === ".") this.act("step");
    else if (e.key === "h" || e.key === "H") this.act("hide");
    else if ((e.key === "f" || e.key === "F") && !this.flying) this.act("freecam");
    else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "z") { e.preventDefault(); this.act(e.shiftKey ? "redo" : "undo"); }
  }
  /* ---- the free camera: WASD (Q/E down/up, Shift fast), drag to look ---- */
  grabFree() { const c = this.film.rt.cam; this.free.o.at = c.position.toArray(); const d = new THREE.Vector3(); c.getWorldDirection(d); this.freeYaw = Math.atan2(d.x, d.z); this.freePitch = Math.asin(d.y); this.free.fov = c.fov; this.syncFree(); }
  syncFree() { const p = new THREE.Vector3().fromArray(this.free.o.at); this.free.o.look = [p.x + Math.sin(this.freeYaw) * Math.cos(this.freePitch), p.y + Math.sin(this.freePitch), p.z + Math.cos(this.freeYaw) * Math.cos(this.freePitch)]; }
  wireFreeCam() {
    const v = $(".dm-view"), keys = new Set(); let drag = null;
    addEventListener("keydown", (e) => { if (this.freeOn && !e.target.matches("input,select")) keys.add(e.code); });
    addEventListener("keyup", (e) => keys.delete(e.code));
    v.addEventListener("pointerdown", (e) => { if (this.freeOn) { drag = [e.clientX, e.clientY]; v.setPointerCapture(e.pointerId); } });
    v.addEventListener("pointermove", (e) => { if (!drag) return; this.freeYaw -= (e.clientX - drag[0]) * 0.004; this.freePitch = Math.max(-1.5, Math.min(1.5, this.freePitch - (e.clientY - drag[1]) * 0.004)); drag = [e.clientX, e.clientY]; this.syncFree(); this.repaint(); });
    v.addEventListener("pointerup", () => (drag = null));
    v.addEventListener("wheel", (e) => { if (!this.freeOn) return; e.preventDefault(); this.free.fov = Math.max(8, Math.min(100, this.free.fov * (1 + Math.sign(e.deltaY) * 0.06))); this.repaint(); }, { passive: false });
    const step = () => {
      if (this.freeOn && keys.size) {
        const s = keys.has("ShiftLeft") ? 1.2 : 0.25, p = this.free.o.at, f = [Math.sin(this.freeYaw), Math.cos(this.freeYaw)];
        if (keys.has("KeyW")) { p[0] += f[0] * s; p[2] += f[1] * s; } if (keys.has("KeyS")) { p[0] -= f[0] * s; p[2] -= f[1] * s; }
        if (keys.has("KeyA")) { p[0] += f[1] * s; p[2] -= f[0] * s; } if (keys.has("KeyD")) { p[0] -= f[1] * s; p[2] += f[0] * s; }
        if (keys.has("KeyE")) p[1] += s; if (keys.has("KeyQ")) p[1] -= s;
        this.syncFree(); this.repaint();
      }
      requestAnimationFrame(step);
    };
    requestAnimationFrame(step);
  }
  repaint() { if (this.film && this.film.paused) this.film.draw(); }
  /* ---- shot library ---- */
  lib() {
    const ul = $(".dm-lib"); ul.innerHTML = "";
    for (const [label, kind, make] of LIB) {
      const li = el("li", "", label); li.onclick = () => {
        const f = this.film, t = f.time;
        const spec = make ? make(f) : { at: this.free.o.at.slice(), look: this.free.o.look.slice(), fov: this.free.fov };
        if (!make && !this.freeOn) { alert("Turn on the free camera (F) and frame the shot first."); return; }
        const rig = f.camera(kind, spec); f.shot(t, rig, { name: label });
        this.edits.added.push({ t, kind, label, spec: make ? null : spec });
        this.push({ type: "add", t, rig }); this.persist(); this.tree(); this.timeline(); this.repaint();
      };
      ul.appendChild(li);
    }
  }
  /* ---- the scene tree and the inspector ---- */
  tree() {
    const f = this.film, ul = $(".dm-tree"); ul.innerHTML = "";
    const add = (label, sub, obj) => { const li = el("li", obj === this.sel ? "sel" : "", `<b>${label}</b><small>${sub}</small>`); li.onclick = () => { this.sel = obj; this.inspect(); this.tree(); this.timeline(); }; ul.appendChild(li); };
    for (const c of f.cast) add(c.kind === "character" ? "Host · " + c.name : "Car · " + (c.car.m.name || c.car.m.id), c.kind, c);
    f.shots.forEach((s, i) => add(`Shot ${i + 1} · ${s.rig.kind}`, fmt(s.t) + (s.blend ? " blend " + s.blend + " s" : ""), s));
    for (const r of f.recorders) add("Camera · " + r.name, "records its own stream", r);
  }
  inspect() {
    const box = $(".dm-insp"), s = this.sel; box.innerHTML = "";
    if (!s) { box.innerHTML = '<p class="dm-hint">Select a camera, actor or title.</p>'; return; }
    const row = (label, value, set, o = {}) => {
      const r = el("label", "dm-row", `<span>${label}</span>`), i = el("input"); i.type = o.type || "number"; i.step = o.step || "0.1"; i.value = value;
      i.onchange = () => { const v = o.type === "text" ? i.value : +i.value; set(v); this.repaint(); this.tree(); this.timeline(); };
      r.appendChild(i); box.appendChild(r);
    };
    if (s.rig) {
      const rig = s.rig, idx = this.film.shots.indexOf(s);
      box.appendChild(el("p", "dm-kind", rig.kind + (rig.o.target && rig.o.target.name ? " on " + rig.o.target.name : "")));
      const edit = (k, v, apply) => { const before = { t: s.t, blend: s.blend, fov: rig.fov, handheld: rig.handheld, fstop: rig.dof && rig.dof.fstop }; apply(v); this.edits.shots[idx] = Object.assign(this.edits.shots[idx] || {}, { [k]: v }); this.push({ type: "edit", s, before }); this.persist(); };
      row("Starts at (s)", s.t, (v) => edit("t", v, (x) => { s.t = s.t0 = x; this.film.shots.sort((a, b) => a.t - b.t); }));
      row("Blend in (s)", s.blend, (v) => edit("blend", v, (x) => (s.blend = x)));
      row("Focal length (mm)", +(12 / Math.tan(THREE.MathUtils.degToRad(rig.fov) / 2)).toFixed(1), (v) => edit("focal", v, (x) => { rig.fov = fovOf(x); rig.cfov = undefined; if (rig.keys) for (const k of rig.keys) k.fov = undefined; }), { step: "1" });
      row("Hand-held", rig.handheld, (v) => edit("handheld", v, (x) => (rig.handheld = x)));
      row("Impact shake", rig.shake, (v) => edit("shake", v, (x) => (rig.shake = x)));
      row("Aperture (f-stop, 0 = off)", rig.dof ? rig.dof.fstop : 0, (v) => edit("fstop", v, (x) => { if (!x) rig.dof = null; else rig.dof = Object.assign(rig.dof || { focus: rig.o.target || rig.o.look }, { fstop: x }); }));
      const go = el("button", "dm-btn", "Go to this shot"); go.onclick = () => this.seek(s.t + 0.05); box.appendChild(go);
    } else if (s.kind === "character") {
      box.appendChild(el("p", "dm-kind", "The host, built on the game's character rig"));
      row("Voice (eSpeak)", s.voice.variant, (v) => (s.voice.variant = v), { type: "text" });
      row("Pitch", s.voice.pitch, (v) => (s.voice.pitch = v), { step: "1" });
      const w = el("button", "dm-btn", "Wave now"); w.onclick = () => { s.wave(); }; box.appendChild(w);
      const l = el("button", "dm-btn", "Look at the camera"); l.onclick = () => s.lookAtCamera(); box.appendChild(l);
    } else if (s.kind === "vehicle") {
      box.appendChild(el("p", "dm-kind", "Car: real physics. Launch it to see a crash from here."));
      const b = el("button", "dm-btn", "Launch forward at 20 m/s"); b.onclick = () => s.launch({ speed: 20 }); box.appendChild(b);
    } else box.appendChild(el("p", "dm-kind", s.name));
  }
  /* ---- the timeline ---- */
  timeline() {
    const f = this.film, T = Math.max(f.duration || 0, ...f.shots.map((s) => s.t + 2)), tr = $(".dm-tracks"), ru = $(".dm-ruler"); this.T = T;
    tr.innerHTML = ""; ru.innerHTML = "";
    for (let s = 0; s <= T; s += T > 60 ? 10 : 5) { const m = el("i", "", s + " s"); m.style.left = (s / T * 100) + "%"; ru.appendChild(m); }
    const lane = (name) => { const l = el("div", "dm-lane", `<em>${name}</em>`); tr.appendChild(l); return l; };
    const shots = lane("Cameras"), talk = lane("Dialogue"), fx = lane("Titles"), ev = lane("Events");
    f.shots.forEach((s, i) => { const end = f.shots[i + 1] ? f.shots[i + 1].t : T; const b = el("b", s === this.sel ? "sel" : "", s.rig.kind); b.style.left = (s.t / T * 100) + "%"; b.style.width = ((end - s.t) / T * 100) + "%"; b.title = `${s.name} at ${fmt(s.t)}`; b.onclick = () => { this.sel = s; this.inspect(); this.tree(); this.timeline(); }; shots.appendChild(b); });
    for (const L of f.audio.lines) { const b = el("b", "talk", L.text); b.style.left = (L.t / T * 100) + "%"; b.style.width = (L.dur / T * 100) + "%"; talk.appendChild(b); }
    for (const t of f.titles) { const b = el("b", "ttl", ""); b.style.left = (t.t / T * 100) + "%"; b.style.width = (t.dur / T * 100) + "%"; fx.appendChild(b); }
    for (const e of (f.scheduled || [])) { const k = el("i", "", ""); k.style.left = (e / T * 100) + "%"; ev.appendChild(k); }
    $(".dm-timeline").onclick = (e) => { if (e.target.closest("b")) return; const r = tr.getBoundingClientRect(); const t = Math.max(0, (e.clientX - r.left) / r.width * T); this.seek(t); };
  }
  playhead() { if (!this.film || !this.T) return; $(".dm-head").style.left = `calc(90px + (100% - 100px) * ${this.film.time / this.T})`; $(".dm-time").textContent = fmt(this.film.time) + (this.film.paused ? " · paused" : ""); if (this.film.lines !== this.film.audio.lines.length) { this.film.lines = this.film.audio.lines.length; this.timeline(); } }
  /* ---- edits: undo, redo, save, load ---- */
  push(op) { this.undo.push(op); this.redo.length = 0; }
  history(from, to) {
    const op = from.pop(); if (!op) return;
    if (op.type === "add") { const i = this.film.shots.findIndex((s) => s.rig === op.rig); if (i >= 0) { const [s] = this.film.shots.splice(i, 1); op.shot = s; this.edits.added = this.edits.added.filter((a) => Math.abs(a.t - op.t) > 1e-4); } else if (op.shot) { this.film.shots.push(op.shot); this.film.shots.sort((a, b) => a.t - b.t); } }
    else if (op.type === "edit") { const s = op.s, now = { t: s.t, blend: s.blend, fov: s.rig.fov, handheld: s.rig.handheld, fstop: s.rig.dof && s.rig.dof.fstop }; Object.assign(s, { t: op.before.t, t0: op.before.t, blend: op.before.blend }); s.rig.fov = op.before.fov; s.rig.handheld = op.before.handheld; op.before = now; this.film.shots.sort((a, b) => a.t - b.t); }
    to.push(op); this.persist(); this.tree(); this.timeline(); this.inspect(); this.repaint();
  }
  persist() { localStorage.setItem(this.key, JSON.stringify(this.edits)); }
  applyEdits() {
    const f = this.film, E = this.edits;
    for (const [i, o] of Object.entries(E.shots || {})) { const s = f.shots[+i]; if (!s) continue; if (o.t !== undefined) s.t = s.t0 = o.t; if (o.blend !== undefined) s.blend = o.blend; if (o.focal) s.rig.fov = fovOf(o.focal); if (o.handheld !== undefined) s.rig.handheld = o.handheld; if (o.shake !== undefined) s.rig.shake = o.shake; if (o.fstop !== undefined) s.rig.dof = o.fstop ? Object.assign(s.rig.dof || { focus: s.rig.o.target }, { fstop: o.fstop }) : null; }
    for (const a of E.added || []) { if (a.spec) f.shot(a.t, f.camera(a.kind, a.spec), { name: a.label }); else { const L = LIB.find((x) => x[1] === a.kind && x[2]); if (L) f.shot(a.t, f.camera(a.kind, L[2](f)), { name: a.label }); } }
    f.shots.sort((a, b) => a.t - b.t);
  }
  save() { const b = new Blob([JSON.stringify({ project: this.current, edits: this.edits }, null, 1)], { type: "application/json" }); const a = el("a"); a.href = URL.createObjectURL(b); a.download = this.current + ".edits.json"; a.click(); }
  async load(file) { if (!file) return; const j = JSON.parse(await file.text()); if (j.project !== this.current) { alert("These edits are for " + j.project); return; } this.edits = j.edits; this.persist(); this.seek(this.film ? this.film.time : 0); }
}
