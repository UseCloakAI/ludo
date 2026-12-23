#!/usr/bin/env node
/* Cut one film out of several exported scenes: trace the frames it needs, put them together with the sound, check the result.

   node titles/vela-keys/tools/cine/edit.mjs trace film.json     (only the frames in the edit, both shapes; run it again to carry on)
   node titles/vela-keys/tools/cine/edit.mjs cut film.json       (a master per shape, and a copy under `limit` MB)
   node titles/vela-keys/tools/cine/edit.mjs check film.json     (missing frames, flicker, pace next to the intro, loudness, cut sheets)

   The edit is a JSON file kept outside the repository; paths in it are relative to it:
   { "name": "my-film", "fps": 30, "spp": 2, "frames": "frames", "sound": "mix.wav", "limit": 36,
     "shapes": { "wide": { "view": 0, "size": [1920, 810], "pad": [1920, 1080] }, "tall": { "view": 1, "size": [1080, 1920] } },
     "clips": [{ "scene": "a/scene", "from": 90, "to": 324 }, { "scene": "b/scene", "from": 240, "to": 435 }],
     "cuts": [58, 97] }
   A clip is a stretch of one scene (its own frame numbers, both ends included); they play in order. `cuts` are camera cuts inside
   clips, in film frames. `scene` is what `director-render.mjs <project> --export` writes. Needs ffmpeg. */
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { measure, pace, dull } from "./cuts.mjs";

// every frame of the film in order: { film, clip, frame }
export function plan(clips) {
  let film = 0;
  return clips.flatMap((c, clip) => { if (!(c.to >= c.from)) throw new Error(`clip ${clip} ends before it starts`); return Array.from({ length: c.to - c.from + 1 }, (_, i) => ({ film: film++, clip, frame: c.from + i })); });
}
// frames in the order to trace them: every 8th, then every 4th, then the rest, so a problem anywhere shows early
export const coarse = (list) => [0, 1, 2].map((p) => list.filter((f) => (f.film % 8 === 0 ? 0 : f.film % 4 === 0 ? 1 : 2) === p));
// film frames that begin a shot: where clips meet, and the cuts given
export function starts(clips, cuts = []) { let n = 0; return [...new Set([...clips.map((c) => { const a = n; n += c.to - c.from + 1; return a; }), ...cuts])].sort((a, b) => a - b).filter((f) => f < n); }
// single frames that differ from both neighbours while the neighbours agree: a pop, or a frame from somewhere else
export function flicker(frames) {
  const gap = (a, b) => { let s = 0; for (let k = 0; k < a.length; k++) s += Math.abs(a[k] - b[k]); return s / a.length; }, out = [];
  for (let i = 1; i < frames.length - 1; i++) if (Math.min(gap(frames[i - 1], frames[i]), gap(frames[i], frames[i + 1])) > 2.2 * Math.max(1.5, gap(frames[i - 1], frames[i + 1]))) out.push(i);
  return out;
}

const run = (cmd, args, o = {}) => { const r = spawnSync(cmd, args, Object.assign({ maxBuffer: 1 << 30 }, o)); if (r.error || r.status !== 0) throw new Error(`${cmd} failed: ${r.error?.message || r.stderr || r.status}`); return r; };
const ff = (args) => run("ffmpeg", ["-v", "error", "-y", ...args], { stdio: ["ignore", "inherit", "inherit"] });
const five = (n) => String(n).padStart(5, "0");

function main([job, file]) {
  if (!["trace", "cut", "check"].includes(job) || !file) { console.log("edit.mjs trace|cut|check film.json"); process.exit(1); }
  const base = path.dirname(path.resolve(file)), film = { name: "film", fps: 30, spp: 4, frames: "frames", limit: 36, ...JSON.parse(fs.readFileSync(file, "utf8")) };
  const at = (p) => path.resolve(base, p), list = plan(film.clips), dir = (c, s) => path.join(at(film.frames), path.dirname(film.clips[c].scene), s), png = (f, s) => path.join(dir(f.clip, s), five(f.frame) + ".png");
  const shapes = Object.entries(film.shapes), gone = (s) => list.filter((f) => !fs.existsSync(png(f, s))), master = (s) => at(`${film.name}-${s}-master.mp4`), copy = (s) => at(`${film.name}-${s}.mp4`);

  if (job === "trace") {
    if (shapes.every(([s]) => !gone(s).length)) return console.log("every frame is there");
    const cine = run("sh", [path.join(path.dirname(fileURLToPath(import.meta.url)), "fetch.sh")], { stdio: ["ignore", "pipe", "inherit"] }).stdout.toString().trim().split("\n").pop();
    for (const pass of coarse(list)) for (let c = 0; c < film.clips.length; c++) for (const [s, o] of shapes) {
      const need = pass.filter((f) => f.clip === c && !fs.existsSync(png(f, s))).map((f) => f.frame); if (!need.length) continue;
      fs.mkdirSync(dir(c, s), { recursive: true });
      run(cine, [at(film.clips[c].scene), dir(c, s), "--view", String(o.view), "--size", o.size.join("x"), "--spp", String(film.spp), "--over", s, "--frames", need.join(",")], { stdio: "inherit" });
    }
    return;
  }
  for (const [s, o] of shapes) {
    const miss = gone(s); if (miss.length) { console.log(`${s}: ${miss.length} frames missing, the first at ${miss[0].film}`); process.exitCode = 1; continue; }
    if (job === "cut") {
      const tmp = fs.mkdtempSync(at(".cut-"));
      try {
        list.forEach((f) => fs.symlinkSync(png(f, s), path.join(tmp, five(f.film) + ".png")));
        const col = ["-pix_fmt", "yuv420p", "-colorspace", "bt709", "-color_primaries", "bt709", "-color_trc", "bt709"], sec = list.length / film.fps;
        const vf = (o.pad ? `pad=${o.pad[0]}:${o.pad[1]}:(ow-iw)/2:(oh-ih)/2,` : "") + "scale=out_color_matrix=bt709:out_range=tv,format=yuv420p";
        ff(["-framerate", String(film.fps), "-i", path.join(tmp, "%05d.png"), ...(film.sound ? ["-i", at(film.sound), "-c:a", "aac", "-b:a", "256k"] : []), "-vf", vf, "-c:v", "libx264", "-crf", "14", "-preset", "slow", ...col, "-t", String(sec), "-movflags", "+faststart", master(s)]);
        // the copy: two passes to a size, so it opens anywhere
        const rate = Math.floor((film.limit * 8000) / sec * 0.96 - 256), v = ["-c:v", "libx264", "-preset", "medium", "-b:v", rate + "k", "-maxrate", Math.round(rate * 1.8) + "k", "-bufsize", rate * 2 + "k", ...col, "-passlogfile", path.join(tmp, "pass")];
        ff(["-i", master(s), ...v, "-pass", "1", "-an", "-f", "null", "-"]); ff(["-i", master(s), ...v, "-pass", "2", "-c:a", "copy", "-movflags", "+faststart", copy(s)]);
        for (const f of [master(s), copy(s)]) console.log(f, (fs.statSync(f).size / 1e6).toFixed(0) + " MB");
      } finally { fs.rmSync(tmp, { recursive: true, force: true }); }
      continue;
    }
    const f = copy(s); if (!fs.existsSync(f)) { console.log(`${s}: no film yet, run cut first`); process.exitCode = 1; continue; }
    const bars = o.pad ? (o.pad[1] - o.size[1]) / 2 : 0, grey = measure(f, run, { bars, w: 96 }), from = starts(film.clips, film.cuts), pops = flicker(grey);
    console.log(`${s}: ${grey.length} of ${list.length} frames; flicker at ${pops.join(", ") || "none"}`); if (grey.length !== list.length || pops.length) process.exitCode = 1;
    for (const l of dull(pace(measure(f, run, { bars }), from, film.fps))) console.log("  " + l);
    if (film.sound) { const e = run("ffmpeg", ["-hide_banner", "-nostats", "-i", f, "-map", "0:a", "-af", "ebur128=peak=true", "-f", "null", "-"]).stderr.toString(), n = (k) => (e.slice(e.lastIndexOf("Summary")).match(new RegExp(k + ":\\s+(-?[\\d.]+)")) || [])[1]; console.log(`  sound ${n("I")} LUFS, peak ${n("Peak")} dB`); }
    // the frames either side of every cut, a row for each
    const near = from.filter((c) => c).flatMap((c) => Array.from({ length: 10 }, (_, i) => Math.min(list.length - 1, Math.max(0, c - 4 + i)))), sheet = at(`${film.name}-${s}-cuts.png`);
    if (near.length) { const pick = [...new Set(near)]; ff(["-i", f, "-vf", `select='${pick.map((n) => `eq(n,${n})`).join("+")}',scale=${o.size[0] > o.size[1] ? 226 : 150}:-2,tile=10x${Math.ceil(pick.length / 10)}`, "-frames:v", "1", "-fps_mode", "passthrough", sheet]); console.log("  " + sheet); }
  }
}
if (process.argv[1] && fs.realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) main(process.argv.slice(2));
