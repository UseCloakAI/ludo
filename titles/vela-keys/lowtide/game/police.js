import { source, walker } from "./acoustics.js?v=dev";
/* The Vela Keys PD and the wanted level.

   0★ Ambient Patrols: 1-2 cruisers patrol Vela Keys calmly (lights off, obeying signals)
      and respond organically if they witness a crime, spot a stolen police cruiser, hear gunfire,
      have a weapon aimed at them, or are rammed.
   1★ Patrol & Arrest: verbal warnings, non-lethal baton chase & dodgeable taser, and [X] Surrender
      (escalates to lethal force if you pull/fire a firearm or assault an officer).
   2★ Active Pursuit: Lead Pursuer (PIT) + Flanker (A* cut-off) + Box-In units, lethal pistol
      firefights with car/wall cover, burst fire + reload windows, corner-steering foot AI, and flanking.
   3★ Roadblocks & Air Support: angled dual-cruiser roadblocks placed ahead out of close pop-in range
      with cones, flares, spike strips & barricade defenders, shotgun officers, and helicopter with
      volumetric spotlight sweep.
   4★ Tactical / SWAT: armored MKPD Tactical vans with 160-HP helmeted SWAT officers firing burst
      carbines/shotguns, plus helicopter door gunner (LOS-checked) and lock-on rockets.
   5★ Code 5 Lockdown: full SWAT + roadblocks + citywide siren + PA & strike drones.
   6★ (hidden) Lockdown: command drone keeps the case warm; hunter drones pulse engines (drones.js).

   Stealth & Evasion: directional vision cones shown on the radar (glass-aware LOS so car windows
   don't blind officers while walls/ducking behind cars give real cover), visual persistence grace
   so brief pillar/corner breaks never flicker the chase state, immediate local unit reaction when
   an officer gets suspicious (?) or radios (!), and honest LKP grid search.

   The case file (evidence.js): officers only know what somebody saw. A witness reports what they could make out
   from where they stood; an officer in sight picks up more the longer they look. Each lead (face, clothes, car,
   weapon, the bank's tape) is a symbol under the stars while it still fits you. With nothing on file the stars are
   hollow: units go to the scene and look for someone acting strangely, and one on foot may come over for a word.
   They act on what they have: a second look at cars and people who fit, an abandoned car found and searched round,
   officers out on foot when that's how you were last seen. Once they give up, the area stays hot for a while and an
   officer who recognises you there picks the case back up.

   Performance: Chromebook-first zero-allocation hot paths, shared weapon meshes, and live
   tier scaling (Very Low / Low / High Performance on Mac Chrome) via setPerf(tier). */
import * as THREE from "three";
import { findBones, ik, turnWorld, wpos } from "./rig.js?v=dev";
import { lanePoint, STATION_POS } from "./world.js?v=dev";
import { createSpotlight, updateSpotlight, setSpotlightVisible, disposeSpotlight } from "./spotlight.js?v=dev";
import { describeCar } from "./carmodels.js?v=dev";
import { difficulty, perfProfile, radioDelay, line as radioLine, SearchGrid } from "./dispatch.js?v=dev";
import * as Witness from "./witness.js?v=dev";
import { CHASE, Trail, Flight, formation, escapeRate } from "./chase.js?v=dev";
import { CaseFile, person, glimpse, recognise, oddness, starState, SURE, WEAPONS, FACE, CLOTHES, CAR, WEAPON, CAMERA } from "./evidence.js?v=dev";
import {
  Blackboard, AttackTokens, CoverRegistry, scoreCoverPoint,
  UtilityScorer, Curves, SpatialHash2D, Steering
} from "../lge/ai.js?v=dev";

export const STATION = Object.assign(STATION_POS, { name: "Vela Keys PD" });
const _recyc = {};
const COPS_PER_CAR = 2, HELI_HP = 260, MAX_LEVEL = 6;
const SAY = {
  stop: ["Police! Stop right there!", "Freeze!", "Stay where you are!"],
  armed: ["Drop the weapon!", "Suspect is armed!", "Put it down, now!"],
  shoot: ["Shots fired, shots fired!", "Take cover!", "Open fire!"],
  arrest: ["Hands where I can see them!", "Get on the ground!", "You're under arrest.", "Stop resisting!"],
  tase: ["Taser! Taser! Taser!", "Don't move or I'll tase you!", "Deploying taser!"],
  baton: ["Stop resisting!", "Stay down!", "Get on the ground!"],
  chase: ["We've got a runner!", "Don't make this harder!", "Stop running!"],
  lost: ["We lost them.", "Suspect's gone. Stand down."],
  search: ["Visual lost! Switching to grid search.", "Lost eyes on the suspect, sweeping the block."],
  heli: ["Air unit is down!", "We lost the chopper!"],
  cover: ["Get behind cover!", "Cover me!", "I'm pinned!", "Flank them!"],
  reload: ["Reloading! Cover me!", "Changing mags!"],
  down: ["Officer down! Requesting backup!", "Partner's hit! Need backup now!"],
  swat: ["Tactical unit on scene!", "SWAT deployed, move in!"],
  roadblock: ["Roadblock established ahead!", "Spikes and barricade set!"],
  respot: ["Visual re-acquired!", "Got eyes on the suspect!"],
  swap: ["Suspect switched vehicles — now in {car}!", "Alert: suspect is now driving {car}!"],
  face: ["Got a clear look at their face. Sending it out.", "I saw their face, updating the description."],
  clothes: ["Suspect's wearing {clothes}.", "Update: look for {clothes}."],
  car: ["Suspect's driving {car}.", "Vehicle is {car}, all units."],
  weapon: ["They've got {weapon}!", "Careful, {weapon}!"],
  ask: ["Hey. You. Hold up a second.", "Police. Can I have a word?", "Excuse me. Did you see what happened here?"],
  cleared: ["All right. Move along.", "Okay. You're good to go.", "Fine. Head home, it's not safe out here."],
  bolt: ["Hey! Stop right there!", "They're running! That's got to be them!"],
  look: ["Hold on. Does that fit the description?", "Check that one."],
  wrong: ["Negative. Not them.", "Wrong one. Keep looking."],
  canvass: ["Excuse me, did you see what happened?", "Police. Anybody get a look at who did this?", "You been here long? See anything?"],
  thanks: ["All right. Thanks anyway.", "Okay. Nobody saw a thing.", "If you remember anything, call us."],
  trail: ["They went {dir} on {street}! Stay on them!", "Lost visual, last seen {dir} on {street}. Keep moving!", "Around the corner on {street}, go, go!"],
  cold: ["Trail's gone cold. Spread out and search the area.", "No sign of them. Start a grid around {street}.", "They can't be far. Check every street."],
  tip: ["Caller has {car} speeding {dir} on {street}.", "Report of {car} on {street}, heading {dir}. Units respond."],
  flee: ["Suspect is not stopping! Requesting more units.", "Pursuit in progress, we need backup out here!", "They're putting people at risk. Send everybody."],
  radio: ["Dispatch, suspect is {dir} on {street}.", "All units, suspect last seen {dir} on {street}.", "Suspect in {car}, heading {dir} on {street}."]
};
// what a witness who doesn't call says about it
const LOOK = ["{Holy shit, did you see that?|Whoa, did you see that?}", "Nope. Not getting involved.", "I didn't see nothing. I'm going home.", "Somebody should call somebody.",
  "{Man, fuck this street.|Man, this street.}", "Is that... is that real?", "Oh, that's going on my story.", "{Hell no. Not my business.|Nope. Not my business.}", "Every single night out here.", "Keep walking, keep walking."];
const DIRS = ["north", "north-east", "east", "south-east", "south", "south-west", "west", "north-west"];
const pick = (L) => L[(Math.random() * L.length) | 0];
// a witness's call, as it goes out on the scanner
const REPORTED = { shots: "Shots fired", assault: "Assault", murder: "Homicide", copassault: "Officer assaulted", copkill: "Officer down", carjack: "Carjacking", copcar: "Cruiser stolen", explosion: "Explosion" };

// Zero-allocation scratch math & AI objects shared across all hot loops
const _vA = new THREE.Vector3(), _vB = new THREE.Vector3(), _vC = new THREE.Vector3();
const _vD = new THREE.Vector3(), _vE = new THREE.Vector3(), _vF = new THREE.Vector3();
const _vU = new THREE.Vector3(0, 1, 0), _vRT = new THREE.Vector3(), _vT = new THREE.Vector3();
const _vHand = new THREE.Vector3(), _vFing = new THREE.Vector3(), _vDir = new THREE.Vector3();
const _vPole = new THREE.Vector3(), _vLook = new THREE.Vector3(), _vTmp = new THREE.Vector3();
const _spOrigin = new THREE.Vector3(), _spTarget = new THREE.Vector3(), _proj = new THREE.Vector3();
const _lq = new THREE.Quaternion();
const _hitRes = { t: 1, nx: 0, ny: 0, nz: 0 };
const _steerQ = { x: 0, z: 0 };
const _goalScratch = { x: 0, z: 0 };
const _spotScratch = { x: 0, z: 0, cover: false };
const _sepOut = { x: 0, z: 0 };
const _coverCand = { x: 0, z: 0, blocksLos: false, peekClear: false, nx: 0, nz: 0, exits: 1, occupied: false };
const _utilCtx = { hp: 1, reloading: 0, hurt: 0, sees: 0, distNorm: 0.5, teamPin: 0, isFlanker: 0.5, isShotgun: 0 };
const ANGLES_5 = [0.55, -0.55, 1.15, -1.15, 1.75, -1.75];
const ANGLES_3 = [0.65, -0.65, 1.35, -1.35];
const ANGLES_2 = [0.85, -0.85];
const _copX = (pd) => pd.h.group.position.x;
const _copZ = (pd) => pd.h.group.position.z;
function _hideCopProps(pd) {
  if (pd.gun) pd.gun.visible = false;
  if (pd.shotgun) pd.shotgun.visible = false;
  if (pd.carbine) pd.carbine.visible = false;
  if (pd.taser) pd.taser.visible = false;
  if (pd.baton) pd.baton.visible = false;
}

function buildCopUtility() {
  return new UtilityScorer([
    {
      name: "takeCover",
      weight: 1.05,
      hysteresis: 0.08,
      considerations: [
        { input: (c) => c.sees },
        { input: (c) => Math.max(c.reloading, c.hurt * 0.85, 1 - c.hp), curve: (x) => Curves.logistic(x, 7, 0.36) }
      ]
    },
    {
      name: "flank",
      weight: 1.0,
      hysteresis: 0.07,
      considerations: [
        { input: (c) => c.sees },
        { input: (c) => c.hp, curve: (x) => Curves.logistic(x, 6, 0.42) },
        { input: (c) => c.distNorm, curve: (x) => Curves.bell(x, 0.42, 0.34) },
        { input: (c) => Math.min(1, 0.35 + c.teamPin * 0.45 + c.isFlanker * 0.45) }
      ]
    },
    {
      name: "engage",
      weight: 0.96,
      hysteresis: 0.06,
      considerations: [
        { input: (c) => c.sees },
        { input: (c) => 1 - c.reloading * 0.9 },
        { input: (c) => c.hp, curve: (x) => Curves.logistic(x, 5, 0.32) },
        { input: (c) => 1 - c.distNorm * (c.isShotgun ? 0.9 : 0.45) }
      ]
    },
    {
      name: "advance",
      weight: 0.88,
      hysteresis: 0.06,
      considerations: [
        { input: (c) => Math.max(1 - c.sees, c.distNorm * (c.isShotgun ? 1.25 : 0.85)) },
        { input: (c) => c.hp, curve: (x) => Curves.logistic(x, 5, 0.25) }
      ]
    }
  ]);
}

/* ---------------- shared weapon & prop templates (zero redundant GPU buffers) ---------------- */
let _SHARED = null;
function sharedAssets() {
  if (_SHARED) return _SHARED;
  const dark = new THREE.MeshLambertMaterial({ color: 0x141416 });
  const grip = new THREE.MeshLambertMaterial({ color: 0x262930 });
  const wood = new THREE.MeshLambertMaterial({ color: 0x4b2f1d });
  const yel = new THREE.MeshLambertMaterial({ color: 0xf0c21a });
  const blk = new THREE.MeshLambertMaterial({ color: 0x181a1e });
  _SHARED = {
    mat: { dark, grip, wood, yel, blk },
    gunTop: new THREE.BoxGeometry(0.03, 0.045, 0.17).translate(0, 0.02, 0.06),
    gunGrip: new THREE.BoxGeometry(0.028, 0.09, 0.04).translate(0, -0.03, 0),
    sgRec: new THREE.BoxGeometry(0.042, 0.062, 0.28).translate(0, 0.02, 0.14),
    sgBarrel: new THREE.CylinderGeometry(0.015, 0.015, 0.52, 6).rotateX(Math.PI / 2).translate(0, 0.032, 0.48),
    sgPump: new THREE.BoxGeometry(0.046, 0.045, 0.18).translate(0, 0.005, 0.42),
    sgStock: new THREE.BoxGeometry(0.038, 0.075, 0.24).translate(0, -0.015, -0.09),
    taseBody: new THREE.BoxGeometry(0.036, 0.052, 0.15).translate(0, 0.024, 0.055),
    taseGrip: new THREE.BoxGeometry(0.03, 0.09, 0.042).translate(0, -0.03, 0),
    taseTip: new THREE.BoxGeometry(0.032, 0.034, 0.03).translate(0, 0.024, 0.14),
    batonShaft: new THREE.CylinderGeometry(0.017, 0.019, 0.56, 6).rotateX(Math.PI / 2).translate(0, 0, 0.24),
    batonGrip: new THREE.CylinderGeometry(0.022, 0.022, 0.14, 6).rotateX(Math.PI / 2).translate(0, 0, 0.02),
    carbBody: new THREE.BoxGeometry(0.045, 0.07, 0.58).translate(0, 0.02, 0.2),
    carbBarrel: new THREE.CylinderGeometry(0.015, 0.015, 0.28, 6).rotateX(Math.PI / 2).translate(0, 0.025, 0.58),
    carbMag: new THREE.BoxGeometry(0.035, 0.15, 0.06).translate(0, -0.07, 0.18),
    rkBody: new THREE.CylinderGeometry(0.07, 0.07, 0.9, 6).rotateX(Math.PI / 2),
    rkFin: new THREE.BoxGeometry(0.3, 0.02, 0.15),
    rkFlame: new THREE.ConeGeometry(0.09, 0.45, 6).rotateX(-Math.PI / 2),
    rkBodyMat: new THREE.MeshLambertMaterial({ color: 0xd8d4c8 }),
    rkFinMat: new THREE.MeshLambertMaterial({ color: 0x3a3a3e }),
    rkFlameMat: new THREE.MeshBasicMaterial({ color: 0xffb040 }),
    rbBar: new THREE.BoxGeometry(1, 0.05, 0.45),
    rbTooth: new THREE.ConeGeometry(0.045, 0.12, 4),
    rbCone: new THREE.ConeGeometry(0.18, 0.55, 6),
    rbFlare: new THREE.SphereGeometry(0.14, 6, 6),
    rbToothMat: new THREE.MeshLambertMaterial({ color: 0x9aa0a8 }),
    rbConeMat: new THREE.MeshLambertMaterial({ color: 0xff621a }),
    rbFlareMat: new THREE.MeshBasicMaterial({ color: 0xff2828 })
  };
  return _SHARED;
}
function copGun() {
  const S = sharedAssets(), g = new THREE.Group();
  g.add(new THREE.Mesh(S.gunTop, S.mat.dark), new THREE.Mesh(S.gunGrip, S.mat.dark));
  return g;
}
function copShotgun() {
  const S = sharedAssets(), g = new THREE.Group();
  g.add(new THREE.Mesh(S.sgRec, S.mat.dark), new THREE.Mesh(S.sgBarrel, S.mat.dark), new THREE.Mesh(S.sgPump, S.mat.wood), new THREE.Mesh(S.sgStock, S.mat.wood));
  return g;
}
function copTaser() {
  const S = sharedAssets(), g = new THREE.Group();
  g.add(new THREE.Mesh(S.taseBody, S.mat.yel), new THREE.Mesh(S.taseGrip, S.mat.blk), new THREE.Mesh(S.taseTip, S.mat.blk));
  return g;
}
function copBaton() {
  const S = sharedAssets(), g = new THREE.Group();
  g.add(new THREE.Mesh(S.batonShaft, S.mat.dark), new THREE.Mesh(S.batonGrip, S.mat.grip));
  return g;
}
function swatCarbine() {
  const S = sharedAssets(), g = new THREE.Group();
  g.add(new THREE.Mesh(S.carbBody, S.mat.dark), new THREE.Mesh(S.carbBarrel, S.mat.dark), new THREE.Mesh(S.carbMag, S.mat.grip));
  return g;
}

let _taseAC = null;
function taseSound(sfx) {
  try {
    const S = window.LT_SET;
    const vol = S ? ((S.get("master") ?? 100) / 100) * ((S.get("sfx") ?? 100) / 100) : 1;
    if (vol <= 0.01) return;
    let ac = sfx && (sfx.ctx || sfx.ac);
    if (!ac) {
      const AC = window.AudioContext || window.webkitAudioContext; if (!AC) return;
      if (!_taseAC) _taseAC = new AC();
      ac = _taseAC;
    }
    if (ac.state === "suspended") ac.resume();
    const t = ac.currentTime;
    const o = ac.createOscillator(), lfo = ac.createOscillator(), lg = ac.createGain(), g = ac.createGain(), f = ac.createBiquadFilter();
    o.type = "sawtooth"; o.frequency.setValueAtTime(145, t);
    lfo.type = "square"; lfo.frequency.setValueAtTime(42, t);
    lg.gain.value = 0.09 * vol;
    f.type = "bandpass"; f.frequency.setValueAtTime(1850, t); f.Q.value = 1.6;
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(0.14 * vol, t + 0.02);
    g.gain.setValueAtTime(0.12 * vol, t + 0.36);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 0.52);
    lfo.connect(lg); lg.connect(g.gain);
    o.connect(f); f.connect(g); g.connect(ac.destination);
    o.start(t); lfo.start(t); o.stop(t + 0.54); lfo.stop(t + 0.54);
  } catch (e) { /* audio blocked */ }
}

function heliModel() {
  const g = new THREE.Group(), dark = new THREE.MeshLambertMaterial({ color: 0x1b1f2a }), white = new THREE.MeshLambertMaterial({ color: 0xe8e6e0 }), glass = new THREE.MeshLambertMaterial({ color: 0x223040, emissive: 0x0a1018 });
  g.add(new THREE.Mesh(new THREE.BoxGeometry(1.7, 1.5, 3.6).translate(0, 0, 0.2), white));
  g.add(new THREE.Mesh(new THREE.BoxGeometry(1.5, 1.0, 1.2).translate(0, 0.1, 2.2), glass));
  g.add(new THREE.Mesh(new THREE.BoxGeometry(0.35, 0.4, 4.2).translate(0, 0.35, -3.6), dark));
  g.add(new THREE.Mesh(new THREE.BoxGeometry(0.1, 1.1, 0.6).translate(0, 0.8, -5.6), dark));
  for (const x of [-0.8, 0.8]) g.add(new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.08, 3.2).translate(x, -1.1, 0.2), dark));
  const rotor = new THREE.Mesh(new THREE.BoxGeometry(9.5, 0.05, 0.3).translate(0, 0.95, 0), dark), rotor2 = rotor.clone(); rotor2.rotation.y = Math.PI / 2;
  const hub = new THREE.Group(); hub.add(rotor, rotor2); hub.position.y = 0.0; g.add(hub); g.userData.rotor = hub;
  const spotlight = createSpotlight({ color: 0xfff4d0, opacity: 0.2, spotOpacity: 0.38, radius: 3.4 });
  g.userData.spotlight = spotlight;
  g.userData.beam = spotlight.beam;
  return g;
}

/* The "?" over whoever has noticed you: a red ring fills round it as they make up their mind, then it snaps to a "!".
   One 96 px canvas, redrawn only when the shown fill moves a step (≈ 40 redraws per sighting), so it costs nothing. */
function susSprite() {
  const cv = document.createElement("canvas"); cv.width = cv.height = 96; const g = cv.getContext("2d");
  const tex = new THREE.CanvasTexture(cv); tex.colorSpace = THREE.SRGBColorSpace;
  const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, depthTest: false, transparent: true, toneMapped: false }));
  s.scale.set(0.85, 0.85, 1); s.visible = false; s.renderOrder = 9;
  const st = s.userData = { f: 0, to: 0, sure: false, drawn: -1, pop: 0, tex };
  st.draw = () => {
    const f = st.f, sure = st.sure, key = sure ? 2 : Math.round(f * 48) / 48;
    if (key === st.drawn) return; st.drawn = key;
    g.clearRect(0, 0, 96, 96);
    g.fillStyle = "rgba(10,12,18,.82)"; g.beginPath(); g.arc(48, 48, 40, 0, Math.PI * 2); g.fill();
    g.lineWidth = 7; g.lineCap = "round";
    g.strokeStyle = "rgba(255,255,255,.16)"; g.beginPath(); g.arc(48, 48, 40, 0, Math.PI * 2); g.stroke();
    const a = sure ? 1 : f;
    if (a > 0.005) {
      g.strokeStyle = sure ? "#ff3b30" : `rgb(255,${Math.round(150 - 110 * a)},${Math.round(60 - 30 * a)})`;
      g.shadowColor = "#ff2a1a"; g.shadowBlur = 6 + 10 * a;
      g.beginPath(); g.arc(48, 48, 40, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * a); g.stroke();
      g.shadowBlur = 0;
    }
    const ch = sure ? "!" : "?";
    g.fillStyle = sure ? "#ff4a3a" : `rgb(255,${Math.round(210 - 120 * f)},${Math.round(58 - 20 * f)})`;
    g.font = "900 54px Arial, sans-serif"; g.textAlign = "center"; g.textBaseline = "middle"; g.fillText(ch, 48, 52);
    tex.needsUpdate = true;
  };
  st.tick = (dt, t) => {
    if (!s.visible) return;
    st.f += (st.to - st.f) * Math.min(1, dt * 6);
    if (st.pop > 0) st.pop = Math.max(0, st.pop - dt * 3.2);
    st.draw();
    const k = 0.85 * (1 + st.pop * 0.45 + (st.sure ? 0.06 * Math.sin(t * 9) : 0.03 * st.f * Math.sin(t * 6)));
    s.scale.set(k, k, 1);
  };
  return s;
}

// directional vision cone check (facing angle `yaw` where forward is (sin(yaw), cos(yaw)))
export function inVisionCone(ox, oz, yaw, tx, tz, range, cosHalf, prox = 0) {
  const dx = tx - ox, dz = tz - oz, d = Math.hypot(dx, dz);
  if (d <= prox) return true;
  if (d > range || d < 1e-4) return false;
  const dot = (dx * Math.sin(yaw) + dz * Math.cos(yaw)) / d;
  return dot >= cosHalf;
}

// Sight checks return new wrapper objects. Compare the actual observer.
function sameObserver(a,b) {
  return !!a && !!b && (a.pd || a.car || a.heli || a.drone) === (b.pd || b.car || b.heli || b.drone);
}

function onFootAndAlert(pd) {
  return pd.active === "foot" && !pd.dead && !pd.incap && !pd.ko && !(pd.down > 0) && !pd.rag;
}

export class Police {
  constructor(o) {
    Object.assign(this, o);   // scene, world, player, peds, traffic, vehicles, life, hud, input, sfx, fx, arsenal, cops, camera, rig, root, outfit(), say(text, pd), threats
    this.level = 0; this.seen = false; this.last = new THREE.Vector3(); this.lastVel = new THREE.Vector3();
    this.evade = 0; this.kills = 0; this.copKills = 0; this.pending = [];
    this.units = [];          // { id, car, cops: [pd...], searchPt, swat, perim, post, parked, roadblock }
    this.patrols = [];        // ambient 0-star patrol cruisers
    this._nextUnitId = 1;
    this.cops = o.cops || [];
    this.cops.forEach((pd, k) => { pd.k = k; });
    this.dispatchT = 0; this.patrolT = 2.5;
    this.perfTier = this.cops.length <= 4 ? 2 : this.cops.length <= 6 ? 1 : 0;
    this._frame = 0;
    this._aimAtCopT = 0;
    this._stolenCheckT = 0;
    this._maneuverLineT = -10;
    // Shared LGE AI tactical coordination systems
    this.bb = new Blackboard();
    this.tokens = new AttackTokens(difficulty().attackTokens || 3);
    this.coverReg = new CoverRegistry(28);
    this._copUtil = buildCopUtility();
    this._copHash = new SpatialHash2D(4);
    this._streetHash = null;
    this._targets = [];
    this._heliTarget = { c: null, r: 2.4, hit: (dmg, at) => this.heliHit(dmg, at) };

    if (this.vehicles && this.vehicles.blastHooks) this.vehicles.blastHooks.push((x, y, z, size) => this.blastWreck(x, y, z, size));
    for (const pd of this.cops) {
      pd.gun = copGun(); pd.gun.visible = false; this.scene.add(pd.gun);
      pd.shotgun = copShotgun(); pd.shotgun.visible = false; this.scene.add(pd.shotgun);
      pd.carbine = swatCarbine(); pd.carbine.visible = false; this.scene.add(pd.carbine);
      pd.taser = copTaser(); pd.taser.visible = false; this.scene.add(pd.taser);
      pd.baton = copBaton(); pd.baton.visible = false; this.scene.add(pd.baton);
      pd.muzzle = new THREE.Vector3();
    }
    this.strips = []; this.stripT = 0; this.searchTime = 0; this.recycleT = 0; this.rockets = [];
    this.heli = null; this.t = 0; this.lookT = 0; this.busted = 0; this.lastLine = -9;
    this.spotFill = 0; this.lostGraceT = 0; this.hotCar = null; this.carKnown = false;
    this.file = new CaseFile(); this.match = 0;   // what they know, and which of it fits you right now
    this.watchT = 0;          // how long the officer who has you in sight has been looking
    this.check = null;        // an officer coming over for a word: { pd, t, wait }
    this.second = null;       // a unit looking at someone who only fits the description
    this.heat = null;         // after they give up: { x, z, r, level, until }
    this.caseId = 0;
    this.onLevel = null;      // (level) for stats
    this.onLead = null;       // ("car") a new lead on you, for tips
    this.radio = null;        // a sighting on its way to dispatch: { t, who, at, swapped }
    this.susWho = null;       // current suspicious spotter investigating locally
    this.grid = null; this.perim = []; this.commandUp = false; this.recenterT = 10;
    this.susIcon = susSprite(); this.scene.add(this.susIcon);
    this._blips = [];
  }

  get D() { return difficulty(); }
  get P() { return perfProfile(this.perfTier); }
  setPerf(tier = 0) {
    this.perfTier = Math.max(0, Math.min(2, tier | 0));
    if (this.traffic && this.traffic.setPerf) this.traffic.setPerf(this.perfTier);
  }

  // how far they can see: shorter at night and in heavy rain
  lightMul() {
    const sky = this.sky; if (!sky) return 1;
    const dark = Math.max(0, Math.min(1, ((sky.nightFactor || 0) - 0.45) / 0.4)), rain = Math.min(1, sky.rainLevel || 0);
    return 1 - (1 - this.D.lightMul) * Math.max(dark, rain * 0.7);
  }
  get wanted() { return this.level > 0; }

  // zero-alloc camera frustum visibility test (true = off-screen / safe to spawn)
  offscreen(q) {
    const cam = this.camera; if (!cam) return true;
    _proj.set(q.x, (q.y || 0) + 1, q.z).project(cam);
    return _proj.z > 1 || Math.abs(_proj.x) > 1.08 || Math.abs(_proj.y) > 1.08;
  }

  // Gather free cops; if starved during active wanted, recycle oldest off-screen corpse so gunfights NEVER stall!
  freeCops(need = 1, out = []) {
    out.length = 0;
    for (let i = 0; i < this.cops.length; i++) {
      const pd = this.cops[i];
      if (!pd.active && !pd.dead && !pd.incap && !pd.breachCop) out.push(pd);
    }
    if (out.length < need && this.level > 0) {
      const P = this.player.pos;
      while (out.length < need) {
        let best = null, bs = -Infinity;
        for (let i = 0; i < this.cops.length; i++) {
          const pd = this.cops[i];
          if ((!pd.dead && !pd.incap) || pd.breachCop) continue;
          const bp = pd.rag ? pd.rag.p[0] : pd.h.group.position;
          const d = Math.hypot(bp.x - P.x, bp.z - P.z);
          const off = this.offscreen(bp) ? 1000 : 0;
          const age = pd.deadT || 0;
          if (!off && d < 25 && age < 12) continue;
          const sc = off + age * 12 + d;
          if (sc > bs) { bs = sc; best = pd; }
        }
        if (!best) break;
        this.despawnCop(best);
        out.push(best);
      }
    }
    return out;
  }

  // opts.seen defaults to true (direct sightings/debug), false preserves stealth search on unseen crime escalations!
  setLevel(n, opts = {}) {
    n = Math.max(0, Math.min(MAX_LEVEL, n));
    if (n === this.level) return;
    const was = this.level; this.level = n;
    if (!was) {
      this.nextTail=this.nextCar=0; this.swept=false;
      // a new crime where they're still looking is the same case; anywhere else starts a new one
      if (this.heat && !this.inHeat()) this.file.clear();
      this.heat=null;
    }
    const sawNow = opts.seen !== false;
    if (this.hud.setWanted) this.hud.setWanted(n);
    if (n > was) {
      if (sawNow) {
        this.seen = true; this.spotFill = 1; this.lostGraceT = 0; this.evade = 0; this.searchTime = 0;
        this.clearLocalSpotter(); this.radio = null; this.susIcon.visible = false;
        if (this.grid) this.grid.clearAll();
        this.last.copy(this.player.pos); this.recordPlayerVel(); this.lastIntel=this.t;
        if (!opts.leads) this.identify(this.vehicles.car,CLOTHES);
      }
      if (this.sfx.wantedUp) this.sfx.wantedUp(n, was === 0);
      this.mobilizePatrols();
      for (const pd of this.cops) if (pd.active === "foot" && pd.state === "return") pd.state = "chase";
      this.dispatchT = 0.25;
    }
    if (n === 0) this.standDown();
    if (n < 2) this.clearPerimeter();
    if (this.onLevel) this.onLevel(n);
    this.syncHud();
  }

  recordPlayerVel(out = this.lastVel) {
    const c = this.vehicles && this.vehicles.car;
    if (c) out.set(c.vx ?? Math.sin(c.a) * (c.speed || 0), 0, c.vz ?? Math.cos(c.a) * (c.speed || 0));
    else if (this.player && this.player.vel) out.set(this.player.vel.x, 0, this.player.vel.z);
    else out.set(0, 0, 0);
  }

  /* ---------- the case file ---------- */
  // you, right now, as they'd write you down. `car`: what you're in, or the car they're after if you're stood by it
  me(car=this.vehicles.car, out=this._me || (this._me={})) {
    if (!car) {
      const L=this.file.lastCar, P=this.player.pos;
      const d=L && !L.hidden ? Math.hypot(L.x-P.x,L.z-P.z) : Infinity;
      if (d<(this._byCar ? 10 : 7)) { this._byCar=true; car=L; } else this._byCar=false;
    }
    const w=this.vehicles.car ? null : this.arsenal?.weapon;
    return person(out,{car,outfit:this.outfit?.(),face:this.face?.(),weapon:w?.id,masked:this.masked?.(),wearing:this.wearing?.()});
  }

  // The latest sighting: which car they're chasing now, plus whatever could be made out.
  identify(car, bits, who=this.me(car)) {
    this.hotCar=car || null;
    this.reportHeading=car?.a;
    this.learn(bits | (car ? CAR : 0),who);
    this.checkDescription();
  }

  // New facts go on file and out on the radio.
  learn(bits, who=this.me(), quiet=false) {
    const fresh=this.file.learn(bits,who);
    if (!fresh) return 0;
    if (!quiet) {
      const key=fresh&CAR ? "car" : fresh&CLOTHES ? "clothes" : fresh&WEAPON ? "weapon" : "face";
      const cop=this.cops.find(q=>q.active && !q.dead);
      if (cop) this.line(pick(SAY[key]).replace("{car}",describeCar(who.car)).replace("{clothes}",who.wearing || "dark clothes").replace("{weapon}",WEAPONS[who.weapon] || "a weapon"),cop);
    }
    if (this.onLead) for (const [bit,name] of [[CAR,"car"],[CLOTHES,"clothes"],[FACE,"face"],[WEAPON,"weapon"]]) if (fresh&bit) { this.onLead(name); break; }
    return fresh;
  }

  // Which leads still fit. A face or a tape on record from the bank counts in any case.
  checkDescription(car=this.vehicles.car) {
    const who=this.me(car);
    this.match=this.file.match(who) | this.onRecord;
    this.carKnown=car ? !!(this.match&CAR) : !!(this.match&(FACE|CLOTHES|CAR));
    return this.match;
  }
  get onRecord() {
    const now=performance.now(), bare=!(this.masked && this.masked()), T=this.tape;
    return (bare && this.faceKnown ? FACE : 0) |
      (now<(this.footageUntil || 0) && (!T || T.outfit===this.outfit?.() || (bare && T.face && T.face===this.face?.())) ? CAMERA : 0);
  }
  // Everything the police have, whether or not it still fits.
  get known() {
    const now=performance.now();
    return this.file.known | (now<(this.faceUntil || 0) ? FACE : 0) | (now<(this.footageUntil || 0) ? CAMERA : 0);
  }

  // What an officer makes out while they're looking at you, more the longer they do.
  observe(spotter, car, secs=this.watchT) {
    this.spotterPos(spotter,_vD);
    const P=this.player.pos, dx=_vD.x-P.x, dz=_vD.z-P.z, dist=Math.hypot(dx,dz) || 1, yaw=car ? car.a : this.player.yaw || 0;
    return glimpse({dist,secs,light:this.lightMul(),inCar:!!car,masked:!!(this.masked && this.masked()),
      facing:dist<2.5 || (dx*Math.sin(yaw)+dz*Math.cos(yaw))/dist>-.15,armed:!!this.arsenal?.weapon,air:!!spotter.heli});
  }

  // Stars and symbols follow the file. Cheap enough to ask every frame, in or out of doors.
  syncHud() {
    if (!this.level && !this.heat && !this.silent && !this._hudState && !this._hudLeads) return;
    this.checkDescription();
    const state=starState({level:this.level,seen:this.seen,grace:this.lostGraceT,since:this.trail.on ? 0 : this.lostAt!=null ? this.t-this.lostAt : 99,known:this.known,match:this.match});
    if (state!==this._hudState) { this._hudState=state; this.hud.wantedState?.(state); }
    // after the stars are gone the symbols only come back where somebody might still act on them
    const show=this.level || this.inHeat() ? this.match : this.silent ? this.onRecord : 0;
    if (show!==this._hudLeads) { this._hudLeads=show; this.hud.leads?.(show,!this.level,this._me.weapon); }
  }

  visibilityFactor(car) {
    const light=this.lightMul();
    if (!this.level || this.seen || (!car && this.armed())) return light;
    if (car) return this.carKnown ? light : .55*light;
    const walk=this.player.speed<1.6 ? .72 : 1;
    return light*walk*(this.carKnown || this.faceKnown ? 1 : .72);
  }

  loseSight() {
    this.seen=false; this.spotFill=0; this.lostGraceT=0; this.searchTime=0; this.watchT=0;
    this.recenterT=10; this.lostAt=this.t;
    const hot=this.startTrail();
    this.startSearch(false);
    const cop=this.cops.find(q=>q.active && !q.dead) || this.cops[0];
    if (cop) this.line(hot ? this.words("trail",this.last,this.lastVel) : pick(SAY.search),cop);
  }

  /* ---------- the chase (chase.js) ---------- */
  get C() { return CHASE[this.D.name.toLowerCase()] || CHASE.easy; }
  get trail() { return this._trail || (this._trail=new Trail()); }
  get flight() { return this._flight || (this._flight=new Flight()); }
  words(key,at,v,car=this.hotCar) {
    const dir=DIRS[((Math.round(Math.atan2(v.x,-v.z)/(Math.PI/4))%8)+8)%8];
    return pick(SAY[key]).replace("{dir}",dir).replace("{street}",this.streetAt(at.x,at.z)).replace("{car}",car?.m ? describeCar(car) : "the suspect");
  }
  // They saw a moving car a moment ago: carry on after it. Returns whether there's a trail to follow.
  startTrail() {
    const v=this.lastVel, nav=this.traffic?.nav;
    if (!this.hotCar || !nav || Math.hypot(v.x,v.z)<4) { this.trail.stop(); return false; }
    this.trail.start(nav,this.last.x,this.last.z,v.x,v.z);
    return true;
  }
  get trailAge() { return Math.max(0,this.t-(this.lastIntel ?? this.t)); }
  // The guess goes stale. Search round where it ran out, wide enough to take in where they last saw you.
  endTrail() {
    const T=this.trail, q=T.at(0,Math.min(this.trailAge,7)*.6,0,this._trailQ || (this._trailQ={}));
    T.stop();
    const been=this.onScene;
    this.last.set(q.x,0,q.z); this.lastVel.multiplyScalar(.35);
    this.startSearch(false,Math.min(60,T.v*2.4));
    this.onScene=been;
    const cop=this.cops.find(c=>c.active && !c.dead) || this.cops[0];
    if (cop) this.line(this.words("cold",this.last,this.lastVel),cop);
  }
  // Which guess each cruiser follows. With three or more, one goes to look round the corner where you vanished.
  followTrail(u,k,n) {
    if (n>2 && k===n-1 && !this.onScene) return {x:this.last.x,z:this.last.z,trail:true};
    const q=u.guess || (u.guess={trail:true});
    if (!(q.t>this.t)) { q.t=this.t+.4; this.trail.at(k,this.trailAge,12,q); }
    return q;
  }
  // Tearing through town in a car that's on the radio: people ring it in. Somebody has to have really seen it.
  tickTips(dt,car) {
    this.tipT=(this.tipT ?? this.C.tip)-dt;
    if (this.tipT>0 || !car || !this.carKnown || this.radio) return;
    const vx=car.vx || 0, vz=car.vz || 0, P=this.player.pos;
    if (Math.hypot(vx,vz)<15) return;
    this.tipT=2;
    if (!this.peds.witnesses?.(P.x,P.z,42,true).length) return;
    this.tipT=this.C.tip*(.8+Math.random()*.5);
    const x=P.x, z=P.z, at=this.t, id=this.caseId;
    this.pending.push({t:1.5+Math.random()*1.5,go:()=>{
      if (id!==this.caseId || !this.level || this.seen || at<=(this.lastIntel ?? -1)) return;
      this.last.set(x,0,z); this.lastVel.set(vx,0,vz); this.lastIntel=at; this.lostAt=this.t;
      this.evade*=.5;
      this.startTrail(); this.startSearch(true);
      const cop=this.cops.find(q=>q.active && !q.dead) || this.cops[0];
      if (cop) this.line(this.words("tip",this.last,this.lastVel,car),cop);
    }});
  }
  // The closest unit that could still pick you out.
  nearestUnit(P) {
    let near=Infinity;
    for (const u of this.units) if (u.car?.active && !u.car.wreck) near=Math.min(near,Math.hypot(u.car.x-P.x,u.car.z-P.z));
    for (const pd of this.cops) if (onFootAndAlert(pd)) { const g=pd.h.group.position; near=Math.min(near,Math.hypot(g.x-P.x,g.z-P.z)); }
    return near;
  }

  // Freeze the report at the officer's last observation. Movement behind
  // cover cannot change a pending call's direction, car or description.
  noteRadio(spotter,car) {
    if (!this.radio) {
      const delay=radioDelay(this.D)*(this.trail.on ? .35 : 1);   // they're already on the radio about you
      this.radio={t:delay,duration:delay,sourceId:spotter.car?.i,
        at:new THREE.Vector3(),velocity:new THREE.Vector3(),who:spotter,me:{},bits:0};
    }
    const r=this.radio;
    if (!sameObserver(spotter,r.who)) return;
    r.at.copy(this.player.pos);
    this.recordPlayerVel(r.velocity);
    r.car=car;
    r.heading=car?.a;
    r.bits|=this.observe(spotter,car,Math.max(1,this.watchT || 0));
    this.me(car,r.me);
    r.swapped=!!car && !this.carKnown && car!==this.hotCar;
  }

  tickRadio(dt,car) {
    const r=this.radio;
    if (!r) return;
    if (r.who.car?.i!==r.sourceId || !this.spotterOk(r.who)) {
      this.clearLocalSpotter(); this.radio=null; this.spotFill=0; this.susIcon.visible=false;
      this.hud.tip?.("The officer lost contact before the call went through.",2600);
      return;
    }
    if ((r.t-=dt)>0) return;
    const P=this.player.pos;
    const live=this.copSees(P.x,P.z,84,false,r.who);
    const confirmed=sameObserver(live,r.who);
    if (confirmed) this.noteRadio(live,car);
    this.clearLocalSpotter(); this.radio=null; this.susIcon.visible=false;
    this.last.copy(r.at); this.lastVel.copy(r.velocity); this.lastIntel=this.t;
    this.evade=0; this.searchTime=0; this.lostGraceT=0;
    this.identify(r.car,r.bits,r.me);
    this.reportHeading=r.heading;
    this.check=null;
    this.spotBy=live;
    this.seen=confirmed;
    this.spotFill=confirmed ? 1 : 0;
    if (!confirmed) {
      this.lostAt=this.t;
      this.startTrail();
      this.startSearch(false);
      return;
    }
    this.grid?.clearAll();
    for (const u of this.units) {
      if (u.car?.pursue) { u.car.target=null; u.car.planT=0; }
    }
    const cop=this.cops.find(q=>q.active && !q.dead) || this.cops[0];
    if (r.swapped && car) this.line(pick(SAY.swap).replace("{car}",describeCar(car)),cop);
    else this.line(pick(SAY.respot),cop);
  }

  clearLocalSpotter() {
    if (this.susWho) {
      if (this.susWho.car) this.susWho.car.investigateSpot = null;
      if (this.susWho.pd) this.susWho.pd.investigateSpot = null;
      this.susWho = null;
    }
    if (this.radio && this.radio.who) {
      if (this.radio.who.car) this.radio.who.car.investigateSpot = null;
      if (this.radio.who.pd) this.radio.who.pd.investigateSpot = null;
    }
  }

  assignRole(idx) {
    if (this.level >= 2) {
      const m = idx % 3;
      return m === 0 ? "lead" : m === 1 ? "flank" : "box";
    }
    return idx % 2 ? "flank" : "lead";
  }

  // convert nearby ambient patrol cruisers into active pursuit units
  mobilizePatrols() {
    const P = this.player.pos, free = [];
    for (let i = this.patrols.length - 1; i >= 0; i--) {
      const c = this.patrols[i];
      if (!c.active || !c.cop || c.taken || c.wreck) { this.patrols.splice(i, 1); continue; }
      if (Math.hypot(c.x - P.x, c.z - P.z) > 210) continue;
      this.freeCops(1, free);
      if (free.length < 1) break;
      this.patrols.splice(i, 1);
      c.patrol = false; c.investigate = 0; c.pursue = true; c.siren = true; c.v0 = 1.24;
      c.role = this.assignRole(this.units.length);
      const id = ++this._nextUnitId;
      const crew = free.slice(0, COPS_PER_CAR);
      for (const pd of crew) { pd.active = "car"; if (this.peds.setSwat) this.peds.setSwat(pd, false); }
      const u = { id, car: c, cops: crew, searchPt: null, swat: false };
      u.searchPt = this.seen ? null : this.pickSearchPoint(id, u);
      c.target = u.searchPt;
      c.planT = 0;
      this.units.push(u);
      if (!c.sirenSfx && this.sfx.siren) c.sirenSfx = this.sfx.siren();
    }
  }

  heardByPolice(x,z,radius) {
    const near=p=>(p.x-x)**2+(p.z-z)**2<=radius*radius;
    for (const pd of this.cops) {
      if (onFootAndAlert(pd) && near(pd.h.group.position)) return true;
    }
    for (const u of this.units) {
      const c=u.car;
      if (c?.active && !c.wreck && !c.taken && !c.deployed && near(c)) return true;
    }
    for (const c of this.patrols) if (c.active && !c.wreck && !c.taken && near(c)) return true;
    return false;
  }

  /* a crime at `at` ({x, z}). kind: shots | assault | murder | copassault | copkill | carjack | copcar | explosion */
  crime(kind, at, info) {
    const P = this.player.pos, x = at ? at.x : P.x, z = at ? at.z : P.z;
    const loudCrime = kind === "shots" || kind === "explosion" || kind === "copcar" || kind === "carjack";
    const byCop = this.copSees(x,z,78,loudCrime);
    const soundRange=kind==="explosion" ? 130 : kind==="shots" ? 68 : 0;
    const heard=!byCop && this.wanted && soundRange && this.heardByPolice(x,z,soundRange);
    const ws=(!byCop && !heard && (!this.wanted || !this.seen || this.lostGraceT>0) && this.peds.witnesses) ?
      this.peds.witnesses(x,z,48,loudCrime) : [];
    if (this.threats) {
      const sevMap = { shots: 0.9, explosion: 1.5, murder: 1.1, copkill: 1.2, carjack: 0.7, assault: 0.65, copassault: 0.85, copcar: 0.8 };
      this.threats.emit(x, z, kind, sevMap[kind] || 0.7, loudCrime ? 55 : 26, this.threats.time);
    }
    // A hidden crime needs a source. Seeing a distant victim or hearing
    // gunfire gives dispatch an incident location, not the player's trail.
    const tracked=this.wanted && this.seen && !this.lostGraceT;
    if (!byCop && !heard && !tracked && !ws.length) {
      if (soundRange) this.noise(x,z,soundRange);
      return;
    }
    if (kind === "murder") this.kills++;
    if (kind === "copkill") this.copKills++;
    this.crimeN = (this.crimeN || 0) + 1;
    const target = { shots: 1, assault: 1, carjack: 1, copcar: 2, explosion: 2, murder: 2, copassault: 2, copkill: 3 }[kind] || 1;
    let n = Math.max(this.level, target);
    if (this.level === 1 && kind === "shots" && byCop) n = Math.max(n, 2);
    if (this.wanted && (kind === "murder" || kind === "copkill" || kind === "copassault")) {
      if (kind === "copkill" && this.copKills % 2 === 0) n = Math.max(n, this.level + 1);
      if (kind === "murder" && this.kills % 3 === 0) n = Math.max(n, this.level + 1);
    }
    n = Math.min(n, Math.max(5, this.level));   // the sixth star is earned from the drones, never from a crime count
    const caseId=this.caseId;
    const go = (lvl=n, report=null) => {
      if (caseId!==this.caseId) return;
      const wasWanted=this.wanted;
      const direct=byCop && ((P.x===x && P.z===z) || this.copSees(P.x,P.z,78,true,byCop));
      // A delayed civilian report cannot demote a newer pursuit or bypass
      // an officer's normal recognition and radio delay.
      this.setLevel(Math.max(lvl,this.level),{seen:!!direct,leads:true});
      if (direct) {
        this.seen=true; this.spotFill=1; this.lostGraceT=0;
        this.last.copy(P); this.recordPlayerVel(); this.lastIntel=this.t;
        this.evade=0; this.searchTime=0; this.clearLocalSpotter(); this.radio=null;
        this.susIcon.visible=false; this.check=null;
        const car=(kind==="carjack" || kind==="copcar") && at?.m ? at : this.vehicles.car;
        this.identify(car,this.observe(byCop,car,1));
        this.grid?.clearAll();
        return;
      }
      // Two callers rarely saw the same things. Whatever each one adds goes on file, even mid-chase.
      const added=report?.bits ? this.learn(report.bits,report.me,true) : 0;
      if (report?.said && (added || !wasWanted)) this.scanner(report);
      this.checkDescription();
      if (this.seen) return;
      const observedAt=report?.at ?? this.t;
      if (wasWanted && this.lastIntel!=null && observedAt<=this.lastIntel) return;
      if (report?.bits) {
        this.hotCar=report.bits&CAR ? report.carRef : null;
        this.reportHeading=report.heading;
      }
      // Multiple calls about one event must not keep restarting the sweep.
      this.lastIntel=observedAt;
      const rx=report?.x ?? x, rz=report?.z ?? z;
      if (wasWanted && Math.hypot(this.last.x-rx,this.last.z-rz)<5 && this.searchTime<2) return;
      this.last.set(rx,0,rz); this.lastVel.set(0,0,0);
      if (report?.bits&CAR) this.lastVel.set(report.vx || 0,0,report.vz || 0);
      this.evade*=.6; this.trail.stop();
      if (!wasWanted) {
        this.spotFill=0; this.lostGraceT=0; this.lostAt=null;
      }
      this.startSearch(wasWanted);
    };
    if (byCop || heard || tracked) { go(); return; }

    const street = this.streetAt(x, z), now = this.t || 0;
    const nightVal = this.sky ? Math.max(0, Math.min(1, ((this.sky.nightFactor || 0) - 0.35) / 0.5)) : 0;
    const isMasked = !!(this.masked && this.masked());
    // A hijacking is reported before vehicles.car is assigned.
    const curCar = (kind==="carjack" || kind==="copcar") && at?.m ? at : this.vehicles.car || null;
    const v = curCar ? { x: curCar.vx || 0, z: curCar.vz || 0 } : (this.player.vel || { x: 0, z: 0 });
    const fleeDir = Math.hypot(v.x, v.z) > 1.8 ? DIRS[((Math.round(Math.atan2(v.x, -v.z) / (Math.PI / 4)) % 8) + 8) % 8] : "";
    const ev = Object.assign({
      kind, perp: this.perp || "man", night: nightVal, masked: isMasked,
      x,z,at:now,said:true,me:this.me(curCar,{}),carRef:curCar,heading:curCar?.a,vx:v.x,vz:v.z,carDesc: curCar ? describeCar(curCar) : "", fleeDir,
      wearing:this.wearing?.() || "", hair:this.hair?.() || ""
    }, info || {});
    if (kind === "copkill" || kind === "copassault") ev.victim = "cop";
    if (kind === "murder" || kind === "copkill") ev.dead = true;
    const sev = { shots: 0.42, assault: 0.26, carjack: 0.36, copcar: 0.55, explosion: 0.6, murder: 0.62, copassault: 0.7, copkill: 0.85 }[kind] ?? 0.4;
    const worse = Witness.severity(ev);
    const spree = Math.min(0.25, Math.max(0, this.crimeN - 1) * 0.05);
    const aura = this.mental && this.mental.getSocialAura ? this.mental.getSocialAura() : 0;
    // High composure slightly slows witness escalation; unstable aura escalates faster
    const auraMul = 1 - aura * 0.14;
    const ok = (pd) => !pd.dead && !pd.incap && !pd.ko && !pd.noPoliceCall && !(pd.down > 0) && !pd.inCar;
    let callers = 0, muttered = false, shocked = 0;
    for (const pd of ws.slice(0, 5)) {
      if (pd.calling) continue;
      const g = pd.h.group.position, d = Math.hypot(g.x - x, g.z - z);
      // A witness can see a victim without seeing who fired the shot.
      const dist=Math.hypot(g.x-P.x,g.z-P.z);
      const sawSuspect=kind==="carjack" || kind==="copcar" || (dist<=48 &&
        ((P.x===x && P.z===z) || this._losClear(_vA.set(g.x,g.y+1.6,g.z),
          _vB.set(P.x,P.y+(curCar ? 1.08 : 1.35),P.z),true)));
      // what this one could make out from there, less whatever nerves cost them
      const nerves = 0.2 + (1 - (pd.brave ?? 0.5)) * 0.3, yaw = curCar ? curCar.a || 0 : this.player.yaw || 0;
      let bits = sawSuspect ? glimpse({ dist, secs: 1, light: 1 - nightVal * 0.4, inCar: !!curCar, masked: isMasked, armed: !!ev.me.weapon,
        facing: dist < 2.5 || ((g.x - P.x) * Math.sin(yaw) + (g.z - P.z) * Math.cos(yaw)) / dist > -0.15 }) : 0;
      for (const bit of [FACE, CLOTHES, CAR, WEAPON]) if (bits & bit && Math.random() > 1 - nerves * (bit === CAR ? 0.4 : 1)) bits &= ~bit;
      const wEv = Object.assign({}, ev, { dist: Math.max(d,dist), sawSuspect, bits });
      if (!sawSuspect) { wEv.perp=null; wEv.masked=false; }
      if (!(bits & CAR)) { wEv.carRef=null; wEv.heading=undefined; wEv.vx=wEv.vz=0; wEv.carDesc=""; wEv.fleeDir=""; }
      if (!(bits & CLOTHES)) wEv.wearing="";
      if (!(bits & FACE)) wEv.hair="";
      const w0 = pd.wit;
      if (w0 && w0.caseId===caseId && now - w0.at < 14 && w0.pending) {
        if (worse >= w0.worse) { w0.ev = wEv; w0.worse = worse; w0.street = street; }
        w0.n = Math.max(w0.n, n); continue;
      }
      const shaky = Math.min(1, 0.25 + (1 - (pd.brave ?? 0.5)) * 0.6 + worse * 0.35 + Math.random() * 0.2);
      const W = pd.wit = { ev: wEv, worse, street, n, at: now, shaky, caseId, pending:false };
      const react = 0.12 + Math.random() * 0.55 + d * 0.012;
      const beat = 1.2 + Math.random() * 2.4 + d * 0.035 + shaky * 1.2;
      if (this.peds.stare && !pd.fear) this.peds.stare(pd, x, z, react + beat + Math.random() * 1.2);
      if (shocked < 2 && d < 34 && this.peds.exclaim && Math.random() < 0.55 + worse * 0.4) {
        shocked++;
        this.pending.push({ t: react + shocked * (0.25 + Math.random() * 0.5), go: () => { if (pd.wit===W && ok(pd)) this.peds.exclaim(pd, Witness.shock(W.ev, W.shaky), W.worse); } });
      }
      const p = (sev + spree) * auraMul * (d < 15 ? 1 : d < 30 ? 0.8 : 0.6) * (0.7 + pd.brave * 0.6) * (callers ? 0.3 : 1);
      if (Math.random() >= p) {
        if (!muttered && d < 22 && this.peds.mutter && Math.random() < 0.55) { muttered = true; this.pending.push({ t: react + beat * 0.8 + 0.6, go: () => { if (pd.wit===W && ok(pd)) this.peds.mutter(pd, pick(LOOK)); } }); }
        continue;
      }
      const first = !callers; callers++; W.pending=true;
      this.pending.push({ t: react + beat, go: () => {
        W.pending=false;
        if (pd.wit!==W || !ok(pd) || (this.seen && this.level>=W.n)) return;
        const dial = 1.4 + Math.random() * 2.2 + W.shaky * 1.6;
        const lines = first || Math.random() < 0.4 ? Witness.call(W.ev, W.street, W.shaky) : [];
        const script = []; let t = dial + 0.4 + Math.random() * 0.8;
        if (first && Math.random() < 0.45) script.push({ t: dial * (0.3 + Math.random() * 0.4), text: Witness.dialing() });
        for (const l of lines) { script.push({ t, text: l }); t += 0.9 + l.length * 0.062 + Math.random() * 0.7; }
        const secs = Math.max(t, dial + 3.5) + 0.5 + Math.random() * 1.5;
        const started=this.peds.call(pd,script,secs,()=>{
          if (pd.wit===W && ok(pd)) go(W.n,W.ev);
        },dial);
        if (started && pd.calling) pd.calling.witness=true;
      } });
    }
    if (!callers && (sev >= 0.6 || this.crimeN > 4)) this.pending.push({ t: 9 + Math.random() * 9, go: () => { if (this.level < n) go(n,{kind,x,z,at:now,sawSuspect:false,said:true}); } });
  }

  // the call as dispatch puts it out: what happened, where, and exactly what they have to go on
  scanner(report) {
    const b=report.bits || 0, who=report.perp==="woman" ? "woman" : "man", got=[];
    if (b&CLOTHES && report.wearing) got.push("wearing "+report.wearing);
    if (b&FACE && report.hair) got.push("with "+report.hair);
    if (b&CAR && report.carDesc) got.push("in "+report.carDesc+(report.fleeDir ? ", heading "+report.fleeDir : ""));
    if (b&WEAPON && WEAPONS[report.me?.weapon]) got.push("carrying "+WEAPONS[report.me.weapon]);
    const street=this.streetAt(report.x,report.z);
    this.hud.subtitle?.("Police scanner: "+(REPORTED[report.kind] || "Disturbance")+" on "+street+". "+(got.length ? "Suspect is a "+who+" "+got.join(", ")+"." : "No description of the suspect."),{priority:true});
  }

  // directional vision cone + glass-aware zero-alloc LOS check
  copSees(x, z, range = 78, loud = false, only = null) {
    const py = this.world.heightAt(x, z);
    const curCar = this.vehicles && this.vehicles.car;
    const sneaking = !curCar && !loud && !this.seen && this.player && this.player.speed < 1.6;
    const cleanCar = !!curCar && this.level > 0 && !this.carKnown && !loud && !this.seen;
    const to = _vB.set(x, py + (curCar ? 1.08 : (sneaking ? 0.92 : 1.35)), z);
    // mid-pursuit they're looking for one car with its lights on, and there's a second pair of eyes in the passenger seat
    const hot = !!curCar && this.level > 0 && (this.seen || (this.trail.on && this.carKnown));
    const visMul = loud ? 1 : hot ? Math.max(0.85, this.visibilityFactor(curCar)) : this.visibilityFactor(curCar);
    if (hot) range = this.C.sight;
    const proxFoot = loud ? 24 : (cleanCar ? 5 : sneaking ? 6 : 9.5);
    const proxCar = loud ? 30 : (cleanCar ? 8 : hot ? 28 : 15);

    for (let i = 0; i < this.cops.length; i++) {
      const pd = this.cops[i];
      if ((only && only.pd!==pd) || !onFootAndAlert(pd)) continue;
      const g = pd.h.group.position;
      if (!inVisionCone(g.x, g.z, pd.h.group.rotation.y, x, z, Math.min(range, 60) * visMul, 0.48, proxFoot)) continue;
      _vA.set(g.x, g.y + 1.62, g.z);
      if (this._losClear(_vA, to, true)) return { pd };
    }
    for (let i = 0; i < this.units.length; i++) {
      const c = this.units[i].car;
      if (only && only.car!==c) continue;
      if (!c || !c.active || c.wreck || c.deployed || c.taken || c === this.vehicles.car) continue;
      if (!inVisionCone(c.x, c.z, c.a, x, z, (hot ? range : Math.min(range, 78)) * visMul, hot ? 0.35 : 0.60, proxCar)) continue;
      _vA.set(c.x, (c.y || 0) + 1.38, c.z);
      if (this._losClear(_vA, to, true)) return { car: c };
    }
    for (let i = 0; i < this.patrols.length; i++) {
      const c = this.patrols[i];
      if (only && only.car!==c) continue;
      if (!c || !c.active || c.wreck || c.taken) continue;
      if (!inVisionCone(c.x, c.z, c.a, x, z, Math.min(range, 72) * visMul, 0.62, proxCar)) continue;
      _vA.set(c.x, (c.y || 0) + 1.38, c.z);
      if (this._losClear(_vA, to, true)) return { car: c };
    }
    const h = this.heli;
    if ((!only || only.heli===h) && h && h.visible && !h.crash && !h.leave) {
      const sp = h.userData.spotlight;
      const inLight = sp && !sp.blocked && Math.hypot(sp.hitPos.x - x, sp.hitPos.z - z) < 9.2;
      const under = Math.hypot(h.position.x - x, h.position.z - z) < 38 * visMul;
      if (inLight || under) {
        _vA.set(h.position.x, h.position.y - 1.6, h.position.z);
        if (this._losClear(_vA, to, true)) return { heli: h };
      }
    }
    if (this.drones && (!only || only.drone)) { const d = this.drones.sees(x, z, to, only?.drone); if (d) return { drone: d }; }
    return null;
  }

  // is whoever saw you still able to get on the radio?
  spotterOk(s) {
    if (!s) return false;
    if (s.pd) return onFootAndAlert(s.pd);
    if (s.car) { const c = s.car; if (!c.active || c.wreck || c.taken) return false; const u = this.units.find((q) => q.car === c); return !u || u.cops.some((pd) => !pd.dead && !pd.incap); }
    if (s.heli) return !s.heli.crash && s.heli.visible;
    if (s.drone) return !s.drone.leave && this.level >= 6;
    return false;
  }
  spotterPos(s, out) {
    if (s.pd) { const g = s.pd.h.group.position; return out.set(g.x, g.y + 2.35, g.z); }
    if (s.car) return out.set(s.car.x, (s.car.y || 0) + 2.6, s.car.z);
    if (s.drone) return out.set(s.drone.m.position.x, s.drone.m.position.y + 0.8, s.drone.m.position.z);
    return out.set(s.heli.position.x, s.heli.position.y - 2.5, s.heli.position.z);
  }

  showSus(spotter, sure) {
    const ic = this.susIcon, u = ic.userData;
    if (!ic.visible) { u.f = 0; u.drawn = -1; u.sure = false; }
    ic.visible = true;
    if (sure && !u.sure) u.pop = 1;
    u.sure = sure; u.to = Math.min(1, this.spotFill);
    this.spotterPos(spotter, ic.position);
  }

  /* ---------- the case: search cells, perimeter, noise ---------- */
  startSearch(moved = false, wider = 0) {
    if (!this.grid) this.grid = new SearchGrid(this.traffic && this.traffic.lanes);
    const R = this.searchR = 58 + this.level * 22 + wider, drift = 3.8;
    const hx = this.last.x + this.lastVel.x * drift, hz = this.last.z + this.lastVel.z * drift;
    this.grid.build(this.last.x, this.last.z, R, hx, hz);
    this.searchTime = 0; this.swept = this.onScene = false;
    // the nearest unit goes to where you were last seen, the rest spread out round it
    let near = Infinity; this.firstId = 0;
    for (const u of this.units) {
      const d = u.car?.pursue && !u.perim && !u.roadblock ? Math.hypot(u.car.x - this.last.x, u.car.z - this.last.z) : Infinity;
      if (d < near) { near = d; this.firstId = u.id; }
    }
    for (let i = 0; i < this.units.length; i++) {
      const u = this.units[i];
      if (!u.perim && !u.roadblock) {
        u.searchPt = this.pickSearchPoint(u.id, u);
        if (u.car && u.car.pursue) { u.car.target = u.searchPt; u.car.planT = 0; }
      }
    }
    for (let i = 0; i < this.cops.length; i++) {
      const pd = this.cops[i];
      if (pd.active === "foot" && !pd.dead && !pd.incap) pd.footCell = null;
    }
    if (this.level >= 2 && !this.trail.on && (!moved || !this.perim.length)) this.setPerimeter(R);
    if (moved && !this.trail.on) { const cop = this.cops.find((q) => q.active && !q.dead) || this.cops[0]; if (cop) this.line(radioLine("heard"), cop); }
  }

  // units clear the cells they pass through and slowly diffuse uncertainty across stale cleared blocks
  tickCells(stepDt = 0.2) {
    if (this.searchTime > 30) this.onScene = true;   // nobody could get to it: they've had time to look from the road
    const G = this.grid; if (!G || !G.cells.length) return;
    G.diffuse(stepDt, this.t, this.D.reheatDelay || 15);
    let n = 0;
    for (let i = 0; i < this.units.length; i++) {
      const u = this.units[i], c = u.car;
      if (!c || !c.active || c.wreck || !(c.pursue || u.perim)) continue;
      n += G.clearNear(c.x, c.z, 17, this.t);
      if (Math.hypot(c.x - this.last.x, c.z - this.last.z) < 26) this.onScene = true;
    }
    for (let i = 0; i < this.cops.length; i++) {
      const pd = this.cops[i];
      if (pd.active === "foot" && !pd.dead && !pd.incap) n += G.clearNear(pd.h.group.position.x, pd.h.group.position.z, 11, this.t);
    }
    const h = this.heli, sp = h && h.userData.spotlight;
    if (sp && sp.beam && sp.beam.visible) n += G.clearNear(sp.hitPos.x, sp.hitPos.z, 13, this.t);
    if (n && Math.random() < 0.25) { const cop = this.cops.find((q) => q.active && !q.dead); if (cop) this.line(radioLine("cell"), cop); }
  }

  setPerimeter(R) {
    this.clearPerimeter();
    const free = [];
    for (let i = 0; i < this.cops.length; i++) {
      const pd = this.cops[i];
      if (!pd.active && !pd.dead && !pd.incap && !pd.breachCop) free.push(pd);
    }
    const reserve = this.level > 0 ? 2 : 0;
    const avail = Math.max(0, free.length - reserve);
    const n = Math.min(this.D.perim, this.P.perimCap, avail);
    if (!n || !this.grid) return;
    const posts = this.grid.posts(this.last.x, this.last.z, R, n);
    const unseen = (q) => this.offscreen(q);
    for (const post of posts) {
      const f = free.shift(); if (!f) break;
      const car = this.traffic.spawnCop(post, post, { min: 40, max: 120, ok: unseen }); if (!car) { free.unshift(f); continue; }
      car.siren = false;
      f.active = "car"; if (this.peds.setSwat) this.peds.setSwat(f, false);
      const u = { id: ++this._nextUnitId, car, cops: [f], searchPt: null, swat: false, perim: true, post };
      this.units.push(u); this.perim.push(u);
    }
    if (this.perim.length) { const cop = this.cops.find((q) => q.active && !q.dead); if (cop) this.line(radioLine("perimeter"), cop); }
  }
  tickPerimeter(stepDt = 0.2) {
    for (let i = 0; i < this.perim.length; i++) {
      const u = this.perim[i], c = u.car;
      if (!c.active || c.wreck || u.parked || c.deployed) continue;
      c.target = u.post;
      if (c.speed >= 0.5) c.stuckT = 0;
      if (Math.hypot(c.x - u.post.x, c.z - u.post.z) < 10 || (c.speed < 0.5 && (c.stuckT = (c.stuckT || 0) + stepDt) > 5)) {
        u.parked = true; c.ai = false; c.pursue = false; c.speed = 0; c.target = null;
        c.a = Math.atan2(this.last.x - c.x, this.last.z - c.z); this.traffic.place(c);
        { c.obb = this.world.grid.obb(c.x, c.z, c.S ? c.S.hw : 0.95, c.S ? c.S.hl : 2.2, -c.a, (c.y || 0) + (c.m ? c.m.cab.roof : 1.5)); c.obb.car = c; }
      }
    }
  }
  clearPerimeter() {
    for (let i = 0; i < this.perim.length; i++) {
      const u = this.perim[i], c = u.car;
      if (c.obb) { this.world.grid.remove(c.obb); c.obb = null; }
      if (c.active && c !== this.vehicles.car && !c.taken && !c.wreck) this.recall(u);
      else { if (this.grid && u.id) this.grid.releaseOwner(u.id); this.units = this.units.filter((q) => q !== u); }
    }
    this.perim.length = 0;
  }

  /* the bank job's three endings (heist.js) */
  silentAlarm(at, hot) {
    if (this.level > 0) return;
    this.silent = { x: at.x, z: at.z, t: 150, hot };
    this.last.set(at.x, 0, at.z); this.lastVel.set(0, 0, 0);
    if (!this.grid) this.grid = new SearchGrid(this.traffic && this.traffic.lanes);
    this.grid.build(at.x, at.z, 70, at.x, at.z);
    this.setPerimeter(70);
    this.grid.clearAll();
  }
  tickSilent(dt) {
    const S = this.silent; if (!S) return;
    S.t -= dt;
    if ((this.silentT = (this.silentT || 0) - dt) <= 0) {
      this.silentT = 0.25; this.tickPerimeter(0.25);
      if (S.hot && S.hot() && this.copSees(this.player.pos.x, this.player.pos.z, 70, false)) {
        this.silent = null;
        this.setLevel(2);
        const cop = this.cops.find((q) => q.active && !q.dead); if (cop) this.line(pick(SAY.respot), cop);
        return;
      }
    }
    if (S.t <= 0) { this.silent = null; this.clearPerimeter(); }
  }
  coldCase(at) {
    if (this.hud.subtitle) this.hud.subtitle("Police scanner: " + radioLine("cold"), { priority: true });
    this.noise(at.x, at.z, 400);
  }
  // your face on record (a teller who got a good look), for as long as it's still the same face: a haircut helps
  get faceKnown() { return performance.now() < (this.faceUntil || 0) && (!this.faceWas || this.faceWas === this.face?.()); }
  knowFace(ms = 48 * 60 * 1000) { this.faceUntil = performance.now() + ms; this.faceWas = this.face?.() || ""; }
  // the bank's tape: what you had on, and your face if it was showing
  onTape(ms, tape) { this.footageUntil = performance.now() + ms; this.tape = tape || { outfit: this.outfit?.(), face: this.masked?.() ? "" : this.face?.() }; }
  // someone stood right in front of you and got through to them (a shop, the bank)
  describedBy() { this.learn(FACE | CLOTHES | WEAPON, this.me(null), true); this.checkDescription(); }

  noise(x, z, r) {
    if (this.level > 0) return;
    let best = null, bd = Infinity;
    for (let i = 0; i < this.patrols.length; i++) {
      const c = this.patrols[i];
      if (!c.active || !c.patrol || c.investigate) continue;
      const d = Math.hypot(c.x - x, c.z - z);
      if (d < r * 2.2 && d < bd) { bd = d; best = c; }
    }
    if (!best) return;
    best.investigate = 24; best.pursue = true; best.target = { x, z }; best.planT = 0;
    if (this.hud.tip) this.hud.tip("A patrol heard that. It's coming to take a look.", 3500);
  }
  tickInvestigate(dt) {
    for (let i = 0; i < this.patrols.length; i++) {
      const c = this.patrols[i];
      if (!c.investigate) continue;
      c.investigate -= dt;
      if (c.target && Math.hypot(c.x - c.target.x, c.z - c.target.z) < 14) c.investigate = Math.min(c.investigate, 6);
      if (c.investigate <= 0 || this.level > 0) {
        c.investigate = 0;
        if (this.level === 0) { c.pursue = false; c.target = null; c.roadCap = 0; if (this.traffic.snapCop) this.traffic.snapCop(c); }
      }
    }
  }

  // honest LKP search point using stable ownerId so cell claims never deadlock when units array shifts
  pickSearchPoint(ownerId = 0, unit = null) {
    if (this.level > 0 && !this.onScene) {
      if (this.firstId !== ownerId && !this.units.some((u) => u.id === this.firstId && u.car?.active && u.car.pursue)) this.firstId = ownerId;
      if (this.firstId === ownerId) return { x: this.last.x, z: this.last.z };
    }
    if (this.grid && this.grid.cells.length) {
      const from = unit && unit.car ? unit.car : this.last, cell = this.grid.assign(ownerId, from.x, from.z);
      if (cell) return { x: cell.x, z: cell.z, cell };
    }
    const lanes = this.traffic && this.traffic.lanes;
    const spread = Math.min(115, 34 + this.searchTime * 2.4);
    const drift = Math.min(5.5, this.searchTime * 0.45);
    const cx = this.last.x + this.lastVel.x * drift;
    const cz = this.last.z + this.lastVel.z * drift;
    const ang = (ownerId * 2.1 + Math.random() * 1.4) % 6.28;
    const rad = spread * (0.35 + Math.random() * 0.65);
    const tx = cx + Math.cos(ang) * rad, tz = cz + Math.sin(ang) * rad;
    if (!lanes || !lanes.length) return { x: tx, z: tz };
    let best = null, bd = Infinity;
    for (let k = 0; k < 24; k++) {
      const l = lanes[(Math.random() * lanes.length) | 0];
      const p = l.pts[(Math.random() * l.pts.length) | 0];
      const d = Math.hypot(p.x - tx, p.z - tz);
      if (d < bd) { bd = d; best = { x: p.x, z: p.z }; }
    }
    return best || { x: tx, z: tz };
  }

  tickPatrols(dt) {
    const P = this.player.pos;
    if (this.level > 0 && this.patrols.length) this.mobilizePatrols();
    for (let i = this.patrols.length - 1; i >= 0; i--) {
      const c = this.patrols[i];
      if (!c.active || !c.cop || !c.patrol || c.taken || c.wreck) { this.patrols.splice(i, 1); continue; }
      if (Math.hypot(c.x - P.x, c.z - P.z) > 225) {
        c.active = false; this.traffic.hide(c); this.traffic.uncop(c); this.patrols.splice(i, 1);
      }
    }
    const wantPatrols = this.level === 0 ? this.P.patrols : 0;
    if (wantPatrols > this.patrols.length && (this.patrolT -= dt) <= 0) {
      this.patrolT = 3.8;
      const unseen = (q) => this.offscreen(q);
      const c = this.traffic.spawnCop(P, null, { min: 65, max: 145, ok: unseen, patrol: true });
      if (c) this.patrols.push(c);
    }
    if (this.level === 0 && this.patrols.length && (this._stolenCheckT -= dt) <= 0) {
      this._stolenCheckT = 0.4;
      const curCar = this.vehicles && this.vehicles.car;
      if (curCar && curCar.cop) {
        const s = this.copSees(P.x, P.z, 46, false);
        if (s) {
          this.crime("copcar", P);
          const cop = this.cops.find((q) => q.active && !q.dead) || this.cops[0];
          if (cop) this.line(radioLine("stolenCop"), cop);
        }
      }
    }
  }

  // Dead reckon from the last observation only. A driver turning out
  // of sight can still escape, and the search origin stays untouched.
  movingLead() {
    if (!this.hotCar) return null;
    const vx=this.lastVel.x, vz=this.lastVel.z, speed=Math.hypot(vx,vz);
    if (speed<3.5) return null;
    const age=Math.max(0,this.t-(this.lastIntel ?? this.t));
    const lead=Math.min(age, this.seen ? 2.4 : 5, 90/speed);
    return {x:this.last.x+vx*lead,z:this.last.z+vz*lead,vx,vz,speed,moving:true};
  }

  dispatch() {
    const prof = this.P;
    const want = prof.cars[this.level] || 0;
    for (let i = this.units.length - 1; i >= 0; i--) {
      const u = this.units[i];
      if (!u.car || !u.car.active || !u.car.cop) {
        if (this.grid && u.id) this.grid.releaseOwner(u.id);
        this.units.splice(i, 1);
      }
    }
    const lead=this.movingLead();
    // A theft is often called in before the driver has pulled away.
    // Use the reported heading for the approach, without moving the LKP.
    const trail=lead || (this.hotCar && Number.isFinite(this.reportHeading) ?
      {x:this.last.x,z:this.last.z,vx:Math.sin(this.reportHeading),vz:Math.cos(this.reportHeading)} : null);
    const mobilizing=trail && (this.seen || this.searchTime<2);
    const follow=!this.seen && this.trail.on ? this.trail.at(0,this.trailAge,0,{}) : null;
    let live = 0, liveSwat = 0, closing=false;
    for (let i = 0; i < this.units.length; i++) {
      const u = this.units[i];
      if (u.perim || u.roadblock) continue;
      const activeUnit = u.car.pursue || u.cops.some((pd) => pd.active && !pd.dead && !pd.incap);
      if (activeUnit) { live++; if (u.swat) liveSwat++; }
      const c=u.car;
      if (mobilizing && c.pursue && c.ai && !c.deployed && !c.wreck && !this.vehicles.dyn?.has(c)) {
        const dx=trail.x-c.x, dz=trail.z-c.z, d=Math.hypot(dx,dz);
        if (d<20 || (d<82 && dx*Math.sin(c.a)+dz*Math.cos(c.a)>.55*d)) closing=true;
      }
    }
    const wantSwat = prof.swatVans[this.level] || 0;
    const free = [];
    const unseen = (q) => this.offscreen(q);
    // A distant patrol or dismounted officers can occupy every slot on
    // Low. Allow one relief car from the existing pool, with a cooldown.
    let needTail=mobilizing && !closing && (live<want || (live===want && (lead || !this.nextTail))) && this.t>=(this.nextTail || 0);
    while ((live < want && !(live && this.t < (this.nextCar || 0))) || needTail) {
      this.freeCops(1, free);
      if (free.length < 1) break;
      const sendSwat = !needTail && liveSwat < wantSwat && free.length >= 2;
      // every other car comes from in front, to cut you off
      const anchor=follow || lead || (this.seen && !this.lostGraceT ? this.player.pos : this.last), on=live%2 ? 3.4 : 1;
      const ahead={x:anchor.x+this.lastVel.x*on,z:anchor.z+this.lastVel.z*on};
      const role = sendSwat || needTail ? "lead" : this.assignRole(live);
      const id = ++this._nextUnitId;
      const searchPt = this.seen ? null : this.pickSearchPoint(id, null);
      const car = this.traffic.spawnCop(ahead, searchPt, { min: this.nextCar ? 85 : 48, max: this.nextCar ? 165 : 118, ok: unseen, swat: sendSwat, role, trail:needTail ? trail : null, toward:!this.seen && !this.onScene });
      if (!car) { this.grid?.releaseOwner(id); break; }
      if (needTail) { this.nextTail=this.t+this.C.relief; needTail=false; }
      const count = sendSwat ? Math.min(3, free.length) : Math.min(live>1 || this.cops.length<7 ? 1 : COPS_PER_CAR, free.length);   // spread thin rather than leave a car behind
      const crew = free.slice(0, count);
      for (const pd of crew) { pd.active = "car"; if (this.peds.setSwat) this.peds.setSwat(pd, sendSwat); }
      this.units.push({ id, car, cops: crew, searchPt, swat: sendSwat });
      live++; if (sendSwat) { liveSwat++; this.line(pick(SAY.swat), crew[0]); }
      if (!car.sirenSfx && this.sfx.siren) car.sirenSfx = this.sfx.siren();
    }
  }

  closeCase() {
    this.caseId++;
    this.pending.length=0;
    this.lastIntel=null;
    this.crimeN=0;
    for (const pd of this.peds?.peds || []) {
      if (!pd.wit) continue;
      pd.wit=null;
      if (pd.calling?.witness) { pd.calling=null; pd.pause=0; }
    }
  }

  standDown() {
    this.closeCase();
    this.clearLocalSpotter();
    this.tokens.clear();
    this.coverReg.clear();
    for (let i = 0; i < this.units.length; i++) {
      const u = this.units[i], c = u.car;
      c.pursue = false; c.siren = false; c.target = null; c.investigateSpot = null; c.roadCap = 0;
      if (c.sirenSfx) { c.sirenSfx.stop(); c.sirenSfx = null; }
      for (const pd of u.cops) { if (pd.active === "foot" && !pd.dead && !pd.incap) pd.state = "return"; else if (pd.active === "car") pd.active = false; }
    }
    for (let i = 0; i < this.cops.length; i++) {
      const pd = this.cops[i];
      pd.investigateSpot = null; pd.holdCar = null; pd.footCell = null; pd.intent = null;
      if (pd.active === "foot" && !pd.unit && !pd.dead && !pd.incap) pd.state = "return";
    }
    this.kills = 0; this.copKills = 0; this.evade = 0; this.searchTime = 0; this.spotFill = 0; this.lostGraceT = 0;
    this.trail.stop(); this.flight.t=0; this.tipT=null;
    this.hotCar=null; this.file.clear(); this.heat=null; this.check=null; this.lostAt=null; this.watchT=0; this.boltT=this.clearT=0;
    this.dropSecond();
    this.spotBy=null; this.seen=false;
    this.radio = null; this.susIcon.visible = false; if (this.grid) this.grid.clearAll(); this.clearPerimeter();
    if (this.heli) this.heli.leave = true;
    if (this.hud.searchArea) this.hud.searchArea(null);
    if (this.hud.policeStatus) this.hud.policeStatus("");
  }

  /* ---------- after they give up: the area stays hot ---------- */
  // The stars go, the file doesn't. For a while an officer round there who recognises you picks the case back up.
  escape() {
    const file=this.file, x=this.last.x, z=this.last.z, level=Math.min(5,this.level);
    this.file=new CaseFile();
    this.setLevel(0);
    if (!file.known) return;
    this.file=file;
    this.heat={x,z,r:58+level*22,level,until:this.t+60+level*25,tone:"heat"};
    this.syncHud();
  }
  inHeat() { const H=this.heat, P=this.player.pos; return !!H && Math.hypot(P.x-H.x,P.z-H.z)<H.r; }
  coolOff() {
    if (!this.heat) return;
    this.heat=null; this.file.clear(); this.spotFill=0; this.clearLocalSpotter(); this.susIcon.visible=false;
    this.hud.searchArea?.(null);
  }
  tickHeat(dt) {
    const H=this.heat;
    if (!H) return;
    if (this.t>H.until) { this.coolOff(); return; }
    this.hud.searchArea?.(H);
    if ((this.heatT=(this.heatT || 0)-dt)>0) return;
    this.heatT=.25;
    const P=this.player.pos, car=this.vehicles.car || null;
    this.checkDescription(car);
    const s=this.match && this.inHeat() ? this.copSees(P.x,P.z,56,false) : null;
    if (s) this.spotterPos(s,_vD);
    if (!s || recognise(this.match,{dist:Math.hypot(_vD.x-P.x,_vD.z-P.z),inCar:!!car,light:this.lightMul()})<SURE) {
      this.spotFill=Math.max(0,this.spotFill-.2);
      if (!this.spotFill) { this.clearLocalSpotter(); this.susIcon.visible=false; }
      return;
    }
    this.spotFill=Math.min(1,this.spotFill+.2/this.D.spotMin);
    this.susWho=s;
    this.showSus(s,this.spotFill>=1);
    if (this.spotFill<1) return;
    this.setLevel(H.level,{leads:true});
    this.identify(car,this.observe(s,car,1));
    const cop=this.cops.find(q=>q.active && !q.dead) || this.cops[0];
    if (cop) this.line(pick(SAY.respot),cop);
  }

  /* ---------- working with what they've got ---------- */
  // Nothing on file fits. How odd do you look?
  strangeness(car,dist) {
    const P=this.player.pos, w=car ? null : this.arsenal?.weapon;
    return oddness({dist,speed:car ? Math.hypot(car.vx || 0,car.vz || 0) : this.player.speed || 0,inCar:!!car,masked:!!(this.masked && this.masked()),
      gun:!!w && !w.melee,club:!!w && !!w.melee,copCar:!!car?.m && (car.m.livery==="police" || car.m.livery==="swat"),
      near:Math.hypot(P.x-this.last.x,P.z-this.last.z)<38,fresh:this.searchTime<25,
      bolted:this.t<(this.boltT || 0),cleared:this.t<(this.clearT || 0),level:this.level});
  }

  // An officer comes over for a word. Stand there or stroll and they let you go; run and that settles it.
  tickCheck(dt) {
    const C=this.check;
    if (!C) return;
    const P=this.player.pos, g=C.pd.h.group.position, d=Math.hypot(P.x-g.x,P.z-g.z), v=this.vehicles.car ? 9 : this.player.speed || 0;
    if (!onFootAndAlert(C.pd) || this.seen || this.radio) {
      this.check=null;
      if (this.radio && v>3.4 && onFootAndAlert(C.pd)) this.line(pick(SAY.bolt),C.pd,true);
      return;
    }
    if (this.spotBy?.pd===C.pd || d<4.6) C.pd.investigateSpot={x:P.x,z:P.z};
    // a moment to stop in, then it's a choice
    if ((C.age+=dt)>1.4 && d<30 && (v>5.8 || (v>3.4 && d>9))) {
      this.check=null; this.boltT=this.t+7; this.clearT=0;
      this.line(pick(SAY.bolt),C.pd,true);
    } else if (d<4.6) {
      if ((C.t+=dt)<2.6) return;
      this.check=null; this.clearT=this.t+30; this.spotFill=0;
      this.clearLocalSpotter(); C.pd.investigateSpot=null; this.susIcon.visible=false;
      this.line(pick(SAY.cleared),C.pd,true);
    } else if ((C.wait+=dt)>11) { this.check=null; this.clearT=this.t+8; }
  }

  // They go by the description too: a car or a walker who fits it gets a second look, and that's time not spent on you.
  secondLook(dt) {
    const S=this.second;
    if (S) {
      const o=S.who;
      if (S.car) S.car.investigateSpot={x:o.x,z:o.z}; else S.pd.investigateSpot={x:o.position.x,z:o.position.z};
      if ((S.t-=dt)>0) return;
      const cop=S.pd || S.cop;
      this.dropSecond();
      if (cop) this.line(pick(S.ask ? SAY.thanks : SAY.wrong),cop);
      return;
    }
    if (this.susWho || this.radio || (this.secondT=(this.secondT ?? 5)-dt)>0) return;
    this.secondT=5+Math.random()*4;
    const hot=this.file.lastCar;
    if (hot?.m && this.hotCar) {
      const words=describeCar(hot);
      for (const u of this.units) {
        const c=u.car;
        if (!c?.pursue || !c.ai || u.perim || u.roadblock || c.investigateSpot) continue;
        for (const o of this.traffic.cars) {
          if (!o.active || !o.ai || o.cop || o===hot || o.m?.kind!==hot.m.kind) continue;
          const dx=o.x-c.x, dz=o.z-c.z, d=Math.hypot(dx,dz);
          if (d>30 || dx*Math.sin(c.a)+dz*Math.cos(c.a)<.3*d || describeCar(o)!==words) continue;
          this.second={car:c,who:o,cop:u.cops[0],t:3};
          if (u.cops[0]) this.line(pick(SAY.look),u.cops[0]);
          return;
        }
      }
    }
    // on foot: someone in the same clothes, or with nothing to go on, whoever's about might have seen something
    const ask=!this.known;
    if ((!ask && !this.file.outfitId) || !this.peds?.nearest) return;
    for (const pd of this.cops) {
      if (!onFootAndAlert(pd) || pd.investigateSpot || pd.state!=="chase") continue;
      const g=pd.h.group.position, o=this.peds.nearest(g.x,g.z,13);
      if (!o || (!ask && o.h.p?.outfit!==this.file.outfitId)) continue;
      this.second={pd,who:o.h.group,t:ask ? 4 : 3,ask};
      this.line(pick(ask ? SAY.canvass : SAY.look),pd);
      return;
    }
  }
  dropSecond() {
    const S=this.second;
    if (!S) return;
    this.second=null;
    const o=S.car || S.pd;
    if ((this.susWho?.car || this.susWho?.pd)!==o) o.investigateSpot=null;
  }

  // The car they're after, found with nobody in it: search round there, on foot.
  findCar(cur) {
    const c=this.hotCar;
    if (!c || c===cur || c.hidden) return;
    const P=this.player.pos;
    if (Math.hypot(P.x-c.x,P.z-c.z)<12) return;
    _vB.set(c.x,(c.y || 0)+1,c.z);
    const at=(x,y,z)=>Math.hypot(x-c.x,z-c.z)<24 && this._losClear(_vA.set(x,y,z),_vB,true);
    let who=null;
    for (const u of this.units) { const k=u.car; if (k?.active && !k.wreck && k!==c && at(k.x,(k.y || 0)+1.4,k.z)) { who=u.cops[0]; break; } }
    if (!who) who=this.cops.find(pd=>onFootAndAlert(pd) && at(pd.h.group.position.x,pd.h.group.position.y+1.6,pd.h.group.position.z));
    if (!who) return;
    this.hotCar=null;
    this.last.set(c.x,0,c.z); this.lastVel.set(0,0,0); this.lastIntel=this.t;
    this.evade*=.75; this.trail.stop();
    this.startSearch(false);
    this.line(radioLine("foundCar"),who,true);
  }

  // Called when the player exits a building while wanted: cruisers roll in down the street and indoor breach officers chase you out
  onExitBuilding(door, opt = {}) {
    if (!this.wanted || !door) return;
    const y = this.world.heightAt(door.x, door.z);
    if (opt.breachCount) this.learn(FACE|CLOTHES|WEAPON,this.me(),true);
    this.checkDescription();
    // Nobody saw you go in, or whoever's walking out doesn't look like who did: they have to spot you all over again.
    const followed = this.seen || opt.breachCount || opt.breachEnRoute || opt.alarmed;
    if (!followed || (!opt.breachCount && this.known && !this.match)) {
      if (this.seen) { this.last.set(door.x, y, door.z); this.lastVel.set(0, 0, 0); this.lastIntel = this.t; this.hotCar = null; this.loseSight(); }
      return;
    }
    this.seen = true; this.spotFill = 1; this.lostGraceT = 0; this.evade = 0; this.searchTime = 0;
    this.clearLocalSpotter(); this.radio=null; this.susIcon.visible=false;
    this.identify(this.vehicles.car,CLOTHES);
    this.last.set(door.x, y, door.z); this.recordPlayerVel(); this.lastIntel=this.t;
    if (this.hud.searchArea) this.hud.searchArea(null);

    this.pending.push({
      t: 0.35,
      go: () => {
        if (!this.wanted) return;
        this.units = this.units.filter((u) => u.car && u.car.active && u.car.cop);
        const wantNear = Math.min(this.P.cars[this.level] || 1, this.level >= 2 ? 2 : 1);
        const nearNow = this.units.filter((u) => Math.hypot(u.car.x - door.x, u.car.z - door.z) < 95).length;
        const free = [];
        for (let k = nearNow; k < wantNear; k++) {
          this.freeCops(1, free);
          if (!free.length) break;
          const sendSwat = this.level >= 4 && k === 1 && free.length >= 2;
          const car = this.traffic.spawnCop({ x: door.x, z: door.z }, null, { min: 52, max: 98, swat: sendSwat, role: this.assignRole(k) });
          if (!car) break;
          const crew = free.slice(0, sendSwat ? Math.min(3, free.length) : Math.min(COPS_PER_CAR, free.length));
          for (const pd of crew) { pd.active = "car"; if (this.peds.setSwat) this.peds.setSwat(pd, sendSwat); }
          this.units.push({ id: ++this._nextUnitId, car, cops: crew, searchPt: null, swat: sendSwat });
          if (!car.sirenSfx && this.sfx.siren) car.sirenSfx = this.sfx.siren();
        }
      }
    });

    const chaseCount = Math.min(3, opt.breachCount || 0);
    const outYaw = (door.yaw || 0) + Math.PI;
    const fx = Math.sin(outYaw), fz = Math.cos(outYaw);
    const rx = Math.cos(outYaw), rz = -Math.sin(outYaw);
    for (let i = 0; i < chaseCount; i++) {
      const delay = 1.6 + i * 0.6;
      const side = i === 0 ? 0 : (i % 2 ? 0.65 : -0.65);
      this.pending.push({
        t: delay,
        go: () => {
          if (!this.wanted) return;
          const free = this.freeCops(1, []);
          const pd = free[0]; if (!pd) return;
          const isSwat = this.level >= 4;
          if (this.peds.setSwat) this.peds.setSwat(pd, isSwat);
          this.initFootCop(pd, null, i, isSwat, null);
          const sx = door.x + fx * 0.8 + rx * side, sz = door.z + fz * 0.8 + rz * side;
          const q = { x: sx, z: sz }; this.world.grid.resolve(q, 0.35, 0, 1.8);
          pd.h.group.position.set(q.x, this.world.heightAt(q.x, q.z), q.z);
          pd.h.group.rotation.y = outYaw;
          pd.h.group.visible = true;
          if (i === 0) {
            if (this.sfx.door) this.sfx.door();
            this.line(pick(["Suspect just bolted out the front door! After them!", "They're running out the exit! Stop right there!", "Suspect's outside! On foot, pursuing!"]), pd);
          }
        }
      });
    }
  }

  disposeObj(o, keepShared = false) {
    if (!o) return;
    this.scene.remove(o);
    if (keepShared) return;
    o.traverse((c) => {
      if (c.geometry) c.geometry.dispose();
      if (c.material) { const ms = Array.isArray(c.material) ? c.material : [c.material]; for (const m of ms) m.dispose(); }
    });
  }

  reset() {
    if (!this.wanted) this.closeCase();
    this.silent = null; this.clearPerimeter(); this.pending.length = 0; this.radio = null;   // nothing from before carries past a respawn
    this.setLevel(0); this.coolOff();
    for (const u of this.units) { const c = u.car; if (c.sirenSfx) { c.sirenSfx.stop(); c.sirenSfx = null; } if (c.ai !== undefined && c.active && c.cop) { c.active = false; this.traffic.hide(c); this.traffic.uncop(c); if (c.obb) { this.world.grid.remove(c.obb); c.obb = null; } } }
    for (const c of this.patrols) { if (c.active && c.cop) { c.active = false; this.traffic.hide(c); this.traffic.uncop(c); } }
    this.patrols.length = 0;
    for (const pd of this.cops) this.despawnCop(pd);
    this.units.length = 0;
    this.tokens.clear(); this.coverReg.clear(); this.bb.clear();
    if (this.heli) { this.heli.visible = false; this.heli.crash = null; setSpotlightVisible(this.heli.userData.spotlight, false); if (this.heliSfx) { this.heliSfx.stop(); this.heliSfx = null; } }
    if (this.wreck) { const w = this.wreck; this.disposeObj(w.h); if (w.h && w.h.userData && w.h.userData.spotlight) disposeSpotlight(w.h.userData.spotlight, this.scene); this.wreck = null; }
    for (const rk of this.rockets) this.disposeObj(rk.m, true); this.rockets.length = 0;
    if (this.rLaser) this.rLaser.visible = false;
    if (this.rWarn) this.rWarn.classList.remove("on");
    this.rk = null; this.heliWaitNext = 0;
    for (const sp of this.strips) this.clearRoadblock(sp);
    this.strips.length = 0;
    if (this.hud.policeStatus) this.hud.policeStatus("");
  }

  despawnCop(pd) {
    pd.active = false; pd.state = null; pd.h.group.visible = false;
    pd.unit = null; pd.holdCar = null; pd.investigateSpot = null; pd.footCell = null;
    this.tokens.release(pd.k);
    this.coverReg.release(pd.k);
    if (this.grid) this.grid.releaseOwner(100 + pd.k);
    _hideCopProps(pd);
    if (this.peds && this.peds.clearBody) this.peds.clearBody(pd);
    pd.dead = false; pd.deadT = 0; pd.rag = null; pd.incap = null; pd.limp = null; pd.armHurt = 0;
    pd.legDmg = { L: 0, R: 0 }; pd.armDmg = { L: 0, R: 0 };
    if (this.peds.setSwat) this.peds.setSwat(pd, false);
    pd.hp = 100; pd.stagger = 0; pd.down = 0; pd.reloadT = 0; pd.burst = 0; pd.coverPt = null; pd.deadNoted = false;
    pd.steerSide = 0; pd.steerHold = 0; pd.steerOff = 0; pd.shotsOnSight = 0; pd.exiting = false; pd.boarding = false;
    pd.intent = null; pd.hasLos = false;
  }

  initFootCop(pd, u, k, isSwat, holdCar = null) {
    pd.active = "foot"; pd.state = "chase"; pd.unit = u; pd.dead = false; pd.deadNoted = false; pd.deadT = 0;
    pd.hp = isSwat ? 160 : 100; pd.exiting = false; pd.boarding = false;
    pd.arm = isSwat ? (k === 1 ? "shotgun" : "carbine") : (this.level >= 3 && k === 0 ? "shotgun" : "pistol");
    pd.mag = pd.arm === "carbine" ? 20 : pd.arm === "shotgun" ? 6 : 12;
    pd.burst = pd.arm === "carbine" ? 4 : pd.arm === "shotgun" ? 2 : 3;
    pd.reloadT = 0; pd.fireT = 0.45 + Math.random() * 0.45; pd.batonT = 0; pd.taseT = 1.0 + Math.random() * 0.7;
    pd.tactic = holdCar ? "suppress" : (k % 2 === 0 ? "suppress" : "flank");
    pd.coverPt = null; pd.coverT = 0; pd.holdCar = holdCar;
    pd.investigateSpot = null; pd.footCell = null; pd.steerSide = 0; pd.steerHold = 0; pd.steerOff = 0; pd.shotsOnSight = 0;
    pd.intent = null; pd.hasLos = false;
    pd.toScene = u && k === 0 && this.t - (u.sweep ?? -99) < 5 ? this.t + 14 : 0;   // one of them walks over to where it happened, the other goes round
  }

  doorFor(pd, c) {
    if (!c || !c.m || !this.vehicles.doorSpot || c.ai || Math.hypot(c.vx || 0, c.vz || 0) > 0.5) return null;
    const k = pd.unit ? pd.unit.cops.indexOf(pd) : 0; return this.vehicles.doorSpot(c, k % 2 === 1 ? -1 : 1);
  }
  climbIn(pd, c, done, rate = 1.3) {
    const k = pd.unit ? pd.unit.cops.indexOf(pd) : 0;
    if (!this.vehicles.copIn || k > 1) return false;
    _hideCopProps(pd);
    pd.boarding = true;
    return this.vehicles.copIn(c, pd, k === 1 ? -1 : 1, () => { pd.boarding = false; if (pd.active === "foot" && !pd.dead) done(); }, rate) || (pd.boarding = false);
  }

  carDestroyed(c) {
    for (let i = 0; i < this.units.length; i++) {
      const u = this.units[i];
      if (u.car !== c) continue;
      if (this.grid && u.id) this.grid.releaseOwner(u.id);
      for (const pd of u.cops) if (pd.active === "car" && !pd.exiting && !pd.dead) {
        this.copsDown = (this.copsDown || 0) + 1;
        this.despawnCop(pd);
      }
      if (c.sirenSfx) { c.sirenSfx.stop(); c.sirenSfx = null; }
    }
    this.units = this.units.filter((u) => u.car !== c || u.cops.some((pd) => pd.active === "foot" && !pd.dead));
  }

  activeFootCount() {
    let n = 0;
    for (let i = 0; i < this.cops.length; i++) {
      const pd = this.cops[i];
      if ((pd.active === "foot" || pd.exiting) && !pd.dead && !pd.incap) n++;
    }
    return n;
  }

  deploy(u, isRoadblock = false, words = null) {
    const c = u.car, lx = Math.cos(c.a), lz = -Math.sin(c.a), isSwat = !!u.swat;
    const holdCar = isRoadblock ? c : null;
    const maxFoot = this.P.maxActiveFoot || 12;
    let curFoot = this.activeFootCount();
    u.cops.forEach((pd, k) => {
      if (pd.active !== "car" || pd.exiting) return;
      if (curFoot >= maxFoot) {
        pd.active = false;
        return;
      }
      curFoot++;
      const side = k % 2 === 0 ? 1 : -1;
      if (!isRoadblock && k < 2 && this.vehicles.copOut && this.vehicles.copOut(c, pd, side, () => {
        pd.exiting = false;
        if (pd.active === "car") this.initFootCop(pd, u, k, isSwat, holdCar);
        else if (!pd.active) pd.h.group.visible = false;
      })) { pd.exiting = true; pd.unit = u; return; }
      const back = k >= 2 ? -2.2 : (isRoadblock ? -0.4 : 0);
      const distOut = isRoadblock ? 1.85 : 1.45;
      const q = _steerQ;
      q.x = c.x + lx * distOut * side + Math.sin(c.a) * back;
      q.z = c.z + lz * distOut * side + Math.cos(c.a) * back;
      this.world.grid.resolve(q, 0.35, (c.y || 0) + 0.2, 1.6);
      const g = pd.h.group; g.position.set(q.x, this.world.heightAt(q.x, q.z), q.z); g.rotation.y = c.a; g.visible = true;
      this.initFootCop(pd, u, k, isSwat, holdCar);
    });
    c.ai = false; c.pursue = false; c.speed = 0; c.occ = null; c.investigateSpot = null; c.pullUp = false;
    if (!c.obb && !c.taken && c !== this.vehicles.car) { c.obb = this.world.grid.obb(c.x, c.z, c.S ? c.S.hw : 0.95, c.S ? c.S.hl : 2.2, -c.a, (c.y || 0) + (c.m ? c.m.cab.roof : 1.5)); c.obb.car = c; }
    if (!isRoadblock && this.say && u.cops[0]) this.line(words ? words : isSwat ? pick(SAY.swat) : this.armed() ? pick(SAY.armed) : this.level <= 1 ? pick(SAY.stop) : radioLine("footDeploy"), u.cops[0]);
  }

  armed() { const w = this.arsenal && this.arsenal.weapon; return !!(w && !w.melee); }
  line(text, pd, now = false) { if (!now && this.t - this.lastLine < 3.0) return; this.lastLine = this.t; if (this.say) this.say(text, pd); }

  update(dt) {
    this.t += dt;
    this._frame++;
    const P = this.player.pos, life = this.life;
    for (let i = this.pending.length - 1; i >= 0; i--) { const q = this.pending[i]; if ((q.t -= dt) <= 0) { this.pending.splice(i, 1); q.go(); } }
    if (life.dead || life.busted) {
      this.susIcon.visible = false; this.clearLocalSpotter(); this.radio = null;
      if (this.rLaser) this.rLaser.visible = false;
      if (this.rWarn) this.rWarn.classList.remove("on");
      if (this.heliSfx) { this.heliSfx.stop(); this.heliSfx = null; }
      if (this.hud.policeStatus) this.hud.policeStatus("");
      return this.tickCops(dt);
    }

    // how many sit in each car (the renderer draws that many through the glass)
    for (let i = 0; i < this.units.length; i++) {
      const u = this.units[i];
      if (u.car) {
        let crewN = 0;
        for (let k = 0; k < u.cops.length; k++) { const pd = u.cops[k]; if (pd.active === "car" && !pd.exiting && !pd.dead) crewN++; }
        u.car.crew = crewN;
      }
    }
    for (let i = 0; i < this.patrols.length; i++) this.patrols[i].crew = COPS_PER_CAR;
    this.tickPatrols(dt); this.tickInvestigate(dt);
    if (this.level === 0) { this.tickSilent(dt); this.tickHeat(dt); } else if (this.silent) this.silent = null;
    if (this.susIcon.visible) {
      const track = this.radio ? this.radio.who : this.susWho;
      if (track && this.spotterOk(track)) this.spotterPos(track, this.susIcon.position);
      else this.susIcon.visible = false;
    }
    this.susIcon.userData.tick(dt, this.t);

    if (this.level > 0) {
      // track hot-car / outfit swap while unseen
      const curCar = this.vehicles.car || null;
      if (!this.seen || this.lostGraceT>0) {
        this.checkDescription(curCar);
        if (this.seen && !this.carKnown && this.file.known&(curCar ? CAR : FACE|CLOTHES)) this.loseSight();
      }

      // directional vision, persistence grace, & immediate local spotter reaction (? -> !)
      if ((this.lookT -= dt) <= 0) {
        const hz = this.P.lookHz;
        this.lookT = Math.max(0,this.lookT+hz);
        const D = this.D, spotter = this.copSees(P.x, P.z, 84, false, this.radio?.who);
        this.spotBy = spotter || null;
        if (spotter) {
          this.lostGraceT = 0;
          this.watchT += hz;
          const was = this.spotFill;
          let odd = 1;
          if (this.seen) {
            this.spotFill = 1;
            this.trail.stop();
            this.last.copy(P); this.recordPlayerVel(); this.lastIntel=this.t; this.evade = 0; this.searchTime = 0;
            this.identify(curCar,this.observe(spotter,curCar));
          } else {
            // How well do you fit what they've got? Failing that, how odd do you look? Short of both, they carry on.
            if (!this.radio && this.susWho && !sameObserver(this.susWho,spotter)) this.spotFill=this.watchT=0;
            this.spotterPos(spotter,_vD);
            const d=Math.hypot(_vD.x-P.x,_vD.z-P.z), sure=recognise(this.match,{dist:d,inCar:!!curCar,light:this.lightMul()});
            odd=sure>=SURE ? 1 : Math.max(sure,this.strangeness(curCar,d));
            const cap=odd>=SURE ? 1 : odd>=.3 ? .45 : 0;
            this.spotFill=this.spotFill>cap ? Math.max(cap,this.spotFill-.25*(hz/.2)) : Math.min(cap,this.spotFill+hz/(D.spotMin*(this.trail.on && this.carKnown ? .4 : 1))*(.45+.55*odd));
            if (cap===.45 && !curCar && this.spotFill>=.3 && !this.check && this.level<=3 && this.t>(this.clearT || 0)) {
              const u=spotter.car && this.units.find(q=>q.car===spotter.car);
              if (spotter.pd) { this.check={pd:spotter.pd,t:0,wait:0,age:0}; this.line(pick(SAY.ask),spotter.pd,this.t-(this.askT ?? -9)>6); this.askT=this.t; }
              else if (u && d<20 && spotter.car.ai && spotter.car.speed<3) { this.deploy(u,false,pick(SAY.ask)); this.askT=this.t; }
            }
          }
          if (!this.seen && !this.radio && this.spotFill<=.01) {
            this.clearLocalSpotter();
            this.susIcon.visible=false;
          } else if (!this.seen) {
            // Immediate local reaction: the spotting officer/cruiser brakes & turns toward you instead of cruising past!
            if (this.susWho && !sameObserver(this.susWho,spotter)) this.clearLocalSpotter();
            this.susWho = spotter;
            if (spotter.car?.pursue) {
              const speed=curCar ? Math.hypot(curCar.vx,curCar.vz) : 0;
              spotter.car.investigateSpot={x:P.x,z:P.z,vx:curCar?.vx,vz:curCar?.vz,speed,moving:speed>3.5};
            }
            if (spotter.pd && spotter.pd.active === "foot") spotter.pd.investigateSpot = { x: P.x, z: P.z };

            if (this.spotFill >= 1) {
              if (!this.radio) {
                this.noteRadio(spotter,curCar);
                const cop = spotter.pd || (spotter.car && (this.units.find((u) => u.car === spotter.car) || { cops: [] }).cops[0]) || this.cops.find((q) => q.active && !q.dead);
                if (cop) this.line(radioLine("call"), cop);
              } else {
                this.noteRadio(spotter,curCar);
              }
            } else if (was === 0 && this.spotFill > 0 && odd>=SURE) {
              const cop = spotter.pd || this.cops.find((q) => q.active && !q.dead);
              if (cop && Math.random() < 0.55) this.line(radioLine("sus"), cop);
            }
            this.showSus(spotter, this.spotFill >= 1);
          }
        } else {
          this.watchT = 0;
          if (this.seen) {
            // Visual persistence grace: hold Pursuing briefly behind a pillar/corner without cheating this.last
            this.lostGraceT += hz;
            if (this.lostGraceT>=D.lostGrace) this.loseSight();
          } else {
            this.spotFill = Math.max(0, this.spotFill - 0.25 * (hz / 0.2));
            if (!this.radio && this.spotFill <= 0.01) {
              this.clearLocalSpotter();
              this.susIcon.visible = false;
            }
          }
        }
        this.tickCheck(hz);
        if (!this.seen) {
          this.tickCells(hz); this.findCar(curCar); this.secondLook(hz);
        } else this.dropSecond();
        this.tickPerimeter(hz);
        this.tickPursuit(hz,curCar);
        // Sync squad blackboard
        this.bb.set("seen", this.seen, this.t);
        this.bb.set("level", this.level, this.t);
        this.bb.set("lastX", this.last.x, this.t);
        this.bb.set("lastZ", this.last.z, this.t);
        if (this.seen && !this.lostGraceT) {
          this.bb.set("armed",this.armed(),this.t);
          this.bb.set("inCar",!!curCar,this.t);
        }
      }

      this.tickRadio(dt,curCar);

      // 6★: the command drone keeps the case warm, re-centring the search on you every 10 s
      if (this.level >= 6 && this.commandUp && !this.seen && (this.recenterT -= dt) <= 0) {
        this.recenterT = 10; this.last.copy(P); this.recordPlayerVel(); this.lastIntel=this.t; this.startSearch(false);
      }

      if (!this.seen) {
        this.searchTime += dt;
        const T=this.trail;
        if (T.on && this.trailAge>this.C.trail) this.endTrail();
        const R=this.searchR || 58+this.level*22;
        // while they're still on your heels the circle is how far you could have got
        const r=T.on ? Math.min(R+60,34+T.v*this.trailAge*.8) : R;
        this.hud.searchArea?.({ x: this.last.x, z: this.last.z, r, cells: !T.on && this.grid && this.grid.cells.length ? this.grid.radar() : null, tone: this.known ? "" : "blank" });
        const warm = this.level >= 6 && this.commandUp;
        const speed=curCar ? Math.hypot(curCar.vx || 0,curCar.vz || 0) : this.player.speed;
        // Being looked at gets you nowhere, unless it's by somebody with no idea what they're looking for.
        const watched=this.spotFill>.05 || (!this.known && this.spotBy);
        if (!T.on) this.tickTips(dt,curCar);
        if (!T.on && !warm && !this.radio && !watched) {
          if ((this.nearT=(this.nearT || 0)-dt)<=0) { this.nearT=.3; this.nearD=this.nearestUnit(P); }
          this.evade+=dt*escapeRate({level:this.level,near:this.nearD,fits:!!this.match,known:!!this.known,
            out:Math.hypot(P.x-this.last.x,P.z-this.last.z)>R,still:speed<2.2,fast:!!curCar && this.carKnown && speed>15,scene:this.onScene},this.C);
        }
        if (this.evade>=1 && !this.radio && !warm) {
          this.escape();
          if (this.cops[0]) this.line(pick(SAY.lost), this.cops[0]);
        }
      } else if (this.hud.searchArea) {
        this.hud.searchArea(null);
      }

      if ((this.dispatchT -= dt) <= 0) { this.dispatchT = 1.1; this.dispatch(); }

      // recycle stuck/distant pursuit cars (skip cars currently sliding in vehicles.dyn physics!)
      if ((this.recycleT -= dt) <= 0) {
        this.recycleT = 1.5;
        const dyn = this.vehicles && this.vehicles.dyn;
        for (let i = this.units.length - 1; i >= 0; i--) {
          const u = this.units[i], c = u.car;
          if (!c || !c.active) { if (this.grid && u.id) this.grid.releaseOwner(u.id); this.units.splice(i, 1); continue; }
          const d = Math.hypot(c.x - P.x, c.z - P.z);
          if (dyn && dyn.has(c)) {   // sliding, or tangled up with another car: leave it be unless it's out of sight and going nowhere
            c.slow = Math.hypot(c.vx || 0, c.vz || 0) < 2 ? (c.slow || 0) + 1.5 : 0;
            if (c.slow > 3 && d > 60 && c !== this.vehicles.car && !c.taken && this.offscreen(c) && !u.cops.some((pd) => pd.active === "foot")) { dyn.delete(c); this.recall(u); }
            continue;
          }
          if (!c.pursue) { if (!u.perim && c !== this.vehicles.car && !c.taken && d > (this.vehicles.car && !u.roadblock && this.offscreen(c) ? 75 : 150) && !u.cops.some((pd) => pd.active && !pd.dead && !pd.incap)) { if (c.obb) { this.world.grid.remove(c.obb); c.obb = null; } this.recall(u); } continue; }
          c.slow = c.speed < 2 ? (c.slow || 0) + 1.5 : 0;
          // in a running chase a car that's been left behind is replaced by one that's better placed
          const g = this.seen ? this.last : this.trail.on ? this.trail.at(0, this.trailAge, 0, _recyc) : null;
          const left = g && this.vehicles.car && Math.hypot(c.x - g.x, c.z - g.z) > 105 && Math.hypot(this.lastVel.x, this.lastVel.z) > 8 && (g.x - c.x) * this.lastVel.x + (g.z - c.z) * this.lastVel.z > 0;
          if (d > 215 || ((c.slow > 4 && d > 48 || left) && this.offscreen(c))) {
            if (left) this.nextCar = this.t + this.C.relief * .5;   // you outran that one: you've earned a moment
            this.recall(u);
          }
        }
      }

      this.tickRoadblocks(dt);

      // update pursuing / searching cars
      let trailK=0, trailN=0;
      if (this.trail.on) for (const u of this.units) if (u.car?.pursue && !u.perim && !u.roadblock) trailN++;
      const memory=this.seen && this.lostGraceT>0 ? this.movingLead() || this.last : null;
      const dyn = this.vehicles && this.vehicles.dyn;
      for (let i = 0; i < this.units.length; i++) {
        const u = this.units[i], c = u.car;
        if (!c || !c.pursue || u.perim || u.roadblock) continue;
        if (dyn && dyn.has(c)) continue;
        const eyes = !this.seen && this.spotBy && this.spotFill >= 0.5 && (this.spotBy.car === c || (this.spotBy.pd && u.cops.includes(this.spotBy.pd)));
        if (!this.seen && !eyes) {
          c.chaseTarget = null;
          if (this.trail.on) {
            c.pullUp = false; c.urgent = true; u.searchPt = null;
            c.target = this.followTrail(u, trailK++, trailN);
            continue;
          }
          if (u.searchPt && u.searchPt.cell && Math.hypot(c.x - u.searchPt.x, c.z - u.searchPt.z) < 18) this.grid && this.grid.markDone(u.searchPt.cell, this.t);
          if (!u.searchPt || (u.searchPt.cell && u.searchPt.cell.done) || Math.hypot(c.x - u.searchPt.x, c.z - u.searchPt.z) < 18) u.searchPt = this.pickSearchPoint(u.id, u);
          c.target = u.searchPt;
          c.urgent = !this.onScene && u.id === this.firstId;
          // last seen on foot, or nobody knows: one crew gets out where it happened and goes round the block
          if (!this.swept && !this.hotCar && !c.investigateSpot && Math.hypot(c.x-this.last.x,c.z-this.last.z)<24) { this.swept=true; c.pullUp=true; }
          if (c.pullUp && c.speed<1.5) { u.sweep=this.t; this.deploy(u,false,radioLine("sweep")); continue; }
        } else {
          c.target = null; c.pullUp = false;
          c.chaseTarget = memory;
          if (c.maneuver && this.t - this._maneuverLineT > 9) {
            this._maneuverLineT = this.t;
            const cop = u.cops[0] || this.cops[0];
            if (cop) this.line(radioLine(c.maneuver === "pit" ? "pit" : "boxIn"), cop);
          }
        }
        if (c.deployed || !c.ai) {
          this.deploy(u, false);
        } else if (this.level >= 3 && this.seen && c.mode === "direct" && u.cops.length > 1 && !c.wreck) {
          const d = Math.hypot(c.x - P.x, c.z - P.z); c.fireT = (c.fireT ?? 1.2) - dt;
          if (d < 26 && c.fireT <= 0) { c.fireT = 0.85 + Math.random() * 0.85; this.carShoot(c, d); }
        }
      }
    }

    // dispatch radio callouts while seen
    if (this.level > 0 && this.seen && !this.lostGraceT && (this.radioT = (this.radioT ?? 6) - dt) <= 0) {
      this.radioT = 13 + Math.random() * 8;
      const v = this.vehicles.car ? { x: this.vehicles.car.vx || 0, z: this.vehicles.car.vz || 0 } : this.player.vel;
      if (Math.hypot(v.x, v.z) > 2) {
        const a = Math.atan2(v.x, -v.z), dir = DIRS[((Math.round(a / (Math.PI / 4)) % 8) + 8) % 8];
        const cop = this.cops.find((q) => q.active && !q.dead) || this.cops[0];
        const carTxt = this.vehicles.car ? describeCar(this.vehicles.car) : "on foot";
        if (cop) this.line(pick(SAY.radio).replace("{dir}", dir).replace("{street}", this.streetAt(P.x, P.z)).replace("{car}", carTxt), cop);
      }
    }

    for (let i = 0; i < this.units.length; i++) {
      const c = this.units[i].car;
      if (c?.sirenSfx) {
        const dx = c.x-P.x, dz = c.z-P.z, distance = Math.hypot(dx,dz);
        const right = this.camera?.matrixWorld.elements;
        const pan = right ? (dx*right[0]+dz*right[2])/Math.max(5,distance) : 0;
        c.sirenSfx.set(distance, c.siren && c.active, pan);
      }
    }
    this.tickCops(dt); this.tickHeli(dt); this.tickWreck(dt);
    if (!this.heli && this.heliWaitNext > 0) this.heliWaitNext -= dt;

    this.arrestStatus(dt);
  }

  // Places in the pack, and what running from it costs you.
  tickPursuit(hz,car) {
    if (!this.seen || !car) { this.flight.tick(hz,false,this.level,this.C); return; }
    formation(this.units,car.x,car.z,this.level);
    let close=false;
    for (const u of this.units) if (u.car?.pursue && Math.hypot(u.car.x-car.x,u.car.z-car.z)<90) close=true;
    if (!this.flight.tick(hz,close && !this.lostGraceT && Math.hypot(car.vx || 0,car.vz || 0)>9,this.level,this.C)) return;
    this.setLevel(this.level+1,{seen:false,leads:true});
    const cop=this.cops.find(q=>q.active && !q.dead) || this.cops[0];
    if (cop) this.line(pick(SAY.flee),cop);
  }

  arrestStatus(dt) {
    const P=this.player.pos, life=this.life;
    let statusHint="", progress=0;
    this.xNear=false;
    // Only for someone they have reason to stop, or who gives themselves up. Nobody gets cuffed for standing near an officer.
    if (this.level===1 && (this.seen || this.radio || this.carKnown || this.spotFill>=1 || this.input?.down("KeyX"))) {
      const car=this.vehicles.driving ? this.vehicles.car : null;
      let close=null,closeD=9;
      for (const pd of this.cops) {
        if (!onFootAndAlert(pd)) continue;
        const g=pd.h.group.position;
        const dd=Math.hypot(g.x-P.x,g.z-P.z);
        if (dd>=closeD || Math.abs(g.y-P.y)>1.8) continue;
        // A cruiser, locked storefront or retaining wall can prevent
        // contact even when the player falls inside the arrest radius.
        if (!this._losClear(_vA.set(g.x,g.y+1.35,g.z),_vB.set(P.x,P.y+1.05,P.z),false)) continue;
        closeD=dd;
        close=pd;
      }
      const veryClose = close && closeD < (car ? 4.0 : 2.5);
      const holdingX = !car && !!(this.input && this.input.down("KeyX")) && !(this.arsenal && this.arsenal.grab);   // X in a chokehold isn't a surrender
      this.xNear = !!close && !car;
      if (close && !car) {
        statusHint = life.knock > 0 ? (life.knockCause === "taser" ? "Tased — being arrested!" : "Down — being arrested!") : holdingX ? "Surrendering..." : veryClose && this.busted > 0.25 ? "Being arrested — move to break free!" : "Hold [X] to surrender";
      } else if (veryClose && car && Math.abs(car.speed) < 1.8) {
        statusHint = "Police pulling you out!";
      }
      if (close && holdingX) { this.busted += dt * 1.65; }
      else if (veryClose && (car ? Math.abs(car.speed) < 1.8 : (life.knock > 0 || this.player.speed < 1.35))) { this.busted += dt * (life.knock > 0 ? 1.45 : 0.95); }
      else this.busted = Math.max(0, this.busted - dt * 0.6);
      if (this.busted > 1.35) { this.busted = 0; life.bust(); }
    } else this.busted=0;
    if (!statusHint && this.level>0 && !this.seen) {
      if (this.radio) {
        statusHint="Officer reporting";
        progress=1-this.radio.t/this.radio.duration;
      } else if (this.check) {
        statusHint="Officer checking you out";
      } else if (this.spotFill>.01) {
        statusHint="Under suspicion";
        progress=this.spotFill;
      } else if (!this.known) {
        statusHint="No description";
      } else if (this.vehicles.car && this.file.known&CAR && !this.carKnown) {
        statusHint="Vehicle unrecognized";
      } else if (!this.match) {
        statusHint="Description doesn't fit";
      } else if (this.trail.on) statusHint="Police on your trail";
      else { statusHint="Police searching"; progress=this.evade; }
    }
    this.hud.policeStatus?.(statusHint,progress);
  }

  // An abandoned cruiser can change hands. Remove dispatch references
  // before its pooled slot can be reused or the officers try to reboard.
  loseCruiser(c) {
    c.sirenSfx?.stop();
    c.sirenSfx = null;
    for (const u of this.units) {
      if (u.car !== c) continue;
      this.grid?.releaseOwner(u.id);
      for (const pd of u.cops) {
        if (pd.unit !== u) continue;
        pd.unit = null;
        pd.holdCar = null;
        if (pd.state === "board") pd.state = "chase";
      }
    }
    this.units = this.units.filter(u=>u.car!==c);
    this.perim = this.perim.filter(u=>u.car!==c);
    this.patrols = this.patrols.filter(car=>car!==c);
    for (const strip of this.strips) {
      if (strip.units) strip.units = strip.units.filter(u=>u.car!==c);
    }
    this.traffic.uncop(c);
    this.traffic.take(c);
  }

  recall(u) {
    const c = u.car; if (c.sirenSfx) { c.sirenSfx.stop(); c.sirenSfx = null; }
    if (this.grid && u.id) this.grid.releaseOwner(u.id);
    if (c.obb && (u.perim || u.roadblock)) { this.world.grid.remove(c.obb); c.obb = null; }
    if (u.perim) this.perim = this.perim.filter((q) => q !== u);
    c.active = false; c.pursue = false; this.traffic.hide(c); this.traffic.uncop(c); if (c.body) c.body.group.visible = false;
    for (const pd of u.cops) if (pd.active === "car") pd.active = false;
    this.units = this.units.filter((q) => q !== u);
  }

  clearRoadblock(sp) {
    this.disposeObj(sp.mesh, true);
    if (sp.units) {
      for (const u of sp.units) {
        if (u && u.car && u.car.active && !u.car.ai && u.car !== this.vehicles.car && !u.car.taken) {
          if (u.car.obb) { this.world.grid.remove(u.car.obb); u.car.obb = null; }
          this.recall(u);
        }
        if (u) {
          for (const pd of u.cops) if (pd.holdCar === u.car) pd.holdCar = null;
        }
      }
    }
  }

  _checkSpikeCar(sp, c, playerCar) {
    if (!c || c.flats || c.wreck) return;
    const hl = c.S ? c.S.hl * 0.72 : 1.5, fx = Math.sin(c.a), fz = Math.cos(c.a);
    for (let k = -1; k <= 1; k++) {
      const wx = c.x + fx * hl * k, wz = c.z + fz * hl * k;
      const dx = wx - sp.x, dz = wz - sp.z, along = dx * sp.ux + dz * sp.uz, across = dx * sp.nx + dz * sp.nz;
      if (Math.abs(along) < sp.w / 2 + 0.85 && Math.abs(across) < 1.65) {
        c.flats = true;
        const dist = Math.hypot(c.x - this.player.pos.x, c.z - this.player.pos.z);
        if (this.sfx.pop) {
          this.sfx.pop(dist);
          this.pending.push({ t: 0.11, go: () => { if (this.sfx.pop) this.sfx.pop(dist); } });
        }
        if (this.fx) this.fx.sparks(_vA.set(wx, (c.y || 0) + 0.28, wz), 18, _vU, 4, 0xffc070, 0.4);
        if (c === playerCar) {
          if (this.rig) this.rig.shake = Math.max(this.rig.shake || 0, 0.58);
          if (this.hud.tip) this.hud.tip("Tires blown by spike strip!", 2800);
        }
        return;
      }
    }
  }

  /* dynamic roadblocks (3★+): placed 110-165m ahead out of close pop-in range, with angled cruisers,
     cones, red flares, spike strip, and barricade defenders holding cover behind their cruisers */
  tickRoadblocks(dt) {
    const car = this.vehicles.car;
    for (let i = this.strips.length - 1; i >= 0; i--) {
      const sp = this.strips[i]; sp.t -= dt;
      if (sp.t <= 0 || this.level < 3 || Math.hypot(sp.x - this.player.pos.x, sp.z - this.player.pos.z) > 260) {
        this.clearRoadblock(sp); this.strips.splice(i, 1); continue;
      }
      if (car) this._checkSpikeCar(sp, car, car);
      for (let j = 0; j < this.traffic.cars.length; j++) {
        const tc = this.traffic.cars[j];
        if (tc.active && tc.ai && !tc.cop) this._checkSpikeCar(sp, tc, car);
      }
    }

    if (this.level < 3 || !this.seen || !car || Math.abs(car.speed) < 8 || this.strips.length >= this.P.roadblocks) return;
    if ((this.stripT -= dt) > 0) return;
    this.stripT = 17 - this.level * 1.5;

    const fx = Math.sin(car.a), fz = Math.cos(car.a);
    let best = null, bs = Infinity;
    for (let li = 0; li < this.traffic.lanes.length; li++) {
      const l = this.traffic.lanes[li];
      for (let i = 1; i < l.pts.length - 1; i += 2) {
        const q = l.pts[i], dx = q.x - car.x, dz = q.z - car.z, d = Math.hypot(dx, dz);
        if (d < 110 || d > 165) continue;
        const c = (dx * fx + dz * fz) / d; if (c < 0.78) continue;
        if (this.strips.some((s) => Math.hypot(s.x - q.x, s.z - q.z) < 70)) continue;
        const sc = Math.abs(d - 138) - c * 32;
        if (sc < bs) { bs = sc; best = { l, i }; }
      }
    }
    if (!best) return;
    const l = best.l, q = l.pts[best.i], n = l.pts[best.i + 1], tx = n.x - q.x, tz = n.z - q.z, tl = Math.hypot(tx, tz) || 1;
    const nx = tx / tl, nz = tz / tl, ux = -nz, uz = nx, off = l.off || 2.5, w = (l.e ? l.e.w : off * 4) - 0.6;
    const cx = q.x - ux * off, cz = q.z - uz * off, gy = this.world.heightAt(cx, cz);

    const S = sharedAssets();
    const mesh = new THREE.Group();
    const sw = Math.min(w, 4.6);
    const bar = new THREE.Mesh(S.rbBar, S.mat.dark); bar.scale.x = sw; mesh.add(bar);
    for (let k = -sw / 2 + 0.2; k < sw / 2; k += 0.36) {
      const tMesh = new THREE.Mesh(S.rbTooth, S.rbToothMat); tMesh.position.set(k, 0.08, 0); mesh.add(tMesh);
    }
    for (const sx of [-w * 0.38, -1.6, 1.6, w * 0.38]) {
      const cone = new THREE.Mesh(S.rbCone, S.rbConeMat); cone.position.set(sx, 0.28, -3.5); mesh.add(cone);
    }
    for (const sx of [-2.4, 2.4]) {
      const flare = new THREE.Mesh(S.rbFlare, S.rbFlareMat); flare.position.set(sx, 0.14, -5.2); mesh.add(flare);
    }
    mesh.position.set(cx, gy + 0.03, cz); mesh.rotation.y = Math.atan2(ux, uz) - Math.PI / 2;
    this.scene.add(mesh);

    const rbUnits = [];
    const sides = [-1, 1];
    const free = [];
    for (let k = 0; k < sides.length; k++) {
      const s = sides[k], useSwat = this.level >= 4 && k === 0;
      const pt = _steerQ;
      pt.x = cx + ux * s * (w * 0.36) + nx * 2.0;
      pt.z = cz + uz * s * (w * 0.36) + nz * 2.0;
      this.world.grid.resolve(pt, 1.3, this.world.heightAt(pt.x, pt.z) + 0.2, 1.5);
      if (this.world.heightAt(pt.x, pt.z) <= -0.35) continue;
      const pc = this.traffic.spawnCop({ x: cx, z: cz }, null, { min: 0, max: 60, swat: useSwat });
      if (!pc) continue;
      pc.pursue = false; pc.ai = false; pc.siren = true; pc.speed = 0;
      pc.x = pt.x; pc.z = pt.z; pc.a = Math.atan2(ux * s, uz * s) + s * 0.28;
      pc.y = this.world.heightAt(pt.x, pt.z); this.traffic.place(pc);
      pc.obb = this.world.grid.obb(pc.x, pc.z, pc.S ? pc.S.hw : 0.95, pc.S ? pc.S.hl : 2.2, -pc.a, (pc.y || 0) + (pc.m ? pc.m.cab.roof : 1.5)); pc.obb.car = pc;
      this.freeCops(1, free);
      const crew = free.length > (this.perfTier >= 2 ? 2 : 1) ? free.slice(0, 1) : [];
      for (const pd of crew) { pd.active = "car"; if (this.peds.setSwat) this.peds.setSwat(pd, useSwat); }
      const u = { id: ++this._nextUnitId, car: pc, cops: crew, swat: useSwat, roadblock: true };
      this.units.push(u); rbUnits.push(u);
      if (crew.length) this.deploy(u, true);
    }
    this.strips.push({ mesh, x: cx, z: cz, ux, uz, nx, nz, w: sw, t: 50, units: rbUnits });
    if (this.say && this.cops[0]) this.line(pick(SAY.roadblock), this.cops[0]);
  }

  targets() {
    const h = this.heli;
    if (!h || !h.visible || h.crash) { this._targets.length = 0; return this._targets; }
    this._heliTarget.c = h.position;
    this._targets.length = 1;
    this._targets[0] = this._heliTarget;
    return this._targets;
  }
  heliHit(dmg, at) {
    const h = this.heli; if (!h || h.crash) return;
    h.hp -= dmg;
    if (this.fx) this.fx.sparks(at, 8, _vU, 4, 0xffc070, 0.3);
    if (this.sfx.punch) this.sfx.punch("car", Math.hypot(h.position.x - this.player.pos.x, h.position.z - this.player.pos.z));
    if (h.hp <= 0) {
      h.crash = { vy: 0, spin: 0, smoke: 0 }; setSpotlightVisible(h.userData.spotlight, false);
      this.crime("copkill", { x: h.position.x, z: h.position.z });
      if (this.cops[0]) this.line(pick(SAY.heli), this.cops[0]);
    }
  }

  // Scored & reserved tactical cover selection (cars + wall/corner probes), verified with LOS occlusion and grid clearance.
  findCover(pd, tx, tz, allowWall = false, preferFlank = false) {
    const g = pd.h.group.position, P = this.player.pos, grid = this.world.grid;
    const eyeP = _vB.set(tx, P.y + 1.25, tz);
    let bestScore = -Infinity;
    let bx = 0, bz = 0, found = false;
    const cand = _coverCand;
    const probe = _steerQ;
    const scoreOpts = { flank: preferFlank, distWeight: 2.0, minThreatDist: 5.0, idealMin: 8, idealMax: 28 };

    const evalCarSide = (car, side) => {
      const ax = car.x - tx, az = car.z - tz, al = Math.hypot(ax, az) || 1;
      const nx = ax / al, nz = az / al;
      probe.x = car.x + nx * (car.S.hw + 0.95) - nz * side * 1.15;
      probe.z = car.z + nz * (car.S.hw + 0.95) + nx * side * 1.15;
      grid.resolve(probe, 0.36, g.y + 0.2, 1.6);
      const gy = this.world.heightAt(probe.x, probe.z);
      if (this.world.waterAt) { const wq = this.world.waterAt(probe.x, probe.z); if (wq && wq.y - wq.bed > 0.8) return; }
      // Crouch-height occlusion (blocks LOS at 0.85m) + standing peek visibility (clear at 1.6m)
      _vA.set(probe.x, gy + 0.82, probe.z);
      const blocksLos = !this._losClear(_vA, eyeP, false);
      _vA.set(probe.x, gy + 1.58, probe.z);
      const peekClear = this._losClear(_vA, eyeP, true);
      cand.x = probe.x; cand.z = probe.z;
      cand.blocksLos = blocksLos; cand.peekClear = peekClear;
      cand.nx = -nx; cand.nz = -nz; cand.exits = 2;
      cand.occupied = this.coverReg.isOccupied(probe.x, probe.z, pd.k, this.t, 1.7);
      const sc = scoreCoverPoint(cand, g.x, g.z, tx, tz, scoreOpts);
      if (sc > bestScore) { bestScore = sc; bx = probe.x; bz = probe.z; found = true; }
    };

    const considerCar = (car) => {
      if (!car || !car.active || car.wreck || car.hidden || !car.S) return;
      const cd = Math.hypot(car.x - g.x, car.z - g.z), pdDist = Math.hypot(car.x - tx, car.z - tz);
      if (cd > 18 || pdDist < 5.5 || pdDist > 32) return;
      evalCarSide(car, pd.k % 2 === 0 ? 1 : -1);
      evalCarSide(car, pd.k % 2 === 0 ? -1 : 1);
    };

    for (let i = 0; i < this.units.length; i++) considerCar(this.units[i].car);
    if (this.vehicles && this.vehicles.cars) {
      const vc = this.vehicles.cars;
      for (let i = 0; i < vc.length; i++) {
        const c = vc[i];
        if (Math.abs(c.x - g.x) < 17 && Math.abs(c.z - g.z) < 17) considerCar(c);
      }
    }

    if (allowWall || !found || bestScore < 18) {
      const rays = this.P.wallCoverRays;
      for (let k = 0; k < rays; k++) {
        const a = k * (Math.PI * 2 / rays) + (pd.k % 3) * 0.25, r = 5 + (k % 2) * 3.5;
        probe.x = g.x + Math.cos(a) * r;
        probe.z = g.z + Math.sin(a) * r;
        if (Math.hypot(probe.x - tx, probe.z - tz) < 5.5) continue;
        grid.resolve(probe, 0.4, g.y + 0.2, 1.6);
        const gy = this.world.heightAt(probe.x, probe.z);
        if (this.world.waterAt) { const wq = this.world.waterAt(probe.x, probe.z); if (wq && wq.y - wq.bed > 0.8) continue; }
        _vA.set(probe.x, gy + 1.05, probe.z);
        const blocksLos = !this._losClear(_vA, eyeP, false);
        if (!blocksLos) continue;
        cand.x = probe.x; cand.z = probe.z;
        cand.blocksLos = true; cand.peekClear = false;
        cand.nx = 0; cand.nz = 0; cand.exits = 1;
        cand.occupied = this.coverReg.isOccupied(probe.x, probe.z, pd.k, this.t, 1.8);
        const sc = scoreCoverPoint(cand, g.x, g.z, tx, tz, scoreOpts);
        if (sc > bestScore) { bestScore = sc; bx = probe.x; bz = probe.z; found = true; }
      }
    }

    if (!found || bestScore < -20) {
      this.coverReg.release(pd.k);
      return null;
    }
    this.coverReg.claim(pd.k, bx, bz, 6.5, this.t);
    if (!pd._coverSlot) pd._coverSlot = { x: bx, z: bz, cover: true };
    else { pd._coverSlot.x = bx; pd._coverSlot.z = bz; pd._coverSlot.cover = true; }
    return pd._coverSlot;
  }

  // Zero-alloc multi-ray local obstacle steering with staggered probes, SpatialHash2D squad separation, and smooth arrival.
  steerFoot(pd, gx, gz, speed, dt, arrivalRadius = 1.6) {
    const g = pd.h.group.position, grid = this.world.grid;
    const dx = gx - g.x, dz = gz - g.z, gd = Math.hypot(dx, dz) || 1;
    let dirA = Math.atan2(dx, dz);

    // Smooth arrival slowdown near cover points / vehicle doors prevents jitter/oscillation
    let effSpeed = speed;
    if (arrivalRadius > 0 && gd < arrivalRadius) {
      effSpeed = speed * Math.max(0.25, gd / arrivalRadius);
    }

    const stride = this.perfTier >= 2 ? 3 : this.perfTier >= 1 ? 2 : 1;
    if (stride <= 1 || ((this._frame + pd.k) % stride) === 0 || pd.steerOff === undefined) {
      const probeLen = Math.min(gd, 3.2);
      const y0 = g.y + 0.85;
      _vA.set(g.x, y0, g.z);
      _vB.set(g.x + Math.sin(dirA) * probeLen, y0, g.z + Math.cos(dirA) * probeLen);
      const hitF = grid.hitInto ? grid.hitInto(_vA, _vB, false, _hitRes).t : grid.hit(_vA, _vB, false).t;
      if (hitF < 0.95) {
        const rays = this.P.footRays;
        const angles = rays >= 5 ? ANGLES_5 : rays >= 3 ? ANGLES_3 : ANGLES_2;
        let bestOff = 0, bestScore = -1;
        for (let i = 0; i < angles.length; i++) {
          const off = angles[i], candA = dirA + off;
          _vB.set(g.x + Math.sin(candA) * 3.6, y0, g.z + Math.cos(candA) * 3.6);
          const t = grid.hitInto ? grid.hitInto(_vA, _vB, false, _hitRes).t : grid.hit(_vA, _vB, false).t;
          const sideBonus = (pd.steerHold > 0 && Math.sign(off) === pd.steerSide) ? 0.25 : 0;
          const sc = t - Math.abs(off) * 0.14 + sideBonus;
          if (sc > bestScore) { bestScore = sc; bestOff = off; }
        }
        const turnSign = Math.sign(bestOff);
        if (turnSign !== 0) { pd.steerSide = turnSign; pd.steerHold = 0.75; }
        pd.steerOff = bestOff;
      } else {
        pd.steerOff = 0;
        if (pd.steerHold > 0) pd.steerHold = Math.max(0, pd.steerHold - dt * stride);
      }
    }
    dirA += pd.steerOff || 0;

    // O(k) soft separation via SpatialHash2D so squads form firing lines instead of stacking
    Steering.separate(_sepOut, g.x, g.z, pd, this._copHash, 1.75, 0.9, _copX, _copZ);
    let sx = Math.sin(dirA) + _sepOut.x, sz = Math.cos(dirA) + _sepOut.z;
    const sl = Math.hypot(sx, sz) || 1;
    const step = Math.min(gd, effSpeed * dt);
    const q = _steerQ;
    q.x = g.x + (sx / sl) * step;
    q.z = g.z + (sz / sl) * step;
    grid.resolve(q, 0.32, g.y + 0.2, 1.6);
    if (this.world.waterAt) {
      const wq = this.world.waterAt(q.x, q.z);
      if (wq && wq.y - wq.bed > 0.9) { q.x = g.x; q.z = g.z; }
    }
    const ox = g.x, oz = g.z;
    pd.vx = (q.x - ox) / Math.max(dt, 1e-4);
    pd.vz = (q.z - oz) / Math.max(dt, 1e-4);
    g.set(q.x, this.world.heightAt(q.x, q.z), q.z);
    // Keep muzzle synced on frames where full bone IK is skipped
    if (pd.muzzle && pd.muzzle.lengthSq() > 0) {
      pd.muzzle.x += q.x - ox;
      pd.muzzle.z += q.z - oz;
    }
    return Math.atan2(sx, sz);
  }

  tickCops(dt) {
    const P = this.player.pos, driving = this.vehicles.car;
    const lethal = this.level >= 2;
    const prof = this.P, D = this.D;

    // Update squad attack token limit & expire stale cover/token claims
    this.tokens.setLimit(D.attackTokens || 3);
    this.tokens.tick(this.t);
    this.coverReg.tick(this.t);

    // Rebuild 2D spatial hash of live foot cops once per frame (zero-alloc buckets)
    this._copHash.clear();
    for (let i = 0; i < this.cops.length; i++) {
      const pd = this.cops[i];
      if (pd.active === "foot" && !pd.dead && !pd.incap && !pd.boarding) {
        this._copHash.insert(pd, pd.h.group.position.x, pd.h.group.position.z);
      }
    }

    // 0★ / 1★ aiming firearm directly at police officer or patrol cruiser (LOS-verified so walls block!)
    if (this.level <= 1 && this.armed() && this.player.aimYaw !== null && !this.vehicles.driving) {
      let aimedAtCop = false;
      _vA.set(P.x, P.y + 1.48, P.z);
      for (let i = 0; i < this.patrols.length; i++) {
        const c = this.patrols[i]; if (!c.active || !c.cop) continue;
        const dx = c.x - P.x, dz = c.z - P.z, dd = Math.hypot(dx, dz);
        if (dd < 26 && Math.abs(Math.atan2(Math.sin(Math.atan2(dx, dz) - this.player.aimYaw), Math.cos(Math.atan2(dx, dz) - this.player.aimYaw))) < 0.25) {
          _vB.set(c.x, (c.y || 0) + 1.2, c.z);
          if (this._losClear(_vA, _vB, true)) { aimedAtCop = true; break; }
        }
      }
      if (!aimedAtCop && this.level === 1) {
        for (let i = 0; i < this.cops.length; i++) {
          const pd = this.cops[i]; if (pd.active !== "foot" || pd.dead || pd.incap) continue;
          const gp = pd.h.group.position;
          const dx = gp.x - P.x, dz = gp.z - P.z, dd = Math.hypot(dx, dz);
          if (dd < 22 && Math.abs(Math.atan2(Math.sin(Math.atan2(dx, dz) - this.player.aimYaw), Math.cos(Math.atan2(dx, dz) - this.player.aimYaw))) < 0.24) {
            _vB.set(gp.x, gp.y + 1.35, gp.z);
            if (this._losClear(_vA, _vB, true)) { aimedAtCop = true; break; }
          }
        }
      }
      if (aimedAtCop) {
        this._aimAtCopT += dt;
        if (this.level === 0 || this._aimAtCopT > 0.75) { this._aimAtCopT = 0; this.crime("copassault", P); }
      } else this._aimAtCopT = Math.max(0, this._aimAtCopT - dt * 2);
    } else this._aimAtCopT = 0;

    // Morale & dynamic role rebalancing when a unit partner goes down
    for (let i = 0; i < this.units.length; i++) {
      const u = this.units[i];
      for (let j = 0; j < u.cops.length; j++) {
        const pd = u.cops[j];
        if ((pd.dead || pd.incap) && !pd.deadNoted) {
          pd.deadNoted = true;
          this.tokens.release(pd.k);
          this.coverReg.release(pd.k);
          if (this.grid) this.grid.releaseOwner(100 + pd.k);
          const mate = u.cops.find((q) => q !== pd && q.active === "foot" && !q.dead && !q.incap);
          if (mate) { this.line(pick(SAY.down), mate); mate.tactic = "suppress"; mate.coverT = 0; }
        }
      }
    }

    const losStride = this.perfTier >= 2 ? 3 : this.perfTier >= 1 ? 2 : 1;
    const teamShooting = this.tokens.activeCount(this.t) > 0;
    const uCtx = _utilCtx;

    for (let i = 0; i < this.cops.length; i++) {
      const pd = this.cops[i];
      if (pd.active !== "foot" || pd.boarding) continue;
      const g = pd.h.group;
      if (pd.dead || pd.incap) {
        _hideCopProps(pd);
        pd.deadT = (pd.deadT || 0) + dt;
        const bp = pd.rag ? pd.rag.p[0] : g.position;
        const dist = Math.hypot(bp.x - P.x, bp.z - P.z);
        if (dist > 140 || (pd.deadT > prof.corpseLife && (this.offscreen(bp) || pd.deadT > prof.corpseLife * 1.75))) {
          this.despawnCop(pd);
        }
        continue;
      }
      if (pd.armHurt > 0) pd.armHurt = Math.max(0, pd.armHurt - dt);
      if (pd.swingT > 0) pd.swingT = Math.max(0, pd.swingT - dt);

      // Determine target: live player if seen with fresh LOS, LKP during grace window, local spot if investigating, or active search cell
      let targetX, targetZ, searchingFoot = false;
      const liveSeen = this.seen && this.lostGraceT <= 0;
      if (this.seen) {
        targetX = liveSeen ? (driving ? driving.x : P.x) : this.last.x;
        targetZ = liveSeen ? (driving ? driving.z : P.z) : this.last.z;
      } else if (pd.investigateSpot) {
        targetX = pd.investigateSpot.x;
        targetZ = pd.investigateSpot.z;
      } else {
        searchingFoot = true;
        if (pd.toScene && (this.t > pd.toScene || Math.hypot(this.last.x - g.position.x, this.last.z - g.position.z) < 4)) pd.toScene = 0;
        if (pd.toScene) pd.footCell = null;
        else if (this.grid && this.grid.cells.length) {
          if (pd.footCell && (pd.footCell.done || Math.hypot(pd.footCell.x - g.position.x, pd.footCell.z - g.position.z) < 9)) {
            this.grid.markDone(pd.footCell, this.t); pd.footCell = null;
          }
          if (!pd.footCell) pd.footCell = this.grid.assignNear(100 + pd.k, g.position.x, g.position.z, 72);
        }
        if (pd.footCell) { targetX = pd.footCell.x; targetZ = pd.footCell.z; }
        else { targetX = this.last.x; targetZ = this.last.z; }
      }

      const dx = targetX - g.position.x, dz = targetZ - g.position.z, d = Math.hypot(dx, dz) || 1;
      const liveD = Math.hypot(P.x - g.position.x, P.z - g.position.z) || 1;
      let goal = null, speed = 0, face = Math.atan2(dx, dz), aiming = false, usingTaser = false, arrivalR = 1.2;
      const arrest = this.level === 1 && !driving;

      if (pd.state === "return" || this.level === 0) {
        const c = pd.unit && pd.unit.car;
        if (!c || !c.active || c.wreck || c === this.vehicles.car || c.taken) { this.despawnCop(pd); continue; }
        const door = this.doorFor(pd, c);
        goal = door || (_goalScratch.x = c.x, _goalScratch.z = c.z, _goalScratch);
        speed = pd.speed; arrivalR = door ? 0.9 : 2.0;
        const done = () => {
          pd.active = "car"; g.visible = false; _hideCopProps(pd);
          this.tokens.release(pd.k); this.coverReg.release(pd.k);
          if (pd.unit && pd.unit.cops.every((q) => q.active !== "foot" || q.dead || q.incap)) {
            if (c.obb) { this.world.grid.remove(c.obb); c.obb = null; }
            c.ai = true; c.siren = false; c.pursue = false; c.taken = false; c.occ = { own: true };
            this.snapToLane(c); for (const q of pd.unit.cops) if (!q.dead && !q.incap) q.active = false;
          }
        };
        if (Math.hypot(goal.x - g.position.x, goal.z - g.position.z) < (door ? 0.5 : 2.3)) { if (!this.climbIn(pd, c, done)) done(); continue; }
        face = Math.atan2(goal.x - g.position.x, goal.z - g.position.z);
      } else if (pd.state === "board") {
        const c = pd.unit && pd.unit.car;
        if (!c || !c.active || c.wreck || c === this.vehicles.car || c.taken || (this.vehicles.dyn && this.vehicles.dyn.has(c))) { pd.state = "chase"; continue; }
        const door = this.doorFor(pd, c);
        goal = door || (_goalScratch.x = c.x, _goalScratch.z = c.z, _goalScratch);
        speed = pd.run; arrivalR = door ? 1.0 : 2.2;
        face = Math.atan2(goal.x - g.position.x, goal.z - g.position.z);
        const done = () => {
          pd.active = "car"; g.visible = false; _hideCopProps(pd);
          this.tokens.release(pd.k); this.coverReg.release(pd.k);
          if (pd.unit && pd.unit.cops.every((q) => q.active !== "foot" || q.dead || q.incap)) {
            if (c.obb) { this.world.grid.remove(c.obb); c.obb = null; }
            c.ai = true; c.pursue = true; c.siren = true; c.deployed = false; c.mode = "direct"; c.taken = false; c.speed = 0; c.stopT = 0; c.planT = 0;
            c.occ = { own: true }; this.snapToLane(c);
          }
        };
        if (Math.hypot(goal.x - g.position.x, goal.z - g.position.z) < (door ? 0.55 : 2.5)) { if (!this.climbIn(pd, c, done, 1.5)) done(); continue; }
      } else {
        // Roadblock defenders hold tactical cover behind their barricade cruiser until player pushes past/flanks them
        const holdC = pd.holdCar;
        if (holdC && (!holdC.active || holdC.wreck || holdC === this.vehicles.car || holdC.taken || d < 8 || (!this.seen && this.searchTime > 6))) {
          pd.holdCar = null;
        }
        // Re-board cruiser if suspect escaped far away, drove off, or foot search finished local sweep
        const car0 = pd.unit && pd.unit.car;
        const wantsBoard = car0 && car0.active && !car0.wreck && !car0.stalled && !car0.flip && !car0.taken && car0 !== this.vehicles.car && !pd.holdCar && !pd.investigateSpot &&
          ((this.seen && (d > 38 || (driving && d > 15))) || (searchingFoot && (this.trail.on || (!pd.footCell && !pd.toScene && this.searchTime > 10))));
        if (wantsBoard && Math.hypot(car0.x - g.position.x, car0.z - g.position.z) < 34) {
          for (const q of pd.unit.cops) if (q.active === "foot" && !q.dead && !q.incap) q.state = "board";
        }

        // Left standing in the road while the chase goes on without them: out of the picture, so a car can be sent instead
        if (driving && (this.seen || this.trail.on) && liveD > 75 && this.offscreen(g.position)) { const u = pd.unit; this.despawnCop(pd); if (u) u.cops = u.cops.filter((q) => q !== pd); continue; }

        // Honest staggered LOS to LIVE player (never cheats during lostGraceT window!)
        if (!this.seen) {
          pd.hasLos = false;
        } else if (losStride <= 1 || liveD < 10 || ((this._frame + pd.k) % losStride) === 0 || pd.hasLos === undefined) {
          const lx = driving ? driving.x : P.x, lz = driving ? driving.z : P.z;
          pd.hasLos = liveD < 58 && this._losClear(_vA.set(g.position.x, g.position.y + 1.6, g.position.z), _vC.set(lx, P.y + 1.25, lz), true);
        }
        const sees = !!pd.hasLos;
        if (!sees) {
          pd.shotsOnSight = 0;
          this.tokens.release(pd.k);
        }
        const maxHp = pd.swat ? 160 : 100;
        const hpRatio = Math.max(0, Math.min(1, (pd.hp || maxHp) / maxHp));
        const calm = this.check?.pd === pd || this.second?.pd === pd;   // over for a word, not a fight
        const keep = calm ? 2.2 : arrest ? 1.25 : lethal ? (sees ? (pd.arm === "shotgun" ? 6.5 : pd.arm === "carbine" ? 13 : 10) + (pd.k % 3) : 2.2) : 2.8;

        // Reload timer
        if (pd.reloadT > 0) {
          pd.reloadT -= dt;
          if (pd.reloadT <= 0) {
            pd.mag = pd.arm === "carbine" ? 20 : pd.arm === "shotgun" ? 6 : 12;
            pd.burst = pd.arm === "carbine" ? 4 : pd.arm === "shotgun" ? 2 : 3;
          }
        }

        // Staggered Utility AI combat intent evaluation (takeCover / flank / engage / advance)
        if (lethal && !arrest && (((this._frame + pd.k) % 6) === 0 || !pd.intent)) {
          uCtx.hp = hpRatio;
          uCtx.reloading = pd.reloadT > 0 ? 1 : 0;
          uCtx.hurt = pd.armHurt > 0 ? 1 : 0;
          uCtx.sees = sees ? 1 : 0;
          uCtx.distNorm = Math.min(1, d / 42);
          uCtx.teamPin = teamShooting && !this.tokens.has(pd.k, this.t) ? 1 : 0;
          uCtx.isFlanker = pd.tactic === "flank" ? D.flankWeight : 0.45 * D.flankWeight;
          uCtx.isShotgun = pd.arm === "shotgun" ? 1 : 0;
          const prevIntent = pd.intent;
          pd.intent = this._copUtil.pick(uCtx, prevIntent);
          if (pd.intent === "takeCover" && prevIntent !== "takeCover" && hpRatio < 0.48 && Math.random() < 0.45) {
            this.line(radioLine("fallBack"), pd);
          }
        } else if (!lethal || arrest) {
          pd.intent = "advance";
        }

        // Tactical positioning driven by Utility intent + scored CoverRegistry
        let spot = null;
        if (pd.holdCar && sees) {
          const hc = pd.holdCar, ax = hc.x - targetX, az = hc.z - targetZ, al = Math.hypot(ax, az) || 1;
          _spotScratch.x = hc.x + (ax / al) * (hc.S ? hc.S.hw + 1.0 : 2.0);
          _spotScratch.z = hc.z + (az / al) * (hc.S ? hc.S.hw + 1.0 : 2.0);
          _spotScratch.cover = true;
          spot = _spotScratch;
        } else if (lethal && sees && !arrest) {
          const wantCover = pd.intent === "takeCover" || pd.reloadT > 0 || (pd.tactic === "suppress" && hpRatio < 0.72);
          if (wantCover) {
            if (!pd.coverPt || (pd.coverT = (pd.coverT || 0) - dt) <= 0) {
              pd.coverPt = this.findCover(pd, targetX, targetZ, pd.reloadT > 0 || hpRatio < 0.55, pd.intent === "flank");
              pd.coverT = D.coverCadence || 2.8;
            }
            spot = pd.coverPt;
          } else if (pd.intent === "flank" && d > keep * 0.75) {
            // Try flank-angle cover first, else execute a smooth flanking arc while teammates pin
            if ((pd.coverT = (pd.coverT || 0) - dt) <= 0) {
              pd.coverPt = this.findCover(pd, targetX, targetZ, false, true);
              pd.coverT = (D.coverCadence || 2.8) * 1.15;
            }
            if (pd.coverPt && Math.hypot(pd.coverPt.x - targetX, pd.coverPt.z - targetZ) < d + 4) {
              spot = pd.coverPt;
            } else {
              const base = Math.atan2(g.position.x - targetX, g.position.z - targetZ);
              const flankDir = pd.k % 2 === 0 ? 0.72 : -0.72;
              _spotScratch.x = targetX + Math.sin(base + flankDir) * Math.max(keep, d * 0.78);
              _spotScratch.z = targetZ + Math.cos(base + flankDir) * Math.max(keep, d * 0.78);
              _spotScratch.cover = false;
              spot = _spotScratch;
              if (Math.random() < dt * 0.09) this.line(radioLine("flank"), pd);
            }
          } else if (d > keep + 2.2) {
            const base = Math.atan2(g.position.x - targetX, g.position.z - targetZ);
            const spread = ((pd.k % 4) - 1.5) * 0.32;
            _spotScratch.x = targetX + Math.sin(base + spread) * keep;
            _spotScratch.z = targetZ + Math.cos(base + spread) * keep;
            _spotScratch.cover = false;
            spot = _spotScratch;
          }
        }

        const sd = spot ? Math.hypot(spot.x - g.position.x, spot.z - g.position.z) : 0;
        if (spot && sd > 0.85) {
          goal = spot;
          speed = sd > 6 ? pd.run : pd.speed * 1.5;
          arrivalR = spot.cover ? 1.8 : 1.2;
        } else if (!spot && d > keep) {
          _goalScratch.x = targetX; _goalScratch.z = targetZ;
          goal = _goalScratch;
          speed = calm ? pd.speed * 1.25 : searchingFoot ? pd.speed * 1.45 : d > 9 ? pd.run * 1.06 : (arrest ? pd.run * 0.94 : pd.speed * 1.6);
          arrivalR = searchingFoot ? 2.0 : 1.0;
        }
        pd.inCover = !!(spot && spot.cover && sd < 1.35);

        // Searching foot cop scanning left & right at LKP
        if (searchingFoot && !goal) {
          face = Math.atan2(dx, dz) + Math.sin(this.t * 1.2 + pd.k * 2.1) * 0.95;
        }

        // 1-star taser at mid-range (2.4..8.8m); baton at close range (<= 2.4m) — requires live LOS!
        usingTaser = arrest && sees && liveD > 2.4 && liveD < 8.8 && this.life.knock <= 0;
        aiming = (usingTaser || (!arrest && lethal && sees && liveD < 52 && pd.reloadT <= 0));
        if (goal && aiming && !usingTaser && sd > 8) {
          const ga = Math.atan2(goal.x - g.position.x, goal.z - g.position.z), fa = Math.atan2(targetX - g.position.x, targetZ - g.position.z);
          if (Math.abs(Math.atan2(Math.sin(ga - fa), Math.cos(ga - fa))) > 1.35) aiming = false;
        }
        if (pd.inCover && Math.random() < dt * 0.14) this.line(pick(SAY.cover), pd);
        if (arrest && (this.seen || this.radio) && liveD < 5.5 && Math.random() < dt * 0.35) this.line(pick(SAY.arrest), pd);

        // 1-star non-lethal TASER shot with fair dodgeable accuracy
        if (usingTaser) {
          pd.taseT = (pd.taseT ?? (1.1 + Math.random() * 0.8)) - dt;
          if (pd.taseT <= 0) {
            pd.taseT = 4.2 + Math.random() * 1.8;
            this.line(pick(SAY.tase), pd);
            taseSound(this.sfx);
            const m = pd.muzzle && pd.muzzle.lengthSq() > 0 ? pd.muzzle : _vA.set(g.position.x, g.position.y + 1.35, g.position.z);
            const tdir = _vD.set(P.x - m.x, 0, P.z - m.z).normalize();
            if (this.fx) this.fx.sparks(m, 6, tdir, 5.5, 0x66e8ff, 0.25);
            const pSpd = this.player.speed || 0;
            const taseHit = Math.random() < D.taseAim * Math.max(0.4, 1 - liveD / 14) * (pSpd > 4.2 ? 0.65 : 1);
            if (taseHit) {
              if (this.fx) this.fx.sparks(_vE.set(P.x, P.y + 1.1, P.z), 12, _vF.copy(tdir).negate(), 3.2, 0x70f0ff, 0.38);
              if (this.rig) this.rig.shake = Math.max(this.rig.shake || 0, 0.52);
              if (this.life.health > 15) this.life.damage(Math.min(6, this.life.health - 15), { point: _vE.set(P.x, P.y + 1.1, P.z).clone(), dir: tdir.clone(), force: 0, cause: "taser" });
              if (!this.life.dead && !this.life.busted) this.life.fling({ point: _vE.set(P.x, P.y + 1.1, P.z).clone(), dir: tdir.clone(), force: 3.5, cause: "taser" }, 1.85);
              this.busted += 0.65;
            } else if (this.fx) {
              this.fx.sparks(_vE.set(P.x + (Math.random() - 0.5) * 1.4, P.y + 0.6, P.z + (Math.random() - 0.5) * 1.4), 6, _vU, 2.5, 0x66e8ff, 0.25);
            }
          }
        }

        // 1-star non-lethal BATON beatdown at close range
        if (arrest && sees && liveD <= 2.4) {
          pd.batonT = (pd.batonT || 0) - dt;
          if (pd.batonT <= 0) {
            pd.batonT = 0.92 + Math.random() * 0.25;
            pd.swingT = 0.42;
            if (Math.random() < 0.45) this.line(pick(SAY.baton), pd);
            const bdir = _vD.set(P.x - g.position.x, 0, P.z - g.position.z).normalize();
            this.player.vel.x += bdir.x * 3.4; this.player.vel.z += bdir.z * 3.4;
            if (this.rig) this.rig.shake = Math.max(this.rig.shake || 0, 0.35);
            if (this.sfx.punch) this.sfx.punch("bat", 0);
            if (this.life.health > 12) this.life.damage(Math.min(7, this.life.health - 12), { point: _vE.set(P.x, P.y + 1.2, P.z).clone(), dir: bdir.clone(), force: 1.5, cause: "baton" });
            this.busted += 0.55;
          }
        }

        // Token-coordinated burst fire & reload cycle (bounding overwatch: token holders fire while squadmates flank!)
        if (lethal && aiming && pd.reloadT <= 0) {
          pd.fireT -= dt * (pd.armHurt > 0 ? 0.5 : 1);
          if (pd.fireT <= 0) {
            const pri = (1 - Math.min(1, liveD / 52)) + (pd.inCover ? 0.2 : 0) + (pd.swat ? 0.15 : 0) + (pd.intent === "engage" ? 0.15 : 0);
            const hasTok = this.tokens.request(pd.k, pri, pd.arm === "carbine" ? 1.4 : 1.6, this.t);
            if (hasTok) {
              this.shoot(pd, liveD, !!driving);
              pd.mag = (pd.mag ?? 12) - 1;
              pd.burst = (pd.burst ?? 3) - 1;
              if (pd.mag <= 0) {
                pd.reloadT = pd.arm === "shotgun" ? 2.1 : 1.6;
                this.tokens.release(pd.k);
                this.line(pick(SAY.reload), pd);
              } else if (pd.burst <= 0) {
                pd.burst = pd.arm === "carbine" ? 4 : pd.arm === "shotgun" ? 2 : 3;
                pd.fireT = (pd.arm === "shotgun" ? 1.4 : pd.arm === "carbine" ? 0.85 : 1.1) + Math.random() * 0.5;
                this.tokens.release(pd.k);
              } else {
                pd.fireT = pd.arm === "carbine" ? 0.16 : pd.arm === "shotgun" ? 0.55 : 0.27;
              }
            } else {
              // No attack token right now: hold short retry and coordinate flank/suppression
              pd.fireT = 0.32 + Math.random() * 0.25;
              if (pd.intent === "engage") pd.intent = "flank";
            }
          }
        }
      }

      // movement with multi-ray corner steering + SpatialHash2D squad separation (injured leg halves speed)
      if (pd.limp) speed *= 0.52;
      if (goal) {
        const moveFace = this.steerFoot(pd, goal.x, goal.z, speed, dt, arrivalR);
        if (!aiming) face = moveFace;
      } else { pd.vx = pd.vz = 0; }
      let dy = face - g.rotation.y; dy = Math.atan2(Math.sin(dy), Math.cos(dy)); g.rotation.y += dy * Math.min(1, dt * 9.5);
      const mv = goal && speed > 0, run = !pd.limp && mv && speed > pd.speed * 1.5, k = Math.min(1, dt * 8);
      pd.wW += ((mv && !run ? 1 : 0) - pd.wW) * k; pd.rW += ((run ? 1 : 0) - pd.rW) * k;
      const duck = (pd.inCover && !mv && (pd.fireT > 0.45 || pd.reloadT > 0 || !this.tokens.has(pd.k, this.t))) ? 1 : 0;
      pd.cW = (pd.cW || 0) + (duck - (pd.cW || 0)) * k;
      if (pd.act.sneak_pose) pd.act.sneak_pose.setEffectiveWeight(pd.cW);
      pd.act.walk.setEffectiveWeight(pd.wW); pd.act.run.setEffectiveWeight(pd.rW); pd.act.idle.setEffectiveWeight(Math.max(0, 1 - pd.wW - pd.rW - pd.cW));
      pd.act.walk.timeScale = pd.limp ? 0.85 : 1.2; pd.act.run.timeScale = pd.run / 4.8;
      pd.mixer.update(dt);
      walker(this.world,this.sfx,pd);

      // Performance-scaled bone IK & weapon attachment (zero allocations!)
      const distPlayer = Math.hypot(g.position.x - P.x, g.position.z - P.z);
      const runIK = distPlayer < prof.ikRange && (((this._frame + pd.k) % prof.ikSkip) === 0 || pd.swingT > 0 || aiming || pd.aimW > .02 || pd.limp);
      if (runIK) {
        const B = pd.B || (pd.B = findBones(g)); g.updateMatrixWorld(true);
        if (B) {
          wpos(B.chest, _vC); _vF.set(Math.sin(g.rotation.y), 0, Math.cos(g.rotation.y)); _vRT.set(-_vF.z, 0, _vF.x);
          if (pd.limp) {
            const sgn = pd.limp === "L" ? 1 : -1, st = Math.max(0, Math.sin((pd.act.walk ? pd.act.walk.time : this.t) * 5.2));
            _lq.setFromAxisAngle(_vF, sgn * (0.14 + st * 0.16)); turnWorld(B.spine, _lq);
            _lq.setFromAxisAngle(_vRT, 0.12 + st * 0.08); turnWorld(B.chest, _lq);
            const leg = pd.limp === "L" ? B.legL : B.legR;
            _lq.setFromAxisAngle(_vRT, 0.28 * st); turnWorld(leg[1], _lq);
          }
          const aimDir = _vA.set(targetX - _vC.x, (P.y + 1.1) - _vC.y, targetZ - _vC.z).normalize();
          pd.aimW = (pd.aimW || 0) + ((aiming ? 1 : 0) - (pd.aimW || 0)) * Math.min(1, dt * 8 * (pd.aimW > .02 ? 1 : prof.ikSkip));
          if (pd.swingT > 0 && arrest && !usingTaser) {
            const sw = Math.sin((1 - pd.swingT / 0.42) * Math.PI);
            _vT.copy(_vC).addScaledVector(_vF, 0.35 + sw * 0.32).addScaledVector(_vU, 0.42 - sw * 0.58).addScaledVector(_vRT, -0.18 + sw * 0.22);
            _vPole.set(0, -1, 0).addScaledVector(_vRT, -0.8);
            ik(B.armR, _vT, _vPole, 1);
          } else if (pd.aimW > 0.02) {
            _vT.copy(_vC).addScaledVector(aimDir, 0.5).addScaledVector(_vU, 0.12).addScaledVector(_vRT, -0.04);
            _vPole.set(0, -1, 0).addScaledVector(_vRT, -0.8);
            ik(B.armR, _vT, _vPole, pd.aimW);
            if (!usingTaser) {
              _vTmp.copy(_vT).addScaledVector(_vRT, 0.05).addScaledVector(_vU, -0.03);
              _vPole.set(0, -1, 0).addScaledVector(_vRT, 0.8);
              ik(B.armL, _vTmp, _vPole, pd.aimW);
            }
          }
          wpos(B.armR[2], _vHand); wpos(B.armR[3], _vFing).sub(_vHand).normalize();
          _vDir.copy(_vFing).lerp(aimDir, pd.aimW).normalize();
          _hideCopProps(pd);
          const prop = usingTaser ? pd.taser : !lethal ? pd.baton : (pd.arm === "shotgun" ? pd.shotgun : pd.arm === "carbine" ? pd.carbine : pd.gun);
          const off = usingTaser ? 0.04 : !lethal ? 0.04 : (pd.arm === "shotgun" ? -0.12 : pd.arm === "carbine" ? -0.06 : 0.05);
          prop.position.copy(_vHand).addScaledVector(_vDir, off);
          _vLook.copy(prop.position).add(_vDir); prop.lookAt(_vLook); prop.visible = true;
          pd.muzzle.copy(prop.position).addScaledVector(_vDir, pd.arm === "shotgun" ? 0.72 : pd.arm === "carbine" ? 0.65 : 0.18);
        }
      } else if (distPlayer >= prof.ikRange) {
        _hideCopProps(pd);
        pd.muzzle.set(g.position.x, g.position.y + 1.4, g.position.z);
      }
    }
  }

  streetAt(x, z) {
    const R = this.world.roads; if (!R) return "the street";
    if (!this._streetHash) {
      const sh = this._streetHash = new SpatialHash2D(36);
      for (let eI = 0; eI < R.edges.length; eI++) {
        const e = R.edges[eI]; if (!e.name) continue;
        const pl = e.pl.pts;
        for (let i = 0; i < pl.length; i += 3) sh.insert({ x: pl[i].x, z: pl[i].z, name: e.name }, pl[i].x, pl[i].z);
      }
    }
    let best = null, bd = Infinity;
    this._streetHash.forEachNear(x, z, 60, (s) => {
      const dx = s.x - x, dz = s.z - z, d = dx * dx + dz * dz;
      if (d < bd) { bd = d; best = s.name; }
    });
    if (best) return best;
    for (let eI = 0; eI < R.edges.length; eI++) {
      const e = R.edges[eI]; if (!e.name) continue;
      const pl = e.pl.pts;
      for (let i = 0; i < pl.length; i += 3) {
        const p = pl[i], d = (p.x - x) * (p.x - x) + (p.z - z) * (p.z - z);
        if (d < bd) { bd = d; best = e.name; }
      }
    }
    return best || "the street";
  }

  _losClear(a, b, glass = true) {
    const g = this.world.grid;
    return (g.hitInto ? g.hitInto(a, b, glass, _hitRes).t : g.hit(a, b, glass).t) >= 1;
  }

  // people hear police guns too
  heard(at) { if (this.t < (this._heardT || 0)) return; this._heardT = this.t + 0.8; this.peds.alarm?.(at.x, at.z, 50); }
  carShoot(c, d) {
    const P = this.player.pos;
    _vA.set(c.x, (c.y || 0) + 1.3, c.z);
    _vB.set(P.x, P.y + 1.15, P.z);
    if (!this._losClear(_vA, _vB, true)) return;
    _vDir.set(P.x - c.x, 0, P.z - c.z).normalize(); this.heard(c);
    if (this.sfx.shot) this.sfx.shot(d, 0, source(this.world,_vA,true));
    if (this.fx) this.fx.sparks(_vTmp.copy(_vA).addScaledVector(_vDir, 0.9), 4, _vDir, 2, 0xffd080, 0.08);
    const inCar = !!this.vehicles.car, odds = this.D.aim * 0.27 * Math.max(0.15, 1 - d / 32) * (inCar ? 0.8 : 1) * (this.player.speed > 3 ? 0.6 : 1);
    if (Math.random() < odds) {
      if (inCar) {
        const v = this.vehicles.car;
        this.vehicles.hurt(v, 5);
        this.vehicles.impactCar(v, P.x - _vDir.x, P.z - _vDir.z, _vDir.x, _vDir.z, 3);
        if (Math.random() < 0.2) this.life.damage(6, { dir: _vDir.clone(), force: 0 });
      } else {
        this.life.damage(7 + this.level, { point: _vE.set(P.x, P.y + 1.2, P.z).clone(), dir: _vDir.clone(), force: 1.5, cause: "cop" });
      }
    }
  }

  shoot(pd, d, inCar) {
    const P = this.player.pos;
    const m = pd.muzzle && pd.muzzle.lengthSq() > 0 ? pd.muzzle : _vA.set(pd.h.group.position.x, pd.h.group.position.y + 1.4, pd.h.group.position.z);
    // Honest muzzle-to-player LOS check so cops never shoot through solid walls or cover
    _vB.set(P.x, P.y + 1.15, P.z);
    if (!this._losClear(m, _vB, true)) return;

    const sg = pd.arm === "shotgun", carb = pd.arm === "carbine"; this.heard(m);
    if (sg ? this.sfx.boom : this.sfx.shot) (sg ? this.sfx.boom : this.sfx.shot)(Math.hypot(m.x - P.x, m.z - P.z), 0, source(this.world,m,true));
    if (this.fx) {
      this.fx.puff(m, _vTmp.set(0, 0.3, 0), 0.25, 0.6, 0xb8b2a8, 0.3);
      this.fx.sparks(m, 3, _vTmp.set(Math.sin(pd.h.group.rotation.y), 0, Math.cos(pd.h.group.rotation.y)), 2, 0xffd080, 0.08);
    }
    if (Math.random() < 0.22) this.line(pick(SAY.shoot), pd);

    // Rockstar-style accuracy ramp: first round on fresh visual has a slight warning-miss bias, then tightens
    pd.shotsOnSight = (pd.shotsOnSight || 0) + 1;
    const ramp = pd.shotsOnSight === 1 ? 0.65 : pd.shotsOnSight === 2 ? 0.85 : 1.0;
    const baseOdds = sg ? (d < 25 ? 0.66 * (1 - d / 30) : 0.04) : carb ? 0.48 * Math.max(0.16, 1 - d / 65) : 0.42 * Math.max(0.12, 1 - d / 55);
    const odds = this.D.aim * ramp * baseOdds * (this.player.speed > 3 ? 0.55 : 1) * (inCar ? 0.65 : 1) * (pd.armHurt > 0 ? 0.48 : 1);
    const dir = _vDir.set(P.x - m.x, 0, P.z - m.z).normalize();
    if (Math.random() < odds) {
      if (inCar) { const c = this.vehicles.car; this.vehicles.hurt(c, sg ? 9 : carb ? 6 : 4); this.vehicles.impactCar(c, P.x - dir.x, P.z - dir.z, dir.x, dir.z, 3); if (Math.random() < 0.25) this.life.damage(5, { dir: dir.clone(), force: 0 }); }
      else this.life.damage(sg ? 14 + 14 * Math.max(0, 1 - d / 25) : carb ? 8 + this.level : 6 + this.level * 1.1, { point: _vE.set(P.x, P.y + 1.2, P.z).clone(), dir: dir.clone(), force: sg ? 6 * Math.max(0, 1 - d / 15) : 1.5, cause: "cop" });
    } else if (this.fx) {
      _vTmp.set(P.x + (Math.random() - 0.5) * 3, 0, P.z + (Math.random() - 0.5) * 3); _vTmp.y = this.world.heightAt(_vTmp.x, _vTmp.z);
      this.fx.puff(_vTmp, _vE.set(0, 0.6, 0), 0.25, 0.6, 0x9a948a, 0.5); this.fx.sparks(_vTmp, 4, _vU, 2, 0xffb050, 0.15);
      if (this.sfx.impact) this.sfx.impact("hard", 2 + Math.random() * 3, 0, source(this.world,_vTmp));
      this.sfx.miss?.(source(this.world,_vTmp));
    }
  }

  /* helicopter with volumetric spotlight sweep (honest LKP search when player is unseen) */
  tickHeli(dt) {
    const want = this.level >= 3, P = this.player.pos;
    if (!this.heli && want && !(this.heliWaitNext > 0)) {
      this.heli = heliModel();
      this.scene.add(this.heli);
      this.scene.add(this.heli.userData.spotlight.beam);
      this.scene.add(this.heli.userData.spotlight.spot);
      this.heli.visible = false; setSpotlightVisible(this.heli.userData.spotlight, false);
      this.heliWait = 0;
    }
    const h = this.heli;
    if (!h) {
      if (this.rWarn) { this.rWarn.classList.remove("on"); if (this.rLaser) this.rLaser.visible = false; }
      if (this.rk) this.rk.state = "idle";
      this.tickRockets(dt);
      return;
    }
    if (!h.visible || h.crash) { if (this.rWarn) { this.rWarn.classList.remove("on"); this.rLaser.visible = false; } if (this.rk) this.rk.state = "idle"; this.tickRockets(dt); }
    if (this.heliWait > 0) this.heliWait -= dt;
    if (want && !h.visible && this.heliWait <= 0) {
      h.visible = true; h.leave = false; h.crash = null; h.hp = HELI_HP; h.rotorSpeed = 28; h.rotation.set(0, 0, 0);
      setSpotlightVisible(h.userData.spotlight, true);
      const a = Math.random() * 6.28; h.position.set(P.x + Math.cos(a) * 160, 60, P.z + Math.sin(a) * 160); this.heliA = a; this.gunT = 2;
      if (this.sfx.heli && !this.heliSfx) this.heliSfx = this.sfx.heli();
    }
    if (!h.visible) return;
    if (!h.crash) { if (!want && !h.leave) h.leave = true; else if (want && h.leave && this.level > 0) h.leave = false; }   // under 3 stars it peels off
    h.userData.rotor.rotation.y += dt * (h.rotorSpeed || 28);
    if (h.crash) return this.heliFall(h, dt);
    if (h.hp < HELI_HP * 0.45 && this.fx && Math.random() < dt * this.P.heliSmokeRate) {
      this.fx.puff(_vA.copy(h.position).add(_vB.set(0, 0.6, -1)), _vC.set(0, 1.2, 0), 1.4, 1.6, h.hp < HELI_HP * 0.2 ? 0x2a2624 : 0x6a6660, 0.5);
    }

    // orbit live player when seen; sweep honestly around last + lastVel when searching
    const drift = Math.min(5, this.searchTime * 0.4);
    const fx = this.seen ? P.x : this.last.x + this.lastVel.x * drift;
    const fz = this.seen ? P.z : this.last.z + this.lastVel.z * drift;
    if (h.leave) {
      _vA.set(h.position.x + Math.cos(this.heliA) * 50, 72, h.position.z + Math.sin(this.heliA) * 50);
    } else {
      this.heliA += dt * 0.32;
      _vA.set(fx + Math.cos(this.heliA) * 34, 38, fz + Math.sin(this.heliA) * 34);
    }
    _vA.sub(h.position); const dist = _vA.length(), mv = Math.min(dist, (this.vehicles.car ? this.C.heli : 28) * dt);
    if (dist > 1e-4) {
      _vA.divideScalar(dist);
      h.position.addScaledVector(_vA, mv);
      h.rotation.y = Math.atan2(_vA.x, _vA.z);
    }
    h.rotation.z = Math.sin(this.t * 0.7) * 0.05; h.rotation.x = Math.min(0.25, dist / 200);

    // volumetric spotlight: tracks player when seen, sweeps figure-8 over LKP when unseen (throttled on low-end)
    const spRig = h.userData.spotlight;
    setSpotlightVisible(spRig, !h.leave);
    if (!h.leave && (this.perfTier < 2 || (this._frame & 1) === 0)) {
      _spOrigin.set(h.position.x, h.position.y - 1.2, h.position.z);
      const sx = this.seen ? P.x : fx + Math.sin(this.t * 0.62) * 26;
      const sz = this.seen ? P.z : fz + Math.sin(this.t * 1.24) * 18;
      _spTarget.set(sx, this.world.heightAt(sx, sz), sz);
      updateSpotlight(spRig, _spOrigin, _spTarget, this.world, 3.6);
    }

    if (this.heliSfx) this.heliSfx.set(Math.hypot(h.position.x - P.x, h.position.z - P.z), h.position.y);
    const hd = h.position.distanceTo(_vB.set(P.x, P.y + 1, P.z));
    this.rocketLock(h, dt);
    if (this.level >= 4 && this.seen && !h.leave && !(this.rk && this.rk.state === "lock") && (this.gunT -= dt) <= 0) {
      this.gunT = 1.1 + Math.random() * 0.8;
      // Honest LOS check: chopper gunner never shoots through roofs or buildings!
      if (this._losClear(_vA.set(h.position.x, h.position.y - 1.2, h.position.z), _vB, true)) {
        if (this.sfx.shot) this.sfx.shot(Math.hypot(h.position.x - P.x, h.position.z - P.z), 0, source(this.world,h.position,true));
        if (this.fx) this.fx.sparks(_vA.set(h.position.x, h.position.y - 0.8, h.position.z), 4, _vC.set(0, -1, 0), 2, 0xffd080, 0.1);
        _vDir.set(P.x - h.position.x, 0, P.z - h.position.z).normalize();
        if (Math.random() < this.D.aim * 0.24 * Math.max(0.2, 1 - hd / 95) * (this.player.speed > 3 ? 0.6 : 1)) {
          if (this.vehicles.car) this.vehicles.hurt(this.vehicles.car, 5);
          else this.life.damage(7, { point: _vE.set(P.x, P.y + 1.3, P.z).clone(), dir: _vDir.clone(), force: 1, cause: "cop" });
        } else if (this.fx) {
          _vTmp.set(P.x + (Math.random() - 0.5) * 4, 0, P.z + (Math.random() - 0.5) * 4); _vTmp.y = this.world.heightAt(_vTmp.x, _vTmp.z);
          this.fx.puff(_vTmp, _vE.set(0, 0.6, 0), 0.25, 0.6, 0x9a948a, 0.5);
        }
      }
    }
    if (h.leave && Math.hypot(h.position.x - P.x, h.position.z - P.z) > 260) {
      h.visible = false; setSpotlightVisible(spRig, false);
      if (this.heliSfx) { this.heliSfx.stop(); this.heliSfx = null; }
    }
  }

  rocketLock(h, dt) {
    const P = this.player.pos, rk = this.rk || (this.rk = { state: "idle", t: 0, cd: 6, beepT: 0, sees: false });
    if (!this.rLaser) {
      const lg = new THREE.BufferGeometry(); lg.setAttribute("position", new THREE.Float32BufferAttribute([0, 0, 0, 0, 0, 0], 3));
      this.rLaser = new THREE.Line(lg, new THREE.LineBasicMaterial({ color: 0xff2020, transparent: true, opacity: 0.85, depthWrite: false })); this.rLaser.frustumCulled = false; this.scene.add(this.rLaser);
      this.rWarn = document.createElement("div"); this.rWarn.className = "drone-warn heli"; this.rWarn.textContent = "HELICOPTER LOCKED ON"; if (this.hud.root || this.root) (this.hud.root || this.root).appendChild(this.rWarn);
    }
    const car = this.vehicles.car;
    const T = car ? _vB.set(car.x, (car.y || 0) + 0.9, car.z) : _vB.set(P.x, P.y + 1, P.z);
    // Throttle lock LOS check to every 2-3 frames for Chromebook efficiency
    if (this.perfTier === 0 || (this._frame % (this.perfTier + 1)) === 0) {
      rk.sees = this.seen && this._losClear(h.position, T, true);
    }
    const sees = rk.sees && this.seen;
    if (rk.secondT > 0) {
      rk.secondT -= dt;
      if (rk.secondT <= 0 && h.visible && !h.crash && !h.leave && this.level >= 4) { this.fireRocket(h, rk.secondTarget || T, 1); rk.secondTarget = null; }
    }
    if (rk.state === "idle") {
      rk.cd -= dt;
      if (this.level >= 4 && !h.leave && !h.crash && sees && rk.cd <= 0) { rk.state = "lock"; rk.t = 0; }
    } else if (rk.state === "lock") {
      if (!sees || h.leave || h.crash || this.level < 4) { rk.lost = (rk.lost || 0) + dt; if (rk.lost > 0.6) { rk.state = "idle"; rk.cd = 2; rk.lost = 0; } }
      else { rk.lost = 0; rk.t += dt; }
      const p = rk.t / 2.0; rk.beepT -= dt; if (rk.beepT <= 0) { rk.beepT = Math.max(0.08, 0.4 * (1 - p)); if (this.sfx.beep) this.sfx.beep(0, p > 0.7); }
      if (rk.t >= 2.0) { rk.state = "idle"; rk.cd = 7 + Math.random() * 4; this.fireRocket(h, T, 0); rk.secondT = 0.38; rk.secondTarget = T.clone(); this.line(pick(["Firing!", "Rockets away!", "Light them up!"]), this.cops[0]); }
    }
    const on = rk.state === "lock";
    this.rLaser.visible = on; this.rWarn.classList.toggle("on", on);
    if (on) { const a = this.rLaser.geometry.attributes.position; a.setXYZ(0, h.position.x, h.position.y - 1.1, h.position.z); a.setXYZ(1, T.x, T.y, T.z); a.needsUpdate = true; }
    this.tickRockets(dt);
  }

  fireRocket(h, T, k) {
    const P = this.player.pos, car = this.vehicles.car, S = sharedAssets();
    const vx = car ? (car.vx || 0) : this.player.vel.x, vz = car ? (car.vz || 0) : this.player.vel.z;
    const from = _vA.set(h.position.x + (k ? -0.9 : 0.9), h.position.y - 1.1, h.position.z), d0 = from.distanceTo(T), tHit = d0 / 48;
    const a = Math.random() * 6.28, r = (k ? 2.2 : 1.4) + Math.random() * 2.2, err = new THREE.Vector3(Math.cos(a) * r, 0, Math.sin(a) * r);
    const aim = _vC.set(T.x + vx * tHit * 0.6 + err.x, T.y, T.z + vz * tHit * 0.6 + err.z);
    const m = new THREE.Group();
    const body = new THREE.Mesh(S.rkBody, S.rkBodyMat);
    const fin = new THREE.Mesh(S.rkFin, S.rkFinMat); fin.position.z = -0.4;
    const fin2 = new THREE.Mesh(S.rkFin, S.rkFinMat); fin2.position.z = -0.4; fin2.rotation.z = Math.PI / 2;
    const flame = new THREE.Mesh(S.rkFlame, S.rkFlameMat); flame.position.z = -0.65;
    m.add(body, fin, fin2, flame); m.position.copy(from); this.scene.add(m);
    this.rockets.push({ m, v: aim.sub(from).normalize().multiplyScalar(48).clone(), t: 0, err });
    this.sfx.rocket?.(Math.hypot(from.x - P.x, from.z - P.z), 0, source(this.world,from,true));
  }

  tickRockets(dt) {
    if (!this.rockets.length) return;
    const P = this.player.pos, car = this.vehicles.car, smokeRate = this.P.rocketSmokeRate;
    const T = car ? _vB.set(car.x, (car.y || 0) + 0.9, car.z) : _vB.set(P.x, P.y + 1, P.z);
    for (let i = this.rockets.length - 1; i >= 0; i--) {
      const r = this.rockets[i], m = r.m; r.t += dt;
      if (m.position.distanceTo(T) > 14) {
        _vC.copy(T).add(r.err).sub(m.position).normalize().multiplyScalar(48);
        r.v.lerp(_vC, Math.min(1, dt * 0.5)).setLength(48);
      }
      _vA.copy(m.position); m.position.addScaledVector(r.v, dt);
      _vLook.copy(m.position).add(r.v); m.lookAt(_vLook);
      if (this.fx && Math.random() < dt * smokeRate) this.fx.puff(_vA, _vTmp.set((Math.random() - 0.5) * 0.3, 0.3, (Math.random() - 0.5) * 0.3), 0.5, 1.4, 0xb8b2a8, 0.45);
      const gy = this.world.heightAt(m.position.x, m.position.z) + 0.2, wall = !this._losClear(_vA, m.position, false);
      if (m.position.distanceTo(T) < 1.6 || m.position.y < gy || wall || r.t > 5) {
        const bx = m.position.x, by = Math.max(gy, m.position.y), bz = m.position.z;
        this.disposeObj(m, true); this.rockets.splice(i, 1);
        if (this.vehicles.blast) this.vehicles.blast(bx, by, bz, 0.9, null, 0.55);
      }
    }
  }

  heliFall(h, dt) {
    const k = h.crash, P = this.player.pos;
    h.rotorSpeed = Math.max(0, h.rotorSpeed - dt * 11);
    k.spin = Math.min(5, k.spin + dt * 2.6); h.rotation.y += k.spin * dt;
    h.rotation.z = Math.min(0.6, h.rotation.z + dt * 0.25); h.rotation.x = Math.min(0.5, h.rotation.x + dt * 0.2);
    k.vy -= 9.8 * dt * 0.75; k.vx = Math.sin(h.rotation.y) * 3; k.vz = Math.cos(h.rotation.y) * 3;
    h.position.y += k.vy * dt; h.position.x += k.vx * dt; h.position.z += k.vz * dt;
    if (this.fx && (k.smoke -= dt) <= 0) {
      k.smoke = this.perfTier >= 2 ? 0.12 : 0.05;
      this.fx.puff(h.position, _vTmp.set(0, 1.5, 0), 1.8, 2.2, 0x1e1c1a, 0.65);
      if (Math.random() < 0.4) this.fx.sparks(h.position, 5, _vTmp.set(0, -1, 0), 3, 0xff9040, 0.3);
    }
    if (this.heliSfx) this.heliSfx.set(Math.hypot(h.position.x - P.x, h.position.z - P.z), h.position.y);
    const g = this.world.heightAt(h.position.x, h.position.z);
    if (h.position.y < g + 1.1) {
      h.position.y = g + 1.1; h.rotation.z = 0.5; h.rotorSpeed = 0;
      const hx = h.position.x, hz = h.position.z;
      if (this.vehicles.blast) {
        this.vehicles.blast(hx, g + 1, hz, 1.8);
        this.pending.push({ t: 0.26, go: () => { if (this.vehicles.blast) this.vehicles.blast(hx + 1.5, g + 1, hz - 1, 1.1); } });
      }
      if (this.heliSfx) { this.heliSfx.stop(); this.heliSfx = null; }
      const ra = Math.random() * 6.283;
      if (this.wreck) {
        const o = this.wreck.h;
        this.disposeObj(o);
        if (o.userData && o.userData.spotlight) disposeSpotlight(o.userData.spotlight, this.scene);
      }
      this.wreck = { h, t: 150, vx: (k.vx || 0) * 1.4 + Math.cos(ra) * 2, vz: (k.vz || 0) * 1.4 + Math.sin(ra) * 2, vy: 3 + Math.random() * 2.5, spin: k.spin * 0.6,
        rollV: (Math.random() < 0.5 ? -1 : 1) * (2 + Math.random() * 2.5), pitchV: (Math.random() - 0.5) * 2, smokeT: 0, hitT: 0 };
      h.crash = null; this.heli = null;
      this.heliWaitNext = 30;
    }
  }

  tickWreck(dt) {
    const w = this.wreck; if (!w) return;
    const h = w.h, p = h.position, P = this.player.pos;
    w.t -= dt; w.hitT -= dt;
    if (this.fx && Math.random() < dt * (w.t > 110 ? 8 : 3)) {
      this.fx.puff(_vTmp.set(p.x + (Math.random() - 0.5) * 2, p.y + 0.8, p.z + (Math.random() - 0.5) * 2), _vE.set(0, 2.2, 0), 2, 2.5, w.t > 120 && Math.random() < 0.4 ? 0xff7a30 : 0x2a2624, 0.55);
    }
    w.vy -= 9.8 * dt; p.x += w.vx * dt; p.y += w.vy * dt; p.z += w.vz * dt;
    h.rotation.y += w.spin * dt; h.rotation.z += w.rollV * dt; h.rotation.x += w.pitchV * dt;
    const g = this.world.heightAt(p.x, p.z), sz = Math.abs(Math.sin(h.rotation.z)), rest = 1.1 * (1 - sz) + 0.95 * sz;
    if (p.y < g + rest) {
      const vin = -w.vy; p.y = g + rest;
      if (vin > 2.5) {
        if (this.fx) this.fx.sparks(_vTmp.set(p.x, g + 0.2, p.z), 16, _vE.set(w.vx, 1, w.vz).normalize(), 4, 0xffc070, 0.5);
        if (this.sfx.crash) this.sfx.crash(Math.min(1, vin / 10) / (1 + Math.hypot(p.x - P.x, p.z - P.z) / 30));
        w.rollV += (Math.random() - 0.5) * vin * 0.5;
      }
      w.vy = vin > 1.5 ? vin * 0.28 : 0;
      const sp = Math.hypot(w.vx, w.vz), dec = Math.min(sp, 5.5 * dt); if (sp > 1e-4) { w.vx -= w.vx / sp * dec; w.vz -= w.vz / sp * dec; }
      if (sp > 2.5 && this.fx && Math.random() < dt * 16) this.fx.sparks(_vTmp.set(p.x, g + 0.15, p.z), 3, _vE.set(-w.vx, 1, -w.vz).normalize(), 3, 0xffc070, 0.3);
      w.spin *= Math.exp(-2.6 * dt);
      const q = Math.PI / 2, tgt = Math.round(h.rotation.z / q) * q;
      w.rollV += (tgt - h.rotation.z) * 22 * dt; w.rollV *= Math.exp(-5 * dt);
      w.pitchV += -h.rotation.x * 16 * dt; w.pitchV *= Math.exp(-5 * dt);
    }
    _vA.copy(p); this.world.grid.resolve(_vA, 2.0, p.y - 0.6, 1.4, (o) => !!o.car);
    const mx = _vA.x - p.x, mz = _vA.z - p.z, ml = Math.hypot(mx, mz);
    if (ml > 1e-4) { const nx = mx / ml, nz = mz / ml, vn = w.vx * nx + w.vz * nz; if (vn < 0) { w.vx -= nx * vn * 1.35; w.vz -= nz * vn * 1.35; } p.x = _vA.x; p.z = _vA.z; }
    const V = this.vehicles;
    if (V && V.all) for (const c of V.all()) {
      if (c.hidden || !c.S) continue;
      const dx = p.x - c.x, dz = p.z - c.z, d = Math.hypot(dx, dz), R = 2.2 + c.S.hw * 0.9;
      if (d > R || d < 1e-3 || Math.abs((c.y || 0) - p.y) > 3) continue;
      const nx = dx / d, nz = dz / d, cvx = c.vx !== undefined ? c.vx : Math.sin(c.a) * (c.speed || 0), cvz = c.vz !== undefined ? c.vz : Math.cos(c.a) * (c.speed || 0);
      const vrel = (cvx - w.vx) * nx + (cvz - w.vz) * nz, pen = R - d;
      p.x += nx * pen * 0.6; p.z += nz * pen * 0.6;
      if (vrel > 0) {
        w.vx += nx * vrel * 0.85; w.vz += nz * vrel * 0.85; w.spin += (Math.random() - 0.5) * vrel * 0.35; if (vrel > 6) w.vy = Math.max(w.vy, vrel * 0.18);
        if (c.vx !== undefined && !c.ai) { if (V.wake && c !== V.car) V.wake(c); c.vx -= nx * vrel * 0.4; c.vz -= nz * vrel * 0.4; }
        else if (c.speed !== undefined) c.speed *= 0.5;
        if (vrel > 2.5 && w.hitT <= 0) {
          w.hitT = 0.25;
          if (V.impactCar) V.impactCar(c, c.x + nx * c.S.hw, c.z + nz * c.S.hw, -nx, -nz, Math.min(14, vrel));
          if (this.fx) this.fx.sparks(_vTmp.set(c.x + nx * (d - 1.6), p.y, c.z + nz * (d - 1.6)), 14, _vE.set(nx, 0.6, nz), 3.5, 0xffc070, 0.4);
          if (c === V.car && this.rig) this.rig.shake = Math.max(this.rig.shake || 0, Math.min(1, vrel / 12));
        }
      }
    }
    if (w.t <= 0 || Math.hypot(p.x - P.x, p.z - P.z) > 280) {
      this.disposeObj(w.h);
      if (w.h.userData && w.h.userData.spotlight) disposeSpotlight(w.h.userData.spotlight, this.scene);
      this.wreck = null;
    }
  }

  blastWreck(x, y, z, size) {
    const w = this.wreck; if (!w) return;
    const p = w.h.position, d = Math.hypot(p.x - x, p.z - z); if (d > 11 * size) return;
    const k = 1 - d / (11 * size), nx = (p.x - x) / (d || 1), nz = (p.z - z) / (d || 1);
    w.vx += nx * 11 * k; w.vz += nz * 11 * k; w.vy = Math.max(w.vy, 3 + 7 * k);
    w.rollV += (Math.random() - 0.5) * 8 * k; w.pitchV += (Math.random() - 0.5) * 4 * k; w.spin += (Math.random() - 0.5) * 4 * k; w.t = Math.max(w.t, 60);
  }

  snapToLane(c) {
    if (this.traffic && this.traffic.snapCop) { this.traffic.snapCop(c); return; }
    let best = null, bd = Infinity;
    for (let li = 0; li < this.traffic.lanes.length; li++) {
      const l = this.traffic.lanes[li];
      for (let i = 0; i < l.pts.length; i += 2) {
        const p = l.pts[i], d = Math.hypot(p.x - c.x, p.z - c.z);
        if (d < bd) { bd = d; best = { l, s: l.cum[i] }; }
      }
    }
    if (best) { c.w = best.l; c.s = best.s; c.next = null; c.go = false; c.wait = 0; }
  }

  // radar blips: patrols, pursuing/searching units + vision cones, heli + searchlight pool, roadblocks, witnesses (pooled zero-alloc)
  blips() {
    const out = this._blips; out.length = 0;
    const pool = this._blipPool || (this._blipPool = []);
    let idx = 0;
    const allocBlip = (x, z) => {
      let b = pool[idx];
      if (!b) b = pool[idx] = { x: 0, z: 0, patrol: false, investigate: false, witness: false, roadblock: false, cop: false, swat: false, foot: false, heli: false, state: "", cone: null, spot: null, _cone: { yaw: 0, fov: 0, range: 0, patrol: false, perim: false }, _spot: { x: 0, z: 0, r: 0 } };
      b.x = x; b.z = z;
      b.patrol = b.investigate = b.witness = b.roadblock = b.cop = b.swat = b.foot = b.heli = false;
      b.state = ""; b.cone = null; b.spot = null;
      out[idx++] = b;
      return b;
    };
    const setCone = (b, yaw, fov, range, patrol, perim) => {
      const c = b._cone;
      c.yaw = yaw; c.fov = fov; c.range = range; c.patrol = !!patrol; c.perim = !!perim;
      b.cone = c;
    };

    const showSearchCones = this.level > 0 && !this.seen;
    const curCar = this.vehicles && this.vehicles.car;
    const light = this.lightMul();
    const visMul = showSearchCones ? this.visibilityFactor(curCar) : light;
    for (let i = 0; i < this.patrols.length; i++) {
      const c = this.patrols[i];
      if (c.active && c.cop && c.patrol) {
        const b = allocBlip(c.x, c.z);
        b.patrol = true; b.investigate = !!c.investigate;
        setCone(b, c.a, 0.90, 72 * visMul, true, false);
      }
    }
    if (this.peds && this.peds.peds) {
      const ps = this.peds.peds;
      for (let i = 0; i < ps.length; i++) {
        const pd = ps[i];
        if (pd.calling && !pd.dead && pd.h && pd.h.group.visible) {
          const b = allocBlip(pd.h.group.position.x, pd.h.group.position.z);
          b.witness = true;
        }
      }
    }
    if (!this.level) { out.length = idx; return out; }
    for (let i = 0; i < this.strips.length; i++) {
      const b = allocBlip(this.strips[i].x, this.strips[i].z);
      b.roadblock = true;
    }
    for (let i = 0; i < this.units.length; i++) {
      const u = this.units[i];
      if (!u.car || !u.car.active || (!u.car.pursue && !u.perim)) continue;
      const b = allocBlip(u.car.x, u.car.z);
      b.cop = true; b.swat = !!u.swat; b.state = u.perim ? "contain" : this.seen ? "pursue" : "search";
      if (u.perim && u.parked) { setCone(b, u.car.a, 0.93, 78 * visMul, false, true); continue; }
      if (showSearchCones) setCone(b, u.car.a, 0.93, 78 * visMul, false, false);
    }
    for (let i = 0; i < this.cops.length; i++) {
      const pd = this.cops[i];
      if (!onFootAndAlert(pd)) continue;
      const b = allocBlip(pd.h.group.position.x, pd.h.group.position.z);
      b.cop = true; b.foot = true; b.swat = !!pd.swat;
      if (showSearchCones) setCone(b, pd.h.group.rotation.y, 1.07, 60 * visMul, false, false);
    }
    if (this.heli && this.heli.visible) {
      const sp = this.heli.userData.spotlight;
      const b = allocBlip(this.heli.position.x, this.heli.position.z);
      b.cop = true; b.heli = true;
      if (sp && sp.beam.visible) {
        b._spot.x = sp.hitPos.x; b._spot.z = sp.hitPos.z; b._spot.r = 9.2;
        b.spot = b._spot;
      }
    }
    out.length = idx;
    return out;
  }

  getDebugInfo() {
    let foot = 0, inCover = 0, flanking = 0, suppressing = 0;
    for (let i = 0; i < this.cops.length; i++) {
      const pd = this.cops[i];
      if (pd.active !== "foot" || pd.dead || pd.incap) continue;
      foot++;
      if (pd.inCover) inCover++;
      if (pd.intent === "flank") flanking++;
      if (pd.intent === "engage" || pd.intent === "takeCover") suppressing++;
    }
    return {
      level: this.level,
      seen: this.seen,
      carKnown: this.carKnown,
      stars: this._hudState || "",
      known: this.known,
      match: this.match,
      units: this.units.length,
      foot,
      maxFoot: this.P.maxActiveFoot,
      tokens: this.tokens ? this.tokens.activeCount(this.t) : 0,
      maxTokens: this.tokens ? this.tokens.maxTokens : 0,
      covers: this.coverReg ? this.coverReg.activeCount(this.t) : 0,
      flanking,
      suppressing,
      inCover,
      searchCells: this.grid ? this.grid.cells.length : 0,
      searchProgress: this.grid ? Math.round(this.grid.progress * 100) : 0
    };
  }
}

// (STATION is found on the nearest pavement at respawn; lanePoint is used by Life)
void lanePoint;
