/* The city's rules without a renderer, a page or a clock of its own.
   createSim({ seed, map }) -> { step(inputs), advance(seconds, read), hash(), save(), load(bytes), view }
   - fixed tick (HZ); one entry point, step(inputs)
   - every number lives in one ArrayBuffer of flat columns, so a state is a
     memcpy, a hash is one pass, and the layout can move to Wasm as it is
   - randomness comes from the state itself, so a save replays
   map = { nodes: Float64Array [x, z, ...], links: Int32Array [a, b, ...], halfWidth }  (streets between crossings)
   inputs = { throttle, brake, steer, moveX, moveZ, run, use, fire, crime }            (one player; plain numbers) */
export const HZ = 60, DT = 1 / HZ;
const TAU = Math.PI * 2, LANE = 2.1, SEARCH_S = [0, 14, 20, 28, 38, 50];
export const MODE = Object.freeze({ DRIVE: 0, QUEUE: 1, PANIC: 2, CHASE: 3, SEARCH: 4, BLOCK: 5, GONE: 6 });
export const WALK = Object.freeze({ STROLL: 0, TALK: 1, WAIT: 2, FLEE: 3 });

// name, type, how many numbers a row holds
const COLUMNS = (cars, peds) => [
  ["g", "Float64", 24], ["i", "Int32", 16],
  ["cx", "Float64", cars], ["cz", "Float64", cars], ["ca", "Float64", cars], ["cv", "Float64", cars], ["cs", "Float64", cars], ["cw", "Float64", cars], ["cl", "Float64", cars], ["ct", "Float64", cars], ["cd", "Float64", cars],
  ["link", "Int32", cars], ["dir", "Int32", cars], ["cm", "Int32", cars], ["lane", "Int32", cars],
  ["px", "Float64", peds], ["pz", "Float64", peds], ["pa", "Float64", peds], ["pv", "Float64", peds], ["pp", "Float64", peds], ["pt", "Float64", peds], ["plink", "Int32", peds], ["pdir", "Int32", peds], ["pm", "Int32", peds], ["pal", "Int32", peds]
];
const G = { px: 0, pz: 1, pa: 2, pvx: 3, pvz: 4, spin: 5, heat: 6, seenX: 7, seenZ: 8, unseen: 9, damage: 10, gun: 11, time: 12 };
const I = { rng: 0, tick: 1, inCar: 2, stars: 3, cops: 4, was: 5, shots: 6, lost: 7, backup: 8 };
const wrap = (a) => a - TAU * Math.floor((a + Math.PI) / TAU), clamp = (x, a, b) => x < a ? a : x > b ? b : x;

export function createSim({ seed = 1, map, cars = 80, police = 8, peds = 160 }) {
  const N = cars + police, cols = COLUMNS(N, peds), W = { Float64: 8, Int32: 4 };
  let size = 0; for (const c of cols) { size = Math.ceil(size / 8) * 8; c.push(size); size += c[2] * W[c[1]]; } size = Math.ceil(size / 8) * 8;
  const bytes = new Uint8Array(size), S = {}; for (const [n, t, len, at] of cols) S[n] = new globalThis[t + "Array"](bytes.buffer, at, len);
  const { g, i, cx, cz, ca, cv, cs, cw, cl, ct, cd, link, dir, cm, lane, px, pz, pa, pv, pp, pt, plink, pdir, pm, pal } = S;
  // the streets: never written after this, so not part of the state
  const { nodes, links, halfWidth = 6 } = map, L = links.length / 2, len = new Float64Array(L), tx = new Float64Array(L), tz = new Float64Array(L), out = Array.from({ length: nodes.length / 2 }, () => []);
  for (let k = 0; k < L; k++) { const a = links[k * 2], b = links[k * 2 + 1], x = nodes[b * 2] - nodes[a * 2], z = nodes[b * 2 + 1] - nodes[a * 2 + 1], d = Math.sqrt(x * x + z * z); len[k] = d; tx[k] = x / d; tz[k] = z / d; out[a].push(k * 2); out[b].push(k * 2 + 1); }
  const order = new Int32Array(N), head = new Int32Array(L * 2), next = new Int32Array(N);
  const rnd = () => { let t = i[I.rng] = i[I.rng] + 0x6d2b79f5 | 0; t = Math.imul(t ^ t >>> 15, t | 1); t ^= t + Math.imul(t ^ t >>> 7, t | 61); return ((t ^ t >>> 14) >>> 0) / 4294967296; };
  const at = (k, d, s, off) => { const a = links[k * 2 + (d > 0 ? 0 : 1)], x = tx[k] * d, z = tz[k] * d; return [nodes[a * 2] + x * s - z * off, nodes[a * 2 + 1] + z * s + x * off]; };
  const green = (k, d) => { const n = links[k * 2 + (d > 0 ? 1 : 0)]; if (out[n].length < 3) return true; const phase = (g[G.time] * .1 + n * .37) % 2, ns = Math.abs(tz[k]) > Math.abs(tx[k]); return ns ? phase < .86 : phase >= 1 && phase < 1.86; };
  const turn = (k, d, want) => { const n = links[k * 2 + (d > 0 ? 1 : 0)], o = out[n]; let best = -1, score = 1e18; for (const e of o) { const q = e >> 1, dd = e & 1 ? -1 : 1; if (q === k && o.length > 1) continue; let c = rnd(); if (want) { const m = links[q * 2 + (dd > 0 ? 1 : 0)]; c = (nodes[m * 2] - want[0]) ** 2 + (nodes[m * 2 + 1] - want[1]) ** 2; } if (c < score) { score = c; best = e; } } return best; };

  i[I.rng] = seed | 0; i[I.inCar] = 0; g[G.px] = nodes[0] + halfWidth + 1.4; g[G.pz] = nodes[1] + halfWidth + 1.4;
  for (let c = 0; c < N; c++) { link[c] = rnd() * L | 0; dir[c] = rnd() < .5 ? 1 : -1; cs[c] = (.1 + .8 * rnd()) * len[link[c]]; cw[c] = 10 + 4 * rnd(); lane[c] = rnd() < .5 ? 0 : 1; cl[c] = lane[c]; cm[c] = c < cars ? MODE.DRIVE : MODE.GONE; const p = at(link[c], dir[c], cs[c], LANE + cl[c] * 2.9); cx[c] = p[0]; cz[c] = p[1]; ca[c] = Math.atan2(tx[link[c]] * dir[c], tz[link[c]] * dir[c]); }
  for (let c = 0; c < peds; c++) { plink[c] = rnd() * L | 0; pdir[c] = rnd() < .5 ? 1 : -1; pp[c] = rnd() * len[plink[c]]; pv[c] = 1.05 + rnd() * .6; pal[c] = -1; }

  function player(q) {
    const inCar = i[I.inCar], use = q.use ? 1 : 0;
    if (use && !(i[I.was] & 1)) {
      if (inCar) { if (g[G.pvx] ** 2 + g[G.pvz] ** 2 < 9) { i[I.inCar] = 0; g[G.px] += Math.cos(g[G.pa]) * 1.6; g[G.pz] -= Math.sin(g[G.pa]) * 1.6; g[G.pvx] = g[G.pvz] = 0; } }
      else { let best = -1, d0 = 9; for (let c = 0; c < N; c++) { if (cm[c] === MODE.GONE) continue; const d = (cx[c] - g[G.px]) ** 2 + (cz[c] - g[G.pz]) ** 2; if (d < d0) { d0 = d; best = c; } }
        if (best >= 0) { i[I.inCar] = 1; g[G.px] = cx[best]; g[G.pz] = cz[best]; g[G.pa] = ca[best]; g[G.pvx] = g[G.pvz] = 0; cm[best] = MODE.GONE; g[G.heat] += best >= cars ? 2 : .6; } }
    }
    i[I.was] = use;
    if (i[I.inCar]) {
      // a single-track car: grip saturates, so the tail can step out and be caught
      const s = Math.sin(g[G.pa]), c = Math.cos(g[G.pa]); let vf = g[G.pvx] * s + g[G.pvz] * c, vs = g[G.pvx] * c - g[G.pvz] * s;
      const th = clamp(q.throttle || 0, -1, 1), br = clamp(q.brake || 0, 0, 1), st = clamp(q.steer || 0, -1, 1) * .55 / (1 + Math.abs(vf) * .045);
      const hurt = 1 - .5 * g[G.damage], drive = th > 0 ? th * 7.2 * hurt * (1 - clamp(vf / 48, 0, 1)) : th * 4.5;
      vf += (drive - Math.sign(vf) * br * 9.2 - vf * Math.abs(vf) * .0009 - vf * .035) * DT; if (br && Math.abs(vf) < .15) vf = 0;
      const want = vf * Math.tan(st) / 2.7, grip = 8.6, slip = Math.abs(vs) + Math.abs(vf * want) * .06;
      g[G.spin] += clamp(want - g[G.spin], -6 * DT, 6 * DT); const cap = grip / Math.max(3, Math.abs(vf)); g[G.spin] = clamp(g[G.spin], -cap * 1.25, cap * 1.25);
      vs -= vs * Math.min(1, grip / (1 + slip) * DT); g[G.pa] = wrap(g[G.pa] + g[G.spin] * DT);
      const s2 = Math.sin(g[G.pa]), c2 = Math.cos(g[G.pa]), vx = vf * s + vs * c, vz = vf * c - vs * s; g[G.pvx] = vx + (vf * s2 - vf * s) * .25; g[G.pvz] = vz + (vf * c2 - vf * c) * .25;
      for (let k = 0; k < N; k++) { if (cm[k] === MODE.GONE) continue; const dx = cx[k] - g[G.px], dz = cz[k] - g[G.pz], d2 = dx * dx + dz * dz; if (d2 > 7.3 || d2 === 0) continue;
        const d = Math.sqrt(d2), nx = dx / d, nz = dz / d, hit = g[G.pvx] * nx + g[G.pvz] * nz; g[G.px] -= nx * (2.7 - d); g[G.pz] -= nz * (2.7 - d); if (hit > 0) { g[G.pvx] -= nx * hit * 1.1; g[G.pvz] -= nz * hit * 1.1; cv[k] *= .4; if (hit > 3) { g[G.damage] = Math.min(1, g[G.damage] + hit * .012); cd[k] = Math.min(1, cd[k] + hit * .03); ct[k] = 6; if (k >= cars) g[G.heat] += .5; else if (cm[k] !== MODE.PANIC) cm[k] = MODE.PANIC; } } }
    } else {
      const mx = q.moveX || 0, mz = q.moveZ || 0, m = Math.sqrt(mx * mx + mz * mz), v = m > .05 ? (q.run ? 5.6 : 1.9) / Math.max(1, m) : 0, k = Math.min(1, DT * (v ? 9 : 13));
      g[G.pvx] += (mx * v - g[G.pvx]) * k; g[G.pvz] += (mz * v - g[G.pvz]) * k; if (m > .05) g[G.pa] = wrap(g[G.pa] + wrap(Math.atan2(mx, mz) - g[G.pa]) * Math.min(1, DT * 11));
    }
    g[G.px] += g[G.pvx] * DT; g[G.pz] += g[G.pvz] * DT;
    g[G.gun] = Math.max(0, g[G.gun] - DT); if (q.fire && !g[G.gun]) { g[G.gun] = .18; i[I.shots]++; g[G.heat] += .12; scare(38); }
    if (q.crime) g[G.heat] += q.crime;
  }
  function scare(r) {
    for (let k = 0; k < peds; k++) if ((px[k] - g[G.px]) ** 2 + (pz[k] - g[G.pz]) ** 2 < r * r) { pm[k] = WALK.FLEE; pt[k] = 5 + 5 * rnd(); pal[k] = -1; }
    for (let k = 0; k < cars; k++) if (cm[k] < MODE.PANIC && (cx[k] - g[G.px]) ** 2 + (cz[k] - g[G.pz]) ** 2 < r * r * .8) { cm[k] = MODE.PANIC; ct[k] = 6 + 4 * rnd(); }
  }
  // no walls in here: buildings fill the blocks, so two points see each other along a street or close up
  const sees = (x, z) => { const dx = g[G.px] - x, dz = g[G.pz] - z, d2 = dx * dx + dz * dz; if (d2 < 260) return true; if (d2 > 95 * 95) return false; return Math.abs(dx) < halfWidth * 1.7 || Math.abs(dz) < halfWidth * 1.7; };
  function law() {
    const now = Math.min(5, Math.floor(g[G.heat])); if (now > i[I.stars]) { i[I.stars] = now; g[G.unseen] = 0; g[G.seenX] = g[G.px]; g[G.seenZ] = g[G.pz]; i[I.backup]++; }
    const s = i[I.stars]; if (!s) { g[G.heat] = Math.max(0, g[G.heat] - DT * .02); return; }
    let seen = false; for (let k = cars; k < N; k++) if (cm[k] !== MODE.GONE && sees(cx[k], cz[k])) { seen = true; break; }
    if (seen) { g[G.unseen] = 0; g[G.seenX] = g[G.px]; g[G.seenZ] = g[G.pz]; } else g[G.unseen] += DT;
    if (g[G.unseen] > SEARCH_S[s]) { i[I.stars] = 0; g[G.heat] = 0; g[G.unseen] = 0; i[I.lost]++; for (let k = cars; k < N; k++) if (cm[k] !== MODE.GONE) { cm[k] = MODE.DRIVE; ct[k] = 12; } return; }
    // units on the case; the third star starts blocking roads ahead
    const units = Math.min(police, 1 + s + (s > 2 ? s - 2 : 0)); let on = 0; for (let k = cars; k < N; k++) if (cm[k] !== MODE.GONE) on++;
    if (on < units && i[I.tick] % 90 === 0) for (let k = cars; k < N; k++) if (cm[k] === MODE.GONE) {
      let best = -1, d0 = 1e18; for (let t = 0; t < 10; t++) { const q = rnd() * L | 0, p = at(q, 1, len[q] / 2, 0), d = (p[0] - g[G.seenX]) ** 2 + (p[1] - g[G.seenZ]) ** 2; if (d > 90 * 90 && d < d0) { d0 = d; best = q; } }
      if (best < 0) break; link[k] = best; dir[k] = 1; cs[k] = len[best] / 2; cv[k] = 8; cl[k] = lane[k] = 0; cd[k] = 0; cm[k] = s > 2 && (k - cars) % 3 === 2 ? MODE.BLOCK : MODE.CHASE; ct[k] = 0; break; }
    for (let k = cars; k < N; k++) if (cm[k] === MODE.CHASE || cm[k] === MODE.SEARCH) cm[k] = seen ? MODE.CHASE : MODE.SEARCH;
  }
  // nobody in that lane between s0 and s1, counting cars on their way into it
  const clear = (me, k, d, l, s0, s1) => { for (let a = 0; a < N; a++) if (a !== me && link[a] === k && dir[a] === d && cm[a] !== MODE.GONE && cs[a] > s0 && cs[a] < s1 && (Math.abs(cl[a] - l) < .9 || Math.abs(lane[a] - l) < .9)) return false; return true; };
  function traffic() {
    // who is ahead of whom, per street and direction: a list sorted back to front
    head.fill(-1); let n = 0; for (let c = 0; c < N; c++) if (cm[c] !== MODE.GONE) { let j = n++; while (j > 0 && cs[order[j - 1]] < cs[c]) { order[j] = order[j - 1]; j--; } order[j] = c; }
    for (let o = 0; o < n; o++) {
      const c = order[o], k = link[c], h = k * 2 + (dir[c] > 0 ? 0 : 1), cop = cm[c] >= MODE.CHASE, panic = cm[c] === MODE.PANIC; let gap = 1e9, lead = 0, other = 1e9;
      for (let a = head[h]; a >= 0; a = next[a]) { const d = cs[a] - cs[c] - 5; if (Math.abs(cl[a] - cl[c]) < .6) { if (d < gap) { gap = d; lead = cv[a]; } } else if (d < other) other = d; }
      next[c] = head[h]; head[h] = c;
      const left = len[k] - cs[c] - halfWidth - 2; if (!cop && !panic && left > 0 && left < 60 && !green(k, dir[c]) && left < gap) { gap = left; lead = 0; }
      { const x = tx[k] * dir[c], z = tz[k] * dir[c], dx = g[G.px] - cx[c], dz = g[G.pz] - cz[c], f = dx * x + dz * z, r = Math.abs(dx * z - dz * x); if (!cop && f > 0 && f < 40 && r < 1.9 && f - 4 < gap) { gap = f - 4; lead = Math.max(0, g[G.pvx] * x + g[G.pvz] * z); } }
      // follow the car ahead: ease off early, stop with a car's gap (IDM)
      const v0 = (cw[c] + (panic ? 9 : 0) + (cop ? 14 : 0)) * (1 - .5 * cd[c]), v = cv[c], want = 2 + v * 1.25 + v * (v - lead) / 6.6, acc = 2.4 * (cop ? 2 : panic ? 1.7 : 1);
      const a = acc * (1 - (v / v0) ** 4 - (gap < 200 ? (Math.max(0, want) / Math.max(.6, gap)) ** 2 : 0)); cv[c] = clamp(v + clamp(a, -8.5, acc) * DT, 0, 40);
      if (cm[c] === MODE.BLOCK) { if (cs[c] > len[k] * .5) cv[c] = 0; }
      if (cm[c] === MODE.QUEUE && cv[c] > 1) cm[c] = MODE.DRIVE; else if (cm[c] === MODE.DRIVE && cv[c] < .3) cm[c] = MODE.QUEUE;
      ct[c] -= DT; if (panic && ct[c] <= 0) cm[c] = MODE.DRIVE; else if (c >= cars && cm[c] === MODE.DRIVE && !i[I.stars] && ct[c] <= 0) cm[c] = MODE.GONE;
      if (gap < 24 && lead < v0 - 2.5 && other > gap + 14 && left > 25 && cs[c] > 12 && Math.abs(cl[c] - lane[c]) < .01 && clear(c, k, dir[c], lane[c] ^ 1, cs[c] - 14, cs[c] + 12)) lane[c] ^= 1;
      cl[c] += clamp(lane[c] - cl[c], -.45 * DT, .45 * DT) * (cv[c] > 1 ? 1.4 : 0); cs[c] += cv[c] * DT;
      if (cs[c] > len[k]) { const goal = cop ? (cm[c] === MODE.SEARCH ? [g[G.seenX] + (rnd() - .5) * 160, g[G.seenZ] + (rnd() - .5) * 160] : [g[G.seenX], g[G.seenZ]]) : null, e = turn(k, dir[c], goal); if (!clear(c, e >> 1, e & 1 ? -1 : 1, cl[c], -1, 8)) { cs[c] = len[k]; cv[c] = 0; continue; } cs[c] -= len[k]; link[c] = e >> 1; dir[c] = e & 1 ? -1 : 1; if (!cop && !panic) cv[c] = Math.min(cv[c], 6); }
      const p = at(link[c], dir[c], cs[c], LANE + cl[c] * 2.9), q = Math.min(1, DT * 7), ax = p[0] - cx[c], az = p[1] - cz[c]; cx[c] += ax * q; cz[c] += az * q; if (ax * ax + az * az > .02) ca[c] = wrap(ca[c] + wrap(Math.atan2(ax, az) - ca[c]) * q);
    }
  }
  function crowd() {
    const fast = g[G.pvx] ** 2 + g[G.pvz] ** 2 > 30 && i[I.inCar];
    for (let c = 0; c < peds; c++) {
      const dx = px[c] - g[G.px], dz = pz[c] - g[G.pz], near = dx * dx + dz * dz; pt[c] -= DT;
      if (fast && near < 36 && pm[c] !== WALK.FLEE) { pm[c] = WALK.FLEE; pt[c] = 3 + 2 * rnd(); }
      if (pm[c] === WALK.FLEE) { const d = Math.sqrt(near) || 1; px[c] += dx / d * 4.6 * DT; pz[c] += dz / d * 4.6 * DT; pa[c] = Math.atan2(dx, dz); if (pt[c] > 0) continue; pm[c] = WALK.STROLL; pt[c] = 4; }
      if (pm[c] === WALK.TALK) { const o = pal[c]; if (o >= 0 && pm[o] === WALK.TALK) pa[c] = Math.atan2(px[o] - px[c], pz[o] - pz[c]); if (pt[c] > 0) continue; pm[c] = WALK.STROLL; pal[c] = -1; pt[c] = 8 + 20 * rnd(); }
      const k = plink[c]; pp[c] += pv[c] * DT; if (pp[c] > len[k]) { const e = turn(k, pdir[c], null); pp[c] = 0; plink[c] = e >> 1; pdir[c] = e & 1 ? -1 : 1; }
      const p = at(plink[c], pdir[c], pp[c], halfWidth + 1.6 + .8 * Math.sin(c * 2.4)), q = Math.min(1, DT * 2.5), ax = p[0] - px[c], az = p[1] - pz[c], d = Math.sqrt(ax * ax + az * az) || 1, m = Math.min(d, Math.max(pv[c] * 1.6 * DT, d * q * .2)); px[c] += ax / d * m; pz[c] += az / d * m; if (d > .02) pa[c] = Math.atan2(ax, az);
      // two people going opposite ways sometimes stop for a word
      if (pt[c] <= 0 && (i[I.tick] + c) % 30 === 0) { pt[c] = 2; const o = rnd() * peds | 0; if (o !== c && pm[o] === WALK.STROLL && plink[o] === plink[c] && (px[o] - px[c]) ** 2 + (pz[o] - pz[c]) ** 2 < 6) { pm[c] = pm[o] = WALK.TALK; pal[c] = o; pal[o] = c; pt[c] = pt[o] = 6 + 14 * rnd(); } }
    }
  }
  const NONE = Object.freeze({}); let debt = 0;
  function step(inputs) { player(inputs || NONE); law(); traffic(); crowd(); i[I.tick]++; g[G.time] = i[I.tick] * DT; }
  return {
    step,
    // wall-clock seconds in, whole ticks out; read(tick) supplies that tick's inputs
    advance(seconds, read) { debt = Math.min(debt + seconds * HZ, 15); let n = 0; while (debt >= 1 - 1e-7) { debt -= 1; step(read ? read(i[I.tick]) : null); n++; } return n; },
    hash() { const w = new Uint32Array(bytes.buffer); let h = 0x811c9dc5; for (let k = 0; k < w.length; k++) h = Math.imul(h ^ w[k], 0x01000193); return h >>> 0; },
    save: () => bytes.slice(), load(b) { bytes.set(b); },
    view: S, counts: { cars, police, peds }, get tick() { return i[I.tick]; }, get stars() { return i[I.stars]; }, get inCar() { return !!i[I.inCar]; }, get escapes() { return i[I.lost]; },
    get player() { return { x: g[G.px], z: g[G.pz], a: g[G.pa], vx: g[G.pvx], vz: g[G.pvz], damage: g[G.damage] }; }
  };
}

/* A game's street list ({ pts: [[x, z], ...] | [{x, z}, ...] }) as the sim's graph: ends that meet share a node. */
export function graphOf(roads, halfWidth = 6) {
  const nodes = [], links = [], ids = new Map(), id = (x, z) => { const k = Math.round(x / 4) + "," + Math.round(z / 4); if (!ids.has(k)) { ids.set(k, nodes.length / 2); nodes.push(x, z); } return ids.get(k); };
  for (const r of roads) for (let k = 1; k < r.pts.length; k++) { const a = r.pts[k - 1], b = r.pts[k], i = id(a[0] ?? a.x, a[1] ?? a.z), j = id(b[0] ?? b.x, b[1] ?? b.z); if (i !== j) links.push(i, j); }
  return { nodes: Float64Array.from(nodes), links: Int32Array.from(links), halfWidth };
}
/* An empty grid town, for tests and tools. */
export function gridTown(n = 6, block = 90) {
  const nodes = [], links = []; for (let z = 0; z < n; z++) for (let x = 0; x < n; x++) { nodes.push(x * block, z * block); if (x) links.push(z * n + x - 1, z * n + x); if (z) links.push((z - 1) * n + x, z * n + x); }
  return { nodes: Float64Array.from(nodes), links: Int32Array.from(links), halfWidth: 6 };
}
