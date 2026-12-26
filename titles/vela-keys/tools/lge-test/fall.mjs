/* One person going down, start to finish, on the real skeleton: for fall.test.mjs and fallstrip.mjs. */
import { readFileSync } from "node:fs"; import { Pulse as Core } from "../../lowtide/lge/pulse/ragdoll.js?v=dev"; import { loadArsa } from "../../lowtide/game/arsa.js?v=dev"; import { Vector3 } from "three";
import { Ragdoll, RAG as I, findBones } from "../../lowtide/game/rig.js?v=dev"; import { hollisLife } from "../hollis-fixture.mjs"; import { Pulse } from "../../lowtide/game/pulse.js?v=dev";
const seeded = (s) => () => ((s = (s * 16807) % 2147483647) / 2147483647), world = { heightAt: () => 0, grid: { resolve() {} } };
function person(stride = 0) {   // a real body's bones, in mid step
  const g = hollisLife().player.model, B = findBones(g);
  B.armL[0].rotation.z = -1.35; B.armR[0].rotation.z = 1.35; B.legL[0].rotation.x = -stride; B.legR[0].rotation.x = stride; B.legR[1].rotation.x = stride; g.updateMatrixWorld(true); return { h: { group: g }, B, mixed: true };
}
// what happened: up (how far the hips came back up once down), feet (how high a foot went after that), near (closest a knee came to the chest), over (how far the hips got above the neck), fold (the sharpest hip at the end), and where things ended
export function fall({ car = 0, zone = "chest", v = 1.4, seed = 1, force = 4, secs = 5, dying = 2.5, limp = false, stride = 0.35, fps = 60, film = null } = {}) {
  const was = Math.random; const core = Core.random; Core.random = Math.random = seeded(seed * 7919 + 13);
  try {
    Pulse.setTier(0); Pulse.frame(0, null, []); const pd = person(stride), dir = new Vector3(0, 0, 1), point = pd.B[zone === "head" ? "head" : zone === "pelvis" ? "hips" : "chest"].getWorldPosition(new Vector3()), hit = { zone, dir, point, force, damage: 80 };
    pd.rag = new Ragdoll(pd.B, world, new Vector3(0, 0, v), limp ? { ...hit, force: force * 0.28, calm: true } : { calm: true });
    if (car) { pd.rag.impulse(point, new Vector3(1, 0.15, 0).normalize(), 7, "pelvis"); Pulse.drive(pd, { hard: car }); } else if (limp) pd.rag.behave("collapse", { dir }); else { Pulse.shove(pd, hit, zone); Pulse.drive(pd, { dying }); }
    let low = 9, up = 0, feet = 0, near = 9, over = -9, wide = 0, t = 0, down = 0; const P = pd.rag.p, dt = 1 / fps;
    for (; t < secs; t += dt) {
      Pulse.frame(dt, null, [pd]); Pulse.step(pd.rag, dt); if (film) film(t, P); const h = P[I.hips].y; if (h < 0.4 && !down) down = t; low = Math.min(low, h); if (down) up = Math.max(up, h - low);
      if (down && t > down + 0.25) feet = Math.max(feet, P[I.anL].y, P[I.anR].y); near = Math.min(near, P[I.knL].distanceTo(P[I.chest]), P[I.knR].distanceTo(P[I.chest]));
over = Math.max(over, P[I.hips].y - P[I.neck].y); if (down) wide = Math.max(wide, P[I.anL].distanceTo(P[I.anR]));
    }
    return { up, feet, near, over, wide, down, hips: P[I.hips].y, top: P[I.top].y, chest: P[I.chest].y, far: P[I.hips].z, fold: Math.min(...[I.knL, I.knR].map((k) => new Vector3().subVectors(P[k], P[I.hips]).angleTo(new Vector3().subVectors(P[I.chest], P[I.hips])))), legs: Math.max(P[I.knL].y, P[I.knR].y, P[I.anL].y, P[I.anR].y) };
  } finally { Math.random = was; Core.random = core; }
}
// the Rust muscles players get in the browser (Node starts without them, which is the fallback)
export const rust = () => loadArsa(readFileSync(new URL("../../lowtide/vendor/arsa/vela_arsa.wasm", import.meta.url)));
