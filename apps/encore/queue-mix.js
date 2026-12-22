import { AutoDJ } from './dj/autodj.js';
import { DJEngine } from './dj/engine.js';
import { Brain } from './dj/brain.js';
import { discover } from './dj/discovery.js';
import { loadTrack } from './dj/loader.js';

// One session owns the two background decks. Explicit queue edits take priority
// over the rest of a set or a web pick, except during an audible transition.
export class QueueMix extends AutoDJ {
  constructor(player, items, genre, consume) {
    const engine = new DJEngine(player._ensureContext(), { small: matchMedia('(pointer: coarse)').matches });
    engine.setMasterVolume(player.masterVolume);
    const brain = new Brain(engine);
    let loading = Promise.resolve();
    const load = async (entry, deck, { signal, check }) => {
      const track = await loadTrack(player, entry, { signal });
      signal.throwIfAborted();
      if (check && !check(track)) return null;
      // Worklet installation must finish before another load can reuse this deck.
      loading = loading.catch(() => {}).then(async () => {
        signal.throwIfAborted();
        await deck.load(track);
        signal.throwIfAborted();
      });
      await loading;
      return track;
    };
    super(engine, items, { load, brain, discover, genre });
    this.player = player;
    this.finder = new AbortController();
    // The now playing page's artwork moves to what's audible, so the mix feeds its analyser too.
    if (player.analyser) engine.limiter.connect(player.analyser);
    this.onSkip = (item) => { if (item.queued) consume(item.entry.id); };
    this.startPosition = (entry) => {
      const same = entry.active && entry.active === player.song && player.getCurrentTime() < this.deck.duration() - engine.lead;
      const pos = same ? player.getCurrentTime() : 0;
      const overlap = same && player.playing ? engine.lead : 0;
      if (overlap) {
        this.transfer = setTimeout(() => {
          if (this.running) { player.pause(); player._mediaKeepAlive(true); }
        }, overlap * 1000);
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
      if (this.requestedId) this.playRequested(this.requestedId);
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
    const { signal } = this.finder;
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
        await new Promise((r) => { setTimeout(r, 12000); signal.addEventListener('abort', r, { once: true }); });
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
    return this.deck?.pos() || 0;
  }

  duration() { return this.deck?.duration() || 0; }

  seek(sec) {
    if (!this.started || !this.deck.track) return;
    this.dropTransition();
    const pos = Math.max(0, Math.min(this.deck.duration() - 1, sec));
    this.sought = { pos, t: this.engine.ctx.currentTime + this.engine.lead };
    this.deck.seek(pos);
    this.emit('change');
  }

  // A seek lands a moment from now: don't plan the next transition from where the song still is.
  tick() {
    if (this.sought && this.engine.ctx.currentTime < this.sought.t) return;
    super.tick();
  }

  // Back to one song: the outgoing one keeps the floor and the next one waits on its deck for another go.
  dropTransition() {
    const tr = this.engine.transition;
    if (!tr) return;
    this.handle = null;
    tr.cancel();
    tr.inn.stop();
    for (const d of this.engine.decks) d.resetControls();
    this.engine.setXfade(this.deck === this.engine.decks[0] ? 0 : 1);
  }

  // The song to carry on with when the mix stops: past the middle of a transition, that's the one coming in.
  landing() {
    const tr = this.engine.transition;
    return tr && tr.progress() > 0.5 ? { item: this.upcoming(), deck: tr.inn } : { item: this.current(), deck: this.deck };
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
    const rest = future.filter((i) => !this.items[i].queued && !requested.some((e) => e.id === this.items[i].entry.id));
    const ids = requested.map((entry) => {
      const prev = old.find((it) => it.entry.id === entry.id);
      if (prev) return prev.i;
      const i = this.items.length;
      this.items.push({ i, entry, queued: true, gap: { preset: null, beats: 16, outShift: 0 } });
      return i;
    });
    this.order.splice(this.pos + 1, future.length, ...ids, ...rest);
    if (!this.next || future[0] !== this.order[this.pos + 1]) {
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
    if (this.paused || this.engine.transition || !this.next?.ok) return;
    this.mixFrom(this.deck, this.next.deck);
  }

  stop() {
    clearTimeout(this.transfer);
    this.finder.abort();
    if (!this.player.playing) this.player._mediaKeepAlive(false);
    super.stop();
    const { ctx, masterG, decks, phaseTimer } = this.engine;
    clearInterval(phaseTimer);
    masterG.gain.setTargetAtTime(0, ctx.currentTime, 0.025);
    setTimeout(() => {
      for (const deck of decks) {
        deck.stop();
        deck.node?.disconnect();
        deck.node?.dropBuffers?.();
      }
      this.engine.limiter.disconnect();
    }, 150);
  }
}
