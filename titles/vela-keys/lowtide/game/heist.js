import { source } from "./acoustics.js?v=dev";
/* Keys Federal: a bank you can rob whenever you like, no mission, no setup screen.

   Open 8 AM to 6 PM (tellers, the manager, a guard by the door, a guard in the back hallway, a few customers);
   after hours it's locked, with a night guard in the security office, the hallway guard, and the cameras on.

   The building: the lobby and the teller line up front; behind the tellers a wall with one locked staff door
   (snap gun it: heistmini.js). Through it, the back hallway: the vault straight across, the security office at
   the far end, the staff exit and its alarm panel between them.

   - Tellers who see you up to something (a gun out, you behind the counter or in the back, a body) pick up the
     desk phone: a second of dialling you can hear, then they report it. Cover them (aim) and they hang up; put
     them down and the call dies with them. A finished call = police on the way, and they have your description.
   - The hallway guard: the moment he sees you he goes for the alarm. Two seconds (the clock over his head) to
     put him down, or the alarm and its sirens go off.
   - The day guard by the door and the suspicion meter: staff and cameras fill it; full = the guard draws and
     radios it in if you don't put him down.
   - Loud (the alarm: the hallway guard, the day guard's radio, the night panel timing out): sirens, 3 stars,
     4 after a kill. The siren keeps wailing outside after you're gone.
   - Cameras: seen by one while you're up to something = you're on the tape. Delete it on the security office PC
     (heistmini.js). Leave without deleting it and the bank's automated alarm service reads your description
     out over the police radio a few seconds later. Shooting a camera out stops it, not what it already recorded.
   - Loot: teller drawers, and the vault carts behind the vault door: the manager's keycard (lift it, take it at
     gunpoint, or off him; 20 s time lock) or the drill (a mini-game, loud). The cash goes in a bag on your
     back (no sprinting) and only pays out when you get it home. Busted or dead with it, it's gone.
   - Under the stars (wantedhud.js): your face once a teller who saw it gets through, the camera once the bank's
     tape is on file. The tape only fits while you look the way you did on it.
   - After a job the bank stays shut for a day (shutters; the staff door still works). */
import * as THREE from "three";
import { findBones, wpos } from "./rig.js?v=dev";
import { carriedPistol } from "./weapons.js?v=dev";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import { Mini } from "./heistmini.js?v=dev";
import { HFSM } from "../lge/ai.js?v=dev";

const _gA = new THREE.Vector3(), _gB = new THREE.Vector3(), _gZ = new THREE.Vector3(0, 0, 1), _gD = new THREE.Vector3(), _up = new THREE.Vector3(0, 1, 0);
const _gF = new THREE.Vector3(), _gT = new THREE.Vector3(), _bagV = new THREE.Vector3(), _fromV = new THREE.Vector3();
const _hitRes = { t: 1, n: null, box: null };
const _qPt = { x: 0, z: 0 };

const OPEN = 8 * 60, CLOSE = 18 * 60, SHUT_MS = 48 * 60 * 1000, KEY = "lowtide_heist", RECORD_MS = 30 * 60 * 1000;
const rnd = (a, b) => a + Math.random() * (b - a), pick = (L) => L[(Math.random() * L.length) | 0];
const wrapAngle = (a) => Math.atan2(Math.sin(a), Math.cos(a));
const money = (n) => "$" + Math.round(n).toLocaleString("en-US");
const CAMS = ["CAM 01 LOBBY EAST", "CAM 02 LOBBY WEST", "CAM 03 TELLER LINE", "CAM 04 STAFF HALLWAY", "CAM 05 VAULT", "CAM 06 SECURITY OFFICE"];
const SAY = {
  guard: ["Security! Drop the weapon!", "Hey! Hands where I can see them!", "Don't you move!"],
  guardUp: ["Okay, okay! I'm not paid enough for this!", "Easy! I'm putting it down!"],
  guardCheck: ["Hey... what was that noise?", "Security! Who's back there?", "Hold on, let me check that..."],
  body: ["Oh my God—someone's down!", "Security! We've got a body!", "Call 911, somebody's hurt!"],
  hall: ["Hey! You can't be back here!", "Who the hell are you?", "Intruder! Hitting the alarm!"],
  manager: ["Please! Take the card, take it! The vault's in the back!", "The keycard, here, just don't shoot!"],
  teller: ["Please don't hurt anyone!", "Okay, okay, I'm not moving!", "I have kids, please!"],
  hangup: ["Okay! I'm hanging up, I'm hanging up!", "It's down! The phone's down!"],
  call: ["Police? Keys Federal, we're being robbed!", "Nine one one? There's a robbery at Keys Federal!", "Yes, police, someone's robbing the bank, please hurry!"],
  customer: ["Oh my God!", "Everybody down!", "Please, please..."]
};
// the colours the alarm company's voice can name
const NAMES = [["black", 20, 20, 22], ["white", 235, 235, 230], ["grey", 128, 128, 128], ["red", 190, 40, 40], ["orange", 220, 120, 40], ["yellow", 225, 200, 60],
  ["green", 60, 130, 70], ["blue", 50, 90, 170], ["navy", 30, 40, 80], ["brown", 110, 70, 40], ["tan", 200, 170, 120], ["pink", 230, 130, 170], ["purple", 120, 60, 140]];
function colourName(hex) {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex || ""); if (!m) return null;
  const n = parseInt(m[1], 16), r = n >> 16, g = (n >> 8) & 255, b = n & 255;
  let best = null, bd = Infinity;
  for (const [k, R, G, B] of NAMES) { const d = (r - R) ** 2 + (g - G) ** 2 + (b - B) ** 2; if (d < bd) { bd = d; best = k; } }
  return best;
}

function load() { try { return JSON.parse(localStorage.getItem(KEY) || "{}") || {}; } catch (e) { return {}; } }
const livePd = (pd) => !pd.dead && !pd.incap && !(pd.down > 0);

// Create HFSM for bank security guards (post -> investigate -> alarm -> combat -> surrender)
function makeGuardFsm(heist, pd) {
  const stopMove = () => { pd.bankMoving = false; pd.bankPath = null; pd.bankPi = 0; };
  const fsm = new HFSM({
    post: {
      enter: () => { stopMove(); pd.bankControl = false; }
    },
    investigate: {
      enter: () => { pd.bankControl = true; pd.bankRepathT = 0; pd.bankLookT = 0; },
      update: (ctx, dt) => { heist.stepGuardInvestigate(pd, dt); },
      exit: () => { stopMove(); }
    },
    alarm: {
      enter: () => { pd.bankControl = true; pd.bankRepathT = 0; },
      update: (ctx, dt) => { heist.stepHallAlarm(pd, dt); },
      exit: () => { stopMove(); }
    },
    combat: {
      enter: () => { pd.bankControl = true; pd.bankRepathT = 0; pd.bankCoverT = 0; },
      update: (ctx, dt) => { heist.stepGuardCombat(pd, dt); },
      exit: () => { stopMove(); }
    },
    surrender: {
      enter: () => { stopMove(); pd.bankControl = false; pd.armed = false; pd.surrender = true; }
    }
  }, "post");
  fsm.enter(pd, "post");
  return fsm;
}

// the parts of one thing that never move against each other, as one vertex-coloured mesh: [geometry, colour] each
function piece(mat, parts) {
  const list = parts.map(([geo, hex]) => {
    const g = geo.index ? geo.toNonIndexed() : geo; if (g !== geo) geo.dispose();
    const n = g.attributes.position.count, a = new Float32Array(n * 3), c = new THREE.Color(hex); for (let i = 0; i < n; i++) c.toArray(a, i * 3);
    g.deleteAttribute("uv"); g.setAttribute("color", new THREE.BufferAttribute(a, 3)); return g;
  });
  const geo = mergeGeometries(list); for (const g of list) g.dispose(); return new THREE.Mesh(geo, mat);
}
const _gone = new THREE.Matrix4().makeScale(0, 0, 0);
export class Heist {
  constructor(o) {
    Object.assign(this, o);   // interiors, police, player, hud, sfx, voice, scene, world, arsenal, life, getClock(), say(text, pd), root
    this.st = load();
    this.bag = 0; this.keycard = false; this.job = null; this.room = null; this.leftAt = -1e9;
    this.mask = { on: false, offT: 0 };
    this.hold = null; this.dt = 0; this.cold = null; this.mini = null; this.call = null; this.outAlarm = null;
    this._B = null; this._BModel = null;
    this._targets = []; this._targetPool = [];
    this.ui();
    this.maskMesh = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.27, 0.24), new THREE.MeshLambertMaterial({ color: 0x1a1a1e }));
    this.maskMesh.visible = false; this.scene.add(this.maskMesh);
    this.bagMesh = this.makeBag(); this.bagMesh.visible = false; this.scene.add(this.bagMesh);
  }
  save() { try { localStorage.setItem(KEY, JSON.stringify({ hitAt: this.st.hitAt || 0, hits: this.st.hits || 0, mask: !!this.st.mask })); } catch (e) { /* */ } }
  get hasMask() { return !!this.st.mask; }
  buyMask() { this.st.mask = true; this.save(); }
  shut() { return !!this.st.hitAt && Date.now() - this.st.hitAt < SHUT_MS; }
  closedText() { return this.shut() ? "Keys Federal: shuttered after the robbery" : "Keys Federal: closed, opens 8 AM"; }
  isOpen() { const m = this.getClock ? this.getClock() : 12 * 60; return m >= OPEN && m < CLOSE && !this.shut(); }
  hot() { return this.bag > 0 || this.mask.on || performance.now() - this.leftAt < 60000; }

  playerBones(mdl) {
    if (!mdl) return null;
    if (this._BModel !== mdl) { this._BModel = mdl; this._B = findBones(mdl); }
    return this._B;
  }

  /* ---------- the cash bag: a black duffel slung on your back, fuller the more is in it ---------- */
  makeBag() {
    const g = new THREE.Group(), cloth = 0x15171c, trim = 0x3a3e46;
    g.add(piece(new THREE.MeshLambertMaterial({ vertexColors: true }), [
      [new THREE.CylinderGeometry(0.14, 0.14, 0.5, 8).rotateZ(Math.PI / 2), cloth],
      ...[-0.255, 0.255].map((x) => [new THREE.CylinderGeometry(0.145, 0.145, 0.02, 8).rotateZ(Math.PI / 2).translate(x, 0, 0), trim]),
      [new THREE.BoxGeometry(0.42, 0.015, 0.03).translate(0, 0.135, 0.03), trim],
      [new THREE.TorusGeometry(0.08, 0.012, 4, 10, Math.PI).translate(0, 0.14, 0.02), trim]]));
    const cash = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.05, 0.07), new THREE.MeshLambertMaterial({ color: 0x6a9a5a })); cash.position.set(-0.1, 0.13, 0.0); g.add(cash);
    g.userData.cash = cash;
    return g;
  }
  poseBag() {
    const m = this.bagMesh, mdl = this.player && this.player.model;
    const on = !!(this.bag > 0 || (this.interiors.grab && this.interiors.grab.bank)) && mdl && mdl.visible;
    m.visible = !!on; if (!on) return;
    const B = this.playerBones(mdl);
    if (!B || !B.chest) { m.visible = false; return; }
    const yaw = this.player.yaw, fx = Math.sin(yaw), fz = Math.cos(yaw);
    wpos(B.chest, _gA);
    const k = 0.75 + Math.min(0.4, this.bag / 30000);
    m.position.set(_gA.x - fx * (0.13 + 0.14 * k), _gA.y - 0.3, _gA.z - fz * (0.13 + 0.14 * k));
    m.rotation.set(0, yaw, -0.12);
    m.scale.set(1, k, k); m.userData.cash.visible = this.bag > 0;
  }

  /* ---------- the on-screen meter ---------- */
  ui() {
    const el = this.el = document.createElement("div");
    el.style.cssText = "position:fixed;left:50%;top:64px;transform:translateX(-50%);min-width:230px;padding:7px 12px 9px;background:rgba(10,14,22,.82);border:1px solid rgba(255,255,255,.2);color:#f7f2ea;font:700 12px/1.25 Archivo,sans-serif;letter-spacing:.08em;text-transform:uppercase;pointer-events:none;z-index:18;display:none;text-align:center";
    el.innerHTML = '<div class="hz-t"></div><div style="height:6px;margin-top:6px;background:rgba(255,255,255,.14)"><i style="display:block;height:100%;width:0;background:#ffd23a"></i></div><div class="hz-s" style="margin-top:5px;font-weight:600;color:#cfd6e0"></div>';
    this.elT = el.querySelector(".hz-t"); this.elBar = el.querySelector("i"); this.elS = el.querySelector(".hz-s");
    (this.root || document.body).appendChild(el);
    // the guard alarm / radio clock, over his head
    this.timerEl = document.createElement("div"); this.timerEl.className = "htimer";
    (this.root || document.body).appendChild(this.timerEl);
  }
  showUI(title, k, sub, col) {
    if (!title) { if (this.uiOn) { this.el.style.display = "none"; this.uiOn = false; } return; }
    if (!this.uiOn) { this.el.style.display = "block"; this.uiOn = true; }
    if (this._t !== title) this.elT.textContent = this._t = title;
    if (this._s !== sub) this.elS.textContent = this._s = sub || "";
    this.elBar.parentElement.style.display = k == null ? "none" : "block";
    if (k != null) { this.elBar.style.width = Math.round(Math.max(0, Math.min(1, k)) * 100) + "%"; this.elBar.style.background = col || "#ffd23a"; }
  }
  showTimer(pd, t) {
    const el = this.timerEl, cam = this.interiors.camera;
    if (!pd || !cam) { if (this.timerOn) { el.style.display = "none"; this.timerOn = false; } return; }
    const g = pd.h.group.position, v = _gB.set(g.x, 2.25, g.z).project(cam);
    if (v.z > 1 || Math.abs(v.x) > 1.1 || Math.abs(v.y) > 1.1) { if (this.timerOn) { el.style.display = "none"; this.timerOn = false; } return; }
    if (!this.timerOn) { el.style.display = "block"; this.timerOn = true; }
    el.style.transform = `translate(${((v.x + 1) / 2 * innerWidth - 24).toFixed(0)}px, ${((1 - v.y) / 2 * innerHeight - 14).toFixed(0)}px)`;
    const s = Math.max(0, t).toFixed(1); if (el.textContent !== s) el.textContent = s;
  }

  /* ---------- in and out ---------- */
  onEnter(I) {
    if (I && I.e && I.e.home && this.bag > 0) {   // home with the bag: now it's money
      const n = this.bag; this.bag = 0; if (this.player) this.player.bag = false;
      this.hud.addCash(n); this.hud.subtitle("Stashed the bag at home: +" + money(n), { priority: true });
      if (this.sfx.cash) this.sfx.cash();
    }
  }
  rebuildCastCache(R) {
    R.ppl.length = 0; R.tellers.length = 0; R.guards.length = 0; R.hallguards.length = 0; R.managers.length = 0;
    const all = this.interiors.people;
    R.castN = all.length;
    for (let i = 0; i < all.length; i++) {
      const pd = all[i];
      if (pd.breachCop) continue;
      R.ppl.push(pd);
      if (pd.bankRole === "teller") R.tellers.push(pd);
      else if (pd.bankRole === "guard") R.guards.push(pd);
      else if (pd.bankRole === "hallguard") R.hallguards.push(pd);
      else if (pd.bankRole === "manager") R.managers.push(pd);
    }
  }
  entered(I) {
    const SB = I.bank; if (!SB) return;
    const ox = I.ox, oz = I.oz, W = (x, z, y = 0) => new THREE.Vector3(ox + x, y, oz + z);
    const night = !this.isOpen(), H = SB.hall, hdx = (H.door[0] + H.door[1]) / 2;
    const R = this.room = {
      I, night, meter: 0, cams: [], drawers: SB.drawers.map(([x, z]) => ({ p: W(x, z, 1.1), cash: night ? 0 : Math.round(rnd(300, 700)), taken: false, stacks: [] })),
      carts: SB.carts.map(([x, z]) => ({ p: W(x, z, 0.6), cash: Math.round(rnd(3000, 7000)), taken: false, stacks: [] })),
      vault: { state: "shut", t: 0, open: 0, pad: W(SB.vault.pad[0], SB.vault.pad[1], 1.3) },
      door: { state: "locked", open: 0, shakeT: 0, out: W(hdx, H.z0 - 0.55, 1.0), inn: W(hdx, H.z1 + 0.55, 1.0) },
      desk: W(SB.sec.desk[0], SB.sec.desk[1] - 0.4, 1.0), back: W(SB.back[0], SB.back[1], 1.0), panel: W(SB.panel[0], SB.panel[1], 1.3),
      feedCut: false, wiped: false, panelT: 0, meshes: [], seenBy: null, shotsSeen: I.lastCrimeT || 0,
      ppl: [], tellers: [], guards: [], hallguards: [], managers: [], castN: -1
    };
    const lit = new THREE.MeshLambertMaterial({ vertexColors: true }), steel = 0x8a9098, dark = 0x3a3e44;
    // the vault door: a live steel slab in the gap, solid until it swings
    const gw = SB.vault.g1 - SB.vault.g0;
    const vg = piece(lit, [[new THREE.BoxGeometry(gw, 2.38, 0.34).translate(gw / 2, 1.19, 0.15), steel],
      [new THREE.TorusGeometry(0.32, 0.05, 6, 12).translate(gw / 2, 1.25, -0.04), dark],
      ...[0.5, 2.0].map((y) => [new THREE.BoxGeometry(0.12, 0.3, 0.12).translate(0.02, y, 0.15), dark])]);
    vg.position.set(ox + SB.vault.g0, 0, oz + SB.vault.z - 0.02);
    this.scene.add(vg); R.meshes.push(vg); R.vault.g = vg;
    R.vault.solid = this.world.grid.box(ox + SB.vault.g0, oz + SB.vault.z, ox + SB.vault.g1, oz + SB.vault.z + 0.3, 2.6);
    // the staff door: a steel-faced door with a push bar on the hall side and a lock on ours, hinged on the left
    const dw = H.door[1] - H.door[0] - 0.02;
    const dg = piece(lit, [[new THREE.BoxGeometry(dw, 2.22, 0.05).translate(dw / 2, 1.11, 0), 0x6a6e74],
      [new THREE.BoxGeometry(0.08, 0.14, 0.04).translate(dw - 0.14, 1.05, -0.045), dark],
      [new THREE.BoxGeometry(dw - 0.3, 0.06, 0.06).translate(dw / 2, 1.0, 0.06), 0xb8b8bc]]);
    dg.position.set(ox + H.door[0] + 0.01, 0, oz + (H.z0 + H.z1) / 2);
    this.scene.add(dg); R.meshes.push(dg); R.door.g = dg;
    R.door.solid = this.world.grid.box(ox + H.door[0], oz + H.z0, ox + H.door[1], oz + H.z1, 2.4);
    // the cash: bundles on the carts and a stack in each drawer, live so a grab empties them. All one instanced draw;
    // each stack is still its own thing to the grab (a position, and a visible that shrinks it away)
    const bills = [0x5f8a52, 0x6a9a5a, 0x7aa86a], tint = new THREE.Color();
    const cash = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshLambertMaterial(), R.carts.length * 3 + R.drawers.length * 2);
    let n = 0;
    const stack = (sx, sy, sz, x, y, z, hex) => {
      const i = n++, m = new THREE.Matrix4().makeScale(sx, sy, sz).setPosition(x, y, z); let shown = true;
      cash.setMatrixAt(i, m); cash.setColorAt(i, tint.set(hex));
      return { position: new THREE.Vector3(x, y, z), get visible() { return shown; }, set visible(v) { shown = v; cash.setMatrixAt(i, v ? m : _gone); cash.instanceMatrix.needsUpdate = true; } };
    };
    for (const c of R.carts) for (let k = 0; k < 3; k++) c.stacks.push(stack(0.76, 0.16, 0.52, c.p.x, 0.29 + k * 0.17, c.p.z, bills[k]));
    for (const dw2 of R.drawers) if (dw2.cash > 0) for (let k = 0; k < 2; k++) dw2.stacks.push(stack(0.16, 0.03, 0.08, dw2.p.x - 0.09 + k * 0.18, 1.15, dw2.p.z - 0.05, bills[k + 1]));
    cash.count = n; this.scene.add(cash); R.meshes.push(cash);
    // the cameras: a box and a lens on a short arm, a red light when they're live. Every body in one draw, every light in another
    const bodies = new THREE.InstancedMesh(piece(lit, [[new THREE.BoxGeometry(0.16, 0.14, 0.32).translate(0, 0, 0.1), 0xd8d8dc],
      [new THREE.CylinderGeometry(0.05, 0.05, 0.06, 8).rotateX(Math.PI / 2).translate(0, 0, 0.28), dark]]).geometry, lit, SB.cams.length);
    const leds = new THREE.InstancedMesh(new THREE.BoxGeometry(0.03, 0.03, 0.02).translate(0.05, 0.05, 0.27), new THREE.MeshBasicMaterial(), SB.cams.length);
    this.scene.add(bodies, leds); R.meshes.push(bodies, leds);
    const at = new THREE.Object3D(), place = (i) => { at.updateMatrix(); bodies.setMatrixAt(i, at.matrix); leds.setMatrixAt(i, at.matrix); bodies.instanceMatrix.needsUpdate = leds.instanceMatrix.needsUpdate = true; };
    SB.cams.forEach(([x, y, z, yaw], i) => {
      const aim = (tip) => { at.position.set(ox + x, y, oz + z); at.rotation.set(tip, yaw, 0, "YXZ"); place(i); };
      const light = (hex) => { leds.setColorAt(i, tint.set(hex)); leds.instanceColor.needsUpdate = true; };
      aim(0.42); light(0xff2a2a);
      R.cams.push({ dark: () => light(0x302020), drop: () => aim(1.2), p: at.position.clone(), yaw, alive: true, name: CAMS[i] || "CAM " + (i + 1) });
    });
    // after hours, in by the staff exit: you start at the back, and the alarm panel's counting down
    if (this.entryBack) {
      this.entryBack = false;
      const P = this.player; P.pos.set(R.back.x, 0, R.back.z - 1.7); P.yaw = Math.PI; if (this.interiors.rig) this.interiors.rig.yaw = 0;
      this.startJob();
      R.panelT = 15; this.hud.subtitle("The alarm panel's beeping. Bypass it before it trips.", { priority: true });
    }
    this.rebuildCastCache(R);
    for (const pd of R.guards) {
      if (night) { const g = SB.sec; pd.h.group.position.set(ox + g.desk[0] - 1.0, 0, oz + g.desk[1] - 0.6); pd.h.group.rotation.y = 0; }
      pd.bankHome = { x: pd.h.group.position.x, z: pd.h.group.position.z, yaw: pd.h.group.rotation.y };
      pd.bankFsm = makeGuardFsm(this, pd);
    }
    for (const pd of R.hallguards) {
      pd.bankHome = { x: pd.h.group.position.x, z: pd.h.group.position.z, yaw: pd.h.group.rotation.y };
      pd.bankFsm = makeGuardFsm(this, pd);
    }
  }
  startJob() { if (!this.job) this.job = { seen: false, loud: false, called: false, onCam: false, faceSeen: false, camDesc: null, loot: 0, killed: false }; }
  clearRoom() {
    const R = this.room; if (!R) return;
    if (this.mini) { const m = this.mini; this.mini = null; m.done = null; m.finish(false); }
    if (this.interiors.grab && this.interiors.grab.bank) this.interiors.grab = null;
    const disposedMats = new Set();
    for (const m of R.meshes) {
      this.scene.remove(m);
      m.traverse((o) => {
        if (o.isInstancedMesh) o.dispose();
        if (o.geometry && !(o.geometry.userData && o.geometry.userData.shared)) o.geometry.dispose();
        const ms = o.material ? (Array.isArray(o.material) ? o.material : [o.material]) : [];
        for (const mt of ms) if (mt && !disposedMats.has(mt) && !(mt.userData && mt.userData.shared)) { disposedMats.add(mt); mt.dispose(); }
      });
    }
    if (R.vault.solid) this.world.grid.remove(R.vault.solid);
    if (R.door.solid) this.world.grid.remove(R.door.solid);
    for (const pd of this.interiors.people) {
      if (pd.bankDial) this.hangUp(pd, false);
      pd.bankFsm = null; pd.bankControl = false; pd.bankMoving = false; pd.bankPath = null; pd.bankInvest = null; pd.hasFired = false;
    }
    if (this.job) { this.job.loud = this.job.loud || !!R.I.alarmActive; this.job.wiped = R.wiped; }
    this.room = null; this.hold = null; this.showUI(null); this.showTimer(null);
  }
  left(out) {
    const J = this.job; this.job = null; this.keycard = false;
    if (!J) return;
    this.leftAt = performance.now();
    const P = this.police, at = { x: out.x, z: out.z };
    if (J.loot > 0) { this.st.hitAt = Date.now(); this.st.hits = (this.st.hits || 0) + 1; this.save(); }
    // the alarm keeps wailing out here
    if (J.loud && this.sfx.bankAlarm) { const e = this.bankDoor(); this.outAlarm = { s: this.sfx.bankAlarm(), t: 120, x: e ? e.x : at.x, z: e ? e.z : at.z }; }
    // on tape and the tape's still there: the alarm company calls it in with the recorded description
    if (J.onCam && !J.wiped && (J.loot > 0 || J.seen || J.loud || J.called || J.killed)) {
      this.call = { t: rnd(4, 6.5), at, camDesc: J.camDesc || this.describe(), faceSeen: !!J.faceSeen, tape: P && { outfit: P.outfit?.(), face: J.faceSeen ? P.face?.() : "" } };
    }
    if (!P) return;
    if (P.level > 0 || J.loud) { if (J.killed && P.level < 4) P.setLevel(4); return; }   // already coming
    if (J.called) return;
    if (!this.call && (J.loot > 0 || J.seen)) this.cold = { t: rnd(120, 240), at };
  }
  // what the alarm company's voice says about you
  describe() {
    let c = null; try { c = JSON.parse(localStorage.getItem("lowtide_character") || "null"); } catch (e) { /* */ }
    c = c || {};
    const who = c.sex != null && c.sex < 0.5 ? "female" : "male", top = colourName(c.topColor), legs = colourName(c.pantsColor), hair = colourName(c.hairColor);
    const bits = [who];
    if (this.mask.on) bits.push("wearing a black mask");
    else if (hair) bits.push(hair + " hair");
    if (top) bits.push(top + " top");
    if (legs) bits.push(legs + " trousers");
    if (this.bag > 0) bits.push("carrying a black duffel bag");
    return bits.join(", ");
  }
  bankCall() {
    const c = this.call; this.call = null;
    const P = this.police, d = (c && c.camDesc) || this.describe(), faceSeen = !!(c && c.faceSeen);
    const text = "Automated alert from Keys Federal security. Robbery recorded on camera at Keys Federal, Ashby Boulevard. Suspect, " + d + ". Footage on file.";
    const show = () => this.hud.subtitle("Police radio · Keys Federal automated alert: robbery on camera. Suspect " + d + ".", { priority: true });
    if (this.voice && this.voice.speakRobot) this.voice.speakRobot(text, { onPlay: show }); else show();
    if (!P) return;
    if (faceSeen) P.knowFace(RECORD_MS);
    P.onTape(RECORD_MS, c && c.tape);
    if (P.level === 0) P.silentAlarm(c.at, () => P.faceKnown || !!(this.mask && this.mask.on) || this.bag > 0);
    this.cold = null;
  }

  /* ---------- inside: who sees what ---------- */
  zoneOf(P) {   // "lobby" | "staff" | "hall" | "vault" | "office" | "back"
    const I = this.room.I, SB = I.bank, H = SB.hall, x = P.x - I.ox, z = P.z - I.oz;
    if (z < SB.counterZ + 0.05) return "lobby";
    if (z < H.z1) return "staff";
    if (z < H.back1) return "hall";
    if (x < SB.vault.x1) return "vault";
    if (x > SB.sec.x0) return "office";
    return "back";
  }
  gunOut() { const A = this.arsenal; return !!(A && A.weapon && !A.weapon.melee && A.aim > 0.3); }
  wrong(P) {
    const R = this.room, z = this.zoneOf(P);
    if (R.night || this.gunOut()) return 1;
    if (z !== "lobby") return 0.9;
    for (let i = 0; i < R.ppl.length; i++) {
      const pd = R.ppl[i];
      if ((pd.dead || pd.incap) && Math.hypot(pd.h.group.position.x - P.x, pd.h.group.position.z - P.z) < 6) return 0.8;
    }
    if (this.mask.on) return 0.45;
    return 0;
  }
  sees(fromX, fromY, fromZ, yaw, tx, ty, tz, range, cosHalf) {
    const dx = tx - fromX, dz = tz - fromZ, d = Math.hypot(dx, dz);
    if (d > range) return false;
    if (d > 2.2 && (Math.sin(yaw) * dx + Math.cos(yaw) * dz) / d < cosHalf) return false;
    _gF.set(fromX, fromY || 1.55, fromZ); _gT.set(tx, ty, tz);
    return this.world.grid.hitInto(_gF, _gT, false, _hitRes).t >= 0.97;
  }
  seesPd(pd, P, range = 16, cosHalf = 0.25) {
    const g = pd.h.group.position;
    return this.sees(g.x, 1.55, g.z, pd.h.group.rotation.y, P.x, 1.25, P.z, range, cosHalf);
  }
  hasLosTo(x0, y0, z0, x1, y1, z1) {
    _gF.set(x0, y0, z0); _gT.set(x1, y1, z1);
    return this.world.grid.hitInto(_gF, _gT, false, _hitRes).t >= 0.96;
  }

  /* ---------- guard HFSM movement & tactics ---------- */
  moveGuardAlong(pd, tx, tz, speed, run, dt, faceX, faceZ) {
    const R = this.room, I = R && R.I; if (!I) return false;
    const g = pd.h.group, sp = g.position;
    const dGoal = Math.hypot(tx - sp.x, tz - sp.z);
    if (dGoal < 0.35) {
      pd.bankMoving = false;
      this.animGuard(pd, dt, 0, false);
      if (faceX != null) {
        const want = Math.atan2(faceX - sp.x, faceZ - sp.z);
        g.rotation.y += wrapAngle(want - g.rotation.y) * Math.min(1, dt * 7);
        pd.faceYaw = g.rotation.y;
      }
      return true;
    }
    pd.bankRepathT = (pd.bankRepathT || 0) - dt;
    if (I.nav && (pd.bankRepathT <= 0 || !pd.bankPath)) {
      pd.bankRepathT = 0.55;
      pd.bankPath = I.nav.path(sp.x - I.ox, sp.z - I.oz, tx - I.ox, tz - I.oz);
      pd.bankPi = 1;
    }
    let wx = tx, wz = tz;
    if (pd.bankPath && pd.bankPi < pd.bankPath.length) {
      const wp = pd.bankPath[pd.bankPi];
      wx = I.ox + wp[0]; wz = I.oz + wp[1];
      if (Math.hypot(wx - sp.x, wz - sp.z) < 0.45 && pd.bankPi + 1 < pd.bankPath.length) {
        pd.bankPi++;
        const wp2 = pd.bankPath[pd.bankPi];
        wx = I.ox + wp2[0]; wz = I.oz + wp2[1];
      }
    }
    const mx = wx - sp.x, mz = wz - sp.z, md = Math.hypot(mx, mz) || 1;
    const step = Math.min(md, speed * dt);
    _qPt.x = sp.x + (mx / md) * step; _qPt.z = sp.z + (mz / md) * step;
    this.world.grid.resolve(_qPt, 0.34, 0, 1.8);
    const moved = Math.hypot(_qPt.x - sp.x, _qPt.z - sp.z);
    sp.x = _qPt.x; sp.z = _qPt.z;
    pd.bankMoving = moved > 0.004;
    const yawTo = faceX != null ? Math.atan2(faceX - sp.x, faceZ - sp.z) : Math.atan2(mx, mz);
    g.rotation.y += wrapAngle(yawTo - g.rotation.y) * Math.min(1, dt * 8);
    pd.faceYaw = g.rotation.y;
    this.animGuard(pd, dt, pd.bankMoving ? 1 : 0, run);
    return false;
  }
  animGuard(pd, dt, moveW, run) {
    if (!pd.act || !pd.mixer) return;
    pd.wW = (pd.wW ?? 0) + (moveW - (pd.wW ?? 0)) * Math.min(1, dt * 8);
    if (run && pd.act.run) {
      if (pd.act.run) { pd.act.run.setEffectiveWeight(pd.wW); pd.act.run.timeScale = 1.15; }
      if (pd.act.walk) pd.act.walk.setEffectiveWeight(0);
    } else {
      if (pd.act.walk) { pd.act.walk.setEffectiveWeight(pd.wW); pd.act.walk.timeScale = 1.15; }
      if (pd.act.run) pd.act.run.setEffectiveWeight(0);
    }
    if (pd.act.idle) pd.act.idle.setEffectiveWeight(1 - pd.wW);
    pd.mixer.update(dt);
  }
  sendInvestigate(pd, x, z, spoke) {
    if (!pd.bankFsm || pd.armed || pd.surrender || !livePd(pd)) return;
    if (!pd.bankInvest) pd.bankInvest = { x, z }; else { pd.bankInvest.x = x; pd.bankInvest.z = z; }
    pd.bankLookT = 0;
    if (pd.bankFsm.currentName !== "investigate") {
      pd.bankFsm.transition("investigate", null);
      if (spoke && this.say) this.say(pick(SAY.guardCheck), pd);
    }
  }
  stepGuardInvestigate(pd, dt) {
    const tgt = pd.bankInvest, P = this.player.pos;
    if (!tgt) { pd.bankFsm.transition("post", null); return; }
    // If guard spots player doing something wrong while investigating, escalate immediately
    if (this.wrong(P) >= 0.45 && this.seesPd(pd, P, 16, 0.2)) {
      this.startJob();
      const R = this.room;
      R.meter = Math.min(1, R.meter + dt * 0.9);
      this.moveGuardAlong(pd, pd.h.group.position.x, pd.h.group.position.z, 0, false, dt, P.x, P.z);
      if (R.meter >= 1 && !this.job.seen) this.react(R);
      return;
    }
    const arrived = this.moveGuardAlong(pd, tgt.x, tgt.z, 1.85, false, dt);
    if (arrived) {
      pd.bankLookT = (pd.bankLookT || 0) + dt;
      // Sweep head left/right checking the noise or body location
      pd.h.group.rotation.y += Math.sin(pd.bankLookT * 2.4) * dt * 1.4;
      pd.faceYaw = pd.h.group.rotation.y;
      if (pd.bankLookT > 3.8) {
        const home = pd.bankHome;
        if (home && Math.hypot(pd.h.group.position.x - home.x, pd.h.group.position.z - home.z) > 0.6) {
          pd.bankInvest.x = home.x; pd.bankInvest.z = home.z; pd.bankLookT = 0; pd.bankReturning = true;
        } else {
          pd.bankReturning = false; pd.bankInvest = null; pd.bankFsm.transition("post", null);
        }
      }
    }
  }
  stepHallAlarm(pd, dt) {
    const R = this.room, P = this.player.pos;
    if (!R || (this.job && this.job.loud)) {
      pd.bankAlert = -1;
      pd.bankFsm.transition("combat", null);
      return;
    }
    // Hallway guard sprints to the physical alarm panel along I.nav!
    const reached = this.moveGuardAlong(pd, R.panel.x, R.panel.z, 3.6, true, dt);
    if (pd.bankAlert > 0) pd.bankAlert -= dt;
    if (reached || pd.bankAlert <= 0) {
      pd.bankAlert = -1;
      this.hud.subtitle("He hit the alarm.", { priority: true });
      this.goLoud(pd);
      pd.bankFsm.transition("combat", null);
    }
    if (pd.bankAlert > 0 && !pd.bankMoving) {
      pd.h.group.rotation.y = Math.atan2(P.x - pd.h.group.position.x, P.z - pd.h.group.position.z);
      pd.faceYaw = pd.h.group.rotation.y;
    }
  }
  stepGuardCombat(pd, dt) {
    const R = this.room, P = this.player.pos, sp = pd.h.group.position;
    const dx = P.x - sp.x, dz = P.z - sp.z, d = Math.hypot(dx, dz) || 1;
    const hasLos = this.hasLosTo(sp.x, 1.45, sp.z, P.x, 1.2, P.z);
    if (pd.fireT != null && pd.fireT <= 0.15) pd.hasFired = true;
    // Day guard radioing: pauses countdown if LOS broken while repositioning
    if (pd.bankRole === "guard" && pd.radioT > 0 && this.job && !this.job.loud) {
      if (hasLos || d < 8) pd.radioT -= dt;
      if (pd.radioT <= 0) {
        if (this.say) this.say("Dispatch, armed robbery at Keys Federal!", pd);
        this.goLoud(pd);
      }
    }
    // Tactical movement: take offset cover if too exposed/close, or advance along I.nav if LOS is blocked
    pd.bankCoverT = (pd.bankCoverT || 0) - dt;
    if (!hasLos && d > 3.5) {
      this.moveGuardAlong(pd, P.x, P.z, 2.9, false, dt, null, null);
    } else if (d < 5.5 && pd.bankCoverT <= 0) {
      // Backpedal laterally toward home/cover pillar to avoid getting rushed
      const side = (pd.id || 1) & 1 ? 1 : -1;
      const cx = sp.x - (dx / d) * 2.4 + (-dz / d) * side * 1.8;
      const cz = sp.z - (dz / d) * 2.4 + (dx / d) * side * 1.8;
      pd.bankCoverPt = pd.bankCoverPt || { x: cx, z: cz };
      pd.bankCoverPt.x = cx; pd.bankCoverPt.z = cz;
      pd.bankCoverT = 2.4;
      this.moveGuardAlong(pd, cx, cz, 2.3, false, dt, P.x, P.z);
    } else if (pd.bankCoverPt && pd.bankCoverT > 0.6) {
      const done = this.moveGuardAlong(pd, pd.bankCoverPt.x, pd.bankCoverPt.z, 2.2, false, dt, P.x, P.z);
      if (done) pd.bankCoverT = 0.5;
    } else {
      pd.bankMoving = false;
      this.animGuard(pd, dt, 0, false);
      pd.h.group.rotation.y += wrapAngle(Math.atan2(dx, dz) - pd.h.group.rotation.y) * Math.min(1, dt * 8);
      pd.faceYaw = pd.h.group.rotation.y;
    }
  }

  // the guards' sidearms: on the right hip, in the hand once they draw
  guardGuns() {
    const R = this.room, P = this.player.pos;
    const list = [R.guards, R.hallguards];
    for (let li = 0; li < list.length; li++) {
      const arr = list[li];
      for (let i = 0; i < arr.length; i++) {
        const pd = arr[i];
        let G = pd.bankGun;
        if (!G) { G = pd.bankGun = carriedPistol(); G.scale.setScalar(1.3); this.scene.add(G); R.meshes.push(G); }
        const B = pd.bankB || (pd.bankB = findBones(pd.h.group));
        G.visible = !!B && pd.h.group.visible && !pd.dead;
        if (!G.visible) continue;
        if (pd.armed && !pd.surrender && !pd.incap) {
          if (!pd.bankMoving) pd.mode = "watch";
          wpos(B.armR[2], _gA); _gD.set(P.x, P.y + 1.2, P.z).sub(_gA).normalize();
          G.quaternion.setFromUnitVectors(_gZ, _gD); G.position.copy(_gA).addScaledVector(_gD, 0.05);
        } else {
          wpos(B.hips, _gA); const yaw = pd.h.group.rotation.y, rx = -Math.cos(yaw), rz = Math.sin(yaw);
          G.position.set(_gA.x + rx * 0.19, _gA.y - 0.08, _gA.z + rz * 0.19);
          G.rotation.set(Math.PI / 2, yaw, 0, "YXZ");
        }
      }
    }
  }

  /* ---------- the tellers' desk phones ---------- */
  startDial(t) {
    if (t.bankDial || (this.job && this.job.called)) return;
    t.bankDial = { t: 0, digits: 0, said: false };
    t.surrender = false;
    const ph = this.interiors.npcPhone(t);
    t.pose = (B, f, r) => {
      B.lean(0.06, 0.5);
      const ear = B.pos("head").addScaledVector(r, 0.11).addScaledVector(f, 0.05).addScaledVector(_up, 0.04);
      B.arm("R", ear, _gD.copy(r).multiplyScalar(0.85).addScaledVector(_up, -0.75).addScaledVector(f, 0.3), 1);
      B.grip("R", 0.9);
      const h = B.hand("R");
      if (ph && h) { ph.position.copy(h).addScaledVector(_up, 0.03).addScaledVector(f, 0.015); ph.rotation.set(0.18, t.h.group.rotation.y + Math.PI * 0.5, 0.12); ph.visible = true; }
    };
  }
  hangUp(t, spoke = true) {
    t.bankDial = null; t.pose = null;
    if (t.phoneMesh) t.phoneMesh.visible = false;
    if (this.voice && this.voice.cancelSpeaker) this.voice.cancelSpeaker(t);
    if (spoke && this.say && !t.dead && !t.incap) this.say(pick(SAY.hangup), t);
  }
  tickPhone(t, dt) {
    const D = t.bankDial, P = this.player.pos, g = t.h.group.position, dist = Math.hypot(g.x - P.x, g.z - P.z);
    D.t += dt;
    // about a second of dialling: 9, 1, 1
    while (D.digits < 3 && D.t >= 0.15 + D.digits * 0.38) { if (this.sfx.dial) this.sfx.dial(D.digits ? "1" : "9", dist); D.digits++; }
    if (D.t >= 1.25 && !D.said) { D.said = true; if (this.say) this.say(pick(SAY.call), t); }
    if (D.t >= 3.0) { this.hangUp(t, false); this.report(t); }
  }
  // a call got through: police on the way (face only known if unmasked)
  report(t) {
    this.startJob(); const J = this.job; if (J.called) return;
    J.called = true; J.seen = true;
    if (this.mask.on) {
      this.hud.tip("The teller got through to the police. Your mask hid your face, but they have your description.", 3500);
    } else {
      this.hud.tip("The teller got through to the police. They have your description.", 3500);
      if (this.police) this.police.knowFace(RECORD_MS);
    }
    this.interiors.callPoliceIn(J.killed ? 3 : 2, "alarm", t);
  }

  // Independent corpse discovery: live NPCs & cameras react to downed bodies even if player walked away
  scanBodies(R, dtStep) {
    let anyBody = false;
    for (let i = 0; i < R.ppl.length; i++) {
      const b = R.ppl[i];
      if (!b.dead && !b.incap) continue;
      anyBody = true;
      const bp = b.h.group.position;
      if (!R.feedCut) {
        for (let ci = 0; ci < R.cams.length; ci++) {
          const c = R.cams[ci];
          if (c.alive && this.sees(c.p.x, c.p.y - 0.2, c.p.z, c.yaw, bp.x, 0.35, bp.z, 16, 0.4)) {
            this.startJob();
            R.meter = Math.min(1, R.meter + 0.25 * dtStep);
          }
        }
      }
      for (let j = 0; j < R.ppl.length; j++) {
        const pd = R.ppl[j];
        if (!livePd(pd) || pd === b) continue;
        const gp = pd.h.group.position;
        if (!this.sees(gp.x, 1.55, gp.z, pd.h.group.rotation.y, bp.x, 0.35, bp.z, 14, 0.2)) continue;
        this.startJob();
        R.meter = Math.min(1, R.meter + 0.7 * dtStep);
        if (!b.bodySpotted) {
          b.bodySpotted = true;
          if (this.say && !pd.surrender) this.say(pick(SAY.body), pd);
        }
        if (pd.bankRole === "hallguard" && !pd.bankAlert) this.alertHall(pd);
        else if (pd.bankRole === "guard" && !pd.armed && !pd.surrender) this.sendInvestigate(pd, bp.x, bp.z, false);
        else if (pd.bankRole === "teller" && !(pd.coveredT > 0) && !pd.bankDial) this.startDial(pd);
      }
    }
    return anyBody;
  }

  tick(dt, ctx) {
    const R = this.room; if (!R) return false;
    this.dt = dt;
    const I = R.I, P = this.player.pos;
    if (R.castN !== this.interiors.people.length) this.rebuildCastCache(R);
    this.guardGuns();
    const ppl = R.ppl;
    for (let i = 0; i < ppl.length; i++) {
      const pd = ppl[i];
      if (pd.bankDial && !livePd(pd)) this.hangUp(pd, false);   // the call dies with them
    }
    const w = this.wrong(P);
    if (w && !this.job) this.startJob();
    const J = this.job;
    if (J && this.hasMask && !this.mask.on) { this.mask.on = true; this.hud.tip("Mask on.", 1500); }

    // aiming at people: hands up (LOS-verified so walls block intimidation); a teller you're covering puts the phone down
    if (ctx.aimingGun) {
      for (let i = 0; i < ppl.length; i++) {
        const pd = ppl[i];
        if (!livePd(pd) || pd.bankRole === "hallguard") continue;
        const g = pd.h.group.position, dx = g.x - P.x, dz = g.z - P.z, d = Math.hypot(dx, dz);
        if (d < 1e-4 || d > 11) continue;
        const dot = (ctx.look.x * dx + ctx.look.z * dz) / d;
        if (dot < 0.86) continue;
        if (!this.hasLosTo(P.x, 1.45, P.z, g.x, 1.35, g.z)) continue;
        // Re-intimidate a day guard up close before he fires
        if (pd.armed) {
          if (pd.bankRole === "guard" && d < 4.5 && dot > 0.92 && !pd.hasFired && (pd.radioT == null || pd.radioT > 1.0)) {
            if (pd.bankFsm) pd.bankFsm.transition("surrender", null);
            else { pd.armed = false; pd.surrender = true; }
            pd.radioT = null; pd.coveredT = 2.5;
            if (this.say) this.say(pick(SAY.guardUp), pd);
          }
          continue;
        }
        if (pd.bankDial) this.hangUp(pd);
        if (!pd.surrender) {
          pd.surrender = true;
          if (pd.bankFsm) pd.bankFsm.transition("surrender", null);
          if (this.say) this.say(pd.bankRole === "guard" ? pick(SAY.guardUp) : pd.bankRole === "teller" ? pick(SAY.teller) : pd.bankRole === "manager" ? "Okay! Okay!" : pick(SAY.customer), pd);
        }
        pd.coveredT = 2.5;
        if (pd.bankRole === "manager" && !this.keycard && (pd.handT = (pd.handT || 0) + dt) > 2.5) {
          this.keycard = true; if (this.say) this.say(pick(SAY.manager), pd); this.hud.tip("You've got the vault keycard.", 2500);
        }
      }
    }
    for (let i = 0; i < ppl.length; i++) if (ppl[i].coveredT > 0) ppl[i].coveredT -= dt;

    // the suspicion meter (5 Hz): people first, cameras, and independent corpse discovery
    if ((R.lookT = (R.lookT || 0) - dt) <= 0) {
      R.lookT = 0.2;
      let fill = 0;
      if (w) {
        for (let i = 0; i < ppl.length; i++) {
          const pd = ppl[i];
          if (!livePd(pd)) continue;
          if (this.seesPd(pd, P, R.night ? 16 : 14, 0.35)) {
            fill += 0.5;
            if (pd.bankRole === "teller" && w >= 0.8 && !(pd.coveredT > 0) && !pd.bankDial && (pd.dialWait = (pd.dialWait || 0) + 0.2) > 0.4) this.startDial(pd);
            if (pd.bankRole === "guard" && !pd.armed && !pd.surrender && R.meter > 0.35) this.sendInvestigate(pd, P.x, P.z, true);
          }
        }
        fill = Math.min(1.2, fill);
        if (!R.feedCut) {
          for (let i = 0; i < R.cams.length; i++) {
            const c = R.cams[i];
            if (c.alive && this.sees(c.p.x, c.p.y - 0.2, c.p.z, c.yaw, P.x, 1.25, P.z, 16, 0.5)) {
              fill += 0.22;
              if (J && !J.onCam) {
                J.onCam = true;
                J.camDesc = this.describe();
                this.hud.tip("You're on camera.", 1800);
              }
              if (!this.mask.on && J && !J.faceSeen) {
                J.faceSeen = true;
                J.camDesc = this.describe();
              }
            }
          }
        }
      }
      this.scanBodies(R, 0.2);
      R.meter = fill > 0 ? Math.min(1, R.meter + fill * w * 0.2) : Math.max(0, R.meter - 0.1 * 0.2);
      if (R.meter >= 1 && J && !J.seen) this.react(R);
    }
    // shots in here: everyone who heard them reacts (the alarm itself is the guards' job)
    if (I.lastCrimeT && I.lastCrimeT !== R.shotsSeen) {
      R.shotsSeen = I.lastCrimeT; this.startJob();
      if (I.crimeKind === "murder" || I.crimeKind === "copkill") this.job.killed = true;
      if (I.crimeKind === "assault") R.meter = Math.min(1, R.meter + 0.35);   // a quiet takedown: only trouble if someone sees it
      else {
        R.meter = 1; if (!this.job.seen) this.react(R);
        for (let i = 0; i < R.tellers.length; i++) {
          const t = R.tellers[i]; if (!livePd(t)) continue;
          const g = t.h.group.position;
          if (!(t.coveredT > 0) && (Math.hypot(g.x - P.x, g.z - P.z) < 9 || this.seesPd(t, P, 20, -1))) this.startDial(t);
        }
        for (let i = 0; i < R.hallguards.length; i++) {
          const g = R.hallguards[i]; if (!livePd(g)) continue;
          if (!g.bankAlert && Math.hypot(g.h.group.position.x - P.x, g.h.group.position.z - P.z) < 12) this.alertHall(g);
        }
      }
    }
    for (let i = 0; i < R.tellers.length; i++) {
      const t = R.tellers[i];
      if (livePd(t) && t.bankDial) { if (t.coveredT > 0) this.hangUp(t); else this.tickPhone(t, dt); }
    }
    // Step day/night guard HFSMs + hallway guard sprint-to-panel HFSMs
    let clock = null, clockT = 0;
    for (let i = 0; i < R.guards.length; i++) {
      const g = R.guards[i];
      if (!livePd(g)) { g.bankControl = false; g.bankMoving = false; continue; }
      if (g.bankFsm) g.bankFsm.update(g, dt);
      if (g.armed && g.radioT > 0 && this.job && !this.job.loud && !clock) { clock = g; clockT = g.radioT; }
    }
    for (let i = 0; i < R.hallguards.length; i++) {
      const g = R.hallguards[i];
      if (!livePd(g)) { g.bankControl = false; g.bankMoving = false; continue; }
      if (!g.bankAlert && this.zoneOf(P) !== "lobby" && this.seesPd(g, P, 15, 0.1)) this.alertHall(g);
      if (g.bankFsm) g.bankFsm.update(g, dt);
      if (g.bankAlert > 0) { clock = g; clockT = g.bankAlert; }
    }
    this.showTimer(clock, clock ? clockT : 0);
    this.copsAtDoors(dt);
    // the vault's time lock / the swing
    const V = R.vault;
    if (V.state === "timelock" && (V.t -= dt) <= 0) this.openVault();
    if (V.state === "open" && V.open < 1) { V.open = Math.min(1, V.open + dt * 0.6); V.g.rotation.y = -V.open * 1.7; }
    const D = R.door;
    if (D.shakeT > 0) { D.shakeT -= dt; if (D.shakeT <= 0 && D.g && D.state === "locked") D.g.rotation.y = 0; }
    if (D.state === "open" && D.open < 1) { D.open = Math.min(1, D.open + dt * 2.2); D.g.rotation.y = -D.open * 1.5; }
    // after hours: the panel by the staff exit
    if (R.panelT > 0 && (R.panelT -= dt) <= 0) { this.hud.subtitle("The panel tripped. The alarm's going.", { priority: true }); this.goLoud(null); }
    // the HUD: the meter while it matters, the clocks when they run
    const sub = V.state === "timelock" ? "Vault time lock 0:" + String(Math.ceil(V.t)).padStart(2, "0") : R.panelT > 0 ? "Alarm panel 0:" + String(Math.ceil(R.panelT)).padStart(2, "0") : this.bag ? "Bag: " + money(this.bag) : R.wiped ? "Footage: deleted" : J && J.onCam ? "On camera: delete the footage" : "";
    if (J || R.meter > 0.02) this.showUI(J && J.loud ? "Alarm" : J && J.called ? "Police called" : J && J.seen ? "Spotted" : "Suspicion", J && (J.loud || J.called) ? 1 : R.meter, sub, J && (J.loud || J.called) ? "#ff4a3a" : R.meter > 0.66 ? "#ff8a3a" : "#ffd23a");
    else this.showUI(null);
    let anySur = false;
    for (let i = 0; i < ppl.length; i++) if (ppl[i].surrender) { anySur = true; break; }
    this.panic = !!(J && (J.seen || J.loud || anySur));
    return this.panic;
  }
  // the breach team at a locked interior door (the staff door): one of them puts it in. A shout, a couple of
  // seconds of kicking, then it bursts open (from either side: you can't lock yourself in the back)
  copsAtDoors(dt) {
    const R = this.room, D = R && R.door; if (!D || D.state !== "locked") return;
    const bc = this.interiors.breachCops;
    let at = null;
    if (bc) {
      for (let i = 0; i < bc.length; i++) {
        const c = bc[i]; if (!livePd(c)) continue;
        const g = c.h.group.position;
        if (Math.hypot(g.x - D.out.x, g.z - D.out.z) < 1.3 || Math.hypot(g.x - D.inn.x, g.z - D.inn.z) < 1.3) { at = c; break; }
      }
    }
    if (!at) { if (D.kickT > 0) D.kickT = Math.max(0, D.kickT - dt); return; }
    if (!D.kickT) { D.kickT = 0.001; D.kicks = 0; if (this.say) this.say(pick(["Locked door! Breaching!", "Door's locked, kick it in!", "Breaching the door!"]), at); }
    D.kickT += dt;
    const P = this.player.pos, dist = Math.hypot(P.x - D.out.x, P.z - D.out.z);
    if (D.kickT > 0.5 + D.kicks * 0.6 && D.kicks < 3) {   // the kicks: a thud, the frame shaking
      D.kicks++;
      if (this.sfx.door) this.sfx.door("kick", source(this.world, D.g.getWorldPosition(new THREE.Vector3())));
      D.g.rotation.y = -0.05; D.shakeT = 0.09;
      if (window.LT_PAD && window.LT_PAD.tap && dist < 10) try { window.LT_PAD.tap({ f: 45, a: 0.5 * (1 - dist / 10), dur: 0.12, type: "noise" }); } catch (e) { /* */ }
    }
    if (D.kickT >= 2.3) {
      this.openDoor(false);
      D.open = 0.6;   // it slams open rather than swings
      if (this.sfx.door) this.sfx.door("slam", source(this.world, D.g.getWorldPosition(new THREE.Vector3())));
      this.hud.subtitle("MKPD: Door's down! Moving!", { priority: true });
    }
  }
  alertHall(g) {
    this.startJob();
    g.bankAlert = this.job.loud ? -1 : 2.6; g.armed = true; g.surrender = false; g.fireT = 2.4;
    if (g.bankFsm) g.bankFsm.transition(this.job.loud ? "combat" : "alarm", null);
    if (this.say) this.say(pick(SAY.hall), g);
  }
  react(R) {
    const J = this.job; J.seen = true;
    for (let i = 0; i < R.guards.length; i++) {
      const g = R.guards[i]; if (!livePd(g)) continue;
      if (g.surrender && g.coveredT > 0) continue;   // you got the drop on him
      g.surrender = false; g.armed = true; g.fireT = 1.8; g.radioT = 3.2; g.hasFired = false;
      if (g.bankFsm) g.bankFsm.transition("combat", null);
      if (this.say) this.say(pick(SAY.guard), g);
    }
    for (let i = 0; i < R.tellers.length; i++) {
      const t = R.tellers[i]; if (!livePd(t)) continue;
      if (!(t.coveredT > 0) && this.seesPd(t, this.player.pos, 20, -1)) this.startDial(t);
    }
    for (let i = 0; i < R.managers.length; i++) {
      const m = R.managers[i]; if (!livePd(m)) continue;
      if (!m.surrender && this.say && Math.random() < 0.5) this.say("Stay calm, everyone!", m);
    }
  }
  goLoud(caller) {
    this.startJob(); const J = this.job; if (J.loud) return;
    J.loud = true; J.seen = true;
    this.interiors.triggerBuildingAlarm("alarm", caller, J.killed ? 4 : 3);
  }
  openVault() {
    const V = this.room.vault; V.state = "open"; V.open = 0;
    if (V.solid) { this.world.grid.remove(V.solid); V.solid = null; }
    if (this.sfx.door) this.sfx.door("vault");
    this.hud.tip("The vault's open.", 2000);
  }
  openDoor(snapped) {
    const D = this.room.door; if (D.state === "open") return;
    D.state = "open"; D.open = 0; D.shakeT = 0;
    if (D.solid) { this.world.grid.remove(D.solid); D.solid = null; }
    if (this.sfx.door) this.sfx.door("house");
    if (snapped) this.hud.tip("Lock's open.", 1500);
  }

  /* ---------- the mini-games ---------- */
  play(kind, input, done, extra) {
    this.hold = null; this.showUI(null);
    this.mini = new Mini(kind, Object.assign({ input, sfx: this.sfx, root: this.root, done: (ok) => { this.mini = null; done(ok); } }, extra || {}));
    return true;
  }

  /* ---------- the cash: reach in, scoop, into the bag on your back ---------- */
  grabCash(spot, cart) {
    const I = this.interiors, P = this.player, n = spot.stacks.length, per = cart ? 0.8 : 0.6, dur = Math.max(1, n) * per + 0.3;
    const fromInto = (out) => {
      for (let i = 0; i < spot.stacks.length; i++) if (spot.stacks[i].visible) return out.copy(spot.stacks[i].position);
      return out.copy(spot.p);
    };
    I.grab = { bank: true, t: 0, dur, at: dur - 0.25, face: spot.p.clone(), n: 0,
      tgt: (g) => {
        const u = (g.t % per) / per, yaw = P.yaw;
        _bagV.set(P.pos.x - Math.sin(yaw) * 0.15 - Math.cos(yaw) * 0.25, 1.15, P.pos.z - Math.cos(yaw) * 0.15 + Math.sin(yaw) * 0.25);
        fromInto(_fromV).y += 0.08;
        return _fromV.lerp(_bagV, Math.max(0, Math.sin(Math.PI * u)) * 0.85);
      },
      step: (g) => {
        const k = Math.floor(g.t / per + 0.5);
        if (k > g.n && g.n < n) { const m = spot.stacks[g.n]; if (m) m.visible = false; g.n++; if (this.sfx.cash) this.sfx.cash(); }
      },
      fire: () => { for (const m of spot.stacks) m.visible = false; this.take(spot); } };
    spot.taken = true;
  }
  take(spot) {
    this.startJob();
    const n = spot.cash; spot.cash = 0; this.bag += n; this.job.loot += n;
    if (this.player) this.player.bag = true;
    if (this.sfx.cash) this.sfx.cash();
    this.hud.subtitle("Into the bag: +" + money(n) + " (" + money(this.bag) + " total). Get it home to get paid.");
  }

  /* ---------- prompts: E to do it, or hold E ---------- */
  holdE(key, need, input, done) {
    if (!input.down || !input.down("KeyE")) { if (this.hold && this.hold.key === key) this.hold = null; return false; }
    if (!this.hold || this.hold.key !== key) this.hold = { key, t: 0 };
    this.hold.t += Math.min(0.1, this.dt || 0.016);
    if (this.hold.t >= need) { this.hold = null; if (input.pressed) input.pressed.add("KeyE"); done(); }   // the held E is spent: it mustn't open the next prompt
    return true;
  }
  prompt(input, camera) {
    if (this.mini) { this.interiors.showPrompt(null, camera); if (input.down) this.mini.step(this.dt || 0.016); return true; }
    if (!this.room) return this.outsidePrompt(input, camera);
    if (this.interiors.grab) return null;
    const R = this.room, P = this.player.pos, I = R.I, near = (v, r = 1.3) => Math.hypot(P.x - v.x, P.z - v.z) < r;
    const show = (v, name, k) => { this.interiors.showPrompt({ x: v.x, z: v.z, seat: true, name: k != null ? name + " " + Math.round(k * 100) + "%" : name }, camera); };
    const V = R.vault, D = R.door, zone = this.zoneOf(P);
    // after hours: the alarm panel
    if (R.panelT > 0 && near(R.panel, 1.6)) {
      show(R.panel, "Bypass the alarm panel (hold E)", this.hold && this.hold.key === "panel" ? this.hold.t / 4 : null);
      return this.holdE("panel", 4, input, () => { R.panelT = 0; this.hud.tip("Panel bypassed.", 1800); });
    }
    // the staff door: snap gun it from our side, push the bar from the hallway
    if (D.state === "locked" && zone === "staff" && near(D.out, 1.2)) {
      show(D.out, "Snap gun the lock");
      if (input.hit("KeyE")) { this.startJob(); return this.play("snap", input, (ok) => { if (ok && this.room) this.openDoor(true); }); }
      return false;
    }
    if (D.state === "locked" && zone !== "staff" && zone !== "lobby" && near(D.inn, 1.2)) {
      show(D.inn, "Open the door");
      if (input.hit("KeyE")) { this.openDoor(false); return true; }
      return false;
    }
    // the vault: keycard swipe (20 s time lock), or drill the lock
    if (V.state === "shut" && near(V.pad, 1.4)) {
      if (this.keycard) { show(V.pad, "Swipe the keycard (vault)"); if (input.hit("KeyE")) { this.startJob(); V.state = "timelock"; V.t = 20; if (this.sfx.click) this.sfx.click(); return true; } return false; }
      show(V.pad, "Drill the vault lock");
      if (input.hit("KeyE")) {
        this.startJob();
        return this.play("drill", input, (ok) => { if (ok && this.room) this.openVault(); }, { loud: (k, dt) => this.drillNoise(k, dt) });
      }
      return false;
    }
    // the carts in an open vault
    for (const c of R.carts) if (!c.taken && V.state === "open" && near(c.p, 1.3)) {
      show(c.p, "Grab the cash");
      if (input.hit("KeyE")) { this.startJob(); this.grabCash(c, true); return true; }
      return false;
    }
    // teller drawers, from behind the counter
    if (zone === "staff") for (const dw of R.drawers) if (!dw.taken && dw.cash > 0 && near(dw.p, 1.1)) {
      show(dw.p, "Empty the drawer");
      if (input.hit("KeyE")) { this.startJob(); this.grabCash(dw, false); return true; }
      return false;
    }
    // the keycard: lift it from behind, or off him
    if (!this.keycard) for (let i = 0; i < R.managers.length; i++) {
      const pd = R.managers[i];
      const g = pd.h.group.position, d = Math.hypot(g.x - P.x, g.z - P.z);
      if (d > 1.3) continue;
      const down = pd.dead || pd.incap;
      const behind = Math.sin(pd.h.group.rotation.y) * (P.x - g.x) + Math.cos(pd.h.group.rotation.y) * (P.z - g.z) < 0;
      if (!down && !behind) continue;
      show(g, down ? "Take the keycard" : "Lift the keycard");
      if (input.hit("KeyE")) {
        this.keycard = true; this.startJob();
        if (!down) { R.meter = Math.min(1, R.meter + (R.meter > 0.3 ? 0.4 : 0.1)); this.hud.tip("Lifted the vault keycard.", 2200); }
        if (this.sfx.click) this.sfx.click(); return true;
      }
      return false;
    }
    // the security office PC: delete the footage
    if (!R.wiped && near(R.desk, 1.4)) {
      show(R.desk, "Delete the footage");
      if (input.hit("KeyE")) {
        this.startJob();
        return this.play("wipe", input, (ok) => { if (ok && this.room) this.wipe(); }, { cams: R.cams.map((c) => c.name) });
      }
      return false;
    }
    // out the staff exit
    if (near(R.back, 1.3)) {
      show(R.back, "Leave by the staff exit");
      if (input.hit("KeyE")) { const out = this.backOut(I.e); if (out) { this.interiors.leaveVia = out; this.interiors.cut(() => { if (this.interiors.inside) this.interiors.leave(); }); } else this.hud.tip("It won't open from here.", 1500); return true; }
      return false;
    }
    return null;
  }
  // the drill's noise: frame-rate independent, attenuated through walls, triggers guard investigation
  drillNoise(k, dt) {
    const R = this.room; if (!R || k < 0.2) return;
    const stepScale = (dt || this.dt || 0.016) * 60;
    const P = this.player.pos;
    for (let i = 0; i < R.hallguards.length; i++) {
      const g = R.hallguards[i]; if (!livePd(g)) continue;
      const gp = g.h.group.position, d = Math.hypot(gp.x - P.x, gp.z - P.z);
      const wallMul = this.hasLosTo(gp.x, 1.5, gp.z, P.x, 1.2, P.z) ? 1 : 0.72;
      if (!g.bankAlert && d < 16 * wallMul) this.alertHall(g);
    }
    for (let i = 0; i < R.guards.length; i++) {
      const g = R.guards[i]; if (!livePd(g)) continue;
      const gp = g.h.group.position, d = Math.hypot(gp.x - P.x, gp.z - P.z);
      if (d < 15) {
        const wallMul = this.hasLosTo(gp.x, 1.5, gp.z, P.x, 1.2, P.z) ? 1 : 0.45;
        R.meter = Math.min(1, R.meter + 0.01 * k * wallMul * stepScale);
        if (R.meter > 0.25 && !g.armed && !g.surrender) this.sendInvestigate(g, P.x, P.z, true);
      }
    }
  }
  wipe() {
    const R = this.room; if (!R) return;
    R.wiped = true; R.feedCut = true; for (const c of R.cams) c.dark();
    this.startJob(); this.job.onCam = false; this.job.faceSeen = false; this.job.wiped = true;
    this.hud.tip("Footage deleted. The cameras are off.", 2500);
  }

  /* ---------- outside: the staff exit, after hours ---------- */
  bankDoor() { return this.interiors.list && this.interiors.list.find((e) => e.kind === "bank"); }
  framePt(e, u, v) { const f = e.frame; return { x: f.ox + f.tx * u + f.nx * v, z: f.oz + f.tz * u + f.nz * v }; }
  // a free spot behind the building (or round the side) for the staff exit
  backOut(e) {
    if (!e || !e.frame) return null;
    if (this._back && this._back.e === e) return this._back.p;
    const W = e.u1 - e.u0, D = e.depth, tries = [[W / 2, D + 1.6], [-1.6, D - 2], [W + 1.6, D - 2], [W / 2, D + 3.2]];
    let p = null;
    for (const [u, v] of tries) {
      const q = this.framePt(e, u, v), q0 = { ...q };
      this.world.grid.resolve(q, 0.4, (this.interiors.heightAt0 ? this.interiors.heightAt0(q.x, q.z) : 0) + 0.2, 1.6);
      if (Math.hypot(q.x - q0.x, q.z - q0.z) < 0.3 && (this.interiors.heightAt0 ? this.interiors.heightAt0(q.x, q.z) : 0) > -0.3) { p = { x: q.x, z: q.z, yaw: Math.atan2(q.x - this.framePt(e, W / 2, D / 2).x, q.z - this.framePt(e, W / 2, D / 2).z) }; break; }
    }
    this._back = { e, p }; return p;
  }
  outsidePrompt(input, camera) {
    if (this.interiors.inside || this.isOpen() && !this.shut()) return null;
    const e = this.bankDoor(); if (!e) return null;
    const back = this.backOut(e); if (!back) return null;
    const P = this.player.pos, show = (v, name) => this.interiors.showPrompt({ x: v.x, z: v.z, name }, camera);
    if (Math.hypot(P.x - back.x, P.z - back.z) < 1.5) {
      if (this.police && this.police.wanted) { show(back, "Not with the cops on you"); return false; }
      show(back, "Snap gun the staff exit");
      if (input.hit("KeyE")) return this.play("snap", input, (ok) => { if (ok && !this.interiors.inside) { this.entryBack = true; this.interiors.cut(() => { if (!this.interiors.inside) this.interiors.enter(e); }); } });
      return false;
    }
    return null;
  }

  /* ---------- every frame, in or out ---------- */
  update(dt) {
    this.dt = dt;
    const L = this.life, P = this.police;
    if (this.mini && (!L || L.dead || L.busted || L.down)) { const m = this.mini; this.mini = null; m.done = null; m.finish(false); }
    if (L && (L.dead || L.busted)) {
      if (this.bag > 0) { this.hud.subtitle("The bag's gone.", { priority: true }); this.bag = 0; if (this.player) this.player.bag = false; }
      if (P && (P.faceUntil || P.footageUntil)) { P.faceUntil = 0; P.footageUntil = 0; }
      this.call = null;
    }
    if (this.cold && (this.cold.t -= dt) <= 0) { const c = this.cold; this.cold = null; if (P && P.level === 0) P.coldCase(c.at); }
    if (this.call && (this.call.t -= dt) <= 0) this.bankCall();
    // the alarm outside: loud by the door, fading down the street
    const A = this.outAlarm;
    if (A) {
      A.t -= dt;
      if (A.t <= 0 || this.interiors.inside) { A.s.stop(); this.outAlarm = null; }
      else { const pp = this.player.pos, d = Math.hypot(pp.x - A.x, pp.z - A.z); A.s.set(Math.min(1, A.t / 8) / (1 + d / 18)); }
    }
    // the mask comes off a minute after you're out (or the moment you're home)
    if (this.mask.on && !this.room) { this.mask.offT += dt; if (this.mask.offT > 60 && !(P && P.level > 0)) { this.mask.on = false; this.mask.offT = 0; } }
    else this.mask.offT = 0;
    const m = this.maskMesh, mdl = this.player && this.player.model;
    m.visible = !!(this.mask.on && mdl && mdl.visible);
    if (m.visible) {
      const B = this.playerBones(mdl);
      if (B && B.head) { wpos(B.head, m.position); m.position.y += 0.1; m.rotation.set(0, this.player.yaw, 0); }
      else m.visible = false;
    }
    this.poseBag();
    if (!this.room) {
      const home=this.interiors.home, p=this.player.pos;
      const distance=home && !this.interiors.inside ? Math.round(Math.hypot(home.x-p.x,home.z-p.z)) : null;
      const goal=distance===null ? "Return home" : distance<=3 ? "Enter home" : "Home · "+distance+" m";
      this.showUI(this.bag>0 ? money(this.bag)+" in bag" : null,null,this.bag>0 ? goal : "");
    }
  }
  // the cameras can be shot out (what they've already recorded stays on the server)
  targets() {
    const out = this._targets; out.length = 0;
    const R = this.room; if (!R) return out;
    const pool = this._targetPool;
    let n = 0;
    for (let i = 0; i < R.cams.length; i++) {
      const c = R.cams[i]; if (!c.alive) continue;
      if (!c._hit) c._hit = () => { c.alive = false; c.dark(); c.drop(); };
      let e = pool[n]; if (!e) e = pool[n] = { c: null, r: 0.28, hit: null };
      e.c = c.p; e.r = 0.28; e.hit = c._hit;
      out.push(e); n++;
    }
    return out;
  }
}
