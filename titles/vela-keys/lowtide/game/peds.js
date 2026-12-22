/* Stage 2: the people of Vela Keys. Every pedestrian is a unique person from
   game/human.js (random heritage, age, build, face, hair, clothes) built on the
   ~1,600-vertex body proxy.

   They walk the pavements: each street has a lane down the middle of each
   pavement (world.lanes, from city/roads.js), curving with the road. At the end
   of a lane they turn the corner on a smooth curve onto the next street, or cross
   on the zebra and carry on from the other side, or loop round a dead end. They
   stop now and then and glance at the player as they pass. Some stand about
   instead: pairs in conversation (nodding, shaking their heads, taking turns) and
   people waiting by the buildings, who break up after a while and walk on.
   They flee or duck when something goes wrong nearby (alarm), choosing the way
   that takes them away from it; take hits and go down as ragdolls (bodies clear
   once out of sight); sidestep a player running at them, and stagger if barged.
   They are recycled out of sight as the player moves. Visible walkers keep
   animating at a distance, with lighter geometry for small figures. */
import { cues } from "../sim/shared.js?v=dev";
import { poseDue } from "./crowdview.js?v=dev";
import { Sight } from "./sight.js?v=dev";
import { gait } from "./motion.js?v=dev";
import { startle, flinch, evadeTraffic } from "./reactions.js?v=dev";
import * as THREE from "three";
import { loadHumanData, Human, randomPerson } from "./human.js?v=dev";
import { typeOf } from "../data/peds.js?v=dev";
import { lanePoint, linkPath, laneEndPos } from "./world.js?v=dev";
import { AMBIENT, BUMP, PANIC, STRUCK, SHOVE, FIGHT, WON, BACKOFF, BRAWL, WAKE_HELP, HELP_RESPOND, HELD } from "./lines.js?v=dev";
import { UtilityScorer, Curves, SpatialHash2D, Steering } from "../lge/ai.js?v=dev";
const HANDS = ["Don't shoot!", "Okay, okay! Take it easy!", "Please, I've got kids!", "Whoa, whoa, whoa!", "I don't want any trouble!", "{Jesus Christ, don't shoot!|Please, don't shoot!}"];
const PAIN_LEG = ["Argh! My leg!", "Ah! God, my knee!", "Ugh—I can't run!", "Dammit, my leg!", "{Fuck! My leg!|Ow! My leg!}"];
const PAIN_INCAP = ["Argh... please, stop!", "God, it hurts... help me!", "Agh... don't shoot, I'm down!", "Please... call an ambulance...", "Ugh... I can't move!"];
const COP_INCAP = ["Argh! I'm hit—officer down!", "Dammit, my leg! Need a medic!", "Ugh... I'm down, need backup!"];
const UNEASY_LINES = ["Don't look at them...", "Keep walking, keep walking...", "Something's not right with them.", "Give them space..."];
const CONCERN_LINES = ["Hey—are you okay? You're bleeding!", "Whoa, you look hurt—need a medic?", "You alright? You're bleeding pretty bad."];

// Utility AI scorer for crowd crisis reactions (flee, cower, freeze, fight, rubberneck)
const CROWD_SCORER = new UtilityScorer([
  {
    name: "flee", weight: 1.0,
    considerations: [
      { input: (c) => 0.35 + 0.65 * c.severity },
      { input: (c) => 0.45 + 0.55 * (1 - c.brave) },
      { input: (c) => 0.45 + 0.55 * (1 - c.dNorm * 0.5) }
    ]
  },
  {
    name: "cower", weight: 1.08,
    considerations: [
      { input: (c) => (c.kind === "gun" && c.d < 10 ? 1 : 0.15) },
      { input: (c) => (c.d - 1) / 10, curve: Curves.inverse },
      { input: (c) => 0.4 + 0.6 * (1 - c.brave * 0.6) }
    ]
  },
  {
    name: "freeze", weight: 0.78,
    considerations: [
      { input: (c) => (c.d >= 6 && c.d <= 20 ? 1 : 0.2) },
      { input: (c) => 0.4 + 0.6 * c.brave },
      { input: (c) => 0.5 + 0.5 * c.severity }
    ]
  },
  {
    name: "fight", weight: 1.15,
    considerations: [
      { input: (c) => (c.canFight ? 1 : 0) },
      { input: (c) => (c.brave - 0.58) / 0.37, curve: (x) => Curves.linear(x, 1, 0) },
      { input: (c) => (c.hpNorm - 0.45) / 0.45, curve: (x) => Curves.linear(x, 1, 0) },
      { input: (c) => 0.55 + 0.45 * c.allies }
    ]
  },
  {
    name: "rubberneck", weight: 0.96,
    considerations: [
      { input: (c) => (c.d > 15 ? 1 : 0) },
      { input: (c) => (c.severity - 0.35) / 0.7, curve: Curves.inverse },
      { input: (c) => 0.4 + 0.6 * c.brave },
      { input: (c) => 0.5 + 0.5 * c.dNorm }
    ]
  }
]);

const _hitRes = { t: 1, n: null, box: null };
const _eye = new THREE.Vector3(), _to = new THREE.Vector3(), _splatPt = new THREE.Vector3(), _vUp = new THREE.Vector3(0, 1, 0);
const _qPt = { x: 0, z: 0 }, _arriveOut = { x: 0, z: 0 };
const _utilCtx = { dNorm: 0, d: 0, severity: 0, brave: 0.5, hpNorm: 1, allies: 0, armed: false, kind: "gun", aura: 0, canFight: false };
import { findBones, Ragdoll, RAG_PTS, ik, turnWorld, wpos } from "./rig.js?v=dev";
import { Body } from "./body.js?v=dev";
import { crunch } from "./ps1.js?v=dev";
import { Pulse } from "./pulse.js?v=dev";   // LGE: Pulse: active ragdolls, injuries, get-ups, idle and reaction animation
import { hitReact, react, lying, startGetup, getupStep, heldStep } from "./brawl.js?v=dev";   // fist fights: hit reactions, the get-up, chokeholds
// the same diet main.js puts everyone on at startup, for people made after it (the street's sleepers): no sheen or clearcoat
// (left on, they were the only people on the big physical shader, which some GPUs at high quality turned into a smear across the screen)
function lean(g) {
  g.traverse((m) => { const mt = m.material; if (mt && mt.isMeshPhysicalMaterial) { mt.sheen = 0; mt.clearcoat = 0; mt.iridescence = 0; mt.transmission = 0; mt.specularIntensity = 0.5; mt.needsUpdate = true; } });
  try { crunch(g, !(window.LT_SET && LT_SET.get("ps1") === false)); } catch (e) { /* fine without */ }
}

// people are drawn out to REACH[quality] metres (the small one-piece version of the same person past NEAR's detail)
const NEAR = 70, REACH = [150, 125, 105], SPAWN_MIN = 45, SPAWN_MAX = 120, CROSS_CHANCE = 0.35;
const PAIRS = 0.14, SOLO = 0.08;          // share of the crowd standing about, in pairs and alone
const GESTURES = ["agree", "headShake"];

// a walk: a polyline with its running lengths; from/to are lane ends (where it starts and arrives)
function cumul(pts) { const c = [0]; for (let i = 1; i < pts.length; i++) c.push(c[i - 1] + Math.hypot(pts[i].x - pts[i - 1].x, pts[i].z - pts[i - 1].z)); return c; }
function walk(pts, from, to, onLane) { if (pts.length < 2) pts = [pts[0], { x: pts[0].x + 0.01, z: pts[0].z }]; const cum = cumul(pts); return { pts, cum, L: cum[cum.length - 1], from, to, onLane }; }
function pointOn(w, s, out) {
  const { pts, cum } = w; s = Math.max(0, Math.min(w.L, s));
  let i = 1; while (i < cum.length - 1 && cum[i] < s) i++;
  const a = pts[i - 1], b = pts[i], seg = cum[i] - cum[i - 1] || 1, k = (s - cum[i - 1]) / seg;
  out.x = a.x + (b.x - a.x) * k; out.z = a.z + (b.z - a.z) * k; out.dx = (b.x - a.x) / seg; out.dz = (b.z - a.z) / seg;
  return out;
}
// a lane walked from one of its ends to the other (or from s toward an end)
function laneWalk(le, s0) {
  const l = le.lane, toEnd = l.ends[1 - le.end];
  let pts = l.pts.slice();
  if (s0 !== undefined) {   // part-way along: from s0 to the far end
    const p = lanePoint(l, s0); let i = 1; while (i < l.cum.length - 1 && l.cum[i] < s0) i++;
    pts = le.end === 0 ? [{ x: p.x, z: p.z }].concat(l.pts.slice(i)) : [{ x: p.x, z: p.z }].concat(l.pts.slice(0, i).reverse());
    return walk(pts, null, toEnd, l);
  }
  if (le.end === 1) pts.reverse();
  return walk(pts, le, toEnd, l);
}
// a person's looks, all from one number (so everyone online sees the same face from four bytes)
function seeded(a) { return () => { a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
export async function spawnPeds(scene, world, o = {}) {
  const D = await loadHumanData(), count = o.count ?? 18, R = Math.random;
  const lanes = world.lanes.filter((l) => l.L > 4);
  // blood and voices (gore.js, the audio engine); the listener is the player
  const gore = o.gore || null, sfx = o.sfx || {}; let ear = { x: 0, z: 0 }, lastScream = 0;
  /* Everyone playing. Alone it's you (crew stays null and nothing here runs). Online each person on the street minds one
     player at a time, whoever hurt them last or whoever's nearest: heed() picks, and ear/player0/focus are theirs.
     crew: [{ player, armed(), life, mental, isDown() }] */
  let crew = null, focus = null, actor = null;
  function mind(h) { focus = h; player0 = h.player; ear = h.player.pos; return h; }
  function closest(x, z) { let best = crew[0], bd = Infinity; for (const h of crew) { const p = h.player.pos, d = (p.x - x) ** 2 + (p.z - z) ** 2; if (d < bd) { bd = d; best = h; } } return best; }
  function heed(pd) {
    if (!crew || !crew.length) return focus;
    const p = bodyPos(pd), g = pd.grudge;
    if (g && (g.until < clock || !crew.includes(g.who))) pd.grudge = null;
    return mind(pd.grudge ? pd.grudge.who : closest(p.x, p.z));
  }
  // where the next person should turn up: near whoever has the emptiest pavements
  function thin(pd) {
    if (!crew || crew.length < 2) return player0.pos || ear;
    let best = crew[0], bn = Infinity;
    for (const h of crew) { let n = 0; const p = h.player.pos; for (const q of peds) { if (q === pd || q.cop || q.npc || !q.h.group.visible) continue; const g = q.h.group.position; if (Math.abs(g.x - p.x) < 80 && Math.abs(g.z - p.z) < 80) n++; } if (n < bn) { bn = n; best = h; } }
    return best.player.pos;
  }
  const inTheOpen = (x, z, near, min) => { if (!crew || crew.length < 2) return true; for (const h of crew) { const p = h.player.pos; if (p !== near && Math.hypot(p.x - x, p.z - z) < min) return false; } return true; };
  const bodyPos = (pd) => (pd.rag ? pd.rag.p[0] : pd.h.group.position);
  const distTo = (pd) => { const g = bodyPos(pd); return Math.hypot(g.x - ear.x, g.z - ear.z); };
  let screamIt = (pd) => { if (sfx.scream) sfx.scream(pd.voice, distTo(pd)); };
  const scream = (pd, force) => { const now = performance.now(); if (!force && now - lastScream < 900) return; lastScream = now; screamIt(pd); };
  const peds = [], tmp = { x: 0, z: 0, dx: 0, dz: 0 };
  const crowdHash = new SpatialHash2D(4);
  let activeFighters = 0, threatPollT = 0, lastThreatId = 0;
  // nobody comes or goes where they'd be seen to, by anyone playing
  let lod = 0, frameN = 0;
  const sight = new Sight(world), reach = () => o.reach || REACH[lod] || REACH[0];
  const heading = new WeakMap(), still = { v: 0, dx: 0, dz: 1, x: 0, z: 0 };     // each player's real pace and heading, by where they stand
  function follow(p, dt) {   // which way they're really going, on foot or in a car
    let h = heading.get(p); if (!h) heading.set(p, h = { ...still });
    const mx = p.x - h.x, mz = p.z - h.z, m = Math.hypot(mx, mz), k = 1 - Math.exp(-dt * 3);
    if (m < 12) { h.v += (m / dt - h.v) * k; if (m > 1e-4) { h.dx = mx / m; h.dz = mz / m; } } else h.v = 0;
    h.x = p.x; h.z = p.z;
  }
  let limit = o.shown ? Infinity : count, quiet = 6, lastExclaim = 0;            // seconds until anyone may speak again
  let refs = {}, player0 = { aimYaw: null };                           // { cars(), armed(), mental, threats, life, grab }: set by main
  let sayIt = (text, pd, mood) => { if (o.onSpeak) o.onSpeak(text, pd, mood); };
  const say = (text, pd, mood) => { quiet = 9 + R() * 8; sayIt(text, pd, mood); };
  const lineFor = (district) => { const a = AMBIENT.filter((l) => l.d === district || l.d === "any"); return a[(R() * a.length) | 0].t; };
  function rememberHostile(pd, secs = 45) { if (!pd) return; pd.mem = pd.mem || { hostileUntil: 0, friendlyUntil: 0 }; pd.mem.hostileUntil = Math.max(pd.mem.hostileUntil, clock + secs); }
  function rememberFriendly(pd, secs = 60) { if (!pd) return; pd.mem = pd.mem || { hostileUntil: 0, friendlyUntil: 0 }; pd.mem.friendlyUntil = Math.max(pd.mem.friendlyUntil, clock + secs); pd.mem.hostileUntil = 0; }

  // Shared 4-mesh phone pool so multiple simultaneous 911 witnesses never teleport a single phone mesh
  let phoneGeo = null, phoneMat = null;
  const phonePool = [];
  function acquirePhone(pd) {
    if (pd.phoneMesh) return pd.phoneMesh;
    if (!phoneGeo) {
      phoneGeo = new THREE.BoxGeometry(0.035, 0.11, 0.015);
      phoneMat = new THREE.MeshLambertMaterial({ color: 0x141418, emissive: 0x223344 });
    }
    let m = null;
    for (let i = 0; i < phonePool.length; i++) if (!phonePool[i].userData.pd) { m = phonePool[i]; break; }
    if (!m && phonePool.length < 4) { m = new THREE.Mesh(phoneGeo, phoneMat); m.visible = false; scene.add(m); phonePool.push(m); }
    if (m) { m.userData.pd = pd; pd.phoneMesh = m; pd.phoneOn = true; }
    return m;
  }
  function clearPhone(pd) {
    if (pd.phoneMesh) {
      if (pd.phoneMesh.userData.pd === pd) { pd.phoneMesh.userData.pd = null; pd.phoneMesh.visible = false; }
      pd.phoneMesh = null;
    }
    pd.phoneOn = false;
  }

  // somewhere on a pavement, at a fair distance from `near` (close is fine for the first crowd)
  // Keep the first few crowd slots inside even the shortest draw distance.
  // Sample the actual pavement polylines so long blocks have usable spots too.
  const localSpots = [];
  let spotX = Infinity, spotZ = Infinity, spotIndex = 0;
  function localSpot(pd, near) {
    if (Math.hypot(near.x-spotX, near.z-spotZ) > 10) {
      spotX = near.x; spotZ = near.z;
      localSpots.length = 0;
      for (const l of lanes) {
        if (Math.hypot(l.pts[0].x-spotX, l.pts[0].z-spotZ) > l.L+48) continue;
        for (let s = 2; s < l.L-1; s += 6) {
          const p = lanePoint(l, s);
          if (Math.hypot(p.x-spotX, p.z-spotZ) < 48) localSpots.push({l,s,p});
        }
      }
      spotIndex = Math.floor(R()*localSpots.length);
    }
    const min = pd.first ? 13 : 28;
    for (let i=0; i<localSpots.length; i++) {
      const spot = localSpots[spotIndex++ % localSpots.length];
      const d = Math.hypot(spot.p.x-near.x, spot.p.z-near.z);
      if (d >= min && d <= min+15 && inTheOpen(spot.p.x, spot.p.z, near, min) && (pd.first || !sight.sees(spot.p.x,spot.p.z,reach()))) return spot;
    }
    return null;
  }
  // a place on a pavement nobody is looking at, or past the draw distance to walk into view from. null: nowhere just now
  function spot(pd, near) {
    const far = reach(), go = heading.get(near) || still, fast = !pd.first && go.v > 8;
    if (pd.localWalker && !fast) {
      const spot = localSpot(pd, near);
      if (spot) return spot;
    }
    for (let tries = 0; tries < 60; tries++) {
      const l = lanes[(R() * lanes.length) | 0], s = R() * l.L, p = lanePoint(l, s), dx = p.x - near.x, dz = p.z - near.z, d = Math.hypot(dx, dz);
      if (pd.first) { if (d >= 6 && d <= SPAWN_MAX && inTheOpen(p.x, p.z, near, SPAWN_MIN)) return { l, s, p }; continue; }
      if (d < SPAWN_MIN || d > far + 45) continue;
      // driving: the street ahead fills first, from beyond what's drawn
      if (fast && tries < 45 && dx * go.dx + dz * go.dz < d * .6) continue;
      if (!inTheOpen(p.x, p.z, near, SPAWN_MIN)) continue;
      if ((d > far + 4 && (!crew || !sight.sees(p.x, p.z, far))) || (d <= SPAWN_MAX && !sight.sees(p.x, p.z, far))) return { l, s, p };
    }
    if (!pd.first) return null;
    const l = lanes[0]; return { l, s: 0, p: lanePoint(l, 0) };
  }
  function place(pd, near) {
    pd.wit=null;
    pd.hornUntil = pd.hurryUntil = pd.dodgeUntil = 0;
    pd.side = 0; const at = spot(pd, near);
    if (!at) { rest(pd); return false; }
    const { l, s } = at;
    pd.w = laneWalk(l.ends[R() < 0.5 ? 0 : 1], s); pd.s = 0;
    pd.resting = pd.unseen = 0; return true;
  }
  // off the street until there's somewhere out of sight to come back from
  function rest(pd) { pd.resting = .2 + R() * .3; pd.h.group.visible = false; }
  // on screen where they are now? Looked at every few steps, a different few people each time; out of sight for most of a second before it counts
  function watched(pd) {
    if (!pd.h.group.visible) return false;
    if ((frameN + pd._idx) % 10) return true;
    const g = bodyPos(pd); pd.unseen = sight.sees(g.x, g.z, reach()) ? 0 : (pd.unseen || 0) + 1;
    return pd.unseen < 3;
  }
  // at the end of a walk, at lane end le: round the corner, over the road, or (having crossed) back along this side
  function next(pd, le, crossed) {
    if (!le) { reverse(pd); return; }
    const options = [];
    if (!crossed && le.node.deg > 2) options.push(["cross", le.cross]);
    options.push(["corner", le.corner]);
    if (crossed) options.push(["lane", le]);
    let pick;
    if (pd.fear) {   // frightened: whichever way ends furthest from the danger
      let best = -1; for (const o of options) { const e = o[0] === "lane" ? laneEndPos(o[1].lane.ends[1 - o[1].end]) : laneEndPos(o[1]); const d = Math.hypot(e.x - pd.fear.x, e.z - pd.fear.z); if (d > best) { best = d; pick = o; } }
    } else if (crossed) pick = options[R() < 0.5 ? 0 : 1];                                   // round the corner, or back along this side
    else pick = options[0][0] === "cross" && R() < CROSS_CHANCE ? options[0] : options[options.length - 1];
    const [kind, to] = pick;
    if (kind === "lane") { pd.w = laneWalk(le); pd.s = 0; return; }
    const lp = linkPath(le, to, kind);
    pd.w = walk(lp.pts, le, to, null); pd.w.kind = kind; pd.s = 0;
  }
  function arrived(pd) {
    const w = pd.w;
    if (w.onLane) next(pd, w.to, false);                       // end of a pavement: decide at the junction
    else if (w.kind === "cross") next(pd, w.to, true);         // over the road: carry on from this side
    else { pd.w = laneWalk(w.to); pd.s = 0; }                 // round the corner: down the new street
  }
  // turn round where they are (frightened the other way)
  function reverse(pd) {
    const w = pd.w, pts = w.pts.slice().reverse(), r = walk(pts, w.to, w.from, w.onLane);
    r.kind = w.kind; pd.s = Math.max(0, w.L - pd.s); pd.w = r;
    if (!r.to && w.onLane) {   // started mid-lane: aim at the lane end behind them
      const l = w.onLane, a = laneEndPos(l.ends[0]), b = laneEndPos(l.ends[1]), e = pts[pts.length - 1];
      r.to = Math.hypot(a.x - e.x, a.z - e.z) < Math.hypot(b.x - e.x, b.z - e.z) ? l.ends[0] : l.ends[1];
    }
  }
  // a spot by the buildings for someone (and maybe a friend) to stand and talk
  function placeStand(pd, near) {
    pd.wit=null;
    if (pd.st?.mate) pd.st.mate.wit=null;
    const at = spot(pd, near);
    if (!at) { const m = pd.st?.mate; breakUp(pd); rest(pd); if (m) rest(m); return false; }
    const { l, s, p } = at;
    const cx = p.x + p.ox * 0.95, cz = p.z + p.oz * 0.95;   // toward the buildings
    const out = Math.atan2(-p.ox, -p.oz), t = 25 + R() * 70, m = pd.st && pd.st.mate;
    if (!m) { pd.st = { x: cx, z: cz, yaw: out + (R() - 0.5) * 1.2, t, lead: true, mate: null, l, s }; return; }
    // two people half facing each other, opened a little toward the street
    const ax = cx - p.tx * 0.55, az = cz - p.tz * 0.55, bx = cx + p.tx * 0.55, bz = cz + p.tz * 0.55;
    const yawA = Math.atan2(bx - ax, bz - az), yawB = yawA + Math.PI, open = 0.35;
    pd.st = { x: ax, z: az, yaw: yawA - open * Math.sign(Math.sin(yawA - out)), t, lead: true, mate: m, l, s: Math.max(0, s - 0.55) };
    m.st = { x: bx, z: bz, yaw: yawB - open * Math.sign(Math.sin(yawB - out)), t, lead: false, mate: pd, l, s: Math.min(l.L, s + 0.55) };
  }
  // back into the crowd as a fresh face somewhere out of sight
  function resetInjury(pd) {
    if (gore && gore.clearBody) gore.clearBody(pd);
    pd.limp = null; pd.incap = null; pd.ko = null; pd.legDmg = { L: 0, R: 0 }; pd.armDmg = { L: 0, R: 0 }; pd.armHurt = 0; pd.limpDrip = 0;
    Pulse.reset(pd);
  }
  function revive(pd, near) {
    if (api.onNew) api.onNew(pd);
    clearPhone(pd);
    resetInjury(pd);
    pd.react = pd.getup = pd.held = pd.brawl = null;
    pd.flinch = 0; pd.dead = false; pd.rag = null; pd.carried = false; pd.stowedIn = null; pd.hp = 100; pd.fear = null; pd.cower = 0; pd.stagger = 0; pd.pause = 0; pd.stare = null; pd.st = null; pd.down = 0; pd.free = null; pd.anger = 0;
    pd.calling = null; pd.hands = 0; pd.gunK = 0; pd.noPoliceCall = false; pd.wokeFromKo = false; pd.helpCallT = 0; pd.helpCd = 0; pd.leaving = 0; pd.defuseTries = 0; pd.mentalCounted = false; pd.mentalDefused = false;
    pd.mem = null; pd.gp = null; pd.talked = false;
    if (pd.baseSpeed) pd.speed = pd.baseSpeed;
    place(pd, near); pd.h.group.visible = false; pd.benched = false;
  }
  // non-lethal knockout (blunt melee): limp ragdoll, alive, can be picked up & stowed in trunk; wakes up calling bystanders for help (never police)
  function knockOut(pd, hit) {
    clearPhone(pd);
    const wasDown = !!(pd.ko || pd.incap);
    pd.react = pd.getup = pd.held = pd.brawl = null;
    pd.down = 0; pd.free = null; pd.calling = null; pd.hands = 0; pd.gunK = 0; pd.fear = null; pd.cower = 0; pd.incap = null;
    if (pd.st) breakUp(pd.st.lead ? pd : pd.st.mate);
    pd.B = pd.B || findBones(pd.h.group);
    if (!pd.B) { pd.stagger = 2.0; return; }
    pd.dead = false;
    pd.hp = Math.max(16, Math.min(pd.hp, 32));
    if (!pd.rag) {
      pd.h.group.updateMatrixWorld(true);
      pd.rag = new Ragdoll(pd.B, world, new THREE.Vector3(pd.vx || 0, 0, pd.vz || 0), hit);
    } else if (hit && hit.point && hit.dir) {
      pd.rag.impulse(hit.point, hit.dir, hit.force || 4.5, hit.zone);
      pd.rag.sleep = 0;
    }
    Pulse.limp(pd);   // out cold: whatever was holding them up lets go
    pd.ko = { t: 15 + R() * 9 };
    if (sfx.grunt) sfx.grunt(pd.voice, distTo(pd));
    if (!wasDown && hit && hit.byPlayer && o.onDisable) o.onDisable(pd, "ko");
  }
  // woken up from being knocked out: cannot call police, calls out to nearby pedestrians & NPCs for help
  function callForHelp(pd) {
    if (!pd || pd.dead || pd.ko || pd.incap || pd.inCar || pd.stowedIn) return;
    const g = pd.h.group.position;
    say(pick(WAKE_HELP), pd, "scared");
    let responded = 0;
    for (let i = 0; i < peds.length; i++) {
      const o2 = peds[i];
      if (o2 === pd || o2.dead || o2.ko || o2.incap || o2.down > 0 || o2.inCar || o2.stowedIn || o2.cop || !o2.h.group.visible) continue;
      if (o2.benched && !o2.homeless && !o2.npc && !(o2.driver && o2.out)) continue;
      const g2 = o2.h.group.position, d = Math.hypot(g2.x - g.x, g2.z - g.z);
      if (d > 24) continue;
      const dPlayer = Math.hypot(g2.x - ear.x, g2.z - ear.z);
      if (!o2.npc && o2.brave > 0.52 && dPlayer < 18 && responded < 2) {
        responded++;
        if (o2.st) breakUp(o2.st.lead ? o2 : o2.st.mate);
        o2.anger = Math.max(o2.anger || 0, 3.0);
        if (responded === 1) say(pick(HELP_RESPOND), o2, "angry");
        squareUp(o2);
      } else if (!o2.npc && !o2.fear) {
        if (o2.st) breakUp(o2.st.lead ? o2 : o2.st.mate);
        // Flee away from the attacker (player), not the victim asking for help!
        o2.fear = { x: ear.x, z: ear.z, t: 9 + R() * 5 };
        if (o2.w) { pointOn(o2.w, o2.s + 2, tmp); const a1 = Math.hypot(tmp.x - ear.x, tmp.z - ear.z); pointOn(o2.w, Math.max(0, o2.s - 2), tmp); if (a1 < Math.hypot(tmp.x - ear.x, tmp.z - ear.z)) reverse(o2); }
      }
    }
  }
  function wakeFromKo(pd) {
    if (!pd || !pd.rag) { if (pd) pd.ko = null; return; }
    const g = pd.h.group, h = pd.rag.p[0];
    g.position.set(h.x, world.heightAt(h.x, h.z), h.z);
    Pulse.handback(pd, g, g.position.y);   // the clips ease in from where the body lay
    pd.rag = null; pd.ko = null;
    pd.noPoliceCall = true;
    pd.wokeFromKo = true;
    pd.helpCallT = 13;
    pd.helpCd = 3.8 + R() * 2.0;
    pd.anger = 0;
    if (!pd.w) lane(pd);
    pd.fear = { x: ear.x, z: ear.z, t: 14 };
    pd.free = { mode: "back", cd: 0, punch: 0, t: 0 };
    callForHelp(pd);
  }
  // successfully defused: calm down, cancel any 911 call / fight / help shout, and briskly walk away
  function defuseLeave(pd, fromX, fromZ) {
    if (!pd || pd.dead || pd.ko || pd.incap) return;
    clearPhone(pd);
    pd.calling = null; pd.anger = 0; pd.fear = null; pd.hands = 0; pd.cower = 0; pd.helpCallT = 0;
    pd.leaving = 18;
    rememberFriendly(pd, 60);
    if (pd.st) breakUp(pd.st.lead ? pd : pd.st.mate);
    if (!pd.w) lane(pd);
    if (pd.w) {
      pointOn(pd.w, pd.s + 2, tmp); const a1 = Math.hypot(tmp.x - fromX, tmp.z - fromZ);
      pointOn(pd.w, Math.max(0, pd.s - 2), tmp);
      if (a1 < Math.hypot(tmp.x - fromX, tmp.z - fromZ)) reverse(pd);
    }
    if (pd.free) pd.free = { mode: "back", cd: 0, punch: 0, t: 0 };
  }
  // non-lethal disabling hit (legs/arms): drops into live pain-writhing ragdoll, sitting/rolling and clutching the wound
  function incapacitate(pd, hit) {
    clearPhone(pd);
    const wasDisabled = !!(pd.incap || pd.ko);
    pd.down = 0; pd.ko = null; pd.free = null; pd.calling = null; pd.hands = 0; pd.gunK = 0; pd.fear = null; pd.cower = 0;
    if (pd.st) breakUp(pd.st.lead ? pd : pd.st.mate);
    pd.B = pd.B || findBones(pd.h.group);
    if (!pd.B) { pd.limp = (hit && (hit.zone === "legL" || hit.zone === "armL")) ? "L" : "R"; return; }
    pd.dead = false;
    pd.hp = Math.max(18, Math.min(pd.hp, 38));
    const hadRag = !!pd.rag;
    // LGE: Pulse: a round or a blade doesn't throw them; the legs or the pain take them down (to the knees first)
    const soft = !!(hit && !hit.car && !hit.blast && (!hit.melee || hit.blade)) && !!(Pulse.ctl(pd) || (!pd.rag && Pulse.can(pd)));
    if (!pd.rag) {
      pd.h.group.updateMatrixWorld(true);
      pd.rag = new Ragdoll(pd.B, world, new THREE.Vector3(pd.vx || 0, 0, pd.vz || 0), soft ? { calm: true } : hit);
      if (soft) Pulse.shove(pd, hit, hit.zone);
    } else if (soft) {
      Pulse.shove(pd, hit, hit.zone);
    } else if (hit && hit.point && hit.dir) {
      pd.rag.impulse(hit.point, hit.dir, hit.force || 3.8, hit.zone);
    }
    { const c = Pulse.drive(pd, { state: soft ? "kneel" : "fall" }); if (c && (c.state === "balance" || c.state === "stood" || c.state === "rise")) c.go(soft ? "kneel" : "fall"); }   // they go down holding the wound (to the knees first when nothing threw them)
    const zone = (hit && hit.zone) || "legL";
    pd.incap = { zone, side: (zone === "legL" || zone === "armL") ? "L" : "R", t: 45, groanT: 0.35, bleedT: 1.8, rollDir: R() < 0.5 ? 1 : -1 };
    if (gore && !hadRag) gore.pool(() => (pd.rag ? pd.rag.p[0] : null));
    if (sfx.grunt) sfx.grunt(pd.voice, distTo(pd));
    say(pick(pd.cop ? COP_INCAP : PAIN_INCAP), pd, "scared");
    if (!wasDisabled && hit && hit.byPlayer && o.onDisable) o.onDisable(pd, "incap");
  }
  /* how they die on their feet (rig.js behaviours): a headshot drops them where they stand; a chest, neck
     or gut wound has them clutch it, go down on their knees, then over; with the head gone they kneel and
     topple, or just fall. Blasts, cars, bats and anyone already on the ground stay pure ragdoll. */
  function deathMove(pd, hit, hadRag) {
    if (hadRag || !hit || hit.blast || hit.car || (hit.melee && !hit.blade)) return null;
    const z = hit.zone || "chest";
    if (hit.decap || pd.headless) return R() < 0.72 ? { kind: "kneel", stagger: 0.2 + R() * 0.35, kneel: 0.5 + R() * 1.0 } : { kind: "collapse" };
    if (z === "head") return { kind: "collapse" };
    if ((hit.force || 4) > 7.5 && R() < 0.5) return null;   // a point-blank shotgun blast just takes them off their feet
    if (z === "neck") return { kind: "kneel", clutch: "neck" };
    if (z === "pelvis") return { kind: "kneel", clutch: "gut", fall: R() < 0.6 ? "side" : "front" };
    return { kind: "kneel", clutch: "chest" };
  }
  function die(pd, hit) {
    clearPhone(pd);
    pd.down = 0; pd.ko = null; pd.free = null; pd.calling = null; pd.hands = 0; pd.gunK = 0; pd.incap = null; pd.limp = null; pd.armHurt = 0; pd.helpCallT = 0;
    if (pd.st) breakUp(pd.st.lead ? pd : pd.st.mate);
    pd.B = pd.B || findBones(pd.h.group);
    pd.dead = true; pd.fear = null;
    if (!pd.B) { pd.h.group.visible = false; return; }
    const hadRag = !!pd.rag, mv = deathMove(pd, hit, hadRag);
    // LGE: Pulse: the body fights on while it goes (a wound to the body: staggering, holding it, sagging
    // down; a car or a blast: the reflexes for the second it takes); a headshot just drops them
    const zone = (hit && hit.zone) || "chest", hard = hit && hit.car ? hit.speed || 0 : hit && hit.blast ? 8 : 0;
    const secs = !hit || zone === "head" || hit.decap || pd.headless ? 0 : hit.car || hit.blast ? 0.5 + R() * 0.6 : hit.melee && !hit.blade ? 0.8 + R() * 0.8 : Pulse.dyingSecs(zone);
    if (pd.rag) {
      if (hit && hit.point && hit.dir) { if (Pulse.ctl(pd) && !hit.car && !hit.blast) Pulse.shove(pd, hit, zone); else pd.rag.impulse(hit.point, hit.dir, hit.force || 5, hit.zone); }
      pd.rag.sleep = 0;
      if (secs) Pulse.drive(pd, { dying: secs, hard }); else Pulse.limp(pd);
    } else {
      pd.h.group.updateMatrixWorld(true);
      // a bullet doesn't throw a body: a small push, and the dying does the rest
      const reflex = secs > 0 && Pulse.can(pd), mom = reflex && !hit.car && !hit.blast;
      pd.rag = new Ragdoll(pd.B, world, new THREE.Vector3(pd.vx || 0, 0, pd.vz || 0), mom ? { calm: true } : mv ? { ...hit, force: (hit.force || 4) * 0.28, calm: true } : hit);
      if (mom) Pulse.shove(pd, hit, zone);   // the round's momentum; the dying is the muscles giving out
      if (!(reflex && Pulse.drive(pd, { dying: secs, hard }))) { if (mv) pd.rag.behave(mv.kind, { ...mv, dir: hit.dir }); }
    }
    if (pd.cutBones && pd.cutBones.length) pd.rag.cutBones = pd.cutBones;
    if (hit && hit.blast && hit.from) pd.rag.blast(hit.from, hit.force || 11, (hit.blastDist ?? 5) < 4.5);
    if (gore && !hadRag) gore.pool(() => (pd.rag ? pd.rag.p[0] : null));
  }
  // done talking: walk on from where they stood, easing back onto the lane
  function breakUp(pd) {
    if (!pd || !pd.st) return;
    const mate = pd.st.mate;
    for (const q of [pd, mate]) {
      if (!q || !q.st) continue;
      const st = q.st; q.w = laneWalk(st.l.ends[R() < 0.5 ? 0 : 1], st.s); q.s = 0;
      pointOn(q.w, 0, tmp); q.side = (st.x - tmp.x) * -tmp.dz + (st.z - tmp.z) * tmp.dx;   // start where they stood
      q.pause = R() * 1.5; q.st = null;
    }
  }

  const newLook = (seed) => { seed = seed ?? (R() * 4294967296) >>> 0; const r = seeded(seed); const p = randomPerson(r), kind = typeOf(seed); if (kind) Object.assign(p, kind.look); return { seed, r, p, kind }; };
  const human = (p, opts) => (o.shown ? Human.slowly(D, p, opts) : new Human(D, p, opts));   // online, people arrive while you play
  async function make(near, look) {
    const { seed, r, p, kind } = newLook(look);
    const h = await human(p, { lod: p.sex < 0.5 ? "female1605" : "male1591" });
    h.group.traverse((m) => { if (m.isMesh) { m.castShadow = m.name === "body"; m.receiveShadow = false; } });
    const mixer = new THREE.AnimationMixer(h.group), act = {};
    for (const c of h.clips) { act[c.name] = mixer.clipAction(c); act[c.name].play(); act[c.name].setEffectiveWeight(0); }
    const head = h.bones.find((b) => b.name === "head"), neck = h.bones.find((b) => b.name === "neck01");
    const spd = 1.15 + R() * 0.45;
    const pd = { seed, voice: { female: p.sex < 0.5, pitch: 0.92 + r() * 0.16, age: p.age }, h, mixer, act, head, neck, w: null, s: 0, speed: spd, baseSpeed: spd, run: 4.3 + R() * 1.4, pause: 0, wW: 1, rW: 0, cW: 0, first: true, fear: null, cower: 0, hp: 100, dead: false, rag: null, vx: 0, vz: 0,
      side: 0, look: 0, stagger: 0, st: null, gW: 0, gT: 0, gest: null,
      brave: R(), anger: 0, bumpT: -9, down: 0, free: null };   // brave: who squares up, who shoves back, who runs
    if (kind && kind.brave !== undefined) pd.brave = kind.brave;
    pd.localWalker = peds.length % 20 < 10;
    place(pd, near); pd.first = false;
    act.run.setEffectiveWeight(0); act.idle.setEffectiveWeight(0); act.walk.setEffectiveWeight(1);
    act.walk.time = R() * act.walk.getClip().duration;
    scene.add(h.group);
    peds.push(pd);
    return pd;
  }
  // the police: the same people, in navy, kept off the street until they're called (police.js drives them)
  async function makeCop(look) {
    const { seed, r, p } = newLook(look); p.outfit = p.sex < 0.5 ? "female_casualsuit02" : "male_worksuit01"; p.shoes = "shoes01"; p.hat = null; p.age = 26 + ((r() * 22) | 0);
    const h = await human(p, { lod: p.sex < 0.5 ? "female1605" : "male1591" });
    h.group.traverse((m) => { if (!m.isMesh) return; m.receiveShadow = false; if (m.name === "outfit" || m.name === "shoes") { m.material = m.material.clone(); m.material.color.set(m.name === "outfit" ? 0x2b3b6e : 0x151515); } });
    const mixer = new THREE.AnimationMixer(h.group), act = {};
    for (const c of h.clips) { act[c.name] = mixer.clipAction(c); act[c.name].play(); act[c.name].setEffectiveWeight(0); }
    act.idle.setEffectiveWeight(1);
    const head = h.bones.find((b) => b.name === "head");
    const helmet = new THREE.Group();
    const hMat = new THREE.MeshLambertMaterial({ color: 0x181b20, flatShading: true });
    helmet.add(new THREE.Mesh(new THREE.SphereGeometry(0.125, 10, 8, 0, Math.PI * 2, 0, Math.PI * 0.62), hMat));
    const visor = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.055, 0.06), new THREE.MeshLambertMaterial({ color: 0x0d141c }));
    visor.position.set(0, 0.015, 0.095); helmet.add(visor);
    helmet.position.set(0, 0.055, -0.005); helmet.visible = false;
    if (head) head.add(helmet);
    const pd = { seed, cop: true, swat: false, helmet, active: false, voice: { female: p.sex < 0.5, pitch: 0.95 + r() * 0.1, age: p.age }, h, mixer, act, head, neck: h.bones.find((b) => b.name === "neck01"),
      speed: 1.6, baseSpeed: 1.6, run: 5.2 + R() * 0.6, wW: 0, rW: 0, cW: 0, hp: 100, dead: false, rag: null, vx: 0, vz: 0, side: 0, stagger: 0, down: 0, free: null, anger: 0, bumpT: -9, brave: 1, fear: null, cower: 0, pause: 0 };
    h.group.visible = false; scene.add(h.group); peds.push(pd); return pd;
  }
  function setSwat(pd, on) {
    if (!pd || !pd.cop) return;
    pd.swat = !!on;
    if (pd.helmet) pd.helmet.visible = pd.swat;
    pd.h.group.traverse((m) => { if (m.isMesh && m.name === "outfit" && m.material) m.material.color.set(pd.swat ? 0x1b1e24 : 0x2b3b6e); });
  }
  // someone behind a counter: an ordinary person, kept off the street (interiors.js places them)
  // someone to drive the cars near the player (vehicles.js seats them), kept off the street until then
  async function makeDriver(look) {
    const { seed, r, p } = newLook(look), h = await human(p, { lod: p.sex < 0.5 ? "female1605" : "male1591" });
    h.group.traverse((m) => { if (m.isMesh) m.receiveShadow = false; });
    const mixer = new THREE.AnimationMixer(h.group), act = {};
    for (const c of h.clips) { act[c.name] = mixer.clipAction(c); act[c.name].play(); act[c.name].setEffectiveWeight(0); }
    act.idle.setEffectiveWeight(1);
    const spd = 1.2 + R() * 0.4;
    const pd = { seed, driver: true, out: false, inCar: null, voice: { female: p.sex < 0.5, pitch: 0.92 + r() * 0.16, age: p.age }, h, mixer, act, head: h.bones.find((b) => b.name === "head"), neck: h.bones.find((b) => b.name === "neck01"),
      speed: spd, baseSpeed: spd, run: 4.3 + R() * 1.4, wW: 0, rW: 0, cW: 0, hp: 100, dead: false, rag: null, vx: 0, vz: 0, side: 0, stagger: 0, down: 0, free: null, anger: 0, bumpT: -9, brave: R(), fear: null, cower: 0, pause: 0, w: null, s: 0, gW: 0, gT: 0, gest: null, look: 0, st: null };
    h.group.visible = false; scene.add(h.group); peds.push(pd); return pd;
  }
  // a driver back in the pool (out of sight, ready for the next car)
  function toPool(pd) {
    clearPhone(pd);
    resetInjury(pd);
    Object.assign(pd, { out: false, inCar: null, dead: false, rag: null, carried: false, stowedIn: null, ko: null, noPoliceCall: false, wokeFromKo: false, helpCallT: 0, helpCd: 0, leaving: 0, defuseTries: 0, mentalCounted: false, mentalDefused: false, wit: null, gp: null, mem: null, talked: false, hp: 100, fear: null, cower: 0, stagger: 0, pause: 0, down: 0, free: null, anger: 0, calling: null, hands: 0, gunK: 0 });
    if (pd.baseSpeed) pd.speed = pd.baseSpeed;
    pd.h.group.visible = false;
  }
  // the nearest pavement lane to where they are, to walk on from (without moving them)
  function lane(pd) {
    const g = pd.h.group.position; let best = null, bd = Infinity;
    for (const l of lanes) { if (Math.abs(l.pts[0].x - g.x) > 160 || Math.abs(l.pts[0].z - g.z) > 160) continue; for (let i = 0; i < l.pts.length; i++) { const q = l.pts[i], d = (q.x - g.x) ** 2 + (q.z - g.z) ** 2; if (d < bd) { bd = d; best = { l, s: l.cum[i] }; } } }
    if (!best) best = { l: lanes[0], s: 0 };
    pd.w = laneWalk(best.l.ends[R() < 0.5 ? 0 : 1], best.s); pd.s = 0; pd.side = 0;
  }
  // someone sleeping rough: the same person as the rest of the crowd, in worn clothes. streetlife.js camps them.
  // rise stays null while they're on the ground, and 0 once they've stood, so a scare plays the get-up before they run.
  async function makeHomeless(look) {
    const { seed, r, p } = newLook(look); p.age = 30 + ((r() * 35) | 0);
    const h = new Human(D, p, { lod: p.sex < 0.5 ? "female1605" : "male1591" });
    const grime = [0x5a5040, 0x4a4a3a, 0x6a5a48, 0x3a3a40][(r() * 4) | 0];
    h.group.traverse((m) => { if (!m.isMesh) return; m.receiveShadow = false; if (m.name === "outfit" || m.name === "shoes" || m.name === "hat") { m.material = m.material.clone(); m.material.color.multiply(new THREE.Color(grime)).multiplyScalar(1.6); } });
    const mixer = new THREE.AnimationMixer(h.group), act = {};
    for (const c of h.clips) { act[c.name] = mixer.clipAction(c); act[c.name].play(); act[c.name].setEffectiveWeight(0); }
    act.idle.setEffectiveWeight(1);
    const spd = 1.05 + R() * 0.35;
    const pd = { seed, extra: true, homeless: true, out: false, rise: null, voice: { female: p.sex < 0.5, pitch: 0.86 + r() * 0.12, age: p.age }, h, mixer, act, head: h.bones.find((b) => b.name === "head"), neck: h.bones.find((b) => b.name === "neck01"),
      speed: spd, baseSpeed: spd, run: 4.1 + R() * 1.1, wW: 0, rW: 0, cW: 0, hp: 100, dead: false, rag: null, vx: 0, vz: 0, side: 0, stagger: 0, down: 0, free: null, anger: 0, bumpT: -9, brave: R(), fear: null, cower: 0, pause: 0, w: null, s: 0, gW: 0, gT: 0, gest: null, look: 0, st: null };
    lean(h.group); h.group.visible = false; scene.add(h.group); peds.push(pd); return pd;
  }
  // onto the street at (x, z): back to the nearest pavement and on with their day (running if scared)
  function toStreet(pd, x, z, opt = {}) {
    let best = null, bd = Infinity;
    for (const l of lanes) { if (Math.abs(l.pts[0].x - x) > 160 || Math.abs(l.pts[0].z - z) > 160) continue; for (let i = 0; i < l.pts.length; i++) { const q = l.pts[i], d = (q.x - x) ** 2 + (q.z - z) ** 2; if (d < bd) { bd = d; best = { l, s: l.cum[i] }; } } }
    if (!best) best = { l: lanes[0], s: 0 };
    pd.w = laneWalk(best.l.ends[R() < 0.5 ? 0 : 1], best.s); pd.s = 0; pd.side = 0;
    pd.inCar = null; pd.resting = 0; if (pd.driver) pd.out = true;
    const g = pd.h.group; g.position.set(x, world.heightAt(x, z), z); g.rotation.set(0, g.rotation.y, 0); g.visible = true;
    pd.free = { mode: "back", cd: 0, punch: 0, t: 0 };
    if (opt.scared) { pd.fear = { x: ear.x, z: ear.z, t: 12 + R() * 6 }; }
    pd.wW = 0; pd.rW = 0;
  }
  async function makeNpc(detailed=false) {
    const p = randomPerson(R), h = new Human(D, p, detailed ? {} : { lod: p.sex < 0.5 ? "female1605" : "male1591" });
    h.group.traverse((m) => { if (m.isMesh) m.receiveShadow = false; });
    const mixer = new THREE.AnimationMixer(h.group), act = {};
    for (const c of h.clips) { act[c.name] = mixer.clipAction(c); act[c.name].play(); act[c.name].setEffectiveWeight(0); }
    act.idle.setEffectiveWeight(1);
    const pd = { npc: true, inUse: false, voice: { female: p.sex < 0.5, pitch: 0.92 + R() * 0.16, age: p.age }, h, mixer, act, head: h.bones.find((b) => b.name === "head"), neck: h.bones.find((b) => b.name === "neck01"),
      speed: 1.3, baseSpeed: 1.3, run: 4.5, wW: 0, rW: 0, cW: 0, hp: 100, dead: false, rag: null, vx: 0, vz: 0, side: 0, stagger: 0, down: 0, free: null, anger: 0, bumpT: -9, brave: 0.2, fear: null, cower: 0, pause: 0 };
    h.group.visible = false; scene.add(h.group); peds.push(pd); return pd;
  }
  // a bone can say whose it is (a wound goes over the network as "this person's left arm")
  const own = (pd) => { for (const b of pd.h.bones) Object.defineProperty(b.userData, "of", { value: pd, configurable: true }); return pd; };
  { const push = peds.push; peds.push = (pd) => { if (pd.h.bones) own(pd); return push.call(peds, pd); }; }
  for (let i = 0; i < count; i++) {
    await make(o.near || world.spawn);
    if (o.progress) o.progress((i + 1) / count);
    await new Promise((r) => setTimeout(r));   // one person at a time, so the loading screen keeps moving
  }
  // some of the crowd stands about instead of walking (spread through the list, so a lower limit keeps a mix)
  for (let i = 2; i < peds.length; i++) {
    const r = R(), a = peds[i], b = peds[i + 1];
    if (r < PAIRS && b) { a.st = { mate: b }; a.first = b.first = true; placeStand(a, o.near || world.spawn); a.first = b.first = false; i++; }
    else if (r < PAIRS + SOLO) { a.first = true; placeStand(a, o.near || world.spawn); a.first = false; }
  }

  const look = new THREE.Quaternion(), up = new THREE.Vector3(0, 1, 0);
  // head and neck turn toward the player when they're close and in front
  function glance(pd, g, toPx, toPz, d, dt) {
    const fx = Math.sin(g.rotation.y), fz = Math.cos(g.rotation.y);
    const facing = (toPx * fx + toPz * fz) / (d || 1);
    const want = d < 6 && facing > -0.1 ? THREE.MathUtils.clamp(Math.atan2(toPx * fz - toPz * fx, toPx * fx + toPz * fz), -1.1, 1.1) : 0;
    pd.look += (want - pd.look) * Math.min(1, dt * 3);
    if (Math.abs(pd.look) > 0.01) {
      if (pd.head) { look.setFromAxisAngle(up, pd.look * 0.55); pd.head.quaternion.premultiply(look); }
      if (pd.neck) { look.setFromAxisAngle(up, pd.look * 0.3); pd.neck.quaternion.premultiply(look); }
    }
    return facing;
  }
  /* ---- a gun on them ----
     Only once they've seen it (with LOS check so walls block aiming). From behind they don't know: they carry on,
     now and then glancing back, and one who catches you at it mostly crouches and bolts (sometimes they turn and
     put their hands up instead). Head-on with a clean shot most put their hands up (the bold and the far are
     likelier to just run). Hands up and you close, a bold one may go for the gun (refs.grab: gunpoint.js runs
     the struggle). pd.gp holds where they are: unaware | glance | hands | fled | grab | shooter. */
  function aimedAt(x, z, px, pz, d) {
    const P = player0; if (!refs.armed || P.aimYaw === null || P.aimYaw === undefined || P.talking || d > 20 || !refs.armed()) return false;
    const want = Math.atan2(x - px, z - pz), off = Math.abs(Math.atan2(Math.sin(want - P.aimYaw), Math.cos(want - P.aimYaw)));
    return off < 0.12 + 1.2 / Math.max(2, d);
  }
  function seesYou(g, px, pz) {
    const tx = px - g.position.x, tz = pz - g.position.z, L = Math.hypot(tx, tz) || 1;
    return (Math.sin(g.rotation.y) * tx + Math.cos(g.rotation.y) * tz) / L > 0.2;   // within ~78 degrees of where they're facing
  }
  function duckRun(pd, px, pz) {
    pd.hands = 0; pd.gp = { mode: "fled", turned: true, fromGunpoint: true }; pd.cower = 0.45 + R() * 0.45; pd.pause = 0;
    pd.fear = { x: px, z: pz, t: 12 + R() * 6 };
    rememberHostile(pd, 60);
    if (pd.w) { pointOn(pd.w, pd.s + 2, tmp); const a1 = Math.hypot(tmp.x - px, tmp.z - pz); pointOn(pd.w, Math.max(0, pd.s - 2), tmp); if (a1 < Math.hypot(tmp.x - px, tmp.z - pz)) reverse(pd); }
    if (R() < 0.6) { quiet = Math.min(quiet, 0); say(pick(PANIC), pd, "scared"); } else scream(pd);
  }
  function handsUp(pd, g) {
    pd.gp = { mode: "hands", held: 0, fromGunpoint: true }; pd.hands = 1.4; pd.fear = null; pd.cower = 0;
    rememberHostile(pd, 65);
    if (quiet <= 0.5 || R() < 0.6) say(R() < 0.65 ? pick(HANDS) : pick(HELD), pd, "scared");
    // the people around them scatter (not them: they're frozen)
    const q = g.position;
    crowdHash.forEachNear(q.x, q.z, 8.5, (o2) => {
      if (o2 === pd || o2.fear || o2.gp || o2.free) return;
      if (o2.st) breakUp(o2.st.lead ? o2 : o2.st.mate || o2);
      o2.fear = { x: q.x, z: q.z, t: 8 + R() * 6 }; o2.pause = 0.2 + R() * 0.5; o2.stare = { x: q.x, z: q.z, t: o2.pause };
      if (o2.w) { pointOn(o2.w, o2.s + 2, tmp); const a1 = Math.hypot(tmp.x - q.x, tmp.z - q.z); pointOn(o2.w, Math.max(0, o2.s - 2), tmp); if (a1 < Math.hypot(tmp.x - q.x, tmp.z - q.z)) reverse(o2); }
    });
  }
  // each frame for someone in range; returns true while they're frozen (hands up, the struggle, a gun on you)
  function gunpoint(pd, g, px, pz, d, dt) {
    let gp = pd.gp;
    if (gp && (gp.mode === "grab" || gp.mode === "shooter")) return true;   // gunpoint.js has them
    if (pd.cop || pd.npc || pd.free || pd.homeless || pd.dead || pd.incap || pd.down > 0) return false;
    const x = g.position.x, z = g.position.z;
    let aimed = aimedAt(x, z, px, pz, d);
    // Throttled zero-alloc LOS check so aiming through concrete walls never triggers gunpoint reactions
    if (aimed) {
      pd.gpLosT = (pd.gpLosT || 0) - dt;
      if (pd.gpLosT <= 0) {
        pd.gpLosT = 0.12;
        _eye.set(px, (player0.pos ? player0.pos.y : 0) + 1.45, pz);
        _to.set(x, g.position.y + 1.35, z);
        pd.gpLos = world.grid.hitInto(_eye, _to, true, _hitRes).t >= 0.96;
      }
      if (pd.gpLos === false) aimed = false;
    } else {
      pd.gpLosT = 0;
    }
    if (gp && gp.mode === "fled") { if (!pd.fear && !aimed) pd.gp = null; return false; }
    if (!aimed) {
      if (gp && (gp.mode === "unaware" || gp.mode === "glance")) pd.gp = null;   // never knew
      if (pd.hands > 0) { pd.hands -= dt; if (pd.hands <= 0) { pd.gp = { mode: "fled", fromGunpoint: true }; pd.fear = { x: px, z: pz, t: 12 }; return false; } return true; }
      if (gp && gp.mode === "hands") pd.gp = null;
      return false;
    }
    if (!gp) {
      if (!seesYou(g, px, pz)) { pd.gp = { mode: "unaware", look: (0.6 + R() * 2.4) * (d < 5 ? 0.6 : 1) }; return false; }
      const clean = d < 14, brave = pd.brave ?? 0.5;
      const pHands = clean ? (d < 6 ? 0.85 : 0.68) - brave * 0.18 : 0.3;
      if (R() < pHands) handsUp(pd, g); else duckRun(pd, px, pz);
      return pd.hands > 0;
    }
    if (gp.mode === "unaware") {
      if ((gp.look -= dt) > 0) return false;
      if (R() < 0.65) { pd.gp = { mode: "glance", t: 0.35 + R() * 0.3 }; pd.stare = { x: px, z: pz, t: 0.6 }; pd.pause = Math.max(pd.pause || 0, 0.5); }
      else gp.look = 0.8 + R() * 2;
      return false;
    }
    if (gp.mode === "glance") {   // they've looked round and seen it
      pd.pause = Math.max(pd.pause || 0, 0.1);
      if ((gp.t -= dt) > 0) return true;
      if (R() < 0.2) handsUp(pd, g); else duckRun(pd, px, pz);
      return pd.hands > 0;
    }
    // hands up, still aimed at: frozen; close up, the bold might go for it
    pd.hands = 1.4; gp.held = (gp.held || 0) + dt;
    if (refs.grab && d < 1.9 && gp.held > 1.2 && (pd.brave ?? 0) > 0.4 && R() < dt * (0.05 + ((pd.brave ?? 0) - 0.4) * 0.3)) refs.grab(pd);
    return true;
  }
  function standing(pd, g, x, z, d, px, pz, dt, aura = 0, wounded = false) {
    const st = pd.st, toPx = px - x, toPz = pz - z;
    g.position.set(x, world.heightAt(x, z), z);
    let yaw = st.yaw; if (pd.stagger > 0) { pd.stagger -= dt; yaw = Math.atan2(toPx, toPz); }
    else if (pd.stare) { yaw = Math.atan2(pd.stare.x - x, pd.stare.z - z); if ((pd.stare.t -= dt) <= 0) pd.stare = null; }   // turned to watch something
    let dy = yaw - g.rotation.y; dy = Math.atan2(Math.sin(dy), Math.cos(dy));
    g.rotation.y += dy * Math.min(1, dt * (pd.stagger > 0 ? 10 : pd.stare ? 2.4 : 4));
    g.visible = d < reach() + (g.visible ? 5 : 0);
    if (d >= NEAR) {
      // A newly placed pair still needs its first idle pose beyond earshot.
      if (!pd.mixed) {
        pd.act.walk.setEffectiveWeight(0);
        pd.act.idle.setEffectiveWeight(1);
        pd.mixer.update(0);
        pd.mixed=true;
      }
      return;
    }
    // in conversation: whoever's talking nods or shakes their head; the other mostly listens
    pd.gT -= dt;
    if (pd.gT <= 0) {
      const talking = st.mate && (st.lead ? (st.turn = R() < 0.5) : !(st.mate.st && st.mate.st.turn));
      const r = R();
      pd.gest = st.mate ? (talking ? (r < 0.65 ? "agree" : r < 0.9 ? "headShake" : null) : (r < 0.25 ? "agree" : null)) : (r < 0.1 ? "headShake" : null);
      pd.gT = 2 + R() * 3.5;
      if (pd.gest && pd.act[pd.gest] && pd.act[pd.gest].getEffectiveWeight() < 0.05) pd.act[pd.gest].time = 0;
    }
    const gw = pd.gest && pd.act[pd.gest] ? (st.mate ? 0.8 : 0.5) : 0;
    pd.gW += (gw - pd.gW) * Math.min(1, dt * 3);
    pd.wW += (0 - pd.wW) * Math.min(1, dt * 6);
    pd.rW = pd.cW = 0;
    pd.act.run.setEffectiveWeight(0);
    pd.act.sneak_pose?.setEffectiveWeight(0);
    pd.act.walk.setEffectiveWeight(pd.wW);
    for (const n of GESTURES) if (pd.act[n]) pd.act[n].setEffectiveWeight(n === pd.gest ? pd.gW : 0);
    pd.act.idle.setEffectiveWeight(Math.max(0, 1 - pd.wW - (pd.gest ? pd.gW : 0)));
    pd.acc = (pd.acc || 0) + dt; if (unseen(pd, pd._idx || 0)) return; pd.mixer.update(o.blind ? pd.acc : dt); pd.acc = 0; pd.mixed = true;
    // LGE: Pulse: breathing, weight shifts, a wandering eye, fidgets, hurt and scared posture, reactions
    Pulse.animate(pd, g, dt, d, { speed: 0, fear: pd.fear ? 1 : 0, looking: Math.abs(pd.look) > 0.05 || !!pd.stare || !!pd.gp || pd.gW > 0.15, busy: pd.gunK > 0 || !!pd.calling || !!pd.gp || pd.hands > 0 });
    const facing = glance(pd, g, toPx, toPz, d, dt);
    // a gun on them: the hands go up (and when it's lowered they break off and run); a phone to the ear
    gunpoint(pd, g, px, pz, d, dt);
    if (pd.gp && pd.gp.mode !== "unaware" && pd.gp.mode !== "glance") { breakUp(st.lead ? pd : st.mate || pd); return; }   // the walking code takes it from here
    poseExtras(pd, g, dt);
    if (quiet <= 0 && d < 4.5 && facing > 0.3 && !pd.spoke && R() < dt * 0.6) {
      pd.spoke = 40;
      if (wounded && R() < 0.65) say(pick(CONCERN_LINES), pd, "scared");
      else if (aura < -0.45 && R() < 0.55) say(pick(UNEASY_LINES), pd, "scared");
      else say(lineFor(world.districtAt(x, z)), pd);
    }
    if (pd.spoke) pd.spoke = Math.max(0, pd.spoke - dt);
  }
  /* ---- off the pavement: knocked flat, squaring up to the player, finding their way back ---- */
  let clock = 0, crewView = false;   // crewView: showing people a server moves
  const pick = (L) => L[(R() * L.length) | 0];
  const A = new THREE.Vector3(), Bv = new THREE.Vector3(), C = new THREE.Vector3(), F = new THREE.Vector3(), U = new THREE.Vector3(0, 1, 0), RT = new THREE.Vector3(), POLE = new THREE.Vector3(), _lq = new THREE.Quaternion();
  // knocked off their feet: a ragdoll that gets back up after a moment
  function knock(pd, hit) {
    if (pd.dead || pd.incap || pd.down > 0) return;
    if (pd.cop || pd.npc) { pd.stagger = 1.2; return; }   // police.js / interiors drive these: no get-up ragdoll that nothing would ever clear
    if (pd.st) breakUp(pd.st.lead ? pd : pd.st.mate);
    pd.B = pd.B || findBones(pd.h.group); if (!pd.B) { pd.stagger = 1.4; return; }
    pd.h.group.updateMatrixWorld(true);
    const wasFighting = !!(pd.free && pd.free.mode === "fight");
    pd.react = null;
    pd.rag = new Ragdoll(pd.B, world, new THREE.Vector3(pd.vx || 0, 0, pd.vz || 0), hit);
    pd.down = 2.3 + R() * 1.2; pd.free = null; pd.downT = 0;
    if (hit && hit.sweep) pd.rag.impulse(pd.rag.p[17].clone(), hit.sweep, 4.2, "legR");   // a takedown: the legs go out from under them
    // a fist fight's knockdown (a kick, a takedown, a tackle): down a moment, then the authored get-up (brawl.js), back into it
    if (hit && hit.brawl) { pd.brawl = { fight: wasFighting }; pd.down = 1.3 + R() * 0.7; if (Pulse.can(pd)) Pulse.drive(pd, { hard: 6 }); return; }
    if (Pulse.can(pd)) Pulse.drive(pd, { hard: hit && hit.car ? hit.speed || 0 : hit && hit.blast ? 8 : 0 });   // LGE: Pulse: they try to keep their feet, and brace if they can't
  }
  // hit but not floored: LGE: Pulse takes the body for a moment (they stagger, step, catch themselves, or go down)
  function stumble(pd, hit, zone) {
    if (pd.dead || pd.incap || pd.ko || pd.down > 0 || pd.rag || pd.cop || pd.npc || pd.inCar || pd.carried || !pd.h.group.visible) return false;
    pd.B = pd.B || findBones(pd.h.group); if (!pd.B || !Pulse.can(pd, NEAR * 0.6)) { Pulse.react(pd, hit, zone); return false; }   // no room for a ragdoll: the body still takes it
    if (pd.st) breakUp(pd.st.lead ? pd : pd.st.mate);
    pd.h.group.updateMatrixWorld(true);
    pd.rag = new Ragdoll(pd.B, world, new THREE.Vector3(pd.vx || 0, 0, pd.vz || 0), { calm: true });
    Pulse.shove(pd, hit, zone);   // the hit's momentum on the part it struck: a round moves a limb, not the body; the flinch and stagger are the muscles'
    if (!Pulse.drive(pd, { state: "balance", hard: hit.car ? hit.speed || 0 : 0 })) { pd.rag = null; Pulse.react(pd, hit, zone); return false; }
    pd.down = 1.0; pd.downT = 0; pd.free = null; pd.stagger = 0;
    return true;
  }
  function getUp(pd) {
    const g = pd.h.group, h = pd.rag.p[0];
    g.position.set(h.x, world.heightAt(h.x, h.z), h.z);
    Pulse.handback(pd, g, g.position.y);   // from the ragdoll's pose into the clips, not a snap
    pd.rag = null; pd.down = 0; pd.brawl = null;
    pd.free = { mode: pd.anger > 2.5 && pd.brave > 0.55 && pd.hp > 40 ? "fight" : "back", cd: 0.8, punch: 0, t: 0 };
    if (pd.free.mode === "fight") say(pick(FIGHT), pd, "angry");
    else if (pd.anger > 1) { pd.fear = { x: ear.x, z: ear.z, t: 10 }; say(pick(BACKOFF), pd, "scared"); }
  }
  // up from a fist fight knockdown: back into it if they were in it (or angry and brave enough), else away
  function afterGetup(pd) {
    const was = pd.brawl && pd.brawl.fight; pd.brawl = null;
    if (pd.hp > 30 && (was || (pd.anger > 2.5 && pd.brave > 0.45))) { pd.free = { mode: "fight", cd: 0.45 + R() * 0.4, punch: 0, t: 0 }; if (R() < 0.6) say(pick(FIGHT), pd, "angry"); }
    else { pd.free = { mode: "back", cd: 0, punch: 0, t: 0 }; pd.fear = { x: ear.x, z: ear.z, t: 12 }; say(pick(BACKOFF), pd, "scared"); }
  }
  function squareUp(pd) {
    if (pd.dead || pd.incap || pd.down > 0) return;
    if (pd.st) breakUp(pd.st.lead ? pd : pd.st.mate);
    pd.fear = null; pd.cower = 0; pd.free = { mode: "fight", cd: 0.6 + R() * 0.5, punch: 0, t: 0 };
    say(pick(FIGHT), pd, "angry");
  }
  // walking free of the lanes: toward the player to fight (with slot surround & circling), or back to where they were going
  function freeStep(pd, g, dt, player) {
    const f = pd.free, P = player.pos; f.t += dt;
    let tx, tz, speed, face;
    const dxp = P.x - g.position.x, dzp = P.z - g.position.z, dp = Math.hypot(dxp, dzp);
    if (f.mode === "fight") {
      // give up: they're gone, down, or we're hurt
      if (o.isDown && o.isDown()) { if (f.t > 0.5 && !f.gloat) { f.gloat = true; say(pick(WON), pd, "angry"); } if (f.t > 4) f.mode = "back"; }
      else if (f.gloat) f.mode = "back";   // you got back up after they gloated: they don't hover forever
      else if (dp > 24 || pd.hp < 35) { f.mode = "back"; if (pd.hp < 35) { pd.fear = { x: P.x, z: P.z, t: 12 }; say(pick(BACKOFF), pd, "scared"); } }
      face = Math.atan2(dxp, dzp);
      // Surround slot spacing so multiple brawlers flank instead of piling onto one point
      const slot = f.slot || 0;
      const baseAng = Math.atan2(g.position.x - P.x, g.position.z - P.z);
      const slotOff = activeFighters > 1 && slot > 0 ? ((slot & 1) ? 1 : -1) * Math.ceil(slot / 2) * 1.15 : 0;
      const desiredR = f.cd > 0.3 && dp < 2.2 ? 1.65 : 1.1;
      if (f.cd > 0.3 && dp < 2.3 && !f.punch) {
        // Subtle angular circling between punches instead of standing robotic nose-to-nose
        const orbitDir = (slot & 1) ? 1 : -1;
        const orbAng = baseAng + slotOff * 0.25 + orbitDir * 0.45;
        tx = P.x + Math.sin(orbAng) * desiredR; tz = P.z + Math.cos(orbAng) * desiredR;
        speed = pd.speed * 0.95;
      } else {
        const ang = baseAng + slotOff * 0.35;
        tx = P.x + Math.sin(ang) * (slotOff ? 1.15 : 0); tz = P.z + Math.cos(ang) * (slotOff ? 1.15 : 0);
        speed = dp > 4 ? pd.run * 0.85 : dp > 1.15 ? pd.speed * 1.2 : 0;
      }
      // throw a punch when close (armHurt slows windup and widens cooldown)
      if (f.mode === "fight" && !f.gloat) {
        f.cd -= dt;
        if (dp < 1.38 && f.cd <= 0 && !f.punch) {
          f.punch = 0.0001; f.hit = false; f.hand = R() < 0.6 ? "R" : "L";
          f.cd = (0.85 + R() * 0.8) + (pd.armHurt > 0 ? 0.45 : 0);
          if (sfx.swing) sfx.swing("fist", distTo(pd));
        }
      }
    }
    if (f.mode === "goto") {   // somewhere in particular (a car door): smooth arrival slowdown
      tx = f.x; tz = f.z; face = Math.atan2(tx - g.position.x, tz - g.position.z);
      const dg = Math.hypot(tx - g.position.x, tz - g.position.z);
      if (dg < 0.3) { pd.free = null; pd.side = 0; pd.vx = pd.vz = 0; if (f.done) f.done(pd); return; }
      Steering.seekArrive(_arriveOut, g.position.x, g.position.z, 0, 0, tx, tz, pd.speed, pd.speed, 1.4, 0.1);
      speed = Math.hypot(_arriveOut.x, _arriveOut.z);
      if (f.t > 30 || pd.fear) { f.mode = "back"; }
    }
    if (f.mode === "back") {   // walk (or run, if scared) back onto a safe pavement
      pointOn(pd.w, pd.s, tmp); tx = tmp.x; tz = tmp.z;
      // If frightened and the old lane spot sits closer to the threat, sprint away first before re-acquiring a safe lane
      if (pd.fear) {
        const curD = Math.hypot(g.position.x - pd.fear.x, g.position.z - pd.fear.z);
        const tgtD = Math.hypot(tx - pd.fear.x, tz - pd.fear.z);
        if (tgtD + 1.5 < curD && (f.evadeT = (f.evadeT || 0) + dt) < 2.2) {
          const ax = g.position.x - pd.fear.x, az = g.position.z - pd.fear.z, al = Math.hypot(ax, az) || 1;
          tx = g.position.x + (ax / al) * 6; tz = g.position.z + (az / al) * 6;
        } else if (f.evadeT >= 2.2) {
          lane(pd); f.evadeT = 0; pointOn(pd.w, pd.s, tmp); tx = tmp.x; tz = tmp.z;
        }
      }
      const db = Math.hypot(tx - g.position.x, tz - g.position.z);
      if (db < 0.35 && !pd.fear) { pd.free = null; pd.side = 0; return; }
      if (db < 0.45 && pd.fear) { pd.free = null; pd.side = 0; return; }
      const maxSpd = pd.fear ? pd.run : pd.speed;
      Steering.seekArrive(_arriveOut, g.position.x, g.position.z, 0, 0, tx, tz, maxSpd, maxSpd, pd.fear ? 0.5 : 1.2, 0.1);
      speed = Math.hypot(_arriveOut.x, _arriveOut.z);
      face = Math.atan2(tx - g.position.x, tz - g.position.z);
    }
    if (pd.limp) speed *= 0.48;
    // move, out of walls, with brawler-brawler spatial separation
    let dx = tx - g.position.x, dz = tz - g.position.z, d = Math.hypot(dx, dz) || 1;
    let mx = dx / d, mz = dz / d;
    if (f.mode === "fight" && activeFighters > 1) {
      let sx = 0, sz = 0;
      crowdHash.forEachNear(g.position.x, g.position.z, 1.4, (o2) => {
        if (o2 === pd || !(o2.free && o2.free.mode === "fight")) return;
        const ex = g.position.x - o2.h.group.position.x, ez = g.position.z - o2.h.group.position.z, ed = Math.hypot(ex, ez);
        if (ed > 1e-4 && ed < 1.1) { const push = (1.1 - ed) / 1.1; sx += (ex / ed) * push; sz += (ez / ed) * push; }
      });
      if (sx * sx + sz * sz > 1e-4) { mx += sx * 0.7; mz += sz * 0.7; const ml = Math.hypot(mx, mz) || 1; mx /= ml; mz /= ml; }
    }
    const step = Math.min(d, speed * dt);
    _qPt.x = g.position.x + mx * step; _qPt.z = g.position.z + mz * step; world.grid.resolve(_qPt, 0.3, g.position.y + 0.2, 1.6);
    { const wq = world.waterAt && world.waterAt(_qPt.x, _qPt.z); if (wq && wq.y - wq.bed > 0.9) { _qPt.x = g.position.x; _qPt.z = g.position.z; } }   // people stop at the water's edge (they don't swim)
    if (dt > 0) { pd.vx = (_qPt.x - g.position.x) / dt; pd.vz = (_qPt.z - g.position.z) / dt; }
    g.position.set(_qPt.x, world.heightAt(_qPt.x, _qPt.z), _qPt.z);
    let dy = face - g.rotation.y; dy = Math.atan2(Math.sin(dy), Math.cos(dy)); g.rotation.y += dy * Math.min(1, dt * 10);
    g.visible = true;
    const moving = step > 0.002, running = !pd.limp && speed > pd.speed * 1.5, k = Math.min(1, dt * 8);
    pd.wW += ((moving && !running ? 1 : 0) - pd.wW) * k; pd.rW += ((moving && running ? 1 : 0) - pd.rW) * k; pd.cW += (0 - pd.cW) * k;
    pd.act.walk.setEffectiveWeight(pd.wW); pd.act.run.setEffectiveWeight(pd.rW); if (pd.act.sneak_pose) pd.act.sneak_pose.setEffectiveWeight(0);
    pd.act.idle.setEffectiveWeight(Math.max(0, 1 - pd.wW - pd.rW));
    gait(pd.act, Math.hypot(pd.vx, pd.vz), pd.rW, pd.h.height);
    pd.mixer.update(dt); pd.mixed = true;
    Pulse.animate(pd, g, dt, dp, { speed: Math.hypot(pd.vx || 0, pd.vz || 0), exert: f.mode === "fight" ? 0.6 : pd.rW, fear: pd.fear ? 1 : 0, looking: true, busy: f.mode === "fight" });
    if (pd.limp || pd.blend) poseExtras(pd, g, dt);
    if (pd.react) react(pd, g, dt, world);   // a punch landing: rocked, a step back, then the guard comes back up
    if (f.mode === "fight") fists(pd, g, dt, f, dp, dxp, dzp);
  }
  // fists up, telegraph windup, and punch (armHurt slows swing & lowers damage)
  function fists(pd, g, dt, f, dp, dxp, dzp) {
    if (pd.B = pd.B || findBones(g)) {
      const B = pd.B; g.updateMatrixWorld(true);
      wpos(B.chest, C); F.set(Math.sin(g.rotation.y), 0, Math.cos(g.rotation.y)); RT.set(-F.z, 0, F.x);
      let ext = 0;
      if (f.punch) {
        const dur = pd.armHurt > 0 ? 0.62 : 0.44;
        f.punch += dt; const t = f.punch / dur;
        // 0..0.28 telegraph pullback, 0.28..0.52 snap extension, 0.52..1 retract
        ext = t < 0.28 ? -0.18 * Math.sin((t / 0.28) * Math.PI * 0.5)
          : t < 0.52 ? Math.sin(((t - 0.28) / 0.24) * Math.PI * 0.5)
          : Math.max(0, 1 - (t - 0.52) / 0.48);
        if (!f.hit && t > 0.48) {
          f.hit = true;
          const dmgMul = pd.armHurt > 0 ? 0.65 : 1;
          if (!crewView && dp < 1.48 && (dxp * F.x + dzp * F.z) / (dp || 1) > 0.48 && o.onHitPlayer) o.onHitPlayer(pd, (6 + R() * 5) * dmgMul, F.clone());
        }
        if (t >= 1) f.punch = 0;
      }
      const guardDrop = pd.armHurt > 0 ? -0.06 : 0;
      for (const [arm, sgn] of [[B.armR, 1], [B.armL, -1]]) {
        const hit = f.punch && (f.hand === "R") === (sgn > 0) ? ext : 0;
        A.copy(C).addScaledVector(F, 0.26 + hit * 0.42).addScaledVector(U, 0.2 + guardDrop - hit * 0.05).addScaledVector(RT, sgn * (0.13 - hit * 0.1));
        POLE.set(0, -1, 0).addScaledVector(RT, sgn * 0.8);
        ik(arm, A, POLE, 1);
      }
    }
  }
  // someone on their feet, going at vs m/s: the legs, the clips, breathing and glances, and whatever they're doing with
  // their hands. Returns how much they face the player, or null when they're too far off to bother
  // a server has no screen (o.blind): limbs only matter there when a round comes by, and tracePed asks for them then (settle)
  const unseen = (pd, i) => {
    if (!o.blind || pd.mixed === undefined || (frameN + i) % 45 === 0) return false;
    pd.settle ||= () => { if (pd.acc > 0) { pd.mixer.update(Math.min(pd.acc, 1)); pd.acc = 0; } }; return true;
  };
  function pose(pd, g, dt, d, vs, toPx, toPz, idx, now) {
    // the legs from how fast they're really going: walking, running, or standing
    const k = Math.min(1, dt * 6), running = !pd.limp && vs > 2.6, walking = vs > 0.15 && !running;
    pd.wW += ((walking ? Math.min(1, vs / 1.1) : 0) - pd.wW) * k; pd.rW += ((running ? 1 : 0) - pd.rW) * k; pd.cW += ((pd.cower > 0 ? 1 : 0) - pd.cW) * k * 1.5;
    pd.act.walk.setEffectiveWeight(pd.wW); pd.act.run.setEffectiveWeight(pd.rW);
    if (pd.act.sneak_pose) pd.act.sneak_pose.setEffectiveWeight(pd.cW);
    pd.act.idle.setEffectiveWeight(Math.max(0, 1 - pd.wW - pd.rW - pd.cW));

    if (pd.gW > 0.001) { pd.gW *= Math.max(0, 1 - dt * 4); for (const n of GESTURES) if (pd.act[n]) pd.act[n].setEffectiveWeight(n === pd.gest ? pd.gW : 0); }
    pd.acc = (pd.acc || 0) + dt;
    if (unseen(pd, idx)) return d >= NEAR ? null : (toPx * Math.sin(g.rotation.y) + toPz * Math.cos(g.rotation.y)) / (d || 1);
    const stepAnim = now || pd.mixed === undefined || poseDue(lod,d,frameN,idx,dt);
    pd.mixed = stepAnim;
    if (stepAnim) {
      gait(pd.act,vs,pd.rW,pd.h.height);
      pd.mixer.update(pd.acc);
      pd.acc=0;
    }
    if (d >= NEAR) return null;
    Pulse.animate(pd, g, dt, d, { speed: vs, exert: pd.rW, fear: pd.fear || pd.cower > 0 ? 1 : 0,
      looking: Math.abs(pd.look) > 0.05 || !!pd.stare || !!pd.waiting || !!pd.gp || pd.stagger > 0 || pd.gW > 0.15,
      busy: pd.gunK > 0 || !!pd.calling || !!pd.gp || pd.hands > 0 });
    const facing = glance(pd, g, toPx, toPz, d, dt);
    poseExtras(pd, g, dt);
    if (pd.flinch > 0) flinch(pd, dt, pd.mixed);
    if (pd.react) react(pd, g, dt, world, pd.mixed);
    return facing;
  }
  // a step aside, away from (ax, az): a target across the pavement they walk to, not a jump
  function nudge(pd, ax, az, k) {
    if (!pd.w) return; pointOn(pd.w, pd.s, tmp); const rx = -tmp.dz, rz = tmp.dx, s = (ax * rx + az * rz) >= 0 ? 1 : -1;
    pd.nudge = Math.max(-0.9, Math.min(0.9, pd.side + s * k)); pd.nudgeT = 1.6;
  }
  // how soon a car gets to the road they're about to cross (seconds; Infinity if nothing's coming)
  function crossDanger(pd, x, z, hx, hz, cars) {
    const L = Math.max(4, pd.w.L), mx = x + hx * (L / 2 - pd.s), mz = z + hz * (L / 2 - pd.s); let best = Infinity;
    for (const c of cars) {
      const vx = c.vx ?? Math.sin(c.a) * (c.speed || 0), vz = c.vz ?? Math.cos(c.a) * (c.speed || 0), sp = Math.hypot(vx, vz); if (sp < 1.2) continue;
      const dx = mx - c.x, dz = mz - c.z; if (Math.abs(dx) > 60 || Math.abs(dz) > 60) continue;
      const a = (dx * vx + dz * vz) / sp; if (a < -2) continue; const lat = Math.abs(dx * vz - dz * vx) / sp; if (lat > L / 2 + 2.5) continue;
      best = Math.min(best, Math.max(0, a) / sp);
    }
    return best;
  }
  // on top of the clips: hands up, a phone to the ear (pooled per caller), a look left and right at the kerb, and limping gait
  function poseExtras(pd, g, dt) {
    if (pd.blend) Pulse.settle(pd, g, dt);   // just up off the ground: easing from the ragdoll's pose
    // gunK eases the surrender in (a startle) and back down. The hands timer is only "still aimed".
    pd.gunK = pd.gunK || 0;
    const wantUp = pd.hands > 0.12 ? 1 : 0;
    pd.gunK += (wantUp - pd.gunK) * Math.min(1, dt * (wantUp ? 9 : 5.5));
    if (pd.gunK < 0.001) pd.gunK = 0;
    const gpPose = pd.gp && pd.gp.pose;
    if (!(pd.gunK > 0) && !pd.calling && !pd.waiting && !pd.limp && !gpPose) { clearPhone(pd); return; }
    const B = pd.B || (pd.B = findBones(g)); if (!B) return; g.updateMatrixWorld(true);
    if (gpPose) { if (pd.mixed !== false) gpPose(pd, g, B, dt); clearPhone(pd); return; }
    wpos(B.head, A); F.set(Math.sin(g.rotation.y), 0, Math.cos(g.rotation.y)); RT.set(-F.z, 0, F.x);
    // procedural injured limp: torso leans away from hurt leg, hunch forward, hurt knee stiff/dragging
    if (pd.limp && pd.mixed !== false) {
      const sgn = pd.limp === "L" ? 1 : -1;
      const ph = (pd.act && pd.act.walk ? pd.act.walk.time * 5.2 : clock * 5.2);
      // how bad: from the leg's injuries (LGE: Pulse), a fixed limp where there are none
      const lk = Pulse.limpOf(pd), kk = lk && lk.side === pd.limp ? 0.45 + 0.85 * lk.k : 1;
      const st = Math.max(0, Math.sin(ph)) * kk;
      _lq.setFromAxisAngle(F, sgn * (0.14 + st * 0.18)); turnWorld(B.spine, _lq);
      _lq.setFromAxisAngle(RT, 0.14 + st * 0.1); turnWorld(B.chest, _lq);
      const leg = pd.limp === "L" ? B.legL : B.legR;
      _lq.setFromAxisAngle(RT, -0.18 * st); turnWorld(leg[0], _lq);
      _lq.setFromAxisAngle(RT, 0.32 * st); turnWorld(leg[1], _lq);
      if (B.hips && B.hips.position) B.hips.position.y -= st * 0.055;
    }
    // only on a frame the mixer just wrote the bones: the pose adds to that, and would pile up otherwise
    if (pd.gunK > 0 && pd.mixed !== false) {
      if (pd.gunSeed == null) pd.gunSeed = Math.random() * Math.PI * 2;
      const body = Body.of(g);
      if (body && body.ok) body.handsUp({ k: pd.gunK, t: clock, seed: pd.gunSeed });
      else {
        // same idea on a rig Body doesn't know: each hand straight up on its own side
        for (const [arm, s] of [[B.armR, 1], [B.armL, -1]]) {
          Bv.copy(A).addScaledVector(U, 0.34).addScaledVector(RT, s * 0.2).addScaledVector(F, 0.08);
          POLE.copy(RT).multiplyScalar(s).addScaledVector(U, -0.15).addScaledVector(F, -0.4);
          ik(arm, Bv, POLE, Math.min(1, pd.gunK * 2.6));
        }
      }
    } else if (pd.calling) {   // the phone out in front, thumbing it (both hands), then at the right ear
      const dialing = pd.calling.dial > 0, ease = dialing ? 1 : Math.min(1, (pd.calling.el - (pd.calling.el0 ?? 0)) * 4);
      if (dialing) {
        pd.calling.el0 = pd.calling.el + 0.02;
        const tap = Math.sin(clock * 11 + pd.speed * 7) * 0.012;
        Bv.copy(A).addScaledVector(U, -0.36 + tap).addScaledVector(F, 0.3).addScaledVector(RT, 0.04); POLE.set(0, -1, 0).addScaledVector(RT, 1); ik(B.armR, Bv, POLE, 1);
        C.copy(Bv).addScaledVector(RT, -0.07).addScaledVector(U, -0.02); POLE.set(0, -1, 0).addScaledVector(RT, -1); ik(B.armL, C, POLE, 0.9);
      } else { Bv.copy(A).addScaledVector(RT, 0.1).addScaledVector(U, -0.02).addScaledVector(F, 0.03); POLE.set(0, -1, 0).addScaledVector(RT, 1); ik(B.armR, Bv, POLE, ease); }
      const ph = acquirePhone(pd);
      if (ph) {
        wpos(B.armR[2], C); ph.position.copy(C).addScaledVector(U, 0.04); ph.rotation.set(0, g.rotation.y, 0);
        if (dialing) { ph.rotateX(-1.05); ph.position.addScaledVector(F, 0.04); }
        ph.visible = true;
      }
    } else if (pd.waiting && pd.mixed) {   // looking up and down the road (only on a frame the clips set the head)
      const k = Math.sin(clock * 1.6 + (pd.speed * 10)) * 0.9; if (pd.head) pd.head.rotateY(k * 0.7); if (pd.neck) pd.neck.rotateY(k * 0.3);
    }
  }
  // the player got too close: a look, a step aside, a word; enough of it and they push back, square up, or go
  function bumped(pd, fromX, fromZ, speed) {
    if (pd.dead || pd.incap || pd.down > 0 || (pd.free && pd.free.mode === "fight")) return;
    // still on the cardboard: a shove gets them up. a hard one puts them on their back or starts a fight
    if (pd.homeless && !pd.out) {
      const g = pd.h.group.position, ax = g.x - fromX, az = g.z - fromZ, al = Math.hypot(ax, az) || 1;
      pd.anger += speed > 4 ? 1.6 : 0.7;
      rememberHostile(pd, 40);
      if (speed > 5) { knock(pd, { point: new THREE.Vector3(g.x, g.y + 0.6, g.z), dir: new THREE.Vector3(ax / al, 0.35, az / al), force: 3 + speed * 0.3 }); if (sfx.grunt) sfx.grunt(pd.voice, distTo(pd)); return; }
      if (pd.brave > 0.55 && pd.anger > 1.4) return squareUp(pd);
      pd.fear = { x: fromX, z: fromZ, t: 12 }; say(pick(BACKOFF), pd, "scared");
      return;
    }
    if (clock - pd.bumpT < 0.7) return; pd.bumpT = clock;
    const g = pd.h.group.position, ax = g.x - fromX, az = g.z - fromZ, al = Math.hypot(ax, az) || 1;
    Pulse.bump(pd, ax / al, az / al, Math.min(1, 0.25 + speed / 5));   // LGE: Pulse: rocked by it
    if (speed < 1.2) { pd.anger += 0.25; nudge(pd, ax, az, 0.3); return; }   // brushed past: a glance, a step aside
    const hard = speed > 5.2;
    pd.anger += hard ? 1.5 : 0.8;
    if (hard || pd.anger > 1.4) rememberHostile(pd, 35);
    if (pd.st) breakUp(pd.st.lead ? pd : pd.st.mate);
    if (hard && R() < 0.5) { knock(pd, { point: new THREE.Vector3(g.x, g.y + 1.1, g.z), dir: new THREE.Vector3(ax / al, 0.25, az / al), force: 3.2 + speed * 0.25 }); if (sfx.grunt) sfx.grunt(pd.voice, distTo(pd)); return; }
    pd.stagger = hard ? 1.2 : 0.7; nudge(pd, ax, az, 0.45);
    if (pd.anger >= 2.4 && !pd.fear) {
      if (pd.brave > 0.62) return squareUp(pd);
      if (pd.brave < 0.28) { pd.fear = { x: fromX, z: fromZ, t: 10 }; pd.anger = 0; return say(pick(BACKOFF), pd, "scared"); }
      pd.anger = 1.2; say(pick(SHOVE), pd, "angry");                       // a shove back
      if (o.onShove) o.onShove(pd, -ax / al, -az / al);
      return;
    }
    if (quiet <= 0 || hard) say(pd.anger > 1.2 ? pick(SHOVE) : pick(BUMP), pd, "angry");
    if (o.onBump) o.onBump(pd);
  }

  /* ---- what everyone sees, and what only the game decides (sim/shared.js) ----
     A body going from standing to down, out, dying or getting up is a cue: each player's own ragdoll takes it from there.
     Who's hurt, frightened, fighting or calling the police is decided once; people elsewhere are shown by puppet(). */
  const where = (pd) => bodyPos(pd);
  die = cues.cue("ped.die", die, { at: where });
  knock = cues.cue("ped.knock", knock, { at: where });
  knockOut = cues.cue("ped.knockOut", knockOut, { at: where });
  incapacitate = cues.cue("ped.incapacitate", incapacitate, { at: where });
  stumble = cues.cue("ped.stumble", stumble, { at: where });
  wakeFromKo = cues.cue("ped.wake", wakeFromKo, { at: where });
  const flinchAt = cues.cue("ped.flinch", (pd, hit, zone) => hitReact(pd, hit, zone), { at: where });
  sayIt = cues.cue("ped.say", sayIt, { at: (text, pd) => (pd ? where(pd) : { x: 0, z: 0 }), reach: 40 });
  screamIt = cues.cue("ped.scream", screamIt, { at: where, reach: 80 });
  callForHelp = cues.rule(callForHelp); squareUp = cues.rule(squareUp);

  /* someone the server moves: pd.net is what it last said about them (sim/components.js); this puts the body there.
     v: whoever's watching */
  const FLAT = { down: 1, ko: 1, incap: 1, dead: 1 };
  function stand(pd, g, n) {
    if (pd.dead || pd.ko || pd.incap) resetInjury(pd);
    else if (pd.rag) Pulse.handback(pd, g, n.y);
    pd.rag = null; pd.dead = false; pd.ko = pd.incap = pd.getup = pd.brawl = null; pd.down = 0;
  }
  function puppet(pd, dt, v, step = dt) {   // step: how long since they were last posed (0: not their turn this frame, see pace.js)
    const n = pd.net, g = pd.h.group; if (!n || pd.inCar || pd.acting) return;
    crewView = true;
    const d = Math.hypot(n.x - v.x, n.z - v.z), idx = pd._idx || 0;
    if (!n.on || d > reach() + 6) { g.visible = false; clearPhone(pd); return; }
    if (FLAT[n.body]) {
      clearPhone(pd); g.visible = true;
      if (!pd.rag) {   // we weren't here to see them go down
        if (!pd.shownBefore) { g.position.set(n.x, world.heightAt(n.x, n.z), n.z); g.rotation.set(0, n.yaw, 0); }
        const hit = { point: new THREE.Vector3(n.x, n.y + 0.9, n.z), dir: new THREE.Vector3(Math.sin(n.yaw), 0.1, Math.cos(n.yaw)), force: 2, zone: "chest" };
        cues.replaying++; try { if (n.body === "dead") die(pd, hit); else if (n.body === "ko") knockOut(pd, hit); else if (n.body === "incap") incapacitate(pd, { ...hit, zone: "legL" }); else knock(pd, hit); } finally { cues.replaying--; }
      }
      pd.dead = n.body === "dead"; pd.shownBefore = true;
      const R0 = pd.rag; if (!R0) return;
      const h = R0.p[0], ex = n.x - h.x, ez = n.z - h.z, e = Math.hypot(ex, ez);
      if (e > (R0.sleep > 1.5 ? 1.4 : 0.7)) { const k = e > 6 ? 1 : Math.min(1, dt * 2.5), y = e > 6 ? n.y - h.y : 0; for (let i = 0; i < R0.p.length; i++) { R0.p[i].x += ex * k; R0.p[i].z += ez * k; R0.p[i].y += y; R0.o[i].x += ex * k; R0.o[i].z += ez * k; R0.o[i].y += y; } if (e > 1.4) R0.sleep = 0; }
      if (d < NEAR) { if (pd.incap && !Pulse.ctl(pd)) R0.writhe(dt, pd.incap); if (Pulse.step(R0, dt, sfx, v)) R0.pose(!!pd.headless); }
      return;
    }
    if (pd.rag || pd.dead) stand(pd, g, n);
    const jump = !pd.shownBefore || Math.hypot(n.x - g.position.x, n.z - g.position.z) > 5; pd.shownBefore = true;
    if (dt > 0) { const k = jump ? 0 : Math.min(1, dt * 12), vx = (n.x - g.position.x) / dt, vz = (n.z - g.position.z) / dt; pd.vx = jump ? 0 : pd.vx + (vx - pd.vx) * k; pd.vz = jump ? 0 : pd.vz + (vz - pd.vz) * k; }
    g.position.set(n.x, n.y, n.z); g.rotation.set(0, n.yaw, 0); g.visible = d < reach() + (g.visible ? 5 : 0); if (!g.visible) return;
    const vs = Math.hypot(pd.vx, pd.vz);
    pd.cower = n.cower ? 1 : 0; pd.fear = n.fear ? (pd.fear || { x: v.x, z: v.z, t: 1 }) : null; pd.hands = n.hands ? 1 : 0; pd.waiting = n.waiting; pd.limp = n.limp || null;
    if (n.gest) { if (pd.gest !== n.gest && pd.act[n.gest]) pd.act[n.gest].time = 0; pd.gest = n.gest; pd.gW = Math.min(0.8, pd.gW + dt * 6); }
    if (n.phone) { const c = pd.calling || (pd.calling = { el: 0, dial: 0 }); c.el += dt; c.dial = n.phone === 1 ? 1 : 0; } else if (pd.calling) { pd.calling = null; clearPhone(pd); }
    if (!step || (pd.cop && d < NEAR && !n.fists)) return d < NEAR;   // (an officer's limbs are police.js's)
    const facing = pose(pd, g, step, d, vs, v.x - n.x, v.z - n.z, idx, true);
    if (n.fists && facing !== null) { const F0 = pd.fists || (pd.fists = { punch: 0, hand: "R" }); if (n.punch && !pd.punched) { F0.punch = 0.0001; F0.hit = true; F0.hand = n.punch === 2 ? "L" : "R"; } pd.punched = n.punch; fists(pd, g, step, F0, d, v.x - n.x, v.z - n.z); }
    return d < NEAR;
  }

  const api = {
    peds, make, puppet, stand, onNew: null, sayLine: (t, pd, mood) => sayIt(t, pd, mood),
    // once a frame before the puppets
    showing(dt, v) { ear = v; player0 = { pos: v, aimYaw: null }; Pulse.frame(dt, v, peds); quiet -= dt; clock += dt; frameN++; for (let i = 0; i < peds.length; i++) peds[i]._idx = i; },
    tidy(pd) { clearPhone(pd); resetInjury(pd); pd.rag = null; pd.dead = false; pd.ko = pd.incap = pd.calling = pd.inCar = null; pd.down = 0; pd.fear = null; pd.shownBefore = false; pd.h.group.visible = false; },
    set crew(l) { crew = l; }, get crew() { return crew; },
    get focus() { return focus; }, set focus(h) { if (h) mind(h); },
    get actor() { return actor; }, set actor(h) { actor = h; if (h) mind(h); },   // whose turn it is: what they do to people is held against them
    set limit(n) { if (o.shown) return; limit = Math.max(0, Math.min(count, n)); },
    get limit() { return limit; },
    // how far people are drawn, and what the last picture showed (main.js notes every camera it draws with)
    get reach() { return reach(); }, sight,
    update(dt, player) {
      if (crew) { if (!crew.length) return; player = mind(crew[0]).player; }
      player0 = player;
      let px = player.pos.x, pz = player.pos.z, pv = player.speed || 0; ear = player.pos;
      Pulse.frame(dt, ear, peds);
      quiet -= dt; clock += dt; frameN++;
      sight.step();
      if (dt > 0) { if (crew) for (const h of crew) follow(h.player.pos, dt); else follow(player.pos, dt); }
      const far = reach();
      let nearbyCars;
      // Rebuild spatial hash once per frame for O(1) crowd separation & panic contagion, and index active fighters
      crowdHash.clear();
      let fighterCount = 0;
      for (let i = 0; i < peds.length; i++) {
        const pd = peds[i];
        pd._idx = i;
        if (pd.inCar || pd.stowedIn || pd.dead || pd.incap || pd.ko || pd.down > 0 || !pd.h.group.visible) continue;
        if (!pd.cop && !pd.npc) {
          const gp = pd.h.group.position;
          crowdHash.insert(pd, gp.x, gp.z);
          if (pd.free && pd.free.mode === "fight") { pd.free.slot = fighterCount++; }
        }
      }
      activeFighters = fighterCount;
      // Poll shared ThreatBus at 4 Hz so explosions/gunshots/crashes automatically alert nearby crowds
      if (refs.threats && (threatPollT -= dt) <= 0) {
        threatPollT = 0.25;
        for (const who of crew || [null]) { if (who) { px = who.player.pos.x; pz = who.player.pos.z; }
        const ev = refs.threats.strongestNear(px, pz, 0, refs.threats.time, 6);
        if (ev && ev.id && ev.id !== lastThreatId && (ev.kind === "gunshot" || ev.kind === "explosion" || ev.kind === "carCrash")) {
          lastThreatId = ev.id;
          this.alarm(ev.x, ev.z, ev.radius || 42, true, ev.kind === "carCrash" ? "car" : "gun");
        } }
      }
      const aura = refs.mental && refs.mental.getSocialAura ? refs.mental.getSocialAura() : 0;
      let wounded = !!(refs.life && refs.life.isWounded && !(refs.armed && refs.armed()));

      for (let idx = 0; idx < peds.length; idx++) {
        const pd = peds[idx];
        const g = pd.h.group;
        if (pd.inCar || pd.stowedIn || pd.hero) continue;   // at the wheel or stowed in a trunk
        if (crew) { const f = heed(pd); player = f.player; px = player.pos.x; pz = player.pos.z; pv = player.speed || 0; wounded = !!(f.life && f.life.isWounded && !f.armed()); if (o.at) o.at(bodyPos(pd)); }
        if (pd.cop || pd.npc) {
          if ((pd.dead || pd.ko || pd.incap) && pd.carried) { /* carried */ }
          else if (pd.dead && pd.rag && g.visible && Pulse.step(pd.rag, dt, sfx, ear)) pd.rag.pose(!!pd.headless);
          else if (pd.ko && pd.rag && g.visible) {
            if (Pulse.step(pd.rag, dt, sfx, ear)) pd.rag.pose(!!pd.headless);
            if ((pd.ko.t -= dt) <= 0) wakeFromKo(pd);
          } else if (pd.incap && pd.rag && g.visible) {
            const bp = bodyPos(pd), dd = Math.hypot(bp.x - px, bp.z - pz);
            if (dd < NEAR) {
              if (!Pulse.ctl(pd)) pd.rag.writhe(dt, pd.incap);
              if (Pulse.step(pd.rag, dt, sfx, ear)) pd.rag.pose(!!pd.headless);
            }
            if ((pd.incap.groanT -= dt) <= 0) {
              pd.incap.groanT = 4.5 + R() * 3.5;
              if (dd < 24 && sfx.grunt) sfx.grunt(pd.voice, dd);
              if (dd < 16 && quiet <= 0) say(pick(pd.cop ? COP_INCAP : PAIN_INCAP), pd, "scared");
            }
            if ((pd.incap.bleedT -= dt) <= 0) {
              pd.incap.bleedT = 2.4 + R() * 1.6;
              if (gore && dd < 36) { _splatPt.set(bp.x + (R() - 0.5) * 0.35, world.heightAt(bp.x, bp.z), bp.z + (R() - 0.5) * 0.35); gore.splat(_splatPt, _vUp, 0.25 + R() * 0.2); }
            }
          }
          continue;
        }
        if (pd.driver && !pd.out) { g.visible = false; continue; }
        // camped (streetlife.js has them): stay down until something happens, then stand up before the clips take over.
        // a ragdoll skips the stand — they're already on the ground.
        if (pd.extra && !pd.out) {
          if (pd.homeless && !(pd.rag || pd.dead || pd.incap || pd.ko || pd.down > 0 || pd.fear || pd.free) && refs.armed && player.aimYaw !== null && !player.talking && refs.armed()) {
            const gp = g.position, dAim = Math.hypot(gp.x - px, gp.z - pz);
            if (g.visible && dAim < 14) {
              const want = Math.atan2(gp.x - px, gp.z - pz), off = Math.abs(Math.atan2(Math.sin(want - player.aimYaw), Math.cos(want - player.aimYaw)));
              if (off < 0.18) {
                _eye.set(px, player.pos.y + 1.45, pz); _to.set(gp.x, gp.y + 0.9, gp.z);
                if (world.grid.hitInto(_eye, _to, false, _hitRes).t >= 0.96) {
                  pd.fear = { x: px, z: pz, t: 14 }; rememberHostile(pd, 50); say(pick(HANDS), pd, "scared");
                }
              }
            }
          }
          if (!(pd.rag || pd.dead || pd.incap || pd.ko || pd.down > 0 || pd.fear || pd.free)) continue;
          if (pd.homeless && pd.rise !== 0 && !(pd.dead || pd.incap || pd.ko || pd.rag || pd.down > 0)) continue;
          pd.out = true; if (!pd.w) lane(pd);
        }
        // off the street: a lighter setting asked for fewer people, or they're waiting for somewhere unseen to come back to
        if (pd.resting > 0) { if ((pd.resting -= dt) <= 0 && idx < limit) { if (pd.st) breakUp(pd); if (!place(pd, thin(pd))) continue; } else { if (pd.resting <= 0) pd.resting = .5; continue; } }
        pd.benched = false;
        if (idx >= limit && !pd.driver && !pd.extra && !pd.calling && !pd.wit?.pending && !(pd.dead || pd.ko || pd.incap || pd.down > 0 || pd.carried || pd.free || pd.getup || pd.held) && !watched(pd)) { pd.benched = true; rest(pd); continue; }   // a lower quality tier never hides a body, someone mid-fight or anyone on screen
        if (pd.dead) {   // a body: let it fall and settle; clear it away once nobody can see
          const bp = bodyPos(pd), dd = Math.hypot(bp.x - px, bp.z - pz);
          if (dd > 90 && !watched(pd)) { if (pd.driver || pd.extra) toPool(pd); else revive(pd, thin(pd)); continue; }
          if (pd.carried) continue;   // over someone's shoulder: carry.js poses them
          if (dd < NEAR && pd.rag && Pulse.step(pd.rag, dt, sfx, ear)) pd.rag.pose(!!pd.headless);
          continue;
        }
        if (pd.ko) {     // knocked out cold: alive, can be carried/stowed; wakes up calling bystanders for help (never police)
          const bp = bodyPos(pd), dd = Math.hypot(bp.x - px, bp.z - pz);
          if (dd > 90 && !watched(pd)) { if (pd.driver || pd.extra) toPool(pd); else revive(pd, thin(pd)); continue; }
          if (pd.carried) continue;
          if (dd < NEAR && pd.rag && Pulse.step(pd.rag, dt, sfx, ear)) pd.rag.pose(!!pd.headless);
          if ((pd.ko.t -= dt) <= 0) wakeFromKo(pd);
          continue;
        }
        if (pd.incap) {  // disabled by limb shot: alive, sitting/rolling and clutching their wound in pain
          const bp = bodyPos(pd), dd = Math.hypot(bp.x - px, bp.z - pz);
          if (dd > 90 && !watched(pd)) { if (pd.driver || pd.extra) toPool(pd); else revive(pd, thin(pd)); continue; }
          if (pd.carried) continue;
          if (dd < NEAR && pd.rag) {
            if (!Pulse.ctl(pd)) pd.rag.writhe(dt, pd.incap);   // LGE: Pulse holds the wounds itself
            if (Pulse.step(pd.rag, dt, sfx, ear)) pd.rag.pose(!!pd.headless);
          }
          pd.incap.t -= dt;
          if (pd.incap.t <= 0) { pd.dead = true; pd.incap = null; Pulse.kill(pd, 3 + R() * 3); continue; }
          if ((pd.incap.groanT -= dt) <= 0) {
            pd.incap.groanT = 4.2 + R() * 3.5;
            if (dd < 24 && sfx.grunt) sfx.grunt(pd.voice, dd);
            if (dd < 15 && quiet <= 0) say(pick(PAIN_INCAP), pd, "scared");
          }
          if ((pd.incap.bleedT -= dt) <= 0) {
            pd.incap.bleedT = 2.2 + R() * 1.5;
            if (gore && dd < 36) { _splatPt.set(bp.x + (R() - 0.5) * 0.35, world.heightAt(bp.x, bp.z), bp.z + (R() - 0.5) * 0.35); gore.splat(_splatPt, _vUp, 0.25 + R() * 0.22); }
          }
          continue;
        }
        pd.anger = Math.max(0, pd.anger - dt * 0.08);
        if (pd.armHurt > 0) pd.armHurt = Math.max(0, pd.armHurt - dt);
        if (pd.leaving > 0) pd.leaving = Math.max(0, pd.leaving - dt);
        if (pd.helpCallT > 0) {
          pd.helpCallT -= dt;
          if ((pd.helpCd = (pd.helpCd || 0) - dt) <= 0) { pd.helpCd = 4.2 + R() * 2.5; callForHelp(pd); }
        }
        // on the phone to the police (whatever else they're doing): done when the time's up, unless they're down first
        if (pd.calling) {
          const c = pd.calling;
          if (pd.down > 0 || pd.noPoliceCall) { pd.calling = null; clearPhone(pd); }
          else {
            c.el = (c.el || 0) + dt; if (c.dial > 0) c.dial -= dt;   // thumbing it, then to the ear
            while (c.script && c.i < c.script.length && c.script[c.i].t <= c.el) { say(c.script[c.i].text, pd, "scared"); c.i++; }
            if ((c.t -= dt) <= 0) { pd.calling = null; clearPhone(pd); c.go(); }
          }
        }
        if (pd.held) {   // in the player's chokehold (weapons.js runs it); a tough one may drive an elbow back and get out
          clearPhone(pd); heldStep(pd, g, dt, player, world);
          const H = pd.held;
          if (H && H.breakAt && H.t >= H.breakAt) {
            if (o.onHitPlayer) o.onHitPlayer(pd, 5 + R() * 4, new THREE.Vector3(-Math.sin(player.yaw), 0, -Math.cos(player.yaw)));
            this.letGo(pd, "broke");
          }
          continue;
        }
        if (pd.getup) {   // getting up after a fist fight knockdown, then back into it (or away)
          if (getupStep(pd, g, dt)) afterGetup(pd);
          continue;
        }
        if (pd.down > 0) {   // on the floor; then up again
          pd.down -= dt; if (!pd.rag) { pd.down = 0; continue; } if (Pulse.step(pd.rag, dt, sfx, ear)) pd.rag.pose(!!pd.headless);
          if (pd.brawl && pd.down <= 0) { if (lying(pd, world)) { startGetup(pd, world); continue; } if (pd.downT > 6) pd.brawl = null; }
          // LGE: Pulse: up when they've got their feet back, a try at getting up when it's time, down for good with a leg that can't hold them
          const pv = Pulse.down(pd, dt);
          if (pv === "up") getUp(pd);
          else if (pv === "incap") incapacitate(pd, { zone: Pulse.worst(pd) });
          else if (pv === "wait") pd.down = Math.max(pd.down, 0.001);
          else if (pd.down <= 0) getUp(pd);
          continue;
        }
        if (pd.free) { clearPhone(pd); freeStep(pd, g, dt, player); continue; }
        let x, z, hx, hz;
        const st = pd.st;
        if (st) {
          if (st.mate && st.mate.benched) { breakUp(pd); continue; }   // their friend was culled: walk on
          x = st.x; z = st.z; hx = Math.sin(st.yaw); hz = Math.cos(st.yaw);
        } else {
          pointOn(pd.w, pd.s, tmp); x = tmp.x; z = tmp.z; hx = tmp.dx; hz = tmp.dz;
        }
        let d = Math.hypot(x - px, z - pz);
        if (st) {
          if (st.lead) {
            st.t -= dt;
            if (d > far + 50 && !pd.calling && !pd.wit?.pending && !st.mate?.calling && !st.mate?.wit?.pending) { if (!placeStand(pd, thin(pd))) continue; x = pd.st.x; z = pd.st.z; d = Math.hypot(x - px, z - pz); }
            else if (st.t <= 0 && d > 12) { breakUp(pd); continue; }   // never mid-glance with the player close by
          }
          if (!pd.st) continue;                                        // the lead just walked off with us
          standing(pd, g, x, z, d, px, pz, dt, aura, wounded);
          continue;
        }
        if ((d > far + 50 || (d > (pd.localWalker ? 66 : SPAWN_MAX) && !watched(pd))) && !pd.calling && !pd.wit?.pending) { clearPhone(pd); if (pd.driver || pd.extra) { toPool(pd); continue; } if (!place(pd, thin(pd))) continue; pointOn(pd.w, 0, tmp); x = tmp.x; z = tmp.z; hx = tmp.dx; hz = tmp.dz; d = Math.hypot(x - px, z - pz); }
        if (d >= NEAR) clearPhone(pd);

        if (refs.cars && d < 42 && !pd.waiting && !(pd.dodgeUntil > clock) &&
            evadeTraffic(pd, nearbyCars ??= refs.cars(), hx, hz, clock)) {
          reverse(pd);
          hx = -hx; hz = -hz;
          pd.side = -pd.side;
        }
        // the player a step ahead: wait; sprinting / hostile memory / eerie mental aura: sidestep earlier
        const rx = -hz, rz = hx;                                       // our right-hand side
        const toPx = px - x, toPz = pz - z, ahead = toPx * hx + toPz * hz, lateral = toPx * rx + toPz * rz;
        const wary = (pd.mem && pd.mem.hostileUntil > clock) || aura < -0.45;
        const inPath = ahead > 0 && ahead < (wary ? 4.6 : 3.2) && Math.abs(lateral) < (wary ? 1.45 : 1.1);
        let wantSide = inPath && (pv > 3 || wary) ? (lateral > 0 ? -0.9 : 0.9) : (pd.nudgeT > 0 ? pd.nudge : 0);
        if (pd.nudgeT > 0) pd.nudgeT -= dt;

        // O(1) SpatialHash2D crowd separation — works even while fleeing so panicking crowds spread instead of stacking single-file!
        let sepLat = 0;
        const gx0 = g.position.x, gz0 = g.position.z;
        crowdHash.forEachNear(gx0, gz0, 2.5, (o2) => {
          if (o2 === pd) return;
          const q2 = o2.h.group.position, ex = q2.x - gx0, ez = q2.z - gz0;
          const dd2 = ex * ex + ez * ez;
          if (dd2 > 6.25 || dd2 < 1e-4) return;
          const ah = ex * hx + ez * hz, lat = ex * rx + ez * rz;
          if (pd.fear) {
            // Fleeing crowd spread: repel laterally away from shoulder-to-shoulder runners
            if (Math.abs(ah) < 1.3 && Math.abs(lat) < 0.85) sepLat += (lat >= 0 ? -0.55 : 0.55) * (1 - Math.abs(lat) / 0.85);
          } else if (!wantSide && ah >= 0.25 && ah <= 2.4 && Math.abs(lat - pd.side) < 0.65) {
            wantSide = Math.max(-0.9, Math.min(0.9, pd.side + (lat > pd.side ? -0.6 : 0.6)));
          }
        });
        if (pd.fear && Math.abs(sepLat) > 0.02) {
          wantSide = Math.max(-0.95, Math.min(0.95, pd.side + sepLat));
        }

        // Panic contagion: fleeing pedestrians visibly spook calm passersby within 5 m
        if (pd.fear && pd.fear.t > 5) {
          pd.contagionT = (pd.contagionT || 0) - dt;
          if (pd.contagionT <= 0) {
            pd.contagionT = 0.65;
            const fx = pd.fear.x, fz = pd.fear.z;
            crowdHash.forEachNear(gx0, gz0, 5.0, (o2) => {
              if (o2 === pd || o2.fear || o2.free || o2.gp || o2.calling || o2.homeless) return;
              if (o2.st) breakUp(o2.st.lead ? o2 : o2.st.mate || o2);
              if ((o2.brave ?? 0.5) < 0.65) {
                o2.fear = { x: fx, z: fz, t: 6 + R() * 5 };
                o2.pause = 0.2 + R() * 0.3;
                if (o2.w) { pointOn(o2.w, o2.s + 2, tmp); const a1 = Math.hypot(tmp.x - fx, tmp.z - fz); pointOn(o2.w, Math.max(0, o2.s - 2), tmp); if (a1 < Math.hypot(tmp.x - fx, tmp.z - fz)) reverse(o2); }
              } else if (!o2.stare) {
                o2.stare = { x: fx, z: fz, t: 1.8 };
                o2.pause = Math.max(o2.pause || 0, 1.4);
              }
            });
          }
        }

        // across the pavement at a walk (or a run), never slid sideways: the body turns and steps into it (below)
        { const rate = pd.fear ? (pd.limp ? 1.1 : 2.2) : 0.75, ds = wantSide - pd.side; pd.side += Math.max(-rate * dt, Math.min(rate * dt, ds)); }
        if (pd.fear && (pd.fear.t -= dt) <= 0) pd.fear = null;
        // a gun pointed at them: hands up, frozen; when it's lowered, they run
        const held = gunpoint(pd, g, px, pz, d, dt);
        if (held) pd.pause = Math.max(pd.pause, 0.1);
        else if (pd.gp && pd.gp.mode === "fled" && pd.fear && !pd.gp.turned) { pd.gp.turned = true; if (pd.w) { pointOn(pd.w, pd.s + 2, tmp); const a1 = Math.hypot(tmp.x - px, tmp.z - pz); pointOn(pd.w, Math.max(0, pd.s - 2), tmp); if (a1 < Math.hypot(tmp.x - px, tmp.z - pz)) reverse(pd); } }
        // a phone call to the police: stopped, phone to the ear, until it's made
        if (pd.calling) pd.pause = Math.max(pd.pause, 0.1);
        // something happened: they stop and turn to take it in (the pause was set with it), then go on or run
        if (pd.stare && (pd.stare.t -= dt) <= 0) pd.stare = null;
        // crossing the road: wait at the kerb while a car's coming, look both ways; hurry if one turns up halfway
        let hurry = pd.hurryUntil>clock && pd.w.kind==="cross" ? 1.95 : 1; pd.waiting = false;
        if (pd.w.kind === "cross" && !pd.fear && refs.cars) {
          const eta = crossDanger(pd, x, z, hx, hz, nearbyCars ??= refs.cars());
          if (pd.s < 0.7 && eta < 5.5) { pd.pause = Math.max(pd.pause, 0.2); pd.waiting = true; }
          else if (eta < 2.5) hurry = 2.4;
        }
        if (pd.cower > 0) { pd.cower -= dt; pd.pause = Math.max(pd.pause, 0.1); }
        if (pd.pause > 0) pd.pause -= dt;
        else if (pd.fear) { /* running: no stopping */ }
        else if (inPath && pv <= 3 && ahead < 1.6) pd.pause = 0.5 + R() * 0.7;
        else if (pd.w.onLane && R() < dt * 0.015) pd.pause = 2 + R() * 4;          // stop and stand for a moment (not in the road)
        if (pd.stagger > 0) { pd.stagger -= dt; pd.pause = Math.max(pd.pause, 0.2); }
        const moving = pd.pause <= 0;

        if (moving) {   // along the walk; at its end, on to the next
          let spd = pd.fear ? pd.run : pd.leaving > 0 ? pd.speed * 1.45 : pd.speed * (pd.w.kind === "cross" ? 1.15 : 1) * hurry;
          if (pd.limp) spd = Math.min(spd * 0.5, pd.baseSpeed ? pd.baseSpeed * 1.15 : 1.5);
          pd.s += spd * dt;
          if (pd.s >= pd.w.L) { const over = pd.s - pd.w.L; arrived(pd); pd.s = Math.min(over, pd.w.L); }
        }
        const gy = world.heightAt(x + rx * pd.side, z + rz * pd.side), nx = x + rx * pd.side, nz = z + rz * pd.side;
        if (dt > 0) { pd.vx = (nx - g.position.x) / dt; pd.vz = (nz - g.position.z) / dt; if (Math.hypot(pd.vx, pd.vz) > 8) pd.vx = pd.vz = 0; }
        g.position.set(nx, gy, nz);
        // blood trail droplets when limping
        if (pd.limp && gore && d < 35 && moving) {
          pd.limpDrip = (pd.limpDrip || 0) - dt;
          if (pd.limpDrip <= 0) { pd.limpDrip = 0.9 + R() * 0.6; _splatPt.set(nx, gy, nz); gore.splat(_splatPt, _vUp, 0.16 + R() * 0.14); }
        }
        // facing the way they're actually going (a step aside is a step, not a slide)
        const vs = Math.hypot(pd.vx, pd.vz);
        let yaw = vs > 0.25 ? Math.atan2(pd.vx, pd.vz) : Math.atan2(hx, hz);
        if (pd.hands > 0 || (pd.gp && (pd.gp.mode === "grab" || pd.gp.mode === "shooter"))) yaw = Math.atan2(toPx, toPz);   // facing the gun (or you, with it)
        if (pd.stagger > 0) yaw = Math.atan2(toPx, toPz);                     // turn to see who did that
        else if (pd.cower > 0 && pd.fear) yaw = Math.atan2(x - pd.fear.x, z - pd.fear.z);   // duck, back to the danger
        else if (pd.stare && !moving) yaw = Math.atan2(pd.stare.x - x, pd.stare.z - z);   // watching it: a slow turn, not a snap
        let dy = yaw - g.rotation.y; dy = Math.atan2(Math.sin(dy), Math.cos(dy));
        g.rotation.y += dy * Math.min(1, dt * (pd.stagger > 0 ? 10 : pd.stare ? 2.6 : 6));
        g.visible = d < far + (g.visible ? 5 : 0);
        if (g.visible) {
          const facing = pose(pd, g, dt, d, vs, toPx, toPz, idx);
          if (facing === null) continue;
          // Ambient / aura / wounded chatter
          if (quiet <= 0 && d < 4.5 && facing > 0.3 && !pd.spoke && !pd.fear && R() < dt * 0.6) {
            pd.spoke = 40;
            if (wounded && R() < 0.65) say(pick(CONCERN_LINES), pd, "scared");
            else if (wary && R() < 0.6) say(pick(UNEASY_LINES), pd, "scared");
            else if (!(pd.mem && pd.mem.hostileUntil > clock)) say(lineFor(world.districtAt(x, z)), pd);
          }
          if (pd.spoke) pd.spoke = Math.max(0, pd.spoke - dt);
        }
      }
    },
    // a round/blow/blast hit someone. Returns "dead", "incap", "hurt", or "body"
    damage(pd, hit) {
      if (pd.hero) return pd.hero.struck(hit, actor);
      if (crew) { if (hit.byPlayer && actor) pd.grudge = { who: actor, until: clock + 30 }; heed(pd); }
      // below Full gore nothing comes off: a decapitating hit is just a lethal headshot
      if (hit.decap && !(gore && gore.dismember)) hit = { ...hit, decap: false };
      // caught mid get-up: back down (a blow) or wherever the hit takes them; held: whatever hit them, it's over
      if (pd.getup) { pd.getup = null; pd.blend = null; if (hit.melee && !hit.blade) hit = { ...hit, knock: true, brawl: true, fist: true }; }
      if (pd.held && !hit.choke) pd.held = null;
      const zone = hit.zone || (hit.head ? "head" : "chest");
      const isHead = zone === "head" || !!hit.head;
      const nrm = hit.normal || (hit.dir ? hit.dir.clone().negate() : new THREE.Vector3(0, 0, 1));
      pd.B = pd.B || findBones(pd.h.group);

      // at the wheel: they die where they sit (slumped over it); vehicles.js lets the car roll on
      if (pd.inCar) {
        if (gore && hit.point) {
          gore.hit(hit.point, hit.dir || new THREE.Vector3(0, 0, 1), isHead ? 2.4 : 1.4, this.fx);
          if (hit.blast) gore.charBody(pd, hit.from, hit.blastDist ?? 1.5, this.fx);
          else if (hit.decap) gore.decapitate(pd, hit.dir, hit.point, this.fx);
          else if (!hit.melee && pd.B) gore.wound(pd, hit.bone || (isHead ? pd.B.head : pd.B.chest), hit.point, nrm, isHead ? "head" : "body");
        }
        pd.hp -= isHead ? 1000 : hit.damage; if (pd.hp > 0) return "hurt";
        pd.dead = true; const c = pd.inCar; if (c.occ) c.occ.dead = true; if (refs.onDriverKilled) refs.onDriverKilled(c); if (sfx.rattle) setTimeout(() => sfx.rattle(pd.voice, distTo(pd)), 400); return "dead";
      }

      if (gore && hit.point) gore.hit(hit.point, hit.dir || new THREE.Vector3(0, 0, 1), hit.blunt ? hit.blunt : hit.decap ? 3.4 : isHead ? 2.8 : (hit.force || 0) > 6 ? 1.9 : 1.1, this.fx);
      if (!pd.dead) Pulse.hurt(pd, hit, zone);   // LGE: Pulse: the body part takes it (damage, a break, bleeding, pain)

      // the machete: aimed at the neck it takes the head clean off; limbs sever progressively; torso bisects at the waist; repeated chops hack bodies to pieces
      if (hit.blade && pd.B) {
        const wasDead = pd.dead, isLimb = zone === "armL" || zone === "armR" || zone === "legL" || zone === "legR";
        const cut = !!(gore && gore.dismember);
        if ((zone === "head" || zone === "neck") && !pd.headless && !pd.bisected && cut) {
          if (!wasDead) { pd.hp = 0; die(pd, { ...hit, zone: "neck", decap: true, force: 2.5 }); if (sfx.rattle) setTimeout(() => sfx.rattle(pd.voice, distTo(pd)), 250); }
          else if (pd.rag) { pd.rag.impulse(hit.point, hit.dir, 2.5, "neck"); pd.rag.sleep = 0; }
          if (gore && gore.sever(pd, "head", "root", { dir: hit.dir, fx: this.fx, speed: 2.4 })) {
            if (hit.byPlayer && o.onGore) o.onGore(pd, "blade_decap", pd.hackCount || 1);
          }
          return wasDead ? "body" : "dead";
        }
        if (isLimb && cut && (wasDead || pd.incap || pd.ko || pd.down > 0 || hit.heavy || pd.hp - hit.damage <= 0 || R() < 0.85)) {
          let res = "body";
          if (!wasDead) {
            if (pd.hp - hit.damage <= 0) { pd.hp = 0; die(pd, { ...hit, zone, force: 2.5 }); res = "dead"; if (Math.random() < 0.8) scream(pd, true); }
            else { pd.hp -= hit.damage * 0.5; incapacitate(pd, { ...hit, zone, force: 2.5 }); res = "incap"; scream(pd, true); }
          } else if (pd.rag) { pd.rag.impulse(hit.point, hit.dir, 2.5, zone); pd.rag.sleep = 0; }
          if (gore.sever(pd, zone, hit.heavy || R() < 0.45 ? "root" : "distal", { dir: hit.dir, fx: this.fx, speed: 2.6 })) {
            if (hit.byPlayer && o.onGore) o.onGore(pd, "limb_sever", pd.hackCount || 1);
            return res;
          }
        }
        // waist / torso bisection: on explicit right-click heavy cleaves (or once arms & head are already severed), so normal chops slice limbs piece-by-piece first
        const upperGone = pd.headless && pd.cuts && pd.cuts.armL === "root" && pd.cuts.armR === "root";
        if ((zone === "chest" || zone === "pelvis") && cut && !pd.bisected && ((hit.heavyCleave && (wasDead || pd.hp - hit.damage <= 0)) || (wasDead && upperGone))) {
          if (!wasDead) { pd.hp = 0; die(pd, { ...hit, zone: "chest", force: 3.2 }); if (sfx.rattle) setTimeout(() => sfx.rattle(pd.voice, distTo(pd)), 250); }
          else if (pd.rag) { pd.rag.impulse(hit.point, hit.dir, 3.2, "chest"); pd.rag.sleep = 0; }
          if (gore.sever(pd, "torso", "root", { dir: hit.dir, fx: this.fx, speed: 2.8 })) {
            if (hit.byPlayer && o.onGore) o.onGore(pd, "torso_bisect", pd.hackCount || 1);
            return wasDead ? "body" : "dead";
          }
        }
        // lethal machete strike to torso/pelvis: take an arm off on the killing blow
        if (!wasDead && cut && pd.hp - hit.damage <= 0 && (zone === "chest" || zone === "pelvis")) {
          pd.hp = 0; die(pd, { ...hit, zone, force: 2.8 });
          if (Math.random() < 0.8) scream(pd, true);
          const arm = R() < 0.5 ? "armL" : "armR";
          if (gore.sever(pd, arm, "root", { dir: hit.dir, fx: this.fx, speed: 2.8 })) {
            if (hit.byPlayer && o.onGore) o.onGore(pd, "limb_sever", pd.hackCount || 1);
          }
          return "dead";
        }
        // hacking a corpse repeatedly: cleanly sever the next intact limb/head/torso on every chop, then carve deep slash wounds & gibs
        if (wasDead && gore) {
          if (cut) {
            const cuts = pd.cuts || {};
            const order = pd.bisected ? ["legL", "legR"] : ["armL", "armR", "legL", "legR", "head", "torso"];
            const nextPart = order.find((p) => p === "head" ? !pd.headless : p === "torso" ? !pd.bisected : cuts[p] !== "root");
            if (nextPart && gore.sever(pd, nextPart, "root", { dir: hit.dir, fx: this.fx, speed: 2.8 })) {
              if (pd.rag) { pd.rag.impulse(hit.point, hit.dir, 2.8, zone); pd.rag.sleep = 0; }
              if (hit.byPlayer && o.onGore) o.onGore(pd, nextPart === "torso" ? "torso_bisect" : nextPart === "head" ? "blade_decap" : "limb_sever", pd.hackCount || 1);
              return "body";
            }
          }
          gore.hack(pd, hit.bone || pd.B.hips, hit.point, hit.dir, this.fx);
          if (pd.rag) { pd.rag.impulse(hit.point, hit.dir, 3.0, zone); pd.rag.sleep = 0; }
          if (hit.byPlayer && o.onGore) o.onGore(pd, "corpse_hack", pd.hackCount || 1);
          return "body";
        }
        if (gore) gore.wound(pd, hit.bone || pd.B.chest, hit.point, nrm, "slash");
      }

      // already dead: react physically to shots, blunt beating to a pulp, post-mortem decapitation/head-smash & blast charring
      if (pd.dead) {
        if (gore) {
          if (hit.blast) gore.charBody(pd, hit.from, hit.blastDist ?? 3, this.fx);
          else if (hit.decap && !pd.headless) { gore.decapitate(pd, hit.dir, hit.point, this.fx); if (hit.byPlayer && o.onGore) o.onGore(pd, "shotgun_decap", 1); }
          else if (hit.melee && !hit.blade) {
            const isBat = (hit.blunt || 0) >= 0.75;
            if (isBat && (isHead || zone === "neck") && !pd.headless && !pd.bisected && gore.dismember && (hit.heavy || (pd.hackCount || 0) >= 2)) {
              gore.decapitate(pd, hit.dir, hit.point, this.fx);
              pd.hackCount = (pd.hackCount || 0) + 1;
              if (hit.byPlayer && o.onGore) o.onGore(pd, "shotgun_decap", pd.hackCount || 1);
            } else {
              gore.pulp(pd, hit.bone || (isHead ? pd.B.head : pd.B.chest), hit.point, hit.dir, this.fx, !!(hit.heavy || isBat));
              if (hit.byPlayer && o.onGore && (pd.hackCount || 0) >= 2) o.onGore(pd, "corpse_hack", pd.hackCount || 1);
            }
          }
          else if (!hit.melee && !hit.car && (hit.bone || pd.B)) gore.wound(pd, hit.bone || (isHead ? pd.B.head : pd.B.chest), hit.point, nrm, isHead ? "head" : "body");
        }
        if (pd.rag) {
          if (hit.blast && hit.from) pd.rag.blast(hit.from, hit.force || 9, (hit.blastDist ?? 4) < 4.5);
          else { pd.rag.impulse(hit.point, hit.dir, hit.force || 3.2, zone); pd.rag.sleep = 0; }
        }
        return "body";
      }

      // explosion hit: char skin/clothes, blast gibs, launch mangled ragdoll
      if (hit.blast) {
        if (gore) gore.charBody(pd, hit.from, hit.blastDist ?? 3, this.fx);
        pd.hp -= hit.damage * (pd.swat ? 0.75 : 1);
        if (pd.hp <= 0) {
          die(pd, { ...hit, zone: "chest", force: hit.force || 11 });
          if (Math.random() < 0.75) scream(pd, true);
          if (sfx.rattle) setTimeout(() => sfx.rattle(pd.voice, distTo(pd)), 650);
          return "dead";
        }
        knock(pd, { point: hit.point, dir: hit.dir, force: hit.force || 7, zone: "chest" });
        if (pd.rag && hit.from) pd.rag.blast(hit.from, Math.min(8, hit.force || 6), false);
        if (sfx.grunt) sfx.grunt(pd.voice, distTo(pd));
        return "hurt";
      }

      // headshot: instant lethal kill + persistent skull bullet hole (or shotgun decapitation!)
      if (isHead) {
        pd.hp = 0;
        die(pd, { ...hit, zone: "head", force: hit.force || (hit.decap ? 6.5 : 4.5) });
        if (gore) {
          if (hit.decap) {
            gore.decapitate(pd, hit.dir, hit.point, this.fx);
            if (hit.byPlayer && o.onGore) o.onGore(pd, "shotgun_decap", 1);
          } else if (!hit.melee && pd.B && pd.B.head) {
            gore.wound(pd, pd.B.head, hit.point, nrm, "head");
            // the exit: a fan of blood and matter out the back of the skull, a wound where it came out
            if (hit.dir) {
              const out = hit.point.clone().addScaledVector(hit.dir, 0.2);
              gore.hit(out, hit.dir, 1.8, this.fx); gore.spawnGibs(out, hit.dir, 3, "head");
              gore.wound(pd, pd.B.head, out, hit.dir, "head");
            }
          }
        }
        if (sfx.rattle) setTimeout(() => sfx.rattle(pd.voice, distTo(pd)), 300);
        return "dead";
      }

      // attach persistent entry wound to the struck bone for firearm impacts
      if (gore && !hit.melee && !hit.car && (hit.bone || pd.B)) {
        gore.wound(pd, hit.bone || (pd.B && pd.B.chest), hit.point, nrm, "body");
      }

      const effDmg = hit.damage * (pd.swat ? 0.65 : 1);

      // already incapacitated & writhing on the ground: follow-up hits hurt or finish them off
      if (pd.incap) {
        if (pd.rag && hit.point && hit.dir) pd.rag.impulse(hit.point, hit.dir, hit.force || 3.5, zone);
        pd.hp -= effDmg;
        if (pd.hp <= 0) {
          die(pd, { ...hit, zone, force: hit.force || 4.2 });
          if (sfx.rattle) setTimeout(() => sfx.rattle(pd.voice, distTo(pd)), 500);
          return "dead";
        }
        pd.incap.groanT = 0.2;
        if (sfx.grunt) sfx.grunt(pd.voice, distTo(pd));
        return "incap";
      }

      // limb shots (legs / arms): non-lethal limping & disabling incapacitation instead of instant death!
      const isLeg = zone === "legL" || zone === "legR";
      const isArm = zone === "armL" || zone === "armR";
      if ((isLeg || isArm) && !hit.car && !hit.melee) {
        const side = (zone === "legL" || zone === "armL") ? "L" : "R";
        pd.legDmg = pd.legDmg || { L: 0, R: 0 };
        pd.armDmg = pd.armDmg || { L: 0, R: 0 };
        pd.hp = Math.max(18, pd.hp - effDmg);
        if (isLeg) {
          pd.legDmg[side] += effDmg;
          const bothLegs = pd.legDmg.L > 0 && pd.legDmg.R > 0;
          if (pd.legDmg[side] >= 28 || bothLegs || pd.limp === side) {
            incapacitate(pd, { ...hit, zone, force: hit.force || 4.0 });
            return "incap";
          }
          pd.limp = side;
          pd.stagger = pd.cop ? 0.35 : 0.75;
          if (!pd.cop && stumble(pd, hit, zone)) {   // the leg buckles under them, or they catch it
            if (Pulse.injuries(pd).part[zone].frac) Pulse.ctl(pd) && Pulse.ctl(pd).go("fall");
          }
          if (sfx.grunt) sfx.grunt(pd.voice, distTo(pd));
          if (!pd.cop) {
            if (pd.st) breakUp(pd.st.lead ? pd : pd.st.mate);
            pd.cower = 0; pd.pause = 0.45;
            if (hit.from) pd.fear = { x: hit.from.x, z: hit.from.z, t: 22 };
            say(pick(PAIN_LEG), pd, "scared");
          }
          return "hurt";
        }
        // arm hit: disrupts aim/firing; heavy or dual arm wounds disable them on the ground
        pd.armDmg[side] += effDmg;
        pd.armHurt = Math.max(pd.armHurt || 0, 3.0);
        if (pd.armDmg[side] >= 32 || (pd.armDmg.L > 0 && pd.armDmg.R > 0)) {
          incapacitate(pd, { ...hit, zone, force: hit.force || 3.6 });
          return "incap";
        }
        pd.stagger = pd.cop ? 0.3 : 0.65;
        if (!pd.cop) stumble(pd, hit, zone);
        if (sfx.grunt) sfx.grunt(pd.voice, distTo(pd));
        if (!pd.cop) {
          if (pd.st) breakUp(pd.st.lead ? pd : pd.st.mate);
          pd.cower = 0; pd.pause = 0.35;
          if (hit.from) pd.fear = { x: hit.from.x, z: hit.from.z, t: 20 };
        }
        return "hurt";
      }

      // torso, neck, pelvis, melee, or vehicle impact
      // non-lethal melee knockout (fists/bat): knocks them out cold instead of killing on first KO; hitting an already-KO'd person can kill them
      if (hit.melee && !hit.blade && !pd.ko && !pd.incap && (hit.ko || pd.hp - effDmg <= 0)) {
        if (pd.hp - effDmg <= 25 || (hit.ko && hit.knock && R() < 0.72)) {
          knockOut(pd, { ...hit, zone, force: hit.force || 5 });
          return "ko";
        }
      }
      pd.hp -= effDmg;
      if (pd.hp <= 0) {
        die(pd, { ...hit, zone, force: hit.force || 4.5 });
        // a fast car takes them at the knees: a leg (or an arm) can go
        if (hit.car && gore && pd.rag && (hit.speed || 0) > 15) {
          const v = hit.speed, d = hit.dir || new THREE.Vector3(0, 0, 1);
          if (R() < Math.min(0.85, (v - 15) / 14)) gore.sever(pd, R() < 0.5 ? "legL" : "legR", v > 24 && R() < 0.4 ? "root" : "distal", { dir: d, speed: v * 0.35, fx: this.fx, crush: true });
          if (v > 22 && R() < 0.35) gore.sever(pd, R() < 0.5 ? "armL" : "armR", "distal", { dir: d, speed: v * 0.4, fx: this.fx, crush: true });
        }
        if (Math.random() < 0.65) scream(pd, true);
        if (sfx.rattle) setTimeout(() => sfx.rattle(pd.voice, distTo(pd)), 700 + Math.random() * 500);
        return "dead";
      }
      if (pd.ko && pd.rag) { pd.rag.impulse(hit.point, hit.dir, hit.force || 2.5, zone); pd.rag.sleep = 0; if (sfx.grunt) sfx.grunt(pd.voice, distTo(pd)); return "ko"; }
      if (pd.cop) { pd.stagger = pd.swat ? 0.18 : 0.35; if (sfx.grunt) sfx.grunt(pd.voice, distTo(pd)); return "hurt"; }   // police.js decides what they do about it
      if (pd.down > 0 && pd.rag) { pd.rag.impulse(hit.point, hit.dir, hit.force || 2.5, zone); pd.rag.sleep = 0; pd.down = Math.max(pd.down, 1.5); return "hurt"; }
      if (sfx.grunt) sfx.grunt(pd.voice, distTo(pd));
      // a car puts a sleeper on the ground; they get back up from the ragdoll and run, or fight if they're angry enough
      if (pd.homeless && hit.car) {
        pd.anger += 3;
        if (!(pd.brave > 0.55 && pd.hp > 40)) {
          const fx = hit.from ? hit.from.x : ear.x, fz = hit.from ? hit.from.z : ear.z;
          pd.fear = { x: fx, z: fz, t: 16 };
        }
        knock(pd, { point: hit.point, dir: hit.dir, force: hit.force || 4, zone }); if (pd.rag && hit.car) pd.rag.carry(hit.car); return "hurt";
      }
      if (hit.byPlayer) rememberHostile(pd, 50);
      if (!hit.melee && Math.random() < 0.55) setTimeout(() => scream(pd, true), 180);
      if (pd.st) breakUp(pd.st.lead ? pd : pd.st.mate);
      pd.stagger = 0.7; pd.cower = 0; pd.pause = 0.4;
      // LGE: Pulse: a car takes their feet; a round or a punch rocks them (they step, catch themselves, or go down)
      if (hit.car && (hit.speed || 0) > 3 && Pulse.can(pd)) { knock(pd, { point: hit.point, dir: hit.dir, force: hit.force || 4, zone, car: true, speed: hit.speed }); if (pd.rag) pd.rag.carry(hit.car); }
      else if (hit.fist && !hit.knock) flinchAt(pd, hit, zone);   // a punch rocks them; they keep their feet (no ragdoll)
      else if (!(hit.melee && hit.knock)) stumble(pd, hit, zone);
      if (hit.melee) {   // hit with a fist or a bat: down, or it starts a fight, or they run
        pd.anger += 2;
        if (hit.knock) { knock(pd, { point: hit.point, dir: hit.dir, force: hit.force || 4, zone, brawl: !!hit.brawl, sweep: hit.sweep || null }); return "hurt"; }
        if (pd.brave > 0.5 && pd.hp > 40) { if (!pd.free || pd.free.mode !== "fight") squareUp(pd); pd.stagger = 0.35; return "hurt"; }
        pd.free = pd.free ? Object.assign(pd.free, { mode: "back" }) : null;
      }
      if (hit.from) pd.fear = { x: hit.from.x, z: hit.from.z, t: 20 };
      pd.speed = Math.max((pd.baseSpeed || 1.2) * 0.55, pd.speed * 0.8);   // hurt: slower, but floored so repeated hits don't freeze them
      return "hurt";
    },
    /* the tyres of car c going over anyone on the ground: a limb mangled or torn off, a chest caved in, a head popped */
    crush(c, byPlayer) {
      if (!gore || !c) return;
      const S = c.S || { hw: 0.95, hl: 2.3 }, a = c.a || 0;
      const vx = c.vx !== undefined ? c.vx : Math.sin(a) * (c.speed || 0), vz = c.vz !== undefined ? c.vz : Math.cos(a) * (c.speed || 0), v = Math.hypot(vx, vz);
      if (v < 1.5) return;
      const co = Math.cos(a), sn = Math.sin(a), wx = S.hw * 0.8, wz = S.hl * 0.68, reach = S.hl + 2.5;
      for (const pd of peds) {
        const Rg = pd.rag; if (!Rg || pd.hero || pd.inCar || pd.carried || pd.stowedIn || !pd.h.group.visible || !Rg.gone) continue;   // (a player's body isn't torn up)
        const h = Rg.p[0]; if (Math.abs(h.x - c.x) > reach || Math.abs(h.z - c.z) > reach) continue;
        Rg.crushT = Rg.crushT || new Float32Array(Rg.p.length).fill(-9);
        for (let i = 0; i < Rg.p.length; i++) {
          if (Rg.gone[i]) continue;
          const p = Rg.p[i], rx = p.x - c.x, rz = p.z - c.z, lx = rx * co - rz * sn, lz = rx * sn + rz * co;
          if (Math.abs(Math.abs(lx) - wx) > 0.24 || Math.abs(Math.abs(lz) - wz) > 0.4) continue;
          const g = world.heightAt(p.x, p.z); if (p.y - g > 0.42) continue;   // not down where a tyre rolls
          if (clock - Rg.crushT[i] < 0.7) continue; Rg.crushT[i] = clock;
          this.crushPart(pd, i, c, vx / v, vz / v, v, byPlayer);
          if (pd.headless && RAG_PTS[i] === "top") break;
        }
      }
    },
    crushPart(pd, i, c, dx, dz, v, byPlayer) {
      const Rg = pd.rag, n = RAG_PTS[i], p = Rg.p[i], dir = new THREE.Vector3(dx, 0, dz), fx = this.fx, g = world.heightAt(p.x, p.z);
      // pressed into the road and dragged a little
      p.y = Math.min(p.y, g + 0.04); Rg.o[i].set(p.x - dx * v / 90 * 0.5, p.y, p.z - dz * v / 90 * 0.5); Rg.sleep = 0;
      const at = p.clone(), alive = !pd.dead;
      if (sfx.impact) sfx.impact("flesh", distTo(pd), 0);
      const kill = (zone) => { if (pd.dead) return; pd.hp = 0; const hit = { point: at, dir, zone, force: 1.5, car: c, byPlayer }; die(pd, hit); if (this.onCrushKill) this.onCrushKill(pd, hit); if (sfx.rattle) setTimeout(() => sfx.rattle(pd.voice, distTo(pd)), 400); };
      if (n === "top") { if (pd.headless) return; gore.crushHead(pd, dir, fx); kill("head"); }
      else if (n === "hips" || n === "spine" || n === "chest" || n === "neck") { gore.crushTorso(pd, at, dir, fx); if (n !== "hips" || v > 6) kill("chest"); else if (alive && !pd.incap) incapacitate(pd, { zone: "pelvis", point: at, dir, force: 1 }); }
      else {
        const side = n.endsWith("L") ? "L" : "R", leg = /^(th|kn|an|to)/.test(n), part = (leg ? "leg" : "arm") + side;
        gore.crushLimb(pd, part, n.startsWith("th") || n.startsWith("sh") ? "root" : "distal", dir, v, fx);
        if (alive && !pd.dead && !pd.incap) { incapacitate(pd, { zone: part, point: at, dir, force: 1 }); scream(pd, true); }
      }
      if (alive) this.alarm(at.x, at.z, 30, true, "car");
    },
    // something went wrong at (x, z): people within r run from it; the closest may duck first
    // a car nudged them: a stagger, a step aside and a word for the driver
    bump(pd, x, z) {
      if (pd.dead || pd.incap || pd.ko || pd.stagger > 0) return;
      const g = pd.h.group.position; pd.stagger = 1.2; nudge(pd, g.x - x, g.z - z, 0.5);
      { const ax = g.x - x, az = g.z - z, al = Math.hypot(ax, az) || 1; Pulse.bump(pd, ax / al, az / al, 0.8); }   // LGE: Pulse: rocked off it
      if (quiet <= 0) say(BUMP[(R() * BUMP.length) | 0], pd, "angry");
    },
    // kind: what happened ("gun", or "car" when someone's been hit by one) picks what they shout
    knock: (pd, hit) => knock(pd, hit), knockOut: (pd, hit) => knockOut(pd, hit), defuseLeave, bumped, squareUp, makeCop, setSwat, makeNpc, makeDriver, makeHomeless, toStreet,
    rememberHostile, rememberFriendly,
    hasHostileMemory(pd) { return !!(pd && pd.mem && pd.mem.hostileUntil > clock); },
    hasFriendlyMemory(pd) { return !!(pd && pd.mem && pd.mem.friendlyUntil > clock); },
    clearBody: resetInjury,
    // someone you've spoken to: they stop and look, and maybe nod or shake their head
    // stop and watch (x, z) for `t` seconds: a beat to take something in before deciding what to do about it
    stare(pd, x, z, t) { if (pd.dead || pd.incap || pd.ko || pd.down > 0 || pd.inCar || pd.stowedIn) return; pd.stare = { x, z, t }; pd.pause = Math.max(pd.pause || 0, t); },
    // someone who saw it mutters about it (not the police call)
    mutter(pd, line) { if (quiet <= 1.5 && !pd.dead && !pd.incap) say(line, pd, "scared"); },
    react(pd, gest, pause = 2) { if (pd.dead || pd.incap || pd.ko || pd.down > 0) return; pd.pause = Math.max(pd.pause || 0, pause); if (gest && pd.act[gest]) { pd.gest = gest; pd.gW = 1; pd.act[gest].time = 0; } },
    get drivers() { return peds.filter((pd) => pd.driver); },
    bind(r) { Object.assign(refs, r); },
    /* fist fights (weapons.js): taking someone in a chokehold, letting go (or them breaking out), choking them out */
    hold(pd) {
      if (pd.st) breakUp(pd.st.lead ? pd : pd.st.mate);
      clearPhone(pd);
      pd.free = null; pd.fear = null; pd.cower = 0; pd.stagger = 0; pd.pause = 0; pd.react = null; pd.calling = null; pd.hands = 0;
      pd.anger = Math.max(pd.anger || 0, 2);
      // the tough ones may get an elbow back into you and out (sooner the tougher), the rest just fade
      const tough = pd.brave > 0.62 && pd.hp > 55 && R() < 0.45;
      pd.held = { t: 0, seed: R() * 6.28, breakAt: tough ? 1.1 + R() * 1.6 : 0 };
      if (sfx.grunt) sfx.grunt(pd.voice, distTo(pd));
      rememberHostile(pd, 50);
    },
    // how: "free" (you let go early), "broke" (they elbowed out)
    letGo(pd, how) {
      if (!pd.held) return; pd.held = null;
      const g = pd.h.group, y = g.rotation.y, fx = Math.sin(y), fz = Math.cos(y);
      // shoved off forward, staggering, then turn on you or run
      hitReact(pd, { dir: new THREE.Vector3(fx, 0, fz), force: 4.4, point: null }, "chest");
      pd.anger += 3;
      if (pd.brave > 0.5 && pd.hp > 40) { squareUp(pd); if (pd.free) pd.free.cd = 0.9 + R() * 0.4; }
      else { pd.free = { mode: "back", cd: 0, punch: 0, t: 0 }; pd.fear = { x: ear.x, z: ear.z, t: 16 }; say(pick(BACKOFF), pd, "scared"); }
      if (how === "broke" && sfx.grunt) sfx.grunt(pd.voice, distTo(pd));
    },
    // held long enough: out cold (the ragdoll goes limp out of the arm)
    chokeOut(pd) {
      if (!pd.held) return;
      const g = pd.h.group, y = g.rotation.y;
      pd.held = null;
      knockOut(pd, { point: g.position.clone().setY(g.position.y + 1.4), dir: new THREE.Vector3(-Math.sin(y) * 0.4, -1, -Math.cos(y) * 0.4).normalize(), force: 1.2, zone: "neck", byPlayer: true, melee: true });
    },
    /* who could see (or hear, when loud=true) something happen at (x, z): people about, not police, with clear LOS */
    witnesses(x, z, r = 45, loud = true) {
      const out = [];
      _to.set(x, world.heightAt(x, z) + 1.2, z);
      for (let i = 0; i < peds.length; i++) {
        const pd = peds[i]; if (pd.dead || pd.incap || pd.ko || pd.noPoliceCall || pd.down > 0 || pd.inCar || pd.stowedIn || pd.cop || pd.npc || !pd.h.group.visible || (pd.benched && !pd.out)) continue;
        const g = pd.h.group.position, dx = x - g.x, dz = z - g.z, d = Math.hypot(dx, dz); if (d > r) continue;
        // Silent crimes require the bystander to actually be facing toward the scene (or very close)
        if (!loud && d > 4) {
          const dot = (Math.sin(pd.h.group.rotation.y) * dx + Math.cos(pd.h.group.rotation.y) * dz) / (d || 1);
          if (dot < -0.1) continue;
        }
        _eye.set(g.x, g.y + 1.6, g.z);
        if (d > 3 && world.grid.hitInto(_eye, _to, false, _hitRes).t < 1) continue;
        out.push({ pd, d });
      }
      return out.sort((a, b) => a.d - b.d).map((q) => q.pd);
    },
    // a witness calls it in: stops, phone to the ear, says it, and after `secs` it's done (go()); hurt or killed first, it isn't
    // script: a line, or [{ t, text }] said at those seconds into it; dial: seconds of thumbing the phone first
    call(pd, script, secs, go, dial = 0) {
      if (pd.calling || pd.incap || pd.ko || pd.noPoliceCall) return false;
      if (typeof script === "string") script = [{ t: dial, text: script }];
      pd.calling = { t: secs, go, dial, script: script || [], i: 0, el: 0 }; pd.pause = Math.max(pd.pause || 0, secs); return true;
    },
    // the first reaction to something awful: out loud, whoever else is talking (a little apart from the next one)
    exclaim(pd, line, worse = 0.5) {
      if (pd.dead || pd.incap || pd.ko || pd.down > 0) return;
      const now = performance.now(); if (now - lastExclaim < 380) return; lastExclaim = now;
      say(line, pd, "scared"); if (worse > 0.8 && R() < 0.35) scream(pd, true);
      if (!pd.fear && pd.act && pd.act.headShake && R() < 0.4) { pd.gest = "headShake"; pd.gW = 1; pd.act.headShake.time = 0; }
    },
    // someone from the crowd walking near (x, z) (not busy, not frightened, not standing about)
    nearest(x, z, r) {
      let best = null, bd = r;
      for (let i = 0; i < peds.length; i++) { const pd = peds[i]; if (pd.benched || pd.dead || pd.incap || pd.down > 0 || pd.free || pd.fear || pd.st || pd.inCar || pd.cop || pd.npc || pd.driver || !pd.h.group.visible) continue; const g = pd.h.group.position, d = Math.hypot(g.x - x, g.z - z); if (d < bd) { bd = d; best = pd; } }
      return best;
    },
    goTo(pd, x, z, done) { pd.free = { mode: "goto", x, z, done, t: 0, cd: 0, punch: 0 }; },
    walkBack(pd) { pd.inCar = null; pd.free = { mode: "back", cd: 0, punch: 0, t: 0 }; },
    // off the street for now (someone from the crowd who drove away): back out of sight, a new face later
    hide(pd) { pd.inCar = null; if (pd.driver) toPool(pd); else revive(pd, thin(pd)); },
    say(pd, kind) { if (kind === "jacked") say(pick(pd.brave > 0.55 ? FIGHT : PANIC), pd, pd.brave > 0.55 ? "angry" : "scared"); },
    set lod(v) {   // low/verylow: no eyes, brows or lashes (tiny, but whole meshes each), tighter draw & anim rate
      lod = typeof v === "number" ? v : (v ? 1 : 0);
      for (const pd of peds) { if (pd.headless) continue; pd.h.group.traverse((m) => { if (m.isMesh && /eye|brow|lash/i.test(m.name)) m.visible = !lod; }); }
    },
    get cops() { return peds.filter((pd) => pd.cop); },
    get fighting() { return peds.filter((pd) => pd.free && pd.free.mode === "fight" && !pd.dead && !pd.incap); },
    getDebugInfo() {
      let visible = 0, fleeing = 0, cowering = 0, fighting = 0, calling = 0;
      for (let i = 0; i < peds.length; i++) {
        const pd = peds[i];
        if (!pd.h.group.visible || pd.cop || pd.npc || pd.dead) continue;
        visible++;
        if (pd.cower > 0) cowering++;
        else if (pd.fear) fleeing++;
        if (pd.free && pd.free.mode === "fight") fighting++;
        if (pd.calling) calling++;
      }
      return { visible, limit, fleeing, cowering, fighting, calling };
    },
    // A horn draws a glance on the sidewalk and quickens a crossing.
    // Leave scripted scenes, emergencies and active calls alone.
    horn(c) {
      const fx=Math.sin(c.a), fz=Math.cos(c.a);
      for (const pd of peds) {
        if (!pd.w || pd.inCar || pd.st || pd.cop || pd.npc || pd.fear || pd.calling ||
            pd.dead || pd.incap || pd.down>0 || pd.hands>0 || !pd.h.group.visible) continue;
        const p=pd.h.group.position, dx=p.x-c.x, dz=p.z-c.z;
        const along=dx*fx+dz*fz;
        if (along<0 || along>14 || Math.abs(dx*fz-dz*fx)>5 || Math.abs(p.y-c.y)>2.5) continue;
        if (pd.w.kind==="cross") {
          if (!pd.waiting && pd.s>.7) pd.hurryUntil=clock+1.8;
        } else if (!(pd.hornUntil>clock)) {
          pd.hornUntil=clock+4;
          pd.stare={x:c.x,z:c.z,t:.85};
          pd.pause=Math.max(pd.pause || 0,.85);
        }
        if (along<7) startle(pd,along);
      }
    },
    alarm(x, z, r = 40, shout = true, kind = "gun") {
      let nearest = null, nd = Infinity, responders = 0;
      const severity = kind === "gun" ? 1.0 : kind === "car" ? 0.72 : 0.48;
      const aura = refs.mental && refs.mental.getSocialAura ? refs.mental.getSocialAura() : 0;
      const armedNow = !!(refs.armed && refs.armed());
      for (let i = 0; i < peds.length; i++) {
        const pd = peds[i]; if (pd.cop || pd.npc) continue;
        if (pd.benched && !pd.homeless && !(pd.driver && pd.out)) continue;
        const g = pd.h.group.position, d = Math.hypot(g.x - x, g.z - z);
        if (d > r || pd.dead || pd.incap || pd.down > 0 || pd.inCar || !pd.h.group.visible) continue;
        if (pd.free && pd.free.mode === "fight") { if (kind === "fight") continue; pd.free.mode = "back"; }
        if (pd.st) breakUp(pd.st.lead ? pd : pd.st.mate);
        if (kind === "gun") startle(pd, d);
        const fresh = !pd.fear;
        // Count nearby calm/allied pedestrians via SpatialHash2D for crowd-courage context
        let allies = 0;
        crowdHash.forEachNear(g.x, g.z, 7, (o2) => { if (o2 !== pd && !o2.fear) allies++; });
        const uctx = _utilCtx;
        uctx.dNorm = Math.min(1, d / Math.max(1, r));
        uctx.d = d;
        uctx.severity = severity;
        uctx.brave = pd.brave ?? 0.5;
        uctx.hpNorm = Math.max(0, Math.min(1, (pd.hp || 100) / 100));
        uctx.allies = Math.min(1, allies / 4);
        uctx.armed = armedNow;
        uctx.kind = kind;
        uctx.aura = aura;
        uctx.canFight = kind === "fight" && !armedNow && responders < 1 && d < 12 && !pd.homeless;

        const choice = CROWD_SCORER.evaluate(uctx);
        const actId = choice && choice.name ? choice.name : "flee";
        pd.aiIntent = actId;

        if (actId === "rubberneck" && fresh && d > 15) {
          // Safe distant bystander stops to watch rather than sprinting across town
          pd.stare = { x, z, t: 3.5 + R() * 3 };
          pd.pause = Math.max(pd.pause || 0, 3.0 + R() * 2.5);
        } else if (actId === "fight" && uctx.canFight) {
          responders++;
          squareUp(pd);
        } else {
          pd.fear = { x, z, t: 9 + R() * 8 };
          if (actId === "cower" && fresh) {
            pd.cower = 2.0 + R() * 2.8;
            pd.pause = Math.max(pd.pause || 0, 0.25);
          } else if (actId === "freeze" && fresh) {
            pd.pause = 0.7 + R() * 1.1;
            pd.stare = { x, z, t: pd.pause };
          } else {
            pd.pause = fresh ? (d > 12 && pd.brave > 0.6 ? 0.5 + R() * 0.9 : 0.12 + R() * 0.3) : 0;
            if (fresh && pd.pause > 0.28) pd.stare = { x, z, t: pd.pause };
          }
          // run whichever way along the block takes them away from it
          if (pd.w) { pointOn(pd.w, pd.s + 2, tmp); const a = Math.hypot(tmp.x - x, tmp.z - z); pointOn(pd.w, Math.max(0, pd.s - 2), tmp); if (a < Math.hypot(tmp.x - x, tmp.z - z)) reverse(pd); }
        }
        if (d < nd) { nd = d; nearest = pd; }
      }
      if (shout && nearest && nd < 25) { quiet = 0; { const L = kind === "car" ? STRUCK : kind === "fight" ? BRAWL : PANIC; say(L[(R() * L.length) | 0], nearest, "scared"); } quiet = 3 + R() * 3; }
      // someone near it screams
      if (nearest && nd < 30 && R() < 0.8) scream(nearest);
      return nearest;
    },
    // keep the player from walking through people; a sprinting player knocks them off their stride
    push(p, r, speed) {
      for (let i = 0; i < peds.length; i++) {
        const pd = peds[i]; if (pd.benched && !pd.homeless && !(pd.driver && pd.out) && !pd.cop) continue;
        if (pd.dead || pd.incap || pd.down > 0 || pd.inCar || pd.held || pd.hero || !pd.h.group.visible) continue;
        const g = pd.h.group.position, dx = p.x - g.x, dz = p.z - g.z, dd = Math.hypot(dx, dz), m = r + 0.3;
        if (dd < m && dd > 1e-4) {
          p.x = g.x + dx / dd * m; p.z = g.z + dz / dd * m;
          if (!pd.cop && !pd.npc) bumped(pd, p.x, p.z, speed || 0);
        }
      }
    }
  };
  cues.rules(api, ["damage", "alarm", "crush", "bump", "push", "horn", "hold", "letGo", "chokeOut", "toStreet", "hide", "call", "exclaim"]);
  return api;
}
