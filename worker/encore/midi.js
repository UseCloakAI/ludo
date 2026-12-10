/* Standard MIDI File reader: just enough metadata to verify a file and describe its stems. */
export function parseMidi(buf) {
  const d = new DataView(buf instanceof ArrayBuffer ? buf : buf.buffer, buf.byteOffset || 0, buf.byteLength);
  const str = (o, n) => String.fromCharCode(...new Uint8Array(d.buffer, d.byteOffset + o, n));
  if (d.byteLength < 14 || str(0, 4) !== 'MThd') throw new Error('not a MIDI file');
  const format = d.getUint16(8), ntrks = d.getUint16(10), division = d.getUint16(12);
  if (division & 0x8000) throw new Error('SMPTE timing unsupported');
  const ppq = division || 480;
  let o = 8 + d.getUint32(4);
  const tempos = [[0, 500000]], tracks = [], ch = new Map(); // channel -> stem
  let maxTick = 0, title = '';
  const stem = (c) => ch.get(c) || (ch.set(c, { channel: c, program: null, notes: 0, tracks: new Set(), names: new Set(), lo: 127, hi: 0 }), ch.get(c));
  for (let t = 0; t < ntrks && o + 8 <= d.byteLength; t++) {
    if (str(o, 4) !== 'MTrk') break;
    const end = Math.min(d.byteLength, o + 8 + d.getUint32(o + 4));
    let p = o + 8, tick = 0, run = 0, name = '';
    const vlq = () => { let v = 0, b; do { b = d.getUint8(p++); v = (v << 7) | (b & 127); } while (b & 128 && p < end); return v; };
    const used = new Set();
    while (p < end) {
      tick += vlq();
      let s = d.getUint8(p);
      if (s & 0x80) p++; else s = run;
      if (s === 0xff) {
        const type = d.getUint8(p++), len = vlq();
        if (type === 0x51 && len === 3) tempos.push([tick, (d.getUint8(p) << 16) | (d.getUint8(p + 1) << 8) | d.getUint8(p + 2)]);
        if (type === 0x03 && !name) name = str(p, Math.min(len, 64)).replace(/[^\x20-\x7e]/g, '').trim();
        if (type === 0x2f) { p = end; break; }
        p += len;
      } else if (s === 0xf0 || s === 0xf7) {
        p += vlq();
      } else {
        run = s;
        const type = s & 0xf0, c = s & 15, a = d.getUint8(p++);
        const b = type === 0xc0 || type === 0xd0 ? 0 : d.getUint8(p++);
        if (type === 0x90 && b > 0) { const x = stem(c); x.notes++; x.lo = Math.min(x.lo, a); x.hi = Math.max(x.hi, a); used.add(c); }
        else if (type === 0xc0) { const x = stem(c); if (x.program === null) x.program = a; }
      }
    }
    maxTick = Math.max(maxTick, tick);
    if (t === 0 && name) title = name;
    for (const c of used) { const x = stem(c); x.tracks.add(t); if (name) x.names.add(name); }
    tracks.push({ index: t, name, channels: [...used] });
    o = end;
  }
  // ticks -> seconds through the tempo map
  tempos.sort((a, b) => a[0] - b[0]);
  let sec = 0;
  for (let i = 0; i < tempos.length; i++) {
    const [t0, us] = tempos[i], t1 = Math.min(maxTick, i + 1 < tempos.length ? tempos[i + 1][0] : maxTick);
    if (t1 > t0) sec += ((t1 - t0) / ppq) * (us / 1e6);
  }
  const stems = [...ch.values()].filter((x) => x.notes > 0).sort((a, b) => a.channel - b.channel).map((x) => ({
    channel: x.channel, program: x.program ?? 0, drums: x.channel === 9, notes: x.notes,
    range: [x.lo, x.hi], tracks: [...x.tracks], names: [...x.names],
  }));
  if (!stems.length) throw new Error('no notes');
  return { format, ppq, tracks: tracks.length, durationSec: Math.round(sec * 10) / 10, bpm: Math.round(6e7 / tempos[tempos.length > 1 ? 1 : 0][1]), title, stems };
}
