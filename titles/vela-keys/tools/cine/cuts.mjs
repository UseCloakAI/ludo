// cuts: [{ t, before, after }], the average brightness (0 to 1) of the frames either side. A jump of more than `stops` reads as a mistake
export function exposures(cuts, stops = 1.6) {
  return cuts.filter((c) => c.before > 0.02 && c.after > 0.02 && Math.abs(Math.log2(c.after / c.before)) > stops)
    .map((c) => `${c.t.toFixed(2)} s: the picture jumps ${Math.abs(Math.log2(c.after / c.before)).toFixed(1)} stops ${c.after > c.before ? "brighter" : "darker"} on the cut`);
}

/* How much a film moves, how bright its middle tones are and how long it holds a shot. frames: grey pictures of the same small size, in
   order (measure() makes them); shots: where each begins, in frames. The numbers to beat are the game's own intro, measured the same way */
export const INTRO = { motion: 12.5, mid: 98, length: 1.3 };
const mid = (a) => { const s = [...a].sort((x, y) => x - y); return s.length ? s[s.length >> 1] : 0; };
export function pace(frames, shots, fps = 30) {
  const move = frames.map((f, i) => { if (!i) return 0; const g = frames[i - 1]; let s = 0; for (let k = 0; k < f.length; k++) s += Math.abs(f[k] - g[k]); return s / f.length; });
  const tone = frames.map((f) => { const h = new Uint32Array(256); for (const v of f) h[v]++; let n = 0, v = 0; while (v < 255 && (n += h[v]) < f.length / 2) v++; return v; });
  return shots.map((a, i) => { const b = shots[i + 1] ?? frames.length; return { t: a / fps, length: (b - a) / fps, motion: mid(move.slice(a + 1, b)), mid: mid(tone.slice(a, b)) }; }).filter((s) => s.length > 0);
}
// a line for each shot that falls well short of the intro. share: how much of it is enough
export function dull(shots, share = 0.55, goal = INTRO) {
  return shots.filter((s) => s.motion < goal.motion * share || s.mid < goal.mid * share || s.length > goal.length * 2.4).map((s) => `${s.t.toFixed(2)} s: ` + [s.motion < goal.motion * share && `little moves (${s.motion.toFixed(1)}, the intro ${goal.motion})`, s.mid < goal.mid * share && `dark (${s.mid}, the intro ${goal.mid})`, s.length > goal.length * 2.4 && `held ${s.length.toFixed(1)} s`].filter(Boolean).join(", "));
}
// the grey pictures of a film file (bars cut off first), through ffmpeg
export function measure(file, run, { bars = 0, w = 320 } = {}) {
  const buf = run("ffmpeg", ["-v", "error", "-i", file, "-vf", `crop=iw:ih-${2 * bars},scale=${w}:-2:flags=area,format=gray`, "-f", "image2pipe", "-c:v", "pgm", "-"], { maxBuffer: 1 << 30 }).stdout, out = [];
  for (let p = 0; p < buf.length;) { const m = /^P5\s+(\d+)\s+(\d+)\s+255\s/.exec(buf.subarray(p, p + 32).toString("latin1")); if (!m) break; const n = m[1] * m[2]; out.push(buf.subarray(p + m[0].length, p + m[0].length + n)); p += m[0].length + n; }
  return out;
}
