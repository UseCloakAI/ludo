/* Opening: an input notice (no controllers; keyboard or phone), the "Powered by Cloak" intro, then Encore's own title
   sting, as one video (input notice 0-4.4 s, Cloak 4.4-11 s, Encore 11-15.4 s; rebuilt by tools/encore/build.sh). Plays once when Encore opens, before the loading screen, with no prompt. Nothing loads while it plays:
   startup work and the loader wait for `played` (index.html, loader.js).
   Inside Ludo it starts only once Ludo has finished launching and shows the app: Ludo clicks #gate at that moment
   (the same hand-off games use), which also counts as the player's press, so it plays with sound.
   Outside Ludo it starts straight away. Ludo's quick menu pauses it (ludo-pause / ludo-resume from src/bridge.js).
   webm (VP9/Opus) first, mp4 (H.264/AAC) fallback, 1080p. */
const v = document.querySelector('#intro');
const gate = document.querySelector('#gate');
const hosted = window.parent !== window;

const shown = new Promise((r) => (hosted && gate ? gate.addEventListener('click', () => r(), { once: true }) : r()));

export const played = new Promise((resolve) => {
  if (!v) return resolve();
  let over = false, guard = 0;
  const end = () => { if (over) return; over = true; clearTimeout(guard); v.classList.add('gone'); setTimeout(() => v.remove(), 400); resolve(); };
  v.addEventListener('ended', end);
  v.addEventListener('error', end);
  v.querySelector('source:last-of-type')?.addEventListener('error', end);   // every source failed
  addEventListener('ludo-pause', () => { if (!over) { v.pause(); clearTimeout(guard); } });
  addEventListener('ludo-resume', () => { if (!over) { v.play().catch(() => {}); arm(); } });
  // never hold the app hostage if playback stalls: the video is 15.4 s, allow what's left plus a margin
  const arm = () => { clearTimeout(guard); guard = setTimeout(end, Math.max(0, (v.duration || 15.4) - v.currentTime) * 1000 + 5000); };
  shown.then(() => {
    v.play().catch(() => { v.muted = true; return v.play(); }).catch(end);   // no autoplay with sound: play muted
    arm();
  });
});
