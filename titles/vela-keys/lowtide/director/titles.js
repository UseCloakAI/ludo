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

/* a subtitle: plain sentence-case type on a soft dark plate, two short lines at most. It sits in the lower part of a wide frame, and on a
   tall one above the third a phone app covers with its own caption and buttons */
export function lines(ctx, text, room) {
  const all = ctx.measureText(text).width; if (all <= room) return [text];
  const w = text.split(" "); let best = null; for (let i = 1; i < w.length; i++) { const a = w.slice(0, i).join(" "), b = w.slice(i).join(" "), m = Math.max(ctx.measureText(a).width, ctx.measureText(b).width); if (!best || m < best.m) best = { m, L: [a, b] }; }
  return best ? best.L : [text];
}
export function subtitle(text, o = {}) {
  return (ctx, k, W, H, s, dur, shape) => {
    const wide = W > H, u = wide ? H / 810 : W / 1080, px = Math.round((o.size?.[shape] ?? (wide ? 40 : 58)) * u), y = H * (o.y?.[shape] ?? (wide ? 0.9 : 0.66));
    ctx.globalAlpha = fadeIO(s, dur, 0.1, 0.12); ctx.font = `600 ${px}px ${FACE}`; ctx.textAlign = "center"; ctx.textBaseline = "middle";
    const L = lines(ctx, text, W * (wide ? 0.6 : 0.78)), lh = px * 1.28, w = Math.max(...L.map((t) => ctx.measureText(t).width)), bw = w + px * 1.1, bh = L.length * lh + px * 0.34, top = y - bh / 2;
    ctx.fillStyle = "rgba(7,9,12,.58)"; ctx.beginPath(); ctx.roundRect(W / 2 - bw / 2, top, bw, bh, px * 0.32); ctx.fill();
    ctx.fillStyle = INK; L.forEach((t, i) => ctx.fillText(t, W / 2, top + px * 0.17 + lh * (i + 0.53)));
  };
}
// [{ t, dur, text }] as a SubRip file
export const srt = (subs) => { const c = (t) => { const ms = Math.round(t * 1000), p = (n, l = 2) => String(n).padStart(l, "0"); return `${p(Math.floor(ms / 3600000))}:${p(Math.floor(ms / 60000) % 60)}:${p(Math.floor(ms / 1000) % 60)},${p(ms % 1000, 3)}`; }; return subs.map((L, i) => `${i + 1}\n${c(L.t)} --> ${c(L.t + L.dur)}\n${L.text}\n`).join("\n"); };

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
    const at = (t, d = 0.45) => ease((s - t - (o.sweep || 0) * 0.55) / d), rise = (t) => (1 - at(t, 0.7)) * 14 * u;
    const Y = wide ? { m: 128, ms: 132, n: 350, ns: 62, c: 482, cs: 74, a: 572, as: 34 } : { m: 440, ms: 200, n: 764, ns: 86, c: 960, cs: 112, a: 1200, as: 46 };
    ctx.globalAlpha = ease(s / 0.6) * (o.dim ?? 0.34); ctx.fillStyle = "#07090C"; ctx.fillRect(0, 0, W, H);
    // sweep: a tail light crosses the frame, right to left, and leaves the mark behind it (seconds it takes)
    const MX = X - Y.ms * u / 2, MY = Y.m * u, M = Y.ms * u, sw = o.sweep || 0, head = sw ? W * 1.08 - W * 1.2 * Math.pow(Math.min(1, s / sw), 0.8) : -W;
    if (mark) { ctx.save(); ctx.globalAlpha = sw ? 1 : at(0.05); ctx.beginPath(); ctx.rect(Math.max(0, head), 0, W, H); ctx.clip(); ctx.drawImage(mark, MX, MY, M, M); ctx.restore(); }
    if (sw && s < sw + 0.45) {
      const y = MY + M * 0.52, glow = (x, w, h, a, c) => { ctx.save(); ctx.translate(x, y); ctx.scale(w, h); const g = ctx.createRadialGradient(0, 0, 0, 0, 0, 1); g.addColorStop(0, `rgba(${c},${a})`); g.addColorStop(0.35, `rgba(${c},${a * 0.4})`); g.addColorStop(1, `rgba(${c},0)`); ctx.fillStyle = g; ctx.fillRect(-1, -1, 2, 2); ctx.restore(); };
      const a = Math.min(1, s / 0.05) * (1 - ease((s - sw * 0.75) / (sw * 0.25 + 0.4))); ctx.save(); ctx.globalCompositeOperation = "lighter"; ctx.globalAlpha = a;
      glow(head, W * 0.5, 5 * u, 0.9, "255,60,50"); glow(head + W * 0.24, W * 0.34, 26 * u, 0.5, "255,30,40"); glow(head, 150 * u, 150 * u, 0.7, "255,40,44"); glow(head, 34 * u, 34 * u, 1, "255,226,205");
      glow(X, M * 1.1, M * 0.9, 0.35 * Math.max(0, 1 - Math.abs(head - X) / (M * 1.4)), "255,60,60"); ctx.restore();
    }
    shade(ctx, u, 0.55);
    const text = (T, y, px, t, weight, color, track) => { ctx.globalAlpha = at(t); ctx.fillStyle = color; ctx.font = `${weight} ${Math.round(px * u)}px ${FACE}`; spaced(ctx, T, X, y * u + rise(t), px * u * track); };
    text(o.name || "THE VELA KEYS", Y.n, Y.ns, 0.15, 700, INK, 0.06);
    // the headline takes one line on a wide frame and two, larger, on a tall one
    const cta = o.cta || "PLAYABLE ON CHROMEBOOK", cut = cta.lastIndexOf(" ");
    (wide || cut < 0 ? [cta] : [cta.slice(0, cut), cta.slice(cut + 1)]).forEach((T, i) => text(T, Y.c + i * Y.cs * 1.08, Y.cs, 0.5 + i * 0.1, 700, o.color || WARM, 0.01));
    text(o.url || "ludo.usecloak.org", Y.a, Y.as, 0.85, 500, INK, 0.03);
  };
}
