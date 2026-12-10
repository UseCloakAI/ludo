/* Encore's two model calls, through Ludo's Cloak gateway (role "smart" = Nemotron 3 Ultra): plan, then rank. */
import { cloakChat } from '../cloak.js';
import { BANKS } from './gm.js';

const ask = async (env, system, user, maxTokens) =>
  (await cloakChat(env, { app: 'encore', model: 'smart', system, prompt: user, maxTokens, json: true })).json;

const PLAN_SYS = `You identify songs for a MIDI search engine. Reply with ONE JSON object only, no prose:
{"title":str,"artist":str|null,"year":int|null,"genre":str,"key":str|null,"bpm":int|null,
 "instruments":[str],          // instruments in the original recording, lead first
 "terms":[str],                // 2-4 short search queries for MIDI sites, best first (e.g. "artist title", "title")
 "urls":[str]}                 // direct .mid URLs you are confident exist; [] if unsure. Never invent.
If the query is vague (mood/genre), pick the single most likely famous piece.`;

export const plan = (env, q) => ask(env, PLAN_SYS, `Query: ${q.slice(0, 200)}`, 600);

const RANK_SYS = `You rank MIDI files for how accurately they reproduce a target song, then pick SoundFont banks.
Banks: ${Object.entries(BANKS).map(([k, v]) => `${k} (${v})`).join('; ')}.
Judge by: filename/title match, duration vs the real song, instrument set vs the original, note density, number of stems (too few = simplified, one piano track = reduction).
Reply with ONE JSON object only:
{"ranked":[{"id":str,"score":0..1,"reason":str (<=120 chars),
  "banks":{"<channel>":"<bank>"}}]}   // bank per channel; omit channels that should use FluidR3_GM
Include every candidate id, best first. Score below 0.3 if it is clearly a different song.`;

export function rank(env, target, cands) {
  const brief = cands.map((c) => ({
    id: c.id, name: c.name, from: c.page ? new URL(c.page).hostname : c.source, sec: c.midi.durationSec, bpm: c.midi.bpm, tracks: c.midi.tracks,
    stems: c.midi.stems.map((s) => `${s.channel}:${s.drums ? 'drums' : s.gm}${s.names.length ? `(${s.names[0]})` : ''}x${s.notes}`).join(' '),
  }));
  return ask(env, RANK_SYS, JSON.stringify({ target, candidates: brief }), 1500);
}
