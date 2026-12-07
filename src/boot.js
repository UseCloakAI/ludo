// Ludo's boot intro: a pre-rendered video with its sound baked in (brand/boot.mp4, H.264; brand/boot.webm, VP9),
// so it looks and sounds the same on every device and costs nothing to draw. Rendered offline from
// tools/intro/ (see its README); the sound is src/bootsound.js rendered through the UI engine.
// The file starts downloading when Ludo loads (preloadBoot), well before power on. It plays with sound because
// power on is a click or key press. If it can't start quickly or stalls, Ludo goes straight to the home screen.
// Reduce Motion: no video, the still logo fades in over the live start-up sound (src/bootsound.js).

export const BOOT_MS = 4150;    // video time when the home screen takes over (the boot screen fades out under it)
const START_MS = 1400;           // longest wait for the first frame before skipping to home
const STALL_MS = 900;            // longest mid-intro stall before skipping to home

let video = null;
export function preloadBoot(el) {
  if (video) return video;
  video = el.querySelector('.boot-video');
  video.preload = 'auto'; video.load();
  return video;
}

// onEnd(): time for the home screen. calm: Reduce Motion. volume 0..1, or 0 when Ludo is muted.
export function playBoot(el, { calm = false, volume = 1, onEnd, calmSound } = {}) {
  el.classList.toggle('calm', calm);
  el.classList.remove('play', 'skip', 'vid'); void el.offsetWidth; el.classList.add('play');
  let ended = false, timer = 0, stall = 0;
  const end = () => { if (ended) return; ended = true; clearTimeout(timer); clearTimeout(stall); onEnd && onEnd(); };

  if (calm) { calmSound && calmSound(); timer = setTimeout(end, 2600); }
  else {
    const v = preloadBoot(el);
    v.currentTime = 0; v.volume = Math.max(0, Math.min(1, volume)); v.muted = volume <= 0;
    timer = setTimeout(end, START_MS);   // nothing yet: skip
    v.onplaying = () => {
      el.classList.add('vid'); clearTimeout(stall); clearTimeout(timer);
      timer = setTimeout(end, Math.max(0, BOOT_MS - v.currentTime * 1000));
    };
    v.onwaiting = () => { clearTimeout(stall); stall = setTimeout(end, STALL_MS); };
    v.onerror = end;
    v.play().catch((e) => {
      // sound not allowed (no recent click or key): play it silent rather than not at all
      if (e && e.name === 'NotAllowedError' && !v.muted) { v.muted = true; v.play().catch(end); } else end();
    });
  }

  const v = video;
  return {
    // skipped: fade the sound out fast; otherwise the tail rings on under the home screen until the video ends
    skip() {
      el.classList.add('skip');
      if (!v || v.paused) return;
      const v0 = v.volume, t0 = performance.now();
      const step = () => { const p = (performance.now() - t0) / 350; if (p >= 1) { v.pause(); return; } v.volume = v0 * (1 - p); requestAnimationFrame(step); };
      step();
    },
    done() {
      clearTimeout(timer); clearTimeout(stall); ended = true;
      if (v) {
        v.onplaying = v.onwaiting = v.onerror = null; v.onended = () => v.pause();
        if (!el.classList.contains('vid') || v.readyState < 3) v.pause();   // gave up on it: never let it start late under home
      }
      setTimeout(() => el.classList.remove('play', 'skip', 'vid'), 1000);
    },
  };
}
