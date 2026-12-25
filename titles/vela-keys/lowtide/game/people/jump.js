// The movement controller owns the trajectory. Sample the leg and arm tracks
// against it so a higher landing brings the feet down sooner.
import { Pose, mix } from "../../lge/pulse/graph.js?v=dev";
import { MathUtils } from "three";

export class JumpPose {
  constructor(graph) {
    this.graph = graph;
    this.hop = new Pose();
    this.leap = new Pose();
    this.out = new Pose();
    this.weight = this.stride = 0;
  }
  launch(player, impulse) {
    const support = player.footing.supportSide(player.lastPh, player.wt[2]);
    this.mirror = support > 0;
    this.impulse = impulse;
    this.age = this.phase = this.weight = 0;
    this.stride = MathUtils.smoothstep(player.speed, .6, 6);
    this.flying = true;
    this.graph.stop();
  }
  update(p,dt) {
    if (p.swim || p.blend) {
      this.weight = 0;
      this.flying = false;
      return;
    }
    if (this.flying && p.ground) {
      this.flying = false;
      this.phase = 1;
      this.graph.phase = this.mirror ? .5 : 0;
    }
    if (!this.flying) {
      this.weight = Math.max(0,this.weight-dt*(6+3*this.stride));
      return;
    }
    this.age += dt;
    this.weight = Math.min(1,this.age/.115);
    const forward = p.vel.x*Math.sin(p.yaw)+p.vel.z*Math.cos(p.yaw);
    this.stride += (MathUtils.smoothstep(forward,.6,6)-this.stride)*(1-Math.exp(-dt*7));
    const progress = 1-p.vel.y/this.impulse;
    // Hold a relaxed falling pose over a drop until the floor is in reach.
    this.phase = Math.max(this.phase,Math.min(.66,progress*.5),progress>=1 ? .5+.5*p.brace : 0);
    this.phase = Math.min(1,this.phase);
  }
  apply(base) {
    const C = this.graph.clips;
    C.sample(C.list.hop,this.phase,this.hop,this.mirror);
    C.sample(C.list.leap,this.phase,this.leap,this.mirror);
    mix(this.hop,this.leap,this.stride,null,this.out);
    return mix(base,this.out,MathUtils.smoothstep(this.weight,0,1),null,this.out);
  }
}
