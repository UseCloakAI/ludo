/* Boots game/main.js the way Director Mode does (stepped clock, no input) but with the player's own renderer path,
   so a still is exactly what a player on that preset sees. */
import { start } from "../../game/main.js?v=dev";
import { HOLLIS } from "../../game/human.js?v=dev";
const q = new URLSearchParams(location.search), C = window.DIRECTOR_CLOCK;
const W = innerWidth, H = innerHeight;
(async () => {
  try {
    C?.reseed?.(+(q.get("seed") || 42));
    const doc = new DOMParser().parseFromString(await (await fetch("index.html")).text(), "text/html");
    const wrap = document.createElement("section"); wrap.id = "game"; wrap.className = "scene on";
    wrap.style.cssText = "opacity:1;visibility:visible;position:fixed;inset:0"; wrap.innerHTML = doc.querySelector("#game").innerHTML;
    document.body.appendChild(wrap);
    const api = await start({ mount: wrap.querySelector("#gl"), hud: wrap.querySelector(".hud"), character: HOLLIS, sfx: {},
      progress: (p) => { window.SHOT_P = p; }, peds: +(q.get("peds") || 26), cars: +(q.get("cars") || 18), director: { renderSize: () => ({ w: W, h: H }) } });
    const g = api.__director;
    api.input.mouseLock = true; api.input.active = true;
    window.SHOT = {
      api, g,
      place({ x, z, yaw = 0, pitch = 0.05, time = 870, weather = "sunny", car = false }) {
        api.setTime(time); api.setWeather(weather, true);
        api.player.pos.x = x; api.player.pos.z = z; api.player.pos.y = api.world.heightAt(x, z);
        api.player.yaw = yaw; api.rig.yaw = yaw + Math.PI; api.rig.pitch = pitch; api.rig.cur = null;
      },
      step(n = 1, dt = 1 / 30) { for (let i = 0; i < n; i++) g.tick(dt); },
      // a free camera on the current frame
      still(cam) {
        const c = g.camera;
        if (cam && cam.car !== undefined) {   // three-quarter view of the nth nearest car
          const P = api.player.pos, l = [...api.vehicles.all()].filter((k) => k.S && !k.hidden).sort((a, b) => Math.hypot(a.x - P.x, a.z - P.z) - Math.hypot(b.x - P.x, b.z - P.z)), k = l[cam.car];
          const [r, u, f] = cam.off, s = Math.sin(k.a), o = Math.cos(k.a), y = k.y || 0; cam = { ...cam, pos: [k.x + r * o + f * s, y + u, k.z - r * s + f * o], at: [k.x, y + .55, k.z] };
        }
        if (cam && cam.ped !== undefined) {   // the nth nearest passer-by, from in front: off is across, up, out
          const P = api.player.pos, l = api.peds.peds.filter((q) => q.h.group.visible && !q.extra && !q.dead).sort((m, n) => m.h.group.position.distanceToSquared(P) - n.h.group.position.distanceToSquared(P)), o = l[cam.ped].h.group, [r, u, f] = cam.off, s = Math.sin(o.rotation.y), k = Math.cos(o.rotation.y), q = o.position;
          cam = { ...cam, pos: [q.x + r * k + f * s, q.y + u, q.z - r * s + f * k], at: [q.x, q.y + (cam.aim ?? 1.5), q.z] };
        }
        if (cam) { const s = { p: c.position.clone(), q: c.quaternion.clone(), f: c.fov };
          c.position.set(...cam.pos); c.lookAt(...cam.at); if (cam.fov) { c.fov = cam.fov; c.updateProjectionMatrix(); } c.updateMatrixWorld(true);
          g.draw(c); const u = g.renderer.domElement.toDataURL("image/png"); c.position.copy(s.p); c.quaternion.copy(s.q); c.fov = s.f; c.updateProjectionMatrix(); return u; }
        g.draw(c); return g.renderer.domElement.toDataURL("image/png");
      },
      cost(n = 5) { const gl = g.renderer.getContext(), px = new Uint8Array(4), t = []; for (let i = 0; i < n; i++) { const a = C?.real ? C.real.now() : performance.now(); g.draw(g.camera); gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px); t.push((C?.real ? C.real.now() : performance.now()) - a); } t.sort((a, b) => a - b); return { ms: t[t.length >> 1], ...api.info() }; }
    };
    window.SHOT_READY = true;
  } catch (e) { console.error(e); window.SHOT_ERR = String(e.stack || e); }
})();
