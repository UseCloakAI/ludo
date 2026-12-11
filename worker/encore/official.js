/* Official track lookup for Encore search: who really released the song, its exact title and its exact length.
   Sources (free, no keys): iTunes Search API first, MusicBrainz as the fallback.
   Search uses the result to ask Cloak Brain for that exact track, and to drop sources whose length doesn't
   match the original recording (covers, live takes and other cuts run a different length). */

const fold = (s) => String(s || '').toLowerCase().normalize('NFKD').replace(/[̀-ͯ]/g, '')
  .replace(/\(.*?\)|\[.*?\]/g, ' ').replace(/\b(feat|ft)\.?\s.*$/, ' ').replace(/[^a-z0-9]+/g, ' ').trim();
const firstArtist = (a) => fold(String(a || '').split(/\s*(?:&|,|\bx\b|\bfeat\.?|\bft\.?|\bwith\b)\s*/i)[0]);
// a release whose name says it isn't the original recording
const NOT_ORIGINAL = /\b(covers?|karaoke|tribute|originally performed|in the style of|instrumental|live|remix|sped up|slowed|acoustic|demo|lullaby|piano version|made famous)\b/i;

const titleOk = (want, got) => { const a = fold(want), b = fold(got); return Boolean(a) && (a === b || b.startsWith(`${a} `)); };
const artistOk = (want, got) => { const a = firstArtist(want); return !a || fold(got).includes(a); };

async function getJson(url, headers = {}) {
  const res = await fetch(url, { headers, signal: AbortSignal.timeout(6000) });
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
    { 'user-agent': 'Encore/1.0', accept: 'application/json' });
  const list = Array.isArray(data?.recordings) ? data.recordings : [];
  const name = (r) => (r['artist-credit'] || []).map((c) => `${c.name}${c.joinphrase || ''}`).join('');
  const hit = list.find((r) => r.length && titleOk(title, r.title) && artistOk(artist, name(r))
    && (asked || !NOT_ORIGINAL.test(`${r.title} ${r.disambiguation || ''}`)));
  return hit && { title: hit.title, artist: name(hit), album: hit.releases?.[0]?.title || null,
    durationSec: Math.round(hit.length / 1000), via: 'MusicBrainz' };
}

const songOf = (r, via = 'iTunes') => ({ title: r.trackName, artist: r.artistName, album: r.collectionName || null,
  durationSec: Math.round(r.trackTimeMillis / 1000), via });
const has = (words, phrase) => Boolean(phrase) && words.includes(` ${phrase} `);

/** The original recording for a planned search target. Returns the release, { choices } when the player's words
    fit several releases about equally, or null when no source is sure. Never throws.
    What the player typed decides: a release whose exact title they typed beats one the planner guessed
    (the planner can name the wrong artist), and an artist they typed beats one they didn't. */
export async function officialTrack(target, rawQuery) {
  const title = String(target?.title || '').trim();
  const q = String(rawQuery || '').trim();
  if (!title && !q) return null;
  // a version the player typed (live, remix, acoustic…) is what they want: don't filter it out
  const asked = NOT_ORIGINAL.test(q);
  const artist = target?.artist || null;

  const picked = await fromTyped(q, title, artist, asked).catch(() => null);
  if (picked) return picked;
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
  const typed = fold(q), words = ` ${typed} `, qLen = typed.split(' ').length;
  // version words they typed (remix, live, acoustic…): the release must carry them, e.g. "positions (Remix) [feat. …]"
  const wantVer = [...new Set((q.toLowerCase().match(new RegExp(NOT_ORIGINAL.source, 'gi')) || []))];
  const verWords = new Set(wantVer.flatMap((v) => fold(v).split(' ')));
  const seen = new Set(), cands = [];
  lists.forEach((data, li) => (Array.isArray(data?.results) ? data.results : []).forEach((r, i) => {
    if (r.kind !== 'song' || !r.trackTimeMillis) return;
    if (!asked && NOT_ORIGINAL.test(`${r.trackName} ${r.collectionName || ''} ${r.artistName}`)) return;
    const t = fold(r.trackName), a = firstArtist(r.artistName), full = r.trackName.toLowerCase();
    if (!t || seen.has(`${full}|${a}`)) return;
    seen.add(`${full}|${a}`);
    const version = wantVer.every((v) => `${full} ${String(r.collectionName || '').toLowerCase()}`.includes(v));
    const artistTyped = has(words, a);
    let rest = artistTyped ? ` ${typed} `.replace(` ${a} `, ' ').trim() : typed;
    rest = rest.split(' ').filter((w) => !verWords.has(w)).join(' ');   // "positions remix" -> "positions" 
    const exact = t === rest;                                      // the title is all they typed (besides the artist)
    // the title is in what they typed, and is most of it unless they typed the artist too
    const inTyped = has(words, t) && (artistTyped || t.split(' ').length * 2 >= qLen - verWords.size);
    if (!exact && !inTyped) return;
    const planned = Boolean(planArtist) && artistOk(planArtist, r.artistName);
    cands.push({ r, order: li * 100 + i, rank: [version ? 1 : 0, artistTyped ? 1 : 0, exact ? 1 : 0, planned ? 1 : 0] });
  }));
  if (!cands.length) return null;
  cands.sort((x, y) => y.rank[0] - x.rank[0] || y.rank[1] - x.rank[1] || y.rank[2] - x.rank[2]
    || y.rank[3] - x.rank[3] || x.order - y.order);
  const top = cands[0];
  if (wantVer.length && !top.rank[0]) return null;   // they asked for a version no release here carries
  // a tie: same standing, another artist, and nothing (an artist they typed, or the planner's guess) to tell them apart
  const tied = cands.filter((c) => c.rank[0] === top.rank[0] && c.rank[1] === top.rank[1] && c.rank[2] === top.rank[2]
    && firstArtist(c.r.artistName) !== firstArtist(top.r.artistName));
  if (tied.length && !top.rank[1] && !top.rank[3]) {
    return { choices: [top, ...tied].slice(0, 4).map((c) => ({ ...songOf(c.r), artwork: c.r.artworkUrl100 || null })) };
  }
  return songOf(top.r);
}

/** Seconds a source may differ from the original recording's length and still count as that recording. */
export const LENGTH_SLACK = 12;
