/* ?migrate=<game>#save=<data>: a game's own web page, or Ludo's retired github.io copy, moving the player here.
   The save travels in the link's fragment (never sent to a server). Imported first by app.js, so it is written
   before settings.js and the rest read storage.
   A game with no save here (or the same one) takes the incoming save. One that already has a different save
   here keeps it for now: the incoming one waits in `ludo.incoming` and the player picks after start-up. */
import { GAMES } from './games.js';
import { slotOf, readSlot, writeSlot, same } from './savedata.js';

export const INCOMING = 'ludo.incoming';
export const moved = { n: 0, err: false, waiting: [] };

const m = /[#&]save=([^&]+)/.exec(location.hash);
if (m && new URLSearchParams(location.search).has('migrate')) {
  try {
    const b = atob(decodeURIComponent(m[1]).replace(/-/g, '+').replace(/_/g, '/'));
    const data = JSON.parse(new TextDecoder().decode(Uint8Array.from(b, (c) => c.charCodeAt(0))));
    const bySlot = {};
    for (const [k, v] of Object.entries(data)) {
      if (typeof v !== 'string') continue;
      if (k === 'ludo.settings') { if (!localStorage.getItem(k)) localStorage.setItem(k, v); continue; }
      const id = slotOf(k);
      if (id && id !== 'ludo') (bySlot[id] ||= {})[k] = v;
    }
    const wait = {};
    for (const [id, inc] of Object.entries(bySlot)) {
      const here = readSlot(id, { raw: true });
      if (!Object.keys(here).length || same(here, inc)) writeSlot(id, inc, { raw: true });
      else wait[id] = inc;
      moved.n += Object.keys(inc).length;
    }
    if (Object.keys(wait).length) localStorage.setItem(INCOMING, JSON.stringify(wait));
    moved.waiting = Object.keys(wait).filter((id) => GAMES.some((g) => g.id === id));
  } catch (e) { console.warn('Ludo: save transfer', e); moved.err = true; }
}
