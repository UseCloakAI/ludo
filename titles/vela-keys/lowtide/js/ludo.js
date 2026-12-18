/* Ludo bridge: when the game runs inside Ludo (the game console app), this is how the player reaches Ludo's
   quick menu from the game, and how Quit goes back to Ludo.

   Quick menu, three ways:
   - the mouse pushed against the left edge of the screen (when it isn't captured): a Ludo tab slides out with a
     2 second ring; hold it there until the ring fills
   - the ` key (or Home)
   - holding Create / Share (View on Xbox): js/pad.js fires "ludo-quick"; a short press is still the map

   Ludo answers by pausing the game (js/intro.js listens for {ludo:"pause"} / {ludo:"resume"}).
   Outside Ludo, Quit opens Ludo straight to its home screen, and a card offers to move the player to Ludo:
   every save key (lowtide_*) is packed into the link's fragment (never sent to a server), Ludo writes them into
   its own storage, then installs the game. */
(function () {
  "use strict";
  var LUDO = "https://ludo.usecloak.org/";
  var HOSTED = window.parent !== window;
  function post(m) { try { window.parent.postMessage({ ludo: m }, "*"); } catch (e) {} }
  // Ludo holds the game's input while its menu is up (it sets __ludoHeld): nothing here should fire then
  function held() { return !!window.__ludoHeld; }
  function quick() { if (HOSTED && !held()) { disarm(); post("quick"); } }
  function quit() { if (HOSTED) post("quit"); else location.href = LUDO + "?home"; }
  window.LT_LUDO = { hosted: HOSTED, quick: quick, quit: quit };
  if (!HOSTED) { offerLudo(); return; }

  addEventListener("keydown", function (e) {
    if ((e.code === "Backquote" || e.key === "Home") && !e.repeat && !held()) { e.preventDefault(); e.stopImmediatePropagation(); quick(); }
  }, true);
  addEventListener("ludo-quick", quick);

  /* ---- the left edge ---- */
  var HOLD = 2000, armed = false, timer = 0, tab = null;
  var css = "#ludo-edge{position:fixed;left:0;top:50%;z-index:99999;width:64px;height:64px;margin-top:-32px;border-radius:0 18px 18px 0;" +
    "background:rgba(14,14,18,.88);backdrop-filter:blur(10px);box-shadow:0 8px 30px rgba(0,0,0,.45);display:grid;place-items:center;" +
    "transform:translateX(-110%);transition:transform .32s cubic-bezier(.22,.61,.36,1);pointer-events:none}" +
    "#ludo-edge.on{transform:none}" +
    "#ludo-edge svg{position:absolute;inset:6px;width:52px;height:52px;transform:rotate(-90deg)}" +
    "#ludo-edge circle{fill:none;stroke-width:3}#ludo-edge .tr{stroke:rgba(255,255,255,.14)}" +
    "#ludo-edge .rg{stroke:#fff;stroke-linecap:round;stroke-dasharray:138.2;stroke-dashoffset:138.2}" +
    "#ludo-edge.on .rg{transition:stroke-dashoffset " + HOLD + "ms linear;stroke-dashoffset:0}" +
    "#ludo-edge .mk{width:24px;height:24px;color:#fff}" +
    "#ludo-edge small{position:absolute;left:72px;white-space:nowrap;font:500 13px/1 Chivo,system-ui,sans-serif;color:#fff;background:rgba(14,14,18,.88);padding:8px 10px;border-radius:8px;opacity:0;transition:opacity .3s .2s}" +
    "#ludo-edge.on small{opacity:1}";
  function build() {
    var st = document.createElement("style"); st.textContent = css; document.head.appendChild(st);
    tab = document.createElement("div"); tab.id = "ludo-edge"; tab.setAttribute("aria-hidden", "true");
    tab.innerHTML = '<svg viewBox="0 0 52 52"><circle class="tr" cx="26" cy="26" r="22"/><circle class="rg" cx="26" cy="26" r="22"/></svg>' +
      '<svg class="mk" viewBox="0 0 100 100" style="position:static;transform:none"><rect x="16" y="10" width="24" height="80" rx="12" fill="currentColor"/>' +
      '<path d="M52 34 A12 12 0 0 1 71.2 24.4 A32 32 0 0 1 71.2 75.6 A12 12 0 0 1 52 66 Z" fill="currentColor"/></svg><small>Ludo</small>';
    document.body.appendChild(tab);
  }
  function arm() {
    if (armed || held() || document.pointerLockElement) return;
    if (!tab) build();
    armed = true; void tab.offsetWidth; tab.classList.add("on");
    timer = setTimeout(quick, HOLD);
  }
  function disarm() { if (!armed) return; armed = false; clearTimeout(timer); if (tab) tab.classList.remove("on"); }
  addEventListener("mousemove", function (e) {
    if (document.pointerLockElement) return disarm();
    if (e.clientX <= 3) arm(); else if (e.clientX > 48) disarm();
  }, true);
  // the pointer leaving the window over the left edge still counts as being there
  document.addEventListener("mouseout", function (e) { if (!e.relatedTarget && e.clientX <= 3) arm(); else if (!e.relatedTarget) disarm(); });
  document.addEventListener("pointerlockchange", function () { if (document.pointerLockElement) disarm(); });
  addEventListener("blur", disarm);

  /* ---- outside Ludo: offer the move ---- */
  function pack() {
    var o = {};
    for (var i = 0; i < localStorage.length; i++) { var k = localStorage.key(i); if (/^lowtide_/.test(k) && k !== "lowtide_ludo") o[k] = localStorage.getItem(k); }
    var bytes = new TextEncoder().encode(JSON.stringify(o)), bin = "";
    for (var j = 0; j < bytes.length; j++) bin += String.fromCharCode(bytes[j]);
    return btoa(bin).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
  }
  function offerLudo() {
    var st; try { st = JSON.parse(localStorage.getItem("lowtide_ludo") || "{}"); } catch (e) { st = {}; }
    if (st.later && Date.now() - st.later < 3 * 864e5) return;   // "Not Now": ask again in three days
    var moved = !!st.moved;
    var css = "#ludo-move{position:fixed;right:var(--gut,28px);bottom:max(78px,11vh);z-index:99999;width:min(380px,calc(100vw - 40px));padding:20px 20px 18px;border-radius:2px;" +
      "background:rgba(16,16,22,.92);backdrop-filter:blur(14px);border:1px solid rgba(255,255,255,.1);box-shadow:0 18px 50px rgba(0,0,0,.5);color:#F7F2EA;" +
      "font:400 14px/1.45 Chivo,system-ui,sans-serif;opacity:0;transform:translateY(14px);transition:opacity .45s,transform .45s cubic-bezier(.22,.61,.36,1)}" +
      "#ludo-move.on{opacity:1;transform:none}#ludo-move .hd{display:flex;align-items:center;gap:12px;margin-bottom:8px}" +
      "#ludo-move .mk{width:36px;height:36px;border-radius:10px;background:#fff;color:#111;display:grid;place-items:center;flex:none}#ludo-move .mk svg{width:20px;height:20px}" +
      "#ludo-move b{font-weight:700;font-size:15px}#ludo-move p{margin:0;color:rgba(247,242,234,.72)}" +
      "#ludo-move .bt{display:flex;gap:10px;margin-top:16px}#ludo-move button{font:600 13px Chivo,system-ui,sans-serif;border:0;border-radius:2px;padding:10px 16px;cursor:pointer;color:#F7F2EA;background:rgba(255,255,255,.1)}" +
      "#ludo-move button.go{background:#fff;color:#111}#ludo-move button:hover{filter:brightness(1.15)}#ludo-move button:disabled{opacity:.6;cursor:default}";
    var st2 = document.createElement("style"); st2.textContent = css; document.head.appendChild(st2);
    var c = document.createElement("div"); c.id = "ludo-move"; c.setAttribute("role", "dialog"); c.setAttribute("aria-label", "Move to Ludo");
    c.innerHTML = '<div class="hd"><span class="mk"><svg viewBox="0 0 100 100"><rect x="16" y="10" width="24" height="80" rx="12" fill="currentColor"/><path d="M52 34 A12 12 0 0 1 71.2 24.4 A32 32 0 0 1 71.2 75.6 A12 12 0 0 1 52 66 Z" fill="currentColor"/></svg></span>' +
      "<b>" + (moved ? "The Vela Keys lives in Ludo now" : "The Vela Keys is moving to Ludo") + "</b></div>" +
      "<p>" + (moved ? "Your save is in Ludo. Play there for offline play, controller setup and updates." :
        "Ludo installs the game on this computer so it runs offline, sets up your controller and keeps it updated. Your save comes with you.") + "</p>" +
      '<div class="bt"><button class="go">' + (moved ? "Open Ludo" : "Move to Ludo") + '</button><button class="no">Not Now</button></div>';
    // the title screen starts on any click or key: keep this card's clicks to itself
    ["pointerdown", "mousedown", "click", "keydown"].forEach(function (t) { c.addEventListener(t, function (e) { e.stopPropagation(); }); });
    c.querySelector(".no").addEventListener("click", function () {
      st.later = Date.now(); localStorage.setItem("lowtide_ludo", JSON.stringify(st));
      c.classList.remove("on"); setTimeout(function () { c.remove(); }, 500);
    });
    c.querySelector(".go").addEventListener("click", function () {
      var b = this; b.disabled = true; b.textContent = "Moving your save…";
      var data = pack();
      st.moved = Date.now(); delete st.later; localStorage.setItem("lowtide_ludo", JSON.stringify(st));
      setTimeout(function () { location.href = LUDO + "?migrate=vela-keys#save=" + data; }, 350);
    });
    var put = function () { document.body.appendChild(c); requestAnimationFrame(function () { requestAnimationFrame(function () { c.classList.add("on"); }); }); };
    if (document.body) setTimeout(put, 1200); else addEventListener("DOMContentLoaded", function () { setTimeout(put, 1200); });
  }
})();
