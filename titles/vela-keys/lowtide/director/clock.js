/* Director Mode: one seed and one clock for the whole simulation.
   Load this as the first script on the page, before any game module. It replaces Math.random with a
   seeded generator, and once the city has loaded it moves performance.now, Date.now, timers and idle
   callbacks onto a simulated clock that only advances when the director steps a frame. The same seed
   and the same script then give the same city, the same traffic and the same crash, however slowly
   the frames are drawn and wherever the cameras are. */
(function () {
  "use strict";
  var q = new URLSearchParams(location.search);
  function mulberry(a) {
    return function () { a |= 0; a = (a + 0x6d2b79f5) | 0; var t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  }
  var realNow = performance.now.bind(performance), realDate = Date.now, realST = setTimeout.bind(window), realCT = clearTimeout.bind(window),
    realSI = setInterval.bind(window), realCI = clearInterval.bind(window), realRIC = window.requestIdleCallback ? window.requestIdleCallback.bind(window) : null,
    realCIC = window.cancelIdleCallback ? window.cancelIdleCallback.bind(window) : null;
  var C = {
    seed: parseInt(q.get("seed") || "42", 10) || 42,
    virtual: false, ms: 0, epoch: 0, queue: [], nextId: 1,
    real: { now: realNow, date: realDate, setTimeout: realST, clearTimeout: realCT, setInterval: realSI, clearInterval: realCI },
    gen: null, side: mulberry(7), drawing: false,
    reseed: function (s) { C.seed = s | 0; C.sim = mulberry(C.seed); C.gen = C.virtual && !C.stepping ? C.side : C.sim; },
    // once frozen, the simulation's random numbers are only drawn inside a step; anything that runs between steps
    // (a worker's reply, an idle callback, a load finishing while a frame is saved) draws from its own stream
    step: function (fn) { var g = C.gen; C.gen = C.sim; C.stepping = true; try { return fn(); } finally { C.gen = g; C.stepping = false; } },
    // run fn with its own random numbers so it never shifts the simulation's (audio, UI)
    // anything that only draws (and the timers it sets) gets its own random numbers and never moves the simulation's
    aside: function (fn) { var g = C.gen, d = C.drawing; C.gen = C.side; C.drawing = true; try { return fn(); } finally { C.gen = g; C.drawing = d; } },
    stepping: false, sim: null,
    // from here on time only moves when the director steps it
    freeze: function () { if (C.virtual) return; C.ms = realNow(); C.epoch = realDate() - C.ms; C.virtual = true; C.gen = C.side; },
    advance: function (ms) {
      var until = C.ms + ms;
      for (;;) {
        var best = -1;
        for (var i = 0; i < C.queue.length; i++) if (C.queue[i].at <= until && (best < 0 || C.queue[i].at < C.queue[best].at || (C.queue[i].at === C.queue[best].at && C.queue[i].id < C.queue[best].id))) best = i;
        if (best < 0) break;
        var job = C.queue[best];
        if (job.at > C.ms) C.ms = job.at;
        if (job.every) job.at += job.every; else C.queue.splice(best, 1);
        try { if (job.aside) C.aside(function () { job.fn.apply(null, job.args); }); else job.fn.apply(null, job.args); } catch (e) { console.warn("Director: timer", e); }
      }
      C.ms = until;
    }
  };
  C.reseed(C.seed);
  Math.random = function () { return C.gen(); };
  performance.now = function () { return C.virtual ? C.ms : realNow(); };
  Date.now = function () { return C.virtual ? Math.floor(C.epoch + C.ms) : realDate(); };
  function add(fn, ms, args, every) {
    if (typeof fn !== "function") return 0;
    var id = -(C.nextId++);
    C.queue.push({ id: id, fn: fn, args: args, at: C.ms + Math.max(0, +ms || 0), every: every ? Math.max(1, +ms || 0) : 0, aside: !!C.drawing });
    return id;
  }
  function drop(id) { for (var i = 0; i < C.queue.length; i++) if (C.queue[i].id === id) { C.queue.splice(i, 1); return true; } return false; }
  window.setTimeout = function (fn, ms) { var a = Array.prototype.slice.call(arguments, 2); return C.virtual ? add(fn, ms, a, false) : realST.apply(null, [fn, ms].concat(a)); };
  window.setInterval = function (fn, ms) { var a = Array.prototype.slice.call(arguments, 2); return C.virtual ? add(fn, ms, a, true) : realSI.apply(null, [fn, ms].concat(a)); };
  window.clearTimeout = function (id) { if (id < 0) drop(id); else realCT(id); };
  window.clearInterval = function (id) { if (id < 0) drop(id); else realCI(id); };
  if (realRIC) {
    window.requestIdleCallback = function (fn, o) { return C.virtual ? add(function () { fn({ didTimeout: false, timeRemaining: function () { return 8; } }); }, 16, [], false) : realRIC(fn, o); };
    window.cancelIdleCallback = function (id) { if (id < 0) drop(id); else if (realCIC) realCIC(id); };
  }
  window.DIRECTOR_CLOCK = C;
})();
