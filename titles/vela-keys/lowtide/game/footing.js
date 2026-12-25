// Contact corrections run on the player's animated skeleton before weapon and
// interaction IK. Keep the clip's swing arc and ankle rotation on each side.
import { Quaternion, Vector3, MathUtils } from "three";
import { ik } from "./rig.js?v=dev";

const {clamp, smoothstep} = MathUtils;
const level = new Quaternion(), up = new Vector3(0,1,0);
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

  sample(p, dt, phase, run, sin, cos, stride) {
    const ankle = this.chain[2], t = this.target;
    ankle.getWorldPosition(t);
    // Redirect the clip's fore/aft arc into local travel space. Preserve
    // swing height and open the stance on side steps to avoid crossed legs.
    const reach = (t.x-p.pos.x)*sin + (t.z-p.pos.z)*cos;
    const across = stride.side*reach*.56 + this.sign*Math.abs(stride.side)*.16;
    const along = reach*(stride.extend - stride.back);
    t.x += across*cos + along*sin;
    t.z += along*cos - across*sin;
    // A forward toe-off points into the ground when played backwards.
    this.level = .8*smoothstep(stride.back,0,1);
    this.redirect = Math.abs(across)+Math.abs(along);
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
    if (this.level + this.redirect + Math.abs(this.lift + drop) + Math.abs(this.dx) + Math.abs(this.dz) < .001) return;
    const ankle = this.chain[2];
    ankle.getWorldQuaternion(this.rotation);
    this.rotation.slerp(level,this.level);
    const s = this.sign * .14;
    pole.set(sin + cos*s, .12, cos - sin*s);
    ik(this.chain, this.target, pole);
    ankle.parent.getWorldQuaternion(parent);
    ankle.quaternion.copy(parent.invert().multiply(this.rotation));
  }
}

export class Footing {
  constructor(motion) {
    this.side = this.back = this.extend = 0;
    this.left = new Foot(motion.b, "L");
    this.right = new Foot(motion.b, "R");
    this.root = motion.b.root;
    this.height = motion.height;
    this.rest = this.root.position.clone();
  }

  reset() {
    this.side = this.back = this.extend = 0;
    this.left.reset();
    this.right.reset();
  }

  rightLeads(yaw) {
    const a = this.left.target, b = this.right.target;
    return (b.x-a.x)*Math.sin(yaw) + (b.z-a.z)*Math.cos(yaw) > 0;
  }

  supportSide(phase, run) {
    if (this.left.planted) return 1;
    if (this.right.planted) return -1;
    // In flight use the next heel strike.
    return (phase + 1 - (.23 + .08*run)) % 1 < .5 ? -1 : 1;
  }

  apply(p, dt, phase, run) {
    if (!p.ground || p.swim || p.wade > 0 || p.blend || p.reachDoor) {
      this.reset();
      return;
    }
    const sin = Math.sin(p.yaw), cos = Math.cos(p.yaw);
    const speed = Math.max(.01,p.speed);
    const steer = smoothstep(speed,.1,.75);
    const followDir = 1-Math.exp(-dt*21);
    const side = (p.vel.x*cos-p.vel.z*sin)/speed;
    const forward = (p.vel.x*sin+p.vel.z*cos)/speed;
    this.side += (side*steer-this.side)*followDir;
    this.back += ((1-forward)*steer-this.back)*followDir;
    this.extend += ((p.graph ? 0 : .31*smoothstep(speed,4,7.4)) - .18*(p.climb || 0) - this.extend)*followDir;
    level.setFromAxisAngle(up,p.yaw);
    const a = this.left.sample(p, dt, phase, run, sin, cos, this);
    const b = this.right.sample(p, dt, phase, run, sin, cos, this);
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
