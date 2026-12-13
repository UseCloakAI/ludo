/* "Similar" songs for a playlist, through Ludo's Cloak gateway (src/cloak.js, app 'encore', no cost, no keys).
   The UI only ever says "Similar": no model or provider names reach the player. */
import * as cloak from '../../src/cloak.js';

export const norm = (s) => String(s || '').toLowerCase()
  .replace(/\(.*?\)|\[.*?\]/g, ' ')
  .replace(/\b(feat|ft)\.?\s.*$/, ' ')
  .replace(/[^a-z0-9]+/g, ' ')
  .trim();
export const songKey = (title, artist) => `${norm(title)}|${norm(String(artist || '').split(/,|&| x | and /i)[0])}`;

// Same seeds in the same order give the same list back (cached on the playlist).
export const seedSig = (seeds) => seeds.map((s) => songKey(s.title, s.artist)).join(';');

const SYSTEM = 'You suggest songs for a music player. Only real, released songs that you are sure exist, with their '
  + 'official title and main artist. Reply as JSON: {"songs":[{"title":"…","artist":"…"}]}';

// Clean the list: real-looking entries, nothing already in the playlist, no repeats.
export function cleanSuggestions(raw, exclude = [], count = 6) {
  const seen = new Set(exclude.map((s) => songKey(s.title, s.artist)));
  const out = [];
  for (const s of Array.isArray(raw) ? raw : []) {
    const title = String(s?.title || '').trim().slice(0, 120);
    const artist = String(s?.artist || '').trim().slice(0, 120);
    if (!title || !artist) continue;
    const k = songKey(title, artist);
    if (seen.has(k)) continue;
    seen.add(k);
    out.push({ title, artist });
    if (out.length >= count) break;
  }
  return out;
}

export async function similarSongs(seeds, { exclude = [], count = 6, signal } = {}) {
  const list = seeds.slice(0, 25).map((s, i) => `${i + 1}. ${s.title}${s.artist ? ` by ${s.artist}` : ''}`).join('\n');
  const prompt = `A playlist has these songs:\n${list}\n\nSuggest ${count + 3} other songs that fit it: similar sound, mood and era, `
    + 'a mix of the same artists and others. Do not repeat any listed song.';
  const { json } = await cloak.chat({ app: 'encore', model: 'fast', system: SYSTEM, prompt, json: true, maxTokens: 700, signal });
  return cleanSuggestions(json?.songs, [...seeds, ...exclude], count);
}
