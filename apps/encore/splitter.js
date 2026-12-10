/* Phase-coherent complementary 4-stem audio splitter (Vocals, Drums, Bass, Other)
   using OfflineAudioContext hardware filtering + stereo Mid/Side vocal masking +
   fast/slow envelope transient drum separation.
   Complementary residual ensures vocals + drums + bass + other === original mix
   sample-for-sample when all stems are unmuted at 100%. */

async function renderFiltered(sourceBuffer, configure) {
  const ch = sourceBuffer.numberOfChannels;
  const len = sourceBuffer.length;
  const sr = sourceBuffer.sampleRate;
  const OfflineAC = window.OfflineAudioContext || window.webkitOfflineAudioContext;
  const offline = new OfflineAC(ch, len, sr);
  const src = offline.createBufferSource();
  src.buffer = sourceBuffer;
  const tail = configure(offline, src);
  tail.connect(offline.destination);
  src.start(0);
  return offline.startRendering();
}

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

/**
 * Splits a full-mix AudioBuffer into 4 phase-coherent AudioBuffers:
 * { vocals, drums, bass, other }.
 */
// Phones render the three bands one after another (each render holds its own copy of the song).
const SMALL = typeof matchMedia !== 'undefined' && matchMedia('(pointer: coarse)').matches;
async function all(jobs) {
  if (!SMALL) return Promise.all(jobs.map((j) => j()));
  const out = [];
  for (const j of jobs) out.push(await j());
  return out;
}

export async function splitAudioBuffer(audioCtx, sourceBuffer) {
  const sr = sourceBuffer.sampleRate;
  const len = sourceBuffer.length;
  const chCount = Math.min(2, sourceBuffer.numberOfChannels);
  const isStereo = chCount >= 2;

  // 1) Hardware-accelerated parallel frequency band extraction via OfflineAudioContext
  const [bassBuf, vocalBandBuf, highBuf] = await all([
    // Bass: 4th-order low-pass at 175 Hz
    () => renderFiltered(sourceBuffer, (ctx, src) => {
      const f1 = ctx.createBiquadFilter();
      f1.type = 'lowpass';
      f1.frequency.value = 175;
      f1.Q.value = 0.707;
      const f2 = ctx.createBiquadFilter();
      f2.type = 'lowpass';
      f2.frequency.value = 175;
      f2.Q.value = 0.707;
      src.connect(f1);
      f1.connect(f2);
      return f2;
    }),
    // Vocal presence band: 220 Hz – 4.4 kHz
    () => renderFiltered(sourceBuffer, (ctx, src) => {
      const hp = ctx.createBiquadFilter();
      hp.type = 'highpass';
      hp.frequency.value = 220;
      hp.Q.value = 0.707;
      const lp = ctx.createBiquadFilter();
      lp.type = 'lowpass';
      lp.frequency.value = 4400;
      lp.Q.value = 0.707;
      src.connect(hp);
      hp.connect(lp);
      return lp;
    }),
    // High percussion / hi-hat air band: > 5.4 kHz
    () => renderFiltered(sourceBuffer, (ctx, src) => {
      const hp = ctx.createBiquadFilter();
      hp.type = 'highpass';
      hp.frequency.value = 5400;
      hp.Q.value = 0.707;
      src.connect(hp);
      return hp;
    }),
  ]);

  const origL = sourceBuffer.getChannelData(0);
  const origR = isStereo ? sourceBuffer.getChannelData(1) : origL;

  const bassInL = bassBuf.getChannelData(0);
  const bassInR = isStereo ? bassBuf.getChannelData(1) : bassInL;

  const voxInL = vocalBandBuf.getChannelData(0);
  const voxInR = isStereo ? vocalBandBuf.getChannelData(1) : voxInL;

  const hiInL = highBuf.getChannelData(0);
  const hiInR = isStereo ? highBuf.getChannelData(1) : hiInL;

  // Write bass, vocals and drums back into the filtered buffers they're made from (every sample is
  // read before it's overwritten), so a split needs one new buffer instead of four. On a phone
  // that's the difference between ~430 MB and ~680 MB for a 4-minute song.
  const outBass = bassBuf;
  const outVocals = vocalBandBuf;
  const outDrums = highBuf;
  const outOther = audioCtx.createBuffer(chCount, len, sr);

  const bL = outBass.getChannelData(0);
  const bR = isStereo ? outBass.getChannelData(1) : null;
  const vL = outVocals.getChannelData(0);
  const vR = isStereo ? outVocals.getChannelData(1) : null;
  const dL = outDrums.getChannelData(0);
  const dR = isStereo ? outDrums.getChannelData(1) : null;
  const oL = outOther.getChannelData(0);
  const oR = isStereo ? outOther.getChannelData(1) : null;

  // Envelope time constants
  const aMid = 1 - Math.exp(-1 / (sr * 0.012));       // 12ms center/side smoothing
  const aFastAtk = 1 - Math.exp(-1 / (sr * 0.0025));  // 2.5ms transient attack
  const aFastRel = 1 - Math.exp(-1 / (sr * 0.032));   // 32ms transient release
  const aSlow = 1 - Math.exp(-1 / (sr * 0.11));       // 110ms sustained energy baseline
  const aMask = 1 - Math.exp(-1 / (sr * 0.008));      // 8ms smooth gain mask

  let envM = 0;
  let envS = 0;
  let envFast = 0;
  let envSlow = 0;
  let voxMask = 0;
  let drumMask = 0;

  for (let i = 0; i < len; i++) {
    const oSampleL = origL[i];
    const oSampleR = origR[i];

    // 1) Bass stem (subtle mono focus on sub-175 Hz)
    const bsL = isStereo ? (0.75 * bassInL[i] + 0.25 * bassInR[i]) : bassInL[i];
    const bsR = isStereo ? (0.75 * bassInR[i] + 0.25 * bassInL[i]) : bsL;

    // 2) Vocals stem (stereo center-dominant isolation in 220 Hz – 4.4 kHz)
    let vxL, vxR;
    if (isStereo) {
      const mid = 0.5 * (voxInL[i] + voxInR[i]);
      const side = 0.5 * (voxInL[i] - voxInR[i]);
      envM += aMid * (Math.abs(mid) - envM);
      envS += aMid * (Math.abs(side) - envS);
      const targetVox = Math.max(0, Math.min(1, (envM - 1.05 * envS) / (envM + envS + 1e-6)));
      voxMask += aMask * (targetVox - voxMask);
      vxL = mid * voxMask;
      vxR = vxL;
    } else {
      vxL = voxInL[i] * 0.62;
      vxR = vxL;
    }

    // 3) Drums / percussion stem (fast/slow transient extractor + high-hat brilliance)
    const remL = oSampleL - bsL - vxL;
    const remR = oSampleR - bsR - vxR;
    const remAbs = 0.5 * (Math.abs(remL) + Math.abs(remR));
    const coeffFast = remAbs > envFast ? aFastAtk : aFastRel;
    envFast += coeffFast * (remAbs - envFast);
    envSlow += aSlow * (remAbs - envSlow);

    const targetDrum = Math.max(0, Math.min(1, (envFast - 1.32 * envSlow) / (envFast + 1e-6)));
    drumMask += aMask * (targetDrum - drumMask);

    // Combine mid/low transient hits with crisp hi-hat/cymbal energy
    const drL = remL * (drumMask * 0.88) + hiInL[i] * (0.36 * (1 - drumMask));
    const drR = remR * (drumMask * 0.88) + hiInR[i] * (0.36 * (1 - drumMask));

    // 4) Other / instruments stem (exact complementary residual for lossless reconstruction)
    const otL = oSampleL - bsL - vxL - drL;
    const otR = oSampleR - bsR - vxR - drR;

    bL[i] = bsL;
    vL[i] = vxL;
    dL[i] = drL;
    oL[i] = otL;
    if (isStereo) {
      bR[i] = bsR;
      vR[i] = vxR;
      dR[i] = drR;
      oR[i] = otR;
    }
  }

  return {
    vocals: outVocals,
    drums: outDrums,
    bass: outBass,
    other: outOther,
  };
}
