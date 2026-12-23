// Run in Chromium at the repo origin. Use the queue's own scheduling and
// post-limiter stereo output. No alternate renderer, preset or forced cues.
import { DJEngine } from '../../apps/encore/dj/engine.js';
import { AutoDJ } from '../../apps/encore/dj/autodj.js';
import { loadTrack } from '../../apps/encore/dj/loader.js';
import { mixable } from '../../apps/encore/dj/discovery.js';

export async function audition(entries, mode, genre) {
  const sr = 44100;
  const decode = new OfflineAudioContext(2, 1, sr);
  const player = {
    _ensureDecodeContext: () => decode,
    async _decodeAudioUrl(url) {
      const res = await fetch(url);
      if (!res.ok) throw Error('Audio unavailable ' + res.status);
      return decode.decodeAudioData(await res.arrayBuffer());
    },
  };
  const tracks = [];
  const separated = mode === 'dj' && entries.every(e => e.active.stems?.filter(s => s.url).length === 4);
  for (const e of entries) tracks.push(await loadTrack(player, e, { fullOnly: true }));
  if (separated) {
    const prepared = [];
    for (const track of tracks) prepared.push(await loadTrack(player, track.entry, { verify: track }));
    if (prepared.every(Boolean)) tracks.splice(0, 2, ...prepared);
  }
  const [a, b] = tracks;
  const pre = 34 * 60 / a.analysis.bpm, post = 36 * 60 / b.analysis.bpm;
  const ctx = new OfflineAudioContext(2, Math.ceil((pre + post + 84 * 60 / a.analysis.bpm + 3) * sr), sr);
  const eng = new DJEngine(ctx);
  const [out, inn] = eng.decks;
  const dj = new AutoDJ(eng, entries.map(entry => ({ entry, curated: true })), { genre, mode });
  dj.mode = mode;
  dj.pos = 0;
  dj.deck = out;
  dj.running = true;
  dj.next = { pos: 1, ok: true, deck: inn };
  await out.load(a);
  await inn.load(b);
  eng.setMaster(out.id);
  eng.setXfade(0);
  const cue = dj.outAt(), lead = 0.4, at = lead + pre;
  if (cue < pre) throw Error('Insufficient pre-roll');
  out.play({ at: lead, input: cue - pre });
  // Stop just before the decision to let the worklets and active rate settle.
  const flush = () => Promise.all(eng.decks.map(d => d.node.latency()));
  await flush();
  ctx.suspend(at - 0.7).then(async () => {
    dj.tick();
    await flush();
    ctx.resume();
  });
  for (let t = at; t < at + 40 * 60 / a.analysis.bpm; t += 0.2) {
    ctx.suspend(t).then(async () => { if (eng.transition) eng.followBeats(true); await flush(); ctx.resume(); });
  }
  const buf = await ctx.startRendering();
  const h = dj.handle;
  if (!h || dj.pos !== 1 || eng.transition) throw Error('Did not complete the handoff');
  const n = Math.ceil((h.end - lead + post) * sr), offset = Math.floor(lead * sr);
  if (offset + n > buf.length) throw Error('Insufficient tail');
  const samples = new Float32Array(n * 2);
  for (let c = 0; c < 2; c++) {
    const src = buf.getChannelData(c);
    for (let i = 0; i < n; i++) samples[2 * i + c] = src[offset + i];
  }
  const meta = { loops: tracks.map(t => t.analysis.loops), drift: tracks.map(t => t.analysis.drift), quality: tracks.map(t => t.stemQuality), mode, genre, hashes: tracks.map(t => t.songKey), bpm: tracks.map(t => t.analysis.bpm),
    key: tracks.map(t => t.key.name), stems: tracks.map(t => t.stems.map(s => s.role)),
    fit: mixable(out,b), cue, incoming: inn.posAt(h.inAt), start: h.at - lead, entry: h.inAt - lead,
    end: h.end - lead, duration: n / sr, plan: h.plan };
  return { samples, meta };
}
