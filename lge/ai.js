// LGE AI Toolkit — modular, zero-allocation game AI primitives for browser games.
// Implements Behavior Trees, Hierarchical FSMs, Utility AI response curves,
// Blackboards, Squad Attack Tokens, Scored Tactical Cover, Staggered Perception,
// ThreatBus event propagation, Budgeted Pathfinding Queue, Binary-Heap Grid A*,
// Blended Steering with Arrival, and 2D Spatial Hashing.
// Zero external dependencies; deterministic when supplied with seeded RNG + sim time.

const SQRT2 = Math.SQRT2;
const KEY_BIAS = 1048576;
const KEY_SPAN = 2097152;

export function clamp01(v) {
  return v <= 0 ? 0 : v >= 1 ? 1 : v;
}

function hashCell(i, k) {
  const bi = i + KEY_BIAS, bk = k + KEY_BIAS;
  return (bi >= 0 && bi < KEY_SPAN && bk >= 0 && bk < KEY_SPAN) ? bi * KEY_SPAN + bk : i + "," + k;
}

/* ---------- Modular Behavior Trees ---------- */
export const BT = Object.freeze({
  FAILURE: 0,
  SUCCESS: 1,
  RUNNING: 2,

  selector(children, name = "Selector") {
    return {
      kind: "selector",
      name,
      children,
      tick(ctx, bb, dt) {
        for (let i = 0; i < children.length; i++) {
          const s = children[i].tick(ctx, bb, dt);
          if (s !== 0) return s;
        }
        return 0;
      }
    };
  },

  sequence(children, name = "Sequence") {
    return {
      kind: "sequence",
      name,
      children,
      tick(ctx, bb, dt) {
        for (let i = 0; i < children.length; i++) {
          const s = children[i].tick(ctx, bb, dt);
          if (s !== 1) return s;
        }
        return 1;
      }
    };
  },

  condition(fn, name = "Condition") {
    return {
      kind: "condition",
      name,
      tick(ctx, bb, dt) { return fn(ctx, bb, dt) ? 1 : 0; }
    };
  },

  action(fn, name = "Action") {
    return {
      kind: "action",
      name,
      tick(ctx, bb, dt) { return fn(ctx, bb, dt); }
    };
  },

  subtree(name, child) {
    return {
      kind: "subtree",
      name,
      child,
      tick(ctx, bb, dt) { return child.tick(ctx, bb, dt); }
    };
  },

  inverter(child, name = "Inverter") {
    return {
      kind: "inverter",
      name,
      child,
      tick(ctx, bb, dt) {
        const s = child.tick(ctx, bb, dt);
        return s === 2 ? 2 : (s === 1 ? 0 : 1);
      }
    };
  },

  cooldown(seconds, child, key = "_cd") {
    return {
      kind: "cooldown",
      name: "Cooldown:" + key,
      child,
      tick(ctx, bb, dt) {
        const now = ctx.time ?? 0;
        const readyAt = bb.get(key, -Infinity);
        if (now < readyAt) return 0;
        const s = child.tick(ctx, bb, dt);
        if (s === 1) bb.set(key, now + seconds, now);
        return s;
      }
    };
  },

  // Structural depth helper (excludes subtree wrapper hop for modularity audit)
  depth(node) {
    if (!node) return 0;
    if (node.children) {
      let best = 0;
      for (let i = 0; i < node.children.length; i++) {
        const d = BT.depth(node.children[i]);
        if (d > best) best = d;
      }
      return 1 + best;
    }
    if (node.child) return (node.kind === "subtree" ? 0 : 1) + BT.depth(node.child);
    return 1;
  }
});

/* ---------- Hierarchical Finite State Machine ---------- */
export class HFSM {
  constructor(states, initial) {
    this.states = states || {};
    this.initial = initial || null;
    this.current = null;
    this.currentName = null;
    this.stateTime = 0;
  }

  enter(ctx, name = this.initial) {
    this.transition(name, ctx, true);
  }

  transition(name, ctx, force = false) {
    if (!name || (!force && name === this.currentName)) return false;
    const next = this.states[name];
    if (!next) return false;
    if (this.current) {
      if (this.current.sub) this.current.sub.exitAll(ctx);
      if (this.current.exit) this.current.exit(ctx, this);
    }
    this.current = next;
    this.currentName = name;
    this.stateTime = 0;
    if (next.enter) next.enter(ctx, this);
    if (next.sub && next.sub.initial) next.sub.enter(ctx, next.sub.initial);
    return true;
  }

  exitAll(ctx) {
    if (!this.current) return;
    if (this.current.sub) this.current.sub.exitAll(ctx);
    if (this.current.exit) this.current.exit(ctx, this);
    this.current = null;
    this.currentName = null;
    this.stateTime = 0;
  }

  update(ctx, dt) {
    if (!this.current && this.initial) this.enter(ctx, this.initial);
    if (!this.current) return;
    this.stateTime += dt;
    // Parent global transitions take precedence before child sub-FSM updates.
    if (this.current.checkGlobal) {
      const nextName = this.current.checkGlobal(ctx, this);
      if (nextName && nextName !== this.currentName) {
        this.transition(nextName, ctx);
        return;
      }
    }
    if (this.current.update) {
      const nextName = this.current.update(ctx, dt, this);
      if (typeof nextName === "string" && nextName !== this.currentName) {
        this.transition(nextName, ctx);
        return;
      }
    }
    if (this.current && this.current.sub) this.current.sub.update(ctx, dt);
  }

  path() {
    if (!this.currentName) return "";
    const sub = this.current && this.current.sub ? this.current.sub.path() : "";
    return sub ? this.currentName + "/" + sub : this.currentName;
  }
}

/* ---------- Utility AI with Response Curves ---------- */
export const Curves = Object.freeze({
  linear(x, slope = 1, bias = 0) {
    return clamp01(x * slope + bias);
  },
  inverse(x) {
    return clamp01(1 - x);
  },
  poly(x, exp = 2) {
    return clamp01(Math.pow(clamp01(x), exp));
  },
  inversePoly(x, exp = 2) {
    return clamp01(1 - Math.pow(clamp01(x), exp));
  },
  logistic(x, k = 8, mid = 0.5) {
    const v = 1 / (1 + Math.exp(-k * (clamp01(x) - mid)));
    return clamp01(v);
  },
  inverseLogistic(x, k = 8, mid = 0.5) {
    const v = 1 / (1 + Math.exp(k * (clamp01(x) - mid)));
    return clamp01(v);
  },
  bell(x, center = 0.5, width = 0.25) {
    const w = width > 1e-4 ? width : 1e-4;
    const d = (clamp01(x) - center) / w;
    return clamp01(Math.exp(-0.5 * d * d));
  },
  step(x, threshold = 0.5) {
    return x >= threshold ? 1 : 0;
  }
});

export class UtilityScorer {
  constructor(actions = []) {
    this.actions = actions;
    this._best = { name: null, score: 0 };
  }

  add(action) {
    this.actions.push(action);
    return this;
  }

  scoreAction(action, ctx, currentName = null) {
    const cs = action.considerations;
    const base = action.weight ?? 1;
    if (base <= 0) return 0;
    let product = base;
    let count = 0;
    for (let i = 0; i < cs.length; i++) {
      const c = cs[i];
      const raw = clamp01(c.input(ctx));
      const s = clamp01(c.curve ? c.curve(raw) : raw);
      if (s <= 0) return 0; // Hard veto
      product *= s;
      count++;
    }
    // Compensation factor prevents multiplying many considerations from unfairly crushing score.
    if (count > 1) {
      const modFactor = 1 - 1 / count;
      const makeUp = (1 - product) * modFactor;
      product = product + makeUp * product;
    }
    if (currentName && action.name === currentName) {
      product += action.hysteresis ?? 0.06;
    }
    return product;
  }

  evaluate(ctx, currentName = null, outScores = null) {
    let bestName = null;
    let bestScore = -1;
    const actions = this.actions;
    for (let i = 0; i < actions.length; i++) {
      const a = actions[i];
      const s = this.scoreAction(a, ctx, currentName);
      if (outScores) outScores[a.name] = s;
      if (s > bestScore) {
        bestScore = s;
        bestName = a.name;
      }
    }
    this._best.name = bestName;
    this._best.score = bestScore > 0 ? bestScore : 0;
    return this._best;
  }

  pick(ctx, currentName = null) {
    return this.evaluate(ctx, currentName).name;
  }
}

/* ---------- Blackboard for Shared AI Knowledge ---------- */
export class Blackboard {
  constructor() {
    this._data = new Map();
    this._meta = new Map();
    this._observers = new Map();
  }

  set(key, value, now = 0, ttl = 0) {
    const prev = this._data.get(key);
    this._data.set(key, value);
    let m = this._meta.get(key);
    if (!m) { m = { time: 0, exp: 0 }; this._meta.set(key, m); }
    m.time = now;
    m.exp = ttl > 0 ? now + ttl : 0;
    if (prev !== value) {
      const obs = this._observers.get(key);
      if (obs) for (let i = 0; i < obs.length; i++) obs[i](value, prev, key);
    }
    return value;
  }

  get(key, fallback = undefined, now = -1) {
    if (!this._data.has(key)) return fallback;
    if (now >= 0) {
      const m = this._meta.get(key);
      if (m && m.exp > 0 && now >= m.exp) {
        this._data.delete(key);
        return fallback;
      }
    }
    return this._data.get(key);
  }

  has(key, now = -1) {
    if (!this._data.has(key)) return false;
    if (now >= 0) {
      const m = this._meta.get(key);
      if (m && m.exp > 0 && now >= m.exp) {
        this._data.delete(key);
        return false;
      }
    }
    return true;
  }

  del(key) {
    this._data.delete(key);
  }

  observe(key, fn) {
    let obs = this._observers.get(key);
    if (!obs) { obs = []; this._observers.set(key, obs); }
    obs.push(fn);
    return () => {
      const i = obs.indexOf(fn);
      if (i >= 0) obs.splice(i, 1);
    };
  }

  clear() {
    this._data.clear();
  }

  snapshot(out = {}) {
    for (const [k, v] of this._data) out[k] = v;
    return out;
  }
}

/* ---------- Squad Attack Tokens (Fair Combat Pacing) ---------- */
export class AttackTokens {
  constructor(maxTokens = 2) {
    this.maxTokens = Math.max(1, maxTokens | 0);
    this._slots = [];
    for (let i = 0; i < this.maxTokens; i++) {
      this._slots.push({ owner: null, priority: -Infinity, until: 0 });
    }
  }

  setLimit(n) {
    const next = Math.max(1, n | 0);
    this.maxTokens = next;
    while (this._slots.length < next) this._slots.push({ owner: null, priority: -Infinity, until: 0 });
    if (this._slots.length > next) this._slots.length = next;
  }

  tick(now) {
    for (let i = 0; i < this._slots.length; i++) {
      const s = this._slots[i];
      if (s.owner !== null && now >= s.until) {
        s.owner = null;
        s.priority = -Infinity;
        s.until = 0;
      }
    }
  }

  has(owner, now = -1) {
    for (let i = 0; i < this._slots.length; i++) {
      const s = this._slots[i];
      if (s.owner === owner) {
        if (now >= 0 && now >= s.until) { s.owner = null; return false; }
        return true;
      }
    }
    return false;
  }

  request(owner, priority = 1, duration = 2.0, now = 0) {
    this.tick(now);
    let freeSlot = null;
    let lowestSlot = null;
    for (let i = 0; i < this._slots.length; i++) {
      const s = this._slots[i];
      if (s.owner === owner) {
        s.priority = priority;
        s.until = Math.max(s.until, now + duration);
        return true;
      }
      if (s.owner === null) {
        if (!freeSlot) freeSlot = s;
      } else if (!lowestSlot || s.priority < lowestSlot.priority) {
        lowestSlot = s;
      }
    }
    if (freeSlot) {
      freeSlot.owner = owner;
      freeSlot.priority = priority;
      freeSlot.until = now + duration;
      return true;
    }
    // Preempt only if clearly higher priority to prevent ping-ponging.
    if (lowestSlot && priority > lowestSlot.priority + 0.35) {
      lowestSlot.owner = owner;
      lowestSlot.priority = priority;
      lowestSlot.until = now + duration;
      return true;
    }
    return false;
  }

  release(owner) {
    for (let i = 0; i < this._slots.length; i++) {
      if (this._slots[i].owner === owner) {
        this._slots[i].owner = null;
        this._slots[i].priority = -Infinity;
        this._slots[i].until = 0;
      }
    }
  }

  activeCount(now = -1) {
    if (now >= 0) this.tick(now);
    let n = 0;
    for (let i = 0; i < this._slots.length; i++) if (this._slots[i].owner !== null) n++;
    return n;
  }

  clear() {
    for (let i = 0; i < this._slots.length; i++) {
      this._slots[i].owner = null;
      this._slots[i].priority = -Infinity;
      this._slots[i].until = 0;
    }
  }
}

/* ---------- Tactical Cover Scoring & Reservation ---------- */
export function scoreCoverPoint(cand, agentX, agentZ, threatX, threatZ, opts = {}) {
  const distWeight = opts.distWeight ?? 2.0;
  const minThreatDist = opts.minThreatDist ?? 4.5;
  const idealMin = opts.idealMin ?? 7;
  const idealMax = opts.idealMax ?? 26;
  let score = 0;

  // Hard occlusion reward
  if (cand.blocksLos) score += 50;
  else score -= 45;

  // Prefer closer cover
  const dist = Math.hypot(cand.x - agentX, cand.z - agentZ);
  score -= dist * distWeight;

  // Distance from threat: penalize point-blank or too-far spots
  const tdx = threatX - cand.x, tdz = threatZ - cand.z;
  const tDist = Math.hypot(tdx, tdz);
  if (tDist < minThreatDist) score -= (minThreatDist - tDist) * 14;
  else if (tDist >= idealMin && tDist <= idealMax) score += 12;
  else if (tDist > idealMax) score -= (tDist - idealMax) * 0.8;

  // Flanking angle bonus (45°–135° between cover-to-threat and preferred flank axis or cover normal)
  if (tDist > 1e-4 && (cand.nx || cand.nz)) {
    const dot = (tdx * cand.nx + tdz * cand.nz) / tDist;
    const absDot = Math.abs(dot);
    // Cover normal facing threat (~dot > 0.5) gives best shield; flank angle (~45..135 deg) adds tactical angle
    if (dot > 0.45) score += 14;
    if (opts.flank && absDot < 0.72) score += 20;
  } else if (opts.flank && tDist > 1e-4) {
    const adx = agentX - threatX, adz = agentZ - threatZ;
    const aDist = Math.hypot(adx, adz);
    if (aDist > 1e-4) {
      const cosAng = ((-tdx) * adx + (-tdz) * adz) / (tDist * aDist);
      if (cosAng > -0.707 && cosAng < 0.707) score += 20;
    }
  }

  // Escape routes / peek clearance
  if (cand.exits) score += cand.exits * 5;
  if (cand.peekClear) score += 10;

  // Occupancy penalty
  if (cand.occupied) score -= 100;

  return score;
}

export class CoverRegistry {
  constructor(capacity = 32) {
    this._slots = [];
    for (let i = 0; i < capacity; i++) {
      this._slots.push({ owner: null, x: 0, z: 0, until: 0 });
    }
  }

  tick(now) {
    for (let i = 0; i < this._slots.length; i++) {
      const s = this._slots[i];
      if (s.owner !== null && now >= s.until) s.owner = null;
    }
  }

  isOccupied(x, z, selfOwner, now, minSep = 1.8) {
    const r2 = minSep * minSep;
    for (let i = 0; i < this._slots.length; i++) {
      const s = this._slots[i];
      if (s.owner === null || s.owner === selfOwner) continue;
      if (now >= s.until) { s.owner = null; continue; }
      const dx = s.x - x, dz = s.z - z;
      if (dx * dx + dz * dz < r2) return true;
    }
    return false;
  }

  claim(owner, x, z, duration = 6, now = 0) {
    let slot = null;
    for (let i = 0; i < this._slots.length; i++) {
      const s = this._slots[i];
      if (s.owner === owner) { slot = s; break; }
      if (!slot && (s.owner === null || now >= s.until)) slot = s;
    }
    if (!slot) slot = this._slots[0];
    slot.owner = owner;
    slot.x = x;
    slot.z = z;
    slot.until = now + duration;
  }

  release(owner) {
    for (let i = 0; i < this._slots.length; i++) {
      if (this._slots[i].owner === owner) this._slots[i].owner = null;
    }
  }

  activeCount(now = -1) {
    let n = 0;
    for (let i = 0; i < this._slots.length; i++) {
      const s = this._slots[i];
      if (s.owner !== null && (now < 0 || now < s.until)) n++;
    }
    return n;
  }

  clear() {
    for (let i = 0; i < this._slots.length; i++) this._slots[i].owner = null;
  }
}

/* ---------- Staggered Perception & Memory ---------- */
export class PerceptionMemory {
  constructor(opts = {}) {
    this.sightRange = opts.sightRange ?? 32;
    this.sightCos = Math.cos(((opts.sightAngle ?? 120) * Math.PI / 180) * 0.5);
    this.proxRange = opts.proxRange ?? 3.0;
    this.hearingRange = opts.hearingRange ?? 22;
    this.memoryDuration = opts.memoryDuration ?? 8;
    this.gainRate = opts.gainRate ?? 1.6;
    this.decayRate = opts.decayRate ?? 0.22;
    this.stride = Math.max(1, (opts.stride ?? 3) | 0);
    // Single-primary-target record (zero-alloc hot path)
    this.awareness = 0;
    this.visible = false;
    this.hasMemory = false;
    this.lastX = 0;
    this.lastZ = 0;
    this.lastVx = 0;
    this.lastVz = 0;
    this.lastSeenTime = -Infinity;
  }

  shouldSense(frame, agentId) {
    return this.stride <= 1 || ((frame + agentId) % this.stride === 0);
  }

  // Tiered perception: distance^2 -> FOV dot -> expensive LOS callback LAST.
  senseTarget(ox, oz, fx, fz, tx, tz, tvx, tvz, hasLosFn, now, dt) {
    const dx = tx - ox, dz = tz - oz;
    const d2 = dx * dx + dz * dz;
    const maxR = this.sightRange;
    let seen = false;
    if (d2 <= maxR * maxR) {
      const d = Math.sqrt(d2);
      const inCone = d <= this.proxRange || (d > 1e-5 && (dx * fx + dz * fz) / d >= this.sightCos);
      if (inCone && (!hasLosFn || hasLosFn())) {
        seen = true;
        const distBoost = 1 + (1 - Math.min(1, d / maxR)) * 1.4;
        this.awareness = clamp01(this.awareness + this.gainRate * distBoost * dt);
        this.lastX = tx;
        this.lastZ = tz;
        this.lastVx = tvx || 0;
        this.lastVz = tvz || 0;
        this.lastSeenTime = now;
        this.hasMemory = true;
      }
    }
    this.visible = seen;
    if (!seen) this.decay(now, dt);
    return seen;
  }

  hear(ox, oz, sx, sz, loudness = 1, now = 0) {
    const r = this.hearingRange * loudness;
    const dx = sx - ox, dz = sz - oz;
    const d2 = dx * dx + dz * dz;
    if (d2 > r * r) return false;
    const proximity = 1 - Math.sqrt(d2) / Math.max(1e-4, r);
    this.awareness = clamp01(Math.max(this.awareness, 0.35 + proximity * 0.55));
    this.lastX = sx;
    this.lastZ = sz;
    this.lastSeenTime = now;
    this.hasMemory = true;
    return true;
  }

  decay(now, dt) {
    if (this.awareness > 0) this.awareness = Math.max(0, this.awareness - this.decayRate * dt);
    if (this.hasMemory && now - this.lastSeenTime > this.memoryDuration) {
      this.hasMemory = false;
      this.awareness = 0;
    }
  }

  reset() {
    this.awareness = 0;
    this.visible = false;
    this.hasMemory = false;
    this.lastSeenTime = -Infinity;
  }
}

/* ---------- Shared World Threat Bus (Zero-Alloc Ring Buffer) ---------- */
export class ThreatBus {
  constructor(capacity = 16) {
    this.capacity = capacity;
    this._ring = [];
    for (let i = 0; i < capacity; i++) {
      this._ring.push({ id: 0, x: 0, z: 0, kind: "", severity: 0, radius: 0, time: -Infinity, sourceId: 0 });
    }
    this._head = 0;
    this._nextId = 1;
    this.count = 0;
    this.time = 0;
  }

  tick(dt) {
    this.time += dt;
  }

  emit(x, z, kind, severity = 1, radius = 35, time = this.time, sourceId = 0) {
    // Coalesce very recent identical nearby events to keep ring fresh
    for (let i = 0; i < this.capacity; i++) {
      const e = this._ring[i];
      if (e.kind === kind && time - e.time < 0.35) {
        const dx = e.x - x, dz = e.z - z;
        if (dx * dx + dz * dz < 16) {
          e.x = x; e.z = z; e.time = time;
          e.severity = Math.max(e.severity, severity);
          e.radius = Math.max(e.radius, radius);
          return e;
        }
      }
    }
    const slot = this._ring[this._head];
    slot.id = this._nextId++;
    slot.x = x; slot.z = z; slot.kind = kind;
    slot.severity = severity; slot.radius = radius;
    slot.time = time; slot.sourceId = sourceId;
    this._head = (this._head + 1) % this.capacity;
    if (this.count < this.capacity) this.count++;
    return slot;
  }

  forEachNear(x, z, extraRange, now = this.time, maxAge = 8, fn = null) {
    if (!fn) return;
    for (let i = 0; i < this.count; i++) {
      const e = this._ring[i];
      if (now - e.time > maxAge) continue;
      const r = e.radius + extraRange;
      const dx = e.x - x, dz = e.z - z;
      if (dx * dx + dz * dz <= r * r) {
        if (fn(e) === false) return;
      }
    }
  }

  strongestNear(x, z, extraRange = 0, now = this.time, maxAge = 8) {
    let best = null, bestScore = 0;
    for (let i = 0; i < this.count; i++) {
      const e = this._ring[i];
      const age = now - e.time;
      if (age < 0 || age > maxAge) continue;
      const r = e.radius + extraRange;
      const dx = e.x - x, dz = e.z - z;
      const d2 = dx * dx + dz * dz;
      if (d2 > r * r) continue;
      const prox = 1 - Math.sqrt(d2) / Math.max(1, r);
      const rec = 1 - age / maxAge;
      const s = e.severity * (0.35 + 0.65 * prox) * (0.3 + 0.7 * rec);
      if (s > bestScore) { bestScore = s; best = e; }
    }
    return best;
  }

  recent(out = [], now = this.time, maxAge = 6) {
    out.length = 0;
    for (let i = 0; i < this.count; i++) {
      const e = this._ring[i];
      const age = now - e.time;
      if (age >= 0 && age <= maxAge) out.push(e);
    }
    return out;
  }

  clear() {
    for (let i = 0; i < this.capacity; i++) { this._ring[i].time = -Infinity; this._ring[i].id = 0; }
    this._head = 0;
    this.count = 0;
  }
}

/* ---------- Budgeted Priority Pathfinding Queue ---------- */
export class PathBudget {
  constructor(opts = {}) {
    this.maxPerFrame = opts.maxPerFrame ?? 2;
    this.maxMs = opts.maxMs ?? 1.5;
    this._queue = [];
    this._byOwner = new Map();
    this.stats = { queued: 0, processed: 0, totalProcessed: 0, lastMs: 0, peakMs: 0 };
  }

  request(ownerId, priority, runner, onDone) {
    const existing = this._byOwner.get(ownerId);
    if (existing) {
      existing.priority = Math.max(existing.priority, priority);
      existing.runner = runner;
      existing.onDone = onDone;
      return existing;
    }
    const req = { ownerId, priority, runner, onDone, cancelled: false };
    this._queue.push(req);
    this._byOwner.set(ownerId, req);
    this.stats.queued = this._queue.length;
    return req;
  }

  cancel(ownerId) {
    const req = this._byOwner.get(ownerId);
    if (!req) return;
    req.cancelled = true;
    this._byOwner.delete(ownerId);
  }

  process(maxPerFrame = this.maxPerFrame, maxMs = this.maxMs, nowFn = null) {
    const clock = nowFn || (typeof performance !== "undefined" ? () => performance.now() : Date.now);
    const t0 = clock();
    let done = 0;
    while (done < maxPerFrame && this._queue.length > 0) {
      // Pick highest-priority request (queue is small: typically <= 24 agents)
      let bestIdx = 0;
      let bestPri = this._queue[0].priority;
      for (let i = 1; i < this._queue.length; i++) {
        if (this._queue[i].priority > bestPri) {
          bestPri = this._queue[i].priority;
          bestIdx = i;
        }
      }
      const req = this._queue[bestIdx];
      // Swap-pop O(1)
      const last = this._queue.pop();
      if (bestIdx < this._queue.length) this._queue[bestIdx] = last;
      if (req.cancelled) continue;
      this._byOwner.delete(req.ownerId);
      const res = req.runner();
      if (req.onDone) req.onDone(res);
      done++;
      this.stats.totalProcessed++;
      if (maxMs > 0 && clock() - t0 >= maxMs) break;
    }
    const elapsed = clock() - t0;
    this.stats.processed = done;
    this.stats.queued = this._queue.length;
    this.stats.lastMs = elapsed;
    if (elapsed > this.stats.peakMs) this.stats.peakMs = elapsed;
    return done;
  }

  clear() {
    this._queue.length = 0;
    this._byOwner.clear();
    this.stats.queued = 0;
  }
}

/* ---------- Zero-Alloc Binary-Heap Grid A* ---------- */
const DIRS8 = [
  1, 0, 1,
  -1, 0, 1,
  0, 1, 1,
  0, -1, 1,
  1, 1, SQRT2,
  -1, 1, SQRT2,
  1, -1, SQRT2,
  -1, -1, SQRT2
];

export class GridAStar {
  constructor(nx, nz, cell, isFreeFn, originX = 0, originZ = 0) {
    this.nx = nx | 0;
    this.nz = nz | 0;
    this.cell = cell;
    this.ox = originX;
    this.oz = originZ;
    this.isFree = isFreeFn;
    const N = this.nx * this.nz;
    this._g = new Float32Array(N);
    this._parent = new Int32Array(N);
    this._closedStamp = new Uint32Array(N);
    this._openStamp = new Uint32Array(N);
    this._heapNode = new Int32Array(N + 1);
    this._heapF = new Float32Array(N + 1);
    this._heapPos = new Int32Array(N);
    this._gen = 0;
    this._rawX = [];
    this._rawZ = [];
  }

  _heapPush(node, f) {
    let i = ++this._heapSize;
    const hn = this._heapNode, hf = this._heapF, hp = this._heapPos;
    while (i > 1) {
      const p = i >> 1;
      if (hf[p] <= f) break;
      hn[i] = hn[p]; hf[i] = hf[p]; hp[hn[i]] = i;
      i = p;
    }
    hn[i] = node; hf[i] = f; hp[node] = i;
  }

  _heapDecrease(node, f) {
    let i = this._heapPos[node];
    if (i <= 0) { this._heapPush(node, f); return; }
    const hn = this._heapNode, hf = this._heapF, hp = this._heapPos;
    while (i > 1) {
      const p = i >> 1;
      if (hf[p] <= f) break;
      hn[i] = hn[p]; hf[i] = hf[p]; hp[hn[i]] = i;
      i = p;
    }
    hn[i] = node; hf[i] = f; hp[node] = i;
  }

  _heapPop() {
    const hn = this._heapNode, hf = this._heapF, hp = this._heapPos;
    const top = hn[1];
    hp[top] = 0;
    const n = --this._heapSize;
    if (n === 0) return top;
    const lastNode = hn[n + 1], lastF = hf[n + 1];
    let i = 1;
    while (true) {
      let l = i << 1;
      if (l > n) break;
      let r = l + 1;
      let best = (r <= n && hf[r] < hf[l]) ? r : l;
      if (lastF <= hf[best]) break;
      hn[i] = hn[best]; hf[i] = hf[best]; hp[hn[i]] = i;
      i = best;
    }
    hn[i] = lastNode; hf[i] = lastF; hp[lastNode] = i;
    return top;
  }

  cellOf(x, z) {
    const i = Math.max(0, Math.min(this.nx - 1, Math.floor((x - this.ox) / this.cell)));
    const j = Math.max(0, Math.min(this.nz - 1, Math.floor((z - this.oz) / this.cell)));
    return [i, j];
  }

  nearestFree(x, z, maxRing = 12) {
    const i0 = Math.max(0, Math.min(this.nx - 1, Math.floor((x - this.ox) / this.cell)));
    const j0 = Math.max(0, Math.min(this.nz - 1, Math.floor((z - this.oz) / this.cell)));
    if (this.isFree(i0, j0)) return (j0 * this.nx + i0);
    let best = -1, bestD2 = Infinity;
    for (let r = 1; r <= maxRing; r++) {
      for (let dj = -r; dj <= r; dj++) {
        for (let di = -r; di <= r; di++) {
          if (Math.abs(di) !== r && Math.abs(dj) !== r) continue;
          const ii = i0 + di, jj = j0 + dj;
          if (ii < 0 || jj < 0 || ii >= this.nx || jj >= this.nz) continue;
          if (!this.isFree(ii, jj)) continue;
          const d2 = di * di + dj * dj;
          if (d2 < bestD2) { bestD2 = d2; best = jj * this.nx + ii; }
        }
      }
      if (best >= 0) return best;
    }
    return -1;
  }

  clearLine(ax, az, bx, bz) {
    const dist = Math.hypot(bx - ax, bz - az);
    const steps = Math.max(1, Math.ceil(dist / (this.cell * 0.45)));
    for (let k = 1; k < steps; k++) {
      const t = k / steps;
      const i = Math.floor((ax + (bx - ax) * t - this.ox) / this.cell);
      const j = Math.floor((az + (bz - az) * t - this.oz) / this.cell);
      if (i < 0 || j < 0 || i >= this.nx || j >= this.nz || !this.isFree(i, j)) return false;
    }
    return true;
  }

  // Returns array of [x, z] waypoints (or null if unreachable).
  findPath(x0, z0, x1, z1, opts = {}) {
    const sIdx = this.nearestFree(x0, z0);
    const gIdx = this.nearestFree(x1, z1);
    if (sIdx < 0 || gIdx < 0) return null;
    const sx = sIdx % this.nx, sz = (sIdx / this.nx) | 0;
    const gx = gIdx % this.nx, gz = (gIdx / this.nx) | 0;
    if (sIdx === gIdx) return [[x1, z1]];

    const maxExpansions = opts.maxExpansions ?? (this.nx * this.nz);
    const tie = 1.001; // Tie-breaker favors nodes closer to goal (reduces explored area)

    let gen = (this._gen + 1) >>> 0;
    if (gen === 0) {
      gen = 1;
      this._closedStamp.fill(0);
      this._openStamp.fill(0);
    }
    this._gen = gen;
    this._heapSize = 0;

    const gArr = this._g, pArr = this._parent;
    const closed = this._closedStamp, open = this._openStamp;
    const nx = this.nx, nz = this.nz, isFree = this.isFree;

    gArr[sIdx] = 0;
    pArr[sIdx] = -1;
    open[sIdx] = gen;
    const adx0 = Math.abs(sx - gx), adz0 = Math.abs(sz - gz);
    const h0 = (Math.max(adx0, adz0) + 0.41421356 * Math.min(adx0, adz0)) * tie;
    this._heapPush(sIdx, h0);

    let expansions = 0;
    let found = false;
    while (this._heapSize > 0 && expansions < maxExpansions) {
      const cur = this._heapPop();
      if (cur === gIdx) { found = true; break; }
      if (closed[cur] === gen) continue;
      closed[cur] = gen;
      expansions++;

      const cx = cur % nx, cz = (cur / nx) | 0;
      const gCur = gArr[cur];

      for (let d = 0; d < 24; d += 3) {
        const dx = DIRS8[d], dz = DIRS8[d + 1], cost = DIRS8[d + 2];
        const ni = cx + dx, nj = cz + dz;
        if (ni < 0 || nj < 0 || ni >= nx || nj >= nz) continue;
        if (!isFree(ni, nj)) continue;
        // Prevent diagonal corner cutting through solid corners
        if (dx && dz && (!isFree(cx + dx, cz) || !isFree(cx, cz + dz))) continue;
        const nIdx = nj * nx + ni;
        if (closed[nIdx] === gen) continue;
        const ng = gCur + cost;
        if (open[nIdx] !== gen || ng < gArr[nIdx]) {
          gArr[nIdx] = ng;
          pArr[nIdx] = cur;
          const adx = Math.abs(ni - gx), adz = Math.abs(nj - gz);
          const f = ng + (Math.max(adx, adz) + 0.41421356 * Math.min(adx, adz)) * tie;
          if (open[nIdx] !== gen) {
            open[nIdx] = gen;
            this._heapPush(nIdx, f);
          } else {
            this._heapDecrease(nIdx, f);
          }
        }
      }
    }

    if (!found) return null;

    // Reconstruct cell centers into reusable scratch arrays
    const rx = this._rawX, rz = this._rawZ;
    rx.length = 0; rz.length = 0;
    for (let cur = gIdx; cur >= 0; cur = pArr[cur]) {
      rx.push(this.ox + ((cur % nx) + 0.5) * this.cell);
      rz.push(this.oz + (((cur / nx) | 0) + 0.5) * this.cell);
    }
    rx.reverse(); rz.reverse();
    rx[0] = x0; rz[0] = z0;
    rx[rx.length - 1] = x1; rz[rz.length - 1] = z1;

    if (opts.smooth === false) {
      const out = new Array(rx.length);
      for (let i = 0; i < rx.length; i++) out[i] = [rx[i], rz[i]];
      return out;
    }

    // String-pull smoothing via line-of-sight
    const out = [[rx[0], rz[0]]];
    let i = 0;
    while (i < rx.length - 1) {
      let j = rx.length - 1;
      while (j > i + 1 && !this.clearLine(rx[i], rz[i], rx[j], rz[j])) j--;
      out.push([rx[j], rz[j]]);
      i = j;
    }
    return out;
  }
}

/* ---------- 2D Spatial Hash (Zero-Alloc Reusable Buckets) ---------- */
export class SpatialHash2D {
  constructor(cell = 4) {
    this.cell = cell;
    this._map = new Map();
    this._pool = [];
    this._used = [];
  }

  clear() {
    for (let i = 0; i < this._used.length; i++) {
      const arr = this._used[i];
      arr.length = 0;
      this._pool.push(arr);
    }
    this._used.length = 0;
    this._map.clear();
  }

  insert(item, x, z) {
    const key = hashCell(Math.floor(x / this.cell), Math.floor(z / this.cell));
    let bucket = this._map.get(key);
    if (!bucket) {
      bucket = this._pool.length ? this._pool.pop() : [];
      this._map.set(key, bucket);
      this._used.push(bucket);
    }
    bucket.push(item);
  }

  forEachNear(x, z, radius, fn) {
    const c = this.cell;
    const i0 = Math.floor((x - radius) / c), i1 = Math.floor((x + radius) / c);
    const k0 = Math.floor((z - radius) / c), k1 = Math.floor((z + radius) / c);
    for (let i = i0; i <= i1; i++) {
      for (let k = k0; k <= k1; k++) {
        const bucket = this._map.get(hashCell(i, k));
        if (!bucket) continue;
        for (let idx = 0; idx < bucket.length; idx++) {
          if (fn(bucket[idx]) === false) return;
        }
      }
    }
  }
}

/* ---------- Combined Steering Behaviors (Zero-Alloc Scratch Output) ---------- */
export const Steering = Object.freeze({
  clamp(v, maxLen) {
    const m2 = v.x * v.x + v.z * v.z;
    if (m2 > maxLen * maxLen && m2 > 1e-10) {
      const k = maxLen / Math.sqrt(m2);
      v.x *= k; v.z *= k;
    }
    return v;
  },

  // Seek with smooth arrival deceleration (eliminates oscillation near target).
  seekArrive(out, x, z, vx, vz, tx, tz, maxSpeed, maxForce, arrivalRadius = 2.0, deadZone = 0.12) {
    const dx = tx - x, dz = tz - z;
    const d = Math.hypot(dx, dz);
    if (d < deadZone) {
      out.x = -vx; out.z = -vz;
      return Steering.clamp(out, maxForce);
    }
    const desiredSpeed = d < arrivalRadius ? maxSpeed * (d / arrivalRadius) : maxSpeed;
    const inv = desiredSpeed / d;
    out.x = dx * inv - vx;
    out.z = dz * inv - vz;
    return Steering.clamp(out, maxForce);
  },

  flee(out, x, z, vx, vz, tx, tz, maxSpeed, maxForce, panicRadius = 0) {
    const dx = x - tx, dz = z - tz;
    const d = Math.hypot(dx, dz);
    if (panicRadius > 0 && d > panicRadius) {
      out.x = 0; out.z = 0;
      return out;
    }
    if (d < 1e-5) {
      out.x = maxSpeed - vx; out.z = -vz;
      return Steering.clamp(out, maxForce);
    }
    const inv = maxSpeed / d;
    out.x = dx * inv - vx;
    out.z = dz * inv - vz;
    return Steering.clamp(out, maxForce);
  },

  pursue(out, x, z, vx, vz, tx, tz, tvx, tvz, maxSpeed, maxForce, maxLead = 1.6, arrivalRadius = 0) {
    const dist = Math.hypot(tx - x, tz - z);
    const lead = Math.min(maxLead, dist / Math.max(1, maxSpeed));
    return Steering.seekArrive(
      out, x, z, vx, vz,
      tx + tvx * lead, tz + tvz * lead,
      maxSpeed, maxForce, arrivalRadius
    );
  },

  // Inverse-distance separation via SpatialHash2D (zero allocations).
  separate(out, x, z, self, hash, sepRadius, maxForce, getX, getZ) {
    let sx = 0, sz = 0, count = 0;
    const r2 = sepRadius * sepRadius;
    hash.forEachNear(x, z, sepRadius, (other) => {
      if (other === self) return;
      const dx = x - getX(other), dz = z - getZ(other);
      const d2 = dx * dx + dz * dz;
      if (d2 > 1e-6 && d2 < r2) {
        const d = Math.sqrt(d2);
        const w = (sepRadius - d) / sepRadius;
        sx += (dx / d) * w;
        sz += (dz / d) * w;
        count++;
      }
    });
    if (count > 0) {
      out.x = (sx / count) * maxForce;
      out.z = (sz / count) * maxForce;
      return Steering.clamp(out, maxForce);
    }
    out.x = 0; out.z = 0;
    return out;
  }
});
