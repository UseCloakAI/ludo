/* Keys for DJ mode: names, the Camelot wheel, harmonic compatibility and the smallest pitch move that makes two
   songs fit. A key is { tonic: 0-11 (C = 0), mode: 'major' | 'minor' }. */

const SHARP = ['C', 'C♯', 'D', 'E♭', 'E', 'F', 'F♯', 'G', 'A♭', 'A', 'B♭', 'B'];

export const keyLabel = (k) => (k ? `${SHARP[((k.tonic % 12) + 12) % 12]}${k.mode === 'minor' ? 'm' : ''}` : '–');
export const keyLong = (k) => (k ? `${SHARP[((k.tonic % 12) + 12) % 12]} ${k.mode}` : 'Unknown key');

// Camelot number 1-12 and letter (A minor, B major). Am = 8A, C = 8B; a step round the wheel is a fifth.
export function camelot(k) {
  if (!k) return null;
  const t = ((k.tonic % 12) + 12) % 12;
  const n = k.mode === 'minor' ? (((((t - 9) * 7) % 12) + 12) % 12) : ((t * 7) % 12);
  return { n: ((n + 7) % 12) + 1, l: k.mode === 'minor' ? 'A' : 'B' };
}
export const camelotLabel = (k) => { const c = camelot(k); return c ? `${c.n}${c.l}` : '–'; };

export const shiftKey = (k, semis) => (k ? { tonic: ((((k.tonic + Math.round(semis)) % 12) + 12) % 12), mode: k.mode } : null);

/* How well b mixes into a: 3 same key, 2 neighbour on the wheel or relative major/minor, 1 a usable "energy"
   move (two steps, or diagonal), 0 clashes. */
export function fit(a, b) {
  const x = camelot(a), y = camelot(b);
  if (!x || !y) return 0;
  const d = Math.min((x.n - y.n + 12) % 12, (y.n - x.n + 12) % 12);
  if (x.l === y.l) return d === 0 ? 3 : d === 1 ? 2 : d === 2 ? 1 : 0;
  return d === 0 ? 2 : d === 1 ? 1 : 0;
}
export const fitWord = (f) => (['Clashes', 'Workable', 'Fits', 'Same key'][f]);
export const fitTone = (f) => (f >= 2 ? 'good' : f === 1 ? 'ok' : 'bad');

/* The pitch move for `slave` to sit with `master`: the best fit, then the smallest move. Moves past `cap`
   semitones are only taken when nothing inside the cap fits, and come back flagged. */
export function bestShift(slave, master, cap = 3) {
  if (!slave || !master) return { semitones: 0, key: slave, fit: 0, over: false };
  let best = null;
  for (let s = -6; s <= 6; s++) {
    const k = shiftKey(slave, s);
    const f = fit(master, k);
    const over = Math.abs(s) > cap;
    const score = (over ? 0 : 10) + f * 3 - Math.abs(s) * 0.6;
    if (!best || score > best.score) best = { semitones: s, key: k, fit: f, over, score };
  }
  return best;
}

// Tempo ratio from `from` BPM to `to` BPM, folding half/double time (85 against 170 counts as 1:2, not 2x speed).
export function tempoRatio(from, to) {
  if (!from || !to) return 1;
  let r = to / from;
  while (r > 1.42) r /= 2;
  while (r < 0.71) r *= 2;
  return r;
}

// Harmonic order for a playlist: greedy walk round the wheel, also keeping tempo steps small. Returns indices.
export function harmonicOrder(items) {
  const n = items.length;
  if (n < 3) return items.map((_, i) => i);
  const used = new Array(n).fill(false);
  const order = [0];
  used[0] = true;
  for (let step = 1; step < n; step++) {
    const cur = items[order[order.length - 1]];
    let best = -1, bestScore = -Infinity;
    for (let j = 0; j < n; j++) {
      if (used[j]) continue;
      const it = items[j];
      const f = cur.key && it.key ? fit(cur.key, it.key) : 1;
      const r = cur.bpm && it.bpm ? Math.abs(Math.log2(tempoRatio(it.bpm, cur.bpm))) : 0;
      const e = (it.energy ?? 0.5) - (cur.energy ?? 0.5);
      const score = f * 4 - r * 40 + (e > 0 ? e : e * 2) - j * 0.01;
      if (score > bestScore) { bestScore = score; best = j; }
    }
    used[best] = true;
    order.push(best);
  }
  return order;
}
