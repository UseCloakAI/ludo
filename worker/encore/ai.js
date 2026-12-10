/* Encore's two model calls, through Ludo's Cloak gateway:
   1. plan() — fast song identification + search queries for MP3 stems and full-mix MP3s
   2. rank() — smart (Nemotron 3 Ultra) ranking of verified MP3 stem packs or full-mix MP3 candidates */
import { cloakChat } from '../cloak.js';

const ask = async (env, o) => (await cloakChat(env, { app: 'encore', json: true, ...o })).json;

const PLAN_SYS = `You identify songs for an MP3 stem and audio search engine. Reply with ONE JSON object only, no prose:
{"title":str,"artist":str|null,"year":int|null,"genre":str,"key":str|null,"bpm":int|null,
 "durationSec":int|null,       // approximate duration of the original studio recording in seconds
 "instruments":[str],          // main parts in the original recording, vocals/lead first
 "stemTerms":[str],            // 2-3 short search queries for MP3 stems / multitracks / isolated tracks
 "audioTerms":[str],           // 2-3 short search queries for the best matching full-song MP3
 "urls":[str]}                 // direct .mp3 URLs you are confident exist; [] if unsure. Never invent.
If the query is vague (mood/genre), pick the single most likely famous song.`;

export const plan = (env, q, onActivity) => ask(env, {
  model: 'fast',
  effort: 'minimal',
  timeoutMs: 25000,
  system: PLAN_SYS,
  prompt: `Query: ${q.slice(0, 200)}`,
  maxTokens: 700,
  onActivity,
});

const RANK_SYS = `You rank verified MP3 audio candidates for how accurately they match a requested song.
Candidates are either:
- kind "stem-pack": pre-separated MP3 stems (vocals, drums, bass, guitar, keys, instrumental, etc.)
- kind "mp3": a single full-mix MP3 that will be split into stems.
Judge by:
1. Title, artist, and ID3 tag match to the target song (avoid remixes, covers, speeches, or wrong songs unless requested).
2. Duration closeness to the real song (penalize 15-35s previews/ringtones heavily if longer full versions exist).
3. Audio quality (higher bitrate/stereo preferred) and stem completeness (for stem-packs, more real isolated stems is better).
Reply with ONE JSON object only:
{"ranked":[{"id":str,"score":0..1,"reason":str (<=120 chars)}]}
Include every candidate id, best first. Score below 0.3 if it is clearly a different song or an unusable snippet.`;

export function rank(env, target, cands, fast = false) {
  const brief = cands.map((c) => {
    const host = (() => { try { return c.page ? new URL(c.page).hostname : c.source; } catch { return c.source; } })();
    if (c.kind === 'stem-pack') {
      return {
        id: c.id,
        kind: 'stem-pack',
        name: c.name,
        from: host,
        sec: c.durationSec,
        stems: c.stems.map((s) => `${s.role}:${s.label}(${s.durationSec}s,${s.bitrateKbps}kbps)`).join(', '),
      };
    }
    return {
      id: c.id,
      kind: 'mp3',
      name: c.name,
      from: host,
      sec: c.audio.durationSec,
      kbps: c.audio.bitrateKbps,
      ch: c.audio.channels,
      id3Title: c.audio.title || undefined,
      id3Artist: c.audio.artist || undefined,
    };
  });

  return ask(env, fast
    ? { model: 'fast', effort: 'minimal', timeoutMs: 20000, system: RANK_SYS, prompt: JSON.stringify({ target, candidates: brief }), maxTokens: 1200 }
    : { model: 'smart', effort: 'low', timeoutMs: 40000, system: RANK_SYS, prompt: JSON.stringify({ target, candidates: brief }), maxTokens: 1500 });
}
