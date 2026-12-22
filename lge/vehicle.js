/* LGE four-wheel dynamics. A rigid body on the ground plane (x, z, heading a, velocity vx/vz, yaw rate om)
   on four tyres, each one simulated on its own. The aim is the middle ground between a sim and an arcade racer: the
   forces are real, and on top of them sits a light layer of driver aids so it stays fun on a keyboard.

   The physical layer:
   - Four tyres, each with its own load: the weight moves front/back under throttle and brakes and side to side in
     corners (split front/rear by each model's anti-roll balance), plus a little downforce on the fast ones. Grip is
     load-sensitive (a tyre that's overloaded gives less per kilo), so how the weight moves sets the balance: lift
     mid-corner and the nose tucks in, floor it and the tail steps out.
   - Lateral force from the slip angle on a magic-formula curve, longitudinal from the drive and the brakes, the two
     sharing one friction ellipse. A tyre past its limit slides (wheelspin, a locked wheel) and loses side grip.
   - Drivetrain: rear-, front- or all-wheel drive per model, a limited-slip diff on the sporty ones, a torque curve
     through a five-speed automatic that holds its gear while you're sideways, kicks down when you floor it, and
     bounces off the limiter.
   - Brakes: the pedal builds pressure over a moment, force is shared by the load on each wheel (EBD), and ABS keeps
     each wheel just under lock (the rears further under), so a car stopped hard stays straight and still steers. The
     handbrake locks the rears: sliding rubber, force against the way the contact patch moves.
   - Suspension: per-model ride frequency and damping; pitch, roll and heave on springs, kicked by kerbs and bumps
     under each wheel (which also unload that tyre for a moment, so a kerb mid-corner unsettles the car).

   The arcade layer (strength per model):
   - Stability (ESC): trims yaw rate back toward what the steering asks for when the car over-rotates and you're not
     trying to slide it. Strong on the van, nearly off on the Barracuda.
   - Drift assist: once a slide is on (handbrake flick, power-over, a lift-off snap), it holds the angle the throttle
     asks for, damps the swing so it doesn't snap back or spin, and gives back some of the speed sideways rubber
     scrubs off. Steering into the slide tightens it, counter-steer straightens it out.

   Frame: +z forward, +x the car's left (the driver's side), a turns +z toward +x. Steer > 0 turns left.
   The contact point at local (x, z) moves at lateral v + om*z, longitudinal u - om*x. */

export const G = 9.81;
const RATIOS = [3.3, 2.05, 1.45, 1.08, 0.85], REV_RATIO = 3.1, IDLE = 850, REDLINE = 6500, UP = 5900, DOWN = 2600;
const B_F = 13.5, B_R = 14.8, C_LAT = 1.42, CRR = 0.013;   // the rear tyres slightly stiffer: crisp turn-in with stable road-car balance
const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a));

/* how each model drives. drive: rwd|fwd|awd; tcs: traction control (0 off .. 1 strong); esc: stability aid; drift:
   how much the drift assist helps; rd: front share of roll stiffness (higher = more understeer); lsd: diff lock;
   down: downforce coefficient; fz: ride frequency (Hz); zeta: damping ratio; wbBias: CG offset forward of wheelbase
   centre (fraction of L); izScale: yaw inertia multiplier; hLatScale: effective lateral lever arm / roll-centre factor;
   latScale: lateral grip ellipse scale; maxRoll: soft visual roll limit (rad). A model's phys.handling overrides these. */
const HANDLING = {
  marlin:    { drive: "rwd", tcs: 0.7, esc: 0.6, drift: 0.65, rd: 0.55, lsd: 0.25, down: 0, fz: 1.35, zeta: 0.45, wbBias: 0.05, izScale: 0.94, hLatScale: 0.66, latScale: 1.04, maxRoll: 0.18 },
  cab:       { drive: "rwd", tcs: 0.75, esc: 0.65, drift: 0.55, rd: 0.56, lsd: 0.15, down: 0, fz: 1.3, zeta: 0.42, wbBias: 0.05, izScale: 0.95, hLatScale: 0.66, latScale: 1.02, maxRoll: 0.18 },
  cruiser:   { drive: "rwd", tcs: 0.5, esc: 0.55, drift: 0.75, rd: 0.53, lsd: 0.45, down: 0.05, fz: 1.55, zeta: 0.5, wbBias: 0.04, izScale: 0.9, hLatScale: 0.62, latScale: 1.08, maxRoll: 0.16 },
  skiff:     { drive: "fwd", tcs: 0.6, esc: 0.55, drift: 0.55, rd: 0.49, lsd: 0, down: 0, fz: 1.5, zeta: 0.45, wbBias: 0.09, izScale: 0.85, hLatScale: 0.64, latScale: 1.02, maxRoll: 0.17 },
  heron:     { drive: "fwd", tcs: 0.7, esc: 0.7, drift: 0.45, rd: 0.54, lsd: 0, down: 0, fz: 1.3, zeta: 0.42, wbBias: 0.03, izScale: 0.96, hLatScale: 0.66, latScale: 1.0, maxRoll: 0.18 },
  tarpon:    { drive: "rwd", tcs: 0.55, esc: 0.58, drift: 0.68, rd: 0.56, lsd: 0.35, down: 0, fz: 1.25, zeta: 0.44, wbBias: 0.08, izScale: 1.05, hLatScale: 0.62, latScale: 0.92, maxRoll: 0.21 },
  barracuda: { drive: "rwd", tcs: 0, esc: 0.25, drift: 1, rd: 0.48, lsd: 0.7, down: 0.35, fz: 1.8, zeta: 0.55, wbBias: -0.01, izScale: 0.86, hLatScale: 0.58, latScale: 1.1, maxRoll: 0.14 },
  pelican:   { drive: "rwd", tcs: 0.9, esc: 0.85, drift: 0.3, rd: 0.6, lsd: 0, down: 0, fz: 1.22, zeta: 0.46, wbBias: 0.06, izScale: 1.14, hLatScale: 0.58, latScale: 0.88, maxRoll: 0.22 },
  swat:      { drive: "awd", tcs: 0.8, esc: 0.82, drift: 0.4, rd: 0.59, lsd: 0.5, down: 0, fz: 1.32, zeta: 0.48, wbBias: 0.06, izScale: 1.14, hLatScale: 0.58, latScale: 0.9, maxRoll: 0.22 }
};

// everything derived from a model, once
const SPEC = new WeakMap();
export function spec(m) {
  let s = SPEC.get(m); if (s) return s;
  const p = m.phys, mass = p.mass, L = m.axle[0] - m.axle[1];
  const hd = Object.assign({}, HANDLING[m.id] || HANDLING.marlin, p.handling || {});
  const wbBias = hd.wbBias ?? 0.06, izScale = hd.izScale ?? 0.95;
  const hLatScale = hd.hLatScale ?? 0.66, latScale = hd.latScale ?? 1.04, maxRoll = hd.maxRoll ?? 0.18;
  const cz = (m.axle[0] + m.axle[1]) / 2 + wbBias * L;
  const af = m.axle[0] - cz, br = cz - m.axle[1], R = m.wheelR, P = p.power * 1000;
  // final drive: top speed at a little under the redline in top gear
  const final = (6100 * 2 * Math.PI / 60) * R / (p.top * RATIOS[RATIOS.length - 1]);
  // drag: at top speed, the power that reaches the road all goes into drag and rolling
  const kd = Math.max(0.15, (P * 0.86 - CRR * mass * G * p.top) / (p.top ** 3));
  // peak torque: the power at 5600 rpm on the curve below
  const tq = P / (5600 * 2 * Math.PI / 60) / curve(5600);
  const fz = hd.fz * 1.3, zeta = Math.max(0.58, hd.zeta * 1.25);   // firmer than they were: less float, quicker to settle
  const soft = (1.35 / fz) ** 2;   // softer springs, more lean
  s = { mass, L, cz, af, br, R, final, kd, tq, fwd: hd.drive === "fwd", drive: hd.drive,
    h: p.cg, hLat: p.cg * hLatScale, hLatScale, latScale, maxRoll,
    Iz: mass * ((m.L ** 2) + (m.W ** 2)) / 12 * izScale,
    mu: 1.42 * p.grip, brake: p.brake, hw: m.W / 2, hl: m.L / 2, track: m.track,
    tcs: hd.tcs, esc: hd.esc, driftA: hd.drift, rd: hd.rd, lsd: hd.lsd, down: hd.down * kd, fz, zeta,
    pitchK: 0.0058 * (p.cg / 0.52) * soft, rollK: 0.009 * (p.cg / 0.52) * soft,
    // the wheels: FL, FR, RL, RR at (x, z), and the share of drive each axle takes
    wx: [m.track / 2, -m.track / 2, m.track / 2, -m.track / 2], wz: [af, af, -br, -br],
    dF: hd.drive === "fwd" ? 1 : hd.drive === "awd" ? 0.4 : 0 };
  SPEC.set(m, s); return s;
}
/* the garage's tune on one car (c.mods.engine / brakes / tyres, 0..3; lower, 0..2): a copy of the model's spec with
   more torque, stronger brakes, more grip, and lowered CG height. Stock (or no mods) puts the shared spec back */
// suspension firmness (c.mods.firm): 0 stock, 1 soft, 2 sport, 3 race. Spring rate, damping, and the lean that follows
export const FIRM = [{ f: 1, z: 1 }, { f: 0.8, z: 0.88 }, { f: 1.2, z: 1.12 }, { f: 1.42, z: 1.25 }];
export function tune(c) {
  const base = spec(c.m), d = c.mods || {}, e = d.engine | 0, b = d.brakes | 0, t = d.tyres | 0;
  const lo = clamp(d.lower | 0, 0, 2), fm = FIRM[d.firm | 0] || FIRM[0];
  if (!e && !b && !t && !lo && fm === FIRM[0]) { c.S = base; return; }
  const k = 1 / (fm.f * fm.f);
  const h = Math.max(0.34, base.h - 0.035 * lo), hRatio = h / base.h, hLat = h * base.hLatScale;
  c.S = Object.assign({}, base, { tq: base.tq * (1 + 0.11 * e), kd: base.kd * (1 - 0.03 * e), brake: base.brake * (1 + 0.14 * b), mu: base.mu * (1 + 0.045 * t),
    h, hLat, fz: base.fz * fm.f, zeta: base.zeta * fm.z, rollK: base.rollK * k * hRatio, pitchK: base.pitchK * k * hRatio, tune: true });
}
function curve(rpm) { const x = (rpm - 4300) / 4300; return Math.max(0.35, 1 - 0.5 * x * x); }
// the magic formula (lateral): 0 at no slip, peak near 0.14 rad, settling a little below it as the tyre slides
const mf = (a, B) => Math.sin(C_LAT * Math.atan(B * a - 0.6 * (B * a - Math.atan(B * a))));

export function initPhys(c, m) {
  c.m = m; c.S = spec(m);
  Object.assign(c, { vx: c.vx || 0, vz: c.vz || 0, om: c.om || 0, vy: 0, travel: new Float64Array(4), support: new Float64Array(4).fill(1), shiftTime: 0, gear: 1, rpm: IDLE, shift: 0, slipF: 0, slipR: 0, spinR: 0, riseT: 0, airT: 0,
    pitch: 0, pv: 0, roll: c.roll || 0, rv: 0, heave: 0, hv: 0, gp: 0, gr: 0, axF: 0, ayF: 0, wheelRot: 0, steer: c.steer || 0, rest: 0,
    bp: 0, drift: 0, abs: 0, limiter: 0, psi: null, ayS: 0, tip: 0, tipV: 0, lifted: 0,
    wheelPhase: new Float64Array(4), wheelOmega: new Float64Array(4), patchSlip: new Float64Array(4), burnT: 0, launchT: 0, spin: [0, 0, 0, 0], bump: [0, 0, 0, 0], load: [0, 0, 0, 0] });
  c.wyP = null; c.gy = c.y || 0; c.y = c.y || 0;
}
// forward speed (signed) from the velocity
export const fwdSpeed = (c) => c.vx * Math.sin(c.a) + c.vz * Math.cos(c.a);

/* one step of the full model. ctl: { thr 0..1, brk 0..1, steer (rad, + left), hand bool, rev bool (wants reverse),
   want -1..1 (the driver's raw steering intent, optional), park bool }
   env: { surface(x, z) -> grip multiplier, wetness 0..1, wheelGrip?: [FL,FR,RL,RR] overrides surface } */
const _Fz = [0, 0, 0, 0];
export function step(c, ctl, h, env) {
  const S = c.S, sn = Math.sin(c.a), cs = Math.cos(c.a);
  if (!c.spin) { c.spin = [0, 0, 0, 0]; c.bump = c.bump || [0, 0, 0, 0]; c.load = [0, 0, 0, 0]; c.bp = 0; c.drift = 0; }
  if (!c.wheelPhase) {
    c.wheelPhase = new Float64Array(4);
    c.wheelOmega = new Float64Array(4);
    c.patchSlip = new Float64Array(4);
  }
  // velocity in the car's frame: u forward, v toward +x (left)
  let u = c.vx * sn + c.vz * cs, v = c.vx * cs - c.vz * sn;
  const sp = Math.sqrt(u * u + v * v), air = c.airT > 0, wet = 1 - 0.22 * (env.wetness || 0);
  const baseMu = S.mu * wet * (c.flats ? 0.55 : 1) * (0.55 + 0.45 * Math.min(1, (c.health ?? 100) / 25));
  // Driver aids target the mean friction, but ABS, wheelspin and sliding
  // all act on the individual contact patch, including a locked rear axle.
  const grip = env.wheelGrip, lifted = air ? 15 : c.lifted || 0;
  const hanging = c.lifted ? 31-Math.clz32(c.lifted) : -1;
  let mu = baseMu;
  if (grip) {
    const total = grip[0]+grip[1]+grip[2]+grip[3];
    mu *= hanging < 0 ? total*.25 : (total-grip[hanging])/3;
  } else if (env.surface) mu *= env.surface(c.x,c.z);
  // brake pressure builds (a fraction of a second to full) and lets go faster
  const brk = ctl.brk || 0;
  c.bp += clamp(brk - c.bp, -h * 14, h * 7);
  // body slip angle and the rate the velocity itself is turning
  const beta = sp > 3 && u > 0.5 ? Math.atan2(v, u) : 0;
  const psi = Math.atan2(c.vx, c.vz), omVel = c.psi == null || sp < 1 ? c.om : wrap(psi - c.psi) / h; c.psi = psi;

  /* ---- the loads on the four wheels ---- */
  const W = S.mass * G, down = S.down * u * u;
  const dz = clamp(S.mass * c.axF * S.h / S.L, -0.32 * W, 0.32 * W);
  const axFr = Math.max(0.1 * W, W * S.br / S.L - dz + down * 0.45), axRe = Math.max(0.1 * W, W * S.af / S.L + dz + down * 0.55);
  const dl = clamp(S.mass * c.ayF * (S.hLat || S.h) / S.track, -0.9 * (axFr + axRe) / 2, 0.9 * (axFr + axRe) / 2);   // to the right (−x) when turning left
  _Fz[0] = axFr / 2 - dl * S.rd; _Fz[1] = axFr / 2 + dl * S.rd; _Fz[2] = axRe / 2 - dl * (1 - S.rd); _Fz[3] = axRe / 2 + dl * (1 - S.rd);
  // A tyre out of reach rests on neither the road nor a virtual bump
  // stop. Shift its share to the two adjacent corners, unloading the
  // diagonal until the body is balancing on those two wheels.
  if (c.lifted && !air) {
    const i = hanging, missing = Math.max(0, _Fz[i]);
    const transfer = Math.min(Math.max(0, _Fz[i^3]-.025*W), missing);
    _Fz[i^3] -= transfer;
    _Fz[i^1] += (missing+transfer)*.5;
    _Fz[i^2] += (missing+transfer)*.5;
  }
  let sumFz = 0;
  for (let i = 0; i < 4; i++) {
    _Fz[i] = lifted & (1 << i) ? 0 :
      Math.max(0.025 * W, _Fz[i]) * (c.support ? c.support[i] : 1) * (1 - 0.20 * (c.bump[i] || 0));
    sumFz += _Fz[i];
    c.load[i] = _Fz[i] / (W / 4);
  }

  /* ---- what the driver asks of the wheels ---- */
  const drive = engine(c, ctl, u, h);
  // engine braking off the throttle, through the driven wheels
  let eb = 0;
  if (!ctl.thr && c.gear > 0 && Math.abs(u) > 0.8 && !air) eb = -Math.sign(u) * W * (c.stalled ? 0.025 : 0.04 + 0.035 * Math.min(1, (c.rpm - IDLE) / 4000));
  const Breq = c.bp * W * 1.12 * S.brake;
  const locked = !!ctl.hand && sp > 0.6;
  /* a burnout: brake and throttle together at a crawl. The axle that drives (the front on a front-driver, the rear on
     the rest) spins in place, the other is held on the brakes, and the steering swings the car round on the held axle.
     Let go of the brake with the throttle still in and it launches (no traction control for a moment) */
  const burn = !!ctl.burn && !air && sp < 7;
  if (burn) c.burnT += h; else { if (c.burnT > 0.3 && (ctl.thr || 0) > 0.4) c.launchT = 0.9; c.burnT = 0; }
  if (c.launchT > 0) c.launchT -= h;

  let Fx = 0, Fz = 0, tau = 0, absOn = 0, spinMax = 0, slipF = 0, slipR = 0;
  // rolling resistance and the air
  if (!air) Fz -= CRR * W * clamp(u / 0.6, -1, 1);
  Fz -= S.kd * u * Math.abs(u); Fx += -S.kd * v * Math.abs(v) * 2;
  if (!air) {
    const d = ctl.steer, sd = Math.sin(d), cd = Math.cos(d);
    // Ackermann geometry. The inside wheel follows a smaller circle.
    const offset = sd * S.track / (2 * S.L);
    // the diff: open, each side gets half; the lock moves torque off a spinning wheel to the one that grips
    const cut = 1 - (c.escCut || 0), dRear = (1 - S.dF) * (drive * cut + eb), dFront = S.dF * (drive * cut + eb);
    const latMulR = 1 - 0.16 * c.drift * (ctl.thr || 0) * S.driftA;   // a held slide stays held on the throttle
    for (let i = 0; i < 4; i++) {
      const front = i < 2, x = S.wx[i], z = S.wz[i], bw = burn && front === S.fwd;
      if (lifted & (1 << i)) continue;
      const longitudinal = cd - (i === 0 ? offset : -offset);
      const inv = front && sd ? 1 / Math.sqrt(longitudinal * longitudinal + sd * sd) : 1;
      const s_ = front ? sd * inv : 0, c_ = front ? longitudinal * inv : 1;
      const patchMu = grip ? baseMu * grip[i] : mu;
      const Fzi = _Fz[i], mi = S.mass * Fzi / sumFz;
      // the contact patch's velocity, in the wheel's own frame
      const vl = v + c.om * z, vu = u - c.om * x, wl = vl * c_ - vu * s_, wf = vu * c_ + vl * s_;
      let fl, ff;
      c.wheelOmega[i] = wf / S.R;
      if (!front && locked) {
        // locked: sliding rubber, against the way the patch is moving
        const ss = Math.sqrt(wl * wl + wf * wf), k = Math.min(patchMu * 0.82 * Fzi, mi * ss / h) / Math.max(ss, 0.05);
        fl = -wl * k; ff = -wf * k; slipR = 1; c.spin[i] = 0;
        c.patchSlip[i] = 1;
        c.wheelOmega[i] = 0;
      } else {
        const dLoad = Fzi / (W * 0.25) - 1;
        const loadEff = clamp(1 - 0.14 * dLoad - 0.035 * dLoad * dLoad, 0.62, 1.12);
        const muI = patchMu * loadEff * (front ? 1.03 : 1.05);
        const cap = Math.max(1, muI * Fzi);
        // drive to this wheel (half the axle; the diff shifts some to the side with more grip)
        const ax = front ? dFront : dRear, other = _Fz[i ^ 1];
        let dr = ax / 2;
        if (ax !== 0 && Fzi + other > 0) { const bias = (Fzi - other) / (Fzi + other); dr *= 1 + bias * S.lsd; }
        // traction control: keeps the driven wheel under the limit (and off it, once the car's sliding)
        if (dr > 0 && S.tcs > 0 && !bw && !(c.launchT > 0)) {
          let lim = cap * (1 - 0.22 * S.tcs);
          const slideA = Math.abs(beta) > 0.1 ? 1 - S.tcs * 0.55 * (1 - c.drift * 0.6) : 1;
          dr = Math.min(dr, lim * slideA + cap * 0.05);
        }
        // wheelspin past the limit
        const spinning = bw || (Math.abs(dr) > cap * 0.98 && Math.abs(wf) < 32 && dr * wf >= -0.5);
        c.spin[i] = spinning ? Math.min(1, c.spin[i] + h * (bw ? 8 : 5)) : Math.max(0, c.spin[i] - h * 3);
        if (c.spin[i] > spinMax) spinMax = c.spin[i];
        // brakes: shared by load (EBD), ABS backs off front brake pressure when steered so the nose still turns
        let bq = 0, cycling = false;
        const absK = front ? Math.max(0.35, 0.9 - 0.72 * Math.abs(sd)) : 0.78;
        if (Breq > 0 && Math.abs(wf) > 0.02 && !bw) {
          bq = Breq * Fzi / sumFz;
          if (bq > cap * absK) { bq = cap * absK; absOn = 1; cycling = true; }
          bq = Math.min(bq, mi * Math.abs(wf) / h);
        }
        ff = clamp(dr - Math.sign(wf) * bq, -cap, cap);
        // keep engine braking from pushing a braking wheel past the ABS limit
        if (bq > 0 && ff * wf < 0 && Math.abs(ff) > cap * absK) { ff = -Math.sign(wf) * cap * absK; absOn = 1; cycling = true; }
        const a = Math.atan2(wl, Math.max(Math.abs(wf), 0.2));
        c.patchSlip[i] = Math.max(Math.abs(a), cycling ? .25 : 0);
        if (spinning) c.wheelOmega[i] += Math.sign(dr || 1) * 30 * c.spin[i];
        else if (bq > 0) c.wheelOmega[i] *= 1 - .12 * bq / cap;
        const rollTotal = Math.abs(c.roll || 0) + Math.abs(c.tip || 0);
        const rollFade = 1 - clamp((rollTotal - 0.15) / 0.22, 0, 0.30);
        const capLat = cap * (S.latScale || 1.04) * rollFade;
        fl = -capLat * mf(a, front ? B_F : B_R) * (front ? 1 : latMulR);
        if (bw) { ff = cap * 0.18 * (ctl.thr || 0); fl *= 0.3; }   // burning rubber: little push, little side grip
        else if (spinning) {
          ff = Math.sign(ff) * cap * (0.9 - 0.08 * c.spin[i]);
          fl *= Math.sqrt(Math.max(0, 1 - (ff / cap) ** 2)) * 0.8;
        } else {
          // shared friction ellipse: braking and steering split available grip instead of braking starving lateral force
          const longitudinalUse = ff / cap, lateralUse = fl / capLat;
          const e2 = longitudinalUse * longitudinalUse + lateralUse * lateralUse;
          if (e2 > 1) { const scale = 1 / Math.sqrt(e2); ff *= scale; fl *= scale; }
        }
        // never more than it takes to stop the patch sliding this step (no jitter when slow)
        const lim = mi * Math.abs(wl) / h; fl = clamp(fl, -lim, lim);
        if (front) slipF = Math.max(slipF, Math.abs(a)); else slipR = Math.max(slipR, Math.abs(a));
      }
      // into the car's frame
      const fx = ff * s_ + fl * c_, fz = ff * c_ - fl * s_;
      Fx += fx; Fz += fz; tau += z * fx - x * fz;
    }
  }

  /* ---- the driver aids ---- */
  if (air || u <= 3) c.escCut = 0;
  if (!air && u > 3) {
    const want = ctl.want || 0, thr = ctl.thr || 0;
    // drift state: on with a handbrake flick or once the tail is properly out under power; off once it's straight
    const into = want !== 0 && Math.sign(want) === -Math.sign(beta);
    const trig = (locked && sp > 7 && Math.abs(ctl.steer) > 0.04) || (c.drift > 0.05 && Math.abs(beta) > 0.14 && c.bp < 0.3) ||
      (Math.abs(beta) > 0.2 + 0.3 * S.esc && sp > 7 && thr > 0.3 && c.bp < 0.3);
    c.drift = trig ? Math.min(1, c.drift + h * 5) : Math.max(0, c.drift - h * (Math.abs(beta) < 0.12 ? 2.4 : c.bp > 0.3 ? 2 : 0.7));
    // stability: trim over-rotation back toward what the steering asks (strong under hard braking)
    const rT0 = u * Math.tan(ctl.steer) / S.L / (1 + 0.0005 * u * u), rMax = mu * G / Math.max(u, 1) * 1.18, rT = clamp(rT0, -rMax, rMax);
    const err = c.om - rT, over = err * (Math.sign(rT) || Math.sign(c.om)) > 0 || Math.sign(beta) === Math.sign(err) * -1;
    const escK = (S.esc + 0.55 * c.bp) * (1 - c.drift) * Math.min(1, sp / 8);
    if (over) tau += -escK * S.Iz * err * 4.5;
    else tau += -S.Iz * (0.14 + 0.2 * S.esc) * (1 - c.drift) * Math.min(1, sp / 12) * err;
    // and it takes the power away while the car's over-rotating
    const cutT = over && thr > 0 ? clamp(escK * Math.abs(err) * 2.5 + escK * Math.max(0, Math.abs(beta) - 0.08) * 3, 0, 0.85) : 0;
    c.escCut = (c.escCut || 0) + (cutT - (c.escCut || 0)) * Math.min(1, h * 15);
    // drift assist: hold the angle the throttle asks for, damp the swing
    if (c.drift > 0.02) {
      const k = c.drift * S.driftA, sgn = Math.sign(beta) || -Math.sign(ctl.steer) || 1;
      const mag = clamp(0.24 + 0.26 * thr + (into ? 0.1 : 0) - (want !== 0 && !into ? 0.24 : 0) - 0.2 * c.bp, 0.05, 0.75);
      const bd = sgn * mag, dbeta = omVel - c.om;
      tau += -S.Iz * k * (8 * (bd - beta) - 3.2 * dbeta);
      // past ~60 degrees: pull it back hard (a spin is still possible on the cars with less help)
      if (Math.abs(beta) > 0.95) tau += S.Iz * Math.sign(beta) * (Math.abs(beta) - 0.95) * 16 * (0.3 + 0.7 * S.driftA);
    }
  }

  // integrate (in the car's frame, then back out)
  const sp0 = sp;
  u += Fz / S.mass * h; v += Fx / S.mass * h;
  if (!air) c.om += tau / S.Iz * h; else c.om *= 1 - h * 0.2;
  // the drift gives back some of the speed sideways rubber scrubs off, and the grip pulls the path round toward the nose
  if (c.drift > 0.05 && !air && c.bp < 0.1 && !locked) {
    const k = c.drift * S.driftA, sp1 = Math.sqrt(u * u + v * v);
    if (sp1 < sp0 && sp1 > 1) { const back = (sp0 - sp1) * 0.62 * k; u *= (sp1 + back) / sp1; v *= (sp1 + back) / sp1; }
    const turn = clamp(-Math.atan2(v, Math.max(u, 0.5)), -1, 1) * 0.55 * k * h, ct = Math.cos(turn), st = Math.sin(turn);
    const u2 = u * ct - v * st; v = u * st + v * ct; u = u2;
  }
  // slow: the tyres just roll (a car crawling turns by its geometry, not by slip). Total speed, not forward speed:
  // a car sliding sideways is not crawling.
  // the burnout's swing: the steering turns it on the held axle (with a little wobble from the spinning tyres)
  if (burn) {
    const t = ctl.thr || 0, want = clamp(ctl.steer / 0.5, -1, 1), omT = (want * 2.3 + Math.sin(c.burnT * 9) * 0.12) * t;
    c.om += (omT - c.om) * Math.min(1, h * 5);
    v += ((S.fwd ? c.om * S.br : -c.om * S.af) - v) * Math.min(1, h * 12);
    u += (0.35 * t - u) * Math.min(1, h * 3);
  }
  const spN = Math.sqrt(u * u + v * v);
  let ks = 0;
  if (!air && spN < 2.5 && !locked && !burn) { ks = 1 - spN / 2.5; const wk = u * Math.tan(ctl.steer) / S.L; c.om += (wk - c.om) * Math.min(1, ks * h * 30); v *= 1 - Math.min(1, ks * h * 20); }
  // stopped and held: stay put
  if (!air && spN < 0.25 && !ctl.thr && (brk > 0 || ctl.hand || ctl.park)) { u *= 0.3; v *= 0.3; c.om *= 0.3; }
  // back to the world: the velocity stays where it was pointing (the tyres turn it, not the heading),
  // except at a crawl, where rolling wheels carry it round with the car
  c.a += c.om * h;
  const sn2 = Math.sin(c.a), cs2 = Math.cos(c.a), s_ = sn + (sn2 - sn) * ks, c_ = cs + (cs2 - cs) * ks;
  c.vx = u * s_ + v * c_; c.vz = u * c_ - v * s_;
  c.x += c.vx * h; c.z += c.vz * h;
  // the forces the body feels (smoothed: what the springs see)
  const ax = Fx / S.mass, az = Fz / S.mass;
  c.axF += (az - c.axF) * Math.min(1, h * 10); c.ayF += (ax - c.ayF) * Math.min(1, h * 10);
  c.ayS += (ax - c.ayS) * Math.min(1, h * 8);   // the true sideways acceleration (what leans the body)
  c.speed = u; c.steer = ctl.steer; c.abs += ((absOn && c.bp > 0.2 ? 1 : 0) - c.abs) * Math.min(1, h * 12);
  c.slipF = Math.max(slipF, c.abs * 0.3); c.slipR = slipR;
  c.spinR = spinMax;
  // Keep the common angle for traffic, garage animations and network
  // snapshots. A local offset integrates each patch's signed rolling speed.
  const omega = u / S.R;
  c.wheelRot += omega * h;
  for (let i=0; i<4; i++) {
    if (lifted & (1 << i)) {
      c.spin[i] = c.patchSlip[i] = 0;
      const driven = i < 2 ? S.dF : 1-S.dF;
      const free = clamp(c.wheelOmega[i] + h*drive*driven*.035, -90, 260);
      const braking = i >= 2 && ctl.hand ? Infinity : c.bp*260*h;
      c.wheelOmega[i] = Math.sign(free)*Math.max(0, Math.abs(free)-braking);
    }
    c.wheelPhase[i] += (c.wheelOmega[i]-omega)*h;
  }
}

// the engine through the gearbox: the drive force at the wheels, and the revs (for the sound)
function engine(c, ctl, u, h) {
  const S = c.S, R = S.R;
  if (c.shift > 0) c.shift -= h;
  // reverse when asked and nearly stopped; forward again the same way
  if (ctl.rev && u < 0.8 && c.gear > 0) c.gear = -1;
  if (!ctl.rev && ctl.thr > 0 && c.gear < 0 && u > -0.8) c.gear = 1;
  let ratio;
  if (c.gear < 0) ratio = REV_RATIO;
  else {
    const shaft = Math.abs(u) * S.final * 60 / (R * 2 * Math.PI);
    // Early shifts while cruising. Keep enough headroom to avoid immediate downshifts.
    const upAt = 4100 + (UP - 4100) * (ctl.thr || 0);
    const downAt = 1700 + (DOWN - 1700) * (ctl.thr || 0);
    const rpm = shaft * RATIOS[c.gear - 1], hold = (c.drift || 0) > 0.35 || (c.spinR || 0) > 0.3;   // sideways or spinning: hold the gear
    if (rpm > upAt && c.gear < RATIOS.length && c.shift <= 0 && !(hold && rpm < REDLINE - 150)) { c.gear++; c.shift = c.shiftTime = 0.2; }
    else if (rpm < downAt && c.gear > 1 && c.shift <= 0) { c.gear--; c.shift = c.shiftTime = 0.14; }
    // kickdown: floored with revs to spare a gear down
    else if (ctl.thr > 0.9 && c.gear > 1 && c.shift <= 0 && rpm < 3600 && shaft * RATIOS[c.gear - 2] < UP - 500) { c.gear--; c.shift = c.shiftTime = 0.16; }
    ratio = RATIOS[c.gear - 1];
  }
  const wheelRpm = Math.abs(u) / R * 60 / (2 * Math.PI), clutch = Math.min(1, Math.abs(u) / 4);
  const want = Math.max(IDLE, wheelRpm * ratio * S.final);
  // the revs: off the wheels once moving, free (and flaring with the throttle) at a standstill or while spinning
  const free = IDLE + (REDLINE - IDLE) * 0.55 * ctl.thr + (c.spinR || 0) * 1500;
  const target = Math.min(REDLINE + 80, want * clutch + free * (1 - clutch) + (c.spinR || 0) * 900);
  c.rpm += (target - c.rpm) * Math.min(1, h * (c.shift > 0 ? 5 : 12));
  // the limiter: cuts the spark for a moment at the redline
  if (c.rpm >= REDLINE) c.limiter = 0.06; else if (c.limiter > 0) c.limiter -= h;
  // a dead engine (cardamage.js): the revs die away and it drives nothing; a hurt one has less, and misfires
  if (c.stalled) { c.rpm += (0 - c.rpm) * Math.min(1, h * 2.5); return 0; }
  if (!ctl.thr) return 0;
  // Ease torque back in as the clutch engages instead of snapping to full force.
  const phase = c.shift > 0 ? 1 - c.shift / (c.shiftTime || 0.2) : 1;
  const engagement = 0.15 + 0.85 * phase * phase * (3 - 2 * phase);
  const rpm = Math.max(c.rpm, 2200), T = S.tq * curve(rpm) * ctl.thr * engagement * (c.limiter > 0 ? 0.2 : 1) * (c.pwr ?? 1) * (c.miss > 0 ? 0.05 : 1);
  const F = T * ratio * S.final * 0.88 / R;
  if (c.gear < 0) return -Math.min(F, 7000) * (u < -9 ? 0 : 1);
  return u < -0.5 ? 0 : F;
}

/* the body on its springs, over the ground under each wheel. Wheel heights out in c.wy[4] (FL, FR, RL, RR).
   Returns the vertical speed of a landing (0 if it didn't land). */
const _gy = [0, 0, 0, 0], _d = [0, 0, 0, 0], _e = [0, 0, 0, 0];
export function ride(c, h, heightAt) {
  const S = c.S, sn = Math.sin(c.a), cs = Math.cos(c.a), m = c.m;
  for (let i = 0; i < 4; i++) { const lx = S.wx ? S.wx[i] : (i % 2 ? -1 : 1) * S.track / 2, lz = i < 2 ? m.axle[0] : m.axle[1]; _gy[i] = heightAt(c.x + lx * cs + lz * sn, c.z - lx * sn + lz * cs); }
  if (!c.wy) c.wy = [0, 0, 0, 0];
  if (!c.bump) c.bump = [0, 0, 0, 0];
  // One corner can hang over a dock or cross a pothole. Recover the
  // support plane from the other three tyres before testing for a jump.
  // Both adjacent wheels must be above the hole. A shared drop still
  // sends the body airborne, and a planar incline keeps all four contacts.
  c.lifted = 0;
  for (let i=0; i<4; i++) {
    const low=_gy[i], side=_gy[i^1], axle=_gy[i^2], opposite=_gy[i^3];
    if (Math.min(side,axle) - low <= .14) continue;
    const plane=side+axle-opposite;
    if (plane-low <= .14 || Math.abs(side-opposite)>.45 || Math.abs(axle-opposite)>.6) continue;
    _gy[i]=plane;
    c.lifted=1 << i;
    break;
  }
  const front = (_gy[0] + _gy[1]) / 2, rear = (_gy[2] + _gy[3]) / 2, left = (_gy[0] + _gy[2]) / 2, right = (_gy[1] + _gy[3]) / 2;
  const gy = (front + rear) / 2, L = m.axle[0] - m.axle[1];
  const gp = Math.atan2(front - rear, L), gr = Math.atan2(left - right, S.track);
  c.gy = gy;   // the ground under it (the contact shadow and the headlight throw sit on this)
  const fz = S.fz || 1.35, zeta = S.zeta || 0.45, w0 = 2 * Math.PI * fz, wr = w0 * 1.25;   // roll stiffer than pitch: the anti-roll bars
  // bumps under each wheel: how much each corner's ground moved this frame against the others
  let landed = 0;
  if (c.wyP && c.airT <= 0 && h > 1e-6) {
    const d = _d, e = _e; let mean = 0;
    for (let i = 0; i < 4; i++) { d[i] = _gy[i] - c.wyP[i]; mean += d[i] / 4; }
    if (Math.abs(mean) < 1) {
      for (let i = 0; i < 4; i++) e[i] = d[i] - mean;
      for (let i = 0; i < 4; i++) if (Math.abs(e[i]) > 0.02) c.bump[i] = Math.max(c.bump[i], Math.min(1, Math.abs(e[i]) * 7));
      const eF = (e[0] + e[1]) / 2, eR = (e[2] + e[3]) / 2, eL = (e[0] + e[2]) / 2, eRt = (e[1] + e[3]) / 2;
      if (Math.abs(eF - eR) > 0.02) c.pv -= clamp((eF - eR) / L, -0.15, 0.15) * 9;
      if (Math.abs(eL - eRt) > 0.02) c.rv += clamp((eL - eRt) / S.track, -0.15, 0.15) * 9;
      // tripped: sliding sideways fast into a kerb, the leading wheels catch and it rolls over them
      const vl = c.vx * cs - c.vz * sn, uf = c.vx * sn + c.vz * cs;
      const leadDiff = vl > 0 ? Math.max(d[0] - d[1], d[2] - d[3]) : Math.max(d[1] - d[0], d[3] - d[2]);
      const leadRise = vl > 0 ? Math.max(d[0], d[2]) : Math.max(d[1], d[3]);
      // Require the leading wheels to actually climb (not trailing wheels dropping off a curb) and a broadside skid.
      const lead = Math.min(leadDiff, leadRise);
      if (Math.abs(vl) > 10.5 && Math.abs(vl) > Math.abs(uf) * 0.42 && lead > 0.13 && !c.flip && !c.tip) {
        // Resolve the trip about the outer tyre. Only the lateral
        // component is arrested. A shallow lip transfers less momentum.
        const bite = clamp((lead - 0.13) / 0.08, 0, 1);
        const dv = vl * bite * 0.55, half = S.track * 0.5, hEff = S.hLat || S.h;
        const inertia = (S.hw * S.hw + S.h * S.h) / 3;
        const spin = dv * hEff / (inertia + hEff * hEff + half * half);
        c.vx -= dv * cs; c.vz += dv * sn;
        if (Math.abs(spin) > 1) {
          c.flipV = clamp(-spin, -8, 8);
          c.vy = Math.min(4.5, Math.abs(c.flipV) * half);
          c.airT = h; c.y = Math.max(c.y, gy);
        }
      }
    }
  }
  const decay = Math.exp(-h * 9);
  c.wyP = c.wyP || [0, 0, 0, 0]; for (let i = 0; i < 4; i++) { c.wyP[i] = _gy[i]; c.bump[i] *= decay; }
  if (c.airT > 0) {
    // In water the title owns buoyancy and the sink rate.
    if (!c.wet) c.vy -= G*h;
    c.y += c.vy*h;
    c.airT += h;
    if (c.y <= gy) {
      landed = Math.max(0,-c.vy);
      c.y = gy;
      c.hv -= Math.min(4,landed)*.5;
      c.pv += (c.gp-gp)*3;
      c.vy = c.airT = 0;
      for (let i=0;i<4;i++) c.bump[i]=Math.min(1,landed/6);
    }
  } else {
    const dy = gy-c.y;
    // Require sustained uphill travel to launch from a crest. One quick
    // rise then fall at a speed bump can otherwise look like a ramp.
    const crest = c.riseT >= .04 && c.vy > 1.4 && dy < -.01;
    if (crest || dy < -.55) {
      c.airT = h;
      c.vy = Math.max(c.vy,0)*.95;
      c.y += c.vy*h;
    } else {
      c.riseT = dy > h*.5 ? (c.riseT || 0)+h : 0;
      const kick = dy-c.vy*h;
      if (Math.abs(kick) > .07) c.hv -= clamp(kick,-.3,.3)*7;
      else if (h > 1e-6) c.vy += (dy/h-c.vy)*Math.min(1,h*32);
      c.y = gy;
    }
  }
  if (c.airT > 0) {
    c.riseT = 0;
    c.gp += (gp*.2-c.gp)*h;
    for (let i=0;i<4;i++) {
      c.wy[i] = c.y-.08;
      if (c.load) c.load[i]=0;
    }
    return 0;
  }
  // the ground's own slope, eased (the wheels sit on it; the body follows)
  c.gp += (gp - c.gp) * Math.min(1, h * 16); c.gr += (gr - c.gr) * Math.min(1, h * 16);
  // springs: pitch from braking/accelerating (dive and squat), roll from cornering, heave from bumps
  // (roll: positive leans the roof to the right, so a left turn, ayS > 0, leans it out to the right)
  const tp = -c.axF * S.pitchK, tr = (c.ayS || 0) * S.rollK;
  const maxRoll = S.maxRoll || 0.18, softRoll = maxRoll * 0.65;
  const n = Math.max(1, Math.ceil(h / 0.01)), hh = h / n;   // sub-stepped: stiff springs at a low frame rate stay stable
  for (let k = 0; k < n; k++) {
    const pOver = Math.max(0, Math.abs(c.pitch) - 0.10), rOver = Math.max(0, Math.abs(c.roll) - softRoll);
    const pStiff = 1 + pOver * pOver * 180, rStiff = 1 + rOver * rOver * 180;
    c.pv += ((tp - c.pitch * pStiff) * w0 * w0 - 2 * zeta * w0 * (1 + pOver * 12) * c.pv) * hh; c.pitch += c.pv * hh;
    c.rv += ((tr - c.roll * rStiff) * wr * wr - 2 * zeta * wr * (1 + rOver * 14) * c.rv) * hh; c.roll += c.rv * hh;
    c.hv += (-c.heave * (w0 * 1.3) ** 2 - 2 * zeta * (c.hv > 0 ? 1.15 : 0.85) * w0 * 1.3 * c.hv) * hh; c.heave += c.hv * hh;
  }
  // bump stops
  if (Math.abs(c.pitch) > 0.15) { c.pitch = clamp(c.pitch, -0.15, 0.15); c.pv *= 0.1; }
  if (Math.abs(c.roll) > maxRoll) { c.roll = clamp(c.roll, -maxRoll, maxRoll); c.rv *= 0.1; }
  c.heave = clamp(c.heave, -0.12, 0.12);
  // rolling over: tall vehicles visibly lean and lift the inside tyres when pushed hard (c.tip, about the outside
  // ones). On mild road camber, progressive anti-roll stabilization keeps flat-asphalt turns dramatic without unfair
  // roof flips; steep off-camber slopes, big kerbs, ramps and impacts can still roll the car into c.flip.
  if (c.airT > 0 || c.flip || S.track / 2 / S.h > 1.3) { c.tip = 0; c.tipV = 0; }
  else {
    const half = S.track / 2, hc = S.hLat || S.h, ay = c.ayS || 0;
    const inertia = (S.hw * S.hw + S.h * S.h) / 3, bank = Math.abs(gr);
    if (!c.tip) c.tipS = Math.sign(ay) || 1;
    const th = c.tip || 0, co = Math.cos(th), si = Math.sin(th), lat = ay * c.tipS;
    const stab = bank < 0.22 ? Math.max(0, th - 0.04) * 24 : 0;
    const acc = (lat * (hc * co + half * si) - G * 1.2 * (half * co - hc * si)) / (inertia + hc * hc + half * half) - stab;
    if (th > 0 || acc > 0) {
      c.tipV = ((c.tipV || 0) + acc * h) * Math.exp(-h * 3.8);
      c.tip = th + c.tipV * h;
      if (c.tip <= 0) { c.tip = 0; c.tipV = 0; }
      else if (bank < 0.22 && c.tip > 0.16) { c.tip = 0.16; c.tipV *= 0.1; }
      else if (c.tip > Math.atan2(half, hc)) {
        c.flip = c.tipS * c.tip; c.flipV = c.tipS * Math.max(2.6, c.tipV); c.vy = Math.max(c.vy || 0, 1.3); c.airT = h; c.tip = 0; c.tipV = 0;
      }
    }
  }
  // the shell never goes into the road: the body pitches and rolls about its base, so its far corners (the bumpers,
  // the sills) drop by hl*pitch + hw*roll. Keep that inside the car's ground clearance, like a bump stop would.
  const room = (m.clear || 0.24) - 0.05 + Math.min(0, c.heave), reach = S.hl * Math.abs(c.pitch) + S.hw * Math.abs(c.roll);
  if (reach > room) {
    const k = Math.max(0, room) / reach;
    c.pitch *= k; c.roll *= k;
    if (c.pv * c.pitch > 0) c.pv *= 0.15;
    if (c.rv * c.roll > 0) c.rv *= 0.15;
  }
  // Residual road height relative to the sprung chassis, after subtracting
  // the road plane. Reuse the four terrain samples. Positive travel compresses.
  if (!c.travel) { c.travel = new Float64Array(4); c.support = new Float64Array(4).fill(1); }
  const response = 1 - Math.exp(-h * w0 * 2);
  for (let i = 0; i < 4; i++) {
    if (c.lifted & (1 << i)) {
      c.wy[i] = _gy[i] - .14;
      if (c.load) c.load[i]=0;
      c.travel[i] = -.14;
      c.support[i] = 0;
      continue;
    }
    c.wy[i] = _gy[i];
    const z = i < 2 ? L / 2 : -L / 2, x = i % 2 ? -S.track / 2 : S.track / 2;
    const compression = _gy[i] - gy - c.heave + (c.pitch - c.gp) * z - (c.roll + c.gr) * x;
    const last = c.travel[i];
    const next = clamp(compression, -0.14, 0.12);
    c.travel[i] = next;
    // Static cornering and braking transfers are already in step(). Only
    // add uneven ground, damper velocity and the progressive bump stop here.
    const warp = _gy[i] - (i < 2 ? front : rear) - (i % 2 ? right : left) + gy;
    const velocity = clamp((next - last) / Math.max(h, 0.001), -1.5, 1.5);
    const damper = velocity * (velocity < 0 ? 0.38 : 0.24) * zeta;
    const stop = Math.max(0, next - 0.08);
    const target = clamp(1 + warp * 5 + damper + stop * stop * 120, 0.12, 1.65);
    c.support[i] += (target - c.support[i]) * response;
  }
  return landed;
}

// Standalone interface uses the same heading and steering signs as arcade drive().
const flat = () => 0;
const dry = {};
const standard = {
  W: 1.8, L: 4.3, track: 1.54, axle: [1.3, -1.3], wheelR: 0.32,
  phys: { mass: 1250, power: 150, top: 52, grip: 1, cg: 0.49, brake: 1 }
};

export function createVehicle({ x = 0, z = 0, heading = 0, model = standard } = {}) {
  const car = { x, z, heading, a: Math.PI / 2 - heading, controls: { steer: 0, thr: 0 } };
  initPhys(car, model);
  return car;
}

// Signed throttle brakes before reversing. One integration per fixed tick.
export function updateVehicle(car, throttle, steering, dt, env = dry, handbrake = false) {
  if (!(dt > 0 && dt <= 1/30)) throw new RangeError("Use fixed vehicle steps of 1/30 s or smaller");
  const ctl = car.controls, speed = fwdSpeed(car);
  const lock = 0.72 / (1 + 0.054 * Math.abs(speed) + 0.0025 * speed * speed);
  ctl.want = -clamp(steering, -1, 1);
  const rate = (ctl.want * ctl.steer > 0 ? 2.9 : 4.5) * dt;
  ctl.steer += clamp(ctl.want * lock - ctl.steer, -rate, rate);
  const braking = Math.sign(throttle) * speed < -0.45;
  const pedal = Math.min(1, Math.abs(throttle));
  ctl.brk = braking ? pedal : 0;
  ctl.rev = throttle < 0 && !braking;
  ctl.hand = handbrake;
  const target = braking ? 0 : pedal;
  ctl.thr = target > ctl.thr ? Math.min(target, ctl.thr + 7 * dt) : target;
  step(car, ctl, dt, env);
  car.heading = Math.PI / 2 - car.a;
  return ride(car, dt, env.heightAt || flat);
}
