/* Titles and captions drawn over the frame: the game's plain interface type (fonts/) and its small single-letter mark. */
const INK = "#F7F2EA", WARM = "#FFD2A6", FACE = "Chivo, Arial, sans-serif";
let mark = null;
// the small Vela Keys logo (assets/vela-keys-mark.svg), as an image
export async function loadMark() {
  if (mark) return mark;
  const svg = (await (await fetch(new URL("../assets/vela-keys-mark.svg", import.meta.url))).text()).replace("<svg ", '<svg width="1180" height="1180" ');
  const img = new Image(); img.src = "data:image/svg+xml;charset=utf-8," + encodeURIComponent(svg);
  await img.decode(); return (mark = img);
}
export async function loadFonts() {
  try { await Promise.all(["700 64px Chivo", "500 64px Chivo", "600 40px 'Barlow Condensed'", "700 40px 'Barlow Condensed'", "500 40px 'Space Grotesk'"].map((f) => document.fonts.load(f))); } catch (e) { /* system fonts */ }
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

// a laptop in outline, w wide, its middle at x and its foot at y
function laptop(ctx, x, y, w, color) {
  const h = w * 0.6, l = Math.max(1.5, w * 0.055);
  ctx.save(); ctx.strokeStyle = ctx.fillStyle = color; ctx.lineWidth = l; ctx.lineJoin = "round";
  ctx.beginPath(); ctx.roundRect(x - w * 0.39, y - h, w * 0.78, h - l * 1.6, w * 0.06); ctx.stroke();
  ctx.beginPath(); ctx.roundRect(x - w / 2, y - l, w, l * 1.5, l * 0.7); ctx.fill(); ctx.restore();
}
const shade = (ctx, u, a = 0.7) => { ctx.shadowColor = `rgba(7,9,12,${a})`; ctx.shadowBlur = 26 * u; ctx.shadowOffsetY = 2 * u; };

// one plain line over a running shot, with a laptop beside it when `laptop` is set. y: 0 top, 1 bottom, or { wide, tall }
export function callout(text, o = {}) {
  return (ctx, k, W, H, s, dur, shape) => {
    const u = Math.min(W, H) / 1080 * (W > H ? 1.15 : 1), y = H * (typeof o.y === "object" ? o.y[shape] : o.y ?? (W > H ? 0.86 : 0.76));
    const px = Math.round((o.size || 54) * u), track = px * 0.045, T = text.toUpperCase();
    ctx.globalAlpha = fadeIO(s, dur, 0.22, 0.3); ctx.font = `700 ${px}px ${FACE}`; ctx.fillStyle = INK; shade(ctx, u, 0.85);
    const w = [...T].reduce((n, c) => n + ctx.measureText(c).width + track, -track), lw = o.laptop ? px * 1.35 : 0, gap = o.laptop ? px * 0.5 : 0;
    spaced(ctx, T, W / 2 + (lw + gap) / 2, y, track);
    if (o.laptop) laptop(ctx, W / 2 - (w + gap) / 2, y, lw, o.color || WARM);
  };
}

// the end card: the small logo, the name in plain type, one headline call-out and the address. The picture stays visible behind it
export function endCard(o = {}) {
  return (ctx, k, W, H, s) => {
    const wide = W > H, u = wide ? H / 810 : W / 1080, X = W / 2;
    const at = (t, d = 0.45) => ease((s - t) / d), rise = (t) => (1 - at(t, 0.7)) * 14 * u;
    const Y = wide ? { m: 128, ms: 132, n: 350, ns: 62, c: 482, cs: 74, a: 572, as: 34 } : { m: 440, ms: 200, n: 764, ns: 86, c: 960, cs: 112, a: 1200, as: 46 };
    ctx.globalAlpha = at(0, 0.6) * (o.dim ?? 0.34); ctx.fillStyle = "#07090C"; ctx.fillRect(0, 0, W, H);
    if (mark) { ctx.globalAlpha = at(0.05); ctx.drawImage(mark, X - Y.ms * u / 2, Y.m * u, Y.ms * u, Y.ms * u); }
    shade(ctx, u, 0.55);
    const text = (T, y, px, t, weight, color, track) => { ctx.globalAlpha = at(t); ctx.fillStyle = color; ctx.font = `${weight} ${Math.round(px * u)}px ${FACE}`; spaced(ctx, T, X, y * u + rise(t), px * u * track); };
    text(o.name || "THE VELA KEYS", Y.n, Y.ns, 0.15, 700, INK, 0.06);
    // the headline takes one line on a wide frame and two, larger, on a tall one
    const cta = o.cta || "PLAYABLE ON CHROMEBOOK", cut = cta.lastIndexOf(" ");
    (wide || cut < 0 ? [cta] : [cta.slice(0, cut), cta.slice(cut + 1)]).forEach((T, i) => text(T, Y.c + i * Y.cs * 1.08, Y.cs, 0.5 + i * 0.1, 700, o.color || WARM, 0.01));
    text(o.url || "ludo.usecloak.org", Y.a, Y.as, 0.85, 500, INK, 0.03);
  };
}
