/* What follows from what happens in Vela Keys: a shot frightens the street and is a crime, a car that's rammed takes
   it, a stolen one is reported. One set of rules for every way of playing: main.js wires them round its one player, and
   the server (sim/world.js) round everybody. Nothing here draws anything.

   W: { peds, pedHooks, traffic, vehicles, threats, street, hero(), target(), heroes() }
     hero()   → whoever is acting: they get the blame
     target() → whoever a pedestrian is dealing with
   a hero: { player, rig, life, arsenal, police, sfx, inside(), indoors: { shots, crime }, note: { … } }
     note: optional callbacks that only keep score for that player (stats, state of mind); they change nothing */
import * as THREE from "three";
import { deciding } from "./shared.js?v=dev";

export function playRules(W) {
  const { peds, pedHooks, traffic, vehicles, threats } = W;
  const now = () => performance.now(), note = (H, k, ...a) => H && H.note && H.note[k] && H.note[k](...a);
  const accuse = (H, kind, at, how) => { if (!H || !deciding()) return; if (H.inside && H.inside()) { if (H.indoors) H.indoors.crime(kind); } else if (H.police) H.police.crime(kind, at, how); };
  // whoever did it to this car lately, or whoever's acting now
  const culprit = (c) => (c && c.byWho && W.heroes().includes(c.byWho) ? c.byWho : W.hero());

  /* ---- people hitting back ---- */
  pedHooks.isDown = () => { const H = W.target(); return !H || H.life.dead || H.life.knock > 0; };
  pedHooks.onShove = (pd, dx, dz) => {
    const H = W.target(); if (!H || seated(H) || H.life.down) return;
    H.player.vel.x += dx * 5.5; H.player.vel.z += dz * 5.5; H.rig.shake = Math.max(H.rig.shake, 0.25);
    if (H.sfx && H.sfx.punch) H.sfx.punch("fist", 0);
    if (Math.random() < 0.25) H.life.fling({ dir: new THREE.Vector3(dx, 0.3, dz), force: 3.5 }, 1.3);
  };
  pedHooks.onHitPlayer = (pd, dmg, dir) => {
    const H = W.target(); if (!H || seated(H) || H.life.down) return;
    H.life.damage(dmg, { point: H.player.pos.clone().setY(H.player.pos.y + 1.4), dir: dir.setY(0.15), force: 2.5, cause: "fist" });
    if (H.sfx && H.sfx.punch) H.sfx.punch("fist", 0);
  };
  const seated = (H) => (H.ride ? !!H.ride._car : vehicles.driving);
  pedHooks.onDisable = (pd, kind) => note(W.hero(), "disable", pd, kind);
  pedHooks.onGore = (pd, kind, n) => note(W.hero(), "gore", pd, kind, n);

  /* ---- cars ---- */
  traffic.onImpact = (c, x, z, dx, dz, v, other, width) => {
    vehicles.hit(c, [x, z], [dx, dz], v, other, undefined, width);
    if (v > 11) threats.emit(x, z, "carCrash", Math.min(1.0, v / 22), 28, threats.time);
  };
  const wrap = (obj, name, make) => { if (!obj || !obj[name]) return; obj[name] = make(obj[name].bind(obj)); };
  wrap(vehicles, "enter", (enter) => (c) => {
    const H = W.hero(), P = H && H.police;
    if (P && deciding()) { if (c.cop) { P.crime("copcar", c); P.loseCruiser(c); } else if (c.ai) P.crime("carjack", c); }
    const r = enter(c); if (c && c.ai !== undefined) note(H, "hijack"); return r;
  });
  wrap(vehicles, "explode", (explode) => (c, ...a) => {
    const H = culprit(c), r = explode(c, ...a); note(H, "wreck");
    if (now() - (c.byPlayerT || -1e9) < 15000 && H && H.police && deciding()) H.police.crime("explosion", c);
    return r;
  });
  wrap(vehicles, "breakLamp", (f) => (...a) => { const r = f(...a); note(W.hero(), "lamp"); return r; });
  wrap(vehicles, "breakHydrant", (f) => (...a) => { const r = f(...a); note(W.hero(), "hydrant"); return r; });
  wrap(vehicles, "blast", (blast) => (x, y, z, ...a) => { const r = blast(x, y, z, ...a); if (W.street) W.street.blast(x, z); threats.emit(x, z, "explosion", 1.5, 65, threats.time); return r; });
  const ram = new WeakMap(); let ram0 = 0;
  wrap(vehicles, "impactCar", (impact) => (c, ...a) => {
    const H = W.hero(), last = H ? ram.get(H) || ram0 : 0;
    if (H && H.police && deciding() && c.cop && vehicles.car && c !== vehicles.car && now() - last > 2000) { ram.set(H, now()); H.police.crime("copassault", c); }
    return impact(c, ...a);
  });

  /* ---- hurting people ---- */
  if (peds && peds.damage) {
    const before = (pd) => ({ was: pd.dead, wasHostile: !!(pd.cop || (pd.free && pd.free.mode === "fight") || (pd.anger || 0) >= 2.2), wasHelpless: !!(pd.incap || pd.ko || (pd.hands || 0) > 0 || (pd.cower || 0) > 0) });
    // the bookkeeping after a hit: stats, the mental state, the crime. Also used for kills that skip damage() (a car crushing someone on the ground)
    const after = (pd, hit, { was, wasHostile, wasHelpless }) => {
      const H = W.hero(); if (!H || !deciding()) return;
      if (!was && pd.dead) {
        note(H, "silenced", pd); note(H, "downed", pd, hit);
        if (hit && hit.byPlayer) note(H, "kill", pd, { hostile: wasHostile, helpless: wasHelpless, car: !!(hit && hit.car) });
      }
      if (hit && hit.byPlayer && !was) {
        const kind = pd.dead ? (pd.cop ? "copkill" : "murder") : (pd.cop ? "copassault" : "assault");
        // what a witness saw: what it was done with, to whom, and how (witness.js puts the words together)
        const w = H.arsenal.weapon;
        const weapon = hit.car ? "car" : hit.blast ? "blast" : hit.melee ? (hit.blade ? "machete" : w && w.id === "melee" ? "bat" : "fists") : w && !w.melee ? w.id : "gun";
        accuse(H, kind, pd.rag ? pd.rag.p[0] : pd.h.group.position, { weapon, dead: !!pd.dead, decap: !!(hit.decap || (pd.dead && pd.headless)), fight: wasHostile && !pd.cop,
          victim: pd.cop ? "cop" : pd.voice && pd.voice.female ? "woman" : "man" });
      }
    };
    wrap(peds, "damage", (damage) => (pd, hit) => { if (pd.hero) return damage(pd, hit); const b = before(pd), r = damage(pd, hit); after(pd, hit, b); return r; });
    peds.onCrushKill = (pd, hit) => after(pd, hit, { was: false, wasHostile: false, wasHelpless: true });
  }
  for (const H of W.heroes()) arm(H);

  /* ---- gunfire: drivers panic, cars take rounds (enough of them and they go up), the street hears it ---- */
  function shot(H, pos, hit) {
    note(H, "shot"); traffic.panic(pos.x, pos.z, 75, true); round(H, pos, hit); note(H, "shotAt", pos, hit);
    const inside = !!(H.inside && H.inside());
    if (inside) { if (H.indoors) H.indoors.shots(pos); }
    else if (H.police && deciding()) H.police.crime("shots", pos, { weapon: H.arsenal.weapon ? H.arsenal.weapon.id : "gun" });
    if (!inside) { if (W.street) W.street.scare(pos.x, pos.z, 35); threats.emit(pos.x, pos.z, "gunshot", 0.9, 45, threats.time); }
  }
  function round(H, pos, hit) {
    if (!hit || !hit.point) return;
    // the first car along the round's path takes it
    const dx = hit.point.x - pos.x, dz = hit.point.z - pos.z, L = Math.hypot(dx, dz), ux = L ? dx / L : 0, uz = L ? dz / L : 0;
    const all = vehicles.all().filter((k) => { const x = k.x - pos.x, z = k.z - pos.z, a = x * ux + z * uz; return a > -5 && a < L + 5 && Math.abs(x * uz - z * ux) < 5; });   // only those along the line
    for (let t = 0.5; t < L; t += 0.35) {
      const x = pos.x + dx * t / L, z = pos.z + dz * t / L, y = pos.y + 1.4 + (hit.point.y - pos.y - 1.4) * t / L;
      const c = all.find((k) => k !== vehicles.car && !k.hidden && Math.abs(k.x - x) < 3 && Math.abs(k.z - z) < 3 && vehicles.touching(k, x, z, 0) && y < (k.y || 0) + (k.m ? k.m.cab.roof : 1.5));
      if (c) { c.byPlayerT = now(); c.byWho = H; if (!c.wreck) vehicles.shot(c, x, y, z, dx / L, dz / L); return; }
    }
    // a round into spilt fuel on the road can light it
    if (vehicles.damage && deciding()) vehicles.damage.shotAt(hit.point.x, hit.point.z);
  }
  function arm(H) {
    H.arsenal.onShot = (pos, hit) => shot(H, pos, hit);
    if (H.life && H.life.die) { const die = H.life.die.bind(H.life); H.life.die = (hit) => { const r = die(hit); note(H, "died"); return r; }; }
  }
  return { arm, shot };
}
