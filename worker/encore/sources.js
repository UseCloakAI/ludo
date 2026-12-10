/* MP3 stem & full-track audio discovery, all pulled server-side through Cloak's server
   (cloak-api /v1/raw, /v1/file, /v1/search):
   Pass 1 — Pre-separated MP3 stems:
     1. Internet Archive stem/multitrack items (JSON metadata → direct .mp3 stem files)
     2. Cloak web search for stem/multitrack/isolated MP3 pages + direct MP3 links
   Pass 2 — Best matching full-mix MP3 fallback (when no pre-split stems exist):
     1. Internet Archive audio items (mediatype:audio)
     2. Cloak web search + page crawl for direct .mp3 audio links
   Every candidate MP3 is downloaded with bounded concurrency, verified via MPEG frame parsing,
   and stored content-addressed by sha256 so nothing broken or fake reaches the client. */

import { parseMp3, detectStemRole } from './mp3.js';
import { blobs } from './store.js';
import { cloakRaw, cloakRead, cloakSearch } from '../cloak.js';

const APP = 'encore';
export const MAX_MP3_BYTES = 10 * 1024 * 1024; // 10 MB: matches Cloak /v1/raw cap
const MIN_MP3_BYTES = 16 * 1024;               // 16 KB: filters tiny error/UI clips
const MP3_EXT = /\.mp3(?:$|[?#])/i;
const SKIP_HOSTS = /youtube\.com|youtu\.be|spotify\.com|music\.apple\.com|apple\.com\/.*music|wikipedia\.org|facebook\.com|tiktok\.com|instagram\.com|twitter\.com|x\.com|genius\.com|azlyrics\.com|discogs\.com|imdb\.com|amazon\./i;

export const words = (s) => String(s || '')
  .toLowerCase()
  .normalize('NFKD')
  .replace(/[^\w\s]/g, ' ')
  .split(/\s+/)
  .filter((w) => w.length > 2 && !['the', 'and', 'mp3', 'audio', 'song', 'track', 'file', 'download', 'free', 'stem', 'stems', 'multitrack', 'official', 'music'].includes(w));

// Share of the target's title words found in a string (0..1)
export const match = (target, s) => {
  const t = words(target.title);
  const n = String(s || '').toLowerCase();
  return t.length ? t.filter((w) => n.includes(w)).length / t.length : 0;
};

export const artistMatch = (target, s) => {
  if (!target.artist) return 0;
  const a = words(target.artist);
  const n = String(s || '').toLowerCase();
  return a.length ? a.filter((w) => n.includes(w)).length / a.length : 0;
};

async function sha256(buf) {
  return [...new Uint8Array(await crypto.subtle.digest('SHA-256', buf))]
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

async function mapLimit(items, limit, fn) {
  const results = new Array(items.length);
  let next = 0;
  const worker = async () => {
    while (next < items.length) {
      const i = next++;
      results[i] = await fn(items[i], i);
    }
  };
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, worker));
  return results;
}

function cleanFileName(url, fallback = '') {
  try {
    const raw = decodeURIComponent(new URL(url).pathname.split('/').pop() || '');
    return raw.replace(/\.[a-z0-9]{2,5}$/i, '').replace(/[_+]+/g, ' ').trim() || fallback;
  } catch {
    return fallback;
  }
}

function isLikelyPreview(text) {
  return /\b(preview|sample|snippet|ringtone|30\s?sec|teaser|trailer)\b/i.test(String(text || ''));
}

/* ---------- HTML / Page MP3 Link Extraction ---------- */

export function extractMp3Links(html, base) {
  const out = new Map();
  const text = String(html || '');

  const add = (rawUrl, label, directHint = false) => {
    if (!rawUrl || rawUrl.length > 1000) return;
    let u;
    try { u = new URL(rawUrl.replace(/&amp;/g, '&').replace(/\\\//g, '/').trim(), base); } catch { return; }
    if (!/^https?:$/.test(u.protocol)) return;
    if (SKIP_HOSTS.test(u.hostname)) return;
    const isDirect = directHint || MP3_EXT.test(u.pathname) || MP3_EXT.test(u.search);
    if (!isDirect && !/download|audio|stream|media|mp3|stem|track/i.test(u.href + ' ' + label)) return;
    if (!out.has(u.href)) {
      const name = (label || cleanFileName(u.href, u.hostname)).replace(/\s+/g, ' ').trim().slice(0, 140);
      out.set(u.href, {
        url: u.href,
        name,
        direct: isDirect,
        stem: detectStemRole(`${name} ${cleanFileName(u.href)}`),
      });
    }
  };

  // 1) <a href="...">
  for (const m of text.matchAll(/<a\b[^>]*?href\s*=\s*["']([^"'#]+)["'][^>]*>([\s\S]{0,220}?)<\/a>/gi)) {
    const raw = m[1];
    const label = m[2].replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
    const direct = MP3_EXT.test(raw);
    const dl = !direct && /download|get[-_]?mp3|\/dl\/|audio|stem/i.test(`${raw} ${label}`) && /mp3|audio|stem|track/i.test(`${raw} ${label} ${base}`);
    if (direct || dl) add(raw, label, direct);
  }

  // 2) <audio src>, <source src>, data-mp3 / data-audio / data-src / data-url
  for (const m of text.matchAll(/<(?:audio|source)\b[^>]*?(?:src|data-src|data-mp3|data-audio)\s*=\s*["']([^"'#]+)["'][^>]*>/gi)) {
    add(m[1], '', MP3_EXT.test(m[1]));
  }
  for (const m of text.matchAll(/\bdata-(?:mp3|audio|track-url|stream-url|file|src)\s*=\s*["']([^"'#]+\.mp3(?:[?#][^"']*)?)["']/gi)) {
    add(m[1], '', true);
  }

  // 3) Embedded absolute or root-relative .mp3 URLs in JSON/JS player data
  for (const m of text.matchAll(/["'](https?:\\?\/\\?\/[^"'\s<>\\]{8,400}\.mp3(?:\?[^"'\s<>]{0,160})?)["']/gi)) {
    add(m[1], '', true);
  }

  return [...out.values()].sort((a, b) => Number(b.direct) - Number(a.direct));
}

/* ---------- Internet Archive (MP3 Stem Packs & Full MP3s) ---------- */

async function archiveAdvancedSearch(env, query, rows = 6) {
  try {
    const url = `https://archive.org/advancedsearch.php?q=${encodeURIComponent(query)}&fl[]=identifier,title,creator,mediatype&rows=${rows}&page=1&output=json`;
    const r = await cloakRaw(env, APP, url, 8000);
    if (!r.ok) return [];
    const j = await r.json().catch(() => null);
    return j?.response?.docs || [];
  } catch {
    return [];
  }
}

async function archiveMetadata(env, identifier) {
  try {
    const r = await cloakRaw(env, APP, `https://archive.org/metadata/${encodeURIComponent(identifier)}`, 8000);
    if (!r.ok) return null;
    return await r.json().catch(() => null);
  } catch {
    return null;
  }
}

function archiveMp3Files(meta, identifier) {
  const files = Array.isArray(meta?.files) ? meta.files : [];
  const out = [];
  for (const f of files) {
    if (!f?.name || !MP3_EXT.test(f.name)) continue;
    const size = Number(f.size || 0);
    if (size && (size < MIN_MP3_BYTES || size > MAX_MP3_BYTES)) continue;
    const lengthSec = parseArchiveLength(f.length);
    if (lengthSec && lengthSec < 8) continue;
    const encodedPath = f.name.split('/').map(encodeURIComponent).join('/');
    out.push({
      name: f.title || f.name.replace(/\.mp3$/i, '').replace(/[_]+/g, ' '),
      fileName: f.name,
      url: `https://archive.org/download/${encodeURIComponent(identifier)}/${encodedPath}`,
      size,
      durationSec: lengthSec || 0,
      stem: detectStemRole(`${f.name} ${f.title || ''}`),
    });
  }
  return out;
}

function parseArchiveLength(v) {
  if (!v) return 0;
  if (typeof v === 'number') return v;
  const s = String(v).trim();
  if (/^\d+(?:\.\d+)?$/.test(s)) return Number(s);
  const parts = s.split(':').map(Number);
  if (parts.every(Number.isFinite)) {
    if (parts.length === 2) return parts[0] * 60 + parts[1];
    if (parts.length === 3) return parts[0] * 3600 + parts[1] * 60 + parts[2];
  }
  return 0;
}

function buildArchiveQuery(target, extra = '') {
  const titleWords = words(target.title).slice(0, 4);
  const artistWords = words(target.artist).slice(0, 2);
  const core = [...titleWords, ...artistWords].map((w) => `"${w}"`).join(' AND ');
  if (!core) return '';
  return extra ? `(${core}) AND (${extra})` : core;
}

/**
 * Pass 1A: Search Internet Archive for pre-separated MP3 stem / multitrack collections.
 */
export async function archiveStemPacks(env, target) {
  const q = buildArchiveQuery(target, 'stems OR multitrack OR "isolated" OR acapella OR instrumental');
  if (!q) return [];
  const docs = await archiveAdvancedSearch(env, q, 6);
  const scoredDocs = docs
    .map((d) => ({
      id: d.identifier,
      title: String(d.title || d.identifier),
      creator: Array.isArray(d.creator) ? d.creator.join(', ') : String(d.creator || ''),
      score: match(target, `${d.title} ${d.identifier}`) + artistMatch(target, `${d.creator} ${d.title}`) * 0.5,
    }))
    .filter((d) => d.score >= 0.45)
    .sort((a, b) => b.score - a.score)
    .slice(0, 3);

  const packs = [];
  for (const doc of scoredDocs) {
    const meta = await archiveMetadata(env, doc.id);
    if (!meta) continue;
    const mp3s = archiveMp3Files(meta, doc.id);
    const stemFiles = mp3s.filter((f) => f.stem);
    const uniqueRoles = new Set(stemFiles.map((f) => f.stem.role));
    if (stemFiles.length >= 2 && uniqueRoles.size >= 2) {
      packs.push({
        name: doc.title,
        source: 'archive',
        page: `https://archive.org/details/${encodeURIComponent(doc.id)}`,
        score: doc.score + Math.min(uniqueRoles.size, 5) * 0.15,
        files: dedupeStemFiles(stemFiles).slice(0, 6),
      });
    }
  }
  return packs;
}

/**
 * Pass 1B: Web search + page crawl for pre-separated MP3 stem packs.
 */
export async function webFindStemPacks(env, target, onPages = () => {}) {
  const who = [target.artist, target.title].filter(Boolean).join(' ');
  const rawTerms = Array.isArray(target.stemTerms) && target.stemTerms.length
    ? target.stemTerms.slice(0, 2)
    : [`${who} stems mp3`, `"${target.title}" ${target.artist || ''} multitrack isolated mp3`.trim()];
  const queries = [...new Set(rawTerms.map((t) => /mp3/i.test(t) ? t : `${t} mp3`))].slice(0, 2);

  const items = (await Promise.all(
    queries.map((query) => cloakSearch(env, { app: APP, query }).then((r) => r.items).catch(() => [])),
  )).flat();

  const seen = new Set();
  const directStems = [];
  const pages = [];

  for (const it of items) {
    const url = it.link || it.url;
    if (!url || seen.has(url)) continue;
    seen.add(url);
    const hay = `${it.title || ''} ${it.snippet || ''} ${url}`;
    const mScore = match(target, hay) + artistMatch(target, hay) * 0.4;
    const stemBonus = /stem|multitrack|isolated|acapella|instrumental/i.test(hay) ? 0.5 : 0;

    if (MP3_EXT.test(url)) {
      const stem = detectStemRole(`${it.title || ''} ${cleanFileName(url)}`);
      if (stem && mScore >= 0.4) {
        directStems.push({ url, name: it.title || cleanFileName(url), stem, score: mScore + stemBonus });
      }
    } else if (!SKIP_HOSTS.test(url) && mScore >= 0.35) {
      pages.push({ url, title: it.title || url, score: mScore + stemBonus });
    }
  }

  pages.sort((a, b) => b.score - a.score);
  const topPages = pages.slice(0, 4);
  onPages(topPages.length + directStems.length);

  const packs = [];

  // Crawl top pages for groups of ≥2 stem MP3 files on the same page
  const crawled = await Promise.all(topPages.map(async (p) => {
    const f = await cloakRead(env, APP, p.url).catch(() => null);
    if (!f || f.binary || !f.content) return null;
    const links = extractMp3Links(f.content, f.url || p.url);
    const stemLinks = links.filter((l) => l.stem && !isLikelyPreview(l.name));
    const uniqueRoles = new Set(stemLinks.map((l) => l.stem.role));
    if (stemLinks.length >= 2 && uniqueRoles.size >= 2) {
      return {
        name: p.title,
        source: 'web',
        page: p.url,
        score: p.score + Math.min(uniqueRoles.size, 5) * 0.15,
        files: dedupeStemFiles(stemLinks).slice(0, 6),
      };
    }
    return null;
  }));

  for (const pk of crawled) if (pk) packs.push(pk);

  // Pair standalone direct stem links if ≥2 distinct roles were found for the exact song
  const directRoles = new Set(directStems.map((d) => d.stem.role));
  if (directStems.length >= 2 && directRoles.size >= 2) {
    packs.push({
      name: `${target.artist ? `${target.artist} - ` : ''}${target.title} (Stems)`,
      source: 'web',
      page: null,
      score: Math.max(...directStems.map((d) => d.score)),
      files: dedupeStemFiles(directStems).slice(0, 6),
    });
  }

  return packs.sort((a, b) => b.score - a.score).slice(0, 3);
}

function dedupeStemFiles(files) {
  const byUrl = new Set();
  const roleCount = new Map();
  const out = [];
  for (const f of files) {
    if (!f.url || byUrl.has(f.url) || !f.stem) continue;
    const k = roleCount.get(f.stem.role) || 0;
    if (k >= 2) continue; // cap duplicate roles at 2 per pack
    byUrl.add(f.url);
    roleCount.set(f.stem.role, k + 1);
    out.push(f);
  }
  return out;
}

/* ---------- Pass 2: Best Matching Full-Mix MP3 Discovery ---------- */

export async function archiveMp3s(env, target) {
  const q = buildArchiveQuery(target, 'mediatype:audio');
  if (!q) return [];
  const docs = await archiveAdvancedSearch(env, q, 6);
  const scoredDocs = docs
    .map((d) => ({
      id: d.identifier,
      title: String(d.title || d.identifier),
      creator: Array.isArray(d.creator) ? d.creator.join(', ') : String(d.creator || ''),
      score: match(target, `${d.title} ${d.identifier}`) + artistMatch(target, `${d.creator} ${d.title}`) * 0.55,
    }))
    .filter((d) => d.score >= 0.4)
    .sort((a, b) => b.score - a.score)
    .slice(0, 3);

  const out = [];
  for (const doc of scoredDocs) {
    const meta = await archiveMetadata(env, doc.id);
    if (!meta) continue;
    const files = archiveMp3Files(meta, doc.id)
      .filter((f) => !isLikelyPreview(f.name) && (!f.durationSec || f.durationSec >= 25))
      .map((f) => {
        const fileScore = match(target, `${f.name} ${f.fileName}`);
        const durBonus = (target.durationSec && f.durationSec)
          ? Math.max(0, 0.35 - Math.abs(f.durationSec - target.durationSec) / Math.max(60, target.durationSec))
          : 0;
        // Prefer full mix over a single isolated stem file when looking for full mix
        const stemPenalty = f.stem && f.stem.role !== 'instrumental' ? -0.35 : 0;
        return {
          name: `${doc.creator ? `${doc.creator} - ` : ''}${f.name}`,
          source: 'archive',
          page: `https://archive.org/details/${encodeURIComponent(doc.id)}`,
          url: f.url,
          score: Math.max(doc.score, fileScore) + fileScore * 0.4 + durBonus + stemPenalty,
        };
      })
      .sort((a, b) => b.score - a.score);

    if (files.length) out.push(files[0]);
  }
  return out;
}

export async function webFindMp3s(env, target, onPages = () => {}) {
  const who = [target.artist, target.title].filter(Boolean).join(' ');
  const terms = Array.isArray(target.audioTerms) && target.audioTerms.length
    ? target.audioTerms.slice(0, 2)
    : [`${who} mp3`, `"${target.title}" ${target.artist || ''} mp3 download`.trim()];
  const queries = [...new Set([
    ...terms.map((t) => /mp3/i.test(t) ? t : `${t} mp3`),
    `${who} audio .mp3`.trim(),
  ])].slice(0, 3);

  const items = (await Promise.all(
    queries.map((query) => cloakSearch(env, { app: APP, query }).then((r) => r.items).catch(() => [])),
  )).flat();

  const seen = new Set();
  const direct = [];
  const pages = [];

  for (const it of items) {
    const url = it.link || it.url;
    if (!url || seen.has(url)) continue;
    seen.add(url);
    const hay = `${it.title || ''} ${it.snippet || ''} ${url}`;
    const mScore = match(target, hay) + artistMatch(target, hay) * 0.45;
    const mp3Bonus = /\.mp3|mp3/i.test(hay) ? 0.35 : 0;
    const prevPenalty = isLikelyPreview(hay) ? -0.6 : 0;

    if (MP3_EXT.test(url)) {
      direct.push({
        name: it.title || cleanFileName(url),
        source: 'web',
        page: null,
        url,
        score: mScore + mp3Bonus + prevPenalty + 0.6,
      });
    } else if (!SKIP_HOSTS.test(url) && mScore >= 0.3) {
      pages.push({ url, title: it.title || url, score: mScore + mp3Bonus + prevPenalty });
    }
  }

  pages.sort((a, b) => b.score - a.score);
  const topPages = pages.slice(0, 4);
  onPages(topPages.length + direct.length);

  const crawled = await Promise.all(topPages.map(async (p) => {
    const f = await cloakRead(env, APP, p.url).catch(() => null);
    if (!f || f.binary || !f.content) return [];
    return extractMp3Links(f.content, f.url || p.url)
      .filter((l) => !isLikelyPreview(l.name))
      .slice(0, 6)
      .map((l) => ({
        name: l.name || p.title,
        source: 'web',
        page: p.url,
        url: l.url,
        score: p.score + match(target, `${l.name} ${l.url}`) * 0.5 + (l.direct ? 0.35 : 0) - (l.stem ? 0.25 : 0),
      }));
  }));

  const merged = new Map();
  for (const c of [...direct, ...crawled.flat()]) {
    if (!c.url) continue;
    const prev = merged.get(c.url);
    if (!prev || c.score > prev.score) merged.set(c.url, c);
  }
  return [...merged.values()].sort((a, b) => b.score - a.score).slice(0, 8);
}

/* ---------- Verified MP3 Downloading & Storage ---------- */

/**
 * Downloads an MP3 through Cloak, verifies valid MPEG audio frames, stores it by sha256
 * in KV/R2, and immediately drops the raw ArrayBuffer reference to keep Worker RAM low.
 */
export async function loadMp3(env, cand) {
  try {
    const r = await cloakRaw(env, APP, cand.url, 15000);
    if (!r || !r.ok) return null;
    const ct = (r.headers.get('content-type') || '').toLowerCase();
    if (/text\/html|application\/json|text\/plain|image\/|video\//.test(ct)) return null;
    const cl = Number(r.headers.get('content-length') || 0);
    if (cl > MAX_MP3_BYTES || (cl > 0 && cl < MIN_MP3_BYTES)) return null;

    const buf = await r.arrayBuffer();
    if (buf.byteLength < MIN_MP3_BYTES || buf.byteLength > MAX_MP3_BYTES) return null;

    const audio = parseMp3(buf);
    const sha = await sha256(buf);
    const key = `audio/${sha}.mp3`;
    if (!(await blobs(env).head(key))) await blobs(env).put(key, buf);

    return {
      kind: 'mp3',
      id: sha.slice(0, 16),
      name: cand.name || audio.title || cleanFileName(cand.url, 'Audio Track'),
      source: cand.source || 'web',
      page: cand.page || null,
      url: cand.url,
      audio: {
        url: `/api/encore/audio/${sha}.mp3`,
        sha256: sha,
        bytes: audio.bytes,
        durationSec: audio.durationSec,
        bitrateKbps: audio.bitrateKbps,
        sampleRate: audio.sampleRate,
        channels: audio.channels,
        title: audio.title,
        artist: audio.artist,
      },
    };
  } catch {
    return null;
  }
}

/**
 * Downloads & verifies all stem MP3s belonging to a pre-separated stem pack.
 * Ensures at least 2 verified stems with compatible durations (within 35% of median).
 */
export async function loadStemPack(env, pack, onStemDone = () => {}) {
  const files = (pack.files || []).slice(0, 6);
  if (files.length < 2) return null;

  const loaded = await mapLimit(files, 2, async (f) => {
    const res = await loadMp3(env, { ...f, source: pack.source, page: pack.page });
    onStemDone(Boolean(res));
    if (!res) return null;
    return {
      role: f.stem.role,
      label: f.stem.label,
      family: f.stem.family,
      audio: res.audio,
      sourceUrl: f.url,
    };
  });

  const valid = loaded.filter(Boolean);
  if (valid.length < 2) return null;

  // Keep only stems whose duration aligns reasonably with the pack median (filters random unrelated MP3s on a page)
  const durs = valid.map((s) => s.audio.durationSec).sort((a, b) => a - b);
  const median = durs[Math.floor(durs.length / 2)];
  const aligned = valid.filter((s) => Math.abs(s.audio.durationSec - median) <= Math.max(12, median * 0.35));
  const distinctRoles = new Set(aligned.map((s) => s.role));
  if (aligned.length < 2 || distinctRoles.size < 2) return null;

  // Deduplicate stem labels cleanly (e.g. "Guitar", "Guitar 2")
  const seen = new Map();
  const stems = aligned.map((s) => {
    const n = (seen.get(s.label) || 0) + 1;
    seen.set(s.label, n);
    const label = n > 1 ? `${s.label} ${n}` : s.label;
    return {
      id: n > 1 ? `${s.role}-${n}` : s.role,
      role: s.role,
      label,
      family: s.family,
      url: s.audio.url,
      sha256: s.audio.sha256,
      bytes: s.audio.bytes,
      durationSec: s.audio.durationSec,
      bitrateKbps: s.audio.bitrateKbps,
      sampleRate: s.audio.sampleRate,
      channels: s.audio.channels,
    };
  });

  const packSig = await sha256(new TextEncoder().encode(stems.map((s) => s.sha256).sort().join(':')));
  const maxDur = Math.max(...stems.map((s) => s.durationSec));
  const totalBytes = stems.reduce((acc, s) => acc + s.bytes, 0);

  return {
    kind: 'stem-pack',
    id: packSig.slice(0, 16),
    name: pack.name,
    source: pack.source,
    page: pack.page || null,
    url: pack.page || aligned[0].sourceUrl,
    durationSec: maxDur,
    totalBytes,
    stems,
  };
}
