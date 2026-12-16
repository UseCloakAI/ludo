/* Graphics level. Target for now is a Mac running Chrome, so Full is the default. Lite only when Ludo's
   Settings > System > Performance Mode is set to Lite (localStorage['ludo.settings'].perf) or with ?q=lite.
   Chromebook tuning comes later. */
function perf() {
  try {
    const own = JSON.parse(localStorage.getItem('ee.settings') || '{}').q;   // the game's own Settings screen wins
    if (own === 'lite' || own === 'full') return own;
    return JSON.parse(localStorage.getItem('ludo.settings') || '{}').perf || 'auto';
  } catch { return 'auto'; }
}

export function isLite() {
  const q = new URLSearchParams(location.search).get('q');
  if (q === 'lite') return true;
  if (q === 'full') return false;
  return perf() === 'lite';
}
