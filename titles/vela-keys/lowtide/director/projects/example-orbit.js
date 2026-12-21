/* The smallest useful project: the host by his car, a wave, a line, an orbiting camera. Copy this to start a new one. */
export default async function (Director) {
  const film = await Director.create({ fps: 30, resolution: [1920, 1080], seed: 7, duration: 6 });
  const host = await film.spawnCharacter("Theo");
  const home = film.api.world.spawn;
  host.place([home.x, home.z], home.yaw + Math.PI);
  await film.setTime("17:45");
  await film.setWeather("sunny");
  film.at(0.3, () => host.lookAtCamera());
  film.at(0.6, () => host.wave());
  film.at(1.6, () => host.say({ text: "This is The Vela Keys.", pronunciation: "This is the Vee Lah Keys." }));
  film.shot(0, film.camera("orbit", { target: () => host.head(), radius: 3.2, height: -0.2, speed: 0.18, start: home.yaw + Math.PI, focal: 45, dof: { focus: host, fstop: 2 } }));
  await film.render("example-orbit");
}
