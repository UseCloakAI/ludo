// The current procedural skeleton faces +Z. Keep all offsets local so interaction IK can run last.
import * as THREE from "three";
const clamp = THREE.MathUtils.clamp;
const q = new THREE.Quaternion(), adjustment = new THREE.Quaternion(), angles = new THREE.Euler();
const tau = 2 * Math.PI;

// Bake secondary motion once, outside the frame loop. The source sneak_pose is
// a three-frame transition, so use its end as a held pose with a slow breath.
export function finishClip(clip, height) {
  const name = clip.name, crouch = name === "sneak_pose";
  if (crouch) clip.duration = 2.2;
  for (const track of clip.tracks) {
    const bone = track.name.split(".")[0], pos = track.name.endsWith(".position");
    const stride = pos ? 3 : 4;
    if (crouch) {
      const last = track.values.subarray(track.values.length - stride);
      track.times = new Float32Array(13);
      track.values = new Float32Array(13 * stride);
      for (let i=0; i<13; i++) {
        track.times[i] = i * clip.duration / 12;
        track.values.set(last, i * stride);
      }
    }
    const values = track.values, n = track.times.length;
    for (let i=0; i<n; i++) {
      const t = i/(n-1), a = t*tau, j = stride*i;
      if (pos) {
        values[j+1] += height * (crouch ? .007 : .004);
        if (name === "idle") values[j] += .009 * Math.sin(a);
        continue;
      }
      let x=0,y=0,z=0;
      if (bone === "spine03") {
        if (name === "idle" || crouch) x = -.022*Math.sin(a);
        if (name === "walk") y = .038*Math.sin(a);
        if (name === "run") x = .085 + .022*Math.cos(2*a);
        if (name === "agree") x = .04*Math.sin(a)**2;
        if (name === "headShake") y = .055*Math.sin(2*a);
      } else if (bone === "head") {
        if (name === "idle") { y = .064*Math.sin(a-.5); x = .021*Math.sin(a); }
        if (name === "agree") x = .095*Math.sin(2*a)*Math.sin(a/2);
        if (name === "headShake") y = .11*Math.sin(2*a)*Math.sin(a/2);
        if (name === "run") x = -.065;
        if (crouch) x = -.075 + .025*Math.sin(a);
      } else if (bone.startsWith("clavicle_") && name === "idle") {
        z = (bone.endsWith("L") ? 1 : -1)*.028*Math.sin(a);
      }
      if (x || y || z) {
        adjustment.setFromEuler(angles.set(x,y,z));
        q.fromArray(values,j).multiply(adjustment).normalize().toArray(values,j);
      }
    }
    // Ease the last few samples back to the first without freezing the stride.
    const end = Math.min(5, Math.floor(n/5));
    for (let i=n-end;i<n;i++) {
      const k=(i-n+end+1)/end, j=i*stride;
      if (pos) {
        for(let d=0;d<3;d++) values[j+d] += (values[d]-values[values.length-stride+d])*k*k;
      } else {
        adjustment.fromArray(values,values.length-4).invert().multiply(q.fromArray(values,0)).normalize();
        adjustment.slerp(identity,1-k*k);
        q.fromArray(values,j).multiply(adjustment).normalize().toArray(values,j);
      }
    }
  }
  return clip;
}
const identity = new THREE.Quaternion();

// Arm bones run down local X. Bend the elbow across that axis, keeping
// the hands up even while the underlying gait passes through zero speed.
function braceArm(upper,lower,sign,reach,spread,weight) {
  const elbow = .81-.13*reach;
  upper.quaternion.slerp(q.setFromEuler(angles.set(reach,-sign*.08,-sign*spread)),weight);
  lower.quaternion.slerp(q.setFromEuler(angles.set(elbow,-sign*(1.19-.21*reach),sign*elbow)),weight);
}

// Both actions advance from one contact phase, even through a reduced-rate crowd tick.
export function gait(actions, speed, runWeight, height, rate = 1) {
  const walk = actions.walk, run = actions.run;
  walk.going = speed * rate;   // for people/moves.js, which goes by the speed itself
  const dw = walk.getClip().duration, dr = run.getClip().duration;
  const stride = (1.45*dw + (4.8*dr - 1.45*dw)*runWeight) * height/1.78;
  syncStride(actions, clamp(speed / stride, .48, 1.65 + .65*runWeight) * rate);
}

export function syncStride({walk, run}, cycles) {
  const dw = walk.getClip().duration, dr = run.getClip().duration;
  run.time = walk.time * dr / dw;
  walk.timeScale = dw * cycles;
  run.timeScale = dr * cycles;
}

export class Motion {
  constructor(human) {
    this.b = Object.fromEntries(human.bones.map(b=>[b.name,b]));
    this.height = human.height;
    this.turn=this.load=this.pace=0;
    this.cut=this.twist=this.effort=this.breath=this.armLag=0;
    this.air = this.swim = this.cycle = 0;
    // Idle clips may leave the leg tracks untouched. Restore the last
    // mixer output before advancing so post-pose corrections never compound.
    this.clipBones = human.bones.filter(b=>/^(root|spine0[234]|neck01|head|(?:clavicle|upperarm01|lowerarm01|wrist|upperleg01|lowerleg01|foot|toe1-1)_[LR])$/.test(b.name));
    this.clipQ = this.clipBones.map(b=>b.quaternion.clone());
    this.clipRoot = this.b.root.position.clone();
  }
  restoreClip() {
    this.b.root.position.copy(this.clipRoot);
    for (let i=0;i<this.clipBones.length;i++) this.clipBones[i].quaternion.copy(this.clipQ[i]);
  }
  saveClip() {
    this.clipRoot.copy(this.b.root.position);
    for (let i=0;i<this.clipBones.length;i++) this.clipQ[i].copy(this.clipBones[i].quaternion);
  }
  balance(p,dt,phase) {
    const b = this.b;
    const l = p.locomotion;
    const skid = l.skid;
    const response = 1-Math.exp(-dt*12), planted = (1-this.swim)*(1-this.air);
    const run = p.wt?.[2] ?? 0, moving = (1-(p.wt?.[0] ?? 1))*planted;
    const beat = tau*(phase - (.23 + .08*run));
    const support = Math.cos(beat - 1.16 + .36*run)*moving;
    const sprint = THREE.MathUtils.smoothstep(p.speed,5,7.4)*moving;
    const brake = (p.brake || 0)*planted;
    const uphill = ((p.climb || 0) + .55*Math.min(0,l.grade))*moving;
    // Offset the authored cycles only for changes in effort. In particular
    // the new pack already keys the hips, gaze and elbow drive at full speed.
    const tired = 1-THREE.MathUtils.smoothstep(p.stamina ?? 1,0,.5);
    this.effort += (Math.max(tired,sprint*.58)-this.effort)*(1-Math.exp(-dt*(sprint ? 2 : .7)));
    this.breath = (this.breath+dt*(1.33+1.85*this.effort))%tau;
    const breath = Math.sin(this.breath)*(.004+.014*this.effort)*planted;
    this.turn += ((p.lean||0)-this.turn)*response;
    this.cut += (p.pivot-this.cut)*(1-Math.exp(-dt*23));
    const cut = this.cut*planted*(1-skid.weight);
    const catchLoad = skid.load*planted, drive = skid.push*planted;
    this.load += (clamp((p.speed-this.pace)*.068,-.12,.13)-this.load)*response;
    this.pace += (p.speed-this.pace)*(1-Math.exp(-dt*5));
    const next = l.trajectory[0];
    const anticipated = Math.atan2(Math.sin(next.yaw-p.yaw),Math.cos(next.yaw-p.yaw));
    const lead = (p.turnLead*.7+clamp(anticipated,-.9,.9)*.3)*planted;
    this.twist += (lead-this.twist)*(1-Math.exp(-dt*15));
    const balance = this.turn*planted*(p.aimYaw == null ? 1 : 0);
    const push = l.start*planted;
    const side = push*l.support + cut*p.support + skid.side*(drive-.65*catchLoad)
      - .5*p.footing.stepping*Math.sin(Math.PI*p.footing.progress);
    // Lean against the incoming momentum in world space. As the pelvis
    // turns, the same lean passes from the side into a forward hinge.
    const rotation = catchLoad ? p.yaw-skid.entry : 0;
    const lean = .34*catchLoad;
    const pitch = (this.load+.045*tired+.045*l.alert)*planted + (p.graph ? .032 : .095)*sprint
      + .11*cut - .04*brake + .13*uphill + .065*push + breath - .11*l.shock
      + .19*catchLoad-lean*Math.cos(rotation) + .51*drive;
    b.root.position.y -= this.height*(.035*cut+.015*Math.max(0,uphill)+.017*brake+.013*l.shock);
    b.root.position.y -= this.height*(.091*catchLoad+.054*drive);
    b.root.position.x += (p.graph ? .004 : .019-.012*run)*support + .036*side;
    b.root.position.y += l.stepOffset;
    b.root.position.z += .012*push - .025*brake + .038*drive;
    b.root.position.y -= this.height*(.026*Math.abs(this.load)+.018*Math.abs(this.turn))*planted;
    b.root.rotateY(.09*this.twist);
    b.root.rotateX(.1*pitch);
    b.root.rotateZ(-.035*side);
    if (lean) b.root.rotateZ(-lean*Math.sin(rotation));
    const twist = .38*this.twist-.25*balance-.026*support + .16*catchLoad*skid.side;
    b.spine04.rotateX(.28*pitch);
    b.spine04.rotateY(.26*twist);
    b.spine03.rotateX(.38*pitch);
    b.spine03.rotateY(.43*twist);
    b.spine03.rotateZ(.24*balance+.016*support);
    b.spine02.rotateX(.24*pitch);
    b.spine02.rotateY(.31*twist);
    // Quieter head than shoulders. The camera only draws the eyes when
    // the look is anatomically possible and the hands aren't occupied.
    const gaze = clamp(.65*lead+.28*l.gaze*(1-l.alert)*(1-.72*moving),-.71,.71);
    b.neck01.rotateY(.55*gaze+.018*support);
    b.head.rotateY(.45*gaze);
    b.neck01.rotateX(-.29*pitch);
    b.head.rotateX(-.46*pitch);
    b.head.rotateZ(-.55*balance+.026*side);
    const arms = planted*(p.busyHands || p.aimYaw != null ? .14 : 1);
    const swing = Math.cos(beat-.3)*(.03*moving+.092*sprint)*(p.graph ? .38 : 1);
    this.armLag += (swing-this.armLag)*(1-Math.exp(-dt*16));
    const open = .18*cut+.085*brake+.12*l.shock+.22*catchLoad;
    b.clavicle_L.rotateY(arms*(.058*this.twist-this.armLag*.35));
    b.clavicle_R.rotateY(arms*(.061*this.twist-this.armLag*.32));
    b.clavicle_L.rotateZ(breath+.036*brake);
    b.clavicle_R.rotateZ(-breath-.031*brake);
    b.upperarm01_L.rotateZ(arms*(1.1*Math.max(0,balance)+open));
    b.upperarm01_R.rotateZ(arms*(1.1*Math.min(0,balance)-open));
    b.upperarm01_L.rotateX(arms*(this.load*.53+swing));
    b.upperarm01_R.rotateX(arms*(this.load*.56-swing));
    const elbow = (p.graph ? .045 : .18)*sprint+.06*l.alert;
    b.lowerarm01_L.rotateX(-arms*(elbow+.032*support));
    b.lowerarm01_R.rotateX(-arms*(elbow-.029*support));
    if (skid.weight || skid.push) {
      const weight = Math.max(skid.weight,skid.push)*arms*.94;
      const reach = skid.side*(1.13*THREE.MathUtils.smoothstep(skid.phase,.34,1.14)-.46);
      const spread = 1.24-.35*catchLoad;
      braceArm(b.upperarm01_L,b.lowerarm01_L,1,.16+reach,spread,weight);
      braceArm(b.upperarm01_R,b.lowerarm01_R,-1,.16-reach,spread,weight);
    }
    b.wrist_L.rotateZ(arms*(.027*support+.3*this.armLag));
    b.wrist_R.rotateZ(arms*(.023*support+.28*this.armLag));
  }
  pose(p, dt, phase = 0) {
    const b=this.b, vy=p.vel.y;
    this.air += ((!p.ground && !p.swim ? 1 : 0)-this.air)*(1-Math.exp(-dt*18));
    const impact = p.compression || 0, approach = p.brace || 0;
    this.swim += ((p.swim?1:0)-this.swim)*(1-Math.exp(-dt*8));
    if (p.locomotion) this.balance(p,dt,phase);
    if(p.reachDoor) {
      b.spine03.rotateY(.19*p.reachDoor);
      b.upperarm01_R.rotateX(-.93*p.reachDoor);
      b.lowerarm01_R.rotateX(-.36*p.reachDoor);
    }
    if (p.jumpPose?.weight || p.jumpPose?.flying) {
      // The baked jump already drives the knees and shoulders. Keep only the
      // response to impact and counterbalance a change of heading in flight.
      const side = (p.vel.x*Math.cos(p.yaw)-p.vel.z*Math.sin(p.yaw))/Math.max(1,p.speed);
      b.spine03.rotateZ(-.16*side*this.air);
      b.spine03.rotateX(.34*impact);
      b.neck01.rotateX(-.18*impact);
      b.upperarm01_L.rotateZ(.32*Math.max(0,-side)*this.air + .18*impact);
      b.upperarm01_R.rotateZ(-.32*Math.max(0,side)*this.air - .18*impact);
    } else if (this.air + impact > .001) {
      // Extend the legs before contact, open the arms, then absorb the
      // impact at the hips while Footing keeps the soles on the ground.
      const tuck = this.air * clamp(.74 + vy*.085, .14, 1) * (1 - approach);
      const brace = this.air * clamp(-vy/7, 0, 1) + .42*impact;
      b.spine03.rotateX(.13*tuck + .13*approach + .39*impact);
      b.neck01.rotateX(-.21*impact - .08*approach);
      b.upperleg01_L.rotateX(-.53*tuck);
      b.upperleg01_R.rotateX(.11*tuck);
      b.lowerleg01_L.rotateX(.78*tuck);
      b.lowerleg01_R.rotateX(.64*tuck);
      b.upperarm01_L.rotateX(-.41*tuck - .28*brace - .35*impact);
      b.upperarm01_R.rotateX(.38*tuck - .28*brace - .35*impact);
      b.upperarm01_L.rotateZ(.33*this.air + .34*brace);
      b.upperarm01_R.rotateZ(-.33*this.air - .34*brace);
    }
    if (this.swim < .001) return;
    const w=this.swim, reach=clamp(p.speed/1.5,0,1);
    this.cycle=(this.cycle+dt*tau*(p.sprinting ? .91 : .59))%tau;
    b.spine03.rotateY(.19*Math.sin(this.cycle)*reach*w);
    b.neck01.rotateX(-.44*p.swimLay*w);
    b.head.rotateX(-.37*p.swimLay*w);
    for(let i=0;i<2;i++) {
      const sign=i?-1:1, a=this.cycle+i*Math.PI;
      const shoulder=i?b.upperarm01_R:b.upperarm01_L;
      const elbow=i?b.lowerarm01_R:b.lowerarm01_L;
      const thigh=i?b.upperleg01_R:b.upperleg01_L;
      const knee=i?b.lowerleg01_R:b.lowerleg01_L;
      // Sweep the arm around its rest axis without twisting it through a
      // full turn. This also keeps the blend continuous at water entry.
      const halfSpread = (.28 + reach) * .5;
      const swing = sign * Math.sin(halfSpread);
      q.set(0, -swing*Math.sin(a), swing*Math.cos(a), Math.cos(halfSpread));
      shoulder.quaternion.slerp(q,w);
      elbow.quaternion.slerp(q.setFromEuler(angles.set(0,-sign*(.38+.34*Math.sin(a)),0)),w);
      thigh.quaternion.slerp(q.setFromEuler(angles.set(.26*Math.sin(3*a),0,sign*.1)),w);
      knee.quaternion.slerp(q.setFromEuler(angles.set(.3+.22*Math.cos(3*a),0,0)),w);
    }
  }
}
