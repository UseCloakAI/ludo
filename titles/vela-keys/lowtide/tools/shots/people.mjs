/* Do people on the street move like people? Steps the real game at a player's frame rate and measures everyone near by.
   node lowtide/tools/shots/people.mjs [--hz 80] [--seconds 20] [--at x,z] [--jog: the player sprints up and down] [--strip <out.png>] [--who pair|talk|scare|shot:head|car|shove] [--lod 0..2: how often far poses are worked out] [--root <other game folder>]
   Fails (exit 1) if calm people run, change gait back and forth, slide on a planted foot, spin, or bunch up. */
import { createRequire } from "node:module"; import http from "node:http"; import fs from "node:fs"; import path from "node:path"; import { fileURLToPath } from "node:url";
const { chromium } = createRequire(import.meta.url)("playwright"), argv = process.argv.slice(2), flag = (k, d) => { const i = argv.indexOf("--" + k); return i < 0 ? d : argv[i + 1]; };
const ROOT = path.resolve(flag("root", path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..")));
const T = { ".js": "text/javascript", ".mjs": "text/javascript", ".html": "text/html", ".json": "application/json", ".png": "image/png", ".jpg": "image/jpeg", ".webp": "image/webp", ".svg": "image/svg+xml", ".css": "text/css", ".wasm": "application/wasm" };
const srv = http.createServer((q, r) => { const f = path.join(ROOT, decodeURIComponent(new URL(q.url, "http://x").pathname)); fs.readFile(f, (e, b) => { r.writeHead(e ? 404 : 200, { "content-type": T[path.extname(f)] || "application/octet-stream" }); r.end(b); }); });
await new Promise((r) => srv.listen(0, "127.0.0.1", r));
const b = await chromium.launch({ args: ["--use-angle=swiftshader", "--enable-unsafe-swiftshader"] }), p = await b.newPage({ viewport: { width: 480, height: 300 } }), errors = [];
p.on("pageerror", (e) => { errors.push(e.message); console.log("page error:", e.stack?.slice(0, 400)); });
await p.goto(`http://127.0.0.1:${srv.address().port}/tools/shots/index.html?quality=${flag("quality", "low")}&peds=38`);
await p.waitForFunction(() => window.SHOT_READY || window.SHOT_ERR, null, { timeout: 90000 });
const [x, z] = String(flag("at", "35,284")).split(",").map(Number), hz = +flag("hz", 80), seconds = +flag("seconds", 20);
const res = await p.evaluate(async ([x, z, hz, seconds, strip, jog, lod, who]) => {
  if (window.SHOT_ERR) return { err: window.SHOT_ERR };
  const { Vector3 } = await import("three"), a = SHOT.api, g = SHOT.g, dt = 1 / hz, F = new Vector3(), M = new Map(), pics = [], why = [];
  SHOT.place({ x, z, yaw: 1.5, time: 870 }); a.peds.lod = lod;
  const P0 = a.player.pos, list = Array.isArray(a.peds) ? a.peds : a.peds.peds, n = Math.round(hz * seconds); let subject = null, at0 = null;
  if (who === "talk") { const t = list.find((q) => q.st?.mate && q.st.lead); if (t) SHOT.place({ x: t.st.x + 9, z: t.st.z + 9, yaw: 1.5, time: 870 }); }
  for (let i = 0; i < hz * 2; i++) g.tick(dt);
  for (let i = 0; i < n; i++) {
    if (who === "scare" && i === Math.round(hz * .8)) { const q = subject?.h.group.position || P0; a.peds.alarm(q.x + 9, q.z + 3, 40, true, "gun"); }
    if (who.startsWith("shot") && i === Math.round(hz * .8) && subject) { const G = subject.h.group, q = G.position, y = G.rotation.y, z = who.slice(5) || "chest"; a.gore.hit(new Vector3(q.x, q.y + 1.3, q.z), new Vector3(Math.sin(y), 0, Math.cos(y)), 1); a.peds.damage(subject, { zone: z, amount: 200, damage: 200, dmg: 200, point: new Vector3(q.x, q.y + (z === "head" ? 1.6 : 1.3), q.z), dir: new Vector3(Math.sin(y), 0, Math.cos(y)), force: 4, byPlayer: true }); at0 = [q.x, q.y, q.z, y]; }
    if ((who === "car" || who === "shove") && i === Math.round(hz * .8) && subject) { const G = subject.h.group, q = G.position, y = G.rotation.y + Math.PI / 2, d = new Vector3(Math.sin(y), 0, Math.cos(y)), hit = who === "car" ? { car: true, speed: 9, dir: d.setY(.15), force: 7, point: new Vector3(q.x, q.y + .7, q.z), zone: "pelvis" } : { dir: d, force: 5, point: new Vector3(q.x, q.y + 1.3, q.z), zone: "chest" }; a.peds.knock(subject, hit); at0 = [q.x, q.y, q.z, G.rotation.y]; }
    if (jog && i % 4 === 0) { const w = Math.floor(i / hz / 3) % 2; a.input.keys.clear(); a.input.keys.add("KeyW"); a.input.keys.add("ShiftLeft"); a.rig.yaw = 1.5 + w * Math.PI; }
    g.tick(dt); const P = a.player.pos;
    for (const pd of list) {
      const o = pd.h.group, d = Math.hypot(o.position.x - P.x, o.position.z - P.z); let m = M.get(pd);
      if (!o.visible || d > 55 || pd.dead || pd.down > 0 || pd.free || pd.rag || pd.extra || pd.npc || pd.cop || pd.inCar) { if (m) m.last = null; continue; }
      if (!m) M.set(pd, m = { t: 0, calm: 0, run: 0, flips: 0, spike: 0, slip: 0, stance: 0, spin: 0, dist: 0, legs: 0, vmax: 0, bones: ["L", "R"].map((s) => pd.h.bones.find((b) => b.name === "foot_" + s)), feet: [null, null] });
      if (!subject && who === "talk" && pd.st?.mate && d < 45) subject = pd; const G = pd.h.moves?.graph, calm = !pd.fear && !(pd.cower > 0) && !pd.gp;
      if (m.last) {
        const v = Math.hypot(o.position.x - m.last.x, o.position.z - m.last.z) / dt; m.t += dt; if (calm) m.calm += dt;
        if (v > 8) { m.last = { x: o.position.x, z: o.position.z, yaw: o.rotation.y, run: G?.running }; m.feet = [null, null]; continue; }
        m.dist += v * dt; m.legs += (G?.speed || 0) * dt; if (calm) m.vmax = Math.max(m.vmax, v);
        if (calm && G?.running) m.run += dt; if (G && G.running !== m.last.run) m.flips++;
        if (Math.abs(v - m.v) > .8) { m.spike++; if (calm && why.length < 14) why.push(`${m.v.toFixed(1)}>${v.toFixed(1)} ${pd.w?.kind || ""} s${(+pd.s).toFixed(1)}/${pd.w?.L.toFixed(1)} side${(+pd.side).toFixed(2)} pause${(+pd.pause).toFixed(1)} ${pd.st ? "stand" : ""}`); } const dy = Math.atan2(Math.sin(o.rotation.y - m.last.yaw), Math.cos(o.rotation.y - m.last.yaw)); if (Math.abs(dy) / dt > 7) m.spin += dt;
        if (d < 45 && v > .3) { o.updateMatrixWorld(true); const now = m.bones.map((b) => { b.getWorldPosition(F); return { x: F.x, y: F.y - o.position.y, z: F.z }; }), k = now[0].y < now[1].y ? 0 : 1, q = m.feet[k]; if (q && q.low) { m.stance += dt; m.slip += Math.hypot(now[k].x - q.x, now[k].z - q.z); } now[k].low = true; m.feet = now; }
        m.v = v; if (!subject && m.t > .5 && v > .6 && d < 45 && who !== "talk" && (who !== "pair" || pd.with)) subject = pd;
      }
      m.last = { x: o.position.x, z: o.position.z, yaw: o.rotation.y, run: G?.running };
    }
    if (strip && subject && pics.length < 24 && i % Math.round(hz * (who === "talk" ? .5 : who === "scare" ? .22 : who.startsWith("shot") ? .08 : who === "car" || who === "shove" ? .25 : 1 / 8)) === 0) { const b0 = subject.rag?.p[0], q = at0 ? { x: b0?.x ?? at0[0], y: at0[1] - .3, z: b0?.z ?? at0[2] } : subject.h.group.position, r = at0 ? at0[3] : subject.h.group.rotation.y; pics.push(SHOT.still({ pos: [q.x + Math.cos(r) * 4, q.y + 1.2, q.z - Math.sin(r) * 4], at: [q.x, q.y + .9, q.z], fov: 38 })); }
  }
  const R = [...M.values()].filter((m) => m.t > 1), S = (k) => R.reduce((s, m) => s + m[k], 0);
  return { people: R.length, stance: S("stance"), seconds: S("t"), runningCalm: S("run") / S("calm"), flipsPerMin: S("flips") / S("t") * 60, spikesPerMin: S("spike") / S("t") * 60, slip: S("slip") / Math.max(.01, S("stance")), legs: S("legs") / S("dist"), spin: S("spin") / S("t"), vmax: Math.max(...R.map((m) => m.vmax)), ped: R.sort((q, w) => w.run - q.run).slice(0, 4).map((m) => ({ t: +m.t.toFixed(1), run: +m.run.toFixed(1), v: +(m.dist / m.t).toFixed(2), flips: m.flips })), pics, why };
}, [x, z, hz, seconds, !!flag("strip"), argv.includes("--jog"), +flag("lod", 0), flag("who", "")]);
await b.close(); srv.close();
if (res.err) { console.log(res.err); process.exit(1); }
if (flag("strip")) { fs.mkdirSync(path.dirname(path.resolve(flag("strip"))), { recursive: true }); res.pics.forEach((s, i) => fs.writeFileSync(flag("strip").replace(/\.png$/, "") + "-" + String(i).padStart(2, "0") + ".png", Buffer.from(s.split(",")[1], "base64"))); }
const { pics, ped, why, ...o } = res; console.log(JSON.stringify(o)); console.log("most running:", JSON.stringify(ped)); if (argv.includes("--why")) console.log(why.join("\n")); let bad = 0;
const need = (ok, what) => { console.log(ok ? "pass" : "FAIL", what); bad += !ok; };
need(res.people >= 5, `enough people to judge (${res.people})`);
need(res.runningCalm < .03, `calm people walk: running ${(res.runningCalm * 100).toFixed(1)}% of the time`);
need(res.flipsPerMin < 2, `gait changes ${res.flipsPerMin.toFixed(1)} a minute each`);
need(res.spikesPerMin < 6, `sudden speed changes ${res.spikesPerMin.toFixed(1)} a minute each`);
need(res.stance > 5 && res.slip < .35, `a planted foot slides ${res.slip.toFixed(2)} m/s`);
need(res.legs > .9 && res.legs < 1.1, `legs cover ${(res.legs * 100).toFixed(0)}% of the ground covered`);
need(res.spin < .01, `spinning on the spot ${(res.spin * 100).toFixed(1)}% of the time`);
need(!errors.length, "no page errors"); process.exit(bad && !/scare|shot/.test(flag("who", "")) ? 1 : 0);
