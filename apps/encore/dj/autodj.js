/* Smart Mix: plays a list of songs as one continuous mix. Each gap gets a transition (picked from tempo, key and stems,
   or chosen), starting at the outgoing song's mix-out phrase. The next song loads on the free deck while the
   current one plays. Order changes (harmonic order) never touch the playlist itself. */

import { runTransition, checkPlan, presetId } from './transitions.js';
import { choosePlan } from './brain.js';
import { mixable } from './discovery.js';
import { harmonicOrder } from './keys.js';
import { parseKey, songKey } from './loader.js';

// For long quiet intros, bring the first full phrase in on the bass swap.
// Leave explicit cues, custom arrangements and full-strength intros alone.
export function entryCue(inn, plan) {
  const cue = inn.mixInPos();
  const track = inn.track;
  if (track.mixInAt != null || track.planIn != null || plan.source !== 'rules' ||
      !['blend', 'bass'].includes(plan.type) || plan.beats < 16) return cue;
  const sections = track.analysis.sections || [];
  const intro = sections.filter((s) => s.t + inn.gridShift >= cue - 0.05);
  const full = intro.findIndex((s) => s.level >= 0.72 || s.vocal > 0.25);
  if (full < 1 || intro[0].level > 0.6 || intro[full].level - intro[0].level < 0.2) return cue;
  const lift = intro[full].t + inn.gridShift;
  if (lift - cue > 64 || lift >= inn.mixOutPos() - 32 * inn.period()) return cue;
  const beat = Math.round(inn.barBeat(lift) / 4) * 4;
  return Math.max(cue, inn.barPos(beat - plan.beats / 2));
}

export class AutoDJ extends EventTarget {
  /* items: [{ entry }]; load(entry, deck, { needStems }) → Promise<track> (loads into the deck) */
  constructor(engine, items, { load, needStems = false, brain = null, discover = null, genre = null } = {}) {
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
    this.discover = discover;
    this.genre = genre;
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
    this.next.controller?.abort();
    this.next = null;
    this.preload();
  }

  async resolveItem(item, signal) {
    if (!item.resolve) return;
    this.status = 'Finding “' + item.entry.active.title + '”…';
    this.emit('change');
    const entry = await item.resolve(signal);
    signal.throwIfAborted();
    item.entry = entry;
    item.resolve = null;
    this.status = '';
    this.emit('change');
  }

  async start(from = 0) {
    clearInterval(this.timer);
    this.retryAt = null;
    this.next = null;
    this.session?.abort();
    this.handle = null;
    const session = this.session = new AbortController();
    this.status = '';
    this.running = true;
    this.pos = from;
    const eng = this.engine;
    eng.transition?.cancel();
    const [a] = eng.decks;
    const playing = eng.decks.find((d) => d.playing());
    const resume = playing && playing.track.entry === this.current().entry;
    this.deck = resume ? playing : playing ? eng.other(playing) : a;
    const it = this.current();
    this.emit('change');
    try {
      if (it.resolve) await this.resolveItem(it, session.signal);
      if (!resume) await this.load(it.entry, this.deck, { needStems: this.needStems, signal: session.signal });
    } catch (e) {
      if (session.signal.aborted) return;
      this.status = 'Skipped “' + it.entry.active?.title + '”. ' + e.message;
      this.emit('change');
      if (e.status === 429) return this.stop();
      return this.skip();
    }
    if (session.signal.aborted) return;
    const d = this.deck;
    if (playing && !resume && playing.playing()) {
      // Something is already playing: mix into the first song like any other gap.
      this.mixFrom(playing, d);
    } else if (!resume) {
      const offset = this.startPosition?.(it.entry) || 0;
      d.set('fader', 1);
      eng.setXfade(d === a ? 0 : 1);
      eng.setMaster(d.id);
      d.play({ input: offset });
    }
    if (!eng.transition) {
      this.emit('change');
      this.preload();
    }
    clearInterval(this.timer);
    this.timer = setInterval(() => this.tick(), 200);
  }

  stop() {
    this.running = false;
    this.session?.abort();
    this.next = null;
    clearInterval(this.timer);
    this.timer = null;
    this.engine.transition?.cancel();
    this.emit('change');
  }

  skip() {
    // Load failed: try the next one.
    if (this.pos + 1 >= this.order.length) { this.stop(); return; }
    if (this.genre || this.current().queued) {
      const dropped = this.current();
      this.order.splice(this.pos, 1);
      this.onSkip?.(dropped);
      return this.start(this.pos);
    }
    return this.start(this.pos + 1);
  }

  preload(retry = false) {
    if (!this.running || this.next || this.engine.transition) return;
    const up = this.upcoming();
    if (!up && !this.discover) return;
    const controller = new AbortController();
    const session = this.session.signal;
    const abort = () => controller.abort();
    session.addEventListener('abort', abort, { once: true });
    const next = this.next = { controller, pos: this.pos + 1, deck: this.engine.other(this.deck), ok: false };
    next.ready = this.prepareNext(next, up, controller.signal, retry)
      .finally(() => session.removeEventListener('abort', abort));
  }

  async prepareNext(next, up, signal, retry) {
    const current = () => !signal.aborted && this.next === next;
    const checkFit = !up || (Boolean(this.genre) && !up.queued);
    const load = (entry) => this.load(entry, next.deck, {
      needStems: this.needStems, signal,
      check: (track) => current() && (!checkFit || mixable(this.deck, track)),
    });
    try {
      if (up) {
        if (up.resolve) await this.resolveItem(up, signal);
        if (!current()) return;
        if (checkFit && this.order.slice(0, next.pos).some((i) =>
          songKey(this.items[i].entry.active) === songKey(up.entry.active))) {
          throw new Error('Already played this recording.');
        }
        const track = await load(up.entry);
        if (checkFit && !track) throw new Error('The recording does not fit the current mix.');
      } else {
        this.status = 'Searching the web for a match…';
        this.emit('change');
        const history = this.order.map((i) => this.items[i].entry);
        let found = false;
        for await (const entry of this.discover(this.deck, history, signal, retry, this.genre)) {
          if (!current()) return;
          this.status = 'Checking the beat of “' + entry.active.title + '”…';
          this.emit('change');
          try { if (!await load(entry)) continue; }
          catch { continue; }
          if (!current()) return;
          const i = this.items.length;
          this.items.push({ entry, i, gap: { preset: null, beats: 16, outShift: 0 } });
          this.order.push(i);
          found = true;
          break;
        }
        if (!found) throw new Error('No suitable recording found.');
      }
      if (!current()) return;
      this.status = '';
      next.ok = true;
      if (this.deck.track) delete this.deck.track.planOut;
      this.brain?.prepare(this.deck, next.deck);
      this.emit('change');
    } catch (e) {
      if (!current()) return;
      this.next = null;
      if (up) {
        this.status = 'Skipped “' + up.entry.active?.title + '”. ' + e.message;
        if (e.status === 429 && this.genre && !retry) {
          this.retryAt = this.engine.ctx.currentTime + 65;
          this.status = 'Search is busy. Retrying in a minute.';
          this.emit('change');
          return;
        }
        if (e.status === 429 && this.genre) {
          this.status = 'Search is still busy. This song will play out.';
          this.emit('change');
          return;
        }
        this.order.splice(next.pos, 1);
        this.onSkip?.(up);
        this.preload();
      } else {
        // One fresh search after the rate-limit window, only on a long enough track.
        const left = (this.outAt() - this.deck.pos()) / this.deck.rate();
        if (!retry && left > 100) {
          this.retryAt = this.engine.ctx.currentTime + 65;
          this.status = 'No match yet. Trying a different search in a minute.';
        } else this.status = e.message + ' This song will play out.';
      }
      this.emit('change');
    }
  }

  // Where the current song hands over (song seconds): its mix-out phrase, moved by whole phrases if edited.
  outAt(item = this.current(), deck = this.deck) {
    if (!deck.track?.analysis) return Infinity;
    const base = deck.mixOutPos();
    return Math.min(deck.duration() - 4 * deck.period(), deck.barPos(deck.barBeat(base) + item.gap.outShift * 32));
  }

  // The plan for this gap: the one chosen for it, else the planner's (when it's back), else the rule-based one.
  gapFor(out, inn, item = this.current(), outPos = this.outAt(item, out)) {
    const stems = out.hasStems() && inn.hasStems();
    if (item.gap.preset) { const p = checkPlan({ type: presetId(item.gap.preset), beats: item.gap.beats }, { stems }); if (p) return p; }
    return choosePlan(this.engine, this.brain, out, inn, { outPos, inPos: inn.mixInPos() });
  }

  tick() {
    if (!this.running || this.paused || this.engine.transition) return;
    const d = this.deck;
    if (!d.track) return;
    const n = this.next;
    const now = this.engine.ctx.currentTime;
    const pos = d.posAt(now);
    if (this.retryAt != null && now >= this.retryAt && d.playing()) {
      this.retryAt = null;
      if (pos < d.duration() - 10) return this.preload(true);
    }
    if (pos >= d.duration() - 0.02) {
      if (d.playing()) d.stop();
      if (n?.ok) {
        this.deck = n.deck;
        this.pos = n.pos;
        this.next = null;
        this.engine.setMaster(this.deck.id);
        this.engine.setXfade(this.deck === this.engine.decks[0] ? 0 : 1);
        this.deck.resetControls();
        this.deck.play({ input: this.deck.mixInPos() });
        this.emit('change');
        this.preload();
      } else if (!n) this.stop();
      return;
    }
    if (!d.playing() || !n?.ok) return;
    let out = this.outAt();
    const earliest = pos + (this.engine.lead + 0.08) * d.rate();
    // Missed the phrase while searching? Take the next bar, not another
    // eight bars that may lie beyond the end of the recording.
    if (out < earliest) out = d.barPos(Math.ceil(d.barBeat(earliest) / 4) * 4);
    const T = now + (out - pos) / d.rate();
    if (T - now > 1.2 || out >= d.duration()) return;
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
    if (out.posAt(at) >= out.duration()) {
      // A manual phrase request may land past the last beat.
      at = eng.ctx.currentTime + eng.lead + 0.05;
    }
    const start = out.posAt(at);
    let plan = this.gapFor(out, inn, item, start);
    const room = out.beatIndex(out.duration() - 0.05) - out.beatIndex(start);
    if (plan.beats > room) {
      const beats = Math.floor(room / 4) * 4;
      plan = checkPlan({ type: beats >= 4 ? 'blend' : 'cut', beats, key: plan.key });
    }
    this.brain?.noteUsed(plan);
    this.lastPlan = plan;
    const inStart = entryCue(inn, plan);
    this.handle = runTransition(eng, {
      out, inn, plan, at, inStart, returnTempo: this.returnTempo,
      onEnd: (completed) => {
        if (!this.running) return;
        if (!completed) return this.stop();
        this.pos = this.next ? this.next.pos : this.pos;
        this.deck = inn;
        this.next = null;
        this.emit('change');
        this.preload();
      },
    });
    const handle = this.handle;
    handle.done.then((completed) => {
      if (!completed && this.running && this.handle === handle) this.stop();
    });
    this.emit('change');
  }
}
