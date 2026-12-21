/* Director Mode JSON projects: the same film API, described as data instead of a script.
   Shape (every field optional except shots):
   { "settings": { ...Director.create options },
     "time": "17:45", "weather": "sunny",
     "host": { "name": "Theo", "at": [x, z] | "spawn", "yaw": 0, "voice": { "variant": "croak", "pitch": 46 } },
     "cars": { "mine": { "model": "marlin", "at": [x, z], "yaw": 3.14, "paint": "#2f6f8f" } },
     "music": { "file": "media/theme.mp3", "gain": 0.6 },
     "events": [ { "t": 1, "do": "wave" }, { "t": 2, "do": "say", "text": "...", "pronunciation": "..." },
                 { "t": 3, "do": "walkTo", "to": [x, z] }, { "t": 4, "do": "enterVehicle", "car": "mine" },
                 { "t": 5, "do": "drive", "to": [x, z], "speed": 14 }, { "t": 6, "do": "pursuit", "car": "mine", "level": 2 },
                 { "t": 7, "do": "lookAtCamera" | "lookAway" | "point" | "waveFromWindow" | "brake" } ],
     "shots": [ { "t": 0, "kind": "orbit", "target": "host" | "car:mine" | [x, y, z], ...camera options } ],
     "speed": [ { "t": 10, "scale": 0.25, "ramp": 0.3 } ],
     "grade": [ { "t": 0, "look": "film" } ],
     "captions": [ { "t": 2, "dur": 2, "text": "..." } ],
     "render": "my-film" }
   Targets inside camera options ("target", "look", "focus") use the same strings. */
import { caption } from "./titles.js";

export async function runJSON(Director, spec) {
  const film = await Director.create(spec.settings || {});
  if (spec.time) await film.setTime(spec.time);
  if (spec.weather) await film.setWeather(spec.weather);
  const cars = {};
  let host = null;
  if (spec.host) {
    host = await film.spawnCharacter(spec.host.name || "Theo");
    const home = film.api.world.spawn;
    const at = !spec.host.at || spec.host.at === "spawn" ? [home.x, home.z] : spec.host.at;
    host.place(at, spec.host.yaw ?? home.yaw);
    if (spec.host.voice) Object.assign(host.voice, spec.host.voice);
  }
  for (const [id, c] of Object.entries(spec.cars || {})) {
    cars[id] = await film.spawnVehicle(c.model || "marlin", { at: c.at, yaw: c.yaw || 0, paint: typeof c.paint === "string" ? parseInt(c.paint.replace("#", ""), 16) : c.paint });
  }
  const ref = (v) => {
    if (v === "host") return host;
    if (v === "camera") return "camera";
    if (typeof v === "string" && v.startsWith("car:")) return cars[v.slice(4)];
    return v;
  };
  const deref = (o) => { const r = {}; for (const [k, v] of Object.entries(o)) r[k] = (k === "target" || k === "look" || k === "focus") ? ref(v) : (v && typeof v === "object" && !Array.isArray(v) ? deref(v) : v); return r; };
  if (spec.music) film.setMusic(spec.music.file, spec.music);
  for (const e of spec.events || []) film.at(e.t, () => {
    const car = e.car ? cars[e.car] : null;
    switch (e.do) {
      case "say": return host.say({ text: e.text, pronunciation: e.pronunciation });
      case "walkTo": return host.walkTo(e.to);
      case "runTo": return host.runTo(e.to);
      case "enterVehicle": return host.enterVehicle(car);
      case "sitIn": return host.sitIn(car);
      case "drive": return host.driveTo(e.to, { speed: e.speed || 14 });
      case "brake": return host.brake(1);
      case "pursuit": return film.police.startPursuit(car || host, { level: e.level || 2 });
      case "launch": return car.launch({ speed: e.speed || 20, heading: e.heading, spin: e.spin });
      default: if (typeof host[e.do] === "function") return host[e.do](e);
    }
  });
  for (const s of spec.shots || []) { const { t, kind, blend, name, ...o } = s; film.shot(t, film.camera(kind, deref(o)), { blend, name }); }
  for (const s of spec.speed || []) film.speed(s.t, s.scale, { ramp: s.ramp });
  for (const g of spec.grade || []) film.grade(g.t, g.look, { blend: g.blend });
  for (const c of spec.captions || []) film.title(c.t, c.dur, caption(c.text, c));
  await film.render(spec.render || "film", { duration: spec.settings && spec.settings.duration });
  return film;
}
