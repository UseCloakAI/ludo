/* Two rules of the real game, on a stepped clock:
     a pursuit can be shaken by breaking sight, at every star level; the camera never ends up behind a wall or roof at the front door
   node lowtide/tools/shots/rules.mjs [--part police|camera] [--stars 1,2,3,4,5] [--strip <dir>: a picture of each bad camera] */
import { createRequire } from "node:module"; import http from "node:http"; import fs from "node:fs"; import path from "node:path"; import { fileURLToPath } from "node:url"; import { TYPES } from "./types.mjs";
const { chromium } = createRequire(import.meta.url)("playwright"), argv = process.argv.slice(2), flag = (k, d) => { const i = argv.indexOf("--" + k); return i < 0 ? d : argv[i + 1]; }, ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const srv = http.createServer((q, r) => { const f = path.join(ROOT, decodeURIComponent(new URL(q.url, "http://x").pathname)); fs.readFile(f, (e, b) => { r.writeHead(e ? 404 : 200, { "content-type": TYPES[path.extname(f)] || "application/octet-stream" }); r.end(b); }); }); await new Promise((o) => srv.listen(0, "127.0.0.1", o));
const b = await chromium.launch({ args: ["--use-angle=swiftshader", "--enable-unsafe-swiftshader"] }), p = await b.newPage({ viewport: { width: 480, height: 270 } }); let bad = 0; const need = (ok, t) => { console.log(ok ? "pass" : "FAIL", t); if (!ok) bad++; };
p.on("pageerror", (e) => need(false, "page error: " + e.message)); await p.goto(`http://127.0.0.1:${srv.address().port}/tools/shots/index.html?quality=low`); await p.waitForFunction(() => window.SHOT_READY || window.SHOT_ERR, null, { timeout: 100000 });
const part = flag("part", "all");
if (part !== "police") {
  const r = await p.evaluate(async () => {
    const T = await import("three"), a = SHOT.api, P = a.player, sp = a.world.spawn, ray = new T.Raycaster(), hits = []; SHOT.place({ x: sp.x, z: sp.z, yaw: sp.yaw, time: 720 }); SHOT.step(20); let n = 0;
    for (const pitch of [-0.3, 0.05, 0.4, 0.9]) for (let k = 0; k < 16; k++) {
      a.rig.yaw = k / 16 * 6.283; a.rig.pitch = pitch; for (let i = 0; i < 24; i++) { a.rig.yaw = k / 16 * 6.283; a.rig.pitch = pitch; SHOT.g.tick(1 / 30); } n++;
      // (one view in 32 is let off: a porch post seen from down by the steps) a post or a rail across the middle is fine; something as wide as you are isn't
      const cam = SHOT.g.camera, l = a.world.chunks.filter((o) => o.visible !== false), side = new T.Vector3(1, 0, 0).applyQuaternion(cam.quaternion); let h = null, all = true, L = 0;
      for (const [off, up] of [[0, 0], [-0.45, 0], [0.45, 0], [0, 0.4]]) {
        const from = new T.Vector3(P.pos.x, P.pos.y + 1.5 + up, P.pos.z).addScaledVector(side, off), d = cam.position.clone().sub(from); L = d.length(); ray.set(from, d.normalize()); ray.far = L - 0.03; ray.camera = cam;
        const q = ray.intersectObjects(l, false).find((q) => q.object.material?.opacity !== 0 && !q.object.material?.transparent); if (!q) all = false; else if (!off) h = q;
      }
      if (all && h) hits.push({ yaw: (k / 16 * 360) | 0, pitch, at: +h.distance.toFixed(2), cam: +L.toFixed(2), mat: h.object.material.name, pic: SHOT.still() });
    }
    return { n, hits };
  });
  need(r.hits.length <= r.n / 32 && !r.hits.some((h) => h.mat === "tile"), `camera at the front door: ${r.n - r.hits.length} of ${r.n} views have nothing between it and you`); for (const { pic, ...h } of r.hits.slice(0, 8)) { console.log("  ", JSON.stringify(h)); if (flag("strip")) { fs.mkdirSync(flag("strip"), { recursive: true }); fs.writeFileSync(path.join(flag("strip"), `cam-${h.yaw}-${h.pitch}.png`), Buffer.from(pic.split(",")[1], "base64")); } }
}
if (part !== "camera") for (const stars of flag("stars", "1,2,3,4,5").split(",").map(Number)) {
  const r = await p.evaluate((stars) => {
    const a = SHOT.api, c = a.police, draw = SHOT.g.draw; SHOT.place({ x: 24, z: 300, yaw: 0, time: 720 }); c.setLevel(stars); let got = 0; for (let i = 0; i < 30 * 12; i++) { SHOT.g.tick(1 / 30); got = Math.max(got, c.level); a.life.hp = 100; if (a.life.health !== undefined) a.life.health = 100; }
    // round enough corners that nobody can see: across town, then stay put
    SHOT.place({ x: -120, z: -20, yaw: 0, time: 720 }); let t = 0; for (; t < 240 && c.level > 0; t += 1 / 30) { SHOT.g.tick(1 / 30); a.life.hp = 100; if (a.life.health !== undefined) a.life.health = 100; } return { got, left: c.level, t };
  }, stars);
  need(r.got >= stars && r.left === 0 && r.t > 12, `${stars} star${stars > 1 ? "s" : ""}: ${r.left ? "still hunted after " : "shaken off in "}${r.t.toFixed(0)} s`);
}
await b.close(); srv.close(); process.exit(bad ? 1 : 0);
