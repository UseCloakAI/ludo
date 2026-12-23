// Reference tempos describe the intended flow. The recording on the deck
// determines the actual tempo, key, cue points and transition.
import { acoustic, firework, studioMatch } from './catalog.js';
import { recordingFor } from './recordings.js';
import { retryDelay, searchSongs } from '../api.js';

function set(name, genre, tracks) {
  return { name, genre, tracks: tracks.map(([artist, title, bpm]) => ({ artist, title, bpm })) };
}

export const SETS = [
  set('House classics', 'House', [
    ['Modjo', 'Lady (Hear Me Tonight)', 126],
    ['Stardust', 'Music Sounds Better With You', 124],
    ['Daft Punk', 'One More Time', 123],
    ['Roger Sanchez', 'Another Chance', 125],
    ['Spiller', 'Groovejet (If This Ain’t Love)', 123],
    ['The Shapeshifters', 'Lola’s Theme', 124],
  ]),
  set('Piano & vocal house', 'House', [
    ['Duke Dumont', 'Ocean Drive', 115],
    ['Route 94', 'My Love', 120],
    ['MK', '17', 122],
    ['Gorgon City', 'Ready for Your Love', 123],
    ['Joel Corry', 'Head & Heart', 123],
    ['Calvin Harris', 'One Kiss', 124],
  ]),
  set('Tech house', 'Tech house', [
    ['Dom Dolla', 'Take It', 123],
    ['FISHER', 'Losing It', 125],
    ['Chris Lake', 'Turn Off the Lights', 125],
    ['John Summit', 'Deep End', 126],
    ['James Hype', 'Ferrari', 125],
    ['Mau P', 'Drugs From Amsterdam', 125],
  ]),
  set('Dance pop', 'Dance pop', [
    ['Lady Gaga', 'Just Dance', 119],
    ['Dua Lipa', 'Don’t Start Now', 124],
    ['Kylie Minogue', 'Can’t Get You Out of My Head', 126],
    ['Rihanna', 'We Found Love', 128],
    ['Katy Perry', 'Firework', 124],
    ['Lady Gaga', 'Rain on Me', 123],
  ]),
  set('Disco floor', 'Disco', [
    ['Chic', 'Good Times', 111],
    ['Sister Sledge', 'He’s the Greatest Dancer', 114],
    ['Michael Jackson', 'Rock with You', 114],
    ['Chic', 'Le Freak', 119],
    ['Donna Summer', 'Hot Stuff', 120],
    ['Earth, Wind & Fire', 'September', 126],
  ]),
  set('Hip-hop classics', 'Hip hop', [
    ['Dr. Dre', 'Still D.R.E.', 93],
    ['50 Cent', 'In Da Club', 90],
    ['The Notorious B.I.G.', 'Hypnotize', 94],
    ['2Pac', 'California Love', 92],
    ['Snoop Dogg', 'Gin and Juice', 94],
    ['Warren G', 'Regulate', 95],
  ]),
  set('Reggaeton', 'Reggaeton', [
    ['Luis Fonsi', 'Despacito', 89],
    ['Bad Bunny', 'Callaíta', 88],
    ['Daddy Yankee', 'Con Calma', 94],
    ['Don Omar', 'Dile', 95],
    ['Daddy Yankee', 'Gasolina', 96],
    ['J Balvin', 'Ginza', 100],
  ]),
  set('Drum & bass', 'Drum and bass', [
    ['Chase & Status', 'Baddadan', 174],
    ['Sub Focus', 'Rock It', 174],
    ['Wilkinson', 'Afterglow', 174],
    ['Netsky', 'Come Alive', 174],
    ['Pendulum', 'Watercolour', 174],
    ['Sigma', 'Nobody to Love', 175],
  ]),
];

const words = (s) => String(s || '').normalize('NFKD').replace(/\p{M}/gu, '').replace(/[.'’]/g, '').replace(/&/g, ' and ').toLowerCase()
  .replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
// "Title (Radio Edit) [feat. Someone] - Remastered 2011" is still that title. A remix or a live take isn't.
const SAME_CUT = /\s*(?:[([]|\s[-–—]\s)[^()[\]]*\b(?:radio (?:edit|mix)|original (?:mix|version)|(?:single|album|radio|extended|main|original|explicit|clean) (?:edit|mix|version)|edit|explicit|remaster(?:ed)?)\b[^()[\]]*[)\]]?\s*$/i;
const FEATURING = /\s*[([]?\b(?:feat\.|ft\.|featuring)\s.*$/i;
const titleOf = (s) => {
  let t = String(s || '');
  for (let was; was !== t;) { was = t; t = t.replace(FEATURING, '').replace(SAME_CUT, ''); }
  return words(t);
};
const artistOf = (s) => words(s).replace(/^the /, '');
// Words that mark another recording of the song, unless the pick itself asks for one.
const OTHER_CUT = /\b(?:made famous by|in the style of|live|unplugged|acoustic|remix|rmx|bootleg|mash ?up|cover(?! art)|karaoke|tribute|instrumental|a ?cappella|demo|rehearsal|sped up|slowed|reverb|nightcore|8d|lofi)\b/i;

// When no catalogue knows the song, it keeps its upload's name: "Donna Summer -- Hot Stuff Video HQ".
const UPLOAD_WORDS = /\b(?:official|music|lyrics?|audio|video|visuali[sz]er|hq|hd|4k)\b/g;
const uploadOf = (s) => words(s).replace(UPLOAD_WORDS, ' ').replace(/\s+/g, ' ').trim();
const isUploadOf = (song, pick) => {
  const name = uploadOf(song.title), title = titleOf(pick.title), artist = artistOf(pick.artist);
  return name === `${artist} ${title}` || name === `${title} ${artist}`;
};

export function matches(song, pick) {
  if (!song || song.mashup || !(song.audio?.url || song.stems?.some((s) => s.url))) return false;
  if (song.audio?.durationSec && song.audio.durationSec < 60) return false;
  if (firework(pick.artist + ' ' + pick.title)) return studioMatch(song);
  if (!isUploadOf(song, pick)) {
    if (titleOf(song.title) !== titleOf(pick.title)) return false;
    if (!` ${words(song.artist)} `.includes(` ${artistOf(pick.artist)} `)) return false;
  }
  // The upload's own name says so when the audio is another cut than the title it was filed under.
  const label = `${song.title} ${song.name || ''} ${song.artist}`;
  return !OTHER_CUT.test(label) || OTHER_CUT.test(`${pick.title} ${pick.artist}`);
}

const RETRIES = 2;   // looks again without the wrong versions this many times

// Each song still to be found carries resolve(): queue-mix.js runs them all as soon as a set starts. Keep these
// entries separate from the user's saved library and playlists.
export function setItems(setlist, library) {
  return setlist.tracks.map((pick) => {
    const hint = pick.bpm && recordingFor(pick);
    const query = pick.artist + ' - ' + pick.title;
    // An exact audition wins even when an uploader was credited instead of
    // the artist. A different hashed recording cannot inherit that verdict.
    const suitable = song => hint && song?.audio?.sha256
      ? song.audio.sha256 === hint.hash && song.audio.url
      : matches(song, pick);
    const saved = library.find(e => suitable(e.active));
    if (saved) return { entry: saved, curated: true };
    const makeEntry = (song, target) => {
      const active = hint || isUploadOf(song, pick)
        ? { ...song, title: pick.title, artist: pick.artist } : song;
      return { id: active.id, query, active, versions: [active],
        target: { ...target, bpm: pick.bpm || target?.bpm, genre: setlist.genre || target?.genre } };
    };
    return {
      curated: true,
      entry: { query, active: { title: pick.title, artist: pick.artist } },
      async resolve(signal) {
        if (hint) {
          try {
            const response = await fetch('/api/encore/song/' + hint.hash.slice(0, 16), {
              signal: AbortSignal.any([signal, AbortSignal.timeout(8000)]),
            });
            if (response.status === 429) throw Object.assign(Error('Search is busy.'), { status: 429, retryMs: retryDelay(response) });
            const song = response.ok && await response.json();
            if (song?.audio?.sha256 === hint.hash && song.audio.url) return makeEntry(song, song.target);
          } catch (e) {
            signal.throwIfAborted();
            if (e.status === 429) throw e;
          }
        }
        const wrong = firework(query) ? [acoustic.slice(0, 16), acoustic] : [];
        for (let attempt = 0; attempt <= RETRIES; attempt++) {
          const data = await searchSongs(attempt ? query : hint?.query || query, {
            skipStems: true, limit: 5, signal, exclude: attempt ? wrong : null,
          });
          const found = data.results || [];
          const hit = found.find(suitable);
          if (hit) return makeEntry(hit, data.target);
          const more = found.filter(s => !wrong.includes(s.id));
          if (!more.length && attempt) break;
          for (const s of more) wrong.push(...[s.id, s.audio?.sha256].filter(Boolean));
        }
        throw new Error('No matching recording found.');
      },
    };
  });
}
