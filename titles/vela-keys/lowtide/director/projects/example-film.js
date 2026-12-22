/* A film for the ray traced renderer: one take, two shapes, a car pulling away along the front at dusk.
   node titles/vela-keys/tools/director-render.mjs example-film --film */
export default async function (Director) {
  const film = await Director.create({ fps: 30, formats: { wide: [1920, 810], tall: [1080, 1920] }, seed: 7, duration: 4, peds: 20, cars: 14 });
  const host = await film.spawnCharacter("Theo"), X = 34, Z = 294;   // Tideline Avenue, by the junction
  const car = await film.spawnVehicle("manta", { at: [X, Z], yaw: -Math.PI / 2, paint: 0xb8141c });
  const road = []; for (let x = X; x > -200; x -= 12) road.push({ x, z: Z + 1.6 * Math.min(1, (X - x) / 20) });
  film.at(0, () => { host.sitIn(car); film.traffic.clearRoute(road, 9, { parked: 4 }); }); car.lights();
  film.at(1, () => host.drive(road, { speed: 13, stopAtEnd: false }));
  // the hour, the wet and the clouds belong to the picture, so they can be anything the shot wants
  film.sky({ from: "sunny", clock: "19:35", clouds: 0.34, fog: 0.5, wet: 0.8 });
  film.grade(0, { exposure: 1.4, haze: 0.3, heads: 14, bloom: 0.12, streak: 0.035, grain: 0.5 });
  const low = (focal, side) => film.camera("free", { at: (s) => [X + 6.6 - s * 0.3, 0.35 + s * 0.05, Z + side], look: () => [car.x, 0.7, car.z], target: car, focal, weight: 0.1, handheld: 0.2, dof: { focus: car, fstop: 2 } });
  film.shot(0, { wide: low(45, 1.9), tall: low(40, 1.5) }, { subject: car, name: "pulling away" });
  await film.render("example-film");
}
