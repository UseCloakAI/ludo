/* Encore's two model calls, through Ludo's Cloak gateway: plan (fast) then rank (smart = Nemotron 3 Ultra). */
import { cloakChat } from '../cloak.js';
import { BANKS } from './gm.js';

const ask = async (env, o) => (await cloakChat(env, { app: 'encore', json: true, ...o })).json;

const PLAN_SYS = `You identify songs for a MIDI search engine. Reply with ONE JSON object only, no prose:
{"title":str,"artist":str|null,"year":int|null,"genre":str,"key":str|null,"bpm":int|null,
 "seconds":int|null,            // length of the best-known recording, in seconds
 "instruments":[str],          // instruments in the original recording, lead first
 "terms":[str],                // 2-4 short search queries for MIDI sites, best first (e.g. "artist title", "title")
 "urls":[str]}                 // direct .mid URLs you are confident exist; [] if unsure. Never invent.
If the query is vague (mood/genre), pick the single most likely famous piece.`;

// Identifying the song is easy: the fast model, little thinking, 25 s cap (then we search with the raw query).
export const plan = (env, q, onActivity) => ask(env, { model: 'fast', effort: 'minimal', timeoutMs: 25000, system: PLAN_SYS, prompt: `Query: ${q.slice(0, 200)}`, maxTokens: 600, onActivity });

const RANK_SYS = `You rank MIDI files for how accurately they reproduce a target song, then pick SoundFont banks.
Banks: ${Object.entries(BANKS).map(([k, v]) => `${k} (${v})`).join('; ')}.
Each candidate has a "check" from a strict verifier (title words found in the file/link/page, length vs the real song, parts). Never score a candidate above 0.3 when check.ok is false. "plays" = how many people played/downloaded it on its source: among correct versions, prefer the popular one.
Judge by: filename/title match, artist, duration vs the real song, instrument set vs the original, note density, number of stems (too few = simplified, one piano track = reduction).
Reply with ONE JSON object only:
{"ranked":[{"id":str,"score":0..1,"reason":str (<=120 chars),
  "banks":{"<channel>":"<bank>"}}]}   // bank per channel; omit channels that should use FluidR3_GM
Include every candidate id, best first. Score below 0.3 if it is clearly a different song.`;

// Ranking is the hard part: the smart model (Nemotron 3 Ultra), some thinking, 40 s cap; then the fast model
// (20 s); then a heuristic.
export function rank(env, target, cands, fast = false) {
  const brief = cands.map((c) => ({
    id: c.id, name: c.name, from: c.page ? new URL(c.page).hostname : c.source, sec: c.midi.durationSec, bpm: c.midi.bpm, tracks: c.midi.tracks,
    check: c.check, plays: c.pop || undefined, title: c.midi.title || undefined,
    stems: c.midi.stems.map((s) => `${s.channel}:${s.drums ? 'drums' : s.gm}${s.names.length ? `(${s.names[0]})` : ''}x${s.notes}`).join(' '),
  }));
  return ask(env, fast ? { model: 'fast', effort: 'minimal', timeoutMs: 20000, system: RANK_SYS, prompt: JSON.stringify({ target, candidates: brief }), maxTokens: 1200 }
    : { model: 'smart', effort: 'low', timeoutMs: 40000, system: RANK_SYS, prompt: JSON.stringify({ target, candidates: brief }), maxTokens: 1500 });
}
