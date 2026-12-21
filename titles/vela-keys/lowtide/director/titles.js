/* Titles and captions drawn over the frame, in the game's own type (fonts/) and its wordmark (index.html). */
let mark = null;
// The Vela Keys wordmark from the title screen, as an image
export async function loadWordmark() {
  if (mark) return mark;
  const html = await (await fetch(new URL("../index.html", import.meta.url))).text();
  const doc = new DOMParser().parseFromString(html, "text/html");
  const svg = doc.querySelector(".ow svg");
  svg.setAttribute("xmlns", "http://www.w3.org/2000/svg");
  svg.querySelectorAll(".vk-s").forEach((p) => p.setAttribute("fill", "#F7F2EA"));
  svg.querySelectorAll(".vk-w").forEach((p) => p.setAttribute("fill", "#FFC9A3"));
  svg.querySelectorAll(".vk-line").forEach((p) => { p.setAttribute("fill", "#FFE9D6"); p.setAttribute("opacity", "0.9"); });
  svg.querySelectorAll(".ow-mark").forEach((p) => p.remove());
  const img = new Image();
  img.src = "data:image/svg+xml;charset=utf-8," + encodeURIComponent(new XMLSerializer().serializeToString(svg));
  await img.decode();
  mark = { img, aspect: 5415 / 780 };
  return mark;
}
export async function loadFonts() {
  try { await Promise.all(["700 64px Chivo", "600 40px 'Barlow Condensed'", "700 40px 'Barlow Condensed'", "500 40px 'Space Grotesk'"].map((f) => document.fonts.load(f))); } catch (e) { /* system fonts */ }
}
const ease = (k) => (k <= 0 ? 0 : k >= 1 ? 1 : k * k * (3 - 2 * k));
const fadeIO = (s, dur, a = 0.35, b = 0.35) => Math.min(ease(s / a), ease((dur - s) / b));

function spaced(ctx, text, x, y, track) {
  // letter-spaced text centred on x
  const chars = [...text]; let w = 0; for (const c of chars) w += ctx.measureText(c).width + track; w -= track;
  let cx = x - w / 2; for (const c of chars) { ctx.fillText(c, cx, y); cx += ctx.measureText(c).width + track; }
}

// a lower caption, condensed caps with a soft shadow; for short lines said by the host
export function caption(text, o = {}) {
  return (ctx, k, W, H, s, dur) => {
    const a = fadeIO(s, dur, 0.18, 0.22), u = Math.min(W, H) / 1080;
    ctx.globalAlpha = a; ctx.textBaseline = "alphabetic"; ctx.fillStyle = "#F7F2EA";
    let size = (o.size || 58) * u; const T = text.toUpperCase();
    ctx.font = `700 ${Math.round(size)}px 'Barlow Condensed', 'Arial Narrow', sans-serif`;
    const w = ctx.measureText(T).width + T.length * 4 * u;
    if (w > W * 0.88) { size *= W * 0.88 / w; ctx.font = `700 ${Math.round(size)}px 'Barlow Condensed', 'Arial Narrow', sans-serif`; }   // long lines shrink to fit the frame
    ctx.shadowColor = "rgba(7,9,12,.85)"; ctx.shadowBlur = 22 * u; ctx.shadowOffsetY = 3 * u;
    spaced(ctx, T, W / 2, H * (o.y ?? 0.8), 4 * u * size / ((o.size || 58) * u));
  };
}

// the end card: wordmark, a call to action and the address, over the darkened last frame
export function endCard(o = {}) {
  return (ctx, k, W, H, s) => {
    const u = Math.min(W, H) / 1080;
    const a = ease(s / 0.6);
    ctx.globalAlpha = 0.82 * a; ctx.fillStyle = "#07090C"; ctx.fillRect(0, 0, W, H);
    const g = ctx.createRadialGradient(W / 2, H * 0.44, 0, W / 2, H * 0.44, W * 0.9);
    g.addColorStop(0, "rgba(229,96,62,0.16)"); g.addColorStop(1, "rgba(7,9,12,0)"); ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);
    if (mark) {
      const mw = W * 0.8, mh = mw / mark.aspect, y = H * 0.42 - mh / 2, rise = (1 - ease((s - 0.2) / 0.9)) * 24 * u;
      ctx.globalAlpha = ease((s - 0.2) / 0.9);
      ctx.font = `700 ${Math.round(26 * u)}px Chivo, sans-serif`; ctx.fillStyle = "#FFE9D6";
      spaced(ctx, "THE", W / 2 - mw / 2 + 40 * u, y - 20 * u + rise, 13 * u);
      ctx.drawImage(mark.img, W / 2 - mw / 2, y + rise, mw, mh);
    }
    ctx.globalAlpha = ease((s - 1.1) / 0.7); ctx.fillStyle = "#F7F2EA";
    ctx.font = `700 ${Math.round(50 * u)}px 'Barlow Condensed', sans-serif`;
    spaced(ctx, o.cta || "PLAY NOW ON CHROMEBOOKS AND PCs", W / 2, H * 0.58, 6 * u);
    ctx.globalAlpha = ease((s - 1.6) / 0.7); ctx.fillStyle = "#E5603E";
    ctx.font = `600 ${Math.round(46 * u)}px 'Space Grotesk', sans-serif`;
    spaced(ctx, o.url || "ludo.usecloak.org/vela", W / 2, H * 0.64, 1.5 * u);
    ctx.globalAlpha = ease((s - 2.2) / 0.8) * 0.7; ctx.fillStyle = "#F7F2EA";
    ctx.font = `600 ${Math.round(24 * u)}px 'Barlow Condensed', sans-serif`;
    spaced(ctx, o.credit || "CLOAK STUDIOS", W / 2, H * 0.9, 10 * u);
  };
}
