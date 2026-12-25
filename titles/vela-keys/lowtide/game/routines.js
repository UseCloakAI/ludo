/* What the people inside do. Each room gives a list of places to be (acts, from the furniture: a seat, a
   shelf to look at, the till, a pool table) and a walkable grid (the furniture's footprint, inflated by a
   body's width). Customers get a routine for the kind of place:

   - shoppers browse a few shelves, queue at the till, pay (the clerk nods, says the total), walk out the
     door, and a while later someone walks back in
   - sitters take a seat (a booth, a stool, a sofa, the bed, a cinema seat) and do what people do there:
     eat, drink, watch the screen and laugh at it, wait on the washing, talk
   - the bar has someone round the pool table; the diner's waitress does her rounds
   - at home, whoever lives there is on the sofa with the TV on

   Sitting is a real move (body.js): walk up to the seat, turn, sit down with the weight going back over planted
   feet, settle, breathe; stand up leaning into it. Anything violent and they all get up and watch you. */
import { flinch } from "./reactions.js?v=dev";
import * as THREE from "three";
import { Body, ss, SIT_DOWN, STAND_UP } from "./body.js?v=dev";
import { GridAStar } from "../lge/ai.js?v=dev";

const CELL = 0.25, BODY = 0.3;
const UP = new THREE.Vector3(0, 1, 0), X = new THREE.Vector3(1, 0, 0), Z = new THREE.Vector3(0, 0, 1);
const _q = new THREE.Quaternion(), _p = new THREE.Quaternion(), _pi = new THREE.Quaternion();
const _a = new THREE.Vector3(), _v = new THREE.Vector3(), _v2 = new THREE.Vector3(), _v3 = new THREE.Vector3(), _v4 = new THREE.Vector3();
const wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a));

/* ---------------- the floor plan ---------------- */
export class Nav {
  // boxes: [x0, x1, z0, z1] in room metres, things you can't walk through; door: [x, z] inside the way in
  constructor(w, d, boxes, door) {
    this.boxes = boxes; this.door = door;
    this.w = w; this.d = d; this.nx = Math.ceil(w / CELL); this.nz = Math.ceil(d / CELL);
    const g = this.g = new Uint8Array(this.nx * this.nz);
    for (let j = 0; j < this.nz; j++) for (let i = 0; i < this.nx; i++) {
      const x = (i + 0.5) * CELL, z = (j + 0.5) * CELL;
      if (x < BODY || z < BODY * 0.6 || x > w - BODY || z > d - BODY) g[j * this.nx + i] = 1;
    }
    for (const [x0, x1, z0, z1] of boxes) {
      const i0 = Math.max(0, Math.floor((x0 - BODY) / CELL)), i1 = Math.min(this.nx - 1, Math.floor((x1 + BODY) / CELL));
      const j0 = Math.max(0, Math.floor((z0 - BODY) / CELL)), j1 = Math.min(this.nz - 1, Math.floor((z1 + BODY) / CELL));
      for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) g[j * this.nx + i] = 1;
    }
    this.astar = new GridAStar(this.nx, this.nz, CELL, (i, j) => this.free(i, j), 0, 0);
  }
  cell(x, z) { return [Math.max(0, Math.min(this.nx - 1, Math.floor(x / CELL))), Math.max(0, Math.min(this.nz - 1, Math.floor(z / CELL)))]; }
  free(i, j) { return i >= 0 && j >= 0 && i < this.nx && j < this.nz && !this.g[j * this.nx + i]; }
  // the nearest free cell to a point (a seat's in the furniture; you walk to the floor in front of it)
  near(x, z) {
    const idx = this.astar.nearestFree(x, z, 12);
    return idx >= 0 ? [idx % this.nx, (idx / this.nx) | 0] : null;
  }
  // inside a piece of furniture itself (not just within a body's width of it)
  solidAt(x, z) { return this.boxes.some(([x0, x1, z0, z1]) => x > x0 + 1e-3 && x < x1 - 1e-3 && z > z0 + 1e-3 && z < z1 - 1e-3); }
  // floor you can get to from the door: a free cell can still be a pocket behind a sofa or a row of seats
  open(i, j) {
    if (!this.seen) {
      const n = this.nx, seen = this.seen = new Uint8Array(n * this.nz), from = this.door && this.near(this.door[0], this.door[1]), q = from ? [from] : [];
      if (from) seen[from[1] * n + from[0]] = 1; else for (let k = 0; k < seen.length; k++) seen[k] = this.g[k] ? 0 : 1;
      while (q.length) { const [a, b] = q.pop(); for (const [x, z] of [[a + 1, b], [a - 1, b], [a, b + 1], [a, b - 1]]) if (this.free(x, z) && !seen[z * n + x]) { seen[z * n + x] = 1; q.push([x, z]); } }
    }
    return this.free(i, j) && !!this.seen[j * this.nx + i];
  }
  // the middle of the closest reachable cell (within 4 m) that passes ok
  nearOpen(x, z, ok) {
    const [a, b] = this.cell(x, z); let best = null, bd = 1e9;
    for (let r = 0; r <= 16 && (r - 1) * CELL < bd; r++) for (let dj = -r; dj <= r; dj++) for (let di = -r; di <= r; di += Math.abs(dj) === r ? 1 : 2 * r || 1) {
      if (!this.open(a + di, b + dj)) continue;
      const px = (a + di + 0.5) * CELL, pz = (b + dj + 0.5) * CELL, d = Math.hypot(px - x, pz - z);
      if (d < bd && (!ok || ok(px, pz))) { best = [px, pz]; bd = d; }
    }
    return best;
  }
  // Binary-heap zero-alloc A*, 8 ways, corner-safe, string-pulled tight
  path(x0, z0, x1, z1) {
    return this.astar.findPath(x0, z0, x1, z1, { maxExpansions: 6000 });
  }
  clear(p, q) { return this.astar.clearLine(p[0], p[1], q[0], q[1]); }
}

/* ---------------- the people ---------------- */
const PAY = {
  store: ["That's four fifty.", "Six even.", "Need a bag?", "Two eighty. Have a good one."], pharmacy: ["Pickup's ready. Eleven twenty.", "Sign here."], hardware: ["Nine forty.", "Want the receipt?"],
  pawn: ["Final offer.", "I'll write you a ticket."], surf: ["Twenty two fifty, wax is free.", "Enjoy the swell."], checks: ["Fee's three percent.", "Next."]
};
const WAIT = { diner: ["More coffee, hon?", "Pie's fresh. Ish.", "You need a minute?"], cafe: ["Refill?", "Anything else?"], bar: ["Another one?", "Tab's open."] };
const EXCUSE = ["Excuse me...", "Pardon me.", "Just squeezing past."];

export class Routines {
  /* o: { room: {w, d, door:[x,z]}, nav, acts, kind, R, ox, oz, say(text, pd), people: [{pd, role, act}] } */
  constructor(o) {
    Object.assign(this, o); this.busy = new Set(); this.alarm = false; this.queueBusy = null;
    if (this.home && this.nav.solidAt(...this.home)) this.home = this.nav.nearOpen(...this.home) || this.home;
    for (const p of this.people) {
      // nobody starts inside the furniture (sitters belong to their seats: take() puts those)
      const [x, z] = this.pos(p.pd), out = !p.act && this.nav.solidAt(x, z) && this.nav.nearOpen(x, z);
      if (out) p.pd.h.group.position.set(this.ox + out[0], 0, this.oz + out[1]);
      this.start(p);
    }
  }
  pos(pd) { const g = pd.h.group.position; return [g.x - this.ox, g.z - this.oz]; }
  at(act) { return [act.x + (act.ox || 0), act.z + (act.oz || 0)]; }
  // where you stand to sit on a seat: in front of it, by about a thigh (a stool: just off it). With a table or a
  // desk close in front, the feet come in to its edge rather than standing in it
  stand(act) {
    const k0 = act.seat - (act.rise || 0) > 0.7 ? 0.2 : 0.47, [x, z] = this.at(act), fx = Math.sin(act.face || 0), fz = Math.cos(act.face || 0);
    let k = k0; while (k > 0.22 && this.nav.solidAt(x + fx * k, z + fz * k)) k -= 0.03;
    if (this.nav.solidAt(x + fx * k, z + fz * k)) k = k0;
    return [x + fx * k, z + fz * k, k];
  }
  free(type) { const L = this.acts.filter((a) => a.type === type && !this.busy.has(a)); return L.length ? L[(this.R() * L.length) | 0] : null; }
  body(pd) { return pd.body || (pd.body = Body.of(pd.h.group, pd.h.bones)); }
  start(p) {
    const pd = p.pd; pd.mode = "idle"; pd.wait = 0; pd.path = null; pd.gest = null; pd.gT = 0; pd.st = 0; pd.tSeat = this.R() * 20;
    pd.paying = false; pd.paid = false; pd.paidT = 0; pd.chatT = 0; pd.chatDone = null;
    pd.alarmKind = null; pd.blockT = 0; pd.excused = false; pd.queuedPay = false;
    pd.h.group.position.y = 0;
    if (p.act) { this.take(p, p.act, true); return; }
    this.next(p, true);
  }
  // a seat or a spot: now (the room starts mid-scene) or by walking there, turning, and (for a seat) sitting down
  take(p, act, now) {
    if (p.act && p.act !== act) this.busy.delete(p.act);
    if (this.queueBusy === p) this.queueBusy = null;
    p.pd.queuedPay = false;
    p.act = act; this.busy.add(act); const pd = p.pd, g = pd.h.group;
    const [x, z] = act.type === "sit" ? this.stand(act) : this.at(act);
    const settle = () => { if (act.type === "sit") { pd.mode = "sitdown"; pd.st = 0; } else this.arrive(p); };
    if (now) { g.position.set(this.ox + x, 0, this.oz + z); g.rotation.y = act.face ?? 0; if (act.type === "sit") { pd.mode = "sit"; pd.st = 0; pd.wait = 25 + this.R() * 60; } else this.arrive(p); }
    else if (act.type === "sit") {
      // a seat: come at it from the front (the floor in front can be a narrow gap, between a sofa and its table),
      // so the last step in is square on and nobody cuts through the furniture
      const f = act.face || 0, out = this.approach(x, z, f);
      this.walk(p, out[0], out[1], () => this.turnTo(p, f, settle), [x, z]);
    }
    else this.walk(p, x, z, () => this.turnTo(p, act.face ?? g.rotation.y, settle));
  }
  // where to walk to before the last step onto a seat: straight out in front (up to a metre) on clear floor, or,
  // with a table or the next row in the way, the nearest floor beside it that doesn't mean crossing anything
  approach(x, z, f) {
    const nav = this.nav, fx = Math.sin(f), fz = Math.cos(f); let best = null;
    for (let k = 0.15; k <= 1.0; k += 0.05) {
      const px = x + fx * k, pz = z + fz * k; if (nav.solidAt(px, pz)) break;
      if (nav.open(...nav.cell(px, pz))) { best = [px, pz]; if (k > 0.45) break; } else if (best) break;
    }
    const clear = (px, pz) => { const d = Math.hypot(px - x, pz - z); for (let t = 0.1; t < d - 0.3; t += 0.1) if (nav.solidAt(px + (x - px) * t / d, pz + (z - pz) * t / d)) return false; return true; };
    return best || nav.nearOpen(x, z, (px, pz) => (px - x) * fx + (pz - z) * fz > -0.3 && clear(px, pz)) || nav.nearOpen(x, z) || [x, z];
  }
  walk(p, x, z, then, last) {
    const [sx, sz] = this.pos(p.pd);
    // getting up from a seat in a tight spot: step out to open floor first, then set off
    const out = !this.nav.open(...this.nav.cell(sx, sz)) && this.approach(sx, sz, p.pd.h.group.rotation.y);
    let path = out ? this.nav.path(out[0], out[1], x, z) : this.nav.path(sx, sz, x, z);
    if (out && path) path = [[sx, sz], ...path];
    // Never ghost-walk through solid furniture or partitions if unreachable
    if (!path) {
      if (this.nav.clear([sx, sz], [x, z])) path = [[sx, sz], [x, z]];
      else {
        if (p.act) { this.busy.delete(p.act); p.act = null; }
        if (this.queueBusy === p) this.queueBusy = null;
        p.pd.path = null; p.pd.then = null; p.pd.queuedPay = false;
        p.pd.mode = "stand"; p.pd.wait = 2 + this.R() * 3;
        return false;
      }
    }
    if (last) path.push(last);
    p.pd.path = path; p.pd.pi = 1; p.pd.mode = "walk"; p.pd.then = then;
    p.pd.blockT = 0; p.pd.excused = false;
    return true;
  }
  turnTo(p, yaw, then) { p.pd.mode = "turn"; p.pd.turnTo = yaw; p.pd.then = then; }
  arrive(p) { const pd = p.pd, a = p.act; pd.mode = a && a.type === "sit" ? "sit" : "stand"; pd.wait = a && a.type === "sit" ? 25 + this.R() * 60 : 4 + this.R() * 6; }
  // what a person does after this
  next(p, now) {
    const pd = p.pd, R = this.R;
    if (p.role === "shopper") {
      const pay = this.acts.find((a) => a.type === "pay");
      if (pd.queuedPay && pay) {
        if (!this.busy.has(pay)) {
          p.n = 0; this.take(p, pay, false); pd.paying = true; return;
        }
        pd.qWaits = (pd.qWaits || 0) + 1;
        if (pd.qWaits < 2) { pd.mode = "stand"; pd.wait = 2.5 + R() * 2; return; }
        if (this.queueBusy === p) this.queueBusy = null;
        pd.queuedPay = false; pd.qWaits = 0;
      }
      p.n = (p.n || 0) + 1;
      if (p.n > 2 + ((R() * 3) | 0) && pay) {
        if (!this.busy.has(pay)) { p.n = 0; this.take(p, pay, now); pd.paying = true; return; }
        // 2-slot checkout queue behind the register
        if (!now && !this.queueBusy) {
          const [px, pz] = this.at(pay), pf = pay.face || 0;
          const qx = px - Math.sin(pf) * 1.05, qz = pz - Math.cos(pf) * 1.05;
          const nc = this.nav.near(qx, qz);
          if (nc) {
            if (p.act) { this.busy.delete(p.act); p.act = null; }
            this.queueBusy = p; pd.queuedPay = true; pd.qWaits = 0;
            const wx = (nc[0] + 0.5) * CELL, wz = (nc[1] + 0.5) * CELL;
            if (this.walk(p, wx, wz, () => this.turnTo(p, pf, () => { pd.mode = "stand"; pd.wait = 3 + R() * 2.5; }))) return;
          }
        }
      }
      const a = this.free("shelf") || this.free("stand"); if (a) { this.take(p, a, now); return; }
    }
    if (p.role === "sitter") { const a = this.free("sit"); if (a) { this.take(p, a, now); return; } }
    if (p.role === "pool") { const a = this.free("pool"); if (a) { this.take(p, a, now); return; } }
    if (p.role === "clerk" || p.role === "waiter") { pd.mode = "stand"; pd.wait = 10 + R() * 10; return; }
    if (now && !p.act) {
      // no matching act in a small room: place deeper inside the room, clear of the doorway
      const [dx, dz] = this.room.door || [this.room.w / 2, 1.5];
      const fx = dx < this.room.w / 2 ? Math.min(this.room.w - 1.0, dx + 1.8) : Math.max(1.0, dx - 1.8);
      pd.h.group.position.set(this.ox + fx, 0, this.oz + Math.min(this.room.d - 1.2, Math.max(dz + 2.6, this.room.d * 0.55)));
      pd.h.group.rotation.y = Math.PI;
    }
    pd.mode = "stand"; pd.wait = 3 + R() * 4;
  }
  leave(p) {
    const go = () => {
      if (p.act) this.busy.delete(p.act);
      if (this.queueBusy === p) this.queueBusy = null;
      p.act = null; p.pd.queuedPay = false;
      const [dx, dz] = this.room.door;
      this.walk(p, dx, dz + 0.4, () => { p.pd.h.group.visible = false; p.pd.mode = "away"; p.pd.wait = 8 + this.R() * 14; });
    };
    if (p.pd.mode === "sit" || p.pd.mode === "sitdown") this.standUp(p, go); else go();
  }
  standUp(p, then) { const pd = p.pd; pd.mode = "standup"; pd.st = 0; pd.then = then; }
  react(dt) {
    for (const { pd } of this.people) flinch(pd, dt);
  }
  triggerAlarm(player) {
    this.alarm = true;
    this.queueBusy = null;
    const door = this.room.door;
    for (const p of this.people) {
      const pd = p.pd;
      if (!pd || pd.dead || pd.ko || pd.incap || pd.down > 0 || !pd.h || pd.mode === "away") continue;
      if (pd.bankControl || pd.breachCop || pd.armed || pd.worker) continue;
      pd.queuedPay = false; pd.paying = false; pd.chatT = 0; pd.chatDone = null;
      // Seated patrons duck under tables/booths instead of all robotically standing up in unison
      if (pd.mode === "sit" || pd.mode === "sitdown") {
        pd.mode = "sit"; pd.alarmKind = "duck"; pd.fearTime = 0;
        continue;
      }
      // Customers near the doorway bolt out the exit if the player isn't directly blocking the door
      if (door && p.role !== "clerk" && p.role !== "waiter" && !pd.hospitalStaff && !pd.calling911 && !pd.triggeringAlarm) {
        const g = pd.h.group.position;
        const doorWX = this.ox + door[0], doorWZ = this.oz + door[1];
        const distDoor = Math.hypot(g.x - doorWX, g.z - doorWZ);
        const pDistDoor = player ? Math.hypot(player.x - doorWX, player.z - doorWZ) : 99;
        if (distDoor < 5.2 && pDistDoor > 1.7 && this.R() < 0.72) {
          if (p.act) { this.busy.delete(p.act); p.act = null; }
          pd.alarmKind = "bolt";
          const ok = this.walk(p, door[0], door[1] + 0.35, () => {
            pd.h.group.visible = false; pd.mode = "away"; pd.wait = 999; pd.alarmKind = null;
          });
          if (ok) continue;
        }
      }
      pd.alarmKind = "cower";
      pd.path = null; pd.then = null;
      pd.mode = "watch";
    }
  }
  tick(dt, player, alarm) {
    if (alarm && !this.alarm) this.triggerAlarm(player);
    for (const p of this.people) {
      const pd = p.pd; if (pd.dead || pd.ko || pd.incap || pd.down > 0 || !pd.h) continue;   // out cold / down: the ragdoll has them, not the routine
      // Bank heist HFSM guards own movement & animation while repositioning
      if (pd.bankControl && pd.bankMoving) continue;
      const g = pd.h.group;
      if (pd.paidT > 0 && (pd.paidT -= dt) <= 0) pd.paid = false;
      if (pd.mode === "chat") {
        if (this.alarm) { pd.chatT = 0; pd.chatDone = null; pd.mode = "watch"; }
        else { this.standing(p, dt, player); if ((pd.chatT -= dt) <= 0) { const fn = pd.chatDone; pd.chatDone = null; if (fn) fn(); else pd.mode = "stand"; } continue; }
      }
      if (pd.mode === "away") { if (this.alarm) continue; pd.wait -= dt; if (pd.wait <= 0) { const [dx, dz] = this.room.door; g.position.set(this.ox + dx, 0, this.oz + dz + 0.2); g.rotation.y = 0; g.visible = true; pd.mode = "idle"; pd.alarmKind = null; this.next(p); } continue; }
      if (pd.mode === "walk") {
        if (this.alarm && pd.alarmKind !== "bolt") { pd.path = null; pd.then = null; pd.mode = "watch"; }
        else { this.step(p, dt, player); continue; }
      }
      if (pd.mode === "turn") { if (this.alarm) { pd.then = null; pd.mode = "watch"; } else { this.anim(pd, dt, 0); const d = wrap(pd.turnTo - g.rotation.y); g.rotation.y += Math.sign(d) * Math.min(Math.abs(d), dt * (1.2 + Math.abs(d) * 3)); if (Math.abs(d) < 0.02) { g.rotation.y = pd.turnTo; const t = pd.then; pd.then = null; t && t(); } continue; } }
      if (pd.mode === "sitdown" || pd.mode === "sit" || pd.mode === "standup") { this.sitting(p, dt, player); continue; }
      if (this.alarm || pd.mode === "watch") { this.watch(pd, dt, player); continue; }
      pd.wait -= dt;
      this.standing(p, dt, player);
      if (pd.wait <= 0) {
        if (pd.paying) { pd.paying = false; this.leave(p); continue; }
        if (p.role === "waiter") { this.rounds(p); continue; }
        this.next(p);
      }
      if (p.act && p.act.type === "pay" && pd.mode === "stand" && !pd.paid && pd.wait < 3) this.payUp(p);
    }
  }
  payUp(p) {
    p.pd.paid = true; p.pd.paidT = 8; const w = this.worker; if (!w || w.dead) return;
    this.gesture(w, "agree", 1.4); this.gesture(p.pd, "agree", 1.2);
    const L = PAY[this.kind] || PAY.store; if (this.say && this.near(w, 9)) this.say(L[(this.R() * L.length) | 0], w);
  }
  rounds(p) {   // the waitress: out to someone seated, a word, back behind the counter
    const pd = p.pd, seated = this.people.filter((q) => q !== p && q.pd.mode === "sit" && !q.pd.dead && !q.pd.ko && !q.pd.incap);
    if (!seated.length || !this.home) { pd.wait = 10; return; }
    const q = seated[(this.R() * seated.length) | 0], [qx, qz] = this.pos(q.pd), [hx, hz] = this.home;
    const back = () => this.walk(p, hx, hz, () => this.turnTo(p, this.homeFace || 0, () => { pd.mode = "stand"; pd.wait = 12 + this.R() * 15; }));
    const fy = q.pd.h.group.rotation.y;
    this.walk(p, qx + Math.sin(fy) * 0.75, qz + Math.cos(fy) * 0.75, () => {
      // Verify patron is still seated before chatting to an empty booth
      if (q.pd.dead || q.pd.ko || q.pd.incap || q.pd.mode !== "sit") { back(); return; }
      this.turnTo(p, fy + Math.PI, () => { pd.mode = "chat"; pd.chatT = 3.2; pd.chatDone = back; this.gesture(pd, "agree", 1); const L = WAIT[this.kind]; if (L && this.say && this.near(pd, 7)) this.say(L[(this.R() * L.length) | 0], pd); });
    });
  }
  near(pd, r) { const g = pd.h.group.position, P = this.playerPos; return P && Math.hypot(P.x - g.x, P.z - g.z) < r; }
  gesture(pd, clip, sec) { if (pd.act && pd.act[clip]) { pd.gest = clip; pd.gT = sec; pd.act[clip].time = 0; } }
  // walking a path, turning into it, polite yielding around the player
  step(p, dt, player) {
    const pd = p.pd, g = pd.h.group, path = pd.path;
    if (!path || pd.pi >= path.length) { pd.path = null; pd.mode = "idle"; const t = pd.then; pd.then = null; if (t) t(); return this.anim(pd, dt, 0); }
    const tgt = path[pd.pi], tx = this.ox + tgt[0], tz = this.oz + tgt[1];
    const dx = tx - g.position.x, dz = tz - g.position.z, dist = Math.hypot(dx, dz);
    const bolting = pd.alarmKind === "bolt";
    const sp = bolting ? 2.85 : 1.15;
    const pdx = player.x - g.position.x, pdz = player.z - g.position.z, pDist = Math.hypot(pdx, pdz);
    const blocked = pDist < (bolting ? 0.55 : 0.72) && pdx * dx + pdz * dz > 0;
    if (!blocked) {
      pd.blockT = 0;
      if (dist < (bolting ? 0.16 : 0.06)) {
        pd.pi++;
        if (pd.pi >= path.length) { pd.path = null; pd.mode = "idle"; const t = pd.then; pd.then = null; if (t) t(); return this.anim(pd, dt, 0); }
      } else {
        const k = Math.min(dist, sp * dt) / dist;
        g.position.x += dx * k; g.position.z += dz * k;
        g.rotation.y += wrap(Math.atan2(dx, dz) - g.rotation.y) * Math.min(1, dt * (bolting ? 11 : 7));
      }
    } else {
      pd.blockT = (pd.blockT || 0) + dt;
      if (bolting && pDist < 0.9 && pd.blockT > 0.6) {
        // Cornered at the door while fleeing: drop into cower instead of running into the player
        pd.alarmKind = "cower"; pd.path = null; pd.then = null; pd.mode = "watch";
        return this.anim(pd, dt, 0);
      }
      if (!bolting && pd.blockT > 1.2) {
        if (!pd.excused) {
          pd.excused = true;
          if (this.say && this.near(pd, 5)) this.say(EXCUSE[(this.R() * EXCUSE.length) | 0], pd);
          // Try a quick lateral sidestep around the player if floor space is clear
          if (dist > 0.1) {
            const lx = -dz / dist, lz = dx / dist;
            for (const s of [1, -1]) {
              const sx = (g.position.x - this.ox) + lx * 0.72 * s, sz = (g.position.z - this.oz) + lz * 0.72 * s;
              const [ci, cj] = this.nav.cell(sx, sz);
              if (this.nav.free(ci, cj)) {
                path.splice(pd.pi, 0, [sx, sz]);
                pd.blockT = 0;
                break;
              }
            }
          }
        } else if (pd.blockT > 3.6) {
          // Give up gracefully instead of freezing in an aisle forever
          if (p.act) { this.busy.delete(p.act); p.act = null; }
          if (this.queueBusy === p) this.queueBusy = null;
          pd.path = null; pd.then = null; pd.queuedPay = false; pd.mode = "stand"; pd.wait = 2 + this.R() * 2;
          return this.anim(pd, dt, 0);
        }
      }
    }
    this.anim(pd, dt, blocked ? 0 : 1, bolting);
  }
  standing(p, dt, player) {
    const pd = p.pd, g = pd.h.group, a = p.act;
    let want = a ? a.face ?? g.rotation.y : g.rotation.y;
    if (p.role === "waiter" || (this.near(pd, 2.2) && !a && !pd.queuedPay)) want = Math.atan2(player.x - g.position.x, player.z - g.position.z);
    g.rotation.y += wrap(want - g.rotation.y) * Math.min(1, dt * 3);
    this.anim(pd, dt, 0);
    const B = this.body(pd); if (!B || !B.ok) return;
    B.reset();
    if (a && a.type === "pool") {
      // Animated leaning pool-shot stroke
      const c = (pd.wait * 0.7) % 1, thrust = Math.sin(c * Math.PI * 2) * 0.08;
      const { f, r } = B.dirs(), shR = B.pos("upperarm01_R"), shL = B.pos("upperarm01_L");
      B.lean(0.32, 0.55);
      _v.copy(shL).addScaledVector(f, 0.45); _v.y -= 0.18;
      B.arm("L", _v, B.armPole("L", 0.8), 0.9);
      _v2.copy(shR).addScaledVector(f, 0.16 + thrust).addScaledVector(r, 0.08); _v2.y -= 0.22;
      B.arm("R", _v2, B.armPole("R", 0.8), 0.9);
      return;
    }
    if (a && (a.type === "shelf" || a.type === "stand")) {
      const c = (pd.wait * 0.45) % 1, u = ss(0.0, 0.25, c) - ss(0.55, 0.85, c);
      if (u > 0.001) {
        const { f, r } = B.dirs();
        _v.copy(B.pos("upperarm01_R")).addScaledVector(f, 0.55).addScaledVector(r, 0.08);
        _v.y += a.hi ? 0.35 : -0.45;
        B.arm("R", _v, B.armPole("R", 1), u); B.grip("R", u * 0.5); B.lean(a.hi ? -0.04 * u : 0.25 * u, 0.4);
      }
    }
  }
  sitting(p, dt, player) {
    const pd = p.pd, a = p.act;
    this.anim(pd, dt, 0);
    const B = this.body(pd); if (!B || !B.ok || !a) { if (pd.mode !== "sit") { pd.mode = "stand"; } return; }
    pd.st += dt; pd.tSeat += dt;
    const back = this.stand(a)[2], phase = pd.mode === "sitdown" ? "down" : pd.mode === "standup" ? "up" : "seated";
    const ducking = this.alarm && pd.alarmKind === "duck";
    const busyHands = !ducking && (a.does === "eat" || a.does === "drink");
    B.reset();
    B.sit({ phase, t: pd.st, seat: a.seat ?? 0.45, back, hands: ducking ? 0 : (busyHands ? 0.35 : 1), tSeated: pd.tSeat, recline: ducking ? 0.1 : (a.does === "watch" ? -0.1 : -0.04) });
    if (ducking) {
      pd.fearTime = (pd.fearTime || 0) + dt;
      const dK = ss(0, 0.45, pd.fearTime), shiv = Math.sin(pd.fearTime * 9 + (pd.face || 0)) * 0.015;
      B.lean(0.55 * dK + shiv, 0.5);
      const { f, r } = B.dirs(), hd = B.pos("head");
      _v.copy(hd).addScaledVector(r, -0.14).addScaledVector(f, 0.08); _v.y += 0.04;
      B.arm("L", _v, B.armPole("L", 0.8), dK);
      _v2.copy(hd).addScaledVector(r, 0.14).addScaledVector(f, 0.08); _v2.y += 0.04;
      B.arm("R", _v2, B.armPole("R", 0.8), dK);
      return;
    }
    if (phase === "seated") {
      if (busyHands) {
        const per = a.does === "eat" ? 5.5 : 9, c = (pd.tSeat % per) / per, u = ss(0.0, 0.12, c) - ss(0.2, 0.34, c);
        const { f, r } = B.dirs();
        _v.copy(B.pos("upperleg01_R")).lerp(B.pos("lowerleg01_R"), 0.9).addScaledVector(f, 0.08); _v.y += 0.32;
        _v2.copy(B.mouth()).addScaledVector(f, 0.06).addScaledVector(r, 0.04);
        _v.lerp(_v2, u);
        B.arm("R", _v, B.armPole("R", 0.7), 1); B.grip("R", 0.7);
        if (a.does === "eat") B.lean(0.12 * (1 - u), 0.5);
      }
      if (a.does === "watch") { const c = pd.tSeat % 23; if (c < 1.4) B.turn("spine03", X, Math.sin(c * 14) * 0.035 * (1.4 - c)); }
      if (a.does === "wait") B.turn("head", X, 0.18 + 0.05 * Math.sin(pd.tSeat * 0.3));
      pd.wait -= dt;
      if (pd.wait <= 0) { if (p.role === "sitter" && this.R() < 0.25 && this.room.leaves && !this.alarm) this.leave(p); else pd.wait = 20 + this.R() * 40; }
    }
    if (pd.mode === "sitdown" && pd.st >= SIT_DOWN) { pd.mode = "sit"; pd.st = 0; if (!(pd.wait > 0)) pd.wait = 25 + this.R() * 60; }
    if (pd.mode === "standup" && pd.st >= STAND_UP) { pd.mode = "idle"; pd.st = 0; const t = pd.then; pd.then = null; if (t) t(); else this.next(p); }
  }
  anim(pd, dt, walk, run = false) {
    pd.wW = (pd.wW ?? 0) + (walk - (pd.wW ?? 0)) * Math.min(1, dt * 6);
    if (run && pd.act.run) {
      pd.act.run.setEffectiveWeight(pd.wW); pd.act.run.timeScale = 1.05;
      pd.act.walk.setEffectiveWeight(0); pd.act.idle.setEffectiveWeight(1 - pd.wW);
    } else {
      pd.act.walk.setEffectiveWeight(pd.wW); pd.act.walk.timeScale = 0.9;
      pd.act.idle.setEffectiveWeight(1 - pd.wW); if (pd.act.run) pd.act.run.setEffectiveWeight(0);
    }
    for (const c of ["agree", "headShake"]) if (pd.act[c]) pd.act[c].setEffectiveWeight(pd.gest === c && pd.gT > 0 ? Math.min(1, pd.gT * 2) * 0.8 : 0);
    if (pd.gT > 0) { pd.gT -= dt; if (pd.gT <= 0) pd.gest = null; }
    pd.mixer.update(dt);
  }
  // Real alarm reactions: surrender hands-up for robbed clerks, armed aim for bold clerks, cower/duck for bystanders
  watch(pd, dt, player) {
    if (pd.dead || pd.incap || pd.down > 0) return;
    const g = pd.h.group;
    const faceTo = pd.faceYaw != null ? pd.faceYaw : Math.atan2(player.x - g.position.x, player.z - g.position.z);
    g.rotation.y += wrap(faceTo - g.rotation.y) * Math.min(1, dt * 5);
    this.anim(pd, dt, 0);
    const B = this.body(pd); if (!B || !B.ok) return;
    B.reset();
    pd.fearTime = (pd.fearTime || 0) + dt;
    const age = pd.fearTime;
    const { f, r } = B.dirs(), shR = B.pos("upperarm01_R"), shL = B.pos("upperarm01_L");
    if (pd.pose) { g.position.y = 0; g.updateMatrixWorld(true); pd.pose(B, f, r, dt); return; }   // scripted (hold-up) poses from the interior
    if (pd.armed || pd.breachCop) {
      g.position.y = 0;
      _v.copy(shR).addScaledVector(f, 0.56); _v.y += 0.04;
      B.arm("R", _v, B.armPole("R", 0.6), 1);
      _v2.copy(shL).addScaledVector(f, 0.42).addScaledVector(r, 0.14); _v2.y -= 0.02;
      B.arm("L", _v2, B.armPole("L", 0.6), 0.9);
    } else {
      // Keep the feet grounded as the hips drop. Customers stagger their
      // descent, while staff remain high enough to reach the counter.
      const phase = pd.face || 0;
      const k = pd.worker ? 0 : ss(.52, 1.62, age - .22*Math.sin(phase));
      const raised = pd.surrender || pd.worker;
      const start = ss(0,.32,age), breath = Math.sin(age*5+phase);
      g.position.y = 0;
      const root = B.B.root, rest = B.root0;
      const crouch = raised ? 0 : .13 * start * (1-k);
      root.position.set(rest.x, rest.y * (1-.47*k) - crouch, rest.z - .09*k);
      g.updateMatrixWorld(true);
      B.lean(.08*start + .24*k + .026*breath, .36);
      for (const side of ["L","R"]) {
        const sign = side === "R" ? 1 : -1;
        _v.copy(g.position).addScaledVector(r, sign*.15).addScaledVector(f,-.48*k);
        _v.y = .095;
        _v2.copy(f).addScaledVector(r,.14*sign);
        B.solve("upperleg01_"+side,"lowerleg01_"+side,"foot_"+side,_v,_v2,start);
        B.B["foot_"+side].rotateX(.25*k);
        if (raised) _v3.copy(B.pos("upperarm01_"+side)).addScaledVector(r,sign*.19).addScaledVector(UP,.41+.021*breath);
        else _v3.copy(B.pos("head")).addScaledVector(r,sign*.14);
        _v3.addScaledVector(f,.12);
        B.arm(side, _v3, B.armPole(side,.8), ss(0,.35,age-(sign+1)*.04));
      }
    }
  }
}
