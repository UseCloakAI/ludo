#!/usr/bin/env node
/* Shoot the loading screen's slides in the real game, on High: node tools/loading/render.js [slide ...]
   Writes PNGs to tools/loading/out/, then tools/loading/pack.py turns them into
   lowtide/media/loading/<slide>-bg.jpg and <slide>-fg.webp. Needs Playwright. Slides are in slides.json. */
const fs = require("fs"), path = require("path"), http = require("http"), { chromium } = require("playwright");
const ROOT = path.join(__dirname, "../../lowtide"), OUT = path.join(__dirname, "out"), argv = process.argv.slice(2), small = argv.includes("--draft"), only = argv.filter((a) => a[0] !== "-");
const slides = JSON.parse(fs.readFileSync(path.join(__dirname, "slides.json"))), [W, H] = small ? [960, 540] : [1920, 1080];
(async () => {
  const { TYPES } = await import(path.join(ROOT, "tools/shots/types.mjs")); fs.mkdirSync(OUT, { recursive: true });
  const srv = http.createServer((q, r) => { const f = path.join(ROOT, decodeURIComponent(new URL(q.url, "http://x").pathname)); fs.readFile(f, (e, b) => { r.writeHead(e ? 404 : 200, { "content-type": TYPES[path.extname(f)] || "application/octet-stream" }); r.end(b); }); });
  await new Promise((r) => srv.listen(0, "127.0.0.1", r));
  const b = await chromium.launch({ args: ["--use-angle=swiftshader", "--enable-unsafe-swiftshader"] }), p = await b.newPage({ viewport: { width: W, height: H } }); p.setDefaultTimeout(900000);
  p.on("pageerror", (e) => console.error("page:", e.message));
  await p.goto(`http://127.0.0.1:${srv.address().port}/tools/shots/index.html?quality=high`); await p.waitForFunction(() => window.SHOT_READY || window.SHOT_ERR);
  for (const s of slides) {
    if (only.length && !only.includes(s.id)) continue;
    const r = await p.evaluate(async (s) => {
      const T = await import("three"), { Human, loadHumanData } = await import(new URL("game/human.js?v=dev", document.baseURI)), { PRESETS } = await import(new URL("game/creator.js?v=dev", document.baseURI));
      const { api, g } = SHOT, D = await loadHumanData();
      if (s.home) { const q = api.world.spawn; s.at = [q.x - Math.sin(q.yaw) * 1.2, q.z - Math.cos(q.yaw) * 1.2]; s.yaw = q.yaw + (s.turn || 0); }   // on your own front walk
      if (s.curb) {   // the n-th longest street of a district: its pavement, halfway along, looking down it
        const { at: along } = await import(new URL("game/city/roads.js?v=dev", document.baseURI)), E = api.world.roads.edges.filter((e) => { const q = along(e.pl, e.L / 2); return e.w >= 7 && api.world.districtAt(q.x, q.z) === s.curb[0]; }).sort((a, b) => b.L - a.L), e = E[s.curb[1] % E.length], q = along(e.pl, e.L * (s.curb[3] || .5)), k = (e.w / 2 + 1.6) * s.curb[2];
        s.at = [q.x + q.nx * k, q.z + q.nz * k]; s.yaw = Math.atan2(q.tx, q.tz) + (s.turn || 0);
      }
      const scene = g.scene || api.scene || api.player.model.parent, at = s.at, dir = [Math.sin(s.yaw), Math.cos(s.yaw)], right = [-dir[1], dir[0]];
      SHOT.place({ x: at[0], z: at[1], yaw: s.yaw, time: s.time, weather: s.weather || "sunny" }); SHOT.step(20);
      const wasShown = api.player.model.visible; api.player.model.visible = false; const y = api.world.heightAt(at[0], at[1]);
      const cast = s.cast.map((c) => {   // across (right), out (away from the camera), turned from facing the camera
        const base = PRESETS.find((q) => q.name === c.who).p, h = new Human(D, { ...base, ...(c.wear || {}) }), x = at[0] + right[0] * c.x + dir[0] * c.z, z = at[1] + right[1] * c.x + dir[1] * c.z;
        h.group.position.set(x, api.world.heightAt(x, z), z); h.group.rotation.y = s.yaw + Math.PI + c.turn; h.group.traverse((o) => { if (o.isMesh) { o.castShadow = o.receiveShadow = true; o.frustumCulled = false; } });
        scene.add(h.group); const m = new T.AnimationMixer(h.group), a = m.clipAction(h.clips.find((q) => q.name === "idle")); a.play(); h.moves.act(c.doing || null); for (let i = 0; i < (c.t || 3) * 30; i++) m.update(1 / 30); return h.group;
      });
      const cam = g.camera, keep = [cam.position.clone(), cam.quaternion.clone(), cam.fov], c = s.cam;
      const pos = [at[0] - dir[0] * c.dist + right[0] * (c.side || 0), y + c.h, at[1] - dir[1] * c.dist + right[1] * (c.side || 0)], aim = [at[0] + right[0] * (c.pan || 0), y + c.at, at[1] + right[1] * (c.pan || 0)];
      // passers-by between the camera and the cast would cut the cast-out layer in two
      for (const q of api.peds.peds) { const o = q.h.group; if (Math.hypot(o.position.x - pos[0], o.position.z - pos[2]) < c.dist + 2.5) o.position.y -= 50; }
      const shot = () => { SHOT.still({ pos, at: aim, fov: c.fov }); return SHOT.still({ pos, at: aim, fov: c.fov }); };
      const both = shot();
      // invisible to the camera, still casting their shadows
      const mats = []; for (const o of cast) o.traverse((m) => { if (m.isMesh) for (const q of [m.material].flat()) if (!mats.includes(q)) mats.push(q); });
      const old = mats.map((m) => [m.colorWrite, m.depthWrite]); for (const m of mats) m.colorWrite = m.depthWrite = false; const bg = shot(); mats.forEach((m, i) => ([m.colorWrite, m.depthWrite] = old[i]));
      // their outline, with no lens effects: hair keeps its own cut-out
      const R = g.renderer, S = new T.Scene(), size = R.getSize(new T.Vector2()), rt = new T.WebGLRenderTarget(size.x, size.y, { samples: 4 }), swap = [];
      for (const o of cast) { S.add(o); o.traverse((m) => { if (m.isMesh) { swap.push([m, m.material]); const q = [m.material].flat()[0], k = new T.MeshBasicMaterial({ color: 0xffffff, side: T.DoubleSide, alphaTest: q.map && (q.alphaTest || q.transparent || q.alphaToCoverage) ? Math.max(.35, q.alphaTest || 0) : 0, map: q.alphaTest || q.transparent || q.alphaToCoverage ? q.map : null }); k.onBeforeCompile = (h) => { h.fragmentShader = h.fragmentShader.replace("#include <dithering_fragment>", "gl_FragColor = vec4(1.);"); }; m.material = k; } }); }
      cam.position.set(...pos); cam.lookAt(...aim); cam.fov = c.fov; cam.updateProjectionMatrix(); cam.updateMatrixWorld(true);
      const cc = new T.Color(); R.getClearColor(cc); const ca = R.getClearAlpha(); R.setRenderTarget(rt); R.setClearColor(0, 1); R.clear(); R.render(S, cam); const px = new Uint8Array(size.x * size.y * 4); R.readRenderTargetPixels(rt, 0, 0, size.x, size.y, px); R.setRenderTarget(null); R.setClearColor(cc, ca); rt.dispose();
      cam.position.copy(keep[0]); cam.quaternion.copy(keep[1]); cam.fov = keep[2]; cam.updateProjectionMatrix(); api.player.model.visible = wasShown; for (const o of cast) o.removeFromParent();
      const cv = document.createElement("canvas"); cv.width = size.x; cv.height = size.y; const x = cv.getContext("2d"), im = new Image(); im.src = both; await im.decode(); x.drawImage(im, 0, 0, size.x, size.y); const d = x.getImageData(0, 0, size.x, size.y);
      for (let j = 0; j < size.y; j++) for (let i = 0; i < size.x; i++) d.data[(j * size.x + i) * 4 + 3] = px[((size.y - 1 - j) * size.x + i) * 4]; x.putImageData(d, 0, 0);
      return { bg, both, fg: cv.toDataURL("image/png") };
    }, s);
    for (const k of ["bg", "fg", "both"]) fs.writeFileSync(path.join(OUT, `${s.id}-${k}.png`), Buffer.from(r[k].split(",")[1], "base64")); console.log(s.id);
  }
  await b.close(); srv.close();
})();
