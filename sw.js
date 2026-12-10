/* Ludo's service worker: serves Ludo and every installed game from the player's disk.

   Ludo itself and each game are installed as a pinned version: one Cache Storage cache per build
   ("ludo-<id>-<version>+<build>", named in the install record), filled and checked file by file by src/disk.js, then switched in by writing a
   small record to "ludo-meta". Nothing here ever downloads an update: a new version only arrives when the
   player installs it from Ludo (Settings > System, or a game's Update button). So once installed, Ludo and
   its games open with no network at all.

     <scope>/                      Ludo, from its installed version (the network until it's installed)
     <scope>/installed/<id>/...    a game, from its installed version (404 if it isn't installed)
     <scope>/api/...               always the network (Cloak gateway, app backends)
     <scope>/ludo.json, sw.js      always the network (update checks, and downloads, which carry ?h=)
   Downloads from Ludo 0.3.0 and older (?h= without d=2) had no timeout or retry, so one dropped connection
   failed the whole update. sw.js is always fresh, so it retries those here until the file's hash matches.
     fonts.googleapis / gstatic    cache first, filled the first time they load */
const META = 'ludo-meta', FONTS = 'ludo-fonts';
const SCOPE = new URL(self.registration.scope);
const FONT_HOSTS = ['fonts.googleapis.com', 'fonts.gstatic.com'];

self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (e) => e.waitUntil(self.clients.claim()));

// Installed versions, read from ludo-meta; the page tells us when one changes. A lookup that started
// before a change is thrown away, and "not installed" is never remembered (it changes on first install).
let metas = {}, gen = 0;
async function meta(id) {
  if (metas[id]) return metas[id];
  const g = gen;
  const r = await (await caches.open(META)).match(new URL('__meta/' + id, SCOPE).href);
  const m = r ? await r.json() : null;
  if (m && g === gen) metas[id] = m;
  return m;
}
self.addEventListener('message', (e) => { if (e.data && e.data.type === 'meta-changed') { metas = {}; gen++; } });

self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (FONT_HOSTS.includes(url.hostname)) return e.respondWith(font(req));
  if (url.origin !== SCOPE.origin || !url.pathname.startsWith(SCOPE.pathname)) return;
  const rel = url.pathname.slice(SCOPE.pathname.length);
  if (rel === 'sw.js' || rel === 'ludo.json' || rel.startsWith('api/')) return;   // /api is always the network
  if (url.searchParams.has('h')) {                                  // ?h= is an install download
    if (!url.searchParams.has('d') && !req.headers.get('range')) e.respondWith(oldDownload(req, url.searchParams.get('h')));
    return;
  }
  e.respondWith(serve(req, url, rel, e));
});

// ?dev (testing unreleased work on the live site): Ludo's own files come from the network, not the
// installed version, so drafts and fresh merges show without a release. The page and everything it loads.
// Not on the Beta channel (src/channel.js): there the installed beta build is what ?dev should show.
async function dev(url, e) {
  if ((await meta('ludo').catch(() => null))?.channel === 'beta') return false;   // Beta channel: keep the beta build
  if (url.searchParams.has('dev')) return true;
  const c = e.clientId && await self.clients.get(e.clientId).catch(() => null);
  return !!c && new URL(c.url).searchParams.has('dev');
}

async function serve(req, url, rel, e) {
  const game = rel.match(/^installed\/([^/]+)\//);
  const id = game ? game[1] : 'ludo';
  if (!game && await dev(url, e)) try { return await fetch(req, { cache: 'no-cache' }); } catch {}   // offline: the installed version
  let key = url.origin + url.pathname;           // the query (?v=...) never matters: versions are pinned
  if (key.endsWith('/')) key += 'index.html';
  const m = await meta(id).catch(() => null);
  if (m) {
    const hit = await caches.open(m.cache || `ludo-${id}-${m.version}`).then((c) => c.match(key));
    if (hit) return ranged(req, hit);
  }
  if (game) return new Response(`${id} isn't installed. Download it from the Ludo Store.`, { status: 404, headers: { 'Content-Type': 'text/plain' } });
  return fetch(req);                              // Ludo not installed yet (first visit), or a file outside it
}

// Video and audio elements ask for byte ranges; answer them from the stored file.
async function ranged(req, res) {
  const range = req.headers.get('range');
  if (!range) return res;
  const blob = await res.blob(), size = blob.size;
  const m = /bytes=(\d*)-(\d*)/.exec(range);
  if (!m) return new Response(blob, { headers: res.headers });
  let start = m[1] ? +m[1] : Math.max(0, size - +m[2]);
  let end = m[1] && m[2] ? Math.min(+m[2], size - 1) : size - 1;
  if (start >= size) return new Response(null, { status: 416, headers: { 'Content-Range': `bytes */${size}` } });
  const part = blob.slice(start, end + 1);
  return new Response(part, { status: 206, headers: {
    'Content-Type': res.headers.get('Content-Type') || 'application/octet-stream',
    'Content-Range': `bytes ${start}-${end}/${size}`, 'Content-Length': String(part.size), 'Accept-Ranges': 'bytes' } });
}

// For an old downloader: fetch the whole file with a timeout, retry with backoff, and hand it over only once
// its sha256 starts with the ?h= prefix. After the last try, pass the network's answer through as before.
async function oldDownload(req, h) {
  const hex = (b) => [...new Uint8Array(b)].map((x) => x.toString(16).padStart(2, '0')).join('');
  let res;
  for (let a = 0; a < 6; a++) {
    if (a) await new Promise((r) => setTimeout(r, Math.min(16000, 1000 * 2 ** a)));
    try {
      res = await fetch(req.url, { cache: 'no-store', signal: AbortSignal.timeout(90000) });
      if (!res.ok) { if (res.status === 404) return res; continue; }
      const buf = await res.arrayBuffer();
      if (hex(await crypto.subtle.digest('SHA-256', buf)).startsWith(h))
        return new Response(buf, { headers: { 'Content-Type': res.headers.get('Content-Type') || 'application/octet-stream' } });
    } catch { res = null; }
  }
  return res && !res.bodyUsed ? res : fetch(req.url, { cache: 'no-store' });
}

async function font(req) {
  const c = await caches.open(FONTS);
  const hit = await c.match(req, { ignoreVary: true });
  if (hit) return hit;
  const res = await fetch(req);
  if (res.ok || res.type === 'opaque') c.put(req, res.clone()).catch(() => {});
  return res;
}
