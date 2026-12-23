/* Waveforms: a song's or a stem's loudness over time, for drawing (waveform.js) and for the stems' activity dots. */

/**
 * Computes normalized amplitude bins (0..1) from an AudioBuffer for crisp waveform rendering.
 */
export function computePeaks(buffer, binCount = 180) {
  const bins = new Float32Array(binCount);
  if (!buffer || !buffer.length) return bins;
  const chCount = buffer.numberOfChannels;
  const channels = [];
  for (let c = 0; c < chCount; c++) channels.push(buffer.getChannelData(c));

  const len = buffer.length;
  const step = Math.max(1, len / binCount);
  // Sample stride inside each bin keeps computation < 5ms even on Chromebooks
  const stride = Math.max(1, Math.floor(step / 96));
  let maxVal = 0;

  for (let b = 0; b < binCount; b++) {
    const start = Math.floor(b * step);
    const end = Math.min(len, Math.floor((b + 1) * step));
    let sumSq = 0;
    let peak = 0;
    let count = 0;
    for (let i = start; i < end; i += stride) {
      let s = 0;
      for (let c = 0; c < chCount; c++) s += Math.abs(channels[c][i]);
      s /= chCount;
      sumSq += s * s;
      if (s > peak) peak = s;
      count++;
    }
    const rms = count > 0 ? Math.sqrt(sumSq / count) : 0;
    const val = rms * 0.65 + peak * 0.35;
    bins[b] = val;
    if (val > maxVal) maxVal = val;
  }

  if (maxVal > 1e-5) {
    for (let i = 0; i < binCount; i++) {
      bins[i] = Math.pow(bins[i] / maxVal, 0.78);
    }
  }
  return bins;
}
