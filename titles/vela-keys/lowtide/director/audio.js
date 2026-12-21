/* Director Mode sound: dialogue in the game's own eSpeak voices (vendor/mespeak), with the game's voice
   bus settings, and the game's own sound effects replayed offline from what the simulation asked for.
   Everything is rendered against the film's clock, so it lines up with the frames however slowly they
   were drawn. Stems come out separately: dialogue, effects and music are mixed by the render tool. */
import meSpeak from "../vendor/mespeak/mespeak.esm.js?v=dev";

const clean = (t) => t.replace(/[‘’]/g, "'").replace(/[^A-Za-z0-9 .,?!'-]/g, " ").replace(/\s+/g, " ").trim();
function toFloat(bytes) {
  const v = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let p = 12, rate = 22050;
  while (p + 8 <= v.byteLength) {
    const id = String.fromCharCode(v.getUint8(p), v.getUint8(p + 1), v.getUint8(p + 2), v.getUint8(p + 3)), size = v.getUint32(p + 4, true);
    if (id === "fmt ") rate = v.getUint32(p + 12, true);
    if (id === "data") { const n = Math.min(size, v.byteLength - p - 8) >> 1, out = new Float32Array(n); for (let i = 0; i < n; i++) out[i] = v.getInt16(p + 8 + i * 2, true) / 32768; return { pcm: out, rate }; }
    p += 8 + size + (size & 1);
  }
  return null;
}
// the voice variants eSpeak ships with in the game, the croak included
export const VOICES = ["m1", "m2", "m3", "m4", "m5", "m6", "f1", "f2", "f3", "f4", "f5", "croak", "klatt", "klatt2", "klatt3"];

export class FilmAudio {
  constructor(film) { this.film = film; this.lines = []; this.cues = []; }
  // synthesize now (on the film's clock), start the mouth, keep the clip for the dialogue stem
  speak(spec, voice, who) {
    const t = this.film.time, said = clean(spec.pronunciation || spec.text);
    let res = null;
    try {
      const a = window.DIRECTOR_CLOCK.aside(() => meSpeak.speak(said, { rawdata: "array", variant: voice.variant || "m3", pitch: voice.pitch ?? 42, speed: voice.speed ?? 168, amplitude: voice.amplitude ?? 110, wordgap: voice.wordgap ?? 1 }));
      if (a) res = toFloat(new Uint8Array(a));
    } catch (e) { console.warn("Director: eSpeak could not say", said, e); }
    const dur = res ? res.pcm.length / res.rate : said.split(" ").length * 0.33;
    const line = { t, text: spec.text, said, dur, rate: res ? res.rate : 22050, pcm: res ? res.pcm : null, gain: spec.gain ?? 1, who: who ? who.name : null, caption: spec.caption !== false };
    this.lines.push(line);
    if (res && who && who.mouth) who.mouth(res.pcm, res.rate);
    return new Promise((done) => this.film.wait(dur, done));
  }
  // a trailer-only sound (a whoosh, a hit, a riser) at the film's current time; files live under director/sfx or media/
  cue(file, o = {}) { this.cues.push({ t: this.film.time, file, gain: o.gain ?? 1 }); }
  // the dialogue stem: every line through the game's voice bus settings (rumble cut, presence lift, a firm compressor)
  async dialogueStem(seconds, rate = 48000) {
    const ctx = new OfflineAudioContext(2, Math.ceil(seconds * rate), rate);
    const hp = ctx.createBiquadFilter(); hp.type = "highpass"; hp.frequency.value = 130; hp.Q.value = 0.7;
    const pk = ctx.createBiquadFilter(); pk.type = "peaking"; pk.frequency.value = 2500; pk.Q.value = 0.9; pk.gain.value = 3;
    const cp = ctx.createDynamicsCompressor(); cp.threshold.value = -18; cp.knee.value = 10; cp.ratio.value = 2.8; cp.attack.value = 0.006; cp.release.value = 0.2;
    const out = ctx.createGain(); out.gain.value = 0.85;
    hp.connect(pk); pk.connect(cp); cp.connect(out); out.connect(ctx.destination);
    for (const L of this.lines) {
      if (!L.pcm) continue;
      const b = ctx.createBuffer(1, L.pcm.length, L.rate); b.copyToChannel(L.pcm, 0);
      const s = ctx.createBufferSource(); s.buffer = b; const g = ctx.createGain(); g.gain.value = L.gain;
      s.connect(g); g.connect(hp); s.start(L.t);
    }
    return ctx.startRendering();
  }
}

// a WAV file from an AudioBuffer (16-bit)
export function wav(buf) {
  const ch = buf.numberOfChannels, n = buf.length, rate = buf.sampleRate, out = new DataView(new ArrayBuffer(44 + n * ch * 2));
  const w = (o, s) => { for (let i = 0; i < s.length; i++) out.setUint8(o + i, s.charCodeAt(i)); };
  w(0, "RIFF"); out.setUint32(4, 36 + n * ch * 2, true); w(8, "WAVE"); w(12, "fmt "); out.setUint32(16, 16, true); out.setUint16(20, 1, true); out.setUint16(22, ch, true);
  out.setUint32(24, rate, true); out.setUint32(28, rate * ch * 2, true); out.setUint16(32, ch * 2, true); out.setUint16(34, 16, true); w(36, "data"); out.setUint32(40, n * ch * 2, true);
  const data = []; for (let c = 0; c < ch; c++) data.push(buf.getChannelData(c));
  let o = 44; for (let i = 0; i < n; i++) for (let c = 0; c < ch; c++) { const v = Math.max(-1, Math.min(1, data[c][i])); out.setInt16(o, v < 0 ? v * 32768 : v * 32767, true); o += 2; }
  return new Uint8Array(out.buffer);
}
