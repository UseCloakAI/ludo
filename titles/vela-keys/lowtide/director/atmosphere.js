/* Director Mode sky: the game's own hours and weathers, chosen for the picture alone.
   The simulation keeps running in its own time and weather (what police can see, tyre grip, the random numbers), so the
   sky can change on a cut, or slide through an evening, without changing a single thing that happens in the take. */
import { WEATHER_DEF } from "../game/sky.js?v=dev";
const C = window.DIRECTOR_CLOCK;
const HELD = ["nightFactor", "wetness", "rainLevel", "cloudCov", "fogDensity", "lightning", "weatherName", "moodVig"];
const clock = (s) => { if (typeof s === "number") return s; const [h, m] = String(s).split(":"); return +h * 60 + +m; };

/* S: { clock: "19:40", from: "sunny", to: "rain", k: 0..1 between the two, clouds, fog, rain, swell, wet: how wet the streets look, drift: seconds
   added to the clouds' own time }. Any value may be a function of film time. */
export class Atmosphere {
  constructor(film) {
    this.film = film; const sky = film.api.sky, u0 = sky.update; this.S = null;
    sky.update = (t, focus, cam, min, dt, indoor) => {
      const S = this.live; if (!S || !C.drawing) return u0(t, focus, cam, min, dt, indoor);
      const A = WEATHER_DEF[S.from || "sunny"], B = WEATHER_DEF[S.to || S.from || "sunny"], k = S.k ?? 0, D = {};
      for (const f in A) D[f] = f === "overcastCol" ? A[f].clone().lerp(B[f], k) : A[f] + (B[f] - A[f]) * k;
      if (S.storm === undefined) D.storm = 0; if (S.rain !== undefined) D.rain = S.rain; if (S.fog !== undefined) D.fogMul = S.fog; if (S.clouds !== undefined) D.clouds = S.clouds; if (S.swell !== undefined) D.swell = S.swell;
      WEATHER_DEF.film = D; sky.setWeather("film", true);
      u0(t + (S.drift || 0), focus, cam, clock(S.clock), 0.001, indoor);
      if (S.wet !== undefined) film.api.boulevard.wet = S.wet;
    };
  }
  at(t) {
    const shot = this.film.activeShot(t), own = shot && shot.cur.shot.sky, S = this.S || own ? Object.assign({}, this.S, own) : null;
    if (S) for (const k in S) if (typeof S[k] === "function") S[k] = S[k](t); return S;
  }
  // run fn (which draws or reads the scene) under the film's sky, then put the simulation's own weather back
  under(t, fn) {
    const S = this.at(t); if (!S) return C.aside(fn);
    const a = this.film.api, sky = a.sky, keep = {}, bl = a.boulevard, wet = bl.wet, next = bl.next, grip = a.vehicles.env.wetness;
    for (const f of HELD) keep[f] = sky[f];
    this.live = S;
    try { return C.aside(fn); }
    finally { this.live = null; C.aside(() => sky.setWeather(keep.weatherName, true)); for (const f of HELD) sky[f] = keep[f]; bl.wet = wet; bl.next = next; a.vehicles.env.wetness = grip; }
  }
}
