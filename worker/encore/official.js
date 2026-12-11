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

/** The original recording for a planned search target, or null when neither source is sure. Never throws. */
export async function officialTrack(target, rawQuery) {
  const title = String(target?.title || '').trim();
  if (!title) return null;
  // a version the player typed (live, remix, acoustic…) is what they want: don't filter it out
  const asked = NOT_ORIGINAL.test(String(rawQuery || ''));
  const artist = target.artist || null;
  return (await fromItunes(title, artist, asked).catch(() => null))
    || (await fromMusicBrainz(title, artist, asked).catch(() => null))
    || (!artist && rawQuery ? await fromQuery(String(rawQuery), asked).catch(() => null) : null);
}

// The song couldn't be placed (no artist): a release whose title and artist both appear in what the player typed.
async function fromQuery(q, asked) {
  const data = await getJson(`https://itunes.apple.com/search?${new URLSearchParams({ term: q, entity: 'song', limit: '25' })}`);
  const words = ` ${fold(q)} `;
  const hit = (Array.isArray(data?.results) ? data.results : []).find((r) => r.kind === 'song' && r.trackTimeMillis
    && fold(r.trackName) && words.includes(` ${fold(r.trackName)} `) && firstArtist(r.artistName)
    && words.includes(` ${firstArtist(r.artistName)} `)
    && (asked || !NOT_ORIGINAL.test(`${r.trackName} ${r.collectionName || ''} ${r.artistName}`)));
  return hit && { title: hit.trackName, artist: hit.artistName, album: hit.collectionName || null,
    durationSec: Math.round(hit.trackTimeMillis / 1000), via: 'iTunes' };
}

/** Seconds a source may differ from the original recording's length and still count as that recording. */
export const LENGTH_SLACK = 12;
