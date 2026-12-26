// A lock is the footprint of a flat shoe. Roll the ankle around the heel,
// then the ball and toe, without dragging the footprint along with it.
import { Quaternion, Vector3, Euler, MathUtils } from "three";
import { ik } from "./rig.js?v=dev";
import { angle } from "./locomotion.js?v=dev";

const {clamp, smoothstep} = MathUtils;
const up = new Vector3(0,1,0), local = new Vector3(), hip = new Vector3();
const slope = new Quaternion(), parent = new Quaternion(), angles = new Euler();
const ease = u => u*u*(3-2*u);

// Bind-space measurements are made on fitting a body, never per pose.
// Feet with no shoe mesh use the bind ankle's height above the floor.
function measure(model, ankle, length) {
  const mesh = model?.getObjectByName("shoes");
  let height = 0, heel = 0, tip = 0;
  if (mesh?.isSkinnedMesh) {
    const {position,skinIndex} = mesh.geometry.attributes;
    const index = mesh.skeleton.bones.indexOf(ankle);
    for (let i=0; i<position.count; i++) {
      if (skinIndex.getX(i) !== index) continue;
      local.fromBufferAttribute(position,i).applyMatrix4(mesh.bindMatrix)
        .applyMatrix4(mesh.skeleton.boneInverses[index]);
      height = Math.max(height,-local.y);
      tip = Math.max(tip,local.z);
      heel = Math.max(heel,-local.z);
    }
  }
  if (!height) {
    ankle.getWorldPosition(local);
    model.worldToLocal(local);
    height = clamp(local.y,.072,.092);
  }
  return {height:height+(mesh ? .006 : .002), heel:heel || length*.066, tip:tip || length*.234};
}

class Foot {
  constructor(b, side, model) {
    this.chain = [b["upperleg01_"+side],b["lowerleg01_"+side],b["foot_"+side]];
    this.toe = b["toe1-1_"+side];
    const [,shin,ankle] = this.chain;
    this.length = shin.position.length()+ankle.position.length();
    this.sign = side === "L" ? 1 : -1;
    this.shoe = measure(model,ankle,this.length);
    this.ball = clamp(this.toe?.position.z || .14,.095,.165);
    this.target = new Vector3();
    this.anchor = new Vector3();
    this.offset = new Vector3();
    this.pole = new Vector3();
    this.normal = new Vector3(0,1,0);
    this.rotation = new Quaternion();
    this.reset();
  }
  reset() {
    this.planted = this.released = this.tracking = false;
    this.swingAge = 0;
    this.lift = this.dx = this.dz = this.twist = this.lock = 0;
    this.normal.set(0,1,0);
  }

  // The anchor does not move when the heel comes up. Compute the horizontal
  // offset of the ankle relative to it and the required sole clearance.
  roll(pitch) {
    const shoe = this.shoe;
    const front = pitch >= 0;
    const pivot = front ? this.ball : -shoe.heel;
    const depth = front ? Math.min(.036,shoe.height*.43) : shoe.height;
    const toe = Math.max(0,pitch-.63)*.62;
    const end = Math.max(0,shoe.tip-this.ball);
    this.rollZ = pivot*(1-Math.cos(pitch)) + depth*Math.sin(pitch)
      + end*(1-Math.cos(toe));
    this.rollY = depth*Math.cos(pitch) + pivot*Math.sin(pitch) + shoe.height-depth
      + end*Math.sin(toe);
  }

  sample(p, dt, u, stride, stance, stepping) {
    const ankle = this.chain[2], t = this.target;
    ankle.updateWorldMatrix(true,false);
    t.setFromMatrixPosition(ankle.matrixWorld);
    this.rotation.setFromRotationMatrix(ankle.matrixWorld);
    // Resolve heading from the ankle's lateral axis. During recovery the
    // toe swings through vertical, where its horizontal projection flips
    // direction and would send the knee pole across the body for a frame.
    angles.setFromQuaternion(this.rotation,"YZX");
    const sin = stride.sin, cos = stride.cos;
    const reach = (t.x-p.pos.x)*sin + (t.z-p.pos.z)*cos;
    const across = stride.side*reach*.62 + this.sign*Math.abs(stride.side)*.145;
    // Shorter backwards steps leave room for knee flexion when the leg
    // travels in front of the hips, where a forward toe-off can't help.
    const back = p.graph ? stride.back*(1-.19*smoothstep(stride.back,1,2)) : stride.back;
    const along = reach*(stride.extend - back);
    t.x += across*cos + along*sin;
    t.z += along*cos - across*sin;
    const direction = clamp(Math.max(Math.abs(stride.side),stride.back*.5),0,1);
    const localYaw = clamp(angle(angles.y-p.yaw),-.36,.36);
    const curve = stride.curve;
    // Set the toes on the upcoming tangent, then rotate the pelvis over
    // them. The inside shoe travels a shorter arc than the outside shoe.
    const yaw = p.yaw + localYaw*(1-direction) + .18*stride.side + .16*curve;
    let pitch = clamp(angles.x,-.57,1.65)*(1-.85*direction)*(p.graph ? 1 : smoothstep(p.speed,.05,.75));
    this.roll(pitch);
    let x = t.x - Math.sin(yaw)*this.rollZ;
    let z = t.z - Math.cos(yaw)*this.rollZ;
    const turnStep = curve*reach;
    x += turnStep*(cos*.14-sin*.15*this.sign);
    z -= turnStep*(sin*.14+cos*.15*this.sign);
    // The source library is forward only. For aimed sidesteps and retreat,
    // swing through the measured stride in travel space. Follow the contact
    // clock at constant world speed in stance, ease through the passing pose.
    if (p.graph && p.aimYaw != null && direction > .01 && p.graph.moving && !p.graph.one) {
      const duty = stride.duty;
      const swing = clamp((u-duty)/(1-duty),0,1);
      const offset = (u < duty ? duty*.5-u : duty*(ease(swing)-.5))*p.graph.stride;
      const width = this.sign*(.105+.068*Math.abs(stride.side));
      const across = width+offset*stride.side;
      // The free leg passes in front of the support leg on a lateral step.
      const along = offset*(1-stride.back) + .09*Math.sin(Math.PI*swing)*Math.abs(stride.side);
      x += (p.pos.x+cos*across+sin*along-x)*direction;
      z += (p.pos.z-sin*across+cos*along-z)*direction;
    }
    const step = stepping ? stride.progress : 0;
    const suspended = stepping && step < 1;
    let wants = stance && !suspended;
    if (!wants || (p.speed < .1 && !suspended)) this.released = false;
    if (wants && !this.planted && !this.released) {
      this.anchor.set(x+this.dx,p.pos.y,z+this.dz);
      this.heading = yaw+this.twist;
      this.planted = true;
    }
    if (this.planted && wants) {
      const dx = this.anchor.x-x, dz = this.anchor.z-z;
      const twist = angle(this.heading-yaw);
      // An impossible lock releases once, never re-capturing during that
      // stance. A teleport also discards all previous swing corrections.
      const error = dx*dx+dz*dz;
      if (error > .75*.75) this.reset();
      else if (error > .28*.28 || Math.abs(twist) > 1.18) {
        this.planted = false;
        this.released = true;
      } else {
        this.dx = dx; this.dz = dz; this.twist = twist;
      }
    } else this.planted = false;
    // Start toe-off gently. An exponential alone sheds the largest part
    // of a cornering correction on the very first frame off the ground.
    this.swingAge = wants ? 0 : this.swingAge + dt;
    const releaseRate = wants ? 1 : Math.min(1.5,(this.swingAge-.5*dt)/.038);
    if (!this.planted) {
      if (suspended) {
        const k = 1-ease(step);
        this.dx = (this.anchor.x-x)*k;
        this.dz = (this.anchor.z-z)*k;
        this.twist = angle(this.heading-yaw)*k;
      } else {
        const k = Math.exp(-dt*releaseRate*(19+2*p.speed));
        this.dx *= k; this.dz *= k; this.twist *= k;
      }
    }
    let facing = yaw + this.twist, cx = x+this.dx, cz = z+this.dz;
    const skid = p.locomotion.skid;
    let lift = 0;
    if (skid.weight) {
      const u = skid.phase, k = skid.weight, outside = this.sign === -skid.side;
      const sweep = smoothstep(u,.28,.95);
      const release = smoothstep(u,1,1.42);
      // Brake heel-first on the incoming line. The outside sole skids
      // forward, catches, then rolls off the ball as the inside shoe lands.
      const yawTo = outside ? skid.entry + skid.side*(.25+1.25*sweep+.95*release) :
        skid.startYaw + skid.turn*(.21+.77*sweep);
      const roll = outside ? -.145*(1-smoothstep(u,.23,.57))+.79*release :
        .86*(1-sweep)-.07*sweep;
      const scale = stride.scale;
      const footX = outside ? -.13*skid.side : skid.side*(.14-.22*sweep);
      const footZ = outside ? .20 : -.28+.045*sweep;
      const remaining = skid.remaining(skid.age);
      const approach = Math.max(0,remaining-skid.remaining(skid.stop-skid.gather+.28*(skid.gather+.065)));
      const forward = footZ*scale - (outside ? skid.slip+.8*approach : remaining*(1-sweep));
      const across = footX*scale;
      const markX = skid.apexX + skid.sin*forward + skid.cos*across;
      const markZ = skid.apexZ + skid.cos*forward - skid.sin*across;
      cx += (markX-cx)*k;
      cz += (markZ-cz)*k;
      facing += angle(yawTo-facing)*k;
      pitch += (roll-pitch)*k;
      this.roll(pitch);
      lift = k*(outside ? .04*release : .085*Math.sin(Math.PI*sweep));
      if (k>.5) {
        wants = outside ? u>=.28 && u<1.12 : u>=.95;
        this.planted = wants && k>.99 && (!outside || !skid.slip);
        this.anchor.set(cx,p.pos.y,cz);
        this.heading = facing;
        this.dx = this.dz = this.twist = 0;
        this.released = false;
      }
    }
    const fx = Math.sin(facing), fz = Math.cos(facing);
    // A wall or a sudden change of gait can redirect a free ankle much
    // faster than the leg can swing. Limit travel relative to the hips,
    // then sample the terrain at the corrected footprint.
    if (this.tracking && !this.planted && !skid.weight) {
      const dx = cx+fx*this.rollZ-p.pos.x-this.offset.x, dz = cz+fz*this.rollZ-p.pos.z-this.offset.z;
      const distance = Math.hypot(dx,dz), limit = 8.5*dt;
      if (distance>limit) {
        cx -= dx*(1-limit/distance);
        cz -= dz*(1-limit/distance);
      }
    }
    const h = p.pos.y, world = p.w;
    let heel = world.heightAt(cx-fx*this.shoe.heel,cz-fz*this.shoe.heel)-h;
    let toe = world.heightAt(cx+fx*this.shoe.tip,cz+fz*this.shoe.tip)-h;
    if (Math.abs(heel) > .28) heel = 0;
    if (Math.abs(toe) > .28) toe = 0;
    const span = this.shoe.tip+this.shoe.heel;
    // A riser is a discontinuity, not a steep ramp. Clear the upper lip.
    const riser = Math.abs(toe-heel) > .09;
    const grade = riser ? 0 : (toe-heel)/span;
    const rise = riser ? Math.max(heel,toe) : heel + grade*this.shoe.heel;
    const normal = p.locomotion.normal;
    const cross = clamp(normal.z*fx-normal.x*fz,-.27,.27);
    local.set(-grade*fx-cross*fz,1,-grade*fz+cross*fx).normalize();
    this.normal.lerp(local,1-Math.exp(-dt*30)).normalize();
    this.lift += (rise-this.lift)*(1-Math.exp(-dt*(rise>this.lift ? 48 : 30)));
    const weight = 1-smoothstep(t.y-h,.16,.35);
    const floor = Math.max(rise,this.lift*weight);
    const k = 1-Math.exp(-dt*(wants ? 55 : 32*releaseRate));
    this.lock += ((wants ? 1 : 0)-this.lock)*k;
    const grounded = Math.max(this.lock,weight);
    const terrain = slope.setFromUnitVectors(up,this.normal);
    this.rotation.setFromEuler(angles.set(pitch,facing,angles.z*(1-grounded),"YZX"));
    terrain.slerp(parent.identity(),1-grounded);
    this.rotation.premultiply(terrain);
    if (this.toe && p.graph) {
      // Meet the ball as the heel rises. The swing retains the authored curl.
      const curl = Math.max(0,pitch-.63)*.62-Math.max(0,pitch);
      this.toe.quaternion.slerp(parent.setFromAxisAngle(local.set(1,0,0),curl),grounded);
    }
    local.set(fx*this.rollZ,this.rollY,fz*this.rollZ).applyQuaternion(terrain);
    t.x = cx + local.x;
    t.z = cz + local.z;
    if (this.planted) this.anchor.y = h+rise;
    const contactY = h+floor+local.y;
    const clearance = suspended ? .075*Math.sin(Math.PI*step) :
      !wants && u >= stride.duty ? (.013+.038*direction+.04*p.climb)*Math.sin(Math.PI*(u-stride.duty)/(1-stride.duty)) : 0;
    const swing = t.y + Math.max(0,this.lift)*weight;
    const height = Math.max(contactY+clearance, swing+(contactY-swing)*this.lock);
    t.y = height+(contactY-height+.005)*skid.weight+lift;
    this.pole.set(fx+fz*this.sign*.09,.08,fz-fx*this.sign*.09).normalize();
    // Largest pelvis height compatible with the lock, given the current
    // horizontal reach. A bent knee always keeps a defined pole.
    hip.setFromMatrixPosition(this.chain[0].matrixWorld);
    const hx = hip.x-t.x, hz = hip.z-t.z;
    // Ease the pelvis down before full extension. A hard reach clamp
    // straightens the knee abruptly as the support foot passes behind.
    const running = smoothstep(p.speed,2,5);
    const reachSq = this.length*this.length*(.995-.015*running);
    const room = Math.sqrt(Math.max(0,reachSq-hx*hx-hz*hz));
    const needed = hip.y-t.y-room;
    const budget = .078+Math.max(0,-rise);
    if (needed > budget) {
      // A lock past the limit would drag the entire pelvis down. Lift off
      // early, limiting the horizontal arc to the remaining reach sphere.
      this.planted = false;
      this.released = true;
      const dy = Math.max(0,hip.y-t.y-budget);
      const reach = Math.sqrt(Math.max(0,reachSq-dy*dy));
      const ratio = Math.min(1,reach/Math.max(.001,Math.hypot(hx,hz)));
      t.x = hip.x-hx*ratio;
      t.z = hip.z-hz*ratio;
    }
    this.offset.subVectors(t,p.pos);
    this.tracking = true;
    const margin = .045*this.length*running;
    const bend = Math.max(0,margin-Math.abs(needed));
    return Math.min(budget,Math.max(0,needed)+(bend ? bend*bend/(4*margin) : 0))*grounded;
  }

  solve() {
    const ankle = this.chain[2];
    ik(this.chain,this.target,this.pole);
    ankle.parent.getWorldQuaternion(parent);
    ankle.quaternion.copy(parent.invert().multiply(this.rotation));
  }
}

export class Footing {
  constructor(motion,model) {
    this.left = new Foot(motion.b,"L",model);
    this.right = new Foot(motion.b,"R",model);
    this.root = motion.b.root;
    this.rest = this.root.position.clone();
    this.height = motion.height;
    this.scale = clamp((this.left.length+this.right.length)/(2*.85876),.82,1.18);
    this.reset();
  }
  reset() {
    this.side = this.back = this.extend = this.drop = 0;
    this.stepping = 0;
    this.progress = 0;
    this.left.reset(); this.right.reset();
  }
  rightLeads(yaw) {
    const a = this.left.target, b = this.right.target;
    return (b.x-a.x)*Math.sin(yaw) + (b.z-a.z)*Math.cos(yaw) > 0;
  }
  supportSide(phase, run) {
    if (this.left.planted !== this.right.planted) return this.left.planted ? 1 : -1;
    return (phase + 1 - (.23 + .08*run)) % 1 < .5 ? -1 : 1;
  }

  reposition(p,dt) {
    if (p.locomotion.skid.weight || p.landingAge < .2 || p.speed > .25 || p.jumpPose?.weight || p.graph?.one) {
      this.stepping = 0;
      return;
    }
    if (!this.stepping) {
      const a = this.left, b = this.right;
      const l = a.planted ? Math.max(Math.abs(angle(p.yaw-a.heading)),5*Math.hypot(a.dx,a.dz)) : 0;
      const r = b.planted ? Math.max(Math.abs(angle(p.yaw-b.heading)),5*Math.hypot(b.dx,b.dz)) : 0;
      const threshold = Math.abs(p.locomotion.angular) > .3 ? .46 : .32;
      if (Math.max(l,r) < threshold) return;
      this.stepping = l > r ? 1 : -1;
      this.progress = 0;
    }
    this.progress = Math.min(1,this.progress+dt*(5+Math.min(4,Math.abs(p.locomotion.angular)*.55)));
    if (this.progress === 1) this.stepping = 0;
  }

  apply(p,dt,phase,run) {
    if (!p.ground || p.swim || p.wade > 0 || p.blend || p.reachDoor) {
      this.reset();
      return;
    }
    this.sin = Math.sin(p.yaw); this.cos = Math.cos(p.yaw);
    this.curve = clamp(p.locomotion.curve*.2,-1,1)*smoothstep(p.speed,.5,3);
    const speed = Math.max(.01,p.speed);
    const steer = smoothstep(speed,.1,.75);
    const follow = 1-Math.exp(-dt*21);
    const side = (p.vel.x*this.cos-p.vel.z*this.sin)/speed;
    const forward = (p.vel.x*this.sin+p.vel.z*this.cos)/speed;
    this.side += (side*steer-this.side)*follow;
    this.back += ((1-forward)*steer-this.back)*follow;
    this.extend += ((p.graph ? 0 : .31*smoothstep(speed,4,7.4))-.18*p.climb-.09*p.bend-this.extend)*follow;
    this.reposition(p,dt);
    const g = p.graph, stop = g?.one?.name === "stop";
    const ph = g ? g.phase : (phase+1-(.23+.08*run))%1;
    this.duty = g ? g.duty : .59-.31*run;
    const rest = !stop && speed < .1;
    const a = stop ? !g.flip || g.u > .65 : rest || ph < this.duty;
    const b = stop ? g.flip || g.u > .65 : rest || (ph+.5)%1 < this.duty;
    const left = this.left.sample(p,dt,ph,this,a,this.stepping===1);
    const right = this.right.sample(p,dt,(ph+.5)%1,this,b,this.stepping===-1);
    const down = Math.max(left,right);
    this.drop = Math.max(down,this.drop*Math.exp(-dt*14));
    const drop = this.drop + p.compression*this.height*.12;
    if (drop > .0001) {
      this.root.position.y -= drop;
      this.left.chain[2].updateWorldMatrix(true,false);
      this.right.chain[2].updateWorldMatrix(true,false);
    }
    this.left.solve();
    this.right.solve();
  }
}
