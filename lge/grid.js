export class CollisionGrid {
  constructor(cell = 16) { if (!Number.isFinite(cell) || cell <= 0) throw new RangeError("Invalid grid cell size"); this.c = cell; this.m = new Map(); this.all = []; }
  _cells(x0, z0, x1, z1, fn) {
    const c = this.c;
    for (let i = Math.floor(x0 / c); i <= Math.floor(x1 / c); i++)
      for (let k = Math.floor(z0 / c); k <= Math.floor(z1 / c); k++) fn(i + "," + k);
  }
  add(o) {
    this.all.push(o);
    const e = o.ob ? Math.abs(o.hx * o.cs) + Math.abs(o.hz * o.sn) : 0, f = o.ob ? Math.abs(o.hx * o.sn) + Math.abs(o.hz * o.cs) : 0;
    const [x0, z0, x1, z1] = o.r ? [o.x - o.r, o.z - o.r, o.x + o.r, o.z + o.r] : o.ob ? [o.cx - e, o.cz - f, o.cx + e, o.cz + f] : [o.x0, o.z0, o.x1, o.z1];
    this._cells(x0, z0, x1, z1, (k) => { let a = this.m.get(k); if (!a) this.m.set(k, a = []); a.push(o); });
  }
  remove(o) {
    const i = this.all.indexOf(o); if (i < 0) return; this.all.splice(i, 1);
    const e = o.ob ? Math.abs(o.hx * o.cs) + Math.abs(o.hz * o.sn) : 0, f = o.ob ? Math.abs(o.hx * o.sn) + Math.abs(o.hz * o.cs) : 0;
    const [x0, z0, x1, z1] = o.r ? [o.x - o.r, o.z - o.r, o.x + o.r, o.z + o.r] : o.ob ? [o.cx - e, o.cz - f, o.cx + e, o.cz + f] : [o.x0, o.z0, o.x1, o.z1];
    this._cells(x0, z0, x1, z1, (key) => { const a = this.m.get(key); if (!a) return; const k = a.indexOf(o); if (k >= 0) a.splice(k, 1); });
  }
  box(x0, z0, x1, z1, h, y0) { const o = { x0, z0, x1, z1, h: h === undefined ? 50 : h, y0 }; this.add(o); return o; }
  obb(cx, cz, hx, hz, ang, h, y0) { const o = { ob: true, cx, cz, hx, hz, cs: Math.cos(ang), sn: Math.sin(ang), h, y0 }; this.add(o); return o; }
  circle(x, z, r, h, y0) { const o = { x, z, r, h: h || 3, y0 }; this.add(o); return o; }
  near(x0, z0, x1, z1) {
    const out = new Set();
    this._cells(x0, z0, x1, z1, (k) => { const a = this.m.get(k); if (a) for (const o of a) out.add(o); });
    return out;
  }
  resolve(p, r, y = 0, tall = 1.8, skip) {
    // Most point contacts fit in one cell. Only deduplicate across cell boundaries.
    const i = Math.floor((p.x - r) / this.c), j = Math.floor((p.z - r) / this.c);
    const candidates = i === Math.floor((p.x + r) / this.c) && j === Math.floor((p.z + r) / this.c)
      ? this.m.get(i + "," + j) : this.near(p.x - r, p.z - r, p.x + r, p.z + r);
    if (!candidates) return;
    for (const o of candidates) {
      if (y > o.h || y + tall < (o.y0 ?? -20) || (skip && skip(o))) continue;
      if (o.r) {
        const dx = p.x - o.x, dz = p.z - o.z, d = Math.hypot(dx, dz), m = r + o.r;
        if (d < m && d > 1e-6) { p.x += dx / d * (m - d); p.z += dz / d * (m - d); }
        continue;
      }
      let lx, lz, x0, z0, x1, z1;
      if (o.ob) { const dx = p.x - o.cx, dz = p.z - o.cz; lx = dx * o.cs + dz * o.sn; lz = -dx * o.sn + dz * o.cs; x0 = -o.hx; x1 = o.hx; z0 = -o.hz; z1 = o.hz; }
      else { lx = p.x; lz = p.z; x0 = o.x0; x1 = o.x1; z0 = o.z0; z1 = o.z1; }
      const cx = Math.max(x0, Math.min(lx, x1)), cz = Math.max(z0, Math.min(lz, z1));
      let dx = lx - cx, dz = lz - cz; const d = Math.hypot(dx, dz);
      if (d >= r) continue;
      let mx = 0, mz = 0;
      if (d > 1e-6) { mx = dx / d * (r - d); mz = dz / d * (r - d); }
      else {
        const l = lx - x0, rr = x1 - lx, t = lz - z0, b = z1 - lz, m = Math.min(l, rr, t, b);
        if (m === l) mx = x0 - r - lx; else if (m === rr) mx = x1 + r - lx; else if (m === t) mz = z0 - r - lz; else mz = z1 + r - lz;
      }
      if (o.ob) { p.x += mx * o.cs - mz * o.sn; p.z += mx * o.sn + mz * o.cs; } else { p.x += mx; p.z += mz; }
    }
  }
}
