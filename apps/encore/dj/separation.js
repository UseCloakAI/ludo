// Separate files can carry MP3 encoder delay. Fit a *shared* delay against
// the full mix, then check the residual across the song and both channels.
// Reject a shifted, clipped, missing or near-duplicate lane before it is soloed.
export function inspectStems(full, lanes) {
  let offset = 0;
  const bad = reason => ({ ok: false, reason, offset });
  const n = full.length, sr = full.sampleRate;
  if (lanes.length !== 4 || lanes.some(b => !b || b.sampleRate !== sr || Math.abs(b.length - n) > sr * 0.1))
    return bad('incomplete or different lengths');
  const data = lanes.map(b => b.getChannelData(0));
  const ref = full.getChannelData(0);
  const limit = Math.round(0.06 * sr);
  // Sample the length of the song, avoiding silent lead-ins and tails.
  const step = Math.max(1, Math.floor(n / 512));
  const indices = [];
  for (let i = limit; i < n - limit * 3; i += step) indices.push(i);
  let best = Infinity;
  for (let delay = -limit; delay <= limit; delay++) {
    let cost = 0;
    for (const i of indices) {
      const j = i + delay;
      const error = ref[i] - data[0][j] - data[1][j] - data[2][j] - data[3][j];
      cost += error * error;
      if (cost >= best) break;
    }
    if (cost < best) { best = cost; offset = delay; }
  }
  let error = 0, power = 0, clips = 0, count = 0;
  const pairs = Array.from({ length: 4 }, () => [0, 0, 0, 0]);
  for (let c = 0; c < full.numberOfChannels; c++) {
    const x = full.getChannelData(c);
    const channels = lanes.map(b => b.getChannelData(Math.min(c, b.numberOfChannels - 1)));
    for (let i = limit; i < n - 3 * limit; i += 97) {
      const j = i + offset;
      let diff = x[i];
      for (let r = 0; r < 4; r++) {
        const v = channels[r][j];
        if (Math.abs(v) >= 1) clips++;
        diff -= v;
        for (let k = 0; k <= r; k++) pairs[r][k] += v * channels[k][j];
      }
      count++;
      error += diff * diff;
      power += x[i] * x[i];
    }
  }
  if (!power || !(error / power < 0.12) || clips > count / 100) return bad('unreliable reconstruction');
  for (let r = 0; r < 4; r++) {
    if (pairs[r][r] < power * 0.00001) return bad('empty lane');
    for (let k = 0; k < r; k++) if (Math.abs(pairs[r][k]) > 0.65 * Math.sqrt(pairs[r][r] * pairs[k][k]))
      return bad('correlated lanes');
  }
  return { ok: true, offset, residual: Math.sqrt(error / power) };
}

export function aligned(ctx, buffer, offset, length) {
  if (!offset && buffer.length === length) return buffer;
  const result = ctx.createBuffer(buffer.numberOfChannels, length, buffer.sampleRate);
  for (let c = 0; c < buffer.numberOfChannels; c++)
    result.copyToChannel(buffer.getChannelData(c).subarray(Math.max(0, offset)), c, Math.max(0, -offset));
  return result;
}

// Just the shared delay, in seconds: how far the stems sit behind the full mix they were made from. 0 when it can't
// be told. An empty or doubled lane (a song with no bass, say) doesn't matter here, only that they add up.
export function delayOf(full, lanes) {
  const { ok, reason, offset } = inspectStems(full, lanes);
  return ok || reason === 'empty lane' || reason === 'correlated lanes' ? offset / full.sampleRate : 0;
}
