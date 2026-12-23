/* Stems for Encore, from Cloak Brain (the home PC running Demucs htdemucs) and nowhere else.
   Brain's stems are kept (KV `encore:split:v1:<sha256>`, 90 days), so a song is only ever separated once.
   When Brain can't do it this throws, and Encore says so and offers another try: there is no lesser fallback. */

import { brainSplitBuffer } from './brain.js';
import { blobs } from './store.js';
import { err } from '../http.js';

const TTL = 90 * 86400;
const LANES = 4;   // vocals, drums, bass, other: a set missing one would be missing music

export async function splitMp3Stems(env, sha256, emit = () => {}) {
  const key = `encore:split:v1:${sha256}`;
  const cached = await env.KV.get(key, 'json').catch(() => null);
  if (cached?.stems?.length >= LANES && cached.stems.every((s) => s.url)) {
    return { mode: 'mp3-stems', split: 'brain', stems: cached.stems };
  }
  const song = await blobs(env).get(`audio/${sha256}.mp3`);
  if (!song) throw err(404, 'not_found', 'That song is no longer stored. Search for it again.');
  const stems = await brainSplitBuffer(env, song.body, emit);
  await env.KV.put(key, JSON.stringify({ stems }), { expirationTtl: TTL }).catch(() => {});
  return { mode: 'mp3-stems', split: 'brain', stems };
}
