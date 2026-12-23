/* Cloak Brain PC client for Encore (via private Cloudflare Service Binding `env.BLINKS` → cloak-blinks-api → brain.usecloak.org).
   Handles:
   1. brainPullAndSplit(): YouTube accurate MP3 pull (yt-dlp) + neural Demucs (htdemucs) 4-stem splitting on Brain PC
   2. brainSplitBuffer():  Split any already-downloaded MP3 buffer on Brain PC with Demucs
   Streams NDJSON progress lines in real time and transfers individual MP3 stems sequentially
   as raw binary bytes so Worker RAM stays under ~12 MB. */

import { parseMp3 } from './mp3.js';
import { blobs } from './store.js';
import { LENGTH_SLACK } from './official.js';
import { err } from '../http.js';

// KV holds values up to 25 MB; 10 MB dropped long or high-bitrate songs after Brain had pulled and split them
const MAX_BYTES = 24 * 1024 * 1024;

async function sha256(buf) {
  return [...new Uint8Array(await crypto.subtle.digest('SHA-256', buf))]
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

async function readNdjsonStream(res, onEvent) {
  const reader = res.body.getReader();
  const dec = new TextDecoder();
  let buf = '';
  let finalObj = null;
  try {
    for (;;) {
      const { value, done } = await reader.read();
      if (done) break;
      buf += dec.decode(value, { stream: true });
      let nl;
      while ((nl = buf.indexOf('\n')) !== -1) {
        const line = buf.slice(0, nl).trim();
        buf = buf.slice(nl + 1);
        if (!line) continue;
        let obj;
        try { obj = JSON.parse(line); } catch { continue; }
        if (obj.done) finalObj = obj;
        else onEvent?.(obj);
      }
    }
    const tail = (buf + dec.decode()).trim();
    if (tail) {
      try {
        const obj = JSON.parse(tail);
        if (obj.done) finalObj = obj;
        else onEvent?.(obj);
      } catch {}
    }
  } finally {
    reader.releaseLock();
  }
  return finalObj;
}

async function pullBrainFileToStore(env, brainSha, fileName) {
  const res = await env.BLINKS.fetch(`https://ludo.internal/service/encore/file/${brainSha}/${fileName}`, {
    method: 'GET',
    signal: AbortSignal.timeout(45_000),
  });
  if (!res.ok) return null;
  const buf = await res.arrayBuffer();
  if (buf.byteLength < 4096 || buf.byteLength > MAX_BYTES) return null;
  let meta;
  try { meta = parseMp3(buf); } catch { return null; }
  const sha = await sha256(buf);
  const key = `audio/${sha}.mp3`;
  if (!(await blobs(env).head(key))) await blobs(env).put(key, buf);
  return {
    url: `/api/encore/audio/${sha}.mp3`,
    sha256: sha,
    bytes: meta.bytes,
    durationSec: meta.durationSec,
    bitrateKbps: meta.bitrateKbps,
    sampleRate: meta.sampleRate,
    channels: meta.channels,
  };
}

// The upload Brain picked runs a different length than the original recording: a cover, live take or other cut.
// The song's name in the library: the official release when one was found, otherwise what the upload itself says,
// never the player's typed words with the planner's guessed artist.
function labelOf(target, video, rawQuery) {
  if (target.official) return { title: target.title, artist: target.artist || null };
  const channel = video.channel?.replace(/\s-\sTopic$/i, '').trim() || null;
  const clean = String(video.title || '').replace(/\s*[([](official|lyric|audio|video|visuali[sz]er|hd|4k)[^)\]]*[)\]]/gi, '').trim();
  // never the upload's raw title: split "WASHED | ELEVATION RHYTHM" or "Artist - Title" into its parts
  const key = (x) => String(x || '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
  const parts = clean.split(/\s*[|｜•]\s*|\s+[-–—]\s+/).map((x) => x.trim())
    .filter((x) => x && !/^(official|lyrics?|audio|video|music video|visuali[sz]er|hd|4k)\b/i.test(x));
  if (parts.length >= 2) {
    const notChannel = parts.filter((x) => !channel || key(x) !== key(channel));
    if (notChannel.length < parts.length && notChannel.length) return { title: notChannel[0], artist: channel };
    const planned = parts.find((x) => key(x) === key(target.title));
    if (planned) return { title: planned, artist: parts.find((x) => x !== planned) || channel };
    return { title: parts[1], artist: parts[0] };
  }
  if (parts.length === 1) return { title: parts[0], artist: channel };
  return { title: target.title || rawQuery, artist: target.artist || channel };
}

function wrongLength(target, sec, emit) {
  if (!target.official || !sec || !target.durationSec || Math.abs(sec - target.durationSec) <= LENGTH_SLACK) return false;
  emit('retry', 'That upload wasn’t the original recording, checking other sources');
  return true;
}

/**
 * Searches YouTube, downloads exact matching MP3, and splits stems with Demucs on Cloak Brain PC.
 * Returns null if the Brain PC is offline/asleep or unavailable so caller can fall back cleanly.
 */
export async function brainPullAndSplit(env, { rawQuery, target, split = true }, emit = () => {}) {
  if (!env.BLINKS) return null;

  let res;
  try {
    res = await env.BLINKS.fetch('https://ludo.internal/service/encore/pull', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        // with the original release known, ask YouTube for exactly that (artist - title), not the player's words
        rawQuery: target.official && target.artist ? `${target.artist} - ${target.title}` : rawQuery,
        title: target.title,
        artist: target.artist || null,
        durationSec: target.durationSec || null,
        split,   // false: just pull the song; the player's Separate button splits it later (POST /api/encore/split)
        // the original recording, for Brain's pick of upload (official channel / Topic, same length, no covers)
        official: target.official && target.durationSec ? { title: target.title, artist: target.artist, album: target.album || null,
          durationSec: target.durationSec, slackSec: LENGTH_SLACK, source: target.official } : null,
      }),
      signal: AbortSignal.timeout(250_000),
    });
  } catch {
    return null;
  }

  if (!res || !res.ok || !res.body) return null;

  const finalObj = await readNdjsonStream(res, (ev) => {
    if (ev.text) emit(ev.stage || 'pull', ev.text, { problem: ev.problem, pct: ev.pct });
  });

  if (!finalObj || !finalObj.ok || !finalObj.sha256) return null;

  const brainSha = finalObj.sha256;
  const video = finalObj.video || {};

  let source = null;
  // Case 1: Brain PC split into 4 real neural Demucs MP3 stems!
  if (finalObj.split === 'brain' && Array.isArray(finalObj.stems) && finalObj.stems.length >= 2) {
    emit('finish', 'Saving stems');
    const storedStems = [];
    for (const s of finalObj.stems) {
      const saved = await pullBrainFileToStore(env, brainSha, s.file).catch(() => null);
      if (saved) {
        storedStems.push({
          id: s.id || s.role,
          role: s.role,
          label: s.label,
          family: s.family || s.role,
          ...saved,
        });
      }
    }
    const stemsOk = storedStems.length === finalObj.stems.length && !wrongLength(target, Math.max(...storedStems.map((s) => s.durationSec)), emit);
    // Encore plays the full song until Separate is pressed: keep the source too, and park the stems in the split
    // cache so the button gets them at once. Without a source file, return the stems (the player sums them).
    source = !split && stemsOk ? await pullBrainFileToStore(env, brainSha, 'source.mp3').catch(() => null) : null;
    if (source) {
      await env.KV.put(`encore:split:v1:${source.sha256}`, JSON.stringify({ stems: storedStems }), { expirationTtl: 90 * 86400 }).catch(() => {});
    } else if (stemsOk) {
      const maxDur = Math.max(...storedStems.map((s) => s.durationSec));
      const totalBytes = storedStems.reduce((a, s) => a + s.bytes, 0);
      const first = storedStems[0];
      return {
        id: brainSha.slice(0, 16),
        mode: 'mp3-stems',
        split: 'brain',
        ...labelOf(target, video, rawQuery),
        name: video.title || target.title,
        score: 0.96,
        reason: 'Pulled from YouTube and split into 4 neural stems on Cloak Brain',
        rankedBy: 'brain',
        source: { site: 'youtube', page: video.url || null, url: video.url || null },
        audio: {
          url: null,
          sha256: brainSha,
          bytes: totalBytes,
          durationSec: maxDur,
          bitrateKbps: first.bitrateKbps,
          sampleRate: first.sampleRate,
          channels: first.channels,
        },
        stems: storedStems,
      };
    }
  }

  // Case 2: the full song. Its stems come later, when the player asks (POST /api/encore/split).
  const sourceSaved = source || await pullBrainFileToStore(env, brainSha, 'source.mp3').catch(() => null);
  if (!sourceSaved || wrongLength(target, sourceSaved.durationSec, emit)) return null;

  return {
    id: sourceSaved.sha256.slice(0, 16),
    mode: 'mp3',
    split: null,
    ...labelOf(target, video, rawQuery),
    name: video.title || target.title,
    score: 0.92,
    reason: 'Pulled from YouTube via Cloak Brain',
    rankedBy: 'brain',
    source: { site: 'youtube', page: video.url || null, url: video.url || null },
    audio: sourceSaved,
    stems: [],
  };
}

/**
 * Sends a stored MP3 to the Cloak Brain PC for Demucs. Resolves its four stems, saved to the blob store, or throws:
 * `brain_offline` when Brain can't be reached, `split_failed` when it answered but couldn't separate the song.
 */
export async function brainSplitBuffer(env, mp3Buf, emit = () => {}) {
  const offline = () => err(503, 'brain_offline', 'Cloak Brain is offline right now.');
  const failed = () => err(502, 'split_failed', 'Cloak Brain couldn’t separate this one.');
  if (!env.BLINKS) throw offline();
  const res = await env.BLINKS.fetch('https://ludo.internal/service/encore/split', {
    method: 'POST',
    headers: { 'content-type': 'audio/mpeg' },
    body: mp3Buf,
    signal: AbortSignal.timeout(250_000),
  }).catch(() => null);
  if (!res?.ok || !res.body) throw offline();

  const finalObj = await readNdjsonStream(res, (ev) => {
    if (ev.text) emit(ev.stage || 'split', ev.text, { problem: ev.problem, pct: ev.pct });
  }).catch(() => null);
  if (!finalObj?.ok || !finalObj.sha256 || !Array.isArray(finalObj.stems)) throw failed();

  const stored = [];
  for (const s of finalObj.stems) {
    const saved = await pullBrainFileToStore(env, finalObj.sha256, s.file).catch(() => null);
    // a missing lane would be missing from the music too: all of them, or none
    if (!saved) throw failed();
    stored.push({ id: s.id || s.role, role: s.role, label: s.label, family: s.family || s.role, ...saved });
  }
  if (stored.length < 4) throw failed();
  return stored;
}
