/* Preferred versions: when a player marks a search result as the right version of a song ("Not correct version",
   then "Yes, this one"), Encore remembers it here so later searches for that song play it first.

   KV `encore:pref:v1:<hash(artist|title)>` = { title, artist, pick, result, votes: { <resultId>: [voter, ...] }, at }
   - The song is keyed by its identified title and artist (the official release when known), not the typed words,
     so "africa toto" and "toto - africa" share one pick.
   - A voter is a salted hash of the IP: one vote per person per song, and voting again moves it.
   - The first pick for a song counts straight away. Replacing an existing pick needs more people behind the new
     version than behind the current one, so one person can't undo a pick others agreed on.
   - Each person's own choice also stays in their library on their device, so it always wins for them. */
import { err, send, originOk } from '../http.js';

const TTL = 365 * 86400;
const MAX_CANDIDATES = 16;
const MAX_VOTERS = 200;

const norm = (s) => String(s || '').toLowerCase().normalize('NFKC').replace(/[^\p{L}\p{N}]+/gu, ' ').trim().slice(0, 160);
const sha = async (s) => [...new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s)))]
  .map((b) => b.toString(16).padStart(2, '0')).join('');

export async function prefKey(target) {
  const title = norm(target?.title);
  if (!title) return null;
  return `encore:pref:v1:${(await sha(`${norm(target?.artist)}|${title}`)).slice(0, 24)}`;
}

// The agreed version of a song, or null. `skip`: result ids or audio hashes that must not come back (a retry).
export async function preferredVersion(env, target, skip = []) {
  const key = await prefKey(target).catch(() => null);
  if (!key) return null;
  const rec = await env.KV.get(key, 'json').catch(() => null);
  const r = rec?.result;
  if (!r?.id || skip.includes(r.id) || (r.audio?.sha256 && skip.includes(r.audio.sha256))) return null;
  return { ...r, preferred: true };
}

// Put the agreed version first in a list of results (it may not be in the list at all).
export function withPreferred(results, pick) {
  if (!pick) return results;
  return [pick, ...results.filter((r) => r.id !== pick.id)];
}

// POST /api/encore/prefer { id }: this result is the right version of its song.
export async function handlePrefer(req, env) {
  if (req.method !== 'POST') throw err(405, 'method', 'POST only');
  if (!originOk(req, env)) throw err(403, 'origin', 'not allowed from this origin');
  const ip = req.headers.get('cf-connecting-ip') || 'anon';
  if (env.CLOAK_RL_HIGH) {
    const { success } = await env.CLOAK_RL_HIGH.limit({ key: `encore-prefer:${ip}` });
    if (!success) throw err(429, 'rate_limited', 'Too many changes. Try again in a minute.');
  }
  const b = await req.json().catch(() => ({}));
  const id = String(b.id || '');
  if (!/^[0-9a-f]{16}$/.test(id)) throw err(400, 'bad_id', 'valid result id required');
  // Only real search results can be picked: they're the ones Encore stored when it found them.
  const song = await env.KV.get(`encore:song:${id}`, 'json');
  if (!song?.target) throw err(404, 'not_found', 'that version is no longer available');
  const key = await prefKey(song.target);
  if (!key) throw err(400, 'bad_song', 'that version has no title');

  const voter = (await sha(`encore-pref:${ip}`)).slice(0, 16);
  const rec = (await env.KV.get(key, 'json').catch(() => null))
    || { title: song.target.title, artist: song.target.artist || null, pick: null, result: null, votes: {} };
  for (const k of Object.keys(rec.votes)) {
    rec.votes[k] = rec.votes[k].filter((v) => v !== voter);
    if (!rec.votes[k].length && k !== rec.pick) delete rec.votes[k];
  }
  rec.votes[id] = [...(rec.votes[id] || []), voter].slice(-MAX_VOTERS);
  // keep the pick and the most-backed candidates
  const ranked = Object.keys(rec.votes).sort((a, c) => (a === rec.pick ? -1 : c === rec.pick ? 1 : rec.votes[c].length - rec.votes[a].length));
  for (const k of ranked.slice(MAX_CANDIDATES)) delete rec.votes[k];

  const n = (k) => rec.votes[k]?.length || 0;
  if (!rec.pick || rec.pick === id || !rec.result || n(id) > n(rec.pick)) {
    const { target, ...result } = song;
    rec.pick = id;
    rec.result = result;
  }
  rec.at = new Date().toISOString();
  await env.KV.put(key, JSON.stringify(rec), { expirationTtl: TTL });

  const shared = rec.pick === id;
  return send({ ok: true, shared, votes: n(id), needed: shared ? 0 : n(rec.pick) + 1 - n(id) }, 200, { 'cache-control': 'no-store' });
}
