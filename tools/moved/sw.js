/* Ludo moved to https://ludo.usecloak.org/. This replaces the old offline service worker on GitHub Pages:
   it takes over at once, drops the cached copies of Ludo and its games, unregisters itself and reloads open
   tabs, which then get the "Ludo has moved" page from the network. Saves (localStorage) are untouched. */
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (e) => e.waitUntil((async () => {
  for (const k of await caches.keys()) if (k.startsWith('ludo-')) await caches.delete(k);
  await self.registration.unregister();
  for (const c of await self.clients.matchAll({ type: 'window' })) c.navigate(c.url);
})()));
