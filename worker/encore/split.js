/* Server-side stem separation orchestrator for Encore.
   Supports:
   1. Custom self-hosted Demucs / Cloak Brain splitter endpoint via env.STEM_SPLITTER_URL (+ optional env.STEM_SPLITTER_TOKEN)
   2. Replicate HTDemucs API via env.REPLICATE_API_TOKEN (+ optional env.REPLICATE_DEMUCS_VERSION)
   3. Automatic fallback to client-side complementary Web Audio stem separation (split: 'client')
      when no server-side GPU splitter is configured or available. */

import { parseMp3, detectStemRole, DEFAULT_SPLIT_STEMS } from './mp3.js';
import { brainSplitBuffer } from './brain.js';
import { blobs } from './store.js';
import { cloakRaw } from '../cloak.js';

const APP = 'encore';
const MAX_STEM_BYTES = 10 * 1024 * 1024;
const DEFAULT_REPLICATE_DEMUCS = '25a173108cff36ef9f80f854c162d01df9e6528be175794b81158fa03836d953'; // cjwbw/demucs

async function sha256(buf) {
  return [...new Uint8Array(await crypto.subtle.digest('SHA-256', buf))]
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

function base64ToArrayBuffer(b64) {
  const clean = String(b64).replace(/^data:[^,]+,/, '');
  const bin = atob(clean);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out.buffer;
}

async function storeSplitStem(env, roleHint, buf, fallbackDuration) {
  if (!buf || buf.byteLength < 4096 || buf.byteLength > MAX_STEM_BYTES) return null;
  let meta;
  try { meta = parseMp3(buf); } catch { return null; }
  const sha = await sha256(buf);
  const key = `audio/${sha}.mp3`;
  if (!(await blobs(env).head(key))) await blobs(env).put(key, buf);
  const detected = detectStemRole(roleHint) || { role: 'other', label: 'Other', family: 'other' };
  return {
    id: detected.role,
    role: detected.role,
    label: detected.label,
    family: detected.family,
    url: `/api/encore/audio/${sha}.mp3`,
    sha256: sha,
    bytes: meta.bytes,
    durationSec: meta.durationSec || fallbackDuration,
    bitrateKbps: meta.bitrateKbps,
    sampleRate: meta.sampleRate,
    channels: meta.channels,
  };
}

async function fetchStemBuffer(env, url, useDirect = false) {
  const r = useDirect
    ? await fetch(url, { signal: AbortSignal.timeout(25000) })
    : await cloakRaw(env, APP, url, 25000);
  if (!r || !r.ok) return null;
  if (+(r.headers.get('content-length') || 0) > MAX_STEM_BYTES) return null;
  return r.arrayBuffer();
}

/**
 * Adapter 1: Custom Demucs / Cloak Brain HTTP splitter.
 * Expected response JSON: { stems: [{ role|label, url?, base64? }, ...] } or { vocals: url, drums: url, bass: url, other: url }
 */
async function splitViaCustomEndpoint(env, audioUrl, fallbackDuration, emit) {
  const headers = { 'content-type': 'application/json' };
  if (env.STEM_SPLITTER_TOKEN) headers.authorization = `Bearer ${env.STEM_SPLITTER_TOKEN}`;

  emit('split', 'Separating vocals, drums, bass, and instruments');
  const res = await fetch(env.STEM_SPLITTER_URL, {
    method: 'POST',
    headers,
    body: JSON.stringify({
      audioUrl,
      format: 'mp3',
      stems: ['vocals', 'drums', 'bass', 'other'],
    }),
    signal: AbortSignal.timeout(55000),
  });
  if (!res.ok) return null;
  const data = await res.json().catch(() => null);
  if (!data) return null;

  const list = Array.isArray(data.stems)
    ? data.stems
    : Object.entries(data)
        .filter(([k, v]) => typeof v === 'string' && /^(vocals|drums|bass|other|guitar|piano|keys|instrumental)$/i.test(k))
        .map(([k, v]) => ({ role: k, url: /^https?:\/\//.test(v) ? v : null, base64: /^https?:\/\//.test(v) ? null : v }));

  const out = [];
  for (const item of list.slice(0, 6)) {
    const roleHint = item.role || item.label || item.name || 'other';
    let buf = null;
    if (item.base64) buf = base64ToArrayBuffer(item.base64);
    else if (item.url) buf = await fetchStemBuffer(env, item.url, true).catch(() => null);
    const saved = await storeSplitStem(env, roleHint, buf, fallbackDuration);
    if (saved) out.push(saved);
  }
  return out.length >= 2 ? out : null;
}

/**
 * Adapter 2: Replicate Demucs API (runs HTDemucs and outputs MP3 stems).
 */
async function splitViaReplicate(env, audioUrl, fallbackDuration, emit) {
  const headers = {
    authorization: `Bearer ${env.REPLICATE_API_TOKEN}`,
    'content-type': 'application/json',
  };
  const version = env.REPLICATE_DEMUCS_VERSION || DEFAULT_REPLICATE_DEMUCS;

  emit('split', 'Separating vocals, drums, bass, and instruments');
  const create = await fetch('https://api.replicate.com/v1/predictions', {
    method: 'POST',
    headers,
    body: JSON.stringify({
      version,
      input: {
        audio: audioUrl,
        model_name: 'htdemucs',
        output_format: 'mp3',
        mp3_bitrate: 192,
      },
    }),
    signal: AbortSignal.timeout(15000),
  });
  if (!create.ok) return null;
  let pred = await create.json().catch(() => null);
  if (!pred?.id) return null;

  // Poll up to ~48s (bounded subrequests: 12 polls * 4s)
  const pollUrl = pred.urls?.get || `https://api.replicate.com/v1/predictions/${pred.id}`;
  for (let i = 0; i < 12 && (pred.status === 'starting' || pred.status === 'processing'); i++) {
    await new Promise((r) => setTimeout(r, 4000));
    const r = await fetch(pollUrl, { headers, signal: AbortSignal.timeout(10000) }).catch(() => null);
    if (!r || !r.ok) break;
    pred = await r.json().catch(() => pred);
    if (i === 4 && pred.status === 'processing') emit('split', 'Still separating each instrument');
  }

  if (pred.status !== 'succeeded' || !pred.output || typeof pred.output !== 'object') return null;

  const out = [];
  for (const [roleKey, stemUrl] of Object.entries(pred.output)) {
    if (typeof stemUrl !== 'string' || !/^https?:\/\//.test(stemUrl)) continue;
    const buf = await fetchStemBuffer(env, stemUrl, true).catch(() => null);
    const saved = await storeSplitStem(env, roleKey, buf, fallbackDuration);
    if (saved) out.push(saved);
  }
  return out.length >= 2 ? out : null;
}

/**
 * Splits a verified full-mix MP3 into stems.
 * Uses KV cache (`encore:split:<sha256>`) so the same track is never split twice.
 * Falls back cleanly to client-side stem splitting when no external GPU splitter is configured.
 */
export async function splitMp3Stems(env, origin, audioMeta, emit = () => {}, { brain = true } = {}) {
  const cacheKey = `encore:split:v1:${audioMeta.sha256}`;
  const cached = await env.KV.get(cacheKey, 'json').catch(() => null);
  if (cached && Array.isArray(cached.stems) && cached.stems.length >= 2) {
    return { mode: 'mp3-stems', split: 'server', stems: cached.stems };
  }

  // 1) Try Cloak Brain PC (home PC running Demucs htdemucs) over Service Binding first
  if (env.BLINKS && brain) {
    try {
      const obj = await blobs(env).get(`audio/${audioMeta.sha256}.mp3`);
      if (obj?.body) {
        const brainStems = await brainSplitBuffer(env, obj.body, emit);
        if (brainStems && brainStems.length >= 2) {
          await env.KV.put(cacheKey, JSON.stringify({ stems: brainStems }), { expirationTtl: 90 * 86400 }).catch(() => {});
          return { mode: 'mp3-stems', split: 'brain', stems: brainStems };
        }
      }
    } catch {}
  }

  const publicAudioUrl = `${origin.replace(/\/$/, '')}${audioMeta.url}`;
  const hasServerSplitter = Boolean(env.STEM_SPLITTER_URL || env.REPLICATE_API_TOKEN);

  if (hasServerSplitter) {
    emit('split', 'Splitting track into stems');
    let stems = null;
    try {
      if (env.STEM_SPLITTER_URL) {
        stems = await splitViaCustomEndpoint(env, publicAudioUrl, audioMeta.durationSec, emit);
      } else if (env.REPLICATE_API_TOKEN) {
        stems = await splitViaReplicate(env, publicAudioUrl, audioMeta.durationSec, emit);
      }
    } catch {}

    if (stems && stems.length >= 2) {
      await env.KV.put(cacheKey, JSON.stringify({ stems }), { expirationTtl: 90 * 86400 }).catch(() => {});
      return { mode: 'mp3-stems', split: 'server', stems };
    }
    emit('split', 'Switching to instant stem splitting', { problem: 'server_split_unavailable' });
  }

  // Built-in client-side stem separation descriptor (works with zero external API keys)
  return {
    mode: 'mp3-split-client',
    split: 'client',
    stems: DEFAULT_SPLIT_STEMS.map((s) => ({
      ...s,
      url: null,
      sha256: null,
      bytes: audioMeta.bytes,
      durationSec: audioMeta.durationSec,
      bitrateKbps: audioMeta.bitrateKbps,
    })),
  };
}
