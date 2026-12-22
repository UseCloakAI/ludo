// node --test tools/encore/dj.test.mjs (Node 22+)
import test from 'node:test';
import assert from 'node:assert/strict';

globalThis.location = { origin: 'http://localhost' };
Object.defineProperty(navigator, 'onLine', { value: true });
const { discover, mixable } = await import('../../apps/encore/dj/discovery.js');
const { AutoDJ, entryCue } = await import('../../apps/encore/dj/autodj.js');
const { checkPlan, compilePlan, planTransition } = await import('../../apps/encore/dj/transitions.js');

const song = (title, artist = 'Artist') => ({ title, artist, id: title, audio: { url: title, durationSec: 200 } });
const seed = { active: song('First'), target: { genre: 'French house' } };
const deck = {
  bpm: () => 120, targetRate: () => 1, key: () => ({ tonic: 0, mode: 'major' }),
  track: { entry: seed }, playing: () => true,
};

test('only resolves supported new songs, prefers harmonic fit, rejects wrong genre and duplicate audio', async (t) => {
  const picks = [
    song('First (Radio Edit)'), song('Invented'), song('Slow'), song('Clash', 'B'),
    song('Twin', 'C'), song('Fresh', 'D'), song('Wrong', 'E'),
  ].map((s) => ({ ...s, bpm: s.title === 'Slow' ? 90 : 120, key: s.title === 'Clash' ? 'F#' : 'C' }));
  const calls = [];
  t.mock.method(globalThis, 'fetch', async (url, options) => {
    const body = JSON.parse(options.body);
    if (body.query) return Response.json({ items: picks.filter((p) => p.title !== 'Invented').map((p) => ({ title: p.artist + ' - ' + p.title })) });
    if (body.prompt) return Response.json({ json: { picks } });
    calls.push(body.q);
    const active = picks.find((p) => body.q === p.artist + ' - ' + p.title);
    if (active.title === 'Twin') active.audio = seed.active.audio;
    return Response.json({ results: [active], target: { genre: active.title === 'Wrong' ? 'Metal' : 'House' } });
  });
  const matches = [];
  for await (const result of discover(deck, [seed], new AbortController().signal)) matches.push(result.active.title);
  assert.deepEqual(calls, ['C - Twin', 'D - Fresh', 'E - Wrong']);
  assert.deepEqual(matches, ['Fresh']);
});

test('measured tempo overrides metadata and leaves space for a mix', () => {
  const track = (bpm, mixIn = 0) => ({ analysis: { bpm, mixIn }, duration: 160 });
  assert.ok(mixable(deck, track(61)));
  assert.ok(mixable(deck, track(124)));
  assert.ok(!mixable(deck, track(95)));
  assert.ok(!mixable(deck, track(120, 150)));
});

test('starting on the live deck does not reload it and Stop discards late results', async () => {
  let release;
  const pending = new Promise((resolve) => { release = resolve; });
  const dj = new AutoDJ({ decks: [deck, {}], other: () => ({}) }, [{ entry: seed }], {
    load: assert.fail,
    discover: async function* () { await pending; yield { active: song('Late') }; },
  });
  await dj.start();
  const ready = dj.next.ready;
  dj.stop();
  release();
  await ready;
  assert.equal(dj.order.length, 1);
  assert.equal(dj.next, null);
});

test('missed marker catches the next available bar', () => {
  const d = { ...deck, track: { analysis: {} }, duration: () => 120, period: () => 0.5,
    barBeat: (s) => s * 2, barPos: (b) => b / 2, mixOutPos: () => 100, posAt: () => 113.2, rate: () => 1 };
  const dj = new AutoDJ({ ctx: { currentTime: 10 }, lead: 0.1 }, [{ entry: seed }]);
  Object.assign(dj, { running: true, deck: d, pos: 0, next: { ok: true, deck: {} } });
  let scheduled;
  dj.mixFrom = (_, __, at) => { scheduled = at; };
  dj.tick();
  assert.ok(Math.abs(scheduled - 10.8) < 0.001);
});

test('blend crosses both bass isolators near half power and finishes neutral', () => {
  const { lanes } = compilePlan(checkPlan({ type: 'blend', beats: 16 }), { hasStems: () => false, get: (k) => k === 'low' ? 0 : 1 });
  for (const lane of lanes.filter((l) => l.ctl === 'low')) {
    const mid = lane.pts.find(([beat]) => beat === 8)[1];
    assert.ok(Math.abs((1 + mid) ** 3.4 - 0.5) < 0.02);
    assert.equal(lane.pts.at(-1)[1], lane.role === 'in' ? 0 : -1);
  }
});

test('a confident key clash requires an allowed small retune', () => {
  const key = { ...deck.key(), confidence: 0.9 };
  const live = { ...deck, track: { key }, engine: { autoKey: false, keyCap: 2 } };
  const track = { key: { ...key, tonic: 1 }, analysis: { bpm: 120, mixIn: 0 }, duration: 180 };
  assert.equal(mixable(live, track), false);
  live.engine.autoKey = true;
  assert.equal(mixable(live, track), true);
  live.engine.keyCap = 0;
  assert.equal(mixable(live, track), false);
});

test('a failed search retries only once and never loads a recording on the live deck', async () => {
  const live = { ...deck, track: { entry: seed, analysis: {} }, duration: () => 240, period: () => 0.5,
    barBeat: (s) => s * 2, barPos: (b) => b / 2, mixOutPos: () => 200, posAt: () => 70, pos: () => 70, rate: () => 1 };
  const attempts = [];
  const engine = { decks: [live, {}], ctx: { currentTime: 0 }, other: () => ({}) };
  const dj = new AutoDJ(engine, [{ entry: seed }], {
    load: assert.fail,
    discover: async function* (_, entries, signal, retry) { attempts.push(retry); },
  });
  try {
    await dj.start();
    await dj.next?.ready;
    engine.ctx.currentTime = 66;
    dj.tick();
    await dj.next?.ready;
    engine.ctx.currentTime = 135;
    dj.tick();
    assert.deepEqual(attempts, [false, true]);
    assert.equal(dj.next, null);
  } finally { dj.stop(); }
});

test('quiet intro lands on the bass swap without overriding manual or smart cues', () => {
  const sections = [0.31, 0.54, 0.77].map((level, i) => ({ level, t: i * 16 }));
  const inn = { track: { analysis: { sections } }, gridShift: 0, period: () => 0.5,
    barBeat: (s) => s * 2, barPos: (b) => b / 2, mixOutPos: () => 180, mixInPos: () => 0 };
  const plan = { type: 'bass', beats: 32, source: 'rules' };
  assert.equal(entryCue(inn, plan), 24);
  assert.equal(entryCue(inn, { ...plan, source: 'smart' }), 0);
  sections[1].level = 0.81;
  assert.equal(entryCue(inn, plan), 8);
  inn.track.mixInAt = 0;
  assert.equal(entryCue(inn, plan), 0);
});

test('shifted key retains the original certainty for planning a semitone match', () => {
  const makeDeck = (tonic) => ({ track: { key: { tonic, mode: 'minor', confidence: 0.8 }, analysis: {} },
    key: () => ({ tonic, mode: 'minor' }), bpm: () => 135, period: () => 60 / 135, rate: () => 1,
    hasStems: () => false, mixOutPos: () => 150, mixInPos: () => 0 });
  const eng = { autoKey: true, keyCap: 2 }, out = makeDeck(4), inn = makeDeck(3);
  assert.equal(planTransition(eng, out, inn).key, 'match');
  out.track.key.confidence = 0.25;
  assert.equal(planTransition(eng, out, inn).key, 'leave');
});

const { SETS, setItems } = await import('../../apps/encore/dj/sets.js');

test('each set has six different tracks with small reference tempo steps', () => {
  assert.ok(SETS.length >= 8);
  for (const { tracks, name } of SETS) {
    assert.equal(tracks.length, 6, name);
    assert.equal(new Set(tracks.map((p) => p.title)).size, 6, name);
    for (let i = 1; i < tracks.length; i++) {
      assert.ok(Math.abs(tracks[i].bpm / tracks[i - 1].bpm - 1) < 0.08, name);
    }
  }
});

test('set slots reuse library audio and resolve missing tracks only when requested', async (t) => {
  const set = SETS[0];
  const [first, second] = set.tracks;
  const saved = { active: song(first.title, first.artist) };
  const calls = [];
  t.mock.method(globalThis, 'fetch', async (_, options) => {
    calls.push(JSON.parse(options.body).q);
    const clip = song(second.title, second.artist);
    clip.audio.durationSec = 25;
    return Response.json({ results: [clip, song(second.title, 'Cover artist'), song(second.title, second.artist)] });
  });
  const items = setItems(set, [saved]);
  assert.equal(items[0].entry, saved);
  assert.equal(calls.length, 0);
  const entry = await items[1].resolve(new AbortController().signal);
  assert.equal(entry.active.artist, second.artist);
  assert.equal(entry.active.audio.durationSec, 200);
  assert.deepEqual(calls, [second.artist + ' - ' + second.title]);
});

test('set skips missing, repeated and incompatible tracks, then continues with the set genre', async () => {
  const engine = { decks: [deck, {}], other: () => ({}), ctx: { currentTime: 0 } };
  let style;
  const dj = new AutoDJ(engine, [
    { entry: seed },
    { entry: { active: song('Missing') }, resolve: async () => { throw new Error('Missing'); } },
    { entry: seed },
    { entry: { active: song('Slow') } },
  ], {
    genre: 'House',
    async load(entry, _, { check }) {
      assert.notEqual(entry.active.title, 'First');
      const track = { analysis: { bpm: entry.active.title === 'Slow' ? 93 : 120, mixIn: 0 }, duration: 210 };
      return check(track) ? track : null;
    },
    async *discover(_, history, signal, retry, genre) {
      style = genre;
      assert.deepEqual(history, [seed]);
      yield { active: song('Next') };
    },
  });
  try {
    await dj.start();
    for (let i = 0; i < 5 && !dj.next?.ok; i++) await dj.next?.ready;
    assert.equal(style, 'House');
    assert.equal(dj.upcoming().entry.active.title, 'Next');
    assert.equal(dj.current().gap.preset, null);
    assert.ok(dj.next.ok);
  } finally { dj.stop(); }
});

const { QueueMix } = await import('../../apps/encore/queue-mix.js');

test('a live queue change replaces only the idle deck and keeps a set behind requests', () => {
  const request = { id: 'request' }, another = { id: 'another' };
  const setSong = { id: 'set' };
  const dj = new AutoDJ({}, [{ entry: seed }, { entry: setSong }]);
  const controller = new AbortController();
  let loads = 0;
  Object.assign(dj, { pos: 0, running: true, started: true, next: { controller },
    updateQueue: QueueMix.prototype.updateQueue,
    preload() { loads++; this.next = { controller: new AbortController() }; } });
  dj.updateQueue([request]);
  assert.equal(controller.signal.aborted, true);
  assert.equal(dj.current().entry, seed);
  assert.equal(dj.upcoming().entry, request);
  dj.updateQueue([request, another]);
  assert.equal(loads, 1);
  dj.updateQueue([another, request]);
  assert.equal(dj.upcoming().entry, another);
  dj.updateQueue([]);
  assert.equal(dj.upcoming().entry, setSong);
  assert.equal(loads, 3);
});

test('queue edits during a transition wait for the new song to take over', () => {
  const dj = new AutoDJ({ transition: {} }, [{ entry: seed }]);
  Object.assign(dj, { pos: 0, running: true, started: true, preload() {} });
  const entries = [{ id: 'new' }];
  QueueMix.prototype.updateQueue.call(dj, entries);
  assert.equal(dj.upcoming(), null);
  dj.engine.transition = null;
  QueueMix.prototype.updateQueue.call(dj, dj.deferred);
  assert.equal(dj.upcoming().entry, entries[0]);
});

test('play now waits for the requested recording and never advances to a replacement', () => {
  let advances = 0;
  const dj = {
    engine: {}, next: { ok: false }, upcoming: () => ({ entry: { id: 'request' } }),
    advance() { advances++; }, playRequested: QueueMix.prototype.playRequested,
  };
  dj.playRequested('request');
  assert.equal(advances, 0);
  assert.equal(dj.requestedId, 'request');
  dj.next.ok = true;
  dj.playRequested(dj.requestedId);
  assert.equal(advances, 1);
  assert.equal(dj.requestedId, null);
  dj.playRequested('removed');
  assert.equal(advances, 1);
});

const queueMix = (items) => {
  const m = new AutoDJ({}, items);
  Object.assign(m, { finder: new AbortController(), search: QueueMix.prototype.search, find: QueueMix.prototype.find,
    findAll: QueueMix.prototype.findAll, resolveItem: QueueMix.prototype.resolveItem });
  return m;
};

test('a set searches every song at the start, once each, and one miss does not stop the rest', async () => {
  const calls = [];
  const item = (name, fail) => ({ entry: { active: song(name) }, async resolve() {
    calls.push(name);
    if (fail) throw new Error('No matching recording found.');
    return { id: name, active: song(name) };
  } });
  const m = queueMix([item('A'), item('B', true), item('C'), { entry: seed }]);
  const first = m.resolveItem(m.items[0], new AbortController().signal);
  await m.findAll();
  await first;
  assert.deepEqual(calls.sort(), ['A', 'B', 'C']);
  assert.deepEqual(m.items.map((it) => it.state), ['ready', 'missing', 'ready', undefined]);
  assert.equal(m.items[0].entry.id, 'A');
  await assert.rejects(m.resolveItem(m.items[1], new AbortController().signal));
  assert.equal(calls.length, 3);
});

test('a busy search waits its turn instead of dropping the song', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  let tries = 0;
  const m = queueMix([{ entry: { active: song('A') }, async resolve() {
    if (!tries++) throw Object.assign(new Error('busy'), { status: 429 });
    return { id: 'A', active: song('A') };
  } }]);
  const done = m.findAll();
  for (let i = 0; i < 10; i++) await Promise.resolve();
  assert.equal(m.items[0].state, 'waiting');
  t.mock.timers.tick(12000);
  await done;
  assert.equal(m.items[0].state, 'ready');
});

test('set search passes over other cuts, asks again without them, and accepts edits and remasters', async (t) => {
  const set = { tracks: [{ artist: 'Daft Punk', title: 'One More Time' }] };
  const asked = [];
  t.mock.method(globalThis, 'fetch', async (_, options) => {
    const body = JSON.parse(options.body);
    asked.push(body.exclude || []);
    const wrong = { ...song('One More Time', 'Daft Punk'), id: 'w', name: 'Daft Punk - One More Time (MTV Unplugged)' };
    const right = { ...song('One More Time (Radio Edit) [feat. Romanthony] - Remastered 2011', 'Daft Punk, Romanthony'), id: 'r' };
    return Response.json({ results: body.exclude ? [right] : [wrong] });
  });
  const entry = await setItems(set, [])[0].resolve(new AbortController().signal);
  assert.equal(entry.id, 'r');
  assert.deepEqual(asked, [[], ['w']]);
});

const { Covers } = await import('../../apps/encore/covers.js');

test('covers: three lookups at a time, a failed one is retried, a real miss is kept', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  let live = 0, peak = 0;
  const calls = {};
  const covers = new Covers(async ({ title }) => {
    calls[title] = (calls[title] || 0) + 1;
    peak = Math.max(peak, ++live);
    await null; await null;
    live--;
    if (title === 'flaky' && calls[title] === 1) throw new Error('403');
    return title === 'none' ? null : { thumbUrl: title };
  });
  const all = ['a', 'b', 'flaky', 'none', 'c'].map((title) => covers.want({ title, artist: 'x' }));
  covers.want({ title: 'a', artist: 'X' });
  for (let i = 0; i < 40; i++) await Promise.resolve();
  assert.equal(covers.peek({ title: 'flaky', artist: 'x' }), undefined);
  t.mock.timers.tick(4000);
  const art = await Promise.all(all);
  assert.deepEqual(art.map((x) => x?.thumbUrl), ['a', 'b', 'flaky', undefined, 'c']);
  assert.equal(peak, 3);
  assert.deepEqual(calls, { a: 1, b: 1, flaky: 2, none: 1, c: 1 });
});

test('sets: an upload named just "Artist, Title" counts, one with more in its name does not', async (t) => {
  const real = globalThis.fetch;
  t.after(() => { globalThis.fetch = real; });
  let title;
  globalThis.fetch = async () => Response.json({ target: {}, results: [
    { id: 'u', title, artist: 'Some Channel', name: title, audio: { url: '/u.mp3', durationSec: 231 }, stems: [] }] });
  const find = () => setItems({ tracks: [{ artist: 'Donna Summer', title: 'Hot Stuff' }] }, [])[0].resolve(new AbortController().signal);
  title = 'Donna Summer -- Hot Stuff Video HQ';
  const { active } = await find();
  assert.deepEqual([active.id, active.title, active.artist], ['u', 'Hot Stuff', 'Donna Summer']);
  title = 'Donna Summer - Hot Stuff (12" Remix)';
  await assert.rejects(find());
});

test('sets: "Gin & Juice" is "Gin and Juice"', async (t) => {
  t.mock.method(globalThis, 'fetch', async () => Response.json({ results: [{ ...song('Gin & Juice', 'Snoop Dogg'), id: 'g' }] }));
  const entry = await setItems({ tracks: [{ artist: 'Snoop Dogg', title: 'Gin and Juice' }] }, [])[0].resolve(new AbortController().signal);
  assert.equal(entry.id, 'g');
});

const { officialTrack } = await import('../../worker/encore/official.js');

test('finder: the plain release beats a duet, a mix or another edition nobody typed', async (t) => {
  const real = globalThis.fetch;
  t.after(() => { globalThis.fetch = real; });
  let list;
  globalThis.fetch = async () => Response.json({ results: list.map(([trackName, artistName, sec]) => (
    { kind: 'song', trackName, artistName, trackTimeMillis: sec * 1000, collectionName: 'Album' })) });
  const pick = async (q, artist, title) => {
    const r = await officialTrack({ title, artist }, q);
    return `${r.artist}: ${r.title}`;
  };
  list = [['Firework', 'Katy Perry & Kacey Musgraves', 230], ['Firework', 'Katy Perry', 228]];
  assert.equal(await pick('Katy Perry - Firework', 'Katy Perry', 'Firework'), 'Katy Perry: Firework');
  list = [['Another Chance (Afterlife Mix)', 'Roger Sanchez', 331], ['Another Chance', 'Roger Sanchez', 450]];
  assert.equal(await pick('Roger Sanchez - Another Chance', 'Roger Sanchez', 'Another Chance'), 'Roger Sanchez: Another Chance');
  assert.equal(await pick('Roger Sanchez - Another Chance (Afterlife Mix)', 'Roger Sanchez', 'Another Chance'), 'Roger Sanchez: Another Chance (Afterlife Mix)');
  list = [['Just Dance (Solo Version)', 'Lady Gaga', 240], ['Just Dance (feat. Colby O\'Donis)', 'Lady Gaga', 242]];
  assert.equal(await pick('Lady Gaga - Just Dance', 'Lady Gaga', 'Just Dance'), 'Lady Gaga: Just Dance (feat. Colby O\'Donis)');
  list = [['California Love (Long Radio Edit)', '2Pac', 280], ['California Love (Original Version) [feat. Dr. Dre & Roger]', '2Pac', 285]];
  assert.equal(await pick('2Pac - California Love', '2Pac', 'California Love'), '2Pac: California Love (Original Version) [feat. Dr. Dre & Roger]');
  list = [['Another Chance (Afterlife Mix)', 'Roger Sanchez', 331], ['Another Chance (Radio Edit)', 'Roger Sanchez', 200]];
  assert.equal(await pick('Roger Sanchez - Another Chance', 'Roger Sanchez', 'Another Chance'), 'Roger Sanchez: Another Chance (Radio Edit)');
  // nothing but a named mix: still that, once nowhere else has the song
  list = list.slice(0, 1);
  assert.equal(await pick('Roger Sanchez - Another Chance', 'Roger Sanchez', 'Another Chance'), 'Roger Sanchez: Another Chance (Afterlife Mix)');
  // the only credit there is still wins
  list = [['Ferrari (Extended Version)', 'James Hype', 300], ['Ferrari', 'James Hype & Miggy Dela Rosa', 186]];
  assert.equal(await pick('James Hype - Ferrari', 'James Hype', 'Ferrari'), 'James Hype & Miggy Dela Rosa: Ferrari');
});

const { studio, acoustic, rejected, studioMatch } = await import('../../apps/encore/dj/catalog.js');
const { recordingFor, cuesFor } = await import('../../apps/encore/dj/recordings.js');
const { inspectStems } = await import('../../apps/encore/dj/separation.js');
const { validRoutine } = await import('../../apps/encore/dj/routines.js');
const { measuredScore, bridges } = await import('../../apps/encore/dj/discovery.js');
const { handleEncore } = await import('../../worker/encore/index.js');
const { readFile } = await import('node:fs/promises');

const acousticTake = {
  id: acoustic.slice(0, 16), title: 'Firework', artist: 'Katy Perry & Kacey Musgraves',
  name: 'Firework (Made Famous by Katy Perry) (Acoustic Version)',
  audio: { sha256: acoustic, durationSec: 228, url: '/acoustic' },
};
const correctTake = { ...song('Firework', 'Katy Perry'), id: studio.slice(0, 16),
  name: 'Katy Perry - Firework (Audio)', audio: { sha256: studio, url: '/studio', durationSec: 228.4 } };

test('Firework rejects either stale identifier and a plausible 228 second uploader', () => {
  assert.equal(studioMatch(correctTake), true);
  assert.equal(studioMatch(acousticTake), false);
  assert.equal(studioMatch({ ...correctTake, id: acousticTake.id }), false);
  assert.equal(rejected({ ...acousticTake, id: 'new' }), true);
  assert.equal(studioMatch({ ...correctTake, audio: { durationSec: 228, url: '/unverified' } }), false);
  assert.equal(studioMatch({ ...acousticTake, artist: 'Uploader', id: 'x', audio: { durationSec: 228 } }), false);
});

test('worker bypasses a poisoned Firework query without changing preferences', async () => {
  const url = new URL('https://example.org/api/encore/search');
  const req = new Request(url, { method: 'POST', headers: { origin: url.origin },
    body: JSON.stringify({ q: 'Katy Perry - Firework', skipStems: true }) });
  const env = { KV: { put: assert.fail, get: async key => {
    if (key.startsWith('encore:q:')) return { results: [acousticTake] };
    if (key === 'encore:song:' + correctTake.id) return { ...correctTake, target: { artist: 'Katy Perry' } };
    return null;
  } } };
  const result = await (await handleEncore(req, env, { waitUntil: assert.fail }, url)).json();
  assert.deepEqual(result.results, [correctTake]);
});

test('an expired hint retries with exclusions and leaves a saved acoustic take untouched', async t => {
  const calls = [];
  t.mock.method(globalThis, 'fetch', async (url, options) => {
    if (url.includes('/song/')) return Response.json(acousticTake);
    const body = JSON.parse(options.body);
    calls.push(body);
    return Response.json({ results: [calls.length === 1 ? acousticTake : correctTake] });
  });
  const saved = { id: 'existing', active: acousticTake };
  const item = setItems(SETS[3], [saved])[4];
  const entry = await item.resolve(new AbortController().signal);
  assert.deepEqual(calls[1].exclude, [acousticTake.id, acoustic]);
  assert.equal(entry.active.audio.sha256, studio);
  assert.equal(saved.active, acousticTake);
  assert.equal(entry.target.bpm, 124);
  assert.equal(entry.target.genre, 'Dance pop');
});

test('all 48 set slots, artwork and recording hashes match the reviewed manifest', async () => {
  const recordings = JSON.parse(await readFile(new URL('recordings.json', import.meta.url)));
  assert.equal(new Set(Object.values(recordings).map(r => r.sha256)).size, 48);
  for (const [i, set] of SETS.entries()) for (const [j, pick] of set.tracks.entries()) {
    const row = recordings[(i + 1) + '.' + (j + 1)];
    const hint = recordingFor(pick);
    assert.deepEqual(row.request, pick);
    assert.equal(row.art, hint.thumbUrl);
    assert.equal(row.sha256, hint.hash);
    assert.equal(row.id, hint.hash.slice(0, 16));
    assert.ok(row.artDecoded && row.duration > 60 && row.available);
    assert.match(row.art, /^https:\/\/[^/]+\.mzstatic\.com\//);
  }
  assert.equal(cuesFor(studio).exit, 223.24);
  assert.equal(cuesFor(acoustic).exit, undefined);
  assert.equal(cuesFor(studio.slice(0, 16)).exit, undefined);
});

test('separation detects shared encoder delay and rejects missing, silent, doubled and offset lanes', () => {
  let v = 42;
  const seq = () => ((v = (Math.imul(v, 1664525) + 1013904223) >>> 0) / 2 ** 32 - 0.5) * 0.25;
  const n = 16000;
  const buffer = data => ({ length: n, numberOfChannels: 1, sampleRate: 1000, getChannelData: () => data });
  const parts = Array.from({ length: 4 }, () => Float32Array.from({ length: n }, seq));
  const ref = buffer(Float32Array.from({ length: n }, (_, i) => parts.reduce((s, p) => s + p[i], 0)));
  const lanes = parts.map(p => buffer(Float32Array.from({ length: n }, (_, i) => p[i - 9] || 0)));
  const result = inspectStems(ref, lanes);
  assert.ok(result.ok && result.offset === 9);
  assert.equal(inspectStems(ref, lanes.slice(1)).ok, false);
  for (const wrong of [lanes[0], buffer(new Float32Array(n)), buffer(parts[3])]) {
    assert.equal(inspectStems(ref, [...lanes.slice(0, 3), wrong]).ok, false);
  }
});

test('automatic exchange swaps bass on beat 16, protects vocals and rejects stale or unsafe actions', () => {
  assert.equal(checkPlan({ type: 'exchange', beats: 16 }), null);
  assert.equal(checkPlan({ type: 'exchange', beats: 32 }, { stems: false }), null);
  const loop = { start: 4, end: 12, beats: 16 };
  const plan = { ...checkPlan({ type: 'exchange', beats: 32 }), rate: 1, recordings: ['a', 'b'], loop };
  const d = songKey => ({ track: { songKey, stemQuality: { ok: true }, analysis: { loops: [{ ...loop, confidence: 0.81 }] } },
    beatIndex: t => 2 * t, duration: () => 120, period: () => 0.5 });
  const a = d('a'), b = d('b');
  assert.equal(validRoutine(plan, a, b, 80, 4), true);
  assert.deepEqual(plan.moves.filter(m => m.target === 'bass').map(m => m.at + m.over / 2), [16, 16]);
  assert.equal(plan.moves.find(m => m.target === 'vocals' && m.deck === 'in').at, 16);
  for (const change of [{ rate: 1.4 }, { loop: { ...loop, end: 13 } }, { recordings: ['b', 'a'] }]) {
    assert.equal(validRoutine({ ...plan, ...change }, a, b, 80, 4), false);
  }
  assert.equal(validRoutine(plan, a, b, 113, 4), false);
  assert.equal(validRoutine(plan, a, b, 80, -1), false);
  delete b.track.stemQuality;
  assert.equal(validRoutine(plan, a, b, 80, 4), false);
});

test('measured energy and vocal clash penalize a repeated artist without changing the queue', () => {
  const source = { ...deck, track: { analysis: { mixOut: 180, sections: [{ t: 170, level: 0.8, bass: 0.7, vocal: 1 }] } } };
  const candidate = (artist, vocal, bpm = 120) => ({ duration: 180, artist, key: deck.key(),
    analysis: { mixIn: 0, bpm, sections: [{ t: 0, level: 0.8, bass: 0.7, vocal }] } });
  const score = (...args) => measuredScore(source, candidate(...args), [seed]);
  assert.ok(score('Fresh', 0) > score('Fresh', 1));
  assert.ok(score('Fresh', 1) > score('Artist', 1));
  assert.equal(score('Fresh', 0, 90), -Infinity);
});

test('a catalogue bridge stays in style and excludes the played set', async t => {
  const played = SETS[0].tracks.map(active => ({ active }));
  t.mock.method(globalThis, 'fetch', async url => {
    const id = url.split('/').at(-1);
    const pick = SETS.flatMap(s => s.tracks).find(p => recordingFor(p).hash.startsWith(id));
    return Response.json({ ...pick, id, audio: { sha256: recordingFor(pick).hash, url } });
  });
  const list = [];
  for await (const e of bridges(deck, played, new AbortController().signal, 'House')) list.push(e.active.title);
  assert.equal(list.length, 2);
  assert.ok(list.every(title => !played.some(e => e.active.title === title)));
});

test('removing or preempting generated picks aborts their pending work', () => {
  const dj = new AutoDJ({}, [{ entry: seed }, { entry: { id: 'found' }, discovered: true }]);
  const controller = new AbortController(), ahead = new AbortController();
  Object.assign(dj, { pos: 0, running: true, started: true, next: { controller }, ahead: { controller: ahead },
    preload() {}, excluded: new Set(), removals: new Set() });
  QueueMix.prototype.updateQueue.call(dj, [{ id: 'requested' }]);
  assert.ok(controller.signal.aborted && ahead.signal.aborted);
  assert.equal(dj.upcoming().entry.id, 'requested');
  assert.equal(dj.order.length, 2);
});

test('a late load holds a buffered phrase and releases it once the next recording is ready', () => {
  let loop;
  const d = { ...deck, duration: () => 120, period: () => 0.5, posAt: () => 110, pos: () => 110,
    rate: () => 1, barPos: b => b / 2, barBeat: t => t * 2, mixOutPos: () => 115,
    track: { analysis: { sections: [] } }, setLoop: (...p) => { loop = p; }, exitLoop: () => { loop = null; } };
  const dj = new AutoDJ({ ctx: { currentTime: 0 }, lead: 0.1 }, [{ entry: seed }], { mode: 'mix' });
  Object.assign(dj, { running: true, started: true, deck: d, pos: 0, next: { ok: false }, events: [],
    releaseHold: QueueMix.prototype.releaseHold });
  QueueMix.prototype.tick.call(dj);
  assert.deepEqual(loop, [110, 118]);
  assert.equal(dj.events[0].kind, 'waiting');
  dj.next = { ok: true, deck: {} };
  QueueMix.prototype.tick.call(dj);
  assert.equal(loop, null);
});

test('a frozen output timestamp cannot advance the playhead during an interruption', async () => {
  const { DJEngine } = await import('../../apps/encore/dj/engine.js');
  const stamp = { contextTime: 41, performanceTime: 1 };
  const ctx = { state: 'suspended', currentTime: 41.01, getOutputTimestamp: () => stamp };
  const read = () => DJEngine.prototype.audibleTime.call({ ctx });
  assert.equal(read(), 41);
  ctx.state = 'interrupted';
  assert.equal(read(), 41);
  ctx.state = 'running';
  assert.ok(read() >= 41 && read() <= ctx.currentTime);
  delete ctx.getOutputTimestamp;
  ctx.outputLatency = 0.01;
  assert.equal(read(), 41);
});

test('a busy recording cache passes Retry-After to the bounded queue finder', async t => {
  t.mock.method(globalThis, 'fetch', async () => new Response(null, {
    status: 429, headers: { 'Retry-After': '45' },
  }));
  const [item] = setItems(SETS[0], []);
  await assert.rejects(item.resolve(new AbortController().signal), { status: 429, retryMs: 45000 });
});

test('each adjacent pair has one final decision per mode on the current recordings', async () => {
  const { rows } = JSON.parse(await readFile(new URL('auditions.json', import.meta.url)));
  const accepted = rows.filter(r => r.final);
  const slots = new Set();
  assert.equal(new Set(rows.map(r => r.file)).size, rows.length);
  for (const r of rows) {
    assert.match(r.sha256, /^[a-f0-9]{64}$/);
    assert.match(r.observation, /^\d+:\d\d/);
    assert.equal(r.final, r.verdict === 'accepted');
    if (!r.final) {
      assert.ok(accepted.some(a => a.file === r.retest && a.pair === r.pair && a.mode === r.mode));
      continue;
    }
    const [i, j] = r.pair.split('.').map(Number);
    const { tracks } = SETS[i - 1];
    assert.ok(['mix', 'dj'].includes(r.mode));
    assert.deepEqual(r.recordings, [tracks[j - 1], tracks[j]].map(p => recordingFor(p).hash));
    assert.ok(r.start * r.bpm[0] / 60 >= 32);
    assert.ok(r.entry >= r.start && r.end >= r.entry);
    assert.ok((r.duration - r.end) * r.bpm[1] / 60 >= 32);
    assert.equal(r.stems, r.mode === 'dj' && !r.fallback);
    if (r.loop) assert.ok(r.stems && r.loop.beats === 16 && r.technique === 'exchange');
    slots.add(r.pair + '-' + r.mode);
  }
  assert.equal(slots.size, accepted.length);
  assert.equal(slots.size, SETS.reduce((n, s) => n + 2 * (s.tracks.length - 1), 0));
  assert.ok(accepted.some(r => r.loop));
  assert.ok(accepted.some(r => r.fallback));
});

test('master auditions cover every current pair with bounded output and verified stem sources', async () => {
  const { rows } = JSON.parse(await readFile(new URL('master-auditions.json', import.meta.url)));
  const library = JSON.parse(await readFile(new URL('recordings.json', import.meta.url)));
  const slots = new Map(rows.map(r => [r.pair + '-' + r.mode, r]));
  assert.equal(slots.size, rows.length);
  assert.equal(slots.size, SETS.reduce((n, s) => n + 2 * (s.tracks.length - 1), 0));
  for (const [i, set] of SETS.entries()) {
    for (let j = 1; j < set.tracks.length; j++) {
      const pair = (i + 1) + '.' + j;
      const sources = [library[pair], library[(i + 1) + '.' + (j + 1)]];
      for (const mode of ['mix', 'dj']) {
        const row = slots.get(pair + '-' + mode);
        assert.ok(row, pair + '-' + mode);
        assert.match(row.sha256, /^[a-f0-9]{64}$/);
        assert.match(row.observation, /^\d+:\d\d /);
        assert.deepEqual(row.recordings, sources.map(s => s.sha256));
        assert.ok(row.peak > row.rms && row.rms > 0 && row.peak <= 0.9375);
        assert.ok(row.decodedPeak > 0 && row.decodedPeak < 1);
        assert.ok(row.start * row.bpm[0] / 60 >= 32);
        assert.ok((row.duration - row.end) * row.bpm[1] / 60 >= 32);
        const separated = mode === 'dj' && sources.every(s => s.stems);
        assert.equal(row.quality.length, 2);
        assert.equal(Boolean(row.fallback), mode === 'dj' && !separated);
        if (separated) {
          assert.deepEqual(row.stemHashes, sources.map(s => s.stems));
          assert.ok(row.quality.every(q => q.ok && q.residual ** 2 < 0.12));
          assert.ok(['exchange', 'vocals', 'drums'].includes(row.technique));
        } else assert.deepEqual(row.quality, [null, null]);
        const cues = cuesFor(sources[0].sha256);
        const exit = (separated && cues.stemExit) || cues.exit;
        if (exit != null) assert.ok(Math.abs(row.exitSeconds - exit) < 0.01, row.file);
      }
    }
  }
});
