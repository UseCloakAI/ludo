/* Optional packs, through the real installer in a real browser: node tools/shelltest/packs.mjs
   A Chromebook leaves the pack out, asking for it adds it to the same version, cancelling that keeps the game, everyone else gets it all. */
import { createRequire } from 'node:module'; import http from 'node:http'; import fs from 'node:fs'; import path from 'node:path'; import crypto from 'node:crypto'; import { fileURLToPath } from 'node:url';
const { chromium } = createRequire(import.meta.url)('playwright'), ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const FILES = { 'index.html': 'hi', 'game.js': 'x'.repeat(5000), 'assets/hd/a.bin': 'y'.repeat(9000), 'assets/hd/b.bin': 'z'.repeat(7000) };
const MAN = { id: 't', version: '1.0.0', build: 'b1', size: 21002, packs: { high: ['assets/hd/'] }, files: Object.fromEntries(Object.entries(FILES).map(([k, v]) => [k, [v.length, crypto.createHash('sha256').update(v).digest('hex')]])) };
let slow = false;
const srv = http.createServer((q, r) => {
  const p = decodeURIComponent(new URL(q.url, 'http://x').pathname);
  if (p === '/blank.html') return r.setHeader('content-type', 'text/html'), r.end('<body>');
  if (p.startsWith('/t/')) { const n = p.slice(3); if (n === 'ludo.json') return r.end(JSON.stringify(MAN)); return setTimeout(() => r.end(FILES[n]), slow && n.includes('hd') ? 3000 : 0); }
  fs.readFile(path.join(ROOT, p), (e, b) => { r.writeHead(e ? 404 : 200, { 'content-type': p.endsWith('.js') ? 'text/javascript' : 'text/plain' }); r.end(b); });
}).listen(0);
const url = `http://localhost:${srv.address().port}`, b = await chromium.launch(); let bad = 0;
const ok = (c, w) => { console.log(c ? 'pass' : 'FAIL', w); if (!c) bad++; };
const open = async (ua) => { const p = await (await b.newContext(ua ? { userAgent: ua } : {})).newPage(); await p.goto(url + '/blank.html');
  await p.evaluate(async (u) => { window.D = await import('/src/disk.js'); D.setBase('t', u + '/t/'); await D.init(['t']); await D.check('t'); }, url); return p; };
const has = (p) => p.evaluate(async () => { const m = D.installed('t'); if (!m) return null; const c = await caches.open(m.cache); return { files: (await c.keys()).length, size: m.size, without: m.without || [], missing: D.missingPack('t') }; });
const cros = await open('Mozilla/5.0 (X11; CrOS x86_64 14541.0.0) AppleWebKit/537.36 Chrome/140.0.0.0 Safari/537.36');
await cros.evaluate(() => D.install('t')); let s = await has(cros); ok(s.files === 2 && s.size === 5002 && s.without[0] === 'high' && !s.missing, 'a Chromebook leaves the pack out: ' + JSON.stringify(s));
await cros.evaluate(() => localStorage.setItem('ludo.packs', '{"t":["high"]}')); ok((await has(cros)).missing, 'asking for it marks it missing');
slow = true; await cros.evaluate(() => { const j = D.install('t').catch(() => {}); setTimeout(() => D.cancel('t'), 500); return j; }); s = await has(cros); ok(s && s.files >= 2 && s.missing, 'cancelling keeps the installed game'); slow = false;
await cros.evaluate(() => D.install('t')); s = await has(cros); ok(s.files === 4 && !s.missing && !s.without.length, 'then the pack arrives in the same version: ' + JSON.stringify(s));
const mac = await open(); await mac.evaluate(() => D.install('t')); s = await has(mac); ok(s.files === 4 && !s.missing, 'other computers get everything');
await b.close(); srv.close(); process.exit(bad ? 1 : 0);
