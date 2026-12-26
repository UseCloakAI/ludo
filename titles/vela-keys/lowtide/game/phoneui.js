/* The phone's screen: a 127 x 276 canvas (in units; phone.js picks the pixels per unit), drawn from the
   state in phone.js. Everything that moves is a critically damped spring, so a move that is interrupted
   keeps its speed. step() says whether anything changed; when nothing did, nothing is drawn. */
export const W = 127, H = 276, R = 17;
const FONT = "PhoneUI, system-ui, sans-serif";
export const ORDER = ["map", "swell", "bank", "settings", "calls", "messages"];
const IC = 44, SPOT = [[12, 39], [71, 39], [12, 117], [71, 117], [12, 218], [71, 218]];
const ROW = { messages: 47, calls: 38, bank: 40, settings: 38, tone: 40, map: 30 };
const LIGHT = { bg: "#F2F2F6", card: "#fff", tx: "#111114", t2: "#66666E", ln: "#E3E3E9", hl: "#0A66E0", bub: "#E6E6EB", bad: "#D3261E", off: "#C9C9D1" };
const DARK = { bg: "#0B0B0D", card: "#1D1D21", tx: "#F6F6F8", t2: "#A3A3AD", ln: "#33333A", hl: "#1A74F0", bub: "#2C2C32", bad: "#FF6B62", off: "#4A4A52" };

/* ---------- springs ---------- */
export class Spring {
  constructor(x, w, eps = 0.05) { this.x = this.to = x; this.v = 0; this.w = w; this.eps = eps; this.done = null; }
  go(to, done) { this.to = to; this.done = done || null; return this; }
  put(x) { this.x = this.to = x; this.v = 0; this.done = null; return this; }
  // true while it moves
  step(dt, still) {
    if (this.x === this.to && !this.v) { if (this.done) { const f = this.done; this.done = null; f(); return true; } return false; }
    const d = this.x - this.to, c = this.v + this.w * d, e = Math.exp(-this.w * dt);
    this.x = this.to + (d + c * dt) * e; this.v = (this.v - this.w * c * dt) * e;
    if (still || (Math.abs(this.x - this.to) < this.eps && Math.abs(this.v) < this.eps * 20)) { this.x = this.to; this.v = 0; const f = this.done; this.done = null; if (f) f(); }
    return true;
  }
}

/* ---------- pictures ---------- */
const make = (w, h) => { const c = document.createElement("canvas"); c.width = Math.max(1, Math.round(w)); c.height = Math.max(1, Math.round(h)); return c; };
const rr = (g, x, y, w, h, r) => { g.beginPath(); g.roundRect(x, y, w, h, r); };
const box = (g, x, y, w, h, r, fill) => { rr(g, x, y, w, h, r); g.fillStyle = fill; g.fill(); };
const dot = (g, x, y, r, fill) => { g.beginPath(); g.arc(x, y, r, 0, 7); g.fillStyle = fill; g.fill(); };
const line = (g, d, color, w) => { g.strokeStyle = color; g.lineWidth = w; g.lineCap = g.lineJoin = "round"; g.stroke(new Path2D(d)); };
const HANDSET = "M19 15l6-2 6 11-5 5c2 4 5 7 9 9l5-5 9 6-2 7c-2 3-5 3-8 2C28 44 18 33 16 22c-1-3 0-6 3-7z";
// the app icons, on a 60 x 60 square
const ICON = {
  map(g) {
    box(g, 0, 0, 60, 60, 0, "#F4F6F8"); g.fillStyle = "#BFE3B4"; g.fill(new Path2D("M0 40 22 60H0z")); g.fillStyle = "#A9D4F2"; g.fill(new Path2D("M60 0v26L34 0z"));
    g.lineCap = "butt"; g.strokeStyle = "#D3D9E0"; g.lineWidth = 9; g.stroke(new Path2D("M-4 22 64 52M14-4 40 64"));
    line(g, "M6 60 24 34 38 40 48 22", "#0A6CF0", 5); dot(g, 48, 19, 9.5, "#fff"); dot(g, 48, 19, 6.5, "#F0433A");
  },
  swell(g) {
    const f = g.createLinearGradient(0, 0, 0, 60); f.addColorStop(0, "#FF8A5C"); f.addColorStop(1, "#F0356B"); box(g, 0, 0, 60, 60, 0, f);
    line(g, "M8 38c8 0 8-8 16-8s8 8 16 8 8-8 14-8", "#fff", 5); line(g, "M8 25c8 0 8-8 16-8s8 8 16 8 8-8 14-8", "rgba(255,255,255,.6)", 5);
  },
  bank(g) { box(g, 0, 0, 60, 60, 0, "#1D2A3A"); box(g, 11, 17, 38, 27, 5, "#fff"); g.fillStyle = "#36C08A"; g.fillRect(11, 24, 38, 6); box(g, 16, 35, 12, 4, 2, "#1D2A3A"); },
  settings(g) {
    box(g, 0, 0, 60, 60, 0, "#8B919B"); line(g, "M14 20h32M14 31h32M14 42h32", "#fff", 4.5);
    for (const [x, y] of [[37, 20], [22, 31], [40, 42]]) { dot(g, x, y, 8, "#8B919B"); dot(g, x, y, 5, "#fff"); }
  },
  calls(g) { box(g, 0, 0, 60, 60, 0, "#2DBE60"); g.fillStyle = "#fff"; g.fill(new Path2D(HANDSET)); },
  messages(g) {
    box(g, 0, 0, 60, 60, 0, "#1685F8"); g.fillStyle = "#fff"; g.fill(new Path2D("M12 14h27a6 6 0 0 1 6 6v10a6 6 0 0 1-6 6H24l-9 7v-7h-3a6 6 0 0 1-5-6V20a6 6 0 0 1 5-6z"));
    for (const x of [17, 26, 35]) dot(g, x, 25, 2.8, "#1685F8"); line(g, "M50 27v15a5 5 0 0 1-5 5H29", "rgba(255,255,255,.65)", 4);
  }
};
const HEART = new Path2D("M12 21C5 15 1.5 11.5 1.5 7A5.5 5.5 0 0 1 12 4.5 5.5 5.5 0 0 1 22.5 7C22.5 11.5 19 15 12 21z");

export class PhoneUI {
  // S: the phone's state (phone.js): st (the stack of screens), dark, people, and items(screen)
  constructor(S) {
    this.S = S; this.canvas = make(W, H); this.g = this.canvas.getContext("2d"); this.k = 1; this.art = {}; this.wide = new Map();
    this.L = []; this.gone = []; this.dirty = true; this.busy = false;
    this.px = new Spring(SPOT[0][0], 24, 0.1); this.py = new Spring(SPOT[0][1], 24, 0.1); this.back = new Spring(0, 15, 0.002);
    this.still = typeof matchMedia === "function" && matchMedia("(prefers-reduced-motion: reduce)").matches;
  }
  size(k) {
    if (Math.abs(k - this.k) < 0.001 && this.icons) return false;
    this.k = k; this.canvas.width = Math.round(W * k); this.canvas.height = Math.round(H * k); this.wide.clear(); this.mapArt = null; this.dirty = true;
    this.icons = {};
    for (const id of ORDER) { const c = this.icons[id] = make(IC * k, IC * k), g = c.getContext("2d"); g.scale(c.width / 60, c.height / 60); rr(g, 0, 0, 60, 60, 14.3); g.clip(); ICON[id](g); }
    const c = this.wall = make(W * k, H * k), g = c.getContext("2d"); g.scale(c.width / W, c.height / H);
    box(g, 0, 0, W, H, 0, "#1B4B80");
    for (const [d, f] of [["M127 0v168C70 150 40 70 52 0z", "#245E9B"], ["M127 60v216H20C24 170 70 90 127 60z", "#2C6FAF"], ["M127 150v126H62c2-60 26-104 65-126z", "#3A84C2"]]) { g.fillStyle = f; g.fill(new Path2D(d)); }
    return true;
  }

  /* ---------- layers follow the stack of screens ---------- */
  sync() {
    const S = this.S, st = S.st, L = this.L; let n = 0;
    while (n < L.length && n < st.length && L[n].s === st[n]) n++;
    while (L.length > n) this.pop(L.pop());
    for (; n < st.length; n++) L.push(this.push(st[n], L[L.length - 1]));
    for (const l of L) {
      const i = l.s.i;
      if (l.kind === "home") { this.px.go(SPOT[i][0]); this.py.go(SPOT[i][1]); }
      else if (l.y) l.y.go(i * l.rh);
    }
    this.back.go(L.length > 1 ? 1 : 0); this.dirty = true;
  }
  push(s, under) {
    if (s.id === "home") return { s, kind: "home" };
    if (s.id === "oncall" || s.id === "incoming") return { s, kind: "call", o: new Spring(S0(under), 16, 0.003).go(1) };
    const rh = s.id === "swell" ? H : ROW[s.id] || 0, l = { s, rh, y: rh ? new Spring(s.i * rh, s.id === "swell" ? 13 : 24, 0.1) : null };
    if (under && under.kind !== "home") { l.kind = "sub"; l.x = new Spring(1, 14, 0.002).go(0); l.under = under; }
    else { l.kind = "app"; l.j = under ? under.s.i : 0; l.z = new Spring(0, 13, 0.0015).go(1); }
    return l;
  }
  pop(l) {
    if (l.kind === "home") return;
    l.out = true; this.gone.push(l); const end = () => { this.gone.splice(this.gone.indexOf(l), 1); this.dirty = true; };
    if (l.kind === "call") l.o.go(0, end); else if (l.kind === "app") l.z.go(0, end); else l.x.go(1, end);
  }
  // put away: nothing is left half open for the next time
  rest() { this.gone.length = 0; this.busy = false; for (const s of [this.px, this.py, this.back]) s.put(s.to); for (const l of this.L) for (const k of ["o", "z", "x", "y"]) if (l[k]) l[k].put(l[k].to); this.dirty = true; }
  step(dt) {
    let m = false; const go = (s) => { if (s && s.step(dt, this.still)) m = true; };
    go(this.px); go(this.py); go(this.back);
    for (const l of [...this.L, ...this.gone]) { go(l.o); go(l.z); go(l.x); go(l.y); }
    this.busy = m; if (m) this.dirty = true;
    return this.dirty;
  }

  /* ---------- drawing ---------- */
  text(t, x, y, size, weight, color, align = "left", max = 0) {
    const g = this.g; g.font = weight + " " + size + "px " + FONT; g.fillStyle = color; g.textAlign = align; g.textBaseline = "alphabetic";
    if (max && g.measureText(t).width > max) { const key = t + "|" + size + weight + max; let s = this.wide.get(key); if (!s) { s = t; while (s.length > 1 && g.measureText(s + "\u2026").width > max) s = s.slice(0, -1); s = s.trimEnd() + "\u2026"; this.wide.set(key, s); } t = s; }
    g.fillText(t, x, y);
  }
  wrap(t, size, weight, max) {
    const key = "w" + t + size + weight + max; let out = this.wide.get(key); if (out) return out;
    const g = this.g; g.font = weight + " " + size + "px " + FONT; out = [""];
    for (const w of t.split(" ")) { const a = out[out.length - 1], b = a ? a + " " + w : w; if (a && g.measureText(b).width > max) out.push(w); else out[out.length - 1] = b; }
    this.wide.set(key, out); return out;
  }
  face(id, x, y, r) { const p = this.S.people[id]; dot(this.g, x, y, r, p.tint); this.text(p.f[0], x, y + r * 0.36, r, 700, "#fff", "center"); }
  chevron(x, y, color, left) { line(this.g, left ? `M${x + 6} ${y - 6}l-6 6 6 6` : `M${x} ${y - 5}l5 5-5 5`, color, 2); }

  paint() {
    const { g, k, L } = this, S = this.S; this.dirty = false;
    g.setTransform(this.canvas.width / W, 0, 0, this.canvas.height / H, 0, 0); g.globalAlpha = 1; g.imageSmoothingEnabled = true; g.imageSmoothingQuality = "high";
    this.C = S.dark ? DARK : LIGHT;
    const all = [...L.filter((l) => l.kind !== "home"), ...this.gone], top = L[L.length - 1];
    // an app that has finished opening covers the home screen, and a sub page the one under it
    const cover = L.find((l) => (l.kind === "app" && l.z.x === 1) || (l.kind === "call" && l.o.x === 1));
    if (!cover) this.home(g);
    for (const kind of ["app", "sub", "call"]) for (const l of all) if (l.kind === kind) {
      if (kind === "app") this.app(l, all); else if (kind === "sub") this.sub(l); else this.call(l);
    }
    // the status bar and the home bar take the colour that reads on what's under them
    const ink = !S.dark && top.kind !== "home" && top.kind !== "call" && top.s.id !== "swell", c = ink ? "#111" : "#fff";
    this.text(S.clock(), 14, 15, 11, 600, c);
    g.strokeStyle = c; g.lineWidth = 1; rr(g, 96, 7, 17, 8.5, 2.6); g.stroke(); box(g, 97.7, 8.7, 10, 5.1, 1.2, c); box(g, 114.2, 9.8, 1.3, 3, 0.6, c);
    if (top.kind !== "home") { g.globalAlpha = 0.9; box(g, 41.5, 268, 44, 3.5, 1.75, c); g.globalAlpha = 1; }
    dot(g, W / 2, 11.2, 4.75, "#050507"); if (S.dark) { g.strokeStyle = "#2B2B31"; g.lineWidth = 0.8; g.beginPath(); g.arc(W / 2, 11.2, 5.1, 0, 7); g.stroke(); }
  }
  home(g) {
    const b = this.back.x, S = this.S, i = S.st[0].i;
    g.fillStyle = "#05080C"; g.fillRect(0, 0, W, H); g.save(); g.globalAlpha = (1 - 0.45 * b) * (S.dark ? 0.55 : 1);
    const z = 1 - 0.1 * b; g.translate(W / 2 * (1 - z), H / 2 * (1 - z)); g.scale(z, z);
    g.drawImage(this.wall, 0, 0, W, H); g.globalAlpha = 1 - 0.45 * b;
    box(g, 6, 211, 115, 58, 15, "rgba(255,255,255,.34)"); box(g, this.px.x - 5, this.py.x - 5, 54, 54, 15.5, "#fff");
    ORDER.forEach((id, j) => {
      const [x, y] = SPOT[j]; g.drawImage(this.icons[id], x, y, IC, IC);
      if (j < 4) { g.shadowColor = "rgba(10,30,60,.7)"; g.shadowBlur = 3 * this.k; this.text(id[0].toUpperCase() + id.slice(1), x + IC / 2, y + 61.5, 11.5, 600, "#fff", "center"); g.shadowBlur = 0; g.shadowColor = "transparent"; }
      const n = S.badge(id); if (n) { box(g, x + 32, y - 5, 17, 17, 8.5, "#F0332B"); this.text(String(n), x + 40.5, y + 7.6, 11.5, 700, "#fff", "center"); }
      if (j === i) { /* the white plate behind it is the highlight */ }
    });
    g.restore();
  }
  // opens out of its icon: one number carries place, size and corners
  app(l, all) {
    const g = this.g, v = l.z.x, c = Math.max(0, 1 - v), [X, Y] = SPOT[l.j], z = IC / W + (1 - IC / W) * v;
    if (all.some((o) => o.kind === "sub" && o.under === l && !o.out && o.x.x === 0)) return;
    g.save(); g.globalAlpha = Math.min(1, v * 12 + (l.out ? 0 : 1)); g.translate(X * c, Y * c); g.scale(z, z);
    if (v !== 1) { rr(g, 0, 0, W, Math.max(1, H - (H - W) * c), Math.max(0, (c * 10.5 + v * R) / z)); g.clip(); }
    const s = all.find((o) => o.kind === "sub" && o.under === l);
    if (s) { const a = g.globalAlpha; g.translate(-28 * W / 100 * (1 - s.x.x), 0); g.globalAlpha = a * (0.75 + 0.25 * s.x.x); }
    this.pane(l);
    const gh = Math.max(0, 1 - v * 2.6); if (gh) { g.globalAlpha *= gh; g.drawImage(this.icons[ORDER[l.j]], 0, 0, W, W); }
    g.restore();
  }
  sub(l) { const g = this.g; g.save(); g.translate(l.x.x * W, 0); this.pane(l); g.restore(); }
  call(l) {
    const { g, S } = this, v = l.o.x, s = l.s, P = S.people[s.arg]; g.save(); g.globalAlpha = Math.max(0, Math.min(1, v)); g.translate(0, (1 - v) * 26);
    const f = g.createLinearGradient(0, 0, 0, H); f.addColorStop(0, "#4A5461"); f.addColorStop(1, "#1A1D22"); g.fillStyle = f; g.fillRect(-2, -30, W + 4, H + 60);
    this.face(s.arg, W / 2, 70, 28); this.text(P.f, W / 2, 129, 22, 600, "#fff", "center", 118); this.text(s.note, W / 2, 147.5, 13.5, 400, "#D5D9DF", "center");
    const it = S.items(s), x0 = W / 2 - (it.length * 46 + (it.length - 1) * 15) / 2;
    it.forEach((a, j) => {
      const x = x0 + j * 61 + 23, y = 214;
      if (j === s.i) { g.strokeStyle = "#fff"; g.lineWidth = 3; g.beginPath(); g.arc(x, y, 27, 0, 7); g.stroke(); }
      dot(g, x, y, 23, a.yes ? "#2DBE60" : "#E5352B");
      g.save(); g.translate(x, y); g.scale(0.533, 0.533); if (!a.yes) g.rotate(Math.PI * 0.75); g.translate(-32.5, -29.5); g.fillStyle = "#fff"; g.fill(new Path2D(HANDSET)); g.restore();
      this.text(a.t, x, 254, 12, 500, "#fff", "center");
    });
    g.restore();
  }
  pane(l) {
    const { g, S, C } = this, s = l.s, id = s.id; g.fillStyle = C.bg; g.fillRect(0, 0, W, H);
    if (id === "swell") return this.swell(l);
    if (id === "thread") return this.thread(s);
    if (id === "map") {
      const m = this.map(); g.drawImage(m, 0, 0, W, 152); if (S.dark) { g.fillStyle = "rgba(0,0,0,.28)"; g.fillRect(0, 0, W, 152); }
      box(g, 0, 138, W, 160, 14, C.card); box(g, W / 2 - 12, 141, 24, 3, 1.5, C.ln); return this.rows(l, 0, 145, W, 0);
    }
    let y = 52;
    if (id === "tone") { this.nav("Ringtone"); y = 57; }
    else this.text(id === "bank" ? "Checking" : id[0].toUpperCase() + id.slice(1), 10, 42.5, 19, 700, C.tx);
    if (id === "bank") { this.text(S.cash(), 10, 80, S.cash().length > 7 ? 26 : 32, 700, C.tx, "left", 108); y = 96; }
    this.rows(l, 6, y, W - 12, 10);
  }
  nav(title, who) {
    const { g, C } = this; g.fillStyle = C.card; g.fillRect(0, 0, W, 49); g.fillStyle = C.ln; g.fillRect(0, 48, W, 1); this.chevron(9.5, 36, C.hl, true);
    g.font = "600 14px " + FONT; const w = g.measureText(title).width, x = W / 2 - (w + (who ? 25 : 0)) / 2;
    if (who) this.face(who, x + 10, 36, 10); this.text(title, x + (who ? 25 : 0), 41, 14, 600, C.tx);
  }
  rows(l, x, y, w, r) {
    const { g, S, C } = this, id = l.s.id, it = S.items(l.s), h = l.rh; if (!it.length) return this.text("Nothing yet", W / 2, y + 26, 12.5, 400, C.t2, "center");
    if (r) box(g, x, y, w, h * it.length, r, C.card);
    g.save(); rr(g, x, y, w, h * it.length, r); g.clip(); box(g, r ? x : 6, y + l.y.x, r ? w : W - 12, h, 10, C.hl); g.restore();
    it.forEach((a, j) => {
      // the ink follows the highlight, not the choice, so it's right part way through a move
      const on = Math.abs(l.y.x - j * h) < h * 0.5, tx = on ? "#fff" : a.bad ? C.bad : C.tx, t2 = on ? "#fff" : a.bad ? C.bad : C.t2, yc = y + h * j + h / 2;
      let tl = x + (r ? 8 : 16), tr = x + w - (r ? 7 : 12);
      if (a.who) { if (id === "messages") { if (a.fresh) dot(g, x + 5.5, yc, 3, on ? "#fff" : C.hl); tl += 3; } this.face(a.who, tl + 12, yc, 12); tl += 30; }
      if (a.sw !== undefined) { box(g, tr - 26, yc - 8, 26, 16, 8, a.sw ? "#2DBE60" : C.off); if (on) { g.strokeStyle = "rgba(255,255,255,.55)"; g.lineWidth = 1.5; rr(g, tr - 26.7, yc - 8.7, 27.4, 17.4, 8.7); g.stroke(); } dot(g, tr - (a.sw ? 8 : 18), yc, 6, "#fff"); tr -= 32; }
      else if (a.tick) { line(g, `M${tr - 12.5} ${yc + 0.5}l3.6 4 7.4-9`, on ? "#fff" : C.hl, 2.2); tr -= 18; }
      else if (a.more) { this.chevron(tr - 6, yc, tx); tr -= 13; }
      else if (a.r) { this.text(a.r, tr, yc + 4.6, 13, 400, on ? "#fff" : a.good ? "#1E9E4C" : C.t2, "right"); tr -= g.measureText(a.r).width + 6; }
      if (a.d) { this.text(a.t, tl, yc - 2.5, 13.5, 600, tx, "left", tr - tl); this.text(a.d, tl, yc + 12, 11.5, 400, t2, "left", tr - tl); }
      else this.text(a.t, tl, yc + 4.8, 13.5, 600, tx, "left", tr - tl);
    });
  }
  thread(s) {
    const { g, S, C } = this, c = S.chats[s.arg], it = S.items(s); this.nav(S.people[s.arg].f, s.arg);
    g.save(); g.beginPath(); g.rect(0, 49, W, 138); g.clip();
    let y = 181;
    for (let j = c.log.length - 1; j >= 0 && y > 49; j--) {
      const [who, t] = c.log[j], me = who === "me", ls = this.wrap(t, 12.5, 400, 82), h = ls.length * 15.5 + 10; g.font = "400 12.5px " + FONT;
      const w = Math.max(...ls.map((q) => g.measureText(q).width)) + 18; y -= h;
      const x = me ? W - 7 - w : 7; box(g, x, y, w, h, 12, me ? C.hl : C.bub); ls.forEach((q, n) => this.text(q, x + 9, y + 16.6 + n * 15.5, 12.5, 400, me ? "#fff" : C.tx)); y -= 4;
    }
    g.restore(); y = 263 - it.length * 33;
    it.forEach((a, j) => {
      const on = j === s.i, yy = y + j * 33; if (on) box(g, 7, yy, W - 14, 28, 12, C.hl); else { rr(g, 7.5, yy + 0.5, W - 15, 27, 11.5); g.strokeStyle = C.hl; g.lineWidth = 1; g.stroke(); }
      this.text(a.t, W / 2, yy + 18.7, a.t.length > 17 ? 11 : 13, 600, on ? "#fff" : C.hl, "center", W - 24);
    });
  }
  swell(l) {
    const { g, S } = this; g.fillStyle = "#000"; g.fillRect(0, 0, W, H);
    S.clips.forEach((c, j) => {
      const y = j * H - l.y.x; if (y <= -H || y >= H) return;
      g.save(); g.beginPath(); g.rect(0, y, W, H); g.clip();
      for (const im of [this.image(c.art + "-bg.jpg"), this.image(c.art + "-mid.webp"), this.image(c.art + "-fg.webp")]) if (im) { const z = Math.max(W / im.width, H / im.height), w = im.width * z; g.drawImage(im, (W - w) * c.at, y, w, im.height * z); }
      const f = g.createLinearGradient(0, y + H - 120, 0, y + H); f.addColorStop(0, "rgba(0,0,0,0)"); f.addColorStop(1, "rgba(0,0,0,.82)"); g.fillStyle = f; g.fillRect(0, y + H - 120, W, 120);
      const ls = this.wrap(c.t, 12.5, 400, 109), y0 = y + H - 19 - (ls.length - 1) * 16; this.text(c.who, 9, y0 - 16, 12.5, 700, "#fff", "left", 109); ls.forEach((q, n) => this.text(q, 9, y0 + n * 16, 12.5, 400, "#fff"));
      g.save(); g.translate(95, y + 165); g.scale(0.92, 0.92); g.fillStyle = c.me ? "#FF3B4E" : "#fff"; g.fill(HEART); g.restore(); this.text(S.count(c.likes + (c.me ? 1 : 0)), 106, y + 196, 11, 600, "#fff", "center");
      g.restore();
    });
  }
  image(name) {
    const a = this.art[name]; if (a) return a.ok ? a : null;
    const im = this.art[name] = new Image(); im.onload = () => { im.ok = true; this.dirty = true; }; im.src = "media/loading/" + name + "?v=dev"; return null;
  }
  // the island in light map colours, once; then the picked route and pins over it
  map() {
    const S = this.S, k = this.k, i = S.st[S.st.length - 1].id === "map" ? S.st[S.st.length - 1].i : 0, spot = S.places[i], key = i + "|" + S.me.map(Math.round).join() + "|" + (S.dest ? 1 : 0);
    if (this.mapArt && this.mapKey === key) return this.mapArt;
    const M = S.map, x0 = -470, z0 = -430, span = 940, zh = span * 152 / W;
    if (!this.mapBase || this.mapBaseK !== k) {
      this.mapBaseK = k; const c = this.mapBase = make(W * k, 152 * k), g = c.getContext("2d"); g.scale(c.width / span, c.height / zh); g.translate(-x0, -z0);
      g.fillStyle = "#B4DAEE"; g.fillRect(x0, z0, span, zh); g.lineJoin = g.lineCap = "round";
      const path = (P) => { g.beginPath(); P.forEach((p, n) => (n ? g.lineTo(p.x, p.z) : g.moveTo(p.x, p.z))); };
      path(S.sand); g.closePath(); g.fillStyle = "#F0E3BE"; g.fill(); path(M.outline); g.closePath(); g.fillStyle = "#F3F1EC"; g.fill(); g.strokeStyle = "#DDD8CC"; g.lineWidth = 4; g.stroke();
      for (const P of M.parks) { path(P); g.closePath(); g.fillStyle = "#CFE6C2"; g.fill(); }
      for (const big of [false, true]) { g.strokeStyle = big ? "#FFD98A" : "#fff"; g.lineWidth = big ? 17 : 11; for (const r of M.roads) if ((r.w >= 10) === big) { path(r.pts); g.stroke(); } }
    }
    const c = this.mapArt = make(W * k, 152 * k), g = c.getContext("2d"); this.mapKey = key; g.drawImage(this.mapBase, 0, 0); g.scale(c.width / span, c.height / zh); g.translate(-x0, -z0); g.lineJoin = g.lineCap = "round";
    if (spot) {
      g.beginPath(); spot.route.forEach((p, n) => (n ? g.lineTo(p.x, p.z) : g.moveTo(p.x, p.z))); g.strokeStyle = "#fff"; g.lineWidth = 30; g.stroke(); g.strokeStyle = "#0A6CF0"; g.lineWidth = 19; g.stroke();
      dot(g, spot.x, spot.z, 32, "#fff"); dot(g, spot.x, spot.z, 23, "#F0433A");
    }
    dot(g, S.me[0], S.me[1], 30, "#111"); dot(g, S.me[0], S.me[1], 20, "#fff"); return c;
  }
}
// a call that comes in while the phone is away is already up when the phone rises
const S0 = (under) => (under && under.kind === "home" && under.s.cold ? 1 : 0);
