/* A song's stems, remembered per recording.

   Stems come from Cloak Brain and nowhere else. Once Brain has separated a recording, its four stem files are noted
   here under the recording's own hash, not on a library entry, so they're there again after a reload, after searching
   for the song again, and when Smart Mix brings it on. `open` means the listener asked for them: that song always
   shows its lanes from then on. */

import { splitSong } from './api.js';

const KEY = 'encore_stems_v1';
const MAX = 240;           // recordings remembered; the ones not used for longest go first
const UNREACHED = 'Couldn’t reach Cloak Brain.';

let all = null;
function read() {
  if (all) return all;
  try { all = JSON.parse(localStorage.getItem(KEY)) || {}; } catch { all = {}; }
  return all;
}
function write() {
  const keys = Object.keys(all).sort((a, b) => all[a].at - all[b].at);
  const drop = (n) => keys.splice(0, n).forEach((k) => delete all[k]);
  if (keys.length > MAX) drop(keys.length - MAX);
  // Storage full: let go of the oldest half and try once more.
  for (let i = 0; i < 2; i++) {
    try { localStorage.setItem(KEY, JSON.stringify(all)); return; } catch { drop(Math.ceil(keys.length / 2)); }
  }
}

const playable = (stems) => (stems || []).filter((s) => s?.url && s.role !== 'mix');
export const stemKey = (song) => song?.audio?.sha256 || song?.id || null;

/** The stems Encore has for a song: the ones it came with (a studio pack, a mashup), else Brain's. Empty if none yet. */
export function stemsOf(song) {
  const own = playable(song?.stems);
  return own.length ? own : playable(read()[stemKey(song)]?.stems);
}

/** Did the listener ask for this song's stems? Then they show whenever it plays. */
export function isOpen(song) {
  return Boolean(song?.separated || read()[stemKey(song)]?.open);
}

function note(key, change) {
  if (!key) return;
  read()[key] = { ...all[key], ...change, at: Date.now() };
  write();
}
export const openStems = (song) => note(stemKey(song), { open: true });

/** These files are gone or broken: ask Brain again next time. The song keeps its place as opened. */
export function forgetStems(song) {
  const key = stemKey(song);
  if (read()[key]?.stems) note(key, { stems: null });
}

const asking = new Map();   // recording → { job, heard: Set of status listeners, last }

/**
 * Brain's stems for a recording: remembered, or separated now. Several askers (the Separate button, lyric timing,
 * Smart DJ) share one request, and one of them leaving doesn't stop it for the rest.
 * Throws with a message that can be shown as it is.
 */
export async function brainStems(song, { signal, onStatus } = {}) {
  const sha = song?.audio?.sha256;
  if (!sha) throw new Error('This song can’t be separated.');
  signal?.throwIfAborted();
  const have = stemsOf(song);
  if (have.length) return have;
  let ask = asking.get(sha);
  if (!ask) {
    ask = { heard: new Set(), last: null };
    asking.set(sha, ask);
    const tell = (ev) => { ask.last = ev; for (const f of ask.heard) f(ev); };
    ask.job = splitSong(sha, { onStatus: tell }).then((res) => {
      const stems = playable(res?.stems);
      if (stems.length < 2) throw Object.assign(new Error('Cloak Brain is offline right now.'), { code: 'brain_offline' });
      note(sha, { stems });
      return stems;
    }, (e) => {
      // fetch itself failing says "Failed to fetch"; say what it means instead
      throw e?.status ? e : Object.assign(new Error(navigator.onLine === false ? 'You’re offline.' : UNREACHED), { code: 'brain_offline' });
    }).finally(() => asking.delete(sha));
    ask.job.catch(() => {});
  }
  if (onStatus) {
    ask.heard.add(onStatus);
    if (ask.last) onStatus(ask.last);
  }
  let leave;
  const left = new Promise((_, no) => {
    leave = () => no(signal.reason);
    signal?.addEventListener('abort', leave, { once: true });
  });
  try { return await Promise.race([ask.job, left]); }
  finally {
    ask.heard.delete(onStatus);
    signal?.removeEventListener('abort', leave);
  }
}
