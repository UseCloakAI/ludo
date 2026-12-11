/* Encore lyrics: POST /api/encore/lyrics { title, artist, durationSec } → { found, synced, source, lines, duration }.
   lines: [{ t: seconds | null, text, words?: [{ t, text }] }]  (words only when the source has word timings).
   Order, best first:
   1. LRCLIB (lrclib.net): free public lyrics database with line-synced LRC. Exact match on title/artist/duration,
      then its search, picking the closest duration that has synced lyrics.
   2. The web: Cloak search for "<song> lrc", pages read through Cloak, any page holding a real LRC block.
   3. Plain lyrics: LRCLIB's plain text, else the fast model pulls the lyric text out of the best lyrics page.
      Encore then times plain lines itself against the vocals in the browser (apps/encore/lyrics.js).
   Cached 30 days in KV per song; misses cached 1 day so a song with no lyrics doesn't search again every open. */

import { cloakChat, cloakSearch, cloakRead, cloakRaw } from '../cloak.js';

const APP = 'encore';
const DAY = 86400;
const UA = 'Encore (Ludo) lyrics';

const key = async (s) => [...new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s)))]
  .slice(0, 12).map((b) => b.toString(16).padStart(2, '0')).join('');
const fold = (s) => String(s || '').toLowerCase().normalize('NFKD').replace(/[̀-ͯ]/g, '')
  .replace(/\(.*?\)|\[.*?\]/g, ' ').replace(/feat\.?.*$|ft\..*$/, ' ').replace(/[^a-z0-9]+/g, ' ').trim();

/* ---------- LRC parsing (also handles enhanced LRC word stamps <mm:ss.xx>) ---------- */
const STAMP = /\[(\d{1,2}):(\d{1,2}(?:[.:]\d{1,3})?)\]/g;
const sec = (m, s) => +m * 60 + parseFloat(String(s).replace(':', '.'));

export function parseLrc(text) {
  const out = [];
  let offset = 0;
  const off = /\[offset:\s*([+-]?\d+)\]/i.exec(text);
  if (off) offset = +off[1] / 1000;
  for (const raw of String(text).split(/\r?\n/)) {
    const stamps = [...raw.matchAll(STAMP)];
    if (!stamps.length) continue;
    let body = raw.replace(STAMP, '').trim();
    let words;
    if (/<\d{1,2}:\d{1,2}(?:\.\d{1,3})?>/.test(body)) {
      words = [];
      const re = /<(\d{1,2}):(\d{1,2}(?:\.\d{1,3})?)>\s*([^<]*)/g;
      let m;
      while ((m = re.exec(body))) if (m[3].trim()) words.push({ t: sec(m[1], m[2]) - offset, text: m[3].trim() });
      body = words.map((w) => w.text).join(' ');
      if (!words.length) words = undefined;
    }
    for (const s of stamps) out.push({ t: Math.max(0, sec(s[1], s[2]) - offset), text: body, ...(words ? { words } : {}) });
  }
  out.sort((a, b) => a.t - b.t);
  // keep empty lines as gaps (instrumental breaks) but drop runs of them
  return out.filter((l, i) => l.text || (i > 0 && out[i - 1].text));
}

const plainLines = (text) => String(text || '').split(/\r?\n/).map((s) => s.trim())
  .filter((s, i, a) => s && !/^\[?(verse|chorus|bridge|intro|outro|hook|pre-chorus|refrain)\b.*\]?$/i.test(s) || (!s && a[i - 1]))
  .map((s) => ({ t: null, text: s }));

/* ---------- 1. LRCLIB ---------- */
async function lrclibGet(env, path, t) {
  const url = `https://lrclib.net/api/${path}`;
  let r = await fetch(url, { headers: { 'user-agent': UA, accept: 'application/json' }, signal: AbortSignal.timeout(9000) }).catch(() => null);
  if (!r || (!r.ok && r.status !== 404)) r = await cloakRaw(env, APP, url, 10000).catch(() => null);
  if (!r || (!r.ok && r.status !== 404)) { t.down = true; return null; }
  if (!r.ok) return null;
  return r.json().catch(() => null);
}

async function fromLrclib(env, t) {
  const q = new URLSearchParams({ track_name: t.title, ...(t.artist ? { artist_name: t.artist } : {}) });
  if (t.durationSec) {
    const hit = await lrclibGet(env, `get?${q}&duration=${Math.round(t.durationSec)}`, t);
    if (hit?.syncedLyrics) return { synced: true, source: 'lrclib', lrc: hit.syncedLyrics, duration: hit.duration, plain: hit.plainLyrics };
  }
  const list = await lrclibGet(env, `search?${q}`, t);
  if (!Array.isArray(list) || !list.length) return null;
  const want = fold(t.title), wantArtist = fold(t.artist);
  const ok = list.filter((x) => !x.instrumental && fold(x.trackName).includes(want) && (!wantArtist || fold(x.artistName).includes(wantArtist.split(' ')[0])));
  const pool = ok.length ? ok : list.filter((x) => !x.instrumental && fold(x.trackName) === want);
  const byDur = (x) => (t.durationSec && x.duration ? Math.abs(x.duration - t.durationSec) : 30);
  const synced = pool.filter((x) => x.syncedLyrics).sort((a, b) => byDur(a) - byDur(b));
  if (synced[0] && byDur(synced[0]) < 25) return { synced: true, source: 'lrclib', lrc: synced[0].syncedLyrics, duration: synced[0].duration, plain: synced[0].plainLyrics };
  const plain = pool.find((x) => x.plainLyrics);
  return plain ? { synced: false, source: 'lrclib', plain: plain.plainLyrics, duration: plain.duration } : null;
}

/* ---------- 2. LRC on the web ---------- */
async function fromWebLrc(env, t) {
  const song = `${t.title}${t.artist ? ` ${t.artist}` : ''}`;
  const items = await cloakSearch(env, { app: APP, query: `${song} lrc synced lyrics` }).then((r) => r.items).catch(() => []);
  const pages = items.map((it) => it.link || it.url).filter((u) => /^https:\/\//.test(u || '')).slice(0, 4);
  for (const url of pages) {
    const f = await cloakRead(env, APP, url, 120000).catch(() => null);
    const text = f && !f.binary ? String(f.content || '') : '';
    if ((text.match(STAMP) || []).length < 12) continue;
    const lines = parseLrc(text).filter((l) => l.text.length < 160);
    if (lines.filter((l) => l.text).length >= 10) return { synced: true, source: 'web', lines, page: url };
  }
  return null;
}

/* ---------- 3. Plain lyrics from a lyrics page, pulled out by the fast model ---------- */
const PULL_SYS = `You extract song lyrics from a web page's text. Reply with ONE JSON object only:
{"match":bool,"lines":[str]}
"match" is true only if the page holds the lyrics of the requested song by the requested artist.
"lines" are the lyric lines in order, exactly as on the page, one per line, without section labels like [Chorus],
ads, credits or comments. Repeat repeated sections as the page shows them. Never invent or complete lines.`;

async function fromWebPlain(env, t) {
  const song = `${t.title}${t.artist ? ` by ${t.artist}` : ''}`;
  const items = await cloakSearch(env, { app: APP, query: `${t.title} ${t.artist || ''} lyrics` }).then((r) => r.items).catch(() => []);
  const pages = items.map((it) => it.link || it.url).filter((u) => /^https:\/\//.test(u || '')).slice(0, 3);
  for (const url of pages) {
    const f = await cloakRead(env, APP, url, 40000).catch(() => null);
    const text = f && !f.binary ? String(f.content || '').slice(0, 18000) : '';
    if (text.length < 400) continue;
    const r = await cloakChat(env, {
      app: APP, model: 'fast', json: true, effort: 'minimal', timeoutMs: 30000, maxTokens: 2000,
      system: PULL_SYS, prompt: `Song: ${song}\n\nPage text:\n${text}`,
    }).catch(() => null);
    const j = r?.json;
    if (j?.match && Array.isArray(j.lines) && j.lines.filter(Boolean).length >= 6) {
      return { synced: false, source: 'web', lines: j.lines.map((s) => ({ t: null, text: String(s).trim().slice(0, 200) })), page: url };
    }
  }
  return null;
}

export async function findLyrics(env, body) {
  const t = {
    title: String(body.title || '').trim().slice(0, 160),
    artist: body.artist ? String(body.artist).trim().slice(0, 120) : null,
    durationSec: +body.durationSec > 0 ? Math.round(+body.durationSec) : null,
  };
  if (!t.title) return { found: false };
  const k = `encore:lyr:v1:${await key(`${fold(t.title)}|${fold(t.artist)}|${t.durationSec ? Math.round(t.durationSec / 5) : ''}`)}`;
  const cached = await env.KV.get(k, 'json').catch(() => null);
  if (cached) return { ...cached, cached: true };

  let out = null;
  const lib = await fromLrclib(env, t).catch(() => { t.down = true; return null; });
  if (lib?.synced) out = { found: true, synced: true, source: 'lrclib', duration: lib.duration || null, lines: parseLrc(lib.lrc) };
  if (!out) {
    const web = await fromWebLrc(env, t).catch(() => null);
    if (web) out = { found: true, synced: true, source: 'web', duration: null, lines: web.lines };
  }
  if (!out && lib?.plain) out = { found: true, synced: false, source: 'lrclib', duration: lib.duration || null, lines: plainLines(lib.plain) };
  if (!out) {
    const web = await fromWebPlain(env, t).catch(() => null);
    if (web) out = { found: true, synced: false, source: 'web', duration: null, lines: web.lines };
  }
  out ||= { found: false };
  if (out.found && !out.lines.some((l) => l.text)) out = { found: false };
  // a miss is only remembered (6 h) when every source actually answered
  if (out.found || !t.down) await env.KV.put(k, JSON.stringify(out), { expirationTtl: out.found ? 30 * DAY : DAY / 4 }).catch(() => {});
  return out;
}
