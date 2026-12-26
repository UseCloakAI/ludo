/* Every animation in the game, written as what the body does. Timings and ranges come from REFERENCE.md; the poses are ours.
   A clip: { dur, loop, pose(t), move(t) -> { x, z, yaw } how far the character has gone, world: true if feet and hips are
   written on the ground rather than around the character, marks: things the game wants to know, layer } */
import { keyed, drift } from "./keys.mjs";
import { GAITS, gait } from "./gait.mjs";
import { DIM, IX, V, solve } from "./solve.mjs";
const mix = (a, b, k) => a + (b - a) * k, ease = (t) => { t = Math.min(1, Math.max(0, t)); return t * t * (3 - 2 * t); }, TAU = Math.PI * 2;
export const CLIPS = {};
for (const [n, g] of Object.entries(GAITS)) { const G = gait(g); CLIPS[n] = { dur: G.dur, loop: true, gait: true, speed: G.speed, stride: G.stride, duty: G.duty, G, pose: (t) => G.pose((t / G.dur) % 1), move: (t) => ({ x: 0, z: G.speed * t, yaw: 0 }) }; }

const ARM = (o) => ({ flex: 2, abd: 7, rot: 10, elbow: 15, pron: 16, bendW: 0, devW: 2, shrug: 0, ...o });
export const STAND = {
  hips: { x: 0, y: -0.005, z: 0, tilt: 3, list: 0, yaw: 0 }, spine: { flex: -1, side: 0, twist: 0 }, head: { pitch: 1, yaw: 0, roll: 0 },
  footL: { x: 0.118, z: 0.03, yaw: 11, pitch: 0, lift: 0 }, footR: { x: -0.118, z: -0.03, yaw: -13, pitch: 0, lift: 0 }, armL: ARM({}), armR: ARM({ flex: -1, elbow: 13 }), handL: "relaxed", handR: "relaxed"
};
const breathe = (o, t, every, k = 1) => { const p = (t / every) % 1, b = p < 0.42 ? ease(p / 0.42) : 1 - ease((p - 0.42) / 0.5); o["spine.flex"] -= 1.5 * b * k; o["armL.shrug"] = (o["armL.shrug"] || 0) + 1.7 * b * k; o["armR.shrug"] = (o["armR.shrug"] || 0) + 1.7 * b * k; if ("armL.abd" in o) o["armL.abd"] += 0.7 * b * k; if ("armR.abd" in o) o["armR.abd"] += 0.7 * b * k; };
const alive = (dur, k = 1, every = 4) => (o, t) => { breathe(o, t, every, k); o["hips.x"] += 0.003 * drift(t, dur, 2, 1); o["hips.z"] += 0.003 * drift(t, dur, 3, 2); o["head.yaw"] += 1.6 * k * drift(t, dur, 2, 3); o["head.pitch"] += 1.0 * k * drift(t, dur, 3, 4); o["head.roll"] += 0.7 * drift(t, dur, 2, 5); if ("armL.flex" in o) o["armL.flex"] += 0.9 * drift(t, dur, 2, 6); if ("armR.flex" in o) o["armR.flex"] += 0.9 * drift(t, dur, 2, 8); };
// weight on one leg: the hips slide over it, the other side drops and its knee goes soft
const onLeft = { hips: { x: 0.052, y: -0.0125, list: 5, yaw: -4, z: 0.004 }, spine: { side: 5.2, twist: 5 } }, onRight = { hips: { x: -0.052, y: -0.013, list: -5, yaw: 5, z: -0.004 }, spine: { side: -5.2, twist: -6 } };

const HANG = (() => { const r = solve({ ...STAND, hips: { ...STAND.hips, tilt: 0 }, spine: { flex: 0, side: 0, twist: 0 } }), o = V.add(r.at[IX.spine02], [0, 0.12, 0]), at = (n) => V.sub(r.at[IX[n]], o), a = (n, x) => ({ hand: at(n), elbowOut: 14, pron: 18, bendW: 0, shrug: 0 }); return { armL: a("wrist_L"), armR: a("wrist_R"), handL: "relaxed", handR: "relaxed" }; })();
// Two quiet rests of different lengths, with a small adjustment before the
// full transfer. Feet stay at their own marks throughout the shift.
CLIPS.idle = keyed({ dur: 15, loop: true, base: STAND,
  lag: { spine: .085, armL: .16, armR: .21, handL: .23, handR: .28 },
  live: alive(15,.85,3.75), keys: [
    [0, { ...onLeft, head: { yaw:-5, pitch:2, roll:-2 }, armL:ARM({ flex:-3, abd:5, elbow:11 }), armR:ARM({ flex:4, abd:7, elbow:18 }), handR:"relaxed" }],
    [2.4, { hips:{x:.045,z:.009}, head:{yaw:3,pitch:0,roll:-1}, armR:{flex:1,elbow:16} }],
    [3.85, { hips:{x:.051,z:.002}, head:{yaw:4,pitch:3}, handR:["relaxed","loose",.32] }],
    [4.65, { head:{yaw:-9,pitch:1,roll:1}, armL:{flex:-1}, handR:"relaxed" }],
    [5.05, { hips:{x:.018,y:-.018,list:1.4,yaw:-1}, spine:{side:2,twist:1}, armL:{abd:8,elbow:16} }],
    [5.8, { ...onRight, head:{yaw:-7,pitch:0,roll:2}, armR:ARM({flex:-3,abd:5,elbow:12}), armL:ARM({flex:4,abd:7,elbow:19}) }],
    [7.2, { hips:{x:-.045,z:.006}, spine:{side:-4}, head:{yaw:-2,pitch:2} }],
    [9.7, { hips:{x:-.052,z:-.002}, head:{yaw:1,pitch:4,roll:1}, armL:{flex:1,elbow:16}, handL:"relaxed" }],
    [10.55, { head:{yaw:10,pitch:1,roll:0}, handL:["relaxed","loose",.38] }],
    [11.6, { hips:{x:-.049,z:.005}, head:{yaw:9,pitch:-1}, handL:"relaxed" }],
    [12.45, { hips:{x:-.008,y:-.017,list:-1,yaw:0}, spine:{side:-1,twist:0}, armR:{abd:8,elbow:16} }],
    [13.35, { ...onLeft, head:{yaw:1,pitch:0,roll:-1}, armL:{flex:-2,abd:5,elbow:12}, armR:{flex:3,abd:7,elbow:20} }]
  ] });

// These poses are sampled by vertical velocity and time to the floor.
// The controller supplies displacement. The running pose leads with the left knee.
const leg = (z,lift,pitch) => ({ z,lift,pitch });
const swing = (flex,elbow,abd) => ARM({flex,elbow,abd});
CLIPS.hop = keyed({dur:1, base:STAND, keys:[
  [0,{hips:{y:-.055},spine:{flex:12},armL:swing(-18,28,10),armR:swing(-21,25,11)}],
  [.22,{footL:leg(-.045,.055,16),footR:leg(-.06,.055,17),armL:swing(41,40,17),armR:swing(37,46,20),spine:{flex:3},hips:{y:0}}],
  [.5,{footL:leg(.05,.19,14),footR:leg(-.035,.16,20),armL:swing(32,54,38),armR:swing(29,51,34),spine:{flex:9},head:{pitch:6}}],
  [.82,{footL:leg(.047,.04,7),footR:leg(-.034,.049,9),armL:swing(6,28,42),armR:swing(3,30,40),head:{pitch:10}}],
  [1,{footL:leg(.04,0,0),footR:leg(-.03,0,0),hips:{y:-.028},spine:{flex:10},armL:swing(-6,28,23),armR:swing(-9,30,25)}]
] });
CLIPS.leap = keyed({dur:1, base:STAND, keys:[
  [0,{hips:{y:-.04},spine:{flex:16},footL:leg(.14,.13,9),footR:leg(-.21,.025,22),armL:swing(-23,68,10),armR:swing(21,88,12),handL:"runner",handR:"runner"}],
  [.26,{footL:leg(.28,.33,5),footR:leg(-.39,.11,39),armL:swing(-43,51,16),armR:swing(46,82,13),hips:{y:0,yaw:-8},spine:{flex:12,twist:16}}],
  [.51,{footL:leg(.34,.36,6),footR:leg(-.32,.245,48),armL:swing(-34,46,26),armR:swing(35,80,19),head:{pitch:6},spine:{flex:15,twist:12}}],
  [.83,{footL:leg(.27,.085,-6),footR:leg(-.25,.236,42),armL:swing(-17,53,24),armR:swing(16,68,23),hips:{y:-.018,yaw:-5},spine:{flex:9,twist:9},head:{pitch:10}}],
  [1,{footL:leg(.22,.004,-4),footR:leg(-.21,.145,32),hips:{y:-.045},spine:{flex:12},armL:swing(-15,58,16),armR:swing(14,77,15)}]
] });
CLIPS.idle_wait = keyed({ dur: 12, loop: true, base: STAND, lag: { spine: 0.08, armL: 0.05, armR: 0.16, handL: 0.1 }, live: alive(12), keys: [   // a look over the shoulder, then the time
  [0, { ...onRight, head: { yaw: -4, pitch: 1, roll: 0 }, armL: HANG.armL, handL: "relaxed" }],
  [0.9, { ...onRight, head: { yaw: -4, pitch: 1 } }], [1.5, { head: { yaw: 40, pitch: 0, roll: 2 }, spine: { side: -4, twist: 4 } }], [2.7, { head: { yaw: 46, pitch: -1, roll: 2 }, spine: { side: -4, twist: 7 } }],
  [3.5, { head: { yaw: -2, pitch: 2, roll: 0 }, spine: { side: -5.2, twist: -6 } }], [5.6, { head: { yaw: -6, pitch: 1 }, armL: HANG.armL, handL: "relaxed", ...onRight }],
  [6.0, { armL: { hand: [0.24, -0.40, 0.15], elbowOut: 32, pron: 30, bendW: 0 } }], [6.5, { armL: { hand: [0.055, -0.185, 0.275], elbowOut: 52, pron: 82, bendW: -4 }, handL: "loose", head: { yaw: 6, pitch: 25 }, spine: { flex: 3, side: -4, twist: -7 } }],
  [7.7, { armL: { hand: [0.050, -0.180, 0.278], elbowOut: 50, pron: 86, bendW: -4 }, handL: "loose", head: { yaw: 5, pitch: 27 }, spine: { flex: 3.5, side: -4, twist: -7 } }],
  [8.2, { head: { yaw: -3, pitch: 4 } }], [8.5, { armL: { hand: [0.235, -0.42, 0.13], elbowOut: 30, pron: 30, bendW: 2 }, spine: { flex: -1, side: -5, twist: -6 } }], [9.0, { armL: HANG.armL, handL: "relaxed", head: { yaw: -10, pitch: 0 }, ...onRight }],
  [11, { head: { yaw: -6, pitch: 1, roll: 0 } }]] });

/* starting and stopping: planted feet stay where they stand; the body is what gathers speed */
{
  const W = CLIPS.walk.G, end = W.pose(0), back = W.step(0.5, -1), front = W.step(0, 1), T = 0.92, X = STAND.footR.z - back.z, a = STAND, P0 = 0.30;
  const move = (t) => { const u = Math.min(1, t / T), v = W.speed * T; return { x: 0, yaw: 0, z: X * u * u * (3 - 2 * u) + v * u * u * (u - 1) }; };   // still, then leaving at walking speed
  const blendPose = (p, q, k, over = {}) => { const o = {}; for (const g of Object.keys(p)) { if (typeof p[g] !== "object" || Array.isArray(p[g])) { o[g] = p[g]; continue; } o[g] = {}; for (const c of new Set([...Object.keys(p[g]), ...Object.keys(q[g] || {})])) o[g][c] = mix(p[g][c] ?? 0, q[g]?.[c] ?? p[g][c] ?? 0, over[g] ?? k); } return o; };
  const body = ["hips", "spine", "head", "armL", "armR"], pick = (p) => Object.fromEntries(body.map((g) => [g, p[g]]));
  CLIPS.start = { dur: T, loop: false, world: true, to: ["walk", 0], move, pose: (t) => {
    const u = t / T, k = ease((u - 0.12) / 0.88), m = move(t), o = blendPose(pick(a), pick(end), k, { armL: ease((u - 0.3) / 0.7), armR: ease((u - 0.3) / 0.7), head: ease(u) }), sw = Math.min(1, Math.max(0, (t - P0) / (T - P0)));
    // first a small sink onto the leg that will push, away from the one that steps
    o.hips.x += 0.020 * Math.sin(Math.PI * Math.min(1, u / 0.4)) - 0.050 * Math.sin(Math.PI * Math.min(1, Math.max(0, (u - 0.2) / 0.8))) ** 1.5; o.hips.y -= 0.020 * Math.sin(Math.PI * Math.min(1, u / 0.75)); o.spine.flex += 3.5 * Math.sin(Math.PI * Math.min(1, u / 0.8)); o.hips.list -= 4 * Math.sin(Math.PI * Math.min(1, Math.max(0, (u - 0.3) / 0.7))) ; o.hips.z += m.z;
    o.footR = { x: mix(a.footR.x, back.x, 0) , z: a.footR.z, yaw: a.footR.yaw, pitch: back.pitch * ease((u - 0.55) / 0.45) ** 1.3, lift: 0 };
    const s2 = ease(sw), roll = sw < 0.42 ? 34 * Math.sin(Math.PI * sw / 0.42 * 0.5) : mix(34, front.pitch, ease((sw - 0.42) / 0.45)), peel = 16 * ease((t - 0.18) / (P0 - 0.18)); o.footL = { x: mix(a.footL.x, front.x, s2), z: mix(a.footL.z, front.z + X, s2) - 0.07 * Math.sin(Math.PI * sw) * sw, yaw: mix(a.footL.yaw, front.yaw, s2), pitch: sw > 0 ? (sw < 0.42 ? mix(16, 40, ease(sw / 0.42)) : mix(40, front.pitch, ease((sw - 0.42) / 0.5))) : peel, lift: 0.03 * Math.sin(Math.PI * sw) ** 1.2 };
    o.handL = o.handR = "relaxed"; return o; } };
  const T2 = 1.15, X2 = front.z - a.footL.z, move2 = (t) => { const u = Math.min(1, t / 0.95), v = W.speed * 0.95; return { x: 0, yaw: 0, z: X2 * u * u * (3 - 2 * u) + v * u * (1 - u) * (1 - u) }; }, first = W.pose(0);
  CLIPS.stop = { dur: T2, loop: false, world: true, from: ["walk", 0], move: move2, pose: (t) => {
    const u = t / T2, k = ease(u / 0.8), m = move2(t), o = blendPose(pick(first), pick(a), k), settle = Math.exp(-3.2 * u) * Math.sin(TAU * u * 1.15), sw = Math.min(1, Math.max(0, (t - 0.05) / 0.66)), s2 = ease(sw);
    o.hips.z += m.z; o.hips.y -= 0.016 * Math.sin(Math.PI * Math.min(1, u / 0.6)); o.hips.x += 0.030 * Math.sin(Math.PI * Math.min(1, u / 0.75)); o.spine.flex -= 4.5 * settle; o.head.pitch += 2 * settle; o.hips.list += 3 * Math.sin(Math.PI * Math.min(1, u / 0.7));
    // the arms keep swinging a little after the legs are done
    const sL = first.armL.flex, sR = first.armR.flex, sway = Math.exp(-3 * u) * Math.cos(TAU * u * 0.95), fade = 1 - ease((u - 0.6) / 0.4); o.armL.flex = a.armL.flex + (sL - a.armL.flex) * sway * fade; o.armR.flex = a.armR.flex + (sR - a.armR.flex) * sway * fade;
    o.footL = { x: mix(front.x, front.x, 0), z: front.z, yaw: front.yaw, pitch: front.pitch * (1 - ease(t / 0.09)), lift: 0 };
    const p0 = back.pitch; o.footR = { x: mix(back.x, a.footR.x - 0.0, s2), z: mix(back.z, a.footR.z + X2, s2), yaw: mix(back.yaw, a.footR.yaw, s2), pitch: sw <= 0 ? mix(p0, p0 + 10, ease(t / 0.05)) : mix(p0 + 10 + 30 * Math.sin(Math.PI * Math.min(1, sw / 0.5)), sw > 0.75 ? -3 * (1 - ease((sw - 0.75) / 0.25)) : -3, ease(sw / 0.75)), lift: 0.035 * Math.sin(Math.PI * sw) };
    o.handL = o.handR = "relaxed"; return o; } };
}

/* a quarter turn on the spot: eyes first, then shoulders, hips and feet. Left; the right one is its mirror */
CLIPS.turn_left = { ...keyed({ dur: 1.15, base: { ...STAND, go: { yaw: 0 }, chest: { yaw: 0 } }, lag: { armL: 0.07, armR: 0.09, handL: 0.1, handR: 0.1 }, keys: [
  [0, { hips: { x: 0, y: -0.005, z: 0, list: 0, yaw: 0 }, head: { yaw: 0, pitch: 1, roll: 0 }, chest: { yaw: 0 }, go: { yaw: 0 }, footL: { x: 0.118, z: 0.03, yaw: 11, pitch: 0, lift: 0 }, footR: { x: -0.118, z: -0.03, yaw: -13, pitch: 0, lift: 0 }, armL: { abd: 7, flex: 2 }, armR: { abd: 7, flex: -1 } }],
  [0.16, { hips: { x: -0.045, y: -0.022, list: -4, yaw: 5 }, footL: { x: 0.118, z: 0.03, yaw: 11, pitch: 5, lift: 0 }, chest: { yaw: 14 } }], [0.34, { head: { yaw: 62, pitch: 3, roll: 4 }, footL: { x: 0.125, z: 0.015, yaw: 50, pitch: 14, lift: 0.05 }, hips: { x: -0.05, y: -0.024, list: -5, yaw: 28 }, chest: { yaw: 44 }, armR: { flex: 13, abd: 9 }, armL: { flex: -10, abd: 11 } }],
  [0.54, { footL: { x: 0.062, z: -0.105, yaw: 99, pitch: 0, lift: 0 }, hips: { x: -0.004, y: -0.026, z: -0.02, list: 0, yaw: 58 }, chest: { yaw: 74 }, footR: { x: -0.118, z: -0.03, yaw: -13, pitch: 6, lift: 0 } }], [0.62, { footR: { x: -0.118, z: -0.03, yaw: 2, pitch: 22, lift: 0 }, footL: { x: 0.062, z: -0.105, yaw: 99, pitch: 0, lift: 0 }, hips: { x: 0.035, y: -0.021, z: -0.055, list: 4 }, armR: { flex: 9 }, armL: { flex: -5 } }],
  [0.80, { head: { yaw: 92, pitch: 1, roll: 0 }, footR: { x: -0.06, z: 0.045, yaw: 60, pitch: 14, lift: 0.03 }, hips: { x: 0.03, y: -0.02, z: -0.06, list: 4, yaw: 86 }, chest: { yaw: 92 } }], [0.98, { footR: { x: -0.001, z: 0.145, yaw: 77, pitch: 0, lift: 0 }, hips: { x: 0.004, y: -0.020, z: 0.0, list: 0, yaw: 91 }, armL: { flex: 4, abd: 7 }, armR: { flex: -3, abd: 7 } }],
  [1.15, { footL: { x: 0.062, z: -0.105, yaw: 99, pitch: 0, lift: 0 }, footR: { x: -0.001, z: 0.145, yaw: 77, pitch: 0, lift: 0 }, hips: { x: 0, y: -0.005, z: 0, list: 0, yaw: 90 }, chest: { yaw: 90 }, head: { yaw: 90, pitch: 1, roll: 0 }, armL: { flex: 2, abd: 7 }, armR: { flex: -1, abd: 7 }, go: { yaw: 90 } }]] }), world: true };
{ const c = CLIPS.turn_left, p = c.pose; c.move = (t) => ({ x: 0, z: 0, yaw: 90 * ease(t / c.dur) }); c.pose = (t) => { const o = p(t); o.spine.twist = o.chest.yaw - o.hips.yaw; o.spine.side = o.hips.list * 0.8; delete o.chest; delete o.go; return o; }; }

/* a chair: seat 0.45 m up. Down is controlled by the thighs, with a fold at the waist to keep the weight over the feet */
const SEAT = { y: 0.545 - DIM.hip, z: -0.43 }, sitFeet = { footL: { x: 0.125, z: 0.03, yaw: 9, pitch: 0, lift: 0 }, footR: { x: -0.125, z: -0.03, yaw: -11, pitch: 0, lift: 0 } }, LAP = { armL: { level: 1, hand: [0.175, -0.352, 0.29], elbowOut: 24, pron: 78, bendW: 8, shrug: 0 }, armR: { level: 1, hand: [-0.17, -0.355, 0.265], elbowOut: 26, pron: 76, bendW: 8, shrug: 0 }, handL: "relaxed", handR: "relaxed" };
const LEVEL = { ...HANG, armL: { ...HANG.armL, level: 1 }, armR: { ...HANG.armR, level: 1 } }, sitBase = { ...STAND, ...sitFeet, ...LEVEL };
const SEATED = { hips: { x: 0, y: SEAT.y, z: SEAT.z, tilt: -9, list: 0, yaw: 0 }, spine: { flex: 13, side: 0, twist: 0 }, head: { pitch: 2, yaw: 0, roll: 0 }, ...LAP };
CLIPS.sit = { ...keyed({ dur: 1.75, base: sitBase, lag: { head: 0.03, armL: 0.04, armR: 0.06 }, keys: [
  [0, { hips: STAND.hips, spine: STAND.spine, head: { pitch: 1, yaw: 0, roll: 0 }, ...LEVEL }], [0.22, { hips: { y: -0.028, z: -0.02, tilt: 9 }, spine: { flex: 5 }, head: { pitch: 12, yaw: -14 } }],
  [0.62, { hips: { y: -0.20, z: -0.20, tilt: 30 }, spine: { flex: 20 }, head: { pitch: 17, yaw: -5 }, armL: { hand: [0.215, -0.42, 0.10], elbowOut: 24, pron: 45 }, armR: { hand: [-0.215, -0.42, 0.10], elbowOut: 24, pron: 45 } }],
  [0.98, { hips: { y: SEAT.y + 0.035, z: SEAT.z + 0.015, tilt: 27 }, spine: { flex: 24 }, head: { pitch: 13, yaw: 0 }, armL: { hand: [0.165, -0.245, 0.075], elbowOut: 38, pron: 74, bendW: -6 }, armR: { hand: [-0.165, -0.245, 0.065], elbowOut: 40, pron: 72, bendW: -6 } }],
  [1.10, { hips: { y: SEAT.y - 0.012, z: SEAT.z, tilt: 22 }, spine: { flex: 23 } }], [1.24, { hips: { y: SEAT.y + 0.002, z: SEAT.z, tilt: 12 } }], [1.42, { hips: { y: SEAT.y, tilt: -4 }, spine: { flex: 12 }, head: { pitch: 4 } }], [1.75, SEATED]] }), marks: { seat: 1.04 } };
CLIPS.sit_idle = keyed({ dur: 8, loop: true, base: { ...STAND, ...sitFeet, ...SEATED }, lag: { head: 0.1 }, live: (o, t) => { breathe(o, t, 4, 0.9); o["head.yaw"] += 2 * drift(t, 8, 1, 3); o["head.pitch"] += 1.2 * drift(t, 8, 2, 4); }, keys: [
  [0, { ...SEATED }], [2.6, { head: { yaw: 8, pitch: 1, roll: 1 }, spine: { flex: 14.5, side: 1.5, twist: 2 }, handL: "relaxed" }], [3.1, { handL: "loose" }], [3.6, { handL: "relaxed" }], [5.4, { head: { yaw: -12, pitch: 3, roll: -1 }, spine: { flex: 14, side: -1.5, twist: -3 } }], [7, { ...SEATED }]] });
CLIPS.stand = { ...keyed({ dur: 1.7, base: { ...STAND, ...sitFeet, ...SEATED }, lag: { head: 0.05, armL: 0.05, armR: 0.03 }, keys: [
  [0, SEATED], [0.24, { hips: { y: SEAT.y, z: SEAT.z, tilt: 10 }, spine: { flex: 24 }, head: { pitch: 9 } }], [0.50, { hips: { y: SEAT.y + 0.012, z: SEAT.z + 0.03, tilt: 31 }, spine: { flex: 27 }, head: { pitch: 15 }, armL: { hand: [0.15, -0.215, 0.07], elbowOut: 44, pron: 76, bendW: -14 }, armR: { hand: [-0.15, -0.215, 0.06], elbowOut: 45, pron: 74, bendW: -14 } }],
  [0.74, { hips: { y: -0.27, z: -0.22, tilt: 32 }, spine: { flex: 23 }, head: { pitch: 13 }, armL: { hand: [0.19, -0.36, 0.09], elbowOut: 30, pron: 50, bendW: -6 }, armR: { hand: [-0.19, -0.36, 0.09], elbowOut: 30, pron: 50, bendW: -6 } }],
  [1.08, { hips: { y: -0.075, z: -0.035, tilt: 15 }, spine: { flex: 9 }, head: { pitch: 6 }, armL: { hand: [0.225, -0.505, 0.05], elbowOut: 18 }, armR: { hand: [-0.225, -0.505, 0.05], elbowOut: 18 } }], [1.36, { hips: { y: -0.009, z: 0.012, tilt: 3 }, spine: { flex: -3 }, head: { pitch: 1 }, armL: { hand: [0.235, -0.515, -0.03] }, armR: { hand: [-0.235, -0.515, -0.045] } }],
  [1.7, { hips: STAND.hips, spine: STAND.spine, head: STAND.head, ...LEVEL }]] }), marks: { seat: 0.52 } };

/* talking: hands say it a moment before the words, hold, then drop */
CLIPS.talk = { ...keyed({ dur: 6.4, loop: true, base: { ...STAND, ...HANG }, lag: { handR: 0.06, handL: 0.06, head: 0.02 }, live: alive(6.4, 1, 3.2), keys: [
  [0, { ...onLeft, ...HANG, head: { yaw: 0, pitch: 1, roll: 0 } }], [0.35, { armR: { hand: [-0.21, -0.32, 0.24], elbowOut: 22, pron: -10, bendW: 0 }, handR: "loose" }],
  [0.62, { armR: { hand: [-0.17, -0.20, 0.33], elbowOut: 24, pron: -45, bendW: -12 }, handR: "open", head: { yaw: 3, pitch: -2, roll: 3 }, spine: { flex: 2, twist: 2 } }], [0.86, { armR: { hand: [-0.18, -0.245, 0.35], pron: -50, bendW: 4 }, head: { pitch: 5, roll: 2 } }], [1.25, { armR: { hand: [-0.20, -0.215, 0.34], pron: -48, bendW: -8 }, handR: "open", head: { pitch: 1 } }], [1.5, { armR: { hand: [-0.21, -0.26, 0.35], pron: -52, bendW: 4 }, head: { pitch: 5 } }],
  [2.1, { armR: { hand: [-0.16, -0.25, 0.31], elbowOut: 26, pron: 0, bendW: -4 }, handR: "relaxed", head: { yaw: -7, pitch: 0, roll: -1 }, armL: HANG.armL, handL: "relaxed", spine: { flex: 0, twist: 5 } }], [2.55, { armL: { hand: [0.20, -0.22, 0.31], elbowOut: 24, pron: -35, bendW: -8 }, handL: "open", armR: { hand: [-0.20, -0.22, 0.31], pron: -35, bendW: -8 }, handR: "open", hips: { x: 0.01, y: -0.018, list: 1, yaw: 0 } }],
  [2.95, { armL: { hand: [0.30, -0.235, 0.29], elbowOut: 22, pron: -58, bendW: -14, shrug: 5 }, armR: { hand: [-0.30, -0.235, 0.29], elbowOut: 22, pron: -58, bendW: -14, shrug: 5 }, handL: "open", handR: "open", head: { yaw: 0, pitch: -1, roll: 7 }, spine: { flex: 1, side: 0, twist: 0 } }], [3.5, { armL: { hand: [0.295, -0.25, 0.29], pron: -56, bendW: -10, shrug: 4 }, armR: { hand: [-0.295, -0.25, 0.29], pron: -56, bendW: -10, shrug: 4 }, head: { yaw: 2, pitch: 1, roll: 6 } }],
  [4.05, { armL: { hand: [0.09, -0.29, 0.27], elbowOut: 34, pron: 20, bendW: -6, shrug: 0 }, armR: { hand: [-0.08, -0.30, 0.25], elbowOut: 34, pron: 25, bendW: -6, shrug: 0 }, handL: "loose", handR: "loose", head: { yaw: 5, pitch: 3, roll: 0 }, hips: { x: -0.045, y: -0.02, list: -4, yaw: 4 }, spine: { flex: 1, side: -4, twist: -4 } }], [4.9, { armL: { hand: [0.09, -0.295, 0.27], pron: 20 }, armR: { hand: [-0.08, -0.305, 0.25], pron: 25 }, handL: "loose", handR: "loose", head: { yaw: 6, pitch: 7 }, hips: { x: -0.045, y: -0.02, list: -4, yaw: 4 }, spine: { flex: 0, side: -4, twist: -4 } }],
  [5.2, { head: { pitch: -1 } }], [5.75, { ...HANG, head: { yaw: 1, pitch: 2, roll: 0 } }]] }), upper: true };

/* fists: left foot leads, weight on the balls of the feet. The punch starts at the back heel and gets to the fist last */
const G1 = { hips: { x: 0, y: -0.066, z: 0.0, tilt: 6, list: 0, yaw: -30 }, spine: { flex: 8, side: 0, twist: 2 }, head: { pitch: 6, yaw: -2, roll: -2 }, footL: { x: 0.12, z: 0.20, yaw: -12, pitch: 0, lift: 0 }, footR: { x: -0.15, z: -0.20, yaw: -44, pitch: 14, lift: 0 }, armL: { level: 1, hand: [0.085, -0.02, 0.385], elbowOut: 22, pron: 28, bendW: 0, shrug: 5, push: 6 }, armR: { level: 1, hand: [-0.105, -0.015, 0.205], elbowOut: 26, pron: 12, bendW: 0, shrug: 5, push: 4 }, handL: "fist", handR: "fist" };
CLIPS.guard = keyed({ dur: 1.5, loop: true, base: G1, live: (o, t) => { const a = TAU * t / 1.5; o["hips.y"] += 0.009 * Math.sin(a * 2); o["hips.z"] += 0.016 * Math.sin(a); o["hips.x"] += 0.008 * Math.cos(a); o["armL.hand.1"] += 0.011 * Math.sin(a * 2 - 0.9); o["armL.hand.2"] += 0.012 * Math.sin(a + 0.6); o["armR.hand.1"] += 0.009 * Math.sin(a * 2 - 1.2); o["spine.twist"] += 1.8 * Math.sin(a - 0.4); o["footR.pitch"] += 3 * Math.sin(a + 0.3); }, keys: [[0, {}]] });
CLIPS.punch = { ...keyed({ dur: 0.82, base: { ...CLIPS.guard.pose(0), go: { k: 0 } }, keys: [
  [0, CLIPS.guard.pose(0)], [0.10, { hips: { yaw: -35, y: -0.082, z: -0.02 }, spine: { twist: -4, flex: 10 }, footR: { pitch: 9, yaw: -44 }, armR: { hand: [-0.115, 0.0, 0.165], elbowOut: 30, pron: 10 } }],
  [0.20, { hips: { yaw: -2, y: -0.084, z: 0.045 }, spine: { twist: -2, flex: 9, side: 2 }, footR: { pitch: 30, yaw: -22 }, armR: { hand: [-0.12, 0.03, 0.235], elbowOut: 42, pron: 25, push: 4 }, armL: { hand: [0.075, 0.02, 0.33] } }],
  [0.275, { hips: { yaw: 20, y: -0.086, z: 0.085 }, spine: { twist: 20, flex: 9, side: 5 }, footR: { pitch: 38, yaw: -6 }, armR: { hand: [0.015, 0.055, 0.60], elbowOut: 62, pron: 88, push: 20, shrug: 9 }, armL: { hand: [0.105, 0.035, 0.215], pron: 14 }, head: { pitch: 10, yaw: 3, roll: 3 } }],
  [0.315, { hips: { yaw: 22, y: -0.087, z: 0.09 }, spine: { twist: 22, flex: 10, side: 5 }, footR: { pitch: 39, yaw: -4 }, armR: { hand: [0.02, 0.052, 0.612], elbowOut: 62, pron: 90, push: 20, shrug: 9 } }],
  [0.42, { hips: { yaw: 8, z: 0.06 }, spine: { twist: 14 }, armR: { hand: [-0.04, 0.03, 0.40], elbowOut: 44, pron: 50, push: 12 }, armL: { hand: [0.09, 0.03, 0.26] } }], [0.58, { hips: { yaw: -22, y: -0.075, z: 0.015 }, spine: { twist: 3 }, armR: { hand: [-0.105, -0.02, 0.215], elbowOut: 27, pron: 15, push: 4, shrug: 5 }, footR: { pitch: 20, yaw: -36 }, head: { pitch: 6, yaw: -2, roll: -2 } }], [0.82, CLIPS.guard.pose(0)]] }), marks: { hit: 0.29 }, upper: true };
{ const p = CLIPS.punch.pose; CLIPS.punch.pose = (t) => { const o = p(t); delete o.go; return o; }; }

/* how someone carries themselves, added on top of whatever they are doing. Upper body only, so feet stay planted */
const carry = (o) => { const s = structuredClone({ ...STAND, handL: "relaxed", handR: "relaxed" }); for (const g in o) Object.assign(s[g], o[g]); return s; };
export const STYLES = {
  old: carry({ spine: { flex: 15 }, head: { pitch: 9 }, armL: { flex: 5, elbow: 34, abd: 11 }, armR: { flex: 3, elbow: 31, abd: 11 } }),
  heavy: carry({ spine: { flex: -6 }, head: { pitch: 0 }, armL: { abd: 17, elbow: 20, rot: 22 }, armR: { abd: 17, elbow: 19, rot: 22 } }),
  tough: carry({ spine: { flex: -5 }, head: { pitch: -3 }, armL: { abd: 16, elbow: 24, rot: 30, shrug: -2 }, armR: { abd: 16, elbow: 22, rot: 30, shrug: -2 } }),
  sad: carry({ spine: { flex: 10 }, head: { pitch: 22 }, armL: { abd: 3, flex: 5, shrug: -4 }, armR: { abd: 3, flex: 3, shrug: -4 } }),
  poised: carry({ spine: { flex: -4 }, head: { pitch: -2 }, armL: { abd: 4, elbow: 20, rot: 2 }, armR: { abd: 4, elbow: 18, rot: 2 } })
};

// Shared upper-body idles. The phone is fixed to the wrist in the reading
// grip. Reverse the draw to pocket it without waiting for the legs.
const read = { hand: [-.09,-.13,.32], elbowOut: 30, pron: -40, bendW: 5 };
const grip = { f: [[14,26,15],[16,30,19],[20,38,23],[29,50,30]], t: [11,22,20] };
CLIPS.phone_draw = keyed({ dur: 1, base: STAND, keys: [
  [0, { armR: HANG.armR, handR: "relaxed" }],
  [.23, { armR: { hand: [-.235,-.43,.012], elbowOut: 24, pron: 5 }, spine: { twist: 4 }, head: { pitch: 6, yaw: -7 } }],
  [.39, { armR: { hand: [-.205,-.395,.056], elbowOut: 28, pron: -4 }, handR: grip }],
  [.61, { armR: { hand: [-.185,-.29,.219], elbowOut: 32, pron: -22 }, head: { pitch: 19, yaw: -10 } }],
  [1, { armR: read, handR: grip, head: { pitch: 30, yaw: -5 }, spine: { twist: 1, flex: 5 } }]
] });
CLIPS.phone_read = keyed({ dur: 4.8, loop: true, base: STAND, keys: [
  [0, { armR: read, handR: grip, head: { pitch: 30, yaw: -5 }, spine: { twist: 1, flex: 5 } }],
  [1.6, { armR: { hand: [-.084,-.12,.313] }, head: { pitch: 27, yaw: -4, roll: -3 } }],
  [3.7, { armR: { hand: [-.099,-.14,.328] }, head: { pitch: 32, yaw: -6, roll: 1 } }],
  ...[.6, 1.95, 3.5].flatMap(t => [
    [t, { handR: grip, armR: { bendW: 5 } }],
    [t+.16, { handR: { ...grip, t: [30,32,24] }, armR: { bendW: 8 } }],
    [t+.41, { handR: { ...grip, t: [2,12,14] }, armR: { bendW: 3 } }],
    [t+.62, { handR: grip, armR: { bendW: 5 } }]
  ])
] });
CLIPS.loosen = keyed({ dur: 3.6, base: STAND, lag: { armR: .13, head: .08 }, keys: [
  [0, STAND],
  [.75, { armL: ARM({ shrug: 9, flex: 11 }), armR: ARM({ shrug: 8, flex: 7 }), head: { pitch: 7, roll: 12 }, spine: { flex: 4 }, handL: "loose", handR: "loose" }],
  [1.35, { armL: ARM({ shrug: 5, flex: -10 }), armR: ARM({ shrug: 6, flex: -9 }), spine: { flex: -6 }, head: { pitch: -5, roll: 6 } }],
  [2.15, { armL: ARM({ flex: -4 }), armR: ARM({ flex: -3 }), handL: "open", handR: "open", head: { roll: -13, pitch: 1 } }],
  [3.6, STAND]
] });
/* people standing about: arms folded, a hand on the hip, hearing somebody out, and making a point of their own */
{
  const nod = (t, y = 0, k = 1) => [[t, { head: { pitch: 1, yaw: y, roll: 0 } }], [t + 0.22, { head: { pitch: 8 * k, yaw: y } }], [t + 0.45, { head: { pitch: 0, yaw: y } }], [t + 0.66, { head: { pitch: 5 * k, yaw: y } }], [t + 0.95, { head: { pitch: 1, yaw: y } }]];
  const FOLD = { armR: { hand: [0.065, -0.205, 0.165], elbowOut: 28, pron: 5, bendW: 30, shrug: 1 }, armL: { hand: [-0.045, -0.165, 0.215], elbowOut: 30, pron: 5, bendW: 34, shrug: 1 }, handR: "loose", handL: "loose" };
  CLIPS.folded = keyed({ dur: 11, loop: true, base: { ...STAND, ...FOLD }, lag: { spine: 0.08, armL: 0.05, armR: 0.05 }, live: alive(11, 0.9, 3.67), keys: [
    [0, { ...onRight, ...FOLD, head: { yaw: -3, pitch: 1, roll: 1 } }], ...nod(1.8, -2), [4.2, { ...onRight, head: { yaw: 12, pitch: 0, roll: 0 } }], [5.4, { ...onLeft, head: { yaw: 3, pitch: 2, roll: 2 } }], ...nod(7.2, 2, 0.8), [9.6, { ...onLeft, head: { yaw: -8, pitch: 1, roll: 0 } }], [10.5, { ...onRight }]] });
  const HIP = { armL: { hand: [0.205, -0.375, 0.045], elbowOut: 74, pron: 40, bendW: -30, shrug: 2 }, handL: "loose" };
  CLIPS.listen = keyed({ dur: 9, loop: true, base: { ...STAND, ...HANG, ...HIP }, lag: { spine: 0.07, armR: 0.14 }, live: alive(9, 0.9, 3), keys: [
    [0, { ...onLeft, ...HIP, armR: HANG.armR, handR: "relaxed", head: { yaw: 2, pitch: 1, roll: 4 } }], ...nod(1.3, 2), [3.4, { head: { yaw: 0, pitch: 0, roll: -3 } }], ...nod(4.6, 0, 0.7), [6.1, { spine: { side: 4, twist: 2 }, head: { yaw: -10, pitch: 3, roll: 0 } }], [7.4, { ...onLeft, head: { yaw: 3, pitch: 1, roll: 3 } }]] });
  const L0 = { armL: { hand: [0.17, -0.31, 0.20], elbowOut: 26, pron: 12, bendW: 0, shrug: 0 }, handL: "loose" };
  CLIPS.explain = { ...keyed({ dur: 7.2, loop: true, base: { ...STAND, ...HANG }, lag: { handL: 0.06, handR: 0.06, head: 0.03 }, live: alive(7.2, 1, 3.6), keys: [
    [0, { ...onRight, ...L0, armR: HANG.armR, handR: "relaxed", head: { yaw: 0, pitch: 1, roll: 0 } }],
    [0.55, { armL: { hand: [0.15, -0.17, 0.32], elbowOut: 28, pron: -40, bendW: -10, shrug: 1 }, handL: "open", head: { yaw: -4, pitch: -1, roll: -3 } }], [0.95, { armL: { hand: [0.17, -0.225, 0.345], pron: -48, bendW: 5 }, head: { pitch: 5 } }], [1.35, { armL: { hand: [0.13, -0.19, 0.335], pron: -44, bendW: -7 }, head: { pitch: 1 } }], [1.75, { armL: { hand: [0.18, -0.235, 0.35], pron: -50, bendW: 5 }, head: { pitch: 5, yaw: -2 } }],
    [2.5, { ...L0, head: { yaw: 7, pitch: 0, roll: 2 }, spine: { flex: 0, side: -3, twist: -5 } }], [3.0, { armR: { hand: [-0.22, -0.13, 0.30], elbowOut: 32, pron: 10, bendW: -10, shrug: 2 }, handR: "loose", head: { yaw: -22, pitch: -1, roll: 0 }, spine: { flex: 0, side: -2, twist: -9 } }], [3.35, { armR: { hand: [-0.33, -0.10, 0.31], elbowOut: 34, pron: 20, bendW: -6, shrug: 3 }, handR: "open", head: { yaw: -30, pitch: 0 } }], [3.95, { armR: { hand: [-0.325, -0.11, 0.31], pron: 20 }, head: { yaw: -8, pitch: 1, roll: 0 } }],
    [4.7, { armR: { hand: [-0.17, -0.29, 0.22], elbowOut: 24, pron: 5, bendW: 0, shrug: 0 }, handR: "relaxed", ...onLeft, head: { yaw: 2, pitch: 3, roll: 3 } }], [5.3, { armR: { hand: [-0.13, -0.24, 0.30], pron: -20 }, armL: { hand: [0.13, -0.25, 0.30], elbowOut: 28, pron: -20, bendW: -4 }, handL: "loose", head: { pitch: -1 } }], [5.8, { armR: { hand: [-0.15, -0.28, 0.31], pron: -28 }, armL: { hand: [0.15, -0.29, 0.31], pron: -28 }, head: { pitch: 6 } }], [6.7, { ...L0, armR: HANG.armR, handR: "relaxed", head: { yaw: 0, pitch: 1, roll: 0 }, ...onRight }]] }), upper: true };
}
/* frightened: down on the balls of the feet, small, hands over the head, shaking a little */
CLIPS.cower = keyed({ dur: 3.6, loop: true, base: { ...STAND, hips: { x: 0, y: -0.50, z: -0.10, tilt: 38, list: 0, yaw: 8 }, spine: { flex: 36, side: 0, twist: 0 }, head: { pitch: 22, yaw: 0, roll: 0 },
    footL: { x: 0.13, z: 0.17, yaw: 10, pitch: 0, lift: 0 }, footR: { x: -0.12, z: -0.15, yaw: -10, pitch: 32, lift: 0 },
    armL: { hand: [0.085, 0.235, 0.20], elbowOut: 42, pron: 60, bendW: 18, shrug: 10 }, armR: { hand: [-0.085, 0.245, 0.185], elbowOut: 42, pron: 60, bendW: 18, shrug: 10 }, handL: "loose", handR: "loose" },
  live: (o, t) => { breathe(o, t, 1.2, 1.5); const q = Math.sin(TAU * t * 25 / 3.6), r = Math.sin(TAU * t * 32 / 3.6 + 1); o["spine.side"] += 0.35 * q; o["head.roll"] += 0.5 * r; o["armL.hand.0"] += 0.002 * r; o["armR.hand.0"] += 0.002 * q; },
  keys: [[0, { head: { yaw: -5, pitch: 23 } }], [1.3, { head: { yaw: 4, pitch: 25 }, spine: { flex: 38 } }], [1.7, { head: { yaw: 13, pitch: 15 }, spine: { flex: 34 } }], [2.4, { head: { yaw: 15, pitch: 14 } }], [2.7, { head: { yaw: -3, pitch: 24 }, spine: { flex: 38 } }]] });
for (const c of Object.values(CLIPS)) c.move ||= () => ({ x: 0, z: 0, yaw: 0 });
