/* Runs dj/analyze.js off the main thread. In: { id, channels: { rhythm, tonal, full }: Float32Array[][], rate, hint }.
   Out: { id, result } or { id, error }. */
import { analyze, toAnalysisRate } from './analyze.js';

self.onmessage = (e) => {
  const { id, channels, rate, hint } = e.data;
  try {
    const conv = (chs) => (chs && chs.length ? toAnalysisRate(chs, rate) : null);
    const full = conv(channels.full);
    const rhythm = channels.rhythm ? conv(channels.rhythm) : full;
    const tonal = channels.tonal ? conv(channels.tonal) : full;
    const result = analyze({ rhythm: rhythm.data, tonal: tonal.data, full: full.data, rate: full.rate, hint });
    self.postMessage({ id, result }, [result.wave.low.buffer, result.wave.mid.buffer, result.wave.high.buffer]);
  } catch (err) {
    self.postMessage({ id, error: String(err?.message || err) });
  }
};
