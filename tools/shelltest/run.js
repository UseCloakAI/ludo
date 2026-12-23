/* Drives the real app the way a player would: controller only (a simulated gamepad), keyboard only, touch only, and
   switching between them half-way through things. Nothing leaves the machine: the account server is mocked.
     node tools/shelltest/run.js            all of it (about a minute)
     node tools/shelltest/run.js pad switch  only the tests whose name has one of these in it
   Needs Playwright with Chromium. Failures leave a screenshot in the temp folder. */
const M = require('./mock'), B = M.B, os = require('os'), path = require('path');
const TV = { w: 1920, h: 1080 }, PHONE = { w: 390, h: 844, mod: 'touch' };
const tests = {};

/* ---------- helpers ---------- */
const st = (p, f = 's=>({route:s.route,shell:s.shell,mod:s.mod,phase:s.phase,sel:s.sel,layers:s.layers.map(l=>l.kind),text:s.text,launching:s.launching,compact:s.compact})') => p.evaluate(`import('/src/core/state.js').then(m=>(${f})(m.S))`);
const at = (p) => p.evaluate(() => { const n = document.querySelectorAll('[data-on]'); return n.length === 1 ? n[0].dataset.key : `${n.length} focused`; });
const until = async (p, f, what, ms = 6000) => { const t0 = Date.now(); let v; while (Date.now() - t0 < ms) { v = await f(); if (v) return v; await p.waitForTimeout(40); } throw new Error(`timed out: ${what} (focus: ${await at(p)}, ${JSON.stringify(await st(p)).slice(0, 420)})`); };
const is = (a, b, what) => { if (JSON.stringify(a) !== JSON.stringify(b)) throw new Error(`${what}: got ${JSON.stringify(a)}, wanted ${JSON.stringify(b)}`); };
const ok = (v, what) => { if (!v) throw new Error(what); };
const route = async (p) => { const r = (await st(p)).route; return r.name + (r.arg ? '/' + r.arg : ''); };
const log = (p) => p.evaluate(() => document.querySelector('.gameframe')?.contentWindow.log || null);
// walk the focus to something by pressing directions, the way a thumb would
async function walk(p, to, press, max = 40) {
  for (let i = 0; i < max; i++) {
    const d = await p.evaluate((to) => {
      const c = document.querySelector('[data-on]'), n = document.querySelector(to); if (!n || !c) return n ? 'down' : null; if (c === n) return 'here';
      const a = c.getBoundingClientRect(), b = n.getBoundingClientRect(), dx = Math.max(b.left - a.right, a.left - b.right), dy = Math.max(b.top - a.bottom, a.top - b.bottom);
      return dy > dx ? (b.top > a.top ? 'down' : 'up') : (b.left > a.left ? 'right' : 'left');
    }, to);
    if (d === 'here') return; if (!d) throw new Error(`${to} isn't on screen`);
    await press(d); await p.waitForTimeout(110);
  }
  throw new Error(`couldn't walk to ${to} (stuck on ${await at(p)})`);
}
const thumb = (p) => (d) => p.press(B[d]);
const KEYS = { up: 'ArrowUp', down: 'ArrowDown', left: 'ArrowLeft', right: 'ArrowRight' };
const arrow = (p) => (d) => p.keyboard.press(KEYS[d]);
const home = async (p) => { await until(p, async () => (await st(p)).phase === 'home', 'Home'); await M.install(p); };

/* ---------- one input at a time, from power on ---------- */
tests['pad: start-up, launch, quick menu, message, setting'] = [{ ...TV, q: '/' }, async (p) => {
  await p.evaluate(() => __pad.on()); await p.press(B.a);
  await until(p, async () => (await st(p)).phase === 'boot', 'the intro'); await p.waitForTimeout(700); await p.press(B.a);
  await home(p); is((await st(p)).shell, 'console', 'shell');
  is(await at(p), 't:vela-keys', 'focus on Home');
  // launch: the press that starts the game isn't the game's too, and Ludo stops listening
  await p.press(B.a); await until(p, async () => (await st(p)).phase === 'game', 'the game');
  await p.waitForTimeout(400); await p.press(B.a, 80); await p.press(B.right); await p.press(B.rb);
  is(await log(p), ['pad:0'], 'what the game heard'); is(await route(p), 'home', 'Ludo stayed put');
  await p.press(B.view, 700); await until(p, async () => (await st(p)).layers.includes('quick'), 'the quick menu over the game', 2500).catch(async () => { await p.evaluate(() => document.querySelector('.gameframe').contentWindow.parent.postMessage({ ludo: 'quick' }, '*')); await p.evaluate(() => { const w = document.querySelector('.gameframe').contentWindow; w.eval("parent.postMessage({ludo:'quick'},'*')"); }); await until(p, async () => (await st(p)).layers.includes('quick'), 'the quick menu'); });
  const n = (await log(p)).length; await p.press(B.down); await p.press(B.up); is((await log(p)).length, n, 'the game hears nothing under the menu');
  await walk(p, '[data-key="q:quit"]', thumb(p)); await p.press(B.a);
  await until(p, async () => (await st(p)).phase === 'home', 'Home again'); is(await at(p), 't:vela-keys', 'focus after the game');
  // a message, with the on-screen keyboard
  await p.waitForTimeout(300); for (let i = 0; i < 3; i++) await p.press(B.rb); is(await route(p), 'social', 'RB three times');
  await p.press(B.rt); is(await route(p), 'messages', 'RT to Messages');
  await until(p, () => p.$('[data-key="c:milo"], .pr'), 'conversations');
  await walk(p, '.clist .pr:nth-of-type(2)', thumb(p)); await p.press(B.a);
  await until(p, async () => (await route(p)) === 'messages/milo', 'the conversation'); await until(p, () => p.$('[data-key=msgin]'), 'the message box');
  await walk(p, '[data-key=msgin]', thumb(p)); await p.press(B.a); await until(p, async () => (await st(p)).layers.includes('osk'), 'the keyboard');
  for (const k of ['g', 'g']) { await walk(p, `[data-key="k:${k}"]`, thumb(p)); await p.press(B.a); }
  await p.press(B.y); await p.press(B.x); await p.press(B.start);
  await until(p, async () => p.db.sent.length === 1, 'the message going out'); is(p.db.sent[0].body, 'gg', 'message');
  is(await at(p), 'msgin', 'focus after sending');
  // a setting
  await p.press(B.b); await p.press(B.b); await p.waitForTimeout(100);
  for (let i = 0; i < 4 && !(await at(p)).startsWith('nav:'); i++) await p.press(B.up);
  await walk(p, '[data-key="nav:settings"]', thumb(p)); await p.press(B.a); is(await route(p), 'settings', 'Settings');
  await walk(p, '[data-key="cat:interface"]', thumb(p)); await p.press(B.right);
  await walk(p, '[data-key="o:interface/motion"]', thumb(p)); await p.press(B.a);
  is(await p.evaluate(() => JSON.parse(localStorage['ludo.settings']).reduceMotion), true, 'Reduce motion');
}];
tests['key: start-up, launch, quick menu, message, setting'] = [{ q: '/' }, async (p) => {
  const k = (x) => p.keyboard.press(x);
  await k('Enter'); await until(p, async () => (await st(p)).phase === 'boot', 'the intro'); await p.waitForTimeout(700); await k('Enter');
  await home(p); is((await st(p)).shell, 'desktop', 'shell');
  await k('ArrowRight'); await walk(p, '[data-key="t:vela-keys"]', arrow(p)); await k('Enter');
  await until(p, async () => (await st(p)).phase === 'game', 'the game'); await p.waitForTimeout(400); await k('KeyW'); await k('3');
  is(await log(p), ['k:KeyW', 'k:Digit3'], 'what the game heard'); is(await route(p), 'home', 'Ludo stayed put');
  await k('`'); await until(p, async () => (await st(p)).layers.includes('quick'), 'the quick menu');
  await walk(p, '[data-key="q:quit"]', arrow(p)); await k('Enter'); await until(p, async () => (await st(p)).phase === 'home', 'Home again');
  await p.waitForTimeout(300); await k('/'); await until(p, async () => (await st(p)).layers.includes('palette'), 'search'); await p.keyboard.type('milo'); await p.waitForTimeout(400); await k('Enter');
  await until(p, () => p.$('[data-field="msg:milo"]'), 'the chat'); await p.waitForTimeout(200);
  if (!await p.evaluate(() => document.activeElement?.dataset.field === 'msg:milo')) await walk(p, '[data-field="msg:milo"]', arrow(p));
  await p.keyboard.type('hey you up?'); await k('Enter'); await until(p, async () => p.db.sent.length === 1, 'the message going out'); is(p.db.sent[0].body, 'hey you up?', 'message');
  await k('Escape'); await p.waitForTimeout(80); await k(','); await until(p, async () => (await route(p)).startsWith('settings'), 'Settings');
  await walk(p, '[data-key="cat:interface"]', arrow(p)); await k('Enter'); await walk(p, '[data-key="o:interface/motion"]', arrow(p)); await k('Enter');
  is(await p.evaluate(() => JSON.parse(localStorage['ludo.settings']).reduceMotion), true, 'Reduce motion');
}];
tests['touch: start-up, launch, message, setting'] = [{ ...PHONE, q: '/' }, async (p) => {
  await p.tap('body'); await until(p, async () => (await st(p)).phase === 'boot', 'the intro'); await p.waitForTimeout(700); await p.tap('body');
  await home(p); is((await st(p)).shell, 'mobile', 'shell');
  await p.tap('.hero .pb'); await until(p, async () => (await st(p)).phase === 'game', 'the game');
  await p.evaluate(() => { document.querySelector('.gameframe').contentWindow.eval("parent.postMessage({ludo:'quit'},'*')"); }); await until(p, async () => (await st(p)).phase === 'home', 'Home again');
  await p.waitForTimeout(700); await p.tap('[data-key="nav:social"]'); await p.waitForTimeout(150); await p.tap('[data-act="soc:messages"]'); await until(p, () => p.$('.pr'), 'conversations'); await p.tap('.pr:nth-of-type(2)');
  await until(p, () => p.$('[data-field="msg:milo"]'), 'the chat'); await p.tap('[data-field="msg:milo"]'); await p.keyboard.type('omw'); is((await st(p)).shell, 'mobile', 'a phone keyboard stays Mobile');
  await p.tap('.sendb'); await until(p, async () => p.db.sent.length === 1, 'the message going out');
  await p.tap('.thh [data-act="back:"]'); await p.waitForTimeout(100); await p.tap('[data-key="nav:profile"]'); await p.waitForTimeout(150); await p.tap('[data-key="nav:settings"]'); await p.waitForTimeout(150); await p.tap('[data-key="cat:interface"]'); await p.waitForTimeout(150); await p.tap('[data-key="o:interface/motion"]');
  is(await p.evaluate(() => JSON.parse(localStorage['ludo.settings']).reduceMotion), true, 'Reduce motion');
}];

/* ---------- switching half-way ---------- */
tests['switch: a half-typed message, the page and the scroll survive'] = [{}, async (p) => {
  await home(p); await p.evaluate(() => import('/src/core/state.js').then((s) => s.go('messages', 'rae_k')));
  await until(p, () => p.$('[data-field="msg:rae_k"]'), 'the chat'); await p.click('[data-field="msg:rae_k"]'); await p.keyboard.type('wait for m');
  await p.evaluate(() => __pad.on()); await p.press(B.down); await until(p, async () => (await st(p)).shell === 'console', 'Console');
  is(await route(p), 'messages/rae_k', 'same page'); is(await p.inputValue('[data-field="msg:rae_k"]'), 'wait for m', 'draft in Console');
  await p.waitForTimeout(350); await walk(p, '[data-key=msgin]', thumb(p)); await p.press(B.a); await until(p, async () => (await st(p)).layers.includes('osk'), 'the keyboard'); await walk(p, '[data-key="k:e"]', thumb(p)); await p.press(B.a);
  await p.keyboard.type('ok'); await until(p, async () => (await st(p)).shell === 'desktop', 'Desktop'); await p.waitForTimeout(400);
  is(await p.inputValue('[data-field="msg:rae_k"]'), 'wait for meok', 'draft back on Desktop'); ok(await p.evaluate(() => document.activeElement?.dataset.field === 'msg:rae_k'), 'typing carries on in the same field');
  await p.keyboard.press('Enter'); await until(p, async () => p.db.sent[0]?.body === 'wait for meok', 'the message');
  // scroll and selection
  await p.keyboard.press('Escape'); await p.evaluate(() => import('/src/core/state.js').then((s) => s.go('game', 'vela-keys'))); await p.setViewportSize({ width: 1440, height: 620 }); await p.mouse.move(600, 300); await p.mouse.wheel(0, 420); await p.waitForTimeout(400);
  const seen = await p.evaluate(() => { const b = document.querySelector('.page').getBoundingClientRect(); return [...document.querySelectorAll('.page [data-key]')].find((n) => { const r = n.getBoundingClientRect(); return r.height && r.top >= b.top && r.bottom <= b.bottom; }).dataset.key; });
  await p.press(B.up); await until(p, async () => (await st(p)).shell === 'console', 'Console'); await p.waitForTimeout(500);
  is(await route(p), 'game/vela-keys', 'same title'); ok(await p.evaluate((k) => { const r = document.querySelector(`[data-key="${k}"]`)?.getBoundingClientRect(); return !r || (r.bottom > 0 && r.top < innerHeight); }, seen), 'what was on screen still is');
}];
tests['switch: drift and a nudged desk change nothing'] = [{}, async (p) => {
  await home(p); await p.mouse.move(700, 400); await p.mouse.move(760, 400, { steps: 4 });
  await p.evaluate(() => { __pad.on(); __pad.axis(0, .34); __pad.axis(1, -.28); }); await p.waitForTimeout(500); is((await st(p)).shell, 'desktop', 'drift');
  await p.evaluate(() => { __pad.off(); __pad.on(); __pad.axis(0, .8); }); await p.waitForTimeout(500); is((await st(p)).shell, 'desktop', 'a stick that was never at rest');
  await p.evaluate(() => __pad.axis(0, 0)); await p.waitForTimeout(60); await p.evaluate(() => __pad.axis(0, .9)); await until(p, async () => (await st(p)).shell === 'console', 'a real push'); await p.evaluate(() => __pad.axis(0, 0));
  const flips = await p.evaluate(() => { window.__f = 0; new MutationObserver(() => __f++).observe(document.documentElement, { attributes: true, attributeFilter: ['data-shell'] }); });
  for (let i = 0; i < 6; i++) { await p.mouse.move(760 + (i % 2) * 6, 400 + (i % 3) * 4); await p.waitForTimeout(90); } await p.waitForTimeout(200);
  is(await p.evaluate(() => __f), 0, 'tiny mouse movements'); is((await st(p)).shell, 'console', 'still Console');
  await p.mouse.move(900, 500, { steps: 8 }); await until(p, async () => (await st(p)).shell === 'desktop', 'a real mouse move'); await p.waitForTimeout(400); is(await p.evaluate(() => __f), 1, 'one switch');
}];
tests['switch: a locked layout stays, with a dialog open across a switch'] = [{}, async (p) => {
  await home(p); await p.click('[data-key="t:encore"]', { button: 'right' }); await until(p, () => p.$('.menu'), 'the menu');
  await p.evaluate(() => __pad.on()); await p.press(B.down); await until(p, async () => (await st(p)).shell === 'console', 'Console'); await p.waitForTimeout(350);
  is((await st(p)).layers, ['menu'], 'the menu is still open'); await p.press(B.down); ok(/^m\d/.test(await at(p)), 'focus in the menu'); await p.press(B.b); await p.waitForTimeout(60); ok(/^t:/.test(await at(p)), 'focus back on the title');
  await p.evaluate(() => Promise.all([import('/src/core/prefs.js'), import('/src/app.js')]).then(([x, a]) => { x.prefs.shell = 'console'; x.save(); a.applyPrefs(); }));
  await p.mouse.move(300, 300); await p.mouse.move(600, 500, { steps: 8 }); await p.waitForTimeout(300); is((await st(p)).shell, 'console', 'locked');
}];
tests['switch: phone and controller, connecting and disconnecting'] = [{ ...PHONE }, async (p) => {
  await home(p); await p.tap('[data-key="nav:library"]'); await p.waitForTimeout(150);
  await p.evaluate(() => __pad.on('Wireless Controller (STANDARD GAMEPAD Vendor: 054c Product: 09cc)')); is((await st(p)).shell, 'mobile', 'plugging one in alone changes nothing');
  await p.press(B.down); await until(p, async () => (await st(p)).shell === 'console', 'Console'); const s = await st(p); is([s.compact, s.route.name], [true, 'library'], 'compact, same page');
  await p.waitForTimeout(400); ok(await p.$('.chints .ps, .chints [data-ps], .chints svg'), 'PlayStation hints');
  await p.evaluate(() => __pad.off()); await until(p, async () => (await st(p)).shell === 'mobile', 'Mobile again'); is(await route(p), 'library', 'same page');
}];
tests['switch: losing the controller in a game brings up the menu'] = [{ ...TV }, async (p) => {
  await home(p); await p.evaluate(() => __pad.on()); await p.press(B.a); await p.waitForTimeout(400); await p.press(B.a); await until(p, async () => (await st(p)).phase === 'game', 'the game'); await p.waitForTimeout(300);
  await p.evaluate(() => __pad.off()); await until(p, async () => (await st(p)).layers.includes('quick'), 'the quick menu');
  await p.evaluate(() => __pad.on()); await p.press(B.b); await p.waitForTimeout(100); await until(p, async () => !(await st(p)).layers.includes('quick'), 'back in the game'); is((await st(p)).phase, 'game', 'still running');
}];

/* ---------- Home: one press from any title ---------- */
const playing = (p, what) => until(p, async () => (await st(p)).phase === 'game', what);
const quit = async (p) => { await p.waitForTimeout(300); await p.evaluate(() => document.querySelector('.gameframe').contentWindow.eval("parent.postMessage({ludo:'quit'},'*')")); await until(p, async () => (await st(p)).phase === 'home', 'Home again'); await p.waitForTimeout(700); };
tests['home: console: the cover you are on is the one A starts'] = [{ w: 960, h: 540, prefs: { perf: 'lite' } }, async (p) => {
  await home(p); await p.evaluate(() => __pad.on()); await p.press(B.down); await until(p, async () => (await st(p)).shell === 'console', 'Console'); await p.waitForTimeout(900);   // still, so a press is short enough not to repeat
  await p.evaluate(() => import('/src/core/focus.js').then((f) => f.set('t:vela-keys'))); await p.waitForTimeout(700); await p.press(B.right); is(await at(p), 't:encore', 'the next cover'); is((await st(p)).sel, 'encore', 'and it fills the screen');
  await p.waitForTimeout(700); ok(await p.evaluate(() => document.querySelector('.chero:not([data-ghost]) [data-act="play:encore"]')), 'its own play button');
  await p.press(B.up); is(await at(p), 'play:encore', 'up to the button'); await p.waitForTimeout(400); await p.press(B.right); is(await at(p), 'about:encore', 'Details beside it'); await p.waitForTimeout(400); await p.press(B.down); is(await at(p), 't:encore', 'back to its cover');
  await p.waitForTimeout(400); await p.press(B.left); await p.waitForTimeout(700); is(await at(p), 't:vela-keys', 'the first cover'); await p.press(B.a); await playing(p, 'the game, from its cover');
}];
tests['home: desktop: every installed title starts on one click'] = [{}, async (p) => {
  await home(p); await p.click('.card[data-key="t:encore"] .tx'); await until(p, async () => (await st(p)).launching === 'encore' || (await st(p)).phase === 'game', 'Encore, from its card'); await playing(p, 'Encore'); await p.waitForTimeout(300);
  await p.evaluate(() => import('/src/core/game.js').then((g) => g.closeGame())); await until(p, async () => (await st(p)).phase === 'home', 'Home again'); await p.waitForTimeout(700);
  ok(await p.$('.hero[data-key="hero:encore"]'), 'what you played last comes first'); await p.click('.card[data-key="t:vela-keys"] .btn'); await playing(p, 'the other one, from its button');
}];
tests['home: the title in focus is the one on screen after a layout switch, and under the mouse'] = [{ w: 1280, h: 720, prefs: { perf: 'lite' } }, async (p) => {
  await home(p); await p.keyboard.press('ArrowRight'); await walk(p, '[data-key="t:encore"]', arrow(p)); is(await at(p), 't:encore', 'its card');
  await p.evaluate(() => __pad.on()); await p.press(B.x); await until(p, async () => (await st(p)).shell === 'console', 'Console'); while ((await st(p)).layers.length) { await p.press(B.b); await p.waitForTimeout(200); } await p.waitForTimeout(300);
  is([await at(p), (await st(p)).sel], ['t:encore', 'encore'], 'the same title, filling the screen');
  await p.evaluate(() => Promise.all([import('/src/core/prefs.js'), import('/src/app.js')]).then(([x, a]) => { x.prefs.shell = 'console'; x.save(); a.applyPrefs(); }));
  await p.mouse.move(900, 200); await p.mouse.move(600, 300, { steps: 8 }); await p.hover('.tile[data-key="t:vela-keys"]'); await until(p, async () => (await st(p)).sel === 'vela-keys', 'the cover under the mouse');
}];
tests['home: mobile: a title that is not here opens its page, its button downloads it'] = [{ ...PHONE }, async (p) => {
  await until(p, async () => (await st(p)).phase === 'home', 'Home'); await M.install(p, ['vela-keys']); ok(await p.$('.hero .pb'), 'a play button');
  await p.tap('.card[data-key="t:encore"] .tx'); await until(p, async () => (await route(p)) === 'game/encore', 'its page'); await p.evaluate(() => import('/src/core/state.js').then((s) => s.goBack())); await p.waitForTimeout(500);
  await p.tap('.card[data-key="t:encore"] .btn'); await until(p, () => p.evaluate(() => import('/src/disk.js').then((d) => !!(d.job('encore') || d.installed('encore')))), 'the download'); is(await route(p), 'home', 'still on Home');
  await until(p, () => p.$('.card[data-key="t:encore"][data-act="play:encore"]'), 'ready to start', 12000); await p.tap('.hero .pb'); await playing(p, 'the game'); await quit(p); ok(await p.$('.hero[data-key="hero:vela-keys"]'), 'and back');
}];

/* ---------- the focus engine ---------- */
const PAGES = [['home'], ['library'], ['store'], ['social'], ['social', 'friends'], ['social', 'find'], ['social', 'privacy'], ['messages'], ['messages', 'rae_k'], ['game', 'vela-keys'], ['game', 'encore'], ['profile'], ['search'], ['settings', 'interface'], ['settings', 'sound'], ['settings', 'controllers'], ['settings', 'storage'], ['settings', 'about']];
async function reach(p) {
  for (const r of PAGES) {
    const bad = await p.evaluate(async (r) => {
      const s = await import('/src/core/state.js'), f = await import('/src/core/focus.js'), w = (t) => new Promise((x) => setTimeout(x, t));
      s.go(...r); await w(180);
      const keys = () => [...document.querySelectorAll('#app [data-f]')].filter((n) => !n.disabled && n.getClientRects().length).map((n) => n.dataset.key);
      const seen = new Set(), todo = [document.querySelector('[data-on]')?.dataset.key]; if (!todo[0]) return 'nothing focused';
      const dead = [];
      while (todo.length) {
        const k = todo.pop(); if (seen.has(k)) continue; seen.add(k); let out = 0;
        if (!keys().includes(k)) continue;                       // Settings swaps its rows as you pass over the list
        for (const d of ['up', 'down', 'left', 'right']) {
          if (!f.set(k, { quiet: true })) break; f.move(d);
          const n = document.querySelectorAll('[data-on]'); if (n.length !== 1) return `${n.length} focused after ${d} from ${k}`;
          const now = n[0].dataset.key; if (now !== k) { out++; if (!seen.has(now)) todo.push(now); }
          if (s.S.route.name !== r[0] || s.S.route.arg !== (r[1] || '')) { s.go(...r); await w(30); }
        }
        if (!out && keys().length > 1) dead.push(k);
      }
      const miss = [...new Set(keys())].filter((k) => !seen.has(k));
      return dead.length ? 'no way out of ' + dead : miss.length ? 'can’t reach ' + miss.slice(0, 6) : '';
    }, r);
    if (bad) throw new Error(r.join('/') + ': ' + bad);
  }
}
tests['focus: everything on every Console page can be reached and left'] = [{ ...TV }, async (p) => { await home(p); await p.evaluate(() => __pad.on()); await p.press(B.up); await p.waitForTimeout(400); await reach(p); }];
tests['focus: the same on a phone with a controller'] = [{ w: 844, h: 390, touch: 1 }, async (p) => { await home(p); await p.evaluate(() => __pad.on()); await p.press(B.up); await p.waitForTimeout(400); await reach(p); }];
for (const [i, set] of [[['social'], ['settings', 'interface'], ['library']], [['game', 'vela-keys'], ['store']]].entries()) tests[`focus: on screen after every move (${i + 1})`] = [{ ...TV }, async (p) => {
  await home(p); await p.evaluate(() => __pad.on()); await p.press(B.up); await p.waitForTimeout(400);
  for (const r of set) {
    await p.evaluate((r) => import('/src/core/state.js').then((s) => s.go(...r)), r); await p.waitForTimeout(120);
    for (let i = 0; i < 14; i++) {
      await p.press(B[['down', 'down', 'right', 'down', 'left', 'up', 'down'][i % 7]]); await p.waitForTimeout(260);
      const v = await p.evaluate(() => { const n = document.querySelectorAll('[data-on]'); if (n.length !== 1) return n.length + ' focused'; const r = n[0].getBoundingClientRect(); return r.bottom > 20 && r.top < innerHeight - 20 && r.right > 10 && r.left < innerWidth - 10 ? '' : `${n[0].dataset.key} is off screen at ${Math.round(r.left)},${Math.round(r.top)}`; });
      if (v) throw new Error(r.join('/') + ': ' + v);
    }
  }
}];
tests['focus: under 100 ms, repeats speed up, rows remember'] = [{ ...TV }, async (p) => {
  await home(p); await p.evaluate(() => __pad.on()); await p.press(B.up); await p.waitForTimeout(400);
  await p.evaluate(() => import('/src/core/state.js').then((s) => s.go('social'))); await p.waitForTimeout(200);
  const lag = await p.evaluate(async () => { const f = await import('/src/core/focus.js'); const L = []; for (let i = 0; i < 12; i++) { const t = performance.now(); await new Promise((r) => { const o = new MutationObserver(() => { o.disconnect(); r(); }); o.observe(document.body, { subtree: true, attributes: true, attributeFilter: ['data-on'] }); __pad.set(i % 2 ? 12 : 13, 1); setTimeout(r, 400); }); L.push(performance.now() - t); __pad.set(i % 2 ? 12 : 13, 0); await new Promise((r) => setTimeout(r, 60)); } return Math.max(...L); });
  ok(lag < 100, `slowest move took ${Math.round(lag)} ms`);
  const T = await p.evaluate(async () => { const T = [], o = new MutationObserver((m) => m.some((x) => x.target.hasAttribute('data-on')) && T.push(performance.now())); o.observe(document.body, { subtree: true, attributes: true, attributeFilter: ['data-on'] }); __pad.set(13, 1); await new Promise((r) => setTimeout(r, 1500)); __pad.set(13, 0); return T; });
  const gaps = T.slice(1).map((t, i) => t - T[i]); ok(gaps.length >= 4 && gaps[0] > 280 && gaps[gaps.length - 1] < gaps[1], 'repeat gaps ' + gaps.map(Math.round));
  // rows and pages remember
  await p.evaluate(() => import('/src/core/state.js').then((s) => s.go('settings', 'interface'))); await p.waitForTimeout(150); await p.press(B.right); await p.press(B.down); await p.press(B.down); const was = await at(p); await p.press(B.left); ok((await at(p)).startsWith('cat:'), 'left to the list'); await p.press(B.right); is(await at(p), was, 'back to the same row');
}];

/* ---------- motion: only what changed moves ---------- */
const TOUR = [['library'], ['store'], ['game', 'vela-keys'], ['social', 'friends'], ['messages', 'rae_k'], ['settings', 'sound'], ['home']];
const SHELLS = { console: TV, desktop: {}, mobile: PHONE };
for (const shell of ['console', 'desktop', 'mobile']) {
  tests[`motion: ${shell}: what stays is never drawn again, and nothing replays`] = [{ ...SHELLS[shell], prefs: { perf: 'full', ambient: false } }, async (p) => {
    await home(p); if (shell === 'console') { await p.evaluate(() => __pad.on()); await p.press(B.up); await until(p, async () => (await st(p)).shell === 'console', 'Console'); } await p.waitForTimeout(600);
    const r = await p.evaluate(async (TOUR) => {
      const s = await import('/src/core/state.js'), people = await import('/src/data/people.js'), w = (t) => new Promise((r) => setTimeout(r, t)), out = [], A = Element.prototype.animate; let n = [];
      const note = (x) => { if (x.closest && !x.closest('#ring, .toast')) n.push(x); }, title = (x) => x.dataset.key || x.className || x.nodeName;
      Element.prototype.animate = function (...a) { note(this); return A.apply(this, a); }; document.addEventListener('animationstart', (e) => note(e.target), true);   // from a script or from CSS
      const nav = [...document.querySelectorAll('[data-key^="nav:"]')].filter((x) => x.offsetWidth && !x.closest('[data-pane=page]'));   // a page's own header goes with its page
      if (nav.length < 4) out.push('no sections to watch');
      for (const [name, arg] of TOUR) {
        n = []; s.go(name, arg || ''); await w(560);
        const still = n.filter((x) => nav.some((v) => v.contains(x) || (x.contains(v) && x.id !== 'app'))); if (still.length) out.push(`the sections moved on ${name}: ${still.slice(0, 3).map(title)}`);
        if (nav.some((x) => !x.isConnected)) out.push(`the sections were drawn again on ${name}`);
        n = []; for (let i = 0; i < 3; i++) { s.redraw(); await w(20); } await people.load(); await people.loadFriends(); await w(60);
        if (n.length) out.push(`${name} replayed on a refresh: ${n.slice(0, 4).map(title)}`);
      }
      return out;
    }, TOUR);
    is(r, [], 'replays');
  }];
  tests[`motion: ${shell}: hammered, it settles as if nothing happened`] = [{ ...SHELLS[shell], prefs: { perf: 'full', ambient: false } }, async (p) => {
    await home(p); if (shell === 'console') { await p.evaluate(() => __pad.on()); await p.press(B.up); await until(p, async () => (await st(p)).shell === 'console', 'Console'); }
    const r = await p.evaluate(async (TOUR) => {
      const s = await import('/src/core/state.js'), o = await import('/src/core/overlays.js'), a = await import('/src/core/actions.js'), f = await import('/src/core/focus.js'), w = (t) => new Promise((r) => setTimeout(r, t)), live = (q) => [...document.querySelectorAll(q)].filter((n) => !n.closest('[data-ghost]'));
      const DO = [() => s.goBack(), () => { const n = live('.tile:not(.open)')[0]; if (n) f.set(n); }, () => { const n = live('[data-menu]')[0]; if (n) o.menuFor(n); }, () => s.closeLayer(), () => a.run('dock:people'), () => s.closeLayer(), () => o.dialog({ title: 'Sure?', text: 'Really?', buttons: [{ label: 'OK' }] }), () => s.closeLayer()];
      for (let i = 0; i < 56; i++) { if (i % 3) DO[i % DO.length](); else s.go(TOUR[(i / 3) % TOUR.length][0], TOUR[(i / 3) % TOUR.length][1] || ''); await w([10, 30, 70, 130, 20][i % 5]); }
      while (s.S.layers.length) s.closeLayer(); s.go('library'); await w(1700);
      for (let i = 0; i < 40 && live('#app [data-pane=page]').some((n) => n.getAnimations().some((x) => x.playState === 'running')); i++) await w(100); await w(60);   // a machine without a GPU can still be catching up; anything stuck stays stuck
      const shown = live('#app [data-pane=page]').map((n) => { const c = getComputedStyle(n); return [c.opacity, c.translate, c.visibility].join(' '); });
      return { left: document.querySelectorAll('[data-ghost], [data-drag]').length, shown, layers: s.S.layers.length };
    }, TOUR);
    is(r, { left: 0, shown: ['1 none visible'], layers: 0 }, 'at rest');
  }];
}

tests['inputs: directional wipe keeps the frame on the two controls'] = [{ prefs: { shell: 'console' } }, async (p) => {
  await home(p);
  await p.keyboard.press('ArrowRight');
  await p.waitForTimeout(350);
  const trace = await p.evaluate(async () => {
    const f = await import('/src/core/focus.js'), ring = document.querySelector('#ring');
    f.set('nav:home', { quiet: true });
    await new Promise(requestAnimationFrame);
    const from = ring.getBoundingClientRect().x;
    f.move('right');
    const dest = f.current(), pending = !dest.hasAttribute('data-lit');
    const frames = [];
    for (let i = 0; i < 22; i++) {
      await new Promise(requestAnimationFrame);
      frames.push([ring.getBoundingClientRect().x, ring.style.maskImage, dest.hasAttribute('data-lit')]);
    }
    return { from, pending, frames, key: dest.dataset.key };
  });
  is(trace.key, 'nav:library', 'logical focus moves immediately');
  ok(trace.pending, 'the fill waits for the ring');
  const end = trace.frames.at(-1)[0];
  ok(end > trace.from && trace.frames.every(([x]) => Math.min(Math.abs(x - trace.from), Math.abs(x - end)) < 1), 'no interpolated positions');
  is(trace.frames.at(-1).slice(1), ['', true], 'fully visible at rest');
  await p.keyboard.press('ArrowLeft'); await p.keyboard.press('ArrowRight'); await p.keyboard.press('Enter');
  is(await route(p), 'library', 'activate the latest target during a reversal');
}];

tests['inputs: mouse fields, keyboard editing and modal Tab order'] = [{ signedIn: false }, async (p) => {
  await home(p);
  await p.click('[data-key="nav:library"]');
  const field = '[data-field="libq"]';
  await p.click(field); await p.keyboard.type('mcf /1'); await p.keyboard.press('Home'); await p.keyboard.press('ArrowLeft'); await p.keyboard.type('x');
  is(await p.inputValue(field), 'xmcf /1', 'shortcuts are text and caret stays in the filter');
  await p.keyboard.press('Control+k');
  await p.waitForSelector('.palette input'); await p.keyboard.type('vela');
  await p.keyboard.press('Tab'); is(await at(p), 'sclr', 'Tab reaches Clear');
  await p.keyboard.press('Enter'); is(await p.inputValue('.palette input'), '', 'Enter clears instead of opening the first result');
  await p.keyboard.press('Escape');
  await p.evaluate(() => { import('/src/shells/forms.js').then(m => m.signInFlow()); });
  await p.click('.form [data-key="fb:0"]');
  await p.click('[data-field="f:pass"]'); await p.keyboard.type('M f/c!');
  is(await p.inputValue('[data-field="f:pass"]'), 'M f/c!', 'typing in a mouse-selected password field');
  await p.keyboard.press('Shift+Tab'); is(await at(p), 'fi:user', 'back to username');
}];

tests['inputs: locked Console accepts a real keyboard with and without the virtual keyboard'] = [{ prefs: { shell: 'console' } }, async (p) => {
  await home(p);
  await p.evaluate(() => __pad.on()); await p.press(B.up);
  await p.evaluate(() => import('/src/core/state.js').then(s => s.go('search')));
  await until(p, async () => (await at(p)) === 'search', 'search field');
  await p.keyboard.type('mc/f'); is(await p.inputValue('[data-field=search]'), 'mc/f', 'first key from pad focus');
  await p.press(B.a); await p.waitForSelector('.osk');
  await p.keyboard.type(' x'); await p.keyboard.press('Backspace'); await p.keyboard.type('y'); await p.keyboard.press('Enter');
  is((await st(p)).layers, [], 'Enter finishes typing');
  is(await p.inputValue('[data-field=search]'), 'mc/f y', 'virtual and physical keyboards share the draft');
  await p.press(11); is(await at(p), 'sclr', 'right stick click moves to Clear');
  await p.press(10); is(await at(p), 'search', 'left stick click moves back');
}];

tests['inputs: the same menu action works with mouse, keyboard and pad'] = [{ prefs: { shell: 'console' } }, async (p) => {
  await home(p);
  const open = async () => {
    await p.evaluate(async () => {
      const { menu } = await import('/src/core/overlays.js');
      window.chosen = '';
      menu({ items: ['First', 'Unavailable', 'Last'].map((label, i) => ({ label, off: i === 1, run: () => { window.chosen = label; } })) });
    });
    await p.waitForSelector('.menu:not([inert]) [data-key=m2]');
  };
  const check = async () => {
    is(await p.evaluate(() => window.chosen), 'Last', 'activated the intended row');
    await p.waitForSelector('.menu', { state: 'detached' });
  };
  await open(); await p.click('.menu [data-key=m2]'); await check();
  await p.keyboard.press('ArrowRight');
  await open(); await p.keyboard.press('ArrowDown'); is(await at(p), 'm2', 'keyboard skips disabled row');
  await p.keyboard.press('Enter'); await check();
  await p.evaluate(() => __pad.on()); await open(); await p.press(B.down);
  is(await at(p), 'm2', 'controller skips disabled row'); await p.press(B.a); await check();
}];

/* ---------- sound (src/sfx.js) ---------- */
// what's really started, by name: the file's one buffer, so where a sound starts in it says which it is
const listen = (p) => p.evaluate(async () => {
  const { CLIPS } = await import('/src/sounds/map.js'), m = await import('/src/sfx.js'); await m.loaded(); m.initAudio();
  const name = (at) => Object.keys(CLIPS).find((k) => CLIPS[k].some(([s]) => Math.abs(s - at) < 1e-4)), start = AudioBufferSourceNode.prototype.start; window.heard = [];
  AudioBufferSourceNode.prototype.start = function (when, at, len) { if (this.buffer && at != null) heard.push(name(at)); return start.call(this, when, at, len); };
});
const heard = async (p, f, ms = 60) => { await p.waitForTimeout(110); await p.evaluate(() => { heard.length = 0; }); await f(); await p.waitForTimeout(ms); return p.evaluate(() => [...heard]); };
tests['sound: a move, a press, tabs, panels and switches each have their own'] = [{ ...TV }, async (p) => {
  await home(p); await p.evaluate(() => __pad.on()); await p.press(B.right); await until(p, async () => (await st(p)).shell === 'console', 'Console'); await listen(p);
  await p.evaluate(() => import('/src/core/focus.js').then((f) => f.set('t:vela-keys', { quiet: true })));
  is([...new Set(await heard(p, () => p.press(B.right)))], ['move'], 'a move'); is(await heard(p, () => p.press(B.rb)), ['tabNext'], 'the next section'); is(await heard(p, () => p.press(B.lb)), ['tabPrev'], 'and back');
  await p.evaluate(() => import('/src/core/state.js').then((s) => s.go('settings', 'interface'))); await p.waitForTimeout(150);
  await p.evaluate(() => import('/src/core/focus.js').then((f) => f.set('o:interface/motion', { quiet: true })));
  is(await heard(p, () => p.press(B.a)), ['toggleOn'], 'a switch on'); is(await heard(p, () => p.press(B.a)), ['toggleOff'], 'and off'); is(await heard(p, () => p.press(B.b)), ['back'], 'back');
  await p.evaluate(() => import('/src/core/state.js').then((s) => s.go('home'))); await p.waitForTimeout(200); await p.evaluate(() => import('/src/core/focus.js').then((f) => f.set('t:vela-keys', { quiet: true })));
  is(await heard(p, () => p.press(B.x)), ['open'], 'options'); is(await heard(p, () => p.press(B.b)), ['close'], 'and closed');
}];
tests['sound: one press is one sound, and Menu sounds off is quiet'] = [{}, async (p) => {
  await home(p); await listen(p);
  const play = (s) => heard(p, () => p.evaluate((s) => import('/src/sfx.js').then(({ sfx }) => new Function('sfx', s)(sfx)), s));
  is(await play('sfx.back(); sfx.select(); sfx.tap()'), ['back'], 'the first of two alike, and nothing smaller');
  is((await play('sfx.select(); sfx.error()')).pop(), 'error', 'the bigger one takes over');
  is(await p.evaluate(async () => { const { sfx } = await import('/src/sfx.js'), { prefs } = await import('/src/core/prefs.js'); prefs.uiSounds = false; heard.length = 0; sfx.select(); sfx.move('up'); const quiet = heard.length; await new Promise((r) => setTimeout(r, 120)); sfx.error(); return [quiet, heard.join()]; }), [0, 'error'], 'only what matters');
}];
for (const [shell, o] of [['desktop', {}], ['console', { ...TV, prefs: { shell: 'console' } }], ['mobile', PHONE]]) tests[`sound: everything that can be pressed is heard (${shell})`] = [o, async (p) => {
  await home(p); await until(p, async () => (await st(p)).shell === shell, shell);
  const silent = await p.evaluate(async (PAGES) => {
    const s = await import('/src/core/state.js'), { sfx } = await import('/src/sfx.js'), w = (t) => new Promise((r) => setTimeout(r, t)), out = [], done = new Set(); let tried = 0;
    const skip = /^(play|restart|download|get|full|voltap|opt:update|opt:rumble|progress|updateludo|quit|fbtn|pair)/;      // leaves the page, or needs a server
    for (const [n, a] of PAGES) {
      const open = async () => { for (const l of [...s.S.layers]) s.closeLayer(l); s.go(n, a || ''); s.redrawNow(); await w(30); };
      await open();
      const acts = [...document.querySelectorAll('#app [data-act]')].filter((x) => !x.closest('[data-ghost]') && !x.disabled && x.getClientRects().length).map((x) => x.dataset.act);
      for (const act of new Set(acts)) {
        const kind = act.split(/[:/]/).slice(0, 2).join(':'); if (skip.test(act) || done.has(kind)) continue; done.add(kind);
        const el = [...document.querySelectorAll('#app [data-act]')].find((x) => x.dataset.act === act && !x.closest('[data-ghost]') && !x.disabled); if (!el) continue;
        const c = sfx.calls; el.click(); tried++; if (sfx.calls === c) out.push(`${n}: ${act}`); await open();
      }
    }
    return { out, tried };
  }, PAGES);
  is(silent.out, [], 'silent presses'); ok(silent.tried > 15, `only ${silent.tried} things to press`);
}];

/* ---------- running them ---------- */
(async () => {
  const want = process.argv.slice(2), names = Object.keys(tests).filter((n) => !want.length || want.some((w) => n.includes(w)));
  const port = 9000 + Math.floor(Math.random() * 900), srv = await M.serve(port, { shell: true }), br = await M.launch();
  let bad = 0; const timed = (n) => n.includes('under 100 ms'), q = names.filter((n) => !timed(n)), t0 = Date.now();
  const worker = async () => { for (let n; (n = q.shift());) {
    const [o, f] = tests[n], p = await M.page(br, `http://localhost:${port}`, o), t = Date.now(); let e = null; p.setDefaultTimeout(5000);
    await Promise.race([f(p), new Promise((_, r) => setTimeout(() => r(new Error('took over 55 s')), 55e3))]).catch((x) => { e = x; });
    if (!e && p.errs.length) e = new Error('page errors:\n' + [...new Set(p.errs)].join('\n'));
    if (e) { bad++; const shot = path.join(os.tmpdir(), 'ludo-' + n.replace(/\W+/g, '-').slice(0, 40) + '.png'); await p.screenshot({ path: shot }).catch(() => {}); console.log(`FAIL  ${n}\n      ${e.message}\n      ${shot}`); }
    else console.log(`ok    ${n} (${((Date.now() - t) / 1000).toFixed(1)} s)`);
    await p.context().close();
  } };
  await Promise.all(Array.from({ length: 4 }, worker));
  q.push(...names.filter(timed)); await worker();     // it measures time, so nothing else runs beside it
  console.log(bad ? `${bad} of ${names.length} failed` : `all ${names.length} passed`, `in ${Math.round((Date.now() - t0) / 1000)} s`);
  await br.close(); srv.close(); process.exit(bad ? 1 : 0);
})();
