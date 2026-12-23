/* The stem lanes on the now playing page (stems.css).

   One lane while a song plays whole, one per stem once it's separated. Lanes are kept and updated in place, never
   rebuilt: separating slides the stems out from under the full song's lane, each one starting with its shape and
   settling into its own. Turning a lane down lowers its waveform, muting flattens it, and a solo flattens the rest.
   Its controls never dim or go away.

   The view holds no song state. app.js tells it which lanes there are (show), how they're set (mix), what they look
   like (shape), and where the song is (frame); presses come back through the callbacks. */

import { animate, enter, reduced, spring } from './motion.js';
import { Waveform } from './waveform.js';

const ICONS = {
  mute: `<svg viewBox="0 0 20 20" aria-hidden="true"><path d="M3.5 8v4h2.9l4.1 3.3V4.7L6.4 8z"/><g class="k-sound"><path d="M13.2 7.8a3.2 3.2 0 0 1 0 4.4"/><path d="M15.3 5.7a6.2 6.2 0 0 1 0 8.6"/></g><path class="k-slash" d="M13 8l4 4M17 8l-4 4"/></svg>`,
  solo: `<svg viewBox="0 0 20 20" aria-hidden="true"><path d="M3.6 12.6V10a6.4 6.4 0 0 1 12.8 0v2.6"/><path class="k-cup" d="M3.6 11.4h1.6c.7 0 1.2.5 1.2 1.2v2.2c0 .7-.5 1.2-1.2 1.2h-.4c-.7 0-1.2-.5-1.2-1.2zM16.4 11.4h-1.6c-.7 0-1.2.5-1.2 1.2v2.2c0 .7.5 1.2 1.2 1.2h.4c.7 0 1.2-.5 1.2-1.2z"/></svg>`,
  split: `<svg viewBox="0 0 20 20" aria-hidden="true"><path d="M2.8 10h4.4"/><path d="M7.2 10c3.4 0 3-5.4 6.6-5.4h3.4M7.2 10c3.4 0 3 5.4 6.6 5.4h3.4M7.2 10h10"/></svg>`,
};
const DETENT = 4;   // a dragged volume settles on 100 when it's this close

const put = (node, text) => { if (node.textContent !== text) node.textContent = text; };

export class StemsView {
  constructor(list, { onMute, onSolo, onVolume, onSeparate, onReach, bindScrub }) {
    this.list = list;
    this.on = { onMute, onSolo, onVolume, onSeparate, onReach };
    this.bindScrub = bindScrub;
    this.lanes = new Map();   // id → lane
    this.at = 0;
    for (const type of ['pointerover', 'focusin']) {
      list.addEventListener(type, (e) => { if (e.target.closest('.lane-side')) onReach?.(); }, { passive: true });
    }
  }

  /* rows: [{ id, label, color, full }]. split: they came out of the lane that's there now. */
  show(rows, { split = false } = {}) {
    const now = [...this.lanes.keys()];
    const same = rows.length === now.length && rows.every((r, i) => r.id === now[i]);
    const from = [...this.lanes.values()].find((l) => l.full);
    const start = split && from?.el.isConnected ? { box: from.el.getBoundingClientRect(), wave: from.wave } : null;
    const first = !this.lanes.size;

    if (!same) {
      this.leave([...this.lanes.values()], Boolean(start));
      this.lanes.clear();
    }
    const fresh = [];
    for (const row of rows) {
      let lane = this.lanes.get(row.id);
      if (!lane) {
        lane = row.full ? this.fullLane() : this.stemLane(row.id);
        this.lanes.set(row.id, lane);
        this.list.append(lane.el);
        fresh.push(lane);
      }
      this.dress(lane, row);
    }
    this.list.dataset.lanes = rows[0]?.full ? 'full' : 'stems';
    this.resize();
    if (!fresh.length || first && !start) return;
    if (start) this.slideOut(fresh, start);
    else enter(fresh.map((l) => l.el));
  }

  // The stems slide out from under each other, from where the full song's lane was.
  slideOut(fresh, { box, wave }) {
    const still = reduced();
    fresh.forEach((lane, i) => {
      lane.wave.copy(wave);
      const dy = box.top - lane.el.getBoundingClientRect().top;
      lane.el.style.zIndex = String(fresh.length - i);
      const move = animate(lane.el, still ? [{ opacity: 0 }, { opacity: 1 }]
        : [{ transform: `translate3d(0, ${dy}px, 0)` }, { transform: 'none' }], { ...spring('page'), delay: still ? 0 : i * 40 });
      const done = () => { lane.el.style.zIndex = ''; };
      if (move) move.finished.then(done, done); else done();
      animate(lane.side, [{ opacity: 0 }, { opacity: 1 }], { duration: 280, delay: still ? 0 : 120 + i * 60, easing: 'ease-out' });
    });
  }

  // Lanes that go fade where they were, out of the layout, so what replaces them can take the room at once.
  leave(lanes, under) {
    const spots = lanes.map(({ el }) => ({ top: `${el.offsetTop}px`, left: `${el.offsetLeft}px`, width: `${el.offsetWidth}px`, height: `${el.offsetHeight}px` }));
    lanes.forEach(({ el }, i) => {
      Object.assign(el.style, spots[i], { position: 'absolute', zIndex: under ? '0' : '20' });
      el.inert = true;
      el.setAttribute('aria-hidden', 'true');
      const out = animate(el, [{ opacity: 1 }, { opacity: 0 }], { duration: under ? 260 : 160, easing: 'cubic-bezier(0.4, 0, 1, 1)', keep: true });
      const gone = () => el.remove();
      if (out) out.finished.then(gone, gone); else gone();
    });
  }

  frameOf(cls) {
    const el = document.createElement('div');
    el.className = `lane ${cls}`;
    el.setAttribute('role', 'group');
    el.innerHTML = `
      <div class="lane-side"><span class="lane-name"><i class="lane-dot" aria-hidden="true"></i><b></b></span></div>
      <div class="lane-wave"><div class="lane-bars"></div><span class="lane-sweep" aria-hidden="true"></span></div>`;
    const lane = { el, side: el.firstElementChild, name: el.querySelector('b'), dot: el.querySelector('.lane-dot'),
      field: el.querySelector('.lane-wave'), bins: null, level: 1, pulse: 0 };
    lane.wave = new Waveform(el.querySelector('.lane-bars'));
    this.bindScrub?.(lane.field);
    return lane;
  }

  fullLane() {
    const lane = this.frameOf('is-full');
    lane.full = true;
    lane.side.insertAdjacentHTML('beforeend', `
      <div class="lane-ask">
        <span class="lane-say" role="status"></span>
        <button type="button" class="lane-split">${ICONS.split}<span></span></button>
      </div>
      <span class="lane-bar" aria-hidden="true"><i></i></span>`);
    lane.button = lane.side.querySelector('.lane-split');
    lane.buttonText = lane.button.querySelector('span');
    lane.say = lane.side.querySelector('.lane-say');
    lane.bar = lane.side.querySelector('.lane-bar > i');
    lane.button.addEventListener('click', () => this.on.onSeparate());
    return lane;
  }

  stemLane(id) {
    const lane = this.frameOf('is-stem');
    lane.full = false;
    lane.side.insertAdjacentHTML('beforeend', `
      <span class="lane-keys">
        <button type="button" class="lane-key is-mute" title="Mute" aria-pressed="false">${ICONS.mute}</button>
        <button type="button" class="lane-key is-solo" title="Solo: hear only this" aria-pressed="false">${ICONS.solo}</button>
      </span>
      <span class="lane-vol"><input type="range" min="0" max="125" value="100" title="Volume (double-click for 100%)"><output>100%</output></span>
      <span class="lane-gone">Couldn’t load</span>`);
    [lane.mute, lane.solo] = lane.side.querySelectorAll('.lane-key');
    lane.vol = lane.side.querySelector('input');
    lane.volText = lane.side.querySelector('output');
    lane.mute.addEventListener('click', () => this.on.onMute(id));
    lane.solo.addEventListener('click', () => this.on.onSolo(id));
    let dragging = false;
    lane.vol.addEventListener('pointerdown', () => { dragging = true; });
    for (const type of ['pointerup', 'pointercancel']) lane.vol.addEventListener(type, () => { dragging = false; });
    lane.vol.addEventListener('input', () => {
      if (dragging && Math.abs(lane.vol.value - 100) < DETENT) lane.vol.value = '100';
      this.on.onVolume(id, lane.vol.value / 100);
    });
    lane.vol.addEventListener('dblclick', () => this.on.onVolume(id, 1));
    return lane;
  }

  dress(lane, { label, color, title = '' }) {
    put(lane.name, label);
    lane.name.title = title || label;
    lane.el.setAttribute('aria-label', label);
    if (lane.mute) {
      lane.mute.setAttribute('aria-label', `Mute ${label}`);
      lane.solo.setAttribute('aria-label', `Solo ${label}`);
      lane.vol.setAttribute('aria-label', `${label} volume`);
    }
    if (lane.color !== color) {
      lane.color = color;
      lane.el.style.setProperty('--lane', color);
      lane.wave.recolour();
    }
  }

  /* state: 'loading' | 'ready' | 'error'. A loading lane shows the whole song's shape, faint, until its own is here. */
  status(id, state) {
    const lane = this.lanes.get(id);
    if (!lane) return;
    lane.el.classList.toggle('is-loading', state === 'loading');
    lane.el.classList.toggle('is-gone', state === 'error');
    lane.el.setAttribute('aria-busy', String(state === 'loading'));
  }

  shape(id, bins, { faint = false } = {}) {
    const lane = this.lanes.get(id);
    if (!lane) return;
    lane.bins = bins;
    lane.faint = faint ? 0.42 : 1;
    this.paint(lane, true);
  }

  paint(lane, spread = false) {
    lane.wave.set(lane.bins, { level: lane.level * (lane.faint ?? 1), from: spread ? this.at : null });
  }

  /* states: id → { muted, solo, volume, audible } */
  mix(states) {
    for (const [id, lane] of this.lanes) {
      const st = states.get(id);
      if (!st || lane.full) continue;
      const level = st.audible ? st.volume : 0;
      lane.el.classList.toggle('is-silent', !st.audible);
      lane.mute.setAttribute('aria-pressed', String(st.muted));
      lane.solo.setAttribute('aria-pressed', String(st.solo));
      const pct = Math.round(st.volume * 100);
      if (Number(lane.vol.value) !== pct) lane.vol.value = String(pct);
      lane.vol.style.setProperty('--val', `${(pct / 1.25).toFixed(1)}%`);
      put(lane.volText, `${pct}%`);
      if (level === lane.level) continue;
      lane.level = level;
      this.paint(lane);
    }
  }

  /* The full song's lane: { state: 'idle' | 'busy' | 'error' | 'none', button, text, part (0..1, or null) } */
  ask({ state, button = '', text = '', part = null }) {
    const lane = [...this.lanes.values()].find((l) => l.full);
    if (!lane) return;
    const was = lane.el.dataset.ask;
    lane.el.dataset.ask = state;
    lane.button.disabled = state === 'busy';
    if (button) put(lane.buttonText, button);
    if (lane.say.textContent !== text) {
      lane.say.textContent = text;
      if (text && was) animate(lane.say, [{ opacity: 0, transform: `translate3d(0, ${reduced() ? 0 : 4}px, 0)` }, { opacity: 1, transform: 'none' }], { duration: 240, easing: 'cubic-bezier(0.22, 1, 0.36, 1)' });
    }
    lane.bar.parentNode.classList.toggle('is-open', state === 'busy' && part == null);
    lane.bar.style.setProperty('--part', String(state === 'busy' ? part ?? 0 : 0));
    lane.el.setAttribute('aria-busy', String(state === 'busy'));
  }

  // Every frame while the song plays: transforms only. loud(id) is how loud a lane is right now, 0 to 1.
  frame(frac, loud) {
    this.at = frac;
    for (const [id, lane] of this.lanes) {
      lane.wave.progress(frac);
      const hit = lane.level > 0 ? loud(id) * Math.min(1, lane.level) : 0;
      const pulse = Math.max(hit, lane.pulse * 0.86);
      if (Math.abs(pulse - lane.pulse) < 0.004) continue;
      lane.pulse = pulse;
      lane.dot.style.transform = `scale(${(1 + pulse * 0.9).toFixed(3)})`;
    }
  }

  resize() { for (const lane of this.lanes.values()) lane.wave.resize(); }
}
