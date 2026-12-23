/* The phone. Up on the d-pad, the up arrow or a middle click takes it out; d-pad, arrows or the scroll wheel
   move; A / Enter / left click picks; B / Backspace / right click goes back and, from the home screen, puts it
   away. You can still walk, drive and look around with it out; it only takes the buttons it uses.

   This file is the state and the inputs. phoneui.js draws the screen, phonebody.js the body around it.
   Away, it costs one comparison a frame. */
import { PhoneUI, Spring, ORDER, W, H } from "./phoneui.js?v=dev";
import { makeBody, BW, BH, PAD, CW, CH } from "./phonebody.js?v=dev";

const SHARE = 0.42;   // of the window's height
const TONES = [["slack-water", "Slack Water"], ["bellwether", "Bellwether"], ["no-vacancy", "No Vacancy"]];
const PLACES = [["Pier", 42, 330], ["Marina", 267, 234], ["Park", -199, -253], ["Viaduct", 409, -150]];
// what the phone takes for itself while it's out: its own buttons, and anything that swings, shoots or switches a weapon
const MINE = ["ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight", "Enter", "Backspace", "Mouse0", "Mouse1", "Mouse2", "KeyF", "KeyR", "KeyQ", "KeyX", "KeyZ", "KeyC", "Tab", "Digit1", "Digit2", "Digit3", "Digit4", "Digit5"];
const PEOPLE = {
  dez: { f: "Dez", tint: "#E0803A", say: "Dez: Bait's closed. What do you need?" },
  lionel: { f: "Lionel", tint: "#7A6BD8", say: "Lionel: Front desk. No, we don't have a Room 12." },
  cab: { f: "Keys Cab", tint: "#D9A400", say: "Keys Cab: Ten minutes. Maybe eleven. Don't count." },
  salt: { f: "Salt Line", tint: "#3A9BD0", say: "Salt Line: If it's on fire, that costs extra." },
  owl: { f: "Nite Owl", tint: "#5B7A63", say: "Nite Owl: Kitchen's open. The cook's asleep." }
};
const CHATS = () => ({
  dez: { fresh: true, log: [["them", "You up?"], ["them", "Freezer died again. Forty pounds of ice, all over the pier."]], ans: [["On my way.", "Bring a mop."], ["Not my ice.", "Cold. Unlike the ice."]] },
  lionel: { fresh: true, log: [["them", "Room 12 is asking for you."], ["them", "Room 12 is vacant."]], ans: [["Then who's asking?", "That's what I said."], ["Not going in.", "Smart. Bring a flashlight anyway."]] },
  salt: { fresh: false, log: [["me", "Is my car done?"], ["them", "Done. Found a parrot in the glovebox. We kept the parrot."]], ans: [["Not my parrot.", "He says otherwise."], ["Keep the car.", "He already drove off in it."]] }
});
const money = (n) => "$" + Math.round(n).toLocaleString("en-US");
const KEY = "lowtide_phone";

export class Phone {
  /* o: { root, input, hud, world, player, sfx, life, clock(), blocked() (true: hands or eyes are busy), calm(), level() 0..3, look() } */
  constructor(o) {
    Object.assign(this, o); this.open = false; this.ringing = null; this.t = 0; this.timers = []; this.held = {};
    this.st = [{ id: "home", i: 0 }]; this.people = PEOPLE; this.chats = CHATS(); this.missed = 1; this.log = [];
    this.clips = [
      { art: "pier", at: 0.26, who: "@boardwalkbev", t: "Waves at every boat. Day 212.", likes: 48100 },
      { art: "port", at: 0.31, who: "@tidelinelocal", t: "The umbrella thieves are back.", likes: 9340 },
      { art: "tideline", at: 0.7, who: "@seagrapeseen", t: "Forty minutes explaining one palm tree.", likes: 121400 }
    ];
    this.count = (n) => (n >= 1e4 ? (n / 1000).toFixed(1) + "K" : n.toLocaleString("en-US"));
    this.set = { tone: TONES[0][0], vibrate: true, quiet: false, dark: false };
    try { const s = JSON.parse(localStorage.getItem(KEY) || "{}"); for (const k in this.set) if (typeof s[k] === typeof this.set[k]) this.set[k] = s[k]; } catch (e) { /* defaults */ }
    if (!TONES.some((t) => t[0] === this.set.tone)) this.set.tone = TONES[0][0];
    this.map = this.world.map; this.me = [0, 0]; this.places = PLACES.map(([n, x, z]) => ({ n, x, z, route: [], m: 0 }));
    // money in and out, as it happens, for the bank
    const set0 = this.hud.setCash.bind(this.hud); this.hud.setCash = (v, silent) => { const a = this.hud.cash, b = set0(v, silent), d = b - a; if (d && !silent) { this.log.unshift([d > 0 ? "Deposit" : "Payment", d]); this.log.length = Math.min(4, this.log.length); if (this.open) this.changed(); } return b; };
    this.up = new Spring(1, 13, 0.0008); this.turn = new Spring(0, 9, 0.0008); this.tip = new Spring(0, 9, 0.0008); this.shake = new Spring(0, 34, 0.02);
    this.input.phone = this; this.listen(); this.nextCall = 210;
  }
  get dark() { return this.set.dark; }
  cash() { return money(this.hud.cash); }
  badge(id) { return id === "messages" ? Object.values(this.chats).filter((c) => c.fresh).length : id === "calls" ? this.missed : 0; }
  get sand() {   // the beach, outlined once from the world's own shoreline
    if (this._sand) return this._sand; const { promenade, waterline } = this.shore, a = [], b = [];
    for (let x = this.world.EDGE.w - 20; x <= this.world.EDGE.e + 20; x += 14) { a.push({ x, z: promenade(x) }); b.unshift({ x, z: waterline(x) }); }
    return this._sand = a.concat(b);
  }

  /* ---------- screens: the rows each one offers ---------- */
  items(s) {
    const S = this.set, sw = (t, k, f) => ({ t, sw: S[k], act: () => { S[k] = !S[k]; this.save(); if (f) f(); } });
    switch (s.id) {
      case "home": return ORDER.map((id) => ({ go: [id] }));
      case "messages": return Object.keys(this.chats).map((k) => { const c = this.chats[k]; return { who: k, t: PEOPLE[k].f, d: c.log[c.log.length - 1][1], fresh: c.fresh, go: ["thread", k] }; });
      case "thread": { const c = this.chats[s.arg]; return c.ans ? c.ans.map(([a, b]) => ({ t: a, act: () => this.reply(s, a, b) })) : [{ t: "Call", go: ["oncall", s.arg] }]; }
      case "calls": return Object.keys(PEOPLE).map((k, n) => ({ who: k, t: PEOPLE[k].f, d: !n && s.missed ? "Missed call" : "", bad: !n && !!s.missed, go: ["oncall", k] }));
      case "oncall": return [{ t: "End", act: () => this.back() }];
      case "incoming": return [{ t: "Answer", yes: true, act: () => this.answer() }, { t: "Decline", act: () => this.back() }];
      case "map": return this.places.map((p) => ({ t: p.n, r: p.m < 1000 ? Math.round(p.m / 10) * 10 + " m" : (p.m / 1609.34).toFixed(1) + " mi", tick: this.dest === p, act: () => this.goTo(p) }));
      case "swell": return this.clips.map((c) => ({ act: () => { c.me = !c.me; } }));
      case "bank": return this.log.map(([t, d]) => ({ t, r: (d < 0 ? "-" : "+") + money(Math.abs(d)), good: d > 0 }));
      case "settings": return [{ t: "Ringtone", d: TONES.find((t) => t[0] === S.tone)[1], more: true, go: ["tone"] }, sw("Vibrate", "vibrate", () => S.vibrate && this.buzz()), sw("Silence", "quiet"), sw("Dark", "dark")];
      case "tone": return TONES.map(([k, t]) => ({ t, tick: S.tone === k, act: () => { S.tone = k; this.save(); } }));
    }
    return [];
  }
  save() { try { localStorage.setItem(KEY, JSON.stringify(this.set)); } catch (e) { /* private window */ } }
  get dest() { const d = this.hud.getDestination(); return d ? this.places.find((p) => Math.hypot(p.x - d.x, p.z - d.z) < 2) || null : null; }
  goTo(p) { if (this.dest === p) this.hud.clearDestination(); else this.hud.setDestination({ ok: true, x: p.x, z: p.z, label: p.n }, this.player); }
  routes() {
    const P = this.player.pos; this.me = [P.x, P.z];
    for (const p of this.places) { p.route = this.hud._computeRoute(P.x, P.z, p.x, p.z); p.m = 0; for (let i = 1; i < p.route.length; i++) p.m += Math.hypot(p.route[i].x - p.route[i - 1].x, p.route[i].z - p.route[i - 1].z); }
  }

  /* ---------- what the buttons do ---------- */
  get top() { return this.st[this.st.length - 1]; }
  ready() { return this.input.active && this.input.locked && !this.blocked(); }
  snd(n, vol, rate) { if (this.sfx.sample) this.sfx.sample(n, { vol, rate, room: 0.05 }); }
  changed() { if (this.ui) this.ui.sync(); }
  after(s, f) { const j = { at: this.t + s, f }; this.timers.push(j); return j; }
  drop(j) { const i = this.timers.indexOf(j); if (i >= 0) this.timers.splice(i, 1); }
  show() { if (!this.ui) this.build(); this.away = false; this.box.style.display = "block"; this.root.classList.add("phone-out"); this.size(); this.up.go(0); this.changed(); }
  takeOut() {
    if (this.open || !this.ready()) return false;
    this.open = true; this.input.mask = this.input.mask || new Set(); for (const c of MINE) this.input.mask.add(c); this.input.wheel = 0;
    if (!this.ringing) { this.st = [this.st[0]]; this.turn.put(-0.4); this.tip.put(-0.12); this.snd("fabric", 0.34, 1.6); } else this.ringing.i = 0;
    this.show(); return true;
  }
  putAway(quietly) {
    if (!this.open && !this.ringing) return;
    if (this.ringing) { this.missed++; this.ringing = null; }
    for (const s of this.st) this.leave(s); this.open = false; this.st = [this.st[0]]; this.st[0].cold = false;
    if (!quietly) this.snd("fabric", 0.26, 1.3);
    this.up.go(1, () => { this.away = true; this.box.style.display = "none"; this.root.classList.remove("phone-out"); this.ui.sync(); this.ui.rest(); });
    this.turn.go(-0.3);
  }
  leave(s) { this.drop(s.a); this.drop(s.b); this.drop(s.tick); if (s.id === "incoming" || s.id === "tone") this.hush(); }
  push(id, arg) {
    const s = { id, arg, i: 0 }; this.st.push(s);
    if (id === "thread") this.chats[arg].fresh = false;
    if (id === "calls") { s.missed = this.missed; this.missed = 0; }
    if (id === "map") { this.routes(); const d = this.dest; if (d) s.i = this.places.indexOf(d); }
    if (id === "tone") { s.i = TONES.findIndex((t) => t[0] === this.set.tone); this.ring(TONES[s.i][0], 0.5); }
    if (id === "oncall") { s.note = "calling"; s.a = this.after(1.9, () => this.connect(s)); }
    return s;
  }
  connect(s) {
    let n = 0; const tick = () => { s.note = "0:" + String(n++).padStart(2, "0"); this.changed(); s.tick = this.after(1, tick); }; tick();
    this.hud.subtitle(PEOPLE[s.arg].say, { priority: true }); s.b = this.after(4.6, () => { if (this.top === s) this.back(); });
  }
  move(d) {
    const s = this.top, n = this.items(s).length, i = Math.max(0, Math.min(n - 1, s.i + d)); if (i === s.i) return;
    s.i = i; this.snd("switch", 0.24, 1.8); if (s.id === "tone") this.ring(TONES[i][0], 0.5); this.changed();
  }
  // from the d-pad or the arrows. The wheel always walks the list one by one
  dir(dx, dy) {
    if (!this.open) { if (dy < 0) this.takeOut(); return; }
    this.nudge(dx, dy); const s = this.top;
    if (s.id === "home") { const c = s.i % 2; if (dx && c + dx >= 0 && c + dx < 2) this.move(dx); else if (dy && s.i + dy * 2 >= 0 && s.i + dy * 2 < ORDER.length) this.move(dy * 2); return; }
    if (dy) return this.move(dy);
    if (s.id === "incoming") return this.move(dx);
    if (dx < 0) return this.back();
    if ((this.items(s)[s.i] || {}).go) this.ok();
  }
  ok() {
    if (!this.open) return; const it = this.items(this.top)[this.top.i]; if (!it || !(it.go || it.act)) return;
    this.snd("remote", 0.34, 1.3); this.tip.v += 0.9; if (it.go) this.push(...it.go); else it.act(); this.changed();
  }
  back() {
    if (!this.open) return; const s = this.top; if (this.st.length === 1) return this.putAway();
    if (s.id === "incoming") { this.missed++; this.ringing = null; }
    this.st.pop(); this.leave(s); if (s.cold) return this.putAway();
    this.snd("switch", 0.28, 1.3); this.changed();
  }
  toggle() { if (this.open) this.putAway(); else this.takeOut(); }
  nudge(dx, dy) { this.turn.v += dx * 0.5; this.tip.v += dy * 0.35; }
  reply(s, a, b) {
    const c = this.chats[s.arg]; c.log.push(["me", a]); c.ans = null; s.i = 0;
    this.after(1.7, () => { c.log.push(["them", b]); if (this.open && this.st.includes(s)) this.snd("remote", 0.4, 1.6); else { c.fresh = true; this.buzz(); } this.changed(); });
  }

  /* ---------- calls ---------- */
  ring(id, vol) { this.hush(); if (this.sfx.sample) this.tone = this.sfx.sample("../ringtones/" + id, { vol: vol || 0.7, loop: true, room: 0.08 }); }
  hush() { if (this.tone && this.tone.stop) this.tone.stop(0.12); this.tone = null; }
  buzz() { if (!this.set.vibrate) return; this.shake.v += 95; const P = window.LT_PAD; if (P && P.tap) try { P.tap({ f: 150, a: 0.45, dur: 0.28 }); } catch (e) { /* no pad */ } }
  // someone calls. With the phone away it comes up by itself, but takes no buttons until you take it (up, or a middle click)
  call(who) {
    if (this.ringing || this.top.id === "oncall") return false;
    if (this.set.quiet) { this.missed++; this.changed(); return false; }
    const s = { id: "incoming", arg: who, i: 0, note: "mobile", cold: !this.open }; if (!this.open) this.st = [this.st[0]]; this.st[0].cold = s.cold;
    this.st.push(s); this.ringing = s; this.ring(this.set.tone); if (!this.open) this.turn.put(-0.35); this.show();
    const shake = () => { if (this.ringing !== s) return; this.buzz(); this.after(1.3, shake); }; shake();
    s.a = this.after(18, () => { if (this.ringing !== s) return; if (this.open) this.back(); else this.putAway(true); }); return true;
  }
  answer() { const s = this.st.pop(); this.leave(s); this.ringing = null; const c = this.push("oncall", s.arg); this.drop(c.a); c.cold = s.cold; this.connect(c); }

  /* ---------- inputs ---------- */
  listen() {
    const KEYS = { ArrowUp: [0, -1], ArrowDown: [0, 1], ArrowLeft: [-1, 0], ArrowRight: [1, 0] }, I = this.input;
    addEventListener("keydown", (e) => {
      if (e.fromPad || !I.active || !I.locked || e.ctrlKey || e.metaKey) return; const a = KEYS[e.code];
      if (a) { if (!(e.repeat && !this.open)) this.dir(...a); }
      else if (this.open && !e.repeat) { if (e.code === "Enter" || e.code === "NumpadEnter") this.ok(); else if (e.code === "Backspace") this.back(); }
    });
    addEventListener("mousedown", (e) => {
      if (!I.mouseLock || !I.active) return;
      if (e.button === 1) { e.preventDefault(); this.toggle(); } else if (this.open) { if (e.button === 0) this.ok(); else if (e.button === 2) this.back(); }
    });
    let acc = 0, was = 0, last = 0;   // one step a notch on a wheel, one every 40 px on a trackpad
    addEventListener("wheel", (e) => {
      if (!this.open || !I.mouseLock) return; const now = performance.now(), dy = (Math.abs(e.deltaY) > Math.abs(e.deltaX) ? e.deltaY : e.deltaX) * (e.deltaMode ? 33 : 1);
      if (now - was > 220 || Math.sign(dy) !== Math.sign(acc)) acc = 0; was = now; acc += dy;
      if (Math.abs(acc) < 40 || now - last < 40) return; const d = Math.sign(acc); acc = 0; last = now; this.nudge(0, d); this.move(d);
    }, { passive: true });
    addEventListener("resize", () => { if (this.ui && !this.away) this.size(); });
  }
  // js/pad.js hands over the d-pad, A and B while the phone is out
  pad(i) { if (i === 0) this.ok(); else if (i === 1) this.back(); else this.dir(i === 14 ? -1 : i === 15 ? 1 : 0, i === 12 ? -1 : i === 13 ? 1 : 0); }

  /* ---------- on screen ---------- */
  build() {
    this.ui = new PhoneUI(this); this.box = document.createElement("div"); this.box.className = "phone"; this.box.setAttribute("aria-hidden", "true"); this.root.appendChild(this.box);
    if (document.fonts && document.fonts.load) Promise.all([400, 500, 600, 700].map((w) => document.fonts.load(w + " 12px PhoneUI"))).then(() => { this.ui.wide.clear(); this.ui.dirty = true; }, () => {});
  }
  size() {
    const lv = this.level(); if (!this.body || this.body.want !== lv) { if (this.body) { this.body.el.remove(); this.body.free(); } this.body = makeBody(lv, () => { this.fresh = true; }); this.body.want = lv; this.body.el.className = "phone-body"; this.box.appendChild(this.body.el); this.sized = 0; }
    const u = SHARE * innerHeight / BH, dpr = Math.min(lv ? 2 : 1.25, Math.max(1, window.devicePixelRatio || 1)), key = u * dpr; this.unit = u; if (this.sized === key) return; this.sized = key;
    const s = this.box.style; s.width = CW * u + "px"; s.height = CH * u + "px"; s.right = 34 - PAD * u + "px"; s.bottom = 28 - PAD * u + "px"; this.root.style.setProperty("--phone", Math.ceil(BW * u + 52) + "px");
    this.body.size(u * dpr); this.ui.size(this.body.live ? Math.min(6, u * dpr * (lv > 2 ? 2 : 1.4)) : u * dpr); this.fresh = true;
  }
  // every frame of play; draws only when something about the phone, or the light on it, changed
  update(dt) {
    this.t += dt; for (let i = 0; i < this.timers.length; i++) if (this.timers[i].at <= this.t) this.timers.splice(i--, 1)[0].f();
    const I = this.input;
    if (this.open) { I.wheel = 0; if (this.blocked()) this.putAway(); }
    else if (I.mask && I.mask.size) { for (const c of I.mask) if (!I.keys.has(c)) I.mask.delete(c); }   // a button still down when the phone goes away does nothing else until it's let go
    if (!this.open && this.ringing && this.blocked()) this.putAway(true);
    if (this.nextCall > 0 && !this.open && !this.ringing && this.calm() && (this.nextCall -= dt) <= 0) this.call("dez");
    if (this.away !== false) return;
    if (this.body.want !== this.level()) this.size();
    const still = this.ui.still; let mv = false;
    for (const s of [this.up, this.turn, this.tip, this.shake]) if (s.step(dt, still)) mv = true;
    if (this.away) return;
    if (this.open || this.ringing) { this.turn.to = this.tip.to = 0; }
    const min = this.clock(); if (min !== this.min) { this.min = min; this.ui.dirty = true; }
    const drawn = this.ui.step(dt); if (drawn) this.ui.paint();
    if (mv || this.fresh) { const y = this.up.x; this.box.style.transform = `translate3d(${this.shake.x.toFixed(2)}px,${(y * (BH * this.unit + 60)).toFixed(2)}px,0)`; }
    if (!this.body.live) { if (drawn || this.fresh) this.body.draw(this.ui.canvas); this.fresh = false; return; }
    const L = this.look(), dy = Math.atan2(Math.sin(L.yaw - (this.yaw ?? L.yaw)), Math.cos(L.yaw - (this.yaw ?? L.yaw))), dp = L.pitch - (this.pitch ?? L.pitch); this.yaw = L.yaw; this.pitch = L.pitch;
    // turning the camera leaves the phone a beat behind
    if (dy || dp) { this.turn.v += Math.max(-0.5, Math.min(0.5, dy * 1.7)); this.tip.v += Math.max(-0.4, Math.min(0.4, dp * 1.4)); }
    const light = L.glare + L.top[2] * 3 + L.sun[0]; if (!(mv || drawn || this.fresh || dy || dp || Math.abs(light - this.light) > 0.004)) return; this.light = light;
    // it rests turned a little to the left, toward the middle of the screen
    L.ry = -0.17 + Math.max(-0.5, Math.min(0.5, this.turn.x)); L.rx = -0.05 + Math.max(-0.3, Math.min(0.3, this.tip.x)); L.rz = -this.turn.x * 0.12;
    this.body.draw(this.ui.canvas, drawn || this.fresh, L); this.fresh = false;
  }
}
