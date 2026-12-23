#!/usr/bin/env node
/* node tools/anim/reel.js <people pack folder> <out.mp4> [shots, e.g. ramp,sit] [--still=N] [--size=1280x720]
   Films the animations on real people through the real graph. Each shot is a small script in table(); clip-<name> films any one
   clip (clip-punch). Shots film side by side and are joined at the end. --still=N saves N evenly spaced frames of each shot as one picture instead. */
const { chromium } = require("playwright"), fs = require("fs"), path = require("path"), { spawn, spawnSync } = require("child_process");
const [pack, out, ...rest] = process.argv.slice(2), still = +(rest.find((a) => a.startsWith("--still=")) || "=0").split("=")[1], [W, H] = ((rest.find((a) => a.startsWith("--size=")) || "=1280x720").split("=")[1]).split("x").map(Number), want = rest.find((a) => !a.startsWith("--")), ROOT = path.resolve(__dirname, "../../../.."), FPS = 30;
const TYPES = { ".js": "text/javascript", ".mjs": "text/javascript", ".json": "application/json", ".webp": "image/webp", ".jpg": "image/jpeg", ".png": "image/png" };

function stage() {   // runs in the page
  return (async () => {
    const T = await import("three"), { RoomEnvironment } = await import("three/addons/environments/RoomEnvironment.js"), L = await import("/titles/vela-keys/lowtide/game/people/look.js"), G = await import("/lge/pulse/graph.js");
    const pack = await L.loadPack(location.origin + "/pack/"), clips = new G.Clips(await (await fetch("/titles/vela-keys/lowtide/assets/people/motion.bin")).arrayBuffer()), D = Math.PI / 180;
    const re = new T.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true }); re.setSize(W, H); re.toneMapping = T.ACESFilmicToneMapping; re.toneMappingExposure = 1.05; re.shadowMap.enabled = true; re.shadowMap.type = T.PCFSoftShadowMap; re.setScissorTest(true);
    const s = new T.Scene(), sky = new T.Color(0xaab4bd); s.background = sky; s.fog = new T.Fog(sky, 11, 26); s.add(new T.HemisphereLight(0xe3ecf7, 0x7a6a5c, 1.25)); s.environment = new T.PMREMGenerator(re).fromScene(new RoomEnvironment()).texture; s.environmentIntensity = 0.35;
    const sun = new T.DirectionalLight(0xfff0dc, 2.45); sun.castShadow = true; sun.shadow.mapSize.set(2048, 2048); sun.shadow.bias = -0.0004; sun.shadow.normalBias = 0.014; Object.assign(sun.shadow.camera, { left: -4, right: 4, top: 4, bottom: -4, near: 0.5, far: 16 }); s.add(sun, sun.target); const rim = new T.DirectionalLight(0xa9c8ff, 1.0); s.add(rim, rim.target);
    const cv = document.createElement("canvas"); cv.width = cv.height = 512; const c = cv.getContext("2d"); c.fillStyle = "#83878a"; c.fillRect(0, 0, 512, 512); for (let i = 0; i < 9000; i++) { c.fillStyle = `rgba(${Math.random() < 0.5 ? "255,255,255" : "0,0,0"},.045)`; c.fillRect(Math.random() * 512, Math.random() * 512, 2, 2); } c.strokeStyle = "rgba(30,34,38,.55)"; c.lineWidth = 3; c.strokeRect(0, 0, 512, 512); c.strokeStyle = "rgba(30,34,38,.18)"; c.lineWidth = 1.5; c.beginPath(); c.moveTo(256, 0); c.lineTo(256, 512); c.moveTo(0, 256); c.lineTo(512, 256); c.stroke();
    const tx = new T.CanvasTexture(cv); tx.wrapS = tx.wrapT = T.RepeatWrapping; tx.repeat.set(200, 200); tx.anisotropy = 8; tx.colorSpace = T.SRGBColorSpace; const floor = new T.Mesh(new T.PlaneGeometry(200, 200), new T.MeshStandardMaterial({ map: tx, roughness: 0.95 })); floor.rotation.x = -Math.PI / 2; floor.receiveShadow = true; s.add(floor);
    class Actor {
      constructor(who, { x = 0, z = 0, face = 0, level = 0, seed = 1 } = {}) { this.h = L.buildPerson(pack, CAST[who], { level }); this.g = new G.Graph(clips, { seed }); this.b = new G.Body(clips, (n) => this.h.byName[n]); this.x = x; this.z = z; this.face = this.face0 = face; this.speed = 0; this.want = 0; this.sneak = false; this.next = 1.1 + (seed * 0.37) % 2; this.t = 0; s.add(this.h.group); }
      play(n, o) { this.face0 = this.face; this.g.play(n, o); return this; }
      tick(dt) {
        const gap = this.want - this.speed; this.speed += Math.max(-4.5 * dt, Math.min(3.2 * dt, gap)); const on = this.g.one, P = this.g.update(dt, this.speed, this.sneak), k = this.b.k, S = this.g.step, a = this.face0 * D; this.b.write(P);
        if (on) { this.x += (S[0] * Math.cos(a) + S[1] * Math.sin(a)) * k; this.z += (S[1] * Math.cos(a) - S[0] * Math.sin(a)) * k; this.face += S[2]; if (on.to) this.speed = 1.35; if (on.from) this.speed = 0; } else { const v = this.speed * dt * k; this.x += Math.sin(this.face * D) * v; this.z += Math.cos(this.face * D) * v; }
        this.h.group.position.set(this.x, 0, this.z); this.h.group.rotation.y = this.face * D; this.t += dt; const e = this.t - this.next, lid = e < 0 ? 0 : e < 0.07 ? e / 0.07 : e < 0.2 ? 1 - (e - 0.07) / 0.13 : 0; if (e > 0.2) this.next = this.t + 1.7 + ((this.t * 7.3) % 2.6); for (const q of ["L", "R"]) { const t = this.h.byName["lidtop_" + q], l = this.h.byName["lidlow_" + q]; if (t) t.rotation.x = lid * 0.5; if (l) l.rotation.x = -lid * 0.08; }
      }
    }
    const chair = (x, z, face = 0) => { const g = new T.Group(), m = new T.MeshStandardMaterial({ color: 0x4a3b30, roughness: 0.7 }), box = (w, h, d, X, Y, Z) => { const o = new T.Mesh(new T.BoxGeometry(w, h, d), m); o.position.set(X, Y, Z); o.castShadow = o.receiveShadow = true; g.add(o); }; box(0.46, 0.035, 0.44, 0, 0.437, -0.47); for (const X of [-0.2, 0.2]) { box(0.035, 0.42, 0.035, X, 0.21, -0.28); box(0.035, 0.86, 0.035, X, 0.43, -0.68); } box(0.4, 0.09, 0.02, 0, 0.8, -0.68); box(0.4, 0.09, 0.02, 0, 0.64, -0.68); g.position.set(x, 0, z); g.rotation.y = face * D; s.add(g); return g; };
    const cam = new T.PerspectiveCamera(26, W / H, 0.05, 80), flat = document.createElement("canvas"); flat.width = W; flat.height = H; const F = flat.getContext("2d");
    const shots = SHOT_TABLE({ T, G, Actor, chair, clips, D }); window.SHOT = NAME.startsWith("clip-") ? shots.clip(NAME.slice(5)) : shots[NAME](); await new Promise((r) => setTimeout(r, 1500)); window.now = 0;
    window.film = (n) => {
      const S = window.SHOT, dt = 1 / 60; for (let i = 0; i < n * 2; i++) { S.act(window.now, dt); S.all.forEach((a) => a.tick(dt)); window.now += dt; } const views = S.view(window.now), w = W / views.length;
      views.forEach((v, i) => { const [ex, ey, ez, tx, ty, tz, fov = 26] = v; sun.position.set(tx + 2.6, 4.6, tz + 3.4); sun.target.position.set(tx, 0.8, tz); rim.position.set(tx - 3, 3, tz - 3.5); rim.target.position.set(tx, 1, tz); s.updateMatrixWorld(true); cam.fov = fov; cam.aspect = w / H; cam.position.set(ex, ey, ez); cam.lookAt(tx, ty, tz); cam.updateProjectionMatrix(); re.setViewport(i * w, 0, w, H); re.setScissor(i * w, 0, w, H); re.render(s, cam); });
      F.drawImage(re.domElement, 0, 0, W, H); const label = S.label && S.label(window.now); if (label) { F.font = `600 ${Math.round(H / 32)}px Inter, Helvetica, Arial, sans-serif`; F.fillStyle = "rgba(0,0,0,.35)"; F.fillText(label, H / 24 + 1, H - H / 22 + 1); F.fillStyle = "#fff"; F.fillText(label, H / 24, H - H / 22); } return flat.toDataURL("image/jpeg", 0.93);
    };
    return window.SHOT.dur;
  })();
}

function table({ Actor, chair, clips, D }) {   // the shots. act(t, dt) directs, view(t) -> one or more [eye x y z, look x y z, fov]
  const at = (list) => { let i = 0; return (t) => { while (i < list.length && t >= list[i][0]) list[i++][1](); }; }, mix = (a, b, k) => a + (b - a) * k, ease = (t) => { t = Math.min(1, Math.max(0, t)); return t * t * (3 - 2 * t); };
  return {
    clip(name) {   // any one clip, side on and three-quarter
      const c = clips.list[name], a = new Actor(1); if (c.speed) { a.speed = a.want = c.speed; a.sneak = name === "sneak"; for (let i = 0; i < 60; i++) a.tick(1 / 60); } else { a.play(name, { hold: true }); a.g.fresh = true; }
      return { all: [a], dur: c.dur * (c.loop && c.dur < 2 ? 2 : 1), act() {}, label: () => name, view: () => [90, 32].map((q) => [a.x + Math.sin(q * D) * 6, 1.2, a.z + Math.cos(q * D) * 6, a.x, 0.9, a.z, 21]) };
    },
    ramp() {   // standing still to flat out and back, one take
      const a = new Actor(1); let end = false; const go = at([[1.3, () => a.play("start", { then: () => { a.want = 1.35; } })], [4.4, () => { a.want = 2.0; }], [6.4, () => { a.want = 2.9; }], [8.6, () => { a.want = 5.0; }], [11.0, () => { a.want = 7.4; }], [13.6, () => { a.want = 1.35; }]]);
      return { all: [a], dur: 18.6, act(t) { go(t); const p = a.g.phase; if (t > 16.2 && !end && !a.g.one && (p < 0.02 || Math.abs(p - 0.5) < 0.012)) { end = true; a.play("stop", { mirror: p > 0.25, then: () => { a.want = 0; } }); a.want = 0; } }, label: (t) => (a.g.one ? a.g.one.name === "start" ? "Starts" : "Stops" : a.speed < 0.05 ? "Stands" : a.speed < 1.75 ? "Walks" : a.speed < 2.3 ? "Brisk walk" : a.speed < 3.4 ? "Jogs" : a.speed < 6.2 ? "Runs" : "Sprints") + (a.g.one ? "" : `   ${a.speed.toFixed(1)} m/s`), view: (t) => { const r = mix(5.4, 7.2, ease((a.speed - 1.5) / 5)), q = (62 + 26 * Math.sin(t * 0.33)) * D; return [[a.x + Math.sin(q) * r, 1.35, a.z + Math.cos(q) * r + a.speed * 0.05, a.x, 0.93, a.z + 0.12]]; } };
    },
    angles() { const a = new Actor(3, { seed: 2 }); a.speed = a.want = 1.35; for (let i = 0; i < 60; i++) a.tick(1 / 60); return { all: [a], dur: 5.4, act() {}, label: () => "Walk: side, front, three-quarter", view: () => [90, 0, 38].map((q) => [a.x + Math.sin(q * D) * 6.6, 1.2, a.z + Math.cos(q * D) * 6.6, a.x, 0.86, a.z, 19]) }; },
    runs() { const a = new Actor(2, { seed: 5 }); a.speed = a.want = 5; for (let i = 0; i < 60; i++) a.tick(1 / 60); return { all: [a], dur: 4.2, act() {}, label: () => "Run: side, front, three-quarter", view: () => [90, 0, 38].map((q) => [a.x + Math.sin(q * D) * 7.6, 1.2, a.z + Math.cos(q * D) * 7.6, a.x, 0.9, a.z, 19]) }; },
    sit() {
      const a = new Actor(0, { face: -90, seed: 3 }); chair(0, 0, 0); const go = at([[0.8, () => a.play("turn_left", { then: () => a.play("sit", { then: () => a.play("sit_idle") }) })], [6.6, () => a.play("stand")]]);
      return { all: [a], dur: 9.6, act: go, label: () => ({ turn_left: "Turns", sit: "Sits", sit_idle: "Sits", stand: "Gets up" })[a.g.one && a.g.one.name] || "Stands", view: (t) => { const q = mix(52, 34, t / 9.6) * D; return [[Math.sin(q) * 5.2, 1.3, Math.cos(q) * 5.2 - 0.15, 0, 0.82, -0.15]]; } };
    },
    talk() {
      const a = new Actor(5, { x: -0.55, z: 0, face: 78, seed: 4 }), b = new Actor(4, { x: 0.62, z: 0.12, face: -96, seed: 9 }); b.g.carry({ old: 0.75 }); const go = at([[0, () => { a.play("talk"); b.g.rest = 0.02; }], [3.2, () => b.play("idle_wait", { at: 0.42 })]]);
      return { all: [a, b], dur: 7.6, act: go, label: () => "Talks, and waits for it to end", view: (t) => { const q = mix(-16, 10, ease(t / 7.6)) * D; return [[Math.sin(q) * 4.1, 1.5, Math.cos(q) * 4.1, 0.03, 1.13, 0]]; } };
    },
    fight() {
      const a = new Actor(1, { face: 30, seed: 6 }); a.play("guard"); for (let i = 0; i < 40; i++) a.tick(1 / 60); const back = () => a.play("guard"), hit = (rate) => () => a.play("punch", { rate, then: back }), go = at([[1.2, hit(1)], [2.9, hit(1.12)], [3.72, hit(1.12)], [5.4, () => a.play("idle")]]);
      return { all: [a], dur: 6.4, act: go, label: () => (a.g.one && a.g.one.name === "idle" ? "Lets it go" : "Guard, and a right cross"), view: (t) => { const q = mix(-38, 72, ease(t / 6.4)) * D; return [[Math.sin(q) * 4.6, 1.35, Math.cos(q) * 4.6, 0.1, 1.0, 0.12]]; } };
    },
    mix() {
      const a = new Actor(3, { x: 0, z: 0, seed: 7 }), b = new Actor(1, { x: -0.85, z: -0.1, seed: 8 }); for (const p of [a, b]) p.speed = p.want = 1.3; b.g.phase = 0.4; for (let i = 0; i < 50; i++) { a.tick(1 / 60); b.tick(1 / 60); } a.g.layer("talk", { mask: "arms" }); const go = at([[4.2, () => { a.g.unlayer(0, 3); }], [4.8, () => { for (const p of [a, b]) { p.sneak = true; p.want = 0.85; } }]]);
      return { all: [a, b], dur: 8.2, act: go, label: (t) => (t < 4.6 ? "Talks while walking" : "Drops into a crouch, still moving"), view: (t) => { const q = mix(26, 58, ease(t / 8)) * D; return [[Math.sin(q) * 5 - 0.4, 1.35, a.z + Math.cos(q) * 5, -0.42, 0.92, a.z]]; } };
    },
    crowd() {
      const P = [[4, -1.75, 0.72, { old: 1 }, 0.5], [2, -0.95, 1.1, { heavy: 1 }, 0.9], [1, 0.0, 1.45, { tough: 0.9 }, 1], [0, 0.85, 1.3, { poised: 1 }, 0.9], [3, 1.65, 0.95, { sad: 1 }, 0.55], [5, -0.48, 1.95, {}, 1]], A = P.map(([w, x, v, st, loose], i) => { const a = new Actor(w, { x, z: -v * 4.4 + (i % 2) * 0.35, level: 0, seed: i * 3 + 2 }); a.g.carry(st, loose); a.speed = a.want = v; a.g.phase = (i * 0.37) % 1; for (let k = 0; k < 40; k++) a.tick(1 / 60); return a; });
      return { all: A, dur: 6.4, act() {}, label: () => "One walk, six people: old, heavy, tough, poised, sad, in a hurry", view: (t) => { const q = mix(-20, 14, ease(t / 6.4)) * D; return [[Math.sin(q) * 8.6, 1.4, Math.cos(q) * 8.6, 0, 0.9, -0.3, 27]]; } };
    }
  };
}

(async () => {
  const cast = fs.readFileSync(path.join(__dirname, "cast.json"), "utf8"), names = want ? want.split(",") : ["ramp", "angles", "runs", "sit", "talk", "fight", "mix", "crowd"], tmp = fs.mkdtempSync(path.join(path.dirname(path.resolve(out)), "reel-")), files = {};
  const one = async (name) => {
    const b = await chromium.launch({ args: ["--use-gl=angle", "--use-angle=swiftshader"] }), p = await b.newPage({ viewport: { width: 400, height: 300 } }); p.on("pageerror", (e) => console.log(name, "ERR", e.message)); p.on("console", (m) => m.type() === "error" && console.log(name, m.text().slice(0, 400)));
    await p.route("**/*", (r) => { const u = decodeURIComponent(new URL(r.request().url()).pathname); if (u === "/") return r.fulfill({ contentType: "text/html", body: `<script type="importmap">{"imports":{"three":"/titles/vela-keys/lowtide/vendor/three/three.module.min.js","three/addons/":"/titles/vela-keys/lowtide/vendor/three/addons/"}}</script>` }); const f = u.startsWith("/pack/") ? path.join(pack, u.slice(6)) : path.join(ROOT, u); return fs.existsSync(f) ? r.fulfill({ contentType: TYPES[path.extname(f)] || "application/octet-stream", body: fs.readFileSync(f) }) : r.fulfill({ status: 404, body: "" }); });
    await p.goto("http://reel.local/"); const dur = await p.evaluate(`(()=>{ const W=${W},H=${H},NAME=${JSON.stringify(name)},CAST=${cast}; const SHOT_TABLE=${table}; return (${stage})(); })()`), total = Math.round(dur * FPS);
    if (still) { for (let i = 0, was = 0; i < still; i++) { const f = Math.round((i + 0.5) * total / still); const d = await p.evaluate((n) => window.film(n), f - was); was = f; fs.writeFileSync(path.join(tmp, `${name}-${String(i).padStart(2, "0")}.jpg`), Buffer.from(d.split(",")[1], "base64")); } spawnSync("ffmpeg", ["-y", "-loglevel", "error", "-i", path.join(tmp, name + "-%02d.jpg"), "-vf", `scale=${Math.round(W / 2)}:-1,tile=4x${Math.ceil(still / 4)}`, "-frames:v", "1", out.replace(/\.\w+$/, `_${name}.png`)], { stdio: "inherit" }); }
    else { const f = path.join(tmp, name + ".mp4"), ff = spawn("ffmpeg", ["-y", "-loglevel", "error", "-f", "image2pipe", "-c:v", "mjpeg", "-r", String(FPS), "-i", "-", "-c:v", "libx264", "-crf", "19", "-preset", "fast", "-pix_fmt", "yuv420p", f], { stdio: ["pipe", "inherit", "inherit"] }); const t0 = Date.now(); for (let i = 0; i < total; i++) { const d = await p.evaluate(() => window.film(1)); if (!ff.stdin.write(Buffer.from(d.split(",")[1], "base64"))) await new Promise((r) => ff.stdin.once("drain", r)); } ff.stdin.end(); await new Promise((r) => ff.on("close", r)); files[name] = f; console.log(name, total, "frames,", ((Date.now() - t0) / 1000).toFixed(0), "s"); }
    await b.close();
  };
  const todo = [...names]; await Promise.all([0, 1, 2].map(async () => { while (todo.length) await one(todo.shift()); }));
  if (!still) { const list = path.join(tmp, "list.txt"); fs.writeFileSync(list, names.map((n) => `file '${files[n]}'`).join("\n")); spawnSync("ffmpeg", ["-y", "-loglevel", "error", "-f", "concat", "-safe", "0", "-i", list, "-c", "copy", "-movflags", "+faststart", out], { stdio: "inherit" }); }
  fs.rmSync(tmp, { recursive: true, force: true });
})();
