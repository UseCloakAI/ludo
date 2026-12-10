/* MIDI sources, all pulled server-side through Cloak's server (cloak-api /v1/raw, /v1/file, /v1/search):
   1. BitMidi search (fast path)
   2. Web search fallback: Cloak web search → direct .mid links + pages that may hold them → read each page and
      pull its MIDI download links
   Every candidate is downloaded, parsed and stored by sha256 before it can be returned, so results are real,
   playable files (no hallucinated or dead links). */
import { parseMidi } from './midi.js';
import { blobs } from './store.js';
import { gmName, label, family } from './gm.js';
import { cloakRaw, cloakRead, cloakSearch } from '../cloak.js';

const APP = 'encore';
const MAX_BYTES = 1 << 20; // 1 MB: real song MIDIs are 5-200 KB
const MIDI_EXT = /\.(mid|midi|kar)(?:$|[?#])/i;

const GENERIC = new Set(['theme', 'song', 'songs', 'music', 'main', 'official', 'version', 'soundtrack', 'ost', 'original', 'full', 'remix', 'cover', 'intro', 'opening', 'piano', 'tune']);
const FILLER = new Set(['midi', 'mid', 'file', 'download', 'free', 'with', 'from', 'for', 'that', 'this', 'please']);
export const words = (s) => String(s || '').toLowerCase().normalize('NFKD').replace(/[^\w\s]/g, ' ').split(/\s+/).filter((w) => w.length > 2 && !['the', 'and', 'midi', 'mid', 'file', 'download', 'free'].includes(w));
// share of the target's title words found in a string (0..1)
export const match = (target, s) => { const t = words(target.title), n = String(s || '').toLowerCase(); return t.length ? t.filter((w) => n.includes(w)).length / t.length : 0; };

// How sure we are that a downloaded file is the target song, from what the file and its source say about
// themselves (name, link, page, the file's own title and track names) plus its length and parts.
//   ok: the title really matches (every title word for short titles, 75% for long ones); never return a file without it
//   full: also long enough (≥ 55% of the real song's length when known, else ≥ 45 s) and not a one-part reduction of a band song
//   score 0..1 for ordering. reason = why it fell short, for the logs and the ranker.
export function verify(target, c) {
  const ev = [c.name, c.url, c.page, c.midi.title, ...c.midi.stems.flatMap((s) => s.names)].filter(Boolean).join(' ').toLowerCase().replace(/[_\-+.%20]+/g, ' ');
  // generic words (theme, song, main, ost...) don't have to be there when the title has others: "Roblox Theme" ≈ "roblox_xbox.mid"
  const core = (ws) => { const c = ws.filter((w) => !GENERIC.has(w)); return c.length ? c : ws; };
  const t = core(words(target.title));
  const hit = t.length ? t.filter((w) => ev.includes(w)).length / t.length : 0;
  // or the player's own words, for titles the model renamed: every core word (75% when there are 5+)
  const r = core(words(target.raw)).filter((w) => !FILLER.has(w));
  const rawHit = r.length >= 2 ? r.filter((w) => ev.includes(w)).length / r.length : 0;
  const ok = hit >= (t.length <= 4 ? 1 : 0.75) || rawHit >= (r.length <= 4 ? 1 : 0.75);
  const a = words(target.artist);
  const artist = a.length ? a.filter((w) => ev.includes(w)).length / a.length : 0;
  const sec = c.midi.durationSec, want = +target.seconds > 30 ? +target.seconds : 0;
  const long = want ? sec >= 0.55 * want : sec >= 45;   // unknown length: only weed out snippets
  const parts = c.midi.stems.length, band = (target.instruments || []).length >= 3;
  const thin = band && parts <= 1;
  const full = ok && long && !thin;
  const lenFit = want ? Math.max(0, 1 - Math.abs(sec - want) / want) : Math.min(1, sec / 180);
  const score = +(0.45 * hit + 0.15 * artist + 0.2 * lenFit + 0.2 * Math.min(parts, 8) / 8 - (thin ? 0.2 : 0)).toFixed(2);
  const reason = !ok ? 'title does not match' : !long ? `too short (${Math.round(sec)} s${want ? ` of ~${want} s` : ''})` : thin ? 'single-part reduction' : '';
  return { ok, full, score: Math.max(0, score), reason };
}

// Popularity a source reports (plays / downloads / views / rating count), whichever it has. 0 = unknown.
const popularity = (m) => Math.max(0, ...['plays', 'downloads', 'downloadCount', 'views', 'viewCount', 'ratingCount'].map((k) => +m[k] || 0));

export async function bitmidi(env, term, limit = 10) {
  try {
    const r = await cloakRaw(env, APP, `https://bitmidi.com/api/midi/search?q=${encodeURIComponent(term)}&page=0&pageSize=${limit}`, 8000);
    if (!r.ok) return [];
    const j = await r.json();
    return (j.result?.results || []).slice(0, limit).map((m) => ({
      name: m.name, source: 'bitmidi', page: m.url ? new URL(m.url, 'https://bitmidi.com').href : null,
      url: new URL(m.downloadUrl, 'https://bitmidi.com').href,
      pop: popularity(m),
    })).filter((m) => m.url);
  } catch { return []; }
}

// MIDI download links in a page: hrefs ending .mid/.midi/.kar, plus download-style links that mention midi
// (sites like freemidi / midiworld hide the extension behind a download route). Validation weeds out misses.
export function midiLinks(html, base) {
  const out = new Map();
  for (const m of String(html).matchAll(/<a\b[^>]*?href\s*=\s*["']([^"'#]+)["'][^>]*>([\s\S]{0,200}?)<\/a>/gi)) {
    let u; try { u = new URL(m[1].replace(/&amp;/g, '&'), base); } catch { continue; }
    if (!/^https?:$/.test(u.protocol)) continue;
    const text = m[2].replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
    const direct = MIDI_EXT.test(u.pathname);
    const dl = !direct && /download|getter|get[-_]?midi|\/dl\//i.test(u.href + ' ' + text) && /mid/i.test(u.href + ' ' + text + ' ' + base);
    if ((direct || dl) && !out.has(u.href)) out.set(u.href, { url: u.href, name: text || decodeURIComponent(u.pathname.split('/').pop() || u.hostname), direct });
  }
  return [...out.values()].sort((a, b) => b.direct - a.direct);
}

// Web fallback: search, then dig .mid links out of the best-looking pages. Bounded so a search stays well under
// Cloudflare's per-request subrequest cap: ≤3 searches, ≤5 pages read, ≤10 links returned.
// Sites whose song pages map straight to a MIDI download (no page read needed).
const SITE_MIDI = [
  [/^https?:\/\/(?:www\.)?onlinesequencer\.net\/(\d+)/i, (m) => `https://onlinesequencer.net/app/midi.php?id=${m[1]}`],
];
// Pages that never carry a MIDI download (logins, players, audio only): don't spend a read on them.
const NO_MIDI = /youtube\.com|youtu\.be|spotify\.com|apple\.com|wikipedia\.org|reddit\.com|facebook\.com|tiktok\.com|instagram\.com|twitter\.com|x\.com\/|musescore\.com|khinsider\.com|soundcloud\.com|genius\.com|fandom\.com|amazon\./i;

// Web fallback: search with the player's own words and the identified title, then turn results into download
// links (known sites directly, other pages by reading them). Bounded to stay under Cloudflare's per-request
// subrequest cap: ≤4 searches, ≤5 pages read, ≤10 links returned.
export async function webFind(env, target, onPages = () => {}) {
  const who = [target.artist, target.title].filter(Boolean).join(' ');
  const raw = String(target.raw || '').replace(/\b(midi|mid|file|download)\b/gi, ' ').replace(/\s+/g, ' ').trim();
  const queries = [...new Map([
    raw && `${raw} midi`,
    `${who} midi`,
    `"${target.title}" midi download`,
    `${raw || who} site:onlinesequencer.net OR site:bitmidi.com OR site:vgmusic.com OR site:midiworld.com OR site:freemidi.org`,
  ].filter(Boolean).map((q) => [q.toLowerCase(), q])).values()].slice(0, 4);
  const items = (await Promise.all(queries.map((query) => cloakSearch(env, { app: APP, query }).then((r) => r.items).catch(() => [])))).flat();
  const seen = new Set(), direct = [], pages = [];
  const rel = (s) => Math.max(match(target, s), match({ title: target.raw || '' }, s));
  for (const it of items) {
    const url = it.link || it.url;
    if (!url || seen.has(url)) continue;
    seen.add(url);
    const score = rel(`${it.title} ${it.snippet} ${url}`) + (/midi|\.mid/i.test(`${it.title} ${url}`) ? 0.5 : 0);
    const site = SITE_MIDI.map(([re, f]) => (re.exec(url) ? f(re.exec(url)) : null)).find(Boolean);
    if (site) direct.push({ name: it.title || url, source: 'web', page: url, url: site, score: score + 0.8 });
    else if (MIDI_EXT.test(url)) direct.push({ name: it.title || url.split('/').pop(), source: 'web', page: null, url, score: score + 1 });
    else if (!NO_MIDI.test(url)) pages.push({ url, title: it.title, score });
  }
  pages.sort((a, b) => b.score - a.score);
  onPages(Math.min(5, pages.length) + direct.length);
  const crawled = await Promise.all(pages.slice(0, 5).map(async (p) => {
    const f = await cloakRead(env, APP, p.url).catch(() => null);
    if (!f || f.binary || !f.content) return [];
    return midiLinks(f.content, f.url || p.url).slice(0, 8).map((l) => ({
      // the page title names the song when the link text is just "Download"
      name: `${l.name} ${p.title || ''}`.trim(), source: 'web', page: p.url, url: l.url, score: p.score + rel(`${l.name} ${l.url}`) + (l.direct ? 0.3 : 0),
    }));
  }));
  return [...direct, ...crawled.flat()].sort((a, b) => b.score - a.score).slice(0, 10);
}

async function sha256(buf) {
  return [...new Uint8Array(await crypto.subtle.digest('SHA-256', buf))].map((b) => b.toString(16).padStart(2, '0')).join('');
}

// Download (through Cloak), verify, describe, store. Returns null for anything that isn't a usable MIDI.
export async function load(env, cand) {
  try {
    const r = await cloakRaw(env, APP, cand.url, 10000);
    if (!r.ok || +(r.headers.get('content-length') || 0) > MAX_BYTES) return null;
    const buf = await r.arrayBuffer();
    if (buf.byteLength > MAX_BYTES) return null;
    const midi = parseMidi(buf);
    midi.stems = midi.stems.map((s) => ({ ...s, gm: s.drums ? 'percussion' : gmName(s.program), label: s.drums ? 'Drums' : label(s.program), family: s.drums ? 'drums' : family(s.program) }));
    const sha = await sha256(buf);
    const key = `midi/${sha}.mid`;
    if (!(await blobs(env).head(key))) await blobs(env).put(key, buf);
    return { ...cand, id: sha.slice(0, 16), sha256: sha, bytes: buf.byteLength, midi };
  } catch { return null; }
}
