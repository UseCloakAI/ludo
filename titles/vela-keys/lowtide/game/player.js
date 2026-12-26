// The controller owns displacement. Pose evaluation runs once at the end
// of each rendered frame, before weapon and interaction constraints.
import { Locomotion, WALK, RUN, SPRINT, angle as ang, stopArea } from "./locomotion.js?v=dev";
import { JumpPose } from "./people/jump.js?v=dev";
import { PlayerIdle } from "./people/idle.js?v=dev";
import { Footing } from "./footing.js?v=dev";
import { Motion, syncStride } from "./motion.js?v=dev";
import { climbTime, pathAt, planClimb } from "./climb.js?v=dev";
import { Body } from "./body.js?v=dev";
import * as THREE from "three";

/* ---------- input ---------- */
export class Input {
  constructor(el) {
    this.el = el; this.keys = new Set(); this.fresh = new Set(); this.freed = new Set(); this.dx = 0; this.dy = 0; this.mouseLock = false; this.active = true;
    // a controller (js/pad.js) writes pad (sticks, triggers) and padLive; its buttons arrive as key codes in keys
    this.pad = null; this.padLive = false;
    this.onLock = null; this.wheel = 0; this.pressed = new Set();
    addEventListener("keydown", (e) => { if (!this.active) return; this.press(e.code); if (["Space", "Tab", "ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight"].includes(e.code)) e.preventDefault(); });
    addEventListener("keyup", (e) => this.release(e.code));
    addEventListener("blur", () => this.clear());
    addEventListener("mousemove", (e) => { if (this.mouseLock) { this.dx += e.movementX; this.dy += e.movementY; } });
    // mouse buttons read like keys: Mouse0 fires, Mouse2 aims; the wheel switches weapons
    el.addEventListener("mousedown", (e) => { if (this.mouseLock && this.active) { this.press("Mouse" + e.button); e.preventDefault(); } });
    addEventListener("mouseup", (e) => this.release("Mouse" + e.button));
    el.addEventListener("contextmenu", (e) => e.preventDefault());
    addEventListener("wheel", (e) => { if (this.mouseLock) this.wheel += Math.sign(e.deltaY); }, { passive: true });
    document.addEventListener("pointerlockchange", () => {
      this.mouseLock = document.pointerLockElement === el;
      if (!this.mouseLock) this.clear();
      if (this.onLock) this.onLock(this.mouseLock);
    });
  }
  // A tap can start and end between two frames. It stays down until one step has seen it: settle() runs after each step.
  press(code) { if (!this.keys.has(code)) this.fresh.add(code); this.freed.delete(code); this.keys.add(code); }
  release(code) { if (this.fresh.has(code)) this.freed.add(code); else { this.keys.delete(code); this.pressed.delete(code); } }
  settle() { if (this.freed.size) { for (const c of this.freed) { this.keys.delete(c); this.pressed.delete(c); } this.freed.clear(); } if (this.fresh.size) this.fresh.clear(); }
  clear() { for (const s of [this.keys, this.pressed, this.fresh, this.freed]) s.clear(); }
  // playing: the mouse is captured, or a controller is in hand
  get locked() { return this.mouseLock || (this.padLive && this.active); }
  lock() { const p = this.el.requestPointerLock && this.el.requestPointerLock(); if (p && p.catch) p.catch(() => {}); }
  // mask: keys the phone has taken while it's out (game/phone.js); nothing else sees them
  down(...codes) { return codes.some((c) => this.keys.has(c) && !(this.mask && this.mask.has(c))); }
  // true once per press
  hit(code) { const d = this.down(code); if (d && !this.pressed.has(code)) { this.pressed.add(code); return true; } if (!d) this.pressed.delete(code); return false; }
  take() { const d = [this.dx, this.dy]; this.dx = this.dy = 0; return d; }
}

/* ---------- stand-in figure ---------- */
function makeFigure() {
  const M = (c) => new THREE.MeshLambertMaterial({ color: c });
  const skin = M(0xB98262), shirt = M(0x1E5A64), shirt2 = M(0xE9E2D6), jeans = M(0x2A3346), shoe = M(0xEDE6DA), hair = M(0x17110D);
  const mesh = (g, m, x, y, z) => { const o = new THREE.Mesh(g, m); o.position.set(x || 0, y || 0, z || 0); o.castShadow = true; return o; };
  const root = new THREE.Group(), hips = new THREE.Group(), torso = new THREE.Group();
  hips.position.y = 0.96; root.add(hips); hips.add(torso);
  hips.add(mesh(new THREE.BoxGeometry(0.34, 0.16, 0.2), jeans));
  torso.add(mesh(new THREE.CapsuleGeometry(0.17, 0.3, 4, 10).scale(1.15, 1, 0.72), shirt, 0, 0.3, 0));
  torso.add(mesh(new THREE.BoxGeometry(0.1, 0.36, 0.02), shirt2, 0, 0.3, 0.125));          // open shirt over a white tee
  torso.add(mesh(new THREE.CylinderGeometry(0.05, 0.055, 0.1, 8), skin, 0, 0.6, 0));
  const head = new THREE.Group(); head.position.y = 0.73; torso.add(head);
  head.add(mesh(new THREE.SphereGeometry(0.115, 14, 10).scale(0.95, 1.12, 1), skin));
  head.add(mesh(new THREE.SphereGeometry(0.12, 14, 8, 0, Math.PI * 2, 0, Math.PI * 0.55).scale(1, 1.05, 1.05), hair, 0, 0.025, -0.01));
  const limb = (parent, x, y, len, r, mat, endMat, endGeo) => {
    const top = new THREE.Group(); top.position.set(x, y, 0); parent.add(top);
    top.add(mesh(new THREE.CapsuleGeometry(r, len - r * 2, 3, 8), mat, 0, -len / 2, 0));
    const joint = new THREE.Group(); joint.position.y = -len; top.add(joint);
    joint.add(mesh(new THREE.CapsuleGeometry(r * 0.85, len - r * 2, 3, 8), endMat || mat, 0, -len / 2, 0));
    if (endGeo) joint.add(mesh(endGeo[0], endGeo[1], 0, -len - 0.02, endGeo[2]));
    return [top, joint];
  };
  const [armL, elbowL] = limb(torso, 0.22, 0.52, 0.29, 0.055, shirt, skin, [new THREE.SphereGeometry(0.045, 8, 6), skin, 0]);
  const [armR, elbowR] = limb(torso, -0.22, 0.52, 0.29, 0.055, shirt, skin, [new THREE.SphereGeometry(0.045, 8, 6), skin, 0]);
  const [legL, kneeL] = limb(hips, 0.1, -0.02, 0.45, 0.075, jeans, jeans, [new THREE.BoxGeometry(0.1, 0.07, 0.26), shoe, 0.05]);
  const [legR, kneeR] = limb(hips, -0.1, -0.02, 0.45, 0.075, jeans, jeans, [new THREE.BoxGeometry(0.1, 0.07, 0.26), shoe, 0.05]);
  armL.rotation.z = 0.08; armR.rotation.z = -0.08;
  return { root, hips, torso, head, armL, armR, elbowL, elbowR, legL, legR, kneeL, kneeR };
}

const JUMP = 5.0, GRAV = 18, R = 0.32, TALL = 1.8;
// swimming: feet this far under the surface keeps the head and shoulders out; wading below this depth
export const FLOAT = 1.3, SWIM_DEPTH = FLOAT + 0.15;
const SWIM = 1.6, SWIM_FAST = 2.8, WADE = 0.45;
const crossed = (a,b,x) => (a < x && b >= x) || (a > b && (b >= x || a < x));

/* ---------- controller ---------- */
export class Player {
  constructor(scene, world, model) {
    this.w = world;
    this.locomotion = new Locomotion();
    if (model) this.rig(scene, model); else { this.fig = makeFigure(); scene.add(this.fig.root); }
    this.pos = new THREE.Vector3(world.spawn.x, world.heightAt(world.spawn.x, world.spawn.z), world.spawn.z);
    this.vel = new THREE.Vector3(); this.yaw = world.spawn.yaw; this.ground = true; this.phase = 0; this.lean = 0;
    this.speed = 0; this.sprinting = false; this.onStep = null; this.surface = "stone";
    this.conditioning = 28;
    this.rest();
    this.resetLanding();
    this.aimYaw = null; this.afterPose = null;   // set by the weapons while aiming; afterPose runs IK after the clips
  }
  rest() {
    this.stamina = 1;
    this.exhausted = false;
    this.recoveryDelay = 0;
  }
  endurance(dt, effort, held) {
    if (effort > 0) {
      // Fresh characters get ten seconds at full effort, trained ones eighteen.
      this.stamina = Math.max(0, this.stamina - dt*effort/(10 + (this.conditioning-28)/9));
      this.recoveryDelay = .85;
      if (!this.stamina) this.exhausted = true;
    } else {
      this.recoveryDelay = Math.max(0, this.recoveryDelay-dt);
      if (!this.recoveryDelay) this.stamina = Math.min(1, this.stamina + dt*(this.speed > WALK+.1 ? .085 : .17));
      if (this.stamina === 1 || (!held && this.stamina >= .3)) this.exhausted = false;
    }
  }
  resetLanding() {
    this.over = null;
    this.locomotion.reset();
    this.yawRate = 0;
    this.drive = this.burst = this.pivot = this.climb = 0;
    this.heading = this.lastIntent = null;
    this.releaseAge = 1;
    this.stopDuration = this.brake = this.bend = 0;
    this.support = 0;
    this.ax = this.az = this.turnLead = 0;
    this.impactSpeed = this.compression = this.brace = this._fallV = 0;
    this.landingAge = 1;
    this._queuedJump = this._grace = 0;
    this.footing?.reset();
  }
  // over a wall or onto a ledge (climb.js): the plan is fixed at the press, the body follows it
  startClimb(plan) {
    this.locomotion.reset();
    this.over = { c: plan, t: 0, len: climbTime(plan, this.speed), out: {}, speed: Math.min(this.speed, plan.kind === "vault" ? 5.2 : 1.2) };
    this.jumpPose?.launch(this, JUMP); this.ground = false; this._queuedJump = this._grace = 0; this.drive = this.burst = 0; this.heading = this.lastIntent = null; this.stopDuration = 0;
    if (this.idles?.active) this.idles.cancel();
    this.onVault?.(plan.kind);
  }
  climbStep(dt) {
    const o = this.over, c = o.c, y = this.pos.y; o.t += dt; const u = Math.min(1, o.t / o.len), p = pathAt(c, u, o.out);
    this.pos.set(p.x, p.y, p.z); this.yaw += ang(c.yaw - this.yaw) * (1 - Math.exp(-18 * dt));
    this.vel.y = dt > 0 ? THREE.MathUtils.clamp((p.y - y) / dt, -JUMP, JUMP) : 0; this.swim = this.sprinting = false; this.wade = 0; this.lean *= Math.exp(-12 * dt); this.climb = 0;
    if (u >= 1) {
      const drop = Math.sqrt(2 * GRAV * Math.max(0, c.top - c.ground)); this.over = null; this.ground = true;
      this.vel.set(Math.sin(c.yaw) * o.speed, 0, Math.cos(c.yaw) * o.speed); this.speed = o.speed; this.impactSpeed = Math.min(drop, 6.5); this.landingAge = 0;
      this.surface = this.w.surfaceAt?.(this.pos.x, this.pos.z) || "stone"; this.onStep?.(.8, this.surface);
    }
    this.animate(dt);
  }
  // the hands on the edge, the knees coming up between them
  climbPose() {
    const o = this.over, c = o.c, B = Body.of(this.model); if (!B?.ok) return;
    const { hands, tuck } = o.out, f = new THREE.Vector3(Math.sin(c.yaw), 0, Math.cos(c.yaw)), r = new THREE.Vector3(-f.z, 0, f.x), high = c.kind === "climb";
    this.model.updateMatrixWorld(true);
    B.lean((high ? .3 : .42) * tuck);
    for (const [s, side] of [["R", 1], ["L", -1]]) {
      const lead = (side > 0) === (this.jumpPose?.mirror ?? true) ? 1 : .8, k = tuck * lead;
      B.turn("upperleg01_" + s, _AX, -1.25 * k); B.turn("lowerleg01_" + s, _AX, 1.55 * k);
      const grab = new THREE.Vector3(c.grab.x, c.top + .05, c.grab.z).addScaledVector(r, side * .24);
      B.arm(s, grab, B.armPole(s, high ? .8 : .2), hands * (high || side < 0 ? 1 : .55));
    }
  }
  update(dt, input, camYaw) {
    if (this.over) { this._jumpHeld = input.down("Space"); return this.climbStep(dt); }
    if (!(dt > 0)) return;
    dt = Math.min(dt, .1);
    const l = this.locomotion, timing = this.timings;
    const start = timing ? timing.now() : 0;
    l.read(this,input,camYaw);
    // Integrate to the exact render time, including a fractional last
    // step. Bound spikes without advancing weapon IK or gestures twice.
    const count = Math.ceil(dt*60), step = dt/count;
    let impact = 0, landed = false;
    for (let i=0; i<count; i++) {
      const airborne = !this.ground;
      const contact = this.advance(step,l,landed);
      if (this.over) return this.climbStep(dt);
      if (airborne && this.ground) landed = true;
      if (contact) {
        impact = contact;
        this.landingAge -= i*step;
      }
    }
    l.finish(this,dt);
    if (timing) timing.control = timing.now()-start;
    this.animate(dt);
    if (impact) this.onLand?.(impact,this.surface);
  }
  advance(dt,l,landed) {
    let wx = l.x, wz = l.z;
    const wl = l.intent, stick = l.stick;
    const aiming = this.aimYaw !== null;
    const held = l.held;
    const push = wl > 0 && held && !aiming && !this.burden && !this.bag && !this.exhausted;
    // burden: a body over the shoulder (carry.js) slows you to a heavy trudge
    const pace = l.pace;
    // water here: the sea, the marina, a pool (null on dry land)
    const wt = this.w.waterAt ? this.w.waterAt(this.pos.x, this.pos.z) : null;
    const deep = wt ? wt.y - wt.bed : 0, wasSwim = this.swim;
    this.swim = !!wt && deep > SWIM_DEPTH && this.pos.y <= wt.y - FLOAT + 0.35 && !this.burden;
    this.wade = !this.swim && wt && this.ground ? THREE.MathUtils.clamp((wt.y - this.pos.y - 0.15) / (FLOAT - 0.15), 0, 1) : 0;
    if (this.swim) this.sprinting = wl > 0 && held;
    const sprintPace = stick > .02 ? THREE.MathUtils.lerp(pace, SPRINT, THREE.MathUtils.smoothstep(stick,.5,.95)) : SPRINT;
    let target = (wl ? (aiming ? 2.3 * Math.max(0.5, stick || 1) : push ? sprintPace : l.walk ? WALK : pace) : 0) * (this.burden ? 0.55 : this.bag ? 0.88 : 1);
    if (this.swim) target = wl ? (this.sprinting ? SWIM_FAST : SWIM * Math.max(0.5, stick || 1)) : 0;
    else if (this.wade > 0) target *= 1 - this.wade * 0.6;   // wading: the water drags at your legs
    const requestedYaw = l.requested;
    if (this.ground && !this.swim) target *= 1 - .32*Math.max(0,-l.grade) - .15*Math.max(0,l.grade);
    l.desired.set(wx*target,0,wz*target);
    const smooth = THREE.MathUtils.smoothstep;
    const free = this.ground && !this.swim && !aiming && !this.bag && !this.burden && !this.reachDoor;
    const skid = l.skid;
    const steering = this.heading != null;
    this.pivot *= Math.exp(-10*dt);
    skid.update(this,l,free,dt);
    const braking = skid.active && skid.phase<1;
    const oldX = this.vel.x, oldZ = this.vel.z;
    // Finish the running stride before handing off to the short settling step.
    // Save only the duration. Velocity stays live so a wall can cancel it.
    if (wl || !free) {
      this.stopDuration = 0;
      if (this.graph?.one && this.graph.one === this.graph.clips.list.stop) this.graph.stop();
    } else if (!this.releaseAge && this.speed > .35) {
      this.stopDuration = .16 + .16*smooth(this.speed, 1, SPRINT);
    }
    const stopTime = this.releaseAge;
    this.releaseAge = wl ? 0 : this.releaseAge + dt;
    const corner = free && wl;
    l.tight *= Math.exp(-dt*1.5);
    let severity = 0;
    if (corner) {
      // Start with a short jogging stride. A walk or a blocked path can't
      // pre-charge the next launch. Sample both ramps at the frame midpoint.
      if (!this.vel.x && !this.vel.z && !skid.active) this.drive = this.burst = 0;
      const jog = smooth(this.drive + dt*.5, .1, .74);
      const accelerating = !skid.active && target > RUN && this.speed > 4.4;
      const burst = accelerating ? smooth(this.burst + dt*.5, 0, .68) : 0;
      target = Math.min(target, 2.85 + (RUN-2.85)*jog + (SPRINT-RUN)*burst);
      this.drive = skid.active ? .75 : Math.min(.75, this.drive+dt);
      this.burst = accelerating ? Math.min(.7,this.burst+dt) : 0;
      if (target > WALK) target *= 1 - .26*this.climb;

      // Turn the travel bearing before accelerating along it. A sustained
      // curve has lateral demand even when each stick change is tiny.
      const change = ang(requestedYaw - (this.lastIntent ?? requestedYaw));
      if (!skid.active && Math.abs(change)>2.42 && this.speed>1.25) {
        this.support = this.footing?.supportSide(this.lastPh,this.wt[2]) || 0;
        this.pivot = smooth(this.speed,1.25,2.6);
      }
      this.lastIntent = requestedYaw;
      // Shorten the arc for small stick inputs. Scale a new command once,
      // leaving the remaining arc independent of the render rate.
      const walking = this.speed <= WALK && target <= WALK;
      const response = walking ? (change ? smooth(this.speed,.35,1.65) : 1) : smooth(this.speed,1,2.4);
      const smallPivot = !skid.active && skid.runTime<.1 ? smooth(Math.abs(change),1.9,2.8) : 0;
      if (smallPivot>.5) this.drive = this.burst = 0;
      if (!skid.active && !smallPivot)
        l.tight = Math.max(l.tight,smooth(Math.abs(change),1.75,2.42)*smooth(this.speed,2.6,5));
      const lag = braking ? 0 : ang(requestedYaw - (this.heading ?? requestedYaw)) * response*(1-smallPivot);
      const limit = Math.min(8,12/Math.max(1,this.speed))*dt;
      const step = THREE.MathUtils.clamp(lag,-limit,limit);
      this.heading = requestedYaw - (lag-step);
      if (lag && limit) {
        const mid = this.heading - step*.5*Math.min(1,Math.abs(lag)/limit);
        wx = Math.sin(mid); wz = Math.cos(mid);
      }
      const demand = Math.abs(l.curve)*this.speed*smooth(this.speed,1,4.6);
      severity = Math.max(smooth(Math.abs(lag-step*.5), .09, 1.65),
        .73*smooth(demand,1,18)) * (walking ? .45 : 1);
      if (target <= WALK) this.drive = this.burst = 0;
    } else if (wl || !free || (this.releaseAge > .085 && this.speed < 2.85)) {
      this.heading = this.lastIntent = null;
      if (this.ground || this.swim) this.drive = this.burst = 0;
    }
    // Load the outside leg quickly, then regain pace over the exit stride.
    this.bend += (severity-this.bend)*(1-Math.exp(-dt*(severity > this.bend ? 17 : 7)));
    if (corner) target *= (1 - .38*this.bend)*(1 - .68*l.tight);
    // Integrate a critically damped velocity response and its displacement.
    // Keep momentum through a bend, but brake faster on release or a reversal.
    let travelX, travelZ;
    let pressure = skid.load;
    if (braking || (this.stopDuration && stopTime < this.stopDuration)) {
      // Integrate 1-smoothstep exactly across this frame, including the
      // partial frame at rest. Both ends have zero braking acceleration.
      const duration = braking ? skid.stop : this.stopDuration;
      const a = THREE.MathUtils.clamp((braking ? skid.age-dt : stopTime)/duration,0,1);
      const b = Math.min(1,(braking ? skid.age : this.releaseAge)/duration);
      const from = (1-a)*(1-a)*(1+2*a), to = (1-b)*(1-b)*(1+2*b);
      const span = from ? duration*(stopArea(a)-stopArea(b))/from : 0;
      travelX = this.vel.x*span;
      travelZ = this.vel.z*span;
      this.vel.x *= from ? to/from : 0;
      this.vel.z *= from ? to/from : 0;
      this.ax = this.az = 0;
      if (!braking) pressure = 4*b*(1-b)*duration/.32;
      if (!braking && this.graph && !this.graph.one && this.speed > .35 && this.speed <= 3.9) {
        this.graph.play("stop", { mirror: this.footing.rightLeads(this.yaw), rate: 2.6 });
      }
    } else if (this.ground && !this.swim) {
      // Vehicle exits and scripted poses can zero velocity between updates.
      if (!this.vel.x && !this.vel.z) this.ax = this.az = 0;
      const dot = (this.vel.x*wx + this.vel.z*wz) / Math.max(.01, this.speed);
      const reverse = THREE.MathUtils.smoothstep(-dot, .15, .95);
      // Feathering the stick down to a walk also needs a deceleration stride.
      const easing = free && wl && l.desired.lengthSq() <= WALK*WALK + .0001 && this.speed > target && dot > .5;
      // Build force over the exit strides instead of snapping back to
      // full drive when the foot pose hands back to the gait cycle.
      const launch = skid.age-skid.delay;
      const pushing = skid.phase>=1 && wl && free && launch<1;
      const omega = pushing ? 4.4+6*smooth(launch,.36,1) : !wl ? 40 : easing ? 16 :
        (free ? 25 + 3*smooth(this.speed,1,3) : 28) + 9*reverse + (aiming ? 5 : 0);
      const span = skid.active ? Math.min(dt,launch) : dt;
      if (!skid.active && skid.phase>=1) {
        skid.age += dt;
        if (!pushing) skid.phase = 0;
      }
      const decay = Math.exp(-omega*span);
      const integral = (1-decay)/omega, moment = (integral-span*decay)/omega;
      const x = this.vel.x - wx*target, z = this.vel.z - wz*target;
      const bx = this.ax + omega*x, bz = this.az + omega*z;
      travelX = wx*target*span + x*integral + bx*moment;
      travelZ = wz*target*span + z*integral + bz*moment;
      this.vel.x = wx*target + (x + bx*span)*decay;
      this.vel.z = wz*target + (z + bz*span)*decay;
      this.ax = (this.ax - omega*bx*span)*decay;
      this.az = (this.az - omega*bz*span)*decay;
      // On a bend, braking and lateral force share the same ground grip.
      if (corner && steering && !skid.active && (this.speed>2.6 || l.tight>.2) && this.bend>.01) {
        const dx=this.vel.x-oldX, dz=this.vel.z-oldZ;
        const change=Math.hypot(dx,dz), grip=(11-5.65*l.tight)*dt;
        if (change>grip) {
          const fraction=grip/change;
          this.vel.x=oldX+dx*fraction;
          this.vel.z=oldZ+dz*fraction;
          travelX=(oldX+this.vel.x)*dt*.5;
          travelZ=(oldZ+this.vel.z)*dt*.5;
          this.ax=dx*fraction/dt;
          this.az=dz*fraction/dt;
        }
      }
    } else {
      this.ax = this.az = 0;
      const k = 1 - Math.exp(-(this.swim ? 1.12 : 1.4)*dt);
      this.vel.x += (wx*target - this.vel.x)*k;
      this.vel.z += (wz*target - this.vel.z)*k;
    }
    this.speed = Math.hypot(this.vel.x, this.vel.z);

    const sweep = steering && corner && !skid.active && this.speed>.5 ?
      Math.atan2(oldZ*this.vel.x-oldX*this.vel.z,oldX*this.vel.x+oldZ*this.vel.z)/dt : 0;
    l.curve += (THREE.MathUtils.clamp(sweep,-7,7)-l.curve)*(1-Math.exp(-dt*19));
    this.brake += (pressure-this.brake)*(1-Math.exp(-dt*18));
    // Eyes and shoulders anticipate the input while the hips finish the arc.
    let lead = 0, bank = 0;
    if (skid.active) {
      const next = skid.facing(skid.age);
      this.yawRate = (next-this.yaw)/dt;
      this.yaw = next;
      lead = THREE.MathUtils.clamp(skid.startYaw+skid.turn-next,-.93,.93)*smooth(skid.phase,-.5,.15);
    } else if (aiming) {
      const d = ang(this.aimYaw-this.yaw);
      const rate = THREE.MathUtils.clamp(d*18,-9,9);
      this.yawRate += THREE.MathUtils.clamp(rate-this.yawRate,-dt*80,dt*80);
      this.yaw += THREE.MathUtils.clamp(this.yawRate*dt,-Math.abs(d),Math.abs(d));
      lead = THREE.MathUtils.clamp(d,-.9,.9);
    }
    else if (wl || this.speed > .3) {
      const steer = this.ground && !this.swim && wl;
      const travel = Math.atan2(this.vel.x,this.vel.z);
      const ahead = steer ? ang(requestedYaw-travel) : 0;
      // Hips stay over the travelling feet. Only the gaze gets the full
      // command immediately. A planted reversal needs its own rotation.
      const follow = corner ? smooth(this.speed,.45,1.65)*(1-smooth(this.pivot,.15,.7)) : 0;
      const want = travel + ahead - follow*(ahead-THREE.MathUtils.clamp(ahead,-.21,.21));
      let d = ang(want-this.yaw);
      // With a straight reversal either direction is valid. Turn over the support leg.
      if (this.support && this.pivot > .5 && Math.abs(d) > Math.PI-.01) d = this.support*Math.abs(d);
      const rate = steer ? 16 : this.ground ? 11 : 4;
      const limit = (steer ? 17 - 6*smooth(this.speed,3,SPRINT) : 10)*dt;
      const turn = THREE.MathUtils.clamp(d*(1-Math.exp(-rate*dt)), -limit, limit);
      const acceleration = (steer ? 105 : 95)*dt;
      this.yawRate += THREE.MathUtils.clamp(turn/dt-this.yawRate,-acceleration,acceleration);
      this.yaw += THREE.MathUtils.clamp(this.yawRate*dt,-Math.abs(d),Math.abs(d));
      lead = THREE.MathUtils.clamp(steer ? ang(requestedYaw-this.yaw) : d, -.85, .85);
      const curve = Math.atan(l.curve*this.speed/20);
      bank = -.16*Math.sin(steer ? ahead : d)*Math.min(1,this.speed/RUN) - .24*curve;
    }
    else this.yawRate = 0;
    this.turnLead += (lead-this.turnLead)*(1-Math.exp(-22*dt));
    this.lean += (bank-this.lean)*(1-Math.exp(-12*dt));

    const jumpNow = l.jump && !this._jumpHeld;
    this._grace=this.ground ? .085 : Math.max(0,(this._grace||0)-dt);
    this._queuedJump=jumpNow ? .116 : Math.max(0,(this._queuedJump||0)-dt);
    if(this.swim || this.burden || this.wade>=.6)this._queuedJump=0;
    if (jumpNow && this.ground && !aiming && !this.bag && !this.burden && !this.swim && !this.wade && this.canClimb?.() !== false) {
      const plan = planClimb(this.w, this.pos, wl ? requestedYaw : this.yaw);
      if (plan) { this._jumpHeld = true; this.startClimb(plan); return 0; }
    }
    if(!landed && this._grace && this._queuedJump) {
      this._grace=this._queuedJump=0;
      this.jumpPose?.launch(this,JUMP);
      this.vel.y=JUMP; this.ground=false;
    }
    this._jumpHeld = l.jump;
    const p = this.pos;
    const startY = p.y, startVy = this.vel.y;
    if (this.swim) {
      // afloat: the water holds you at the surface, with a slow bob; a fall in sinks you a little first
      this.swimT = (this.swimT || 0) + dt;
      const want = wt.y - FLOAT + Math.sin(this.swimT * 2.1) * 0.05;
      this.vel.y += ((want - p.y) * 9 - this.vel.y * 4.5) * dt;
      // out past the edge of the map: a current turns you back toward the island
      if (wt.far > 0) { const l = Math.hypot(p.x, p.z) || 1; this.vel.x -= p.x / l * wt.far * 6 * dt; this.vel.z -= p.z / l * wt.far * 6 * dt; this.farT = (this.farT || 0) + dt; }
      if (jumpNow) this.climbOut();   // Space at a quay, a pool edge or a jetty: pull yourself out
      if (this.speed > 0.3 && (this.strokeT = (this.strokeT || 0) - dt) <= 0) { this.strokeT = this.sprinting ? 0.55 : 0.85; if (this.onStroke) this.onStroke(this.sprinting ? 0.9 : 0.6); }
    } else { this.vel.y -= GRAV * dt; this.swimT = 0; }
    if (this.swim && !wasSwim && this.onPlunge && this._fallV > 2.5) this.onPlunge(Math.min(1, this._fallV / 14));
    this._fallV = Math.max(0, -this.vel.y);

    // Sweep in intervals shorter than the capsule radius at sprint speed.
    // Midpoint integration keeps jump height and touchdown energy consistent
    // at 30, 60 and 120 Hz, including steps that end below the floor.
    const vertical = this.swim ? this.vel.y : (startVy + this.vel.y)*.5;
    if (travelX === undefined) {
      travelX = this.vel.x*dt;
      travelZ = this.vel.z*dt;
    }
    const sx=p.x, sz=p.z, steps=Math.max(1,Math.ceil(Math.hypot(travelX,travelZ)/(R*.84)));
    for(let i=0;i<steps;i++) {
      p.x+=travelX/steps; p.z+=travelZ/steps; p.y+=vertical*dt/steps;
      this.w.grid.resolve(p,R,p.y+.35,TALL);
    }
    if(dt>.0001 && this.ground) {
      // Cancel only the blocked component, preserving acceleration along walls.
      const dx = p.x-sx-travelX, dz = p.z-sz-travelZ;
      const correction = Math.hypot(dx,dz);
      if(correction > .00001) {
        l.blocked = true;
        l.curve = this.bend = 0;
        if (braking) skid.active = false;
        this.heading = this.lastIntent = null;  // allow immediate steering away from a wall
        const nx = dx/correction, nz = dz/correction;
        const inward = Math.min(0,this.vel.x*nx + this.vel.z*nz);
        const push = Math.min(0,this.ax*nx + this.az*nz);
        this.vel.x -= inward*nx; this.vel.z -= inward*nz;
        this.ax -= push*nx; this.az -= push*nz;
        this.speed=Math.hypot(this.vel.x,this.vel.z);
      }
    }
    // World pushes (e.g. being pushed out of a parked vehicle) aren't steps.
    // Once the braking heel lands, the slide is not another running step.
    if (!braking || skid.phase<.28)
      l.distance += Math.min(Math.hypot(travelX,travelZ),Math.hypot(p.x-sx,p.z-sz));
    const w2 = this.w.waterAt ? this.w.waterAt(p.x, p.z) : null;
    // over water the floor is the bottom of it (a pool's deck reads as solid ground otherwise)
    const g = w2 ? Math.min(this.w.heightAt(p.x, p.z), w2.bed) : this.w.heightAt(p.x, p.z);
    this.surface = w2 ? "water" : this.w.surfaceAt?.(p.x,p.z) || "stone";
    let contact = 0;
    this.brace = 0;
    if (this.swim && w2 && p.y > g + 0.05) { this.ground = false; }
    else if (p.y <= g + (this.ground ? 0.4 : 0)) {   // stick to the ground and step up curbs
      if (!this.ground && !this.swim && this.vel.y < 0) {
        contact = Math.sqrt(Math.max(0, startVy*startVy + 2*GRAV*(startY-g)));
        if (contact < 2.6 || (w2 && w2.y - w2.bed > SWIM_DEPTH)) contact = 0;
      }
      p.y = g; this.vel.y = Math.max(0, this.vel.y); this.ground = this.vel.y === 0;
      if (this.vel.y > 0) this.ground = false;
    } else this.ground = false;
    if (!this.ground && !w2 && this.vel.y < 0) {
      const time = 2*(p.y-g) / (Math.sqrt(this.vel.y*this.vel.y + 2*GRAV*(p.y-g)) - this.vel.y);
      this.brace = 1 - THREE.MathUtils.smoothstep(time, 0, .19);
    }
    if (contact) {
      this.impactSpeed = contact;
      // animate advances the clock by dt. Start it at minus the time of contact.
      this.landingAge = -Math.min(dt, Math.max(0, (startVy + contact)/GRAV));
      const loss = THREE.MathUtils.clamp((contact - 6)*.065, 0, .48);
      this.vel.x *= 1-loss; this.vel.z *= 1-loss; this.speed *= 1-loss;
    }
    const rise = this.ground && !contact && !this.swim ? p.y-startY : 0;
    const ascent = rise > 0 && rise <= .4 ? rise/Math.max(.001,dt*2.5) : 0;
    this.climb = Math.min(1, this.climb + (ascent-this.climb)*(1-Math.exp(-dt*9)));
    if (!this.swim) this.sprinting = push && this.speed > RUN+.1;
    const effort = this.ground && !this.swim && push ? smooth(this.speed,RUN,SPRINT) : 0;
    this.endurance(dt,effort,held);
    if (this.idles) {
      if (!free || this.busyHands || !this.ground || this.wade || this.blend || this.exhausted) {
        if (this.idles.active) this.idles.cancel();
        this.idles.wait = Math.max(6,this.idles.wait);
      } else this.idles.tick(dt,wl>0,this.speed);
    }
    return contact;
  }
  // swimming, at a wall: if there's dry footing just ahead and not too high, climb up onto it
  climbOut() {
    const p = this.pos, fx = Math.sin(this.yaw), fz = Math.cos(this.yaw), wt = this.w.waterAt(p.x, p.z);
    if (!wt) return false;
    for (const d of [0.9, 1.4, 2.0]) {
      const x = p.x + fx * d, z = p.z + fz * d;
      if (this.w.waterAt(x, z)) continue;
      const h = this.w.heightAt(x, z);
      if (h - wt.y > 2.3 || h < wt.y - 0.3) return false;
      const q = new THREE.Vector3(x, h, z); this.w.grid.resolve(q, R, h + 0.35, TALL);
      if (Math.hypot(q.x - x, q.z - z) > 0.05) continue;   // something in the way up there
      p.set(x, h, z); this.vel.set(fx * 1.2, 0, fz * 1.2); this.swim = false; this.ground = true;
      if (this.onClimb) this.onClimb();
      return true;
    }
    return false;
  }
  rig(scene, { scene: obj, clips, human }) {
    this.graph = human?.moves?.graph;
    if (this.graph) this.graph.travel = this.locomotion;
    if (this.graph?.clips.has("leap")) this.jumpPose = human.moves.jumpPose = new JumpPose(this.graph);
    if (this.graph?.clips.has("phone_draw")) {
      this.idles = human.moves.idles = new PlayerIdle(human.moves);
    }
    this.motion = human ? new Motion(human) : null;
    this.footing = this.motion ? new Footing(this.motion,obj) : null;
    this.model = obj;
    obj.traverse((o) => { if (o.isMesh) { o.castShadow = true; o.frustumCulled = false; } });
    scene.add(obj);
    this.mixer = new THREE.AnimationMixer(obj); this.act = {};
    for (const c of clips) { const a = this.mixer.clipAction(c); a.play(); a.setEffectiveWeight(0); this.act[c.name] = a; }
    this.wt = [1, 0, 0]; this.lastPh = 0;
  }
  // blend idle -> walk -> run by speed, keep the cycles in step, fire footsteps on contacts
  animateRig(dt) {
    const timing = this.timings, l = this.locomotion;
    let clock = timing ? timing.now() : 0;
    const v = this.speed, A = this.act;
    const move = THREE.MathUtils.smoothstep(v, .04, 1.42);
    const run = THREE.MathUtils.smoothstep(v, WALK, RUN);
    const k = 1 - Math.exp(-dt * (move < 1-this.wt[0] ? 15 : 21));
    this.wt[0] += (1-move-this.wt[0])*k;
    this.wt[2] += (run-this.wt[2])*k;
    this.wt[1] = Math.max(0, 1-this.wt[0]-this.wt[2]);
    A.idle.setEffectiveWeight(this.wt[0]); A.walk.setEffectiveWeight(this.wt[1]); A.run.setEffectiveWeight(this.wt[2]);
    const air = this.ground ? 1 : 0.18;
    if (this.graph) {
      // The new pack has measured stride lengths for each of its six gaits.
      this.jumpPose?.update(this,dt);
      const rate = this.jumpPose?.flying ? 1 : air;
      const directional = .2*Math.abs(this.footing.side) + .155*Math.max(0,this.footing.back-1);
      l.scale = this.footing.scale * (1-.15*this.climb-.09*this.bend-.16*Math.abs(l.grade)) * (1-directional);
      l.distance *= rate;
      A.walk.going = v*rate;
    } else if (this.motion) {
      // Match the blended stride length in metres. Hold phase at rest.
      const stride = (1.5 + 1.24*this.wt[2] + .48*THREE.MathUtils.smoothstep(v,RUN,SPRINT))
        * this.motion.height/1.78 * (1-.18*this.climb);
      const cycles = THREE.MathUtils.clamp(v/stride, .72, 1.42 + .91*this.wt[2]);
      syncStride(A, air*cycles*THREE.MathUtils.smoothstep(v,0,.45));
    } else {
      A.walk.timeScale = THREE.MathUtils.clamp(v / 1.45, 0.7, 1.5) * air;
      A.run.timeScale = THREE.MathUtils.clamp(v / 4.8, 0.8, 1.45) * air;
      const dw = A.walk.getClip().duration, dr = A.run.getClip().duration;
      if (this.wt[1] > 0.01 && this.wt[2] > 0.01) A.walk.time = (A.run.time / dr) * dw;
    }
    // Launch and landing can choose a supporting leg. Only a crossing
    // during actual playback is a new footfall.
    const oldPhase = this.graph?.phase;
    this.motion?.restoreClip();
    this.mixer.update(dt);
    this.motion?.saveClip();
    l.distance = 0;
    if (timing) { const now = timing.now(); timing.graph = now-clock; clock = now; }
    const loco = this.wt[2] > this.wt[1] ? A.run : A.walk, ph = (loco.time / loco.getClip().duration) % 1;
    const phase = this.graph ? (this.graph.phase + .23 + .08*this.wt[2]) % 1 : ph;
    this.motion?.pose(this, dt, phase);
    const contact = this.motion ? .23 + .08*this.wt[2] : .02;
    const impact = this.graph
      ? crossed(oldPhase,this.graph.phase,0) || crossed(oldPhase,this.graph.phase,.5)
      : crossed(this.lastPh,phase,contact) || crossed(this.lastPh,phase,contact+.5);
    const footfall = l.skid.active && l.skid.phase>=.28 ? l.skid.step : impact && v>.4;
    if (footfall && this.ground && this.landingAge>.11) this.onStep?.(Math.min(1,Math.max(.24,v/SPRINT)),this.surface);
    this.lastPh = phase;
    if(this.reachDoor && Number.isFinite(this.doorFacing))this.yaw+=ang(this.doorFacing-this.yaw)*(1-Math.exp(-dt*14));
    this.model.position.copy(this.pos);
    // in the water: lie forward into a stroke when moving, upright and treading when still
    if (this.swimLay > 0.01) { this.model.position.y += this.swimLay * 0.85; }
    this.model.rotation.set(this.swimLay * 1.15, this.yaw, this.lean * 0.6, "YXZ");
    if (timing) { const now = timing.now(); timing.pose = now-clock; clock = now; }
    this.footing?.apply(this, dt, phase, this.wt[2]);
    if (timing) timing.feet = timing.now()-clock;
    if (this.over) this.climbPose();
    else if (this.afterPose) { this.model.updateMatrixWorld(true); this.afterPose(dt); }
  }
  animate(dt) {
    // A short compression followed by a slower push back to standing.
    this.landingAge += dt;
    if (!this.ground || this.swim) this.impactSpeed = 0;
    const load = THREE.MathUtils.clamp((this.impactSpeed-2)/10, 0, 1);
    const u = this.landingAge / (.063 + .04*load);
    this.compression = load && u < 10 ? load*u*Math.exp(1-u) : 0;
    this.swimLay = (this.swimLay || 0) + (((this.swim ? (this.speed > 0.4 ? 1 : 0.25) : 0)) - (this.swimLay || 0)) * Math.min(1, dt * 4);
    if (this.mixer) return this.animateRig(dt);
    const F = this.fig, n = Math.min(1, this.speed / SPRINT), moving = this.speed > 0.25;
    const prev = Math.sin(this.phase);
    this.phase += dt * (moving ? 4.2 + this.speed * 1.05 : 0);
    const sw = Math.sin(this.phase), amp = moving ? 0.25 + n * 0.75 : 0;
    if (moving && this.ground && this.landingAge > .11 && Math.sign(prev) !== Math.sign(sw) && this.onStep) this.onStep(n, this.surface);
    const ease = Math.min(1, dt * 14), set = (o, v) => { o.rotation.x += (v - o.rotation.x) * ease; };
    if (!this.ground) {   // airborne: knees up, arms out
      set(F.legL, -0.5); set(F.legR, 0.2); set(F.kneeL, 0.9); set(F.kneeR, 0.4); set(F.armL, -0.6); set(F.armR, -0.3);
    } else {
      const bend = .61*this.compression;
      set(F.legL, sw * amp * 0.85 - bend); set(F.legR, -sw * amp * 0.85 - bend);
      set(F.kneeL, Math.max(0, Math.sin(this.phase + 1.7)) * (0.25 + n * 1.2) + (moving ? 0.05 : 0) + 2*bend);
      set(F.kneeR, Math.max(0, Math.sin(this.phase + 1.7 + Math.PI)) * (0.25 + n * 1.2) + (moving ? 0.05 : 0) + 2*bend);
      set(F.armL, -sw * amp * 0.75); set(F.armR, sw * amp * 0.75);
    }
    set(F.elbowL, -(0.15 + n * 1.1)); set(F.elbowR, -(0.15 + n * 1.1));
    const t = performance.now() / 1000;
    F.torso.rotation.x = 0.03 + n * 0.22 + (moving ? 0 : Math.sin(t * 1.6) * 0.012);
    F.torso.rotation.y = moving ? -sw * 0.12 * amp : 0;
    F.hips.position.y = 0.96 - .18*this.compression - n * 0.05 + (moving ? Math.abs(Math.cos(this.phase)) * (0.03 + n * 0.05) : Math.sin(t * 1.6) * 0.004);
    F.root.position.copy(this.pos); F.root.position.y += this.swimLay * 0.85;
    F.root.rotation.set(this.swimLay * 1.15, this.yaw, this.lean, "YXZ");
  }
}

/* ---------- camera rig ---------- */
const _AX = new THREE.Vector3(1, 0, 0);
const _tmpA = new THREE.Vector3(), _tmpB = new THREE.Vector3(), _tmpC = new THREE.Vector3();
const _sv = new THREE.Vector3(), _sr = new THREE.Vector3(), _su = new THREE.Vector3(), _cOff = new THREE.Vector3(), _cEnd = new THREE.Vector3();
export class CamRig {
  constructor(camera, world, yaw) {
    this.cam = camera; this.w = world; this.yaw = yaw + Math.PI; this.pitch = 0.16; this.dist = 4.3;
    this.pivot = new THREE.Vector3(); this.cur = null; this.fov = 70; this.shake = 0; this.shT = 0; this.kO = new THREE.Vector3(); this.kV = new THREE.Vector3(); this.aim = 0; this.recoil = 0; this.slow = 1; this.car = null; this.idle = 0;
    this.sens = 1; this.invert = false; this.baseFov = 70; this.shakeMul = 1; this.motionBlur = true;   // from the settings
    this.lastDx = 0; this.lastDy = 0;
    // dynamic third-person camera state: smooth arm length, shoulder offset, landing spring, banking roll, look-ahead, post FX
    this.curDist = this.dist; this.curSh = 0.52;
    this.landDip = 0; this.landVel = 0; this._wasGround = true; this._airVy = 0;
    this.roll = 0; this.lookAhead = new THREE.Vector3();
    this.carLead = 0; this.carElast = 0; this.carPrevSp = 0; this.carVibT = 0;
    this.blurVec = new THREE.Vector2(); this.blurRad = 0; this.dynVig = 0;
  }
  // how far along from a to b it's clear: walls, and the roofs, canopies and awnings overhead
  _ray(a, b) { const t = this.w.grid.ray(a, b); return this.w.roofs ? Math.min(t, this.w.roofs.ray(a, b)) : t; }
  // 5-ray frustum cone from safe origin `from` to `to ± camera radius`: prevents near-plane clipping into buildings & alley corners
  _probe(from, to, rx, rz, rad = 0.4) {
    let best = this._ray(from, to);
    const U = rad * 0.65;
    _tmpB.set(to.x + rx * rad, to.y, to.z + rz * rad); best = Math.min(best, this._ray(from, _tmpB));
    _tmpB.set(to.x - rx * rad, to.y, to.z - rz * rad); best = Math.min(best, this._ray(from, _tmpB));
    _tmpB.set(to.x, to.y + U, to.z); best = Math.min(best, this._ray(from, _tmpB));
    _tmpB.set(to.x, to.y - U * 0.85, to.z); best = Math.min(best, this._ray(from, _tmpB));
    return best;
  }
  // a shove from a blast: push the camera along dir (world), it springs back
  kick(dir, amt) { this.kV.addScaledVector(dir, Math.min(6, amt)); }
  update(dt, input, player) {
    const [dx, dy] = input.take(), sens = 0.0022 * this.sens * (1 - this.aim * 0.35) * this.slow;
    this.lastDx = dx; this.lastDy = dy;
    const manualLook = Math.abs(dx) > 0.01 || Math.abs(dy) > 0.01;
    // recoil kicks the view up; the player pulls it back down
    const kick = this.recoil * Math.min(1, dt * 30); this.recoil -= kick;
    const dYawInput = -dx * sens, dPitchInput = dy * sens * (this.invert ? -1 : 1);
    this.yaw += dYawInput;
    this.pitch = THREE.MathUtils.clamp(this.pitch + dPitchInput - kick, -0.45 - this.aim * 0.4, 1.15);
    this.idle = manualLook ? 0 : this.idle + dt;

    // non-fighting follow: mouse ALWAYS wins; gentle drift behind travel direction only after idle grace period
    if (this.car) {
      const c = this.car;
      const sp = Math.hypot(c.vx || 0, c.vz || 0), fSp = c.speed || 0;
      const vh = sp > 3.5 && fSp > 0 ? Math.atan2(c.vx, c.vz) : c.a;
      const head = c.a + ang(vh - c.a) * 0.55;
      // smooth turn-in anticipation: camera leads slightly INTO corners so you see the apex!
      const spK = Math.min(1, sp / 16);
      const rawLead = fSp >= -0.5 ? THREE.MathUtils.clamp(((c.om || 0) * 0.22 + (c.steer || 0) * 0.14) * spK, -0.28, 0.28) : 0;
      this.carLead += (rawLead - this.carLead) * (1 - Math.exp(-dt * 5.5));
      // elastic accel/brake G-force pull-back & tuck-in
      const acc = dt > 0 ? THREE.MathUtils.clamp((fSp - this.carPrevSp) / Math.max(dt, 0.008), -22, 22) : 0;
      this.carPrevSp = fSp;
      const wantElast = THREE.MathUtils.clamp(acc * 0.042, -0.38, 0.62);
      this.carElast += (wantElast - this.carElast) * (1 - Math.exp(-dt * 4.5));
      if (this.idle > 0.6 && sp > 1.5) {
        const ramp = Math.min(1, (this.idle - 0.6) * 1.6);
        const want = head + (fSp < -0.5 ? 0 : Math.PI) + this.carLead;
        this.yaw += ang(want - this.yaw) * Math.min(1, dt * (2.6 + spK * 1.2) * ramp);
        const wantPitch = 0.155 + Math.min(0.045, sp * 0.0014);
        this.pitch += (wantPitch - this.pitch) * Math.min(1, dt * 2.1 * ramp);
      }
      if (sp > 18) this.carVibT += dt * (18 + sp * 0.45);
    } else {
      this.carLead *= 1 - Math.min(1, dt * 8); this.carElast *= 1 - Math.min(1, dt * 8); this.carPrevSp = 0;
      if (this.idle > 1.35 && this.aim < 0.05 && player.speed > 1.3) {
        // on foot: gently arc behind forward/diagonal travel, NEVER spin 180° when walking toward the camera!
        const moveYaw = Math.atan2(player.vel.x, player.vel.z);
        const wantYaw = moveYaw + Math.PI;
        const d = ang(wantYaw - this.yaw);
        if (Math.cos(d) > -0.25) {
          const ramp = Math.min(1, (this.idle - 1.35) * 0.85);
          const spK = Math.min(1, player.speed / SPRINT);
          this.yaw += d * (1 - Math.exp(-dt * (0.65 + 0.75 * spK) * ramp));
        }
        if (this.idle > 1.75) {
          const rampP = Math.min(1, (this.idle - 1.75) * 0.7);
          this.pitch += (0.15 - this.pitch) * (1 - Math.exp(-dt * 0.9 * rampP));
        }
      }
    }

    // shake is trauma: it eases off (fast at first, then gently), and what you see is its square (see below)
    this.shake = Math.max(0, this.shake * Math.exp(-dt * 2.2) - dt * 0.18); this.shT += dt;
    // a blast's shove: a damped spring on the camera's position (overshoots a touch, then settles)
    this.kV.addScaledVector(this.kO, -170 * dt).multiplyScalar(Math.exp(-15 * dt)); this.kO.addScaledVector(this.kV, dt);

    // Keep the camera on the collision root. Only touchdown moves the spring.
    if (!this.car) {
      if (player.swim) { this._airVy = 0; this._wasGround = true; }   // afloat: no landing dip when you climb out
      else if (!player.ground) this._airVy = Math.min(this._airVy, player.vel.y);
      else {
        if (!this._wasGround && this._airVy < -1.8) {
          this.landVel -= Math.min(0.95, Math.max(0.16, -this._airVy * 0.085)) * (this.shakeMul > 0 ? 1 : 0.3);
        }
        this._airVy = 0;
      }
      this._wasGround = player.ground;
      // Integrate the critically damped landing response analytically.
      const decay = Math.exp(-10*dt), slope = this.landVel + 10*this.landDip;
      this.landDip = (this.landDip + slope*dt)*decay;
      this.landVel = (this.landVel - 10*slope*dt)*decay;
    } else {
      this.landDip *= Math.exp(-10*dt); this.landVel = 0; this._wasGround = true;
    }

    // dynamic movement look-ahead & smooth weighted pivot
    const rx = Math.cos(this.yaw), rz = -Math.sin(this.yaw);
    const fx = -Math.sin(this.yaw), fz = -Math.cos(this.yaw);
    const vx = this.car ? (this.car.vx || 0) : player.vel.x, vz = this.car ? (this.car.vz || 0) : player.vel.z;
    const aheadMul = this.car ? 0.055 : (1 - this.aim * 0.85) * 0.065;
    _tmpA.set(THREE.MathUtils.clamp(vx * aheadMul, -1.1, 1.1), 0, THREE.MathUtils.clamp(vz * aheadMul, -1.1, 1.1));
    const forecast = player.locomotion?.trajectory[0];
    if (!this.car && forecast && player.speed > .2 && !player.swim) {
      _tmpB.set(forecast.x-player.pos.x,0,forecast.z-player.pos.z).clampLength(0,1);
      _tmpA.lerp(_tmpB.multiplyScalar(aheadMul/forecast.seconds),.42);
    }
    this.lookAhead.lerp(_tmpA, 1 - Math.exp(-dt * 6));

    // vehicle-scaled pivot height (low & sleek on coupes/sedans, clear over roof on vans/trucks)
    const carH = this.car ? ((this.car.m && this.car.m.cab ? this.car.m.cab.roof * 0.86 : 1.3) + 0.18) : 0;
    const carVib = this.car && this.shakeMul > 0 ? Math.sin(this.carVibT) * Math.min(0.012, Math.max(0, (Math.abs(this.car.speed || 0) - 20) * 0.0005)) : 0;
    const ax = this.car ? this.car.x : player.pos.x;
    let ay = this.car ? (this.car.y || player.pos.y) + carH + carVib : player.pos.y + 1.54 - this.aim * 0.05 + this.landDip;
    // swimming: the pivot rides a little above the waterline so you see the water ahead, not a wall of it
    this.swimK = (this.swimK || 0) + ((!this.car && player.swim ? 1 : 0) - (this.swimK || 0)) * Math.min(1, dt * 3);
    if (this.swimK > 0.01) ay += this.swimK * 0.55;
    // a car gone under: keep watching from the surface
    if (this.car && this.w.waterAt) { const wt = this.w.waterAt(this.car.x, this.car.z); if (wt && ay < wt.y + 0.6) ay = wt.y + 0.6; }
    const az = this.car ? this.car.z : player.pos.z;
    // clamp lookAhead against walls so pushing into a building NEVER pushes the pivot inside the wall!
    _tmpB.set(ax, ay, az);
    const target = _tmpC.set(ax + this.lookAhead.x, ay, az + this.lookAhead.z);
    if (!this.car) {
      const tLA = this._ray(_tmpB, target);
      if (tLA < 1) target.copy(_tmpB).lerp(target, Math.max(0, tLA - 0.18));
    }
    const pivRate = this.aim > 0.05 ? 24 : (this.car ? 20 : 13.5);
    if (!this.cur) {
      this.pivot.copy(target); this.curDist = this.car ? 5.0 : this.dist; this.curSh = this.car ? 0 : (this.bounds ? 0.34 : 0.52);
      this.landDip = 0; this.landVel = 0; this.roll = 0; this.carLead = 0; this.carElast = 0; this.blurVec.set(0, 0); this.blurRad = 0;
    } else {
      this.pivot.lerp(target, 1 - Math.exp(-dt * pivRate));
    }
    if (!this.car && !this.bounds) this.w.grid.resolve(this.pivot, 0.34, this.pivot.y - 0.2, 0.4);

    // centered behind car (with subtle apex look-into-turn shift); alley-aware right-shoulder on foot
    const wallPad = this.bounds ? 0.32 : 0.42;
    const wantSh = this.car ? -this.carLead * 1.65 : ((this.bounds ? 0.32 : 0.52) + this.aim * 0.22);
    let safeSh = wantSh;
    if (!this.car) {
      _tmpB.set(this.pivot.x + rx * (wantSh + wallPad), this.pivot.y, this.pivot.z + rz * (wantSh + wallPad));
      const tsR = this._ray(this.pivot, _tmpB);
      safeSh = tsR < 1 ? Math.max(0, tsR * (wantSh + wallPad) - wallPad) : wantSh;
    }
    this.curSh += (safeSh - this.curSh) * (1 - Math.exp(-dt * (this.car ? 7 : safeSh < this.curSh ? 24 : 6)));
    const look = this.pivot.clone().add(new THREE.Vector3(rx * this.curSh, 0, rz * this.curSh));
    // extra safety: verify pivot->look is never obstructed & resolve outside exterior walls
    const ts = this._ray(this.pivot, look);
    if (ts < 1) look.copy(this.pivot).lerp(look, Math.max(0, ts - 0.16));
    if (!this.car && !this.bounds) this.w.grid.resolve(look, 0.32, look.y - 0.2, 0.4);

    const cp = Math.cos(this.pitch);
    const back = new THREE.Vector3(Math.sin(this.yaw) * cp, Math.sin(this.pitch), Math.cos(this.yaw) * cp);
    const carBaseDist = this.car ? 3.85 + (this.car.m ? this.car.m.L * 0.24 : 1.1) : 0;
    const idealDist = this.car
      ? Math.max(4.1, carBaseDist + Math.min(1.05, Math.abs(this.car.speed || 0) * 0.028) + this.carElast)
      : THREE.MathUtils.lerp((this.bounds ? Math.min(this.dist, 2.95) : this.dist) + (player.sprinting ? 0.45 : 0), 1.72, this.aim);
    const wantPos = look.clone().addScaledVector(back, idealDist);

    // 5-ray cone probe + asymmetric distance smoothing (fast pull-in, gentle ease-out = ZERO alley strobing!)
    const tHit = this._probe(look, wantPos, rx, rz, wallPad);
    const clearDist = tHit < 1 ? Math.max(0.14, tHit * idealDist - wallPad) : idealDist;
    if (clearDist < this.curDist) {
      this.curDist += (clearDist - this.curDist) * (1 - Math.exp(-dt * 28));
      // hard cap so camera never penetrates a wall even for a single frame
      if (tHit < 1) this.curDist = Math.min(this.curDist, Math.max(0.14, tHit * idealDist - wallPad * 0.85));
    } else {
      this.curDist += (clearDist - this.curDist) * (1 - Math.exp(-dt * 5.2));
    }
    const pos = look.clone().addScaledVector(back, this.curDist);
    // sphere-radius wall resolve so grazing building corners or pushing against walls NEVER clips the near plane
    this.w.grid.resolve(pos, wallPad, pos.y - 0.18, 0.36);
    pos.y = Math.max(pos.y, this.w.heightAt(pos.x, pos.z) + 0.32);
    if (this.bounds) {
      const b = this.bounds;
      pos.x = Math.max(b.x0, Math.min(b.x1, pos.x));
      pos.z = Math.max(b.z0, Math.min(b.z1, pos.z));
      pos.y = Math.min(pos.y, b.y1);
    }
    if (!this.cur) {
      this.cur = pos.clone(); this._co = null;
    } else if (this.car) {
      // at the wheel: ease the camera's offset from the look point, not its place in the world. A world-space ease trails
      // a metre or more behind at speed, so every lamp post or parked car crossing the sight line snapped it forward by
      // that much: the steady little stutter while driving. The offset only lags the turning, so a snap is tiny
      _cOff.copy(pos).sub(look);
      if (!this._co) this._co = _cOff.clone();
      const cut = tHit < 1 || this._ray(look, _cEnd.copy(look).add(this._co)) < 0.99;
      if (cut) this._co.copy(_cOff); else this._co.lerp(_cOff, 1 - Math.exp(-dt * 22));
      this.cur.copy(look).add(this._co);
    } else {
      this._co = null;
      // If wall-blocked or if lerping from old position would cut through a wall corner, snap cleanly to safe `pos`
      const cutWall = tHit < 1 || this._ray(look, this.cur) < 0.99 || this._ray(this.cur, pos) < 0.99;
      if (cutWall) this.cur.copy(pos);
      else this.cur.lerp(pos, 1 - Math.exp(-dt * 22));
    }
    // final post-lerp guarantee: camera can NEVER sit inside an exterior building
    this.w.grid.resolve(this.cur, wallPad, this.cur.y - 0.18, 0.36);
    if (this.bounds) {
      const b = this.bounds;
      this.cur.x = Math.max(b.x0, Math.min(b.x1, this.cur.x));
      this.cur.z = Math.max(b.z0, Math.min(b.z1, this.cur.z));
      this.cur.y = Math.min(this.cur.y, b.y1);
    }
    this.cam.position.copy(this.cur);

    // smooth shake: layered sine noise (no frame-to-frame jitter), on the camera's own right/up, plus a little roll and pitch
    let shR = 0, shP = 0;
    if (this.shakeMul > 0 && (this.shake > 0.001 || this.kO.lengthSq() > 1e-6)) {
      const a = Math.min(1.6, this.shake), amp = a * (0.45 + 0.55 * a) * this.shakeMul, t = this.shT;
      const n = (f, s) => Math.sin(t * f + s) * 0.55 + Math.sin(t * f * 1.73 + s * 2.1) * 0.3 + Math.sin(t * f * 2.91 + s * 3.7) * 0.15;
      const fq = 11 + a * 6;   // big shakes rattle faster
      const fwd = _sv.copy(look).sub(this.cam.position).normalize(), right = _sr.crossVectors(fwd, _su.set(0, 1, 0)).normalize(), upv = _su.crossVectors(right, fwd);
      this.cam.position.addScaledVector(right, n(fq, 0.3) * amp * 0.11).addScaledVector(upv, n(fq * 1.1, 1.7) * amp * 0.09).addScaledVector(this.kO, this.shakeMul);
      shR = n(fq * 0.8, 4.1) * amp * 0.022; shP = n(fq * 0.9, 2.6) * amp * 0.012;
      if (!this.bounds) this.w.grid.resolve(this.cam.position, wallPad * 0.85, this.cam.position.y - 0.18, 0.36);
    }
    // never under the water's surface: the sea and pools are only drawn from above
    if (this.w.waterAt) { const wt = this.w.waterAt(this.cam.position.x, this.cam.position.z); if (wt && this.cam.position.y < wt.y + 0.3) this.cam.position.y = wt.y + 0.3; }
    this.cam.lookAt(look);
    if (shP) this.cam.rotateX(shP);
    if (shR) this.cam.rotateZ(shR);

    // subtle dynamic banking roll on strafe/turns/cornering (zeroed while aiming)
    const latSpeed = vx * rx + vz * rz;
    const wantRoll = this.aim > 0.1 || this.shakeMul === 0 ? 0
      : this.car ? THREE.MathUtils.clamp(((this.car.om || 0) * 0.014 + (this.car.steer || 0) * 0.015) * Math.min(1, Math.abs(this.car.speed || 0) / 12), -0.028, 0.028)
      : THREE.MathUtils.clamp(-latSpeed * 0.0028 + dYawInput * 0.08, -0.02, 0.02);
    this.roll += (wantRoll - this.roll) * (1 - Math.exp(-dt * 8));
    if (Math.abs(this.roll) > 1e-4) this.cam.rotateZ(this.roll);

    // dynamic FOV breathing (sprint, high-speed driving, aiming)
    const F0 = this.baseFov;
    const speedFov = this.car ? Math.min(11, Math.abs(this.car.speed) * 0.35) : (player.sprinting ? 5.5 : (player.speed > 1 ? 1.5 : 0));
    const targetFov = THREE.MathUtils.lerp(F0 + speedFov, F0 - 18, this.aim);
    this.fov += (targetFov - this.fov) * Math.min(1, dt * (this.aim > 0.05 ? 10 : 4.5));
    if (Math.abs(this.cam.fov - this.fov) > 0.01) { this.cam.fov = this.fov; this.cam.updateProjectionMatrix(); }

    // subtle dynamic vignette boost (sprint / high-speed / aiming)
    const wantVig = this.aim * 0.09 + (this.car ? Math.min(0.08, Math.max(0, (Math.abs(this.car.speed) - 16) * 0.003)) : (player.sprinting ? 0.055 : 0));
    this.dynVig += (wantVig - this.dynVig) * (1 - Math.exp(-dt * 6));

    // toggleable slight motion blur (balanced directional on fast turns + light peripheral radial at high speed)
    if (this.motionBlur && dt > 0) {
      const bx = THREE.MathUtils.clamp(-dYawInput * 0.11, -0.0072, 0.0072);
      const by = THREE.MathUtils.clamp(dPitchInput * 0.09, -0.0058, 0.0058);
      const mbK = 1 - Math.exp(-dt * 20);
      this.blurVec.x += (bx - this.blurVec.x) * mbK;
      this.blurVec.y += (by - this.blurVec.y) * mbK;
      const fwdSpeed = Math.max(0, vx * fx + vz * fz);
      const wantRad = this.car ? THREE.MathUtils.clamp((Math.abs(this.car.speed) - 14) * 0.00034, 0, 0.0085)
        : (player.sprinting && fwdSpeed > 3.2 ? 0.0036 : 0);
      this.blurRad += (wantRad - this.blurRad) * (1 - Math.exp(-dt * 8));
    } else {
      const mbOff = 1 - Math.exp(-dt * 18);
      this.blurVec.multiplyScalar(1 - mbOff);
      this.blurRad *= 1 - mbOff;
    }
    if (this.blurVec.lengthSq() < 2.5e-7) this.blurVec.set(0, 0);
    if (this.blurRad < 0.0004) this.blurRad = 0;
  }
}
