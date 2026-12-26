/* Offshore audio. The effects sprite loads in the background. The original
   synth remains playable on first input and when the sprite is unavailable. */
(function () {
  "use strict";
  var C = window.LT_CUE;
  var ctx = null, out, hall, plate, mverb, echo, B = {}, NZ = {}, SAT2, SAT4, streetVerb, timer = 0;
  // the street: buildings throw a shot back a beat later (made on first use)
  function street() { return streetVerb || (streetVerb = verb(1.7, 2.2, 0.055, 3600, 0.7, B.sfx)); }

  /* ---------------- utilities ---------------- */
  function seeded(a) {
    return function () {
      a |= 0; a = a + 0x6D2B79F5 | 0;
      var t = Math.imul(a ^ a >>> 15, 1 | a);
      t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t;
      return ((t ^ t >>> 14) >>> 0) / 4294967296;
    };
  }
  var rnd = seeded(1987);
  function mtof(m) { return 440 * Math.pow(2, (m - 69) / 12); }
  function now() { return ctx ? ctx.currentTime : 0; }
  function G(v) { var g = ctx.createGain(); g.gain.value = v === undefined ? 1 : v; return g; }
  function F(type, f, q) { var b = ctx.createBiquadFilter(); b.type = type; b.frequency.value = f; if (q !== undefined) b.Q.value = q; return b; }
  function O(type, f, t) { var o = ctx.createOscillator(); o.type = type; o.frequency.setValueAtTime(f, t); return o; }
  function P(v) { var p = ctx.createStereoPanner(); p.pan.value = v || 0; return p; }
  function chain() { for (var i = 0; i < arguments.length - 1; i++) arguments[i].connect(arguments[i + 1]); return arguments[arguments.length - 1]; }
  function send(node, fx, amt) { var s = G(amt); node.connect(s); s.connect(fx); return s; }
  function perc(g, t, a, peak, d) {
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(peak, t + a);
    g.gain.exponentialRampToValueAtTime(0.0001, t + a + d);
  }
  var slowRate = 1, beatT = 0, voices = [], activeSpeech = null, activeScreams = [], hospPaNodes = [], paUntil = 0, paused = false, pausedSpeech = null;
  function noise(kind, t, dur, loop) {
    var s = ctx.createBufferSource(); s.buffer = NZ[kind]; s.loop = !!loop; if (slowRate !== 1 && !loop) s.playbackRate.value = slowRate;
    if (loop) s.start(t, rnd() * 4); else s.start(t, rnd() * 2, dur);
    return s;
  }
  // unity gain for quiet signals, rounds peaks off softly (no hidden level boost)
  function sat(k) {
    var n = 4096, c = new Float32Array(n);
    for (var i = 0; i < n; i++) { var x = i / (n - 1) * 2 - 1; c[i] = Math.tanh(k * x) / k; }
    return c;
  }

  /* Noise beds, made seamless so looping never clicks. */
  function makeNoise(sec) {
    var sr = ctx.sampleRate, n = Math.floor(sr * sec), r = seeded(5);
    var w = ctx.createBuffer(1, n, sr), p = ctx.createBuffer(1, n, sr), b = ctx.createBuffer(1, n, sr);
    var W = w.getChannelData(0), Pk = p.getChannelData(0), Br = b.getChannelData(0);
    var b0 = 0, b1 = 0, b2 = 0, b3 = 0, b4 = 0, b5 = 0, b6 = 0, last = 0;
    for (var i = 0; i < n; i++) {
      var x = r() * 2 - 1; W[i] = x;
      b0 = 0.99886 * b0 + x * 0.0555179; b1 = 0.99332 * b1 + x * 0.0750759; b2 = 0.969 * b2 + x * 0.153852;
      b3 = 0.8665 * b3 + x * 0.3104856; b4 = 0.55 * b4 + x * 0.5329522; b5 = -0.7616 * b5 - x * 0.016898;
      Pk[i] = (b0 + b1 + b2 + b3 + b4 + b5 + b6 + x * 0.5362) * 0.11; b6 = x * 0.115926;
      last = (last + 0.02 * x) / 1.02; Br[i] = last * 3.5;
    }
    [W, Pk, Br].forEach(function (d) { var s = d[n - 1] - d[0]; for (var j = 0; j < n; j++) d[j] -= s * j / (n - 1); });
    NZ.white = w; NZ.pink = p; NZ.brown = b;
  }

  /* Generated stereo impulse response: early reflections, then a dense
     tail that darkens as it decays, the way real rooms lose highs first. */
  function impulse(sec, shape, pre, damp) {
    var sr = ctx.sampleRate, len = Math.floor(sr * sec), buf = ctx.createBuffer(2, len, sr), p0 = Math.floor(sr * pre);
    for (var c = 0; c < 2; c++) {
      var d = buf.getChannelData(c), lp = 0, r = seeded(31 + c * 7);
      for (var i = p0; i < len; i++) {
        var x = (i - p0) / (len - p0);
        var fc = damp * (1 - 0.88 * x), a = Math.exp(-2 * Math.PI * fc / sr);
        lp = (1 - a) * ((r() * 2 - 1) * Math.pow(1 - x, shape)) + a * lp;
        d[i] = lp;
      }
      for (var e = 0; e < 9; e++) {
        var at = Math.floor(sr * (pre + 0.003 + r() * 0.045));
        if (at < len) d[at] += (r() < 0.5 ? -1 : 1) * (0.6 - e * 0.05);
      }
    }
    return buf;
  }
  function verb(sec, shape, pre, damp, ret, dest) {
    var cv = ctx.createConvolver(); cv.buffer = impulse(sec, shape, pre, damp);
    chain(cv, G(ret), dest); return cv;
  }
  function pingpong(time, dest) {
    var inp = G(1), hp = F("highpass", 350), l = ctx.createDelay(2), r = ctx.createDelay(2);
    var lp = F("lowpass", 2600, 0.5), f1 = G(0.36), f2 = G(0.36), pl = P(-0.8), pr = P(0.8), ret = G(0.8);
    l.delayTime.value = time; r.delayTime.value = time;
    chain(inp, hp, l); chain(l, pl, ret); chain(l, lp, f1, r); chain(r, pr, ret); chain(r, f2, l);
    ret.connect(dest); return inp;
  }

  /* ---------------- graph ---------------- */
  // where the recorded effects go when it isn't straight to the effects bus, and the rooms they ring in
  var foleyRoutes = {
    get loop() { return B.loop; }, get under() { return B.under; }, get ui() { return B.ui; }, get vox() { return B.vox; }, get cine() { return B.cine; },
    get horror() { if (!B.horror) { B.horror = G(1); B.horror.connect(B.sfx); send(B.horror, bigRoom(), 0.45); } return B.horror; },
    space: function (node, room, amount) { send(node, room === "small" ? smallRoom() : room === "large" ? bigRoom() : street(), amount); },
    duck: function (sec) { duck(sec, 0.6); }
  };
  function smallRoom() { return sample.room || (sample.room = verb(0.55, 3.2, 0.004, 5200, 0.55, B.sfx)); }
  function bigRoom() { return bigVerb || (bigVerb = verb(1.9, 2.4, 0.018, 4200, 0.55, B.sfx)); }
  var bigVerb = null;
  function rec(name, opt) { return foley ? foley("loop", [name, opt || {}]) : null; }
  function vol(db) { return Math.pow(10, db / 20); }
  function init(given) {
    if (ctx) { if (ctx.resume && ctx.state === "suspended") ctx.resume(); return ctx; }
    ctx = given || new (window.AudioContext || window.webkitAudioContext)({ latencyHint: "interactive" });
    makeNoise(8); shutter(); SAT2 = sat(2.2);

    // master: subsonic cut, glue compression, tape saturation, brickwall limiter
    out = G(0.8);
    var hp = F("highpass", 24, 0.6), glue = ctx.createDynamicsCompressor(), tape = ctx.createWaveShaper(), trim = G(0.92), lim = ctx.createDynamicsCompressor();
    glue.threshold.value = -20; glue.knee.value = 12; glue.ratio.value = 2.2; glue.attack.value = 0.025; glue.release.value = 0.3;
    tape.curve = sat(1.3); tape.oversample = "4x";
    lim.threshold.value = -2; lim.knee.value = 0; lim.ratio.value = 20; lim.attack.value = 0.001; lim.release.value = 0.12;
    B.slowLP = F("lowpass", 20000, 0.9);   // the bullet cam pulls everything down through this
    chain(out, B.slowLP, hp, glue, tape, trim, lim, ctx.destination);
    B.cine = G(1); B.cine.connect(hp);       // the bullet cam's own sounds stay clear of that

    B.world = G(1); B.world.connect(out);        // all gameplay world audio fades out cleanly when paused
    hall = verb(3.6, 2.4, 0.03, 4600, 0.5, B.world);
    plate = verb(1.3, 3.0, 0.006, 8000, 0.45, out);

    B.sfx = G(1); B.sfx.connect(B.world);
    if (foleyURL) foleyReady = import(foleyURL)
      .then(m => m.createFoley(ctx, B.sfx, () => slowRate, foleyRoutes))
      .then(play => { foley = play; ambRecorded(); return true; })
      .catch(() => false);
    B.seq = G(1); B.seq.connect(B.sfx);          // intro cues live here so a skip can cut them
    B.ui = G(0.75); B.ui.connect(out); send(B.ui, plate, 0.16);
    B.amb = G(0);
    B.mtrim = G(0.7); B.mtrim.connect(out);      // music level (settings)
    B.wmus = G(1); B.wmus.connect(B.mtrim);      // in-world music gate (fades to 0 on pause)
    B.song = G(0); B.song.connect(B.mtrim);       // the loading-screen song
    B.pause = G(0); B.pause.connect(B.mtrim);     // the pause-menu loop (clear, respects music volume)
    // voices: their own bus (rumble cut, presence lift, a firm compressor) so people read over the street;
    // while anyone speaks or screams, the beds under them (sea, wind, engines, hiss) duck out of the way
    B.under = G(1); B.btrim = G(1); chain(B.under, B.btrim, B.world); B.amb.connect(B.under);
    B.loop = G(1); B.loop.connect(B.under);       // engines, hydrant hiss
    B.vox = G(1.0);
    var vh = F("highpass", 130, 0.7), vp = F("peaking", 2500, 0.9), vc = ctx.createDynamicsCompressor(); vp.gain.value = 3;
    vc.threshold.value = -18; vc.knee.value = 10; vc.ratio.value = 2.8; vc.attack.value = 0.006; vc.release.value = 0.2;
    chain(B.vox, vh, vp, vc, B.world);

    // music: everything feeds a tone filter -> B.wmus so pause can cleanly fade world music to silence
    B.mus = G(0); B.tone = F("lowpass", 18000, 0.6); chain(B.mus, B.tone, B.wmus);
    B.bed = G(1); B.bed.connect(B.tone);          // pre-rendered music + ocean loop
    mverb = verb(2.8, 2.6, 0.02, 5200, 0.55, B.tone);
    echo = pingpong(60 / C.bpm * 0.75, B.tone);
    B.drums = G(0.85); B.drums.connect(B.mus);
    var kp = P(0), lfo = O("sine", 3.4, 0), lg = G(0.28);
    B.keys = G(0.9); chain(B.keys, kp, B.mus); chain(lfo, lg, kp.pan); lfo.start(0);   // suitcase autopan
    B.pad = G(0.55); B.duck = G(1); chain(B.pad, B.duck, B.mus);
    B.bass = G(0.85); B.bass.connect(B.mus);
    B.lead = G(0.55); B.lead.connect(B.mus);
    send(B.keys, mverb, 0.3); send(B.keys, echo, 0.1); send(B.pad, mverb, 0.4);
    send(B.lead, mverb, 0.42); send(B.lead, echo, 0.32);

    if (!given) timer = setInterval(function () { pump(ctx.currentTime + 0.25); }, 25);
    if (window.LT_SET && !given) LT_SET.on(function (k, v, S) { mix(S); });
    return ctx;
  }

  /* ---------------- instruments ---------------- */
  // FM electric piano: carrier + modulator at 1:1 for the body, a short
  // high tine for the strike. Index falls over time so notes mellow out.
  function rhodes(m, t, vel, dur, dest, pan) {
    var f = mtof(m), car = O("sine", f, t), mod = O("sine", f, t), tine = O("sine", f * 7.01, t);
    var mi = G(0), ti = G(0), amp = G(0), p = P(pan || 0);
    mi.gain.setValueAtTime(f * (0.8 + 1.7 * vel), t); mi.gain.setTargetAtTime(f * 0.16, t, 0.5);
    ti.gain.setValueAtTime(f * 1.3 * vel, t); ti.gain.setTargetAtTime(0, t, 0.022);
    chain(mod, mi); mi.connect(car.frequency); chain(tine, ti); ti.connect(car.frequency);
    var pk = 0.11 * (0.3 + 0.7 * vel);
    amp.gain.setValueAtTime(0, t); amp.gain.linearRampToValueAtTime(pk, t + 0.005);
    amp.gain.setTargetAtTime(pk * 0.3, t + 0.006, 0.7);
    amp.gain.setTargetAtTime(0, t + dur, 0.1);
    chain(car, amp, p, dest);
    var end = t + dur + 0.8;
    [car, mod, tine].forEach(function (o) { o.start(t); o.stop(end); });
  }
  function strum(notes, t, vel, dur, dest) {
    notes.forEach(function (m, i) {
      rhodes(m, t + i * 0.011 + (rnd() - 0.5) * 0.006, vel * (0.85 + rnd() * 0.3), dur, dest || B.keys, (i - 1.5) * 0.12);
    });
  }
  // Wide detuned-saw pad with a slow filter swell.
  function pad(ms, t, dur) {
    var lp = F("lowpass", 450, 0.8), amp = G(0);
    lp.frequency.setValueAtTime(420, t); lp.frequency.linearRampToValueAtTime(1500, t + dur * 0.55); lp.frequency.linearRampToValueAtTime(600, t + dur + 1.4);
    amp.gain.setValueAtTime(0, t); amp.gain.linearRampToValueAtTime(0.03, t + 0.9);
    amp.gain.setValueAtTime(0.03, t + dur); amp.gain.linearRampToValueAtTime(0, t + dur + 1.4);
    chain(lp, amp, B.pad);
    ms.forEach(function (m) {
      [-1, 0, 1].forEach(function (k) {
        var o = O("sawtooth", mtof(m), t), p = P(k * 0.7);
        o.detune.value = k * 9 + (rnd() - 0.5) * 5;
        chain(o, p, lp); o.start(t); o.stop(t + dur + 1.5);
      });
    });
  }
  function bass(m, t, dur, vel) {
    var f = mtof(m), o = O("sine", f, t), o2 = O("triangle", f * 2, t), g2 = G(0.16), sh = ctx.createWaveShaper(), lp = F("lowpass", 650, 0.7), amp = G(0);
    sh.curve = SAT2; chain(o2, g2, sh); o.connect(sh); chain(sh, lp, amp, B.bass);
    var pk = 0.75 * (vel || 1);
    amp.gain.setValueAtTime(0, t); amp.gain.linearRampToValueAtTime(pk, t + 0.008);
    amp.gain.setTargetAtTime(pk * 0.7, t + 0.01, 0.16); amp.gain.setTargetAtTime(0, t + dur, 0.035);
    var end = t + dur + 0.3; o.start(t); o2.start(t); o.stop(end); o2.stop(end);
  }
  function kick(t, vel) {
    var o = O("sine", 150, t), a = G(0), cg = G(0), c = noise("white", t, 0.02), ch = F("highpass", 1800);
    o.frequency.exponentialRampToValueAtTime(56, t + 0.07); o.frequency.exponentialRampToValueAtTime(46, t + 0.35);
    var pk = 0.8 * (vel || 1);
    a.gain.setValueAtTime(0, t); a.gain.linearRampToValueAtTime(pk, t + 0.002); a.gain.setTargetAtTime(0, t + 0.01, 0.12);
    chain(o, a, B.drums); perc(cg, t, 0.001, 0.1, 0.012); chain(c, ch, cg, B.drums);
    o.start(t); o.stop(t + 0.8);
    B.duck.gain.setTargetAtTime(0.32, t, 0.004); B.duck.gain.setTargetAtTime(1, t + 0.05, 0.14);   // sidechain
  }
  function clap(t, vel) {
    var n = noise("white", t, 0.4), hp = F("highpass", 550), bp = F("bandpass", 1250, 0.9), g = G(0), p = P(0.06), v = 0.3 * (vel || 1);
    g.gain.setValueAtTime(0, t);
    [0, 0.011, 0.022].forEach(function (d) { g.gain.setValueAtTime(v, t + d); g.gain.exponentialRampToValueAtTime(v * 0.15, t + d + 0.009); });
    g.gain.setValueAtTime(v * 0.8, t + 0.031); g.gain.exponentialRampToValueAtTime(0.0001, t + 0.26);
    chain(n, hp, bp, g, p, B.drums); send(p, mverb, 0.3);
    var b = O("triangle", 190, t), bg = G(0); perc(bg, t, 0.001, 0.07 * (vel || 1), 0.07); chain(b, bg, B.drums); b.start(t); b.stop(t + 0.15);
  }
  var METAL = [205.3, 304.4, 369.6, 522.7, 540, 800];   // the classic six-square hat
  function hat(t, vel, open) {
    var bp = F("bandpass", 10500, 0.8), hp = F("highpass", 7200), g = G(0), p = P(0.22), d = open ? 0.3 : 0.045;
    perc(g, t, 0.001, 0.05 * vel, d); chain(bp, hp, g, p, B.drums);
    METAL.forEach(function (f) { var o = O("square", f * 1.5, t); o.connect(bp); o.start(t); o.stop(t + d + 0.05); });
  }
  function shaker(t, vel) {
    var n = noise("white", t, 0.12), hp = F("highpass", 6000), bp = F("bandpass", 9000, 0.7), g = G(0), p = P(-0.3);
    g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(0.026 * vel, t + 0.018); g.gain.exponentialRampToValueAtTime(0.0001, t + 0.09);
    chain(n, hp, bp, g, p, B.drums);
  }
  function lead(m, t, dur, from) {
    var f = mtof(m), o = O("triangle", from ? mtof(from) : f, t), o2 = O("sine", f * 2, t), g2 = G(0.1), lp = F("lowpass", 2300, 0.5), amp = G(0);
    if (from) o.frequency.exponentialRampToValueAtTime(f, t + 0.08);
    var vib = O("sine", 5.1, t), vg = G(0); vg.gain.setValueAtTime(0, t); vg.gain.linearRampToValueAtTime(f * 0.006, t + 0.4);
    chain(vib, vg); vg.connect(o.frequency);
    chain(o2, g2, lp); chain(o, lp, amp, B.lead);
    amp.gain.setValueAtTime(0, t); amp.gain.linearRampToValueAtTime(0.1, t + 0.05);
    amp.gain.setTargetAtTime(0.075, t + 0.05, 0.3); amp.gain.setTargetAtTime(0, t + dur, 0.08);
    var end = t + dur + 0.6; [o, o2, vib].forEach(function (x) { x.start(t); x.stop(end); });
  }

  /* ---------------- the track ----------------
     D minor, 92 bpm, swung sixteenths. Dm9, Bbmaj9, Gm9, Am11. */
  var PROG = [
    { root: 38, keys: [53, 57, 60, 64] },
    { root: 34, keys: [53, 57, 60, 62] },
    { root: 31, keys: [53, 57, 58, 62] },
    { root: 33, keys: [55, 60, 62, 64] }
  ];
  // [bar of the 4-bar loop, step, note, length in steps, glide from]
  var MEL = [[2, 2, 69, 2], [2, 4, 70, 2, 69], [2, 6, 74, 6, 70], [2, 13, 72, 3], [3, 0, 69, 4, 72], [3, 6, 67, 2], [3, 8, 64, 4, 67], [3, 12, 62, 4]];
  var BASS = { 0: [0, 5.5, 1], 7: [0, 1.6, 0.8], 10: [12, 1.6, 0.85], 14: [7, 1.6, 0.8] };
  var S16 = 15 / C.bpm, SWING = 0.56;
  var M = { on: false, t0: 0, step: 0, next: 0, secs: [] };

  function sectionAt(t) { var s = "intro"; M.secs.forEach(function (x) { if (x.t <= t + 1e-4) s = x.name; }); return s; }
  function stepAt(i, t) {
    var bar = Math.floor(i / 16), s = i % 16, ch = PROG[bar % 4], full = sectionAt(t) !== "intro";
    var ts = t + ((s % 2) ? (SWING - 0.5) * 2 * S16 : 0), BAR = 16 * S16;
    if (s === 0) { pad(ch.keys.concat([ch.root + 24]), t, BAR); strum(ch.keys, t, full ? 0.62 : 0.42, full ? S16 * 7 : BAR * 0.95); }
    if (!full) return;
    if (s === 6) strum(ch.keys, ts, 0.34, S16 * 3.5);
    if (s === 11 && bar % 2) strum(ch.keys.slice(1), ts, 0.26, S16 * 2);
    if (BASS[s]) bass(ch.root + BASS[s][0], ts, BASS[s][1] * S16, BASS[s][2]);
    if (s === 0 || s === 7 || s === 10) kick(ts, s === 0 ? 1 : 0.78);
    if (s === 4 || s === 12) clap(ts, s === 12 ? 1 : 0.9);
    if (s % 2 === 0) hat(ts, s % 4 === 2 ? 0.9 : 0.55, s === 14 && bar % 2 === 1);
    if (s === 3 || s === 11) hat(ts, 0.3, false);
    shaker(ts, s % 2 ? 0.9 : 0.5);
    if (Math.floor(bar / 4) % 2 === 1) MEL.forEach(function (n) { if (n[0] === bar % 4 && n[1] === s) lead(n[2], ts, n[3] * S16, n[4]); });
  }

  function musicStart(t, section) {
    if (!ctx) return;
    M.on = true; M.t0 = t; M.step = 0; M.next = t; M.secs = [{ t: t, name: section || "intro" }];
    var intro = (section || "intro") === "intro";
    B.mus.gain.cancelScheduledValues(t); B.mus.gain.setValueAtTime(0, t);
    B.mus.gain.linearRampToValueAtTime(intro ? 0.6 : 0.75, t + (intro ? 2.2 : 0.04));
    B.tone.frequency.cancelScheduledValues(t); B.tone.frequency.setValueAtTime(intro ? 1100 : 17000, t);
  }
  function musicSection(name, t) {
    if (!ctx) return;
    M.secs.push({ t: t, name: name });
    if (name !== "intro") {
      B.tone.frequency.setValueAtTime(1100, t - 1.6); B.tone.frequency.exponentialRampToValueAtTime(2600, t - 0.02);
      B.tone.frequency.setTargetAtTime(17000, t, 0.012); B.mus.gain.setTargetAtTime(0.75, t, 0.02);
    }
  }
  function musicStop(t) { if (!ctx) return; t = t || now(); M.on = false; B.mus.gain.cancelScheduledValues(t); B.mus.gain.setTargetAtTime(0, t, 0.25); }

  /* ---------------- the ocean ----------------
     Brown noise surf whose filter and level swell and crash on a seeded,
     irregular rhythm, white-noise foam fizzing after each break, a slow
     wind band and a far-off city rumble. */
  var W = { on: false, next: 0, nodes: [] };
  function ambStart(t, level) {
    if (!ctx || W.on) return; t = t || now();
    W.on = true; W.next = t; W.nodes = []; W.level = level || 0.55;
    var sl = F("lowpass", 400, 0.4), sg = G(0.15), fh = F("highpass", 2200), fl = F("lowpass", 9000), fg = G(0.02);
    [-0.6, 0.6].forEach(function (pan) { var b = noise("brown", t, 0, true); chain(b, P(pan), sl); W.nodes.push(b); });
    [-0.5, 0.5].forEach(function (pan) { var w = noise("white", t, 0, true); chain(w, P(pan), fh); W.nodes.push(w); });
    // sea (surf + foam) and land (wind + far rumble) get their own faders so the game can pull the surf
    // back as you head inland (sfx.ambience); both start at whatever the last in-game mix asked for
    W.seaG = G(AMB.sea); W.landG = G(AMB.land); W.seaG.connect(B.amb); W.landG.connect(B.amb);
    chain(sl, sg, W.seaG); chain(fh, fl, fg, W.seaG);
    var pk = noise("pink", t, 0, true), wb = F("bandpass", 520, 0.5), wg = G(0.05), lfo = O("sine", 0.06, t), lg = G(260);
    chain(lfo, lg); lg.connect(wb.frequency); chain(pk, wb, wg, W.landG); lfo.start(t);
    var cb = noise("brown", t, 0, true), cg = G(0.1); chain(cb, F("lowpass", 140, 0.5), cg, W.landG);
    W.nodes.push(pk, lfo, cb);
    W.surf = sl; W.surfG = sg; W.fizz = fg; W.synth = [sg, fg, wg, cg]; W.rec = null; ambRecorded();
    B.amb.gain.cancelScheduledValues(t); B.amb.gain.setValueAtTime(0, t); B.amb.gain.linearRampToValueAtTime(W.level, t + 2.6);
  }
  // once the recordings are in, real surf and wind take over from the noise
  function ambRecorded() {
    if (!foley || !W.on || W.rec) return;
    W.rec = [
      rec("surf", { dest: W.seaG, gain: vol(-27), pan: -0.55 }), rec("surf2", { dest: W.seaG, gain: vol(-28), pan: 0.55 }),
      rec("wind", { dest: W.landG, gain: vol(-41), pan: -0.4, cutoff: 1800 }), rec("wind", { dest: W.landG, gain: vol(-42), pan: 0.45, pitch: 0.82, cutoff: 1500 })
    ];
    var t = now();
    W.synth.forEach(function (g) { g.gain.cancelScheduledValues(t); g.disconnect(); });
    W.nodes.forEach(function (n) { n.stop(t + 0.05); }); W.nodes = [];
  }
  function wave() {
    if (W.rec) { W.next += 30; return; }
    var t = W.next, L = 5.8 + rnd() * 3.2, a = 0.6 + rnd() * 0.4, f = W.surf.frequency, g = W.surfG.gain, z = W.fizz.gain;
    f.setValueAtTime(380, t); f.linearRampToValueAtTime(900 + 900 * a, t + L * 0.36); f.exponentialRampToValueAtTime(520, t + L * 0.62); f.linearRampToValueAtTime(380, t + L);
    g.setValueAtTime(0.14, t); g.linearRampToValueAtTime(0.3 + 0.3 * a, t + L * 0.36); g.linearRampToValueAtTime(0.2, t + L * 0.7); g.linearRampToValueAtTime(0.14, t + L);
    z.setValueAtTime(0.015, t); z.setValueAtTime(0.015, t + L * 0.33); z.linearRampToValueAtTime(0.02 + 0.07 * a, t + L * 0.42); z.exponentialRampToValueAtTime(0.015, t + L * 0.95);
    W.next = t + L;
  }
  function ambStop(t) {
    if (!ctx || !W.on) return; t = t || now(); W.on = false;
    B.amb.gain.cancelScheduledValues(t); B.amb.gain.setTargetAtTime(0, t, 0.3);
    W.nodes.forEach(function (n) { n.stop(t + 2); });
    if (W.rec) { var old = W.rec; W.rec = null; setTimeout(function () { old.forEach(function (h) { h.stop(0.8); }); }, 1200); }
  }

  /* ---------------- the neighbourhood ----------------
     Quiet district beds under the street: a traffic rumble and tyre wash
     downtown, rooftop HVAC hum, leaves and crickets in the suburbs and parks,
     and sparse far-off one-shots (horns, dogs, birds, gulls, dock clanks, a
     ship's horn). sfx.ambience() crossfades between district profiles every
     frame and also sets how much surf you hear by your distance to the water. */
  var AMB = { sea: 1, land: 1, built: false, last: 0, mix: null };
  //            rumble wash  hum   leaves crick  birds  horn   dog    gull   clank  ship
  var AMB_P = {
    downtown:    [1.0,  0.85, 0.55, 0.0,  0.1,  0.02,  0.07,  0.0,   0.01,  0.01,  0],
    midtown:     [0.7,  0.6,  0.35, 0.15, 0.3,  0.05,  0.04,  0.015, 0.0,   0.0,   0],
    port:        [0.45, 0.2,  0.9,  0.0,  0.05, 0.0,   0.012, 0.0,   0.06,  0.09,  0.006],
    tideline:    [0.35, 0.3,  0.12, 0.4,  0.6,  0.1,   0.014, 0.03,  0.03,  0.0,   0],
    bellwether:  [0.18, 0.12, 0.05, 0.7,  1.0,  0.14,  0.004, 0.045, 0.0,   0.0,   0],
    park:        [0.4,  0.3,  0.05, 0.75, 0.8,  0.18,  0.02,  0.01,  0.0,   0.0,   0],
    centralpark: [0.2,  0.12, 0.0,  0.9,  1.0,  0.22,  0.006, 0.02,  0.0,   0.0,   0],
    marina:      [0.15, 0.08, 0.2,  0.2,  0.3,  0.03,  0.004, 0.0,   0.08,  0.035, 0.002],
    beach:       [0.12, 0.05, 0.0,  0.1,  0.2,  0.0,   0.003, 0.0,   0.07,  0.0,   0.002],
    pier:        [0.1,  0.04, 0.0,  0.0,  0.1,  0.0,   0.002, 0.0,   0.09,  0.0,   0.003],
    bridge:      [0.5,  0.9,  0.0,  0.0,  0.0,  0.0,   0.01,  0.0,   0.03,  0.0,   0.002]
  };
  // a looping bed of cricket chirps, rendered once (pulse trains of a ~4.4 kHz tone, jittered)
  function cricketBuf(sec, f, seed) {
    var sr = ctx.sampleRate, n = Math.floor(sr * sec), b = ctx.createBuffer(1, n, sr), d = b.getChannelData(0), r = seeded(seed);
    for (var c = 0.05 + r() * 0.1; c < sec - 0.25; c += 0.32 + r() * 0.28) {
      var pulses = 2 + Math.floor(r() * 3), ff = f * (0.97 + r() * 0.06), amp = 0.5 + r() * 0.5;
      for (var p = 0; p < pulses; p++) {
        var s0 = Math.floor((c + p * 0.034) * sr), len = Math.floor(0.02 * sr);
        for (var i = 0; i < len && s0 + i < n; i++) { var e = Math.sin(Math.PI * i / len); d[s0 + i] += Math.sin(2 * Math.PI * ff * i / sr) * e * e * amp; }
      }
    }
    return b;
  }
  // the beds from recordings: [loop, dB at a district's full 1.0, pan, pitch, low-pass], in AMB_P's order
  var AMB_REC = [
    [["traffic", -40, -0.45, 0.9, 1500], ["town", -42, 0.45, 0.94, 1200]],
    [["town", -42, 0.2, 1.06, 5200]],
    [["aircon", -46, -0.3, 0.9, 2400]],
    [["leaves", -44, -0.5, 1, 9000], ["leaves", -45, 0.5, 0.88, 8000]],
    [["crickets", -47, -0.6, 1, 12000], ["crickets2", -48, 0.6, 0.97, 12000]]
  ];
  var AMB_NAMES = [null, null, null, null, null, "bird", "horn", "dog", "gull", "clank", "ship"];
  function buildAmb(t) {
    var bus = G(1); bus.connect(B.under); AMB.bus = bus;
    // traffic rumble: low brown noise
    var rb = noise("brown", t, 0, true), rg = G(0); chain(rb, F("lowpass", 240, 0.5), rg, bus);
    // tyre wash: pink band that swells as unseen cars pass
    var wn = noise("pink", t, 0, true), wf = F("bandpass", 700, 0.6), wl = O("sine", 0.09, t), wlg = G(380), wsw = G(0.7), wsl = O("sine", 0.13, t), wslg = G(0.3), wg = G(0);
    chain(wl, wlg); wlg.connect(wf.frequency); chain(wsl, wslg); wslg.connect(wsw.gain); chain(wn, wf, wsw, wg, P(0.15), bus); wl.start(t); wsl.start(t);
    // rooftop HVAC / transformer hum
    var h1 = O("sine", 60, t), h2 = O("sine", 120, t), h3 = noise("brown", t, 0, true), hg = G(0), h2g = G(0.5), h3f = F("bandpass", 170, 1.4), h3g = G(1.6);
    chain(h1, hg); chain(h2, h2g, hg); chain(h3, h3f, h3g, hg); hg.connect(bus); h1.start(t); h2.start(t);
    // leaves in the wind: airy pink with slow gusts
    var ln = noise("pink", t, 0, true), lgust = G(0.55), lgo = O("sine", 0.11, t), lgog = G(0.45), lg = G(0);
    chain(lgo, lgog); lgog.connect(lgust.gain); chain(ln, F("highpass", 1600, 0.5), F("lowpass", 6500, 0.5), lgust, lg, P(-0.2), bus); lgo.start(t);
    // crickets: two looping chirp beds, panned apart
    var cg = G(0);
    [[2.3, 4400, 11, -0.55], [3.1, 4750, 23, 0.6]].forEach(function (q) {
      var s = ctx.createBufferSource(); s.buffer = cricketBuf(q[0], q[1], q[2]); s.loop = true; chain(s, F("highpass", 2500), P(q[3]), cg); s.start(t, rnd() * q[0]);
    });
    cg.connect(bus);
    AMB.g = [rg, wg, hg, lg, cg]; AMB.lvl = [0.055, 0.02, 0.009, 0.016, 0.006];
    AMB.mix = [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0];
    AMB.built = true;
  }
  // one-shots, always distant: v is 0..1 loudness, pan -1..1
  function ambOut(v, pan, wet) { var g = G(v); chain(g, P(pan), AMB.bus); if (wet) send(g, street(), wet); return g; }
  function ambHorn(t) {
    var v = 0.006 + rnd() * 0.008, out = ambOut(v, rnd() * 2 - 1, 0.5), lp = F("lowpass", 700 + rnd() * 500, 0.7), f = 330 + rnd() * 90, n = rnd() < 0.35 ? 2 : 1;
    lp.connect(out);
    for (var k = 0; k < n; k++) {
      var t0 = t + k * 0.28, d = n > 1 ? 0.16 : 0.3 + rnd() * 0.5, g = G(0); g.connect(lp);
      g.gain.setValueAtTime(0, t0); g.gain.linearRampToValueAtTime(1, t0 + 0.02); g.gain.setValueAtTime(1, t0 + d); g.gain.linearRampToValueAtTime(0, t0 + d + 0.05);
      [f, f * 1.26].forEach(function (ff) { var o = O("sawtooth", ff, t0); o.connect(g); o.start(t0); o.stop(t0 + d + 0.08); });
    }
  }
  function ambDog(t) {
    var out = ambOut(0.012 + rnd() * 0.01, rnd() * 2 - 1, 0.35), lp = F("lowpass", 1400, 0.7), n = 1 + Math.floor(rnd() * 3), f = 300 + rnd() * 160;
    lp.connect(out);
    for (var k = 0; k < n; k++) {
      var t0 = t + k * (0.28 + rnd() * 0.14), o = O("sawtooth", f * 1.3, t0), og = G(0), nz = noise("pink", t0, 0.14), bp = F("bandpass", 800, 2.5), ng = G(0);
      o.frequency.exponentialRampToValueAtTime(f * 0.75, t0 + 0.12); perc(og, t0, 0.008, 0.5, 0.12); chain(o, F("bandpass", 650, 1.2), og, lp); o.start(t0); o.stop(t0 + 0.16);
      perc(ng, t0, 0.004, 0.7, 0.09); chain(nz, bp, ng, lp);
    }
  }
  function ambBird(t) {
    var out = ambOut(0.004 + rnd() * 0.005, rnd() * 2 - 1, 0.15), n = 3 + Math.floor(rnd() * 5), base = 2400 + rnd() * 1800, up = rnd() < 0.5;
    for (var k = 0; k < n; k++) {
      var t0 = t + k * (0.07 + rnd() * 0.06), o = O("sine", base * (0.9 + rnd() * 0.2), t0), g = G(0), dur = 0.04 + rnd() * 0.05;
      o.frequency.exponentialRampToValueAtTime(base * (up ? 1.45 : 0.7), t0 + dur); perc(g, t0, 0.006, 1, dur); chain(o, g, out); o.start(t0); o.stop(t0 + dur + 0.03);
    }
  }
  function ambGull(t) {
    var out = ambOut(0.006 + rnd() * 0.007, rnd() * 2 - 1, 0.3), bp = F("bandpass", 1500, 1.5), n = 2 + Math.floor(rnd() * 3), f = 900 + rnd() * 300;
    bp.connect(out);
    for (var k = 0; k < n; k++) {
      var t0 = t + k * (0.3 + rnd() * 0.15), d = k === 0 ? 0.45 : 0.24, o = O("sawtooth", f, t0), g = G(0);
      o.frequency.linearRampToValueAtTime(f * 1.7, t0 + d * 0.3); o.frequency.exponentialRampToValueAtTime(f * 0.85, t0 + d);
      g.gain.setValueAtTime(0, t0); g.gain.linearRampToValueAtTime(1, t0 + 0.03); g.gain.exponentialRampToValueAtTime(0.001, t0 + d); chain(o, g, bp); o.start(t0); o.stop(t0 + d + 0.02);
    }
  }
  function ambClank(t) {
    var out = ambOut(0.008 + rnd() * 0.01, rnd() * 2 - 1, 0.7), k = 0.7 + rnd() * 0.6;
    [523, 1187, 1873, 2711].forEach(function (f, i) { var o = O("sine", f * k, t), g = G(0); perc(g, t, 0.001, [0.6, 0.4, 0.25, 0.15][i], 0.5 + rnd() * 0.5); chain(o, F("lowpass", 2600), g, out); o.start(t); o.stop(t + 1.1); });
    var n = noise("white", t, 0.03), ng = G(0); perc(ng, t, 0.001, 0.4, 0.03); chain(n, F("bandpass", 2000, 1), ng, out);
  }
  function ambShip(t) {
    var out = ambOut(0.02, rnd() * 1.2 - 0.6, 0.8), lp = F("lowpass", 320, 0.8), g = G(0), d = 2.2 + rnd() * 1.2;
    g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(1, t + 0.25); g.gain.setValueAtTime(1, t + d); g.gain.linearRampToValueAtTime(0, t + d + 0.8);
    chain(g, lp, out); [72, 108.5].forEach(function (f) { var o = O("sawtooth", f, t); o.connect(g); o.start(t); o.stop(t + d + 1); });
  }
  var AMB_FX = [null, null, null, null, null, ambBird, ambHorn, ambDog, ambGull, ambClank, ambShip];
  // per frame: o = { district, shore (metres to open water), indoors, night (0..1) }
  function ambience(o) {
    if (!ctx || paused) return;
    var t = now(); o = o || {};
    if (!AMB.built) buildAmb(t);
    var dt = AMB.last ? Math.min(0.25, Math.max(0, t - AMB.last)) : 0; AMB.last = t;
    var ind = !!o.indoors, nt = Math.max(0, Math.min(1, o.night || 0));
    // surf: full on the sand, gone a couple of blocks inland; a faint wash through the walls of a seafront building
    var near = Math.max(0, Math.min(1, 1 - ((o.shore === undefined ? 0 : o.shore) - 14) / 105)); near = near * near * (3 - 2 * near);
    AMB.sea = ind ? near * 0.08 : near; AMB.land = ind ? 0.12 : 0.45 + 0.55 * near;
    if (W.seaG) { W.seaG.gain.setTargetAtTime(AMB.sea, t, 0.5); W.landG.gain.setTargetAtTime(AMB.land, t, 0.5); }
    // crossfade toward this district's profile (~3 s), shaped by the hour
    var p = AMB_P[o.district] || AMB_P.midtown, k = Math.min(1, dt / 3);
    for (var i = 0; i < p.length; i++) {
      var tgt = p[i];
      if (i === 0 || i === 1) tgt *= 1 - 0.35 * nt;              // fewer cars at night
      else if (i === 4) tgt *= 0.08 + 0.92 * nt;                 // crickets come out after dusk
      else if (i === 5) tgt *= 1 - nt;                           // birds sleep
      else if (i === 6) tgt *= 1 - 0.5 * nt;
      AMB.mix[i] += (tgt - AMB.mix[i]) * k;
    }
    var gate = ind ? 0 : 1;
    if (foley && !AMB.rec) {
      AMB.rec = AMB_REC.map(function (layer) { return layer.map(function (q) { return { h: null, q: q }; }); });
      AMB.g.forEach(function (g) { g.gain.cancelScheduledValues(t); g.gain.setTargetAtTime(0, t, 0.4); });
    }
    if (AMB.rec) {
      if (!(t - (AMB.at || 0) < 0.12) || !gate !== !AMB.gate) {        // eight times a second is plenty for a bed
        AMB.at = t; AMB.gate = gate;
        AMB.rec.forEach(function (layer, j) { layer.forEach(function (v) {
          var want = AMB.mix[j] * gate;
          if (!v.h && want > 0.02) v.h = rec(v.q[0], { route: "under", pan: v.q[2], pitch: v.q[3], cutoff: v.q[4] });
          if (v.h) v.h.set(want * vol(v.q[1]), v.q[3] * slowRate, null, null, 0.4);
        }); });
      }
    } else for (var j = 0; j < 5; j++) AMB.g[j].gain.setTargetAtTime(AMB.mix[j] * AMB.lvl[j] * gate, t, 0.4);
    if (ind || !dt) return;
    for (var e = 5; e < AMB_FX.length; e++) if (rnd() < AMB.mix[e] * dt && !(foley && foley("ambient", [AMB_NAMES[e]]))) AMB_FX[e](t + 0.02);
  }

  function pump(until) {
    while (M.on && M.next < until) { stepAt(M.step, M.next); M.step++; M.next = M.t0 + M.step * S16; }
    while (W.on && W.next < until) wave();
  }

  // the settings' levels (0-100): master, music, effects (and the beds under them), voices
  function mix(S) {
    if (!ctx || !out) return; var t = now(), lv = function (k, d) { var v = S[k]; return (v === undefined ? d : v) / 100; };
    out.gain.setTargetAtTime(0.8 * lv("master", 100), t, 0.05);
    B.mtrim.gain.setTargetAtTime(lv("music", 70), t, 0.05);
    B.sfx.gain.setTargetAtTime(lv("sfx", 100), t, 0.05); B.btrim.gain.setTargetAtTime(lv("sfx", 100), t, 0.05);
    B.vox.gain.setTargetAtTime(1.15 * lv("voices", 100), t, 0.05);
  }
  // pull the beds down while a voice is heard, back up after
  var duckEnd = 0;
  function duck(dur, depth) {
    if (!ctx || !B.under) return; var t = now(), g = B.under.gain, end = Math.max(duckEnd, t + dur); duckEnd = end;
    g.cancelScheduledValues(t); g.setTargetAtTime(depth || 0.42, t, 0.04); g.setTargetAtTime(1, end, 0.35);
  }

  /* ---------------- sound design ---------------- */
  function dst() { return B.seq; }
  // a fresh convolver on a cached impulse, so the tail follows its sound (and a skip cuts it)
  var IRS = {};
  function space(key, sec, shape, pre, damp, dest) {
    var cv = ctx.createConvolver(); cv.buffer = IRS[key] || (IRS[key] = impulse(sec, shape, pre, damp));
    var r = G(0.55); chain(cv, r, dest); return cv;
  }
  function stage(d) { return space("stage", 5.4, 2.1, 0.032, 3300, d); }   // big and dark, long pre-delay
  function glass(d) { return space("glass", 3.0, 2.6, 0.014, 9500, d); }   // bright, for the glint and the blink
  // Bake one short shutter impulse per audio context. A broad, damped
  // mechanical knock follows the leading edge by a few milliseconds.
  // Use a private seed so the impact does not vary between cuts.
  var shutterBuffer;
  function shutter() {
    if (shutterBuffer && shutterBuffer.sampleRate === ctx.sampleRate) return shutterBuffer;
    var rate = ctx.sampleRate, random = seeded(927);
    shutterBuffer = ctx.createBuffer(1, Math.ceil(rate * .16), rate);
    var data = shutterBuffer.getChannelData(0);
    var shell = 0, plate = 0, air = 0;
    var low = 1 - Math.exp(-2 * Math.PI * 165 / rate);
    var mid = 1 - Math.exp(-2 * Math.PI * 520 / rate);
    var high = 1 - Math.exp(-2 * Math.PI * 4700 / rate);
    for (var i = 0; i < data.length; i++) {
      var t = i / rate, white = random() * 2 - 1;
      air += high * (white - air);
      plate += mid * (air - plate);
      shell += low * (plate - shell);
      var edge = (air - plate) * (.25 * Math.exp(-t * 290) + .062 * Math.exp(-t * 36));
      var body = (plate - shell) * 1.65 * (1 - Math.exp(-t * 260)) * Math.exp(-t * 31);
      data[i] = (edge + body) * Math.min(1, i / 8, (data.length - i) / 64);
    }
    return shutterBuffer;
  }

  // The saturated bass adds harmonics for small laptop speakers.
  function travelImpact(t, level) {
    var bus = G(level);
    bus.connect(B.sfx); send(bus, hall, .22);
    var snap = ctx.createBufferSource();
    snap.buffer = shutter();
    snap.connect(bus);
    snap.start(t);
    var sub = O("sine", 102, t), drive = ctx.createWaveShaper(), env = G(0);
    drive.curve = SAT2;
    sub.frequency.exponentialRampToValueAtTime(49, t + .075);
    sub.frequency.exponentialRampToValueAtTime(34, t + 1.05);
    env.gain.setValueAtTime(0, t);
    env.gain.linearRampToValueAtTime(.83, t + .026);
    env.gain.exponentialRampToValueAtTime(.19, t + .38);
    env.gain.exponentialRampToValueAtTime(.0001, t + 1.35);
    chain(sub, drive, env, bus); sub.start(t); sub.stop(t + 1.36);
    var rumble = F("lowpass", 420, .72), tail = G(0);
    rumble.frequency.exponentialRampToValueAtTime(95, t + .58);
    perc(tail, t, .032, .86, 1.45);
    chain(noise("brown", t, 1.5), rumble, tail, bus);
  }

  var sfx = {
    /* ---- Cloak Studios: the cold open ----
       Built like a trailer logo: room tone in the black, a reversed swell that
       sucks everything in and cuts to silence a beat before the hit, then a
       hit made of eight layers (sub drop, punch, click, body, crack, a low
       D-minor braam, a struck-metal shimmer and falling air) into a big dark
       stage. All of it is in D minor, the key of the Offshore theme. */
    // the black: room tone and a little projector air, felt more than heard
    air: function (t, dur, dest) {
      t = t === undefined ? now() : t; dur = dur || 5; var d = dest || dst();
      var hp = F("highpass", 28, 0.7), lp = F("lowpass", 480, 0.5), g = G(0);
      [-0.6, 0.6].forEach(function (pan) { chain(noise("brown", t, dur + 0.1), P(pan), hp); });
      chain(hp, lp, g, d);
      var hs = noise("pink", t, dur + 0.1), hb = F("bandpass", 3200, 0.5), hg = G(0);
      chain(hs, hb, hg, d);
      [[g, 0.05], [hg, 0.0035]].forEach(function (k) {
        var gp = k[0].gain; gp.setValueAtTime(0, t); gp.linearRampToValueAtTime(k[1], t + 0.9);
        gp.setValueAtTime(k[1], t + dur - 0.9); gp.linearRampToValueAtTime(0, t + dur);
      });
    },
    // the suck-in: a reversed hall swell, a D-minor cluster swelling backwards and a
    // sub that climbs under it, all gated hard to silence 45 ms before the hit
    suck: function (t, dur, dest) {
      t = t === undefined ? now() : t; dur = dur || 1.25; var d = dest || dst(), gap = 0.045, len = dur - gap, cut = t + len;
      var bus = G(1); bus.connect(d);
      bus.gain.setValueAtTime(1, cut - 0.006); bus.gain.linearRampToValueAtTime(0, cut);
      // reversed hall: noise swelling up while its filter opens, dark to bright, decorrelated per side
      var sr = ctx.sampleRate, n = Math.floor(sr * len), buf = ctx.createBuffer(2, n, sr);
      for (var c = 0; c < 2; c++) {
        var x = buf.getChannelData(c), r = seeded(140 + c * 13), lp = 0, lp2 = 0;
        for (var i = 0; i < n; i++) {
          var k = i / n, fc = 300 + 9000 * k * k, a = Math.exp(-2 * Math.PI * fc / sr);
          lp = (1 - a) * (r() * 2 - 1) + a * lp; lp2 = (1 - a) * lp + a * lp2;
          x[i] = lp2 * Math.pow(k, 2.4) * (1.6 + 2.4 * k);
        }
      }
      var rv = ctx.createBufferSource(); rv.buffer = buf; var rg = G(0.15);
      chain(rv, F("highpass", 90, 0.6), rg, bus); rv.start(t);
      // the cluster: D2 A2 D3 F3 A3 in detuned saws, opening up as it swells
      var cl = F("lowpass", 220, 0.9), cs = ctx.createWaveShaper(), cg = G(0); cs.curve = sat(1.8);
      cl.frequency.setValueAtTime(220, t); cl.frequency.exponentialRampToValueAtTime(2600, cut);
      cg.gain.setValueAtTime(0.0001, t); cg.gain.exponentialRampToValueAtTime(0.045, cut);
      chain(cl, cs, cg, bus);
      [38, 45, 50, 53, 57].forEach(function (m, i) {
        [-1, 1].forEach(function (k) {
          var o = O("sawtooth", mtof(m), t), p = P(k * (0.25 + i * 0.12)); o.detune.value = k * 8 + (rnd() - 0.5) * 4;
          chain(o, p, cl); o.start(t); o.stop(cut + 0.02);
        });
      });
      // the sub climbs a fifth, D1 to A1
      var su = O("sine", mtof(26), t), sg = G(0); su.frequency.exponentialRampToValueAtTime(mtof(33), cut);
      sg.gain.setValueAtTime(0.0001, t); sg.gain.exponentialRampToValueAtTime(0.12, cut);
      chain(su, sg, bus); su.start(t); su.stop(cut + 0.02);
      // air rushing in over the last half second, sweeping across from the left
      var w = noise("white", cut - 0.55, 0.6), wb = F("bandpass", 500, 1.3), wg = G(0), wp = P(-0.6);
      wb.frequency.setValueAtTime(500, cut - 0.55); wb.frequency.exponentialRampToValueAtTime(7500, cut);
      wg.gain.setValueAtTime(0.0001, cut - 0.55); wg.gain.exponentialRampToValueAtTime(0.045, cut);
      wp.pan.setValueAtTime(-0.6, cut - 0.55); wp.pan.linearRampToValueAtTime(0.1, cut);
      chain(w, wb, wg, wp, bus);
    },
    // the hit
    slam: function (t, dest) {
      t = t === undefined ? now() : t; var d = dest || dst(), sv = stage(d);
      var one = function (node) { node.start(t); return node; };
      // 1 · sub: a long falling sine, saturated at the peak so laptops still feel it, clean as it decays
      var sub = one(O("sine", 66, t)), sa = G(0), sh = ctx.createWaveShaper(), st = G(1.3);
      sh.curve = sat(3); sh.oversample = "4x";
      sub.frequency.exponentialRampToValueAtTime(34, t + 1.8);
      sa.gain.setValueAtTime(0, t); sa.gain.linearRampToValueAtTime(1, t + 0.003); sa.gain.setTargetAtTime(0, t + 0.08, 0.55);
      chain(sub, sa, sh, st, d); sub.stop(t + 5.5);
      // 2 · its octave, shorter: the part small speakers can actually play
      var oc = one(O("sine", 132, t)), og = G(0); oc.frequency.exponentialRampToValueAtTime(58, t + 0.9);
      og.gain.setValueAtTime(0, t); og.gain.linearRampToValueAtTime(0.26, t + 0.003); og.gain.setTargetAtTime(0, t + 0.03, 0.28);
      chain(oc, og, d); oc.stop(t + 2);
      // 3 · punch
      var pu = one(O("sine", 200, t)), pg = G(0); pu.frequency.exponentialRampToValueAtTime(52, t + 0.055); pu.frequency.exponentialRampToValueAtTime(42, t + 0.4);
      pg.gain.setValueAtTime(0, t); pg.gain.linearRampToValueAtTime(0.62, t + 0.001); pg.gain.setTargetAtTime(0, t + 0.012, 0.1);
      chain(pu, pg, d); pu.stop(t + 1);
      // 4 · click
      var ck = noise("white", t, 0.02), cg = G(0); perc(cg, t, 0.0004, 0.16, 0.012);
      chain(ck, F("highpass", 3200, 0.7), cg, d);
      // 5 · body: a low chest thump, mostly into the room
      var bo = noise("pink", t, 0.7), bl = F("lowpass", 1000, 0.7), bp = F("peaking", 160, 1); bp.gain.value = 7;
      var bg = G(0); perc(bg, t, 0.002, 0.5, 0.26);
      chain(bo, bl, bp, bg, d); send(bg, sv, 0.75);
      // 6 · crack: the snap that lights up the hall, Haas-split for width
      [[-0.75, 0], [0.75, 0.007]].forEach(function (k) {
        var cr = noise("white", t + k[1], 0.3), cb = F("bandpass", 1900, 0.6), crg = G(0), cp = P(k[0]);
        perc(crg, t + k[1], 0.0008, 0.24, 0.055);
        chain(cr, cb, crg, cp, d); send(cp, sv, 1.1);
      });
      // 7 · braam: D1 D2 A2 D3 in detuned saws, the filter snapping open then closing over three seconds
      var bf = F("lowpass", 150, 1.3), bs = ctx.createWaveShaper(), ba = G(0); bs.curve = sat(2.4);
      bf.frequency.setValueAtTime(150, t); bf.frequency.exponentialRampToValueAtTime(1700, t + 0.045); bf.frequency.exponentialRampToValueAtTime(210, t + 3);
      ba.gain.setValueAtTime(0, t); ba.gain.linearRampToValueAtTime(0.15, t + 0.014); ba.gain.setTargetAtTime(0, t + 0.12, 1.0);
      chain(bf, bs, ba, d); send(ba, sv, 0.42);
      [26, 38, 45, 50].forEach(function (m, i) {
        [-1, 1].forEach(function (k) {
          var o = one(O("sawtooth", mtof(m), t)), p = P(k * (0.2 + i * 0.16)); o.detune.value = k * 7 + (rnd() - 0.5) * 3;
          chain(o, p, bf); o.stop(t + 5);
        });
      });
      // 8 · shimmer: a struck metal plate on D, inharmonic partials beating against each other
      var mb = G(1), mh = F("highpass", 260, 0.7); chain(mb, mh, d); send(mh, sv, 0.9);
      [1, 1.59, 2.14, 2.65, 3.16, 4.1, 5.43, 6.8].forEach(function (r, i) {
        var f = mtof(62) * r, a1 = 0.02 / (1 + i * 0.35), tau = 2.4 / (1 + i * 0.5);
        [1, 1.0023].forEach(function (dt, j) {
          var o = one(O("sine", f * dt, t)), g = G(0), p = P((i % 2 ? 1 : -1) * (0.25 + 0.4 * j));
          g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(a1, t + 0.004); g.gain.setTargetAtTime(0, t + 0.01, tau);
          chain(o, g, p, mb); o.stop(t + tau * 6 + 0.1);
        });
      });
      // 9 · falling air: debris and pressure leaving the room, both sides
      [-0.7, 0.7].forEach(function (pan) {
        var a = noise("white", t, 2.6), ab = F("bandpass", 6500, 0.55), ag = G(0), ap = P(pan);
        ab.frequency.setValueAtTime(6500, t); ab.frequency.exponentialRampToValueAtTime(420, t + 2.3);
        ag.gain.setValueAtTime(0, t); ag.gain.linearRampToValueAtTime(0.045, t + 0.02); ag.gain.exponentialRampToValueAtTime(0.0001, t + 2.5);
        chain(a, ab, ag, ap, d); send(ap, sv, 0.35);
      });
      // 10 · rumble under the tail
      var ru = noise("brown", t, 4), rg = G(0);
      rg.gain.setValueAtTime(0, t); rg.gain.linearRampToValueAtTime(0.1, t + 0.03); rg.gain.setTargetAtTime(0, t + 0.1, 0.8);
      chain(ru, F("lowpass", 110, 0.6), rg, d);
    },
    // the light raking across the letters: a narrow band of air lifting left to right, and a
    // few glassy notes (D F A D) catching along the way
    glint: function (t, dur, dest) {
      t = t === undefined ? now() : t; dur = dur || 1.15; var d = dest || dst(), bv = glass(d);
      var n = noise("white", t, dur + 0.1), hp = F("highpass", 1800, 0.7), bp = F("bandpass", 2800, 3.5), g = G(0), p = P(-0.7);
      bp.frequency.setValueAtTime(2800, t); bp.frequency.exponentialRampToValueAtTime(10500, t + dur);
      g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(0.085, t + dur * 0.45); g.gain.linearRampToValueAtTime(0, t + dur);
      p.pan.setValueAtTime(-0.7, t); p.pan.linearRampToValueAtTime(0.7, t + dur);
      chain(n, hp, bp, g, p, d); send(p, bv, 0.6);
      [86, 89, 93, 98].forEach(function (m, i) {
        var at = t + dur * (0.3 + i * 0.12), f = mtof(m), o = O("sine", f, at), o2 = O("sine", f * 2.76, at), og = G(0), o2g = G(0), pp = P(-0.45 + i * 0.3);
        perc(og, at, 0.002, 0.024 - i * 0.003, 0.7); perc(o2g, at, 0.001, 0.006, 0.09);
        chain(o, og, pp, d); chain(o2, o2g, pp); send(pp, bv, 0.8);
        o.start(at); o2.start(at); o.stop(at + 1); o2.stop(at + 0.2);
      });
    },
    // the blink: a soft felt tick as the lids close, and a water-drop note as they open
    blink: function (t, ms, note, v, dest) {
      t = t === undefined ? now() : t; ms = ms || 190; v = v || 1;
      var d = dest || dst(), bv = glass(d), shut = t + ms * 0.0003, open = t + ms * 0.0006;
      var k = noise("white", shut, 0.03), kb = F("bandpass", 1500, 1.4), kg = G(0); perc(kg, shut, 0.0008, 0.09 * v, 0.02);
      var kt = O("sine", 430, shut), ktg = G(0); kt.frequency.exponentialRampToValueAtTime(300, shut + 0.03); perc(ktg, shut, 0.001, 0.05 * v, 0.03);
      chain(k, kb, kg, d); chain(kt, ktg, d); send(kg, bv, 0.2);
      kt.start(shut); kt.stop(shut + 0.1);
      var f = mtof(note || 86), o = O("sine", f * 0.7, open), o2 = O("sine", f * 2.01, open), og = G(0), o2g = G(0);
      o.frequency.exponentialRampToValueAtTime(f, open + 0.028);
      perc(og, open, 0.001, 0.095 * v, 0.17); perc(o2g, open, 0.001, 0.016 * v, 0.05);
      chain(o, og, d); chain(o2, o2g, d); send(og, bv, 0.55);
      o.start(open); o2.start(open); o.stop(open + 0.4); o2.stop(open + 0.15);
    },
    // out: a long falling breath as the picture sinks to black
    release: function (t, dur, dest) {
      t = t === undefined ? now() : t; dur = dur || 0.95; var d = dest || dst(), sv = stage(d);
      var n = noise("pink", t, dur + 0.6), lp = F("lowpass", 4200, 0.6), g = G(0);
      lp.frequency.setValueAtTime(4200, t); lp.frequency.exponentialRampToValueAtTime(160, t + dur + 0.4);
      g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(0.05, t + 0.2); g.gain.exponentialRampToValueAtTime(0.0001, t + dur + 0.5);
      chain(n, lp, g, d); send(g, sv, 0.3);
      var o = O("sine", mtof(38), t), og = G(0); og.gain.setValueAtTime(0, t); og.gain.linearRampToValueAtTime(0.1, t + dur * 0.4); og.gain.linearRampToValueAtTime(0, t + dur + 0.3);
      chain(o, og, d); o.start(t); o.stop(t + dur + 0.4);
    },
    // reverse cymbal into the title
    riser: function (t, dur) {
      var sr = ctx.sampleRate, len = Math.floor(sr * dur), buf = ctx.createBuffer(2, len, sr), d = dst();
      for (var c = 0; c < 2; c++) { var x = buf.getChannelData(c), r = seeded(91 + c); for (var i = 0; i < len; i++) x[i] = (r() * 2 - 1) * Math.pow(i / len, 3.2); }
      var s = ctx.createBufferSource(); s.buffer = buf; var hp = F("highpass", 4200), pk = F("peaking", 9000, 0.8), g = G(0.22);
      pk.gain.value = 5; chain(s, hp, pk, g, d); send(g, hall, 0.3); s.start(t);
    },
    // the title hit: sub drop, body, transient, crash, all into a big room
    hit: function (t, dest) {
      t = t === undefined ? now() : t; var d = dest || dst();
      var o = O("sine", 72, t), a = G(0), sh = ctx.createWaveShaper(); sh.curve = SAT2;
      o.frequency.exponentialRampToValueAtTime(33, t + 1.5);
      a.gain.setValueAtTime(0, t); a.gain.linearRampToValueAtTime(1, t + 0.004); a.gain.setTargetAtTime(0, t + 0.02, 0.75);
      chain(o, sh, a, d); o.start(t); o.stop(t + 4);
      var m = O("triangle", 140, t), mg = G(0); m.frequency.exponentialRampToValueAtTime(55, t + 0.3); perc(mg, t, 0.002, 0.32, 0.45);
      chain(m, mg, d); m.start(t); m.stop(t + 0.6);
      var n = noise("white", t, 0.5), lp = F("lowpass", 3400, 0.6), ng = G(0); perc(ng, t, 0.001, 0.38, 0.32);
      chain(n, lp, ng, d); send(ng, hall, 0.55);
      var cr = noise("white", t, 2.6), ch = F("highpass", 5200), cb = F("bandpass", 8200, 0.5), cg = G(0), cp = P(0.2);
      cg.gain.setValueAtTime(0, t); cg.gain.linearRampToValueAtTime(0.075, t + 0.004); cg.gain.exponentialRampToValueAtTime(0.0001, t + 2.4);
      chain(cr, ch, cb, cg, cp, d); send(cp, hall, 0.3);
    },
    // Torso landing: cloth, a low body resonance, then the surface scuff.
    bodyFall: function (speed, surface, dist) {
      if (!ctx) return;
      if (surface === "water") { this.splash(dist, 0); return; }
      var soft = surface === "grass" || surface === "sand", metal = surface === "metal";
      var t = now(), k = Math.min(1, speed / 9);
      var v = (.24 + .76*k) * (soft ? .77 : 1) / (1 + dist / 8);
      var tone = O("sine", (surface === "wood" ? 164 : metal ? 205 : 115) + rnd()*14, t), g = G(0);
      tone.frequency.exponentialRampToValueAtTime(metal ? 91 : 48, t+.095);
      perc(g, t, .004, .35*v, metal ? .24 : .15);
      chain(tone, g, B.sfx); tone.start(t); tone.stop(t+.35);
      var cloth = noise("white", t, .16), cg = G(0);
      perc(cg, t, .003, .35*v, .115);
      chain(cloth, F("bandpass", soft ? 390 : 680, .65), cg, B.sfx);
      var at = t+.018+rnd()*.018, scrape = noise("white", at, .26), sg = G(0);
      perc(sg, at, .012, (soft ? .06 : .09)*v, .1+k*.11);
      chain(scrape, F("bandpass", metal ? 3500 : soft ? 1350 : 2250, .87), sg, B.sfx);
    },
    // footsteps: a soft heel knock, brighter on wood, hushed on sand
    step: function (vol, surface, side, wet) {
      if (!ctx) return; var t = now(), v = vol || 0.6;
      if (surface === "grass") v *= .66;
      var pan = side || (rnd()-.5)*.2;
      var grit = surface==="grass" || surface==="sand", splash = wet && !grit;
      var scuff = noise("white",t+.028,.13), filter = F("bandpass",grit?2100:splash?3400:760,.65), toe=G(0);
      perc(toe,t+.028,.016,(grit ? .051 : splash ? .044 : .019)*v,.075);
      chain(scuff,filter,toe,P(pan),B.sfx);
      var n = noise("white", t, 0.09), hp = F("highpass", surface === "sand" ? 300 : 140), lp = F("lowpass", surface === "wood" ? 2200 : surface === "sand" ? 1600 : 1100, 0.7), g = G(0);
      perc(g, t, 0.002, (surface === "sand" ? 0.05 : 0.09) * v, surface === "sand" ? 0.09 : 0.06); chain(n, hp, lp, g, P(pan), B.sfx);
      var o = O("sine", surface === "wood" ? 140 : 90, t), og = G(0); perc(og, t, 0.002, (surface === "wood" ? 0.1 : 0.06) * v, 0.05); chain(o, og, B.sfx); o.start(t); o.stop(t + 0.12);
    },
    /* guns: a pistol shot outdoors is a supersonic crack, a short chesty
       thump, then the street throwing it back off the buildings */
    shot: function (dist, pan) {
      if (!ctx) return; var t = now(), d = dist || 0, v = 1 / (1 + d / 18), bus = G(v), lp = F("lowpass", 16000 / (1 + d / 25), 0.5), pn = P(pan || 0);
      chain(bus, lp, pn, B.sfx); send(pn, street(), 0.35 + Math.min(0.5, d / 60));
      var sh = ctx.createWaveShaper(); sh.curve = SAT4 || (SAT4 = sat(4)); sh.connect(bus);
      var n = noise("white", t, 0.08), hp = F("highpass", 1400), cg = G(0); perc(cg, t, 0.0004, 0.95, 0.045); chain(n, hp, cg, sh);
      var m = noise("white", t, 0.14), bp = F("bandpass", 950, 0.9), mg = G(0); perc(mg, t, 0.0008, 0.8, 0.08); chain(m, bp, mg, sh);
      var o = O("sine", 160, t), og = G(0); o.frequency.exponentialRampToValueAtTime(44, t + 0.14); perc(og, t, 0.001, 1.1, 0.13); chain(o, og, sh); o.start(t); o.stop(t + 0.35);
      if (d < 4) {   // your own gun: the slide cycling, right by your ear
        var k = noise("white", t + 0.035, 0.03), kb = F("bandpass", 3600, 2), kg = G(0); perc(kg, t + 0.035, 0.0006, 0.16, 0.02); chain(k, kb, kg, B.sfx);
      }
    },
    // the shotgun: lower, wider and longer than the pistol, with more of the street in it
    boom: function (dist, pan) {
      if (!ctx) return; var t = now(), d = dist || 0, v = 1 / (1 + d / 22), bus = G(v), lp = F("lowpass", 13000 / (1 + d / 25), 0.5), pn = P(pan || 0);
      chain(bus, lp, pn, B.sfx); send(pn, street(), 0.55 + Math.min(0.4, d / 60));
      var sh = ctx.createWaveShaper(); sh.curve = SAT4 || (SAT4 = sat(4)); sh.connect(bus);
      var n = noise("white", t, 0.16), hp = F("highpass", 900), cg = G(0); perc(cg, t, 0.0005, 0.95, 0.09); chain(n, hp, cg, sh);
      var m = noise("pink", t, 0.3), bp = F("bandpass", 520, 0.7), mg = G(0); perc(mg, t, 0.001, 1.0, 0.16); chain(m, bp, mg, sh);
      var o = O("sine", 120, t), og = G(0); o.frequency.exponentialRampToValueAtTime(32, t + 0.25); perc(og, t, 0.001, 1.25, 0.22); chain(o, og, sh); o.start(t); o.stop(t + 0.5);
    },
    // rack: fore-end back (a slide and a clack), forward (a heavier clack)
    pump: function () {
      if (!ctx) return; var t = now();
      var click = function (at, f, a, dec, q) { var n = noise("white", at, 0.06), bp = F("bandpass", f, q || 2), g = G(0); perc(g, at, 0.0005, a, dec); chain(n, bp, g, B.sfx); };
      var s1 = noise("white", t, 0.12), sb = F("bandpass", 1700, 1.2), sg = G(0); sg.gain.setValueAtTime(0, t); sg.gain.linearRampToValueAtTime(0.07, t + 0.04); sg.gain.linearRampToValueAtTime(0, t + 0.12); chain(s1, sb, sg, B.sfx);
      click(t + 0.11, 1400, 0.4, 0.035); click(t + 0.12, 3600, 0.25, 0.02);
      click(t + 0.25, 900, 0.5, 0.05, 1.4); click(t + 0.26, 2800, 0.3, 0.025);
    },
    shellIn: function () {
      if (!ctx) return; var t = now();
      var n = noise("white", t, 0.08), bp = F("bandpass", 1100, 1.5), g = G(0); perc(g, t, 0.002, 0.18, 0.05); chain(n, bp, g, B.sfx);
      var k = noise("white", t + 0.06, 0.03), kb = F("bandpass", 3000, 2.5), kg = G(0); perc(kg, t + 0.06, 0.0005, 0.2, 0.018); chain(k, kb, kg, B.sfx);
    },
    // the weapon wheel: air in on open, a soft close; a dry tick per segment
    wheel: function (open) {
      if (!ctx) return; var t = now(), n = noise("pink", t, 0.3), bp = F("bandpass", open ? 900 : 1400, 0.9), g = G(0);
      bp.frequency.exponentialRampToValueAtTime(open ? 1800 : 600, t + 0.25); g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(0.05, t + 0.06); g.gain.linearRampToValueAtTime(0, t + 0.28); chain(n, bp, g, B.ui);
    },
    tick: function () { ui.move(); },
    // an explosion: a sub drop you feel, a wide burst, a crack on top, the street throwing it back, then debris
    explosion: function (dist) {
      if (!ctx) return; var t = now(), d = dist || 0, v = 1.25 / (1 + d / 30), bus = G(v), lp = F("lowpass", 9000 / (1 + d / 40), 0.4); chain(bus, lp, B.sfx); send(lp, street(), 0.8); send(lp, hall, 0.25);
      var sh = ctx.createWaveShaper(); sh.curve = SAT4 || (SAT4 = sat(4)); sh.connect(bus);
      var o = O("sine", 70, t), og = G(0); o.frequency.exponentialRampToValueAtTime(22, t + 1.3); og.gain.setValueAtTime(0, t); og.gain.linearRampToValueAtTime(1.4, t + 0.01); og.gain.exponentialRampToValueAtTime(0.001, t + 1.6); chain(o, og, sh); o.start(t); o.stop(t + 1.7);
      var n = noise("brown", t, 2.4), nl = F("lowpass", 900, 0.5), ng = G(0); nl.frequency.exponentialRampToValueAtTime(180, t + 2.2); ng.gain.setValueAtTime(0, t); ng.gain.linearRampToValueAtTime(1.6, t + 0.02); ng.gain.exponentialRampToValueAtTime(0.001, t + 2.3); chain(n, nl, ng, sh);
      var c = noise("white", t, 0.25), ch = F("highpass", 1200), cg = G(0); perc(cg, t, 0.0005, 0.9, 0.12); chain(c, ch, cg, sh);
      for (var i = 0; i < 9; i++) { var at = t + 0.4 + rnd() * 1.6, k = noise("white", at, 0.05), kb = F("bandpass", 1200 + rnd() * 3000, 3), kg = G(0); perc(kg, at, 0.001, 0.12 * v, 0.04); chain(k, kb, kg, B.sfx); }
    },
    /* voices without words: a buzzing source (two detuned saws, a vibrato that
       wanders, a little roughness) through three vowel formants, with breath.
       v: { pitch (Hz), female } ; dist in metres */
    voice: function (o) {
      if (!ctx) return; var t = now(), d = o.dist || 0, att = 1 / (1 + d / 12); if (att < 0.04) return;
      var dur = o.dur, f0 = o.f0, bus = G(o.gain * att), lp = F("lowpass", 9000 / (1 + d / 30), 0.5), pan = P(o.pan || 0); chain(bus, lp, pan, B.vox); duck(dur + 0.2, 0.6); send(pan, street(), 0.15 + Math.min(0.4, d / 50));
      var src = G(1), a = O("sawtooth", f0, t), b = O("sawtooth", f0 * 1.012, t), vib = O("sine", 5.5 + rnd() * 2.5, t), vg = G(f0 * o.vib), rough = O("square", 30 + rnd() * 35, t), rg = G(o.rough), am = G(1);
      chain(vib, vg); vg.connect(a.frequency); vg.connect(b.frequency); chain(rough, rg, am.gain);
      a.connect(src); b.connect(src); chain(src, am);
      // pitch contour
      o.contour.forEach(function (k) { a.frequency.linearRampToValueAtTime(f0 * k[1], t + dur * k[0]); b.frequency.linearRampToValueAtTime(f0 * k[1] * 1.012, t + dur * k[0]); });
      // the vowel: three formants in parallel
      o.formants.forEach(function (f, i) { var bp = F("bandpass", f * (o.female ? 1.15 : 1), 7 + i * 3), fg = G([1, 0.6, 0.25][i]); chain(am, bp, fg, bus); });
      var br = noise("pink", t, dur + 0.1), bh = F("bandpass", 2200, 0.8), bg = G(o.breath); chain(br, bh, bg, bus);
      var env = [bus.gain]; env.forEach(function (gp) { var peak = gp.value; gp.setValueAtTime(0, t); gp.linearRampToValueAtTime(peak, t + o.attack); gp.setValueAtTime(peak, t + dur * 0.7); gp.exponentialRampToValueAtTime(0.0008, t + dur); });
      [a, b, vib, rough].forEach(function (x) { x.start(t); x.stop(t + dur + 0.05); });
    },
    // a hit: a short grunt of pain
    grunt: function (who, dist, pan) {
      var f = who && who.female, base = (f ? 300 : 150) * (who && who.pitch || 1) * (0.9 + rnd() * 0.2);
      sfx.voice({ f0: base, female: f, dur: 0.22 + rnd() * 0.12, dist: dist, pan: pan, gain: 0.3, attack: 0.008, vib: 0.01, rough: 0.6, breath: 0.15,
        formants: [580, 1100, 2500], contour: [[0.3, 1.15], [1, 0.8]] });
    },
    // the last of it: a wet, choking rattle under a groan that sinks away
    rattle: function (who, dist) {
      if (!ctx) return; var t = now() + 0.15, d = dist || 0, att = 1 / (1 + d / 10); if (att < 0.05) return;
      var bus = G(0.6 * att); bus.connect(B.vox); duck(2.2, 0.6);
      var n = noise("brown", t, 2.2), bp = F("bandpass", 420, 5), gg = G(0), lfo = O("square", 9 + rnd() * 6, t), lg = G(0.5);
      chain(n, bp, gg, bus); chain(lfo, lg, gg.gain); gg.gain.setValueAtTime(0.5, t); gg.gain.linearRampToValueAtTime(0.0, t + 2.1); lfo.start(t); lfo.stop(t + 2.2);
      bp.frequency.linearRampToValueAtTime(260, t + 2);
      var f = (who && who.female ? 190 : 105) * (who && who.pitch || 1), o = O("sawtooth", f, t), ol = F("lowpass", 600, 2), og = G(0);
      o.frequency.exponentialRampToValueAtTime(f * 0.55, t + 1.8); og.gain.setValueAtTime(0, t); og.gain.linearRampToValueAtTime(0.22, t + 0.2); og.gain.exponentialRampToValueAtTime(0.001, t + 1.9);
      chain(o, ol, og, bus); o.start(t); o.stop(t + 2);
    },
    /* raw samples (the SAM voice renders to these). SAM's output sits off zero and jumps
       between silences, which clicked like a far-off gunshot through the street reverb: take
       the offset out with a DC blocker and fade the ends. Then the voice bus, duller and
       quieter with distance, with the street under it ducked. */
    /* true when an intelligible speech line (or PA) is already occupying the dialogue channel,
       unless a noticeably closer speaker can replace an ambient line */
    speechBusy: function (dist) {
      if (!ctx) return false;
      var t = now();
      if (t < paUntil) return true;
      if (!activeSpeech || t >= activeSpeech.endAt) return false;
      if (activeSpeech.prio >= 2) return true;
      return !((dist || 0) + 6 < activeSpeech.dist);
    },
    pcm: function (data, rate, gain, dist, pan, opt) {
      if (!ctx || paused || !data || !data.length) return false;
      var t = now() + 0.02, d = Math.max(0, dist || 0);
      var isPa = !!(opt && opt.pa), isScream = !!(opt && opt.scream), isPrio = isPa || !!(opt && opt.priority);
      // Natural inverse-power distance attenuation: crisp up close, drops cleanly across the street, quiet murmur far away
      var att = isPa ? 1 : (isScream ? Math.pow(1 / (1 + d / 12), 1.35) : Math.pow(1 / (1 + d / 7.5), 1.45));
      if (!isPa && (att < 0.04 || (isScream ? d > 75 : d > 42))) return false;

      var buf, dur;
      if (data instanceof AudioBuffer) {
        buf = data;
      } else {
        var n = data.length, x = new Float32Array(n), px = data[0], py = 0, fade = Math.min(n >> 2, Math.round(rate * 0.012));
        for (var i = 0; i < n; i++) { py = data[i] - px + 0.995 * py; px = data[i]; x[i] = py; }
        for (var j = 0; j < fade; j++) { var w = j / fade; x[j] *= w; x[n - 1 - j] *= w; }
        buf = ctx.createBuffer(1, n, rate); buf.copyToChannel(x, 0);
      }
      var startOff = Math.max(0, (opt && opt.offset) || 0);
      if (startOff >= buf.duration - 0.08) return false;
      var src = ctx.createBufferSource(); src.buffer = buf; src.playbackRate.value = slowRate;
      dur = (buf.duration - startOff) / Math.max(0.35, slowRate);

      var fadeOutRec = function (rec, sec) {
        if (!rec) return;
        try {
          rec.g.gain.cancelScheduledValues(t);
          rec.g.gain.setTargetAtTime(0, t, sec || 0.03);
          rec.src.stop(t + (sec ? sec * 4 : 0.14));
        } catch (e) {}
      };

      // Police PA broadcast: cuts all other speech cleanly, capped safely so paUntil can never lock out TTS
      if (isPa) {
        for (var k = 0; k < voices.length; k++) fadeOutRec(voices[k], 0.03);
        voices = []; activeSpeech = null; activeScreams = [];
        var paLen = Math.min(10, dur);
        paUntil = t + paLen + 0.3;
        var pg = G(1.35 * (gain || 0.9)), hp = F("highpass", 450, 0.8), bp2 = F("lowpass", 3400, 0.9), pk2 = F("peaking", 1800, 1.2), shp = ctx.createWaveShaper(); pk2.gain.value = 6; shp.curve = SAT2;
        chain(src, hp, pk2, bp2, shp, pg, B.vox); send(pg, street(), 0.75); var ec = ctx.createDelay(1.2); ec.delayTime.value = 0.42; var eg = G(0.28); chain(pg, ec, eg, B.vox); send(eg, street(), 0.45);
        var paRec = { src: src, g: pg, buf: buf, startAt: t, offset: startOff, dur: dur, rate: src.playbackRate.value, gain: gain, dist: d, pan: pan, opt: opt, endAt: t + paLen + 0.1, prio: 3 };
        voices.push(paRec); activeSpeech = paRec;
        src.onended = function () { var idx = voices.indexOf(paRec); if (idx >= 0) voices.splice(idx, 1); if (activeSpeech === paRec) activeSpeech = null; };
        duck(paLen + 0.25, 0.35); src.start(t, startOff); return true;
      }
      // Hospital ceiling PA broadcast: heavily distorted, band-limited, corridor slapback echo; plays on its own PA layer
      if (opt && opt.hospitalPa) {
        if (sfx.stopHospitalPa) sfx.stopHospitalPa();
        var drv = G(2.2), hpH = F("highpass", 540, 0.9), pkH = F("peaking", 1950, 2.2), lpH = F("lowpass", 2850, 1.1);
        pkH.gain.value = 9.5;
        var shpH = ctx.createWaveShaper(); shpH.curve = SAT4 || (SAT4 = sat(4.8));
        var pgH = G(0.78 * (gain || 1.0));
        chain(src, hpH, pkH, drv, shpH, lpH, pgH, B.vox);
        send(pgH, plate, 0.58);
        var d1 = ctx.createDelay(0.8); d1.delayTime.value = 0.21; var dg1 = G(0.32);
        var d2 = ctx.createDelay(1.0); d2.delayTime.value = 0.46; var dg2 = G(0.18);
        chain(pgH, d1, dg1, B.vox); send(dg1, plate, 0.4);
        chain(pgH, d2, dg2, B.vox);
        // Subtle PA speaker static hiss underneath the announcement
        var stN = noise("white", t, dur + 0.15), stBp = F("bandpass", 2100, 1.8), stG = G(0.022);
        chain(stN, stBp, stG, B.vox);
        var hRec = { src: src, g: pgH, stN: stN, stG: stG };
        hospPaNodes.push(hRec);
        src.onended = function () { var idx = hospPaNodes.indexOf(hRec); if (idx >= 0) hospPaNodes.splice(idx, 1); };
        src.start(t, startOff);
        return true;
      }
      // the police radio: narrow, crunchy, with a squelch either side (the bank's automated alert, dispatch)
      if (opt && opt.radio) {
        var rhp = F("highpass", 620, 0.9), rlp = F("lowpass", 2600, 1.0), rpk = F("peaking", 1500, 1.4), rsh = ctx.createWaveShaper(), rg = G(1.1 * (gain || 1));
        rpk.gain.value = 7; rsh.curve = SAT2; chain(src, rhp, rpk, rsh, rlp, rg, B.vox);
        var hiss = noise("white", t - 0.12, dur + 0.3), hb = F("bandpass", 2400, 0.9), hg = G(0.018); chain(hiss, hb, hg, B.vox);
        [t - 0.12, t + dur + 0.05].forEach(function (at) { var sq = noise("white", at, 0.09), sb = F("bandpass", 1900, 1.2), sg = G(0); perc(sg, at, 0.004, 0.09, 0.07); chain(sq, sb, sg, B.vox); });
        duck(dur + 0.3, 0.55); src.start(t, startOff); return true;
      }
      // psychological hallucination voice: eerie pitched-down whisper + detuned shadow double across stereo field + dark reverb
      if (opt && opt.hallucination) {
        var dep = Math.max(0, Math.min(1, opt.depth || 0.5));
        var hPan = Math.max(-0.92, Math.min(0.92, pan || 0));
        var baseRate = slowRate * (0.92 - dep * 0.14 + (rnd() - 0.5) * 0.06);
        src.playbackRate.value = Math.max(0.52, baseRate);
        var hDur = (buf.duration - startOff) / Math.max(0.45, src.playbackRate.value);
        // Main ghostly voice: hollow formant bandpass + eerie reverb tail
        var hHp = F("highpass", 260, 0.8), hBp = F("bandpass", 1250 - dep * 260, 1.35), hLp = F("lowpass", 3100, 0.8);
        var hG = G((0.46 + dep * 0.32) * (gain || 1.0)), hP = P(hPan);
        chain(src, hHp, hBp, hLp, hG, hP, B.vox);
        send(hG, hall, 0.72 + dep * 0.22);
        // Slapback echo drifting into the other ear
        var hEc = ctx.createDelay(1.0); hEc.delayTime.value = 0.29 + rnd() * 0.14;
        var hEg = G(0.24 + dep * 0.14), hEp = P(-hPan * 0.7);
        chain(hG, hEc, hEg, hEp, B.vox); send(hEg, hall, 0.65);
        // Detuned shadow double: slightly delayed, lower pitch (or unsettling higher harmonic at deep fracture)
        var src2 = ctx.createBufferSource(); src2.buffer = buf;
        var shift2 = (dep > 0.72 && rnd() < 0.35) ? (1.13 + rnd() * 0.06) : (0.84 - dep * 0.07);
        src2.playbackRate.value = Math.max(0.46, src.playbackRate.value * shift2);
        var g2 = G((0.24 + dep * 0.24) * (gain || 1.0)), lp2 = F("lowpass", 1900, 1.1), p2 = P(-hPan * 0.82);
        chain(src2, lp2, g2, p2, B.vox); send(g2, hall, 0.82);
        // Breathy whisper air bed underneath
        var air = noise("pink", t, hDur + 0.45), abp = F("bandpass", 1600, 2.4), ag = G(0);
        ag.gain.setValueAtTime(0.0001, t);
        ag.gain.linearRampToValueAtTime(0.018 + dep * 0.022, t + 0.18);
        ag.gain.exponentialRampToValueAtTime(0.0001, t + hDur + 0.42);
        chain(air, abp, ag, P(hPan * 0.5), B.vox);
        src.start(t, startOff);
        src2.start(t + 0.055 + rnd() * 0.05, startOff);
        return true;
      }
      if (t < paUntil) return false;

      // Clean up expired scream slots
      activeScreams = activeScreams.filter(function (r) { return t < r.endAt; });

      if (isScream) {
        // Cap at 2 simultaneous screams; replace the farthest only if the new scream is noticeably closer
        if (activeScreams.length >= 2) {
          var farIdx = 0;
          for (var si = 1; si < activeScreams.length; si++) if (activeScreams[si].dist > activeScreams[farIdx].dist) farIdx = si;
          if (d + 5 < activeScreams[farIdx].dist) {
            fadeOutRec(activeScreams[farIdx], 0.04);
            activeScreams.splice(farIdx, 1);
          } else {
            return false;
          }
        }
      } else {
        // Strict 1-at-a-time intelligible speech channel: never overlap two voices talking over each other
        var prio = isPrio ? 2 : 1;
        if (activeSpeech && t < activeSpeech.endAt) {
          var canReplace = prio > activeSpeech.prio || (prio === activeSpeech.prio && d + 6 < activeSpeech.dist);
          if (canReplace) {
            fadeOutRec(activeSpeech, 0.04);
            var oldI = voices.indexOf(activeSpeech); if (oldI >= 0) voices.splice(oldI, 1);
            activeSpeech = null;
          } else {
            return false;
          }
        }
      }

      var speechDuck = (isScream && activeSpeech && t < activeSpeech.endAt) ? 0.65 : 1.0;
      var g = G((gain || 0.5) * att * speechDuck);
      var lp = F("lowpass", Math.max(1100, 7200 / (1 + d / 16)), 0.45);
      var p = P(Math.max(-0.85, Math.min(0.85, pan || 0)));
      var rec = { src: src, g: g, buf: buf, startAt: t, offset: startOff, dur: dur, rate: src.playbackRate.value, gain: gain, dist: d, pan: pan, opt: opt, speaker: (opt && opt.speaker) || null, endAt: t + dur + (isScream ? 0.05 : 0.18), prio: isPrio ? 2 : 1 };
      voices.push(rec);
      if (isScream) activeScreams.push(rec); else activeSpeech = rec;
      src.onended = function () {
        var i = voices.indexOf(rec); if (i >= 0) voices.splice(i, 1);
        var j = activeScreams.indexOf(rec); if (j >= 0) activeScreams.splice(j, 1);
        if (activeSpeech === rec) activeSpeech = null;
      };

      // Proportional ambient ducking: close voices gently dip the street; distant murmurs don't pump the mix
      var duckAmt = 1 - Math.min(0.45, att * (isScream ? 0.55 : 0.42));
      if (isScream) {   // a scream: raw and visceral, driven without harsh brickwall clipping
        var pre = G(2.0), sh = ctx.createWaveShaper(), trem = G(1), tl = O("sine", 8 + rnd() * 5, t), tg = G(0.32), pk = F("peaking", 2800, 1.0);
        sh.curve = SAT2; pk.gain.value = 5; chain(tl, tg, trem.gain); tl.start(t); tl.stop(t + dur + 0.2);
        chain(src, pre, sh, trem, pk, g, lp, p, B.vox); send(p, street(), 0.16 + Math.min(0.32, d / 45));
        if (att > 0.18) duck(dur + 0.2, duckAmt);
      } else {
        chain(src, g, lp, p, B.vox); send(p, street(), 0.06 + Math.min(0.28, d / 50));
        if (att > 0.22) duck(dur + 0.1, duckAmt);
      }
      src.start(t, startOff);
      return true;
    },
    /* police: a siren (a wail that rises and falls, switching to a fast yelp now and then), heard
       from where the car is; set(dist, on) each frame */
    siren: function () {
      if (!ctx) return { set: function () {}, stop: function () {} };
      var t = now(), a = O("sawtooth", 700, t), b = O("square", 704, t), lfo = O("sine", 0.32, t), lg = G(380), bp = F("bandpass", 1100, 1.1), lp = F("lowpass", 6000), g = G(0), p = P(0);
      chain(lfo, lg); lg.connect(a.frequency); lg.connect(b.frequency); chain(a, bp); var bg = G(0.4); chain(b, bg, bp); chain(bp, lp, g, p, B.under); send(g, street(), 0.35);
      [a, b, lfo].forEach(function (x) { x.start(t); }); var nextYelp = t + 8 + Math.random()*5, last = t, previous = null;
      return {
        set: function (dist, on, pan) {
          var t2 = now(), v = on ? 0.09 / (1 + dist / 22) : 0;
          g.gain.setTargetAtTime(v, t2, 0.12); lp.frequency.setTargetAtTime(6000 / (1 + dist / 40), t2, 0.2);
          // Doppler shift from the relative motion of listener and source.
          var dt = t2-last;
          if (dt >= .03) {
            var closing = previous === null || dt>.25 ? 0 : Math.max(-45,Math.min(45,(previous-dist)/dt));
            var cents = 1200*Math.log2(343/(343-closing));
            a.detune.setTargetAtTime(cents,t2,.075);
            b.detune.setTargetAtTime(cents,t2,.075);
            p.pan.setTargetAtTime(Math.max(-.9,Math.min(.9,pan || 0)),t2,.055);
            previous = dist; last = t2;
          }
          if (t2 >= nextYelp && on) {
            nextYelp = t2 + 10 + Math.random()*6; lfo.frequency.setTargetAtTime(4.5, t2, 0.05); lfo.frequency.setTargetAtTime(0.32, t2 + 2.5, 0.1); }
        },
        stop: function () { var t2 = now(); g.gain.setTargetAtTime(0, t2, 0.2); [a, b, lfo].forEach(function (x) { x.stop(t2 + 1); }); }
      };
    },
    // the helicopter: the rotor's thump (noise chopped at the blade rate) and a turbine whine
    heli: function () {
      if (!ctx) return { set: function () {}, stop: function () {} };
      var t = now(), n = noise("brown", t, 0, true), lp = F("lowpass", 500, 0.7), chop = G(0), lfo = O("square", 11, t), lg = G(0.5), g = G(0);
      chain(lfo, lg, chop.gain); chop.gain.value = 0.5; chain(n, lp, chop, g, B.under); send(g, street(), 0.2);
      var w = O("sawtooth", 1750, t), wl = F("bandpass", 1800, 6), wg = G(0.03); chain(w, wl, wg, g);
      lfo.start(t); w.start(t);
      return {
        set: function (dist) { var t2 = now(); g.gain.setTargetAtTime(0.5 / (1 + dist / 30), t2, 0.2); lp.frequency.setTargetAtTime(500 / (1 + dist / 120), t2, 0.3); },
        stop: function () { var t2 = now(); g.gain.setTargetAtTime(0, t2, 0.5); n.stop(t2 + 2.5); lfo.stop(t2 + 2.5); w.stop(t2 + 2.5); }
      };
    },
    // a star gained: a short, tense two-note sting
    wantedUp: function (n, firstReport) {
      if (!ctx) return; var t = now();
      [[52, 0], [55 + Math.min(4, n), 0.11]].forEach(function (k) { var o = O("sawtooth", mtof(k[0]), t + k[1]), lp = F("lowpass", 1400, 2), g = G(0); perc(g, t + k[1], 0.005, 0.1, 0.35); chain(o, lp, g, B.ui); o.start(t + k[1]); o.stop(t + k[1] + 0.5); });
    },
    // a tyre going on a spike strip: a sharp pop and a rush of air
    pop: function (dist) {
      if (!ctx) return; var t = now(), v = 1 / (1 + (dist || 0) / 12); if (v < 0.05) return;
      var bus = G(v); bus.connect(B.sfx); send(bus, street(), 0.25);
      var n = noise("white", t, 0.08), hp = F("highpass", 600), g = G(0); perc(g, t, 0.0005, 0.7, 0.05); chain(n, hp, g, bus);
      var o = O("sine", 180, t), og = G(0); o.frequency.exponentialRampToValueAtTime(60, t + 0.08); perc(og, t, 0.001, 0.5, 0.08); chain(o, og, bus); o.start(t); o.stop(t + 0.15);
      var h = noise("pink", t + 0.03, 0.9), hb = F("bandpass", 2400, 0.8), hg = G(0); hg.gain.setValueAtTime(0.0001, t + 0.03); hg.gain.exponentialRampToValueAtTime(0.18, t + 0.08); hg.gain.exponentialRampToValueAtTime(0.0001, t + 0.9); chain(h, hb, hg, bus);
    },
    /* the bullet cam: slow motion for the ears. New sounds play slowed (lower, longer), the
       whole mix is pulled down through a low-pass, the sea and wind slow, and a heartbeat
       comes up underneath */
    slowmo: function (on) {
      if (!ctx) return; var t = now();
      slowRate = on ? 0.4 : 1;
      B.slowLP.frequency.cancelScheduledValues(t); B.slowLP.frequency.setTargetAtTime(on ? 850 : 20000, t, on ? 0.06 : 0.3);
      if (W.nodes) W.nodes.forEach(function (n) { if (n.playbackRate) n.playbackRate.setTargetAtTime(on ? 0.45 : 1, t, 0.1); });
      if (W.rec) W.rec.forEach(function (h, i) { h.set([vol(-27), vol(-28), vol(-41), vol(-42)][i], (i === 3 ? 0.82 : 1) * (on ? 0.45 : 1)); });
      clearInterval(beatT);
      if (on) { var beat = function () { if (foley && foley("heartbeat", [0.9, "cine"])) return; var t2 = now(); [0, 0.22].forEach(function (d, i) { var o = O("sine", 58, t2 + d), g = G(0); o.frequency.exponentialRampToValueAtTime(34, t2 + d + 0.18); perc(g, t2 + d, 0.01, i ? 0.35 : 0.55, 0.22); chain(o, g, B.cine); o.start(t2 + d); o.stop(t2 + d + 0.3); }); }; beat(); beatT = setInterval(beat, 1050); }
    },
    // the shot, stretched: a long sub drop and a smeared crack, ringing off the street; the round's whoosh panned past
    cineShot: function (T, side) {
      if (!ctx) return; var t = now(), bus = G(0.9); bus.connect(B.cine); send(bus, hall, 0.7);
      var o = O("sine", 95, t), og = G(0); o.frequency.exponentialRampToValueAtTime(24, t + 1.9); og.gain.setValueAtTime(0, t); og.gain.linearRampToValueAtTime(1, t + 0.03); og.gain.exponentialRampToValueAtTime(0.001, t + 2.2); chain(o, og, bus); o.start(t); o.stop(t + 2.3);
      var n = ctx.createBufferSource(); n.buffer = NZ.white; n.playbackRate.value = 0.35; var nl = F("lowpass", 2400, 0.7), ng = G(0); nl.frequency.exponentialRampToValueAtTime(160, t + 2); ng.gain.setValueAtTime(0, t); ng.gain.linearRampToValueAtTime(0.7, t + 0.02); ng.gain.exponentialRampToValueAtTime(0.001, t + 2.4); chain(n, nl, ng, bus); n.start(t, rnd(), 2.5);
      var w = ctx.createBufferSource(); w.buffer = NZ.pink; w.loop = true; var wb = F("bandpass", 260, 5), wg = G(0), wp = P(-(side || 1) * 0.8), wt = O("sine", 16, t), wtg = G(0.4);
      wb.frequency.exponentialRampToValueAtTime(1500, t + T); wp.pan.linearRampToValueAtTime((side || 1) * 0.8, t + T);
      wg.gain.setValueAtTime(0, t); wg.gain.linearRampToValueAtTime(0.5, t + T * 0.85); wg.gain.linearRampToValueAtTime(0, t + T + 0.35);
      chain(wt, wtg, wg.gain); chain(w, wb, wg, wp, B.cine); send(wp, hall, 0.3); w.start(t); w.stop(t + T + 0.5); wt.start(t); wt.stop(t + T + 0.5);
    },
    // and where it lands: a deep, slow, wet crunch
    cineImpact: function () {
      if (!ctx) return; var t = now(), bus = G(1); bus.connect(B.cine); send(bus, hall, 0.5);
      var o = O("sine", 75, t), og = G(0); o.frequency.exponentialRampToValueAtTime(26, t + 1.3); perc(og, t, 0.005, 1.0, 1.3); chain(o, og, bus); o.start(t); o.stop(t + 1.5);
      var n = ctx.createBufferSource(); n.buffer = NZ.brown; n.playbackRate.value = 0.5; var nl = F("lowpass", 700, 1), ng = G(0); perc(ng, t, 0.005, 0.9, 1.0); chain(n, nl, ng, bus); n.start(t, rnd(), 1.2);
      var c = ctx.createBufferSource(); c.buffer = NZ.white; c.playbackRate.value = 0.4; var cb = F("bandpass", 1300, 2.5), cg = G(0); perc(cg, t, 0.003, 0.5, 0.35); chain(c, cb, cg, bus); c.start(t, rnd(), 0.5);
    },
    /* inside: each place has its sound. A fridge hum and a radio for the shops, the jukebox in
       the bar, the murmur and clink of a diner, the machines in a laundromat, lift music in a
       lobby, a film through the wall at the theatre, the big hum of a warehouse */
    /* recorded sounds (media/sfx, CC0, see CREDITS.md): played as if in the room with you. Each goes through
       its own level and a soft top end, then the small-room reverb of a flat (short, close, a little dull),
       so a tap or a wardrobe door sits in the same space as the footsteps. opt: { vol, rate, loop, dist,
       pan, fadeIn, room }. Returns { stop(fadeSec) }. Files load once, on first use. */
    sample: function (name, opt) {
      opt = opt || {}; var h = { node: null, gain: null, dead: false, stop: function (f) { this.dead = true; if (!this.gain) return; var t2 = now(), fd = f == null ? 0.08 : f; this.gain.gain.cancelScheduledValues(t2); this.gain.gain.setValueAtTime(this.gain.gain.value, t2); this.gain.gain.linearRampToValueAtTime(0, t2 + fd); try { this.node.stop(t2 + fd + 0.05); } catch (e) { /* done */ } } };
      if (!ctx) return h;
      var cache = sample.cache || (sample.cache = {});
      var p = cache[name] || (cache[name] = fetch("media/sfx/" + name + ".mp3").then(function (r) { return r.arrayBuffer(); }).then(function (b) { return ctx.decodeAudioData(b); }).catch(function () { return null; }));
      p.then(function (buf) {
        if (!buf || h.dead) return;
        var t = now() + 0.01, d = opt.dist || 0, v = (opt.vol == null ? 0.8 : opt.vol) / (1 + d / 4);
        var src = ctx.createBufferSource(); src.buffer = buf; src.loop = !!opt.loop; src.playbackRate.value = (opt.rate || 1) * slowRate;
        var g = G(0), lp = F("lowpass", 11000 / (1 + d / 8), 0.5), pn = P(opt.pan || 0);
        g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(v, t + (opt.fadeIn || 0.01));
        chain(src, g, lp, pn, B.sfx); send(pn, smallRoom(), opt.room == null ? 0.22 : opt.room);
        src.start(t); h.node = src; h.gain = g;
      });
      return h;
    },
    /* store hold-up alarm: an electric bell under the counter (two struck partials, hammered ~18x a second) */
    alarmBell: function () {
      if (!ctx) return { stop: function () {} };
      var t = now(), bus = G(0), lp = F("lowpass", 5200, 0.7); chain(bus, lp, B.sfx); send(lp, plate, 0.25);
      bus.gain.setValueAtTime(0, t); bus.gain.linearRampToValueAtTime(0.16, t + 0.04);
      var am = G(0), lfo = O("square", 18, t), lg = G(0.5), dc = ctx.createConstantSource ? ctx.createConstantSource() : null;
      chain(lfo, lg, am.gain); if (dc) { dc.offset.value = 0.5; dc.connect(am.gain); dc.start(t); }
      am.connect(bus);
      var os = [O("square", 1180, t), O("triangle", 2470, t), O("sine", 3310, t)], vs = [0.35, 0.3, 0.15];
      os.forEach(function (o, i) { var g = G(vs[i]); chain(o, g, am); o.start(t); });
      lfo.start(t);
      return { stop: function () { var t2 = now(); bus.gain.cancelScheduledValues(t2); bus.gain.setTargetAtTime(0, t2, 0.05); os.concat([lfo]).forEach(function (o) { try { o.stop(t2 + 0.4); } catch (e) { /* */ } }); if (dc) try { dc.stop(t2 + 0.4); } catch (e) { /* */ } } };
    },
    stopHospitalPa: function () {
      if (!ctx || !hospPaNodes.length) return;
      var t2 = now();
      for (var i = 0; i < hospPaNodes.length; i++) {
        var r = hospPaNodes[i];
        try { r.g.gain.cancelScheduledValues(t2); r.g.gain.setTargetAtTime(0, t2, 0.02); r.src.stop(t2 + 0.08); } catch (e) {}
        try { r.stG.gain.cancelScheduledValues(t2); r.stG.gain.setTargetAtTime(0, t2, 0.02); r.stN.stop(t2 + 0.08); } catch (e) {}
      }
      hospPaNodes = [];
    },
    stopSpeaker: function (speaker) {
      if (!ctx || !speaker) return;
      var t2 = now();
      for (var i = voices.length - 1; i >= 0; i--) {
        var r = voices[i];
        if (r && r.speaker === speaker) {
          try { r.g.gain.cancelScheduledValues(t2); r.g.gain.setTargetAtTime(0, t2, 0.015); r.src.stop(t2 + 0.06); } catch (e) {}
          voices.splice(i, 1);
          if (activeSpeech === r) activeSpeech = null;
          var si = activeScreams.indexOf(r); if (si >= 0) activeScreams.splice(si, 1);
        }
      }
    },
    /* hospital PA pre-announcement chime: metallic 2-note ding-dong through corridor speakers */
    paChime: function () {
      if (!ctx) return;
      var t = now(), notes = [880, 659.25];
      notes.forEach(function (f, i) {
        var at = t + i * 0.22;
        var o = O("sine", f, at), o2 = O("triangle", f * 2.01, at), bp = F("bandpass", 1450, 1.1), g = G(0), g2 = G(0);
        perc(g, at, 0.004, 0.14, 0.42); perc(g2, at, 0.003, 0.05, 0.18);
        chain(o, g, bp, B.sfx); chain(o2, g2, bp); send(bp, plate, 0.45);
        o.start(at); o.stop(at + 0.52); o2.start(at); o2.stop(at + 0.25);
      });
    },
    /* hospital Code Silver lockdown alarm: urgent pulsing emergency tone synced with red strobe lights */
    hospitalAlarm: function () {
      if (!ctx) return { stop: function () {} };
      var t = now(), bus = G(0), bp = F("bandpass", 1150, 1.2);
      chain(bus, bp, B.sfx); send(bp, plate, 0.35);
      bus.gain.setValueAtTime(0, t); bus.gain.linearRampToValueAtTime(0.095, t + 0.08);
      var am = G(0), lfo = O("sine", 0.92, t), lg = G(0.48), dc = ctx.createConstantSource ? ctx.createConstantSource() : null;
      chain(lfo, lg, am.gain); if (dc) { dc.offset.value = 0.52; dc.connect(am.gain); dc.start(t); }
      am.connect(bus);
      var o1 = O("sawtooth", 587.3, t), o2 = O("triangle", 880, t), g1 = G(0.45), g2 = G(0.32);
      chain(o1, g1, am); chain(o2, g2, am);
      o1.start(t); o2.start(t); lfo.start(t);
      return { stop: function () { var t2 = now(); bus.gain.cancelScheduledValues(t2); bus.gain.setTargetAtTime(0, t2, 0.06); [o1, o2, lfo].forEach(function (o) { try { o.stop(t2 + 0.4); } catch (e) {} }); if (dc) try { dc.stop(t2 + 0.4); } catch (e) {} } };
    },
    /* commercial building security klaxon (precinct, hotel, office, club, bar, warehouse) */
    securityAlarm: function () {
      if (!ctx) return { stop: function () {} };
      var t = now(), bus = G(0), lp = F("lowpass", 3600, 0.8);
      chain(bus, lp, B.sfx); send(lp, plate, 0.32);
      bus.gain.setValueAtTime(0, t); bus.gain.linearRampToValueAtTime(0.14, t + 0.05);
      var o = O("sawtooth", 740, t), o2 = O("square", 1480, t), g1 = G(0.5), g2 = G(0.18);
      var lfo = O("square", 1.85, t), lg = G(220), am = G(0.65), aLfo = O("square", 3.7, t), aLg = G(0.35);
      chain(lfo, lg, o.frequency);
      chain(aLfo, aLg, am.gain);
      chain(o, g1, am, bus); chain(o2, g2, am);
      o.start(t); o2.start(t); lfo.start(t); aLfo.start(t);
      return { stop: function () { var t2 = now(); bus.gain.cancelScheduledValues(t2); bus.gain.setTargetAtTime(0, t2, 0.05); [o, o2, lfo, aLfo].forEach(function (x) { try { x.stop(t2 + 0.4); } catch (e) {} }); } };
    },
    /* Keys Federal's alarm: a wailing siren over a hammering bell; set(v) for how loud (outside it fades with distance) */
    bankAlarm: function () {
      if (!ctx) return { set: function () {}, stop: function () {} };
      var t = now(), bus = G(0), lp = F("lowpass", 4200, 0.7); chain(bus, lp, B.sfx); send(lp, plate, 0.3);
      bus.gain.setValueAtTime(0, t); bus.gain.linearRampToValueAtTime(0.15, t + 0.1);
      var w = O("sawtooth", 600, t), w2 = O("square", 1203, t), wg = G(0.4), wg2 = G(0.12), lfo = O("sine", 0.42, t), lg = G(380);
      chain(lfo, lg, w.frequency); var lg2 = G(760); chain(lfo, lg2, w2.frequency);
      chain(w, wg, bus); chain(w2, wg2, bus);
      var am = G(0), blfo = O("square", 16, t), blg = G(0.5), dc = ctx.createConstantSource ? ctx.createConstantSource() : null;
      chain(blfo, blg, am.gain); if (dc) { dc.offset.value = 0.5; dc.connect(am.gain); dc.start(t); }
      var bell = O("triangle", 2380, t), bg = G(0.16); chain(bell, bg, am, bus);
      [w, w2, lfo, blfo, bell].forEach(function (o) { o.start(t); });
      var lv = 1;
      return { set: function (v) { v = Math.max(0, Math.min(1, v)); if (Math.abs(v - lv) < 0.01) return; lv = v; bus.gain.setTargetAtTime(0.15 * v, now(), 0.15); lp.frequency.setTargetAtTime(1400 + 2800 * v, now(), 0.15); },
        stop: function () { var t2 = now(); bus.gain.cancelScheduledValues(t2); bus.gain.setTargetAtTime(0, t2, 0.08); [w, w2, lfo, blfo, bell].forEach(function (o) { try { o.stop(t2 + 0.5); } catch (e) { /* */ } }); if (dc) try { dc.stop(t2 + 0.5); } catch (e) { /* */ } } };
    },
    /* a desk phone being dialled: DTMF pairs, quieter with distance */
    dial: function (digits, dist) {
      if (!ctx) return; var t = now(), att = 1 / (1 + Math.max(0, dist || 0) / 6), lo = [941, 697, 697, 697, 770, 770, 770, 852, 852, 852], hi = [1336, 1209, 1336, 1477, 1209, 1336, 1477, 1209, 1336, 1477];
      var bp = F("bandpass", 1400, 0.7), out = G(0.09 * att); chain(bp, out, B.sfx);
      String(digits).split("").forEach(function (c, i) {
        var k = +c || 0, at = t + i * 0.13, g = G(0);
        g.gain.setValueAtTime(0, at); g.gain.linearRampToValueAtTime(1, at + 0.006); g.gain.setValueAtTime(1, at + 0.085); g.gain.linearRampToValueAtTime(0, at + 0.095);
        [lo[k], hi[k]].forEach(function (f) { var o = O("sine", f, at); chain(o, g); o.start(at); o.stop(at + 0.1); });
        g.connect(bp);
      });
    },
    /* a ringback tone on the line: 440 + 480 */
    ring: function (dist) {
      if (!ctx) return; var t = now(), att = 1 / (1 + Math.max(0, dist || 0) / 6), g = G(0), bp = F("bandpass", 460, 2);
      g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(0.05 * att, t + 0.02); g.gain.setValueAtTime(0.05 * att, t + 0.9); g.gain.linearRampToValueAtTime(0, t + 0.95);
      [440, 480].forEach(function (f) { var o = O("sine", f, t); chain(o, bp); o.start(t); o.stop(t + 1); }); chain(bp, g, B.sfx);
    },
    /* the vault drill: a motor whine and the bit grinding; set(load 0..1, jammed) */
    drill: function () {
      if (!ctx) return { set: function () {}, stop: function () {} };
      var t = now(), m = O("sawtooth", 140, t), m2 = O("square", 283, t), mb = F("bandpass", 700, 1.2), mg = G(0);
      var n = noise("white", t, 0, true), nb = F("bandpass", 3200, 1.4), ng = G(0);
      chain(m, mb); chain(m2, mb); chain(mb, mg, B.sfx); chain(n, nb, ng, B.sfx);
      m.start(t); m2.start(t);
      return { set: function (k, jam) { var t2 = now(), f = jam ? 60 : 120 + k * 90; m.frequency.setTargetAtTime(f, t2, 0.06); m2.frequency.setTargetAtTime(f * 2.02, t2, 0.06); mg.gain.setTargetAtTime(jam ? 0.02 : 0.05 + 0.05 * k, t2, 0.05); ng.gain.setTargetAtTime(jam ? 0 : 0.03 * k, t2, 0.05); nb.frequency.setTargetAtTime(2400 + 1800 * k, t2, 0.1); },
        stop: function () { var t2 = now(); mg.gain.setTargetAtTime(0, t2, 0.05); ng.gain.setTargetAtTime(0, t2, 0.05); try { m.stop(t2 + 0.4); m2.stop(t2 + 0.4); n.stop(t2 + 0.4); } catch (e) { /* */ } } };
    },
    /* the snap gun: a sharp metal snap; set = a pin seating (higher click), miss = a dull rattle */
    snap: function (kind) {
      if (!ctx) return; var t = now();
      var k = noise("white", t, 0.03), kb = F("bandpass", kind === "set" ? 5200 : kind === "miss" ? 1300 : 3600, kind === "miss" ? 1 : 3), kg = G(0); perc(kg, t, 0.0005, kind === "miss" ? 0.12 : 0.2, kind === "miss" ? 0.08 : 0.025); chain(k, kb, kg, B.sfx);
      if (kind === "set") { var o = O("sine", 3400, t), og = G(0); perc(og, t, 0.001, 0.05, 0.05); chain(o, og, B.sfx); o.start(t); o.stop(t + 0.1); }
      if (kind === "open") { var o2 = O("triangle", 900, t), o3 = O("triangle", 1350, t + 0.06), g2 = G(0); perc(g2, t, 0.002, 0.12, 0.18); chain(o2, g2, B.sfx); chain(o3, g2); o2.start(t); o2.stop(t + 0.3); o3.start(t + 0.06); o3.stop(t + 0.3); }
    },
    /* a keyboard key */
    key: function () {
      if (!ctx) return; var t = now(), n = noise("white", t, 0.02), b = F("bandpass", 2600 + rnd() * 1200, 2), g = G(0); perc(g, t, 0.0008, 0.06, 0.018); chain(n, b, g, B.sfx);
    },
    /* cash drawer: the bell ding, then the drawer rolling out and hitting its stop */
    till: function () {
      if (!ctx) return; var t = now();
      var o = O("sine", 2093, t), g = G(0); perc(g, t, 0.002, 0.22, 0.9); chain(o, g, B.sfx); o.start(t); o.stop(t + 1);
      var o2 = O("sine", 4186, t), g2 = G(0); perc(g2, t, 0.002, 0.06, 0.4); chain(o2, g2, B.sfx); o2.start(t); o2.stop(t + 0.5);
      var n = noise("brown", t + 0.05, 0.22), bp = F("bandpass", 420, 1.2), ng = G(0); perc(ng, t + 0.05, 0.03, 0.4, 0.18); chain(n, bp, ng, B.sfx);
      var k = noise("white", t + 0.27, 0.04), kb = F("bandpass", 1800, 2), kg = G(0); perc(kg, t + 0.27, 0.001, 0.35, 0.05); chain(k, kb, kg, B.sfx);
    },
    /* a handful of bills: paper riffle */
    cash: function () {
      if (!ctx) return; var t = now();
      for (var i = 0; i < 4; i++) { var t2 = t + i * 0.055, n = noise("white", t2, 0.05), b = F("bandpass", 3800 + rnd() * 1500, 1.5), g = G(0); perc(g, t2, 0.002, 0.12, 0.04); chain(n, b, g, B.sfx); }
    },
    /* balance counter digit roll tick: crisp mechanical click + subtle pitched chime */
    cashTick: function (dir, step, total) {
      if (!ctx) return; var t = now(), up = dir >= 0, p = total > 0 ? Math.min(1, step / total) : 0;
      var n = noise("white", t, 0.018), bp = F("bandpass", up ? 3400 + p * 900 : 2200 - p * 450, 2.2), ng = G(0);
      perc(ng, t, 0.001, 0.09, 0.016); chain(n, bp, ng, B.sfx);
      var f = up ? 988 * Math.pow(1.48, p) : 640 * Math.pow(0.76, p);
      var o = O("sine", f, t), g = G(0); perc(g, t, 0.0015, up ? 0.075 : 0.06, 0.055); chain(o, g, B.sfx); send(g, plate, 0.12); o.start(t); o.stop(t + 0.08);
      var o2 = O("triangle", f * 2, t), g2 = G(0); perc(g2, t, 0.001, up ? 0.032 : 0.02, 0.03); chain(o2, g2, B.sfx); o2.start(t); o2.stop(t + 0.05);
    },
    /* balance counter settle: warm harmonic shimmer on gain, crisp muted latch on deduction */
    cashDone: function (dir, amount) {
      if (!ctx) return; var t = now(), up = dir >= 0, mag = Math.min(1, Math.log10(Math.max(10, Math.abs(amount || 100))) / 4);
      if (up) {
        var notes = [1174.66, 1760.0];
        notes.forEach(function (f, i) {
          var t2 = t + i * 0.045, o = O("sine", f, t2), g = G(0);
          perc(g, t2, 0.003, (0.09 + mag * 0.04) * (i ? 0.85 : 1), 0.24 + mag * 0.12);
          chain(o, g, B.sfx); send(g, plate, 0.24); o.start(t2); o.stop(t2 + 0.45);
          var h = O("triangle", f * 2, t2), hg = G(0);
          perc(hg, t2, 0.002, 0.025 + mag * 0.015, 0.1); chain(h, hg, B.sfx); h.start(t2); h.stop(t2 + 0.18);
        });
        for (var i = 0; i < 2; i++) { var tn = t + i * 0.035, n = noise("white", tn, 0.035), b = F("bandpass", 4200 + i * 700, 1.8), ng = G(0); perc(ng, tn, 0.002, 0.055, 0.028); chain(n, b, ng, B.sfx); }
      } else {
        var o1 = O("sine", 330, t), g1 = G(0); o1.frequency.exponentialRampToValueAtTime(220, t + 0.09);
        perc(g1, t, 0.002, 0.095, 0.12); chain(o1, g1, B.sfx); send(g1, plate, 0.12); o1.start(t); o1.stop(t + 0.16);
        var cl = noise("white", t, 0.022), cb = F("bandpass", 1500, 2.0), cg = G(0);
        perc(cg, t, 0.001, 0.09, 0.022); chain(cl, cb, cg, B.sfx);
      }
    },
    roomTone: function (kind) {
      if (!ctx) return { stop: function () {} };
      var t = now(), bus = G(0), nodes = [], timers = []; bus.connect(B.under); send(bus, plate, 0.2);
      bus.gain.setValueAtTime(0, t); bus.gain.linearRampToValueAtTime(1, t + 0.8);
      // the recordings of the place itself: [loop, dB, pitch, low-pass]; the radios and the club's music stay played live
      var live = foley && (ROOMS[kind] || [["aircon", -49, 0.85, 1800]]), beds = [];
      if (live) beds = live.map(function (q, i) { return rec(q[0], { dest: bus, gain: vol(q[1]), pitch: q[2] || 1, cutoff: q[3] || 9000, pan: i ? 0.35 : -0.2 }); });
      var hum = live ? function () {} : function (f, v) { var o = O("sine", f, t), g = G(v); chain(o, g, bus); o.start(t); nodes.push(o); };
      var bed = live ? function () { return G(0); } : function (kind2, lo, hi, v) { var n = noise(kind2, t, 0, true), b = F("bandpass", (lo + hi) / 2, (lo + hi) / (hi - lo) * 0.5), g = G(v); chain(n, b, g, bus); nodes.push(n); return g; };
      var every = function (ms, fn) { fn(); timers.push(setInterval(fn, ms)); };
      var taps = []; var tap = function (src, dest) { src.connect(dest); taps.push([src, dest]); };   // the drums and bass play on the (muted) music bus: borrow them
      var radio = function (lp, v) {   // a little music from somewhere: chords on the electric piano, through a small speaker
        var spk = F("lowpass", lp, 1), hp = F("highpass", 300), g = G(v); chain(spk, hp, g, bus); tap(B.bass, spk); var prog = [[57, 60, 64], [53, 57, 60], [55, 59, 62], [52, 55, 59]], k = 0;
        every(2400, function () { var t2 = now() + 0.05, ch = prog[k++ % 4]; ch.forEach(function (m, i) { rhodes(m, t2 + i * 0.02, 0.5, 2.2, spk, 0); }); bass(ch[0] - 24, t2, 1.8, 0.5); });
      };
      if (kind === "store" || kind === "pharmacy" || kind === "gunshop") { hum(60, 0.02); hum(120, 0.012); bed("pink", 3000, 6000, 0.01); if (kind !== "gunshop") radio(2200, 0.45); }
      else if (kind === "club") {
        // Club Velvet: pulsing 118 BPM synth-bass & muffled neon club groove
        var cl = F("lowpass", 2400, 0.9), cg = G(0.85); chain(cl, cg, bus); tap(B.drums, cl); tap(B.bass, cl); var cbeat = 0;
        every(60000 / 118 / 2, function () { var t2 = now() + 0.03, b = cbeat++ % 8; if (b % 2 === 0) kick(t2, 0.65); if (b % 4 === 2) clap(t2, 0.42); hat(t2, 0.16, b % 2 === 1); if (b % 8 === 0) bass(38, t2, 0.65, 0.75); if (b % 8 === 4) bass(41, t2, 0.65, 0.7); });
        bed("pink", 260, 800, 0.045);
      } else if (kind === "bar") {
        var jl = F("lowpass", 3200, 0.7), jg = G(0.7); chain(jl, jg, bus); tap(B.drums, jl); tap(B.bass, jl); var beat = 0;
        every(60000 / 92 / 2, function () { var t2 = now() + 0.03, b = beat++ % 8; if (b % 4 === 0) kick(t2, 0.5); if (b % 4 === 2) clap(t2, 0.3); hat(t2, 0.12, b % 2 === 1); if (b % 8 === 0) { [55, 59, 62, 65].forEach(function (m, i) { rhodes(m, t2 + i * 0.03, 0.45, 2.4, jl, (i - 1.5) * 0.2); }); bass(43, t2, 1.2, 0.6); } if (b % 8 === 4) bass(46, t2, 1.2, 0.5); });
        bed("pink", 300, 900, 0.03);
      } else if (kind === "diner" || kind === "cafe") {
        var mur = bed("pink", 250, 1100, 0.06), lfo = O("sine", 0.7, t), lg = G(0.03); chain(lfo, lg, mur.gain); lfo.start(t); nodes.push(lfo);
        every(1700, function () { if (rnd() < 0.6) { if (live) { foley("clink", ["cutlery", -41 - rnd() * 6]); return; } var t2 = now(), o = O("sine", 2400 + rnd() * 1800, t2), g = G(0); perc(g, t2, 0.001, 0.04, 0.25); chain(o, g, bus); o.start(t2); o.stop(t2 + 0.3); } });
        radio(1600, 0.35);
      } else if (kind === "hospital") {
        hum(60, 0.015); bed("pink", 1200, 3500, 0.012);
        every(1250, function () { if (live) { foley("clink", ["beep", -45]); return; } var t2 = now(), o = O("sine", 1046, t2), g = G(0); perc(g, t2, 0.002, 0.045, 0.08); chain(o, g, bus); o.start(t2); o.stop(t2 + 0.14); });
      } else if (kind === "precinct") {
        hum(60, 0.014); bed("pink", 300, 1400, 0.035);
        every(3600, function () { if (rnd() < 0.45) { if (live) { foley("clink", [rnd() < 0.5 ? "keyTap" : "paper", -44]); return; } var t2 = now(), n2 = noise("white", t2, 0.16), bp2 = F("bandpass", 1800, 2.5), g2 = G(0); perc(g2, t2, 0.01, 0.04, 0.12); chain(n2, bp2, g2, bus); } });
      } else if (kind === "baitshop") {
        hum(55, 0.018); bed("brown", 120, 480, 0.06); bed("pink", 900, 2800, 0.018);
      } else if (kind === "laundry") { hum(50, 0.03); var dr = bed("brown", 60, 260, 0.12), dl = O("sine", 0.9, t), dg = G(0.05); chain(dl, dg, dr.gain); dl.start(t); nodes.push(dl); }
      else if (kind === "hotel" || kind === "office") { hum(60, 0.01); radio(4000, 0.45); bed("pink", 400, 2000, 0.01); }
      else if (kind === "theatre") { var fm = bed("brown", 80, 500, 0.12), fl = O("sine", 0.15, t), fg = G(0.08); chain(fl, fg, fm.gain); fl.start(t); nodes.push(fl); bed("pink", 200, 700, 0.03); }
      else if (kind === "warehouse" || kind === "garage") { hum(48, 0.03); bed("brown", 40, 180, 0.08); bed("pink", 1500, 4000, 0.008); }
      else if (kind === "home") { hum(60, 0.006); bed("pink", 180, 600, 0.008); }   // quiet at home so the live TV audio stays clear
      else { hum(60, 0.008); bed("pink", 200, 800, 0.01); if (kind === "apartment" || kind === "house" || kind === "motel") radio(1200, 0.25); }
      if (live && kind === "bar") every(2900, function () { if (rnd() < 0.5) foley("clink", ["cutlery", -42 - rnd() * 6]); });
      return { stop: function () { beds.forEach(function (h) { h.stop(0.3); }); var t2 = now(); bus.gain.cancelScheduledValues(t2); bus.gain.setTargetAtTime(0, t2, 0.08); timers.forEach(clearInterval); setTimeout(function () { taps.forEach(function (q) { try { q[0].disconnect(q[1]); } catch (e) { /* */ } }); }, 600); nodes.forEach(function (n) { try { n.stop(t2 + 0.5); } catch (e) { /* */ } }); } };
    },
    // district beds + surf-by-distance (see "the neighbourhood")
    ambience: ambience,
    // dynamic coastal rain bed (lazy-created, continuously modulated by sky.rainLevel)
    weather: function (rainLevel, indoors) {
      if (!ctx) return;
      if (foley) {                                    // light rain, a downpour, and the roof over you
        var k = Math.max(0, Math.min(1, rainLevel || 0)), r = this._wet;
        if (this._rain) { this._rain.g.gain.setTargetAtTime(0, now(), 0.3); this._rain.src.stop(now() + 2); this._rain = null; }
        if (!r) { if (k <= 0.02) return; r = this._wet = { a: rec("rain", { route: "under", pan: -0.4 }), b: rec("rainHeavy", { route: "under", pan: 0.4 }), c: rec("rainRoof", { route: "under", cutoff: 1100 }), at: 0 }; }
        if (now() - r.at < 0.12) return; r.at = now();
        r.a.set(k * vol(-34) * (indoors ? 0.16 : 1), slowRate, indoors ? 700 : 12000, null, 0.3);
        r.b.set(k * k * vol(-33) * (indoors ? 0.12 : 1), slowRate, indoors ? 600 : 13000, null, 0.3);
        r.c.set(indoors ? k * vol(-37) : 0, 1, null, null, 0.3);
        if (k <= 0.005 && (r.dry = (r.dry || 0) + 1) > 40) { r.a.stop(1); r.b.stop(1); r.c.stop(1); this._wet = null; } else if (k > 0.005) r.dry = 0;
        return;
      }
      var lvl = Math.max(0, Math.min(1, rainLevel || 0)) * (indoors ? 0.24 : 1.0);
      if (!this._rain && lvl > 0.02) {
        var t = now(), src = noise("pink", t, 0, true), lp = F("lowpass", 1800, 0.7), hp = F("highpass", 280, 0.6), g = G(0.0001);
        chain(src, lp, hp, g, B.under);
        this._rain = { src: src, lp: lp, g: g };
      }
      if (this._rain) {
        var t2 = now();
        this._rain.lp.frequency.setTargetAtTime(indoors ? 650 : 1200 + lvl * 1800, t2, 0.25);
        this._rain.g.gain.setTargetAtTime(lvl * 0.16, t2, 0.3);
      }
    },
    thunder: function (intensity) {
      if (!ctx) return;
      var t = now(), v = Math.max(0.25, Math.min(1, intensity || 0.7));
      var n = noise("brown", t, 3.6), lp = F("lowpass", 260, 0.9), g = G(0);
      lp.frequency.exponentialRampToValueAtTime(52, t + 3.2);
      g.gain.setValueAtTime(0.0001, t);
      g.gain.linearRampToValueAtTime(0.45 * v, t + 0.06);
      g.gain.exponentialRampToValueAtTime(0.18 * v, t + 0.5);
      g.gain.exponentialRampToValueAtTime(0.0001, t + 3.4);
      chain(n, lp, g, B.sfx); send(g, hall, 0.45);
    },
    // melee: the air a fist or a bat moves
    swing: function (kind, dist) {
      if (!ctx) return; var t = now(), v = 1 / (1 + (dist || 0) / 8); if (v < 0.06) return;
      var bat = kind === "bat", n = noise("pink", t, bat ? 0.32 : 0.16), bp = F("bandpass", bat ? 380 : 700, 1.6), g = G(0);
      bp.frequency.exponentialRampToValueAtTime(bat ? 1500 : 2400, t + (bat ? 0.22 : 0.1));
      g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime((bat ? 0.32 : 0.18) * v, t + (bat ? 0.14 : 0.05)); g.gain.exponentialRampToValueAtTime(0.0001, t + (bat ? 0.3 : 0.15)); chain(n, bp, g, B.sfx);
    },
    /* the confetti-mode toys (gore setting "confetti"): water guns, a wooden log, a sheet of paper, party pops */
    // water pistol: a tight hiss-squirt with a little plastic click
    squirt: function (dist, pan) {
      if (!ctx) return; var t = now(), v = 1 / (1 + (dist || 0) / 12), p = P(pan || 0); p.connect(B.sfx);
      var n = noise("white", t, 0.22), bp = F("bandpass", 3200, 1.4), g = G(0); bp.frequency.exponentialRampToValueAtTime(1800, t + 0.2);
      g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(0.28 * v, t + 0.015); g.gain.exponentialRampToValueAtTime(0.0001, t + 0.21); chain(n, bp, g, p);
      var k = noise("white", t, 0.02), kb = F("bandpass", 2400, 3), kg = G(0); perc(kg, t, 0.0005, 0.12 * v, 0.012); chain(k, kb, kg, p);
    },
    // super soaker: a big pressurised gush with a low "shoomp"
    soak: function (dist, pan) {
      if (!ctx) return; var t = now(), v = 1 / (1 + (dist || 0) / 16), p = P(pan || 0); p.connect(B.sfx);
      var n = noise("pink", t, 0.5), bp = F("bandpass", 1400, 0.8), g = G(0); bp.frequency.exponentialRampToValueAtTime(700, t + 0.45);
      g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(0.42 * v, t + 0.03); g.gain.exponentialRampToValueAtTime(0.0001, t + 0.48); chain(n, bp, g, p);
      var o = O("sine", 180, t), og = G(0); o.frequency.exponentialRampToValueAtTime(70, t + 0.18); perc(og, t, 0.004, 0.35 * v, 0.16); chain(o, og, p); o.start(t); o.stop(t + 0.3);
    },
    // pumping up the soaker: a squeaky plastic stroke and an air hiss
    plasticPump: function () {
      if (!ctx) return; var t = now();
      var o = O("triangle", 900, t), og = G(0); o.frequency.linearRampToValueAtTime(1300, t + 0.1); perc(og, t, 0.005, 0.05, 0.1); chain(o, og, B.sfx); o.start(t); o.stop(t + 0.15);
      var n = noise("white", t + 0.08, 0.14), hp = F("highpass", 3000), g = G(0); perc(g, t + 0.08, 0.01, 0.08, 0.1); chain(n, hp, g, B.sfx);
    },
    // refilling: water glugging into the tank
    refill: function () {
      if (!ctx) return; var t = now();
      for (var i = 0; i < 6; i++) { var at = t + i * 0.13 + rnd() * 0.04, o = O("sine", 260 + rnd() * 140, at), og = G(0); o.frequency.exponentialRampToValueAtTime(520 + rnd() * 200, at + 0.07); perc(og, at, 0.004, 0.09, 0.07); chain(o, og, B.sfx); o.start(at); o.stop(at + 0.1); }
    },
    // water landing on something
    splash: function (dist, pan) {
      if (!ctx) return; var t = now(), v = 1 / (1 + (dist || 0) / 10), p = P(pan || 0); p.connect(B.sfx);
      var n = noise("white", t, 0.25), bp = F("bandpass", 2200, 0.7), g = G(0); perc(g, t, 0.003, 0.22 * v, 0.16); chain(n, bp, g, p);
      for (var i = 0; i < 3; i++) { var at = t + 0.02 + rnd() * 0.08, o = O("sine", 900 + rnd() * 900, at), og = G(0); o.frequency.exponentialRampToValueAtTime(1800 + rnd() * 800, at + 0.04); perc(og, at, 0.002, 0.05 * v, 0.04); chain(o, og, p); o.start(at); o.stop(at + 0.06); }
    },
    // a body or a car going into water: a deep plop, a wash, then bubbles (size 0..1: a jump in to a car)
    plunge: function (size) {
      if (!ctx) return; var t = now(), s = Math.max(0.2, Math.min(1, size || 0.5));
      var n = noise("white", t, 1.2), lp = F("lowpass", 1500 - s * 800, 0.6), g = G(0); perc(g, t, 0.004, 0.3 * s + 0.08, 0.45 + s * 0.7); chain(n, lp, g, B.sfx);
      var o = O("sine", 150 - s * 70, t), og = G(0); o.frequency.exponentialRampToValueAtTime(46, t + 0.35); perc(og, t, 0.003, 0.24 * s + 0.04, 0.3); chain(o, og, B.sfx); o.start(t); o.stop(t + 0.5);
      for (var i = 0; i < 4 + s * 7; i++) { var at = t + 0.15 + rnd() * (0.5 + s), b = O("sine", 300 + rnd() * 500, at), bg = G(0); b.frequency.exponentialRampToValueAtTime(700 + rnd() * 600, at + 0.05); perc(bg, at, 0.002, 0.03, 0.05); chain(b, bg, B.sfx); b.start(at); b.stop(at + 0.08); }
    },
    // one swim stroke: a soft wash
    stroke: function (vol) {
      if (!ctx) return; var t = now(), v = vol || 0.6;
      var n = noise("white", t, 0.4), bp = F("bandpass", 800 + rnd() * 500, 0.8), g = G(0); perc(g, t, 0.05, 0.05 * v, 0.3); chain(n, bp, g, P((rnd() - 0.5) * 0.3), B.sfx);
    },
    // under water: a few slow bubbles rising past the ears
    bubbles: function (n) {
      if (!ctx) return; var t = now();
      for (var i = 0; i < (n || 3); i++) { var at = t + rnd() * 0.6, b = O("sine", 220 + rnd() * 260, at), bg = G(0), lp = F("lowpass", 900); b.frequency.exponentialRampToValueAtTime(520 + rnd() * 300, at + 0.09); perc(bg, at, 0.004, 0.05, 0.09); chain(b, lp, bg, B.sfx); b.start(at); b.stop(at + 0.12); }
    },
    // the log: two hollow wooden knocks, "tung, tung"
    tung: function (dist, pan) {
      if (!ctx) return; var t = now(), v = 1 / (1 + (dist || 0) / 10), p = P(pan || 0); p.connect(B.sfx); send(p, street(), 0.15);
      [0, 0.16].forEach(function (dt, i) {
        var at = t + dt;
        [180, 412, 690].forEach(function (f, k) { var o = O(k ? "sine" : "triangle", f * (i ? 0.94 : 1), at), og = G(0); perc(og, at, 0.001, [0.5, 0.22, 0.1][k] * v, [0.16, 0.09, 0.05][k]); chain(o, og, p); o.start(at); o.stop(at + 0.25); });
        var n = noise("white", at, 0.03), bp = F("bandpass", 1600, 2), ng = G(0); perc(ng, at, 0.0005, 0.25 * v, 0.02); chain(n, bp, ng, p);
      });
    },
    // a sheet of paper: a crisp rustle through the air, and a papery slap
    paper: function (hit, dist) {
      if (!ctx) return; var t = now(), v = 1 / (1 + (dist || 0) / 8);
      var n = noise("white", t, hit ? 0.08 : 0.28), bp = F("bandpass", hit ? 2600 : 4200, hit ? 1 : 0.6), g = G(0);
      if (hit) perc(g, t, 0.001, 0.3 * v, 0.06); else { g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(0.14 * v, t + 0.08); g.gain.exponentialRampToValueAtTime(0.0001, t + 0.26); }
      chain(n, bp, g, B.sfx);
      if (!hit) for (var i = 0; i < 5; i++) { var at = t + 0.03 + i * 0.04, c = noise("white", at, 0.015), cb = F("highpass", 5000), cg = G(0); perc(cg, at, 0.0005, 0.05 * v, 0.01); chain(c, cb, cg, B.sfx); }
    },
    // confetti bursting out: a party popper and a little kazoo-ish toot
    party: function (dist, pan) {
      if (!ctx) return; var t = now(), v = 1 / (1 + (dist || 0) / 12), p = P(pan || 0); p.connect(B.sfx);
      var n = noise("white", t, 0.06), hp = F("highpass", 1800), g = G(0); perc(g, t, 0.0005, 0.35 * v, 0.04); chain(n, hp, g, p);
      var o = O("sawtooth", 520, t + 0.03), lp = F("lowpass", 1800), og = G(0); o.frequency.linearRampToValueAtTime(700, t + 0.2); perc(og, t + 0.03, 0.01, 0.07 * v, 0.18); chain(o, lp, og, p); o.start(t + 0.03); o.stop(t + 0.28);
    },
    // a blow landing: a fist (a chesty thud and a slap), a bat (a wooden crack over the thud), a car (sheet metal)
    punch: function (kind, dist) {
      if (!ctx) return; var t = now(), v = 1 / (1 + (dist || 0) / 10); if (v < 0.05) return;
      var bus = G(v), sh = ctx.createWaveShaper(); sh.curve = SAT2; chain(bus, sh, B.sfx); send(bus, street(), 0.12);
      if (kind === "car") {
        var m = noise("white", t, 0.2), mb = F("bandpass", 1300, 2), mg = G(0); perc(mg, t, 0.001, 0.6, 0.12); chain(m, mb, mg, bus);
        [212, 418, 733, 1190].forEach(function (f, i) { var o = O(i ? "sine" : "square", f * (0.97 + rnd() * 0.06), t), og = G(0); perc(og, t, 0.001, [0.12, 0.1, 0.07, 0.05][i], [0.12, 0.3, 0.25, 0.18][i]); chain(o, og, bus); o.start(t); o.stop(t + 0.4); });
        return;
      }
      var o = O("sine", kind === "bat" ? 110 : 140, t), og = G(0); o.frequency.exponentialRampToValueAtTime(48, t + 0.12); perc(og, t, 0.002, 1.0, 0.13); chain(o, og, bus); o.start(t); o.stop(t + 0.2);
      var n = noise("brown", t, 0.12), nl = F("lowpass", 900), ng = G(0); perc(ng, t, 0.002, 0.8, 0.08); chain(n, nl, ng, bus);
      var s2 = noise("white", t, 0.04), sb = F("bandpass", kind === "bat" ? 1900 : 2600, kind === "bat" ? 3 : 1.2), sg = G(0); perc(sg, t, 0.0006, kind === "bat" ? 0.6 : 0.35, kind === "bat" ? 0.045 : 0.025); chain(s2, sb, sg, bus);
      if (kind === "bat") { var w = O("triangle", 760, t), wg = G(0); perc(wg, t, 0.001, 0.12, 0.09); chain(w, wg, bus); w.start(t); w.stop(t + 0.15); }
    },
    switchHop: function (up, k) {
      if (ctx) travelImpact(now(), up && k === 2 ? .58 : .85);
    },
    // Wind builds into the cut and leaves space for the shutter transient.
    switchRise: function (dur, up) {
      if (!ctx) return;
      var t = now(), d = Math.max(.1, dur), end = t + d;
      var air = F("bandpass", up ? 170 : 1650, .56), g = G(0);
      air.frequency.exponentialRampToValueAtTime(up ? 2100 : 180, end);
      g.gain.setValueAtTime(0, t);
      g.gain.linearRampToValueAtTime(.12, t + d * .4);
      g.gain.linearRampToValueAtTime(.38, end - .055);
      g.gain.linearRampToValueAtTime(0, end - .014);
      chain(noise("pink", t, d + .01), air, g, B.sfx);
      send(g, hall, .12);
    },
    glideWhoosh: function (dur) {
      if (!ctx) return;
      var t = now(), mid = t + dur / 2, end = t + dur;
      var pan = P(-.68), air = F("bandpass", 200, .6), g = G(0);
      pan.pan.setValueAtTime(-.68, t); pan.pan.linearRampToValueAtTime(.68, end);
      air.frequency.exponentialRampToValueAtTime(1450, mid);
      air.frequency.exponentialRampToValueAtTime(145, end);
      g.gain.setValueAtTime(0, t);
      g.gain.linearRampToValueAtTime(.8, mid);
      g.gain.linearRampToValueAtTime(0, end);
      chain(noise("pink", t, dur + .02), air, pan, g, B.sfx);
      send(g, hall, .28);
    },
    skyBed: function () {
      if (!ctx) return { stop: function () {} };
      var t = now(), wind = noise("brown", t, 0, true), g = G(0);
      g.gain.setTargetAtTime(.19, t, .24);
      chain(wind, F("lowpass", 285, .65), g, B.sfx);
      return { stop: function () {
        var end = now();
        g.gain.setTargetAtTime(0, end, .12);
        wind.stop(end + .82);
      }};
    },
    switchLand: function () {
      if (!ctx) return;
      var t = now();
      travelImpact(t, 1);
      var air = F("bandpass", 1200, .55), g = G(0);
      air.frequency.exponentialRampToValueAtTime(160, t + 1);
      perc(g, t, .16, .45, 1.12);
      chain(noise("pink", t, 1.32), air, g, B.sfx);
      if (B.under) {
        duckEnd = t;
        B.under.gain.cancelScheduledValues(t);
        B.under.gain.setTargetAtTime(1, t + .18, .37);
      }
    },
    // pull the city ambience deep below the clouds during the trip
    duckAll: function (sec) { duck(sec || 8, 0.09); },
    // dying: a low thud and a long falling tone
    wasted: function () {
      if (!ctx) return; var t = now(), o = O("sawtooth", 220, t), lp = F("lowpass", 900, 1), g = G(0);
      o.frequency.exponentialRampToValueAtTime(55, t + 2.2); lp.frequency.exponentialRampToValueAtTime(200, t + 2.2); g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(0.12, t + 0.05); g.gain.exponentialRampToValueAtTime(0.001, t + 2.6);
      chain(o, lp, g, B.ui); send(g, hall, 0.4); o.start(t); o.stop(t + 2.7);
      var n = noise("brown", t, 0.3), nl = F("lowpass", 300), ng = G(0); perc(ng, t, 0.003, 0.6, 0.25); chain(n, nl, ng, B.ui);
    },
    // a car horn: two detuned squares, quieter with distance
    horn: function (dist, mass) {
      if (!ctx) return; var t = now(), v = 0.07 / (1 + (dist || 0) / 15), lp = F("lowpass", 1800, 1), g = G(0);
      (mass > 1900 ? [311,247] : mass < 1200 ? [494,415] : [415,349]).forEach(function (f) { var o = O("square", f, t); chain(o, lp); o.start(t); o.stop(t + 0.5); });
      chain(lp, g, B.sfx); g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(v, t + 0.02); g.gain.setValueAtTime(v, t + 0.42); g.gain.linearRampToValueAtTime(0, t + 0.48);
    },
    // breaking glass: a shower of bright ticks
    glass: function (v) {
      if (!ctx) return; var t = now(); v = v || 0.6;
      for (var i = 0; i < 14; i++) { var at = t + rnd() * 0.35, n = noise("white", at, 0.03), hp = F("bandpass", 4000 + rnd() * 5000, 6), g = G(0); perc(g, at, 0.0005, 0.12 * v * (1 - i / 16), 0.02 + rnd() * 0.04); chain(n, hp, g, B.sfx); }
    },
    // a burst hydrant: a steady hiss, set by strength and distance
    hiss: function () {
      if (!ctx) return null; var t = now(), n = noise("white", t, 0, true), bp = F("bandpass", 2600, 0.6), g = G(0); chain(n, bp, g, B.loop);
      return { set: function (s, d) { g.gain.setTargetAtTime(0.06 * s / (1 + d / 10), now(), 0.1); }, stop: function () { var t2 = now(); g.gain.setTargetAtTime(0, t2, 0.3); n.stop(t2 + 1.5); } };
    },
    // the city-wide alert: an air-raid siren winding up and down across the whole island, far off and everywhere
    citySiren: function () {
      if (!ctx) return null; var t = now(), a = O("sawtooth", 220, t), b = O("sawtooth", 223, t), lp = F("lowpass", 1400, 0.7), g = G(0);
      var sfxVol = function () { return window.LT_SET ? Math.max(0, Math.min(1, (window.LT_SET.get("sfx") ?? 100) / 100)) : 1; };
      var raid = rec("raid", { dest: lp, gain: vol(5), pitch: 0.6, cutoff: 3200 });
      if (!raid) { chain(a, lp); chain(b, lp); } else lp.frequency.value = 3200; chain(lp, g, out); send(g, street(), 0.9); a.start(t); b.start(t);
      var up = false, wind = function () { up = !up; raid.set(vol(5), up ? 1.05 : 0.62, null, null, up ? 1.5 : 1.9); }, sweepT = raid ? (wind(), setInterval(wind, 3600)) : 0;
      // over everything: the street, the engines and the guns pulled down under it while it's going
      B.sfx.gain.setTargetAtTime(0.5 * sfxVol(), t, 1.5); if (B.btrim) B.btrim.gain.setTargetAtTime(0.4, t, 1.5);
      var lfo = function () { var t2 = now(); for (var k = 0; k < 6; k++) { var s = t2 + k * 7; a.frequency.setTargetAtTime(640, s, 1.6); b.frequency.setTargetAtTime(646, s, 1.6); a.frequency.setTargetAtTime(230, s + 3.6, 1.8); b.frequency.setTargetAtTime(233, s + 3.6, 1.8); } };
      lfo(); var iv = setInterval(lfo, 40000);
      return { set: function (v) { g.gain.setTargetAtTime(0.16 * v * sfxVol(), now(), 0.5); }, stop: function () { clearInterval(iv); clearInterval(sweepT); if (raid) raid.stop(3); var t2 = now(); g.gain.setTargetAtTime(0, t2, 1.2); a.stop(t2 + 5); b.stop(t2 + 5); B.sfx.gain.setTargetAtTime(sfxVol(), t2, 1.2); if (B.btrim) B.btrim.gain.setTargetAtTime(1, t2, 1.2); } };
    },
    // a lock-on beep (the drones), quieter with distance
    beep: function (dist, hi) {
      if (!ctx) return; var t = now(), att = 1 / (1 + Math.max(0, dist || 0) / 35), o = O("square", hi ? 1980 : 1480, t), o2 = O("square", hi ? 2970 : 2220, t), g = G(0), lp = F("lowpass", 5200, 0.7);
      perc(g, t, 0.002, (hi ? 0.34 : 0.26) * att, hi ? 0.09 : 0.07); chain(o, lp); var g2 = G(0.35); chain(o2, g2, lp); chain(lp, g, B.sfx); o.start(t); o2.start(t); o.stop(t + 0.16); o2.stop(t + 0.16);
    },
    // a drone's motors: a whine that climbs as it dives (set by speed and distance)
    whine: function () {
      if (!ctx) return null; var t = now(), o = O("sawtooth", 180, t), o2 = O("square", 361, t), bp = F("bandpass", 900, 1.5), g = G(0); chain(o, bp); chain(o2, bp); chain(bp, g, B.loop); o.start(t); o2.start(t);
      return { set: function (sp, dist) { var t2 = now(), f = 160 + sp * 22; o.frequency.setTargetAtTime(f, t2, 0.08); o2.frequency.setTargetAtTime(f * 2.01, t2, 0.08); bp.frequency.setTargetAtTime(600 + sp * 40, t2, 0.1); g.gain.setTargetAtTime(0.06 / (1 + dist / 18), t2, 0.1); },
        stop: function () { var t2 = now(); g.gain.setTargetAtTime(0, t2, 0.05); o.stop(t2 + 0.4); o2.stop(t2 + 0.4); } };
    },
    // A passing driver's panic stop. A brief rubber chirp over a broader
    // scrub, with more spray and less squeal as the road gets wetter.
    brakeSkid: function (speed, distance, pan, wet) {
      if (!ctx) return;
      var t = now(), k = Math.min(1, speed / 19), dur = .18 + k*.28;
      var bus = P(Math.max(-.95, Math.min(.95, pan)));
      var gain = (.38 + k*.62) / (1 + distance/9);
      var band = F("bandpass", 1060 + rnd()*180, 8), chirp = G(0), wash = G(0);
      band.frequency.exponentialRampToValueAtTime(1740 + 180*k, t+.048);
      band.frequency.exponentialRampToValueAtTime(730 + rnd()*90, t+dur);
      perc(chirp,t,.035,gain*.39*(1-.72*wet),dur-.04);
      perc(wash,t,.018,gain*(.09+.09*wet),dur+.05);
      chain(noise("white",t,dur),band,chirp,bus);
      chain(noise("white",t,dur+.09),F("bandpass",630+1450*wet,.75),wash,bus);
      bus.connect(B.sfx);
    },
    // tyres letting go: a squeal (narrow noise, a little wobble), set by how much they're sliding
    skid: function () {
      if (!ctx) return null; var t = now(), n = noise("white", t, 0, true), bp = F("bandpass", 1300, 7), bp2 = F("bandpass", 1300, 3), g = G(0); chain(n, bp, bp2, g, B.loop);
      return { set: function (s) {
          s = Number.isFinite(s) ? Math.max(0, Math.min(1, s)) : 0;
          var t2 = now();
          g.gain.setTargetAtTime(0.16 * s * s, t2, 0.06);
          bp.frequency.setTargetAtTime(1150 + 500 * s + Math.sin(t2 * 23) * 40, t2, 0.08);
        },
        stop: function () { var t2 = now(); g.gain.setTargetAtTime(0, t2, 0.08); n.stop(t2 + 0.6); } };
    },
    // a car door: the latch and the thud
    door: function () {
      if (!ctx) return; var t = now();
      var n = noise("brown", t, 0.2), lp = F("lowpass", 500), g = G(0); perc(g, t + 0.02, 0.003, 0.5, 0.12); chain(n, lp, g, B.sfx);
      var k = noise("white", t, 0.04), kb = F("bandpass", 2400, 2), kg = G(0); perc(kg, t, 0.0005, 0.2, 0.02); chain(k, kb, kg, B.sfx);
    },
    crash: function (v) {
      if (!ctx) return; var t = now(); v = v || 0.5;
      var n = noise("white", t, 0.5), bp = F("bandpass", 900, 0.6), g = G(0); perc(g, t, 0.002, 0.7 * v, 0.25); chain(n, bp, g, B.sfx); send(g, street(), 0.3);
      var o = O("sine", 70, t), og = G(0); o.frequency.exponentialRampToValueAtTime(35, t + 0.3); perc(og, t, 0.003, 0.8 * v, 0.2); chain(o, og, B.sfx); o.start(t); o.stop(t + 0.5);
      for (var i = 0; i < 5; i++) { var c = noise("white", t + 0.05 + rnd() * 0.25, 0.04), cb = F("highpass", 3000 + rnd() * 3000), cg = G(0); perc(cg, t + 0.05 + rnd() * 0.25, 0.0005, 0.12 * v, 0.03); chain(c, cb, cg, B.sfx); }
    },
    // the engine: a low saw and a square an octave down through a filter that opens with the revs
    engine: function () {
      if (!ctx) return null; var t = now(), a = O("sawtooth", 40, t), b = O("square", 20, t), lp = F("lowpass", 300, 2), g = G(0), sub = G(0.5);
      chain(a, lp); chain(b, sub, lp); chain(lp, g, B.loop); a.start(t); b.start(t); g.gain.linearRampToValueAtTime(0.06, t + 0.3);
      var rev = 0, last=t, tyres=noise("white",t,0,true), road=F("bandpass",540,.56), roll=G(0);
      chain(tyres,road,roll,B.loop);
      return {
        set: function (speed, thr, velocity, surface, wet) {
          speed = Number.isFinite(speed) ? Math.max(0, Math.min(1, speed)) : 0;
          velocity = Number.isFinite(velocity) ? Math.max(0, velocity) : 0;
          wet = Number.isFinite(wet) ? Math.max(0, Math.min(1, wet)) : 0;
          var t2 = now(); rev += ((0.12 + speed * 0.75 + (thr > 0 ? 0.15 : 0)) - rev) * (1-Math.exp(-8*(t2-last)));
          last=t2;
          var loose=surface==="sand" || surface==="grass", rate=Math.min(1,(velocity||0)/31);
          road.frequency.setTargetAtTime((loose?220:460)+rate*390+950*(wet||0),t2,.11);
          roll.gain.setTargetAtTime(rate*((loose ? .105 : .047)+(wet||0)*.046),t2,.09);
          var f = 34 + rev * 120; a.frequency.setTargetAtTime(f, t2, 0.05); b.frequency.setTargetAtTime(f / 2, t2, 0.05);
          lp.frequency.setTargetAtTime(250 + rev * 1600, t2, 0.08); g.gain.setTargetAtTime(0.05 + rev * 0.06, t2, 0.1);
        },
        stop: function () { var t2 = now(); g.gain.setTargetAtTime(0, t2, 0.08); a.stop(t2 + 0.5); b.stop(t2 + 0.5); roll.gain.setTargetAtTime(0,t2,.08); tyres.stop(t2+.5); }
      };
    },
    dry: function () {
      if (!ctx) return; var t = now();
      var n = noise("white", t, 0.03), bp = F("bandpass", 2900, 3), g = G(0); perc(g, t, 0.0005, 0.3, 0.014); chain(n, bp, g, B.sfx);
      var o = O("triangle", 1700, t), og = G(0); perc(og, t, 0.0005, 0.04, 0.02); chain(o, og, B.sfx); o.start(t); o.stop(t + 0.05);
    },
    // magazine out, magazine in, slide forward: lined up with the 1.4 s reload
    reload: function () {
      if (!ctx) return; var t = now();
      var click = function (at, f, a, dec) { var n = noise("white", at, 0.05), bp = F("bandpass", f, 2.2), g = G(0); perc(g, at, 0.0005, a, dec); chain(n, bp, g, B.sfx); };
      click(t + 0.05, 2600, 0.18, 0.02);
      var s = noise("white", t + 0.1, 0.18), sb = F("bandpass", 1400, 1.5), sg = G(0); sb.frequency.linearRampToValueAtTime(2400, t + 0.26);
      sg.gain.setValueAtTime(0, t + 0.1); sg.gain.linearRampToValueAtTime(0.05, t + 0.15); sg.gain.linearRampToValueAtTime(0, t + 0.28); chain(s, sb, sg, B.sfx);
      click(t + 0.62, 900, 0.3, 0.04); click(t + 0.63, 3200, 0.2, 0.02);
      click(t + 1.02, 2100, 0.22, 0.03); click(t + 1.12, 3400, 0.3, 0.03);
    },
    draw: function () {
      if (!ctx) return; var t = now();
      var n = noise("pink", t, 0.25), bp = F("bandpass", 1200, 0.8), g = G(0); g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(0.05, t + 0.08); g.gain.linearRampToValueAtTime(0, t + 0.22); chain(n, bp, g, B.sfx);
      var k = noise("white", t + 0.2, 0.03), kb = F("bandpass", 3000, 2), kg = G(0); perc(kg, t + 0.2, 0.0005, 0.15, 0.02); chain(k, kb, kg, B.sfx);
    },
    // brass on the pavement: two inharmonic rings
    shell: function (v, pan, kind) {
      if (!ctx) return; var t = now(), p = P(pan || 0); p.connect(B.sfx); v = v || 1;
      if (kind === "hull") {   // a plastic hull: a hollow tock, no ring
        var n = noise("white", t, 0.05), bp = F("bandpass", 1300, 2.2), g = G(0); perc(g, t, 0.0008, 0.16 * v, 0.03); chain(n, bp, g, p);
        var o = O("sine", 620, t), og = G(0); perc(og, t, 0.001, 0.04 * v, 0.05); chain(o, og, p); o.start(t); o.stop(t + 0.1); return;
      }
      [4180, 6290, 9120].forEach(function (f, i) { var o = O("sine", f * (0.97 + rnd() * 0.06), t), g = G(0); perc(g, t, 0.0008, [0.045, 0.03, 0.012][i] * v, [0.14, 0.09, 0.05][i]); chain(o, g, p); o.start(t); o.stop(t + 0.25); });
    },
    // a round landing: in someone, on stone, or in sand
    impact: function (kind, dist, pan) {
      if (!ctx) return; var t = now(), v = 1 / (1 + (dist || 0) / 10), p = P(pan || 0); p.connect(B.sfx);
      if (kind === "flesh") {
        var n = noise("brown", t, 0.1), lp = F("lowpass", 700), g = G(0); perc(g, t, 0.002, 0.5 * v, 0.07); chain(n, lp, g, p);
        var o = O("sine", 95, t), og = G(0); perc(og, t, 0.002, 0.25 * v, 0.06); chain(o, og, p); o.start(t); o.stop(t + 0.15);
      } else if (kind === "sand") {
        var s = noise("pink", t, 0.12), sl = F("lowpass", 1500), sg = G(0); perc(sg, t, 0.002, 0.16 * v, 0.08); chain(s, sl, sg, p);
      } else {
        var h = noise("white", t, 0.06), hh = F("highpass", 2200), hg = G(0); perc(hg, t, 0.0006, 0.22 * v, 0.03); chain(h, hh, hg, p); send(hg, street(), 0.2);
        if (rnd() < 0.3) { var w = O("sine", 2600 + rnd() * 900, t), wg = G(0); w.frequency.exponentialRampToValueAtTime(1300, t + 0.3); perc(wg, t, 0.01, 0.025 * v, 0.25); chain(w, wg, p); w.start(t); w.stop(t + 0.4); }
      }
    },
    // short air movement for menu transitions
    whoosh: function (t, dur, from, to) {
      if (!ctx) return;
      t = t === undefined ? now() : t; dur = dur || 0.6;
      var n = noise("white", t, dur), bp = F("bandpass", 500, 1.4), g = G(0), p = P(from || -0.4);
      bp.frequency.setValueAtTime(500, t); bp.frequency.exponentialRampToValueAtTime(2400, t + dur * 0.5); bp.frequency.exponentialRampToValueAtTime(700, t + dur);
      g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(0.06, t + dur * 0.45); g.gain.linearRampToValueAtTime(0, t + dur);
      p.pan.linearRampToValueAtTime(to === undefined ? 0.4 : to, t + dur);
      chain(n, bp, g, p, B.ui);
    },
    // visceral blade slice + bone crunch for gore/dismemberment
    chop: function (heavy, dist) {
      if (!ctx) return; var t = now(), v = 1 / (1 + (dist || 0) / 10);
      // wet flesh tear
      var n = noise("pink", t, heavy ? 0.24 : 0.14), bp = F("bandpass", heavy ? 950 : 1400, 1.3), g = G(0);
      bp.frequency.exponentialRampToValueAtTime(heavy ? 320 : 520, t + (heavy ? 0.22 : 0.12));
      perc(g, t, 0.003, (heavy ? 0.42 : 0.26) * v, heavy ? 0.16 : 0.09);
      chain(n, bp, g, B.sfx); send(g, street(), 0.22);
      // heavy bone snap & low visceral thud
      var th = O("triangle", heavy ? 115 : 145, t), tg = G(0);
      th.frequency.exponentialRampToValueAtTime(34, t + (heavy ? 0.16 : 0.09));
      perc(tg, t, 0.002, (heavy ? 0.36 : 0.2) * v, heavy ? 0.13 : 0.07);
      chain(th, tg, B.sfx); th.start(t); th.stop(t + 0.22);
      if (heavy) {
        var cr = noise("white", t + 0.012, 0.08), hp = F("bandpass", 2600, 3.2), cg = G(0);
        perc(cg, t + 0.012, 0.001, 0.28 * v, 0.045);
        chain(cr, hp, cg, B.sfx);
        var cr2 = noise("white", t + 0.045, 0.07), hp2 = F("bandpass", 1850, 2.8), cg2 = G(0);
        perc(cg2, t + 0.045, 0.001, 0.2 * v, 0.04);
        chain(cr2, hp2, cg2, B.sfx);
      }
    },
    // heavy car trunk lid thud + latch click
    trunk: function () {
      if (!ctx) return; var t = now();
      var o = O("sine", 92, t), g = G(0); o.frequency.exponentialRampToValueAtTime(32, t + 0.16);
      perc(g, t, 0.004, 0.32, 0.14); chain(o, g, B.sfx); o.start(t); o.stop(t + 0.2);
      var n = noise("brown", t, 0.14), lp = F("lowpass", 420), ng = G(0); perc(ng, t, 0.003, 0.24, 0.1); chain(n, lp, ng, B.sfx);
      var cl = noise("white", t + 0.04, 0.04), bp = F("bandpass", 2200, 3), cg = G(0); perc(cg, t + 0.04, 0.001, 0.14, 0.025); chain(cl, bp, cg, B.sfx);
    },
    // mental state / honor audio: calm harmonic on gain; escalating dissonant horror & violin screeches on severe dings
    mental: function (delta, severity, score) {
      if (!ctx) return;
      var t = now(), sev = Math.max(0, Math.min(4, severity || 0));
      var dread = Math.max(0, Math.min(1, -(score || 0) / 100)); // deeper insanity amplifies the horror
      if (delta > 0) {
        // subtle, warm, grounding harmonic fifth
        rhodes(69, t, 0.55, 0.14, B.ui, -0.15);
        rhodes(76, t + 0.08, 0.7, 0.12, B.ui, 0.15);
        var air = noise("pink", t, 0.5), bp = F("bandpass", 1200, 2.2), ag = G(0);
        ag.gain.setValueAtTime(0.0001, t); ag.gain.linearRampToValueAtTime(0.025, t + 0.12); ag.gain.exponentialRampToValueAtTime(0.0001, t + 0.5);
        chain(air, bp, ag, B.ui);
        return;
      }
      // negative ding: scale horror with severity (1 = mild, 2 = moderate, 3 = severe violin screech, 4 = extreme shriek)
      if (sev >= 4) duck(1.6, 0.45);
      // 1. dark sub-bass drop / dread pulse
      var subDur = 0.65 + sev * 0.32;
      var sub = O("sine", 62 - sev * 5, t), sg = G(0);
      sub.frequency.exponentialRampToValueAtTime(26, t + subDur);
      sg.gain.setValueAtTime(0.0001, t); sg.gain.linearRampToValueAtTime(0.16 + sev * 0.055 + dread * 0.06, t + 0.025);
      sg.gain.exponentialRampToValueAtTime(0.0001, t + subDur);
      chain(sub, sg, B.sfx); sub.start(t); sub.stop(t + subDur + 0.05);

      // 2. low dissonant bowed cello/bass cluster (mild..extreme)
      var lowNotes = sev >= 2 ? [110, 116.54, 155.56] : [110, 116.54];
      lowNotes.forEach(function (f, idx) {
        var o = O("sawtooth", f * (1 + (rnd() - 0.5) * 0.012), t), lp = F("lowpass", 480 + sev * 260, 2.0), g = G(0), p = P((idx - 1) * 0.35);
        var d = 0.55 + sev * 0.28;
        o.frequency.linearRampToValueAtTime(f * (idx % 2 ? 0.96 : 1.03), t + d);
        g.gain.setValueAtTime(0.0001, t); g.gain.linearRampToValueAtTime((0.055 + sev * 0.018) * (1 + dread * 0.35), t + 0.08);
        g.gain.exponentialRampToValueAtTime(0.0001, t + d);
        chain(o, lp, g, p, B.sfx); send(g, hall, 0.35);
        o.start(t); o.stop(t + d + 0.05);
      });

      // 3. severe & extreme acts: bowed violin horror screech
      if (sev >= 3) {
        sfx.violinScreech(sev >= 4 ? "shriek" : "stalk", (sev >= 4 ? 0.82 : 0.56) * (0.85 + dread * 0.35), (rnd() - 0.5) * 0.6);
      }
      // 4. extreme or deeply fractured mind: haunting heartbeat double-thud tail
      if (sev >= 4) {
        [0.42, 0.68].forEach(function (off, i) {
          var hb = O("sine", i ? 48 : 56, t + off), hbg = G(0);
          hb.frequency.exponentialRampToValueAtTime(28, t + off + 0.22);
          perc(hbg, t + off, 0.008, (i ? 0.22 : 0.28) * (0.7 + dread * 0.5), 0.18);
          chain(hb, hbg, B.sfx); hb.start(t + off); hb.stop(t + off + 0.26);
        });
      }
    },
    // Cinema-grade horror violin screeches:
    // style: "psycho" (staccato stabbing cluster), "shriek" (sustained Penderecki glissando),
    //        "stalk" (sharp dissonant peek sting), "climax" (explosive catch/apparition scream)
    violinScreech: function (style, intensity, pan) {
      if (!ctx) return;
      var t = now(), mode = style || "shriek";
      var k = Math.max(0.2, Math.min(1.25, intensity === undefined ? 0.85 : intensity));
      var basePan = Math.max(-0.92, Math.min(0.92, pan || 0));
      var satCurve = SAT4 || (SAT4 = sat(3.2));

      var bowVoice = function (t0, dur, f0, f1, amp, pv, opt) {
        opt = opt || {};
        var o1 = O("sawtooth", f0 * 0.986, t0);
        var o2 = O("sawtooth", f0 * 1.0075, t0);
        o1.frequency.linearRampToValueAtTime(f0, t0 + 0.018);
        o2.frequency.linearRampToValueAtTime(f0 * 1.007, t0 + 0.018);
        if (opt.midF) {
          o1.frequency.exponentialRampToValueAtTime(opt.midF, t0 + dur * 0.42);
          o2.frequency.exponentialRampToValueAtTime(opt.midF * 1.009, t0 + dur * 0.42);
        }
        o1.frequency.exponentialRampToValueAtTime(Math.max(80, f1), t0 + dur);
        o2.frequency.exponentialRampToValueAtTime(Math.max(80, f1 * 1.008), t0 + dur);

        // Aggressive bow-pressure vibrato / microtonal scrape
        var vib = O("sine", opt.vibRate || (15 + rnd() * 9), t0);
        var vg = G(opt.vibDepth || (18 + k * 24));
        vib.connect(vg); vg.connect(o1.frequency); vg.connect(o2.frequency);

        var mix = G(0.55);
        o1.connect(mix); o2.connect(mix);
        var sh = ctx.createWaveShaper(); sh.curve = satCurve;
        mix.connect(sh);

        // Dual violin body + sul ponticello bridge screech formants
        var bridgeF = opt.bridge || (2550 + rnd() * 650);
        var hp = F("highpass", opt.hp || 760, 0.7);
        var bridge = F("bandpass", bridgeF, opt.q || 4.0);
        if (opt.bridgeEnd) bridge.frequency.exponentialRampToValueAtTime(opt.bridgeEnd, t0 + dur);
        var body = F("bandpass", 540 + rnd() * 90, 2.0);
        var bodyG = G(0.24), bridgeG = G(1.0);
        var sum = G(1);

        sh.connect(hp);
        hp.connect(bridge); bridge.connect(bridgeG); bridgeG.connect(sum);
        sh.connect(body); body.connect(bodyG); bodyG.connect(sum);

        // Optional frantic bow tremolo modulation
        var trem = null, tremG = null;
        if (opt.tremRate) {
          var am = G(0.76);
          trem = O("sine", opt.tremRate, t0);
          tremG = G(0.24);
          trem.connect(tremG); tremG.connect(am.gain);
          sum.connect(am);
          sum = am;
        }

        var g = G(0), p = P(Math.max(-0.95, Math.min(0.95, pv)));
        var atk = opt.atk || 0.022;
        var peak = amp * k;
        g.gain.setValueAtTime(0.0001, t0);
        g.gain.linearRampToValueAtTime(peak, t0 + atk);
        if (opt.hold) g.gain.linearRampToValueAtTime(peak * opt.hold, t0 + dur * 0.55);
        g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);

        chain(sum, g, p, B.sfx);
        send(g, hall, opt.rev || 0.54);

        // Horsehair rosin bow-bite transient at attack
        var biteDur = Math.min(dur, opt.biteDur || 0.14);
        var bn = noise("white", t0, biteDur + 0.02);
        var bbp = F("bandpass", opt.biteF || (3400 + rnd() * 900), 4.8);
        var bg = G(0);
        bg.gain.setValueAtTime(0.0001, t0);
        bg.gain.linearRampToValueAtTime(peak * (opt.biteAmp || 0.65), t0 + 0.008);
        bg.gain.exponentialRampToValueAtTime(0.0001, t0 + biteDur);
        chain(bn, bbp, bg, p);

        o1.start(t0); o1.stop(t0 + dur + 0.05);
        o2.start(t0); o2.stop(t0 + dur + 0.05);
        vib.start(t0); vib.stop(t0 + dur + 0.05);
        if (trem) { trem.start(t0); trem.stop(t0 + dur + 0.05); }
      };

      var subDrop = function (t0, f0, f1, dur, amp) {
        var s = O("sine", f0, t0), sg = G(0);
        s.frequency.exponentialRampToValueAtTime(Math.max(20, f1), t0 + dur);
        sg.gain.setValueAtTime(0.0001, t0);
        sg.gain.linearRampToValueAtTime(amp * k, t0 + 0.014);
        sg.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
        chain(s, sg, B.sfx);
        s.start(t0); s.stop(t0 + dur + 0.05);
      };

      if (mode === "psycho") {
        // Bernard Herrmann razor-sharp staccato stabbing shrieks (4 violent down-bows)
        duck(1.2, 0.42);
        var stabs = [0.0, 0.135, 0.27, 0.415];
        var baseNotes = [1244.5, 1318.5, 1396.9]; // Eb6 / E6 / F6 screaming minor-second cluster
        stabs.forEach(function (off, si) {
          var t0 = t + off;
          var dur = si === stabs.length - 1 ? 0.56 : 0.125;
          var rise = 1 + si * 0.025;
          baseNotes.forEach(function (f, ni) {
            bowVoice(t0, dur, f * rise, f * rise * (si === 3 ? 1.07 : 1.02), 0.082, basePan + (ni - 1) * 0.28, {
              atk: 0.008, vibRate: 22, vibDepth: 26, bridge: 2750 + ni * 380, q: 4.4,
              biteDur: 0.06, biteAmp: 0.85, rev: 0.58
            });
          });
          // Piercing harmonic overtone knife edge
          bowVoice(t0, dur * 0.9, 2489 * rise, 2637 * rise, 0.045, basePan, {
            atk: 0.006, hp: 1500, bridge: 3600, q: 5.2, biteDur: 0.05, biteAmp: 0.7, rev: 0.5
          });
        });
        subDrop(t, 64, 26, 0.55, 0.26);
        subDrop(t + 0.415, 58, 22, 0.85, 0.28);
        return;
      }

      if (mode === "stalk") {
        // Sharp dry bow-scrape + eerie dissonant double-stop harmonic when spotting a stalker
        var notes = [
          { f0: 932.3, f1: 987.8, pan: basePan - 0.15, amp: 0.072 },
          { f0: 987.8, f1: 910.0, pan: basePan + 0.15, amp: 0.068 },
          { f0: 1975.5, f1: 2140.0, pan: basePan, amp: 0.038 }
        ];
        notes.forEach(function (n) {
          bowVoice(t, 0.78, n.f0, n.f1, n.amp, n.pan, {
            atk: 0.015, hold: 0.65, vibRate: 17, vibDepth: 16, bridge: 2400, bridgeEnd: 3500, q: 4.5,
            biteDur: 0.12, biteAmp: 0.95, rev: 0.56
          });
        });
        subDrop(t, 52, 28, 0.52, 0.17);
        return;
      }

      if (mode === "climax") {
        // Full-register horror violin scream on catch / close skinned-body reveal
        duck(2.0, 0.24);
        // Low jagged contrabass/cello grind underneath
        [73.4, 77.8, 110.0].forEach(function (f, i) {
          var o = O("sawtooth", f, t), lp = F("lowpass", 620, 2.2), g = G(0), p = P(basePan + (i - 1) * 0.25);
          o.frequency.linearRampToValueAtTime(f * (i === 1 ? 0.92 : 1.05), t + 1.45);
          g.gain.setValueAtTime(0.0001, t); g.gain.linearRampToValueAtTime(0.11 * k, t + 0.03); g.gain.exponentialRampToValueAtTime(0.0001, t + 1.5);
          chain(o, lp, g, p, B.sfx); send(g, hall, 0.45);
          o.start(t); o.stop(t + 1.56);
        });
        // Two violent opening Psycho stabs exploding into a sustained screaming cluster
        [0, 0.11].forEach(function (off) {
          bowVoice(t + off, 0.11, 1396.9, 1480.0, 0.10, basePan - 0.2, { atk: 0.006, bridge: 3100, q: 4.6, biteDur: 0.07, biteAmp: 1.0 });
          bowVoice(t + off, 0.11, 1480.0, 1568.0, 0.095, basePan + 0.2, { atk: 0.006, bridge: 3400, q: 4.8, biteDur: 0.07, biteAmp: 1.0 });
        });
        var screamVoices = [
          { f0: 1396.9, midF: 1864.7, f1: 2349.3, pan: basePan - 0.42, amp: 0.092, delay: 0.18 },
          { f0: 1480.0, midF: 1760.0, f1: 1244.5, pan: basePan + 0.42, amp: 0.088, delay: 0.20 },
          { f0: 2093.0, midF: 2489.0, f1: 2793.8, pan: basePan - 0.18, amp: 0.064, delay: 0.22 },
          { f0: 2217.5, midF: 2093.0, f1: 1864.7, pan: basePan + 0.18, amp: 0.058, delay: 0.22 }
        ];
        screamVoices.forEach(function (sv) {
          bowVoice(t + sv.delay, 1.55, sv.f0, sv.f1, sv.amp, sv.pan, {
            atk: 0.018, hold: 0.72, midF: sv.midF, vibRate: 21 + rnd() * 6, vibDepth: 34,
            tremRate: 23, bridge: 2600, bridgeEnd: 4300, q: 4.8, biteDur: 0.22, biteAmp: 0.9, rev: 0.65
          });
        });
        // Metallic rosin screech rip
        var rip = noise("white", t, 1.3), rbp = F("bandpass", 3900, 5.8), rg = G(0), rp = P(basePan);
        rbp.frequency.exponentialRampToValueAtTime(1750, t + 0.55);
        rbp.frequency.exponentialRampToValueAtTime(4400, t + 1.25);
        rg.gain.setValueAtTime(0.0001, t); rg.gain.linearRampToValueAtTime(0.11 * k, t + 0.02); rg.gain.exponentialRampToValueAtTime(0.0001, t + 1.3);
        chain(rip, rbp, rg, rp, B.sfx); send(rg, hall, 0.55);
        subDrop(t, 68, 22, 1.15, 0.34);
        // Pounding panic heartbeat aftershock
        [0.45, 0.72, 1.12].forEach(function (off, i) {
          subDrop(t + off, i % 2 ? 48 : 58, 26, 0.24, (i === 2 ? 0.22 : 0.28));
        });
        return;
      }

      // Default "shriek": Penderecki / Insidious sustained microtonal bowed glissando screech
      duck(1.5, 0.38);
      var cluster = [
        { f0: 1174.7, midF: 1568.0, f1: 2217.5, delay: 0.00, pan: basePan - 0.45, amp: 0.084 },
        { f0: 1244.5, midF: 1480.0, f1: 2349.3, delay: 0.03, pan: basePan + 0.45, amp: 0.082 },
        { f0: 1318.5, midF: 1108.7, f1: 880.0,  delay: 0.05, pan: basePan - 0.16, amp: 0.072 },
        { f0: 1864.7, midF: 2093.0, f1: 2637.0, delay: 0.02, pan: basePan + 0.16, amp: 0.052 }
      ];
      cluster.forEach(function (vc) {
        bowVoice(t + vc.delay, 1.48, vc.f0, vc.f1, vc.amp, vc.pan, {
          atk: 0.03, hold: 0.68, midF: vc.midF, vibRate: 17 + rnd() * 8, vibDepth: 28,
          tremRate: 19 + rnd() * 5, bridge: 2300, bridgeEnd: 4100, q: 4.5, biteDur: 0.24, biteAmp: 0.85, rev: 0.62
        });
      });
      var sc = noise("white", t, 1.25), sbp = F("bandpass", 3600, 5.6), scg = G(0), scp = P(basePan);
      sbp.frequency.exponentialRampToValueAtTime(1650, t + 0.6);
      sbp.frequency.exponentialRampToValueAtTime(4200, t + 1.2);
      scg.gain.setValueAtTime(0.0001, t); scg.gain.linearRampToValueAtTime(0.095 * k, t + 0.03);
      scg.gain.exponentialRampToValueAtTime(0.0001, t + 1.25);
      chain(sc, sbp, scg, scp, B.sfx); send(scg, hall, 0.5);
      subDrop(t, 60, 24, 0.95, 0.26);
    },
    // Escalating violin tremolo scratch + racing heartbeat during an active stalker/hallucination chase
    violinChasePulse: function (proximity, pan) {
      if (!ctx) return;
      var t = now(), pr = Math.max(0, Math.min(1, proximity || 0.5));
      var pv = Math.max(-0.92, Math.min(0.92, pan || 0));
      var fBase = 740 + pr * 980;
      var dur = 0.26 + (1 - pr) * 0.16;
      var satCurve = SAT2 || (SAT2 = sat(2.2));
      [fBase, fBase * 1.0595].forEach(function (f, i) { // piercing minor second
        var o = O("sawtooth", f, t);
        o.frequency.exponentialRampToValueAtTime(f * (i ? 1.09 : 0.96), t + dur);
        var vib = O("sine", 20 + pr * 10, t), vg = G(14 + pr * 22);
        vib.connect(vg); vg.connect(o.frequency);
        var sh = ctx.createWaveShaper(); sh.curve = satCurve;
        var bp = F("bandpass", 2200 + pr * 1500, 4.2);
        var g = G(0), p = P(pv + (i ? 0.18 : -0.18));
        var peak = (0.042 + pr * 0.055);
        g.gain.setValueAtTime(0.0001, t);
        g.gain.linearRampToValueAtTime(peak, t + 0.014);
        g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
        chain(o, sh, bp, g, p, B.sfx); send(g, hall, 0.45);
        o.start(t); o.stop(t + dur + 0.04); vib.start(t); vib.stop(t + dur + 0.04);
      });
      // Rosin bow scratch
      var rn = noise("white", t, dur * 0.6), rbp = F("bandpass", 3100 + pr * 1200, 4.5), rg = G(0), rp = P(pv);
      perc(rg, t, 0.006, 0.032 + pr * 0.048, dur * 0.55);
      chain(rn, rbp, rg, rp, B.sfx);
      // Panic heartbeat lub-dub underneath
      var hb1 = O("sine", 58 + pr * 10, t), g1 = G(0);
      hb1.frequency.exponentialRampToValueAtTime(28, t + 0.14);
      perc(g1, t, 0.005, 0.16 + pr * 0.16, 0.12);
      chain(hb1, g1, B.sfx); hb1.start(t); hb1.stop(t + 0.17);
      var hb2 = O("sine", 48 + pr * 8, t + 0.16 - pr * 0.04), g2 = G(0);
      hb2.frequency.exponentialRampToValueAtTime(24, t + 0.28);
      perc(g2, t + 0.16 - pr * 0.04, 0.005, 0.12 + pr * 0.13, 0.11);
      chain(hb2, g2, B.sfx); hb2.start(t + 0.16 - pr * 0.04); hb2.stop(t + 0.32);
    },
    // Close ragged wet breathing behind the player's shoulder
    horrorBreath: function (pan, intensity) {
      if (!ctx) return;
      var t = now(), k = Math.max(0.25, Math.min(1.1, intensity || 0.75));
      var p = P(Math.max(-0.95, Math.min(0.95, pan || 0)));
      chain(p, B.sfx); send(p, hall, 0.24);
      // Trembling sharp inhale then raspy wet exhale
      var phase = function (t0, dur, f1, f2, amp) {
        var n = noise("pink", t0, dur + 0.06);
        var b1 = F("bandpass", f1, 3.4);
        var b2 = F("bandpass", f2, 4.8);
        var g = G(0), g2 = G(0.48);
        g.gain.setValueAtTime(0.0001, t0);
        g.gain.linearRampToValueAtTime(amp * k, t0 + dur * 0.35);
        g.gain.linearRampToValueAtTime(amp * k * 0.72, t0 + dur * 0.72);
        g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
        n.connect(b1); b1.connect(g);
        n.connect(b2); b2.connect(g2); g2.connect(g);
        g.connect(p);
      };
      phase(t, 0.52, 640, 1850, 0.085);
      phase(t + 0.62, 0.88, 520, 1480, 0.095);
    },
    // Wet arterial drip / flesh squelch near a skinned body hallucination
    wetDrip: function (pan, vol) {
      if (!ctx) return;
      var t = now(), v = Math.max(0.15, Math.min(1, vol || 0.55));
      var p = P(Math.max(-0.9, Math.min(0.9, pan || 0)));
      chain(p, B.sfx); send(p, hall, 0.42);
      var o = O("sine", 320 + rnd() * 140, t), g = G(0);
      o.frequency.exponentialRampToValueAtTime(860 + rnd() * 260, t + 0.048);
      perc(g, t, 0.002, 0.055 * v, 0.045);
      chain(o, g, p); o.start(t); o.stop(t + 0.065);
      var n = noise("white", t, 0.065), bp = F("bandpass", 1350 + rnd() * 500, 3.2), ng = G(0);
      perc(ng, t, 0.003, 0.052 * v, 0.055);
      chain(n, bp, ng, p);
    },
    // "pssst": someone right by one ear trying to get your attention. A lip pop, then a hiss, dry and close with a little room behind it
    psst: function (pan, vol, twice) {
      if (!ctx) return; var t = now(), v = vol || 0.6, p = P(Math.max(-0.95, Math.min(0.95, pan || 0)));
      chain(p, B.sfx); send(p, hall, 0.22);
      var one = function (t0, k) {
        var pp = noise("white", t0, 0.03), pb = F("bandpass", 900, 1.2), pg = G(0); perc(pg, t0, 0.001, 0.05 * v * k, 0.018); chain(pp, pb, pg, p);
        var d = 0.42 + rnd() * 0.22, s = noise("white", t0 + 0.035, d + 0.1), hp = F("highpass", 3600), bp = F("bandpass", 5600 + rnd() * 900, 1.4), sg = G(0);
        sg.gain.setValueAtTime(0.0001, t0 + 0.035); sg.gain.linearRampToValueAtTime(0.07 * v * k, t0 + 0.09);
        sg.gain.linearRampToValueAtTime(0.05 * v * k, t0 + 0.035 + d * 0.7); sg.gain.exponentialRampToValueAtTime(0.0001, t0 + 0.035 + d);
        chain(s, hp, bp, sg, p);
      };
      one(t, 1); if (twice) one(t + 0.95 + rnd() * 0.3, 0.8);
    },
    // a footstep that isn't yours: muffled, a few metres behind, with the street around it
    ghostStep: function (vol, pan) {
      if (!ctx) return; var t = now(), v = vol || 0.4, p = P(Math.max(-0.9, Math.min(0.9, pan || 0)));
      chain(p, B.sfx); send(p, hall, 0.35);
      var n = noise("white", t, 0.09), hp = F("highpass", 120), lp = F("lowpass", 760, 0.7), g = G(0);
      perc(g, t, 0.003, 0.085 * v, 0.07); chain(n, hp, lp, g, p);
      var o = O("sine", 78, t), og = G(0); perc(og, t, 0.003, 0.06 * v, 0.06); chain(o, og, p); o.start(t); o.stop(t + 0.12);
    },
    // slow dread: a low swell you feel more than hear, when you notice something you shouldn't
    dreadSwell: function (k) {
      if (!ctx) return; var t = now(), a = Math.max(0.2, Math.min(1, k || 0.5)), d = 4.2;
      var s = O("sine", 41, t), sg = G(0); s.frequency.linearRampToValueAtTime(36, t + d);
      sg.gain.setValueAtTime(0.0001, t); sg.gain.linearRampToValueAtTime(0.12 * a, t + d * 0.55); sg.gain.exponentialRampToValueAtTime(0.0001, t + d);
      chain(s, sg, B.sfx); s.start(t); s.stop(t + d + 0.05);
      var n = noise("brown", t, d), lp = F("lowpass", 180, 0.8), ng = G(0);
      ng.gain.setValueAtTime(0.0001, t); ng.gain.linearRampToValueAtTime(0.09 * a, t + d * 0.6); ng.gain.exponentialRampToValueAtTime(0.0001, t + d);
      chain(n, lp, ng, B.sfx);
      [233.1, 246.9].forEach(function (f, i) {   // two cold tones a semitone apart, barely there
        var o = O("triangle", f, t + 0.6), g = G(0), pp = P(i ? 0.4 : -0.4);
        g.gain.setValueAtTime(0.0001, t + 0.6); g.gain.linearRampToValueAtTime(0.012 * a, t + 2.4); g.gain.exponentialRampToValueAtTime(0.0001, t + d);
        chain(o, g, pp, B.sfx); send(g, hall, 0.6); o.start(t + 0.6); o.stop(t + d + 0.05);
      });
    },
    // eerie sting when a 3D hallucination figure glitches and vanishes as you look at it
    hallucinationSting: function (intensity, pan) {
      if (!ctx) return;
      var t = now(), k = Math.max(0.25, Math.min(1, intensity || 0.6)), p = P(Math.max(-0.9, Math.min(0.9, pan || 0)));
      // Reverse-feel breath swell + high glassy scrape
      var n = noise("pink", t, 0.42), bp = F("bandpass", 1900, 4.2), ng = G(0);
      bp.frequency.exponentialRampToValueAtTime(3400, t + 0.28);
      ng.gain.setValueAtTime(0.0001, t);
      ng.gain.exponentialRampToValueAtTime(0.08 * k, t + 0.24);
      ng.gain.exponentialRampToValueAtTime(0.0001, t + 0.42);
      chain(n, bp, ng, p, B.sfx); send(ng, hall, 0.6);
      // Thin dissonant harmonic bow flicker
      [1318.5, 1396.9].forEach(function (f, i) {
        var o = O("sawtooth", f, t), fbp = F("bandpass", 2400, 4.5), og = G(0);
        o.frequency.exponentialRampToValueAtTime(f * (i ? 0.91 : 1.07), t + 0.48);
        og.gain.setValueAtTime(0.0001, t);
        og.gain.linearRampToValueAtTime(0.038 * k, t + 0.04);
        og.gain.exponentialRampToValueAtTime(0.0001, t + 0.48);
        chain(o, fbp, og, p, B.sfx); send(og, hall, 0.68);
        o.start(t); o.stop(t + 0.52);
      });
      // Soft sub drop
      var s = O("sine", 54, t), sg = G(0);
      s.frequency.exponentialRampToValueAtTime(27, t + 0.36);
      perc(sg, t, 0.01, 0.14 * k, 0.34);
      chain(s, sg, B.sfx); s.start(t); s.stop(t + 0.4);
    }
  };

  // A spring-loaded dial. The second contact lands as the switch seats.
  var lastDetent = -1;
  function detent(t, pitch, level) {
    var click = noise("white", t, .025), g = G(0);
    perc(g,t,.001,.18*level,.018);
    chain(click,F("bandpass",pitch*6,1.6),g,B.ui);
    var shell = O("triangle",pitch,t), body = G(0);
    shell.frequency.exponentialRampToValueAtTime(pitch*.56,t+.032);
    perc(body,t,.001,.085*level,.048);
    chain(shell,body,B.ui);
    shell.start(t); shell.stop(t+.07);
  }
  var ui = {
    move: function () {
      if (!ctx || now()-lastDetent < .034) return;
      lastDetent = now();
      detent(lastDetent,530,1);
      detent(lastDetent+.016,380,.42);
    },
    tab: function () {
      if (!ctx) return;
      var t = now();
      detent(t,355,1); detent(t+.042,510,.68);
    },
    select: function () {
      if (!ctx) return;
      var t = now();
      detent(t,285,1.2);
      rhodes(62,t+.012,.35,.24,B.ui,-.08);
      rhodes(69,t+.064,.27,.43,B.ui,.08);
    },
    back: function () {
      if (!ctx) return;
      var t = now();
      detent(t,415,.8);
      rhodes(57,t+.025,.31,.21,B.ui,0);
    },
    error: function () {
      if (!ctx) return; var t = now();
      // descending two-tone low buzzer + sub thud
      [[196, 0, 0.16], [146.8, 0.13, 0.32]].forEach(function (q) {
        var t0 = t + q[1], d = q[2];
        var o1 = O("sawtooth", q[0], t0), o2 = O("triangle", q[0] * 0.5, t0), lp = F("lowpass", 920, 1.4), g = G(0);
        g.gain.setValueAtTime(0.0001, t0); g.gain.linearRampToValueAtTime(0.24, t0 + 0.012);
        g.gain.exponentialRampToValueAtTime(0.0001, t0 + d);
        chain(o1, lp, g, B.ui); chain(o2, lp);
        o1.start(t0); o1.stop(t0 + d + 0.03); o2.start(t0); o2.stop(t0 + d + 0.03);
      });
      var n = noise("white", t, 0.045), bp = F("bandpass", 1800, 1.8), ng = G(0);
      perc(ng, t, 0.002, 0.12, 0.035); chain(n, bp, ng, B.ui);
    }
  };

  /* ---------------- cue sheets ---------------- */
  function cueIntro(T, bake) {
    sfx.air(T + C.tone, C.dark - C.tone);
    sfx.suck(T + C.rise, C.slam - C.rise);
    sfx.slam(T + C.slam);
    sfx.glint(T + C.sheen, 1.15);
    sfx.blink(T + C.blink1, 190, 86, 1); sfx.blink(T + C.blink2, 150, 93, 0.8);   // D6, then A6
    sfx.release(T + C.fade, C.dark - C.fade);
    ambStart(T + C.cover - 0.05);
    musicStart(T + C.musicStart, "intro");
    sfx.riser(T + C.riser, C.hit - C.riser);
    if (bake) { musicStop(T + C.hit); return; }   // the baked file stops at the drop; the title loop takes over
    musicSection("drop", T + C.hit);
    sfx.hit(T + C.hit);
  }
  function cutSeq(t) {
    var old = B.seq; old.gain.setTargetAtTime(0, t, 0.03);
    setTimeout(function () { old.disconnect(); }, 500);
    B.seq = G(1); B.seq.connect(B.sfx);
  }
  function cueSkip() {
    if (!ctx) return; var t = now() + 0.03;
    cutSeq(t);
    if (!(M.on && sectionAt(t) !== "intro")) musicStart(t, "drop");
    else { M.secs = [{ t: t, name: "drop" }]; B.tone.frequency.cancelScheduledValues(t); B.tone.frequency.setTargetAtTime(17000, t, 0.02); }
    ambStart(t);
    sfx.hit(t, B.sfx);
  }
  var bedLevel = 1;
  function bed(v, tc) { if (!ctx) return; var t = now(); bedLevel = v; B.bed.gain.cancelScheduledValues(t); B.bed.gain.setTargetAtTime(v, t, tc || 0.3); }
  var PAUSE = { src: null, want: false };
  function pauseMusicStart(delay) {
    if (!ctx || !BAKE.pause || PAUSE.src || !PAUSE.want) return;
    var t0 = now() + (delay !== undefined ? delay : 0.38);
    PAUSE.src = playBaked("pause", t0, 0, true, B.pause);
    B.pause.gain.cancelScheduledValues(t0);
    B.pause.gain.setValueAtTime(0, t0);
    // Slowly fade in the pause theme after all world audio has faded to silence
    B.pause.gain.linearRampToValueAtTime(0.85, t0 + 3.6);
  }
  function pauseMix(on) {
    PAUSE.want = !!on;
    paused = !!on;
    if (!ctx) return;
    var t = now();
    if (on) {
      // Fade out ALL world audio (SFX, ambience, engines, sirens, TTS, screams, in-world music) right where it is
      if (B.world) { B.world.gain.cancelScheduledValues(t); B.world.gain.setValueAtTime(B.world.gain.value, t); B.world.gain.linearRampToValueAtTime(0, t + 0.24); }
      if (B.wmus)  { B.wmus.gain.cancelScheduledValues(t);  B.wmus.gain.setValueAtTime(B.wmus.gain.value, t);   B.wmus.gain.linearRampToValueAtTime(0, t + 0.24); }
      if (B.cine)  { B.cine.gain.cancelScheduledValues(t);  B.cine.gain.setValueAtTime(B.cine.gain.value, t);   B.cine.gain.linearRampToValueAtTime(0, t + 0.24); }

      // Snapshot active TTS speech position so it pauses right where it is and resumes cleanly on unpause
      pausedSpeech = null;
      if (activeSpeech && t < activeSpeech.endAt && activeSpeech.buf) {
        var elapsed = Math.max(0, (t - activeSpeech.startAt) * (activeSpeech.rate || 1));
        var nextOff = (activeSpeech.offset || 0) + elapsed;
        if (nextOff < activeSpeech.buf.duration - 0.15) {
          pausedSpeech = {
            buf: activeSpeech.buf,
            offset: nextOff,
            gain: activeSpeech.gain,
            dist: activeSpeech.dist,
            pan: activeSpeech.pan,
            opt: Object.assign({}, activeSpeech.opt || {}, { offset: nextOff })
          };
        }
      }
      // Stop all active TTS & scream sources cleanly right after the 0.24s world fade-out
      for (var i = 0; i < voices.length; i++) {
        try { voices[i].src.onended = null; voices[i].src.stop(t + 0.25); } catch (_) {}
      }
      voices = []; activeSpeech = null; activeScreams = []; paUntil = 0;
      if (sfx.stopHospitalPa) sfx.stopHospitalPa();

      // After world audio finishes fading out, slowly fade in pause.mp3
      pauseMusicStart(0.38);
    } else {
      // Fade out pause music cleanly
      if (PAUSE.src) {
        var s = PAUSE.src; PAUSE.src = null;
        B.pause.gain.cancelScheduledValues(t);
        B.pause.gain.setValueAtTime(B.pause.gain.value, t);
        B.pause.gain.linearRampToValueAtTime(0, t + 0.32);
        try { s.stop(t + 0.36); } catch (_) {}
      }
      // Restore world audio smoothly
      if (B.world) { B.world.gain.cancelScheduledValues(t); B.world.gain.setValueAtTime(B.world.gain.value, t); B.world.gain.linearRampToValueAtTime(1, t + 0.35); }
      if (B.wmus)  { B.wmus.gain.cancelScheduledValues(t);  B.wmus.gain.setValueAtTime(B.wmus.gain.value, t);   B.wmus.gain.linearRampToValueAtTime(1, t + 0.35); }
      if (B.cine)  { B.cine.gain.cancelScheduledValues(t);  B.cine.gain.setValueAtTime(B.cine.gain.value, t);   B.cine.gain.linearRampToValueAtTime(1, t + 0.35); }
      B.tone.frequency.cancelScheduledValues(t); B.tone.frequency.setTargetAtTime(17000, t, 0.09);

      // Resume paused TTS right where it left off
      if (pausedSpeech) {
        var ps = pausedSpeech; pausedSpeech = null;
        sfx.pcm(ps.buf, ps.buf.sampleRate, ps.gain, ps.dist, ps.pan, ps.opt);
      }
    }
  }

  /* ---------------- pre-rendered audio ----------------
     The intro (up to the drop) is rendered offline from this same engine
     (tools/render-intro.js); the title plays the Offshore theme on a loop. Both
     are decoded once and played as buffers, which costs almost nothing. The
     first theme (an 8-bar loop from this engine) is in archive/theme-v1. */
  var BAKE = {};
  function loadBaked(map) {
    if (!ctx) return Promise.reject(new Error("no audio"));
    return Promise.all(Object.keys(map).map(function (k) {
      return fetch(map[k]).then(function (r) { if (!r.ok) throw new Error(map[k] + " " + r.status); return r.arrayBuffer(); })
        .then(function (ab) { return new Promise(function (res, rej) { ctx.decodeAudioData(ab, res, rej); }); })
        .then(function (b) { BAKE[k] = b; if (k === "pause" && PAUSE.want) pauseMusicStart(); });
    }));
  }
  function playBaked(k, t, offset, loop, dest) {
    var s = ctx.createBufferSource(); s.buffer = BAKE[k]; s.loop = !!loop;
    s.connect(dest); s.start(t, offset || 0); return s;
  }
  /* the loading song: in on the loading screen, out when the city appears; loops if loading runs long */
  var SONG = { src: null, want: false, t0: 0 };
  function songPlay(fade) {
    if (!ctx) return; SONG.want = true;
    if (!BAKE.song || SONG.src) return;   // not decoded yet: starts when it is (loadBaked resolves, then call again)
    var t = now() + 0.02; SONG.src = playBaked("song", t, 0, true, B.song); SONG.t0 = t;
    B.song.gain.cancelScheduledValues(t); B.song.gain.setValueAtTime(0, t); B.song.gain.linearRampToValueAtTime(0.9, t + (fade || 0.6));
  }
  function songStop(fade) {
    SONG.want = false; if (!ctx || !SONG.src) return;
    var t = now(), s = SONG.src; SONG.src = null; fade = fade || 1.5;
    B.song.gain.cancelScheduledValues(t); B.song.gain.setValueAtTime(B.song.gain.value, t); B.song.gain.linearRampToValueAtTime(0, t + fade);
    s.stop(t + fade + 0.05);
  }
  /* the song's ending: supports both a single stinger (e.g. Lowtide_Loading_Stinger, ~4 s)
     and the legacy 4-slot packed ending file. Returns the audio time the transition lands. */
  var END = { beats: 96, slot: 6, fall: [3, 7, 11, 18, 19, 23] };
  function songEnd() {
    SONG.want = false;
    if (!ctx || !SONG.src || !BAKE.song || !BAKE.songEnd) { songStop(2.4); return 0; }
    var singleStinger = BAKE.songEnd.duration < END.slot * 2;
    var t = now() + 0.06;
    if (singleStinger) {
      var s0 = SONG.src, g0 = B.song.gain; SONG.src = null;
      g0.cancelScheduledValues(t); g0.setValueAtTime(g0.value, t); g0.linearRampToValueAtTime(0, t + 0.14);
      s0.stop(t + 0.18);
      var e0 = ctx.createBufferSource(), eg0 = G(0.92); e0.buffer = BAKE.songEnd;
      chain(e0, eg0, B.mtrim); e0.start(t, 0);
      return t + Math.min(1.4, BAKE.songEnd.duration * 0.4);
    }
    var len = BAKE.song.duration, beat = len / END.beats;
    var pos = (t - SONG.t0) % len; if (pos < 0) pos += len;
    var k = Math.ceil(pos / beat - 1e-6), tc = t + k * beat - pos, bar = Math.floor((k % END.beats) / 4);
    var v = (bar < 4 ? 2 : 0) + (END.fall.indexOf(bar) >= 0 ? 0 : 1);
    // the band chokes on the beat; its last moment rings on in the hall (sent before the fader)
    var s = SONG.src, g = B.song.gain, thr = G(0); SONG.src = null;
    s.connect(thr); thr.connect(hall);
    thr.gain.setValueAtTime(0, tc - 0.12); thr.gain.linearRampToValueAtTime(0.35, tc - 0.02); thr.gain.linearRampToValueAtTime(0, tc + 0.06);
    g.cancelScheduledValues(tc); g.setValueAtTime(0.9, tc); g.linearRampToValueAtTime(0, tc + 0.07);
    s.stop(tc + 0.1);
    var e = ctx.createBufferSource(), eg = G(0.9); e.buffer = BAKE.songEnd;
    chain(e, eg, B.mtrim); e.start(tc, v * END.slot, END.slot);
    return tc + 2 * beat;
  }
  // the intro film's soundtrack, positioned so buffer time p is heard when the video shows p
  function playIntro(t, offset) { return BAKE.intro ? playBaked("intro", t, offset, false, B.seq) : null; }
  // title: the drop. Hit + looping bed (baked if available, live engine otherwise).
  function startTitle(t, quiet) {
    if (!ctx) return; t = t || now() + 0.03;
    if (BAKE.loop) {
      // the Offshore theme (media/theme.mp3), with the sea under it, live
      if (!startTitle.on) { startTitle.on = true; playBaked("loop", t, 0, true, B.bed); ambStart(t, 0.4); }
    } else {
      if (!(M.on && sectionAt(t) !== "intro")) musicStart(t, "drop");
      ambStart(t);
    }
    if (!quiet) sfx.hit(t, B.sfx);
  }

  var ROOMS = {
    store: [["fridge", -42], ["aircon", -48]], pharmacy: [["fridge", -45], ["aircon", -47]], gunshop: [["aircon", -46]],
    club: [["crowd", -36]], bar: [["murmur", -36], ["fridge", -47]], diner: [["murmur", -35], ["fan", -47]], cafe: [["murmur", -36], ["fridge", -47]],
    hospital: [["vent", -43]], precinct: [["murmur", -44, 0.95, 2600], ["aircon", -45]], baitshop: [["fridge", -40], ["fan", -45]],
    laundry: [["washer", -31], ["vent", -42]], hotel: [["aircon", -46], ["murmur", -50, 1, 1800]], office: [["aircon", -45]],
    theatre: [["vent", -42, 0.8, 900], ["murmur", -48, 0.9, 1200]], warehouse: [["vent", -40, 0.7, 1500]], garage: [["vent", -42, 0.75, 1500], ["fan", -46]],
    home: [["fridge", -50]], apartment: [["fridge", -48], ["aircon", -51]], house: [["fridge", -48]], motel: [["aircon", -43]]
  };
  function lowAudio() {}
  function sample() {}
  var foleyURL = typeof document !== "undefined" && document.currentScript?.src
    ? new URL("foley.js?v=dev", document.currentScript.src).href : null;
  var foley, foleyReady;
  const legacy = Object.assign({}, sfx);
  // Recordings first (js/foley.js); the synth above only stands in until they've loaded, or if they can't.
  const fallback = { npcStep:"step", rocket:"boom", blastPop:"boom", miss:"shot" };
  const recorded = (table, name, key, synth) => {
    table[name] = function (...args) {
      if (!ctx) return synth && synth.apply(table, args);
      const played = foley && foley(key, args);
      if (played) return played === true ? undefined : played;
      if (synth) return synth.apply(table, args);
    };
  };
  for (const name of ("shot boom step npcStep bodyFall impact shell dry pump shellIn reload draw punch chop swing glass crash explosion rocket blastPop gore listener miss " +
    "grunt rattle meow purr taser heartbeat engine skid brakeSkid siren heli whine hiss horn door trunk pop beep drill snap key till cash cashTick cashDone sample " +
    "alarmBell hospitalAlarm securityAlarm bankAlarm paChime thunder splash plunge stroke bubbles squirt soak plasticPump refill tung paper party " +
    "switchHop switchRise switchLand glideWhoosh skyBed cineShot cineImpact whoosh wheel tick wantedUp wasted " +
    "mental violinScreech violinChasePulse horrorBreath wetDrip psst ghostStep dreadSwell hallucinationSting").split(" ")) recorded(sfx, name, name, legacy[fallback[name] || name]);
  for (const name of ["move", "tab", "select", "back", "error"]) recorded(ui, name, "ui." + name, ui[name]);
  window.LT = {
    get effectsReady() { return foleyReady; }, get effectsLoaded() { return foleyReady && foleyReady.then(() => foley && foley("ready", [])); },
    legacyEffects: legacy,
    loadBaked: loadBaked, bed: bed, playIntro: playIntro, startTitle: startTitle, cutIntro: function () { if (ctx) cutSeq(now()); },
    get baked() { return !!(BAKE.intro && BAKE.loop); },
    // low quality: swap every reverb for a short one (and back)
    lowAudio: function (on) {
      if (!ctx || !hall) return; var key = on ? "short" : "long";
      if (lowAudio.k === key) return; lowAudio.k = key;
      [[hall, 3.6, 2.4, 0.03, 4600], [plate, 1.3, 3.0, 0.006, 8000], [mverb, 2.8, 2.6, 0.02, 5200], [streetVerb, 1.7, 2.2, 0.055, 3600], [bigVerb, 1.9, 2.4, 0.018, 4200]].forEach(function (v) {
        if (v[0]) v[0].buffer = impulse(on ? Math.min(0.5, v[1]) : v[1], v[2], v[3], v[4]);
      });
    },
    init: init, now: now, sfx: sfx, ui: ui, pause: pauseMix, mix: function (S) { mix(S || (window.LT_SET ? LT_SET.all() : {})); },
    cue: { intro: cueIntro, skip: cueSkip },
    song: { play: songPlay, stop: songStop, end: songEnd, get wanted() { return SONG.want; } },
    music: { start: musicStart, section: musicSection, stop: musicStop, get on() { return M.on; } },
    amb: { start: ambStart, stop: ambStop, get on() { return W.on; } },
    _pump: pump,
    get ctx() { return ctx; }
  };
})();
