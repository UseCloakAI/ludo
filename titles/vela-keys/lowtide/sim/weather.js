/* The day and the weather: what time it is, what the sky's doing and when it changes next. The sky (game/sky.js)
   draws it, wet roads and eyesight use it; on a server everybody shares one. No drawing here. */
export const WEATHER = {
  sunny:    { clouds: 0.22, darken: 0.0,  fogMul: 0.82, rain: 0.0,  wet: 0.0,  swell: 0.85, storm: 0.0, vigAdd: -0.02 },
  overcast: { clouds: 0.78, darken: 0.32, fogMul: 1.35, rain: 0.0,  wet: 0.0,  swell: 1.1,  storm: 0.0, vigAdd: 0.06 },
  fog:      { clouds: 0.65, darken: 0.26, fogMul: 2.55, rain: 0.0,  wet: 0.0,  swell: 0.75, storm: 0.0, vigAdd: 0.14 },
  rain:     { clouds: 0.92, darken: 0.48, fogMul: 1.85, rain: 0.72, wet: 0.85, swell: 1.45, storm: 0.15, vigAdd: 0.10 },
  storm:    { clouds: 1.0,  darken: 0.64, fogMul: 2.25, rain: 1.0,  wet: 1.0,  swell: 2.15, storm: 1.0, vigAdd: 0.16 }
};
export const WEATHERS = Object.keys(WEATHER);
export const DAY = 1440, START = 19 * 60 + 12, MINUTE = 2;   // a game day in minutes, dusk when you arrive, seconds a game minute takes

export function pickNextWeather(clockMin, R = Math.random) {
  const day = clockMin >= 450 && clockMin <= 1050;
  const bag = day
    ? [["sunny", 50], ["overcast", 24], ["fog", 10], ["rain", 11], ["storm", 5]]
    : [["sunny", 36], ["overcast", 28], ["fog", 18], ["rain", 12], ["storm", 6]];
  let r = R() * bag.reduce((s, b) => s + b[1], 0);
  for (const [name, w] of bag) { r -= w; if (r <= 0) return name; }
  return "sunny";
}
export class Weather {
  constructor() { this.cur = "sunny"; this.target = "sunny"; this.blend = 1; this.nextShift = 125; this.shared = false; }   // shared: a server decides
  set(name, instant = false) {
    if (!WEATHER[name]) return false;
    this.cur = this.target; this.target = name; this.blend = instant ? 1 : 0; this.nextShift = 130 + Math.random() * 90; return true;
  }
  step(dt, clockMin) {
    if (this.shared) return;
    this.nextShift -= dt; if (this.nextShift <= 0) this.set(pickNextWeather(clockMin));
    if (this.blend < 1) this.blend = Math.min(1, this.blend + dt / 16);
  }
  at(key) { const A = WEATHER[this.cur], B = WEATHER[this.target], k = this.blend * this.blend * (3 - 2 * this.blend); return A[key] + (B[key] - A[key]) * k; }
}
// how dark it is, near enough for what people can see (the sky has the exact curve)
export function nightAt(clockMin) { const m = ((clockMin % DAY) + DAY) % DAY; return m < 300 || m > 1230 ? 1 : m < 420 ? 1 - (m - 300) / 120 : m > 1080 ? (m - 1080) / 150 : 0; }
