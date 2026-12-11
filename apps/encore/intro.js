/* Opening: one continuous piece, as one video (tools/encore/opening.py, rebuilt by tools/encore/build.sh): the input
   notice (keyboard, mouse or phone; no controllers), a breath, Encore's title, Powered by Cloak, then a fade to the
   loader's colour at TAIL while the last chord rings on. At TAIL the video hides and `played` resolves, so the loader's
   status line starts under the music's tail; the video element keeps playing (sound only) until it ends.
   Plays once when Encore opens, before the loading screen, with no prompt. Nothing loads while it plays:
   startup work and the loader wait for `played` (index.html, loader.js).
   Inside Ludo it starts only once Ludo has finished launching and shows the app: Ludo clicks #gate at that moment
   (the same hand-off games use). Desktop browsers count that as the player's press and play it with sound; iOS
   doesn't, so there it plays muted until the first tap (soundOnTap below).
   Outside Ludo it starts straight away. Ludo's quick menu pauses it (ludo-pause / ludo-resume from src/bridge.js).
   webm (VP9/Opus) first, mp4 (H.264/AAC) fallback, 1080p. */
const v = document.querySelector('#intro');
const gate = document.querySelector('#gate');
const hosted = window.parent !== window;
const TAIL = 12.6;   // s into the video: the picture is done (flat Stage) and the loader takes over; the sound runs to 14.4 s

const shown = new Promise((r) => (hosted && gate ? gate.addEventListener('click', () => r(), { once: true }) : r()));

/* The opening plays on the first open, and again on the first open after AWAY or more without Encore.
   Any other open skips it: the loader starts as soon as Encore is shown. */
const SEEN_KEY = 'encore.lastOpen';
const AWAY = 14 * 24 * 3600 * 1000;   // two weeks
const playIntro = (() => {
  try {
    const last = +localStorage.getItem(SEEN_KEY) || 0;
    localStorage.setItem(SEEN_KEY, String(Date.now()));
    return !last || Date.now() - last >= AWAY;
  } catch { return true; }
})();

export const played = new Promise((resolve) => {
  if (!v) return resolve();
  if (!playIntro) { v.pause(); v.remove(); shown.then(resolve); return; }
  let over = false, gone = false, guard = 0;
  const remove = () => { if (gone) return; gone = true; v.pause(); v.remove(); };
  // picture done: hide the video and let the loader start; the sound tail plays on under it
  const end = () => {
    if (over) return; over = true; clearTimeout(guard); v.classList.add('gone'); resolve();
    if (v.ended || v.paused || v.error) setTimeout(remove, 400);
  };
  v.addEventListener('timeupdate', () => { if (v.currentTime >= TAIL) end(); });
  v.addEventListener('ended', () => { end(); setTimeout(remove, 400); });
  v.addEventListener('error', () => { end(); remove(); });
  v.querySelector('source:last-of-type')?.addEventListener('error', () => { end(); remove(); });   // every source failed
  addEventListener('ludo-pause', () => { v.pause(); clearTimeout(guard); });
  addEventListener('ludo-resume', () => { if (gone) return; v.play().catch(() => {}); if (!over) arm(); });
  // never hold the app hostage if playback stalls: allow what's left of the picture plus a margin
  const arm = () => { clearTimeout(guard); guard = setTimeout(() => { end(); remove(); }, Math.max(0, TAIL - v.currentTime) * 1000 + 5000); };
  shown.then(() => {
    v.play().catch(() => { v.muted = true; soundOnTap(); return v.play(); }).catch(() => { end(); remove(); });   // no autoplay with sound: play muted
    arm();
  });
  /* iPhone and iPad: Ludo's press of #gate comes from Ludo's page a second or two after the player's tap, so iOS
     doesn't count it as a tap in Encore and refuses sound. The picture plays muted with a small "Tap for sound";
     the first tap or key in Encore turns the sound on from where the picture is. */
  const soundOnTap = () => {
    if (gone || !v.muted) return;
    const pill = Object.assign(document.createElement('button'), { className: 'intro-sound', type: 'button', textContent: 'Tap for sound' });
    document.body.append(pill);
    const evs = ['touchend', 'pointerup', 'click', 'keydown'];
    const drop = () => {
      evs.forEach((t) => removeEventListener(t, on, true));
      pill.classList.add('gone'); setTimeout(() => pill.remove(), 400);
    };
    const on = () => {
      drop();
      if (gone || v.ended) return;
      v.muted = false;
      v.play().catch(() => { v.muted = true; });
    };
    evs.forEach((t) => addEventListener(t, on, { capture: true, passive: true }));
    // once the picture is done, the offer goes (unmuting outside a tap would only stop the video)
    played.then(drop);
  };
});
