/* Ludo's storage: installs Ludo and games onto the player's disk (Cache Storage) and serves them back
   through sw.js, so everything runs offline. Updates are never automatic: check() only looks, and a new
   version is downloaded and switched in only when the player chooses Install / Update.

   Each install is pinned: a manifest (ludo.json, written by tools/manifest.py at deploy) lists every file
   with its size and sha256. Files are downloaded into a fresh cache for that version, every hash is checked,
   files that didn't change are copied over from the version already installed, and only when all of them
   are in does the install record switch to the new version. An interrupted download leaves the old version
   untouched; its half-filled cache is cleared on the next start. */
const META = 'ludo-meta', FONTS = 'ludo-fonts';
const SCOPE = new URL('./', document.baseURI);
const PARALLEL = 6;

export const supported = 'serviceWorker' in navigator && 'caches' in window && window.isSecureContext && !!crypto.subtle;

const metas = {};      // id -> installed manifest (or null)
const remotes = {};    // id -> latest manifest seen online
const jobs = {};       // id -> { done, total, phase, abort }
const subs = new Set();
const emit = (id) => subs.forEach((f) => f(id));
export const onChange = (f) => (subs.add(f), () => subs.delete(f));

const prefix = (id) => id === 'ludo' ? SCOPE.href : new URL(`installed/${id}/`, SCOPE).href;
// One cache per installed build. The name is kept in the install record (`cache`); records written before
// that field existed used the version alone.
const cacheName = (id, m) => m.cache || `ludo-${id}-${m.version}`;
const newCache = (id, m) => `ludo-${id}-${m.version}${m.build ? '+' + m.build : ''}`;
const metaKey = (id) => new URL('__meta/' + id, SCOPE).href;
export const localUrl = (id) => new URL(`installed/${id}/`, SCOPE).href;

export const installed = (id) => metas[id] || null;
export const remote = (id) => remotes[id] || null;
export const job = (id) => jobs[id] || null;
// Updates are offered by release version (0.1.0-alpha -> 0.2.0-alpha), never by build: work merged between
// releases doesn't show up as an update until it ships in one.
export const hasUpdate = (id) => !!(metas[id] && remotes[id] && remotes[id].version !== metas[id].version);
export const online = () => navigator.onLine;

/* ---------- start-up ---------- */
let ready = null;
export function init(ids) {
  if (!supported) return (ready = Promise.resolve(false));
  return ready ||= (async () => {
    const reg = await navigator.serviceWorker.register(new URL('sw.js', SCOPE).href, { scope: SCOPE.href }).catch((e) => (console.warn('Ludo: service worker', e), null));
    const mc = await caches.open(META);
    for (const id of ['ludo', ...ids]) {
      const r = await mc.match(metaKey(id));
      metas[id] = r ? await r.json() : null;
    }
    // clear half-finished downloads and versions nothing points at any more
    const keep = new Set(Object.entries(metas).filter(([, m]) => m).map(([id, m]) => cacheName(id, m)));
    for (const k of await caches.keys()) if (k.startsWith('ludo-') && k !== META && k !== FONTS && !keep.has(k) && !Object.keys(jobs).some((id) => k.startsWith(`ludo-${id}-`))) await caches.delete(k);
    if (reg) await navigator.serviceWorker.ready;
    return !!reg;
  })();
}
// Ludo itself installs on the first visit without asking (that's "downloading Ludo"); after that it only
// changes through Settings > System > Update Ludo.
export async function ensureShell() {
  if (!supported || metas.ludo || jobs.ludo || !online()) return false;
  const m = await check('ludo');
  if (!m) return false;
  await install('ludo', { quiet: true }).catch((e) => console.warn('Ludo: install', e));
  return true;
}

/* ---------- checking ---------- */
const bases = { ludo: SCOPE.href };
export const setBase = (id, url) => { bases[id] = url; };
export async function check(id) {
  if (!online()) return remotes[id] || null;
  try {
    const r = await fetch(new URL('ludo.json?t=' + Date.now(), bases[id]).href, { cache: 'no-store' });
    if (!r.ok) throw new Error(r.status);
    remotes[id] = await r.json();
  } catch (e) { console.warn(`Ludo: couldn't check ${id}`, e); }
  emit(id);
  return remotes[id] || null;
}

/* ---------- installing ---------- */
const hex = (buf) => [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('');
export const fmtSize = (b) => b >= 1e9 ? (b / 1e9).toFixed(2) + ' GB' : b >= 1e6 ? (b / 1e6).toFixed(b >= 1e8 ? 0 : 1) + ' MB' : Math.max(1, Math.round(b / 1e3)) + ' KB';

export async function install(id, { quiet } = {}) {
  if (jobs[id]) return;
  const m = remotes[id] || await check(id);
  if (!m) throw new Error('unavailable');
  if (metas[id] && metas[id].version === m.version) return;
  if (!online()) throw new Error('offline');
  const old = metas[id], oldCache = old && await caches.open(cacheName(id, old));
  const name = newCache(id, m), c = await caches.open(name);
  const entries = Object.entries(m.files);
  const ab = new AbortController();
  const jb = jobs[id] = { done: 0, total: 0, phase: 'download', abort: () => ab.abort(), quiet };
  const pre = prefix(id), base = bases[id];
  // only what changed is downloaded
  const todo = [];
  for (const [p, [size, hash]] of entries) {
    const key = pre + p;
    if (await c.match(key)) continue;                                                   // resumed
    if (old && old.files[p] && old.files[p][1] === hash) { const r = await oldCache.match(pre + p); if (r) { await c.put(key, r); continue; } }
    todo.push([p, size, hash]); jb.total += size;
  }
  emit(id);
  if (!quiet && navigator.storage?.persist) navigator.storage.persist().catch(() => {});
  try {
    let i = 0, tick = 0;
    const worker = async () => {
      while (i < todo.length) {
        const [p, size, hash] = todo[i++];
        // the hash in the query gets a fresh copy past any CDN cache still holding the old file
        const res = await fetch(new URL(p.split('/').map(encodeURIComponent).join('/') + '?h=' + hash.slice(0, 12), base).href, { cache: 'no-store', signal: ab.signal });
        if (!res.ok) throw new Error(`${p}: HTTP ${res.status}`);
        const rd = res.body.getReader(), parts = [];
        let got = 0;
        for (;;) {
          const { done, value } = await rd.read(); if (done) break;
          parts.push(value); got += value.length; jb.done += value.length;
          const t = performance.now(); if (t - tick > 120) { tick = t; emit(id); }
        }
        const blob = new Blob(parts);
        if (hex(await crypto.subtle.digest('SHA-256', await blob.arrayBuffer())) !== hash) throw new Error(`${p} didn't match its checksum (the update may have changed mid-download)`);
        jb.done += size - got;
        await c.put(pre + p, new Response(blob, { headers: { 'Content-Type': res.headers.get('Content-Type') || 'application/octet-stream', 'Content-Length': String(blob.size) } }));
      }
    };
    await Promise.all(Array.from({ length: PARALLEL }, worker));
    if (id === 'ludo') await cacheFonts();
    // switch: write the install record, tell the service worker, drop the old version
    jb.phase = 'finish'; emit(id);
    await (await caches.open(META)).put(metaKey(id), new Response(JSON.stringify({ ...m, cache: name }), { headers: { 'Content-Type': 'application/json' } }));
    metas[id] = { ...m, cache: name };
    navigator.serviceWorker.controller?.postMessage({ type: 'meta-changed' });
    (await navigator.serviceWorker.getRegistration())?.active?.postMessage({ type: 'meta-changed' });
    if (old && cacheName(id, old) !== name) await caches.delete(cacheName(id, old));
  } catch (e) {
    const cancelled = ab.signal.aborted;
    ab.abort();                                    // stop the other downloads
    if (cancelled) { await caches.delete(name); e = new Error('cancelled'); }
    throw e;
  } finally {
    delete jobs[id]; emit(id);
  }
}
export function cancel(id) { jobs[id]?.abort(); }

export async function remove(id) {
  const m = metas[id]; if (!m) return;
  await (await caches.open(META)).delete(metaKey(id));
  metas[id] = null;
  navigator.serviceWorker.controller?.postMessage({ type: 'meta-changed' });
  (await navigator.serviceWorker.getRegistration())?.active?.postMessage({ type: 'meta-changed' });
  for (const k of await caches.keys()) if (k.startsWith(`ludo-${id}-`)) await caches.delete(k);
  emit(id);
}

// Ludo's fonts come from Google Fonts: keep a copy so the interface looks the same offline.
async function cacheFonts() {
  const link = document.querySelector('link[href*="fonts.googleapis.com/css"]'); if (!link) return;
  try {
    const c = await caches.open(FONTS);
    const css = await fetch(link.href); await c.put(link.href, css.clone());
    const urls = [...(await css.text()).matchAll(/url\((https:[^)]+)\)/g)].map((x) => x[1]);
    await Promise.all(urls.map(async (u) => { if (!(await c.match(u))) { const r = await fetch(u, { mode: 'cors' }); if (r.ok) await c.put(u, r); } }));
  } catch (e) { console.warn('Ludo: fonts not cached', e); }
}

export async function usage() {
  const est = navigator.storage?.estimate ? await navigator.storage.estimate() : {};
  return { used: est.usage || 0, quota: est.quota || 0 };
}
