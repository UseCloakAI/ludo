import { AutoDJ } from './dj/autodj.js';
import { DJEngine } from './dj/engine.js';
import { Brain } from './dj/brain.js';
import { bridges, discover, measuredScore } from './dj/discovery.js';
import { loadTrack, roleOf, songKey } from './dj/loader.js';
import { aligned, inspectStems } from './dj/separation.js';

const HAND_REST = 20;   // seconds a deck keeps its stems after the listener puts every level back

// One session owns the two background decks. Explicit queue edits take priority
// over the rest of a set or a web pick, except during an audible transition.
export class QueueMix extends AutoDJ {
  constructor(player, items, genre, consume, mode = 'mix', paused = false) {
    const engine = new DJEngine(player._ensureContext(), { small: matchMedia('(pointer: coarse)').matches });
    engine.setMasterVolume(player.masterVolume);
    engine.keyCap = 2;
    let loading = Promise.resolve();
    const load = async (entry, deck, { signal, check }) => {
      const track = await loadTrack(player, entry, { signal, fullOnly: true });
      signal.throwIfAborted();
      if (check && !check(track)) return null;
      // Worklet installation must finish before another load can reuse this deck.
      loading = loading.catch(() => {}).then(async () => {
        signal.throwIfAborted();
        await deck.load(track);
        deck.handOn = false;
        deck.handRest = 0;
        signal.throwIfAborted();
        // Stem levels set before the mix took over: in place before the deck is heard.
        if (!this.started && this.hand?.key === track.songKey) await this.fitHand(deck).catch(() => {});
        signal.throwIfAborted();
      });
      await loading;
      return track;
    };
    super(engine, items, { load, genre, mode });
    this.discover = this.research.bind(this);
    this.excluded = new Set();
    this.paused = paused;
    this.events = [];
    this.consume = consume;
    this.smart = new Brain(engine);
    this.smart.mark = () => {}; // Queue owns its cues. Manual decks keep their own markers.
    this.staging = new Map();
    this.hand = null;          // the listener's stem levels for the song that's on: { key, lanes, custom }
    this.fitting = null;       // { track, job, source }: that song's stems being made ready for its deck
    this.removals = new Set();
    this.player = player;
    this.finder = new AbortController();
    // The now playing page's artwork moves to what's audible, so the mix feeds its analyser too.
    if (player.analyser) engine.limiter.connect(player.analyser);
    this.onSkip = (item) => {
      this.events.push({ kind: 'skip', id: item.entry.id, reason: this.status });
      if (item.queued) consume(item.entry.id);
    };
    this.startPosition = (entry) => {
      const same = entry.active && player.song && songKey(entry.active) === songKey(player.song) && player.getCurrentTime() < this.deck.duration() - engine.lead;
      const pos = same ? player.getCurrentTime() : 0;
      const overlap = same && player.playing ? engine.lead : 0;
      if (overlap) {
        this.transfer = engine.at(engine.ctx.currentTime + overlap, () => {
          if (this.running) { player.pause(); player._mediaKeepAlive(true); }
        });
      } else { player.pause(); player._mediaKeepAlive(true); }
      this.started = true;
      return pos + overlap;
    };
    this.addEventListener('change', () => {
      if (!this.running || !this.started || engine.transition) return;
      const item = this.current();
      if (item.queued && !item.consumed) {
        item.consumed = true;
        consume(item.entry.id);
      }
      if (this.deferred) this.updateQueue(this.deferred);
      if (this.ahead && this.ahead.next !== this.next) {
        this.ahead.controller.abort();
        this.ahead = null;
      }
      if (this.mode === 'dj') this.preparePair();
      if (this.next?.ok) this.planAhead();
      for (const it of this.removals) this.removeFuture(it);
      if (this.requestedId) this.playRequested(this.requestedId);
    });
  }

  // Search one slot beyond the free deck. Decode at most two candidates
  // sequentially, with a deadline for the second. A slow search cannot hold
  // a usable first choice past the current deck's cue.
  async *research(deck, history, signal, retry, genre) {
    const controller = new AbortController();
    const stop = () => controller.abort();
    signal.addEventListener('abort', stop, { once: true });
    const choices = [];
    let timer;
    try {
      for await (const entry of discover(deck, history, controller.signal, retry, genre)) {
        if (this.excluded.has(songKey(entry.active))) continue;
        try {
          const track = await loadTrack(this.player, entry, { fullOnly: true, signal: controller.signal });
          const score = measuredScore(deck, track, history);
          if (!Number.isFinite(score)) continue;
          choices.push({ entry, score });
          if (choices.length === 2 || deck === this.deck && this.outAt() - deck.pos() < 30) break;
          timer = setTimeout(stop, 9000);
        } catch (e) { if (controller.signal.aborted) break; }
      }
    } catch (e) {
      if (signal.aborted || !choices.length && e.status === 429) throw e;
    } finally {
      clearTimeout(timer);
      signal.removeEventListener('abort', stop);
      stop();
    }
    signal.throwIfAborted();
    if (!choices.length) {
      for await (const entry of bridges(deck, history, signal, genre)) {
        if (this.excluded.has(songKey(entry.active))) continue;
        try {
          const track = await loadTrack(this.player, entry, { fullOnly: true, signal });
          if (Number.isFinite(measuredScore(deck, track, history))) { yield entry; return; }
        } catch (e) { if (signal.aborted || e.status === 429) throw e; }
      }
    }
    for (const choice of choices.sort((a, b) => b.score - a.score)) yield choice.entry;
  }

  planAhead() {
    const next = this.next;
    const second = this.items[this.order[this.pos + 2]];
    if (this.ahead?.next === next && this.ahead.second === second) return;
    this.ahead?.controller.abort();
    const controller = new AbortController();
    const job = this.ahead = { next, second, controller };
    const { signal } = controller;
    const history = this.order.map(i => this.items[i].entry);
    const prepare = async () => {
      if (second) {
        if (second.resolve) await this.find(second);
        signal.throwIfAborted();
        // Prime the analysis cache without occupying a third worklet.
        if (!this.engine.small) await loadTrack(this.player, second.entry, { fullOnly: true, signal });
        return;
      }
      for await (const entry of this.research(next.deck, history, signal, false, this.genre)) {
        if (signal.aborted || this.next !== next || this.order.length !== this.pos + 2) return;
        const i = this.items.length;
        job.second = { entry, i, discovered: true, gap: { preset: null, beats: 16, outShift: 0 } };
        this.items.push(job.second);
        this.order.push(i);
        this.emit('change');
        return;
      }
    };
    prepare().catch(() => {}); // A speculative miss leaves normal preload intact.
  }

  removeFuture(item) {
    if (this.engine.transition) { this.removals.add(item); return; }
    this.removals.delete(item);
    const index = this.order.indexOf(item.i);
    if (index <= this.pos || this.items[item.i] !== item) return;
    if (item.discovered) this.excluded.add(songKey(item.entry.active));
    item.removed = true;
    item.controller?.abort();
    this.order.splice(index, 1);
    this.ahead?.controller.abort();
    this.ahead = null;
    if (index === this.pos + 1) {
      this.next?.controller.abort();
      this.next = null;
      this.status = '';
      this.preload();
    }
    this.emit('change');
  }

  setMode(mode) {
    if (this.mode === mode) return;
    this.mode = mode;
    this.cancelPreparation();
    this.emit('change');
  }

  cancelPreparation() {
    this.smart.cancel();
    this.pair = null;
    for (const job of this.staging.values()) {
      job.controller.abort();
      job.source?.dispose();
    }
    this.staging.clear();
  }

  /* ----- the listener's stem levels -----
     The decks play the full song. When someone mutes, solos or turns down a lane, the deck that's heard changes over
     to that song's stems, in time and without a gap, and their levels sit on their own gains there: automation,
     transitions and a song handing over never undo them.
     lanes: [{ role, gain, buffer }] from the player. Returns 'on', 'soon' (the stems are being made ready) or 'no'
     (they can't play on a deck: a studio pack with several lanes per part). */
  listen(song, lanes, custom) {
    const key = songKey(song);
    if (new Set(lanes.map(roleOf)).size !== lanes.length || this.handFailed === key) { this.hand = null; return custom ? 'no' : 'on'; }
    this.hand = { key, lanes, custom };
    const deck = this.started && this.landing().deck;
    if (deck?.track?.songKey !== key) return 'soon';
    if (!custom && !deck.hand) return 'on';
    return this.applyHand(deck) ? 'on' : 'soon';
  }

  // Are there levels set by hand that can't be heard yet?
  get handWaits() {
    const deck = this.started && this.landing().deck;
    return Boolean(this.hand?.custom && deck?.track?.songKey === this.hand.key && this.laneless(deck));
  }

  // Someone is reaching for a lane: have the stems ready before they press.
  reach(song, lanes) {
    const { deck } = this.landing();
    if (deck?.track?.songKey !== songKey(song) || this.engine.small || !this.laneless(deck) || lanes.some((l) => !l.buffer)) return;
    if (new Set(lanes.map(roleOf)).size === lanes.length) this.fit(deck, lanes).catch(() => this.dropFit());
  }

  laneless(deck) { return deck.stems()[0] === 'mix'; }

  // Stems for a deck, lined up with the recording it's playing. Shared by reach() and listen().
  fit(deck, lanes) {
    const track = deck.track;
    if (this.fitting?.track === track) return this.fitting.job;
    this.dropFit();
    const fit = this.fitting = { track, source: null };
    const full = track.stems[0].buffer;
    const quality = inspectStems(full, lanes.map((l) => l.buffer));
    const near = quality.ok || quality.reason === 'empty lane' || quality.reason === 'correlated lanes';
    const stems = lanes.map((l) => ({ role: roleOf(l), buffer: aligned(this.engine.ctx, l.buffer, near ? quality.offset : 0, full.length) }));
    return fit.job = deck.prepareSource({ ...track, stems, byHand: true, stemQuality: quality.ok ? quality : undefined }).then((source) => {
      if (this.fitting !== fit) { source.dispose(); return null; }
      return fit.source = source;
    });
  }

  dropFit() {
    this.fitting?.source?.dispose();
    this.fitting = null;
  }

  levels() { return new Map(this.hand.lanes.map((l) => [roleOf(l), l.gain])); }

  // Before the mix has taken over nothing is heard yet: change over right after loading.
  async fitHand(deck) {
    const { custom, lanes } = this.hand;
    if (!custom || !this.laneless(deck) || lanes.some((l) => !l.buffer)) return;
    if (!(await this.fit(deck, lanes)) || !this.applyHand(deck)) return;
    await new Promise((r) => setTimeout(r, (this.engine.lead + 0.12) * 1000));   // the crossover is done before it plays
  }

  // Put the levels on the deck that's heard, blending or not. False while the stems are still being made ready.
  applyHand(deck = this.landing().deck) {
    const { hand, engine } = this;
    if (!hand || deck?.track?.songKey !== hand.key) return true;
    if (this.laneless(deck)) {
      if (!hand.custom) return true;
      if (hand.lanes.some((l) => !l.buffer)) return false;
      if (this.fitting?.track !== deck.track || !this.fitting.source) {
        this.fit(deck, hand.lanes).then((source) => {
          if (source && this.running && this.applyHand()) this.emit('change');
        }, () => {
          this.dropFit();
          this.handFailed = hand.key;   // the page hands the song to the player instead
          this.emit('change');
        });
        return false;
      }
      const { source } = this.fitting;
      this.fitting = null;
      // The deck's cues may have moved since the stems were asked for: only the audio is new.
      const { stems, stemQuality } = source.track;
      source.track = { ...deck.track, stems, stemQuality, byHand: true };
      deck.useStems(source);
      deck.setHand(this.levels(), { now: true });
    } else deck.setHand(this.levels());
    hand.on = deck.source;
    if (!hand.custom) deck.handRest = engine.ctx.currentTime + HAND_REST;
    deck.handOn = hand.custom;
    return true;
  }

  // Levels that had to wait go on as soon as they can, and go on again if the deck changed its source since.
  keepHand() {
    const { deck } = this.landing();
    if (this.fitting && this.fitting.track !== deck.track) this.dropFit();
    if (this.hand?.custom && this.hand.on !== deck.source && this.applyHand(deck) && this.hand.on) this.emit('change');
  }

  // Is the listener using this deck's stems, or were they a moment ago?
  handHeld(deck) { return (deck.handOn || deck.handRest > this.engine.ctx.currentTime); }

  // Analysis and separation run alongside the original mix. Only install a
  // complete, verified pair. Never start or delay a handoff from a response.
  preparePair() {
    const decks = [this.deck, this.next?.ok && this.next.deck].filter(Boolean);
    for (const [track, job] of this.staging) {
      if (decks.some(d => d.track === track)) continue;
      job.controller.abort();
      job.source?.dispose();
      this.staging.delete(track);
    }
    for (const deck of decks) {
      const track = deck.track;
      if (!track || track.stemQuality || track.byHand || this.staging.has(track) || !track.entry.active.audio?.sha256) continue;
      const controller = new AbortController();
      const job = { controller };
      this.staging.set(track, job);
      const signal = controller.signal;
      loadTrack(this.player, track.entry, { needStems: true, verify: track, signal }).then(async stems => {
        if (signal.aborted || !stems) return;
        const source = await deck.prepareSource(stems);
        if (signal.aborted || deck.track !== track) source.dispose();
        else job.source = source;
      }).catch(() => {}); // The full mix stays available.
    }
    if (decks.length === 2 && this.pair !== this.next) {
      this.pair = this.next;
      this.smart.cancel();
      // The remote planner can advise on open-ended discovery. Keep the
      // curated sets reproducible, including during an outage.
      if (this.upcoming()?.discovered) this.smart.prepare(...decks);
    }
  }

  activatePair() {
    const decks = [this.deck, this.next.deck].filter(d => !d.track.stemQuality?.ok);
    if (!decks.length || decks.some(d => !this.staging.get(d.track)?.source)) return;
    if (this.outAt() - this.deck.pos() < 5 || this.deck.glideUntil > this.engine.ctx.currentTime) return;
    for (const d of decks) {
      const job = this.staging.get(d.track);
      this.staging.delete(d.track);
      d.useStems(job.source);
    }
  }

  mixFrom(...args) {
    super.mixFrom(...args);
    const h = this.handle;
    const change = h.plan?.type === 'echo' || h.plan?.type === 'cut' ? h.inAt : (h.inAt + h.end) / 2;
    h.takeover = change;
    this.events.push({ kind: h.plan.fallback ? 'fallback' : 'transition', at: h.at, plan: h.plan });
    this.engine.at(change, () => {
      if (this.running && this.engine.transition === h) this.emit('change');
    });
  }

  /* A set's songs are all searched as soon as it starts, in playing order, two at a time. Each item keeps a state
     for its row: finding, waiting (search is busy), ready or missing. */
  async findAll() {
    const line = this.items.filter((it) => it.resolve);
    const lane = async () => { while (line.length && !this.finder.signal.aborted) await this.find(line.shift()).catch(() => {}); };
    for (const it of line) it.state ||= 'waiting';
    await Promise.all([lane(), lane()]);
  }

  // One search per song, shared by findAll and by the deck that needs it next.
  find(item) { return (item.finding ||= this.search(item)); }

  async search(item) {
    if (item.removed) return;
    const controller = item.controller = new AbortController();
    const signal = AbortSignal.any([controller.signal, this.finder.signal]);
    signal.throwIfAborted();
    const say = (state) => { item.state = state; this.emit('change'); };
    for (let tries = 0; ; tries++) {
      say('finding');
      try {
        const entry = await item.resolve(signal);
        signal.throwIfAborted();
        item.entry = entry;
        item.resolve = null;
        return say('ready');
      } catch (e) {
        if (signal.aborted) throw e;
        if (e.status !== 429 || tries >= 8) { say('missing'); throw e; }
        // Encore allows so many new searches a minute: wait for room, then carry on.
        say('waiting');
        await new Promise(resolve => {
          const done = () => { clearTimeout(timer); signal.removeEventListener('abort', done); resolve(); };
          const timer = setTimeout(done, Math.max(12000, e.retryMs || 0));
          signal.addEventListener('abort', done, { once: true });
        });
        signal.throwIfAborted();
      }
    }
  }

  async resolveItem(item, signal) {
    if (!item.resolve) return;
    await this.find(item);
    signal.throwIfAborted();
  }

  // Where the song is, as heard. A seek reads as done straight away, while the deck catches up.
  time() {
    const s = this.sought;
    if (s && this.engine.audibleTime() < s.t) return s.pos;
    this.sought = null;
    return this.landing().deck?.pos() || 0;
  }

  duration() { return this.landing().deck?.duration() || 0; }

  seek(sec) {
    if (!this.started || !this.deck.track) return;
    this.dropTransition();
    this.releaseHold();
    const pos = Math.max(0, Math.min(this.deck.duration() - 1, sec));
    this.sought = { pos, t: this.engine.ctx.currentTime + this.engine.lead };
    this.deck.seek(pos);
    this.emit('change');
  }

  // A seek lands a moment from now: don't plan the next transition from where the song still is.
  tick() {
    if (this.sought && this.engine.ctx.currentTime < this.sought.t) return;
    if (this.transferring || !this.running || !this.started) return;
    if (this.hand || this.fitting) this.keepHand();
    if (this.engine.transition || this.paused) return;
    const d = this.deck, now = this.engine.ctx.currentTime;
    if (this.mode === 'dj' && this.next?.ok && !this.holding) this.activatePair();
    // Restore the original full mix for subsequent ordinary gaps, retaining
    // the separated source only while it is needed by the running routine.
    const ready = this.next?.ok && this.next.deck.track?.stemQuality?.ok;
    if (this.mode !== 'dj' || !ready && this.outAt() - d.pos() < 4) {
      for (const deck of [d, this.next?.ok && this.next.deck]) {
        if (deck?.original && !(deck.glideUntil > now) && !this.handHeld(deck)) deck.useStems(deck.original);
      }
    }
    const waiting = this.next && !this.next.ok || this.retryAt != null;
    if (this.holding && !waiting) this.releaseHold();
    if (waiting && !this.holding && d.playing() && d.duration() - d.posAt(now) < 24 * d.period()) {
      const end = d.barPos(Math.floor(d.barBeat(d.duration() - 0.25) / 4) * 4);
      const loop = d.track.analysis.loops?.filter(l => l.end > d.posAt(now) + this.engine.lead && l.end <= end).at(-1);
      const start = loop?.start ?? d.barPos(d.barBeat(end) - 16);
      if (start >= 0 && end > start) {
        d.setLoop(start, loop?.end ?? end);
        this.holding = d;
        this.events.push({ kind: 'waiting', at: now, id: d.track.songKey });
      }
    }
    super.tick();
  }

  releaseHold() {
    this.holding?.exitLoop();
    this.holding = null;
  }

  // Seeking, pausing and manual takeover must agree with the title, time
  // and save button even during a delayed entry or an echo tail.
  dropTransition() {
    const tr = this.engine.transition;
    if (!tr) return;
    const { deck } = this.landing();
    this.handle = null;
    tr.cancel();
    this.engine.other(deck).stop();
    for (const d of this.engine.decks) d.resetControls();
    if (deck === tr.inn) {
      this.deck = deck;
      this.pos = this.next.pos;
      this.next = null;
    }
    this.engine.setMaster(deck.id);
    this.engine.setXfade(deck === this.engine.decks[0] ? 0 : 1);
    this.emit('change');
    this.preload();
  }

  landing() {
    const tr = this.engine.transition;
    return tr && this.engine.ctx.currentTime >= tr.takeover
      ? { item: this.upcoming(), deck: tr.inn } : { item: this.current(), deck: this.deck };
  }

  playRequested(id) {
    if (this.engine.transition) { this.requestedId = id; return; }
    this.requestedId = null;
    if (this.upcoming()?.entry.id !== id) return;
    if (!this.next?.ok || this.paused) { this.requestedId = id; return; }
    this.advance();
  }

  updateQueue(entries) {
    if (!this.running) return;
    if (this.engine.transition || !this.started) { this.deferred = entries; return; }
    this.deferred = null;
    const future = this.order.slice(this.pos + 1);
    const old = future.map((i) => this.items[i]).filter((it) => it.queued);
    const requested = entries.filter((entry) => entry.id !== this.current().entry.id);
    if (requested.length === old.length && requested.every((e, i) => e.id === old[i].entry.id)) return;
    this.ahead?.controller.abort();
    this.ahead = null;
    const rest = future.filter((i) => !this.items[i].queued && !this.items[i].discovered && !requested.some((e) => e.id === this.items[i].entry.id));
    const ids = requested.map((entry) => {
      const prev = old.find((it) => it.entry.id === entry.id);
      if (prev) return prev.i;
      const i = this.items.length;
      this.items.push({ i, entry, queued: true, gap: { preset: null, beats: 16, outShift: 0 } });
      return i;
    });
    this.order.splice(this.pos + 1, future.length, ...ids, ...rest);
    if (!this.next || future[0] !== this.order[this.pos + 1]) {
      this.smart?.cancel();
      this.next?.controller.abort();
      this.next = null;
      this.retryAt = null;
      this.status = '';
      this.preload();
    }
    this.emit('change');
  }

  toggle() {
    if (!this.started) return;
    this.dropTransition();
    this.paused = !this.paused;
    this.player._mediaKeepAlive(!this.paused);
    if (this.paused) this.deck.pause();
    else this.deck.play();
    this.emit('change');
  }

  advance() {
    if (this.transferring || this.paused || this.engine.transition || !this.next?.ok) return;
    this.releaseHold();
    this.mixFrom(this.deck, this.next.deck);
  }

  stop() {
    this.transfer?.();
    this.ahead?.controller.abort();
    this.cancelPreparation();
    this.dropFit();
    this.finder.abort();
    if (!this.player.playing) this.player._mediaKeepAlive(false);
    super.stop();
    const { ctx, masterG, decks, phaseTimer } = this.engine;
    clearInterval(phaseTimer);
    masterG.gain.setTargetAtTime(0, ctx.currentTime, 0.025);
    setTimeout(() => {
      for (const deck of decks) {
        deck.stop();
        deck.original?.dispose();
        deck.node?.disconnect();
        deck.node?.dropBuffers?.();
      }
      this.engine.limiter.disconnect();
    }, 150);
  }
}
