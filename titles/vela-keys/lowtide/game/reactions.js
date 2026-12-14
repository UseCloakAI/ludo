// Short overlay on top of the current animation. Respect the pedestrian mixer’s LOD.
import { Vector3 } from "three";
import { Body, ss } from "./body.js?v=dev";

const X = new Vector3(1, 0, 0);
export function startle(pd, distance) {
  if (distance > 24 || pd.flinch > .22 || pd.dead || pd.ko || pd.incap ||
      pd.down > 0 || pd.armed || pd.breachCop || !pd.h.group.visible) return;
  pd.flinch = .52;
  pd.shock = 1 - distance / 32;
}

export function flinch(pd, dt, animate = true) {
  if (!(pd.flinch > 0)) return;
  pd.flinch = Math.max(0, pd.flinch - dt);
  if (!animate || pd.dead || pd.ko || pd.incap || pd.down > 0 || !pd.h.group.visible) return;
  const B = Body.of(pd.h.group, pd.h.bones);
  if (!B?.ok) return;
  const t = .52 - pd.flinch;
  const k = ss(0, .07, t) * (1 - ss(.1, .52, t)) * pd.shock;
  B.lean(.38 * k, .15);
  B.turn("head", X, .19 * k);
  if (pd.pose || pd.calling) return;
  const { f, r } = B.dirs();
  for (const side of ["L", "R"]) {
    const ear = B.pos("head").addScaledVector(r, side === "L" ? -.13 : .13).addScaledVector(f, .09);
    B.arm(side, ear, B.armPole(side, .5), k);
  }
}
