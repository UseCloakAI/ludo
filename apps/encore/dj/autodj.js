/* Auto DJ: plays a list of songs as one continuous mix. Each gap gets a transition (picked from tempo, key and stems,
   or chosen), starting at the outgoing song's mix-out phrase. The next song loads on the free deck while the
   current one plays. Order changes (harmonic order) never touch the playlist itself. */

import { runTransition, checkPlan, presetId } from './transitions.js';
import { choosePlan } from './brain.js';
import { harmonicOrder } from './keys.js';
import { parseKey } from './loader.js';

export class AutoDJ extends EventTarget {
  /* items: [{ entry }]; load(entry, deck, { needStems }) → Promise<track> (loads into the deck) */
  constructor(engine, items, { load, needStems = false, brain = null } = {}) {
    super();
    this.engine = engine;
    this.items = items.map((it, i) => ({ ...it, i, gap: { preset: null, beats: 16, outShift: 0 } }));
    this.order = this.items.map((_, i) => i);
    this.prevOrder = null;
    this.load = load;
    this.needStems = needStems;
    this.pos = -1;              // index into order of the song playing
    this.deck = null;
    this.next = null;           // { pos, deck, ready: Promise }
    this.timer = null;
    this.running = false;
    this.returnTempo = true;
    this.brain = brain;
  }

  emit(t) { this.dispatchEvent(new Event(t)); }
  current() { return this.items[this.order[this.pos]]; }
  upcoming() { return this.pos + 1 < this.order.length ? this.items[this.order[this.pos + 1]] : null; }

  /* Reorder for a smooth walk round the key wheel with small tempo steps (from measured data when we have it,
     the song's listed BPM and key when we don't). Undo restores the order before. */
  harmonic(info) {
    this.prevOrder = [...this.order];
    const rest = this.order.slice(this.pos + 1);
    const head = this.order.slice(0, this.pos + 1);
    const data = rest.map((i) => {
      const it = this.items[i];
      const a = info(it.entry);
      return { bpm: a?.bpm || it.entry.target?.bpm || null, key: a?.key || parseKey(it.entry.target?.key), energy: a?.energy };
    });
    const seed = head.length ? (() => { const it = this.items[head[head.length - 1]]; const a = info(it.entry); return { bpm: a?.bpm || it.entry.target?.bpm, key: a?.key || parseKey(it.entry.target?.key) }; })() : null;
    const ord = harmonicOrder(seed ? [seed, ...data] : data);
    const mapped = (seed ? ord.slice(1).map((k) => k - 1) : ord).map((k) => rest[k]);
    this.order = [...head, ...mapped];
    this.dropPreload();
    this.emit('change');
  }

  undoOrder() { if (!this.prevOrder) return; this.order = this.prevOrder; this.prevOrder = null; this.dropPreload(); this.emit('change'); }

  move(from, to) {
    if (from <= this.pos || to <= this.pos) return;
    const [x] = this.order.splice(from, 1);
    this.order.splice(to, 0, x);
    this.dropPreload();
    this.emit('change');
  }

  dropPreload() {
    if (!this.running || !this.next) return;
    this.next = null;
    this.preload();
  }

  async start(from = 0) {
    this.running = true;
    this.pos = from;
    const eng = this.engine;
    eng.transition?.cancel();
    const [a, b] = eng.decks;
    const playing = eng.decks.find((d) => d.playing());
    this.deck = playing ? eng.other(playing) : a;
    const it = this.current();
    this.emit('change');
    try {
      await this.load(it.entry, this.deck, { needStems: this.needStems });
    } catch (e) { this.status = `Skipped “${it.entry.active?.title || 'a song'}”: ${e.message}`; this.emit('change'); return this.skip(); }
    if (!this.running) return;
    const d = this.deck;
    if (playing) {
      // Something is already playing: mix into the first song like any other gap.
      this.mixFrom(playing, d);
    } else {
      d.seek(0);
      d.set('fader', 1);
      eng.setXfade(d === a ? 0 : 1);
      eng.setMaster(d.id);
      d.play();
      void b;
    }
    this.preload();
    clearInterval(this.timer);
    this.timer = setInterval(() => this.tick(), 200);
  }

  stop() {
    this.running = false;
    clearInterval(this.timer);
    this.timer = null;
    this.engine.transition?.cancel();
    this.emit('change');
  }

  skip() {
    // Load failed: try the next one.
    if (this.pos + 1 >= this.order.length) { this.stop(); return; }
    return this.start(this.pos + 1);
  }

  preload() {
    const up = this.upcoming();
    if (!up || this.next) return;
    const deck = this.engine.other(this.deck);
    const pos = this.pos + 1;
    this.next = { pos, deck, ok: false, ready: this.load(up.entry, deck, { needStems: this.needStems }).then(() => {
      if (this.next?.pos === pos) { this.next.ok = true; this.brain?.prepare(this.deck, deck); }
      this.emit('change');
    }).catch((e) => {
      // Can't load it: drop it from this mix and try the one after.
      if (this.next?.pos !== pos) return;
      this.status = `Skipped “${up.entry.active?.title || 'a song'}”: ${e.message}`;
      this.order.splice(pos, 1);
      this.next = null;
      this.emit('change');
      this.preload();
    }) };
  }

  // Where the current song hands over (song seconds): its mix-out phrase, moved by whole phrases if edited.
  outAt(item = this.current(), deck = this.deck) {
    if (!deck.track?.analysis) return Infinity;
    const base = deck.mixOutPos();
    return Math.min(deck.duration() - 4 * deck.period(), deck.barPos(deck.barBeat(base) + item.gap.outShift * 32));
  }

  // The plan for this gap: the one chosen for it, else the AI's (when it's back), else the rule-based one.
  gapFor(out, inn, item = this.current(), outPos = this.outAt(item, out)) {
    const stems = out.hasStems() && inn.hasStems();
    if (item.gap.preset) { const p = checkPlan({ type: presetId(item.gap.preset), beats: item.gap.beats }, { stems }); if (p) return p; }
    return choosePlan(this.engine, this.brain, out, inn, { outPos, inPos: inn.mixInPos() });
  }

  tick() {
    if (!this.running || this.engine.transition) return;
    const d = this.deck;
    if (!d.track) return;
    if (!d.playing()) {
      // Paused by hand: wait. Ended without a next song: done.
      if (d.pos() >= d.duration() - 0.2 && !this.upcoming()) this.stop();
      return;
    }
    const n = this.next;
    const now = this.engine.ctx.currentTime;
    const pos = d.posAt(now);
    let out = this.outAt();
    const T = now + (out - pos) / d.rate();
    if (T - now > 1.2) return;
    if (!n?.ok) {
      // Next song isn't ready yet: hold one more phrase if there's room, else let this one play out.
      if (n && out + 32 * d.period() < d.duration() - 2) this.current().gap.outShift += 1;
      return;
    }
    if (T - now < 0.15) { this.current().gap.outShift += 1; return; }
    this.mixFrom(d, n.deck, T);
  }

  mixFrom(out, inn, at = null) {
    const eng = this.engine;
    const item = this.current();
    if (at == null) {
      // Start on the outgoing song's next bar.
      const now = eng.ctx.currentTime + eng.lead + 0.05;
      const p = out.posAt(now), bb = out.barBeat(p);
      const nb = out.barPos(Math.ceil(bb / 4 + 1e-6) * 4);
      at = now + (nb - p) / out.rate();
    }
    const plan = this.gapFor(out, inn, item, out.posAt(at));
    this.brain?.noteUsed(plan);
    this.lastPlan = plan;
    const inStart = inn.mixInPos();
    this.handle = runTransition(eng, {
      out, inn, plan, at, inStart, returnTempo: this.returnTempo,
      onEnd: () => {
        if (!this.running) return;
        this.pos = this.next ? this.next.pos : this.pos;
        this.deck = inn;
        this.next = null;
        this.emit('change');
        this.preload();
      },
    });
    this.emit('change');
  }
}
