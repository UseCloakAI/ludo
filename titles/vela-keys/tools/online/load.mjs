/* How many players can one server hold?   node --import titles/vela-keys/lowtide/sim/node-three.mjs titles/vela-keys/tools/online/load.mjs [players] [seconds]
   Bots spread out over the island: some walk, some drive, some shoot and get chased. Prints the time a tick takes (30 a
   second: 33 ms is all there is) and what each player is sent. */
import { lab } from "./bots.mjs";
const n = +process.argv[2] || 16, FPS = +process.argv[4] || 60, secs = +process.argv[3] || 20;
const L = await lab({ rtt: 0.1, max: n, ms: 1000 / FPS }), sent = new Map(), S = L.server.session, send = S.send;
S.send = (l, b) => { sent.set(l, (sent.get(l) || 0) + b.length); send(l, b); };
for (let i = 0; i < n; i++) L.bot("p" + i); await L.run(1.5);
const spots = L.I.traffic.cars.length ? L.I.vehicles.cars : [], pct = (a, p) => a[Math.min(a.length - 1, Math.floor(a.length * p))];
L.bots.forEach((b, i) => {   // groups of up to four, all over the map, half of them beside a car
  const g = Math.floor(i / 4), c = spots[(g * 53 + (i % 4)) % spots.length], P = b.hero.player; P.pos.set(c.x + 1.6 * Math.cos(c.a), 0, c.z - 1.6 * Math.sin(c.a)); P.pos.y = L.I.world.heightAt(P.pos.x, P.pos.z); if (i % 2) b.hits.push("KeyE"); b.hero.life.iframes = 1e9;
});
await L.run(3); L.bots.forEach((b, i) => { b.deaf = i > 0; }); await L.run(4); sent.clear();   // (looking is each player's own computer's work, not the server's)
 S.info(); const ticks = [], tick = S.tick.bind(S); S.tick = () => { const a = performance.now(); tick(); ticks.push(performance.now() - a); };
await L.run(secs, (b, t) => {
  const i = L.bots.indexOf(b), drives = !!b.hero.seat().car; b.keys = drives ? ["KeyW", ...(Math.sin(t * 0.7 + i) > 0.75 ? ["KeyA"] : Math.sin(t * 0.5 + i) < -0.75 ? ["KeyD"] : [])] : ["KeyW", ...(i % 3 ? ["ShiftLeft"] : [])]; b.yaw = Math.sin(t * 0.13 + i) * 3;
  if (i % 4 === 2) { b.gun = 1; if (Math.floor(t * 4) !== b.f) { b.f = Math.floor(t * 4); b.hits.push("Mouse0"); } }
});
ticks.sort((a, b) => a - b); const kb = [...sent.values()].map((v) => v / secs / 1024), I = L.I;
console.log(`${n} players: tick ${(ticks.reduce((a, b) => a + b, 0) / ticks.length).toFixed(1)} ms average, ${pct(ticks, 0.5).toFixed(1)} median, ${pct(ticks, 0.95).toFixed(1)} 95%, ${pct(ticks, 0.99).toFixed(1)} 99%, ${pct(ticks, 1).toFixed(0)} worst; ${(kb.reduce((a, b) => a + b, 0) / kb.length).toFixed(1)} KB/s each, ${Math.max(...kb).toFixed(1)} most`);
console.log(`  world: ${I.peds.peds.filter((p) => !p.hero && p.h.group.visible).length} people, ${I.traffic.cars.filter((c) => c.active).length} cars driving, ${I.crew.reduce((a, h) => a + h.police.cops.filter((p) => p.active).length, 0)} officers, ${I.crew.filter((h) => h.seat().car).length} players in cars; ${L.faults.length} faults ${[...new Set(L.faults)].slice(0, 3).join(" | ").slice(0, 600)}`);
process.exit();
