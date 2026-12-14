// Simulation benchmark for LGE AI toolkit (zero rendering, Node CLI).
// Measures a representative busy game frame: 24 crowd agents (Utility AI + SpatialHash2D + Steering),
// 12 police tactical agents (Utility AI + Cover scoring + CoverRegistry + AttackTokens + PerceptionMemory),
// ThreatBus queries, PathBudget dispatch, and indoor binary-heap GridAStar.
import {
  UtilityScorer, Curves, AttackTokens, CoverRegistry, scoreCoverPoint,
  PerceptionMemory, ThreatBus, PathBudget, GridAStar, SpatialHash2D, Steering
} from "./ai.js";
import { seeded } from "./runtime.js";

const R = seeded(2026);

// Crowd scorer (flee / cower / freeze / fight / rubberneck)
const crowdScorer = new UtilityScorer([
  { name: "flee", weight: 1.0, considerations: [{ input: (c) => c.sev }, { input: (c) => 1 - c.brave }] },
  { name: "cower", weight: 1.05, considerations: [{ input: (c) => c.dNorm, curve: Curves.inverse }, { input: (c) => 1 - c.brave * 0.6 }] },
  { name: "fight", weight: 1.1, considerations: [{ input: (c) => c.brave, curve: (x) => Curves.logistic(x, 8, 0.7) }, { input: (c) => c.hp }] },
  { name: "rubberneck", weight: 0.9, considerations: [{ input: (c) => c.dNorm }, { input: (c) => c.sev, curve: Curves.inverse }] }
]);

// Police squad scorer (takeCover / flank / engage / advance)
const copScorer = new UtilityScorer([
  { name: "takeCover", weight: 1.15, considerations: [{ input: (c) => Math.max(c.reloading, 1 - c.hp), curve: (x) => Curves.logistic(x, 7, 0.36) }] },
  { name: "flank", weight: 1.08, considerations: [{ input: (c) => c.hp }, { input: (c) => c.distNorm, curve: (x) => Curves.bell(x, 0.42, 0.34) }] },
  { name: "engage", weight: 1.0, considerations: [{ input: (c) => c.hasLos ? 1 : 0.1 }, { input: (c) => c.hp }] },
  { name: "advance", weight: 0.9, considerations: [{ input: (c) => c.hasLos ? 0.3 : 1 }, { input: (c) => c.hp }] }
]);

const peds = Array.from({ length: 24 }, (_, i) => ({
  id: i, x: (R() - 0.5) * 60, z: (R() - 0.5) * 60, vx: 0, vz: 0, brave: R(), hp: 0.6 + R() * 0.4
}));
const cops = Array.from({ length: 12 }, (_, i) => ({
  id: i, x: (R() - 0.5) * 40, z: (R() - 0.5) * 40, vx: 0, vz: 0, hp: 0.5 + R() * 0.5,
  mem: new PerceptionMemory({ sightRange: 40, stride: 3 }), intent: "engage"
}));

const pedHash = new SpatialHash2D(4);
const copHash = new SpatialHash2D(4);
const tokens = new AttackTokens(3);
const coverReg = new CoverRegistry(28);
const threats = new ThreatBus(16);
const budget = new PathBudget({ maxPerFrame: 2, maxMs: 1.5 });

// 32x32 indoor room with obstacles for GridAStar
const W = 32, H = 32;
const occ = new Uint8Array(W * H);
for (let j = 8; j < 24; j++) occ[j * W + 16] = 1;
for (let i = 6; i < 16; i++) occ[18 * W + i] = 1;
const astar = new GridAStar(W, H, 0.5, (i, j) => !occ[j * W + i]);

const steerOut = { x: 0, z: 0 };
const sepOut = { x: 0, z: 0 };
const pedCtx = { sev: 0.85, brave: 0.5, dNorm: 0.4, hp: 1 };
const copCtx = { reloading: 0, hp: 1, distNorm: 0.4, hasLos: 1 };
const cand = { x: 0, z: 0, blocksLos: true, nx: 0, nz: 1, exits: 2, peekClear: true, occupied: false };
const getX = (a) => a.x, getZ = (a) => a.z;

let simT = 0;
let checksum = 0;
const times = [];

for (let batch = 0; batch < 36; batch++) {
  const start = performance.now();
  for (let f = 0; f < 120; f++) {
    simT += 1 / 60;
    threats.tick(1 / 60);
    if ((f % 15) === 0) threats.emit(Math.sin(simT) * 10, Math.cos(simT) * 10, "gunshot", 0.9, 45);

    // 1) 24 peds: spatial hash + separation + seekArrive + utility evaluation
    pedHash.clear();
    for (let i = 0; i < peds.length; i++) pedHash.insert(peds[i], peds[i].x, peds[i].z);
    for (let i = 0; i < peds.length; i++) {
      const p = peds[i];
      Steering.separate(sepOut, p.x, p.z, p, pedHash, 1.8, 2.0, getX, getZ);
      Steering.seekArrive(steerOut, p.x, p.z, p.vx, p.vz, 20, 20, 4.5, 9.0, 2.0);
      p.vx = (p.vx + (steerOut.x + sepOut.x) * (1 / 60)) * 0.92;
      p.vz = (p.vz + (steerOut.z + sepOut.z) * (1 / 60)) * 0.92;
      p.x += p.vx * (1 / 60);
      p.z += p.vz * (1 / 60);
      if ((f % 15) === 0) {
        pedCtx.brave = p.brave; pedCtx.hp = p.hp;
        pedCtx.dNorm = Math.min(1, Math.hypot(p.x, p.z) / 40);
        checksum += crowdScorer.evaluate(pedCtx).score;
      }
    }

    // 2) 12 police: spatial hash + AttackTokens + CoverRegistry + cover scoring + staggered perception
    tokens.tick(simT);
    coverReg.tick(simT);
    copHash.clear();
    for (let i = 0; i < cops.length; i++) copHash.insert(cops[i], cops[i].x, cops[i].z);
    for (let i = 0; i < cops.length; i++) {
      const c = cops[i];
      if (c.mem.shouldSense(f, c.id)) {
        c.mem.senseTarget(c.x, c.z, 0, 1, 0, 0, 0, 0, () => true, simT, 3 / 60);
      }
      copCtx.hp = c.hp; copCtx.distNorm = Math.min(1, Math.hypot(c.x, c.z) / 36); copCtx.hasLos = c.mem.visible ? 1 : 0;
      const ev = copScorer.evaluate(copCtx, c.intent);
      c.intent = ev.name;
      if (c.intent === "engage") tokens.request(c.id, 1 + c.hp, 1.5, simT);
      if ((f + c.id) % 12 === 0) {
        let bestS = -1e9, bx = c.x, bz = c.z;
        for (let k = 0; k < 6; k++) {
          cand.x = c.x + (k - 2.5) * 2.5; cand.z = c.z + ((k & 1) ? 2 : -2);
          cand.occupied = coverReg.isOccupied(cand.x, cand.z, c.id, simT, 1.8);
          const sc = scoreCoverPoint(cand, c.x, c.z, 0, 0, { flank: c.intent === "flank" });
          if (sc > bestS) { bestS = sc; bx = cand.x; bz = cand.z; }
        }
        coverReg.claim(c.id, bx, bz, 4, simT);
        checksum += bestS;
      }
      Steering.separate(sepOut, c.x, c.z, c, copHash, 1.75, 0.9, getX, getZ);
      checksum += sepOut.x;
    }

    // 3) Budgeted pathfinding + indoor GridAStar (1 path every 4 frames, representing active indoor/breach replan)
    if ((f % 4) === 0) {
      budget.request("indoor_" + (f % 3), 2, () => astar.findPath(1.5, 1.5, 14.5, 14.5), (p) => {
        if (p) checksum += p.length;
      });
    }
    budget.process(2, 1.5);
    const top = threats.strongestNear(0, 0, 10);
    if (top) checksum += top.severity;
  }
  if (batch >= 6) times.push((performance.now() - start) / 120);
}

if (!Number.isFinite(checksum)) throw new Error("Non-finite AI benchmark state");
times.sort((a, b) => a - b);
console.log("24 peds + 12 tactical police + ThreatBus + PathBudget + GridAStar, median batch ms/frame, simulation only");
console.log("LGE AI", times[15].toFixed(4));
