// Contact corrections run on the player's animated skeleton before weapon and
// interaction IK. Keep the clip's swing arc and ankle rotation on each side.
import { Quaternion, Vector3, MathUtils } from "three";
import { ik } from "./rig.js?v=dev";

const {clamp, smoothstep} = MathUtils;
const pole = new Vector3(), parent = new Quaternion();

class Foot {
  constructor(b, side) {
    this.chain = [b["upperleg01_"+side], b["lowerleg01_"+side], b["foot_"+side]];
    this.sign = side === "L" ? 1 : -1;
    this.target = new Vector3();
    this.anchor = new Vector3();
    this.rotation = new Quaternion();
    this.reset();
  }

  reset() {
    this.planted = false;
    this.lift = this.dx = this.dz = 0;
  }

  sample(p, dt, phase, run, sin, cos) {
    const ankle = this.chain[2], t = this.target;
    ankle.getWorldPosition(t);
    // Measure under the shoe. Fade out on the way up so the swing foot
    // doesn't reach for a lower step or descend off the edge of a dock.
    const ground = p.w.heightAt(t.x + sin*.045, t.z + cos*.045);
    const delta = ground - p.pos.y;
    const clearance = t.y - p.pos.y;
    const weight = 1 - smoothstep(clearance, .12, .26);
    const offset = Math.abs(delta) <= .27 ? delta * (delta > 0 ? 1 : weight) : 0;
    const rate = offset > this.lift ? 45 : 26;
    this.lift += (offset - this.lift) * (1 - Math.exp(-rate*dt));
    t.y += this.lift;

    // The left foot touches down first in the source walk and run cycles.
    // Release before toe-off. Bound the correction on turns and direction changes.
    const u = (phase + (this.sign < 0 ? .5 : 0) + 1 - (.23 + .08*run)) % 1;
    const end = .49 - .22*run;
    const stance = u < end && p.speed > .35 && weight > .25;
    let x = 0, z = 0;
    if (stance) {
      if (!this.planted) this.anchor.copy(t);
      const dx = this.anchor.x - t.x, dz = this.anchor.z - t.z;
      const scale = (1 - smoothstep(u, end*.6, end)) * weight * Math.min(1, .095 / (Math.hypot(dx,dz) || 1));
      x = dx * scale;
      z = dz * scale;
    }
    this.planted = stance;
    const follow = 1 - Math.exp(-dt*42);
    this.dx += (x - this.dx) * follow;
    this.dz += (z - this.dz) * follow;
    t.x += this.dx;
    t.z += this.dz;
    return Math.min(0, this.lift);
  }

  solve(drop, sin, cos) {
    if (Math.abs(this.lift + drop) + Math.abs(this.dx) + Math.abs(this.dz) < .001) return;
    const ankle = this.chain[2];
    ankle.getWorldQuaternion(this.rotation);
    const s = this.sign * .14;
    pole.set(sin + cos*s, .12, cos - sin*s);
    ik(this.chain, this.target, pole);
    ankle.parent.getWorldQuaternion(parent);
    ankle.quaternion.copy(parent.invert().multiply(this.rotation));
  }
}

export class Footing {
  constructor(motion) {
    this.left = new Foot(motion.b, "L");
    this.right = new Foot(motion.b, "R");
    this.root = motion.b.root;
    this.height = motion.height;
    this.rest = this.root.position.clone();
  }

  apply(p, dt, phase, run) {
    if (!p.ground || p.swim || p.wade > 0 || p.blend || p.reachDoor) {
      this.left.reset();
      this.right.reset();
      return;
    }
    const sin = Math.sin(p.yaw), cos = Math.cos(p.yaw);
    const a = this.left.sample(p, dt, phase, run, sin, cos);
    const b = this.right.sample(p, dt, phase, run, sin, cos);
    const drop = -Math.min(a, b) + p.compression * this.height * .12;
    if (drop > .0001) {
      this.root.position.y -= drop;
      // Refresh both chains before the IK solver reads their world matrices.
      this.left.chain[2].updateWorldMatrix(true, false);
      this.right.chain[2].updateWorldMatrix(true, false);
    }
    this.left.solve(drop, sin, cos);
    this.right.solve(drop, sin, cos);
  }
}
