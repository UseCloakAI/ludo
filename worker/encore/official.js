/* Official track lookup for Encore search: who really released the song, its exact title and its exact length.
   Sources (free, no keys): iTunes Search API first, MusicBrainz as the fallback.
   Search uses the result to ask Cloak Brain for that exact track, and to drop sources whose length doesn't
   match the original recording (covers, live takes and other cuts run a different length). */

const fold = (s) => String(s || '').toLowerCase().normalize('NFKD').replace(/[̀-ͯ]/g, '')
  .replace(/\(.*?\)|\[.*?\]/g, ' ').replace(/\b(feat|ft)\.?\s.*$/, ' ').replace(/[^a-z0-9]+/g, ' ').trim();
const firstArtist = (a) => fold(String(a || '').split(/\s*(?:&|,|\bx\b|\bfeat\.?|\bft\.?|\bwith\b)\s*/i)[0]);
// a release whose name says it isn't the original recording
const NOT_ORIGINAL = /\b(covers?|karaoke|tribute|originally performed|in the style of|instrumental|live|remix|sped up|slowed|acoustic|demo|lullaby|piano version|made famous)\b/i;

// "(Afterlife Mix)", "(Solo Version)", " - Radio Edit": one edition of a song, not its plain release
const EDITION = /(?:[([]|\s[-–—]\s)([^()[\]]*\b(?:mix|version|edit|dub|rework|extended|remaster(?:ed)?|re-?recorded)\b[^()[\]]*)/i;
// editions that are the plain release under a longer name: "(Original Version)", "(Album Version)"
const PLAIN = /^(?:original|album|single|main|explicit) (?:mix|version)$/;
// the same recording, only cut or mastered for somewhere else: "(Radio Edit)", "(2011 Remaster)", "(Extended Mix)"
const SAME_TAKE = /^(?:(?:radio|short|long|extended|full|length|clean|\d+|inch|digital|remaster(?:ed)?|edit|mix|version) ?)+$/;

const titleOk = (want, got) => { const a = fold(want), b = fold(got);
  return Boolean(a) && (a === b || b.startsWith(`${a} `) || a.replace(/ /g, '') === b.replace(/ /g, '')); };
const artistOk = (want, got) => { const a = firstArtist(want); return !a || fold(got).includes(a); };

// MusicBrainz asks every client to name itself; Apple refuses some requests that carry no user agent
const UA = { 'user-agent': 'Encore/1.0 ( https://ludo.usecloak.org )' };
async function getJson(url, headers = {}) {
  const res = await fetch(url, { headers: { ...UA, ...headers }, signal: AbortSignal.timeout(6000) });
  if (!res.ok) return null;
  return res.json().catch(() => null);
}

async function fromItunes(title, artist, asked) {
  const term = `${title} ${artist || ''}`.trim();
  const data = await getJson(`https://itunes.apple.com/search?${new URLSearchParams({ term, entity: 'song', limit: '25' })}`);
  const list = Array.isArray(data?.results) ? data.results : [];
  const hit = list.find((r) => r.kind === 'song' && r.trackTimeMillis && titleOk(title, r.trackName)
    && artistOk(artist, r.artistName)
    && (asked || !NOT_ORIGINAL.test(`${r.trackName} ${r.collectionName || ''} ${r.artistName}`)));
  return hit && {
    title: hit.trackName, artist: hit.artistName, album: hit.collectionName || null,
    durationSec: Math.round(hit.trackTimeMillis / 1000), via: 'iTunes',
  };
}

async function fromMusicBrainz(title, artist, asked) {
  const query = `recording:"${title.replace(/"/g, '')}"${artist ? ` AND artist:"${firstArtist(artist).replace(/"/g, '')}"` : ''}`;
  const data = await getJson(`https://musicbrainz.org/ws/2/recording?${new URLSearchParams({ query, fmt: 'json', limit: '15' })}`,
    { accept: 'application/json' });
  const list = Array.isArray(data?.recordings) ? data.recordings : [];
  const name = (r) => (r['artist-credit'] || []).map((c) => `${c.name}${c.joinphrase || ''}`).join('');
  const hit = list.find((r) => r.length && titleOk(title, r.title) && artistOk(artist, name(r))
    && (asked || !NOT_ORIGINAL.test(`${r.title} ${r.disambiguation || ''}`)));
  return hit && { title: hit.title, artist: name(hit), album: hit.releases?.[0]?.title || null,
    durationSec: Math.round(hit.length / 1000), via: 'MusicBrainz' };
}

// LRCLIB lists each recording with its length: the last place to learn how long the song is
async function fromLrclib(title, artist) {
  const r = await getJson(`https://lrclib.net/api/search?${new URLSearchParams({ track_name: title, artist_name: firstArtist(artist) })}`);
  const hit = (Array.isArray(r) ? r : []).find((x) => x.duration && fold(x.trackName).replace(/ /g, '') === fold(title).replace(/ /g, '')
    && artistOk(artist, x.artistName) && !NOT_ORIGINAL.test(`${x.trackName} ${x.albumName || ''}`));
  return hit && { title, artist, album: hit.albumName || null, durationSec: Math.round(hit.duration), via: 'LRCLIB' };
}

const songOf = (r, via = 'iTunes') => ({ title: r.trackName, artist: r.artistName, album: r.collectionName || null,
  durationSec: Math.round(r.trackTimeMillis / 1000), via });
const has = (words, phrase) => Boolean(phrase) && words.includes(` ${phrase} `);

/** The original recording for a planned search target. Returns the release, { choices } when the player's words
    fit several releases about equally, or null when no source is sure. Never throws.
    What the player typed decides: a release whose exact title they typed beats one the planner guessed
    (the planner can name the wrong artist), and an artist they typed beats one they didn't. */
export async function officialTrack(target, rawQuery, env = null) {
  const title = String(target?.title || '').trim();
  const q = String(rawQuery || '').trim();
  if (!title && !q) return null;
  // a version the player typed (live, remix, acoustic…) is what they want: don't filter it out
  const asked = NOT_ORIGINAL.test(q);
  const artist = target?.artist || null;

  const picked = await fromTyped(q, title, artist, asked).catch(() => null);
  if (picked) return picked;
  // the catalogues had nothing that fits what they typed: ask the web which song it is, then get its length
  const web = env ? await fromWeb(env, q, title, artist, asked).catch(() => null) : null;
  if (web) return web;
  if (!title) return null;
  const hit = (await fromItunes(title, artist, asked).catch(() => null))
    || (await fromMusicBrainz(title, artist, asked).catch(() => null));
  // they asked for a version (acoustic, live…): the original's length would throw that version out
  const wantVer = q.toLowerCase().match(new RegExp(NOT_ORIGINAL.source, 'gi')) || [];
  if (hit && !wantVer.every((v) => `${hit.title} ${hit.album || ''}`.toLowerCase().includes(v))) return null;
  return hit;
}

// Releases that match what the player typed, best first; { choices } when the top ones tie between artists.
async function fromTyped(q, planTitle, planArtist, asked) {
  if (!q) return null;
  const terms = [...new Set([q, `${planTitle} ${planArtist || ''}`.trim()].filter(Boolean))];
  const lists = await Promise.all(terms.map((term) =>
    getJson(`https://itunes.apple.com/search?${new URLSearchParams({ term, entity: 'song', limit: '25' })}`).catch(() => null)));
  const entries = [];
  lists.forEach((data, li) => (Array.isArray(data?.results) ? data.results : []).forEach((r, i) => {
    if (r.kind !== 'song' || !r.trackTimeMillis) return;
    entries.push({ song: { ...songOf(r), artwork: r.artworkUrl100 || null }, order: li * 100 + i, votes: 1 });
  }));
  const top = pickTyped(q, planArtist, asked, entries);
  if (!top || top.choices) return top;
  const { artwork, ...song } = top;
  return song;
}

/* Which artist the player typed: 2 = the whole name ("elevation rhythm"), 1 = only its first word ("elevation",
   which several artists can share), 0 = none. */
function artistLevel(words, a) {
  if (has(words, a)) return 2;
  const first = a.split(' ')[0];
  return a.includes(' ') && first.length >= 4 && has(words, first) ? 1 : 0;
}

/* The release that fits what they typed, among { song: {title, artist, album, durationSec, via}, order, votes }.
   { choices } when the best ones are about equal between artists. */
function pickTyped(q, planArtist, asked, entries) {
  const said = new Set(fold(q.replace(/[()[\]]/g, ' ')).split(' '));   // every word they typed, brackets included
  const typed = fold(q), words = ` ${typed} `, qLen = typed.split(' ').length;
  // version words they typed (remix, live, acoustic…): the release must carry them, e.g. "positions (Remix) [feat. …]"
  const wantVer = [...new Set((q.toLowerCase().match(new RegExp(NOT_ORIGINAL.source, 'gi')) || []))];
  const verWords = new Set(wantVer.flatMap((v) => fold(v).split(' ')));
  const seen = new Map(), cands = [];
  for (const e of entries) {
    const r = e.song;
    if (!asked && NOT_ORIGINAL.test(`${r.title} ${r.album || ''} ${r.artist}`)) continue;
    const t = fold(r.title), a = firstArtist(r.artist), full = String(r.title).toLowerCase();
    if (!t || !a) continue;
    // credited to just who they typed, not to a duet or a guest version ("Katy Perry & Kacey Musgraves")
    const credit = fold(r.artist).split(' ').every((w) => said.has(w));
    // one song however a page spaces it ("4ME4ME", "4 Me 4 Me"): its votes add up, and the spelling most pages
    // use wins (ties go to the spaced one), so the same search names the song the same way every time
    const id = `${full.replace(/[^a-z0-9()[\]]+/g, '')}|${a.replace(/ /g, '')}|${credit ? 1 : 0}`;
    if (seen.has(id)) {
      const c = seen.get(id);
      c.votes += e.votes;
      c.spell.set(r.title, (c.spell.get(r.title) || 0) + e.votes);
      continue;
    }
    const version = wantVer.every((v) => `${full} ${String(r.album || '').toLowerCase()}`.includes(v));
    const level = artistLevel(words, a);
    let rest = level === 2 ? ` ${typed} `.replace(` ${a} `, ' ').trim()
      : level === 1 ? ` ${typed} `.replace(` ${a.split(' ')[0]} `, ' ').trim() : typed;
    rest = rest.split(' ').filter((w) => !verWords.has(w)).join(' ');   // "positions remix" -> "positions"
    // the title is all they typed (besides the artist); spacing aside, so "4me 4me" is "4ME4ME" but never "4 Me"
    const exact = t === rest || t.replace(/ /g, '') === rest.replace(/ /g, '');
    // the title is in what they typed, and is most of it unless they typed the artist too
    const inTyped = has(words, t) && (level > 0 || t.split(' ').length * 2 >= qLen - verWords.size);
    if (!exact && !inTyped) continue;
    const planned = Boolean(planArtist) && artistOk(planArtist, r.artist);
    // the edition they typed, then the plain release, then an edition they never asked for
    const edition = fold(full.match(EDITION)?.[1]);
    const fits = !edition || PLAIN.test(edition) ? 1 : edition.split(' ').every((w) => said.has(w)) ? 2
      : SAME_TAKE.test(edition) ? 0.5 : 0;
    const c = { song: r, fits, credit: credit ? 1 : 0, spell: new Map([[r.title, e.votes]]), order: e.order, votes: e.votes, version: version ? 1 : 0, level, exact: exact ? 1 : 0, planned: planned ? 1 : 0 };
    seen.set(id, c);
    cands.push(c);
  }
  if (!cands.length) return null;
  for (const c of cands) {
    if (c.spell.size < 2) continue;
    const [title] = [...c.spell].sort((x, y) => y[1] - x[1] || y[0].split(' ').length - x[0].split(' ').length || (x[0] < y[0] ? -1 : 1))[0];
    c.song = { ...c.song, title };
  }
  cands.sort((x, y) => y.version - x.version || y.level - x.level || y.exact - x.exact
    || y.planned - x.planned || y.fits - x.fits || y.credit - x.credit || y.votes - x.votes || x.order - y.order);
  const top = cands[0];
  if (wantVer.length && !top.version) return null;   // they asked for a version no release here carries
  // a tie: same standing, another artist, and nothing to tell them apart (a whole artist name they typed, or the
  // planner's guess when they typed no artist at all; a shared first word like "elevation" settles nothing)
  const tied = cands.filter((c) => c.version === top.version && c.level === top.level && c.exact === top.exact
    && firstArtist(c.song.artist) !== firstArtist(top.song.artist));
  if (tied.length && (top.level === 1 || (top.level === 0 && !top.planned))) {
    const seenA = new Set();
    const choices = [top, ...tied].filter((c) => { const a = firstArtist(c.song.artist); if (seenA.has(a)) return false; seenA.add(a); return true; });
    return { choices: choices.slice(0, 4).map((c) => ({ ...c.song, artwork: c.song.artwork || null })) };
  }
  if (!top.fits) return null;   // only editions nobody asked for ("Another Chance (Afterlife Mix)"): look further
  return top.song;
}

/* Song pages the web search can name: [host path, page title pattern, which group is the title]. Only song pages
   (not albums or artists), and only sites whose page titles say "title by artist" in a fixed shape. */
const WEB_PAGES = [
  [/open\.spotify\.com\/track\//i, /^(.+?)\s+[-–]\s+song(?: and lyrics)? by\s+(.+?)\s*\|\s*Spotify/i, 'ta'],
  [/music\.apple\.com\/.*\/song\//i, /^(.+?)\s+[-–]\s+Song by\s+(.+?)\s+[-–]\s+Apple Music/i, 'ta'],
  [/shazam\.com\/song\//i, /^(.+?)\s+[-–]\s+(.+?):\s+Song Lyrics/i, 'ta'],
  [/genius\.com\/[^/]+-lyrics/i, /^(.+?)\s+[–-]\s+(.+?)\s+Lyrics\s*\|\s*Genius/i, 'at'],
  [/deezer\.com\/.*track\//i, /^(.+?)\s+[-–]\s+(.+?)\s+[-–]\s+Deezer/i, 'ta'],
];

/** The song the web agrees on for what they typed (Cloak web search; results are only read for title and artist),
    with its length from MusicBrainz or iTunes when they list it. */
async function fromWeb(env, q, planTitle, planArtist, asked) {
  const { cloakSearch } = await import('../cloak.js');
  const queries = [...new Set([`${q} song`, `${q} lyrics`])];
  const lists = await Promise.all(queries.map((query) =>
    cloakSearch(env, { app: 'encore', query }).then((r) => r.items || []).catch(() => [])));
  const entries = [];
  lists.forEach((items, li) => items.forEach((it, i) => {
    const url = String(it.link || it.url || '');
    const name = String(it.title || '').replace(/[\u200e\u200f]/g, '').trim();
    for (const [host, re, order] of WEB_PAGES) {
      if (!host.test(url)) continue;
      // the page title, or Spotify's own snippet: "Listen to WASHED on Spotify. Song · ELEVATION RHYTHM · 2023"
      const m = name.match(re) || String(it.snippet || '').match(/Listen to (.+?) on Spotify\.?\s+Song\s+·\s+(.+?)\s+·/);
      if (!m) break;
      const [title, artist] = order === 'ta' ? [m[1], m[2]] : [m[2], m[1]];
      entries.push({ song: { title: title.trim(), artist: artist.trim(), album: null, durationSec: null, via: 'web' },
        order: li * 100 + i, votes: 1 });
      break;
    }
  }));
  const top = pickTyped(q, planArtist, asked, entries);
  if (!top || top.choices) return top;
  // its length: the catalogues, now asked for the exact title and artist the web named
  const listed = (await fromMusicBrainz(top.title, top.artist, true).catch(() => null))
    || (await fromItunes(top.title, top.artist, true).catch(() => null))
    || (await fromLrclib(top.title, top.artist).catch(() => null));
  return { ...top, album: listed?.album || null, durationSec: listed?.durationSec || null };
}

/** Seconds a source may differ from the original recording's length and still count as that recording. */
export const LENGTH_SLACK = 12;
