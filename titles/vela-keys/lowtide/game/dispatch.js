/* The department's brain, kept apart from the officers themselves (police.js):

   - Difficulty: Easy (default), Normal, or Hard (Rockstar-intensity), from Settings > Police.
   - Performance Profiles: Very Low (Chromebook), Low (Chromebook / integrated GPU), and High
     (Chrome on Mac / Apple Silicon / desktop GPU). Both Chromebook and High share the exact same
     intelligent tactics (never passing the player, corner steering, honest LKP search, PIT/box-in);
     the profile scales unit caps, raycast budgets, IK update rate, and corpse retention so
     Chromebooks stay locked at smooth FPS while High delivers full multi-squad Rockstar chaos.
   - Search cells: when they lose you, the roads around where you were last seen are cut into ~40 m cells.
     Each unit takes the nearest cell nobody has checked (leaning the way you were heading) and clears it by
     driving or walking it. Cleared cells go grey on the radar, so you can watch the net close.
   - Perimeter posts: points on a ring round the last known position, at road points, for parked units.

   Nothing here runs per frame: cells are cut once when the case changes, then only looked up. */

const pick = (L) => L[(Math.random() * L.length) | 0];
const rnd = (a, b) => a + Math.random() * (b - a);

export const DIFFS = {
  easy: {
    name: "Easy",
    spotMin: 1.15,         // seconds of "suspicious" before an officer is sure it's you
    lostGrace: 2.2,        // seconds of LOS break before switching from Pursuing to Searching
    radio: [1.4, 2.6],     // seconds from a sighting to the call going out on the radio
    aim: 0.72,             // multiplier on every police hit chance
    taseAim: 0.72,         // 1★ taser hit chance before player sprint/dodge reduction
    searchCap: 16,         // seconds of cold search per star before they give up
    perim: 2,              // parked perimeter units (also capped by perf tier)
    lightMul: 0.65,        // sight range in the dark / heavy rain (1 = no change)
    pitAggro: 0.75,        // how aggressively cruisers attempt PIT / box-in
    attackTokens: 2,       // max simultaneous officers firing bursts
    flankWeight: 0.75,     // tendency to pick flanking cover over frontal suppression
    coverCadence: 3.6,     // seconds between cover re-evaluations
    reheatDelay: 20        // seconds before cleared cells adjacent to hot cells slowly re-dirty
  },
  normal: {
    name: "Normal",
    spotMin: 0.65,
    lostGrace: 3.1,
    radio: [0.75, 1.4],
    aim: 1.0,
    taseAim: 0.85,
    searchCap: 24,
    perim: 4,
    lightMul: 0.82,
    pitAggro: 1.0,
    attackTokens: 3,
    flankWeight: 1.0,
    coverCadence: 2.8,
    reheatDelay: 15
  },
  hard: {
    name: "Hard",
    spotMin: 0.45,
    lostGrace: 4.0,
    radio: [0.45, 0.95],
    aim: 1.22,
    taseAim: 0.92,
    searchCap: 32,
    perim: 4,
    lightMul: 0.9,
    pitAggro: 1.25,
    attackTokens: 4,
    flankWeight: 1.25,
    coverCadence: 2.2,
    reheatDelay: 11
  }
};

/* Tier 0 = High Performance (Chrome on Macs / Apple Silicon / desktop GPU)
   Tier 1 = Low (Chromebooks / integrated GPU)
   Tier 2 = Very Low (low-end / Celeron / ARM Chromebooks) */
export const PERF_TIERS = [
  {
    name: "high",
    cars: [0, 2, 3, 4, 5, 6, 5],
    patrols: 2,
    perimCap: 4,
    roadblocks: 2,
    swatVans: [0, 0, 0, 0, 1, 2, 2],
    lookHz: 0.12,          // sight / awareness check interval (s)
    planInterval: 0.75,    // A* route replan cadence (s)
    footRays: 5,           // local obstacle avoidance rays per foot officer
    ikRange: 55,           // full bone IK distance (m)
    ikSkip: 1,             // update IK every N frames
    corpseLife: 36,        // seconds before off-screen dead cop recycles
    susPool: 3,            // simultaneous ?/! awareness indicators
    wallCoverRays: 8,
    maxActiveFoot: 12,
    heliSmokeRate: 14,
    rocketSmokeRate: 40
  },
  {
    name: "low",
    cars: [0, 1, 2, 3, 3, 4, 4],
    patrols: 1,
    perimCap: 2,
    roadblocks: 1,
    swatVans: [0, 0, 0, 0, 1, 1, 1],
    lookHz: 0.2,
    planInterval: 1.1,
    footRays: 3,
    ikRange: 34,
    ikSkip: 2,
    corpseLife: 22,
    susPool: 2,
    wallCoverRays: 6,
    maxActiveFoot: 6,
    heliSmokeRate: 8,
    rocketSmokeRate: 20
  },
  {
    name: "verylow",
    cars: [0, 1, 2, 2, 3, 3, 3],
    patrols: 1,
    perimCap: 1,
    roadblocks: 1,
    swatVans: [0, 0, 0, 0, 1, 1, 1],
    lookHz: 0.25,
    planInterval: 1.45,
    footRays: 2,
    ikRange: 24,
    ikSkip: 3,
    corpseLife: 14,
    susPool: 1,
    wallCoverRays: 4,
    maxActiveFoot: 4,
    heliSmokeRate: 4,
    rocketSmokeRate: 10
  }
];

export function perfProfile(tier = 0) {
  return PERF_TIERS[Math.max(0, Math.min(2, tier | 0))];
}

let _diffKey = null, _diffVal = DIFFS.easy;
export function difficulty() {
  const S = typeof window !== "undefined" && window.LT_SET;
  const v = S && S.get ? S.get("police") : null;
  if (v === _diffKey) return _diffVal;
  _diffKey = v;
  _diffVal = v === "hard" ? DIFFS.hard : v === "normal" ? DIFFS.normal : DIFFS.easy;
  return _diffVal;
}

export const radioDelay = (D) => rnd(D.radio[0], D.radio[1]);

export const RADIO = {
  sus: ["Hold on... that might be them.", "Dispatch, stand by, possible eyes on.", "Wait. Is that our suspect?"],
  call: ["Dispatch, I have eyes on the suspect!", "Suspect spotted, all units!", "Got them! Sending my location!"],
  lostSpotter: ["Unit's not answering...", "Dispatch, lost contact with a unit."],
  cell: ["Block's clear.", "Nothing here, moving on.", "Area clear, next block."],
  perimeter: ["Perimeter's up, nobody gets out.", "Units holding the corners.", "Setting up a perimeter."],
  heard: ["Shots heard, moving to check.", "Dispatch, shots in my area.", "Heard gunfire, heading over."],
  sweep: ["Out on foot, checking the block.", "Taking a walk round. Watch the corners."],
  foundCar: ["Found the vehicle. It's empty, they're on foot.", "Suspect's car is here, nobody in it. Start with this block."],
  cold: ["Dispatch, possible break-in reported. Units respond.", "We've got a robbery call, suspect is gone."],
  boxIn: ["Boxing them in!", "Cutting off their lane, hold steady!", "Pinning the suspect vehicle!"],
  pit: ["Moving in for a PIT!", "Taking out their rear quarter!", "Executing PIT maneuver!"],
  stolenCop: ["Dispatch, suspect is driving a stolen PD cruiser!", "Alert: that's one of our patrol cars!"],
  flank: ["Moving to flank!", "Pushing around their side!", "Flanking left — keep them pinned!"],
  footDeploy: ["Suspect's on foot, bailing out!", "Units dismounting, moving in!", "On foot! Cut off the alleys!"],
  suppress: ["Laying down covering fire!", "Pinning them down — move!", "Covering fire, flank around!"],
  fallBack: ["Taking heavy fire, falling back to cover!", "I'm hit, getting behind cover!"]
};
export const line = (k) => pick(RADIO[k] || RADIO.call);

const CELL = 40;
function gridKey(gx, gz) {
  return ((gx + 2048) << 12) | ((gz + 2048) & 0xfff);
}

export class SearchGrid {
  constructor(lanes) {
    // every other lane point + road priority weight (arterial intersections make stronger perimeter posts)
    const xs = [], zs = [], wt = [];
    for (const l of lanes || []) {
      const deg = (l.to && l.to.deg ? l.to.deg : 2) + (l.major ? 2 : 0);
      for (let i = 0; i < l.pts.length; i += 2) {
        xs.push(l.pts[i].x);
        zs.push(l.pts[i].z);
        wt.push(deg);
      }
    }
    this.px = Float32Array.from(xs);
    this.pz = Float32Array.from(zs);
    this.pw = Uint8Array.from(wt);
    this.cells = [];
    this._pool = [];
    this._radar = [];
    this._radarPool = [];
    this._map = new Map();
    this.cx = 0; this.cz = 0; this.r = 0; this.hx = 0; this.hz = 0;
  }

  // Cut roads within r of (cx, cz) into pooled probability heat cells; (hx, hz) = predicted travel heading.
  build(cx, cz, r, hx = cx, hz = cz) {
    const map = this._map; map.clear();
    const r2 = r * r;
    const cells = this.cells; cells.length = 0;
    const radar = this._radar; radar.length = 0;
    let poolIdx = 0;

    for (let i = 0; i < this.px.length; i++) {
      const x = this.px[i], z = this.pz[i], dx = x - cx, dz = z - cz;
      if (dx * dx + dz * dz > r2) continue;
      const gx = Math.floor(x / CELL), gz = Math.floor(z / CELL);
      const k = gridKey(gx, gz);
      let c = map.get(k);
      if (!c) {
        c = this._pool[poolIdx];
        if (!c) c = this._pool[poolIdx] = { gx: 0, gz: 0, x: 0, z: 0, best: Infinity, done: false, owner: -1, heat: 1, clearedAt: -Infinity, idx: 0 };
        c.gx = gx; c.gz = gz; c.x = x; c.z = z; c.best = Infinity;
        c.done = false; c.owner = -1; c.heat = 1; c.clearedAt = -Infinity; c.idx = poolIdx;
        map.set(k, c);
        cells.push(c);
        let rc = this._radarPool[poolIdx];
        if (!rc) rc = this._radarPool[poolIdx] = { x: 0, z: 0, s: CELL, done: false, heat: 1 };
        rc.x = (gx + 0.5) * CELL; rc.z = (gz + 0.5) * CELL; rc.s = CELL; rc.done = false; rc.heat = 1;
        radar.push(rc);
        poolIdx++;
      }
      const mx = (gx + 0.5) * CELL, mz = (gz + 0.5) * CELL, d = (x - mx) ** 2 + (z - mz) ** 2;
      if (d < c.best) { c.best = d; c.x = x; c.z = z; }
    }

    // Seed initial probability heat higher along predicted travel vector (cx,cz)->(hx,hz)
    const invR = 1 / Math.max(1, r);
    for (let i = 0; i < cells.length; i++) {
      const c = cells[i];
      const dh = Math.hypot(c.x - hx, c.z - hz) * invR;
      c.heat = Math.max(0.45, Math.min(1, 1.05 - dh * 0.45));
      radar[i].heat = c.heat;
    }
    this.cx = cx; this.cz = cz; this.r = r; this.hx = hx; this.hz = hz;
    return cells.length;
  }

  clearAll() {
    this.cells.length = 0;
    this._radar.length = 0;
    this._map.clear();
  }

  // Release any cell claimed by an owner (called on recall/death so cells never deadlock).
  releaseOwner(owner) {
    for (let i = 0; i < this.cells.length; i++) {
      if (this.cells[i].owner === owner) this.cells[i].owner = -1;
    }
  }

  // Slowly diffuse uncertainty from hot cells into stale cleared neighbors so stealth evasion stays dynamic.
  diffuse(dt, now, reheatDelay = 15) {
    const cells = this.cells;
    if (!cells.length) return;
    const map = this._map;
    for (let i = 0; i < cells.length; i++) {
      const c = cells[i];
      if (!c.done || now - c.clearedAt < reheatDelay) continue;
      let maxNb = 0;
      const n1 = map.get(gridKey(c.gx + 1, c.gz)); if (n1 && n1.heat > maxNb) maxNb = n1.heat;
      const n2 = map.get(gridKey(c.gx - 1, c.gz)); if (n2 && n2.heat > maxNb) maxNb = n2.heat;
      const n3 = map.get(gridKey(c.gx, c.gz + 1)); if (n3 && n3.heat > maxNb) maxNb = n3.heat;
      const n4 = map.get(gridKey(c.gx, c.gz - 1)); if (n4 && n4.heat > maxNb) maxNb = n4.heat;
      if (maxNb > 0.45) {
        c.heat = Math.min(0.55, c.heat + dt * 0.045 * maxNb);
        if (c.heat >= 0.42) c.done = false;
        const rc = this._radar[i];
        if (rc) { rc.done = c.done; rc.heat = c.heat; }
      }
    }
  }

  // Next cell a unit should sweep: minimizes distance + heading offset, weighted by probability heat.
  assign(owner, ux, uz) {
    let best = null, bs = Infinity;
    for (let i = 0; i < this.cells.length; i++) {
      const c = this.cells[i];
      if (c.done || (c.owner >= 0 && c.owner !== owner)) continue;
      const heatBonus = (1 - c.heat) * 55;
      const s = Math.hypot(c.x - ux, c.z - uz) + 0.65 * Math.hypot(c.x - this.hx, c.z - this.hz) + heatBonus;
      if (s < bs) { bs = s; best = c; }
    }
    for (let i = 0; i < this.cells.length; i++) if (this.cells[i].owner === owner && this.cells[i] !== best) this.cells[i].owner = -1;
    if (best) best.owner = owner;
    return best;
  }

  // Nearest unchecked cell within maxDist (for on-foot officers sweeping nearby blocks)
  assignNear(owner, ux, uz, maxDist = 65) {
    let best = null, bs = maxDist;
    for (let i = 0; i < this.cells.length; i++) {
      const c = this.cells[i];
      if (c.done || (c.owner >= 0 && c.owner !== owner)) continue;
      const d = Math.hypot(c.x - ux, c.z - uz) - c.heat * 8;
      if (d < bs) { bs = d; best = c; }
    }
    if (best) {
      for (let i = 0; i < this.cells.length; i++) if (this.cells[i].owner === owner && this.cells[i] !== best) this.cells[i].owner = -1;
      best.owner = owner;
    }
    return best;
  }

  // Anyone near a cell's point clears it; returns how many it cleared.
  clearNear(x, z, r, now = 0) {
    let n = 0;
    const r2 = r * r;
    for (let i = 0; i < this.cells.length; i++) {
      const c = this.cells[i];
      if (!c.done && Math.abs(c.x - x) < r && Math.abs(c.z - z) < r) {
        const dx = c.x - x, dz = c.z - z;
        if (dx * dx + dz * dz < r2) {
          c.done = true; c.owner = -1; c.heat = 0; c.clearedAt = now;
          if (this._radar[i]) { this._radar[i].done = true; this._radar[i].heat = 0; }
          n++;
        }
      }
    }
    return n;
  }

  markDone(cell, now = 0) {
    if (!cell || cell.done) return;
    cell.done = true; cell.owner = -1; cell.heat = 0; cell.clearedAt = now;
    const idx = cell.idx ?? this.cells.indexOf(cell);
    if (idx >= 0 && this._radar[idx]) { this._radar[idx].done = true; this._radar[idx].heat = 0; }
  }

  get progress() {
    if (!this.cells.length) return 0;
    let n = 0;
    for (let i = 0; i < this.cells.length; i++) if (this.cells[i].done) n++;
    return n / this.cells.length;
  }
  get finished() {
    if (!this.cells.length) return false;
    for (let i = 0; i < this.cells.length; i++) if (!this.cells[i].done) return false;
    return true;
  }
  // zero-alloc radar buffer updated in place
  radar() { return this._radar; }

  // n posts on a ring round (cx, cz): favors high-degree arterial choke points around the escape ring
  posts(cx, cz, r, n) {
    const out = [], a0 = Math.random() * Math.PI * 2;
    for (let k = 0; k < n; k++) {
      const a = a0 + (k / n) * Math.PI * 2, tx = cx + Math.cos(a) * r, tz = cz + Math.sin(a) * r;
      let bi = -1, bs = Infinity;
      for (let i = 0; i < this.px.length; i++) {
        const dx = this.px[i] - tx, dz = this.pz[i] - tz; if (Math.abs(dx) > 65 || Math.abs(dz) > 65) continue;
        const rr = Math.hypot(this.px[i] - cx, this.pz[i] - cz);
        if (rr < r * 0.65 || rr > r * 1.35) continue;
        // Prefer arterial intersections / major roads (higher pw) near the ring target
        const score = Math.hypot(dx, dz) - this.pw[i] * 3.5;
        if (score < bs) { bs = score; bi = i; }
      }
      if (bi >= 0 && !out.some((p) => Math.hypot(p.x - this.px[bi], p.z - this.pz[bi]) < 25)) {
        out.push({ x: this.px[bi], z: this.pz[bi] });
      }
    }
    return out;
  }
}
