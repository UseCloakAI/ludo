/* Interior audit: builds the real city, walks into rooms through Interiors.enter() at their exact in-game size
   and measures / photographs them. Driven by run.js beside it. Room number = index in world.entrances. */
import * as THREE from "three";
import { buildWorld } from "../../game/world.js?v=dev";
import { Interiors } from "../../game/interiors.js?v=dev";
import { HomeLife } from "../../game/homelife.js?v=dev";

const W = 640, H = 360;
const IA = window.IA = {};
(async () => {
  const renderer = new THREE.WebGLRenderer({ antialias: false, preserveDrawingBuffer: true });
  renderer.setSize(W, H); renderer.setClearColor(0xff00ff);   // magenta = a hole you can see out of
  const scene = new THREE.Scene(), world = await buildWorld(scene, {});
  for (const c of scene.children) c.visible = false;
  const iv = Object.create(Interiors.prototype);
  Object.assign(iv, { scene, world, mats: new Map(), solid: [], fans: [], tvs: [], people: [], breachCops: [], npcs: [], peds: null, police: null,
    player: { pos: new THREE.Vector3(), vel: new THREE.Vector3() }, rig: {}, hud: {}, sfx: {}, root: document.createElement("div"), camera: null, life: null, list: world.entrances, heightAt0: world.heightAt });
  try { iv.life = new HomeLife({ interiors: iv, player: iv.player, hud: {}, sfx: {}, camera: null }); } catch (e) { /* safehouse dressing optional */ }
  const kindOf = (e) => (e.home ? "home" : e.kind), r2 = (v) => +v.toFixed(2);
  IA.list = () => world.entrances.map((e, i) => ({ i, kind: kindOf(e), name: e.name || "", w: r2(Math.min(30, Math.max(4, e.u1 - e.u0))), d: r2(e.depth) }));

  function measure(i, ms) {
    const I = iv.inside, out = { i, kind: I.kind, name: I.e.name || "", w: r2(I.w), d: r2(I.d), H: I.H, doorX: r2(I.doorX), enterMs: +ms.toFixed(1), tris: 0, meshes: 0, boards: 0, oob: 0, issues: [] };
    const v = new THREE.Vector3(); scene.updateMatrixWorld(true);
    iv.group.traverse((o) => {
      if (!o.isMesh || !o.visible) return;
      const g = o.geometry, p = g.attributes.position; out.meshes++; out.tris += (g.index ? g.index.count : p.count) / 3;
      if (o.material.map && ![...iv.mats.values()].includes(o.material)) out.boards++;
      if (o.material.transparent && o.material.blending === THREE.AdditiveBlending || o.material.transparent) return;   // halos and contact shadows
      for (let k = 0; k < p.count; k++) { v.fromBufferAttribute(p, k).applyMatrix4(o.matrixWorld); const x = v.x - I.ox, z = v.z - I.oz; if (x < -0.06 || x > I.w + 0.06 || z < -0.06 || z > I.d + 0.06 || v.y < -0.06 || v.y > I.H + 0.06) out.oob++; }
    });
    // where people have to stand: inside furniture, or walled off from the door?
    const N = I.nav, boxes = iv.solid.map((s) => ({ x0: Math.min(s.x0, s.x1) - I.ox, x1: Math.max(s.x0, s.x1) - I.ox, z0: Math.min(s.z0, s.z1) - I.oz, z1: Math.max(s.z0, s.z1) - I.oz, h: s.h }));
    const inside = (x, z, r = 0) => boxes.find((b) => x > b.x0 - r + 1e-3 && x < b.x1 + r - 1e-3 && z > b.z0 - r + 1e-3 && z < b.z1 + r - 1e-3);
    const free = (x, z) => N.free(...N.cell(x, z)), door = [I.doorX, 1.4], reach = (x, z) => !!N.path(door[0], door[1], x, z);
    if (!free(...door)) out.issues.push("door cell blocked");
    // flood fill of the floor from the door
    const seen = new Uint8Array(N.nx * N.nz), q = []; { const n = N.near(...door); if (n) { q.push(n); seen[n[1] * N.nx + n[0]] = 1; } }
    while (q.length) { const [a, b] = q.pop(); for (const [da, db] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) { const x = a + da, z = b + db; if (N.free(x, z) && !seen[z * N.nx + x]) { seen[z * N.nx + x] = 1; q.push([x, z]); } } }
    const flood = (x, z) => { const [a, b] = N.cell(x, z); return !!seen[b * N.nx + a]; };
    let open = 0, total = 0; for (let k = 0; k < seen.length; k++) { if (seen[k]) open++; if (!N.g[k]) total++; } out.floorReachable = total ? r2(open / total) : 0;
    const home = N.nx && I.rout && I.rout.home;
    if (home) {
      out.worker = home.map(r2);
      if (inside(...home)) out.issues.push(`worker inside solid @${home.map(r2)}`);
      else if (!free(...home)) out.issues.push(`worker cell blocked @${home.map(r2)}`);
      else if (!flood(...home)) out.issues.push(`worker walled off from door @${home.map(r2)}`);
    }
    for (const a of I.acts) {
      let x = a.x + (a.ox || 0), z = a.z + (a.oz || 0);
      if (a.type === "sit") [x, z] = I.rout.stand(a);
      if (x < 0.1 || z < 0.1 || x > I.w - 0.1 || z > I.d - 0.1) { out.issues.push(`act ${a.type}:${a.does || ""} outside room @${r2(x)},${r2(z)}`); continue; }
      if (inside(x, z)) out.issues.push(`act ${a.type}:${a.does || ""} stands inside solid @${r2(x)},${r2(z)}`);
      else if (!free(x, z) && a.type !== "sit") out.issues.push(`act ${a.type}:${a.does || ""} cell blocked @${r2(x)},${r2(z)}`);
      else { const ap = a.type === "sit" ? I.rout.approach(x, z, a.face || 0) : [x, z]; if (!flood(...ap)) out.issues.push(`act ${a.type}:${a.does || ""} unreachable @${r2(x)},${r2(z)}`); }
    }
    out.tris = Math.round(out.tris);
    return out;
  }

  const persp = new THREE.PerspectiveCamera(72, W / H, 0.05, 200), sheet = document.createElement("canvas"); sheet.width = W * 2; sheet.height = H * 2;
  const ctx = sheet.getContext("2d");
  function shoot(k, cam, label) { for (const f of iv.fans) f.visible = !cam.isOrthographicCamera; renderer.render(scene, cam); ctx.drawImage(renderer.domElement, (k % 2) * W, (k >> 1) * H); ctx.fillStyle = "#000a"; ctx.fillRect((k % 2) * W, (k >> 1) * H, 330, 16); ctx.fillStyle = "#fff"; ctx.font = "12px monospace"; ctx.fillText(label, (k % 2) * W + 4, (k >> 1) * H + 12); }
  function look(x, y, z, tx, ty, tz, fov = 72) { const I = iv.inside; persp.fov = fov; persp.updateProjectionMatrix(); persp.position.set(I.ox + x, y, I.oz + z); persp.lookAt(I.ox + tx, ty, I.oz + tz); return persp; }
  function plan() {   // cutaway floor plan: +x to the right, door wall (z = 0) at the bottom
    const I = iv.inside, a = W / H, h = Math.max(I.d, I.w / a) * 1.04, c = new THREE.OrthographicCamera(-h * a / 2, h * a / 2, h / 2, -h / 2, 0.01, 60);
    c.position.set(I.ox + I.w / 2, Math.min(2.4, I.H - 0.7), I.oz + I.d / 2); c.up.set(0, 0, 1); c.lookAt(I.ox + I.w / 2, 0, I.oz + I.d / 2); return c;   // seen from above, x runs right to left
  }
  /* views: default sheet = from the door, from the back, a side, floor plan. Or pass [[x,y,z,tx,ty,tz,fov?] x up to 4] in room metres. */
  IA.room = async (i, { views = null, shots = true } = {}) => {
    const e = world.entrances[i]; if (!e) return { i, issues: ["no such room"] };
    let t = performance.now();
    try { iv.enter(e); } catch (err) { const s = String(err && err.stack || err); try { iv.clear(); } catch (e2) { /* */ } iv.inside = null; return { i, kind: kindOf(e), issues: ["THROWS " + s] }; }
    t = performance.now() - t;
    const m = measure(i, t), I = iv.inside, res = { m };
    if (shots) {
      renderer.render(scene, look(I.w / 2, 1.6, 1, I.w / 2, 1.4, I.d));
      await Promise.all([...iv.mats.values()].map((mt) => mt.map && mt.map.isTexture && !mt.map.isCanvasTexture && !(mt.map.image && mt.map.image.width) ? new Promise((ok) => { const t0 = performance.now(), f = () => (mt.map.image && mt.map.image.width) || performance.now() - t0 > 4000 ? ok() : setTimeout(f, 20); f(); }) : 0));
      const n = `#${i} ${I.kind} ${m.name} ${m.w}x${m.d}`;
      if (views) views.slice(0, 4).forEach((v, k) => shoot(k, look(...v), n + " @" + v.join(",")));
      else {
        shoot(0, look(I.doorX, 1.65, 0.6, I.w / 2, 1.2, I.d), n + " door");
        shoot(1, look(I.w / 2, 1.65, Math.max(0.6, I.d - 0.6), I.w / 2, 1.2, 0), "from the back");
        shoot(2, look(0.45, 2.1, 0.45, I.w, 0.8, I.d * 0.7), "corner");
        shoot(3, plan(), "plan (door wall at bottom, +x runs LEFT)");
      }
      res.jpg = sheet.toDataURL("image/jpeg", 0.88);
    }
    // enter a second time: textures cached, so this is the stall a player feels
    iv.clear(); iv.inside = null; { const t1 = performance.now(); iv.enter(e); m.enterMs2 = +(performance.now() - t1).toFixed(1); iv.clear(); iv.inside = null; }
    return res;
  };
  IA.ready = true;
})().catch((e) => { IA.error = String(e && e.stack || e); });
