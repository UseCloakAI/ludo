/* HUD: a rotating radar drawn from the world's own layout, area names as you
   cross into a district, a help box, cash and wanted stars. Plain canvas and
   DOM, so it costs next to nothing. */
import { WHEEL } from "../data/weapons.js?v=dev";
import { DISTRICT_NAMES, waterline, promenade, inMarina, BRIDGE, MARINA } from "./world.js?v=dev";

const S = 1.25;   // map pixels per metre (expanded 860m island)

export function drawMap(world) {
  const { EDGE, PIER, map } = world, pad = 60;
  const x0 = EDGE.w - pad, z0 = EDGE.n - pad, x1 = Math.max(EDGE.e + pad, BRIDGE.x1 + 30), z1 = PIER.z1 + 30;
  const c = document.createElement("canvas"); c.width = Math.ceil((x1 - x0) * S); c.height = Math.ceil((z1 - z0) * S);
  const g = c.getContext("2d"), X = (x) => (x - x0) * S, Z = (z) => (z - z0) * S;
  const poly = (P, fill, stroke, lw) => {
    g.beginPath(); P.forEach((p, k) => (k ? g.lineTo(X(p.x), Z(p.z)) : g.moveTo(X(p.x), Z(p.z)))); g.closePath();
    if (fill) { g.fillStyle = fill; g.fill(); }
    if (stroke) { g.strokeStyle = stroke; g.lineWidth = lw || 2; g.stroke(); }
  };
  // Deep Vela Keys coastal ocean + subtle nautical bathymetry grid
  g.fillStyle = "#0A2236"; g.fillRect(0, 0, c.width, c.height);
  g.strokeStyle = "rgba(25, 195, 177, 0.08)"; g.lineWidth = 1;
  const step = 80 * S;
  g.beginPath();
  for (let gx = 0; gx < c.width; gx += step) { g.moveTo(gx, 0); g.lineTo(gx, c.height); }
  for (let gz = 0; gz < c.height; gz += step) { g.moveTo(0, gz); g.lineTo(c.width, gz); }
  g.stroke();

  // Warm coastal beach sand west and east of Marina Basin (never covering Marina water)
  const drawSand = (xa, xb) => {
    g.fillStyle = "#6F644C"; g.beginPath(); g.moveTo(X(xa), Z(promenade(xa)));
    for (let x = xa; x <= xb; x += 4) g.lineTo(X(x), Z(waterline(x)));
    for (let x = xb; x >= xa; x -= 4) g.lineTo(X(x), Z(promenade(x)));
    g.closePath(); g.fill();
  };
  drawSand(EDGE.w - 25, MARINA.x0);
  drawSand(MARINA.x1, EDGE.e + 20);

  // Slate-navy landmass + crisp shoreline contour
  poly(map.outline, "#172A3D", "#284A66", 2.5);
  // Tint the waterfront north of North Shore Drive on the cached basemap.
  g.save();
  g.clip();
  poly([{x:-420,z:-580},{x:420,z:-580},{x:420,z:-369},{x:-420,z:-369}], "#214341");
  g.restore();
  for (const P of map.parks) poly(P, "#16634D");
  for (const [a,b] of map.paths || []) {
    g.beginPath(); g.moveTo(X(a.x),Z(a.z)); g.lineTo(X(b.x),Z(b.z));
    g.lineWidth=3*S; g.strokeStyle="#b5c395"; g.stroke();
  }
  for (const P of map.lots) poly(P, "#122334");

  // Deterministic building footprints (beneath arterials for clean vector clarity)
  for (const b of map.buildings) {
    poly(b.pts, b.h > 40 ? "#36536b" : "#294154", b.h > 40 ? "rgba(72,112,148,.35)" : null, 1);
  }
  for (const P of map.pools) poly(P, "#1E8BA8");

  // Road hierarchy: local streets (#1E4159) then crisp salt-sand arterial avenues (#B9C0C6)
  g.lineCap = "round"; g.lineJoin = "round";
  const local = [], arterial = [];
  for (const r of map.roads) (r.w >= 10 ? arterial : local).push(r);
  for (const [list, casing, fill, extra] of [
    [local, "#102334", "#829eab", 2.5],
    [arterial, "#0E2030", "#B9C0C6", 4.5]
  ]) {
    for (const [col, ex] of [[casing, extra], [fill, 0]]) {
      g.strokeStyle = col;
      for (const r of list) {
        g.lineWidth = Math.max(1.5, (r.w + ex) * S); g.beginPath();
        r.pts.forEach((p, k) => (k ? g.lineTo(X(p.x), Z(p.z)) : g.moveTo(X(p.x), Z(p.z)))); g.stroke();
      }
    }
  }

  // Connected Mainland Viaduct Bridge
  g.fillStyle = "#B9C0C6";
  g.fillRect(X(BRIDGE.x0), Z(BRIDGE.zc - BRIDGE.hw), (BRIDGE.x1 - BRIDGE.x0) * S, BRIDGE.hw * 2 * S);
  g.strokeStyle = "#FFD36E"; g.lineWidth = 1.6;
  g.beginPath(); g.moveTo(X(BRIDGE.x0), Z(BRIDGE.zc)); g.lineTo(X(BRIDGE.x1 - 10), Z(BRIDGE.zc)); g.stroke();

  // Marina finger piers + Tideline Pier
  g.fillStyle = "#5B788E";
  g.fillRect(X(MARINA.x0), Z(MARINA.z0), (MARINA.x1 - MARINA.x0) * S, 4 * S);
  for (const fx of [MARINA.x0 + 24, MARINA.x0 + 60, MARINA.x0 + 96, MARINA.x0 + 130]) g.fillRect(X(fx - 1.3), Z(MARINA.z0 + 4), 2.6 * S, 58 * S);
  g.fillStyle = "#9BA5AC";
  g.fillRect(X(PIER.x0), Z(PIER.z0), (PIER.x1 - PIER.x0) * S, (PIER.z1 - PIER.z0) * S);
  return { canvas: c, x0, z0 };
}

// a house mark: roof and walls, centred on 0,0, s = half width
function house(g, s) {
  g.fillStyle = "#19C3B1"; g.strokeStyle = "#0A0A0A"; g.lineWidth = 2.5;
  g.beginPath(); g.moveTo(-s, -s * 0.1); g.lineTo(0, -s * 1.05); g.lineTo(s, -s * 0.1); g.lineTo(s * 0.75, -s * 0.1); g.lineTo(s * 0.75, s); g.lineTo(-s * 0.75, s); g.lineTo(-s * 0.75, -s * 0.1); g.closePath(); g.fill(); g.stroke();
  g.fillStyle = "#0A0A0A"; g.fillRect(-s * 0.22, s * 0.3, s * 0.44, s * 0.7);
}
// map icons: a coloured tile with a pictogram, centred on 0,0, s = half width. Shared by the pause map and its legend.
export const ICONS = {
  hospital: ["#E5484D", "#fff"], bank: ["#3fae7a", "#0A0A0A"], precinct: ["#3C6EFF", "#fff"], gunshop: ["#f09a30", "#0A0A0A"], club: ["#ff3ea5", "#0A0A0A"],
  garage: ["#d8b838", "#0A0A0A"], marina: ["#3fb2c8", "#0A0A0A"], baitshop: ["#58b88a", "#0A0A0A"], store: ["#b48cff", "#0A0A0A"]
};
const KIND_ICON = { liquor: "store" };
export function mapIcon(g, kind, s) {
  kind = KIND_ICON[kind] || kind;
  g.save(); g.lineJoin = "round"; g.lineCap = "round";
  if (kind === "you") {
    g.fillStyle = "#19C3B1"; g.strokeStyle = "#0A0A0A"; g.lineWidth = Math.max(2, s * 0.22); const k = s / 14;
    g.beginPath(); g.moveTo(0, -14 * k); g.lineTo(10 * k, 10 * k); g.lineTo(0, 5 * k); g.lineTo(-10 * k, 10 * k); g.closePath(); g.fill(); g.stroke();
  } else if (kind === "dest") {
    g.fillStyle = "#FFD36E"; g.strokeStyle = "#0A0A0A"; g.lineWidth = Math.max(2, s * 0.22);
    g.beginPath(); g.moveTo(0, -s * 0.15); g.lineTo(0, -s); g.stroke();
    g.beginPath(); g.arc(0, s * 0.3, s * 0.6, 0, Math.PI * 2); g.fill(); g.stroke();
  } else if (kind === "home") {
    house(g, s);
  } else if (ICONS[kind]) {
    const [bg, ink] = ICONS[kind], u = s * 0.62, rr = s * 0.28;
    g.fillStyle = bg; g.strokeStyle = "#0A0A0A"; g.lineWidth = Math.max(2, s * 0.25);
    g.beginPath(); g.moveTo(-s + rr, -s); g.arcTo(s, -s, s, s, rr); g.arcTo(s, s, -s, s, rr); g.arcTo(-s, s, -s, -s, rr); g.arcTo(-s, -s, s, -s, rr); g.closePath(); g.fill(); g.stroke();
    g.scale(u, u); g.fillStyle = ink; g.strokeStyle = ink; g.lineWidth = 0.2;
    const P = (pts) => { g.beginPath(); g.moveTo(pts[0], pts[1]); for (let i = 2; i < pts.length; i += 2) g.lineTo(pts[i], pts[i + 1]); g.closePath(); g.fill(); };
    if (kind === "hospital") {   // a cross
      g.fillRect(-0.28, -0.85, 0.56, 1.7); g.fillRect(-0.85, -0.28, 1.7, 0.56);
    } else if (kind === "precinct") {   // a badge
      P([0, -0.95, 0.8, -0.6, 0.72, 0.25, 0, 0.95, -0.72, 0.25, -0.8, -0.6]);
      g.fillStyle = bg; g.beginPath(); for (let i = 0; i < 10; i++) { const a = -Math.PI / 2 + i * Math.PI / 5, r = i % 2 ? 0.17 : 0.4; g.lineTo(Math.cos(a) * r, -0.02 + Math.sin(a) * r); } g.closePath(); g.fill();
    } else if (kind === "bank") {   // a pillared bank front
      P([0, -0.95, 0.95, -0.45, -0.95, -0.45]);
      for (const x of [-0.62, -0.2, 0.2, 0.62]) g.fillRect(x - 0.11, -0.3, 0.22, 0.85);
      g.fillRect(-0.95, 0.62, 1.9, 0.26);
    } else if (kind === "gunshop") {   // a pistol
      P([-0.95, -0.55, 0.85, -0.55, 0.85, -0.05, 0.62, -0.05, 0.72, 0.85, 0.2, 0.85, 0.12, -0.05, -0.95, -0.05]);
      g.lineWidth = 0.14; g.beginPath(); g.moveTo(0.12, 0.05); g.quadraticCurveTo(-0.1, 0.45, -0.2, 0.05); g.stroke();
    } else if (kind === "club") {   // a cocktail glass
      P([-0.85, -0.75, 0.85, -0.75, 0.09, 0.05, 0.09, 0.6, 0.5, 0.72, 0.5, 0.86, -0.5, 0.86, -0.5, 0.72, -0.09, 0.6, -0.09, 0.05]);
      g.fillStyle = bg; g.beginPath(); g.arc(0.35, -0.5, 0.14, 0, Math.PI * 2); g.fill();
    } else if (kind === "garage") {   // a wrench
      g.rotate(Math.PI / 4); g.fillRect(-0.16, -0.25, 0.32, 1.25);
      g.beginPath(); g.arc(0, -0.48, 0.44, 0, Math.PI * 2); g.fill();
      g.fillStyle = bg; g.fillRect(-0.15, -1.0, 0.3, 0.55);
    } else if (kind === "marina") {   // an anchor
      g.lineWidth = 0.18;
      g.beginPath(); g.arc(0, -0.7, 0.18, 0, Math.PI * 2); g.stroke();
      g.beginPath(); g.moveTo(0, -0.52); g.lineTo(0, 0.88); g.moveTo(-0.42, -0.28); g.lineTo(0.42, -0.28); g.stroke();
      g.beginPath(); g.arc(0, 0.22, 0.66, 0.08 * Math.PI, 0.92 * Math.PI); g.stroke();
      P([0.66, 0.0, 0.88, 0.32, 0.48, 0.32]); P([-0.66, 0.0, -0.88, 0.32, -0.48, 0.32]);
    } else if (kind === "baitshop") {   // a fish
      g.beginPath(); g.ellipse(-0.18, 0, 0.62, 0.38, 0, 0, Math.PI * 2); g.fill();
      P([0.3, 0, 0.92, -0.45, 0.92, 0.45]);
      g.fillStyle = bg; g.beginPath(); g.arc(-0.5, -0.08, 0.09, 0, Math.PI * 2); g.fill();
    } else if (kind === "store") {   // a shopping basket
      g.lineWidth = 0.16; g.beginPath(); g.arc(0, -0.15, 0.52, Math.PI * 1.05, Math.PI * 1.95); g.stroke();
      g.fillRect(-0.95, -0.2, 1.9, 0.24);
      P([-0.8, 0.04, 0.8, 0.04, 0.6, 0.85, -0.6, 0.85]);
      g.strokeStyle = bg; g.lineWidth = 0.13; g.beginPath();
      for (const x of [-0.3, 0, 0.3]) { g.moveTo(x, 0.2); g.lineTo(x * 0.85, 0.7); }
      g.stroke();
    }
  }
  g.restore();
}
// paint every <canvas data-icon="kind"> (the map legend) with its icon
export function paintIcons(root = document) {
  for (const c of root.querySelectorAll("canvas[data-icon]")) {
    const g = c.getContext("2d"), d = c.width;
    g.clearRect(0, 0, d, d); g.save(); g.translate(d / 2, d / 2); mapIcon(g, c.dataset.icon, d / 2 - 3); g.restore();
  }
}
export class Hud {
  constructor(root, world, sfx) {
    this.root = root; this.world = world; this.sfx = sfx || null; this.map = drawMap(world);
    try { paintIcons(); } catch (e) {}
    this.dash=document.createElement("div");
    this.dash.className="driver-dash";
    this.dash.hidden=true;
    this.dash.innerHTML='<span></span><strong></strong><small>MPH</small><i></i>';
    [this.gear,this.mph,,this.revs]=this.dash.children;
    root.appendChild(this.dash);
    this.radar = root.querySelector(".radar"); this.g = this.radar.getContext("2d");
    this.radarDist = root.querySelector(".radar-dist");
    this.dest = null; this.route = null; this._roadGraph = null; this._routeOrigin = null;
    this.areaEl = root.querySelector(".area"); this.area = null;
    this.cashEl = root.querySelector(".cash"); this.starsEl = root.querySelector(".stars");
    this._cash = 4820; this._cashReady = false; this.wanted = 0;
    try { const saved = localStorage.getItem("lowtide_cash"); if (saved!==null && Number.isFinite(+saved) && +saved >= 0) this._cash = Math.round(+saved); } catch (e) { /* */ }
    if (this.cashEl && this.cashEl.parentElement && !this.cashEl.parentElement.classList.contains("cash-wrap")) {
      const wrap = document.createElement("div"); wrap.className = "cash-wrap";
      this.cashEl.parentElement.insertBefore(wrap, this.cashEl);
      wrap.appendChild(this.cashEl);
      this.cashWrap = wrap;
    } else if (this.cashEl) {
      this.cashWrap = this.cashEl.parentElement;
    }
    this._cashShown = this._cash;
    this._renderCashStatic(this._cash);
    this._cashReady = true;
    this.setWanted(0);
    // Kevlar armor bar right next to health bar
    const hp = root.querySelector(".health");
    if (hp && !root.querySelector(".armor")) {
      const ab = document.createElement("div"); ab.className = "armor"; ab.innerHTML = "<i></i>";
      hp.parentElement.insertBefore(ab, hp);
      this.armorEl = ab; this.armorBar = ab.querySelector("i");
    }
    this.setArmor(0);
  }
  get cash() { return this._cash; }
  set cash(val) { this.setCash(val); }
  setCash(val, silent = false) {
    const prev = this._cash;
    const next = Math.max(0, Math.round(Number(val) || 0));
    const actual = next - prev;
    this._cash = next;
    if (!this.served) try { localStorage.setItem("lowtide_cash", String(this._cash)); } catch (e) { /* */ }
    if (!this.cashEl || !this._cashReady) return this._cash;
    if (silent || actual === 0) {
      this._cashShown = next;
      if (silent) this._renderCashStatic(next);
      return this._cash;
    }
    const from = this._cashShown ?? prev;
    this._cashShown = next;
    this._animateCash(from, next, actual);
    return this._cash;
  }
  _renderCashStatic(val) {
    if (!this.cashEl) return;
    const str = "$" + Math.max(0, Math.round(val)).toLocaleString("en-US");
    this.cashEl.innerHTML = "";
    for (let i = 0; i < str.length; i++) {
      const s = document.createElement("span");
      s.className = "c-sym";
      s.textContent = str[i];
      this.cashEl.appendChild(s);
    }
  }
  addCash(delta) {
    return this.setCash(this._cash + delta);
  }
  _animateCash(from, to, delta) {
    if (this._cashRaf) { cancelAnimationFrame(this._cashRaf); this._cashRaf = 0; }
    if (this._cashBumpT) { clearTimeout(this._cashBumpT); this._cashBumpT = 0; }
    if (this._cashDeltaEl) { this._cashDeltaEl.remove(); this._cashDeltaEl = null; }
    const el = this.cashEl, wrap = this.cashWrap, add = delta > 0;
    el.classList.remove("bump-add", "bump-sub");

    // Build per-digit odometer columns aligned by place value (ones = 0, tens = 1, hundreds = 2, ...)
    const s0 = String(Math.max(0, Math.round(from)));
    const s1 = String(Math.max(0, Math.round(to)));
    const maxLen = Math.max(s0.length, s1.length);
    el.innerHTML = "";
    const dollar = document.createElement("span"); dollar.className = "c-sym"; dollar.textContent = "$";
    el.appendChild(dollar);

    const reels = [], fades = [];
    for (let p = maxLen - 1; p >= 0; p--) {
      const c0 = p < s0.length ? +s0[s0.length - 1 - p] : null;
      const c1 = p < s1.length ? +s1[s1.length - 1 - p] : null;

      if (c0 !== null && c0 === c1) {
        const s = document.createElement("span"); s.className = "c-sym"; s.textContent = String(c1);
        el.appendChild(s);
      } else {
        const slot = document.createElement("span"); slot.className = "c-slot rolling";
        const strip = document.createElement("span"); strip.className = "c-strip";
        let seq, fromIdx, toIdx, steps;
        if (c0 !== null && c1 !== null) {
          if (add) {
            seq = [c0]; let cur = c0;
            while (cur !== c1) { cur = (cur + 1) % 10; seq.push(cur); }
            fromIdx = 0; toIdx = seq.length - 1; steps = seq.length - 1;
          } else {
            const down = [c0]; let cur = c0;
            while (cur !== c1) { cur = (cur + 9) % 10; down.push(cur); }
            seq = down.reverse();
            fromIdx = seq.length - 1; toIdx = 0; steps = seq.length - 1;
          }
        } else if (c0 === null && c1 !== null) {
          // New leading digit rolls up from below
          seq = ["\u00A0", c1]; fromIdx = 0; toIdx = 1; steps = 1;
        } else {
          // Disappearing leading digit rolls down out of view
          seq = ["\u00A0", c0]; fromIdx = 1; toIdx = 0; steps = 1;
        }
        for (let k = 0; k < seq.length; k++) {
          const sp = document.createElement("span"); sp.textContent = String(seq[k]);
          strip.appendChild(sp);
        }
        slot.appendChild(strip); el.appendChild(slot);
        strip.style.transform = `translate3d(0,${-fromIdx * 1.18}em,0)`;
        reels.push({ p, slot, strip, fromIdx, toIdx, steps, lastStep: 0, appearing: c0 === null, disappearing: c1 === null });
      }

      if (p > 0 && p % 3 === 0) {
        const has0 = s0.length > p, has1 = s1.length > p;
        const cm = document.createElement("span"); cm.className = "c-sym"; cm.textContent = ",";
        if (has0 !== has1) { cm.style.opacity = has0 ? "1" : "0"; fades.push({ el: cm, show: has1 }); }
        el.appendChild(cm);
      }
    }

    // Stagger reels right-to-left (smallest changed digit starts first, higher places follow smoothly)
    reels.sort((a, b) => a.p - b.p);
    const rollStart = add ? 270 : 0;
    let totalSteps = 0, rollEnd = rollStart;
    reels.forEach((r, idx) => {
      r.delay = rollStart + idx * 46;
      r.dur = Math.min(620, 320 + r.steps * 55);
      totalSteps += r.steps;
      rollEnd = Math.max(rollEnd, r.delay + r.dur);
    });

    // Floating delta badge below the balance
    let deltaEl = null;
    if (wrap) {
      deltaEl = document.createElement("div");
      deltaEl.className = "cash-delta " + (add ? "add" : "sub");
      deltaEl.textContent = (add ? "+$" : "-$") + Math.abs(delta).toLocaleString("en-US");
      deltaEl.style.opacity = "0";
      wrap.appendChild(deltaEl);
      this._cashDeltaEl = deltaEl;
    }

    const easeOut = (t) => 1 - Math.pow(1 - t, 3.4);
    const easeIn = (t) => t * t * t;
    const totalDur = add ? Math.max(rollEnd + 220, 760) : Math.max(rollEnd + 460, 1280);
    const t0 = performance.now();
    let bumped = false, unbumped = false, doneSfx = false, lastTick = 0, tickIdx = 0;

    const frame = (now) => {
      const elapsed = now - t0;

      // Highlight balance size + glow while rolling
      if (!bumped && elapsed >= rollStart) {
        bumped = true;
        el.classList.add(add ? "bump-add" : "bump-sub");
      }
      if (!unbumped && elapsed >= rollEnd + 140) {
        unbumped = true;
        el.classList.remove("bump-add", "bump-sub");
      }

      // Animate floating delta badge: rises INTO balance on add, emerges OUT OF balance on deduct
      if (deltaEl) {
        if (add) {
          if (elapsed < 190) {
            const k = easeOut(elapsed / 190);
            deltaEl.style.opacity = String(k);
            deltaEl.style.transform = `translate3d(0,${(16 - 14 * k).toFixed(2)}px,0) scale(${(0.84 + 0.19 * k).toFixed(3)})`;
          } else if (elapsed < 265) {
            const k = (elapsed - 190) / 75;
            deltaEl.style.opacity = "1";
            deltaEl.style.transform = `translate3d(0,2px,0) scale(${(1.03 - 0.03 * k).toFixed(3)})`;
          } else if (elapsed < 485) {
            const k = easeIn((elapsed - 265) / 220);
            deltaEl.style.opacity = String(Math.max(0, 1 - k * 1.05));
            deltaEl.style.transform = `translate3d(0,${(2 - 24 * k).toFixed(2)}px,0) scale(${(1 - 0.28 * k).toFixed(3)})`;
          } else {
            deltaEl.style.opacity = "0";
          }
        } else {
          if (elapsed < 290) {
            const k = easeOut(elapsed / 290);
            deltaEl.style.opacity = String(k);
            deltaEl.style.transform = `translate3d(0,${(-20 + 24 * k).toFixed(2)}px,0) scale(${(0.76 + 0.27 * k).toFixed(3)})`;
          } else if (elapsed < 920) {
            const k = (elapsed - 290) / 630;
            deltaEl.style.opacity = "1";
            deltaEl.style.transform = `translate3d(0,${(4 + 2 * k).toFixed(2)}px,0) scale(${(1.03 - 0.03 * k).toFixed(3)})`;
          } else if (elapsed < 1260) {
            const k = easeIn((elapsed - 920) / 340);
            deltaEl.style.opacity = String(Math.max(0, 1 - k));
            deltaEl.style.transform = `translate3d(0,${(6 + 13 * k).toFixed(2)}px,0) scale(${(1 - 0.08 * k).toFixed(3)})`;
          } else {
            deltaEl.style.opacity = "0";
          }
        }
      }

      // Animate each changed digit reel + trigger tick SFX on digit crossings
      for (let i = 0; i < reels.length; i++) {
        const r = reels[i];
        const raw = Math.max(0, Math.min(1, (elapsed - r.delay) / r.dur));
        const k = easeOut(raw);
        const pos = r.fromIdx + (r.toIdx - r.fromIdx) * k;
        r.strip.style.transform = `translate3d(0,${(-pos * 1.18).toFixed(4)}em,0)`;
        if (r.appearing) r.slot.style.opacity = String(Math.min(1, raw * 2.2));
        else if (r.disappearing) r.slot.style.opacity = String(Math.max(0, 1 - raw * 1.4));
        if (raw >= 1 && r.slot.classList.contains("rolling")) r.slot.classList.remove("rolling");

        const curStep = Math.floor(k * r.steps + 0.001);
        if (curStep > r.lastStep) {
          r.lastStep = curStep;
          if (this.sfx && this.sfx.cashTick && now - lastTick >= 36) {
            lastTick = now;
            this.sfx.cashTick(add ? 1 : -1, tickIdx++, Math.max(1, totalSteps));
          }
        }
      }

      for (let i = 0; i < fades.length; i++) {
        const f = fades[i], raw = Math.max(0, Math.min(1, (elapsed - rollStart) / 260));
        f.el.style.opacity = String(f.show ? raw : 1 - raw);
      }

      if (!doneSfx && elapsed >= rollEnd) {
        doneSfx = true;
        if (this.sfx && this.sfx.cashDone) this.sfx.cashDone(add ? 1 : -1, Math.abs(delta));
      }

      if (elapsed < totalDur) {
        this._cashRaf = requestAnimationFrame(frame);
      } else {
        this._cashRaf = 0;
        el.classList.remove("bump-add", "bump-sub");
        if (this._cashDeltaEl === deltaEl && deltaEl) { deltaEl.remove(); this._cashDeltaEl = null; }
        this._renderCashStatic(to);
      }
    };
    this._cashRaf = requestAnimationFrame(frame);
  }
  setArmor(val) {
    const a = Math.max(0, Math.min(100, val || 0));
    if (this.armorEl) this.armorEl.style.display = a > 0 ? "block" : "none";
    if (this.armorBar) this.armorBar.style.transform = `scaleX(${a / 100})`;
  }
  /* key tips, open-world style: a box top left, one at a time, queued. {Key} becomes a key cap.
     tipOnce shows a tip the first time only (remembered in localStorage). */
  tip(text, ms) {
    (this.tq || (this.tq = [])).push([text, ms || 6500 + text.length * 25]);
    if (!this.tOn) this.nextTip();
  }
  nextTip() {
    const el = this.tEl || (this.tEl = this.root.querySelector(".help")), n = this.tq.shift();
    if (!el || !n) { this.tOn = false; return; }
    this.tOn = true;
    el.innerHTML = n[0].replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/\{([^}]+)\}/g, "<kbd>$1</kbd>");
    el.classList.add("on"); if (this.sfxTip) this.sfxTip();
    clearTimeout(this.tT); this.tT = setTimeout(() => { el.classList.remove("on"); this.tT = setTimeout(() => this.nextTip(), 500); }, n[1]);
  }
  // a notification that can't wait its turn: shown now, in the same box
  notify(text, ms) { this.tq = []; clearTimeout(this.tT); this.tOn = false; this.tip(text, ms); }
  tipOnce(key, text) {
    let seen = []; try { seen = JSON.parse(localStorage.getItem("lowtide_tips") || "[]"); } catch (e) { /* private mode: show it */ }
    if (seen.includes(key) || (this.tSeen || (this.tSeen = new Set())).has(key)) return;
    this.tSeen.add(key); seen.push(key); try { localStorage.setItem("lowtide_tips", JSON.stringify(seen)); } catch (e) { /* fine */ }
    this.tip(text);
  }
  // a line of overheard speech, bottom centre, like film subtitles
  // opt.priority: a police broadcast; it holds the line until it's been read, and nothing else replaces it meanwhile
  subtitle(text, opt) {
    const el = this.subEl || (this.subEl = this.root.querySelector(".subtitle"));
    if (!el) return;
    const now = performance.now(), hold = 2400 + text.length * 45;
    if (!(opt && opt.priority) && now < (this.subLock || 0)) return;
    if (opt && opt.priority) this.subLock = now + 1200 + text.length * 62;
    el.textContent = text; el.classList.add("on"); el.classList.toggle("pa", !!(opt && opt.priority));
    clearTimeout(this.subT); this.subT = setTimeout(() => el.classList.remove("on", "pa"), Math.max(hold, opt && opt.priority ? this.subLock - now : 0));
  }
  // armed: { name, ammo, left, reloading } or null
  weapon(w) {
    const el = this.wEl || (this.wEl = this.root.querySelector(".weapon")); if (!el) return;
    el.hidden = !w; if (!w) return;
    const k = w.id + w.ammo + "/" + w.left + (w.reloading ? "r" : ""); if (k === this.wKey) return; this.wKey = k;
    el.dataset.w = w.id;
    el.querySelector("b").textContent = w.melee ? "" : w.ammo; el.querySelector("span").textContent = w.melee ? w.name : "/ " + w.left; el.classList.toggle("reloading", !!w.reloading);
  }
  // shown while aiming; ticks open with spread, lock ring shows active lock-on, tint reflects head/limb/body
  reticle(alpha, spreadPx, target, opt) {
    const el = this.rEl || (this.rEl = this.root.querySelector(".reticle")); if (!el) return;
    const o = alpha > 0.3 ? 1 : 0, s = Math.round(4 + Math.min(40, spreadPx));
    const locked = !!(opt && opt.locked);
    const zone = (opt && opt.zone) || "";
    const isHead = zone === "head";
    const isLimb = zone === "legL" || zone === "legR" || zone === "armL" || zone === "armR";
    if (o !== this.rO) { el.style.opacity = o; this.rO = o; }
    if (s !== this.rS) { el.style.setProperty("--s", s + "px"); this.rS = s; }
    if (target !== this.rT) { el.classList.toggle("target", target); this.rT = target; }
    if (locked !== this.rL) { el.classList.toggle("locked", locked); this.rL = locked; }
    if (isHead !== this.rH) { el.classList.toggle("head", isHead); this.rH = isHead; }
    if (isLimb !== this.rM) { el.classList.toggle("limb", isLimb); this.rM = isLimb; }
  }
  // the weapon wheel: open, the selected place (0..7, clockwise from the top), what you carry
  wheel(open, sel, list) {
    const el = this.whEl || (this.whEl = this.root.querySelector(".wheel")); if (!el) return;
    if (!this.wsl) {
      const ICON = { null: '<svg viewBox="0 0 40 40"><path d="M9 14q0-4 4-4h3q2-3 5-1 3-2 5 1 4-1 5 3v12q0 9-9 9h-5q-8 0-8-8z"/></svg>',
        pistol: this.root.querySelector(".i-pistol").outerHTML, shotgun: this.root.querySelector(".i-shotgun").outerHTML, melee: this.root.querySelector(".i-melee").outerHTML,
        machete: this.root.querySelector(".i-machete") ? this.root.querySelector(".i-machete").outerHTML : "" };
      const NAMES = ["Unarmed", "Melee", "Pistol", "SMG", "Shotgun", "Rifle", "Sniper", "Machete"], IDS = WHEEL;
      this.wsl = IDS.map((id, i) => {
        const d = document.createElement("div"); d.className = "ws"; d.style.setProperty("--a", (i * 45) + "deg");
        d.innerHTML = (ICON[id] || "") + "<small>" + NAMES[i] + "</small>"; d.dataset.id = id; el.appendChild(d); return d;
      });
      this.wsl.forEach((d) => { const s = d.querySelector("svg"); if (s) s.removeAttribute("class"); });
    }
    if (open !== this.wOpen) { el.classList.toggle("on", open); this.wOpen = open; }
    if (!open) return;
    const have = new Set(["null"].concat(list.map((w) => w.id))), key = sel + "|" + list.map((w) => w.ammo + "/" + w.left).join(",");
    if (key === this.wK) return; this.wK = key;
    this.wsl.forEach((d, i) => { d.classList.toggle("on", i === sel); d.classList.toggle("empty", !have.has(d.dataset.id)); });
    const w = list.find((x) => x.id === this.wsl[sel].dataset.id);
    el.querySelector(".wc b").textContent = w ? w.name : "Unarmed"; el.querySelector(".wc span").textContent = w && !w.melee ? w.ammo + " / " + w.left : "";
  }
  hitmark(kill, head, incap) {
    const el = this.hEl || (this.hEl = this.root.querySelector(".hitmark")); if (!el) return;
    el.classList.toggle("kill", !!kill); el.classList.toggle("head", !!head); el.classList.toggle("incap", !!incap && !kill && !head);
    el.getAnimations().forEach((a) => a.cancel());
    el.animate([{ opacity: 1, scale: 1.25 }, { opacity: 1, scale: 1, offset: 0.25 }, { opacity: 0, scale: 1 }], { duration: head ? 900 : incap ? 700 : kill ? 420 : 260, easing: "cubic-bezier(.16,1,.3,1)" });
  }
  setWanted(n) {
    this.wanted = n;
    // a sixth slot only exists once you've earned it: nothing hints at it before
    this.starsEl.innerHTML = [0, 1, 2, 3, 4].map((i) => `<i class="${i < n ? "on" : ""}">★</i>`).join("") + (n >= 6 ? `<i class="on six">★</i>` : "");
    this.starsEl.classList.toggle("six", n >= 6);
    this.starsEl.style.visibility = n ? "visible" : "hidden";
  }
  showArea(key) {
    if (key === this.area) return; this.area = key;
    const el = this.areaEl;
    el.innerHTML = `<b>${DISTRICT_NAMES[key] || key}</b><span>Vela Keys</span>`;
    el.getAnimations().forEach((a) => a.cancel());
    el.animate([{ opacity: 0, transform: "translateY(10px)" }, { opacity: 1, transform: "none", offset: 0.12 }, { opacity: 1, transform: "none", offset: 0.8 }, { opacity: 0, transform: "none" }],
      { duration: 4200, easing: "cubic-bezier(.16,1,.3,1)", fill: "forwards" });
  }
  // under the stars: the police have your description (person) / the bank's cameras have you (camera)
  wantedFlags(desc, cam) {
    const r = this.flagsEl || (this.flagsEl = this.root.querySelector(".wflags")); if (!r) return;
    const k = (desc ? 1 : 0) | (cam ? 2 : 0); if (k === this._flags) return;
    const was = this._flags || 0; this._flags = k;
    for (const [cls, bit] of [["wf-desc", 1], ["wf-cam", 2]]) {
      const el = r.querySelector("." + cls); if (!el) continue;
      el.hidden = !(k & bit);
      if ((k & bit) && !(was & bit)) { el.classList.remove("pop"); void el.offsetWidth; el.classList.add("pop"); }
    }
  }
  // wanted: the stars flash while they've lost sight of you; the search area on the radar; cop blips
  searching(on) { this.starsEl.classList.toggle("search", !!on); }
  searchArea(a) { this.search = a; }
  policeStatus(text,progress=0) {
    if (!this.polEl) {
      if (!text) return;
      this.polEl=document.createElement("div");
      this.polEl.className="dispatch-status";
      this.polLabel=document.createElement("span");
      this.polMeter=document.createElement("i");
      this.polEl.append(this.polLabel,this.polMeter);
      this.root.appendChild(this.polEl);
    }
    if (this._polText!==text) {
      this._polText=text;
      this.polEl.hidden=!text;
      this.polLabel.textContent=text;
    }
    // Quantize updates so an unchanged status does no DOM work.
    const percent=Math.round(Math.max(0,Math.min(1,progress))*100);
    if (this._polProgress!==percent) {
      this._polProgress=percent;
      this.polMeter.style.transform="scaleX("+(percent*.01)+")";
    }
  }
  /* Lightweight street-graph GPS router from world.map.roads */
  _buildRoadGraph() {
    if (this._roadGraph) return this._roadGraph;
    const nodes = [], adj = [], CELL = 6;
    const keyMap = new Map();
    const getNode = (x, z) => {
      const kx = Math.round(x / CELL), kz = Math.round(z / CELL), k = kx + "," + kz;
      let id = keyMap.get(k);
      if (id === undefined) {
        id = nodes.length;
        nodes.push({ x, z });
        adj.push([]);
        keyMap.set(k, id);
      }
      return id;
    };
    const link = (a, b) => {
      if (a === b) return;
      const d = Math.hypot(nodes[a].x - nodes[b].x, nodes[a].z - nodes[b].z);
      if (d < 0.5) return;
      if (!adj[a].some((e) => e.to === b)) adj[a].push({ to: b, d });
      if (!adj[b].some((e) => e.to === a)) adj[b].push({ to: a, d });
    };
    const roads = (this.world.map && this.world.map.roads) || [];
    for (const r of roads) {
      const pts = r.pts;
      if (!pts || pts.length < 2) continue;
      for (let i = 0; i < pts.length - 1; i++) {
        const p0 = pts[i], p1 = pts[i + 1];
        const segLen = Math.hypot(p1.x - p0.x, p1.z - p0.z);
        const steps = Math.max(1, Math.round(segLen / 32));
        let prev = getNode(p0.x, p0.z);
        for (let s = 1; s <= steps; s++) {
          const t = s / steps;
          const cur = getNode(p0.x + (p1.x - p0.x) * t, p0.z + (p1.z - p0.z) * t);
          link(prev, cur);
          prev = cur;
        }
      }
    }
    this._roadGraph = { nodes, adj };
    return this._roadGraph;
  }
  _computeRoute(px, pz, tx, tz) {
    const direct = [{ x: px, z: pz }, { x: tx, z: tz }];
    if (Math.hypot(tx - px, tz - pz) < 42) return direct;
    const { nodes, adj } = this._buildRoadGraph();
    if (!nodes.length) return direct;
    let sId = -1, gId = -1, sBest = Infinity, gBest = Infinity;
    for (let i = 0; i < nodes.length; i++) {
      const ds = Math.hypot(nodes[i].x - px, nodes[i].z - pz);
      if (ds < sBest) { sBest = ds; sId = i; }
      const dg = Math.hypot(nodes[i].x - tx, nodes[i].z - tz);
      if (dg < gBest) { gBest = dg; gId = i; }
    }
    if (sId < 0 || gId < 0 || sId === gId || sBest > 140 || gBest > 140) return direct;
    const n = nodes.length;
    const dist = new Float32Array(n).fill(Infinity);
    const prev = new Int32Array(n).fill(-1);
    const seen = new Uint8Array(n);
    dist[sId] = 0;
    const pq = [sId];
    let guard = 0;
    while (pq.length && guard++ < 1200) {
      let bestIdx = 0;
      for (let i = 1; i < pq.length; i++) if (dist[pq[i]] < dist[pq[bestIdx]]) bestIdx = i;
      const u = pq.splice(bestIdx, 1)[0];
      if (seen[u]) continue;
      seen[u] = 1;
      if (u === gId) break;
      const edges = adj[u];
      for (let i = 0; i < edges.length; i++) {
        const v = edges[i].to, nd = dist[u] + edges[i].d;
        if (nd < dist[v]) { dist[v] = nd; prev[v] = u; pq.push(v); }
      }
    }
    if (prev[gId] < 0) return direct;
    const path = [{ x: tx, z: tz }];
    let cur = gId;
    while (cur >= 0) {
      path.push(nodes[cur]);
      if (cur === sId) break;
      cur = prev[cur];
    }
    path.push({ x: px, z: pz });
    path.reverse();
    return path;
  }
  _fmtDist(m) {
    if (m < 400) return Math.round(m) + " m";
    return (m / 1609.34).toFixed(2) + " mi";
  }
  setDestination(spot, player) {
    if (!spot || !spot.ok) { this.clearDestination(); return null; }
    this.dest = Object.assign({}, spot);
    this._routeOrigin = null;
    if (player) this._ensureRoute(player);
    return this.dest;
  }
  clearDestination() {
    this.dest = null;
    this.route = null;
    this._routeOrigin = null;
    if (this.radarDist) { this.radarDist.textContent = ""; this.radarDist.hidden = true; }
  }
  getDestination() { return this.dest; }
  _ensureRoute(player) {
    if (!this.dest || !player) { this.route = null; return; }
    const px = player.pos.x, pz = player.pos.z;
    if (!this.route || !this._routeOrigin || Math.hypot(px - this._routeOrigin.x, pz - this._routeOrigin.z) > 22) {
      this._routeOrigin = { x: px, z: pz };
      this.route = this._computeRoute(px, pz, this.dest.x, this.dest.z);
    } else if (this.route.length) {
      this.route[0] = { x: px, z: pz };
    }
  }
  instruments(c) {
    if(this.dash.hidden===!!c) {
      this.dash.hidden=!c;
      this.root.classList.toggle("motoring",!!c);
    }
    if(!c)return;
    const mph=String(Math.round(Math.hypot(c.vx||0,c.vz||0)*2.236936));
    const gear=c.stalled?"N":c.gear<0?"R":String(c.gear||1);
    if(this.mph.textContent!==mph)this.mph.textContent=mph;
    if(this.gear.textContent!==gear)this.gear.textContent=gear;
    const rpm=Math.max(0,Math.min(1,(c.rpm||0)/6500));
    this.revs.style.transform="scaleX("+rpm.toFixed(2)+")";
    this.revs.style.backgroundColor=rpm>=.91?"#ff645a":"#72e3cb";
  }
  update(player, camYaw) {
    this.showArea(this.world.districtAt(player.pos.x, player.pos.z));
    const now = performance.now(), minMs = this.veryLow ? 100 : this.low ? 50 : 32;
    if (this._radarT && now - this._radarT < minMs) return;
    this._radarT = now;

    // Auto-clear destination on arrival + update top-left distance readout
    if (this.root.classList.contains("inside")) return;
    if (this.dest) {
      const dm = Math.hypot(this.dest.x - player.pos.x, this.dest.z - player.pos.z);
      if (dm < 18) {
        this.clearDestination();
      } else {
        this._ensureRoute(player);
        if (this.radarDist) {
          this.radarDist.textContent = this._fmtDist(dm);
          this.radarDist.hidden = false;
        }
      }
    } else if (this.radarDist && !this.radarDist.hidden) {
      this.radarDist.hidden = true;
    }

    // 2D flat rectangular translucent minimap (536 x 312 canvas, displayed at 268 x 156)
    const g = this.g, W = this.radar.width, H = this.radar.height;
    const cx = W * 0.5, cy = H * 0.62;
    const k = (H * 0.56) / 115 / S;   // ~115m forward lookahead
    const padX = 18, padY = 18;
    const clampRect = (sx, sy) => {
      const dx = sx - cx, dy = sy - cy;
      if (Math.abs(dx) <= cx - padX && Math.abs(dy) <= (dy < 0 ? cy - padY : H - cy - padY)) return [sx, sy, false];
      const tx = dx ? (dx > 0 ? (W - padX - cx) / dx : (padX - cx) / dx) : Infinity;
      const ty = dy ? (dy > 0 ? (H - padY - cy) / dy : (padY - cy) / dy) : Infinity;
      const t = Math.min(tx, ty);
      return [cx + dx * t, cy + dy * t, true];
    };
    const worldToScreen = (wx, wz) => {
      const rx = (wx - player.pos.x) * S * k, rz = (wz - player.pos.z) * S * k;
      const cs = Math.cos(camYaw), sn = Math.sin(camYaw);
      return [cx + rx * cs - rz * sn, cy + rx * sn + rz * cs];
    };

    g.clearRect(0, 0, W, H);
    g.save();
    g.fillStyle = "#0A2236"; g.fillRect(0, 0, W, H);
    g.translate(cx, cy); g.rotate(camYaw); g.scale(k, k);
    g.drawImage(this.map.canvas, -(player.pos.x - this.map.x0) * S, -(player.pos.z - this.map.z0) * S);

    // Active GPS route ribbon (vivid Sunset Coral #FF6B4A, matching the 2D minimap design)
    if (this.dest && this.route && this.route.length >= 2) {
      g.lineCap = "round"; g.lineJoin = "round";
      g.strokeStyle = "rgba(10, 18, 28, 0.72)"; g.lineWidth = 10 / k;
      g.beginPath();
      this.route.forEach((pt, idx) => {
        const rx = (pt.x - player.pos.x) * S, rz = (pt.z - player.pos.z) * S;
        if (idx === 0) g.moveTo(rx, rz); else g.lineTo(rx, rz);
      });
      g.stroke();
      g.strokeStyle = "#FF6B4A"; g.lineWidth = 6.2 / k;
      g.stroke();
    }

    const flash = (performance.now() / 260 | 0) % 2;
    if (this.search && this.search.cells) {   // the search grid: cleared cells grey, the rest still to check
      for (const c of this.search.cells) {
        const scx = (c.x - player.pos.x) * S, scz = (c.z - player.pos.z) * S, h = c.s * S / 2 - 1 / k;
        g.fillStyle = c.done ? "rgba(150,156,166,.32)" : "rgba(60,110,255,.06)";
        g.fillRect(scx - h, scz - h, h * 2, h * 2);
        if (!c.done) { g.strokeStyle = "rgba(120,160,255,.35)"; g.lineWidth = 1 / k; g.strokeRect(scx - h, scz - h, h * 2, h * 2); }
      }
    }
    if (this.search) {   // where they're looking for you
      g.fillStyle = flash ? "rgba(229,72,77,.14)" : "rgba(60,110,255,.14)"; g.strokeStyle = flash ? "rgba(229,72,77,.65)" : "rgba(60,110,255,.65)"; g.lineWidth = 2 / k;
      g.beginPath(); g.arc((this.search.x - player.pos.x) * S, (this.search.z - player.pos.z) * S, this.search.r * S, 0, Math.PI * 2); g.fill(); g.stroke();
    }
    const blips = this.blips ? this.blips() : [];
    // pass 1: directional vision cones & helicopter searchlight pools underneath the blips
    for (const b of blips) {
      if (b.spot) {
        const sx = (b.spot.x - player.pos.x) * S, sz = (b.spot.z - player.pos.z) * S;
        g.fillStyle = "rgba(255,244,180,.26)"; g.strokeStyle = "rgba(255,244,180,.6)"; g.lineWidth = 1.5 / k;
        g.beginPath(); g.arc(sx, sz, (b.spot.r || 7) * S, 0, Math.PI * 2); g.fill(); g.stroke();
      }
      if (!b.cone) continue;
      const bx = (b.x - player.pos.x) * S, bz = (b.z - player.pos.z) * S;
      const ca = Math.PI / 2 - b.cone.yaw, fov = b.cone.fov || 0.8, rng = (b.cone.range || 45) * S;
      g.fillStyle = b.cone.patrol ? "rgba(80,150,255,.14)" : b.cone.perim ? "rgba(255,176,48,.2)" : (flash ? "rgba(229,72,77,.22)" : "rgba(60,110,255,.22)");
      g.beginPath(); g.moveTo(bx, bz); g.arc(bx, bz, rng, ca - fov, ca + fov); g.closePath(); g.fill();
    }
    // pass 2: unit blips
    for (const b of blips) {
      if (b.drone || b.interaction || b.player) continue;
      const bx = (b.x - player.pos.x) * S, bz = (b.z - player.pos.z) * S, rr = (b.heli ? 9 : b.swat ? 8 : b.foot ? 5 : 7) / k;
      if (b.witness) {
        const q = 6.5 / k; g.fillStyle = flash ? "#FFB830" : "#FFF0A0"; g.strokeStyle = "#0A0A0A"; g.lineWidth = 2 / k;
        g.beginPath(); g.arc(bx, bz, q, 0, Math.PI * 2); g.fill(); g.stroke(); continue;
      }
      if (b.roadblock) {
        const q = 6 / k; g.fillStyle = "#FF7A30"; g.strokeStyle = "#0A0A0A"; g.lineWidth = 2 / k;
        g.beginPath(); g.rect(bx - q, bz - q * 0.6, q * 2, q * 1.2); g.fill(); g.stroke(); continue;
      }
      if (b.patrol) {
        g.fillStyle = b.investigate && flash ? "#FFB830" : "#4B8BFF"; g.strokeStyle = "#0A0A0A"; g.lineWidth = 2 / k;
        g.beginPath(); g.arc(bx, bz, 5.5 / k, 0, Math.PI * 2); g.fill(); g.stroke(); continue;
      }
      g.fillStyle = b.state === "contain" ? "#FFB030" : b.swat ? (flash ? "#1F2633" : "#3C6EFF") : (((b.x * 7 + b.z) | 0) % 2 === flash ? "#E5484D" : "#3C6EFF"); g.strokeStyle = b.swat ? "#F7F2EA" : "#0A0A0A"; g.lineWidth = 2 / k;
      g.beginPath(); if (b.heli || b.swat) { g.rect(bx - rr, bz - rr, rr * 2, rr * 2); } else g.arc(bx, bz, rr, 0, Math.PI * 2); g.fill(); g.stroke();
    }
    g.restore();

    // Screen-space clamped blips (street interactions, drones, home, active destination pin)
    for (const b of blips) {
      if (!b.interaction) continue;
      const [sx, sy] = worldToScreen(b.x, b.z);
      const [ix, iy, clamped] = clampRect(sx, sy);
      const pulse = 0.5 + 0.5 * Math.sin(now * 0.006);
      if (!clamped) {
        g.beginPath(); g.arc(ix, iy, 11 + pulse * 6, 0, Math.PI * 2);
        g.fillStyle = `rgba(25, 224, 194, ${(0.22 - pulse * 0.12).toFixed(2)})`; g.fill();
        g.strokeStyle = `rgba(25, 224, 194, ${(0.65 - pulse * 0.35).toFixed(2)})`; g.lineWidth = 1.6; g.stroke();
      }
      const q = clamped ? 7 : 8.5;
      g.beginPath();
      g.moveTo(ix, iy - q); g.lineTo(ix + q, iy); g.lineTo(ix, iy + q); g.lineTo(ix - q, iy);
      g.closePath();
      g.fillStyle = "#19E0C2"; g.fill();
      g.strokeStyle = "#0A0A0A"; g.lineWidth = 2.4; g.stroke();
      g.beginPath(); g.arc(ix, iy, 2.3, 0, Math.PI * 2);
      g.fillStyle = "#F7F2EA"; g.fill();
    }
    for (const b of blips) {   // other players online
      if (!b.player) continue;
      const [sx, sy] = worldToScreen(b.x, b.z), [ix, iy, edge] = clampRect(sx, sy);
      g.beginPath(); g.arc(ix, iy, edge ? 5.5 : 7.5, 0, Math.PI * 2); g.fillStyle = b.passive ? "#7FB6A8" : b.wanted ? (flash ? "#E5484D" : "#F7F2EA") : "#F7F2EA"; g.fill(); g.strokeStyle = "#0A0A0A"; g.lineWidth = 2.4; g.stroke();
    }
    for (const b of blips) {
      if (!b.drone) continue;
      const [sx, sy] = worldToScreen(b.x, b.z);
      const [dx, dy] = clampRect(sx, sy);
      const q = b.drone === "cmd" ? 11 : b.drone === "strike" ? 8 : 7;
      g.strokeStyle = "#0A0A0A"; g.lineWidth = 2.2;
      g.fillStyle = b.drone === "pa" ? "#3C6EFF" : b.drone === "cmd" ? "#B04CFF" : b.drone === "hunter" ? (b.locked && flash ? "#FFFFFF" : "#40A0FF") : b.locked ? (flash ? "#FF2A2A" : "#FFE0E0") : "#E5484D";
      g.beginPath();
      if (b.drone === "pa") { g.moveTo(dx, dy - q); g.lineTo(dx + q, dy); g.lineTo(dx, dy + q); g.lineTo(dx - q, dy); }
      else { g.moveTo(dx, dy - q); g.lineTo(dx + q * 0.9, dy + q * 0.75); g.lineTo(dx - q * 0.9, dy + q * 0.75); }
      g.closePath(); g.fill(); g.stroke();
    }
    if (this.home) {
      const [sx, sy] = worldToScreen(this.home.x, this.home.z);
      const [hx, hy] = clampRect(sx, sy);
      g.save(); g.translate(hx, hy); house(g, 9); g.restore();
    }
    if (this.dest) {
      const [sx, sy] = worldToScreen(this.dest.x, this.dest.z);
      const [dx, dy] = clampRect(sx, sy);
      g.save();
      g.beginPath(); g.arc(dx, dy, 9, 0, Math.PI * 2);
      g.fillStyle = "#FF6B4A"; g.fill();
      g.strokeStyle = "#101219"; g.lineWidth = 3; g.stroke();
      g.restore();
    }

    // Player chevron inside Atlantic Night badge (matching 2D minimap design)
    g.save(); g.translate(cx, cy);
    g.beginPath(); g.arc(0, 0, 14, 0, Math.PI * 2);
    g.fillStyle = "#101219"; g.fill();
    g.strokeStyle = "rgba(255,255,255,.38)"; g.lineWidth = 2; g.stroke();
    g.rotate(camYaw + Math.PI - player.yaw);
    g.fillStyle = "#F7F2EA";
    g.beginPath(); g.moveTo(0, -8); g.lineTo(6.5, 6.5); g.lineTo(0, 3); g.lineTo(-6.5, 6.5); g.closePath(); g.fill();
    g.restore();

    // North badge orbiting cleanly along the rectangular rim
    const [nsx, nsy] = clampRect(cx + Math.sin(camYaw) * 400, cy - Math.cos(camYaw) * 400);
    g.fillStyle = "#101219"; g.beginPath(); g.arc(nsx, nsy, 12, 0, Math.PI * 2); g.fill();
    g.strokeStyle = "rgba(255,255,255,.28)"; g.lineWidth = 1.5; g.stroke();
    g.fillStyle = "#F7F2EA"; g.font = "700 13px 'Barlow Condensed', sans-serif"; g.textAlign = "center"; g.textBaseline = "middle"; g.fillText("N", nsx, nsy + 0.5);
  }
  /* full map for the pause screen. opt: { zoom (1 = whole island), cx, cz (centre, world m; null = middle),
     hover {x,z}, pick (optional invalid pick flash), dest (active destination), hospital {x,z} }. Returns how to read it back. */
  drawFull(ctx, w, h, player, opt = {}) {
    const m = this.map.canvas, base = Math.min(w / m.width, h / m.height) * S, z = Math.max(1, opt.zoom || 1), sc = base * z;
    const mw = m.width / S, mh = m.height / S, mx = this.map.x0 + mw / 2, mz = this.map.z0 + mh / 2;
    // keep the island on screen: the centre can't wander further than the zoom allows
    const hw = w / 2 / sc, hh = h / 2 / sc, lim = (v, c, half, span) => (half * 2 >= span ? c : Math.max(c - span / 2 + half, Math.min(c + span / 2 - half, v)));
    const cx = lim(opt.cx == null ? mx : opt.cx, mx, hw, mw), cz = lim(opt.cz == null ? mz : opt.cz, mz, hh, mh);
    const X = (x) => w / 2 + (x - cx) * sc, Y = (zz) => h / 2 + (zz - cz) * sc;

    // Deep Vela Keys ocean background
    ctx.fillStyle = "#0A2236"; ctx.fillRect(0, 0, w, h);
    ctx.imageSmoothingEnabled = z < 2.5;
    ctx.drawImage(m, X(this.map.x0), Y(this.map.z0), m.width / S * sc, m.height / S * sc);

    // At street scale label the longest visible segment of each road.
    if (z >= 2.3) {
      const named = new Map(), used = [];
      ctx.save();
      ctx.font = "600 12px sans-serif";
      ctx.textAlign = "center"; ctx.textBaseline = "middle";
      for (const road of this.world.map.roads) {
        if (!road.name) continue;
        const pts = road.pts;
        // Centerlines are sampled every 3 m. Span several points to
        // measure a street name against a readable length of road.
        const span = Math.min(pts.length-1, Math.ceil(55/sc));
        for (let j=span; j<pts.length; j+=Math.max(1,span>>1)) {
          const a=pts[j-span], b=pts[j], dx=X(b.x)-X(a.x), dy=Y(b.z)-Y(a.z);
          const x=X(a.x)+dx/2, y=Y(a.z)+dy/2, len=Math.hypot(dx,dy);
          if (x<45 || x>w-45 || y<18 || y>h-18 || len < (named.get(road.name)?.len || 88)) continue;
          named.set(road.name,{x,y,len,angle:Math.atan2(dx<0?-dy:dy,Math.abs(dx))});
        }
      }
      for (const [name,p] of named) {
        const width = ctx.measureText(name).width;
        if (width+12>p.len || used.some(q=>Math.hypot(q.x-p.x,q.y-p.y)<100)) continue;
        used.push(p);
        ctx.save(); ctx.translate(p.x,p.y); ctx.rotate(p.angle);
        ctx.strokeStyle="#162838"; ctx.lineWidth=3; ctx.strokeText(name,0,0);
        ctx.fillStyle="#f7f2ea"; ctx.fillText(name,0,0); ctx.restore();
      }
      ctx.restore();
    }

    // Crisp Barlow Condensed district labels
    ctx.textAlign = "center"; ctx.textBaseline = "middle";
    ctx.font = `700 ${Math.round(14 + z * 2.4)}px 'Barlow Condensed', sans-serif`;
    for (const [t, x, zz] of this.world.map.labels) {
      const lx = X(x), ly = Y(zz), txt = t.toUpperCase();
      ctx.strokeStyle = "rgba(10, 27, 42, 0.78)"; ctx.lineWidth = 3.5;
      ctx.strokeText(txt, lx, ly);
      ctx.fillStyle = "rgba(247, 242, 234, 0.62)";
      ctx.fillText(txt, lx, ly);
    }

    // Active Vela Tide Teal (#19C3B1) street-following GPS route
    const activeDest = (opt.dest !== undefined ? opt.dest : this.dest);
    if (activeDest && activeDest.ok) {
      this._ensureRoute(player);
      const pts = (this.route && this.route.length >= 2) ? this.route : [{ x: player.pos.x, z: player.pos.z }, { x: activeDest.x, z: activeDest.z }];
      ctx.save();
      ctx.lineCap = "round"; ctx.lineJoin = "round";
      ctx.strokeStyle = "rgba(10, 24, 38, 0.72)"; ctx.lineWidth = 8.5;
      ctx.beginPath();
      pts.forEach((pt, idx) => { const rx = X(pt.x), ry = Y(pt.z); if (idx === 0) ctx.moveTo(rx, ry); else ctx.lineTo(rx, ry); });
      ctx.stroke();
      ctx.strokeStyle = "#19C3B1"; ctx.lineWidth = 4.6;
      ctx.stroke();
      ctx.restore();
    }

    // Landmarks & POIs
    const pin = (kind, x, zz, size) => { ctx.save(); ctx.translate(X(x), Y(zz)); mapIcon(ctx, kind, size); ctx.restore(); };
    if (this.world.map && this.world.map.landmarks) {
      const st = Math.min(11, 6 + z * 1.2);
      for (const lm of this.world.map.landmarks) if (lm.kind === "store") pin("store", lm.x, lm.z, st);
      for (const lm of this.world.map.landmarks) if (lm.kind !== "store" && ICONS[lm.kind] && lm.kind !== "hospital" && lm.kind !== "precinct") pin(lm.kind, lm.x, lm.z, 10);
    }
    if (opt.station) pin("precinct", opt.station.x, opt.station.z, 12);
    if (opt.home) {
      pin("home", opt.home.x, opt.home.z, 13);
      ctx.fillStyle = "#F7F2EA"; ctx.font = "700 13px 'Barlow Condensed', sans-serif";
      ctx.fillText("HOME", X(opt.home.x), Y(opt.home.z) + 23);
    }
    if (opt.hospital) pin("hospital", opt.hospital.x, opt.hospital.z, 12);

    // Active Destination Pin (Sunset Coral #FF6B4A + Tide Teal dashed halo + white double-bracket target ring + distance)
    const px = X(player.pos.x), py = Y(player.pos.z);
    if (activeDest && activeDest.ok) {
      const tx = X(activeDest.x), ty = Y(activeDest.z);
      ctx.save();
      ctx.beginPath(); ctx.arc(tx, ty, 19, 0, Math.PI * 2);
      ctx.strokeStyle = "#19C3B1"; ctx.lineWidth = 2.2; ctx.setLineDash([7, 5]); ctx.stroke(); ctx.setLineDash([]);
      ctx.beginPath(); ctx.arc(tx, ty, 11.5, 0, Math.PI * 2);
      ctx.fillStyle = "#FF6B4A"; ctx.fill();
      ctx.strokeStyle = "#0B1E2D"; ctx.lineWidth = 2.4; ctx.stroke();
      // White parentheses target brackets
      ctx.strokeStyle = "#F7F2EA"; ctx.lineWidth = 2;
      ctx.beginPath(); ctx.arc(tx, ty, 25, -0.62, 0.62); ctx.stroke();
      ctx.beginPath(); ctx.arc(tx, ty, 25, Math.PI - 0.62, Math.PI + 0.62); ctx.stroke();
      // Distance readout beneath
      const distTxt = this._fmtDist(Math.hypot(activeDest.x - player.pos.x, activeDest.z - player.pos.z));
      ctx.font = "700 14px 'Barlow Condensed', sans-serif";
      ctx.strokeStyle = "#0B1E2D"; ctx.lineWidth = 3.5; ctx.strokeText(distTxt, tx, ty + 38);
      ctx.fillStyle = "#F7F2EA"; ctx.fillText(distTxt, tx, ty + 38);
      ctx.restore();
    } else if (opt.pick && !opt.pick.ok) {
      const tx = X(opt.pick.x), ty = Y(opt.pick.z);
      ctx.strokeStyle = "#E5484D"; ctx.lineWidth = 4.5;
      ctx.beginPath(); ctx.moveTo(tx - 10, ty - 10); ctx.lineTo(tx + 10, ty + 10); ctx.moveTo(tx + 10, ty - 10); ctx.lineTo(tx - 10, ty + 10); ctx.stroke();
    }

    // Player Arrow Marker (white chevron inside Atlantic Night circle)
    ctx.save(); ctx.translate(px, py);
    ctx.beginPath(); ctx.arc(0, 0, 12, 0, Math.PI * 2);
    ctx.fillStyle = "#0B1E2D"; ctx.fill();
    ctx.strokeStyle = "#F7F2EA"; ctx.lineWidth = 2; ctx.stroke();
    ctx.rotate(Math.PI - player.yaw);
    ctx.fillStyle = "#F7F2EA";
    ctx.beginPath(); ctx.moveTo(0, -7); ctx.lineTo(5.8, 5.5); ctx.lineTo(0, 2.5); ctx.lineTo(-5.8, 5.5); ctx.closePath(); ctx.fill();
    ctx.restore();

    const toWorld = (qx, qy) => ({ x: cx + (qx - w / 2) / sc, z: cz + (qy - h / 2) / sc });
    const hov = opt.cursor ? toWorld(opt.cursor[0], opt.cursor[1]) : opt.hover;
    if (hov) {   // subtle crosshair
      const hx = X(hov.x), hy = Y(hov.z);
      ctx.strokeStyle = "rgba(247,242,234,.28)"; ctx.lineWidth = 1;
      ctx.beginPath(); ctx.moveTo(hx, 0); ctx.lineTo(hx, h); ctx.moveTo(0, hy); ctx.lineTo(w, hy); ctx.stroke();
      if (opt.cursor) {
        ctx.strokeStyle = "#0A0A0A"; ctx.lineWidth = 5; ctx.beginPath(); ctx.arc(hx, hy, 13, 0, Math.PI * 2); ctx.stroke();
        ctx.strokeStyle = "#F7F2EA"; ctx.lineWidth = 2.5; ctx.beginPath(); ctx.arc(hx, hy, 13, 0, Math.PI * 2); ctx.stroke();
        ctx.fillStyle = "#F7F2EA"; ctx.fillRect(hx - 1.5, hy - 1.5, 3, 3);
      }
    }
    return { cx, cz, scale: sc, base, toWorld };
  }
}
