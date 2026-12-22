/* Offshore intro: Cloak Studios cold open, title, menus.
   Live, the slate and the opening ocean play as a pre-rendered film with a
   baked soundtrack (cheap on any device); the logo, menus and UI stay live.
   tools/ident prepends the island film to this slate. ?render=intro|ocean puts
   the page on a virtual clock that tools/render-intro.js steps frame by frame.
   Every visual beat sits on the cue sheet (cues.js). */
(function () {
  "use strict";
  var C = window.LT_CUE, S = window.LTScene;
  function $(s, r) { return (r || document).querySelector(s); }
  function $$(s, r) { return Array.prototype.slice.call((r || document).querySelectorAll(s)); }
  var RM = !!(window.matchMedia && matchMedia("(prefers-reduced-motion: reduce)").matches);
  var E = {
    out: "cubic-bezier(.16,1,.3,1)",     // entrances: fast, long soft landing
    in: "cubic-bezier(.7,0,.84,0)",       // exits: leave with intent
    io: "cubic-bezier(.65,0,.35,1)",      // moves across the screen
    fall: "cubic-bezier(.55,0,1,.45)",    // gravity
    lift: "cubic-bezier(.2,.8,.3,1)"
  };

  var el = {
    gate: $("#gate"), film: $("#film"), studio: $("#studio"), creator: $("#creator"), loading: $("#loading"), game: $("#game"), title: $("#title"), pause: $("#pause"), iris: $("#iris"),
    stage: $("#studio .st-stage"), glow: $("#studio .st-glow"), streak: $("#studio .st-streak"), cam: $("#studio .st-cam"), kick: $("#studio .st-kick"),
    lockup: $("#studio .lockup"), wm: $("#studio .wm"), lids: $("#studio .lids"), sub: $("#studio .studio-sub"),
    sea: $("#sea"), wrap: $(".logo-wrap"), ow: $(".ow"), mark: $(".ow-mark"), line: $(".vk-line"), the: $(".vk-the"), tag: $(".ow-tag"),
    credit: $(".credit"), press: $(".press"), barT: $(".bar.t"), barB: $(".bar.b"), scrim: $(".scrim"),
    gateBtn: $("#start"), flash: $("#flash"), selBar: $(".sel-bar"), foot: $("#title .hud-foot"), ptop: $(".p-top"), pbody: $(".p-body"), ink: $(".p-ink")
  };
  // the light sweep rides on two copies of the lockup, each masked to a moving band
  el.glints = ["sharp", "soft"].map(function (k) {
    var g = el.lockup.cloneNode(true); g.classList.add("glint", k); g.setAttribute("aria-hidden", "true");
    el.kick.appendChild(g); return g;
  });
  // the title's own light: a flare that runs along the waterline, and a sweep across the letters (a white copy
  // of the wordmark under a moving mask band). Both are transform/opacity only; low-ui hides them
  el.flare = document.createElement("i"); el.flare.className = "ow-flare"; el.flare.setAttribute("aria-hidden", "true"); el.wrap.appendChild(el.flare);
  el.glint = (function () {
    var d = document.createElement("div"), svg = el.ow.querySelector("svg").cloneNode(true);
    d.className = "ow-glint"; d.setAttribute("aria-hidden", "true");
    Array.prototype.forEach.call(svg.querySelectorAll("[id]"), function (n) { n.removeAttribute("id"); });   // its letters clip with the originals'
    d.appendChild(svg); el.ow.appendChild(d); return d;
  })();
  var items = $$(".main-menu li"), tabs = $$(".p-tabs button"), panels = $$(".p-panel");
  // V E L A K E Y S: each letter is a sky half and a sea half, clipped at the waterline.
  // They rise and sink out of the horizon from the middle outward; the A (the sail) is the mark
  var sky = $$(".ow > svg .vk-s"), sea = $$(".ow > svg .vk-w"), SAIL = 3, CUTY = 0.61;   // CUTY: waterline, as a share of the svg's height

  var RENDER = new URLSearchParams(location.search).get("render"), VCLOCK = null, pending = [];
  function clock() { return VCLOCK === null ? performance.now() : VCLOCK; }
  var T0 = clock(), live = [], timers = [], state = "gate", sel = 0, tab = 0, logoAnim = null, filmed = false;

  /* ---- timeline helpers: all times are seconds on the cue sheet ---- */
  function cueNow() { return (clock() - T0) / 1000; }
  function wait(s) { return Math.max(0, T0 + s * 1000 - clock()); }
  function play(node, frames, ms, s, easing, fill) {
    var a = node.animate(frames, { duration: RM ? 1 : ms, delay: wait(s === undefined ? cueNow() : s), easing: easing || "linear", fill: fill || "both" });
    a.__born = cueNow(); if (RENDER) a.pause();
    live.push(a); return a;
  }
  function track(node, keys, fill) {   // keyframes placed at absolute cue times
    var t0 = keys[0].t, t1 = keys[keys.length - 1].t;
    return play(node, keys.map(function (k) {
      var o = { offset: (k.t - t0) / (t1 - t0) }; for (var p in k) if (p !== "t") o[p] = k[p]; return o;
    }), (t1 - t0) * 1000, t0, "linear", fill);
  }
  function cue(s, fn) { if (RENDER) pending.push({ s: s, fn: fn }); else timers.push(setTimeout(fn, wait(s))); }
  function clearAll(finish) {
    live.forEach(function (a) { try { finish ? a.finish() : a.cancel(); } catch (e) { a.cancel(); } });
    live = []; timers.forEach(clearTimeout); timers = [];
  }
  function show(id) {
    ["gate", "film", "studio", "title", "creator", "loading", "game", "pause"].forEach(function (k) { el[k].classList.toggle("on", k === id || (id === "pause" && k === base)); });
  }
  function horizonY() {   // where the horizon lands on screen: live shader, or the cover-fitted film
    if (!filmed) return S.horizonY();
    var W = innerWidth, H = innerHeight, va = 16 / 9;
    return H / 2 + (0.57 - 0.5) * Math.max(H, W / va);
  }
  function fitBars() {   // live bars match the ones baked into the cover-fitted film
    if (!filmed) return;
    var W = innerWidth, H = innerHeight, dispH = Math.max(H, W * 9 / 16);
    el.title.style.setProperty("--bar", Math.max(0, 0.11 * dispH - (dispH - H) / 2) + "px");
  }
  function placeLogo() {   // the wordmark sits in the sky, its baseline a little above the horizon
    fitBars();
    el.wrap.style.top = (horizonY() - el.ow.offsetHeight * CUTY) + "px";   // the waterline sits on the real horizon
    el.flare.style.top = (el.ow.offsetTop + el.ow.offsetHeight * CUTY) + "px";
  }

  /* ---- 1 · Cloak Studios: a cold open ----
     Black, a line of light gathering across the frame, then the boom and a
     hard cut to the lockup. It pushes in slowly the whole time it holds, the
     light rakes across it once, the orb blinks twice, and it all goes to black. */
  function slate() {
    var c = C, s = c.slam, ease = "cubic-bezier(.45,0,.55,1)";
    var r = el.wm.getBoundingClientRect();   // the streak runs through the middle of the letters
    el.streak.style.top = (r.top + r.height * 0.52) + "px";

    // in the dark: the line opens slowly, then races out to the edges and fades on the hit (no blow-out flash)
    track(el.streak, [
      { t: c.flare, opacity: 0, transform: "scale(.04,1)", easing: "cubic-bezier(.55,0,.85,.35)" },
      { t: s - 0.03, opacity: 1, transform: "scale(1,1)", easing: "linear" },
      { t: s, opacity: 0.7, transform: "scale(1.04,1.2)", easing: E.out },
      { t: s + 0.6, opacity: 0, transform: "scale(1.2,.6)" }
    ]);

    // the hit: a hard cut in, a touch bright and split for a few frames, a small kick and shake (no flash)
    play(el.kick, [{ opacity: 0 }, { opacity: 1 }], 1, s, "linear");
    track(el.kick, [
      { t: s, transform: "scale(1.035)", filter: "brightness(1.18) blur(1px) drop-shadow(4px 0 0 rgba(255,70,40,.35)) drop-shadow(-4px 0 0 rgba(70,200,255,.3))", easing: E.out },
      { t: s + 0.16, transform: "scale(1.012)", filter: "brightness(1.22) blur(0px) drop-shadow(1px 0 0 rgba(255,70,40,.12)) drop-shadow(-1px 0 0 rgba(70,200,255,.1))", easing: E.out },
      { t: s + 0.8, transform: "scale(1)", filter: "brightness(1) blur(0px) drop-shadow(0px 0 0 rgba(255,70,40,0)) drop-shadow(0px 0 0 rgba(70,200,255,0))" }
    ]);
    track(el.kick, [
      { t: s, translate: "0 4px" }, { t: s + 0.035, translate: "-3px -2px" }, { t: s + 0.07, translate: "2px 2px" },
      { t: s + 0.11, translate: "-1px -1px" }, { t: s + 0.17, translate: "0 0" }
    ]);
    track(el.glow, [
      { t: s - 0.01, opacity: 0, easing: E.out }, { t: s + 0.08, opacity: 1, easing: "ease-in-out" },
      { t: s + 1.4, opacity: 0.62, easing: "ease-in-out" }, { t: c.fade, opacity: 0.7 }
    ]);
    // the slow push, the whole way through: Rockstar's patience
    track(el.cam, [{ t: s, transform: "scale(1)" }, { t: c.dark, transform: "scale(1.075)" }]);
    play(el.sub, [{ letterSpacing: ".78em", paddingLeft: ".78em" }, { letterSpacing: ".62em", paddingLeft: ".62em" }], (c.fade - s) * 1000, s, E.out);

    // the light sweep, left to right; the soft bloom trails the sharp edge a touch
    el.glints.forEach(function (g, i) {
      play(g, [{ maskPosition: "100% 0" }, { maskPosition: "0% 0" }], 1150 + i * 120, c.sheen - i * 0.04, "cubic-bezier(.42,.05,.3,1)");
    });

    // the blink: one, then a quicker second
    blink(c.blink1, 190); blink(c.blink2, 150);

    // out: everything sinks to black
    play(el.stage, [{ opacity: 1 }, { opacity: 0 }], (c.dark - c.fade) * 1000, c.fade, ease, "forwards");
  }
  function blink(s, ms) {
    play(el.lids, [{ transform: "scaleY(1)" }, { transform: "scaleY(.1)", offset: 0.35 }, { transform: "scaleY(.1)", offset: 0.5 }, { transform: "scaleY(1)" }], ms, s, "ease-in-out", "forwards");
  }

  /* ---- the ocean comes up out of the black ---- */
  function oceanUp() {
    show("title"); placeLogo();
    S.start(); S.exposure(0.35, 0); S.exposure(1, 3600);
    play(el.title, [{ opacity: 0 }, { opacity: 1 }], 2200, C.cover, "cubic-bezier(.45,0,.55,1)");
  }

  /* ---- 2 · Offshore ---- */
  function titleSeq() {
    play(el.barT, [{ transform: "translateY(-100%)" }, { transform: "translateY(0)" }], 900, C.bars, E.out);
    play(el.barB, [{ transform: "translateY(100%)" }, { transform: "translateY(0)" }], 900, C.bars, E.out);
    play(el.credit, [{ opacity: 0, transform: "translateY(10px)" }, { opacity: 0.86, transform: "none" }], 1000, C.credit, E.out);
    play(el.credit, [{ opacity: 0.86 }, { opacity: 0 }], 700, C.creditOut, E.in, "forwards");
    logoReveal(C.hit);
    play(el.sea, [{ transform: "scale(1.045)" }, { transform: "scale(1)" }], 1500, C.hit, E.out, "forwards");
    cue(C.hit, function () { state = "title"; });   // no flash on the drop (Weston, Dec 11): the punch-in carries it
    tagIn(C.tagline, 1600);
    pressIn(C.press);
  }
  function spread(i) { return Math.abs(i - 3.5) - 0.5; }   // 0 for A and K, 3 for V and S
  /* The reveal, cut like a title sequence. On the hit: the camera is a touch wide and low and settles in over
     three seconds; a line of light draws out from the middle of the horizon and a flare runs along it; the
     sail (the A) breaks the waterline first, then the letters rise out of it above and sink out of it below,
     middle outward, each overshooting a hair and settling; "The" tracks in; a sweep of light crosses the
     finished word; then the whole thing breathes, very slowly, until you press Enter. Every move is a
     transform or opacity (cheap on Chromebooks); the sweep and flare are hidden on low-ui. */
  function logoReveal(s) {
    play(el.wrap, [{ scale: "1.085", translate: "0 1.8%" }, { scale: "1", translate: "0 0" }], 3400, s, "cubic-bezier(.12,.75,.2,1)");
    play(el.line, [{ opacity: 0, transform: "scaleX(0)" }, { opacity: 1, transform: "scaleX(.7)", offset: 0.3 }, { opacity: 0.85, transform: "scaleX(1)", offset: 0.62 }, { opacity: 0, transform: "scaleX(1.03)" }], 1700, s, E.out);
    play(el.flare, [{ opacity: 0, transform: "translateX(-46%) scaleX(.35)" }, { opacity: 1, transform: "translateX(-8%) scaleX(1)", offset: 0.35 }, { opacity: 0, transform: "translateX(48%) scaleX(.5)" }], 1700, s + 0.04, "cubic-bezier(.3,.1,.2,1)");
    sky.forEach(function (p, i) {
      var d = s + (i === SAIL ? 0.1 : 0.26 + spread(i) * 0.085), ms = i === SAIL ? 1450 : 1250;
      play(p, [{ transform: "translateY(100%)", opacity: 0 }, { opacity: 1, offset: 0.22 }, { transform: "translateY(-3.5%)", offset: 0.66 }, { transform: "translateY(0)", opacity: 1 }], ms, d, "cubic-bezier(.22,.9,.28,1)");
      play(sea[i], [{ transform: "translateY(-100%)", opacity: 0 }, { opacity: 1, offset: 0.22 }, { transform: "translateY(3.5%)", offset: 0.66 }, { transform: "translateY(0)", opacity: 1 }], ms, d + 0.05, "cubic-bezier(.22,.9,.28,1)");
    });
    play(el.the, [{ opacity: 0, transform: "translateX(-18px)", letterSpacing: "1.1em" }, { opacity: 0.9, transform: "none", letterSpacing: ".5em" }], 1300, s + 0.85, E.out);
    play(el.glint, [{ maskPosition: "100% 0", webkitMaskPosition: "100% 0" }, { maskPosition: "0% 0", webkitMaskPosition: "0% 0" }], 1350, s + 1.75, "cubic-bezier(.42,.05,.3,1)");
    if (!RM) {   // the slow breath, after it lands (cleared with everything else on Enter)
      var br = el.ow.animate([{ scale: "1" }, { scale: "1.012" }], { duration: 9000, delay: wait(s + 3.2), direction: "alternate", iterations: Infinity, easing: "ease-in-out" });
      if (RENDER) br.pause(); live.push(br);
    }
  }
  // Enter: the same move in reverse, outside in. Every letter but the sail goes back
  // under the horizon; the sail stays and flies to the corner (menuLogo)
  var foldAnims = [];
  function foldLogo(ms) {
    foldAnims.forEach(function (a) { a.cancel(); }); foldAnims = [];
    function f(node, frames, dur, delay, easing) { foldAnims.push(node.animate(frames, { duration: RM ? 1 : dur, delay: RM ? 0 : delay, easing: easing, fill: "both" })); }
    sky.forEach(function (p, i) {
      if (i === SAIL) return;
      var d = (3 - spread(i)) * ms * 0.05, e = "cubic-bezier(.55,0,.8,.15)";
      f(p, [{ transform: "translateY(0)" }, { transform: "translateY(100%)" }], ms * 0.42, d, e);
      f(sea[i], [{ transform: "translateY(0)" }, { transform: "translateY(-100%)" }], ms * 0.42, d, e);
    });
    f(el.the, [{ opacity: 0.9 }, { opacity: 0 }], ms * 0.25, 0, "ease-in");
  }
  function tagIn(s, ms) {
    var ls = getComputedStyle(el.tag).letterSpacing;
    play(el.tag, [{ opacity: 0, letterSpacing: "calc(" + ls + " + .5em)", paddingLeft: "calc(" + ls + " + .5em)" }, { opacity: 0.82, letterSpacing: ls, paddingLeft: ls }], ms, s, E.out);
  }
  function pressIn(s) {
    var a = play(el.press, [{ opacity: 0, transform: "translateY(8px)" }, { opacity: 1, transform: "none" }], 800, s, E.out);
    a.finished.then(function () { a.cancel(); el.press.classList.add("breathe"); }).catch(function () {});
  }

  /* ---- gate → intro ---- */
  function beginLive() {   // fallback when the film can't load: run the whole intro live
    var ctx = null;
    try { ctx = LT.init(); } catch (e) { console.warn("Offshore: audio", e); }
    if (!ctx) { show("title"); placeLogo(); state = "title"; return; }
    state = "intro";
    var lead = 0.15, lat = ctx.outputLatency || ctx.baseLatency || 0.01;
    T0 = clock() + (lead + lat) * 1000;
    if (RM) return reduced(ctx.currentTime + lead);
    LT.cue.intro(ctx.currentTime + lead);
    show("studio");
    slate(); titleSeq();
    cue(C.cover, oceanUp);
  }
  function reduced(Ta) {
    show("studio"); el.kick.style.opacity = 1; LT.sfx.slam(Ta);
    cue(2.6, function () { LT.cue.skip(); toTitle(); });
  }
  function toTitle() {
    show("title"); placeLogo(); S.start(); S.exposure(1, 0); state = "title";
  }


  /* ---- the film: pre-rendered slate + opening ocean, baked soundtrack ---- */
  var V = { film: $("#film"), intro: $("#introVid"), bg: $("#bgv") }, FILM = { T: 0, armed: false, ok: false, lastSeek: -1 };
  var MEDIA = "media/";   // desktop only: one 1920x1080 film
  var ready = Promise.resolve(false);
  function prepMedia() {
    V.intro.src = MEDIA + "intro.mp4?v=dev"; V.bg.src = MEDIA + "ocean.mp4";
    V.intro.load(); V.bg.load();
    try { LT.init(); } catch (e) { console.warn("Offshore: audio", e); }   // created suspended; resumed by the key press
    var aud = LT.ctx ? LT.loadBaked({ intro: MEDIA + "intro.flac?v=dev", loop: MEDIA + "theme.mp3?v=dev" }) : Promise.resolve();
    // the loading screen's song, stinger, pause music, and art: fetched behind the intro, never holding it up
    aud.then(function () { preloadSlides(); return LT.loadBaked({ song: MEDIA + "loading.mp3?v=dev" }); })
      .then(function () { if (LT.song.wanted) LT.song.play(1); }).catch(function (e) { console.warn("Offshore: loading song", e); })
      .then(function () { return LT.loadBaked({ songEnd: MEDIA + "loading-end.mp3?v=dev", pause: MEDIA + "pause.mp3?v=dev" }); })   // without them the song just fades
      .catch(function (e) { console.warn("Offshore: loading song ending / pause", e); });
    var vid = new Promise(function (res, rej) {
      if (V.intro.readyState >= 3) return res();
      V.intro.addEventListener("canplaythrough", res, { once: true });
      V.intro.addEventListener("error", rej, { once: true });
    });
    var timeout = new Promise(function (res, rej) { setTimeout(function () { rej(new Error("media timeout")); }, 15000); });
    ready = Promise.race([Promise.all([aud, vid]), timeout]).then(function () { return true; }, function (e) { console.warn("Offshore film unavailable, running live:", e); return false; });
    el.gateBtn.textContent = "Loading";
    ready.then(function () { el.gateBtn.textContent = "Press any key"; }, function () { el.gateBtn.textContent = "Press any key"; });
  }
  // Offshore is a desktop experience: keyboard, a wide screen, a real pointer
  function desktop() { return innerWidth >= 900 && !(matchMedia("(pointer: coarse)").matches && !matchMedia("(any-pointer: fine)").matches); }
  /* full screen on the first key (it needs a key or click to be allowed). In Chrome the keyboard is
     locked too, so Esc reaches the game (the pause menu) instead of leaving full screen: holding Esc still leaves */
  function fullscreen() {
    var d = document.documentElement;
    if (document.fullscreenElement || !d.requestFullscreen) return;
    var p = d.requestFullscreen({ navigationUI: "hide" });
    if (p && p.then) p.then(function () { if (navigator.keyboard && navigator.keyboard.lock) navigator.keyboard.lock(["Escape"]).catch(function () {}); }).catch(function () {});
  }
  function begin() {
    if (state !== "gate") return;
    var join = /^#join=([A-Z2-9]{5})$/.exec(location.hash);   // Ludo opened the game on a friend's server
    if (join) { location.replace(location.pathname + "?scene=online&to=" + join[1]); return; }
    fullscreen();
    state = "loading";
    try { LT.init(); } catch (e) { console.warn("Offshore: audio", e); }   // resume audio inside the gesture
    ready.then(function (ok) {
      if (!ok || !LT.ctx) return beginLive();
      FILM.ok = true;
      if (RM) { LT.startTitle(); return toTitleFromFilm(); }
      playFilm();
    }).catch(function (e) { console.warn(e); beginLive(); });
  }
  function lat() { var c = LT.ctx; return c ? (c.outputLatency || c.baseLatency || 0.01) : 0.01; }
  function playFilm() {
    state = "intro"; show("film");
    var v = V.intro, started = false;
    // Always the full cut, from frame 0, on every load. Clear the old entry-point rotation.
    try { localStorage.removeItem("vela.pursuit.entry"); } catch (e) { /* private browsing */ }
    v.playbackRate = 1;
    if (v.currentTime) { try { v.currentTime = 0; } catch (e) { /* not seekable yet: it starts at 0 anyway */ } }
    // ChromeOS hardware decode rejects H.264 above level 4.1 and never fires "playing",
    // which used to leave this black frame up forever.
    var giveUp = setTimeout(function () { if (started) return; started = true; beginLive(); }, 8000);
    v.addEventListener("playing", function go() {
      v.removeEventListener("playing", go);
      clearTimeout(giveUp);
      if (started || state !== "intro") return;
      started = true;
      if (!LT.ctx) return beginLive();
      var n = LT.ctx.currentTime, L = lat();
      FILM.T = n - v.currentTime - L;              // audio-clock time of film frame 0
      LT.playIntro(n, v.currentTime + L);          // buffer time p is heard when the film shows p
      requestAnimationFrame(filmTick);
      T0 = clock();
    });
    var p = v.play(); if (p && p.catch) p.catch(function () { if (started) return; started = true; clearTimeout(giveUp); beginLive(); });
  }
  // keep the picture slaved to the audio clock; arm the drop just ahead of time
  function filmTick() {
    if (state !== "intro" || !LT.ctx) return;
    var v = V.intro, want = LT.ctx.currentTime - lat() - FILM.T;
    var drop = C.keys + C.hit;
    if (!FILM.armed && (want >= drop - 0.3 || v.ended)) {
      FILM.armed = true;
      LT.startTitle(v.ended ? undefined : FILM.T + drop + lat());
    }
    if (want >= drop - 0.008 || v.ended) return toTitleFromFilm();
    var d = want - v.currentTime;
    // Some local hosts serve only sequential video. Seeking outside the
    // available range sends Chrome back to frame zero. Let the decoder
    // catch up between corrections, especially during a slow first paint.
    if (!v.seeking && v.readyState >= 2) {
      var range = v.seekable;
      if (Math.abs(d) > 0.22 && want - FILM.lastSeek > 0.75 && range.length &&
          range.start(0) <= want && want <= range.end(0)) {
        FILM.lastSeek = want;
        v.currentTime = want;
      } else {
        var rate = 1 + Math.max(-0.09, Math.min(0.09, d));
        if (Math.abs(rate - v.playbackRate) > 0.01) v.playbackRate = rate;
      }
    }
    requestAnimationFrame(filmTick);
  }
  // the drop: the cut to the live title is hidden under a short dip from dark and a camera punch (no white flash)
  function toTitleFromFilm() {
    state = "title-in"; clearAll(false);
    filmed = true; el.title.classList.add("filmed");
    V.bg.currentTime = 0; var p = V.bg.play(); if (p && p.catch) p.catch(function () {});
    T0 = clock();
    show("title"); placeLogo();
    V.intro.pause();
    play(el.flash, [{ opacity: 0.6 }, { opacity: 0 }], 650, 0, E.out, "forwards");
    play(V.bg, [{ transform: "scale(1.045)" }, { transform: "scale(1)" }], 1500, 0, E.out, "forwards");
    logoReveal(0); tagIn(1.75, 1700); pressIn(3.0);
    cue(0.05, function () { state = "title"; });
  }

  /* ---- Story Mode: load the city on demand ---- */
  var GAME = null, base = "title";
  var TIPS = [
    "Hold Shift to sprint. Let go before the corner, not after.",
    "The causeway patrol changes at midnight. So do the rules.",
    "Port Salt runs on containers and nobody asks what's in them.",
    "Tideline Avenue looks best from the pier. Most things do.",
    "Press Esc for the map. Vela Keys is smaller than it acts."
  ];
  /* ---- the loading screen: the cast, pre-rendered in two layers (tools/loading) ---- */
  var LD = [
    { id: "pier", name: "Tideline Pier", role: "Ruelas Bait & Ice", line: "Last stop before open water." },
    { id: "downtown", name: "Downtown", role: "Ashby Boulevard", line: "The towers catch the last light." },
    { id: "tideline", name: "Tideline", role: "The boardwalk", line: "Follow the palms down to the surf." },
    { id: "port", name: "Port Salt", role: "Harbor Road", line: "Longshore Hall faces the working docks." },
    { id: "bellwether", name: "Bellwether Bluff", role: "Vane residence", line: "One car fits in the garage. Choose wisely." },
    { id: "midtown", name: "Midtown", role: "Marlowe General", line: "Keep an eye out for the emergency entrance." },
    { id: "marina", name: "Marlowe Marina", role: "Marina Quay Drive", line: "Look for the slips along the basin." }
  ];
  var ldImg = {}, SHOW = { t: 0, i: -1, order: [] };
  function preloadSlides() {
    LD.forEach(function (s) {
      [["bg", ".jpg"], ["fg", ".webp"]].forEach(function (l) { var im = new Image(); im.alt = ""; im.decoding = "async"; im.src = MEDIA + "loading/" + s.id + "-" + l[0] + l[1] + "?v=dev"; ldImg[s.id + l[0]] = im; });
    });
  }
  function slideStart() {
    var rest = LD.map(function (_, i) { return i; }).slice(1);
    for (var i = rest.length - 1; i > 0; i--) { var j = (Math.random() * (i + 1)) | 0, x = rest[i]; rest[i] = rest[j]; rest[j] = x; }
    SHOW.order = [0].concat(rest); SHOW.i = -1; $(".ld-slides").innerHTML = "";
    nextSlide(); SHOW.t = setInterval(nextSlide, 7000);
  }
  function nextSlide() {
    SHOW.i = (SHOW.i + 1) % SHOW.order.length;
    var s = LD[SHOW.order[SHOW.i]], box = $(".ld-slides"), d = document.createElement("div"), dir = SHOW.i % 2 ? 1 : -1;
    d.className = "ld-slide";
    var bg = ldImg[s.id + "bg"].cloneNode(), fg = ldImg[s.id + "fg"].cloneNode(); d.appendChild(bg);
    // letterbox: two parallel bars, tilted per slide, between the city and the cast
    var tilt = ((Math.random() * 2 - 1) * 3.5).toFixed(2), bars = document.createElement("div"); bars.className = "ld-bars"; bars.style.transform = "rotate(" + tilt + "deg)";
    bars.innerHTML = "<i></i><i></i>"; d.appendChild(bars); d.appendChild(fg); box.appendChild(d);
    if (!RM && !document.body.classList.contains("low-ui")) {   // parallax: the cast drifts further than the city behind them
      bg.animate([{ transform: "translateX(" + (-1.1 * dir) + "%) scale(1.02)" }, { transform: "translateX(" + (1.1 * dir) + "%) scale(1.05)" }], { duration: 9000, easing: "linear", fill: "both" });
      bars.animate([{ transform: "rotate(" + tilt + "deg) translateX(" + (-1.8 * dir) + "%)" }, { transform: "rotate(" + tilt + "deg) translateX(" + (1.8 * dir) + "%)" }], { duration: 9000, easing: "linear", fill: "both" });
      fg.animate([{ transform: "translateX(" + (-2.8 * dir) + "%) scale(1.03)" }, { transform: "translateX(" + (2.8 * dir) + "%) scale(1.08)" }], { duration: 9000, easing: "linear", fill: "both" });
    }
    d.animate([{ opacity: 0 }, { opacity: 1 }], { duration: RM ? 300 : 1100, easing: "ease-out", fill: "forwards" });
    var old = box.children.length > 1 ? box.children[0] : null; if (old) setTimeout(function () { old.remove(); }, 1300);
    var cap = $(".ld-cap");
    $(".ld-name").textContent = s.name; $(".ld-role").textContent = s.role; $(".ld-line").textContent = s.line;
    cap.animate([{ opacity: 0, transform: "translateY(10px)" }, { opacity: 1, transform: "none" }], { duration: 700, delay: 250, easing: "cubic-bezier(.16,1,.3,1)", fill: "both" });
  }
  function slideStop() { clearInterval(SHOW.t); }

  /* ---- the character creator ---- */
  var character = null;
  function savedChar() { try { var s = localStorage.getItem("lowtide_character"); return s ? JSON.parse(s) : null; } catch (e) { return null; } }
  function openCreatorScene(thenGame) {
    state = "creator"; LT.ui.select(); LT.bed(0.45, 0.6);
    show("creator"); play(el.creator, [{ opacity: 0 }, { opacity: 1 }], 500, cueNow(), E.out);
    import(new URL("game/creator.js?v=dev", document.baseURI).href).then(function (m) {
      return m.openCreator({ root: el.creator, sfx: function (k) { if (LT.ui[k]) LT.ui[k](); } });
    }).then(function (p) {
      LT.bed(1, 0.6);
      if (p) character = p;
      if (p && thenGame) { state = "title"; return startGame(true); }
      show("title"); state = "menu"; setSel(sel, true);
    }).catch(function (e) {
      console.error(e); $(".cc-rows").innerHTML = '<p class="cc-wait">The creator did not load. Press Esc.</p>';
      var back = function (ev) { if (ev.key === "Escape") { removeEventListener("keydown", back); LT.bed(1, 0.6); show("title"); state = "menu"; setSel(sel, true); } };
      addEventListener("keydown", back);
    });
  }
  function startGame(fromCreator) {
    if (GAME) { base = "game"; show("game"); state = "game"; GAME.resume(); clickToPlay(true); return; }
    character = character || savedChar();
    if (!character && !fromCreator) return openCreatorScene(true);   // first time: make Hollis yours
    state = "loading-game"; LT.ui.select(); LT.bed(0, 0.5); if (LT.music && LT.music.stop) LT.music.stop(); if (LT.amb && LT.amb.stop) LT.amb.stop(); LT.song.play(1.2);
    if (!ldImg[LD[0].id + "bg"]) preloadSlides();
    V.bg.pause();
    slideStart();
    var tip = $(".ld-tip"), bar = $(".ld-bar i"), k = 0;
    tip.textContent = TIPS[(Math.random() * TIPS.length) | 0];
    var tipT = setInterval(function () { tip.textContent = TIPS[(++k + (Math.random() * 3 | 0)) % TIPS.length]; }, 4200);
    play(el.loading, [{ opacity: 0 }, { opacity: 1 }], 600, cueNow(), E.out);
    show("loading");
    var minimumMs = 10000, startedAt = performance.now();
    var minimumTime = new Promise(function (resolve) { setTimeout(resolve, minimumMs); });
    var errEl = $(".ld-err"), errDetail = $(".ld-err-detail"), errBtn = $(".ld-err-btn");
    if (errEl) errEl.classList.remove("on");
    var real = 0, barShown = 0, fails = 0;
    var barT = setInterval(function () {
      var target = Math.min(real, (performance.now() - startedAt) / minimumMs);
      if (target > barShown) barShown = target;
      bar.style.transform = "scaleX(" + barShown + ")";
    }, 200);
    function attemptLoad() {
      var gl = $("#gl");
      while (gl && gl.firstChild) {
        if (gl.firstChild.__disposeGL) { try { gl.firstChild.__disposeGL(); } catch (e) { /* already gone */ } }
        gl.removeChild(gl.firstChild);
      }
      real = 0;
      var q = fails ? "game/main.js?v=dev&retry=" + fails + "_" + Date.now() : "game/main.js?v=dev";
      var timed = new Promise(function (_, rej) {
        setTimeout(function () { var e = new Error("Loading timed out"); e.timeout = true; rej(e); }, 240000);
      });
      return Promise.race([
        import(new URL(q, document.baseURI).href).then(function (m) {
          return m.start({
            mount: gl, hud: $("#game .hud"),
            progress: function (p) { real = p; },
            sfx: LT.sfx, onLock: onLock, character: character, online: NET ? NET.ui.hooks : undefined
          });
        }),
        timed
      ]).catch(function (e) {
        console.warn("Vela Keys load attempt " + (fails + 1) + " failed:", e);
        if (e && e.timeout) throw e;
        fails++;
        if (fails <= 3) {
          return new Promise(function (r) { setTimeout(r, 900 * fails); }).then(attemptLoad);
        }
        throw e;
      });
    }
    Promise.all([attemptLoad(), minimumTime]).then(function (results) {
      GAME = results[0]; if (NET) NET.ui.connect(GAME, NET.to);
      real = 1;
      bar.style.transform = "scaleX(1)";
    }).then(function () {
      clearInterval(tipT); clearInterval(barT); slideStop();
      // Nightfall cues the city on the final chord of its stinger
      var hit = LT.song.end(), wait = hit ? Math.min(2.5, Math.max(0, hit - LT.now() + lat())) : 0;
      return new Promise(function (r) { setTimeout(r, wait * 1000); });
    }).then(function () {
      base = "game"; state = "game"; V.bg.pause(); if (S && S.stop) S.stop();
      $(".ld-slides").replaceChildren(); ldImg = {};
      show("game"); play(el.game, [{ opacity: 0 }, { opacity: 1 }], 900, cueNow(), E.out);
      LT.amb.start(LT.now(), 0.3);
      clickToPlay(true);
    }).catch(function (e) {
      clearInterval(tipT); clearInterval(barT); slideStop(); console.error(e);
      state = "load-error";
      // stop all music and play the error SFX
      if (LT.song && LT.song.stop) LT.song.stop(0.2);
      if (LT.music && LT.music.stop) LT.music.stop();
      if (LT.amb && LT.amb.stop) LT.amb.stop();
      if (LT.bed) LT.bed(0, 0.2);
      if (LT.ui && LT.ui.error) LT.ui.error();
      if (errDetail) {
        var msg = (e && (e.message || String(e))) || "Unknown error";
        errDetail.textContent = "Details: " + msg;
      }
      if (errEl) errEl.classList.add("on");
      if (errBtn && !errBtn._wired) {
        errBtn._wired = true;
        errBtn.addEventListener("click", function () { location.reload(); });
      }
    });
  }
  // a controller in hand doesn't need the mouse captured, so no "click to play" card
  function clickToPlay(on) { if (on && window.LT_PAD && LT_PAD.live()) on = false; $(".clickplay").classList.toggle("on", on); }
  if (window.LT_PAD) LT_PAD.on(function () { if (state === "pause" && tab === 3) renderSettings(); });
  setInterval(function () { if (state === "pause" && tab === 3 && window.LT_PAD && LT_PAD.paired) renderSettings(); }, 1000);   // live stream stats
  function onLock(locked) {
    if (locked) { clickToPlay(false); return; }
    if (state === "game") openPause("hub");   // Esc releases the mouse: that's the pause button
  }
  $(".clickplay").addEventListener("click", function (e) { e.stopPropagation(); if (GAME) GAME.lock(); fullscreen(); });
  $("#gl").addEventListener("click", function () { if (GAME && state === "game") GAME.lock(); });

  /* ---- main menu ---- */
  function menuLogo(ms) {   // the mark flies to the top-left corner
    if (logoAnim) logoAnim.cancel();
    var wr = el.ow.getBoundingClientRect(), mr = el.mark.getBoundingClientRect();
    var g = Math.min(56, Math.max(16, innerWidth * 0.04)), h = Math.min(76, Math.max(44, innerHeight * 0.07));
    var sc = h / mr.height, dx = g - wr.left - (mr.left - wr.left) * sc, dy = 34 - wr.top - (mr.top - wr.top) * sc;
    logoAnim = el.ow.animate([{ transform: "none" }, { transform: "translate(" + dx + "px," + dy + "px) scale(" + sc + ")" }],
      { duration: RM ? 1 : ms, easing: E.io, fill: "forwards" });
  }
  function openMenu(instant) {
    if (state !== "title") return;
    state = "menu";
    clearAll(true);
    el.press.classList.remove("breathe");
    var k = instant ? 0.001 : 1, s0 = cueNow();
    if (!instant) { LT.ui.select(); LT.sfx.whoosh(LT.now(), 0.7, -0.5, 0.3); }
    el.title.classList.add("menu");
    play(el.barT, [{ transform: "translateY(0)" }, { transform: "translateY(-100%)" }], 650 * k, s0, E.io, "forwards");
    play(el.barB, [{ transform: "translateY(0)" }, { transform: "translateY(100%)" }], 650 * k, s0, E.io, "forwards");
    play(el.tag, [{ opacity: 0.82 }, { opacity: 0 }], 240 * k, s0, E.in, "forwards");
    foldLogo(1000 * k); menuLogo(1000 * k);
    play(el.scrim, [{ opacity: 0 }, { opacity: 1 }], 700 * k, s0 + 0.1 * k, E.out, "forwards");
    items.forEach(function (li, i) {
      play(li, [{ opacity: 0, transform: "translateX(-32px)" }, { opacity: 1, transform: "none" }], 640 * k, s0 + (0.3 + i * 0.06) * k, E.out);
    });
    play(el.foot, [{ opacity: 0 }, { opacity: 1 }], 600 * k, s0 + 0.55 * k, E.out);
    play(el.selBar, [{ opacity: 0 }, { opacity: 1 }], 300 * k, s0 + 0.55 * k, E.out);
    setSel(0, true);
  }
  function setSel(i, quiet) {
    sel = (i + items.length) % items.length;
    items.forEach(function (li, k) { li.classList.toggle("sel", k === sel); });
    var li = items[sel], h = li.offsetHeight;
    el.selBar.style.transform = "translateY(" + (li.offsetTop + h * 0.22) + "px) scaleY(" + (h * 0.56) + ")";
    if (!quiet) LT.ui.move();
  }
  function choose() {
    var li = items[sel];
    play(li.firstElementChild, [{ transform: "translateX(18px) scale(1)" }, { transform: "translateX(18px) scale(.965)", offset: 0.35 }, { transform: "translateX(18px) scale(1)" }], 240, cueNow(), E.out, "none");
    if (li.dataset.go === "game") startGame();
    else if (li.dataset.go === "creator") openCreatorScene(false);
    else if (li.dataset.go === "online") startOnline();
    else if (li.dataset.go === "pause") openPause(+(li.dataset.tab || 0));
    else if (li.dataset.go === "credits") { LT.ui.select(); $("#credits").showModal(); }
    else if (li.dataset.go === "quit" && window.LT_LUDO) { LT.ui.select(); LT_LUDO.quit(); }
    else LT.ui.tab();
  }

  /* ---- Vela Keys Online: pick a server (game/onlineui.js), load the city, join. One city is loaded per page, so going
     online after Story Mode, or back, starts the page again: ?scene=online&to=<server> comes straight here ---- */
  var NET = null;
  function startOnline(to) {
    state = "online"; LT.ui.select();
    import(new URL("game/onlineui.js?v=dev", document.baseURI).href).then(function (m) { return m.createOnlineUI(LT).then(function (o) { return [m, o]; }); }).then(function (x) {
      var m = x[0], o = x[1];
      return (to ? Promise.resolve(to) : (el.title.classList.add("online"), o.lobby())).then(function (where) {
        el.title.classList.remove("online");
        if (!where) { state = "menu"; return; }
        if (GAME) { location.href = location.pathname + "?scene=online&to=" + where; return; }
        var mine = m.onlineCharacter(); if (mine) character = mine;   // online, you're the one from the creator's Online tab
        NET = { ui: o, to: where }; o.hooks.play = function () { if (state === "game") clickToPlay(!document.pointerLockElement); };
        startGame();
      });
    }).catch(function (e) { console.error(e); el.title.classList.remove("online"); state = "menu"; LT.ui.error && LT.ui.error(); });
  }

  /* ---- Ludo's quick menu pauses the game under it (js/ludo.js) ---- */
  var ludoPaused = false;
  addEventListener("message", function (e) {
    if (e.source !== window.parent || !e.data) return;
    if (e.data.ludo === "pause") { if (state === "game") { ludoPaused = true; openPause("hub"); } }
    else if (e.data.ludo === "resume") { if (ludoPaused && state === "pause") closePause(); ludoPaused = false; }
  });

  /* ---- pause (GTA 6-structured Hub + Full-Bleed Map + Sunset-Dusk Settings) ---- */
  var pauseT = 0, pauseAnim = null, pauseMode = "hub", pauseFromHub = false, hubSel = 0;
  var hubAll = $$(".p-hub-list li");
  function hubVisible() {
    var ig = ingame();
    return hubAll.filter(function (li) { return li.classList.contains("only-online") ? ig && NET : ig || !li.classList.contains("only-ingame"); });
  }
  function setHubSel(i, quiet) {
    var vis = hubVisible(); if (!vis.length) return;
    hubSel = (i + vis.length) % vis.length;
    hubAll.forEach(function (li) { li.classList.remove("sel"); });
    vis[hubSel].classList.add("sel");
    if (!quiet) LT.ui.move();
  }
  function activateHub() {
    var vis = hubVisible(), li = vis[hubSel]; if (!li) return;
    var act = li.dataset.hub;
    if (act === "online") { LT.ui.select(); state = "online"; NET.ui.menu(function () { state = "pause"; showHub(true); }); return; }
    if (act === "resume") { closePause(); return; }
    pauseFromHub = true;
    LT.ui.select();
    enterPanel(+act, true);
  }
  function showHub(quiet) {
    pauseMode = "hub";
    stopPauseView();
    el.pause.classList.add("mode-hub");
    el.pause.classList.remove("mode-panel");
    setHubSel(hubSel, true);
    header();
    if (!quiet) LT.ui.back();
  }
  function enterPanel(i, quiet, instant) {
    pauseMode = "panel";
    el.pause.classList.remove("mode-hub");
    el.pause.classList.add("mode-panel");
    setTab(i, quiet, instant);
  }
  function openPause(t) {
    var wantHub = (t === "hub" || t === undefined || t === null);
    if (state === "pause") {
      if (wantHub) showHub(true);
      else enterPanel(+t);
      return;
    }
    if (base === "game" && GAME && GAME.traveling) return;
    if (pauseAnim) { pauseAnim.cancel(); pauseAnim = null; }
    state = "pause"; show("pause"); LT.ui.select(); LT.pause(true);
    el.pause.classList.toggle("ingame", base === "game"); el.pause.classList.toggle("online", !!NET && base === "game");
    if (base === "game") GAME.pause();
    if (document.pointerLockElement && document.exitPointerLock) document.exitPointerLock();
    MV.pick = null; MV.hover = null; MV.zoom = 1; MV.cx = MV.cz = null;
    pauseFromHub = wantHub;
    hubSel = 0;
    var s0 = cueNow();
    play(el.pause, [{ opacity: 0 }, { opacity: 1 }], 240, s0, E.out);
    if (wantHub) {
      showHub(true);
      play($(".p-hub"), [{ opacity: 0, transform: "translateX(-24px)" }, { opacity: 1, transform: "none" }], 360, s0 + 0.02, E.out);
    } else {
      tab = +t;
      enterPanel(+t, true, true);
      play(el.ptop, [{ opacity: 0, transform: "translateY(-14px)" }, { opacity: 1, transform: "none" }], 380, s0 + 0.03, E.out);
      play(el.pbody, [{ opacity: 0, transform: "translateY(14px)" }, { opacity: 1, transform: "none" }], 420, s0 + 0.06, E.out);
    }
    clearInterval(pauseT); pauseT = setInterval(function () { if (state === "pause") { header(); if (pauseMode === "panel" && tab === 0) ftInfo(); } }, 500);
  }
  var pauseViewMod = null;
  function stopPauseView() { if (pauseViewMod && pauseViewMod.hidePausePlayer) pauseViewMod.hidePausePlayer(); }
  // after: what happens once the menu is gone (default: back to the game, click to play)
  function closePause(after) {
    var toGame = base === "game";
    clearInterval(pauseT);
    stopPauseView();
    state = toGame ? "game" : "menu"; if (!after) LT.ui.back(); LT.pause(false);
    var a = play(el.pause, [{ opacity: 1 }, { opacity: 0 }], 200, cueNow(), E.in, "forwards");
    pauseAnim = a;
    a.finished.then(function () {
      if (pauseAnim !== a || state === "pause") return;
      pauseAnim = null; show(base);
      if (toGame) { if (after) after(); else { GAME.resume(); if (!document.pointerLockElement) clickToPlay(true); } }
    }).catch(function () {});
  }
  function setTab(i, quiet, instant) {
    var dir = i === tab ? 0 : (i > tab ? 1 : -1);
    tab = (i + tabs.length) % tabs.length;
    el.pause.dataset.tab = String(tab);
    tabs.forEach(function (b, k) { b.classList.toggle("sel", k === tab); });
    panels.forEach(function (p, k) { p.classList.toggle("on", k === tab); });
    var b = tabs[tab];
    if (b) {
      if (instant) el.ink.style.transition = "none";
      el.ink.style.transform = "translateX(" + b.offsetLeft + "px) scaleX(" + b.offsetWidth + ")";
      if (instant) { void el.ink.offsetWidth; el.ink.style.transition = ""; }
    }
    if (dir) play(panels[tab], [{ opacity: 0, transform: "translateX(" + dir * 22 + "px)" }, { opacity: 1, transform: "none" }], 300, cueNow(), E.out, "none");
    if (!quiet) LT.ui.tab();
    refresh();
  }
  function ingame() { return base === "game" && GAME; }
  function esc(t) { return String(t).replace(/&/g, "&amp;").replace(/</g, "&lt;"); }
  function header() {
    if (!ingame()) return; var h = GAME.header();
    $(".p-area").textContent = h.area; $(".p-clock").textContent = h.clock; $(".p-cash").textContent = h.cash;
    var ha = $(".p-hub-area"), hc = $(".p-hub-clock"), hm = $(".p-hub-cash"), mc = $(".map-cash-val");
    if (ha) ha.textContent = h.area;
    if (hc) hc.textContent = h.clock;
    if (hm) hm.textContent = h.cash;
    if (mc) mc.textContent = h.cash;
  }
  function refresh() {
    header();
    if (pauseMode !== "panel" || tab !== 2) stopPauseView();
    if (pauseMode !== "panel") return;
    if (tab === 0) mapDraw();
    else if (tab === 1) renderBrief();
    else if (tab === 2) renderStats();
    else if (tab === 3) renderSettings();
    else if (tab === 4) renderGame();
  }
  hubAll.forEach(function (li) {
    li.addEventListener("mouseenter", function () {
      if (state !== "pause" || pauseMode !== "hub") return;
      var vis = hubVisible(), idx = vis.indexOf(li);
      if (idx >= 0 && idx !== hubSel) setHubSel(idx);
    });
    li.addEventListener("click", function () {
      if (state !== "pause" || pauseMode !== "hub") return;
      var vis = hubVisible(), idx = vis.indexOf(li);
      if (idx >= 0) { setHubSel(idx, true); activateHub(); }
    });
  });
  var backHubBtn = $(".p-back-hub");
  if (backHubBtn) backHubBtn.addEventListener("click", function () {
    if (state === "pause") showHub();
  });

  /* map + destination + fast travel: single-click sets persistent GPS destination, double-click fast travels, right-click/X clears, wheel zooms, drag pans */
  var MV = { zoom: 1, cx: null, cz: null, pick: null, hover: null, T: null }, drag = null, pmap = $(".pmap");
  var ft = { where: $(".ft-where"), note: $(".ft-note"), go: $(".ft-go"), clear: $(".ft-clear"), cool: $(".ft-cool") };
  var mapStage = $(".map-stage"), mapTiltBtn = $(".map-tilt-btn"), mapCenterBtn = $(".map-center-btn"), mapExitBtn = $(".map-exit-btn");
  var mapTilted = false;
  function setMapTilt(on) {
    mapTilted = !!on;
    if (mapStage) mapStage.classList.toggle("tilt3d", mapTilted);
    if (mapTiltBtn) {
      mapTiltBtn.classList.toggle("on", mapTilted);
      var sp = mapTiltBtn.querySelector("span");
      if (sp) sp.textContent = mapTilted ? "2D VIEW" : "3D VIEW";
    }
  }
  function mapRecenter() {
    MV.zoom = 1; MV.cx = MV.cz = null;
    LT.ui.move();
    mapDraw();
  }
  function clearDest() {
    if (!ingame()) return;
    GAME.clearDestination();
    MV.pick = null;
    LT.ui.back();
    mapDraw();
  }
  if (mapTiltBtn) mapTiltBtn.addEventListener("click", function () { setMapTilt(!mapTilted); LT.ui.tab(); });
  if (mapCenterBtn) mapCenterBtn.addEventListener("click", mapRecenter);
  if (mapExitBtn) mapExitBtn.addEventListener("click", function () { closePause(); });
  if (ft.clear) ft.clear.addEventListener("click", clearDest);
  function mapDraw() {
    if (!ingame()) return;
    var r = pmap.getBoundingClientRect();
    if (r.width > 100 && r.height > 100) {
      var dpr = Math.min(window.devicePixelRatio || 1, document.body.classList.contains("low-ui") ? 1 : 1.5);
      var tw = Math.min(1600, Math.round(r.width * dpr)), th = Math.min(960, Math.round(r.height * dpr));
      if (Math.abs(pmap.width - tw) > 12 || Math.abs(pmap.height - th) > 12) { pmap.width = tw; pmap.height = th; }
    }
    MV.dest = GAME.getDestination();
    MV.T = GAME.drawMap(pmap.getContext("2d"), pmap.width, pmap.height, MV);
    if (MV.cursor) MV.hover = MV.T.toWorld(MV.cursor[0], MV.cursor[1]);
    ftInfo();
  }
  function ftInfo() {
    if (!ingame()) return;
    var d = GAME.getDestination(), bad = MV.pick && !MV.pick.ok ? MV.pick : null, why = GAME.travelBlock();
    if (bad) {
      ft.where.textContent = "Can't set destination";
      ft.note.textContent = bad.reason || "Pick a street or open ground on the map.";
    } else if (d && d.ok) {
      var dm = Math.hypot(d.x - GAME.player.pos.x, d.z - GAME.player.pos.z);
      var distTxt = dm < 400 ? Math.round(dm) + " m" : (dm / 1609.34).toFixed(2) + " mi";
      ft.where.textContent = d.name;
      ft.note.textContent = (d.snapped ? "Nearest street" : d.kind) + " · " + distTxt + " away. Double-click map to fast travel.";
    } else {
      ft.where.textContent = "No destination";
      ft.note.textContent = MV.cursor
        ? "Move the cursor to a street or open ground to set a GPS destination."
        : "Click anywhere on the map to set a GPS destination. Double-click to fast travel.";
    }
    ft.go.disabled = !(d && d.ok) || !!why;
    if (ft.clear) ft.clear.hidden = !(d && d.ok);
    ft.cool.textContent = why || (d && d.ok ? "GPS route active · Fast travel ready" : "Fast travel ready");
    ft.cool.classList.toggle("wait", !!why);
  }
  function evPos(e) { var r = pmap.getBoundingClientRect(); return [(e.clientX - r.left) * pmap.width / r.width, (e.clientY - r.top) * pmap.height / r.height]; }
  pmap.addEventListener("mousedown", function (e) { if (e.button !== 0 || !MV.T) return; var p = evPos(e); drag = { x: p[0], y: p[1], cx: MV.T.cx, cz: MV.T.cz, moved: false }; });
  pmap.addEventListener("contextmenu", function (e) { if (state === "pause" && pauseMode === "panel" && tab === 0 && ingame()) { e.preventDefault(); clearDest(); } });
  var mapRaf = 0;
  function mapSchedule() { if (mapRaf) return; mapRaf = requestAnimationFrame(function () { mapRaf = 0; mapDraw(); }); }
  addEventListener("mousemove", function (e) {
    if (state !== "pause" || pauseMode !== "panel" || tab !== 0 || !MV.T) return;
    if (e.isTrusted && MV.cursor && Math.abs(e.movementX) + Math.abs(e.movementY) > 6) MV.cursor = null;   // the mouse takes the map back
    else if (MV.cursor) return;
    var p = evPos(e);
    if (drag) {
      if (Math.abs(p[0] - drag.x) + Math.abs(p[1] - drag.y) > 6) { drag.moved = true; pmap.classList.add("drag"); }
      if (drag.moved) { MV.cx = drag.cx - (p[0] - drag.x) / MV.T.scale; MV.cz = drag.cz - (p[1] - drag.y) / MV.T.scale; }
    }
    MV.hover = e.target === pmap ? MV.T.toWorld(p[0], p[1]) : null; mapSchedule();
  });
  addEventListener("mouseup", function (e) {
    if (!drag) return; var d = drag; drag = null; pmap.classList.remove("drag");
    if (d.moved || e.target !== pmap || state !== "pause" || pauseMode !== "panel" || !ingame()) return;
    var p = evPos(e), w = MV.T.toWorld(p[0], p[1]);
    var spot = GAME.travelCheck(w.x, w.z);
    if (spot.ok) { MV.pick = null; GAME.setDestination(spot); LT.ui.move(); }
    else { MV.pick = spot; if (LT.sfx.dry) LT.sfx.dry(); }
    mapDraw();
  });
  pmap.addEventListener("dblclick", function (e) {
    if (state !== "pause" || pauseMode !== "panel" || tab !== 0 || !ingame() || !MV.T) return;
    var p = evPos(e), w = MV.T.toWorld(p[0], p[1]);
    var spot = GAME.travelCheck(w.x, w.z);
    if (spot.ok) { MV.pick = null; GAME.setDestination(spot); mapDraw(); travelGo(); }
    else { MV.pick = spot; if (LT.sfx.dry) LT.sfx.dry(); mapDraw(); }
  });
  function zoomAt(px, py, k) {   // zoom by k, keeping the point under (px, py) where it is
    var w = MV.T.toWorld(px, py), z = Math.max(1, Math.min(6, MV.zoom * k)), sc = MV.T.base * z;
    MV.cx = w.x - (px - pmap.width / 2) / sc; MV.cz = w.z - (py - pmap.height / 2) / sc; MV.zoom = z;
  }
  pmap.addEventListener("wheel", function (e) {
    if (!MV.T) return; e.preventDefault();
    var p = evPos(e); zoomAt(p[0], p[1], e.deltaY < 0 ? 1.2 : 1 / 1.2); mapDraw();
  }, { passive: false });
  /* the map on a controller: left stick moves a cursor (pushing it past the edge pans), right stick pans,
     L2 / R2 zoom, Cross / A sets the destination, and again on the same destination fast travels; the d-pad nudges the cursor */
  function padPick() {
    if (!MV.T || !MV.cursor) return;
    var w = MV.T.toWorld(MV.cursor[0], MV.cursor[1]), d = GAME.getDestination();
    if (d && d.ok && Math.hypot(d.x - w.x, d.z - w.z) * MV.T.scale < 24) { travelGo(); return; }
    var spot = GAME.travelCheck(w.x, w.z);
    if (spot.ok) { MV.pick = null; GAME.setDestination(spot); LT.ui.move(); }
    else { MV.pick = spot; if (LT.sfx.dry) LT.sfx.dry(); }
    mapDraw();
  }
  function padCursor() {
    if (!MV.cursor) { MV.cursor = [pmap.width / 2, pmap.height / 2]; drag = null; pmap.classList.remove("drag"); }
    return MV.cursor;
  }
  function padNudge(dx, dy) { var c = padCursor(); c[0] = Math.max(0, Math.min(pmap.width, c[0] + dx)); c[1] = Math.max(0, Math.min(pmap.height, c[1] + dy)); mapDraw(); }
  if (window.LT_PAD) LT_PAD.menuStick = function (s, dt) {
    if (state !== "pause" || pauseMode !== "panel" || tab !== 0 || !ingame() || !MV.T) return false;
    var cur = Math.hypot(s.lx, s.ly), pan = Math.hypot(s.rx, s.ry), zk = s.r2 - s.l2;
    if (!cur && !pan && Math.abs(zk) < 0.08) return true;
    var c = padCursor(), T = MV.T, edge = 36;
    if (cur) {
      var v = 1100 * Math.pow(cur, 1.6) / cur * dt, over;
      c[0] += s.lx * v; c[1] += s.ly * v;
      over = c[0] < edge ? c[0] - edge : c[0] > pmap.width - edge ? c[0] - (pmap.width - edge) : 0;
      if (over) { MV.cx = T.cx + over / T.scale; c[0] -= over; }
      over = c[1] < edge ? c[1] - edge : c[1] > pmap.height - edge ? c[1] - (pmap.height - edge) : 0;
      if (over) { MV.cz = T.cz + over / T.scale; c[1] -= over; }
    }
    if (pan) { var pv = 900 * Math.pow(pan, 1.6) / pan * dt / T.scale; MV.cx = (MV.cx == null ? T.cx : MV.cx) + s.rx * pv; MV.cz = (MV.cz == null ? T.cz : MV.cz) + s.ry * pv; }
    if (Math.abs(zk) >= 0.08) zoomAt(c[0], c[1], Math.pow(3, zk * dt));
    mapSchedule(); return true;
  };
  ft.go.addEventListener("click", function () { travelGo(); });
  function travelGo() {
    var spot = ingame() ? GAME.getDestination() : null;
    if (!ingame() || ft.go.disabled || !spot || !spot.ok) { LT.ui.back(); return; }
    ft.go.disabled = true; LT.ui.select();
    closePause(function () { if (!GAME.fastTravel(spot, function () { clickToPlay(true); })) { GAME.resume(); clickToPlay(true); } });
  }

  /* brief: everything said around you and every tip, newest first */
  function renderBrief() {
    var ol = $(".brief .log"), L = ingame() ? GAME.brief() : [];
    ol.innerHTML = L.length ? L.map(function (b) { return '<li class="' + b.kind + '"><time>' + esc(b.at) + "</time><span>" + esc(b.text) + "</span></li>"; }).join("")
      : '<li class="empty">' + (ingame() ? "Nothing yet. What people say and the tips you get land here." : "Start Story Mode and what people say lands here.") + "</li>";
  }
  function renderStats() {
    var box = $(".stats"), L = ingame() ? GAME.stats() : [];
    box.innerHTML = L.length ? L.map(function (r) { return "<div><b>" + esc(r[1]) + "</b><span>" + esc(r[0]) + "</span></div>"; }).join("") : '<div class="wide"><span>Start Story Mode to keep stats.</span></div>';
    var prof = ingame() && GAME.profile ? GAME.profile() : null;
    var pCard = $(".p-profile");
    if (!pCard) return;
    pCard.classList.toggle("empty", !prof);
    if (prof) {
      $(".p-prof-name").textContent = prof.name;
      $(".p-lvl-num").textContent = prof.level;
      $(".p-xp-txt").textContent = prof.xp + " / " + prof.xpNext + " XP";
      $(".p-xp-fill").style.width = prof.xpPct + "%";
      var mv = $(".p-m-val");
      mv.textContent = prof.mental.label + " (" + (prof.mental.score > 0 ? "+" : "") + prof.mental.score + ")";
      mv.style.color = prof.mental.color;
      var md = $(".p-m-dot");
      md.style.left = prof.mental.pct + "%";
      md.style.background = prof.mental.color;
      $(".p-attrs").innerHTML = prof.attrs.map(function (a) {
        return '<div class="p-attr"><span>' + esc(a[0]) + '<em>' + a[1] + '</em></span><div class="p-abar"><i style="width:' + a[1] + '%;' + (a[2] ? "background:" + a[2] : "") + '"></i></div></div>';
      }).join("");
    }
    var mount = $(".p-char3d");
    var charP = prof ? prof.character : null;
    if (mount) {
      if (pauseViewMod && pauseViewMod.showPausePlayer) {
        pauseViewMod.showPausePlayer(mount, charP);
      } else {
        import(new URL("game/pauseview.js?v=dev", document.baseURI).href).then(function (m) {
          pauseViewMod = m;
          if (state === "pause" && pauseMode === "panel" && tab === 2) m.showPausePlayer(mount, charP);
        }).catch(function (e) { console.warn("Pause 3D view failed", e); });
      }
    }
  }

  /* settings: everything here is live and saved, organized by category */
  var SROWS = [
    { cat: "audio", k: "master", label: "Master volume", min: 0, max: 100, step: 10, bar: true, note: "Overall output level for music, voices, and world sound." },
    { cat: "audio", k: "music", label: "Music", min: 0, max: 100, step: 10, bar: true, note: "Radio stations, score, and menu soundtrack volume." },
    { cat: "audio", k: "sfx", label: "Sound effects", min: 0, max: 100, step: 10, bar: true, note: "Vehicles, weapons, ambience, and interface cues." },
    { cat: "audio", k: "voices", label: "Voices", min: 0, max: 100, step: 10, bar: true, note: "Dialogue, street chatter, and police dispatch." },

    { cat: "gameplay", k: "sens", label: "Mouse sensitivity", min: 20, max: 300, step: 10, fmt: function (v) { return (v / 100).toFixed(1) + "x"; }, note: "Camera and aiming speed when playing with a mouse." },
    { cat: "gameplay", k: "aimMode", label: "Targeting mode", choice: [["full", "Assisted Aim - Full"], ["partial", "Assisted Aim - Partial"], ["free_assist", "Free Aim - Assisted"], ["free", "Free Aim"]], note: "Full & Partial lock onto targets; nudge mouse up for headshots, Z/C or swipe to switch." },
    { cat: "gameplay", k: "aimStrength", label: "Lock-on strength", min: 20, max: 100, step: 10, fmt: function (v) { return v + "%"; }, note: "How strongly assisted aim tracks moving targets." },
    { cat: "gameplay", k: "aimZone", label: "Lock-on zone", choice: [["chest", "Center Mass"], ["head", "Head"], ["limb", "Limbs"]], note: "Default body region targeted when locking on." },
    { cat: "gameplay", k: "invert", label: "Invert look", bool: true, note: "Flips vertical camera pitch for mouse and controller." },
    { cat: "gameplay", k: "subtitles", label: "Subtitles", bool: true, note: "Show spoken dialogue and police broadcasts on screen." },
    { cat: "gameplay", k: "gore", label: "Gore", choice: [["full", "Full"], ["medium", "Medium"], ["low", "Low"], ["confetti", "Confetti"], ["none", "None"]], note: "Full: as real as it gets. Medium: blood only. Low: wounds, little blood. Confetti: a party (and toy weapons). None: nothing." },
    { cat: "gameplay", k: "language", label: "Strong language", choice: [["on", "On"], ["off", "Off"]], note: "On: people on the street curse like real people (no slurs, ever). Off: the same lines, cleaned up." },
    { cat: "gameplay", k: "police", label: "Police", choice: [["easy", "Easy"], ["normal", "Normal"], ["hard", "Hard"]], note: "Easy: slower to spot, slower radio, looser aim. Normal: balanced chase. Hard: sharp vision, aggressive PIT/box-in, lethal squads." },
    { cat: "gameplay", act: "tips", label: "Show tips again", actLabel: "Reset", note: "Re-enable contextual gameplay tutorials and hints." },

    { cat: "display", k: "fov", label: "Field of view", min: 55, max: 95, step: 5, fmt: function (v) { return v + "°"; }, note: "Horizontal camera field of view on foot and in vehicles." },
    { cat: "display", k: "shake", label: "Camera shake", bool: true, note: "Subtle camera impact on gunfire, collisions, and blasts." },
    { cat: "display", k: "motionBlur", label: "Motion blur", bool: true, note: "Slight directional & speed blur when turning fast or sprinting." },
    { cat: "display", k: "quality", label: "Graphics quality", choice: [["auto", "Auto"], ["verylow", "Performance"], ["low", "Balanced"], ["high", "High"], ["ultra", "Ultra"]], note: "Auto follows your frame rate. Balanced suits most Chromebooks. Performance trims distant detail and effects." },
    { cat: "display", k: "ragdoll", label: "Ragdolls", choice: [["on", "LGE: Pulse"], ["off", "Classic"]], note: "LGE: Pulse: active ragdolls plus procedural idle and reaction animation. Classic: plain ragdolls, no Pulse animation." },
    { cat: "display", k: "ps1", label: "Retro filter", bool: true, note: "Switch to sharp pixel edges and film grain. Leave off for smoother textures." },
    { cat: "display", k: "fpsLimit", label: "FPS limit", fmt: function (v) { return v ? v + " FPS" : "Auto"; }, note: "Auto follows graphics settings. Type 20–360 or adjust by 1 FPS. Press 0 or click the value for Auto." },
    { cat: "display", k: "fps", label: "Show FPS", bool: true, note: "Display live frame rate counter in the corner." },

    { cat: "controller", act: "pad", actLabel: "Pair", label: function () { var s = window.LT_PAD ? LT_PAD.state() : null; return !s ? "Controller" : s.paired ? "DualSense paired" : "Pair a DualSense"; },
      note: function () { var s = window.LT_PAD ? LT_PAD.state() : null; if (!s) return ""; if (s.paired) return (s.bt ? "Bluetooth" : "USB") + ": " + (s.hd ? "HD haptics" : "rumble emulation") + ", adaptive triggers, light bar. Click to pair another.";
        return (s.kind !== "none" ? s.name + " connected. " : "Xbox and other pads work as they are. ") + (s.webhid ? "Click (or press Enter) to unlock HD haptics, adaptive triggers and the light bar." : "DualSense extras need Chrome or Edge."); } },
    { cat: "controller", k: "padSens", label: "Controller look speed", min: 30, max: 300, step: 10, fmt: function (v) { return (v / 100).toFixed(1) + "x"; }, note: "Right-stick camera turn rate." },
    { cat: "controller", k: "padHaptics", label: "Controller vibration", min: 0, max: 150, step: 10, fmt: function (v) { return v ? v + "%" : "Off"; }, note: "Intensity of rumble and haptic feedback." },
    { cat: "controller", k: "padTriggers", label: "Adaptive triggers", bool: true, note: "DualSense trigger resistance; trigger rumble on Xbox pads." },
    { cat: "controller", k: "padLight", label: "Controller light bar", bool: true, note: "Health, the heartbeat and your wanted level, on the DualSense." },
    { cat: "controller", k: "padHD", label: "HD haptics", bool: true, note: "Experimental, DualSense over Bluetooth: streams real haptic waveforms (footsteps, road texture). Off uses rumble emulation." },
    { cat: "controller", k: "padHDFmt", label: "HD haptics signal", choice: [["u8", "Type A"], ["s8", "Type B"]], note: "Signal format for Bluetooth HD haptics. Switch and test if haptics feel weak or patchy." },
    { cat: "controller", act: "padusb", actLabel: "Enable", label: function () { return window.LT_PAD && LT_PAD.state().usb ? "HD haptics over USB: on" : "HD haptics over USB"; },
      note: "Best quality, and the way to get HD haptics on a Mac: connect the DualSense with a USB cable, then click. Nothing is recorded." },
    { cat: "controller", act: "padtest", actLabel: "Test", label: "Test HD haptics", note: function () { var P = window.LT_PAD, s = P && P.paired ? P.stats() : null; if (P && P.state().usb) return "Plays left, right, left, through the USB haptic channels (audio " + P.usbInfo() + ")."; return s ? (s.starved ? "The link couldn't keep up, so it's on rumble emulation. Click to retry. " : "Plays left, right, left. ") + "Stream: " + s.rate + " pkt/s, " + s.lat + " ms write, " + s.dropped + " dropped." : "Pair a DualSense over Bluetooth, or plug it in and turn on HD haptics over USB."; } }
  ];
  var SCAT_ORDER = ["controls", "audio", "gameplay", "display", "controller"];
  var scat = "audio", ssel = 0;
  var sCatBtns = $$(".s-cats button"), sScheme = $(".s-scheme"), sUl = $(".settings"), sNote = $(".s-note"), sIdx = $(".s-index"), sResetBtn = $(".s-reset-btn");

  function sVisible() {
    var out = [];
    for (var i = 0; i < SROWS.length; i++) if (SROWS[i].cat === scat) out.push(i);
    return out;
  }
  function setSettingsCat(cat, quiet) {
    if (SCAT_ORDER.indexOf(cat) < 0) cat = "audio";
    scat = cat; ssel = 0;
    if (!quiet) LT.ui.tab();
    renderSettings();
  }
  sCatBtns.forEach(function (b) {
    b.addEventListener("click", function () { setSettingsCat(b.dataset.cat); });
  });
  if (sResetBtn) sResetBtn.addEventListener("click", function () {
    LT_SET.reset(); LT.ui.select(); renderSettings();
  });

  function sval(r) {
    var v = LT_SET.get(r.k);
    if (r.choice) { for (var i = 0; i < r.choice.length; i++) if (r.choice[i][0] === v) return r.choice[i][1]; return String(v); }
    if (r.bar) return '<span class="bar"><i style="width:' + v + '%"></i></span> ' + v;
    return r.fmt ? r.fmt(v) : String(v);
  }
  function renderSettings() {
    sCatBtns.forEach(function (b) {
      var on = b.dataset.cat === scat;
      b.classList.toggle("sel", on);
      b.setAttribute("aria-selected", on ? "true" : "false");
    });
    if (scat === "controls") {
      if (sScheme) sScheme.hidden = false;
      if (sUl) sUl.hidden = true;
      if (sIdx) sIdx.textContent = "SCHEME";
      if (sNote) sNote.textContent = "Default Keyboard & Mouse and DualSense bindings for The Vela Keys.";
      return;
    }
    if (sScheme) sScheme.hidden = true;
    if (sUl) sUl.hidden = false;
    var vis = sVisible();
    if (ssel >= vis.length) ssel = 0;
    sUl.innerHTML = vis.map(function (idx, pos) {
      var r = SROWS[idx];
      var lab = typeof r.label === "function" ? r.label() : r.label;
      var right;
      if (r.act) {
        right = '<span class="s-act-pill">' + esc(r.actLabel || "Select") + "</span>";
      } else if (r.bool) {
        var on = !!LT_SET.get(r.k);
        right = '<span class="sv"><span class="s-pill' + (on ? " on" : "") + '"><span class="s-pill-txt">' + (on ? "On" : "Off") + '</span><span class="s-pill-track"><i></i></span></span></span>';
      } else {
        right = '<span class="sv"><button type="button" data-d="-1" aria-label="Less">‹</button><em>' + sval(r) + '</em><button type="button" data-d="1" aria-label="More">›</button></span>';
      }
      return '<li data-pos="' + pos + '" data-i="' + idx + '" class="' + (pos === ssel ? "sel" : "") + (r.act ? " act" : "") + '"><span class="s-label">' + esc(lab) + "</span>" + right + "</li>";
    }).join("");
    var cur = sUl.querySelector("li.sel"); if (cur && cur.scrollIntoView) cur.scrollIntoView({ block: "nearest" });
    var activeRow = vis.length ? SROWS[vis[ssel]] : null;
    if (sIdx) sIdx.textContent = vis.length ? (ssel + 1) + " / " + vis.length : "";
    if (sNote) {
      var note = activeRow ? (typeof activeRow.note === "function" ? activeRow.note() : activeRow.note) : "";
      sNote.textContent = note || "";
    }
  }
  var fpsDigits = "", fpsUntil = 0;
  function sChange(idx, d) {
    var r = SROWS[idx]; if (!r) return;
    if (r.act === "tips") { try { localStorage.removeItem("lowtide_tips"); } catch (e) { /* */ } LT.ui.select(); r.label = "Tips will show again"; renderSettings(); return; }
    if (r.act === "pad") { LT.ui.select(); if (window.LT_PAD) LT_PAD.pair().then(renderSettings); return; }
    if (r.act === "padusb") { LT.ui.select(); if (window.LT_PAD) LT_PAD.usbHaptics().then(renderSettings); return; }
    if (r.act === "padtest") { if (window.LT_PAD) { LT_PAD.test(); setTimeout(renderSettings, 900); } return; }
    var v = LT_SET.get(r.k);
    if (r.k === "fpsLimit") {
      fpsDigits = "";
      v = !d ? 0 : !v ? 60 : v + d;
      if (v < 20 || v > 360) v = 0;
    } else if (r.bool) v = !v;
    else if (r.choice) { var k = 0; r.choice.forEach(function (c, j) { if (c[0] === v) k = j; }); v = r.choice[(k + (d || 1) + r.choice.length) % r.choice.length][0]; }
    else v = Math.max(r.min, Math.min(r.max, v + (d || 1) * r.step));
    LT_SET.set(r.k, v); LT.ui.move(); renderSettings();
  }
  sUl.addEventListener("click", function (e) {
    var li = e.target.closest("li"); if (!li) return;
    ssel = +li.dataset.pos;
    var idx = +li.dataset.i;
    var b = e.target.closest("button"); var r = SROWS[idx];
    if (b) sChange(idx, +b.dataset.d); else if (r.k === "fpsLimit") sChange(idx, 0); else if (r.bool || r.act || r.choice) sChange(idx, 1); else renderSettings();
  });
  function settingsKey(k) {
    if (k === "r" || k === "R") { LT_SET.reset(); LT.ui.select(); renderSettings(); return; }
    if (scat === "controls") {
      if (k === "ArrowRight" || k === "d" || k === "D") setSettingsCat(SCAT_ORDER[1]);
      else if (k === "ArrowLeft" || k === "a" || k === "A") setSettingsCat(SCAT_ORDER[SCAT_ORDER.length - 1]);
      return;
    }
    var vis = sVisible(); if (!vis.length) return;
    if (SROWS[vis[ssel]].k === "fpsLimit") {
      if (/^[0-9]$/.test(k)) {
        var now = performance.now();
        if (now > fpsUntil) fpsDigits = "";
        fpsDigits += k;
        fpsUntil = now + 1500;
        var value = Number(fpsDigits);
        if (value === 0 || value >= 20 && value <= 360) {
          LT_SET.set("fpsLimit", value);
          renderSettings();
        }
        if (!value || value > 36) fpsDigits = "";
        return;
      }
      if (k === "Enter" || k === " ") { fpsDigits = ""; return; }
    }
    fpsDigits = "";
    if (k === "ArrowDown" || k === "s" || k === "S") { ssel = (ssel + 1) % vis.length; LT.ui.move(); renderSettings(); }
    else if (k === "ArrowUp" || k === "w" || k === "W") { ssel = (ssel - 1 + vis.length) % vis.length; LT.ui.move(); renderSettings(); }
    else if (k === "ArrowRight" || k === "d" || k === "D") sChange(vis[ssel], 1);
    else if (k === "ArrowLeft" || k === "a" || k === "A") sChange(vis[ssel], -1);
    else if (k === "Enter" || k === " ") sChange(vis[ssel], 1);
  }

  /* game: resume, the map, back to the title */
  var gsel = 0;
  function gacts() {
    return ingame() ? [
      { label: "Resume", sub: "Back to Vela Keys", go: function () { closePause(); } },
      { label: "Map and fast travel", sub: GAME.travelBlock() || "Ready", go: function () { enterPanel(0); } },
      { label: "Quit to title", sub: NET ? "Leaves the server. Your money and stats are saved" : "Unsaved progress on the island is lost", go: function () { if (NET) return NET.ui.leave(); location.href = location.pathname + "?scene=menu"; } }
    ] : [{ label: "Back", sub: "To the main menu", go: function () { closePause(); } }];
  }
  function renderGame() {
    var A = gacts(); gsel = Math.min(gsel, A.length - 1);
    $(".g-acts").innerHTML = A.map(function (a, i) { return '<li data-i="' + i + '" class="' + (i === gsel ? "sel" : "") + '">' + a.label + "<small>" + esc(a.sub) + "</small></li>"; }).join("");
  }
  $(".g-acts").addEventListener("click", function (e) { var li = e.target.closest("li"); if (!li) return; gsel = +li.dataset.i; LT.ui.select(); gacts()[gsel].go(); });
  function gameKey(k) {
    var A = gacts();
    if (k === "ArrowDown" || k === "s" || k === "S") { gsel = (gsel + 1) % A.length; LT.ui.move(); renderGame(); }
    else if (k === "ArrowUp" || k === "w" || k === "W") { gsel = (gsel - 1 + A.length) % A.length; LT.ui.move(); renderGame(); }
    else if (k === "Enter" || k === " ") { LT.ui.select(); A[gsel].go(); }
  }

  /* ---- input ---- */
  document.addEventListener("keydown", function (e) {
    var k = e.key;
    if ($("#credits").open) {
      if (k === "Escape" || k === "Enter" || k === " ") { e.preventDefault(); $("#credits").close(); LT.ui.tab(); }
      return;
    }
    if (state !== "gate" && !document.fullscreenElement && !fullscreen.tried) { fullscreen.tried = true; fullscreen(); }
    if (state === "gate") { if (!e.repeat) begin(); return; }
    if (state === "intro" && el.film.classList.contains("on") && !V.intro.paused &&
        !e.repeat && (k === "Escape" || k === " " || k === "Enter")) {
      e.preventDefault();
      LT.cutIntro();
      if (!FILM.armed) LT.startTitle();
      toTitleFromFilm();
      return;
    }
    if (state === "title") { if (k === "Enter" || k === " ") openMenu(); return; }
    if (state === "menu") {
      if (k === "ArrowDown" || k === "s" || k === "S") { e.preventDefault(); setSel(sel + 1); }
      else if (k === "ArrowUp" || k === "w" || k === "W") { e.preventDefault(); setSel(sel - 1); }
      else if (k === "Enter" || k === " ") choose();
      return;
    }
    if (state === "game") {
      if (k === "Escape") openPause("hub");
      else if ((k === "m" || k === "M") && !e.repeat && GAME && !GAME.traveling) openPause(0);   // the map
      return;
    }
    if (state === "load-error") { if (k === "Enter" || k === " " || k === "r" || k === "R") location.reload(); return; }
    if (state === "creator" || state === "loading-game" || state === "online") return;
    if (state === "pause") {
      if (pauseMode === "hub") {
        if (k === "ArrowDown" || k === "s" || k === "S") { e.preventDefault(); setHubSel(hubSel + 1); }
        else if (k === "ArrowUp" || k === "w" || k === "W") { e.preventDefault(); setHubSel(hubSel - 1); }
        else if (k === "Enter" || k === " ") { e.preventDefault(); activateHub(); }
        else if (k === "Escape" || k === "Backspace") closePause();
        else if ((k === "m" || k === "M") && !e.repeat) { pauseFromHub = true; enterPanel(0); }
        return;
      }
      var nav = k === "ArrowUp" || k === "ArrowDown" || k === "ArrowLeft" || k === "ArrowRight" || k === "Enter" || k === " " || k === "w" || k === "W" || k === "s" || k === "S" || k === "a" || k === "A" || k === "d" || k === "D";
      var pad = !!e.fromPad;   // a controller changes pages with the bumpers only (they type Q / E)
      if (k === "e" || k === "E") setTab(tab + 1);
      else if (k === "q" || k === "Q") setTab(tab - 1);
      else if (k === "Escape" || k === "Backspace") {
        if (pauseFromHub) showHub();
        else closePause();
      }
      else if (tab === 0 && pad && ingame()) {
        if (k === "Enter") { e.preventDefault(); padPick(); }
        else if (k === "ArrowUp") padNudge(0, -24); else if (k === "ArrowDown") padNudge(0, 24);
        else if (k === "ArrowLeft") padNudge(-24, 0); else if (k === "ArrowRight") padNudge(24, 0);
        else if ((k === "m" || k === "M") && !e.repeat) closePause();
      }
      else if (tab === 3 && (nav || /^[0-9]$/.test(k) || k === "r" || k === "R")) { e.preventDefault(); settingsKey(k); }
      else if (tab === 4 && nav && k !== "ArrowRight" && k !== "ArrowLeft") { e.preventDefault(); gameKey(k); }
      else if (tab === 0 && k === "Enter") { e.preventDefault(); travelGo(); }
      else if (tab === 0 && (k === "x" || k === "X") && !e.repeat) clearDest();
      else if (tab === 0 && (k === "v" || k === "V") && !e.repeat) { setMapTilt(!mapTilted); LT.ui.tab(); }
      else if (tab === 0 && (k === "c" || k === "C") && !e.repeat) mapRecenter();
      else if (tab === 0 && (k === "m" || k === "M") && !e.repeat) closePause();
      else if (k === "ArrowRight" && !pad) setTab(tab + 1);
      else if (k === "ArrowLeft" && !pad) setTab(tab - 1);
    }
  });
  el.gate.addEventListener("click", begin);
  el.title.addEventListener("click", function () { if (state === "title") openMenu(); });
  items.forEach(function (li, k) {
    li.addEventListener("mouseenter", function () { if (state === "menu" && sel !== k) setSel(k); });
    li.addEventListener("click", function (e) { e.stopPropagation(); if (state === "menu") { setSel(k, true); choose(); } });
  });
  tabs.forEach(function (b, k) { b.addEventListener("click", function () { if (k !== tab || pauseMode !== "panel") enterPanel(k); }); });
  $$(".p-bump").forEach(function (b, k) { b.addEventListener("click", function () { if (state === "pause" && pauseMode === "panel") setTab(tab + (k ? 1 : -1)); }); });
  function relayout() {
    placeLogo();
    if (state === "menu" || state === "pause") { menuLogo(1); setSel(sel, true); }
    if (state === "pause" && pauseMode === "panel") setTab(tab, true, true);
  }
  addEventListener("resize", relayout);
  if (document.fonts && document.fonts.ready) document.fonts.ready.then(relayout);

  // Render mode: tools/render-intro.js drives this frame by frame.
  if (RENDER) {
    document.documentElement.classList.add("render", "render-" + RENDER);
    VCLOCK = 0; T0 = 0; S.manual(clock, 0.03);
    window.__render = {
      ready: (document.fonts ? document.fonts.ready : Promise.resolve()).then(function () {
        if (RENDER === "intro") { show("studio"); slate(); titleSeq(); cue(C.cover, oceanUp); return { seconds: C.hit }; }
        show("title"); placeLogo(); S.start(); S.exposure(1, 0); return { seconds: 12 };
      }),
      frame: function (t) {
        for (;;) {   // fire cues in order, each at its own exact time
          pending.sort(function (a, b) { return a.s - b.s; });
          if (!pending.length || pending[0].s > t + 1e-6) break;
          var c = pending.shift(); VCLOCK = c.s * 1000; c.fn();
        }
        VCLOCK = t * 1000;
        document.getAnimations().forEach(function (a) {
          if (a.__born === undefined) { a.pause(); a.currentTime = t * 1000; }
          else a.currentTime = Math.max(0, (t - a.__born) * 1000);
        });
        S.renderAt();
      }
    };
    return;
  }

  // QA deep links & Quit-to-title: ?scene=title | reveal | menu | pause (&tab=0..4 &cat=controls|audio|gameplay|display|controller)
  var sp = new URLSearchParams(location.search), q = sp.get("scene");
  if (q) {
    filmed = true; el.title.classList.add("filmed");
    V.bg.src = MEDIA + "ocean.mp4"; V.bg.play().catch(function () {});
    show("title"); placeLogo(); state = "title";
    if (q === "reveal") { T0 = clock(); logoReveal(0.3); tagIn(2.05, 1700); pressIn(3.3); }
    else if (q !== "title") openMenu(true);
    if (q === "online") { var to = sp.get("to"); history.replaceState(null, "", location.pathname + "?scene=menu"); startOnline(/^(quick|new|[A-Z2-9]{5})$/.test(to || "") ? to : ""); }
    if (q === "pause") {
      var qTab = sp.get("tab"), qCat = sp.get("cat");
      if (qCat) setSettingsCat(qCat, true);
      openPause(qTab !== null ? +qTab : "hub");
    }
    var menuAudStarted = false;
    var startMenuAudio = function () {
      try { if (!LT.ctx) LT.init(); } catch (e) { console.warn("Offshore: audio", e); }
      if (LT.ctx && LT.ctx.state === "suspended") LT.ctx.resume().catch(function () {});
      if (menuAudStarted) return;
      menuAudStarted = true;
      LT.loadBaked({
        loop: MEDIA + "theme.mp3?v=dev",
        song: MEDIA + "loading.mp3?v=dev",
        songEnd: MEDIA + "loading-end.mp3?v=dev",
        pause: MEDIA + "pause.mp3?v=dev"
      }).then(function () {
        if (state === "title" || state === "menu" || (state === "pause" && base !== "game")) LT.startTitle();
      }).catch(function () { menuAudStarted = false; });
    };
    // Try starting immediately (works seamlessly when returning to title from pause on same origin)
    startMenuAudio();
    var wakeAudio = function () {
      removeEventListener("pointerdown", wakeAudio, true);
      removeEventListener("keydown", wakeAudio, true);
      startMenuAudio();
    };
    addEventListener("pointerdown", wakeAudio, true);
    addEventListener("keydown", wakeAudio, true);
  } else if (!desktop()) {
    state = "blocked"; el.gate.classList.add("mobile");
    el.gateBtn.textContent = "Desktop only";
  } else prepMedia();
})();
