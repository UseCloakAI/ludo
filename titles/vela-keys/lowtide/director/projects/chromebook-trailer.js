/* Chromebook Trailer: a 9:16 reel. Theo, the host, shows off The Vela Keys from his front walk,
   introduces his car and the local police, and then doesn't pull over.
   Everything on screen is the real game: its city, people, cars, police AI and crash physics. */
import { caption, endCard, loadWordmark, loadFonts } from "../titles.js?v=dev";

export default async function (Director) {
  const film = await Director.create({ quality: "ultra", fps: 30, resolution: [1080, 1920], supersample: 1.5, seed: 42, duration: 44.5, peds: 34, cars: 28, gore: "none" });
  await Promise.all([loadWordmark(), loadFonts()]);
  const api = film.api, S = api.world.spawn;
  api.debug.flags.god = true;   // a trailer, not a game over

  /* ---- the set ---- */
  await film.setTime("17:40");
  await film.setWeather("sunny");
  const host = await film.spawnCharacter("Theo");
  host.voice = { variant: "croak", pitch: 46, speed: 160, amplitude: 120 };   // the old croak voice: the game's funniest
  const walk = { x: S.x + 0.6, z: S.z };            // his front walk, the house behind him
  const facingStreet = Math.atan2(1, 0.02);          // east, toward the street
  host.place([walk.x, walk.z], facingStreet);
  // the Snapper, parked at the curb in front of the house, facing south
  const car = await film.spawnVehicle("marlin", { at: [160.7, 159.5], yaw: Math.PI, paint: 0x2f6f8f });
  const house = [S.x - 5, 3.2, S.z];
  film.setMusic("media/theme.mp3", { at: 0, offset: 0, gain: 0.55, fadeOut: 2.5, duckRatio: 8, dialogueGain: 2.4 });
  const say = (t, text, pronunciation) => { film.at(t, () => host.say(pronunciation ? { text, pronunciation } : text)); film.title(t, Math.max(1.3, text.length * 0.065 + 0.6), caption(text)); };

  /* ---- 1. on the front walk ---- */
  film.at(0, () => host.lookAtCamera());
  say(0.35, "This game runs on your Chromebook.");
  film.shot(0, film.camera("dolly", { keys: [
    { t: 0, at: [walk.x + 2.4, 1.72, walk.z + 0.9], look: () => host.head() },
    { t: 2.8, at: [walk.x + 1.9, 1.66, walk.z + 0.6], look: () => host.head() }
  ], focal: 50, dof: { focus: host, fstop: 1.8 }, handheld: 0.5 }));
  film.at(2.85, () => host.wave({ duration: 1.9 }));
  say(3.2, "This is The Vela Keys.", "This is the Vee Lah Keys.");
  film.shot(2.8, film.camera("still", { at: [walk.x + 3.6, 1.5, walk.z - 1.4], look: () => host.head().setY(host.head().y - 0.35), focal: 35, dof: { focus: host, fstop: 2.4 }, handheld: 0.4 }));

  /* ---- 2. up and away: the island ---- */
  film.shot(5.4, film.camera("reveal", { target: [walk.x, 1.6, walk.z], yaw: facingStreet + 0.5, dur: 6.6, from: { dist: 3.2, height: 0.25, fov: 40 }, to: { dist: 360, height: 300, angle: 1.4, fov: 46 }, lookEnd: [20, 0, 0] }));
  say(9.4, "Explore the city.");

  /* ---- 3. the locals ---- */
  let local = null;
  film.at(11.9, () => { local = film.locals([walk.x + 6, walk.z], 1)[0] || null; });
  film.shot(12, film.camera("follow", { target: () => local || host, offset: [1.8, 1.45, 3.4], look: () => local || host, stiffness: 5, focal: 40, dof: { focus: () => local || host, fstop: 2 }, handheld: 0.6 }));
  say(12.3, "Meet the locals.");

  /* ---- 4. the house, the car ---- */
  film.at(14.4, () => { host.lookAway(); host.turnTo(house); });
  film.at(14.9, () => host.point(house, { duration: 1.8 }));
  say(14.9, "That's my house.");
  film.shot(14.4, film.camera("dolly", { keys: [
    { t: 0, at: [walk.x + 7.5, 1.4, walk.z + 4.5], look: [walk.x - 3, 2.6, walk.z] },
    { t: 2.6, at: [walk.x + 6.5, 1.6, walk.z + 2.5], look: [walk.x - 3, 2.6, walk.z] }
  ], focal: 28, handheld: 0.3 }));
  film.at(17.0, () => { host.turnTo(car); host.point(car, { duration: 1.6 }); });
  say(17.1, "That's my car.");
  film.shot(17.0, film.camera("dolly", { keys: [
    { t: 0, at: [163.5, 1.1, 163.8], look: [160.7, 0.9, 159.5] },
    { t: 2.1, at: [164.2, 1.25, 162.6], look: [160.7, 0.9, 159.5] }
  ], focal: 30, dof: { focus: car, fstop: 4 } }));

  /* ---- 5. in the car, waving; the welcoming committee ---- */
  // the run: pull out, then north up the avenue past Bellwether, flat out; a roadblock waits at the junction
  const RUN = [[161.5, 156], [164.8, 149], ...film.route([165.4, 120], [175, -330], Math.PI).slice(0, -1)];
    film.at(15.5, () => film.police.startPursuit(car, { level: 2 }));
  film.at(19.05, () => { host.sitIn(car); host.lookAtCamera(); host.waveFromWindow({ duration: 2.6 }); });
  film.shot(19.1, film.camera("mount", { target: car, offset: [-2.3, 1.25, 0.6], look: [-0.3, 1.05, -0.2], focal: 35, dof: { focus: host, fstop: 2.2 }, handheld: 0.5 }));
  say(19.6, "And that's the local welcoming committee.");
  film.at(21.6, () => host.lookAway());
  // the nearest cruiser, lights going, from low by the Snapper's back bumper
  const cop = () => { const n = film.police.nearest(car); return n ? n.car : car.car; };
  film.shot(20.75, film.camera("follow", { target: car, offset: [-1.8, 0.9, -3.4], look: () => ({ x: cop().x, y: 0.9, z: cop().z }), stiffness: 8, focal: 45, handheld: 0.45 }));
  film.at(21.85, () => { film.traffic.clear(car, 45); film.traffic.clearRoute(RUN, 9, { parked: 3.2 }); });   // on the cut: room to pull out
  film.at(22.6, () => host.drive(RUN, { speed: 7, stopAtEnd: false }));

  /* ---- 6. the decision ---- */
  film.at(23.4, () => host.lookAtCamera());
  film.shot(23.4, film.camera("mount", { target: car, offset: [-0.32, 1.28, 2.25], look: () => host.head(), focal: 30, dof: { focus: host, fstop: 2.4 }, handheld: 0.5 }));
  say(23.6, "I should probably pull over.");
  say(25.4, "Or, hear me out.");
  say(26.8, "What if I didn't?");
  film.at(28.0, () => { host.lookAway(); host.setSpeed(31); film.police.level(3); });
  for (const t of [28.15, 32.55, 34.95]) film.at(t, () => film.traffic.clearRoute(RUN.slice(1), 9));

  /* ---- 7. the pursuit ---- */
  film.shot(28.2, film.camera("mount", { target: car, offset: [0, 0.42, 2.55], look: [0, 0.65, 20], focal: 22, handheld: 0.3 }));
  film.shot(30.0, film.camera("chase", { target: car, dist: 9, height: 2.4, focal: 28, handheld: 0.4 }));
  film.shot(31.6, film.camera("drone", { target: car, radius: 24, height: 18, speed: 0.16, start: 2.2, drift: 1.2, focal: 32 }));
  // over the shoulder of the trunk: the cruiser right on the bumper
  film.shot(32.9, film.camera("mount", { target: car, offset: [0.7, 1.05, -2.7], look: [0.2, 0.9, -16], focal: 30, handheld: 0.5 }));
  // from the roof: the police have blocked the avenue ahead
  film.shot(33.6, film.camera("mount", { target: car, offset: [0, 1.9, -0.6], look: [0, 1.0, 22], focal: 26, handheld: 0.4 }));

  /* ---- 8. the finish: into the roadblock, in slow motion. The police set it up themselves; the crash is the physics. ---- */
  const BLOCK = [177, -5];
  film.speed(33.95, 0.22, { ramp: 0.25 });
  film.speed(37.2, 1, { ramp: 0.5 });
  film.shot(33.95, film.camera("still", { at: [172.2, film.ground(172.2, -16) + 1.1, -16], look: [180, film.ground(180, 4) + 0.9, 4], focal: 30, handheld: 0.25 }));
  film.record("crash-wide", film.camera("still", { at: [191, film.ground(191, 6) + 2.4, 6], look: [179, film.ground(179, -4) + 1.2, -4], focal: 32 }), { from: 33.8, to: 38 });
  film.onImpact(car, { min: 12, after: 33 }, () => host.brake(1));   // the hit is real; the driver just stops trying
  film.shot(37.3, film.camera("orbit", { target: car, radius: 8.5, height: 2.4, speed: 0.2, start: 1.2, focal: 30, dof: { focus: car, fstop: 3.2 } }));
  film.grade(37.3, "dusk", { blend: 1 });

  /* ---- 9. the title ---- */
  film.title(40.0, 4.5, endCard({ cta: "PLAY NOW ON CHROMEBOOKS AND PCs", url: "ludo.usecloak.org/vela" }));
  if (film.o.trace) for (const t of [33.5, 33.9, 34.2]) film.at(t, () => { const c = car.car; console.log("block", t, JSON.stringify(film.police.cruisers.filter((k) => Math.hypot(k.x - c.x, k.z - c.z) < 70).map((k) => [+k.x.toFixed(1), +k.z.toFixed(1), +k.a.toFixed(2), Math.round(Math.hypot(k.vx || 0, k.vz || 0))])), "car", c.x.toFixed(1), c.z.toFixed(1), c.a.toFixed(2)); });
  if (film.o.trace) film.trace(0.5, () => {
    const c = car.car, P = api.player.pos, T = host.task;
    const V = api.vehicles, L = api.life, pad = film.rt.input.pad;
    if (false) console.log("block", JSON.stringify(film.police.cruisers.filter((k) => Math.hypot(k.x - c.x, k.z - c.z) < 60).map((k) => [+k.x.toFixed(1), +k.z.toFixed(1), +k.a.toFixed(2), Math.round(Math.hypot(k.vx || 0, k.vz || 0))])), "car", c.x.toFixed(1), c.z.toFixed(1), c.a.toFixed(2));
    return { dbg: [V.car === c, !!V.act, V.leaving, L.down, L.knock, L.busted, L.dead, api.input.locked, pad.lx.toFixed(2), pad.r2.toFixed(2), V.ctl.thr.toFixed(2), V.ctl.brk.toFixed(2), c.gear, !!c.flip && c.flip.toFixed(2), V.dyn.has(c)], car: [Math.round(c.x), Math.round(c.z)], v: Math.round(car.speed),  leg: T && T.pts ? T.i + "/" + T.pts.length : null, lvl: api.police.level,
      cops: film.police.cruisers.map((k) => [Math.round(Math.hypot(k.x - c.x, k.z - c.z)), Math.round(Math.hypot(k.vx || 0, k.vz || 0))]) };
  });
  if (film.o.trace) film.record("top", film.camera("follow", { target: car, offset: [0.01, 30, 0], local: false, focal: 24 }));
  await film.render("chromebook-trailer");
  return film;
}
