/* The debug menu. Hold 1, 2, 3, 8, 9 and 0 together for three seconds to open it; the arrows move and change,
   Enter picks, Esc (or Backspace) closes. While it's open the game doesn't see the keyboard.
   Also includes an optional zero-overhead-when-off AI Debug Visualizer (Off / Overlay / 3D Gizmos). */
import * as THREE from "three";

const HORROR = ["stalker", "chase", "skinned", "skinned_chase", "violin", "psst", "footsteps", "voice"];   // mental state events, fired on Enter to test them
const AI_MODES = ["Off", "Overlay", "3D Gizmos"];
const COMBO = ["Digit1", "Digit2", "Digit3", "Digit8", "Digit9", "Digit0"], HOLD = 3;

export class DebugMenu {
  constructor(o) {
    Object.assign(this, o);   // root, input, police, arsenal, life, hud, scene, peds, traffic, drones, interiors, heist, threats
    this.open = false; this.held = 0; this.sel = 0; this.hSel = 0;
    this.aiMode = 0;          // 0 = Off, 1 = Overlay, 2 = 3D Gizmos
    this._aiTick = 0;
    this._threatScratch = [];
    this._gizmoGroup = null;
    this.flags = { rapid: false, god: false, ammo: false };
    // invincible: the damage never lands
    if (this.life) { const d0 = this.life.damage.bind(this.life); this.life.damage = (a, h) => (this.flags.god ? undefined : d0(a, h)); }
    this.items = [
      { label: "Wanted level", value: () => "★".repeat(this.police.level) + "☆".repeat(Math.max(0, 5 - this.police.level)), left: () => this.want(-1), right: () => this.want(1), enter: () => this.want(1, true) },
      { label: "AI debug", value: () => AI_MODES[this.aiMode], left: () => this.stepAiMode(-1), right: () => this.stepAiMode(1), enter: () => this.stepAiMode(1) },
      { label: "Player level", value: () => (this.getLevel ? "Lv " + this.getLevel() : "—"), left: () => this.stepLevel(-1), right: () => this.stepLevel(1), enter: () => this.stepLevel(5, true) },
      { label: "Mental state", value: () => { if (!this.mental) return "—"; const s = this.mental.getState(); return `${s.label} (${s.score > 0 ? "+" : ""}${s.score})`; }, left: () => this.stepMental(-10), right: () => this.stepMental(10), enter: () => this.stepMental(0, true) },
      { label: "Horror test", value: () => HORROR[this.hSel], left: () => { this.hSel = (this.hSel + HORROR.length - 1) % HORROR.length; }, right: () => { this.hSel = (this.hSel + 1) % HORROR.length; }, enter: () => this.mental && this.mental.debugEvent(HORROR[this.hSel]) },
      { label: "Weather", value: () => (this.sky ? this.sky.weatherName : "—"), left: () => this.stepWeather(-1), right: () => this.stepWeather(1), enter: () => this.stepWeather(1) },
      { label: "Time of day", value: () => (this.getClock ? this.getClock() : "—"), left: () => this.advanceTime && this.advanceTime(-120), right: () => this.advanceTime && this.advanceTime(120), enter: () => this.advanceTime && this.advanceTime(120) },
      { label: "Rapid fire (pistol)", value: () => (this.flags.rapid ? "On" : "Off"), toggle: "rapid" },
      { label: "Invincible", value: () => (this.flags.god ? "On" : "Off"), toggle: "god" },
      { label: "Infinite ammo", value: () => (this.flags.ammo ? "On" : "Off"), toggle: "ammo" },
      { label: "Heal", value: () => Math.round(this.life.health) + "%", enter: () => { this.life.health = 100; if (this.life.sync) this.life.sync(); } },
      { label: "Close", value: () => "", enter: () => this.close() }
    ];
    this.el = document.createElement("div"); this.el.className = "dbg"; this.el.setAttribute("role", "dialog"); this.el.setAttribute("aria-label", "Debug menu");
    if (this.root) this.root.appendChild(this.el);
    this.bar = document.createElement("div"); this.bar.className = "dbg-hold"; if (this.root) this.root.appendChild(this.bar);
    this.aiEl = document.createElement("pre");
    this.aiEl.style.cssText = "position:fixed;top:12px;left:12px;margin:0;padding:10px 12px;background:rgba(10,12,16,.84);border:1px solid rgba(120,210,255,.45);color:#dcebf7;font:500 11px/1.45 ui-monospace,SFMono-Regular,Menlo,monospace;pointer-events:none;z-index:40;display:none;white-space:pre;max-width:390px";
    if (this.root) this.root.appendChild(this.aiEl);
    this.onKey = (e) => {
      if (!this.open) return;
      const k = e.code, it = this.items[this.sel];
      if (k === "ArrowUp") this.sel = (this.sel + this.items.length - 1) % this.items.length;
      else if (k === "ArrowDown") this.sel = (this.sel + 1) % this.items.length;
      else if (k === "ArrowLeft") { if (it.toggle) this.flags[it.toggle] = !this.flags[it.toggle]; else if (it.left) it.left(); }
      else if (k === "ArrowRight") { if (it.toggle) this.flags[it.toggle] = !this.flags[it.toggle]; else if (it.right) it.right(); }
      else if (k === "Enter" || k === "NumpadEnter" || k === "Space") { if (it.toggle) this.flags[it.toggle] = !this.flags[it.toggle]; else if (it.enter) it.enter(); }
      else if (k === "Escape" || k === "Backspace") this.close();
      else return;
      e.preventDefault(); e.stopImmediatePropagation(); this.draw();
    };
    addEventListener("keydown", this.onKey, true);
    addEventListener("keyup", (e) => { if (this.open) { e.stopImmediatePropagation(); } }, true);
  }
  setAiDebug(mode) {
    const idx = typeof mode === "number" ? ((mode % AI_MODES.length) + AI_MODES.length) % AI_MODES.length
      : Math.max(0, AI_MODES.findIndex((m) => m.toLowerCase() === String(mode).toLowerCase()));
    this.aiMode = idx;
    if (this.aiEl) this.aiEl.style.display = idx > 0 ? "block" : "none";
    if (this._gizmoGroup) this._gizmoGroup.visible = idx === 2;
    this._aiTick = 0;
  }
  stepAiMode(d) {
    this.setAiDebug(this.aiMode + d);
  }
  want(d, wrap) {
    let n = this.police.level + d; if (wrap && n > 6) n = 0; n = Math.max(0, Math.min(6, n));
    this.police.setLevel(n); if (n > 0) { this.police.seen = true; this.police.last.copy(this.player.pos); }
  }
  stepWeather(d) {
    if (!this.sky) return;
    const W = ["sunny", "overcast", "fog", "rain", "storm"];
    const i = Math.max(0, W.indexOf(this.sky.weatherName));
    this.sky.setWeather(W[(i + d + W.length) % W.length], true);
  }
  stepLevel(d, wrap) {
    if (!this.getLevel || !this.setLevel) return;
    let n = this.getLevel() + d;
    if (wrap && n > 99) n = 1;
    this.setLevel(Math.max(1, Math.min(99, n)));
  }
  stepMental(d, reset) {
    if (!this.mental) return;
    const next = reset ? 0 : Math.max(-100, Math.min(100, Math.round(this.mental.score / 10) * 10 + d));
    this.mental.score = next;
    this.mental.shown = next;
    this.mental._placePin(next);
    this.mental._save();
  }
  show() {
    this.open = true; this.sel = 0; this.input.keys.clear(); this.wasActive = this.input.active; this.input.active = false;
    this.el.classList.add("on"); this.draw();
  }
  close() { this.open = false; this.el.classList.remove("on"); this.input.active = this.wasActive !== false; this.input.keys.clear(); this.held = 0; }
  draw() {
    const rows = this.items.map((it, i) => `<li class="${i === this.sel ? "sel" : ""}"><span>${it.label}</span><b>${it.value()}</b></li>`).join("");
    const html = `<h2>Debug</h2><ul>${rows}</ul><p>↑ ↓ select · ← → change · Enter · Esc closes</p>`;
    if (html !== this._html) { this._html = html; this.el.innerHTML = html; }
  }
  getAiSnapshot() {
    const pol = this.police && this.police.getDebugInfo ? this.police.getDebugInfo() : null;
    const ped = this.peds && this.peds.getDebugInfo ? this.peds.getDebugInfo() : null;
    const dr = this.drones && this.drones.getDebugInfo ? this.drones.getDebugInfo() : null;
    const navStats = this.traffic && this.traffic.nav && this.traffic.nav.budget ? this.traffic.nav.budget.stats : null;
    const recentThreats = this.threats ? this.threats.recent(this._threatScratch, this.threats.time, 6) : [];
    const ms = this.mental && this.mental.getState ? this.mental.getState() : null;
    const mh = this.mental && this.mental.getDebugInfo ? this.mental.getDebugInfo() : null;
    const aura = this.mental && this.mental.getSocialAura ? this.mental.getSocialAura() : 0;
    const I = this.interiors && this.interiors.inside ? this.interiors.inside : null;
    let heistGuards = null;
    if (I && I.kind === "bank" && this.heist && this.heist.room) {
      const gs = [...(this.heist.room.guards || []), ...(this.heist.room.hallguards || [])];
      heistGuards = gs.map((g) => `${g.bankRole || "g"}:${g.bankFsm ? g.bankFsm.currentName : "none"}`);
    }
    return {
      mode: AI_MODES[this.aiMode],
      police: pol,
      peds: ped,
      drones: dr,
      nav: navStats ? { ...navStats } : null,
      threats: recentThreats.map((e) => ({ kind: e.kind, sev: +e.severity.toFixed(2), r: e.radius, age: +(this.threats.time - e.time).toFixed(1) })),
      mental: ms ? { label: ms.label, score: ms.score, aura: +aura.toFixed(2), horror: mh } : null,
      interior: I ? { kind: I.kind, alarmed: !!I.alarmed, breachCops: (this.interiors.breachCops || []).length, breachTokens: this.interiors.breachTokens ? this.interiors.breachTokens.activeCount(I.t) : 0, heistGuards } : null
    };
  }
  _ensureGizmos() {
    if (this._gizmoGroup || !this.scene) return;
    const g = new THREE.Group();
    g.renderOrder = 999;
    // Pooled line segments for cop intent vectors (max 24 lines = 48 vertices)
    const maxLines = 32;
    const pos = new Float32Array(maxLines * 2 * 3);
    const col = new Float32Array(maxLines * 2 * 3);
    const geo = new THREE.BufferGeometry();
    geo.setAttribute("position", new THREE.BufferAttribute(pos, 3));
    geo.setAttribute("color", new THREE.BufferAttribute(col, 3));
    geo.setDrawRange(0, 0);
    const lines = new THREE.LineSegments(geo, new THREE.LineBasicMaterial({ vertexColors: true, depthTest: false, transparent: true, opacity: 0.85 }));
    lines.frustumCulled = false;
    g.add(lines);

    // Pooled flat ring markers for cover slots, threats, and last-known target
    const ringGeo = new THREE.RingGeometry(0.45, 0.62, 16).rotateX(-Math.PI / 2);
    const mkPool = (n, hex) => {
      const mat = new THREE.MeshBasicMaterial({ color: hex, side: THREE.DoubleSide, depthTest: false, transparent: true, opacity: 0.8 });
      const arr = [];
      for (let i = 0; i < n; i++) { const m = new THREE.Mesh(ringGeo, mat); m.visible = false; m.frustumCulled = false; g.add(m); arr.push(m); }
      return arr;
    };
    this._gizmoLines = lines;
    this._gizmoCover = mkPool(16, 0x38d9ff);
    this._gizmoThreat = mkPool(8, 0xff5a2a);
    this._gizmoLast = mkPool(1, 0xffd84a)[0];
    this._gizmoGroup = g;
    this.scene.add(g);
  }
  _updateAiDebug(dt) {
    if (this.aiMode <= 0) return;
    this._aiTick -= dt;
    if (this._aiTick <= 0) {
      this._aiTick = 0.16;   // ~6 Hz DOM refresh
      const s = this.getAiSnapshot();
      const out = [`AI DEBUG [${s.mode}]`];
      if (s.police) {
        const p = s.police;
        out.push(`POLICE ★${p.level} seen:${p.seen ? "Y" : "N"} units:${p.units} foot:${p.foot}/${p.maxFoot}`);
        out.push(`  tokens:${p.tokens}/${p.maxTokens} cover:${p.covers} flank:${p.flanking} supp:${p.suppressing} inCov:${p.inCover}`);
        if (p.searchCells > 0) out.push(`  searchGrid: ${p.searchCells} cells (${p.searchProgress}%)`);
      }
      if (s.peds) {
        const c = s.peds;
        out.push(`CROWD  vis:${c.visible}/${c.limit} flee:${c.fleeing} cower:${c.cowering} fight:${c.fighting} 911:${c.calling}`);
      }
      if (s.drones && s.drones.on) {
        const d = s.drones;
        out.push(`DRONES pa:${d.pa} strike:${d.strikes}(lock:${d.locked}) hunter:${d.hunters} cmd:${d.cmd ? 1 : 0}`);
      }
      if (s.nav) {
        out.push(`NAV    q:${s.nav.queued} proc:${s.nav.processed} tot:${s.nav.totalProcessed} ${s.nav.lastMs.toFixed(2)}ms (pk ${s.nav.peakMs.toFixed(2)})`);
      }
      if (s.mental) {
        const h = s.mental.horror;
        out.push(`MENTAL ${s.mental.label} (${s.mental.score}) aura:${s.mental.aura}${h ? ` dread:${h.dread}` : ""}`);
        if (h && (h.stalkers.length || h.skinned !== "off")) {
          out.push(`  horror: stalkers[${h.stalkers.join(",") || "none"}] skinned:${h.skinned}`);
        }
      }
      if (s.interior) {
        const I = s.interior;
        out.push(`ROOM   ${I.kind} alarm:${I.alarmed ? "ON" : "off"} breach:${I.breachCops} tok:${I.breachTokens}`);
        if (I.heistGuards && I.heistGuards.length) out.push(`  heist: ${I.heistGuards.join(" ")}`);
      }
      if (s.threats.length) {
        const ts = s.threats.slice(0, 3).map((t) => `${t.kind}(${t.age}s)`).join(", ");
        out.push(`THREAT ${ts}`);
      }
      const txt = out.join("\n");
      if (txt !== this._aiText && this.aiEl) { this._aiText = txt; this.aiEl.textContent = txt; }
    }

    if (this.aiMode !== 2) return;
    this._ensureGizmos();
    if (!this._gizmoGroup) return;
    this._gizmoGroup.visible = true;

    const world = this.police && this.police.world;
    const yAt = (x, z) => (world && world.heightAt ? world.heightAt(x, z) + 0.14 : 0.14);

    // Last-known position beacon
    if (this.police && this.police.level > 0 && this.police.last) {
      const lp = this.police.last;
      this._gizmoLast.position.set(lp.x, yAt(lp.x, lp.z) + 0.05, lp.z);
      this._gizmoLast.scale.setScalar(2.2);
      this._gizmoLast.visible = true;
    } else {
      this._gizmoLast.visible = false;
    }

    // CoverRegistry claimed spots
    let ci = 0;
    if (this.police && this.police.coverReg && this.police.coverReg._slots) {
      const now = this.police.t || 0;
      for (const sl of this.police.coverReg._slots) {
        if (ci >= this._gizmoCover.length) break;
        if (sl.owner === null || now >= sl.until) continue;
        const m = this._gizmoCover[ci++];
        m.position.set(sl.x, yAt(sl.x, sl.z), sl.z);
        m.scale.setScalar(1.2);
        m.visible = true;
      }
    }
    for (; ci < this._gizmoCover.length; ci++) this._gizmoCover[ci].visible = false;

    // Recent ThreatBus events
    let ti = 0;
    if (this.threats) {
      const list = this.threats.recent(this._threatScratch, this.threats.time, 6);
      for (const e of list) {
        if (ti >= this._gizmoThreat.length) break;
        const m = this._gizmoThreat[ti++];
        m.position.set(e.x, yAt(e.x, e.z) + 0.06, e.z);
        m.scale.setScalar(Math.max(1.5, Math.min(8, (e.radius || 20) * 0.12)));
        m.visible = true;
      }
    }
    for (; ti < this._gizmoThreat.length; ti++) this._gizmoThreat[ti].visible = false;

    // Police foot intent lines (red = engage, cyan = flank, green = cover, yellow = advance)
    const posArr = this._gizmoLines.geometry.attributes.position.array;
    const colArr = this._gizmoLines.geometry.attributes.color.array;
    let li = 0;
    if (this.police && this.police.cops && this.player) {
      const P = this.player.pos;
      for (const pd of this.police.cops) {
        if (li >= 32) break;
        if (pd.active !== "foot" || pd.dead || pd.incap) continue;
        const gp = pd.h && pd.h.group && pd.h.group.position;
        if (!gp) continue;
        const tx = pd.coverSpot ? pd.coverSpot.x : P.x;
        const tz = pd.coverSpot ? pd.coverSpot.z : P.z;
        const ty = pd.coverSpot ? yAt(tx, tz) + 0.5 : P.y + 1.2;
        const o = li * 6;
        posArr[o] = gp.x; posArr[o + 1] = gp.y + 1.4; posArr[o + 2] = gp.z;
        posArr[o + 3] = tx; posArr[o + 4] = ty; posArr[o + 5] = tz;
        let r = 1, g = 0.85, b = 0.2;
        if (pd.inCover || pd.intent === "takeCover") { r = 0.25; g = 0.95; b = 0.45; }
        else if (pd.intent === "flank") { r = 0.2; g = 0.85; b = 1.0; }
        else if (pd.intent === "engage") { r = 1.0; g = 0.22; b = 0.22; }
        colArr[o] = r; colArr[o + 1] = g; colArr[o + 2] = b;
        colArr[o + 3] = r; colArr[o + 4] = g; colArr[o + 5] = b;
        li++;
      }
    }
    this._gizmoLines.geometry.setDrawRange(0, li * 2);
    this._gizmoLines.geometry.attributes.position.needsUpdate = true;
    this._gizmoLines.geometry.attributes.color.needsUpdate = true;
  }
  update(dt) {
    // the combo, held
    if (!this.open) {
      const all = COMBO.every((k) => this.input.keys.has(k));
      this.held = all ? this.held + dt : 0;
      this.bar.classList.toggle("on", this.held > 0.3);
      this.bar.style.setProperty("--k", Math.min(1, this.held / HOLD).toFixed(3));
      if (this.held >= HOLD) { this.bar.classList.remove("on"); this.show(); }
    } else if (this.items[0]) this.draw();
    // what's switched on
    const A = this.arsenal; if (A) { A.rapid = this.flags.rapid; if (this.flags.ammo && A.weapon && !A.weapon.melee) { A.weapon.ammo = A.weapon.mag; A.weapon.left = Math.max(A.weapon.left || 0, A.weapon.reserve || 0); } }
    if (this.aiMode > 0) this._updateAiDebug(dt);
  }
}
