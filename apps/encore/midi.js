/* Standard MIDI File parser for Encore playback and stem visualization.
   Produces time-sorted note events (in seconds via the tempo map), channel CC/pitch-bend
   automation events, and precomputed per-stem timeline summaries for canvas rendering. */

export function parseMidi(buf) {
  const view = buf instanceof ArrayBuffer
    ? new DataView(buf)
    : new DataView(buf.buffer, buf.byteOffset || 0, buf.byteLength);

  const readStr = (offset, len) => {
    let out = '';
    const end = Math.min(view.byteLength, offset + len);
    for (let i = offset; i < end; i++) out += String.fromCharCode(view.getUint8(i));
    return out;
  };

  if (view.byteLength < 14 || readStr(0, 4) !== 'MThd') {
    throw new Error('Invalid MIDI header');
  }

  const headerLen = view.getUint32(4);
  const format = view.getUint16(8);
  const trackCount = view.getUint16(10);
  const division = view.getUint16(12);
  if (division & 0x8000) throw new Error('SMPTE timing unsupported');
  const ppq = division || 480;

  let offset = 8 + headerLen;
  const tempos = [{ tick: 0, usPerQuarter: 500000 }];
  const rawNotes = [];
  const rawControls = [];
  let maxTick = 0;

  for (let t = 0; t < trackCount && offset + 8 <= view.byteLength; t++) {
    if (readStr(offset, 4) !== 'MTrk') break;
    const trackLen = view.getUint32(offset + 4);
    const end = Math.min(view.byteLength, offset + 8 + trackLen);
    let p = offset + 8;
    let tick = 0;
    let running = 0;

    // Active notes per (channel << 7 | note) stack to handle overlapping note-ons
    const active = new Map();

    const readVlq = () => {
      let val = 0;
      let count = 0;
      while (p < end && count < 4) {
        const b = view.getUint8(p++);
        val = (val << 7) | (b & 0x7f);
        count++;
        if (!(b & 0x80)) break;
      }
      return val;
    };

    while (p < end) {
      tick += readVlq();
      if (p >= end) break;

      let status = view.getUint8(p);
      if (status & 0x80) {
        p++;
        if (status < 0xf0) running = status;
      } else {
        if (!running) break;
        status = running;
      }

      if (status === 0xff) {
        if (p >= end) break;
        const metaType = view.getUint8(p++);
        const len = readVlq();
        if (metaType === 0x51 && len === 3 && p + 3 <= end) {
          const us = (view.getUint8(p) << 16) | (view.getUint8(p + 1) << 8) | view.getUint8(p + 2);
          if (us > 0) tempos.push({ tick, usPerQuarter: us });
        }
        p += len;
        if (metaType === 0x2f) break;
      } else if (status === 0xf0 || status === 0xf7) {
        const len = readVlq();
        p += len;
      } else if (status >= 0xf1) {
        // System common/realtime (rare in SMF)
        if (status === 0xf2) p += 2;
        else if (status === 0xf1 || status === 0xf3) p += 1;
      } else {
        const type = status & 0xf0;
        const channel = status & 0x0f;
        if (p >= end) break;
        const d1 = view.getUint8(p++);
        const d2 = (type === 0xc0 || type === 0xd0) ? 0 : (p < end ? view.getUint8(p++) : 0);

        if (type === 0x90 && d2 > 0) {
          const key = (channel << 7) | d1;
          const prev = active.get(key);
          if (prev) {
            prev.endTick = tick;
            rawNotes.push(prev);
          }
          active.set(key, { channel, note: d1, velocity: d2 / 127, startTick: tick, endTick: tick });
        } else if (type === 0x80 || (type === 0x90 && d2 === 0)) {
          const key = (channel << 7) | d1;
          const prev = active.get(key);
          if (prev) {
            prev.endTick = Math.max(tick, prev.startTick + 1);
            rawNotes.push(prev);
            active.delete(key);
          }
        } else if (type === 0xb0) {
          // Sustain (64), Volume (7), Pan (10), Expression (11), Reset/All Notes Off (120, 121, 123)
          if (d1 === 64 || d1 === 7 || d1 === 10 || d1 === 11 || d1 === 120 || d1 === 121 || d1 === 123) {
            rawControls.push({ tick, channel, kind: 'cc', cc: d1, value: d2 });
          }
        } else if (type === 0xe0) {
          const bend = ((d2 << 7) | d1) - 8192; // -8192..8191
          rawControls.push({ tick, channel, kind: 'bend', value: bend / 8192 });
        }
      }
    }

    maxTick = Math.max(maxTick, tick);
    for (const open of active.values()) {
      open.endTick = Math.max(tick, open.startTick + Math.round(ppq * 0.25));
      rawNotes.push(open);
    }
    offset = end;
  }

  // Collapse duplicate tempo changes at the same tick (keep the last one)
  tempos.sort((a, b) => a.tick - b.tick);
  const tempoMap = [];
  for (const t of tempos) {
    if (tempoMap.length && tempoMap[tempoMap.length - 1].tick === t.tick) {
      tempoMap[tempoMap.length - 1] = t;
    } else {
      tempoMap.push(t);
    }
  }

  // Precompute cumulative seconds at each tempo breakpoint for O(log N) tick -> seconds
  let accSec = 0;
  for (let i = 0; i < tempoMap.length; i++) {
    if (i > 0) {
      const prev = tempoMap[i - 1];
      accSec += ((tempoMap[i].tick - prev.tick) / ppq) * (prev.usPerQuarter / 1e6);
    }
    tempoMap[i].sec = accSec;
  }

  const tickToSec = (tk) => {
    let lo = 0;
    let hi = tempoMap.length - 1;
    while (lo < hi) {
      const mid = (lo + hi + 1) >> 1;
      if (tempoMap[mid].tick <= tk) lo = mid;
      else hi = mid - 1;
    }
    const seg = tempoMap[lo];
    return seg.sec + ((tk - seg.tick) / ppq) * (seg.usPerQuarter / 1e6);
  };

  const notes = rawNotes.map((n) => {
    const start = tickToSec(n.startTick);
    const end = Math.max(start + 0.03, tickToSec(n.endTick));
    return {
      channel: n.channel,
      note: n.note,
      velocity: n.velocity,
      start,
      end,
      duration: end - start,
    };
  });
  notes.sort((a, b) => a.start - b.start || a.channel - b.channel || a.note - b.note);

  const controls = rawControls.map((c) => ({
    time: tickToSec(c.tick),
    channel: c.channel,
    kind: c.kind,
    cc: c.cc,
    value: c.value,
  }));
  controls.sort((a, b) => a.time - b.time);

  let duration = tickToSec(maxTick);
  for (const n of notes) if (n.end > duration) duration = n.end;
  duration = Math.max(duration, 0.5);

  // Organize notes per channel and compute range + waveform buckets
  const byChannel = new Map();
  for (const n of notes) {
    let ch = byChannel.get(n.channel);
    if (!ch) {
      ch = { channel: n.channel, notes: [], lo: 127, hi: 0 };
      byChannel.set(n.channel, ch);
    }
    ch.notes.push(n);
    if (n.note < ch.lo) ch.lo = n.note;
    if (n.note > ch.hi) ch.hi = n.note;
  }

  // Precompute 160-bin energy profile per channel for smooth master waveform rendering
  const BINS = 160;
  for (const ch of byChannel.values()) {
    const bins = new Float32Array(BINS);
    for (const n of ch.notes) {
      const b0 = Math.max(0, Math.min(BINS - 1, Math.floor((n.start / duration) * BINS)));
      const b1 = Math.max(b0, Math.min(BINS - 1, Math.floor((n.end / duration) * BINS)));
      const weight = 0.45 + n.velocity * 0.55;
      for (let b = b0; b <= b1; b++) {
        // Emphasize attacks slightly more than sustained tails
        bins[b] += b === b0 ? weight : weight * 0.42;
      }
    }
    let peak = 0;
    for (let i = 0; i < BINS; i++) if (bins[i] > peak) peak = bins[i];
    if (peak > 0) {
      for (let i = 0; i < BINS; i++) bins[i] = Math.pow(bins[i] / peak, 0.72);
    }
    ch.bins = bins;
  }

  const bpm = Math.round(6e7 / (tempoMap[tempoMap.length > 1 ? 1 : 0].usPerQuarter || 500000));

  return { format, ppq, bpm, duration, notes, controls, byChannel, binsCount: BINS };
}
