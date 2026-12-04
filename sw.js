/* Ludo's service worker: serves Ludo and every installed game from the player's disk.

   Ludo itself and each game are installed as a pinned version: one Cache Storage cache per build
   ("ludo-<id>-<version>+<build>", named in the install record), filled and checked file by file by src/disk.js, then switched in by writing a
   small record to "ludo-meta". Nothing here ever downloads an update: a new version only arrives when the
   player installs it from Ludo (Settings > System, or a game's Update button). So once installed, Ludo and
   its games open with no network at all.

     <scope>/                      Ludo, from its installed version (the network until it's installed)
     <scope>/installed/<id>/...    a game, from its installed version (404 if it isn't installed)
     <scope>/ludo.json, sw.js      always the network (update checks, and downloads, which carry ?h=)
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
  if (rel === 'sw.js' || rel === 'ludo.json' || url.searchParams.has('h')) return;   // ?h= is an install download
  e.respondWith(serve(req, url, rel));
});

async function serve(req, url, rel) {
  const game = rel.match(/^installed\/([^/]+)\//);
  const id = game ? game[1] : 'ludo';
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

async function font(req) {
  const c = await caches.open(FONTS);
  const hit = await c.match(req, { ignoreVary: true });
  if (hit) return hit;
  const res = await fetch(req);
  if (res.ok || res.type === 'opaque') c.put(req, res.clone()).catch(() => {});
  return res;
}
