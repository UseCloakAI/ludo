// node --test tools/encore/stems.test.mjs (Node 22+)
import test from 'node:test';
import assert from 'node:assert/strict';

const saved = new Map();
globalThis.localStorage = { getItem: (k) => saved.get(k) ?? null, setItem: (k, v) => { saved.set(k, String(v)); } };
globalThis.location = { origin: 'http://localhost' };
Object.defineProperty(navigator, 'onLine', { value: true, configurable: true });
const store = await import('../../apps/encore/stem-store.js');
const { delayOf } = await import('../../apps/encore/dj/separation.js');
const { Deck } = await import('../../apps/encore/dj/engine.js');
const { QueueMix } = await import('../../apps/encore/queue-mix.js');
const { splitMp3Stems } = await import('../../worker/encore/split.js');

const ROLES = ['vocals', 'drums', 'bass', 'other'];
const lanes = (tag = 'x') => ROLES.map((role) => ({ id: role, role, label: role, url: `/audio/${tag}-${role}.mp3` }));
const song = (sha, extra = {}) => ({ id: sha.slice(0, 4), title: sha, audio: { url: `/audio/${sha}.mp3`, sha256: sha }, stems: [], ...extra });
const sse = (...events) => new Response(events.map(([e, d]) => `event: ${e}\ndata: ${JSON.stringify(d)}\n\n`).join(''), { headers: { 'content-type': 'text/event-stream' } });

test('stems belong to the recording: any entry of it finds them, and stays open once opened', async (t) => {
  let asked = 0;
  t.mock.method(globalThis, 'fetch', async () => { asked++; return sse(['status', { stage: 'split', text: 'Separating', pct: 40 }], ['result', { mode: 'mp3-stems', split: 'brain', stems: lanes('a') }]); });
  const said = [];
  const [one, two] = await Promise.all([
    store.brainStems(song('aaaa1'), { onStatus: (ev) => said.push(ev.pct) }),
    store.brainStems(song('aaaa1')),
  ]);
  assert.equal(asked, 1);
  assert.deepEqual(one, two);
  assert.deepEqual(said, [40]);
  const again = song('aaaa1', { id: 'found-again' });
  assert.equal(store.isOpen(again), false);
  store.openStems(song('aaaa1'));
  assert.equal(store.isOpen(again), true);
  assert.equal(store.stemsOf(again).length, 4);
  await store.brainStems(again);
  assert.equal(asked, 1);
  store.forgetStems(again);
  assert.equal(store.stemsOf(again).length, 0);
  assert.equal(store.isOpen(again), true);
});

test('stems without files (the old on-device split) are never played as stems', async (t) => {
  const old = song('bbbb1', { separated: true, split: 'client', stems: ROLES.map((role) => ({ id: role, role })) });
  assert.deepEqual(store.stemsOf(old), []);
  t.mock.method(globalThis, 'fetch', async () => sse(['result', { mode: 'mp3-split-client', split: 'client', stems: old.stems }]));
  await assert.rejects(store.brainStems(old), { code: 'brain_offline' });
});

test('one caller leaving does not stop the separation for the others', async (t) => {
  let finish;
  t.mock.method(globalThis, 'fetch', () => new Promise((r) => { finish = () => r(sse(['result', { stems: lanes('c') }])); }));
  const leaving = new AbortController();
  const gone = store.brainStems(song('cccc1'), { signal: leaving.signal });
  const stays = store.brainStems(song('cccc1'));
  leaving.abort();
  await assert.rejects(gone, { name: 'AbortError' });
  finish();
  assert.equal((await stays).length, 4);
});

test('what went wrong is said in words that can be shown', async (t) => {
  const reply = t.mock.method(globalThis, 'fetch', async () => { throw new TypeError('Failed to fetch'); });
  await assert.rejects(store.brainStems(song('dddd1')), { message: 'Couldn’t reach Cloak Brain.' });
  reply.mock.mockImplementation(async () => sse(['error', { error: 'split_failed', message: 'Cloak Brain couldn’t separate this one.', status: 502 }]));
  await assert.rejects(store.brainStems(song('dddd1')), { code: 'split_failed', message: 'Cloak Brain couldn’t separate this one.' });
});

test('/split answers from Brain only: an error when it is away, all four lanes when it is not', async () => {
  const kept = new Map(), files = new Map([['audio/s1.mp3', 'mp3']]);
  const env = (brain) => ({
    KV: { get: async (k) => kept.get(k) ?? null, put: async (k, v) => { kept.set(k, JSON.parse(v)); } },
    R2: { get: async (k) => (files.has(k) ? { body: files.get(k) } : null), head: async () => null, put: async () => {} },
    ...(brain && { BLINKS: { fetch: brain } }),
  });
  let e;
  try { await splitMp3Stems(env(null), 's1'); } catch (x) { e = x; }
  assert.equal(e?.code, 'brain_offline');
  try { await splitMp3Stems(env(async () => new Response(JSON.stringify({ ok: false }) + '\n')), 's1'); } catch (x) { e = x; }
  assert.equal(e?.code, 'split_failed');
  assert.equal(kept.size, 0);
  kept.set('encore:split:v1:s1', { stems: lanes('k').slice(0, 3) });
  await assert.rejects(splitMp3Stems(env(null), 's1'));
  kept.set('encore:split:v1:s1', { stems: lanes('k') });
  assert.equal((await splitMp3Stems(env(null), 's1')).stems.length, 4);
});

test('the stems are lined up with the full mix they came from', () => {
  const sr = 8000, n = sr * 6, late = 37;
  const buffer = (data) => ({ length: data.length, sampleRate: sr, numberOfChannels: 1, duration: data.length / sr, getChannelData: () => data });
  let seed = 7;
  const noise = () => Float32Array.from({ length: n }, () => ((seed = (seed * 16807) % 2147483647) / 2147483647 - 0.5) * 0.4);
  const parts = [noise(), noise(), noise(), noise()];
  const full = Float32Array.from({ length: n }, (_, i) => parts.reduce((s, p) => s + p[i], 0));
  const shifted = parts.map((p) => { const out = new Float32Array(n); out.set(p.subarray(0, n - late), late); return buffer(out); });
  assert.equal(delayOf(buffer(full), shifted), late / sr);
  assert.equal(delayOf(buffer(full), shifted.slice(1)), 0);
});

/* ---------- The listener's levels on a mix's deck ---------- */

const param = () => ({ value: 1, setValueAtTime(v) { this.value = v; }, setTargetAtTime(v) { this.value = v; }, linearRampToValueAtTime(v) { this.value = v; }, cancelScheduledValues() {}, cancelAndHoldAtTime() {} });
const gains = (roles) => new Map(roles.map((r) => [r, { gain: param() }]));
function source(roles, track) {
  const sent = [];
  return { sent, node: { schedule: (x) => sent.push(x) }, split: {}, gains: gains(roles), hands: gains(roles), latency: 0, track, dispose() { this.gone = true; } };
}

test('changing a deck to its stems keeps the position, the tempo ride and the listener’s levels', () => {
  const engine = { lead: 0.1, emit() {}, at() {}, ctx: { currentTime: 10 }, matchLoudness: false };
  const whole = { duration: 200, stems: [{ role: 'mix' }] };
  const deck = Object.assign(Object.create(Deck.prototype), { engine, ctx: engine.ctx, autoG: { gain: param() }, stemState: {}, hand: null, original: null });
  const old = source(['mix'], whole);
  deck.installSource(old);
  deck.segs = [{ t: 0, input: 0, rate: 1, semis: 0, playing: true, loop: null },
    { t: 12, input: 12, rate: 1.01, semis: 0, playing: true, loop: null }, { t: 14, input: 14.02, rate: 1.02, semis: 0, playing: true, loop: null }];
  const before = [11, 13, 20].map((t) => deck.posAt(t));
  const next = source(ROLES, { ...whole, stems: lanes(), byHand: true });
  deck.setHand(new Map([['bass', 0], ['vocals', 0.5]]));
  deck.useStems(next);
  assert.deepEqual([11, 13, 20].map((t) => +deck.posAt(t).toFixed(6)), before.map((p) => +p.toFixed(6)));
  assert.deepEqual(next.sent.map((x) => x.rate), [1, 1.01, 1.02]);
  assert.deepEqual(ROLES.map((r) => next.hands.get(r).gain.value), [0.5, 1, 0, 1]);
  assert.equal(deck.original, old);
  // the DJ putting every control back leaves the listener's levels alone
  Object.assign(deck, { stopAutomation() {}, set() {}, applyStems() {}, sum: { gain: param() }, fx: { setOn() {} } });
  deck.resetControls();
  assert.equal(next.hands.get('bass').gain.value, 0);
});

test('a mute in a mix goes to the deck that is heard, even while two songs blend', async () => {
  const active = song('eeee1'), key = (await import('../../apps/encore/dj/loader.js')).songKey(active);
  const buffer = { length: 10, sampleRate: 10, numberOfChannels: 1, duration: 1, getChannelData: () => new Float32Array(10) };
  const track = { songKey: key, stems: [{ role: 'mix', buffer }], planIn: 1 };
  const used = [];
  const deck = { track, source: {}, stems() { return this.track.stems.map((s) => s.role); }, prepareSource: async (t) => ({ track: t, dispose() {} }),
    useStems(s) { used.push(s); this.source = s; this.track = s.track; }, setHand(l) { this.hand = l; } };
  const mix = Object.assign(Object.create(QueueMix.prototype), { started: true, running: true, hand: null, fitting: null, emit() {},
    engine: { ctx: { currentTime: 1, createBuffer: () => buffer }, transition: { takeover: 0, inn: deck }, small: false }, upcoming: () => ({}), current: () => ({}) });
  const levels = (g) => ROLES.map((role) => ({ id: role, role, buffer, gain: role === 'bass' ? g : 1 }));
  assert.equal(mix.listen(active, levels(1), false), 'on');
  assert.equal(mix.listen(active, levels(0), true), 'soon');
  assert.equal(mix.handWaits, true);
  track.planIn = 2;   // the DJ moved its cue meanwhile
  await mix.fitting.job; await null;
  assert.equal(used.length, 1);
  assert.equal(deck.hand.get('bass'), 0);
  assert.equal(deck.track.planIn, 2);
  assert.equal(mix.handWaits, false);
  assert.equal(mix.handHeld(deck), true);
  assert.equal(mix.listen(active, levels(1), false), 'on');
  assert.equal(deck.hand.get('bass'), 1);
  assert.equal(mix.handHeld(deck), true);   // stems stay a little longer, in case of another press
  mix.engine.ctx.currentTime = 60;
  assert.equal(mix.handHeld(deck), false);
  // two lanes for one part can't go on a deck
  assert.equal(mix.listen(active, [...levels(1), { id: 'v2', role: 'vocals', buffer, gain: 0 }], true), 'no');
});
