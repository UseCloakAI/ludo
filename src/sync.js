/* Cloud saves: a signed-in player's saves follow them to any computer and any address Ludo runs on.
   Each slot (savedata.js) is one row in the cloud with a revision number. This computer remembers, per account,
   the revision and fingerprint it last agreed with the cloud on, so on every sync it knows who changed:
   - only the cloud: take the cloud's copy; only this computer: upload it (against the revision it started from)
   - both (played offline on two computers, or first sign-in here with a different save): the player picks
   Uploads happen a little after the game writes, when a game closes, and when the tab is hidden. Downloads
   happen at start-up, sign-in, and just before Play. Nothing runs per frame; guests never sync.
   The library slot is different: it's the set of games this account has installed anywhere, merged, never
   picked between, so a new computer can offer them. */
import { account, call } from './account.js';
import { GAMES } from './games.js';
import { SLOTS, slotOf, readSlot, writeSlot, hash, same, empty } from './savedata.js';
import { INCOMING } from './migrate.js';

const ST = 'ludo.sync', BACKUP = 'ludo.sync.backup', LIB = 'library';
const DEBOUNCE = 20e3, PLAY_WAIT = 4000;
const load = (k, d) => { try { return JSON.parse(localStorage.getItem(k)) || d; } catch (e) { return d; } };
const keep = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) {} };
const title = (id) => id === 'ludo' ? 'Ludo’s settings' : (GAMES.find((g) => g.id === id) || { title: id }).title.replace(/\s*\(Alpha\)$/, '');
function device() {
  const ua = navigator.userAgent;
  const os = /CrOS/.test(ua) ? 'a Chromebook' : /Android/.test(ua) ? 'an Android device' : /iPhone|iPad/.test(ua) ? 'an iPhone or iPad' : /Mac/.test(ua) ? 'a Mac' : /Windows/.test(ua) ? 'a Windows PC' : /Linux/.test(ua) ? 'a Linux PC' : 'another computer';
  return `${os} (${location.host})`;
}
const when = (t) => new Date(t).toLocaleString([], { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });

export function createSync({ dialog, notify, busy, applied, installed, offer }) {
  let st = load(ST, {});
  const me = () => account.signedIn && account.profile && account.profile.id;
  const mine = () => {
    const u = me(); if (!u) return null;
    if (st.user !== u) { st = { user: u, slots: {} }; keep(ST, st); }   // another account: start fresh
    return st;
  };
  const mark = (id, rev, data) => { st.slots[id] = { rev, h: hash(data) }; keep(ST, st); };
  const dirty = (id, data) => { const k = st.slots[id]; return k ? k.h !== hash(data) : !empty(data); };

  async function push(id, data, base, opts) {
    const r = await call('save', { slot: id, data, base, force: base == null, device: device() }, true, opts);
    if (r.conflict) return r.save;   // the cloud moved on: caller decides
    mark(id, r.rev, data); return null;
  }
  function take(id, cloud) {
    writeSlot(id, cloud.data); mark(id, cloud.rev, readSlot(id)); applied(id);
  }

  /* ---------- conflicts: one dialog at a time ---------- */
  const asks = [];
  let asking = false;
  function ask(id, cloud) {
    if (asks.some((a) => a.id === id)) return;
    asks.push({ id, cloud }); if (!asking) next();
  }
  function next() {
    const a = asks.shift(); asking = !!a; if (!a) return;
    if (a.run) return a.run();
    const { id, cloud } = a, n = title(id);
    dialog({ title: `Which ${n} save do you want?`,
      text: `This computer and your cloud save have different progress. The cloud copy was saved ${when(cloud.updated_at)} on ${cloud.device || 'another computer'}. The one you don’t pick is kept as a backup.`,
      buttons: [
        { label: 'Use Cloud Save', run: () => { keep(BACKUP + '.' + id, { at: Date.now(), data: readSlot(id, { raw: true }) }); take(id, cloud); next(); } },
        { label: 'Keep This Computer’s', run: async () => { try { await push(id, readSlot(id), null); } catch (e) { console.warn('Ludo: sync', e); } next(); } },
      ] });
  }

  /* ---------- the library: games this account has installed anywhere ---------- */
  function library(row) {
    const here = Object.fromEntries(installed().map((id) => [id, 1]));
    const cloud = (row && row.data) || {};
    const seen = st.libSeen;
    st.libSeen = 1; keep(ST, st);
    const missing = Object.keys(cloud).filter((id) => !here[id] && GAMES.some((g) => g.id === id));
    if (!seen && missing.length) offer(missing);   // first sync on this computer: offer what they had elsewhere
    const all = { ...cloud, ...here };
    if (Object.keys(all).length !== Object.keys(cloud).length) push(LIB, all, row ? row.rev : 0).catch(() => {});
  }

  /* ---------- sync ---------- */
  let running = null;
  // Every slot (or `only`). ask: put a conflict in front of the player now; otherwise it waits for the next one.
  function syncAll({ ask: asking = true, only } = {}) {
    if (!mine() || !navigator.onLine) return Promise.resolve();
    return running ||= (async () => {
      const ids = only ? [only] : SLOTS;
      const have = Object.fromEntries(ids.map((id) => [id, (st.slots[id] || {}).rev ?? -1]));
      if (!only) have[LIB] = -1;
      const { saves = [] } = await call('saves', { have, only: only ? [only] : null }, true);
      const rows = Object.fromEntries(saves.map((r) => [r.slot, r]));
      for (const id of ids) {
        if (busy(id)) continue;
        const here = readSlot(id), known = st.slots[id], cloud = rows[id];
        if (!cloud) { if (!empty(here)) { const c = await push(id, here, 0); if (c) asking && ask(id, c); } continue; }
        if (known && cloud.rev === known.rev) { if (dirty(id, here)) { const c = await push(id, here, known.rev); if (c) asking && ask(id, c); } continue; }
        if (!cloud.data) continue;   // shouldn't happen: the server sends data when the revision differs
        if (same(here, cloud.data)) { mark(id, cloud.rev, here); continue; }
        if (empty(here) || !dirty(id, here)) { take(id, cloud); continue; }
        if (asking) ask(id, cloud);
      }
      if (!only) library(rows[LIB]);
    })().catch((e) => console.warn('Ludo: sync', e)).finally(() => { running = null; });
  }

  // Just before Play: bring down a newer cloud save (never waits more than a few seconds; offline plays local)
  function beforePlay(id) {
    if (!mine() || !SLOTS.includes(id)) return Promise.resolve();
    return Promise.race([(running || Promise.resolve()).then(() => syncAll({ ask: false, only: id })), new Promise((r) => setTimeout(r, PLAY_WAIT))]);
  }

  // Something changed locally: upload it a little later (batches a game's autosaves)
  const timers = {};
  function touch(id) {
    if (!id || !me()) return;
    clearTimeout(timers[id]);
    timers[id] = setTimeout(() => { delete timers[id]; upload(id); }, DEBOUNCE);
  }
  async function upload(id, opts) {
    if (!mine() || !navigator.onLine) return;
    const here = readSlot(id);
    if (!dirty(id, here)) return;
    const k = st.slots[id];
    try { await push(id, here, k ? k.rev : 0, opts); } catch (e) { console.warn('Ludo: sync', e); }   // a conflict waits for the next full sync
  }
  // Now, for every slot with changes (closing a game, the tab going away)
  function flush(opts) { for (const id of SLOTS) { clearTimeout(timers[id]); delete timers[id]; upload(id, opts); } }

  // A save that came over from another address while this one already had a different save
  function incoming() {
    const wait = load(INCOMING, null); if (!wait) return;
    localStorage.removeItem(INCOMING);
    for (const [id, data] of Object.entries(wait)) {
      const n = title(id);
      const run = () => dialog({ title: `Which ${n} save do you want?`,
        text: `Your save from Ludo’s old address is different from the one already here. The one you don’t pick is kept as a backup.`,
        buttons: [
          { label: 'Use the Old Address’s Save', run: () => { keep(BACKUP + '.' + id, { at: Date.now(), data: readSlot(id, { raw: true }) }); writeSlot(id, data, { raw: true }); applied(id); touch(id); next(); } },
          { label: 'Keep This One', run: () => { keep(BACKUP + '.' + id, { at: Date.now(), data }); next(); } },
        ] });
      asks.push({ id, run });
    }
    if (!asking) next();
  }
  addEventListener('storage', (e) => { if (e.key && e.storageArea === localStorage) touch(slotOf(e.key)); });   // the game's frame writing its save
  addEventListener('ludo-save', (e) => touch(e.detail));   // Ludo's own settings
  addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') flush({ keepalive: true }); });
  return { syncAll, beforePlay, touch, flush, incoming };
}
