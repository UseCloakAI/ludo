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
import { ShotCheck } from "./check.js?v=dev";
import { Atmosphere } from "./atmosphere.js?v=dev";
import { subtitle } from "./titles.js?v=dev";
import { Joins, way } from "./joins.js?v=dev";
import { HOST } from "./cast.js?v=dev";

const parseClock = (s) => { if (typeof s === "number") return s; const m = /^(\d{1,2}):(\d{2})\s*(am|pm)?$/i.exec(String(s).trim()); if (!m) throw new Error("Director: time like 17:45 or 5:45 pm"); let h = +m[1] % 24; if (m[3]) h = (h % 12) + (/pm/i.test(m[3]) ? 12 : 0); return h * 60 + +m[2]; };

export class Film {
  constructor(rt, o) {
    this.rt = rt; this.o = o; this.api = rt.api; this.fps = o.fps; this.time = 0; this.simTime = 0; this.frame = 0;
    this.events = []; this.waits = []; this.onces = []; this.shots = []; this.titles = []; this.ramps = []; this.grades = [];
    this.joins = new Joins(); this.subs = []; this.impacts = []; this.cast = []; this.recorders = []; this.music = null; this.duration = o.duration || 0;
    this.audio = new FilmAudio(this); this.check = new ShotCheck(this);
    rt.now = () => this.time;   // sounds are logged in film time, so they stay with the picture through slow motion
    // the shapes this film is made in. Every shape has its own camera and operator; all of them film the same simulation
    this.views = Object.entries(o.formats || { main: o.resolution }).map(([name, [w, h]]) => {
      const cam = new THREE.PerspectiveCamera(40, w / h, 0.2, 4200);
      return { name, w, h, cam, op: new Operator(this, cam, name) };
    });
    this.view = this.views.find((v) => v.name === o.shape) || this.views[0];   // the one the quick preview shows
    this.police = new PoliceDirector(this); this.atmosphere = new Atmosphere(this);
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
    // extras: keep people off a stretch of pavement while a camera is using it. test(x, z) says where; from and to are film times
    this.extras = { keepOff: (test, from = 0, to = Infinity) => { rt.after.push((p) => { if (p !== "after" || this.time < from || this.time > to) return; for (const pd of this.api.peds?.peds || []) if (!pd.active && !pd.inCar && test(pd.h.group.position.x, pd.h.group.position.z)) pd.h.group.visible = false; }); return this; },
      // leave passing traffic within r metres of a lens out of the picture (it still drives there)
      clearLens: (r = 6, from = 0, to = Infinity) => { this.lens = { r, from, to }; return this; } };
    // a hit on film: the game's own sparks and smoke, more of them, at the point where the cars really met
    this.effects = { burst: (x, y, z, dir = [0, 0.5, 0], o = {}) => window.DIRECTOR_CLOCK.aside(() => {
      const fx = this.api.vehicles.fx, d = new THREE.Vector3(...dir), at = new THREE.Vector3();
      for (let i = 0; i < (o.sparks ?? 5); i++) fx.sparks(at.set(x + (Math.random() - 0.5) * 0.7, y + Math.random() * 0.4, z + (Math.random() - 0.5) * 0.7), 18, d, (o.speed ?? 7) * (0.5 + Math.random() * 0.7), i % 2 ? 0xffb050 : 0xffd9a0, o.life ?? 1.1);
      for (let i = 0; i < (o.smoke ?? 6); i++) fx.puff(at.set(x + (Math.random() - 0.5) * (o.spread ?? 2), y - 0.2 + Math.random() * 0.7, z + (Math.random() - 0.5) * (o.spread ?? 2)), new THREE.Vector3(d.x * (0.3 + Math.random()), 0.5 + Math.random() * 0.6, d.z * (0.3 + Math.random())), (o.size ?? 2.6) * (0.7 + Math.random() * 0.6), (o.last ?? 2.6) * (0.7 + Math.random() * 0.5), 0xb8b4bc, o.density ?? 0.4);
    }) };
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
  // the sky, hour and wet streets for the picture only (see atmosphere.js); a shot can carry its own: film.shot(t, rig, { sky })
  sky(S) { this.atmosphere.S = Object.assign(this.atmosphere.S || {}, S); return this; }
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
  // cut to a camera at film time t, or blend into it over o.blend seconds. A film in several shapes passes one camera
  // per shape, { tall: rig, wide: rig }, or a single rig for all of them
  shot(t, rig, o = {}) {
    const rigs = rig.solve ? null : rig; if (rigs) rig = rigs[this.view.name] || Object.values(rigs)[0];
    this.shots.push({ t, rig, rigs, blend: o.blend || 0, name: o.name || rig.name, t0: t, subject: o.subject || null, clear: o.clear, sky: o.sky || null }); this.shots.sort((a, b) => a.t - b.t); return this; }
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
    if (this.joins.list.length) Object.assign(L, this.joins.flareAt(t));
    return L;
  }
  // how one shot becomes the next (joins.js)
  transition(t, kind, o) { this.joins.add(t, kind, o); return this; }
  /* subtitles: [{ t, dur, text }], drawn plainly in every shape clear of phone buttons, and written out as an .srt beside the film */
  captions(lines, o = {}) { for (const L of lines) { this.subs.push(L); this.title(L.t, L.dur, subtitle(L.text, o)); } this.subs.sort((a, b) => a.t - b.t); return this; }
  // a street measured in metres along it (joins.js)
  way(points) { return way(points, (x, z) => this.ground(x, z)); }
  rigOf(s, view = this.view) { return s.rigs && s.rigs[view.name] || s.rig; }
  // the shot after this moment, if it's no more than `within` seconds away: its operator gets into position early
  comingShot(t, view, within = 0.6) { const s = this.shots.find((q) => q.t > t + 1e-6); return s && s.t - t <= within ? { rig: this.rigOf(s, view), t0: s.t0 } : null; }
  activeShot(t, view = this.view) {
    let cur = null, prev = null;
    for (const s of this.shots) { if (s.t > t + 1e-6) break; prev = cur; cur = s; }
    if (cur) cur = { rig: this.rigOf(cur, view), t: cur.t, t0: cur.t0, blend: cur.blend, name: cur.name, shot: cur };
    if (prev) prev = { rig: this.rigOf(prev, view), t: prev.t, t0: prev.t0, name: prev.name, shot: prev };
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
  // where every shape's camera is for the current step, with where it was a frame ago (for the shutter)
  poses(t = this.time) {
    const dt = 1 / this.fps, out = [];
    for (const v of this.views) {
      const A = this.activeShot(t, v); if (!A) { out.push(null); continue; }
      const P = v.op.follow(A.cur, A.prev, A.k, t, dt);
      out.push({ ...P, view: v, shot: A.cur, cut: v.op.cutNow });
    }
    this.check.step(t, out);
    return out;
  }
  // film the current frame with the active shot (or a given rig) and finish it
  draw(rig) {
    rig = rig || this.override;   // the editor's free camera
    const v = this.view, t = this.time, A = rig ? { cur: { rig, t0: 0 }, prev: null, k: 1 } : this.activeShot(t, v);
    if (!A) return;
    const cam = this.rt.cam; cam.aspect = this.rt.width / this.rt.height;
    const P = rig ? v.op.apart(rig, t, 1 / this.fps) : v.op.follow(A.cur, A.prev, A.k, t, 1 / this.fps), look = v.op.expose(cam, P);
    const L = Object.assign(this.lookAt(t), A.cur.rig.grade ? LOOKS[A.cur.rig.grade] || A.cur.rig.grade : {});
    if (P.focus) { L.focus = P.focus; L.fstop = P.fstop; }
    if (this.o.formats) { if (L.grain > 0.1) L.grain *= 0.045; if (L.contrast < 0.6) L.contrast = 1 + L.contrast * 0.5; }   // a film's grade is written for tools/cine; the preview has its own scales
    L.overlay = this.paintTitles(t);
    this.atmosphere.under(t, () => this.rt.render(cam, Object.assign(look, L)));
  }
  // hand the current step to the film renderer: the world, every shape's camera, the look and any titles
  async shoot(n) {
    const t = this.time, P = this.poses(t); if (P.some((p) => !p)) return;
    const look = {}; for (const [k, v] of Object.entries(this.lookAt(t))) if (Array.isArray(v)) v.forEach((x, i) => (look[k + i] = x)); else if (typeof v === "number") look[k] = v;
    look.time = t;
    const L = this.lens, subject = P[0]?.shot?.subject?.car;
    this.rt.extract.hide = L && t >= L.from && t <= L.to ? (c) => !c.cop && c !== subject && P.some((p) => Math.hypot(c.x - p.pos.x, c.z - p.pos.z) < L.r) : null;
    await this.atmosphere.under(t, () => this.rt.extract.frame(n, P.map((p) => ({ pos: p.pos, quat: p.quat, fov: p.fov, aspect: p.view.w / p.view.h, focus: p.focus, fstop: p.fstop, prev: p.prev })), look));
    const live = this.titles.filter((T) => t >= T.t && t < T.t + T.dur); if (!live.length) return;
    for (const v of this.views) {
      const c = (v.over ||= Object.assign(document.createElement("canvas"), { width: v.w, height: v.h })), ctx = c.getContext("2d", { willReadFrequently: true });
      ctx.clearRect(0, 0, v.w, v.h);
      for (const T of live) { ctx.save(); T.draw(ctx, (t - T.t) / T.dur, v.w, v.h, t - T.t, T.dur, v.name); ctx.restore(); }
      await this.rt.opt.film(`over/${v.name}/${String(n).padStart(5, "0")}.rgba`, new Uint8Array(ctx.getImageData(0, 0, v.w, v.h).data.buffer));
    }
  }
  paintTitles(t) {
    const live = this.titles.filter((T) => t >= T.t && t < T.t + T.dur);
    const key = live.map((T) => T.t).join(",");
    if (!live.length && !this._titleKey) return false;
    const ctx = this.rt.post.overlay(), W = this.rt.width, H = this.rt.height;
    ctx.clearRect(0, 0, W, H);
    for (const T of live) { ctx.save(); T.draw(ctx, (t - T.t) / T.dur, W, H, t - T.t, T.dur, this.view.name); ctx.restore(); }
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
    // the first and last frame each camera films: an extra camera may only run for part of the film, and so may the whole render
    const when = []; for (let f = 0, t = this.time; f < N; f++) when.push(t += 1 / this.fps);
    const span = (a, b) => { const fs = []; for (let f = 0; f < N; f++) { const t = when[f]; if (t >= a && t <= b && (!host?.range || (t >= host.range[0] && t <= host.range[1]))) fs.push(f); } return fs.length ? [fs[0], fs[fs.length - 1]] : null; };
    const spans = [span(0, Infinity), ...this.recorders.map((r) => span(r.from, r.to))];
    if (host) from = Math.max(from, (await host.begin({ name, fps: this.fps, width: this.rt.width, height: this.rt.height, frames: N, duration, cameras: ["main", ...this.recorders.map((r) => r.name)], spans, views: this.views.map((v) => ({ name: v.name, w: v.w, h: v.h })) })) || 0);
    const film = !!this.rt.extract;
    let lastPaint = R.now();
    for (let f = 0; f < N; f++) {
      this.advance();
      if (film) {   // the film renderer: write the step down, its frames are made afterwards
        if (!host.range || (this.time >= host.range[0] - 1 && this.time <= host.range[1])) { const L = host.only; if ((host.range && this.time < host.range[0] - 0.04) || (L && !L.includes(f) && !L.includes(f + 1))) this.poses(); else await this.shoot(f); }
        if (f % 30 === 0) console.log(`step ${f + 1}/${N}`);
        continue;
      }
      if (host) {
        if (host.check) this.poses();   // --no-draw: nothing is drawn, but every camera is still checked
        const extras = async (keep) => { for (const rec of this.recorders) { if (this.time < rec.from || this.time > rec.to) continue; const rig = typeof rec.rig === "function" && !rec.rig.solve ? rec.rig(this.time) : rec.rig; this.draw(rig); if (keep) await host.frame(rec.name, f, b64(this.rt.readPixels())); } };
        // a resumed render re-simulates up to where it stopped; the frame before that is drawn again, for its motion blur, and thrown away
        if (f < from) { if (f === from - 1) { this.draw(); await extras(false); } continue; }
        if (host.range && (this.time < host.range[0] || this.time > host.range[1])) continue;   // --range / --no-draw: simulate, don't film
        this.draw(); await host.frame("main", f, b64(this.rt.readPixels()));
        await extras(true);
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
    const problems = this.check.problems(); if (host && (film || host.check)) console.log(problems.length ? "Check these shots:\n  " + problems.join("\n  ") : `Every shot checked, nothing in the way (${this.check.log.size})`);
    if (host) {
      const dlg = await this.audio.dialogueStem(duration);
      await host.stem("dialogue", b64(wav(dlg)));
      await host.stem("sfx-log", btoa(unescape(encodeURIComponent(JSON.stringify(this.rt.sfxLog.filter((e) => e.t <= duration))))));
      await host.end({ problems, music: this.music, lines: this.audio.lines.map((L) => ({ t: L.t, dur: L.dur, text: L.text })), cues: this.audio.cues, captions: this.subs, impacts: this.impacts, shots: this.shots.map((s) => ({ t: s.t, name: s.name, kind: s.rig.kind })) });
    }
    return { frames: N, duration, problems };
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
  // bring a police car in where the story needs one: a unit of the game's own, put on the road at a place and speed. From then on
  // the game's police drive it. o: at [x, z], yaw, speed. Returns the car, or null if the game has none to spare
  unit(o = {}) {
    const P = this.p, T = this.film.api.traffic, [x, z] = o.at, c = T.spawnCop({ x, z }, null, { patrol: true, min: 0, max: 260 }); if (!c) return null;
    c.x = x; c.z = z; c.a = o.yaw ?? c.a; T.snapCop(c); c.x = x; c.z = z; c.a = o.yaw ?? c.a; c.speed = o.speed ?? 0; c.vx = Math.sin(c.a) * c.speed; c.vz = Math.cos(c.a) * c.speed; T.place(c);
    if (P.level > 0) { P.seen = true; P.patrols.push(c); P.mobilizePatrols(); }
    return c;
  }
  // only the units the director brings in: dispatch sends nobody of its own
  castOnly(on = true) { const P = this.p; if (on && !this.dispatch) { this.dispatch = P.dispatch; P.dispatch = () => {}; } else if (!on && this.dispatch) { P.dispatch = this.dispatch; this.dispatch = null; } return this; }
  // the police keep the suspect in sight until stopped, wherever the chase goes
  keepSight(on = true) { this.sight = on; if (!this.watching) { this.watching = true; this.film.rt.after.push((p) => { if (p === "before" && this.sight && this.p.level > 0) { this.p.seen = true; this.p.searchTime = 0; if (this.p.last) this.p.last.copy(this.film.api.player.pos); } }); } return this; }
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
    // a film in several shapes: the quick preview shows one of them (--shape)
    if (opts.formats && !window.__directorHost?.opts?.resolution) { const F = opts.formats, [w, h] = F[opts.shape] || Object.values(F)[0], k = opts.preview ? 360 / Math.min(w, h) : 1; opts.resolution = [Math.round(w * k / 2) * 2, Math.round(h * k / 2) * 2]; }
    if (opts.gore) window.LT_SET.set("gore", opts.gore);   // full | medium | low | confetti | none (the game's own setting)
    const rt = new Runtime({ resolution: opts.resolution, fps: opts.fps, seed: opts.seed, supersample: opts.supersample, cinematic: opts.cinematic, character: opts.host || HOST, peds: opts.peds, film: window.__directorHost && window.__directorHost.save, cars: opts.cars, quality: opts.quality });
    await rt.boot(opts.mount || document.getElementById("viewport") || document.body, opts.progress);
    const film = new Film(rt, opts);
    window.__film = film;
    return film;
  }
};
