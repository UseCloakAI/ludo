/* Ludo's storage: installs Ludo and games onto the player's disk (Cache Storage) and serves them back
   through sw.js, so everything runs offline. check() only looks; install() downloads a new version and switches
   it in, when the player chooses Install / Update or in the background with Automatic Updates (app.js autoUpdate).

   Each install is pinned: a manifest (ludo.json, written by tools/manifest.py at deploy) lists every file
   with its size and sha256. Files are downloaded into a fresh cache for that version, every hash is checked,
   files that didn't change are copied over from the version already installed, and only when all of them
   are in does the install record switch to the new version. An interrupted download leaves the old version
   untouched and keeps the files it finished (`__partial/<id>` in ludo-meta), so the next try resumes. */
const META = 'ludo-meta', FONTS = 'ludo-fonts';
const SCOPE = new URL('./', document.baseURI);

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
// Packs: parts of a game only some computers need (ludo.json `packs`: { name: [path prefixes] }), such as the
// textures for High graphics. Chromebooks leave them out; a game asks for one by adding it to `ludo.packs`
// ({ id: [names] }), and it's fetched once the player is back in Ludo. The game has to run without them.
const PACKS = 'ludo.packs';
export const leaveOut = (id, m) => {
  if (!m?.packs || !/\bCrOS\b/.test(navigator.userAgent)) return [];
  let asked = []; try { asked = JSON.parse(localStorage.getItem(PACKS))?.[id] || []; } catch {}
  return Object.keys(m.packs).filter((k) => !asked.includes(k));
};
const inPacks = (m, names) => { const pre = names.flatMap((k) => m.packs[k]); return (p) => pre.some((x) => p.startsWith(x)); };
export const missingPack = (id) => { const m = metas[id]; if (!m?.without?.length) return false; const out = leaveOut(id, m); return m.without.some((k) => !out.includes(k)); };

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
    // clear versions nothing points at any more (a download in progress or left half-done is kept, to resume)
    const keep = new Set(Object.entries(metas).filter(([, m]) => m).map(([id, m]) => cacheName(id, m)));
    for (const id of ['ludo', ...ids]) { const r = await mc.match(new URL('__partial/' + id, SCOPE).href); if (r) keep.add((await r.json()).cache); }
    for (const k of await caches.keys()) if (k.startsWith('ludo-') && k !== META && k !== FONTS && !keep.has(k) && !Object.keys(jobs).some((id) => k.startsWith(`ludo-${id}-`))) await caches.delete(k);
    if (reg) await navigator.serviceWorker.ready;
    return !!reg;
  })();
}
// Ludo itself installs on the first visit without asking (that's "downloading Ludo"); after that it changes
// through Automatic Updates or Settings > System > Update Ludo.
export async function ensureShell() {
  if (!supported || metas.ludo || jobs.ludo || !online()) return false;
  const m = await check('ludo');
  if (!m) return false;
  await install('ludo', { quiet: true }).catch((e) => console.warn('Ludo: install', e));
  return true;
}

/* ---------- checking ---------- */
// Each game can be served from more than one of our own hosts (GitHub Pages and a Cloudflare mirror). The
// first host that answers is used, and remembered, so a network that can't reach one still gets the game.
const hosts = { ludo: [SCOPE.href] };
const PREF = 'ludo.hosts';
const pref = (() => { try { return JSON.parse(localStorage.getItem(PREF)) || {}; } catch { return {}; } })();
const prefer = (id, h) => { if (pref[id] === h) return; pref[id] = h; try { localStorage.setItem(PREF, JSON.stringify(pref)); } catch {} };
const order = (id) => { if (betas[id]) return betas[id]; if (gates[id]) return [gates[id].host]; const l = hosts[id] || []; return pref[id] && l.includes(pref[id]) ? [pref[id], ...l.filter((h) => h !== pref[id])] : l; };
export const setBase = (id, url, mirrors = []) => { hosts[id] = [url, ...mirrors.filter((m) => m !== url)]; };
// Beta channel (src/channel.js): this id comes from its beta build, ahead of its hosts and any license gate.
const betas = {};
export const setBeta = (id, url, mirrors = []) => { if (url) betas[id] = [url, ...mirrors.filter((m) => m !== url)]; else delete betas[id]; };
export const hostNames = (id) => [...new Set(order(id).map((h) => new URL(h).hostname))];
// Licensed games come privately from Ludo's servers instead of a public host (src/licenses.js): `manifest()`
// gives the build (with its file list only for the account that owns it), `links(hashes)` signed links.
const gates = {};
export const setGate = (id, g) => { gates[id] = g; };
export const isGated = (id) => !!gates[id];
const checkErr = {};
export async function check(id) {
  if (!online()) return remotes[id] || null;
  let err = null;
  if (gates[id] && !betas[id]) {
    try { remotes[id] = await gates[id].manifest(); } catch (e) { err = e; console.warn(`Ludo: couldn't check ${id}`, e); }
    checkErr[id] = err; emit(id);
    return remotes[id] || null;
  }
  for (const h of order(id)) {
    try {
      const r = await fetch(new URL('ludo.json?t=' + Date.now(), h).href, { cache: 'no-store', signal: AbortSignal.timeout(15000) });
      if (!r.ok) throw Object.assign(new Error('HTTP ' + r.status), { status: r.status });
      remotes[id] = await r.json(); prefer(id, h); err = null; break;
    } catch (e) { err = e; console.warn(`Ludo: couldn't check ${id} on ${new URL(h).hostname}`, e); }
  }
  checkErr[id] = err;
  emit(id);
  return remotes[id] || null;
}

/* ---------- installing ---------- */
// Downloads are built for flaky networks (school wifi, filtering proxies): every request has a stall timeout,
// big files come in ranged chunks so a dropped connection resumes where it stopped, each file is retried with
// backoff across every host, and a half-done install survives a reload. When it still fails, the error names
// the file, the reason and the hosts, so the player (or their IT) knows what to allow.
const PARALLEL = 4;
const CHUNK = 2 << 20;            // files over 2 chunks come in 2 MB ranges
const STALL = 20000;              // no bytes for this long = the connection is stuck
const TRIES = 6;
const partialKey = (id) => new URL('__partial/' + id, SCOPE).href;
const hex = (buf) => [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('');
export const fmtSize = (b) => b >= 1e9 ? (b / 1e9).toFixed(2) + ' GB' : b >= 1e6 ? (b / 1e6).toFixed(b >= 1e8 ? 0 : 1) + ' MB' : Math.max(1, Math.round(b / 1e3)) + ' KB';
const sleep = (ms, signal) => new Promise((ok, no) => { const t = setTimeout(ok, ms); signal.addEventListener('abort', () => (clearTimeout(t), no(new Error('cancelled'))), { once: true }); });
const fail = (kind, extra) => Object.assign(new Error(kind), { kind, ...extra });

// One request for bytes [start, end) of a file. Calls take(bytes) as they arrive; throws on a stall.
async function fetchPart(url, start, end, size, signal, take) {
  const ab = new AbortController(), stop = () => ab.abort();
  signal.addEventListener('abort', stop, { once: true });
  let stalled = false, timer;
  const arm = () => { clearTimeout(timer); timer = setTimeout(() => { stalled = true; ab.abort(); }, STALL); };
  const ranged = start > 0 || end < size;
  try {
    arm();
    const res = await fetch(url, { cache: 'no-store', signal: ab.signal, headers: ranged ? { Range: `bytes=${start}-${end - 1}` } : {} });
    if (!res.ok) throw fail('http', { status: res.status });
    const whole = res.status !== 206;              // a host or proxy that ignores Range sends the whole file
    if (ranged && !whole && !/^bytes \d/.test(res.headers.get('Content-Range') || 'bytes 0')) throw fail('altered');
    const rd = res.body.getReader(), type = res.headers.get('Content-Type') || '';
    take(null, whole, type);
    let n = 0;
    for (;;) { const { done, value } = await rd.read(); if (done) break; arm(); n += value.length; take(value); }
    // a whole response that ends early and cleanly is something else standing in for the file (a filter's page)
    if (whole && n < size && /html/i.test(type)) throw fail('altered', { html: true });
  } catch (e) {
    if (signal.aborted) throw new Error('cancelled');
    if (stalled) throw fail('stall');
    throw e.kind ? e : fail('net', { cause: e });
  } finally { clearTimeout(timer); signal.removeEventListener('abort', stop); ab.abort(); }
}

// Fetch one file with retries across hosts; resumes from the bytes already in hand. Returns a verified Blob.
async function getFile(id, p, size, hash, jb, signal) {
  const path = p.split('/').map(encodeURIComponent).join('/') + '?h=' + hash.slice(0, 12) + '&d=2';
  const gate = betas[id] ? null : gates[id];  // ?h= skips stale CDN copies; d=2: this downloader retries itself (sw.js)
  let parts = [], got = 0, type = '', last = null;
  const errs = {};                                   // per host: the player hears about the host we actually use, not a dead mirror
  const reset = () => { jb.done -= got; parts = []; got = 0; };
  for (let a = 0; a < TRIES; a++) {
    const list = order(id), host = list[a % list.length];
    try {
      while (got < size) {
        const end = size > CHUNK * 2 ? Math.min(size, got + CHUNK) : size;
        const before = got;
        const url = gate ? await jb.link(hash) : new URL(path, host).href;
        await fetchPart(url, got, end, size, signal, (v, whole, ct) => {
          if (!v) { if (whole && got) reset(); if (ct) type = ct; return; }
          if (got + v.length > size) throw fail('altered');
          parts.push(v); got += v.length; jb.done += v.length; jb.tick();
        });
        if (got === before) throw fail('short');
      }
      const blob = new Blob(parts);
      if (gate) type = mime(p) || type;              // private blobs are stored by hash, without their file type
      if (hex(await crypto.subtle.digest('SHA-256', await blob.arrayBuffer())) === hash) { jb.retry = false; prefer(id, host); return { blob, type }; }
      reset(); throw fail('altered', { html: /html/i.test(type) && !/\.html?$/.test(p) });
    } catch (e) {
      if (e.message === 'cancelled' || e.kind === 'license') throw e;
      if (e.kind === 'altered' && got) reset();      // what came in isn't the file: start it over
      last = errs[host] = { ...e, kind: e.kind || 'net', host: new URL(host).hostname };
      if (gate && e.kind === 'http' && [400, 401, 403].includes(e.status)) jb.links = null;   // the link ran out: sign again
      // missing everywhere, or a block page from every host: no point retrying
      if (a >= list.length - 1 && (e.kind === 'http' && e.status === 404 || e.html)) break;
    }
    jb.retry = true; jb.tick(true);
    await sleep(Math.min(16000, 1000 * 2 ** a) * (0.75 + Math.random() / 2), signal);
  }
  last = errs[order(id)[0]] || last;
  throw Object.assign(fail(last.kind), last, { file: p });
}

// What went wrong, in words for the player: { title, text }.
export function describe(id, e) {
  const names = hostNames(id).join(' and ');
  const allow = `If you’re on a school or work network, it may be blocking this. Ask IT to allow ${names}.`;
  const f = e.file ? `“${e.file.split('/').pop()}”` : 'A file';
  if (e.kind === 'space' || /quota/i.test(e.name + e.message)) return { title: 'Not enough space', text: `This needs ${e.need ? fmtSize(e.need) : 'more space'} free on this computer. Delete something in Settings › Storage and try again.` };
  if (e.message === 'license' || e.kind === 'license') return { title: 'Get it first', text: e.text || 'This game is only delivered to accounts that have it. Sign in and press Get in the Store.' };
  if (e.message === 'unavailable') return { title: 'Couldn’t reach the download server', text: `Ludo couldn’t connect to ${names}. ${allow}` };
  const why = {
    stall: 'the connection stopped sending data',
    net: `the connection to ${e.host || names} was cut off or refused`,
    short: 'the download kept ending early',
    altered: e.html ? 'a web page came back instead of the file (often a network filter’s block page)' : 'it arrived damaged or changed on the way',
    http: e.status === 404 ? 'it’s missing on the server (the game may be mid-update, try again in a few minutes)'
      : [401, 403, 407, 451].includes(e.status) ? `the network refused it (HTTP ${e.status})` : `the server answered HTTP ${e.status}`,
  }[e.kind] || e.message;
  const blocked = e.kind !== 'http' || e.status !== 404;
  return { title: 'Download didn’t finish', text: `${f} couldn’t download: ${why}. Everything else is saved, so trying again picks up where it stopped.${blocked ? ' ' + allow : ''}` };
}

const MIME = { html: 'text/html', js: 'text/javascript', mjs: 'text/javascript', css: 'text/css', json: 'application/json', svg: 'image/svg+xml',
  png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', webp: 'image/webp', gif: 'image/gif', ico: 'image/x-icon', mp4: 'video/mp4', webm: 'video/webm',
  mp3: 'audio/mpeg', ogg: 'audio/ogg', wav: 'audio/wav', m4a: 'audio/mp4', woff: 'font/woff', woff2: 'font/woff2', ttf: 'font/ttf', otf: 'font/otf',
  glb: 'model/gltf-binary', gltf: 'model/gltf+json', bin: 'application/octet-stream', txt: 'text/plain', wasm: 'application/wasm' };
const mime = (p) => MIME[(p.split('.').pop() || '').toLowerCase()];

export async function install(id, { quiet } = {}) {
  if (jobs[id]) return;
  const m = remotes[id] || await check(id);
  if (!m) throw new Error('unavailable');
  if (gates[id] && !betas[id] && !m.files) throw new Error('license');
  if (metas[id] && metas[id].version === m.version && !missingPack(id)) return;
  if (!online()) throw new Error('offline');
  const mc = await caches.open(META);
  const old = metas[id], oldCache = old && await caches.open(cacheName(id, old));
  const name = newCache(id, m);
  // a half-done download of another build is dropped; one of this build carries on
  const part = await mc.match(partialKey(id)).then((r) => r && r.json()).catch(() => null);
  if (part && part.cache !== name) await caches.delete(part.cache);
  await mc.put(partialKey(id), new Response(JSON.stringify({ cache: name }), { headers: { 'Content-Type': 'application/json' } }));
  const c = await caches.open(name);
  const without = leaveOut(id, m), skip = inPacks(m, without);
  const entries = Object.entries(m.files).filter(([p]) => !skip(p));
  const ab = new AbortController();
  let last = 0;
  const jb = jobs[id] = { done: 0, total: 0, phase: 'download', retry: false, abort: () => ab.abort('cancel'), quiet,
    links: null, linksAt: 0,
    // signed links for a private game, asked for in one go and again when they're close to running out
    link: async (h) => {
      if (!jb.links || performance.now() - jb.linksAt > 5 * 3600e3) { jb.linksAt = performance.now(); jb.links = jb.linking ||= gates[id].links(todo.map((t) => t[2])).finally(() => { jb.linking = null; }); }
      let map;
      try { map = await jb.links; } catch (e) {
        jb.links = null;
        throw /license|doesn’t have|sign in/i.test(e.message) ? fail('license', { text: e.message }) : fail('net', { cause: e });
      }
      const l = map[h];
      if (!l) throw fail('http', { status: 403 });
      return l;
    },
    tick: (now) => { const t = performance.now(); if (now || t - last > 120) { last = t; emit(id); } } };
  const pre = prefix(id);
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
    const est = navigator.storage?.estimate ? await navigator.storage.estimate().catch(() => ({})) : {};
    if (est.quota && est.quota - est.usage < jb.total * 1.05) throw fail('space', { need: jb.total });
    todo.sort((a, b) => b[1] - a[1]);                // big files first, so the tail isn't one long file
    let i = 0;
    const worker = async () => {
      while (i < todo.length && !ab.signal.aborted) {
        const [p, size, hash] = todo[i++];
        const { blob, type } = await getFile(id, p, size, hash, jb, ab.signal);
        await c.put(pre + p, new Response(blob, { headers: { 'Content-Type': type || 'application/octet-stream', 'Content-Length': String(blob.size) } }))
          .catch((e) => { throw /quota/i.test(e.name + e.message) ? fail('space', { need: jb.total - jb.done }) : e; });
      }
    };
    await Promise.all(Array.from({ length: PARALLEL }, worker));
    // switch: write the install record, tell the service worker, drop the old version
    jb.phase = 'finish'; emit(id);
    const rec = { ...m, cache: name };
    if (without.length) { rec.without = without; rec.size = entries.reduce((n, [, f]) => n + f[0], 0); }
    await mc.put(metaKey(id), new Response(JSON.stringify(rec), { headers: { 'Content-Type': 'application/json' } }));
    await mc.delete(partialKey(id));
    metas[id] = rec;
    navigator.serviceWorker.controller?.postMessage({ type: 'meta-changed' });
    (await navigator.serviceWorker.getRegistration())?.active?.postMessage({ type: 'meta-changed' });
    if (old && cacheName(id, old) !== name) await caches.delete(cacheName(id, old));
  } catch (e) {
    const cancelled = ab.signal.reason === 'cancel';
    ab.abort();                                    // stop the other downloads
    if (cancelled) { if (!old || cacheName(id, old) !== name) await caches.delete(name);   // adding a pack writes into the installed version: keep that
      await mc.delete(partialKey(id)); e = new Error('cancelled'); }
    throw e;                                       // otherwise the finished files stay, and the next try resumes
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

export async function usage() {
  const est = navigator.storage?.estimate ? await navigator.storage.estimate() : {};
  return { used: est.usage || 0, quota: est.quota || 0 };
}
