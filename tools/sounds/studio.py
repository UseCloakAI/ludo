"""The studio Ludo's interface sounds are made in: struck bars and glass (modal synthesis, no oscillators
running free), skins, recorded foley, moving air, and the desk they're mixed on. Everything is stereo float at 48 kHz."""
import os, subprocess
import numpy as np
from scipy.signal import butter, sosfilt, fftconvolve, resample_poly

SR = 48000
HERE = os.path.dirname(os.path.abspath(__file__))
SFX = os.path.join(HERE, '..', '..', 'titles', 'vela-keys', 'lowtide', 'media', 'sfx')
NAMES = {n: i for i, n in enumerate(['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'])}
rng = np.random.default_rng(7)                       # one seed: the same sounds every build
db = lambda v: 10 ** (v / 20)
secs = lambda t: int(round(t * SR))


def note(n):
    return 440 * 2 ** ((NAMES[n[:-1]] + 12 * (int(n[-1]) + 1) - 69) / 12)


def filt(x, kind, f, order=2):
    return sosfilt(butter(order, np.clip(np.asarray(f, float) / (SR / 2), 1e-4, .99), kind, output='sos'), x, axis=0)


def pulse(ms):
    """A mallet's push: longer contact, softer head, fewer highs."""
    n = max(2, secs(ms / 1000)); p = np.sin(np.pi * (np.arange(n) + .5) / n) ** 2
    return p / p.sum()


def strike(f, modes, dur, contact, cents=1.8, pos=0.0):
    """Hit something and let it ring. modes = (ratio, level, seconds to fall 60 dB). Each mode is a pair a couple of
    cents apart, leaning left and right: together at the strike, drifting apart as it rings, like two microphones."""
    t = np.arange(secs(dur)) / SR; out = np.zeros((len(t), 2))
    for i, (r, a, t60) in enumerate(modes):
        hz = f * r * (1 + rng.normal(0, .0004))
        if hz > 17000: continue
        a = a * (1 - pos * .5 * abs(np.sin(i * 1.7)))      # where it's hit changes which modes speak
        env = a * np.exp(-6.91 * t / t60)
        spread = cents / 1731 * (1 if i % 2 else -1)
        l, q = np.sin(2 * np.pi * hz * (1 - spread) * t), np.sin(2 * np.pi * hz * (1 + spread) * t)
        lean = min(.42, .18 + .08 * i)
        out[:, 0] += env * (l * (.5 + lean) + q * (.5 - lean)); out[:, 1] += env * (q * (.5 + lean) + l * (.5 - lean))
    return fftconvolve(out, pulse(contact)[:, None], axes=0)[:len(t)]


def bar(f, ring=.35, contact=.8, pos=0.0):
    """A rosewood bar over a tube: the tube takes a moment to answer, so the note blooms after the knock."""
    m = [(1, .72, ring), (2.0, .055, ring * .7), (3.93, .26, ring * .34), (6.1, .05, ring * .2), (9.4, .10, ring * .13)]
    x = strike(f, m, ring * 1.1 + .03, contact * .55, 1.6, pos)
    t = np.arange(len(x)) / SR
    return x + strike(f, [(1, .45, ring * 1.15)], ring * 1.1 + .03, contact, 2.6) * (1 - np.exp(-t / .014))[:, None]


def glass(f, ring=.9, contact=.5, pos=0.0):
    """A small struck glass bowl: clean, with a quiet halo that's gone before the note is."""
    m = [(1, .80, ring), (2.003, .16, ring * .62), (2.74, .07, ring * .34), (4.07, .055, ring * .24), (5.42, .035, ring * .15), (8.2, .012, ring * .08)]
    return strike(f, m, ring * 1.1 + .03, contact * .6, 2.4, pos)


def wood(f, ring=.055, contact=.6, pos=0.0):
    """A knuckle of hardwood: pitched, but over before it's a note."""
    return strike(f, [(1, .8, ring), (2.62, .34, ring * .6), (4.35, .16, ring * .42), (6.9, .07, ring * .3)], ring * 1.3 + .01, contact * .6, 3, pos)


def skin(f, ring=.16, contact=3.0):
    """A felt-covered skin for weight. The harmonics carry it on speakers with no bass."""
    n = secs(ring * 1.3 + .02); t = np.arange(n) / SR
    ph = 2 * np.pi * np.cumsum(f * (1 + .10 * np.exp(-t / .011))) / SR; x = np.zeros(n)
    for r, a, k in [(1, 1, 1), (1.59, .42, .55), (2.14, .30, .42), (2.65, .16, .3), (3.5, .08, .22)]:
        x += a * np.sin(ph * r) * np.exp(-6.91 * t / (ring * k))
    x = fftconvolve(x, pulse(contact))[:n]
    return np.repeat(drive(x[:, None], 1.6), 2, 1)


_tape = {}
def tape(name):
    if name not in _tape:
        raw = subprocess.run(['ffmpeg', '-v', 'error', '-i', os.path.join(SFX, name + '.mp3'), '-ac', '1', '-ar', str(SR), '-f', 'f32le', '-'], capture_output=True, check=True).stdout
        x = np.frombuffer(raw, np.float32).astype(float); _tape[name] = x / abs(x).max()
    return _tape[name]


def varispeed(x, rate):
    up = resample_poly(x, 4, 1); at = np.arange(0, len(x) - 1, rate) * 4
    return np.interp(at, np.arange(len(up)), up)


def foley(name, at, dur, rate=1.0, lo=120, hi=9000, fall=.35, wide=.12):
    """A cut from a recording: `at` seconds in, `dur` long at that speed, falling away over the last `fall` of it."""
    x = varispeed(tape(name)[secs(at):secs(at + dur * rate) + 8], rate)[:secs(dur)]
    n = len(x); f = min(48, n // 4); x[:f] *= np.sin(np.linspace(0, np.pi / 2, f)) ** 2
    k = max(8, int(n * fall)); x[-k:] *= np.cos(np.linspace(0, np.pi / 2, k)) ** 2
    x = filt(filt(x, 'high', lo), 'low', hi); x /= abs(x).max() + 1e-9
    d = max(1, secs(wide / 1000)); y = np.zeros((n + d, 2)); y[:n, 0] = x; y[d:, 1] = x * .96    # the far ear, a hair later
    return y


def air(name, at, dur, f0, f1, peak=.4, q=1.1, rate=1.0, across=0.0):
    """Moving air, from real cloth and paper rather than hiss: a different stretch in each ear, a band that travels,
    and `across` (-1..1) for which way it passes."""
    n = secs(dur); src = tape(name); t = np.linspace(0, 1, n); out = np.zeros((n, 2))
    env = np.where(t < peak, np.sin(np.pi / 2 * t / peak) ** 2, np.cos(np.pi / 2 * (t - peak) / (1 - peak)) ** 2.4)
    fc = f0 * (f1 / f0) ** (t ** .8); g = 2 * np.sin(np.pi * np.minimum(fc, 9000) / SR); damp = 1 / q
    for c in (0, 1):
        s = secs(at) + c * secs(.037); x = varispeed(src[s:s + int(n * rate) + 16], rate)[:n]; x = np.pad(x, (0, n - len(x)))
        e = np.sqrt(np.convolve(x ** 2, np.ones(960) / 960, 'same')) + .004; x = x / e        # evens out the handling
        lowp = band = 0.0; y = np.empty(n)
        for i in range(n):                                                                  # a state-variable band-pass that can move
            lowp += g[i] * band; high = x[i] - lowp - damp * band; band += g[i] * high; y[i] = band
        out[:, c] = y * env
    move = across * (t * 2 - 1) * .7
    out[:, 0] *= np.sqrt(np.clip((1 - move) / 2, 0, 1)) * 1.414; out[:, 1] *= np.sqrt(np.clip((1 + move) / 2, 0, 1)) * 1.414
    return out / (abs(out).max() + 1e-9)


def drive(x, amount):
    """Tape: rounds the peaks and glues the layers, 4x oversampled so it adds warmth and no grit."""
    up = resample_poly(x, 4, 1, axis=0); return resample_poly(np.tanh(up * amount) / np.tanh(amount), 1, 4, axis=0)[:len(x)]


class Mix:
    def __init__(self, dur): self.b = np.zeros((secs(dur), 2))

    def add(self, x, at=0.0, level=0.0, pan=0.0):
        """Pan is loudness and a fraction of a millisecond, the two things ears use."""
        l, r = np.cos((pan + 1) * np.pi / 4) * 1.414, np.sin((pan + 1) * np.pi / 4) * 1.414
        for c, g, late in ((0, l, max(0, pan)), (1, r, max(0, -pan))):
            i = secs(at) + int(late * 12); y = x[:, c] * g * db(level); n = min(len(y), len(self.b) - i)
            if n > 0: self.b[i:i + n, c] += y[:n]
        return self

    def master(self, warm=.7, top=11000, low=55):
        x = self.b / (abs(self.b).max() + 1e-9)
        x = drive(x * .9, warm); x = filt(filt(x, 'high', low), 'low', top, 1)
        n = min(len(x), secs(.03)); x[-n:] *= np.cos(np.linspace(0, np.pi / 2, n))[:, None] ** 2
        e = np.sqrt((x ** 2).sum(1)); last = np.where(e > e.max() * db(-60))[0][-1]                   # nothing kept past hearing
        x = x[:min(len(x), last + secs(.012))]; k = min(len(x), secs(.010)); x[-k:] *= np.cos(np.linspace(0, np.pi / 2, k))[:, None] ** 2
        return x / abs(x).max()


def loudness(x, win=.125):
    """Loudest eighth of a second, K-weighted (BS.1770's filter), in dB."""
    from scipy.signal import lfilter
    y = lfilter([1.53512485958697, -2.69169618940638, 1.19839281085285], [1, -1.69065929318241, .73248077421585], x, axis=0)
    y = (lfilter([1, -2, 1], [1, -1.99004745483398, .99007225036621], y, axis=0) ** 2).sum(1)
    n = secs(win); c = np.cumsum(np.r_[0, y, np.zeros(n)]); return -.691 + 10 * np.log10((c[n:] - c[:-n]).max() / n + 1e-12)
