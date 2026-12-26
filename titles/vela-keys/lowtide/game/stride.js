/* How a person on the pavement gets about: they gather speed and lose it, they turn before they walk off the other way,
   and where the path jumps (a joint in the kerb, a new street, being shoved) their body walks the difference off instead
   of jumping it. No renderer in here: tools/stride.test.mjs runs it at every frame rate a player might have. */
const clamp = (v, a, b) => (v < a ? a : v > b ? b : v), wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a));

// a point on a walk (pts, cum, L) without its corners: place and direction both turn smoothly
export function along(w, s, out, reach = 0.8) {
  s = clamp(s, 0, w.L); const h = Math.min(reach, s, w.L - s), at = (q, o) => {
    const { pts, cum } = w; let i = 1; while (i < cum.length - 1 && cum[i] < q) i++; const a = pts[i - 1], b = pts[i], g = cum[i] - cum[i - 1] || 1, k = (q - cum[i - 1]) / g;
    o.x = a.x + (b.x - a.x) * k; o.z = a.z + (b.z - a.z) * k; o.dx = (b.x - a.x) / g; o.dz = (b.z - a.z) / g; };
  at(s, out); if (h < 0.02) return out;
  at(s - h, A); at(s + h, B); const tx = B.x - A.x, tz = B.z - A.z, t = Math.hypot(tx, tz); if (t < 1e-3) return out;
  // eased by how much of the reach there is, so the ends are met exactly
  const k = Math.min(1, h / reach); out.x += ((A.x + 2 * out.x + B.x) / 4 - out.x) * k; out.z += ((A.z + 2 * out.z + B.z) / 4 - out.z) * k;
  const dx = out.dx + (tx / t - out.dx) * k, dz = out.dz + (tz / t - out.dz) * k, d = Math.hypot(dx, dz) || 1; out.dx = dx / d; out.dz = dz / d; return out;
}
const A = { x: 0, z: 0, dx: 0, dz: 0 }, B = { x: 0, z: 0, dx: 0, dz: 0 };

export class Stride {
  constructor() { this.go = 0; this.pace = 0; this.px = this.pz = 0; this.ox = this.oz = 0; this.vx = this.vz = 0; this.turn = 0; this.on = false; }
  // standing still, wherever they are now: after a fall, a fight, a chat, a teleport
  reset() { this.go = this.pace = this.vx = this.vz = this.turn = 0; this.on = false; }
  // how fast along the path this tick. want: m/s; ahead: cosine between where they face and where the path goes
  speed(dt, want, ahead = 1, urgent = false) {
    if (this.go < 0.7 && ahead < 0.5) want *= clamp(ahead * 1.6 + 0.2, 0, 1);   // turn first, then set off
    const up = urgent ? 6.5 : 1.8, down = urgent ? 8 : 2.6; this.go += clamp(want - this.go, -down * dt, up * dt); return this.go;
  }
  /* where the body goes this tick. (x, z): where the path says; at: where the body is (changed in place).
     Returns false if they had to be put there outright (too far off to walk it) */
  follow(dt, x, z, at, urgent = false, side = 0.8) {
    let ok = true;
    if (!this.on) { this.on = true; this.ox = at.x - x; this.oz = at.z - z; }
    else {   // the path moved on by more than they are walking: that much is a jump, and it isn't theirs
      const dx = x - this.px, dz = z - this.pz, d = Math.hypot(dx, dz), most = Math.hypot(this.go * 1.1, side) * dt + 1e-4;
      if (d > most) { const k = 1 - most / d; this.ox -= dx * k; this.oz -= dz * k; }
      const ex = at.x - this.px - this.lx, ez = at.z - this.pz - this.lz; if (ex * ex + ez * ez > 1e-6) { this.ox += ex; this.oz += ez; }   // something else moved them
    }
    let o = Math.hypot(this.ox, this.oz); if (o > 4) { this.ox = this.oz = o = 0; ok = false; }
    if (o > 1e-5) { const q = Math.max(0, o - Math.min(o * 3, urgent ? 1.8 : 0.7) * dt) / o; this.ox *= q; this.oz *= q; }
    const nx = x + this.ox, nz = z + this.oz;
    if (dt > 0) { if (ok) { this.vx = (nx - at.x) / dt; this.vz = (nz - at.z) / dt; } else this.vx = this.vz = 0; }
    this.px = x; this.pz = z; this.lx = this.ox; this.lz = this.oz; at.x = nx; at.z = nz;
    const v = Math.hypot(this.vx, this.vz), k = 1 - Math.exp(-dt * 14); this.pace += (v - this.pace) * k; return ok;
  }
  // a push from outside, walked off like any other
  push(x, z) { this.ox += x; this.oz += z; }
  // the new facing: it swings round with some weight, never faster than a person can turn
  face(dt, yaw, want, most = 3.4) {
    const dy = wrap(want - yaw), aim = clamp(dy * 6, -most, most); this.turn += (aim - this.turn) * (1 - Math.exp(-dt * 12));
    const step = this.turn * dt; return yaw + (Math.abs(step) > Math.abs(dy) && step * dy > 0 ? dy : step);
  }
}

/* giving way. me and them: { x, z, vx, vz }, (hx, hz): my way, side: where I am across the pavement.
   Fills out.side (where to be instead, or null) and out.most (don't go faster than this) */
export function giveWay(me, them, hx, hz, side, out) {
  const ex = them.x - me.x, ez = them.z - me.z, ahead = ex * hx + ez * hz, lat = ex * -hz + ez * hx; if (ahead < 0.15 || ahead > 5.5) return out;
  const vh = (them.vx || 0) * hx + (them.vz || 0) * hz;   // their pace along my way
  if (vh < -0.3) { if (Math.abs(lat) < 0.8) out.side = lat > 0.35 ? Math.max(-0.9, side - 0.5) : Math.min(0.9, side + (lat < -0.35 ? 0.35 : 0.65)); return out; }   // coming the other way: keep right, unless they already have
  if (Math.abs(lat) > 0.62 || ahead > 2.8) return out;
  if (vh > 0.3) { if (ahead < 1.5) out.most = Math.min(out.most, Math.max(0.5, vh * (0.75 + 0.25 * (ahead - 0.6) / 0.9))); if (ahead < 2.4) out.side = lat > 0 ? Math.max(-0.9, side - 0.7) : Math.min(0.9, side + 0.7); return out; }   // slower, in front: behind them, then round
  out.side = lat > 0 ? side - 0.75 : side + 0.75; if (out.side < -0.9) out.side = Math.min(0.9, side + 0.9); else if (out.side > 0.9) out.side = Math.max(-0.9, side - 0.9);   // standing there
  if (ahead < 0.75 && Math.abs(lat) < 0.45) out.most = Math.min(out.most, 0.35); return out;
}
