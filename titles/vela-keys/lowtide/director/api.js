/* The Director API: what a scene script (or an agent) writes against. See director/README.md.

   const film = await Director.create({ quality: "ultra", fps: 30, resolution: [1080, 1920], seed: 42 });
   const host = await film.spawnCharacter("Theo");
   const car = await film.spawnVehicle("marlin", { at: [160, 150], yaw: 1.9 });
   film.at(0.2, () => host.wave());
   film.at(1, () => host.say({ text: "This is The Vela Keys.", pronunciation: "This is the Vee Lah Keys." }));
   film.shot(0, film.camera("closeup", { target: host, focal: 50 }));
   await film.render("trailer");

   Times passed to at(), shot(), title() and speed() are film seconds (the output's clock). */
import * as THREE from "three";
import { Runtime } from "./runtime.js?v=dev";
import { Host, Car, where } from "./actors.js?v=dev";
import { RIGS, Operator } from "./cameras.js?v=dev";
import { FilmAudio, wav } from "./audio.js?v=dev";
import { LOOKS } from "./post.js?v=dev";
import { HOST } from "./cast.js?v=dev";

const parseClock = (s) => { if (typeof s === "number") return s; const m = /^(\d{1,2}):(\d{2})\s*(am|pm)?$/i.exec(String(s).trim()); if (!m) throw new Error("Director: time like 17:45 or 5:45 pm"); let h = +m[1] % 24; if (m[3]) h = (h % 12) + (/pm/i.test(m[3]) ? 12 : 0); return h * 60 + +m[2]; };

export class Film {
  constructor(rt, o) {
    this.rt = rt; this.o = o; this.api = rt.api; this.fps = o.fps; this.time = 0; this.simTime = 0; this.frame = 0;
    this.events = []; this.waits = []; this.onces = []; this.shots = []; this.titles = []; this.ramps = []; this.grades = [];
    this.impacts = []; this.cast = []; this.recorders = []; this.music = null; this.duration = o.duration || 0;
    this.audio = new FilmAudio(this);
    this.op = new Operator(this, rt.cam);
    this.police = new PoliceDirector(this);
    // traffic choreography: take civilian cars out of a scene (do it on a cut), or slow everyone down
    this.traffic = {
      clear: (near, r = 40) => { const T = this.api.traffic, P = where(near, this, new THREE.Vector3()); let n = 0; for (const c of T.cars) if (c.active && !c.cop && !c.taken && c !== this.api.vehicles.car && Math.hypot(c.x - P.x, c.z - P.z) < r) { T.release(c); n++; } return n; },
      // every civilian car within r of a path (points), for a clean run down a street
      clearRoute: (pts, r = 14, o = {}) => { const T = this.api.traffic; let n = 0; const P = pts.map((p) => (Array.isArray(p) ? { x: p[0], z: p[p.length - 1] } : p));
        const near = (c, r) => { for (let i = 0; i < P.length - 1; i++) { const a = P[i], b = P[i + 1], tx = b.x - a.x, tz = b.z - a.z, L2 = tx * tx + tz * tz || 1, k = Math.max(0, Math.min(1, ((c.x - a.x) * tx + (c.z - a.z) * tz) / L2)); if (Math.hypot(c.x - a.x - tx * k, c.z - a.z - tz * k) < r) return true; } return false; };
        // parked cars right on the line go too (o.parked: how close, in metres)
        const V = this.api.vehicles, pr = o.parked ?? 0;
        if (pr) for (const c of V.cars.slice()) if (c !== V.car && !c.director && near(c, pr)) { if (c.obb) { this.api.world.grid.remove(c.obb); c.obb = null; } V.fleet.drop(c); c.hidden = true; V.cars.splice(V.cars.indexOf(c), 1); n++; }
        for (const c of T.cars) { if (!c.active || c.cop || c.taken || c === this.api.vehicles.car) continue;
          for (let i = 0; i < P.length - 1; i++) { const a = P[i], b = P[i + 1], tx = b.x - a.x, tz = b.z - a.z, L2 = tx * tx + tz * tz || 1, k = Math.max(0, Math.min(1, ((c.x - a.x) * tx + (c.z - a.z) * tz) / L2));
            if (Math.hypot(c.x - a.x - tx * k, c.z - a.z - tz * k) < r) { T.release(c); n++; break; } } }
        return n; },
      panic: (near, r = 60) => { const P = where(near, this, new THREE.Vector3()); this.api.traffic.panic(P.x, P.z, r, false); }
    };
    // impacts shake nearby cameras and get logged for the edit
    const V = this.api.vehicles, hit0 = V.hit.bind(V);
    this.impactWatch = [];
    V.hit = (c, p, n, v, ...rest) => {
      if (v > 4 && p) {
        this.impacts.push({ t: this.time, x: p[0], z: p[1], v });
        for (const W of this.impactWatch) if (!W.fired && v >= W.min && this.time >= W.after && Math.hypot(W.car.x - p[0], W.car.z - p[1]) < W.radius) { W.fired = true; W.fn({ t: this.time, x: p[0], z: p[1], v }); }
      }
      return hit0(c, p, n, v, ...rest);
    };
  }
  /* ---- the world ---- */
  ground(x, z) { return this.api.world.heightAt(x, z); }
  /* runs fn once, inside the simulation, the first time the car takes a hit of at least o.min m/s (after film time o.after) */
  onImpact(target, o, fn) {
    if (typeof o === "function") { fn = o; o = {}; }
    const car = target.car || target;
    this.impactWatch.push({ car, fn, min: o.min ?? 8, after: o.after ?? 0, radius: o.radius ?? 4.5, fired: false });
    return this;
  }
  setTime(clock) { const m = parseClock(clock); this.rt.g.clock = m; this.api.setTime(m); return Promise.resolve(); }
  setWeather(name) { this.api.setWeather(name, true); return Promise.resolve(); }
  // a route along the city's lanes (the traffic's own route planner), as points a car can follow
  route(from, to, heading = null) {
    const T = this.api.traffic, nav = T.nav; if (!nav) return [from, to];
    const A = Array.isArray(from) ? { x: from[0], z: from[1] } : from, B = Array.isArray(to) ? { x: to[0], z: to[1] } : to;
    const a = nav.nearest(A.x, A.z, heading), b = nav.nearest(B.x, B.z);
    const lanes = nav.route(a, b, { turn: 1.5 }) || [a, b];
    let mid = [];
    for (const l of lanes) for (const p of l.pts) { const q = mid[mid.length - 1]; if (!q || Math.hypot(p.x - q.x, p.z - q.z) > 1.5) mid.push({ x: p.x, z: p.z }); }
    // join the lanes where they pass closest to the start and the end, not at their far ends
    const near = (P, from, to) => { let bi = from, bd = Infinity; for (let i = from; i < to; i++) { const d = Math.hypot(mid[i].x - P.x, mid[i].z - P.z); if (d < bd) { bd = d; bi = i; } } return bi; };
    const i0 = near(A, 0, Math.min(mid.length, 40)), i1 = near(B, Math.max(i0, mid.length - 60), mid.length);
    mid = mid.slice(Math.min(i0 + 1, i1), i1 + 1);
    return [{ x: A.x, z: A.z }, ...mid, { x: B.x, z: B.z }];
  }
  /* ---- the cast ---- */
  async spawnCharacter(name = "host", o = {}) {
    // the host is the game's player character (built from cast.js); there is one per film
    if (this.host) throw new Error("Director: one host per film for now; use film.locals() for people on the street");
    const h = this.host = new Host(this, typeof name === "string" ? name : "Host");
    if (o.at) h.place(o.at, o.yaw);
    this.cast.push(h);
    return h;
  }
  async spawnVehicle(model, o = {}) { const c = Car.spawn(this, model, o); this.cast.push(c); return c; }
  // real pedestrians from the game near a point, nearest first
  locals(near, n = 4) { const P = where(near, this, new THREE.Vector3()); const peds = (this.api.peds?.peds || []).filter((p) => p.h.group.visible && !p.dead && !p.inCar); return peds.sort((a, b) => a.h.group.position.distanceTo(P) - b.h.group.position.distanceTo(P)).slice(0, n); }
  /* ---- the timeline ---- */
  at(t, fn) { (this.scheduled = this.scheduled || []).push(t); this.events.push({ t, fn, i: this.events.length }); this.events.sort((a, b) => a.t - b.t || a.i - b.i); return this; }
  wait(sec, cb) { const p = new Promise((r) => this.waits.push({ t: this.time + sec, r })); if (cb) p.then(cb); return p; }
  once(fn) { this.onces.push(fn); }
  camera(kind, o = {}) { const R = RIGS[kind]; if (!R) throw new Error("Director: no camera kind " + kind + " (" + Object.keys(RIGS).join(", ") + ")"); const r = new R(this, o); r.kind = kind; return r; }
  // cut to a camera at film time t, or blend into it over o.blend seconds
  shot(t, rig, o = {}) { this.shots.push({ t, rig, blend: o.blend || 0, name: o.name || rig.name, t0: t }); this.shots.sort((a, b) => a.t - b.t); return this; }
  // more cameras filming the same frames as their own image sequences (the same physical event, other angles)
  record(name, rigOrFn, o = {}) { this.recorders.push({ name, rig: rigOrFn, from: o.from ?? 0, to: o.to ?? Infinity }); return this; }
  // slow motion and speed ramps: from t, the simulation runs at scale x real time, eased in over ramp seconds
  speed(t, scale, o = {}) { this.ramps.push({ t, scale, ramp: o.ramp || 0 }); this.ramps.sort((a, b) => a.t - b.t); return this; }
  grade(t, look, o = {}) { this.grades.push({ t, look: typeof look === "string" ? Object.assign({}, LOOKS[look]) : look, blend: o.blend || 0 }); this.grades.sort((a, b) => a.t - b.t); return this; }
  // overlays drawn on top of the frame: draw(ctx, k, W, H, local) with k 0..1 across the title
  title(t, dur, draw) { this.titles.push({ t, dur, draw }); return this; }
  setMusic(file, o = {}) { this.music = Object.assign({ file, at: 0, gain: 0.8, duck: 0.35, fadeOut: 2 }, o); return this; }
  // log what fn returns every `every` seconds of film time (headless renders print it): for checking a scene without drawing it
  trace(every, fn) { let next = 0; this.rt.after.push((phase) => { if (phase === "after" && this.time >= next) { next = this.time + every; try { console.log("trace", this.time.toFixed(2), JSON.stringify(fn(this))); } catch (e) { console.log("trace error", e.message); } } }); return this; }
  /* ---- the clock ---- */
  scaleAt(t) {
    let s = 1, prev = 1;
    for (const r of this.ramps) { if (t < r.t) break; const k = r.ramp ? Math.min(1, (t - r.t) / r.ramp) : 1; s = prev + (r.scale - prev) * k; prev = r.scale; }
    return s;
  }
  shakeAt(p) {
    let s = 0;
    for (const I of this.impacts) { const age = this.time - I.t; if (age < 0 || age > 1.5) continue; const d = Math.hypot(p.x - I.x, p.z - I.z); s += Math.min(1.5, I.v / 18) * Math.exp(-age * 4) / Math.max(1, d / 8); }
    return Math.min(1.2, s);
  }
  lookAt(t) {
    let L = Object.assign({}, LOOKS.film), prev = null;
    for (const g of this.grades) { if (t < g.t) break; const k = g.blend ? Math.min(1, (t - g.t) / g.blend) : 1; const base = prev || LOOKS.film; L = mixLook(base, g.look, k); prev = g.look; }
    return L;
  }
  activeShot(t) {
    let cur = null, prev = null;
    for (const s of this.shots) { if (s.t > t) break; prev = cur; cur = s; }
    if (!cur) return null;
    const k = cur.blend ? (t - cur.t) / cur.blend : 1;
    return { cur, prev: k < 1 ? prev : null, k };
  }
  // run what's due, then step the simulation one output frame
  advance() {
    const dt = 1 / this.fps, t = this.time;
    while (this.events.length && this.events[0].t <= t + 1e-6) { const e = this.events.shift(); try { e.fn(this); } catch (err) { console.error("Director: event at", e.t, err); } }
    for (const w of this.waits.splice(0)) { if (w.t <= t + 1e-6) w.r(); else this.waits.push(w); }
    const once = this.onces.splice(0); for (const f of once) f();
    const sdt = dt * this.scaleAt(t);
    this.rt.step(sdt);
    this.simTime += sdt; this.time += dt; this.frame++;
  }
  // film the current frame with the active shot (or a given rig) and finish it
  draw(rig) {
    rig = rig || this.override;   // the editor's free camera
    const t = this.time, A = rig ? { cur: { rig, t0: 0 }, prev: null, k: 1 } : this.activeShot(t);
    if (!A) return;
    if (A.cur !== this._lastShot) { this.op.cut = !A.prev; this._lastShot = A.cur; }
    this.rt.cam.aspect = this.rt.width / this.rt.height;
    const look = this.op.apply(A.cur, A.prev, A.k, t, 1 / this.fps);
    const L = Object.assign(this.lookAt(t), A.cur.rig.grade ? LOOKS[A.cur.rig.grade] || A.cur.rig.grade : {});
    if (A.cur.rig.dof) { L.focus = A.cur.rig.focusDistance(); L.fstop = A.cur.rig.dof.fstop || A.cur.rig.dof.aperture || 2.8; }
    L.overlay = this.paintTitles(t);
    this.rt.render(this.rt.cam, Object.assign(look, L));
  }
  paintTitles(t) {
    const live = this.titles.filter((T) => t >= T.t && t < T.t + T.dur);
    const key = live.map((T) => T.t).join(",");
    if (!live.length && !this._titleKey) return false;
    const ctx = this.rt.post.overlay(), W = this.rt.width, H = this.rt.height;
    ctx.clearRect(0, 0, W, H);
    for (const T of live) { ctx.save(); T.draw(ctx, (t - T.t) / T.dur, W, H, t - T.t, T.dur); ctx.restore(); }
    this._titleKey = key || null;
    return live.length > 0;
  }
  /* ---- output ---- */
  // render the film: headless (the render tool collects frames and stems) or as a live preview on the page
  async render(name = "film", o = {}) {
    const duration = o.duration || this.duration || (this.shots.length ? this.shots[this.shots.length - 1].t + 4 : 10);
    const N = Math.round(duration * this.fps), host = window.__directorHost;
    const R = window.DIRECTOR_CLOCK.real;
    let from = o.from || 0;
    if (host) from = Math.max(from, (await host.begin({ name, fps: this.fps, width: this.rt.width, height: this.rt.height, frames: N, duration, cameras: ["main", ...this.recorders.map((r) => r.name)] })) || 0);
    let lastPaint = R.now();
    for (let f = 0; f < N; f++) {
      this.advance();
      if (host) {
        if (f < from) continue;   // a resumed render re-simulates up to where it stopped without drawing
        if (host.range && (this.time < host.range[0] || this.time > host.range[1])) continue;   // --range / --no-draw: simulate, don't film
        this.draw(); await host.frame("main", f, b64(this.rt.readPixels()));
        for (const rec of this.recorders) { if (this.time < rec.from || this.time > rec.to) continue; const rig = typeof rec.rig === "function" && !rec.rig.solve ? rec.rig(this.time) : rec.rig; this.draw(rig); await host.frame(rec.name, f, b64(this.rt.readPixels())); }
      } else {
        // preview (the editor): run to where it was asked to start without drawing, then play, pause and step
        if (this.skipTo && this.time < this.skipTo) { if (f % 30 === 0) await new Promise((r) => R.setTimeout(r, 0)); continue; }
        this.draw();
        while (this.paused && !this.stepOnce && !(o.signal && o.signal.aborted)) await new Promise((r) => R.setTimeout(r, 50));
        this.stepOnce = false;
        if (o.onFrame) o.onFrame(f, N);
        const wait = Math.max(0, 1000 / this.fps - (R.now() - lastPaint)); await new Promise((r) => R.setTimeout(r, wait)); lastPaint = R.now();
        if (o.signal && o.signal.aborted) break;
      }
    }
    if (host) {
      const dlg = await this.audio.dialogueStem(duration);
      await host.stem("dialogue", b64(wav(dlg)));
      await host.stem("sfx-log", btoa(unescape(encodeURIComponent(JSON.stringify(this.rt.sfxLog.filter((e) => e.t <= duration))))));
      await host.end({ music: this.music, lines: this.audio.lines.map((L) => ({ t: L.t, dur: L.dur, text: L.text })), cues: this.audio.cues, impacts: this.impacts, shots: this.shots.map((s) => ({ t: s.t, name: s.name, kind: s.rig.kind })) });
    }
    return { frames: N, duration };
  }
}

function mixLook(a, b, k) {
  const out = {};
  for (const key of new Set([...Object.keys(a), ...Object.keys(b)])) {
    const x = a[key], y = b[key] ?? x;
    out[key] = Array.isArray(x) ? x.map((v, i) => v + ((y[i] ?? v) - v) * k) : typeof x === "number" && typeof y === "number" ? x + (y - x) * k : k < 0.5 ? x : y;
  }
  return out;
}
function b64(u8) { let s = ""; const C = 0x8000; for (let i = 0; i < u8.length; i += C) s += String.fromCharCode.apply(null, u8.subarray(i, i + C)); return btoa(s); }

/* The police, through the game's own wanted system: units dispatch, chase, box and ram for real. */
class PoliceDirector {
  constructor(film) { this.film = film; }
  get p() { return this.film.api.police; }
  // the host's car becomes the suspect; level is the wanted level (stars)
  startPursuit(car, o = {}) {
    const P = this.p, pl = this.film.api.player;
    P.setLevel(o.level || 2); P.seen = true; if (P.last) P.last.copy(pl.pos);
    return this;
  }
  level(n) { this.p.setLevel(n); return this; }
  stop() { this.p.setLevel(0); return this; }
  get cruisers() { return (this.film.api.traffic.cars || []).filter((c) => c.cop && c.active); }
  // the cruiser nearest a point or a car (for aiming a camera at whoever's closing in)
  nearest(to) { const P = where(to, this.film, new THREE.Vector3()); let best = null, bd = Infinity; for (const c of this.cruisers) { const d = Math.hypot(c.x - P.x, c.z - P.z); if (d < bd) { bd = d; best = c; } } return best ? { car: best, dist: bd } : null; }
}

export const Director = {
  async create(o = {}) {
    const opts = Object.assign({ quality: "ultra", fps: 30, resolution: [1920, 1080], seed: 42, supersample: 1, cinematic: true }, o);
    if (window.__directorHost && window.__directorHost.opts) Object.assign(opts, window.__directorHost.opts);
    if (opts.gore) window.LT_SET.set("gore", opts.gore);   // full | medium | low | confetti | none (the game's own setting)
    const rt = new Runtime({ resolution: opts.resolution, fps: opts.fps, seed: opts.seed, supersample: opts.supersample, cinematic: opts.cinematic, character: opts.host || HOST, peds: opts.peds, cars: opts.cars, quality: opts.quality });
    await rt.boot(opts.mount || document.getElementById("viewport") || document.body, opts.progress);
    const film = new Film(rt, opts);
    window.__film = film;
    return film;
  }
};
