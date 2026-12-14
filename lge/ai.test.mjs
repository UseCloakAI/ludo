import { test } from "node:test";
import assert from "node:assert/strict";
import { CollisionGrid, seeded } from "./index.js";
import {
  BT, HFSM, Curves, UtilityScorer, Blackboard, AttackTokens,
  scoreCoverPoint, CoverRegistry, PerceptionMemory, ThreatBus,
  PathBudget, GridAStar, SpatialHash2D, Steering
} from "./ai.js";

test("CollisionGrid.forEachNear deduplicates spanning shapes without Set allocations", () => {
  const grid = new CollisionGrid(10);
  const a = grid.box(-2, -2, 12, 12, 5); // spans 4 cells
  const b = grid.circle(11, 5, 2, 3);
  const seen = [];
  grid.forEachNear(-1, -1, 13, 13, (o) => { seen.push(o); });
  assert.equal(seen.length, 2);
  assert.ok(seen.includes(a));
  assert.ok(seen.includes(b));
  // Early exit stops iteration
  let count = 0;
  grid.forEachNear(-1, -1, 13, 13, () => { count++; return false; });
  assert.equal(count, 1);
});

test("BT executes modular subtrees, cooldowns and keeps shallow depth", () => {
  const bb = new Blackboard();
  const combat = BT.subtree("Combat", BT.sequence([
    BT.condition((ctx) => ctx.hasTarget),
    BT.cooldown(2.0, BT.action((ctx) => { ctx.fired++; return BT.SUCCESS; }), "fireCd")
  ]));
  const patrol = BT.subtree("Patrol", BT.action((ctx) => { ctx.patrolled++; return BT.RUNNING; }));
  const root = BT.selector([combat, patrol]);
  assert.ok(BT.depth(root) <= 5, "BT depth stays modular and shallow");

  const ctx = { hasTarget: true, time: 0, fired: 0, patrolled: 0 };
  assert.equal(root.tick(ctx, bb, 0.1), BT.SUCCESS);
  assert.equal(ctx.fired, 1);
  // Cooldown blocks immediate re-fire, selector falls back to patrol
  ctx.time = 1.0;
  assert.equal(root.tick(ctx, bb, 0.1), BT.RUNNING);
  assert.equal(ctx.fired, 1);
  assert.equal(ctx.patrolled, 1);
  // Cooldown expires at t = 2.0
  ctx.time = 2.1;
  assert.equal(root.tick(ctx, bb, 0.1), BT.SUCCESS);
  assert.equal(ctx.fired, 2);
});

test("HFSM enforces parent global transitions and cascades child exits", () => {
  const log = [];
  const sub = new HFSM({
    approach: {
      enter() { log.push("enter:approach"); },
      update(ctx) { if (ctx.inRange) return "attack"; },
      exit() { log.push("exit:approach"); }
    },
    attack: {
      enter() { log.push("enter:attack"); },
      exit() { log.push("exit:attack"); }
    }
  }, "approach");

  const root = new HFSM({
    idle: {
      enter() { log.push("enter:idle"); },
      update(ctx) { if (ctx.hasTarget) return "combat"; },
      exit() { log.push("exit:idle"); }
    },
    combat: {
      sub,
      enter() { log.push("enter:combat"); },
      checkGlobal(ctx) { if (!ctx.hasTarget) return "idle"; },
      exit() { log.push("exit:combat"); }
    }
  }, "idle");

  const ctx = { hasTarget: false, inRange: false };
  root.update(ctx, 0.1);
  assert.equal(root.path(), "idle");

  ctx.hasTarget = true;
  root.update(ctx, 0.1);
  assert.equal(root.path(), "combat/approach");

  ctx.inRange = true;
  root.update(ctx, 0.1);
  assert.equal(root.path(), "combat/attack");

  ctx.hasTarget = false;
  root.update(ctx, 0.1);
  assert.equal(root.path(), "idle");
  assert.deepEqual(log.slice(-3), ["exit:attack", "exit:combat", "enter:idle"]);
});

test("UtilityScorer compensates multi-consideration curves and applies hysteresis", () => {
  const scorer = new UtilityScorer([
    {
      name: "attack",
      hysteresis: 0.08,
      considerations: [
        { input: (c) => c.hp, curve: (x) => Curves.logistic(x, 6, 0.35) },
        { input: (c) => 1 - c.dist, curve: (x) => Curves.poly(x, 1.5) }
      ]
    },
    {
      name: "flee",
      hysteresis: 0.08,
      considerations: [
        { input: (c) => c.hp, curve: (x) => Curves.inverseLogistic(x, 8, 0.3) }
      ]
    }
  ]);

  assert.equal(scorer.pick({ hp: 0.9, dist: 0.15 }), "attack");
  assert.equal(scorer.pick({ hp: 0.1, dist: 0.2 }), "flee");
  // Hard veto when consideration hits 0
  assert.equal(scorer.scoreAction(scorer.actions[0], { hp: 0.9, dist: 1.0 }), 0);
});

test("AttackTokens limits concurrent attackers and expires cleanly", () => {
  const tokens = new AttackTokens(2);
  assert.equal(tokens.request("cop1", 1.0, 2.0, 0), true);
  assert.equal(tokens.request("cop2", 1.0, 2.0, 0), true);
  // Same priority rejected when full
  assert.equal(tokens.request("cop3", 1.1, 2.0, 0.5), false);
  // Significantly higher priority preempts
  assert.equal(tokens.request("cop3", 2.0, 2.0, 0.5), true);
  assert.equal(tokens.has("cop3", 0.5), true);
  assert.equal(tokens.activeCount(0.5), 2);
  // Expiry frees slots
  assert.equal(tokens.activeCount(3.0), 0);
});

test("scoreCoverPoint and CoverRegistry reward occlusion, flanking and prevent stacking", () => {
  const reg = new CoverRegistry(8);
  const exposed = scoreCoverPoint({ x: 5, z: 0, blocksLos: false, exits: 1 }, 0, 0, 15, 0);
  const occluded = scoreCoverPoint({ x: 5, z: 0, blocksLos: true, nx: 1, nz: 0, exits: 2, peekClear: true }, 0, 0, 15, 0);
  const occupied = scoreCoverPoint({ x: 5, z: 0, blocksLos: true, occupied: true }, 0, 0, 15, 0);
  assert.ok(occluded > exposed + 80);
  assert.ok(occluded > occupied + 90);

  reg.claim("copA", 5, 0, 5, 0);
  assert.equal(reg.isOccupied(5.5, 0.2, "copB", 1), true);
  assert.equal(reg.isOccupied(5.5, 0.2, "copA", 1), false);
  assert.equal(reg.isOccupied(5.5, 0.2, "copB", 6), false);
});

test("PerceptionMemory staggers checks, gates LOS last and decays memory", () => {
  const p = new PerceptionMemory({ sightRange: 20, sightAngle: 90, memoryDuration: 3, stride: 3 });
  assert.equal(p.shouldSense(0, 0), true);
  assert.equal(p.shouldSense(1, 0), false);
  assert.equal(p.shouldSense(2, 1), true);

  let losCalls = 0;
  const los = () => { losCalls++; return true; };
  // Behind agent -> rejected by FOV before calling LOS
  assert.equal(p.senseTarget(0, 0, 1, 0, -10, 0, 0, 0, los, 0, 0.2), false);
  assert.equal(losCalls, 0);
  // Out of range -> rejected before calling LOS
  assert.equal(p.senseTarget(0, 0, 1, 0, 30, 0, 0, 0, los, 0, 0.2), false);
  assert.equal(losCalls, 0);
  // In front and in range -> calls LOS, builds awareness & memory
  assert.equal(p.senseTarget(0, 0, 1, 0, 10, 0, 1, 0, los, 1, 0.25), true);
  assert.equal(losCalls, 1);
  assert.ok(p.awareness > 0);
  assert.equal(p.hasMemory, true);
  // Memory expires after memoryDuration
  p.decay(5, 0.5);
  assert.equal(p.hasMemory, false);
  assert.equal(p.awareness, 0);
});

test("ThreatBus coalesces nearby identical threats and ranks strongest nearby", () => {
  const bus = new ThreatBus(4);
  bus.emit(10, 10, "gunshot", 1.0, 40, 1.0);
  bus.emit(11, 10, "gunshot", 1.2, 45, 1.1);
  assert.equal(bus.count, 1);
  bus.emit(50, 50, "explosion", 2.0, 60, 1.2);
  const top = bus.strongestNear(12, 12, 10, 1.5, 5);
  assert.equal(top.kind, "gunshot");
  assert.equal(bus.strongestNear(12, 12, 10, 10, 5), null);
});

test("PathBudget prioritizes urgent agents and caps per-frame path work", () => {
  const budget = new PathBudget({ maxPerFrame: 2, maxMs: 50 });
  const order = [];
  budget.request("civ1", 1, () => "c1", (r) => order.push(r));
  budget.request("cop1", 10, () => "p1", (r) => order.push(r));
  budget.request("cop2", 8, () => "p2", (r) => order.push(r));
  // Duplicate owner replaces previous pending request
  budget.request("civ1", 2, () => "c1-new", (r) => order.push(r));

  assert.equal(budget.process(2, 50), 2);
  assert.deepEqual(order, ["p1", "p2"]);
  assert.equal(budget.stats.queued, 1);
  assert.equal(budget.process(2, 50), 1);
  assert.deepEqual(order, ["p1", "p2", "c1-new"]);
});

test("GridAStar navigates around U-shaped wall with binary heap and zero diagonal clipping", () => {
  const blocked = new Set();
  for (let j = 2; j <= 12; j++) blocked.add(8 + "," + j);
  for (let i = 4; i <= 8; i++) blocked.add(i + "," + 2);
  for (let i = 4; i <= 8; i++) blocked.add(i + "," + 12);
  const astar = new GridAStar(20, 20, 1, (i, j) => !blocked.has(i + "," + j));
  const path = astar.findPath(6.5, 7.5, 14.5, 7.5);
  assert.ok(path && path.length >= 3);
  assert.deepEqual(path[0], [6.5, 7.5]);
  assert.deepEqual(path[path.length - 1], [14.5, 7.5]);
  // Verify no segment passes through wall
  for (let k = 0; k < path.length - 1; k++) {
    assert.ok(astar.clearLine(path[k][0], path[k][1], path[k + 1][0], path[k + 1][1]));
  }
  // Unreachable cell returns null
  const closed = new GridAStar(5, 5, 1, (i, j) => !(i === 2));
  assert.equal(closed.findPath(0.5, 0.5, 4.5, 4.5), null);
});

test("Steering.seekArrive decelerates smoothly and SpatialHash2D separates neighbors", () => {
  const f = { x: 0, z: 0 };
  // Far: full speed
  Steering.seekArrive(f, 0, 0, 0, 0, 10, 0, 5, 10, 3, 0.1);
  assert.ok(Math.abs(f.x - 5) < 1e-5);
  // Inside arrival radius: proportional slowdown
  Steering.seekArrive(f, 8.5, 0, 0, 0, 10, 0, 5, 10, 3, 0.1);
  assert.ok(Math.abs(f.x - 2.5) < 1e-5);
  // Inside deadZone: brake force opposes velocity
  Steering.seekArrive(f, 9.95, 0, 2, 0, 10, 0, 5, 10, 3, 0.1);
  assert.ok(f.x < 0);

  // SpatialHash2D + separation
  const hash = new SpatialHash2D(4);
  const rng = seeded(7);
  const agents = [];
  for (let i = 0; i < 8; i++) agents.push({ x: rng() * 2, z: rng() * 2 });
  agents.forEach((a) => hash.insert(a, a.x, a.z));
  const sep = { x: 0, z: 0 };
  Steering.separate(sep, agents[0].x, agents[0].z, agents[0], hash, 3, 6, (a) => a.x, (a) => a.z);
  assert.ok(Math.hypot(sep.x, sep.z) > 0 && Math.hypot(sep.x, sep.z) <= 6.001);
});
