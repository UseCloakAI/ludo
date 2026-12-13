"""Instruments for the Lowtide loading theme (tools/music). Notes are dicts: t (s), d (s), n (midi), v (0..1), plus extras."""
import numpy as np, numba as nb, soundfile as sf, glob, os, re
from fractions import Fraction
from scipy import signal
from dsp import *

HERE = os.path.dirname(os.path.abspath(__file__))
PIANO_DIR = glob.glob(os.path.join(HERE, 'dl', 'piano', 'UprightPianoKW-*'))[0]
SPERC_DIR = glob.glob(os.path.join(HERE, 'dl', 'synthperc', 'SynthesizerPercussion-*'))[0]


def resample_ratio(x, ratio):
    """play x at speed 'ratio' (ratio>1 = higher/shorter). high quality polyphase."""
    if abs(ratio - 1) < 1e-9:
        return x
    fr = Fraction(1 / ratio).limit_denominator(400)
    return signal.resample_poly(x, fr.numerator, fr.denominator, axis=0, window=('kaiser', 8.0))


# ------------------------------------------------------------------ upright piano (Upright Piano KW, CC0)
class Piano:
    def __init__(self):
        txt = open(glob.glob(os.path.join(PIANO_DIR, '*.sfz'))[0]).read()
        self.regions = []
        grp = {}
        for tok in re.split(r'(<group>|<region>|<global>)', txt):
            tok = tok.strip()
            if tok in ('<group>', '<global>'):
                mode = 'group'; grp = {} if tok == '<group>' else grp; continue
            if tok == '<region>':
                mode = 'region'; continue
            kv = dict(re.findall(r'(\w+)=(\S+)', re.sub(r'//.*', '', tok)))
            if not kv: continue
            if 'sample' in kv:
                r = dict(grp); r.update(kv)
                if 'key' in r:
                    r.setdefault('lokey', r['key']); r.setdefault('hikey', r['key']); r.setdefault('pitch_keycenter', r['key'])
                self.regions.append(r)
            else:
                grp.update(kv)
        self.cache = {}
        self.note_cache = {}
        self.tune = {}

    def _tuning(self, r):
        """measured correction (ratio) so each sample's fundamental lands on equal temperament (A=440)"""
        key = r['sample']
        if key in self.tune: return self.tune[key]
        x, sr = self._load(key)
        kc = int(r['pitch_keycenter']); fe = 440 * 2 ** ((kc - 69) / 12)
        m = x.mean(1)[int(0.25 * sr):int(2.25 * sr)]
        N = 1 << 20
        X = np.abs(np.fft.rfft(m * np.hanning(len(m)), N)); f = np.fft.rfftfreq(N, 1 / sr)
        sel = (f > fe * 2 ** (-60 / 1200)) & (f < fe * 2 ** (60 / 1200))
        c = 1.0
        if sel.any() and kc >= 36:
            i = np.argmax(np.where(sel, X, 0))
            a_, b_, c_ = np.log(X[i - 1] + 1e-12), np.log(X[i] + 1e-12), np.log(X[i + 1] + 1e-12)
            fm = f[i] + 0.5 * (a_ - c_) / (a_ - 2 * b_ + c_) * (f[1] - f[0])
            prom = X[i] / (np.median(X[sel]) + 1e-12)
            if prom > 8:
                c = fe / fm
                cents = 1200 * np.log2(c)
                if abs(cents) > 25: c = 1.0
        self.tune[key] = c
        return c

    def _load(self, path):
        if path not in self.cache:
            x, sr = sf.read(os.path.join(PIANO_DIR, path), dtype='float64', always_2d=True)
            self.cache[path] = (x, sr)
        return self.cache[path]

    def region(self, n, vel127):
        best = None
        for r in self.regions:
            if int(r['lokey']) <= n <= int(r['hikey']) and int(r.get('lovel', 0)) <= vel127 <= int(r.get('hivel', 127)):
                best = r
        return best

    def note(self, n, v, dur, rel=0.45):
        """v 0..1. returns stereo array (dur + release)"""
        vel127 = int(np.clip(round(v * 127), 1, 127))
        r = self.region(n, vel127)
        x, sr = self._load(r['sample'])
        key = (r['sample'], n)
        if key not in self.note_cache:
            ratio = 2 ** ((n - int(r['pitch_keycenter'])) / 12) * sr / SR * self._tuning(r)
            self.note_cache[key] = resample_ratio(x, ratio)
        y = self.note_cache[key]
        L = int((dur + rel) * SR)
        if len(y) < L:
            y = np.vstack([y, np.zeros((L - len(y), 2))])
        y = y[:L].copy()
        g = int(dur * SR)
        env = np.ones(L)
        env[g:] = np.exp(-np.arange(L - g) / (rel * SR / 5.5))
        # velocity: within-layer gain curve (layers already differ in timbre)
        gain = (0.18 + 0.82 * v ** 1.6)
        return fade(y * env[:, None] * gain, 0.0005, 0.02)


# ------------------------------------------------------------------ drums
class Drums:
    def __init__(self):
        self.s = {}

    def load(self, name, paths, gain=1.0):
        xs = []
        for p in paths:
            x, sr = sf.read(p, dtype='float64', always_2d=True)
            if sr != SR:
                x = resample_ratio(x, sr / SR)
            # align onset: first sample over -40 dB of peak
            pk = np.abs(x).max()
            i = np.argmax(np.abs(x).max(1) > pk * 0.01)
            x = x[max(0, i - 8):]
            xs.append(fade(x * gain, 0.0001, 0.01))
        self.s[name] = xs

    def hit(self, buf, name, t, v, pitch=0.0, pan=0.0, layer=None, rng=None, cut=None, gain=1.0):
        xs = self.s[name]
        if layer is None:
            layer = min(len(xs) - 1, int(v * len(xs) * 0.999)) if len(xs) > 1 else 0
        x = xs[layer]
        if pitch != 0.0:
            x = resample_ratio(x, 2 ** (pitch / 12))
        if cut is not None:
            L = min(len(x), int(cut * SR))
            x = x[:L].copy(); x = fade(x, 0, min(0.03, cut * 0.5))
        lg, rg = pan_gains(pan)
        amp = (v ** 1.5) * gain
        y = x * amp * np.array([lg, rg]) * np.sqrt(2)
        add_at(buf, y, int(round(t * SR)))


# ------------------------------------------------------------------ brand FM electric piano (audio.js rhodes(), done per-sample)
@nb.njit(cache=True)
def _fm_ep(n_samp, f, vel, gate, seed_phase, drift):
    y = np.zeros(n_samp)
    pc = seed_phase; pm = seed_phase * 0.37; pt = 0.0
    for i in range(n_samp):
        t = i / SR
        # modulation index falls over time (tc 0.5 s), tine index falls fast (tc 22 ms)
        mi = (0.16 + (0.8 + 1.7 * vel - 0.16) * np.exp(-t / 0.5))
        ti = 1.3 * vel * np.exp(-t / 0.022)
        fm = f * (1.0 + drift)
        m = np.sin(2 * np.pi * pm) * mi + np.sin(2 * np.pi * pt) * ti * 0.35
        y[i] = np.sin(2 * np.pi * pc + m)
        pc += fm / SR; pm += fm / SR; pt += fm * 7.01 / SR
        if pc > 1e6: pc -= 1e6
    return y


def fm_ep(note, rng):
    f = mtof(note['n']); v = note['v']; dur = note['d']
    rel = 0.35
    N = int((dur + rel + 0.05) * SR)
    y = _fm_ep(N, f, v, int(dur * SR), rng.uniform(0, 1), rng.normal(0, 0.0006))
    t = np.arange(N) / SR
    # amp: 5 ms attack, decay toward 0.3 with tc 0.7, key-scaled long decay, release tc 0.1
    pk = 0.3 + 0.7 * v
    env = np.minimum(t / 0.005, 1) * (0.3 + 0.7 * np.exp(-t / 0.7)) * np.exp(-t / (4.5 * (261.6 / f) ** 0.35))
    g = int(dur * SR)
    if g < N:
        env[g:] *= np.exp(-(t[g:] - t[g]) / 0.1)
    # pickup: gentle asymmetric bark, more with velocity
    yy = y * env * pk
    yy = np.tanh(yy * (1.2 + 1.6 * v) + 0.08) - np.tanh(0.08)
    return fade(yy, 0.0005, 0.01)


# ------------------------------------------------------------------ continuous mono voices (bass, lead)
def glide_curve(notes, total, glide=0.06, default=None):
    """per-sample midi pitch for a mono line. a note that starts while the previous still sounds glides into it."""
    pitch = np.full(total, np.nan)
    notes = sorted(notes, key=lambda x: x['t'])
    for k, nt in enumerate(notes):
        a = int(nt['t'] * SR)
        b = int((nt['t'] + nt['d']) * SR) + int(0.6 * SR)
        nxt = int(notes[k + 1]['t'] * SR) if k + 1 < len(notes) else total
        b = min(b, nxt, total)
        pitch[a:b] = nt['n']
        gl = nt.get('glide', None)
        if k > 0 and gl:
            prev = notes[k - 1]
            if prev['t'] + prev['d'] >= nt['t'] - 0.005:
                g = int(gl * SR)
                seg = np.arange(min(g, b - a))
                w = 1 - (1 - seg / max(1, g)) ** 2
                pitch[a:a + len(seg)] = prev['n'] + (nt['n'] - prev['n']) * w
        if nt.get('bend'):  # bend into note from below (semitones, time)
            bs, bt = nt['bend']
            g = int(bt * SR); seg = np.arange(min(g, b - a))
            pitch[a:a + len(seg)] += -bs * (1 - seg / max(1, g)) ** 2
    # fill gaps with last value (oscillator keeps running quietly)
    last = default if default is not None else (notes[0]['n'] if notes else 60)
    for i in range(total):
        if np.isnan(pitch[i]): pitch[i] = last
        else: last = pitch[i]
    return pitch


def amp_curve(notes, total, a=0.004, d=0.3, s=0.7, r=0.08):
    """mono-synth amplitude: legato notes (glide) continue without re-attack; overlaps take the max; smoothed."""
    env = np.zeros(total)
    notes = sorted(notes, key=lambda x: x['t'])
    for k, nt in enumerate(notes):
        A = nt.get('a', a); D = nt.get('dd', d); S = nt.get('s', s); R = nt.get('r', r)
        st = int(nt['t'] * SR); g = max(1, int(nt['d'] * SR))
        n = g + int(R * SR * 6)
        legato = k > 0 and nt.get('glide') and notes[k - 1]['t'] + notes[k - 1]['d'] >= nt['t'] - 0.005
        if legato:
            e = np.concatenate([np.full(g, S * nt['v']), S * nt['v'] * np.exp(-np.arange(n - g) / (R * SR / 6.9))])
        else:
            e = adsr(n, A, D, S, R, g) * nt['v']
        b = min(total, st + n)
        env[st:b] = np.maximum(env[st:b], e[:b - st])
    c = np.exp(-1 / (0.004 * SR))
    return signal.lfilter([1 - c], [1, -c], env)


def bass808(notes, total, rng):
    """808: sine with pitch-drop transient, gentle saturation for small-speaker harmonics, glides."""
    pitch = glide_curve(notes, total)
    f = mtof(pitch)
    # transient pitch drop at each (non-legato) note start
    kick = np.zeros(total)
    for k, nt in enumerate(sorted(notes, key=lambda x: x['t'])):
        if nt.get('glide'): continue
        a = int(nt['t'] * SR); L = min(total - a, int(0.06 * SR))
        if L > 0:
            kick[a:a + L] += np.exp(-np.arange(L) / (0.012 * SR)) * 0.9
    f = f * 2 ** (kick * 1.0)
    ph = np.cumsum(f) / SR
    y = np.sin(TWO_PI * ph)
    env = np.zeros(total)
    ns = sorted(notes, key=lambda x: x['t'])
    for k, nt in enumerate(ns):
        st = int(nt['t'] * SR); g = int(nt['d'] * SR)
        nxt = int(ns[k + 1]['t'] * SR) if k + 1 < len(ns) else total
        n = min(g + int(0.25 * SR), total - st)
        t = np.arange(n) / SR
        e = np.minimum(t / 0.0025, 1) * (0.62 + 0.38 * np.exp(-t / 0.35)) * np.exp(-t / nt.get('decay', 3.0))
        if g < n: e[g:] *= np.exp(-(t[g:] - t[g]) / 0.045)
        e *= nt['v']
        if nt.get('glide'):
            # continue level from previous (no click)
            prev = env[st - 1] if st > 0 else 0
            e[:int(0.01 * SR)] = np.maximum(e[:int(0.01 * SR)], prev)
        end = min(st + n, total)
        env[st:end] = e[:end - st]
        # hard stop of earlier tail is implicit by assignment; smooth 3 ms around st
    # smooth env to avoid steps
    env = signal.lfilter([1 - np.exp(-1 / (0.0015 * SR))], [1, -np.exp(-1 / (0.0015 * SR))], env)
    out = y * env
    # harmonics: soft saturation (2nd + 3rd), keeps fundamental dominant
    sat = np.tanh(out * 2.2 + 0.15 * out ** 2) / np.tanh(2.2)
    out = 0.65 * out + 0.35 * sat
    return out


def lead_synth(notes, total, rng, cyc_vib=None):
    """GTA-ish analog lead: 2 detuned saws + sub pulse, ladder LP with env, glide, delayed vibrato, drift."""
    pitch = glide_curve(notes, total)
    ns = sorted(notes, key=lambda x: x['t'])
    # delayed vibrato per note
    vib = np.zeros(total)
    for k, nt in enumerate(ns):
        st = int(nt['t'] * SR); g = int((nt['d'] + 0.15) * SR)
        nxt = int(ns[k + 1]['t'] * SR) if k + 1 < len(ns) else total
        n = min(g, nxt - st, total - st)
        if n <= 0: continue
        t = np.arange(n) / SR
        depth = nt.get('vib', 0.16) * np.clip((t - 0.22) / 0.35, 0, 1)
        vib[st:st + n] = depth * np.sin(TWO_PI * 5.3 * t + rng.uniform(0, 1))
    drift = signal.lfilter([0.0005], [1, -0.9995], rng.standard_normal(total)) * 0.6
    p = pitch + vib + drift
    f = mtof(p)
    s1 = osc_saw(f * 2 ** (6 / 1200), rng.uniform())
    s2 = osc_saw(f * 2 ** (-6 / 1200), rng.uniform())
    body = osc_pulse(f, np.full(total, 0.32), rng.uniform())
    x = 0.5 * s1 + 0.5 * s2 + 0.22 * body
    env = amp_curve(ns, total, a=0.012, d=0.5, s=0.82, r=0.14)
    # filter env per note (re-triggered when not legato)
    fenv = np.zeros(total)
    for k, nt in enumerate(ns):
        st = int(nt['t'] * SR)
        n = min(int(1.2 * SR), total - st)
        if nt.get('glide'): continue
        t = np.arange(n) / SR
        fenv[st:st + n] = np.maximum(fenv[st:st + n], np.exp(-t / 0.28) * (0.4 + 0.6 * nt['v']))
    base = 900 + 1700 * env
    fc = base * 2 ** (1.6 * fenv) * (mtof(p) / 440) ** 0.35
    y = ladder(x * 0.5, fc, 0.28, 1.4)
    return y * env * 1.6


@nb.njit(cache=True)
def _ks(n, period, damp, bright, pick, seed):
    """Karplus-Strong with fractional delay (allpass), loss filter, pick-shaped excitation."""
    y = np.zeros(n)
    N = int(period) + 4
    buf = np.zeros(N)
    # excitation: noise burst filtered by pick brightness, with pick-position comb
    np.random.seed(seed)
    P = int(period)
    exc = np.zeros(P)
    s = 0.0
    for i in range(P):
        v = np.random.uniform(-1, 1)
        s = s + bright * (v - s)
        exc[i] = s
    # pick position comb
    pp = int(P * pick)
    exc2 = np.zeros(P)
    for i in range(P):
        exc2[i] = exc[i] - (exc[i - pp] if i - pp >= 0 else 0.0)
    for i in range(P):
        buf[i] = exc2[i]
    frac = period - int(period)
    a_ap = (1 - frac) / (1 + frac)
    ap_x1 = 0.0; ap_y1 = 0.0
    w = P
    prev = 0.0
    r = 0
    for i in range(n):
        rd = w - P
        if rd < 0: rd += N
        v = buf[rd]
        # loss filter (two-point average weighted) + gain
        lv = damp * ((1 - 0.42) * v + 0.42 * prev)
        prev = v
        # fractional delay allpass
        o = a_ap * lv + ap_x1 - a_ap * ap_y1
        ap_x1 = lv; ap_y1 = o
        buf[w] = o
        w += 1
        if w >= N: w = 0
        y[i] = v
    return y


@nb.njit(cache=True)
def _ks_mod(n, delay, damp, bright, pick, seed):
    """Karplus-Strong with a per-sample delay length (vibrato, bends): cubic Lagrange read, 2-point loss."""
    np.random.seed(seed)
    N = 8192
    buf = np.zeros(N)
    P0 = int(delay[0])
    s = 0.0
    exc = np.zeros(P0 + 2)
    for i in range(P0 + 2):
        v = np.random.uniform(-1, 1)
        # pick: half-sine pulse + filtered noise
        pulse = np.sin(np.pi * min(1.0, i / max(1.0, P0 * 0.18))) if i < P0 * 0.18 else 0.0
        s = s + bright * (v - s)
        exc[i] = 0.55 * s + 0.8 * pulse
    pp = max(1, int(P0 * pick))
    for i in range(P0):
        buf[i] = exc[i] - (exc[i - pp] if i >= pp else 0.0)
    w = P0
    prev = 0.0
    y = np.zeros(n)
    for i in range(n):
        d = delay[i]
        r = w - d
        while r < 0: r += N
        i1 = int(r); fr = r - i1
        i0 = (i1 - 1) % N; i2 = (i1 + 1) % N; i3 = (i1 + 2) % N
        x0 = buf[i0]; x1 = buf[i1 % N]; x2 = buf[i2]; x3 = buf[i3]
        # cubic Lagrange
        c0 = -fr * (fr - 1) * (fr - 2) / 6.0
        c1 = (fr + 1) * (fr - 1) * (fr - 2) / 2.0
        c2 = -(fr + 1) * fr * (fr - 2) / 2.0
        c3 = (fr + 1) * fr * (fr - 1) / 6.0
        v = c0 * x0 + c1 * x1 + c2 * x2 + c3 * x3
        lv = damp * (0.58 * v + 0.42 * prev)
        prev = v
        buf[w] = lv
        w += 1
        if w >= N: w = 0
        y[i] = v
    return y


def ks_guitar(note, rng):
    f = mtof(note['n']); v = note['v']; dur = note['d']
    rel = 0.16
    N = int((dur + rel + 0.05) * SR)
    t = np.arange(N) / SR
    cents = np.zeros(N)
    # pitch settle: a hard pluck starts a touch sharp
    cents += (4 + 6 * v) * np.exp(-t / 0.045)
    # finger vibrato on longer notes (fades in after ~0.3 s)
    if dur > 0.5:
        depth = note.get('vib', 14.0) * np.clip((t - 0.3) / 0.4, 0, 1)
        cents += depth * np.sin(TWO_PI * rng.uniform(4.6, 5.4) * t + rng.uniform(0, 1))
    # bend into the note (semitones, seconds)
    if note.get('bend'):
        bs, bt = note['bend']
        cents += -100 * bs * np.clip(1 - t / bt, 0, 1) ** 2
    ff = f * 2 ** (cents / 1200)
    delay = SR / ff - 0.42
    damp = 0.9988 - 0.0005 * (f / 220)
    y = _ks_mod(N, delay, damp, 0.22 + 0.4 * v, 0.14 + rng.uniform(-0.02, 0.02), int(rng.integers(1, 1 << 30)))
    env = np.ones(N)
    g = int(dur * SR)
    env[g:] = np.exp(-(t[g:] - t[g]) / 0.045)
    y = y * env
    # bridge/middle pickup position comb, then body
    pd = int(SR / f * 0.21)
    y = y - 0.65 * np.concatenate([np.zeros(pd), y[:-pd]])
    y = eq(y, [('hp', 75, 0.7, 0), ('peak', 190, 1.0, 2.0), ('peak', 2300, 0.9, 2.5), ('lp', 5800, 0.7, 0)])
    return fade(y * (0.35 + 0.65 * v), 0.0005, 0.01)


def amp_tremolo_spring(x, rate_hz_cycles_total, depth=0.45, drive=2.2):
    """Fender-ish clean amp: preamp sat, tone stack, bias tremolo (loop-periodic), cab."""
    y = np.tanh(drive * x) / np.tanh(drive)
    y = eq(y, [('ls', 120, 0.7, -2), ('peak', 500, 0.8, -3.5), ('hs', 2200, 0.7, 3.0)])
    n = len(y)
    trem = 1 - depth * 0.5 * (1 + np.sin(TWO_PI * rate_hz_cycles_total * np.arange(n) / n))
    y = y * trem
    # cab: 1x12 rolloff
    y = eq(y, [('hp', 90, 0.7, 0), ('peak', 110, 1.2, 2), ('lp', 4800, 0.9, 0), ('peak', 3000, 2.0, -2)])
    return y


# ------------------------------------------------------------------ pad (Juno-ish)
def pad_chord(notes, t0, dur, total_len_samples, rng, bright=0.5, att=0.45, rel=1.2):
    N = int((dur + rel) * SR)
    t = np.arange(N) / SR
    acc = np.zeros(N)
    for n in notes:
        f0 = mtof(n)
        for k, det in enumerate([-7, 0, 7]):
            f = np.full(N, f0 * 2 ** ((det + rng.normal(0, 1.5)) / 1200))
            acc += osc_saw(f, rng.uniform()) * (0.8 if det else 1.0)
        acc += 0.35 * osc_pulse(np.full(N, f0 * 0.5), np.full(N, 0.5), rng.uniform())
    g = int(dur * SR)
    env = adsr(N, att, 0.8, 0.85, rel, g)
    fc = 500 + 2200 * bright * (0.4 + 0.6 * np.minimum(t / (att * 2.5), 1)) * np.exp(-np.maximum(t - dur, 0) / rel)
    y = svf(acc * env / (len(notes) * 2.5), fc, 0.15, 0)
    return y


# ------------------------------------------------------------------ brand water drop (audio.js blink)
def water_drop(n, v=1.0):
    f = mtof(n)
    N = int(0.9 * SR)
    t = np.arange(N) / SR
    fr = f * (0.7 + 0.3 * np.minimum(t / 0.028, 1) ** 0.6)
    ph = np.cumsum(fr) / SR
    o = np.sin(TWO_PI * ph) * np.exp(-t / 0.17)
    o2 = np.sin(TWO_PI * np.cumsum(fr * 2.01) / SR) * np.exp(-t / 0.05) * 0.17
    y = (o + o2) * np.minimum(t / 0.001, 1)
    return fade(y * v, 0.0002, 0.05)


# ------------------------------------------------------------------ textures
def surf(n, waves, seed=11):
    """loop-periodic ocean: pink-ish noise, per-wave swell + crash + wash. waves = integer count over n."""
    x = periodic_noise(n, seed, color=-3.0)
    x2 = periodic_noise(n, seed + 1, color=-6.0)
    ph = (np.arange(n) * waves / n) % 1.0
    # wave shape: slow build, crash at 0.55, long wash
    def shape(p):
        build = np.clip(p / 0.55, 0, 1) ** 2.2
        wash = np.exp(-np.clip(p - 0.55, 0, None) / 0.18)
        return np.where(p < 0.55, build * 0.55, 0.55 + 0.45 * wash) * (0.25 + 0.75 * np.where(p < 0.55, build, wash))
    e = shape(ph)
    # second, offset set of waves (stereo + irregularity)
    ph2 = (ph + 0.43) % 1.0
    e2 = shape(ph2)
    low = lp(x2, 400, 2) * (0.35 + 0.65 * e)[:, None]
    hi = bp(x, 700, 5500, 2)
    hi = hi * np.stack([e ** 1.5, e2 ** 1.5], 1)
    y = low * 0.8 + hi * 0.45
    return y


def reverse_cymbal(dur, seed=5):
    N = int(dur * SR)
    rng = np.random.default_rng(seed)
    x = rng.standard_normal((N, 2))
    x = hp(x, 3000, 2)
    x = eq(x, [('peak', 7000, 1.0, 4), ('peak', 11000, 1.5, 3)])
    t = np.arange(N) / N
    env = t ** 3.2
    y = x * env[:, None]
    return fade(y / (np.abs(y).max() + 1e-9), 0.01, 0.004)


def riser(dur, f0=300, f1=6000, seed=6):
    N = int(dur * SR)
    rng = np.random.default_rng(seed)
    x = rng.standard_normal(N)
    t = np.arange(N) / N
    fc = f0 * (f1 / f0) ** (t ** 1.5)
    y = svf(x, fc, 0.55, 1)
    env = t ** 2
    s = np.stack([y, np.roll(y, 37)], 1) * env[:, None]
    return fade(s / (np.abs(s).max() + 1e-9), 0.01, 0.003)
