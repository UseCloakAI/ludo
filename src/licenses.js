/* Game licenses: which games need one, and which this account holds. A game listed in the Store's `products`
   (account fn, store.ts) is delivered privately: only an account with its license gets the build, through
   short-lived signed links for exactly the files it downloads (disk.js `setGate`). Free games add the license
   with "Get". Until a game's first private build is up (`available`), it keeps installing from its public host.
   The last answer is kept per account in localStorage, so licensed games still play offline. */
import { call, account, SUPABASE } from './account.js';
import * as disk from './disk.js';
import { isBeta } from './channel.js';
import { GAMES } from './games.js';

const LS = 'ludo.licenses';
const read = () => { try { return JSON.parse(localStorage.getItem(LS)) || {}; } catch { return {}; } };
let st = read();            // { uid, products: { id: {...} }, owned: [ids] }
const uid = () => (account.signedIn && account.profile.id) || null;
const keep = () => { try { localStorage.setItem(LS, JSON.stringify(st)); } catch {} };
const subs = new Set();
export const onChange = (f) => subs.add(f);
const changed = () => subs.forEach((f) => f());

// a private game: listed, and its first private build is up
export const gated = (id) => !!st.products?.[id]?.available;
export const product = (id) => st.products?.[id] || null;
export const owns = (id) => !gated(id) || (!!uid() && st.uid === uid() && (st.owned || []).includes(id));
export const price = (id) => { const p = product(id); return !p || !p.price_cents ? 'Free' : (p.price_cents / 100).toLocaleString(undefined, { style: 'currency', currency: p.currency || 'usd' }); };

export async function load() {
  try {
    const r = await call('catalog', {}, !!uid());
    st = { uid: uid(), products: Object.fromEntries(r.games.map((g) => [g.game_id, g])), owned: r.owned || [] };
    keep(); gates(); changed();
  } catch (e) { console.warn('Ludo: licenses', e); gates(); }
}
// "Get": add a free game's license to this account
export async function get(id) {
  const r = await call('license-get', { game: id }, true);
  st = { ...st, uid: uid(), owned: r.owned || [] }; keep(); changed();
}

// Private delivery for disk.js: the full manifest for owners (the Store's summary for everyone else, which
// has no file list and can't be installed), and signed links for the files a download needs. On the Beta
// channel, a game with `beta: { private: true }` always comes this way, from its beta build (testers only).
const privBeta = (id) => isBeta() && !!GAMES.find((g) => g.id === id)?.beta?.private;
export function gates() {
  const ids = new Set([...Object.keys(st.products || {}), ...GAMES.filter((g) => g.beta?.private).map((g) => g.id)]);
  for (const id of ids) {
    const beta = privBeta(id);
    if (!gated(id) && !beta) { disk.setGate(id, null); continue; }
    const ch = beta ? { channel: 'beta' } : {};
    disk.setGate(id, {
      host: SUPABASE.url + '/',
      manifest: async () => {
        if (!beta && !owns(id)) { const p = product(id); return p.version ? { id, version: p.version, build: p.build, size: p.size, release: p.release, history: p.history } : null; }
        return (await call('deliver', { game: id, ...ch }, true)).manifest;
      },
      links: async (hashes) => {
        const out = {};
        for (let i = 0; i < hashes.length; i += 400) Object.assign(out, (await call('deliver', { game: id, sign: hashes.slice(i, i + 400), ...ch }, true)).links);
        return out;
      },
    });
  }
}
gates();
// a different account (or none): what it owns is unknown until asked
let lastUid = uid();
account.onChange(() => { if (uid() === lastUid) return; lastUid = uid(); changed(); if (navigator.onLine) load(); });
