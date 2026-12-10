/* Cloak API client (OpenAI-compatible chat completions, tier kairos = Nemotron 3 Ultra). Two calls per fresh search: plan, then rank. */
import { BANKS } from './gm.js';

async function chat(env, system, user, maxTokens = 1200) {
  const r = await (env.CLOAK || globalThis).fetch(`${env.CLOAK_API_BASE.replace(/\/$/, '')}/chat/completions`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', authorization: `Bearer ${env.CLOAK_API_KEY}` },
    body: JSON.stringify({
      model: env.CLOAK_MODEL,
      temperature: 0.2,
      max_tokens: maxTokens,
      messages: [{ role: 'system', content: system }, { role: 'user', content: user }],
    }),
    signal: AbortSignal.timeout(45000),
  });
  if (!r.ok) throw Object.assign(new Error(`cloak ${r.status}: ${(await r.text()).slice(0, 200)}`), { status: 502 });
  const j = await r.json();
  return json(j.choices?.[0]?.message?.content || '');
}

// Nemotron may wrap output in <think> or ``` fences: take the last balanced JSON object.
export function json(text) {
  const t = text.replace(/<think>[\s\S]*?<\/think>/g, '').replace(/```(?:json)?/g, '');
  for (let s = t.indexOf('{'); s !== -1; s = t.indexOf('{', s + 1)) {
    let depth = 0, inStr = false, esc = false;
    for (let i = s; i < t.length; i++) {
      const c = t[i];
      if (inStr) { if (esc) esc = false; else if (c === '\\') esc = true; else if (c === '"') inStr = false; continue; }
      if (c === '"') inStr = true; else if (c === '{') depth++;
      else if (c === '}' && --depth === 0) { try { return JSON.parse(t.slice(s, i + 1)); } catch { break; } }
    }
  }
  throw Object.assign(new Error('model returned no JSON'), { status: 502 });
}

const PLAN_SYS = `You identify songs for a MIDI search engine. Reply with ONE JSON object only, no prose:
{"title":str,"artist":str|null,"year":int|null,"genre":str,"key":str|null,"bpm":int|null,
 "instruments":[str],          // instruments in the original recording, lead first
 "terms":[str],                // 2-4 short search queries for MIDI sites, best first (e.g. "artist title", "title")
 "urls":[str]}                 // direct .mid URLs you are confident exist; [] if unsure. Never invent.
If the query is vague (mood/genre), pick the single most likely famous piece.`;

export const plan = (env, q) => chat(env, PLAN_SYS, `Query: ${q.slice(0, 200)}`, 600);

const RANK_SYS = `You rank MIDI files for how accurately they reproduce a target song, then pick SoundFont banks.
Banks: ${Object.entries(BANKS).map(([k, v]) => `${k} (${v})`).join('; ')}.
Judge by: filename/title match, duration vs the real song, instrument set vs the original, note density, number of stems (too few = simplified, one piano track = reduction).
Reply with ONE JSON object only:
{"ranked":[{"id":str,"score":0..1,"reason":str (<=120 chars),
  "banks":{"<channel>":"<bank>"}}]}   // bank per channel; omit channels that should use FluidR3_GM
Include every candidate id, best first. Score below 0.3 if it is clearly a different song.`;

export function rank(env, target, cands) {
  const brief = cands.map((c) => ({
    id: c.id, name: c.name, sec: c.midi.durationSec, bpm: c.midi.bpm, tracks: c.midi.tracks,
    stems: c.midi.stems.map((s) => `${s.channel}:${s.drums ? 'drums' : s.gm}${s.names.length ? `(${s.names[0]})` : ''}x${s.notes}`).join(' '),
  }));
  return chat(env, RANK_SYS, JSON.stringify({ target, candidates: brief }), 1500);
}
