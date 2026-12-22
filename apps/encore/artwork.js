/* Encore album / single artwork lookup & perceptual palette extraction.
   Uses the public CORS-open iTunes Search API (artwork served with CORS from mzstatic.com).
   Resolves null only when the catalogue answered and has no confident match, so the UI never shows wrong cover
   art; throws when the catalogue couldn't be reached, so callers (covers.js) can ask again. */

import { recordingFor } from './dj/recordings.js';

const ART_CACHE_KEY = 'encore_art_v1';
const MAX_CACHE = 240;

const REMIX_RE = /\b(remix|rmx)\b/i;

const fold = (s) => String(s || '')
  .toLowerCase()
  .normalize('NFKD')
  .replace(/[\u0300-\u036f]/g, '')
  .replace(/\([^)]*\)|\[[^\]]*\]/g, ' ')
  .replace(/\b(feat|ft|with)\.?\s.*$/i, ' ')
  .replace(/[^a-z0-9]+/g, ' ')
  .trim();

const firstArtist = (a) => String(a || '')
  .replace(/\[[^\]]*\]/g, ' ')   // an uploader's tag: "[Drum & Bass] Netsky"
  .split(/\s*(?:&|,|\bx\b|\bfeat\.?|\bft\.?|\bwith\b|\band\b)\s*/i)[0]
  .trim();

const tokens = (s) => fold(s).split(' ').filter((w) => w.length > 1);

function overlap(a, b) {
  const ta = tokens(a);
  const tb = new Set(tokens(b));
  if (!ta.length || !tb.size) return 0;
  let hits = 0;
  for (const w of ta) if (tb.has(w)) hits++;
  return hits / ta.length;
}

const memCache = new Map();
const inFlight = new Map();

function loadDiskCache() {
  try {
    const raw = localStorage.getItem(ART_CACHE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

function saveDiskCache(obj) {
  try {
    const keys = Object.keys(obj);
    if (keys.length > MAX_CACHE) {
      keys
        .sort((a, b) => (obj[a]?.at || 0) - (obj[b]?.at || 0))
        .slice(0, keys.length - MAX_CACHE)
        .forEach((k) => delete obj[k]);
    }
    localStorage.setItem(ART_CACHE_KEY, JSON.stringify(obj));
  } catch {}
}

function cacheKey({ title, artist }) {
  return `${fold(title)}|${fold(firstArtist(artist))}`;
}

async function queryItunes(term, signal) {
  const url = `https://itunes.apple.com/search?${new URLSearchParams({
    media: 'music',
    entity: 'song',
    limit: '12',
    term,
  })}`;
  const res = await fetch(url, { signal: signal || AbortSignal.timeout(7000) });
  if (!res.ok) throw new Error(`Artwork search ${res.status}`);
  const data = await res.json();
  return Array.isArray(data?.results) ? data.results : [];
}

function pickBestRelease(results, { title, artist, durationSec }) {
  const wantTitle = fold(title);
  const wantArtist = fold(firstArtist(artist));
  const wantRemix = REMIX_RE.test(String(title || ''));
  if (!wantTitle) return null;

  let best = null;
  let bestScore = 0;

  for (const r of results) {
    if (!r.artworkUrl100 || !r.trackName) continue;
    const rt = fold(r.trackName);
    const ra = fold(r.artistName || '');
    const isRemix = REMIX_RE.test(r.trackName);

    // Title fidelity
    let tScore = 0;
    if (rt === wantTitle) tScore = 1.0;
    else if (rt.includes(wantTitle) || wantTitle.includes(rt)) tScore = 0.84;
    else tScore = Math.max(overlap(wantTitle, rt), overlap(rt, wantTitle)) * 0.85;
    if (tScore < 0.58) continue;

    // Artist fidelity (strict when an artist is known)
    let aScore = 0.6;
    if (wantArtist) {
      if (ra === wantArtist || ra.includes(wantArtist) || wantArtist.includes(ra)) aScore = 1.0;
      else aScore = overlap(wantArtist, ra);
      if (aScore < 0.45) continue;
    }

    // Remix alignment
    let remixScore = 0;
    if (wantRemix && isRemix) remixScore = 0.16;
    else if (!wantRemix && isRemix) remixScore = -0.22;

    // Duration proximity
    let durScore = 0;
    if (durationSec && r.trackTimeMillis) {
      const diff = Math.abs(r.trackTimeMillis / 1000 - durationSec);
      if (diff <= 5) durScore = 0.18;
      else if (diff <= 15) durScore = 0.09;
      else if (diff > 60) durScore = -0.1;
    }

    // Prefer studio album over compilation / soundtrack / karaoke
    const col = String(r.collectionName || '').toLowerCase();
    let colBonus = 0;
    if (/\b(karaoke|tribute|lullaby|ringtone|8-bit|piano cover)\b/.test(col + ' ' + String(r.artistName || '').toLowerCase())) {
      continue;
    }
    if (!/\b(greatest hits|best of|now that|compilation|hits of|soundtrack)\b/.test(col)) colBonus = 0.04;

    const total = tScore * 0.52 + aScore * 0.34 + remixScore + durScore + colBonus;
    if (total > bestScore) {
      bestScore = total;
      best = r;
    }
  }

  return bestScore >= 0.55 ? best : null;
}

/* ---------- Perceptual Color Palette Extraction ---------- */

function rgbToHsl(r, g, b) {
  r /= 255; g /= 255; b /= 255;
  const max = Math.max(r, g, b), min = Math.min(r, g, b);
  let h = 0, s = 0;
  const l = (max + min) / 2;
  if (max !== min) {
    const d = max - min;
    s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
    switch (max) {
      case r: h = (g - b) / d + (g < b ? 6 : 0); break;
      case g: h = (b - r) / d + 2; break;
      case b: h = (r - g) / d + 4; break;
    }
    h /= 6;
  }
  return [h * 360, s, l];
}

function hslToHex(h, s, l) {
  h = ((h % 360) + 360) % 360;
  s = Math.max(0, Math.min(1, s));
  l = Math.max(0, Math.min(1, l));
  const c = (1 - Math.abs(2 * l - 1)) * s;
  const x = c * (1 - Math.abs(((h / 60) % 2) - 1));
  const m = l - c / 2;
  let r = 0, g = 0, b = 0;
  if (h < 60) [r, g, b] = [c, x, 0];
  else if (h < 120) [r, g, b] = [x, c, 0];
  else if (h < 180) [r, g, b] = [0, c, x];
  else if (h < 240) [r, g, b] = [0, x, c];
  else if (h < 300) [r, g, b] = [x, 0, c];
  else [r, g, b] = [c, 0, x];
  const hex = (v) => Math.round((v + m) * 255).toString(16).padStart(2, '0');
  return `#${hex(r)}${hex(g)}${hex(b)}`;
}

function hueDist(a, b) {
  const d = Math.abs(a - b) % 360;
  return d > 180 ? 360 - d : d;
}

export function loadCorsImage(url) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.decoding = 'async';
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('Image load failed'));
    img.src = url;
  });
}

/**
 * Extracts a 4-color atmospheric palette [primary, secondary, accent, deepBase]
 * tuned for dark-mode Apple Music–style glowing orbs while keeping lyrics legible.
 */
export async function extractPaletteFromUrl(url) {
  try {
    const img = await loadCorsImage(url);
    const size = 36;
    const canvas = document.createElement('canvas');
    canvas.width = size;
    canvas.height = size;
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    ctx.drawImage(img, 0, 0, size, size);
    const { data } = ctx.getImageData(0, 0, size, size);

    // Quantize into 24 hue buckets + a neutral bucket
    const buckets = Array.from({ length: 24 }, () => ({ w: 0, r: 0, g: 0, b: 0, s: 0, l: 0 }));
    let avgR = 0, avgG = 0, avgB = 0, count = 0;

    for (let i = 0; i < data.length; i += 4) {
      if (data[i + 3] < 180) continue;
      const r = data[i], g = data[i + 1], b = data[i + 2];
      avgR += r; avgG += g; avgB += b; count++;
      const [h, s, l] = rgbToHsl(r, g, b);
      // Skip extreme near-black or blown-out near-white when hunting chromatic tones
      if (l < 0.08 || l > 0.93) continue;
      const bi = Math.floor((h / 360) * 24) % 24;
      // Weight richer mid-tone colors higher
      const midWeight = 1 - Math.abs(l - 0.52) * 1.3;
      const w = (0.15 + s * 2.4) * Math.max(0.2, midWeight);
      const bk = buckets[bi];
      bk.w += w;
      bk.r += r * w;
      bk.g += g * w;
      bk.b += b * w;
      bk.s += s * w;
      bk.l += l * w;
    }

    const ranked = buckets
      .filter((b) => b.w > 1.5)
      .map((b) => {
        const r = b.r / b.w, g = b.g / b.w, bl = b.b / b.w;
        const [h, s, l] = rgbToHsl(r, g, bl);
        return { w: b.w, h, s, l };
      })
      .sort((a, b) => b.w - a.w);

    const picked = [];
    for (const c of ranked) {
      if (picked.every((p) => hueDist(p.h, c.h) >= 28)) {
        picked.push(c);
        if (picked.length === 3) break;
      }
    }

    // Monochrome / subtle cover art fallback: derive warm/cool tonal trio from average luminance
    if (!picked.length) {
      const [h, s, l] = count ? rgbToHsl(avgR / count, avgG / count, avgB / count) : [28, 0.18, 0.36];
      const baseSat = Math.max(0.08, Math.min(0.26, s));
      return [
        hslToHex(h, baseSat, Math.max(0.32, Math.min(0.52, l + 0.08))),
        hslToHex((h + 24) % 360, baseSat * 0.85, 0.28),
        hslToHex((h + 335) % 360, baseSat * 0.9, 0.42),
        hslToHex(h, baseSat * 0.7, 0.08),
      ];
    }

    while (picked.length < 3) {
      const ref = picked[picked.length - 1];
      const shift = picked.length === 1 ? 36 : -44;
      picked.push({
        h: (ref.h + shift + 360) % 360,
        s: Math.max(0.28, ref.s * 0.88),
        l: Math.max(0.26, Math.min(0.54, ref.l + (picked.length === 1 ? -0.09 : 0.07))),
      });
    }

    // Tune saturation & lightness into the lush Apple Music orb range
    const c1 = hslToHex(picked[0].h, Math.min(0.88, Math.max(0.26, picked[0].s * 1.08)), Math.min(0.56, Math.max(0.32, picked[0].l)));
    const c2 = hslToHex(picked[1].h, Math.min(0.82, Math.max(0.22, picked[1].s * 1.04)), Math.min(0.50, Math.max(0.26, picked[1].l)));
    const c3 = hslToHex(picked[2].h, Math.min(0.86, Math.max(0.24, picked[2].s * 1.05)), Math.min(0.58, Math.max(0.30, picked[2].l)));
    const deep = hslToHex(picked[0].h, Math.min(0.58, picked[0].s * 0.72), 0.09);

    return [c1, c2, c3, deep];
  } catch {
    return null;
  }
}

/**
 * Fetches official album / single artwork + album identity + extracted orb palette.
 * Resolves to null if no confident match is found (never returns a placeholder icon). Rejects if the lookup failed.
 */
export async function fetchSongArtwork({ title, artist = '', durationSec = 0 } = {}, { signal } = {}) {
  const key = cacheKey({ title, artist });
  if (!fold(title)) return null;

  if (memCache.has(key)) return memCache.get(key);
  if (inFlight.has(key)) return inFlight.get(key);

  const verified = recordingFor({ title, artist });
  if (verified) {
    const { thumbUrl } = verified;
    const ready = extractPaletteFromUrl(thumbUrl).catch(() => null).then(palette => ({
      thumbUrl, url: thumbUrl.replace('100x100bb.', '600x600bb.'), palette,
    }));
    memCache.set(key, ready);
    return ready;
  }
  const disk = loadDiskCache();
  if (Object.prototype.hasOwnProperty.call(disk, key)) {
    const entry = disk[key];
    // Refresh misses after 24h; keep hits for 30 days
    // (misses saved before 0.8.2 could be failed lookups: only `sure` ones count)
    const ttl = entry?.found ? 30 * 86400_000 : entry?.sure ? 86400_000 : 0;
    if (entry && Date.now() - (entry.at || 0) < ttl) {
      const val = entry.found ? entry.data : null;
      memCache.set(key, val);
      return val;
    }
  }

  const promise = (async () => {
    try {
      const cleanTitle = String(title || '').replace(/\([^)]*(official|audio|video|lyric|hd|4k)[^)]*\)|\[[^\]]*(official|audio|video|lyric|hd|4k)[^\]]*\]/gi, '').trim();
      const who = firstArtist(artist);
      const q1 = `${cleanTitle} ${who}`.trim();
      const list = await queryItunes(q1, signal);
      let best = pickBestRelease(list, { title: cleanTitle, artist: who, durationSec });

      // Fallback search without remix/parenthetical tags if remix has no standalone cover
      if (!best && fold(cleanTitle) !== cleanTitle.toLowerCase()) {
        const q2 = `${fold(cleanTitle)} ${who}`.trim();
        if (q2 && q2 !== q1) {
          const list2 = await queryItunes(q2, signal);
          best = pickBestRelease(list2, { title: fold(cleanTitle), artist: who, durationSec });
        }
      }

      if (!best) {
        memCache.set(key, null);
        const fresh = loadDiskCache();
        fresh[key] = { found: false, sure: true, at: Date.now() };
        saveDiskCache(fresh);
        return null;
      }

      const thumbUrl = best.artworkUrl100;
      const url = thumbUrl.replace(/100x100bb(?=\.\w+$)/i, '600x600bb');
      const palette = await extractPaletteFromUrl(thumbUrl);

      const data = {
        url,
        thumbUrl,
        album: best.collectionName ? String(best.collectionName).replace(/\s*-\s*(Single|EP)$/i, '').trim() : null,
        albumRaw: best.collectionName || null,
        albumId: best.collectionId ? String(best.collectionId) : null,
        artist: best.artistName || artist || null,
        trackName: best.trackName || title,
        palette,
      };

      memCache.set(key, data);
      const fresh = loadDiskCache();
      fresh[key] = { found: true, at: Date.now(), data };
      saveDiskCache(fresh);
      return data;
    } finally {
      inFlight.delete(key);
    }
  })();

  inFlight.set(key, promise);
  return promise;
}
