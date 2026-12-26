// Metres, seconds, +Z forward. Controller owns the capsule, the graph owns
// phase. This sample bridges them without feeding pose offsets into physics.
import { MathUtils, Vector3 } from "three";
const {clamp, smoothstep} = MathUtils;
export const WALK = 2, RUN = 5, SPRINT = 7.4;
export const angle = a => Math.atan2(Math.sin(a), Math.cos(a));
const times = [.12, .28, .5];
// Integral of the remaining velocity on a smoothstep stop.
export const stopArea = u => (1-u)**3 * (.5 + .5*u);

// A cut spends the incoming momentum before the other foot can drive.
// One clock controls travel, the shoe slide, the turn and the first step.
class Skid {
  constructor() {
    this.reset();
  }
  reset() {
    this.active = false;
    this.age = this.weight = this.load = this.push = this.turn = 0;
    this.phase = this.side = this.slip = this.runTime = 0;
    this.step = false;
  }
  begin(p, yaw, delta) {
    this.active = true;
    this.age = this.phase = 0;
    const fast = smoothstep(p.speed,2.6,SPRINT);
    const hard = smoothstep(Math.abs(delta),2.35,Math.PI);
    // Peak acceleration of a cubic stop is 1.5 v / duration.
    // Keep running through the deceleration, then gather on the last step.
    this.stop = Math.max(.52,1.5*p.speed/10.5);
    this.gather = .42+.08*fast;
    this.delay = this.stop + .065;
    this.speed = p.speed;
    this.sin = Math.sin(yaw);
    this.cos = Math.cos(yaw);
    this.entry = yaw;
    this.apexX = p.pos.x + this.sin*this.remaining(0);
    this.apexZ = p.pos.z + this.cos*this.remaining(0);
    // On a straight cut, turn away from the leading shoe so it can
    // brake on the outside. Otherwise respect the side the player chose.
    this.side = Math.abs(delta)>3.06 && p.footing ?
      (p.footing.rightLeads(yaw) ? 1 : -1) : Math.sign(delta);
    this.startYaw = p.yaw;
    this.turn = this.side*Math.abs(delta) + angle(yaw-p.yaw);
    this.slide = (.04+.105*fast)*(.65+.35*hard);
    p.support = -this.side;
    p.pivot = 0;
    p.drive = p.burst = 0;
    p.ax = p.az = 0;
  }
  progress(age) {
    return (age-this.stop+this.gather)/(this.gather+.065);
  }
  facing(age) {
    return this.startYaw + this.turn*smoothstep(this.progress(age),-.12,1.38);
  }
  update(p, l, free, dt) {
    const canCut = free && l.intent && !p.wade && !p.blend && !l.jump && !l.blocked;
    if (!this.active && !this.weight && canCut && this.runTime>=.1 && p.speed > 2.6 && p.lastIntent != null) {
      const yaw = Math.atan2(p.vel.x,p.vel.z);
      const delta = angle(l.requested-yaw);
      if (Math.abs(delta)>2.42 && Math.abs(angle(l.requested-p.lastIntent))>dt*8) this.begin(p,yaw,delta);
    }
    // A sequence of taps never builds a committed running stride.
    this.runTime = free && !this.active && p.speed>2.6 && !l.blocked ?
      Math.min(.11,this.runTime+dt) : 0;
    if (this.active && (!canCut || Math.abs(angle(l.requested-this.entry))<1.78)) {
      this.active = false;
      p.heading = p.lastIntent = null;
      p.pivot = 0;
    }
    if (!this.active) {
      // A changed command can interrupt at any time. Let the pose unwind
      // over a few frames without retaining control of the capsule.
      this.weight = Math.max(0,this.weight-dt*10);
      this.load = Math.min(this.load,this.weight);
      // The shoe has let go, but the torso is still driving the first stride.
      this.push = canCut && this.phase>=1 ?
        Math.min(this.push,1-smoothstep(this.age-this.delay,.09,.55)) :
        Math.max(0,this.push-dt*7);
      return;
    }
    const prev = this.phase;
    this.age += dt;
    const u = this.phase = this.progress(this.age);
    if (prev<-.15 && u>=-.15 && p.footing && Math.abs(angle(l.requested-this.entry))>3.06) {
      // After the approach steps the leading leg may have changed.
      this.side = p.footing.rightLeads(this.entry) ? 1 : -1;
      this.turn = this.side*Math.PI + angle(this.entry-this.startYaw);
      p.support = -this.side;
    }
    const exit = this.age-this.delay;
    this.weight = smoothstep(u,0,.31)*(1-smoothstep(exit,.035,.2));
    this.load = smoothstep(u,-.08,.55)*(1-smoothstep(u,.78,1.34));
    this.push = smoothstep(u,.68,1.08)*(1-smoothstep(exit,.09,.55));
    this.slip = this.slide*(1-smoothstep(u,.28,.84));
    this.step ||= (prev<.28 && u>=.28) || (prev<.95 && u>=.95);
    if (prev<1 && u>=1 && p.graph) {
      // Resume on the receiving leg. The procedural pose still covers
      // both legs during the phase change.
      p.graph.phase = this.side>0 ? 0 : .5;
      p.graph.cut = true;
    }
    p.pivot = smoothstep(u,-.1,.36)*(1-smoothstep(u,.62,1.24));
    const redirect = angle(l.requested-this.startYaw-this.turn);
    this.turn += clamp(redirect,-5*dt,5*dt);
    if (exit>=.24) this.active = false;
  }
  // Remaining distance measured along the entry axis. Use the live
  // velocity for the sweep so collision always wins over the curve.
  remaining(age) {
    return this.speed*this.stop*stopArea(Math.min(age/this.stop,1));
  }
}
// Reject a sharp step on either side of the root. Only a consistent
// gradient across both half-spans should bank both soles.
function grade(a,b,center) {
  return Math.abs(a-b) <= .18 && Math.abs(a+b-2*center)<.04 ? (a-b)/.4 : 0;
}

export class Locomotion {
  constructor() {
    this.desired = new Vector3();
    this.previous = new Vector3();
    this.acceleration = new Vector3();
    this.normal = new Vector3(0,1,0);
    this.skid = new Skid();
    this.trajectory = times.map(seconds => ({seconds, x:0, z:0, yaw:0}));
    this.reset();
  }

  reset() {
    this.distance = this.angular = this.grade = this.start = this.shock = 0;
    this.scale = 1;
    this.launchAge = 1;
    this.stepOffset = 0;
    this.settled = 1;
    this.gaze = this.alert = this.curve = this.tight = 0;
    this.skid.reset();
    this.moving = false;
    this.support = 1;
    this.sampleX = this.sampleY = this.sampleZ = NaN;
    this.normal.set(0,1,0);
    this.desired.set(0,0,0);
    this.acceleration.set(0,0,0);
    this.gait = "idle";
  }

  read(p, input, camYaw) {
    let f = +input.down("KeyW") - input.down("KeyS");
    let s = +input.down("KeyD") - input.down("KeyA");
    const pad = input.pad;
    const stick = pad?.on ? Math.min(1, Math.hypot(pad.lx, pad.ly)) : 0;
    this.stick = stick > .02 ? stick : 0;
    if (this.stick) { f = -pad.ly; s = pad.lx; }
    // Ease out of the stick dead zone into the regular walk and run ranges.
    const walk = WALK * Math.min(1,.45 + stick/.35*.55);
    const run = (RUN-WALK)*clamp((stick-.35)/.5,0,1);
    this.pace = this.stick ? walk*clamp((stick-.02)/.08,0,1)+run : RUN;
    this.camera = camYaw + Math.PI;
    const sin = Math.sin(camYaw), cos = Math.cos(camYaw);
    const length = Math.hypot(f,s);
    this.x = (s*cos - f*sin)/(length || 1);
    this.z = (-f*cos - s*sin)/(length || 1);
    this.requested = length ? Math.atan2(this.x,this.z) : p.yaw;
    this.facing = p.aimYaw ?? this.requested;
    this.intent = length;
    this.held = input.down("ShiftLeft","ShiftRight");
    this.walk = input.down("AltLeft","ControlLeft");
    this.jump = input.down("Space");
    this.distance = 0;
    this.previous.copy(p.vel);
    this.beforeYaw = p.yaw;
    this.beforeY = p.pos.y;
    this.wasGround = p.ground;
    this.blocked = false;
    this.skid.step = false;
    if (length && !this.moving && this.settled > .32 && p.ground && !p.swim) {
      // Use the loaded leg for push-off. Strafe with the outside leg first.
      const side = Math.sin(this.requested-p.yaw);
      const bias = p.motion?.b.root.position.x || 0;
      this.support = Math.abs(side) > .5 ? -Math.sign(side) : bias ? Math.sign(bias) : -this.support;
      if (p.graph && !p.jumpPose?.flying) p.graph.phase = this.support > 0 ? .26 : .76;
      this.launchAge = 0;
    }
    this.moving = !!length;
    this.sampleGround(p);
  }

  sampleGround(p) {
    const {x,y,z} = p.pos, w = p.w;
    if (p.ground && !p.swim) {
      // Static terrain. At rest the cached normal stays valid.
      if (!this.intent && x === this.sampleX && z === this.sampleZ && y === this.sampleY) {
        this.grade = 0;
        return;
      }
      this.sampleX = x; this.sampleZ = z; this.sampleY = y;
      const dx = grade(w.heightAt(x+.2,z),w.heightAt(x-.2,z),y);
      const dz = grade(w.heightAt(x,z+.2),w.heightAt(x,z-.2),y);
      this.normal.set(-dx,1,-dz).normalize();
      this.grade = dx*this.x + dz*this.z;
    } else this.grade = 0;
  }

  finish(p, dt) {
    this.angular = angle(p.yaw-this.beforeYaw)/dt;
    this.acceleration.subVectors(p.vel,this.previous).multiplyScalar(1/dt);
    this.direction = p.speed > .01 ? Math.atan2(p.vel.x,p.vel.z) : p.yaw;
    this.settled = p.speed < .1 ? this.settled + dt : 0;
    this.launchAge = Math.min(1,this.launchAge+dt);
    const anticipation = this.launchAge/.066;
    this.start = anticipation*Math.exp(1-anticipation);
    const rise = p.pos.y-this.beforeY;
    // A stair changes the collision floor in one tick. Let the pelvis take
    // the rise over the next step while the support leg still reaches back.
    if (!p.ground || p.swim) this.stepOffset = 0;
    else {
      if (this.wasGround && Math.abs(rise) > .035 && Math.abs(rise)<.38)
        this.stepOffset = clamp(this.stepOffset-rise,-.19,.15);
      this.stepOffset *= Math.exp(-dt*14);
    }
    this.shock = Math.max(this.shock*Math.exp(-dt*12),
      this.blocked ? smoothstep(this.previous.length()-p.speed,1.5,6) : 0);
    const alert = p.aimYaw != null || p.busyHands || this.shock > .3;
    this.alert += ((alert ? 1 : 0)-this.alert)*(1-Math.exp(-dt*6));
    const look = angle(this.camera-p.yaw);
    const gaze = clamp(look,-.75,.75) * (1-smoothstep(Math.abs(look),1.2,2.65));
    this.gaze += (gaze-this.gaze)*(1-Math.exp(-dt*5));
    this.predict(p);
    this.gait = p.swim ? "swim" : !p.ground ? (p.vel.y > 0 ? "jump" : "fall") :
      p.landingAge < .14 ? "landing" : this.skid.active ? (this.skid.phase < .28 ? "brake" : this.skid.phase < 1 ? "skid" : "push") :
      p.pivot > .25 ? "pivot" :
      p.brake > .1 || p.graph?.one?.name === "stop" ? "stop" :
      p.speed < .1 ? (Math.abs(this.angular) > .4 ? "turn" : alert ? "alert" : "idle") :
      this.start > .2 ? "start" : p.speed < 1.12 ? "stroll" : p.speed < 1.7 ? "walk" :
      p.speed < 2.35 ? "brisk" : p.speed < 3.65 ? "jog" : p.speed < 5.7 ? "run" : "sprint";
  }

  predict(p) {
    const lag = .085 + .105*smoothstep(p.speed,2,SPRINT) + .08*p.pivot;
    const stop = p.stopDuration - p.releaseAge;
    for (let i=0; i<times.length; i++) {
      const point = this.trajectory[i], t = point.seconds;
      // Integral of a decaying velocity error. Don't predict through a wall.
      let coast = lag*(1-Math.exp(-t/lag));
      if (stop > 0) {
        const u = Math.min(t/stop,1);
        coast = stop*u*(1-u*.5);
      }
      const pull = this.blocked || !this.intent ? 0 : t-coast;
      point.x = p.pos.x + p.vel.x*coast + this.desired.x*pull;
      point.z = p.pos.z + p.vel.z*coast + this.desired.z*pull;
      point.yaw = p.yaw + angle(this.facing-p.yaw)*(1-Math.exp(-t/lag));
      const skid = this.skid;
      if (skid.active && skid.phase<1 && !this.blocked) {
        const slide = skid.remaining(skid.age)-skid.remaining(skid.age+t);
        const exit = Math.max(0,skid.age+t-skid.delay);
        const drive = Math.min(this.desired.length()*exit,3.8*exit*exit);
        point.x = p.pos.x + skid.sin*slide + this.x*drive;
        point.z = p.pos.z + skid.cos*slide + this.z*drive;
        point.yaw = skid.facing(skid.age+t);
      }
    }
  }
}
