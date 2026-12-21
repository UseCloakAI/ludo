/* Director Mode settings: the game reads these instead of the player's saved settings.
   Always the Ultra preset, retro filter off, no HUD tips; nothing is saved to the player's storage. */
(function () {
  "use strict";
  var S = { master: 100, music: 0, sfx: 100, voices: 100, sens: 100, aimMode: "partial", aimStrength: 80, aimZone: "chest", invert: false, fov: 70,
    shake: false, motionBlur: true, subtitles: false, pixels: 270, quality: "ultra", ps1: false, ps1Grit: "off", fps: false, fpsLimit: 0,
    padSens: 100, padHaptics: 0, padTriggers: false, padLight: false, padHD: false, padHDFmt: "u8", gore: "full", language: "on", police: "easy", ragdoll: "on" };
  var subs = [];
  window.LT_SET = {
    defaults: Object.assign({}, S), isChromebook: false, isMacChrome: false, director: true,
    get: function (k) { return S[k]; }, all: function () { return S; },
    set: function (k, v) { S[k] = v; subs.forEach(function (f) { try { f(k, v, S); } catch (e) { console.warn(e); } }); },
    reset: function () {}, on: function (f) { subs.push(f); try { f(null, null, S); } catch (e) { console.warn(e); } }
  };
})();
