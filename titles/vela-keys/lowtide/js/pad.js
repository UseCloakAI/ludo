/* Controllers: every pad the browser can see, plus the DualSense's extras.

   Input   The Gamepad API, for Xbox, PlayStation and generic pads alike. In the
           menus the pad types arrow keys, Enter and Escape; in game it drives
           window.__offshore.input directly (analog sticks and triggers, buttons as
           key codes), so the game code reads one input whatever is in your hands.

   Feel    One haptics model, three outputs. The game asks for taps (a footstep, a
           gear change) and layers (the engine, the road) by frequency and strength:
           - DualSense over Bluetooth, through WebHID: real HD haptics, a 3 kHz
             stereo waveform streamed to the two voice-coil actuators (report 0x32,
             layout from egormanga/SAxense, reverse engineered, so experimental).
           - DualSense over USB, or if the HD stream is refused: the actuators in
             rumble-emulation mode (report 0x31 / 0x02).
           - Everything else (Xbox, DualShock 4, generic): dual-rumble through the
             Gamepad API, plus trigger rumble on Xbox pads where the browser has it.
           The subtle stuff (footsteps, tyre texture, the engine) is DualSense-only,
           so an Xbox pad isn't buzzing all the time.

   DualSense extras (WebHID, Chrome and Edge): adaptive trigger effects, the
   light bar and the player LEDs. WebHID needs one click to pair (Settings >
   Controller); after that the pad is opened again by itself on every visit.

   window.LT_PAD is the whole API. game/feel.js is what drives it in game. */
(function () {
  "use strict";
  var SET = window.LT_SET || { get: function () {}, on: function () {} };
  function opt(k, d) { var v = SET.get(k); return v === undefined ? d : v; }
  function clamp(x, a, b) { return x < a ? a : x > b ? b : x; }
  var now = function () { return performance.now(); };

  /* ================= input ================= */
  // standard mapping: 0 A/Cross 1 B/Circle 2 X/Square 3 Y/Triangle 4 LB/L1 5 RB/R1 6 LT/L2 7 RT/R2
  // 8 View/Create 9 Menu/Options 10 L3 11 R3 12-15 D-pad up/down/left/right 16 Home/PS 17 touchpad
  var pad = { gp: null, idx: -1, kind: "none", id: "", b: [], pb: [], lx: 0, ly: 0, rx: 0, ry: 0, l2: 0, r2: 0, used: 0 };
  var ctx = "menu", held = {}, rep = {}, live = false, lastFeel = 0, lookT = 0, sprint = false, sprintHeld = false, fireAt = 0.3;
  function kindOf(id) {
    id = id.toLowerCase();
    if ((/054c/.test(id) && /(0ce6|0df2)/.test(id)) || /dualsense/.test(id)) return "dualsense";
    if (/xbox|xinput|045e/.test(id)) return "xbox";   // before the next line: Xbox pads are "Wireless Controller" too
    if (/054c/.test(id) || /dualshock|wireless controller/.test(id)) return "dualshock";
    return "generic";
  }
  function stick(x, y, dz) {   // radial dead zone, rescaled so it starts from zero at the edge
    var m = Math.hypot(x, y); if (m < dz) return [0, 0];
    var k = Math.min(1, (m - dz) / (1 - dz)) / m; return [x * k, y * k];
  }
  // The pad's own input reports, read over WebHID. Some systems (ChromeOS) stop feeding the Gamepad API once the
  // device is open for output, so while reports are arriving they are the pad.
  var hidIn = { gp: null, t: 0 };
  function onInput(e) {
    var d = e.data, o = e.reportId === 0x31 ? 1 : e.reportId === 0x01 ? 0 : -1; if (o < 0 || d.byteLength < o + 9) return;
    var b0 = d.getUint8(o + 7), b1 = d.getUint8(o + 8), b2 = d.getUint8(o + 9), hat = b0 & 15, ax = function (i) { return (d.getUint8(o + i) - 127.5) / 127.5; };
    var bt = function (on) { return { pressed: !!on, value: on ? 1 : 0 }; };
    var B = [b0 & 0x20, b0 & 0x40, b0 & 0x10, b0 & 0x80, b1 & 1, b1 & 2, 0, 0, b1 & 0x10, b1 & 0x20, b1 & 0x40, b1 & 0x80,
      hat === 7 || hat === 0 || hat === 1, hat >= 3 && hat <= 5, hat >= 5 && hat <= 7, hat >= 1 && hat <= 3, b2 & 1, b2 & 2].map(bt);
    B[6] = { pressed: d.getUint8(o + 4) > 128, value: d.getUint8(o + 4) / 255 }; B[7] = { pressed: d.getUint8(o + 5) > 128, value: d.getUint8(o + 5) / 255 };
    var t = now(); hidIn.t = t;
    hidIn.gp = { index: 99, id: "DualSense Wireless Controller (STANDARD GAMEPAD Vendor: 054c Product: 0ce6)", connected: true, mapping: "standard", timestamp: t, buttons: B, axes: [ax(0), ax(1), ax(2), ax(3)] };
  }
  function pick() {
    if (hidIn.gp && now() - hidIn.t < 400) return hidIn.gp;
    var list = navigator.getGamepads ? navigator.getGamepads() : [], best = null;
    for (var i = 0; i < list.length; i++) { var g = list[i]; if (!g || !g.connected) continue; if (!best || g.timestamp > best.timestamp) best = g; }
    return best;
  }
  var lastPoll = 0, hold8 = 0;
  function poll() {
    var t = now(); if (t - lastPoll < 3) return pad; lastPoll = t;
    var g = pick();
    if (!g) { if (pad.gp) { pad.gp = null; pad.kind = "none"; pad.id = ""; release(); setGlyphMode("kb"); emit(); } return pad; }
    if (!pad.gp || pad.idx !== g.index || pad.id !== g.id) {
      pad.idx = g.index; pad.id = g.id; pad.kind = kindOf(g.id); pad.gp = g; glyphSig = ""; emit();
      toast(label() + " connected" + (pad.kind === "dualsense" && !hid.dev && navigator.hid ? ". Pair it in Settings > Controller for HD haptics, adaptive triggers and the light bar" : ""));
    }
    pad.gp = g;
    pad.pb = pad.b; pad.b = [];
    for (var j = 0; j < 18; j++) { var bt = g.buttons[j]; pad.b[j] = bt ? (typeof bt === "object" ? bt.value : bt) : 0; }
    // Create / Share (View on Xbox) belongs to Ludo inside Ludo: holding it opens Ludo's quick menu (js/ludo.js),
    // and the game never sees it (Options is the pause button, the touchpad the map)
    if (window.parent !== window) {
      if (pad.b[8] > 0.5) { if (!hold8) hold8 = t; else if (hold8 > 0 && t - hold8 > 450) { hold8 = -1; dispatchEvent(new Event("ludo-quick")); } }
      else hold8 = 0;
      pad.b[8] = 0;
    }
    var ax = g.axes, std = g.mapping === "standard";
    var L = stick(ax[0] || 0, ax[1] || 0, 0.15), R = stick(ax[2] || 0, ax[3] || 0, 0.12);
    pad.l2 = pad.b[6] || 0; pad.r2 = pad.b[7] || 0;
    if (!std && ax.length >= 6) {   // a common non-standard layout (Firefox on Linux): triggers on axes 2 and 5
      R = stick(ax[3] || 0, ax[4] || 0, 0.12);
      pad.l2 = clamp((ax[2] + 1) / 2, 0, 1); pad.r2 = clamp((ax[5] + 1) / 2, 0, 1);
    }
    pad.lx = L[0]; pad.ly = L[1]; pad.rx = R[0]; pad.ry = R[1];
    var any = Math.abs(pad.lx) + Math.abs(pad.ly) + Math.abs(pad.rx) + Math.abs(pad.ry) + pad.l2 + pad.r2 > 0.05;
    for (var k = 0; k < 18; k++) if (pad.b[k] > 0.5) any = true;
    if (any) { pad.used = t; setGlyphMode("pad"); }
    route(t);
    return pad;
  }
  function on(i) { return pad.b[i] > 0.5; }
  function edge(i) { return pad.b[i] > 0.5 && !(pad.pb[i] > 0.5); }
  function label() { return { dualsense: "DualSense", dualshock: "DualShock 4", xbox: "Xbox controller", generic: "Controller" }[pad.kind] || "Controller"; }

  // in the menus the pad types keys (the menus, the creator and the pause screen all listen for them)
  var MENU = { 0: "Enter", 1: "Escape", 3: "r", 4: "q", 5: "e", 8: "m", 9: "Escape", 12: "ArrowUp", 13: "ArrowDown", 14: "ArrowLeft", 15: "ArrowRight" };
  var CODE = { Enter: "Enter", Escape: "Escape", r: "KeyR", q: "KeyQ", e: "KeyE", m: "KeyM", ArrowUp: "ArrowUp", ArrowDown: "ArrowDown", ArrowLeft: "ArrowLeft", ArrowRight: "ArrowRight" };
  function key(k, up) {
    var ev = new KeyboardEvent(up ? "keyup" : "keydown", { key: k, code: CODE[k] || k, bubbles: true, cancelable: true });
    ev.fromPad = true;   // the pause screen tells pad presses from the keyboard (only the bumpers change its pages)
    var el = document.activeElement && document.activeElement !== document.body ? document.activeElement : document;
    el.dispatchEvent(ev);
  }
  var menuT = 0;
  function menuNav(t) {
    // a screen that wants the sticks and triggers as they are (the pause map) takes them through api.menuStick;
    // otherwise the left stick works like the d-pad, with key repeat on both
    var dt = menuT ? Math.min(0.05, (t - menuT) / 1000) : 0; menuT = t;
    var grab = api.menuStick && api.menuStick({ lx: pad.lx, ly: pad.ly, rx: pad.rx, ry: pad.ry, l2: pad.l2, r2: pad.r2 }, dt);
    var sx = grab ? 0 : pad.lx, sy = grab ? 0 : pad.ly;
    var dir = { 12: on(12) || sy < -0.6, 13: on(13) || sy > 0.6, 14: on(14) || sx < -0.6, 15: on(15) || sx > 0.6 };
    var seed = !dt;   // just came from the game (or a fresh pad): what's already held (Options, that just paused) must be let go first
    for (var s in MENU) {
      var i = +s, down = i >= 12 ? dir[i] : on(i);
      if (seed) { if (down) rep[i] = { t: Infinity, seed: true }; continue; }
      if (down && !rep[i]) { rep[i] = { t: t + 380 }; key(MENU[i]); }
      else if (down && i >= 12 && t > rep[i].t) { rep[i].t = t + 95; key(MENU[i]); }
      else if (!down && rep[i]) { if (!rep[i].seed) key(MENU[i], true); rep[i] = null; }
    }
  }
  function unrepeat() { for (var r in rep) if (rep[r]) { if (!rep[r].seed) key(MENU[r], true); rep[r] = null; } }

  // in game, buttons become key codes in input.keys (so the game's own consume-a-press tricks still work)
  function binds() {
    var aiming = pad.l2 > 0.3;
    if (ctx === "ui") return { 0: ["Enter"], 1: ["Backspace"], 2: ["Space"], 3: ["KeyE"], 12: ["ArrowUp"], 13: ["ArrowDown"], 14: ["ArrowLeft"], 15: ["ArrowRight"] };
    if (ctx === "dead") return { 0: ["Enter"], 2: ["Space"] };
    if (ctx === "car") return { 2: ["Space"], 5: ["Space"], 3: ["KeyE"], 10: ["KeyH"], 15: ["KeyJ"], 12: ["KeyL"], 13: ["KeyG"] };   // d-pad down: pull into the customs shop
    return {
      0: ["Space"], 1: ["KeyF"], 2: ["KeyX"], 3: ["KeyE"], 4: ["Tab"], 5: ["KeyR"], 6: ["Mouse2"], 7: ["Mouse0"],
      11: ["KeyQ"], 12: ["KeyL"], 13: ["KeyG"], 14: aiming ? ["KeyZ"] : ["KeyV"], 15: aiming ? ["KeyC"] : []
    };
  }
  // the phone (game/phone.js). D-pad up: a tap takes it out, holding it is still the flashlight. While it's out the
  // d-pad, A and B are the phone's, with the menus' key repeat; a button it used does nothing else until it's let go
  var upT = 0, phRep = {};
  function phoneBtn(i, ph, out, inp, t) {
    if (!ph || !(i < 2 || (i >= 12 && i <= 15))) return false;
    var down = pad.b[i] > 0.5;
    if (out) {
      if (down && !held[i]) { held[i] = []; phRep[i] = t + 380; ph.pad(i); }
      else if (down && i >= 12 && phRep[i] && t > phRep[i]) { phRep[i] = t + 95; ph.pad(i); }
      else if (!down) { held[i] && held[i].forEach(function (c) { inp.keys.delete(c); inp.pressed.delete(c); }); delete held[i]; phRep[i] = 0; }
      return true;
    }
    phRep[i] = 0;
    if (i !== 12 || (ctx !== "foot" && ctx !== "car")) return false;
    if (down && !held[12] && !ph.ready()) return false;
    if (down && !held[12]) { held[12] = []; upT = t; }
    else if (down && upT && t - upT > 300) { upT = 0; held[12] = ["KeyL"]; inp.keys.add("KeyL"); }
    else if (!down && held[12]) { var tap_ = !!upT; upT = 0; held[12].forEach(function (c) { inp.keys.delete(c); inp.pressed.delete(c); }); delete held[12]; if (tap_) ph.takeOut(); }
    return true;
  }
  function release() {
    var G = window.__offshore, inp = G && G.input;
    for (var i in held) if (inp) held[i].forEach(function (c) { inp.keys.delete(c); inp.pressed.delete(c); });
    held = {}; sprint = false;
    if (sprintHeld && inp) inp.keys.delete("ShiftLeft"); sprintHeld = false;
    unrepeat();
  }
  function route(t) {
    var G = window.__offshore, inp = G && G.input;
    if (!(inp && inp.active)) {   // menus, pause, creator, loading
      if (Object.keys(held).length) release();
      if (inp) { inp.pad = null; inp._padLockSent = false; }
      menuNav(t); return;
    }
    unrepeat(); menuT = 0;
    if (pad.used > t - 50) live = true;
    inp.padLive = live;
    // the click-to-play card: a pad in hand doesn't need the mouse captured
    if (live && !inp.mouseLock && inp.onLock && !inp._padLockSent) { inp._padLockSent = true; inp.onLock(true); }
    inp.pad = { on: live, lx: pad.lx, ly: pad.ly, rx: pad.rx, ry: pad.ry, l2: pad.l2, r2: pad.r2, kind: pad.kind };
    // look: the right stick turns the camera through the mouse path (so sensitivity, invert and aim slow-down apply)
    var dt = lookT ? Math.min(0.05, (t - lookT) / 1000) : 0; lookT = t;
    var m = Math.hypot(pad.rx, pad.ry);
    if (m > 0) {
      var curve = Math.pow(m, 1.7) / m, rate = 1500 * opt("padSens", 100) / 100;
      inp.dx += pad.rx * curve * rate * dt; inp.dy += pad.ry * curve * rate * dt;
    }
    var B = binds();
    // the fire trigger only fires once it's pulled through the trigger's resistance (when there is any to pull through)
    var stiff = !!hid.dev && opt("padTriggers", true) && ctx === "foot", fire = stiff ? fireAt : 0.3;
    var ph = inp.phone, out = !!(ph && ph.open);
    for (var i = 0; i < 18; i++) {
      if (phoneBtn(i, ph, out, inp, t)) continue;
      var down = pad.b[i] > (i === 7 ? (held[7] ? fire - 0.08 : fire) : i === 6 ? 0.3 : 0.5);
      if (down && !held[i]) { held[i] = (B[i] || []).slice(); held[i].forEach(function (c) { inp.keys.add(c); }); }
      else if (!down && held[i]) { held[i].forEach(function (c) { inp.keys.delete(c); inp.pressed.delete(c); }); delete held[i]; }
    }
    // sprint: click the left stick; it stays on until you let the stick go (or stop on foot)
    if (ctx === "foot") { if (edge(10)) sprint = !sprint; if (Math.hypot(pad.lx, pad.ly) < 0.2) sprint = false; } else sprint = false;
    if (sprint !== sprintHeld) { sprintHeld = sprint; if (sprint) inp.keys.add("ShiftLeft"); else { inp.keys.delete("ShiftLeft"); inp.pressed.delete("ShiftLeft"); } }
    // d-pad left/right cycles weapons when you're not aiming
    if (ctx === "foot" && pad.l2 <= 0.3 && !out) { if (edge(14)) inp.wheel -= 1; if (edge(15)) inp.wheel += 1; }
    // Options pauses; the touchpad (and Create/View outside Ludo) opens the map (the pause screen listens for keys)
    if (edge(9)) key("Escape");
    if (edge(8) || edge(17)) key("m");
  }

  /* ================= feel: one haptics model ================= */
  var SR = 3000, FRAMES = 32;   // the Bluetooth HD stream: 3 kHz, 32 stereo frames (64 bytes) a packet
  // The synth: taps and layers in, a stereo waveform out, at any sample rate. Self-contained on purpose: the same
  // source runs here (3 kHz, for the Bluetooth stream and the rumble mix) and inside the USB audio worklet (48 kHz).
  function makeSynth(SR, drive) {
    var voices = [], layers = {};
    function cl(x, a, b) { return x < a ? a : x > b ? b : x; }
    function env(v) {
      if (v.t < v.delay) return 0;
      var t = v.t - v.delay; if (t >= v.dur) return 0;
      return t < v.atk ? t / v.atk : Math.pow(1 - (t - v.atk) / Math.max(1e-3, v.dur - v.atk), 2);
    }
    function osc(o, f, h) {   // one sample of a voice or layer at frequency f
      o.ph += f * h; if (o.ph > 1) o.ph -= Math.floor(o.ph);
      if (o.type === "noise") { var k = 1 - Math.exp(-6.283 * f * h); o.y += k * ((Math.random() * 2 - 1) - o.y); return cl(o.y * 2.2, -1, 1); }
      if (o.type === "click") return o.ph < 0.5 ? 1 : -1;
      return Math.sin(o.ph * 6.283);
    }
    function alive(v) { return v.t - v.delay < v.dur; }
    return {
      // a tap: { f, f1 (sweep to), a 0..1, dur s, atk s, pan -1..1, type sine|noise|click, delay s }
      tap: function (o) {
        voices.push({ f: o.f || 80, f1: o.f1 || o.f || 80, a: o.a, dur: o.dur || 0.06, atk: o.atk || 0.003, pan: o.pan || 0, type: o.type || "sine", delay: o.delay || 0, t: 0, ph: 0, y: 0 });
        if (voices.length > 32) voices.shift();
      },
      // a layer: held until changed; strength and pitch glide so it never clicks
      layer: function (name, f, a, pan, type) {
        var L = layers[name] || (layers[name] = { f: f, tf: f, a: 0, ta: 0, ph: 0, y: 0, pan: 0, type: type || "sine" });
        L.tf = f; L.ta = a; L.pan = pan || 0; if (type) L.type = type;
      },
      quiet: function () { for (var k in layers) layers[k].ta = 0; },
      clear: function () { voices = []; for (var k in layers) layers[k].ta = layers[k].a = 0; },
      // n frames into outL / outR (-1..1); the layers glide over ~25 ms whatever the block size
      render: function (n, outL, outR) {
        var h = 1 / SR, k, L, ga = 1 - Math.exp(-n * h / 0.025), gf = 1 - Math.exp(-n * h / 0.015);
        for (k in layers) { L = layers[k]; L.a0 = L.a; L.f0 = L.f; L.a1 = L.a + (L.ta - L.a) * ga; L.f1 = L.f + (L.tf - L.f) * gf; }
        for (var i = 0; i < n; i++) {
          var l = 0, r = 0, u = (i + 1) / n, s;
          for (k in layers) {
            L = layers[k]; L.a = L.a0 + (L.a1 - L.a0) * u; L.f = L.f0 + (L.f1 - L.f0) * u;
            if (L.a < 0.002) continue;
            s = osc(L, L.f, h) * L.a; l += s * Math.min(1, 1 - L.pan); r += s * Math.min(1, 1 + L.pan);
          }
          for (var j = 0; j < voices.length; j++) {
            var v = voices[j]; v.t += h; var e = env(v); if (e <= 0) continue;
            s = osc(v, v.f + (v.f1 - v.f) * ((v.t - v.delay) / v.dur), h) * v.a * e;
            l += s * Math.min(1, 1 - v.pan); r += s * Math.min(1, 1 + v.pan);
          }
          outL[i] = Math.tanh(l * drive); outR[i] = Math.tanh(r * drive);
        }
        voices = voices.filter(alive);
      },
      // the same model as two rumble motors: low frequencies on the big one, high on the small one
      rumble: function (dt) {
        var strong = 0, weak = 0;
        function add(f, a, type) { var lo = cl((150 - f) / 100, 0, 1); if (type === "noise") lo = Math.max(lo, 0.5); strong += a * lo; weak += a * (1 - lo * 0.6); }
        for (var k in layers) { var L = layers[k]; L.a += (L.ta - L.a) * Math.min(1, dt * 20); L.f = L.tf; if (L.a > 0.01) add(L.f, L.a, L.type); }
        for (var j = 0; j < voices.length; j++) { var v = voices[j]; v.t += dt; var e = env(v); if (e > 0) add(v.f, v.a * e, v.type); }
        voices = voices.filter(alive);
        return [cl(strong, 0, 1), cl(weak, 0, 1)];
      }
    };
  }
  var S = makeSynth(SR, 1.8);   // 8-bit over Bluetooth: lift the quiet stuff clear of the bottom bits

  function gain() { return clamp(opt("padHaptics", 100) / 100, 0, 1.5); }
  // HD haptics, two ways: streamed over Bluetooth (report 0x32), or over USB as the pad's own haptic audio channels
  function hdBT() { return !!(hid.dev && hid.bt && hid.hd && !hid.starved && opt("padHD", true)); }
  function hdUSB() { return !!(ua.node && opt("padHD", true)); }
  function hdActive() { return hdBT() || hdUSB(); }
  var sent = {};   // what each layer last told the worklet, so it's only told about changes
  function tap(o) {
    var g = gain(); if (!g || (!pad.gp && !hid.dev && !ua.node) || (o.hd && !hid.dev && !ua.node)) return;
    var v = { f: o.f, f1: o.f1, a: clamp((o.a || 0.5) * g, 0, 1), dur: o.dur, atk: o.atk, pan: o.pan, type: o.type, delay: o.delay };
    if (hdUSB()) ua.node.port.postMessage({ t: "tap", o: v }); else S.tap(v);
  }
  function layer(name, f, a, pan, type, hd) {
    var ta = (hd && !hid.dev && !ua.node) ? 0 : clamp(a * gain(), 0, 1);
    if (hdUSB()) {
      var k = sent[name], q = Math.round(ta * 200) + "/" + Math.round(f) + "/" + Math.round((pan || 0) * 20) + "/" + (type || "");
      if (k !== q) { sent[name] = q; ua.node.port.postMessage({ t: "layer", n: name, f: f, a: ta, p: pan || 0, y: type }); }
    } else S.layer(name, f, ta, pan, type);
  }
  function quiet() { S.quiet(); if (ua.node) { ua.node.port.postMessage({ t: "quiet" }); sent = {}; } }

  /* ---- USB: the DualSense is also a 4-channel sound card; channels 3 and 4 drive the actuators ---- */
  // This is Sony's own HD haptics path on PC: no reverse engineering, full 48 kHz, and the synth runs on the
  // audio thread, so a slow game frame can't starve it. Chrome only names audio devices once the page has had
  // microphone permission (nothing is recorded), so the first connect asks for it once.
  var ua = { ctx: null, node: null, dev: "" };
  var WORKLET = "var makeSynth = " + makeSynth.toString() + ";\n" +
    "class LTHaptics extends AudioWorkletProcessor {\n" +
    "  constructor() { super(); var s = this.s = makeSynth(sampleRate, 1.2);\n" +
    "    this.port.onmessage = function (e) { var m = e.data; if (m.t === 'tap') s.tap(m.o); else if (m.t === 'layer') s.layer(m.n, m.f, m.a, m.p, m.y); else if (m.t === 'quiet') s.quiet(); }; }\n" +
    "  process(ins, outs) { var o = outs[0]; if (o.length >= 4) this.s.render(o[2].length, o[2], o[3]); return true; }\n" +   // 1, 2 (the speaker) stay silent
    "}\nregisterProcessor('lt-haptics', LTHaptics);";
  function findAudio() {
    return navigator.mediaDevices.enumerateDevices().then(function (l) {
      return l.filter(function (d) { return d.kind === "audiooutput" && d.deviceId && /dualsense|wireless controller/i.test(d.label); })[0] || null;
    });
  }
  function usbAudio(ask) {
    if (ua.node) return Promise.resolve(true);
    var md = navigator.mediaDevices, AC = window.AudioContext;
    if (!md || !md.enumerateDevices || !AC || !window.AudioWorkletNode || !AC.prototype.setSinkId) { if (ask) toast("This browser can't send audio to a chosen device: use Chrome or Edge 110 or later"); return Promise.resolve(false); }
    var unlock = ask ? md.getUserMedia({ audio: true }).then(function (st) { st.getTracks().forEach(function (t) { t.stop(); }); }) : Promise.resolve();
    return unlock.then(findAudio).then(function (d) {
      if (!d) { if (ask) toast("No DualSense sound device found. Connect the DualSense with a USB cable, then try again"); return false; }
      var ctx = new AC({ latencyHint: "interactive" });
      return ctx.setSinkId(d.deviceId).then(function () {
        if (ctx.destination.maxChannelCount < 4) { ctx.close(); if (ask) toast("The DualSense's sound device only shows " + ctx.destination.maxChannelCount + " channels here, so the haptic channels can't be reached"); return false; }
        var dst = ctx.destination; dst.channelCount = 4; dst.channelCountMode = "explicit"; dst.channelInterpretation = "discrete";
        var url = URL.createObjectURL(new Blob([WORKLET], { type: "application/javascript" }));
        return ctx.audioWorklet.addModule(url).then(function () {
          ua.node = new AudioWorkletNode(ctx, "lt-haptics", { numberOfInputs: 0, numberOfOutputs: 1, outputChannelCount: [4] });
          ua.node.connect(dst); ua.ctx = ctx; ua.dev = d.deviceId; sent = {};
          // an audio context can only start from a click or a key: wake it on the next one if it's still asleep
          if (ctx.state !== "running") { var wake = function () { ctx.resume(); removeEventListener("pointerdown", wake, true); removeEventListener("keydown", wake, true); }; addEventListener("pointerdown", wake, true); addEventListener("keydown", wake, true); ctx.resume().catch(function () {}); }
          hid.wasHD = null; emit();
          toast("HD haptics on, through the DualSense's USB haptic channels");
          tap({ f: 160, a: 0.6, dur: 0.1, pan: -0.8 }); tap({ f: 160, a: 0.6, dur: 0.1, pan: 0.8, delay: 0.16 });
          return true;
        });
      });
    }).catch(function (e) { console.warn("Offshore: USB haptics", e); if (ask) toast("Couldn't start USB haptics: " + ((e && e.message) || e)); return false; });
  }
  function usbAudioStop() { if (!ua.node) return; try { ua.node.disconnect(); ua.ctx.close(); } catch (e) { /* gone */ } ua.node = ua.ctx = null; ua.dev = ""; sent = {}; hid.wasHD = null; emit(); }
  if (navigator.mediaDevices && navigator.mediaDevices.addEventListener) navigator.mediaDevices.addEventListener("devicechange", function () {
    if (ua.node) findAudio().then(function (d) { if (!d || d.deviceId !== ua.dev) usbAudioStop(); });
    else if (hid.dev && !hid.bt) usbAudio(false);   // plugged back in, permission already given
  });

  /* ---- triggers and light: what the game wants; a pulse overrides for a moment ---- */
  // a trigger: { mode: off|feedback|weapon|vibration, pos, str, start, end, amp, freq, buzz (Xbox trigger rumble 0..1) }
  var OFF = { mode: "off" };
  var trig = { l: OFF, r: OFF }, pulse = { l: null, r: null };
  var light = { r: 25, g: 195, b: 177, n: 0, bright: 0 };
  function trigNow(s) { var p = pulse[s]; if (p && now() < p.until) return p.d; pulse[s] = null; return trig[s]; }
  // DualSense trigger effect encodings (after Nielk1's trigger effect generator): zones 0..9 along the pull, strengths 1..8
  // feedback can also take zones: [10 strengths, 0 = free], a different resistance at each point of the pull
  function effect(d) {
    var e = new Uint8Array(11);
    if (!d || d.mode === "off" || !opt("padTriggers", true)) { e[0] = 0x05; return e; }
    if (d.mode === "feedback" && d.zones) {
      var zs = 0, fs = 0;
      for (var z = 0; z < 10; z++) { var v = d.zones[z] | 0; if (v > 0) { zs |= 1 << z; fs += clamp(v - 1, 0, 7) * Math.pow(8, z); } }
      e[0] = 0x21; e[1] = zs & 255; e[2] = zs >> 8;
      for (var q = 0; q < 4; q++) { e[3 + q] = Math.floor(fs / Math.pow(256, q)) % 256; }
      return e;
    }
    if (d.mode === "feedback" || d.mode === "vibration") {
      var pos = clamp(d.pos | 0, 0, 9), st = clamp(((d.mode === "vibration" ? d.amp : d.str) | 0) - 1, 0, 7), zones = 0, force = 0;
      for (var i = pos; i < 10; i++) { zones |= 1 << i; force |= st << (3 * i); }
      e[0] = d.mode === "feedback" ? 0x21 : 0x26; e[1] = zones & 255; e[2] = zones >> 8;
      e[3] = force & 255; e[4] = (force >>> 8) & 255; e[5] = (force >>> 16) & 255; e[6] = (force >>> 24) & 255;
      if (d.mode === "vibration") e[9] = clamp(d.freq | 0, 1, 255);
      return e;
    }
    if (d.mode === "weapon") {   // resistance from start to end, then it breaks like a trigger sear
      var a = clamp(d.start | 0, 2, 7), b = clamp(d.end | 0, a + 1, 8), ss = (1 << a) | (1 << b);
      e[0] = 0x25; e[1] = ss & 255; e[2] = ss >> 8; e[3] = clamp((d.str | 0) - 1, 0, 7); return e;
    }
    e[0] = 0x05; return e;
  }

  /* ================= DualSense over WebHID ================= */
  var hid = { dev: null, bt: false, hd: false, seq: 0, ctr: 0, first: true, last: "", lastT: 0, t0: 0, sent: 0, timer: 0, motors: [0, 0],
    q31: [], q32: [], wasHD: null, clearRumble: true, cap: 8, starved: false, slow: 0, grow: 0, lastRate: 0,
    st: { sent: 0, dropped: 0, late: 0, stuck: 0, err: 0, rate: 0, n: 0, t: 0, lat: 0 } };
  var CRC = (function () { var t = new Uint32Array(256); for (var n = 0; n < 256; n++) { var c = n; for (var k = 0; k < 8; k++) c = c & 1 ? 0xEDB88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; } return t; })();
  function crc32(id, d, len) {   // Bluetooth output reports: CRC-32 over the 0xA2 header, the report id, then the data
    var c = 0xFFFFFFFF; c = CRC[(c ^ 0xA2) & 255] ^ (c >>> 8); c = CRC[(c ^ id) & 255] ^ (c >>> 8);
    for (var i = 0; i < len; i++) c = CRC[(c ^ d[i]) & 255] ^ (c >>> 8);
    return (c ^ 0xFFFFFFFF) >>> 0;
  }
  function putCrc(id, d) { var n = d.length - 4, k = crc32(id, d, n); d[n] = k & 255; d[n + 1] = (k >>> 8) & 255; d[n + 2] = (k >>> 16) & 255; d[n + 3] = (k >>> 24) & 255; }
  // Writes are queued per report so the light/trigger report never waits behind the haptics stream.
  // Over Bluetooth a write can take a long time to come back (~190 ms seen), so with only a few allowed in flight
  // the stream starved at ~32 packets a second (it needs ~94): a third haptics, two thirds silence. So the haptics
  // queue grows while writes still come back fast enough to keep latency low, shrinks if they don't, and a write
  // the browser never answers stops counting after 1.5 s.
  function room(id) {
    var q = id === 0x32 ? hid.q32 : hid.q31, t = now();
    while (q.length && t - q[0].t > 1500) { q.shift(); hid.st.stuck++; }
    return q.length < (id === 0x32 ? hid.cap : 4);
  }
  function send(id, data) {
    if (!hid.dev || !room(id)) { hid.st.dropped++; return false; }
    var q = id === 0x32 ? hid.q32 : hid.q31, w = { t: now() }; q.push(w);
    var done = function () { var i = q.indexOf(w); if (i >= 0) q.splice(i, 1); if (id === 0x32) hid.st.lat += ((now() - w.t) - hid.st.lat) * 0.1; };
    hid.dev.sendReport(id, data).then(done, function (e) {
      done(); hid.st.err++;
      if (id !== 0x32 && hid.st.err === 5) { console.warn("Offshore: the DualSense is refusing reports", id, e); toast("The DualSense is refusing light and trigger updates (" + ((e && e.message) || e) + ")"); }
      if (id === 0x32 && hid.hd && hid.st.err > 20 && hid.st.err > hid.st.sent / 4) { hid.hd = false; console.warn("Offshore: HD haptics refused, using rumble emulation", e); toast("HD haptics aren't available here, so the DualSense is using rumble emulation"); emit(); }
    });
    return true;
  }
  // the 47-byte common block of the DualSense output report
  function common() {
    var c = new Uint8Array(47), lit = opt("padLight", true), rumble = !hdActive();
    // While HD haptics stream, this report must not touch the rumble emulation: its flags switch the actuators back
    // to emulated rumble, which cut the HD stream out every time the light or a trigger changed. Only once, on the
    // way into HD, it zeroes the emulated motors so nothing is left running.
    c[0] = (rumble ? 0x03 : hid.clearRumble ? 0x01 : 0) | 0x0C;   // compatible vibration (+ haptics select); both trigger effects
    c[1] = 0x04 | 0x10;                              // light bar, player LEDs
    c[2] = rumble ? hid.motors[1] : 0; c[3] = rumble ? hid.motors[0] : 0;   // right = the small motor, left = the big one
    c.set(effect(trigNow("r")), 10); c.set(effect(trigNow("l")), 21);
    c[38] = (rumble ? 0x04 : 0) | (hid.first ? 0x02 : 0);   // improved rumble emulation (rumble only); light bar setup (once)
    c[41] = hid.first ? 0x02 : 0;                    // fade out the pairing light so ours shows
    c[42] = light.bright | 0;
    c[43] = (lit ? [0, 0x04, 0x0A, 0x15, 0x1B, 0x1F][clamp(light.n | 0, 0, 5)] : 0) | 0x20;
    c[44] = lit ? light.r : 0; c[45] = lit ? light.g : 0; c[46] = lit ? light.b : 0;
    return c;
  }
  function sendState(force) {
    if (!hid.dev) return;
    var hd = hdActive(); if (hd !== hid.wasHD) { hid.wasHD = hd; hid.clearRumble = true; force = true; }
    var c = common(), sig = Array.prototype.join.call(c, ","), t = now();
    // with HD streaming, keep this report sparse (20 a second at most) so it doesn't crowd the haptics on the radio
    if (!force && (sig === hid.last ? t - hid.lastT < 1000 : t - hid.lastT < (hd ? 50 : 16))) return;
    var ok;
    if (hid.bt) {
      var d = new Uint8Array(77); d[0] = (hid.seq & 15) << 4; d[1] = 0x10; d.set(c, 2);
      putCrc(0x31, d); ok = send(0x31, d); if (ok) hid.seq = (hid.seq + 1) & 15;
    } else { var u = new Uint8Array(hid.usbLen); u.set(c, 0); ok = send(0x02, u); }
    if (!ok) return;   // try again next frame rather than lose a trigger or light change
    hid.last = sig; hid.lastT = t; hid.first = false; if (!rumble(c)) hid.clearRumble = false;
  }
  function rumble(c) { return (c[0] & 0x02) !== 0; }
  // the HD stream: ~94 packets a second, each 32 frames of 3 kHz stereo 8-bit. SAxense's own examples disagree on
  // signed (ffmpeg -f s8) or unsigned (PipeWire audio.format=u8); unsigned is the default here, centred on 128.
  // Sent signed to a pad that reads unsigned, silence is the actuator pinned at one end of its travel, which
  // smothers everything else: weak, patchy or no haptics. Settings > HD haptics signal switches it.
  var bufL = new Float32Array(FRAMES), bufR = new Float32Array(FRAMES);
  function hdPacket() {
    if (!room(0x32)) return false;   // the radio's backed up: hold this slice of time for the next go
    S.render(FRAMES, bufL, bufR);
    var signed = opt("padHDFmt", "u8") === "s8";
    var d = new Uint8Array(141);
    d[0] = (hid.ctr & 15) << 4;
    d[1] = 0x91; d[2] = 7; d[3] = 0xFE; d[8] = 0xFF; d[9] = hid.ctr & 255;   // sub-packet 0x11: control, with the counter
    d[10] = 0x92; d[11] = 64;                                                 // sub-packet 0x12: the samples
    for (var i = 0; i < 64; i++) { var v = Math.round(clamp(i & 1 ? bufR[i >> 1] : bufL[i >> 1], -1, 1) * 127); d[12 + i] = signed ? v & 255 : v + 128; }
    hid.ctr = (hid.ctr + 1) & 255;
    putCrc(0x32, d); send(0x32, d); hid.st.sent++;
    return true;
  }
  // Keep the stream on the clock, one packet ahead so a late timer doesn't leave the pad with nothing to play.
  // Called from a 4 ms timer, every frame and every game frame, so a long frame can't starve it. After a real
  // stall (over ~60 ms) it re-anchors the clock instead of dumping a burst or dropping what was due.
  function pump() {
    if (!hdBT()) return;
    var t = now(), due = Math.floor((t - hid.t0) * SR / 1000 / FRAMES) + 1 - hid.sent;
    if (due > 6) { hid.st.late += due - 2; hid.t0 += (due - 2) * FRAMES * 1000 / SR; due = 2; }
    while (due-- > 0 && hdPacket()) hid.sent++;
    if (t - hid.st.t > 1000) {
      var S = hid.st, first = !S.t; S.rate = first ? 0 : Math.round((S.sent - S.n) * 1000 / (t - S.t)); S.n = S.sent; S.t = t;
      if (first || document.hidden) return;   // a background tab is throttled: don't judge the link by it
      // Tune the queue. A link that's slow but takes writes in parallel just needs more in flight; one that sends
      // them one at a time doesn't get faster with more, it only adds delay, so if growing doesn't help, go back.
      if (S.rate >= 88) { hid.slow = 0; hid.grow = 0; hid.lastRate = 0; }
      else {
        if (hid.grow < 4 && hid.cap < 32) {
          if (hid.grow >= 2 && S.rate < hid.lastRate * 1.15) { hid.grow = 4; hid.cap = 8; }
          else { hid.lastRate = S.rate; hid.cap += 6; hid.grow++; }
        }
        hid.slow = S.rate < 70 ? hid.slow + 1 : 0;
      }
      // still starved after tuning: stuttering HD feels worse than steady rumble emulation
      if (hid.slow >= 7) {
        hid.starved = true; hid.slow = 0; emit();
        console.warn("Offshore: the Bluetooth link only takes " + S.rate + " haptics packets a second (needs ~94); using rumble emulation", { lat: S.lat, cap: hid.cap });
        var mac = /Mac/.test(navigator.platform || navigator.userAgent);
        toast("This connection only takes " + S.rate + " HD haptics packets a second (it needs about 94), so the DualSense is using rumble emulation. " +
          (mac ? "On a Mac, connect it with a USB cable and turn on Settings > HD haptics over USB" : "Test HD haptics in Settings to try again"));
      }
    }
  }
  // a report's data length, from the pad's own descriptor (macOS rejects any other length, silently to us)
  function reportLen(dev, id, dflt) {
    var n = 0;
    dev.collections.forEach(function (c) { (c.outputReports || []).forEach(function (r) { if (r.reportId === id) (r.items || []).forEach(function (it) { n += (it.reportSize || 0) * (it.reportCount || 0); }); }); });
    return n ? Math.ceil(n / 8) : dflt;
  }
  function hasReport(dev, id) { return dev.collections.some(function (c) { return (c.outputReports || []).some(function (r) { return r.reportId === id; }); }); }
  function openHID(dev) {
    if (!dev || hid.dev === dev) return Promise.resolve();
    return (dev.opened ? Promise.resolve() : dev.open()).then(function () {
      if (!dev.__ltIn) { dev.__ltIn = true; dev.addEventListener("inputreport", onInput); }
      hid.dev = dev; hid.bt = hasReport(dev, 0x31); hid.hd = hid.bt && hasReport(dev, 0x32); hid.first = true; hid.last = ""; hid.wasHD = null; hid.q31 = []; hid.q32 = [];
      hid.usbLen = reportLen(dev, 0x02, 62);   // 63 bytes with the report id
      hid.cap = 8; hid.starved = false; hid.slow = 0; hid.grow = 0; hid.lastRate = 0; hid.st.t = 0;
      // reading the calibration report wakes a Bluetooth pad into its full report mode
      return (hid.bt ? dev.receiveFeatureReport(0x05).catch(function () {}) : Promise.resolve()).then(function () {
        hid.t0 = now(); hid.sent = 0; clearInterval(hid.timer); hid.timer = setInterval(pump, 4);
        sendState(true); emit();
        if (!hid.bt) usbAudio(false);   // on a cable: the haptic audio channels too, if the page already may use them
        toast("DualSense paired: " + (hid.hd ? "HD haptics" : "haptics") + ", adaptive triggers and light bar on" + (!hid.bt && !ua.node ? ". For HD haptics over the cable, use Settings > HD haptics over USB" : ""));
        tap({ f: 70, f1: 40, a: 0.5, dur: 0.12, pan: -0.7 }); tap({ f: 70, f1: 40, a: 0.5, dur: 0.12, pan: 0.7, delay: 0.14 });
      });
    }).catch(function (e) { console.warn("Offshore: couldn't open the DualSense", e); toast("Couldn't open the DualSense: " + ((e && e.message) || e)); });
  }
  function isDS(d) { return d.vendorId === 0x054c && (d.productId === 0x0ce6 || d.productId === 0x0df2); }
  if (navigator.hid) {
    navigator.hid.getDevices().then(function (l) { var d = l.filter(isDS)[0]; if (d) openHID(d); }).catch(function () {});
    navigator.hid.addEventListener("connect", function (e) { if (isDS(e.device) && !hid.dev) openHID(e.device); });
    navigator.hid.addEventListener("disconnect", function (e) { if (e.device === hid.dev) { hid.dev = null; clearInterval(hid.timer); emit(); toast("DualSense disconnected"); } });
    // leave the pad as we found it: triggers loose, nothing buzzing
    addEventListener("pagehide", function () { if (!hid.dev) return; trig.l = trig.r = OFF; pulse.l = pulse.r = null; hid.motors = [0, 0]; S.clear(); quiet(); sendState(true); usbAudioStop(); });
  }
  function pair() {   // must run inside a click or a real key press (WebHID's rule)
    if (!navigator.hid) { toast(window.isSecureContext ? "This browser has no WebHID. Use Chrome or Edge for the DualSense extras" : "WebHID needs https or localhost"); return Promise.resolve(false); }
    return navigator.hid.requestDevice({ filters: [{ vendorId: 0x054c, productId: 0x0ce6 }, { vendorId: 0x054c, productId: 0x0df2 }] })
      .then(function (l) { return l.length ? openHID(l[0]).then(function () { return true; }) : false; })
      .catch(function (e) { if (e && e.name === "SecurityError") toast("Browsers only allow pairing from a click or a keyboard press: click Pair a DualSense with the mouse"); return false; });
  }

  /* ================= the frame ================= */
  var rumbleT = 0, lastR = [0, 0], lastTick = now();
  function tick() {
    requestAnimationFrame(tick);
    var t = now(), dt = Math.min(0.1, (t - lastTick) / 1000); lastTick = t;
    poll(); pump();
    glyphAll(false);   // context changed (on foot / in a car / a menu): the same key can be a different button
    // nobody driving the feel (menus, paused, loading): let it all go and show the brand colour
    if (t - lastFeel > 250) { quiet(); trig.l = trig.r = OFF; light.r = 25; light.g = 195; light.b = 177; light.n = 0; light.bright = 0; ctx = "menu"; }
    if (hdActive()) { hid.motors = [0, 0]; sendState(false); return; }
    var m = S.rumble(dt);
    if (hid.dev) { hid.motors = [Math.round(m[0] * 255), Math.round(m[1] * 255)]; sendState(false); return; }
    // the Gamepad API (Xbox, DualShock 4, generic, and a DualSense nobody has paired)
    var g = pad.gp, act = g && g.vibrationActuator; if (!act || !act.playEffect) return;
    var k = gain(), tl = (trigNow("l").buzz || 0) * k, tr = (trigNow("r").buzz || 0) * k;
    var active = m[0] > 0.02 || m[1] > 0.02 || tl > 0 || tr > 0;
    var changed = Math.abs(m[0] - lastR[0]) + Math.abs(m[1] - lastR[1]) > 0.04;
    if (active ? !(changed || tl || tr || t - rumbleT > 80) : !(lastR[0] || lastR[1])) return;
    rumbleT = t; lastR = active ? m : [0, 0];
    var p, fx = act.effects || [];
    if (active && fx.indexOf && fx.indexOf("trigger-rumble") >= 0 && opt("padTriggers", true))
      p = act.playEffect("trigger-rumble", { duration: 140, strongMagnitude: lastR[0], weakMagnitude: lastR[1], leftTrigger: clamp(tl, 0, 1), rightTrigger: clamp(tr, 0, 1) });
    else if (active) p = act.playEffect("dual-rumble", { duration: 140, strongMagnitude: lastR[0], weakMagnitude: lastR[1] });
    else p = act.reset ? act.reset() : act.playEffect("dual-rumble", { duration: 1, strongMagnitude: 0, weakMagnitude: 0 });
    if (p && p.catch) p.catch(function () {});
  }
  requestAnimationFrame(tick);
  addEventListener("gamepadconnected", function () { lastPoll = 0; poll(); });
  addEventListener("gamepaddisconnected", function () { lastPoll = 0; poll(); });

  /* ================= prompts: controller glyphs ================= */
  // Every key prompt in the game is a <kbd>. While a pad is the last thing you touched, each one shows that
  // pad's button instead (PlayStation shapes, Xbox letters, or position diamonds on a generic pad); touch the
  // keyboard or the mouse and the keys come back. The same key can mean a different button by context
  // (W is the left stick on foot, R2 at the wheel), so the glyphs follow what you're doing.
  var glyphMode = "kb", glyphSig = "";
  function family() { return pad.kind === "dualsense" || pad.kind === "dualshock" ? "ps" : pad.kind === "xbox" ? "xbox" : "generic"; }
  // key text -> button, per context. Buttons: 0-3 face (bottom, right, left, top), l1 r1 l2 r2 l3 r3,
  // ls (left stick), du dd dl dr (d-pad), dud dlr (pairs), start, select. No entry = keep the key.
  var GLYPH = {
    menu: { Enter: 0, Esc: 1, Escape: 1, Backspace: 1, "↑": "du", "↓": "dd", "←": "dl", "→": "dr", Q: "l1", E: "r1", R: 3, M: "select",
      LS: "ls", RS: "rs", L2: "l2", R2: "r2", L1: "l1", R1: "r1" },
    ui: { Enter: 0, E: 3, Space: 2, Esc: 1, Backspace: 1, W: "du", S: "dd", A: "dl", D: "dr", "↑": "du", "↓": "dd" },
    dead: { Enter: 0, Space: 2 },
    car: { H: "l3", J: "dr", W: "r2", S: "l2", A: "ls", D: "ls", Space: 2, E: 3, L: "hold du", "\u2191": "du", Backspace: 1, Enter: 0, Esc: "start", M: "select" },
    foot: { W: "ls", A: "ls", S: "ls", D: "ls", Shift: "l3", Space: 0, E: 3, V: "dl", F: 1, Tab: "l1", R: "r1", Q: "r3", X: 2, L: "hold du", "↑": "du", Backspace: 1, G: "dd",
      Z: "dl", C: "dr", 1: "dlr", 2: "dlr", 3: "dlr", 4: "dlr", 5: "dlr", Esc: "start", M: "select", Enter: 0, Click: "r2" }
  };
  var LABEL = {
    ps: { l1: "L1", r1: "R1", l2: "L2", r2: "R2", l3: "L3", r3: "R3", start: "OPTIONS", select: "CREATE" },
    xbox: { l1: "LB", r1: "RB", l2: "LT", r2: "RT", l3: "LS", r3: "RS", start: "☰", select: "⧉" },
    generic: { l1: "L1", r1: "R1", l2: "L2", r2: "R2", l3: "L3", r3: "R3", start: "START", select: "SELECT" }
  };
  var SV = '<svg viewBox="0 0 24 24" width="1.5em" height="1.5em" style="vertical-align:-.42em;display:inline-block" aria-hidden="true">';
  function svgFace(fam, i) {
    var bg = '<circle cx="12" cy="12" r="11" fill="#14161b" stroke="rgba(247,242,234,.55)" stroke-width="1"/>';
    if (fam === "ps") {
      var sym = [
        '<path d="M7.5 7.5l9 9M16.5 7.5l-9 9" stroke="#7CB2E8" stroke-width="2.2" stroke-linecap="round"/>',
        '<circle cx="12" cy="12" r="5" fill="none" stroke="#FF6B6B" stroke-width="2.2"/>',
        '<rect x="7.2" y="7.2" width="9.6" height="9.6" fill="none" stroke="#E28CC3" stroke-width="2.2"/>',
        '<path d="M12 6.5l5.6 9.6H6.4z" fill="none" stroke="#3EE0B1" stroke-width="2.2" stroke-linejoin="round"/>'][i];
      return SV + bg + sym + "</svg>";
    }
    if (fam === "xbox") {
      var c = ["#5DC21E", "#E3312E", "#2A7FFF", "#F5C400"][i], t = "ABXY"[i];
      return SV + bg + '<text x="12" y="16.6" text-anchor="middle" font-family="Arial,sans-serif" font-weight="800" font-size="13" fill="' + c + '">' + t + "</text></svg>";
    }
    // generic: the four face buttons as a diamond, the one to press filled
    var pos = [[12, 18.5], [18.5, 12], [5.5, 12], [12, 5.5]], s = SV;
    for (var k = 0; k < 4; k++) s += '<circle cx="' + pos[k][0] + '" cy="' + pos[k][1] + '" r="3.6" fill="' + (k === i ? "#F7F2EA" : "none") + '" stroke="#F7F2EA" stroke-width="1.4"/>';
    return s + "</svg>";
  }
  function svgPad(arms) {
    var A = { u: "M9 2h6v7H9z", d: "M9 15h6v7H9z", l: "M2 9h7v6H2z", r: "M15 9h7v6h-7z" }, s = SV;
    for (var a in A) s += '<path d="' + A[a] + '" fill="' + (arms.indexOf(a) >= 0 ? "#F7F2EA" : "rgba(247,242,234,.22)") + '"/>';
    return s + '<rect x="9" y="9" width="6" height="6" fill="rgba(247,242,234,.22)"/></svg>';
  }
  function svgStick(c) {
    return SV + '<circle cx="12" cy="12" r="10.5" fill="#14161b" stroke="rgba(247,242,234,.55)" stroke-width="1"/><circle cx="12" cy="12" r="6" fill="none" stroke="#F7F2EA" stroke-width="1.6"/>' +
      '<path d="M12 2.8l1.8 2.2h-3.6zM12 21.2l1.8-2.2h-3.6zM2.8 12l2.2-1.8v3.6zM21.2 12l-2.2-1.8v3.6z" fill="#F7F2EA"/>' +
      '<text x="12" y="15" text-anchor="middle" font-family="Arial,sans-serif" font-weight="800" font-size="8" fill="#F7F2EA">' + (c || "L") + "</text></svg>";
  }
  function glyphHTML(b) {
    var fam = family();
    if (typeof b === "number") return svgFace(fam, b);
    if (b.slice(0, 5) === "hold ") return '<span class="pg-pill">HOLD</span> ' + glyphHTML(b.slice(5));
    if (b === "ls" || b === "rs") return svgStick(b === "rs" ? "R" : "L");
    if (b[0] === "d") return svgPad({ du: "u", dd: "d", dl: "l", dr: "r", dud: "ud", dlr: "lr" }[b]);
    // inside Ludo, Create / View is Ludo's: the map is the touchpad on PlayStation pads, else Options (it opens on the map)
    if (b === "select" && window.parent !== window) { if (fam === "ps") return '<span class="pg-pill">TOUCHPAD</span>'; b = "start"; }
    var t = LABEL[fam][b]; if (fam === "ps" && b === "select" && pad.kind === "dualshock") t = "SHARE";
    return '<span class="pg-pill">' + t + "</span>";
  }
  var rendered = new WeakMap(), normC = {}, normT = null;
  function norm(h) { if (normC[h] === undefined) { normT = normT || document.createElement("div"); normT.innerHTML = h; normC[h] = normT.innerHTML; } return normC[h]; }
  function glyphOne(el, map) {
    // the game rewrote this kbd since we last touched it: take its new key
    if (el.dataset.k !== undefined && rendered.get(el) !== el.innerHTML) delete el.dataset.k;
    if (el.dataset.k === undefined) el.dataset.k = el.textContent.trim();
    var b = map ? map[el.dataset.k] : undefined, html = b === undefined ? null : norm(glyphHTML(b));
    // a run of keys that are all one button ("{W} {A} {S} {D}", "{1} {2} {3}") shows the button once
    var prev = el.previousSibling; while (prev && prev.nodeType === 3 && !prev.textContent.trim()) prev = prev.previousSibling;
    var dup = html && prev && prev.nodeName === "KBD" && rendered.get(prev) === html && prev.classList.contains("pg");
    if (!html) { if (el.classList.contains("pg")) { el.textContent = el.dataset.k; el.classList.remove("pg"); el.style.display = ""; } rendered.set(el, el.innerHTML); return; }
    if (el.innerHTML !== html) el.innerHTML = html;
    el.classList.add("pg"); el.style.display = dup ? "none" : ""; rendered.set(el, el.innerHTML);
  }
  function glyphAll(force) {
    var sig = glyphMode + family() + ctx;
    if (!force && sig === glyphSig) return; glyphSig = sig;
    var list = document.getElementsByTagName("kbd"), map = glyphMode === "pad" ? GLYPH[ctx === "menu" ? "menu" : ctx] || GLYPH.foot : null;
    observer && observer.disconnect();
    for (var i = 0; i < list.length; i++) {
      var el = list[i];
      if (map) glyphOne(el, el.closest(".controls") ? GLYPH.foot : map);   // the controls list is always the on-foot buttons
      else if (el.classList.contains("pg")) { el.textContent = el.dataset.k; el.classList.remove("pg"); el.style.display = ""; delete el.dataset.k; }
    }
    watch();
  }
  var observer = null, glyphQueued = false;
  function watch() { if (observer && document.body) observer.observe(document.body, { childList: true, subtree: true, characterData: true }); }
  if (window.MutationObserver) observer = new MutationObserver(function () {
    if (glyphMode !== "pad" || glyphQueued) return;
    glyphQueued = true; requestAnimationFrame(function () { glyphQueued = false; glyphAll(true); });
  });
  function setGlyphMode(m) { if (m !== glyphMode) { glyphMode = m; document.documentElement.classList.toggle("lt-pad", m === "pad"); glyphAll(true); } }
  function glyphStyle() {
    var st = document.createElement("style");
    st.textContent = "kbd.pg{border-color:transparent!important;background:none;padding:0 1px!important;box-shadow:none}" +
      ".prompt kbd.pg{background:rgba(7,9,12,.85);border-color:var(--gold,#FFD36E)!important;padding:3px 5px!important}" +
      ".pg-pill{display:inline-block;font:800 .82em/1 Chivo,Arial,sans-serif;letter-spacing:.04em;padding:.28em .5em;border-radius:.7em;background:#14161b;color:#F7F2EA;border:1px solid rgba(247,242,234,.55)}";
    document.head.appendChild(st);
  }
  function glyphInit() {
    glyphStyle(); watch();
    // the keyboard or the mouse takes the prompts back (real events only: the pad's own key presses are synthetic)
    addEventListener("keydown", function (e) { if (e.isTrusted) setGlyphMode("kb"); }, true);
    addEventListener("mousedown", function (e) { if (e.isTrusted) setGlyphMode("kb"); }, true);
    addEventListener("wheel", function (e) { if (e.isTrusted) setGlyphMode("kb"); }, { capture: true, passive: true });
    addEventListener("mousemove", function (e) { if (e.isTrusted && Math.abs(e.movementX) + Math.abs(e.movementY) > 6) setGlyphMode("kb"); }, true);
  }
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", glyphInit); else glyphInit();

  /* ---- a small toast, in the game's type ---- */
  var toastEl = null, toastT = 0;
  function toast(msg) {
    if (!document.body) return;
    if (!toastEl) {
      toastEl = document.createElement("div");
      toastEl.style.cssText = "position:fixed;left:50%;bottom:6vh;transform:translateX(-50%);z-index:9999;padding:.7em 1.2em;background:rgba(7,9,12,.86);color:#F7F2EA;font:500 14px/1.3 Chivo,system-ui,sans-serif;letter-spacing:.02em;border-left:3px solid #19C3B1;pointer-events:none;opacity:0;transition:opacity .3s;max-width:80vw";
      document.body.appendChild(toastEl);
    }
    toastEl.textContent = msg; toastEl.style.opacity = "1";
    clearTimeout(toastT); toastT = setTimeout(function () { toastEl.style.opacity = "0"; }, 4200);
  }
  var subs = [];
  function emit() { subs.forEach(function (f) { try { f(api.state()); } catch (e) { console.warn(e); } }); }

  // the light in steps of 4: a smooth fade still looks smooth, but the report isn't resent for every tiny change
  function q4(x) { return clamp(Math.round((+x || 0) / 4) * 4, 0, 255); }
  var api = window.LT_PAD = {
    poll: poll, pair: pair, tap: tap, layer: layer, quiet: quiet,
    // the game says it's driving the feel this frame, and what you're doing: foot, car, ui or dead
    frame: function (c) { lastFeel = now(); ctx = c || "foot"; pump(); },
    // how far the fire trigger must travel before a shot (the break point of its resistance)
    fireAt: function (v) { fireAt = clamp(v, 0.3, 0.95); },
    // a left-right-left test buzz, for checking HD haptics (Settings)
    test: function () { if (ua.ctx && ua.ctx.state !== "running") ua.ctx.resume(); if (hid.starved) { hid.starved = false; hid.slow = 0; hid.cap = 8; hid.grow = 0; hid.lastRate = 0; hid.t0 = now(); hid.sent = 0; hid.st.t = 0; emit(); }
      for (var k = 0; k < 3; k++) tap({ f: 160, a: 0.7, dur: 0.12, pan: k % 2 ? 0.8 : -0.8, delay: k * 0.22 }); },
    usbInfo: function () { var c = ua.ctx; return c ? c.state + ", " + c.destination.maxChannelCount + " channels" : "off"; },
    stats: function () { return { rate: hid.st.rate, lat: Math.round(hid.st.lat), cap: hid.cap, starved: hid.starved, hd: hdActive(), dropped: hid.st.dropped, late: hid.st.late, stuck: hid.st.stuck, err: hid.st.err }; },
    triggers: function (l, r) { if (l) trig.l = l; if (r) trig.r = r; },
    triggerPulse: function (side, d, ms) { pulse[side] = { d: d, until: now() + (ms || 80) }; },
    light: function (r, g, b, bright) { light.r = q4(r); light.g = q4(g); light.b = q4(b); if (bright !== undefined) light.bright = bright; },
    leds: function (n) { light.n = n; },
    live: function () { return !!pad.gp && pad.used > now() - 15000; },
    get kind() { return pad.kind; },
    get hd() { return hdActive(); },
    usbHaptics: function () { return usbAudio(true); },
    _worklet: WORKLET,   // for tests
    get paired() { return !!hid.dev; },
    state: function () { return { kind: pad.kind, name: pad.gp ? label() : "None", paired: !!hid.dev, bt: hid.bt, hd: hdActive(), usb: !!ua.node, webhid: !!navigator.hid }; },
    on: function (f) { subs.push(f); }
  };
})();
