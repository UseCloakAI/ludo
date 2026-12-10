/* MP3 multitrack stem & full-track audio discovery, all pulled server-side through Cloak's server
   (cloak-api /v1/raw, /v1/file, /v1/search):
   Pass 1 — Pre-separated Studio Multitracks & MP3 Stems:
     1. Internet Archive advanced search (with plural/wildcard multitrack(s) & stem(s) queries)
     2. Cloak web search (`site:archive.org/details` + general stem search) — intercepts ANY
        archive.org/details/<id> hit and inspects its JSON metadata directly!
     3. Recognizes real studio multitracks (synchronized durations across 2–24 MP3 tracks, preserving
        authentic studio stem names like "Michael Lead Comp", "Organ Theremin", "Rhodes Guitar Clav")
        and verifies a probe MP3 before exposing the full multitrack via lazy cached stem proxying.
   Pass 2 — Fallback full-mix MP3s (used only when Brain PC YouTube pull is offline). */

import { parseMp3, detectStemRole, cleanStemLabel, isCountInTrack } from './mp3.js';
import { blobs } from './store.js';
import { cloakRaw, cloakRead, cloakSearch } from '../cloak.js';

const APP = 'encore';
export const MAX_MP3_BYTES = 10 * 1024 * 1024; // 10 MB: matches Cloak /v1/raw cap
const MIN_MP3_BYTES = 16 * 1024;               // 16 KB
const MP3_EXT = /\.mp3(?:$|[?#])/i;
const SKIP_HOSTS = /youtube\.com|youtu\.be|spotify\.com|music\.apple\.com|apple\.com\/.*music|wikipedia\.org|facebook\.com|tiktok\.com|instagram\.com|twitter\.com|x\.com|genius\.com|azlyrics\.com|discogs\.com|imdb\.com|amazon\./i;
const MULTITRACK_RE = /\b(multitracks?|multi[\s_-]?tracks?|stems?|isolated|rock[\s_-]?band|guitar[\s_-]?hero|mogg|acapella|a[\s_-]?capella|instrumental)\b/i;

export const words = (s) => String(s || '')
  .toLowerCase()
  .normalize('NFKD')
  .replace(/[^\w\s]/g, ' ')
  .split(/\s+/)
  .filter((w) => w.length > 2 && !['the', 'and', 'mp3', 'audio', 'song', 'track', 'file', 'download', 'free', 'stem', 'stems', 'multitrack', 'multitracks', 'official', 'music', 'version', 'demo'].includes(w));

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

export async function sha256(buf) {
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

function isFullMixTrack(name) {
  return /\b(full[\s_-]?mix|master[\s_-]?mix|studio[\s_-]?recreation|original[\s_-]?mix)\b/i.test(String(name || ''));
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

function archiveIdFromUrl(url) {
  const m = /^https?:\/\/(?:www\.)?archive\.org\/(?:details|download|metadata)\/([^/?#]+)/i.exec(String(url || ''));
  return m ? decodeURIComponent(m[1]) : null;
}

function stemSortRank(stem) {
  const l = String(stem.label || '').toLowerCase();
  if (stem.defaultMuted || isCountInTrack(l)) return 90;
  if (/\btake\s*\d/i.test(l) && !/\bcomp\b/i.test(l)) return 70;
  if (/\b(lead|lvox|vocal|vox)\b/i.test(l) && !/\b(bgv|backing|bg)\b/i.test(l)) return 10;
  if (stem.role === 'drums') return 20;
  if (stem.role === 'bass') return 30;
  if (stem.role === 'guitar') return 40;
  if (stem.role === 'keys') return 45;
  if (stem.role === 'synth') return 50;
  if (stem.role === 'vocals') return 55; // BGV / choir / harmonies
  if (stem.role === 'instrumental') return 60;
  return 65;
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

  for (const m of text.matchAll(/<a\b[^>]*?href\s*=\s*["']([^"'#]+)["'][^>]*>([\s\S]{0,220}?)<\/a>/gi)) {
    const raw = m[1];
    const label = m[2].replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
    const direct = MP3_EXT.test(raw);
    const dl = !direct && /download|get[-_]?mp3|\/dl\/|audio|stem/i.test(`${raw} ${label}`) && /mp3|audio|stem|track/i.test(`${raw} ${label} ${base}`);
    if (direct || dl) add(raw, label, direct);
  }

  for (const m of text.matchAll(/<(?:audio|source)\b[^>]*?(?:src|data-src|data-mp3|data-audio)\s*=\s*["']([^"'#]+)["'][^>]*>/gi)) {
    add(m[1], '', MP3_EXT.test(m[1]));
  }
  for (const m of text.matchAll(/\bdata-(?:mp3|audio|track-url|stream-url|file|src)\s*=\s*["']([^"'#]+\.mp3(?:[?#][^"']*)?)["']/gi)) {
    add(m[1], '', true);
  }
  for (const m of text.matchAll(/["'](https?:\\?\/\\?\/[^"'\s<>\\]{8,400}\.mp3(?:\?[^"'\s<>]{0,160})?)["']/gi)) {
    add(m[1], '', true);
  }

  return [...out.values()].sort((a, b) => Number(b.direct) - Number(a.direct));
}

/* ---------- Internet Archive Helpers ---------- */

async function archiveAdvancedSearch(env, query, rows = 8) {
  try {
    const url = `https://archive.org/advancedsearch.php?q=${encodeURIComponent(query)}&fl[]=identifier,title,creator,mediatype,subject,collection&rows=${rows}&page=1&output=json`;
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
  const byStem = new Map();
  for (const f of files) {
    if (!f?.name || !MP3_EXT.test(f.name)) continue;
    if (isLikelyPreview(f.name)) continue;
    const size = Number(f.size || 0);
    if (size && (size < MIN_MP3_BYTES || size > MAX_MP3_BYTES)) continue;
    const lengthSec = parseArchiveLength(f.length);
    if (lengthSec && lengthSec < 12) continue;

    const encodedPath = f.name.split('/').map(encodeURIComponent).join('/');
    const label = cleanStemLabel(f.name, f.title || 'Stem');
    const key = label.toLowerCase();
    const isVbr = /vbr mp3/i.test(String(f.format || ''));

    // Deduplicate if Archive has both 64kb/128kb and VBR MP3 of the exact same stem
    const prev = byStem.get(key);
    if (prev && (prev.isVbr || prev.size >= size)) continue;

    const detected = detectStemRole(`${f.name} ${f.title || ''} ${label}`);
    byStem.set(key, {
      name: f.title || label,
      label,
      fileName: f.name,
      url: `https://archive.org/download/${encodeURIComponent(identifier)}/${encodedPath}`,
      size,
      durationSec: lengthSec || 0,
      isVbr,
      role: detected?.role || 'other',
      family: detected?.family || 'other',
      hasExplicitRole: Boolean(detected),
      defaultMuted: isCountInTrack(`${f.name} ${label}`),
    });
  }
  return [...byStem.values()];
}

function buildArchiveQuery(target, extra = '', includeArtist = true) {
  const titleWords = words(target.title).slice(0, 4);
  const artistWords = includeArtist ? words(target.artist).slice(0, 2) : [];
  const core = [...titleWords, ...artistWords].map((w) => `"${w}"`).join(' AND ');
  if (!core) return '';
  return extra ? `(${core}) AND (${extra})` : core;
}

/**
 * Inspects a single Archive.org item via its metadata JSON and validates whether it is
 * a genuine multitrack / stem pack for `target`.
 */
export async function inspectArchiveMultitrack(env, identifier, target) {
  const meta = await archiveMetadata(env, identifier);
  if (!meta?.metadata) return null;

  const md = meta.metadata;
  const mediatype = String(md.mediatype || '').toLowerCase();
  if (mediatype && mediatype !== 'audio') return null;

  const flat = (v) => (Array.isArray(v) ? v.join(' ') : String(v || ''));
  const titleStr = flat(md.title) || identifier;
  const creatorStr = flat(md.creator);
  const subjectStr = flat(md.subject);
  const descStr = flat(md.description);
  const collStr = flat(md.collection);
  const itemHay = `${titleStr} ${creatorStr} ${subjectStr} ${descStr} ${identifier}`;

  // 1) Must genuinely match the requested song title + artist (when artist is known)
  const titleHit = match(target, `${titleStr} ${identifier} ${subjectStr}`);
  if (titleHit < 0.6) return null;
  if (target.artist) {
    const artHit = artistMatch(target, itemHay);
    if (artHit < 0.5) return null;
  }

  // 2) Must contain MP3 audio files
  const allMp3s = archiveMp3Files(meta, identifier);
  if (allMp3s.length < 2) return null;

  const hasMultitrackSignal = MULTITRACK_RE.test(`${titleStr} ${subjectStr} ${collStr} ${descStr} ${identifier}`);
  const explicitRoleCount = new Set(allMp3s.filter((f) => f.hasExplicitRole).map((f) => f.role)).size;

  // Must either be explicitly tagged as multitracks/stems OR have ≥2 distinct stem roles
  if (!hasMultitrackSignal && explicitRoleCount < 2) return null;

  // 3) Synchronized duration check: real multitrack stems share the same song length!
  //    Regular albums / bootlegs have different track lengths for each song and get rejected here.
  const withDur = allMp3s.filter((f) => f.durationSec > 0);
  let stems = allMp3s;
  let medianDur = 0;

  if (withDur.length >= 2) {
    const sorted = withDur.map((f) => f.durationSec).sort((a, b) => a - b);
    medianDur = sorted[Math.floor(sorted.length / 2)];
    const tol = Math.max(15, medianDur * 0.14);
    const synced = allMp3s.filter((f) => !f.durationSec || Math.abs(f.durationSec - medianDur) <= tol);
    // Reject albums/compilations where tracks are all different durations
    if (synced.length < 2 || synced.length / allMp3s.length < 0.55) return null;
    stems = synced;
  } else if (explicitRoleCount < 2) {
    return null;
  }

  // Drop full-mix reference tracks if we already have ≥3 real isolated tracks alongside them
  const withoutMix = stems.filter((f) => !isFullMixTrack(f.fileName));
  if (withoutMix.length >= 3) stems = withoutMix;

  // Reject if duration wildly disagrees with the real song (e.g. a 30s snippet or 20-minute medley)
  if (target.durationSec && medianDur > 0) {
    if (medianDur < target.durationSec * 0.4 || medianDur > target.durationSec * 2.2) return null;
  }

  // Sort core instruments first, cap at 24 stems so browser Web Audio stays responsive
  stems.sort((a, b) => stemSortRank(a) - stemSortRank(b) || a.label.localeCompare(b.label));
  const selected = stems.slice(0, 24);

  // Deduplicate display labels cleanly
  const seenLabels = new Map();
  const files = selected.map((f) => {
    const k = (seenLabels.get(f.label.toLowerCase()) || 0) + 1;
    seenLabels.set(f.label.toLowerCase(), k);
    const label = k > 1 ? `${f.label} ${k}` : f.label;
    return { ...f, label };
  });

  const score = titleHit * 1.2
    + (target.artist ? artistMatch(target, itemHay) * 0.8 : 0.4)
    + (hasMultitrackSignal ? 0.6 : 0)
    + Math.min(files.length, 16) * 0.04;

  return {
    name: titleStr,
    source: 'archive',
    identifier,
    page: `https://archive.org/details/${encodeURIComponent(identifier)}`,
    durationSec: medianDur || Math.max(...files.map((f) => f.durationSec || 0)),
    score,
    files,
  };
}

/**
 * Pass 1: Discover pre-separated studio multitracks & MP3 stem packs from BOTH:
 *  - Internet Archive Advanced Search (handles singular & plural multitrack/multitracks/stem/stems)
 *  - Cloak Web Search (`site:archive.org/details` + general web stem pages)
 */
export async function findStemPacks(env, target, onStatus = () => {}) {
  const who = [target.artist, target.title].filter(Boolean).join(' ');
  const stemClause = 'multitrack OR multitracks OR "multi-track" OR stem OR stems OR "isolated" OR "rock band" OR "guitar hero" OR acapella';

  const qArch1 = buildArchiveQuery(target, stemClause, true);
  const qArch2 = target.artist ? buildArchiveQuery(target, 'multitrack OR multitracks OR stem OR stems', false) : '';

  const webQueries = [
    `site:archive.org/details ${who} multitracks OR stems`,
    `${who} multitracks OR stems mp3`,
  ];

  // Run Archive.org searches and Cloak web searches in parallel!
  const [archDocs1, archDocs2, webItems1, webItems2] = await Promise.all([
    qArch1 ? archiveAdvancedSearch(env, qArch1, 8) : [],
    qArch2 ? archiveAdvancedSearch(env, qArch2, 6) : [],
    cloakSearch(env, { app: APP, query: webQueries[0] }).then((r) => r.items).catch(() => []),
    cloakSearch(env, { app: APP, query: webQueries[1] }).then((r) => r.items).catch(() => []),
  ]);

  // Collect unique Archive.org candidate identifiers from BOTH Archive search AND web search!
  const archiveCandidates = new Map();
  const addArchiveCand = (id, title, creator, subject, bonus = 0) => {
    if (!id) return;
    const hay = `${title || ''} ${creator || ''} ${subject || ''} ${id}`;
    const tHit = match(target, hay);
    if (tHit < 0.5) return;
    const aHit = target.artist ? artistMatch(target, hay) : 0.3;
    const multiBonus = MULTITRACK_RE.test(hay) ? 0.75 : 0;
    const sc = tHit + aHit * 0.6 + multiBonus + bonus;
    const prev = archiveCandidates.get(id);
    if (!prev || sc > prev.score) archiveCandidates.set(id, { id, score: sc });
  };

  for (const d of [...archDocs1, ...archDocs2]) {
    if (d.mediatype && String(d.mediatype).toLowerCase() !== 'audio') continue;
    const subj = Array.isArray(d.subject) ? d.subject.join(' ') : String(d.subject || '');
    const cr = Array.isArray(d.creator) ? d.creator.join(' ') : String(d.creator || '');
    addArchiveCand(d.identifier, d.title, cr, subj, 0.2);
  }

  const webPages = [];
  const directWebStems = [];
  const seenUrls = new Set();

  for (const it of [...webItems1, ...webItems2]) {
    const url = it.link || it.url;
    if (!url || seenUrls.has(url)) continue;
    seenUrls.add(url);

    // Intercept archive.org/details/<id> links discovered via web search!
    const archId = archiveIdFromUrl(url);
    if (archId) {
      addArchiveCand(archId, it.title, '', it.snippet, 0.35);
      continue;
    }

    const hay = `${it.title || ''} ${it.snippet || ''} ${url}`;
    const tHit = match(target, hay);
    const aHit = target.artist ? artistMatch(target, hay) : 0.3;
    if (tHit < 0.5) continue;
    if (target.artist && aHit < 0.4) continue;

    if (MP3_EXT.test(url)) {
      const stem = detectStemRole(`${it.title || ''} ${cleanFileName(url)}`);
      if (stem) {
        directWebStems.push({
          url,
          name: it.title || cleanFileName(url),
          label: cleanStemLabel(url, stem.label),
          role: stem.role,
          family: stem.family,
          score: tHit + aHit * 0.5,
        });
      }
    } else if (!SKIP_HOSTS.test(url) && MULTITRACK_RE.test(hay)) {
      webPages.push({ url, title: it.title || url, score: tHit + aHit * 0.5 + 0.4 });
    }
  }

  const topArchIds = [...archiveCandidates.values()]
    .sort((a, b) => b.score - a.score)
    .slice(0, 4);

  const topWebPages = webPages.sort((a, b) => b.score - a.score).slice(0, 3);
  const totalSources = topArchIds.length + topWebPages.length;
  if (totalSources > 0) {
    onStatus(`Checking ${totalSources} multitrack source${totalSources === 1 ? '' : 's'}`);
  }

  const [inspectedArchive, crawledWeb] = await Promise.all([
    Promise.all(topArchIds.map((c) => inspectArchiveMultitrack(env, c.id, target).catch(() => null))),
    Promise.all(topWebPages.map(async (p) => {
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
          durationSec: 0,
          score: p.score + Math.min(uniqueRoles.size, 6) * 0.12,
          files: stemLinks.slice(0, 16).map((l) => ({
            url: l.url,
            name: l.name,
            label: cleanStemLabel(l.url, l.stem.label),
            role: l.stem.role,
            family: l.stem.family,
            size: 0,
            durationSec: 0,
            defaultMuted: isCountInTrack(l.name),
          })),
        };
      }
      return null;
    })),
  ]);

  const packs = [...inspectedArchive, ...crawledWeb].filter(Boolean);

  if (!packs.length && directWebStems.length >= 2) {
    const roles = new Set(directWebStems.map((d) => d.role));
    if (roles.size >= 2) {
      packs.push({
        name: `${target.artist ? `${target.artist} - ` : ''}${target.title} (Stems)`,
        source: 'web',
        page: null,
        durationSec: 0,
        score: Math.max(...directWebStems.map((d) => d.score)),
        files: directWebStems.slice(0, 8),
      });
    }
  }

  return packs.sort((a, b) => b.score - a.score).slice(0, 3);
}

/**
 * Verifies a multitrack pack by probing 1 core stem MP3 (via parseMp3) so we know the source
 * serves real playable audio without blowing Cloudflare's 50-subrequest budget on 22-track packs.
 * Registers a compact KV pack manifest (`encore:pack:<packId>`) so every remaining stem is
 * lazily fetched, verified, and cached on demand via `GET /api/encore/stem/:packId/:stemId.mp3`.
 */
export async function prepareVerifiedStemPack(env, pack) {
  const files = (pack.files || []).slice(0, 24);
  if (files.length < 2) return null;

  // Probe the first unmuted core stem to guarantee the source serves valid MP3 audio
  let probeIdx = files.findIndex((f) => !f.defaultMuted);
  if (probeIdx < 0) probeIdx = 0;

  let probeLoaded = await loadMp3(env, { ...files[probeIdx], source: pack.source, page: pack.page });
  if (!probeLoaded && files.length > 1) {
    probeIdx = probeIdx === 0 ? 1 : 0;
    probeLoaded = await loadMp3(env, { ...files[probeIdx], source: pack.source, page: pack.page });
  }
  if (!probeLoaded) return null;

  const packSig = await sha256(new TextEncoder().encode(
    `${pack.source}:${pack.identifier || pack.page || pack.name}:${files.map((f) => f.url).join('|')}`,
  ));
  const packId = packSig.slice(0, 16);

  const manifestFiles = {};
  const stems = files.map((f, idx) => {
    const stemId = `s${idx + 1}`;
    const isProbe = idx === probeIdx;
    if (!isProbe) manifestFiles[stemId] = f.url;
    return {
      id: stemId,
      role: f.role || 'other',
      label: f.label || f.name || `Stem ${idx + 1}`,
      family: f.family || f.role || 'other',
      url: isProbe ? probeLoaded.audio.url : `/api/encore/stem/${packId}/${stemId}.mp3`,
      sha256: isProbe ? probeLoaded.audio.sha256 : null,
      bytes: isProbe ? probeLoaded.audio.bytes : (f.size || 0),
      durationSec: isProbe ? probeLoaded.audio.durationSec : (f.durationSec || probeLoaded.audio.durationSec),
      bitrateKbps: isProbe ? probeLoaded.audio.bitrateKbps : 160,
      defaultMuted: Boolean(f.defaultMuted),
    };
  });

  // Save compact URL manifest for lazy on-demand stem proxying (90 days)
  await env.KV.put(
    `encore:pack:${packId}`,
    JSON.stringify({ packId, source: pack.source, page: pack.page || null, files: manifestFiles }),
    { expirationTtl: 90 * 86400 },
  );

  const durationSec = Math.max(probeLoaded.audio.durationSec, ...stems.map((s) => s.durationSec || 0));
  const totalBytes = stems.reduce((acc, s) => acc + (s.bytes || 0), 0);

  return {
    kind: 'stem-pack',
    id: packId,
    name: pack.name,
    source: pack.source,
    page: pack.page || null,
    url: pack.page || files[0].url,
    durationSec,
    totalBytes,
    stems,
  };
}

/* ---------- Fallback Full-Mix MP3 Discovery (when Brain PC is offline) ---------- */

export async function archiveMp3s(env, target) {
  const q = buildArchiveQuery(target, 'mediatype:audio', true);
  if (!q) return [];
  const docs = await archiveAdvancedSearch(env, q, 6);
  const scoredDocs = docs
    .map((d) => ({
      id: d.identifier,
      title: String(d.title || d.identifier),
      creator: Array.isArray(d.creator) ? d.creator.join(', ') : String(d.creator || ''),
      score: match(target, `${d.title} ${d.identifier}`) + artistMatch(target, `${d.creator} ${d.title}`) * 0.55,
    }))
    .filter((d) => d.score >= 0.55)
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
        return {
          name: `${doc.creator ? `${doc.creator} - ` : ''}${f.name}`,
          source: 'archive',
          page: `https://archive.org/details/${encodeURIComponent(doc.id)}`,
          url: f.url,
          score: Math.max(doc.score, fileScore) + fileScore * 0.4 + durBonus,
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
  const queries = [...new Set(terms.map((t) => /mp3/i.test(t) ? t : `${t} mp3`))].slice(0, 2);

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
    if (mScore < 0.45) continue;

    if (MP3_EXT.test(url)) {
      direct.push({ name: it.title || cleanFileName(url), source: 'web', page: null, url, score: mScore + 0.6 });
    } else if (!SKIP_HOSTS.test(url)) {
      pages.push({ url, title: it.title || url, score: mScore });
    }
  }

  pages.sort((a, b) => b.score - a.score);
  const topPages = pages.slice(0, 3);
  onPages(topPages.length + direct.length);

  const crawled = await Promise.all(topPages.map(async (p) => {
    const f = await cloakRead(env, APP, p.url).catch(() => null);
    if (!f || f.binary || !f.content) return [];
    return extractMp3Links(f.content, f.url || p.url)
      .filter((l) => !isLikelyPreview(l.name))
      .slice(0, 4)
      .map((l) => ({
        name: l.name || p.title,
        source: 'web',
        page: p.url,
        url: l.url,
        score: p.score + match(target, `${l.name} ${l.url}`) * 0.5 + (l.direct ? 0.35 : 0),
      }));
  }));

  const merged = new Map();
  for (const c of [...direct, ...crawled.flat()]) {
    if (!c.url) continue;
    const prev = merged.get(c.url);
    if (!prev || c.score > prev.score) merged.set(c.url, c);
  }
  return [...merged.values()].sort((a, b) => b.score - a.score).slice(0, 6);
}

/* ---------- Verified MP3 Downloading & Storage ---------- */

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
