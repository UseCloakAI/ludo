/* Encore Up Next queue and playlists: state and storage only (app.js draws them).
   Both hold library entry ids (api.js library), so prune() drops songs that were deleted from the library.
   localStorage: encore_queue_v1 = [entryId], encore_playlists_v1 = [{ id, name, songs: [entryId], createdAt,
   similar?: { sig, songs: [{ title, artist }] } }]. */

const Q_KEY = 'encore_queue_v1';
const PL_KEY = 'encore_playlists_v1';
const MAX_QUEUE = 200;
const MAX_SONGS = 500;

const read = (store, key) => {
  try { const v = JSON.parse(store?.getItem(key) || 'null'); return Array.isArray(v) ? v : []; } catch { return []; }
};
const write = (store, key, v) => { try { store?.setItem(key, JSON.stringify(v)); } catch {} };
const move = (arr, from, to) => {
  if (from === to || from < 0 || from >= arr.length) return false;
  const [x] = arr.splice(from, 1);
  arr.splice(Math.max(0, Math.min(arr.length, to)), 0, x);
  return true;
};

export class Collections {
  constructor(store = globalThis.localStorage) {
    this.store = store;
    this.queue = read(store, Q_KEY).filter((x) => typeof x === 'string').slice(0, MAX_QUEUE);
    this.playlists = read(store, PL_KEY)
      .filter((p) => p && typeof p.id === 'string')
      .map((p) => ({
        id: p.id,
        name: String(p.name || 'Playlist').slice(0, 80),
        songs: Array.isArray(p.songs) ? [...new Set(p.songs.filter((s) => typeof s === 'string'))].slice(0, MAX_SONGS) : [],
        createdAt: p.createdAt || Date.now(),
        ...(p.similar && Array.isArray(p.similar.songs) ? { similar: p.similar } : {}),
      }));
    this.listeners = new Set();
  }

  onChange(fn) { this.listeners.add(fn); return () => this.listeners.delete(fn); }
  _changed(what) {
    if (what !== 'playlists') write(this.store, Q_KEY, this.queue);
    if (what !== 'queue') write(this.store, PL_KEY, this.playlists);
    for (const fn of this.listeners) { try { fn(what); } catch {} }
  }

  /* ---------- Up Next ---------- */
  // One copy of a song in the queue at a time: adding it again moves it.
  playNext(id) { this.queue = [id, ...this.queue.filter((x) => x !== id)].slice(0, MAX_QUEUE); this._changed('queue'); }
  addToQueue(id) { this.queue = [...this.queue.filter((x) => x !== id), id].slice(0, MAX_QUEUE); this._changed('queue'); }
  setQueue(ids) { this.queue = [...new Set(ids)].slice(0, MAX_QUEUE); this._changed('queue'); }
  removeFromQueue(index) { if (index < 0 || index >= this.queue.length) return; this.queue.splice(index, 1); this._changed('queue'); }
  moveInQueue(from, to) { if (move(this.queue, from, to)) this._changed('queue'); }
  clearQueue() { if (!this.queue.length) return; this.queue = []; this._changed('queue'); }
  // Next song to play, taken off the queue (skips ids the library no longer has).
  takeNext(has = () => true) {
    while (this.queue.length) {
      const id = this.queue.shift();
      if (has(id)) { this._changed('queue'); return id; }
    }
    this._changed('queue');
    return null;
  }

  /* ---------- Playlists ---------- */
  get(id) { return this.playlists.find((p) => p.id === id) || null; }
  nextName() {
    const taken = new Set(this.playlists.map((p) => p.name.toLowerCase()));
    for (let n = this.playlists.length + 1; ; n++) if (!taken.has(`playlist ${n}`)) return `Playlist ${n}`;
  }
  create(name, songs = []) {
    const p = {
      id: `pl-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`,
      name: (String(name || '').trim() || this.nextName()).slice(0, 80),
      songs: [...new Set(songs)],
      createdAt: Date.now(),
    };
    this.playlists.unshift(p);
    this._changed('playlists');
    return p;
  }
  rename(id, name) {
    const p = this.get(id);
    const n = String(name || '').trim().slice(0, 80);
    if (!p || !n || n === p.name) return false;
    p.name = n;
    this._changed('playlists');
    return true;
  }
  remove(id) {
    const before = this.playlists.length;
    this.playlists = this.playlists.filter((p) => p.id !== id);
    if (this.playlists.length !== before) this._changed('playlists');
  }
  // false when the song is already there
  addSong(id, songId) {
    const p = this.get(id);
    if (!p || p.songs.includes(songId) || p.songs.length >= MAX_SONGS) return false;
    p.songs.push(songId);
    this._changed('playlists');
    return true;
  }
  removeSong(id, songId) {
    const p = this.get(id);
    if (!p || !p.songs.includes(songId)) return;
    p.songs = p.songs.filter((s) => s !== songId);
    this._changed('playlists');
  }
  moveSong(id, from, to) { const p = this.get(id); if (p && move(p.songs, from, to)) this._changed('playlists'); }
  setSimilar(id, sig, songs) {
    const p = this.get(id);
    if (!p) return;
    p.similar = { sig, songs: songs.slice(0, 12) };
    this._changed('playlists');
  }

  // Forget songs that left the library.
  prune(validIds) {
    const ok = (s) => validIds.has(s);
    let dirty = false;
    const q = this.queue.filter(ok);
    if (q.length !== this.queue.length) { this.queue = q; dirty = true; }
    for (const p of this.playlists) {
      const s = p.songs.filter(ok);
      if (s.length !== p.songs.length) { p.songs = s; dirty = true; }
    }
    if (dirty) this._changed('all');
  }
}
