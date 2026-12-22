/* Sounds, sparks and voices that the game makes while a server runs it: each becomes a cue, and everyone near enough
   hears or sees it from where they're standing. Alone, none of this is used. */
import { cues } from "./shared.js?v=dev";

// which argument of each sound is how far away it is; the rest play at a volume that falls off
const FAR = { shot: 0, boom: 0, explosion: 0, grunt: 1, rattle: 1, chop: 1, punch: 1, swing: 1, horn: 0, beep: 0, impact: 1, pop: 0, bodyFall: 2, brakeSkid: 1, squirt: 0, soak: 0, splash: 0, tung: 0, party: 0, paper: 1, dial: 1, ring: 0, scream: 1 };
const LOUD = { crash: 0, glass: 0, plunge: 0 };   // argument 0 is how hard: softer with distance
const RANGE = { shot: 260, boom: 260, explosion: 320, horn: 110, scream: 90, crash: 110, glass: 60, brakeSkid: 70 };
const HELD = new Set(["siren", "engine", "skid", "heli", "whine", "alarmBell", "hospitalAlarm", "securityAlarm", "bankAlarm", "citySiren"]);   // ones that last: each screen runs its own from the shared state
const SKIP = new Set(["ambience", "weather", "speechBusy", "wantedUp", "duckAll", "roomTone", "voice", "click", "tick"]);
let screen = null;   // a client's side of it: { sfx, fx, ear() → { x, z, yaw } }
export function showOn(s) { screen = s; }

const SOUND = cues.cue("sound", (name, x, z, args) => {
  if (!screen || cues.late || !screen.sfx || !screen.sfx[name] || (screen.heard && screen.heard(name, x, z))) return;
  const e = screen.ear(), dx = x - e.x, dz = z - e.z, d = Math.hypot(dx, dz), a = args || [], pan = d < 1 ? 0 : Math.max(-0.8, Math.min(0.8, (dx * Math.cos(e.yaw) - dz * Math.sin(e.yaw)) / d * Math.min(1, d / 4)));
  if (FAR[name] !== undefined) { a[FAR[name]] = d; if (["shot", "boom", "impact", "grunt", "brakeSkid", "scream"].includes(name)) a[FAR[name] + 1] = pan; }
  else if (LOUD[name] !== undefined) a[0] = (a[0] ?? 0.5) / (1 + d / 25);
  else if (d > 22) return;
  screen.sfx[name](...a);
}, { at: (n, x, z) => ({ x, z }), reach: 80, predicted: true });
const LOUDER = cues.cue("sound.far", (...a) => SOUND_FN(...a), { at: (n, x, z) => ({ x, z }), reach: 300, predicted: true });
const SOUND_FN = cues.byName.get("sound").fn;
const LOOK = cues.cue("fx", (name, args) => { if (screen && !cues.late && screen.fx && screen.fx[name]) screen.fx[name](...args); }, { at: (n, a) => a[0], reach: 120, predicted: true });

const dumb = { set() {}, stop() {}, update() {} };
// a sound set for the server: `at()` says where whatever is happening is happening
export function soundsAt(at) {
  return new Proxy({}, { get: (t, k) => {
    if (typeof k !== "string" || SKIP.has(k)) return undefined; if (HELD.has(k)) return () => dumb;
    return t[k] || (t[k] = (...a) => { const p = at(); if (p) ((RANGE[k] || 0) > 80 ? LOUDER : SOUND)(k, p.x, p.z, a.map((x) => (x && typeof x === "object" && !x.isVector3 ? { female: x.female, pitch: x.pitch, age: x.age } : x))); });
  } });
}
const FX = new Set(["puff", "sparks", "hole", "shell"]);
export function fxAt() { return new Proxy({}, { get: (t, k) => (FX.has(k) ? t[k] || (t[k] = (...a) => LOOK(k, a)) : k === "then" ? undefined : () => {}) }); }
export const noFx = new Proxy({}, { get: (t, k) => (k === "then" ? undefined : () => {}) });
