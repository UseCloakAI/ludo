/* SoundFont proxy (pulled through Cloak's server): gleitz midi-js-soundfonts (one JS file of base64 MP3 notes per GM instrument) → plain JSON,
   cached in R2 or KV. Optional ?lo=&hi= (MIDI note numbers) trims to the notes a stem actually plays: less to download. */
import { BANKS, DEFAULT_BANK, GM, DRUMS } from './gm.js';
import { blobs } from './store.js';
import { cloakRaw } from '../cloak.js';

const NOTE = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 };
export const noteNum = (n) => { const m = /^([A-G])(b?)(-?\d)$/.exec(n); return m ? NOTE[m[1]] - (m[2] ? 1 : 0) + (+m[3] + 1) * 12 : -1; };

async function fetchBank(env, bank, inst) {
  const key = `sf/${bank}/${inst}.json`;
  const hit = await blobs(env).get(key);
  if (hit) return hit.json();
  const r = await cloakRaw(env, 'encore', `${env.SF_BASE}/${bank}/${inst}-mp3.js`, 20000).catch(() => null);
  if (!r) return null;
  if (!r.ok) return null;
  const notes = {};
  for (const m of (await r.text()).matchAll(/"([A-G]b?-?\d)"\s*:\s*"data:audio\/[\w.+-]+;base64,([^"]+)"/g)) notes[m[1]] = m[2];
  if (!Object.keys(notes).length) return null;
  const out = { bank, instrument: inst, mime: 'audio/mpeg', notes };
  await blobs(env).put(key, JSON.stringify(out));
  return out;
}

export async function soundfont(env, bank, inst, url) {
  if (!BANKS[bank] || !(GM.includes(inst) || inst === DRUMS)) return null;
  const sf = (await fetchBank(env, bank, inst)) || (bank !== DEFAULT_BANK && (await fetchBank(env, DEFAULT_BANK, inst)));
  if (!sf) return null;
  const lo = +url.searchParams.get('lo'), hi = +url.searchParams.get('hi');
  if (!(hi > 0)) return sf;
  // keep a 2-semitone margin so the player can repitch to any missing neighbour
  const notes = Object.fromEntries(Object.entries(sf.notes).filter(([n]) => { const k = noteNum(n); return k >= lo - 2 && k <= hi + 2; }));
  return { ...sf, notes };
}
