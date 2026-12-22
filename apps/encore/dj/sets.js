// Reference tempos describe the intended flow. The recording on the deck
// determines the actual tempo, key, cue points and transition.
import { searchSongs } from '../api.js';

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

const clean = (s) => String(s || '').normalize('NFKD').toLowerCase().replace(/[^\p{L}\p{N}]/gu, '');
const titleOf = (s) => clean(String(s).replace(/\s*[(\[]?(?:feat\.|ft\.|featuring)\s.*$/i, ''));
function matches(song, pick) {
  if (!song || song.mashup || !(song.audio?.url || song.stems?.some((s) => s.url))) return false;
  if (song.audio?.durationSec && song.audio.durationSec < 60) return false;
  const artist = clean(pick.artist);
  const names = String(song.artist || '');
  const credits = names.split(/,| & | x | feat\.? | ft\.? | featuring | with /i);
  // A duo's own name may contain an ampersand or comma.
  const primary = names.split(/ feat\.? | ft\.? | featuring | with /i)[0];
  return titleOf(song.title) === titleOf(pick.title) &&
    (clean(primary) === artist || credits.some((name) => clean(name) === artist));
}

// Resolve each slot only when its deck is free. Keep these entries separate
// from the user's saved library and playlists.
export function setItems(setlist, library) {
  return setlist.tracks.map((pick) => {
    const saved = library.find((e) => matches(e.active, pick));
    if (saved) return { entry: saved };
    const query = pick.artist + ' - ' + pick.title;
    return {
      entry: { query, active: { title: pick.title, artist: pick.artist } },
      async resolve(signal) {
        const data = await searchSongs(query, { skipStems: true, limit: 3, signal });
        const active = data.results?.find((s) => matches(s, pick));
        if (!active) throw new Error('No matching recording found.');
        return { id: 'dj-' + active.id, query, active, versions: [active], target: data.target };
      },
    };
  });
}
