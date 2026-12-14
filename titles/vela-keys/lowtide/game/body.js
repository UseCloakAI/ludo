/* Posing a person on top of their clips, for things the clips don't do: sitting down on a real seat and getting up
   again, reaching for things with a hand that lands where it should, leaning, looking.

   The rules that keep it clean:
   - the mixer writes the bones it animates every frame; everything here is applied after it, as a change from that
   - the bones the clips never touch are put back to their rest pose first, every frame, so nothing piles up
   - arms and legs are two-bone solves: the hand or the ankle goes to a target, the elbow or knee is pointed by a pole

   Sitting is a trajectory, not a pose. The person stands with their feet where they'll stay (in front of the seat,
   facing out), and the hips travel back and down onto the seat while the torso leans forward to keep the weight over
   the feet, the head staying level; the knees come out of the leg solve (feet planted, soles flat); a small give as
   the cushion takes the weight; the hands settle on the thighs. Standing is its own move: lean first, push off the
   thighs, hips forward and up over the feet, straighten. Seated, they breathe and shift now and then. */
import * as THREE from "three";

const TRACKED = /^(root|spine0[234]|neck01|head|clavicle_[LR]|upperarm01_[LR]|lowerarm01_[LR]|wrist_[LR]|upperleg01_[LR]|lowerleg01_[LR]|foot_[LR]|toe1-1_[LR]|finger\d-\d_[LR])$/;
const X = new THREE.Vector3(1, 0, 0), Y = new THREE.Vector3(0, 1, 0), Z = new THREE.Vector3(0, 0, 1);
const _q = new THREE.Quaternion(), _p = new THREE.Quaternion(), _pi = new THREE.Quaternion(), _a = new THREE.Vector3(), _b = new THREE.Vector3(), _c = new THREE.Vector3();

// The mixer will not write a track whose value did not change since last frame. Sitting (and the other
// poses here) move those same bones afterwards, so the next frame keeps the posed hips and legs until a
// key happens to differ, and the legs snap between the two. Dirtying both result slots makes the
// inequality check fail, so the clip is written every frame before we pose on top of it.
const _mixerUpdate = THREE.AnimationMixer.prototype.update;
THREE.AnimationMixer.prototype.update = function (dt) {
  const n = this._nActiveBindings | 0, binds = this._bindings;
  for (let i = 0; i < n; i++) {
    const pm = binds[i], e = pm.valueSize, buf = pm.buffer;
    if (buf && e) { buf[e] = NaN; buf[e * 2] = NaN; }
  }
  return _mixerUpdate.call(this, dt);
};
export const ss = (a, b, x) => { const u = Math.max(0, Math.min(1, (x - a) / (b - a))); return u * u * (3 - 2 * u); };
const bell = (a, b, x) => Math.sin(Math.PI * ss(a, b, x));

// the timings of the two moves (seconds)
export const SIT_DOWN = 1.55, STAND_UP = 1.35;

export class Body {
  static of(group, bones) {
    if (!group) return null;
    if (!group.userData.body) { const list = bones || []; if (!bones) group.traverse((o) => { if (o.isBone) list.push(o); }); group.userData.body = new Body(group, list); }
    return group.userData.body;
  }
  constructor(group, bones) {
    this.g = group; this.B = {}; this.rest = [];
    for (const b of bones) { this.B[b.name] = b; if (!TRACKED.test(b.name)) this.rest.push([b, b.quaternion.clone()]); }
    this.ok = !!(this.B.root && this.B.upperleg01_L && this.B.upperarm01_R && this.B.head);   // a body these rules fit (not the fallback model)
    // where the hips sit standing (the bind pose): sitting moves them from here, never from wherever they were last frame
    // (a mixer doesn't always rewrite the hips' position, and adding to it every frame sends them off and snaps them back)
    this.root0 = this.B.root ? this.B.root.position.clone() : null;
  }
  // before anything else each frame, after the mixer
  reset() { for (const [b, q] of this.rest) b.quaternion.copy(q); this.g.updateMatrixWorld(true); }
  get yaw() { return this.g.rotation.y; }
  dirs() { const y = this.g.rotation.y; return { f: new THREE.Vector3(Math.sin(y), 0, Math.cos(y)), r: new THREE.Vector3(-Math.cos(y), 0, Math.sin(y)) }; }
  pos(name) { const b = this.B[name]; return b ? b.getWorldPosition(new THREE.Vector3()) : null; }
  // turn a bone by ang about an axis in the person's own frame (x right, y up, z forward)
  turn(name, ax, ang) {
    const b = this.B[name]; if (!b || !ang) return;
    _a.copy(ax).applyQuaternion(this.g.quaternion).normalize();
    b.parent.updateWorldMatrix(true, false); b.parent.getWorldQuaternion(_p); _pi.copy(_p).invert(); _q.setFromAxisAngle(_a, ang);
    b.quaternion.premultiply(_p).premultiply(_q).premultiply(_pi); b.updateMatrixWorld(true);
  }
  // point a bone so the line from it to its child runs along dir (world)
  aim(bone, child, dir) {
    if (dir.lengthSq() < 1e-8) return;
    bone.updateWorldMatrix(true, true); const a = bone.getWorldPosition(_a), c = child.getWorldPosition(_b);
    const cur = c.sub(a); if (cur.lengthSq() < 1e-8) return; cur.normalize();
    _q.setFromUnitVectors(cur, _c.copy(dir).normalize());
    bone.parent.getWorldQuaternion(_p); _pi.copy(_p).invert();
    bone.quaternion.premultiply(_p).premultiply(_q).premultiply(_pi); bone.updateMatrixWorld(true);
  }
  // two bones: the end to target, the middle joint toward pole; w blends from where the clip had it
  solve(top, mid, end, target, pole, w = 1) {
    if (w <= 0.001) return;
    const A = this.B[top], M = this.B[mid], E = this.B[end]; if (!A || !M || !E) return;
    this.g.updateMatrixWorld(true);
    const S = A.getWorldPosition(new THREE.Vector3()), K = M.getWorldPosition(new THREE.Vector3()), W = E.getWorldPosition(new THREE.Vector3());
    const a = S.distanceTo(K), b = K.distanceTo(W), T = W.clone().lerp(target, Math.min(1, w));
    const d = T.clone().sub(S), c = THREE.MathUtils.clamp(d.length(), Math.abs(a - b) + 0.01, a + b - 0.003); d.normalize();
    const cosA = THREE.MathUtils.clamp((a * a + c * c - b * b) / (2 * a * c), -1, 1), sinA = Math.sqrt(1 - cosA * cosA);
    const pl = pole.clone().sub(d.clone().multiplyScalar(pole.dot(d))); if (pl.lengthSq() < 1e-6) pl.copy(this.dirs().f); pl.normalize();
    const Kd = S.clone().addScaledVector(d, a * cosA).addScaledVector(pl, a * sinA);
    this.aim(A, M, Kd.sub(S));
    const K2 = M.getWorldPosition(new THREE.Vector3()); this.aim(M, E, T.sub(K2));
  }
  arm(side, target, pole, w) { this.solve("upperarm01_" + side, "lowerarm01_" + side, "wrist_" + side, target, pole, w); }
  // an elbow pointed out to its side and a little back and down: how arms hang when hands rest on things
  armPole(side, down = 1) { const { f, r } = this.dirs(), s = side === "R" ? 1 : -1; return r.clone().multiplyScalar(s).addScaledVector(f, -0.35).add(new THREE.Vector3(0, -down, 0)); }
  // fingers closed round something (local X curls them into the palm)
  grip(side, k) { if (k <= 0) return; for (const n of [2, 3, 4, 5]) for (const j of [1, 2, 3]) { const b = this.B[`finger${n}-${j}_${side}`]; if (b) b.rotateX((j === 1 ? 0.7 : 0.9) * k); } for (const j of [2, 3]) { const t = this.B[`finger1-${j}_${side}`]; if (t) t.rotateX(0.35 * k); } }
  hand(side) { const w = this.B["wrist_" + side], m = this.B["metacarpal2_" + side] || w; const p = w.getWorldPosition(new THREE.Vector3()), q = m.getWorldPosition(new THREE.Vector3()); return p.lerp(q, 1.6); }
  mouth() { const { f } = this.dirs(); return this.pos("head").addScaledVector(f, 0.11).add(new THREE.Vector3(0, -0.035, 0)); }
  // lean the torso forward by ang (spread over the spine), the neck and head taking back some so the eyes stay level
  lean(ang, keepHead = 0.75) {
    if (!ang) return;
    this.turn("spine04", X, ang * 0.38); this.turn("spine03", X, ang * 0.34); this.turn("spine02", X, ang * 0.28);
    this.turn("neck01", X, -ang * keepHead * 0.55); this.turn("head", X, -ang * keepHead * 0.45);
  }

  /* a person put where they need to be, piece by piece (getting into a car, driving, being dragged out of one).
     o: { hip (world, where the pelvis goes), lean (rad forward, - back), twist (rad, the chest turned left +),
          feet: { L, R } world targets (planted; either may be null to leave the clip's leg), legW,
          knee: world pole for the knees (default forward and up),
          hands: { L, R } world targets, handW: { L, R } 0..1, poles: { L, R }, grip: 0..1 (or { L, R }),
          look: world point for the head (eased by lookW), tilt: head roll } */
  place(o) {
    if (!this.ok) return;
    const B = this.B, root = B.root, { f, r } = this.dirs();
    if (o.hip) {
      if (o.hipW === undefined || o.hipW >= 1) { root.parent.updateWorldMatrix(true, false); root.position.copy(root.parent.worldToLocal(_c.copy(o.hip))); }
      else { root.updateWorldMatrix(true, false); const cur = root.getWorldPosition(_b); cur.lerp(o.hip, o.hipW); root.position.copy(root.parent.worldToLocal(_c.copy(cur))); }
      this.g.updateMatrixWorld(true);
    }
    if (o.pelvis) this.turn("root", X, o.pelvis);
    if (o.twist) { this.turn("spine04", Y, o.twist * 0.3); this.turn("spine03", Y, o.twist * 0.35); this.turn("spine02", Y, o.twist * 0.35); }
    if (o.side) { this.turn("spine04", Z, o.side * 0.4); this.turn("spine02", Z, o.side * 0.6); }
    if (o.lean) this.lean(o.lean, o.keepHead ?? 0.7);
    if (o.feet) for (const s of ["L", "R"]) {
      const t = o.feet[s]; if (!t) continue;
      const pole = o.knee ? o.knee.clone() : f.clone().add(new THREE.Vector3(0, 0.35, 0)).addScaledVector(r, (s === "R" ? 1 : -1) * 0.18);
      this.solve("upperleg01_" + s, "lowerleg01_" + s, "foot_" + s, t, pole, o.legW ?? 1);
    }
    if (o.hands) for (const s of ["L", "R"]) {
      const t = o.hands[s], w = o.handW ? (o.handW[s] ?? 1) : 1; if (!t || w <= 0.001) continue;
      this.arm(s, t, o.poles && o.poles[s] ? o.poles[s] : this.armPole(s, 0.7), w);
      const gk = typeof o.grip === "number" ? o.grip : o.grip ? o.grip[s] || 0 : 0; if (gk) this.grip(s, gk * w);
    }
    if (o.look) {
      const h = this.pos("head"), d = _a.copy(o.look).sub(h); d.y = 0;
      const want = Math.atan2(d.x * f.z - d.z * f.x, d.x * f.x + d.z * f.z), k = Math.max(-1.25, Math.min(1.25, want)) * (o.lookW ?? 1);
      this.turn("neck01", Y, k * 0.45); this.turn("head", Y, k * 0.55);
    }
    if (o.tilt) this.turn("head", Z, o.tilt);
  }
  // how high the hips are standing (for paths that start or end on your feet)
  standHip() { this.g.updateMatrixWorld(true); return this.pos("root").y - this.g.position.y; }

  // turn the wrist so the fingers run along fingerDir and the palm faces palmDir.
  // +local X curls the fingers into the palm, so that curl is aimed opposite the palm.
  palm(side, fingerDir, palmDir) {
    const wrist = this.B["wrist_" + side];
    const tip = this.B["finger3-3_" + side] || this.B["finger3-2_" + side] || this.B["finger3-1_" + side];
    if (!wrist || !tip) return;
    this.aim(wrist, tip, fingerDir);
    wrist.updateMatrixWorld(true);
    const axis = _c.copy(fingerDir).normalize();
    const xAxis = new THREE.Vector3(1, 0, 0).applyQuaternion(wrist.getWorldQuaternion(new THREE.Quaternion()));
    const curl = new THREE.Vector3().crossVectors(xAxis, axis);
    const want = palmDir.clone().negate();
    curl.addScaledVector(axis, -curl.dot(axis));
    want.addScaledVector(axis, -want.dot(axis));
    if (curl.lengthSq() < 1e-8 || want.lengthSq() < 1e-8) return;
    curl.normalize(); want.normalize();
    const ang = Math.atan2(new THREE.Vector3().crossVectors(curl, want).dot(axis), curl.dot(want));
    if (Math.abs(ang) < 1e-3) return;
    _q.setFromAxisAngle(axis, ang);
    wrist.parent.getWorldQuaternion(_p); _pi.copy(_p).invert();
    wrist.quaternion.premultiply(_p).premultiply(_q).premultiply(_pi);
    wrist.updateMatrixWorld(true);
  }
  // an open, tense hand: fingers long, a little apart, softly curled, thumb off the palm
  openHand(side, k) {
    if (k <= 0) return;
    for (const n of [2, 3, 4, 5]) for (const j of [1, 2, 3]) {
      const b = this.B[`finger${n}-${j}_${side}`]; if (!b) continue;
      b.rotateX((j === 1 ? 0.02 : 0.1) * k);
    }
    for (const n of [2, 3, 4, 5]) {
      const b = this.B[`finger${n}-1_${side}`]; if (b) b.rotateZ((n - 3) * 0.045 * k);
    }
    const th = this.B[`finger1-1_${side}`];
    if (th) { th.rotateX(0.05 * k); th.rotateZ((side === "R" ? -1 : 1) * 0.22 * k); }
  }

  /* Held at gunpoint. Both arms rise straight up on their own side: out just
     enough to clear the ear, then up, so neither hand crosses the midline or
     passes through the head. Palms face the gun, fingers open, shoulders up by
     the ears, weight back on soft knees, a fast shallow breath and a shake.
     o: { k (0..1, already smoothed), t (seconds), seed } */
  handsUp(o) {
    if (!this.ok) return;
    const k = Math.max(0, Math.min(1, o.k || 0));
    if (k < 0.001) return;
    const t = o.t || 0, seed = o.seed || 0;
    const { f, r } = this.dirs(), up = new THREE.Vector3(0, 1, 0), B = this.B, root = B.root;
    this.g.updateMatrixWorld(true);
    const feet = { L: this.pos("foot_L"), R: this.pos("foot_R") };
    // a small flinch back onto the heels. The mixer rewrites the hips next frame, so this doesn't pile up.
    root.position.y -= 0.04 * k;
    root.position.z -= 0.018 * k;
    this.g.updateMatrixWorld(true);
    const sh = Math.min(1, k * 1.6);
    const br = Math.sin(t * 5.6 + seed) * 0.02 * k;
    const wob = Math.sin(t * 22 + seed) * 0.014 + Math.sin(t * 14.2 + seed * 1.4) * 0.008;
    const sway = Math.sin(t * 7.6 + seed * 0.6) * 0.028;
    const flinch = Math.exp(-((((t + seed * 0.37) % 2.6) - 0.04) ** 2) / 0.0018);
    // chest eases back, chin tucks, eyes stay down on the gun
    this.turn("spine05", X, -0.04 * k);
    this.turn("spine04", X, -0.09 * k);
    this.turn("spine03", X, -0.04 * k + br);
    this.turn("spine02", X, br * 0.35);
    this.turn("neck01", X, 0.12 * k);
    this.turn("neck02", X, 0.07 * k);
    this.turn("head", X, 0.1 * k);
    this.turn("head", Y, sway * k);
    this.turn("head", Z, (0.06 * Math.sin(seed) + wob) * k);
    this.turn("neck01", Z, wob * 0.45 * k);
    // shoulders up by the ears
    this.turn("clavicle_R", Z, -(0.5 * sh + 0.2 * flinch));
    this.turn("clavicle_L", Z, 0.5 * sh + 0.2 * flinch);
    this.turn("shoulder01_R", Z, -(0.16 * sh + 0.08 * flinch));
    this.turn("shoulder01_L", Z, 0.16 * sh + 0.08 * flinch);
    this.turn("clavicle_R", Y, 0.12 * sh);
    this.turn("clavicle_L", Y, -0.12 * sh);
    this.g.updateMatrixWorld(true);
    for (const side of ["L", "R"]) {
      const s2 = side === "R" ? 1 : -1;
      this.solve("upperleg01_" + side, "lowerleg01_" + side, "foot_" + side, feet[side], f.clone().addScaledVector(up, 0.5).addScaledVector(r, s2 * 0.14), k);
    }
    const bias = Math.sin(seed * 1.7);
    const h = k;
    for (const side of ["R", "L"]) {
      const s = side === "R" ? 1 : -1;
      const shld = this.pos("upperarm01_" + side), head = this.pos("head");
      const elbow0 = this.pos("lowerarm01_" + side), wrist0 = this.pos("wrist_" + side);
      const armLen = shld.distanceTo(elbow0) + elbow0.distanceTo(wrist0);
      // a long arm lifting in front of its own shoulder: down, then up, never out into a T and never across
      const pitch = -1.15 + (2.5 + flinch * 0.05) * h + s * bias * 0.04;
      const out = r.clone().multiplyScalar(s);
      const dir = up.clone().multiplyScalar(Math.sin(pitch)).addScaledVector(f, Math.cos(pitch) * 0.85 + 0.06).addScaledVector(out, 0.32);
      const jx = (Math.sin(t * 19 + seed + s) * 0.55 + Math.sin(t * 34 + seed * 2) * 0.3) * 0.01 * h;
      const jy = (Math.sin(t * 23.5 + seed * 1.3 + s) * 0.6 + Math.sin(t * 16 + s * 2) * 0.28) * 0.012 * h;
      dir.addScaledVector(out, jx).addScaledVector(up, jy).addScaledVector(f, Math.sin(t * 28 + seed + s) * 0.008 * h);
      dir.normalize();
      const reach = armLen * (0.93 + 0.03 * (0.5 + 0.5 * Math.sin(seed + s)));
      const target = shld.clone().addScaledVector(dir, reach);
      // if this frame's hand would clip the skull, push it out on its own side
      const skull = head.clone().addScaledVector(up, 0.05);
      const ab = target.clone().sub(shld), len2 = ab.lengthSq() || 1;
      const u = Math.max(0, Math.min(1, skull.clone().sub(shld).dot(ab) / len2));
      const closest = shld.clone().addScaledVector(ab, u);
      const gap = closest.distanceTo(skull);
      if (gap < 0.12 && closest.y > skull.y - 0.08) target.addScaledVector(out, 0.12 - gap + 0.02);
      // elbow down and a little out, so it never folds across the face
      const pole = up.clone().multiplyScalar(-0.75).addScaledVector(out, 0.85).addScaledVector(f, -0.2);
      const w = Math.min(1, k * 2.6);
      this.arm(side, target, pole, w);
      if (w > 0.35) {
        const fingerDir = up.clone().multiplyScalar(-0.35 + 1.3 * h).addScaledVector(r, s * 0.1).addScaledVector(f, 0.16).normalize();
        const palmDir = f.clone().multiplyScalar(0.92).addScaledVector(up, 0.12).addScaledVector(r, s * -0.08).normalize();
        this.palm(side, fingerDir, palmDir);
        this.openHand(side, Math.min(1, (w - 0.35) / 0.4));
      }
    }
  }

  /* sitting. s: { phase: "down" | "seated" | "up", t (seconds into the phase), seat (seat top height, m),
     back (how far behind the feet the hips land, m), hands (0..1 on the thighs), tSeated (for the breathing),
     recline (lean back once seated, rad) }. The person's group stands where the feet are, facing out. */
  sit(s) {
    if (!this.ok) return;
    const B = this.B, root = B.root, { f, r } = this.dirs();
    // where the clip has the feet (planted for the whole move) and how the soles lie
    this.g.updateMatrixWorld(true);
    const feet = { L: this.pos("foot_L"), R: this.pos("foot_R") }, soles = { L: B.foot_L.getWorldQuaternion(new THREE.Quaternion()), R: B.foot_R.getWorldQuaternion(new THREE.Quaternion()) };
    // the trajectory: how far back (kb), how far down (kd), the lean, the give, the hands
    let kb, kd, lean, give = 0, hands, rec = s.recline ?? -0.06;
    const t = s.t;
    if (s.phase === "down") {
      const u = t / SIT_DOWN;
      kb = ss(0.06, 0.86, u); kd = ss(0.12, 0.93, u) * 0.97 + 0.03 * ss(0.93, 1, u);
      lean = 0.52 * bell(0, 0.92, u) + rec * ss(0.78, 1, u);
      give = -0.022 * bell(0.84, 1, u);
      hands = ss(0.55, 1, u) * (s.hands ?? 1);
    } else if (s.phase === "up") {
      const v = t / STAND_UP;
      lean = rec * (1 - ss(0, 0.16, v)) + 0.56 * bell(0.04, 0.96, v);
      kd = 1 - ss(0.3, 0.92, v); kb = 1 - ss(0.24, 0.86, v);
      hands = (s.hands ?? 1) * (1 - ss(0.46, 0.8, v));
    } else {   // seated: breathing, and a slow shift of the weight now and then
      const T = s.tSeated || 0; kb = 1; kd = 1; hands = s.hands ?? 1;
      lean = rec + 0.012 * Math.sin(T * 1.55) + 0.03 * Math.sin(T * 0.21) * Math.sin(T * 0.13);
      this.turn("spine04", Z, 0.025 * Math.sin(T * 0.17 + 1));
    }
    // hips: back from over the feet and down onto the seat (the root bone, in the person's own frame)
    const R0 = this.root0, standY = R0.y, hipY = Math.min(s.seat + 0.1, standY - 0.04);
    root.position.set(R0.x, standY + (hipY - standY) * kd + give, R0.z - (s.back ?? 0.47) * kb);
    this.g.updateMatrixWorld(true);
    this.lean(lean);
    // legs: ankles back to where they were, knees forward, soles flat
    for (const side of ["L", "R"]) {
      const s2 = side === "R" ? 1 : -1;
      this.solve("upperleg01_" + side, "lowerleg01_" + side, "foot_" + side, feet[side], f.clone().add(new THREE.Vector3(0, 0.25, 0)).addScaledVector(r, s2 * 0.12), 1);
      const ft = B["foot_" + side]; ft.parent.getWorldQuaternion(_p); _pi.copy(_p).invert(); ft.quaternion.copy(_pi.multiply(soles[side])); ft.updateMatrixWorld(true);
    }
    // hands on the thighs, a little in from the outside, the elbows easy
    if (hands > 0.001) for (const side of ["L", "R"]) {
      const hip = this.pos("upperleg01_" + side), knee = this.pos("lowerleg01_" + side), s2 = side === "R" ? 1 : -1;
      const on = hip.lerp(knee, 0.62).add(new THREE.Vector3(0, 0.075, 0)).addScaledVector(r, s2 * 0.02);
      this.arm(side, on, this.armPole(side, 0.6), hands);
    }
  }
}
