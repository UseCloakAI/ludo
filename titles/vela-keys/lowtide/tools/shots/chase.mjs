/* How a police chase goes, on a stepped clock: a scripted driver takes a car, lets the first cruiser arrive, then runs for it
   through real streets the way a player would (about 50 mph on the straights, braking for corners).
   node lowtide/tools/shots/chase.mjs [--stars 1] [--seeds 1,2,3] [--diff easy|normal|hard] [--quality high|low] [--run 90: seconds of running]
        [--hide: once they've lost sight of you for 12 s, pull over and sit tight] [--foot] [--time 12] [--pics <dir>] [--v 22: m/s on a straight] [--check] */
import { createRequire } from "node:module"; import http from "node:http"; import fs from "node:fs"; import path from "node:path"; import { fileURLToPath } from "node:url"; import { TYPES } from "./types.mjs";
const { chromium } = createRequire(import.meta.url)("playwright"), argv = process.argv.slice(2), flag = (k, d) => { const i = argv.indexOf("--" + k); return i < 0 ? d : argv[i + 1] && !argv[i + 1].startsWith("--") ? argv[i + 1] : true; }, ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const srv = http.createServer((q, r) => { const f = path.join(ROOT, decodeURIComponent(new URL(q.url, "http://x").pathname)); fs.readFile(f, (e, b) => { r.writeHead(e ? 404 : 200, { "content-type": TYPES[path.extname(f)] || "application/octet-stream" }); r.end(b); }); }); await new Promise((o) => srv.listen(0, "127.0.0.1", o));
const pics = flag("pics"), b = await chromium.launch({ args: ["--use-angle=swiftshader", "--enable-unsafe-swiftshader"] }); let bad = 0;
const o = { stars: +flag("stars", 1), diff: flag("diff", "easy"), run: +flag("run", 90), hide: !!flag("hide", false), foot: !!flag("foot", false), time: +flag("time", 12), v: +flag("v", 22), pics: !!pics, trace: !!flag("trace", false) };
for (const seed of String(flag("seeds", "1,2")).split(",")) {
  const p = await b.newPage({ viewport: pics ? { width: 960, height: 540 } : { width: 320, height: 180 } });
  p.on("pageerror", (e) => { console.log("page error:", (e.stack || e.message).slice(0, 400)); bad++; });
  await p.goto(`http://127.0.0.1:${srv.address().port}/tools/shots/index.html?quality=${flag("quality", "low")}&seed=${seed}`); await p.waitForFunction(() => window.SHOT_READY || window.SHOT_ERR, null, { timeout: 100000 });
  const r = await p.evaluate(async (o) => {
    const a = SHOT.api, C = a.police, V = a.vehicles, T = a.traffic, P = a.player, dt = 1 / 30, out = { gaps: [], log: [], pics: [] };
    const D = (await import("../../game/dispatch.js?v=dev")).DIFFS[o.diff]; Object.defineProperty(C, "D", { configurable: true, get: () => D });
    SHOT.place({ x: 24, z: 300, yaw: 0, time: o.time }); SHOT.step(20);
    const lane = T.nav.nearest(24, 300), c = V.cars.find((k) => k.m && !k.hidden && !k.wreck && !/police|swat/.test(k.m.livery || "")) || V.cars[0];
    const at = (l, s) => { let L = 0; for (let i = 1; i < l.pts.length; i++) { const p = l.pts[i - 1], q = l.pts[i], d = Math.hypot(q.x - p.x, q.z - p.z); if (L + d >= s) { const k = (s - L) / d; return { x: p.x + (q.x - p.x) * k, z: p.z + (q.z - p.z) * k, a: Math.atan2(q.x - p.x, q.z - p.z) }; } L += d; } const q = l.pts[l.pts.length - 1]; return { x: q.x, z: q.z, a: 0 }; };
    if (!o.foot) { const s = at(lane, lane.L * 0.3); if (c.obb) { a.world.grid.remove(c.obb); c.obb = null; } if (c.slot) { c.slot.car = null; c.slot = null; } Object.assign(c, { x: s.x, z: s.z, a: s.a, speed: 0, vx: 0, vz: 0, om: 0, y: a.world.heightAt(s.x, s.z) }); V.seated(c); }
    C.setLevel(o.stars);
    const near = () => { let m = 1e9; for (const u of C.units) if (u.car?.active && !u.car.wreck && u.car !== V.car && !u.perim) m = Math.min(m, Math.hypot(u.car.x - P.pos.x, u.car.z - P.pos.z)); return m; };
    a.life.die = a.life.bust = () => {}; C.crime = () => {};   // just the chase: nothing it runs over counts
    const keep = () => { a.life.hp = 100; a.life.busted = false; C.arrestT = 0; if (a.life.health !== undefined) a.life.health = 100; if (V.car) { Object.assign(V.car, { health: 100, pwr: 1, miss: 0, stalled: false, flats: false }); if (V.car.dmg?.engine) V.car.dmg.engine = 0; } };
    let t = 0; for (; t < 25 && near() > 26; t += dt) { SHOT.g.tick(dt); keep(); } out.arrived = +t.toFixed(1);
    // the driver: follows lanes, away from the nearest cruiser at each junction, never back the way it came
    const path = [lane]; let seg = 0, s = lane.L * 0.3; const seen = new Map();
    const grow = () => { const l = path[path.length - 1]; let best = null, bs = -1e9; for (const m of l.out) { if (m.e === l.e || !m.out.length) continue; let d = 60; for (const u of C.units) if (u.car?.active) d = Math.min(d, Math.hypot(u.car.x - m.mid.x, u.car.z - m.mid.z)); const e = m.pts[m.pts.length - 1]; const q = d - (seen.get(m.e) || 0) * 40 + a.R?.() * 0 + ((m.nid * 7919 + o.seed * 104729) % 97) * 0.35; if (q > bs) { bs = q; best = m; } } best ||= l.out[0]; seen.set(best.e, (seen.get(best.e) || 0) + 1); path.push(best); };
    const pad = { on: true, r2: 0, l2: 0, lx: 0, ly: 0, rx: 0, ry: 0 }; let stopped = false, stuck = 0, sx = 0, sz = 0, dark = 0, prev = "", lostT = null;
    const ahead = (d) => { let k = seg, u = s + d; while (true) { if (k >= path.length - 1) grow(); const L = path[k].L; if (u <= L) return at(path[k], u); u -= L + 6; k++; if (u < 0) u = 0; } };
    const t0 = t; let sees = 0, n = 0, contact = 0, close = 0, dist = 0, loops = 0, close2 = 0, units = 0, peak = 0, picT = 0;
    const end = o.run + (o.hide ? 120 : 0) + t0;
    for (; t < end; t += dt) {
      const run = t - t0, car = V.car, hiding = o.hide && run > 15 && !C.seen && (dark += dt) > 12; if (C.seen) dark = 0;
      if (o.foot) { const q = ahead(4); P.pos.x += 0; }
      else if (car) {
        // keep our place on the path
        let bd = 1e9, bs = s; for (let u = Math.max(0, s - 6); u < Math.min(path[seg].L, s + 14); u += 1) { const q = at(path[seg], u), d = Math.hypot(q.x - car.x, q.z - car.z); if (d < bd) { bd = d; bs = u; } } s = bs;
        if (path[seg].L - s < 3.5) { if (seg >= path.length - 1) grow(); seg++; s = 0; }
        const v = Math.hypot(car.vx, car.vz), q = ahead(5 + v * 0.55), q2 = ahead(12 + v * 1.5), fx = Math.sin(car.a), fz = Math.cos(car.a);
        const dx = q.x - car.x, dz = q.z - car.z, al = Math.atan2(dx * fz - dz * fx, dx * fx + dz * fz), d2x = q2.x - car.x, d2z = q2.z - car.z, a2 = Math.abs(Math.atan2(d2x * fz - d2z * fx, d2x * fx + d2z * fz));
        let want = Math.max(8, o.v * (1 - Math.min(0.62, a2 * 0.95))); if (hiding || stopped) { want = 0; stopped = true; }
        if (stopped && C.seen) stopped = false;
        pad.lx = Math.max(-1, Math.min(1, -al * 2.2)); pad.r2 = want > v ? 1 : 0; pad.l2 = v > want + 2 || (want === 0 && v > 0.8) ? 1 : 0;
        // wedged against something: a real driver backs out; here it's put back on its lane so every run gets a fair go
        if (want && (stuck += dt) > 2.5) { if (Math.hypot(car.x - sx, car.z - sz) < 5) { const q = at(path[seg], Math.min(path[seg].L - 4, s + 4)); Object.assign(car, { x: q.x, z: q.z, a: q.a, om: 0, vx: Math.sin(q.a) * 9, vz: Math.cos(q.a) * 9 }); out.jams = (out.jams || 0) + 1; } stuck = 0; sx = car.x; sz = car.z; }
        a.input.pad = pad;
      }
      const x0 = P.pos.x, z0 = P.pos.z; SHOT.g.tick(dt); keep(); dist += Math.min(3, Math.hypot(P.pos.x - x0, P.pos.z - z0)); n++;
      const g = near(); if (C.seen) sees++; if (g < 30) close++; if (g < 60) close2++; if (g < 5.2) contact += dt;
      const k = C.units.filter((u) => u.car?.active && u.car.pursue && Math.hypot(u.car.x - P.pos.x, u.car.z - P.pos.z) < 90).length; units += k; peak = Math.max(peak, k);
      const st = C.level + (C.level ? C._hudState || "" : ""); if (st !== prev) { out.log.push(`${run.toFixed(1)}s ${prev || "-"}>${st || "clear"}`); prev = st; }
      if (o.trace && n % 60 === 0) out.log.push(`   ${run.toFixed(0)}s ${P.pos.x | 0},${P.pos.z | 0} v${(V.car ? Math.hypot(V.car.vx, V.car.vz) : 0).toFixed(0)} | ` + C.units.map((u) => u.car ? `${u.car.role || "?"}${u.perim ? "P" : ""}${u.roadblock ? "R" : ""}:${Math.hypot(u.car.x - P.pos.x, u.car.z - P.pos.z) | 0}m v${(u.car.speed || 0).toFixed(0)} ${u.car.mode || ""}${u.car.ai ? "" : "/out"}${u.car.hb ? "/spin" : ""}${u.car.maneuver ? "/" + u.car.maneuver : ""}${u.car.target?.trail ? "/trail" : ""}` : "").join("  "));
      if (o.pics && (picT += dt) > 3) { picT = 0; const w = P.pos, h = V.car?.a || 0, y = w.y + 1, sn = Math.sin(h), cs = Math.cos(h); out.pics.push(SHOT.still({ pos: [w.x + sn * 9 + cs * 3, y + 2.6, w.z + cs * 9 - sn * 3], at: [w.x - sn * 12, y, w.z - cs * 12], fov: 62 }));   /* looking back past the car at whoever's behind */ }
      if (!C.level) { t += dt; break; }
    }
    return Object.assign(out, { got: C.level, ran: +(t - t0).toFixed(1), dist: dist | 0, seen: +(sees / n).toFixed(2), within30: +(close / n).toFixed(2), within60: +(close2 / n).toFixed(2), contact: +contact.toFixed(1), units: +(units / n).toFixed(1), peak });
  }, { ...o, seed: +seed });
  const { gaps, log, pics: im, ...sum } = r; console.log(`seed ${seed}`, JSON.stringify(sum)); console.log("  " + log.join(o.trace ? "\n  " : ", "));
  if (pics) { fs.mkdirSync(pics, { recursive: true }); im.forEach((u, i) => fs.writeFileSync(path.join(pics, `s${seed}-${String(i).padStart(2, "0")}.png`), Buffer.from(u.split(",")[1], "base64"))); }
  if (flag("check") && (o.hide ? r.got || r.ran < 40 : r.ran < o.run - 1)) { console.log("FAIL", o.hide ? "hiding should work, but not at once" : "shaken off just by driving away"); bad++; }
  await p.close();
}
await b.close(); srv.close(); process.exit(bad ? 1 : 0);
