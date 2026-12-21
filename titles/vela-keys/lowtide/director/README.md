# Director Mode

Director Mode makes trailers, ads, shots and videos from the real Vela Keys game. It runs the game's own engine, city, people, traffic, police AI and car physics, then films them with cinematic cameras and renders frame by frame. Nothing is faked: a crash in a film is the game's physics, never an animation.

It is an internal production tool for agents. It is never packaged with the game (`tools/build_vela.py` skips `director/`), the game never loads it, and nothing on Ludo links to it.

## Quick start

From the Ludo root:

```sh
# render a project to _director/<project>/ (frames, stems, mix, mp4)
node titles/vela-keys/tools/director-render.mjs chromebook-trailer
# fast low-res check of one stretch
node titles/vela-keys/tools/director-render.mjs chromebook-trailer --res 270x480 --preview --range 19-38
# the editor in a browser
python3 -m http.server 8000 --bind 127.0.0.1
# open http://127.0.0.1:8000/titles/vela-keys/lowtide/director/?project=chromebook-trailer
```

The CLI installs puppeteer-core and @sparticuz/chromium on first run into `~/.cache/vela-director` (or `$DIRECTOR_DEPS`), or uses `$CHROME`. It needs `ffmpeg` on the path. It renders on SwiftShader, so it works on machines with no GPU.

CLI flags: `--res WxH`, `--fps n`, `--ss n` (supersample), `--seed n`, `--out dir`, `--preview` (fast encode), `--range a-b` (seconds; the sim still runs from 0), `--no-draw` (simulate only, for timing), `--trace` (the project's trace logs), `--no-frames` (delete the PNGs after encoding). Interrupted renders resume from the last saved frame.

Output: `frames/<camera>/%05d.png`, `dialogue.wav`, `sfx.wav`, `<project>.mp4` (mixed with music, ducked under dialogue) and one mp4 per extra camera from `film.record`.

## Projects

A project is a module in `projects/` registered in `projects/index.js`. Copy `projects/example-orbit.js` to start. A project can also be JSON (`json: true` in the registry, file `projects/<id>.json`, run by `json.js`; see `projects/example-json.json` and the shape at the top of `json.js`).

```js
export default async function (Director) {
  const film = await Director.create({ quality: "ultra", fps: 30, resolution: [1080, 1920], supersample: 1.5, seed: 42, duration: 12 });
  const host = await film.spawnCharacter("Theo");
  const car = await film.spawnVehicle("marlin", { at: [160.7, 159.5], yaw: Math.PI, paint: 0x2f6f8f });
  await film.setTime("17:45"); await film.setWeather("sunny");
  film.at(0.5, () => host.lookAtCamera());
  film.at(0.8, () => host.wave());
  film.at(1.2, () => host.say({ text: "This is The Vela Keys.", pronunciation: "This is the Vee Lah Keys." }));
  film.at(4, () => host.sitIn(car));
  film.at(6, () => { host.drive(film.route([161, 156], [165, 100]), { speed: 14 }); film.police.startPursuit(car, { level: 2 }); });
  film.shot(0, film.camera("closeup", { target: host, focal: 50, dof: { focus: host, fstop: 2 } }));
  film.shot(6, film.camera("chase", { target: car, focal: 32 }), { blend: 0.6 });
  await film.render("my-film");
}
```

## The film API (`api.js`)

- `Director.create(o)`: `quality` (default ultra), `fps`, `resolution`, `supersample`, `seed`, `duration`, `peds`, `cars`, `gore` (`"none"` for ads), `settle` (ms of real time for the city to load before the clock freezes).
- World: `setTime("17:45")`, `setWeather(name)` (sky.js weathers), `ground(x, z)`, `route(from, to, heading)` (road route through the traffic nav), `locals(near, n)` (nearby pedestrians to film).
- Cast: `spawnCharacter(name)` (one host per film; look and voice in `cast.js`), `spawnVehicle(model, { at, yaw, paint })` (models from `game/carmodels.js`; `marlin` is the Varo Snapper).
- Timing: `at(t, fn)` runs inside the simulation at film time t; `wait(sec)`, `once(fn)`, `onImpact(car, { min, after }, fn)` (fires on the first real hit).
- Cameras: `camera(kind, o)` then `shot(t, rig, { blend, name })` for the edit, `record(name, rig, { from, to })` for another camera on the same take.
- Time and look: `speed(t, scale, { ramp })` (slow motion and speed ramps; the sim steps smaller, so outcomes stay physical), `grade(t, look, { blend })` (looks: film, clean, dusk, night), `title(t, dur, draw)` with `caption()` and `endCard()` from `titles.js`.
- Sound: `setMusic(file, { at, offset, gain, fadeOut, duckRatio, dialogueGain })`. Game sound effects are recorded from the sim and rendered to their own stem.
- Police: `police.startPursuit(car, { level })`, `police.level(n)`, `police.stop()`, `police.cruisers`, `police.nearest(to)`.
- Traffic: `traffic.clear(near, r)`, `traffic.clearRoute(points, r, { parked })`, `traffic.panic(near, r)`.
- Debug: `trace(every, fn)` (runs only with `--trace`).

## Host and cars (`actors.js`)

Host: `place(p, yaw)`, `walkTo(p)`, `runTo(p)`, `stop()`, `turnTo(target)`, `enterVehicle(car)`, `exitVehicle()`, `sitIn(car)` (seated at once), `drive(points, { speed, lookahead, stopAtEnd, drift })`, `driveTo(p)`, `setSpeed(v)`, `brake()`, `wave()`, `waveFromWindow()`, `point(target)`, `shrug()`, `lookAt(target)`, `lookAtCamera()`, `lookAway()`, `say({ text, pronunciation }, voice)` (eSpeak with lip sync; `pronunciation` is what the synth reads, `text` is the caption), `host.voice` (`{ variant, pitch, speed, amplitude }`; variants in `audio.js`, including `croak`).

The host drives with the game's own car controls through a virtual gamepad, so the car behaves exactly as it does for a player. Cars: `launch({ speed, heading, spin })` throws a car into the physics for a crash test, `lights(on)`.

Targets anywhere (cameras, looks, focus) can be the host, a car, a pedestrian, `"camera"`, `[x, y, z]` or a function returning a point.

## Cameras (`cameras.js`)

Kinds: `still`, `path`/`dolly`/`crane`/`spline` (keys `{ t, at, look }`), `follow`/`track`, `chase`/`pursuit`, `mount`/`interior` (an offset in the car's frame), `orbit`/`drone`/`helicopter`, `closeup`, `reveal`/`zoomOut` (rises to map scale).

Shared options: `focal` (mm, 24 mm gate) or `fov`, `roll`, `handheld` (0 to 1), `shake` (impact shake from real hits near the camera), `dof: { focus, fstop }` (thin lens from the game's depth, focus can be a target and pulls as it moves), `grade`, `zoom`. Motion blur follows the camera with a 180 degree shutter.

## Determinism

`clock.js` loads before the game and seeds `Math.random`; once the city has loaded it moves `performance.now`, `Date.now`, timers and idle callbacks onto a virtual clock that only advances when the director steps a frame. The simulation draws random numbers only inside steps; drawing, audio and anything between frames use a separate stream. So the same seed and script give the same take every time, whatever the cameras do and however slowly frames render. Changing a camera never changes the action; changing the script before a moment can change everything after it.

Rules that keep it so:
- Do scene changes in `film.at()` (inside the sim), never in a camera function or a title.
- Retime shots freely; retime events and re-check the take with `--no-draw --trace` (fast, no frames).
- The render resolution and supersample do not change the simulation.

## Rendering quality

Films render on the game's Ultra settings with a cinematic config (more traffic, people in full detail, far draw distance), whatever a Chromebook would use in play. `post.js` adds the finishing pass: depth of field, supersample downsampling, ACES tonemapping, grade, chromatic aberration, vignette, grain and letterbox. Formats: any resolution and aspect (9:16, 16:9, 1:1), 24/30/60 fps. Roughly 5 to 9 s a frame at 1080x1920 with 1.5x supersample on a CPU.

## The editor

`director/?project=<id>` opens the editor around a live half-resolution preview: project picker, play/pause/step, scrubbing (re-simulates from the start to keep the take exact), free camera (F; WASD, Q/E, drag, wheel), shot library, scene tree, inspector (shot start, blend, focal, hand-held, shake, aperture; host voice), timeline lanes for cameras, dialogue, titles and events, undo/redo, save/load of edits as JSON, and Hide UI (H). Edits are kept in the browser and apply on top of the project script; copy settled edits into the script.

## Limits

- One host per film. Other people are the game's own locals.
- Scrubbing backward re-simulates from the start.
- Voices are eSpeak; use `pronunciation` for names (Vela = "Vee Lah").
- The trailer projects set `debug` god mode so the host can't be arrested mid-take.

## Files

| File | Role |
| --- | --- |
| `clock.js`, `settings.js` | Seeded virtual clock; Ultra settings shim with no persistence |
| `runtime.js` | Boots the game with the director hooks, steps the sim, renders through `post.js` |
| `api.js` | The film: timeline, shots, police, traffic, render protocol |
| `actors.js`, `cast.js` | Host and cars; Theo's look and voice |
| `cameras.js`, `post.js`, `titles.js`, `audio.js` | Camera rigs, finishing pass, captions and end cards, voices and the dialogue stem |
| `index.html`, `app.js`, `editor.*` | The editor page |
| `sound.html` | Renders the recorded game sound effects to a stem |
| `json.js` | JSON projects |
| `projects/` | Chromebook Trailer and examples |
| `../../tools/director-render.mjs` | The render CLI |
| `../../tools/director.test.mjs` | Tests: determinism, camera math, gameplay isolation, packaging |
