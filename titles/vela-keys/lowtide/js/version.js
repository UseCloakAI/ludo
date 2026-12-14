/* The game's version (0.1.0-alpha ...), from releases.json: the same file Ludo reads the release notes from.
   Shown in the title screen's footer next to the studio, and kept on window.LT_VERSION. */
(function () {
  "use strict";
  fetch("releases.json?v=dev").then(function (r) { return r.ok ? r.json() : null; }).then(function (d) {
    var v = d && d.releases && d.releases[0] && d.releases[0].version;
    if (!v) return;
    window.LT_VERSION = v;
    var by = document.querySelector("#title .hud-foot .by");
    if (!by) return;
    var s = document.createElement("span"); s.className = "ver"; s.textContent = "v" + v;
    by.appendChild(s);
  }).catch(function () {});
})();
