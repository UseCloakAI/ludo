/* "Powered by Cloak" intro: plays once when Encore opens, before the loading screen.
   `played` resolves when it ends (or fails, or stalls), so the loader's minimum time starts after it.
   Nothing loads while it plays: startup work waits for `played` (index.html). webm (VP9/Opus) first, mp4 (H.264/AAC) fallback, 720p. */
const v = document.querySelector('#intro');
export const played = new Promise((resolve) => {
  if (!v) return resolve();
  let over = false;
  const end = () => { if (over) return; over = true; v.classList.add('gone'); setTimeout(() => { v.remove(); }, 400); resolve(); };
  v.addEventListener('ended', end);
  v.addEventListener('error', end);
  v.querySelector('source:last-of-type')?.addEventListener('error', end);   // every source failed
  setTimeout(end, 12000);                           // never hold the app hostage (the intro is 6.6 s)
  v.play().catch(() => { v.muted = true; return v.play(); }).catch(end);   // no autoplay with sound: play muted
});
