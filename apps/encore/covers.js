/* Album covers for any song on screen: library songs, queue picks, set lists and suggestions alike.
   Three lookups run at a time, newest ask first in line when it's for the song playing. A lookup that fails (the
   catalogue limits how often it can be asked) is tried again later and never counts as "no cover". */
import { fetchSongArtwork } from './artwork.js';

const LANES = 3;
const RETRY_MS = [4000, 12000, 30000, 60000];
const clean = (s) => String(s || '').toLowerCase().normalize('NFKC').replace(/\s+/g, ' ').trim();

export const coverKey = (s) => `${clean(s.title)}|${clean(s.artist)}`;

export class Covers {
  constructor(lookup = fetchSongArtwork) {
    this.lookup = lookup;
    this.known = new Map();   // key -> art, or null when the catalogue has none
    this.asks = new Map();    // key -> { promise, resolve, song, tries }
    this.line = [];           // keys waiting for a lane
    this.busy = 0;
  }

  /** What's already known: the art, null (there is none) or undefined (not looked up yet). */
  peek(song) { return this.known.get(coverKey(song)); }

  /** Resolves with the song's art, or null when it has none. first: ahead of everything waiting. */
  want(song, { first = false } = {}) {
    const key = coverKey(song);
    if (this.known.has(key)) return Promise.resolve(this.known.get(key));
    let ask = this.asks.get(key);
    if (!ask) {
      ask = { song, tries: 0 };
      ask.promise = new Promise((r) => { ask.resolve = r; });
      this.asks.set(key, ask);
      this.line[first ? 'unshift' : 'push'](key);
    } else if (first && this.line.includes(key)) this.line = [key, ...this.line.filter((k) => k !== key)];
    this.pump();
    return ask.promise;
  }

  pump() {
    while (this.busy < LANES && this.line.length) {
      const key = this.line.shift();
      this.busy++;
      this.run(key).finally(() => { this.busy--; this.pump(); });
    }
  }

  async run(key) {
    const ask = this.asks.get(key);
    try {
      this.settle(key, await this.lookup(ask.song));
    } catch {
      const wait = RETRY_MS[ask.tries++];
      // Out of tries: show no cover for now, but let a later ask start over.
      if (wait === undefined) { this.asks.delete(key); ask.resolve(null); return; }
      setTimeout(() => { this.line.push(key); this.pump(); }, wait);
    }
  }

  settle(key, art) {
    this.known.set(key, art || null);
    this.asks.get(key).resolve(art || null);
    this.asks.delete(key);
  }
}
