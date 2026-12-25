/* Settings: one small store the menus write and the audio and game read.
   Saved in localStorage; everything works without it (private windows). */
(function () {
  "use strict";
  var KEY = "lowtide_settings";
  var isChromeOS = /\bCrOS\b/i.test(navigator.userAgent || "") || !!(navigator.userAgentData && /Chrome\s*OS/i.test(navigator.userAgentData.platform || ""));
  var isMacChrome = /\bMacintosh\b|\bMac OS X\b/i.test(navigator.userAgent || "") && /\bChrome\//i.test(navigator.userAgent || "");
  var DEF = { master: 100, music: 70, sfx: 100, voices: 100, sens: 100, aimMode: "partial", aimStrength: 80, aimZone: "chest", invert: false, fov: 70, shake: true, motionBlur: !isChromeOS, subtitles: true, pixels: 270, quality: isChromeOS ? "low" : "auto", ps1: false, ps1Grit: "classic", fps: false, fpsLimit: 0,
    padSens: 100, padHaptics: 100, padTriggers: true, padLight: true, padHD: true, padHDFmt: "u8", gore: "full", language: "on", police: "easy", ragdoll: "on" };
  var S = {}, subs = [];
  Object.keys(DEF).forEach(function (k) { S[k] = DEF[k]; });
  try { var saved = JSON.parse(localStorage.getItem(KEY) || "{}"); Object.keys(DEF).forEach(function (k) { if (saved[k] !== undefined) S[k] = saved[k]; }); } catch (e) { /* defaults */ }
  S.ps1 = false;   // the retro filter is gone: saves that had it on must not bring it back
  if (!Number.isInteger(S.fpsLimit) || S.fpsLimit < 20 || S.fpsLimit > 360) S.fpsLimit = 0;
  if (S.ragdoll === "auto" || S.ragdoll === "heavy" || S.ragdoll === "light") S.ragdoll = "on";   // the old Pulse Instinct choices: Instinct is gone, LGE: Pulse takes over
  // Chromebooks: motion blur starts off. Saves made before this default existed hold motionBlur:true, so turn it off once;
  // after that the player's own choice in Settings sticks.
  if (isChromeOS) { try { if (!localStorage.getItem("lowtide_mb_auto")) { S.motionBlur = false; localStorage.setItem("lowtide_mb_auto", "1"); localStorage.setItem(KEY, JSON.stringify(S)); } } catch (e) { /* private window: the default already covers it */ } }
  function syncLowUI() { if (document.body) document.body.classList.toggle("low-ui", isChromeOS || S.quality === "low" || S.quality === "verylow"); }
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", syncLowUI); else syncLowUI();
  // Ludo leaves High's textures out on Chromebooks. Choosing High asks for them: they download once the player is back in Ludo.
  function askHigh(q) {
    if (!isChromeOS || (q !== "high" && q !== "ultra")) return;
    try { var p = JSON.parse(localStorage.getItem("ludo.packs") || "{}"), l = p["vela-keys"] || []; if (l.indexOf("high") < 0) { p["vela-keys"] = l.concat("high"); localStorage.setItem("ludo.packs", JSON.stringify(p)); } } catch (e) { /* not kept */ }
  }
  function save() { try { localStorage.setItem(KEY, JSON.stringify(S)); } catch (e) { /* not kept */ } }
  function tell(k) { syncLowUI(); subs.forEach(function (f) { try { f(k, S[k], S); } catch (e) { console.warn(e); } }); }
  window.LT_SET = {
    defaults: DEF,
    isChromebook: isChromeOS,
    isMacChrome: isMacChrome,
    get: function (k) { return S[k]; },
    all: function () { return S; },
    set: function (k, v) { S[k] = v; save(); if (k === "quality") askHigh(v); tell(k); },
    reset: function () { Object.keys(DEF).forEach(function (k) { S[k] = DEF[k]; }); save(); tell(null); },
    // f(key, value, all) now and on every change
    on: function (f) { subs.push(f); try { f(null, null, S); } catch (e) { console.warn(e); } }
  };
})();
