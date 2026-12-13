"""Core DSP for the Lowtide loading track: filters, oscillators, dynamics, space.
Everything is deterministic; numba for the per-sample loops."""
import numpy as np, numba as nb
from scipy import signal

SR = 48000
TWO_PI = 2 * np.pi


def db(x):
    return 10.0 ** (x / 20.0)


def mtof(n):
    return 440.0 * 2.0 ** ((np.asarray(n, dtype=np.float64) - 69.0) / 12.0)


def pan_gains(p):
    """constant-power pan, p in [-1, 1]"""
    a = (p + 1) * np.pi / 4
    return np.cos(a), np.sin(a)


def to_stereo(m, pan=0.0, width=0.0):
    l, r = pan_gains(pan)
    return np.stack([m * l, m * r], 1) * np.sqrt(2)


def ms(x):
    return (x[:, 0] + x[:, 1]) * 0.5, (x[:, 0] - x[:, 1]) * 0.5


def from_ms(m, s):
    return np.stack([m + s, m - s], 1)


def width(x, w):
    m, s = ms(x)
    return from_ms(m, s * w)


def add_at(buf, x, start):
    """mix x into buf at sample start (clipped to bounds)"""
    if start >= len(buf):
        return
    a = max(0, start)
    b = min(len(buf), start + len(x))
    if b <= a:
        return
    buf[a:b] += x[a - start:b - start]


# ---------------------------------------------------------------- static EQ (RBJ biquads)
def _biquad(kind, f0, q=0.707, gain_db=0.0, sr=SR):
    A = 10 ** (gain_db / 40)
    w0 = TWO_PI * f0 / sr
    cw, sw = np.cos(w0), np.sin(w0)
    alpha = sw / (2 * q)
    if kind == 'lp':
        b = [(1 - cw) / 2, 1 - cw, (1 - cw) / 2]; a = [1 + alpha, -2 * cw, 1 - alpha]
    elif kind == 'hp':
        b = [(1 + cw) / 2, -(1 + cw), (1 + cw) / 2]; a = [1 + alpha, -2 * cw, 1 - alpha]
    elif kind == 'bp':
        b = [alpha, 0, -alpha]; a = [1 + alpha, -2 * cw, 1 - alpha]
    elif kind == 'peak':
        b = [1 + alpha * A, -2 * cw, 1 - alpha * A]; a = [1 + alpha / A, -2 * cw, 1 - alpha / A]
    elif kind == 'ls':
        sa = 2 * np.sqrt(A) * alpha
        b = [A * ((A + 1) - (A - 1) * cw + sa), 2 * A * ((A - 1) - (A + 1) * cw), A * ((A + 1) - (A - 1) * cw - sa)]
        a = [(A + 1) + (A - 1) * cw + sa, -2 * ((A - 1) + (A + 1) * cw), (A + 1) + (A - 1) * cw - sa]
    elif kind == 'hs':
        sa = 2 * np.sqrt(A) * alpha
        b = [A * ((A + 1) + (A - 1) * cw + sa), -2 * A * ((A - 1) + (A + 1) * cw), A * ((A + 1) + (A - 1) * cw - sa)]
        a = [(A + 1) - (A - 1) * cw + sa, 2 * ((A - 1) - (A + 1) * cw), (A + 1) - (A - 1) * cw - sa]
    else:
        raise ValueError(kind)
    b = np.array(b) / a[0]; a = np.array(a) / a[0]
    return np.concatenate([b, a])[None, :]


def eq(x, bands):
    """bands: list of (kind, f, q, gain_db). x mono or stereo (n,2)"""
    sos = np.concatenate([_biquad(k, f, q, g) for (k, f, q, g) in bands], 0)
    return signal.sosfilt(sos, x, axis=0)


def hp(x, f, order=2):
    sos = signal.butter(order, f, 'hp', fs=SR, output='sos')
    return signal.sosfilt(sos, x, axis=0)


def lp(x, f, order=2):
    sos = signal.butter(order, f, 'lp', fs=SR, output='sos')
    return signal.sosfilt(sos, x, axis=0)


def bp(x, f1, f2, order=2):
    sos = signal.butter(order, [f1, f2], 'bp', fs=SR, output='sos')
    return signal.sosfilt(sos, x, axis=0)


# ---------------------------------------------------------------- time-varying filters (TPT / ZDF)
@nb.njit(cache=True)
def svf(x, fc, res, mode):
    """Cytomic/TPT state-variable filter. fc per-sample array (Hz). res 0..1. mode 0=lp 1=bp 2=hp 3=notch"""
    n = x.shape[0]
    y = np.zeros(n)
    ic1 = 0.0; ic2 = 0.0
    k = 2.0 - 2.0 * res * 0.985
    for i in range(n):
        f = fc[i]
        if f > SR * 0.45: f = SR * 0.45
        if f < 10.0: f = 10.0
        g = np.tan(np.pi * f / SR)
        a1 = 1.0 / (1.0 + g * (g + k)); a2 = g * a1; a3 = g * a2
        v3 = x[i] - ic2
        v1 = a1 * ic1 + a2 * v3
        v2 = ic2 + a2 * ic1 + a3 * v3
        ic1 = 2.0 * v1 - ic1
        ic2 = 2.0 * v2 - ic2
        if mode == 0: y[i] = v2
        elif mode == 1: y[i] = v1
        elif mode == 2: y[i] = x[i] - k * v1 - v2
        else: y[i] = x[i] - k * v1
    return y


@nb.njit(cache=True)
def ladder(x, fc, res, drive):
    """ZDF-ish Moog ladder (4 one-pole TPT stages, tanh feedback), per-sample cutoff. res 0..1 (self-osc ~1)"""
    n = x.shape[0]
    y = np.zeros(n)
    s1 = 0.0; s2 = 0.0; s3 = 0.0; s4 = 0.0
    kres = res * 3.9
    for i in range(n):
        f = fc[i]
        if f > SR * 0.42: f = SR * 0.42
        if f < 15.0: f = 15.0
        g = np.tan(np.pi * f / SR)
        G = g / (1.0 + g)
        # estimate output for feedback (one-step prediction)
        S = (s4 + G * (s3 + G * (s2 + G * s1)))
        G4 = G * G * G * G
        u = (np.tanh(drive * x[i]) - kres * S * (1 - G)) / (1.0 + kres * G4)
        u = np.tanh(u)
        v = (u - s1) * G; y1 = v + s1; s1 = y1 + v
        v = (y1 - s2) * G; y2 = v + s2; s2 = y2 + v
        v = (y2 - s3) * G; y3 = v + s3; s3 = y3 + v
        v = (y3 - s4) * G; y4 = v + s4; s4 = y4 + v
        y[i] = y4 * (1.0 + kres * 0.25)
    return y


@nb.njit(cache=True)
def onepole_lp(x, fc):
    n = x.shape[0]; y = np.zeros(n); s = 0.0
    for i in range(n):
        g = np.tan(np.pi * min(fc[i], SR * 0.45) / SR); G = g / (1 + g)
        v = (x[i] - s) * G; o = v + s; s = o + v; y[i] = o
    return y


def filt_stereo(fn, x, *args):
    return np.stack([fn(np.ascontiguousarray(x[:, c]), *args) for c in range(x.shape[1])], 1)


# ---------------------------------------------------------------- oscillators (polyBLEP)
@nb.njit(cache=True)
def _blep(t, dt):
    if t < dt:
        t = t / dt
        return t + t - t * t - 1.0
    elif t > 1.0 - dt:
        t = (t - 1.0) / dt
        return t * t + t + t + 1.0
    return 0.0


@nb.njit(cache=True)
def osc_saw(freq, phase0):
    n = freq.shape[0]; y = np.zeros(n); p = phase0
    for i in range(n):
        dt = freq[i] / SR
        y[i] = 2.0 * p - 1.0 - _blep(p, dt)
        p += dt
        if p >= 1.0: p -= 1.0
    return y


@nb.njit(cache=True)
def osc_pulse(freq, pw, phase0):
    n = freq.shape[0]; y = np.zeros(n); p = phase0
    for i in range(n):
        dt = freq[i] / SR
        w = pw[i]
        v = 1.0 if p < w else -1.0
        v += _blep(p, dt)
        q = p - w
        if q < 0: q += 1.0
        v -= _blep(q, dt)
        y[i] = v
        p += dt
        if p >= 1.0: p -= 1.0
    return y


@nb.njit(cache=True)
def osc_tri(freq, phase0):
    # integrated square (leaky) -> triangle, band limited enough for our register
    sq = osc_pulse(freq, np.full(freq.shape[0], 0.5), phase0)
    n = freq.shape[0]; y = np.zeros(n); s = 0.0
    for i in range(n):
        s = s * 0.9995 + sq[i] * 4.0 * freq[i] / SR
        y[i] = s
    return y


def osc_sine(freq, phase0=0.0):
    ph = phase0 + np.cumsum(freq) / SR
    return np.sin(TWO_PI * ph)


# ---------------------------------------------------------------- envelopes
def adsr(n, a, d, s, r, gate_len, curve=4.0):
    """n samples total, gate_len samples; times in seconds. exponential-ish segments"""
    A = max(1, int(a * SR)); D = max(1, int(d * SR)); R = max(1, int(r * SR))
    env = np.zeros(n)
    g = min(gate_len, n)
    i = np.arange(n)
    att = np.minimum(i / A, 1.0)
    att = 1 - (1 - att) ** 2  # slightly convex
    dec = s + (1 - s) * np.exp(-np.maximum(i - A, 0) / D * curve * 0.25 * 4)
    env = np.where(i < A, att, dec)
    if g < n:
        lvl = env[g - 1] if g > 0 else 0.0
        rel = lvl * np.exp(-(i[g:] - g) / R * 6.9)
        env[g:] = rel
    return env


def fade(x, a=0.002, b=0.01):
    n = len(x); A = min(n, int(a * SR)); B = min(n, int(b * SR))
    if A > 0:
        w = np.sin(np.linspace(0, np.pi / 2, A)) ** 2
        x[:A] *= w if x.ndim == 1 else w[:, None]
    if B > 0:
        w = np.cos(np.linspace(0, np.pi / 2, B)) ** 2
        x[n - B:] *= w if x.ndim == 1 else w[:, None]
    return x


# ---------------------------------------------------------------- dynamics
@nb.njit(cache=True)
def _env_follow(det, att, rel):
    n = det.shape[0]; e = np.zeros(n); s = 0.0
    ca = np.exp(-1.0 / (att * SR)); cr = np.exp(-1.0 / (rel * SR))
    for i in range(n):
        v = det[i]
        if v > s: s = ca * s + (1 - ca) * v
        else: s = cr * s + (1 - cr) * v
        e[i] = s
    return e


def compress(x, thresh_db=-18, ratio=4, att=0.005, rel=0.12, knee=6, makeup_db=0.0, sidechain=None, rms_ms=0.0,
             mix=1.0, return_gain=False):
    """feed-forward compressor; x mono or stereo; sidechain optional (mono)"""
    sc = sidechain if sidechain is not None else (np.max(np.abs(x), 1) if x.ndim == 2 else np.abs(x))
    sc = np.abs(sc) if sc.ndim == 1 else np.max(np.abs(sc), 1)
    if rms_ms > 0:
        w = max(1, int(rms_ms * SR / 1000))
        sc = np.sqrt(signal.lfilter([1.0 / w], [1, -(1 - 1.0 / w)], sc ** 2) * 1.0 + 1e-12)
    lvl = 20 * np.log10(sc + 1e-9)
    over = lvl - thresh_db
    # soft knee gain computer
    gr = np.where(over <= -knee / 2, 0.0,
                  np.where(over >= knee / 2, over * (1 - 1 / ratio),
                           (1 - 1 / ratio) * (over + knee / 2) ** 2 / (2 * knee)))
    gr_s = _env_follow(gr, att, rel)
    g = db(-gr_s + makeup_db)
    y = x * (g[:, None] if x.ndim == 2 else g)
    if mix < 1.0:
        y = mix * y + (1 - mix) * x
    return (y, g) if return_gain else y


def duck(x, trig, amount_db=4.0, att=0.004, rel=0.18):
    """sidechain ducking from a trigger/envelope signal (mono, 0..1)"""
    e = _env_follow(np.abs(trig), att, rel)
    e = e / (e.max() + 1e-9)
    g = db(-amount_db * e)
    return x * (g[:, None] if x.ndim == 2 else g)


def sat_tanh(x, drive=1.0, mix=1.0):
    y = np.tanh(drive * x) / np.tanh(drive)
    return mix * y + (1 - mix) * x


def sat_tape(x, drive=1.5, bias=0.05):
    """asymmetric soft saturation with pre/de-emphasis (tape-ish): adds even + odd harmonics"""
    pre = eq(x, [('hs', 3500, 0.7, 3.0)])
    y = np.tanh(drive * (pre + bias)) - np.tanh(drive * bias)
    y = y / np.tanh(drive)
    y = eq(y, [('hs', 3500, 0.7, -3.0), ('lp', 18000, 0.7, 0)])
    # remove DC
    return hp(y, 12, 1)


@nb.njit(cache=True)
def _limiter(x, ceil, look, rel):
    """lookahead limiter: sliding-min of required gain (monotonic deque, O(n)), then a moving-average
    ramp of length look so the gain is fully down when the (delayed) peak arrives, exp release."""
    n = x.shape[0]; ch = x.shape[1]
    req = np.ones(n)
    for i in range(n):
        m = 0.0
        for c in range(ch):
            a = abs(x[i, c])
            if a > m: m = a
        if m > ceil: req[i] = ceil / m
    # forward-looking sliding min: hold[i] = min(req[i .. i+look-1])
    hold = np.ones(n)
    dq = np.zeros(n + 1, np.int64); h = 0; t = 0
    for j in range(n + look):
        if j < n:
            while t > h and req[dq[t - 1]] >= req[j]: t -= 1
            dq[t] = j; t += 1
        i = j - look + 1
        if i >= 0 and i < n:
            while dq[h] < i: h += 1
            hold[i] = req[dq[h]]
    # release smoothing (attack instant on the already-anticipated hold signal)
    g = 1.0; cr = np.exp(-1.0 / (rel * SR))
    og = np.ones(n)
    for i in range(n):
        tg = hold[i]
        if tg < g: g = tg
        else: g = cr * g + (1 - cr) * tg
        og[i] = g
    # moving minimum is respected by averaging over 'look' samples of the already look-ahead gain
    sm = np.ones(n); acc = float(look); L = look
    buf = np.ones(L); idx = 0
    for i in range(n):
        acc -= buf[idx]; buf[idx] = og[i]; acc += og[i]; idx = (idx + 1) % L
        sm[i] = acc / L
    y = np.zeros_like(x)
    d = L - 1
    for i in range(n):
        j = i - d
        if j >= 0:
            for c in range(ch):
                y[i, c] = x[j, c] * sm[i]
    return y, d


def limit(x, ceil_db=-1.0, look_ms=1.5, rel=0.08, oversample=4):
    """lookahead limiter with true-peak awareness (oversampled detection). returns aligned output"""
    xs = signal.resample_poly(x, oversample, 1, axis=0)
    ceil = db(ceil_db)
    look = max(2, int(look_ms * SR * oversample / 1000))
    y, d = _limiter(np.ascontiguousarray(xs), ceil, look, rel)
    y = y[d:]
    y = np.vstack([y, np.zeros((d, y.shape[1]))])
    y = signal.resample_poly(y, 1, oversample, axis=0)
    return y[:len(x)]


def true_peak_db(x, os=4):
    xs = signal.resample_poly(x, os, 1, axis=0)
    return 20 * np.log10(np.abs(xs).max() + 1e-12)


def lufs(x):
    """ITU-R BS.1770-4 integrated loudness (48 kHz)"""
    # K-weighting
    b1 = [1.53512485958697, -2.69169618940638, 1.19839281085285]; a1 = [1, -1.69065929318241, 0.73248077421585]
    b2 = [1.0, -2.0, 1.0]; a2 = [1, -1.99004745483398, 0.99007225036621]
    y = signal.lfilter(b1, a1, x, axis=0); y = signal.lfilter(b2, a2, y, axis=0)
    blk = int(0.4 * SR); hop = int(0.1 * SR)
    ms_ = []
    for s in range(0, len(y) - blk + 1, hop):
        ms_.append((y[s:s + blk] ** 2).mean(0).sum())
    ms_ = np.array(ms_)
    L = -0.691 + 10 * np.log10(ms_ + 1e-12)
    g = ms_[L > -70]
    if len(g) == 0: return -70.0
    rel = -0.691 + 10 * np.log10(g.mean()) - 10
    g2 = ms_[(L > -70) & (L > rel)]
    return -0.691 + 10 * np.log10(g2.mean())


# ---------------------------------------------------------------- modulated delays
@nb.njit(cache=True)
def _moddelay(x, dsamp, fb, mix_wet):
    n = x.shape[0]
    N = 1
    mx = 0.0
    for i in range(n):
        if dsamp[i] > mx: mx = dsamp[i]
    N = int(mx) + 4
    buf = np.zeros(N); w = 0
    y = np.zeros(n)
    for i in range(n):
        d = dsamp[i]
        r = w - d
        while r < 0: r += N
        i0 = int(r); fr = r - i0
        i1 = (i0 + 1) % N
        # cubic-ish (linear is fine for chorus at these depths)
        v = buf[i0] * (1 - fr) + buf[i1] * fr
        buf[w] = x[i] + v * fb
        w += 1
        if w >= N: w = 0
        y[i] = v
    return y


def chorus(x, rate_hz, depth_ms=3.0, base_ms=12.0, mix=0.5, voices=2, phase=0.0, n_total=None):
    """stereo chorus (Juno-ish): two delay lines with opposite LFO phase. rate should fit the loop."""
    m = x if x.ndim == 1 else x.mean(1)
    n = len(m)
    t = np.arange(n) / SR
    outs = []
    for c in range(2):
        acc = np.zeros(n)
        for v in range(voices):
            ph = phase + c * 0.5 + v / voices
            lfo = np.sin(TWO_PI * (rate_hz * t + ph))
            d = (base_ms + depth_ms * 0.5 * (1 + lfo)) * SR / 1000
            acc += _moddelay(np.ascontiguousarray(m), d, 0.0, 1.0)
        outs.append(acc / voices)
    wet = np.stack(outs, 1)
    dry = x if x.ndim == 2 else np.stack([x, x], 1)
    return dry * (1 - mix * 0.5) + wet * mix


@nb.njit(cache=True)
def _fb_delay(x, d, fb, lpf, hpf):
    n = x.shape[0]
    N = d + 2
    buf = np.zeros(N)
    y = np.zeros(n)
    w = 0
    s_lp = 0.0; s_hp = 0.0
    a_lp = np.exp(-2 * np.pi * lpf / SR)
    a_hp = np.exp(-2 * np.pi * hpf / SR)
    for i in range(n):
        r = w - d
        if r < 0: r += N
        v = buf[r]
        y[i] = v
        # filtering in the loop
        s_lp = (1 - a_lp) * v + a_lp * s_lp
        s_hp = (1 - a_hp) * s_lp + a_hp * s_hp
        fbv = (s_lp - s_hp) * fb
        buf[w] = x[i] + np.tanh(fbv)
        w += 1
        if w >= N: w = 0
    return y


def pingpong(x, d_sec, fb=0.45, lpf=4500, hpf=250, mix=1.0):
    """stereo ping-pong: input to left line, which feeds right; returns wet only (stereo)"""
    m = x.mean(1) if x.ndim == 2 else x
    d = int(round(d_sec * SR))
    # implement as a single loop of length 2d: taps at d (L) and 2d (R)
    n = len(m)
    loop = _fb_delay(np.ascontiguousarray(m), 2 * d, fb, lpf, hpf)
    first = _fb_delay(np.ascontiguousarray(m), d, 0.0, lpf * 1.5, hpf)
    L = loop  # arrives at 2d, 4d ... -> right side? swap for taste
    R = np.zeros(n)
    # right channel: first tap at d then every 2d: shift loop by -d is the same as first + loop delayed by d
    R = first + np.concatenate([np.zeros(d), loop[:-d]]) * fb if d > 0 else first
    return np.stack([R * 0.9, L], 1) * mix


# ---------------------------------------------------------------- reverbs (convolution with generated IRs)
def make_ir(t60=2.2, pre_ms=18, size=1.0, damp_hz=5500, low_t60_mult=1.15, er=0.35, seed=1, bright=0.0,
            diffusion_ms=25, mod=0.0, stereo=1.0):
    """Generated stereo IR: early reflections + frequency-dependent exponential tail."""
    rng = np.random.default_rng(seed)
    n = int((pre_ms / 1000 + t60 * 1.15) * SR)
    t = np.arange(n) / SR
    ir = np.zeros((n, 2))
    pre = int(pre_ms * SR / 1000)
    # late tail in 6 bands with different decay
    edges = [20, 250, 800, 2000, 4500, 9000, 20000]
    tail = np.zeros((n, 2))
    for b in range(len(edges) - 1):
        f1, f2 = edges[b], min(edges[b + 1], SR / 2 - 100)
        fc = np.sqrt(f1 * f2)
        # decay time per band: highs decay faster
        if fc < 300: tb = t60 * low_t60_mult
        else: tb = t60 / (1 + (fc / damp_hz) ** 1.4)
        noise = rng.standard_normal((n, 2))
        noise[:, 1] = stereo * noise[:, 1] + (1 - stereo) * noise[:, 0]
        bandn = bp(noise, f1, f2, 3)
        env = np.exp(-6.9 * np.maximum(t - pre_ms / 1000, 0) / tb)
        tail += bandn * env[:, None] * (1.0 if fc < 6000 else (0.7 + bright))
    # diffuse build-up
    bu = 1 - np.exp(-np.maximum(t - pre_ms / 1000, 0) / (diffusion_ms / 1000))
    tail *= bu[:, None]
    tail[:pre] = 0
    # early reflections
    erb = np.zeros((n, 2))
    for k in range(14):
        dt = pre_ms / 1000 + rng.uniform(0.002, 0.06) * size
        i = int(dt * SR)
        if i < n:
            g = er * rng.uniform(0.3, 1.0) * np.exp(-dt / 0.08)
            erb[i, 0] += g * rng.choice([-1, 1])
            i2 = min(n - 1, i + rng.integers(5, 60))
            erb[i2, 1] += g * rng.choice([-1, 1])
    erb = lp(erb, 9000, 2)
    ir = tail / (np.sqrt((tail ** 2).sum(0).mean()) + 1e-9) + erb
    ir /= np.sqrt((ir ** 2).sum(0).mean())
    return ir


@nb.njit(cache=True)
def _spring_ir(n, d, napf, a, fb, seed):
    """impulse through a feedback loop containing a dispersive allpass chain (spring 'boing')"""
    y = np.zeros(n)
    N = d + 2
    buf = np.zeros(N)
    st = np.zeros(napf)
    w = 0
    x0 = 1.0
    lp = 0.0
    for i in range(n):
        r = w - d
        if r < 0: r += N
        fbv = buf[r]
        v = (x0 if i == 0 else 0.0) + fb * fbv
        # allpass chain (first-order, coefficient a) -> dispersion chirp
        for k in range(napf):
            o = -a * v + st[k]
            st[k] = v + a * o
            v = o
        lp = 0.6 * lp + 0.4 * v
        buf[w] = lp
        w += 1
        if w >= N: w = 0
        y[i] = lp
    return y


def make_spring_ir(t=2.5, seed=3):
    n = int(t * SR)
    a = _spring_ir(n, int(0.033 * SR), 80, 0.62, 0.8, seed)
    b = _spring_ir(n, int(0.041 * SR), 72, 0.6, 0.78, seed + 1)
    ir = np.stack([a, b], 1)
    ir = bp(ir, 200, 5000, 2)
    ir *= np.exp(-np.arange(n) / SR / (t / 6.9))[:, None]
    ir /= np.sqrt((ir ** 2).sum(0).mean())
    return ir


def convolve(x, ir):
    """x stereo or mono; ir stereo. returns stereo, same length as x (tail truncated: we render with padding)"""
    if x.ndim == 1: x = np.stack([x, x], 1)
    out = np.zeros((len(x), 2))
    for c in range(2):
        out[:, c] = signal.oaconvolve(x[:, c], ir[:, c])[:len(x)]
    return out


# ---------------------------------------------------------------- periodic (loop-safe) noise
def periodic_noise(n, seed=0, color=0.0, channels=2):
    """noise that loops perfectly over n samples (random phase spectrum). color: dB/oct tilt (-3 = pink)"""
    rng = np.random.default_rng(seed)
    out = np.zeros((n, channels))
    f = np.fft.rfftfreq(n, 1 / SR)
    mag = np.ones_like(f)
    mag[1:] = (f[1:] / 1000.0) ** (color / 6.02)
    mag[0] = 0
    for c in range(channels):
        ph = rng.uniform(0, TWO_PI, len(f))
        spec = mag * np.exp(1j * ph)
        x = np.fft.irfft(spec, n)
        out[:, c] = x / (x.std() + 1e-12)
    return out


def periodic_lfo(n, cycles, phase=0.0):
    """sine LFO with an integer number of cycles over n samples"""
    return np.sin(TWO_PI * (cycles * np.arange(n) / n + phase))
