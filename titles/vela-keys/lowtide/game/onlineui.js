/* Vela Keys Online on screen: picking a server, joining, chat, the feed, and who's here. The world itself is online.js;
   the socket, sign-in and server list are Ludo Live's (/src/live.js). js/intro.js opens the lobby and hands over the game:
     const o = await createOnlineUI(LT);  const to = await o.lobby();        "quick", "new", a server's code, or null
     m.start({ …, online: o.hooks });     o.connect(GAME, to);               then o.menu() is the pause menu's Online page */
import { VERSION } from "../sim/version.js?v=dev";

const GAME_ID = "vela-keys", LINES = 7, HOLD = 9000;
const REASONS = [["bullying", "Bullying or hate"], ["inappropriate", "Inappropriate name or chat"], ["spam", "Spam"], ["scam", "Scam"], ["other", "Cheating or something else"]];
const HOW = { gun: "shot", car: "ran over", blast: "blew up", melee: "beat", fists: "beat", bat: "beat", knife: "stabbed" };
const el = (tag, cls, text) => { const n = document.createElement(tag); if (cls) n.className = cls; if (text !== undefined) n.textContent = text; return n; };
const stored = (k, d) => { try { return JSON.parse(localStorage.getItem(k)) ?? d; } catch (e) { return d; } };

export const hosted = () => window.parent !== window;
export function onlineCharacter() { return stored("lowtide_online_character", null); }

export async function createOnlineUI(LT) {
  const live = await import(/* Ludo's own, not part of the game */ new URL("/src/live.js", location.origin).href);
  const root = document.body.appendChild(el("div", "vo")), ui = LT.ui;
  let G = null, sock = null, info = null, up = false, over = null, joinedOnce = false, wait = 0;
  const blocked = new Set(stored("lowtide_online_blocked", [])), muted = new Set();
  const hushed = (p) => !p || muted.has(p.user) || blocked.has(p.user), who = (id) => (G && G.net.players.get(id)) || null, mine = (id) => G && G.net.link && G.net.link.me === id;

  /* ---------- one page of choices, in the pause menu's look ----------
     page(): { title, sub, rows: [{ label, note, tag, run, off, head, line, code }], back() }. Arrows, WASD, a controller or the mouse */
  const sheet = root.appendChild(el("section", "vo-sheet")); sheet.setAttribute("role", "dialog"); sheet.innerHTML = '<div class="vo-rail"><h2></h2><p></p><ul role="menu"></ul><small><kbd>↑</kbd><kbd>↓</kbd> Navigate <kbd>Enter</kbd> Select <kbd>Esc</kbd> Back</small></div>';
  const list = sheet.querySelector("ul"); let page = null, rows = [], sel = 0, code = "";
  const usable = (i) => rows[i] && rows[i].run && !rows[i].off;
  function draw(make = page, fresh = false) {
    page = make; const p = make(); rows = p.rows; sheet.back = p.back; sheet.querySelector("h2").textContent = p.title; sheet.querySelector("p").textContent = p.sub || ""; sheet.classList.add("on");
    if (fresh) { sel = 0; code = ""; } while (sel < rows.length && !usable(sel)) sel++; if (sel >= rows.length) sel = rows.findIndex((_, i) => usable(i));
    list.replaceChildren(...rows.map((r, i) => {
      const li = el("li", (r.head ? "head" : r.line ? "line" : "") + (i === sel ? " sel" : "") + (r.off ? " off" : "") + (r.danger ? " danger" : "")), m = el("span"); if (r.run) li.setAttribute("role", "menuitem");
      if (r.code) { m.className = "vo-code"; for (let k = 0; k < 5; k++) m.append(el("i", k === Math.min(4, code.length) ? "at" : "", code[k] || "")); } else { m.append(el("b", "", r.label)); if (r.note) m.append(el("em", "", r.note)); }
      li.append(m); if (r.tag) li.append(el("u", "", r.tag));
      if (usable(i)) { li.onmouseenter = () => { if (sel !== i) { sel = i; mark(); } }; li.onclick = () => { sel = i; mark(); press(); }; } return li;
    }));
    const s = list.children[sel]; if (s && s.scrollIntoView) s.scrollIntoView({ block: "nearest" });
  }
  const mark = () => { [...list.children].forEach((n, i) => n.classList.toggle("sel", i === sel)); const s = list.children[sel]; if (s) s.scrollIntoView({ block: "nearest" }); };
  const open = (make) => draw(make, true), shut = () => { page = null; sheet.classList.remove("on"); };
  function press() { const r = rows[sel]; if (!r || !usable(sel)) return; ui.select(); r.run(); }
  const ABC = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  addEventListener("keydown", (e) => {
    if (typing) return chatKey(e);
    if (!page) { if (e.code === "KeyT" && !e.repeat && up && !over && G.net.ready && document.body.contains(root) && live0()) { e.preventDefault(); e.stopImmediatePropagation(); talk(); } return; }
    if (window.__ludoHeld) return; e.preventDefault(); e.stopImmediatePropagation(); const k = e.key, r = rows[sel];
    if (r && r.code) {   // typing a server's code; on a controller, up and down turn the letter
      const ch = k.length === 1 ? k.toUpperCase() : "", at = Math.min(4, code.length);
      if (ABC.includes(ch) && ch && !e.fromPad) { if (code.length < 5) { code += ch; ui.move(); draw(); if (code.length === 5) press(); } return; }
      if (k === "Backspace" && code) { code = code.slice(0, -1); ui.move(); return draw(); }
      if (e.fromPad && (k === "ArrowUp" || k === "ArrowDown")) { const last = code.slice(-1), i = last ? ABC.indexOf(last) : -1; code = code.slice(0, -1) + ABC[(i + (k === "ArrowUp" ? 1 : ABC.length - 1) + (i < 0 && k !== "ArrowUp" ? 1 : 0)) % ABC.length]; ui.move(); return draw(); }
      if (e.fromPad && k === "ArrowRight") { if (code && code.length < 5) code += "A"; ui.move(); return draw(); } if (e.fromPad && k === "ArrowLeft") { code = code.slice(0, -1); ui.move(); return draw(); }
    }
    const step = k === "ArrowDown" || k === "s" || k === "S" ? 1 : k === "ArrowUp" || k === "w" || k === "W" ? -1 : 0;
    if (step) { for (let i = 1; i <= rows.length; i++) { const j = (sel + step * i + rows.length * i) % rows.length; if (usable(j)) { sel = j; break; } } ui.move(); mark(); }
    else if ((k === "Enter" || k === " ") && !e.repeat) press(); else if ((k === "Escape" || k === "Backspace") && !e.repeat && sheet.back) { ui.back(); sheet.back(); }
  }, true);
  const live0 = () => G && !hooks.paused && !G.input.paused && document.querySelector("#game.on") && !document.querySelector("#pause.on");

  /* ---------- the lobby ---------- */
  let found = null, looking = 0;
  async function look() { const n = ++looking, r = await live.worlds(GAME_ID, VERSION).catch(() => null); if (n === looking) { found = r || { up: false, servers: [], friends: [] }; if (page === lobbyPage) draw(); } }
  let pick = null;
  const lobbyPage = () => {
    const S = found, seats = (s) => `${s.players} of ${s.max}`, rows = [];
    rows.push({ label: "Play", note: "Join the busiest public server with room", run: () => pick("quick"), off: S && !S.up });
    if (!S) rows.push({ line: true, label: "Looking for servers" }); else if (!S.up) rows.push({ line: true, label: "Online is off right now", note: "The server is down or updating. Try again in a few minutes." }, { label: "Try again", run: () => { found = null; draw(); look(); } });
    if (S && S.friends.length) { rows.push({ head: true, label: "Friends playing" }); for (const f of S.friends) rows.push({ label: f.name, note: f.private ? "On a private server. Ask them for the code" : f.version !== VERSION ? "On another version of the game" : f.players >= f.max ? "Their server is full" : "Join their server", tag: f.private ? "" : seats(f), run: () => pick(f.code), off: f.private || f.version !== VERSION || f.players >= f.max }); }
    if (S && S.servers.length) { rows.push({ head: true, label: "Public servers" }); for (const s of S.servers) rows.push({ label: s.code, tag: seats(s), run: () => pick(s.code), off: s.players >= s.max }); }
    rows.push({ head: true, label: "Private" }, { label: "Join with a code", run: () => open(codePage), off: S && !S.up }, { label: "Start a private server", note: "Only people with the code can join", run: () => pick("new"), off: S && !S.up });
    return { title: "Vela Keys Online", sub: "One island, shared by everyone on the server", rows, back: () => pick(null) };
  };
  const codePage = () => ({ title: "Join with a code", sub: "Five letters and numbers, from whoever is on that server", rows: [{ code: true, run: () => { if (code.length === 5) pick(code); } }, { label: "Join", run: () => { if (code.length === 5) pick(code); }, off: code.length < 5 }, { label: "Back", run: () => open(lobbyPage) }], back: () => open(lobbyPage) });
  function lobby() {
    const t = setInterval(() => { if (page === lobbyPage) look(); }, 8000); found = null; open(lobbyPage); look();
    return new Promise((done) => { pick = (to) => { clearInterval(t); looking++; shut(); done(to); }; });
  }

  /* ---------- joining, dropping, leaving ---------- */
  const bar = root.appendChild(el("div", "vo-bar")); bar.setAttribute("role", "status");
  const say = (text) => { bar.textContent = text || ""; bar.classList.toggle("on", !!text); };
  function connect(game, to) {
    G = game; over = null; up = false; say("Joining a server");
    clearTimeout(wait);
    sock = live.world({ game: GAME_ID, version: VERSION, to }, {
      open(v, send) { info = v; const w = sock; G.net.open({ send, close: (why) => (why === "resync" ? w.again() : w.close()) }); },
      message: (b) => G.net.receive(b),
      closed({ why, again }) { G.net.closed(); up = false; if (again) say(joinedOnce ? "Connection lost. Getting you back" : "Joining a server"); else end(why); }
    });
  }
  const END = {
    version: ["There’s an update", "This server runs a newer version of the game.", "Update now"], full: ["That server is full", "Somebody took the last place.", "Find another"], gone: ["That server has closed", "Check the code, or join another one.", "Find another"],
    kicked: ["You were removed", "The players on that server voted you off. You can play on another one.", "Find another"], elsewhere: ["You’re playing somewhere else", "This account joined from another tab or computer.", "Play here"],
    sign_in: ["Sign in to play online", "Vela Keys Online uses your Ludo account. Sign in from Ludo’s home screen, then come back.", null], unavailable: ["Can’t reach the server", "It may be down or updating. Try again in a few minutes.", "Try again"], join: ["Couldn’t join", "The server had trouble letting you in.", "Try again"]
  };
  function end(why) {
    if (over) return; over = why; up = false; say(""); if (sock) sock.close(); if (G) { G.net.closed(); G.input.keys.clear(); } if (document.pointerLockElement) document.exitPointerLock(); stopTalking();
    const [title, sub, go] = END[why] || END.unavailable;
    open(() => ({ title, sub, rows: [...(go ? [{ label: go, run: () => { if (why === "version") return update(); again(why === "elsewhere" && info ? info.code : "quick"); } }] : []), { label: "Main menu", run: leave }], back: null }));
  }
  function again(to) { shut(); over = null; connect(G, to); if (hooks.play) hooks.play(); }
  function update() { if (hosted()) window.parent.postMessage({ ludo: "update" }, "*"); else location.reload(); }
  function leave() { over = "left"; if (sock) sock.close(); location.href = location.pathname + "?scene=menu"; }
  addEventListener("pagehide", () => { if (sock) sock.close(); });

  /* ---------- the feed, and chat ---------- */
  const feed = root.appendChild(el("div", "vo-feed")); feed.setAttribute("aria-live", "polite"); const box = root.appendChild(el("form", "vo-chat")), field = box.appendChild(el("input")); field.maxLength = 160; field.autocomplete = "off"; field.spellcheck = false; field.placeholder = "Say something to the server"; field.setAttribute("aria-label", "Chat"); let typing = false;
  function line(parts, cls = "") {
    const n = el("p", cls); for (const p of parts) n.append(Array.isArray(p) ? el("b", p[1] || "", p[0]) : p); feed.append(n); while (feed.children.length > LINES) feed.firstChild.remove();
    setTimeout(() => n.classList.add("old"), HOLD); return n;
  }
  function talk() { typing = true; G.input.keys.clear(); feed.classList.add("open"); box.classList.add("on"); field.value = ""; field.focus(); }
  function stopTalking() { if (!typing) return; typing = false; feed.classList.remove("open"); box.classList.remove("on"); field.blur(); if (G) G.input.keys.clear(); }
  function chatKey(e) {
    e.stopImmediatePropagation(); if (e.isComposing) return;
    if (e.key === "Escape") { e.preventDefault(); return stopTalking(); }
    if (e.key === "Enter") { e.preventDefault(); const t = field.value.trim(); stopTalking(); if (t) G.net.act("chat", t).then((r) => { if (!r || !r.ok) line([(r && r.msg) || "That didn’t send."], "sys"); }); }
  }
  addEventListener("keyup", (e) => { if (typing) e.stopImmediatePropagation(); }, true); box.onsubmit = (e) => e.preventDefault();
  // typing under a captured mouse: a click or losing focus ends it, never leaves the keyboard stuck
  field.addEventListener("blur", () => setTimeout(() => { if (typing && document.activeElement !== field) stopTalking(); }, 0));

  const name = (id, given) => { const p = who(id); return [given || (p && p.name) || "Someone", mine(id) ? "me" : ""]; };
  function note(v) {
    if (v.k === "chat") { const p = who(v.id); if (!hushed(p) || mine(v.id)) line([name(v.id, v.name), " " + v.text], "chat"); }
    else if (v.k === "join") line([name(v.id, v.name), " joined"]); else if (v.k === "left") line([name(v.id, v.name), v.why === "kicked" ? " was voted off" : v.why === "timed out" ? " lost connection" : " left"]);
    else if (v.k === "down") line(v.by ? [name(v.by), ` ${HOW[v.how] || "took out"} `, name(v.id)] : [name(v.id), " died"], "kill");
    else if (v.k === "vote") line([`Vote to remove `, [v.name], `: ${v.votes} of ${v.need}. Pause, then Online, to vote.`], "sys"); else if (v.k === "updating") line(["This server closes for an update soon. You’ll keep your money."], "sys");
    if (page && ["join", "left", "away", "back", "vote"].includes(v.k)) draw();
  }

  /* ---------- the pause menu's page: who's here, and what you can do ---------- */
  let closeMenu = null;
  const home = () => {
    const N = G.net, all = [...N.players.values()], me = N.link ? N.link.me : 0, passive = !!(N.you.net && N.you.net.passive);
    return { title: "Online", sub: info ? `${info.open ? "Public" : "Private"} server ${info.code}. Friends can join with that code` : "", back: () => { shut(); closeMenu(); }, rows: [
      { label: "Passive mode", note: passive ? "Other players can’t hurt you, and you can’t hurt them" : "Turn on to be left alone by other players", tag: passive ? "On" : "Off", run: () => N.act("passive", !passive).then((r) => { if (r && r.ok) setTimeout(() => page && draw(), 250); else if (r) { ui.error && ui.error(); line([r.msg], "sys"); draw(() => ({ ...home(), sub: r.msg })); page = home; } }) },
      { head: true, label: `Players, ${all.length} of ${info ? info.max : "?"}` },
      ...all.sort((a, b) => (b.id === me) - (a.id === me) || a.name.localeCompare(b.name)).map((p) => (p.id === me ? { line: true, label: p.name, tag: "You" } : { label: p.name, note: [p.away && "Reconnecting", blocked.has(p.user) ? "Blocked" : muted.has(p.user) && "Muted"].filter(Boolean).join(", "), run: () => open(person(p.id)) })),
      { head: true, label: "Server" }, { label: "Leave Vela Keys Online", note: "Your money and stats are saved", danger: true, run: leave }] };
  };
  const person = (id) => () => {
    const p = who(id), back = () => open(home); if (!p) return { title: "Player", sub: "They’ve left the server", rows: [{ label: "Back", run: back }], back };
    const told = (text) => { draw(() => ({ ...person(id)(), sub: text })); page = person(id); }, mute = muted.has(p.user), block = blocked.has(p.user);
    return { title: p.name, sub: p.handle ? "@" + p.handle : "", back, rows: [
      { label: mute ? "Unmute" : "Mute", note: "Hides their chat until you leave", run: () => { mute ? muted.delete(p.user) : muted.add(p.user); draw(); } },
      { label: block ? "Unblock" : "Block", note: "Hides their chat for good. They can’t message you or add you on Ludo", run: () => { block ? blocked.delete(p.user) : blocked.add(p.user); try { localStorage.setItem("lowtide_online_blocked", JSON.stringify([...blocked].slice(-500))); } catch (e) {} draw(); live.social("social-block", { user: p.handle, on: !block }).catch((e) => told(e.message)); } },
      { label: "Report", note: "Goes to Ludo’s moderators", run: () => open(report(id)) },
      info && (info.open || (G.net.link.info && G.net.link.info.mine)) ? { label: info.open ? "Vote to remove" : "Remove from server", note: info.open ? "Needs most of the other players" : "", danger: true, run: () => G.net.act("votekick", id).then((r) => told(!r ? "That didn’t go through. Try again." : r.msg || (r.need ? `${r.votes} of ${r.need} votes` : "Removed"))) } : null,
      { label: "Back", run: back }].filter(Boolean) };
  };
  const report = (id) => () => { const p = who(id), back = () => open(person(id)); return { title: "Report " + (p ? p.name : "player"), sub: "What happened?", back, rows: [...REASONS.map(([reason, label]) => ({ label, run: () => { back(); const h = p && p.handle; live.social("social-report", { user: h, reason, note: "In Vela Keys Online" }).then(() => "Reported. Thanks for telling us.", (e) => e.message).then((t) => { if (page) { draw(() => ({ ...person(id)(), sub: t })); page = person(id); } }); } })), { label: "Back", run: back }] }; };

  const hooks = {
    paused: false, play: null,
    welcome(v) { up = true; if (G && v.game) G.hud.setCash(v.game.cash, true); },
    refused(c) { if (c === "updating") return again("quick"); end(END[c] ? c : "join"); },
    note, joined() { say(""); if (!joinedOnce) { joinedOnce = true; line([info && info.open ? `Public server ${info.code}` : `Private server ${info ? info.code : ""}`, ". Press T to chat."], "sys"); } },
    frame() { if (G && G.net.ready) { if (bar.classList.contains("on")) say(""); } }, busy: () => typing || !!page || !!over || !up
  };
  return { hooks, lobby, connect, end, leave, menu(done) { closeMenu = done; open(home); }, shut, get code() { return info && info.code; }, get up() { return up; } };
}
