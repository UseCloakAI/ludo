"""LOWTIDE - loading theme ("Slack Water"). D minor, 90 bpm, 24 bars = one 64.000 s seamless loop.

Form (bars):  1-4 intro (band heard through a closing/opening filter, guitar states the hook)
              5-12 hook (x2)  13-20 B (line cliche: D C# C B Bb G E A)  21-24 hook, filter-drop back into bar 1
Writes stems to out/stems.npz (one loop each, with tails) for mix.py.
"""
import numpy as np, sys, time
from instruments import *
from fs_render import render as fs_render

BPM = 90.0
BEAT = 60.0 / BPM
S16 = BEAT / 4
BAR = 4 * BEAT
BARS = 24
L = int(round(BARS * BAR * SR))          # 3,072,000 samples = 64.000 s
TAIL = int(8 * SR)
N1 = L + TAIL                             # one-loop render length (tails spill into the next copy)
RNG = np.random.default_rng(20261201)

D2, Bb1, G1, A1 = 38, 34, 31, 33


def T(bar, pos, swing=0.56):
    """bar 1-based, pos in 16ths (may exceed 16 / be fractional). odd 16ths are swung."""
    bar = bar + int(pos // 16); pos = pos % 16
    i = int(np.floor(pos + 1e-9)); fr = pos - i
    t = i * S16 + (2 * (swing - 0.5) * S16 if i % 2 == 1 else 0.0)
    nxt = (i + 1) * S16 + (2 * (swing - 0.5) * S16 if (i + 1) % 2 == 1 else 0.0)
    return (bar - 1) * BAR + t + fr * (nxt - t)


def note(bar, pos, dur, n, v, swing=0.56, jit_ms=0.0, vj=0.0, **kw):
    t0 = T(bar, pos, swing); t1 = T(bar, pos + dur, swing)
    if jit_ms: t0 += RNG.normal(0, jit_ms / 1000)
    vv = float(np.clip(v * (1 + RNG.normal(0, vj)) if vj else v, 0.02, 1.0))
    d = dict(t=t0, d=max(0.02, t1 - t0), n=n, v=vv); d.update(kw)
    return d


# ------------------------------------------------------------------ harmony
HOOK = ['Dm9', 'Bbmaj9', 'Gm9', 'A7b9']
BSEC = ['D', 'C#', 'C', 'B', 'Bb', 'Gm9', 'Em7b5', 'A7b9']
CH = HOOK * 3 + BSEC + HOOK               # bar k -> CH[k-1]
ROOT = {'Dm9': 38, 'Bbmaj9': 34, 'Gm9': 31, 'A7b9': 33, 'D': 38, 'C#': 37, 'C': 36, 'B': 35, 'Bb': 34, 'Em7b5': 40}
EPV = {'Dm9': [53, 57, 60, 64], 'Bbmaj9': [53, 57, 60, 62], 'Gm9': [53, 57, 58, 62], 'A7b9': [55, 58, 61, 64],
       'D': [53, 57, 62, 64], 'C#': [53, 57, 62, 64], 'C': [53, 57, 62, 64], 'B': [53, 57, 62, 64], 'Bb': [53, 57, 62, 64],
       'Em7b5': [55, 58, 62, 64]}
SEC = {}
for b in range(1, 25):
    SEC[b] = 'intro' if b <= 4 else 'A1' if b <= 8 else 'A2' if b <= 12 else 'B1' if b <= 16 else 'B2' if b <= 20 else 'A3'

# ------------------------------------------------------------------ melodies (pos, dur, note) in 16ths
HOOK_MEL = [
    [(2, 2, 69), (4, 3, 74), (7, 1, 76), (8, 6, 77), (14, 1, 76), (15, 1, 74)],
    [(0, 10, 69)],
    [(2, 2, 70), (4, 3, 74), (7, 1, 77), (8, 4, 81), (12, 2, 79), (14, 2, 77)],
    [(0, 4, 76), (4, 2, 74), (6, 4, 73), (10, 2, 70), (12, 4, 69)],
]
HOOK_MEL_V2 = HOOK_MEL[:2] + [
    [(2, 2, 70), (4, 3, 74), (7, 1, 77), (8, 2, 81), (10, 2, 82), (12, 2, 81), (14, 2, 79)],
    [(0, 3, 76), (3, 1, 77), (4, 2, 76), (6, 2, 74), (8, 8, 73)],
]
B_MEL = [
    [(2, 2, 65), (4, 3, 69), (7, 1, 74), (8, 14, 76)],
    [(10, 2, 74), (12, 4, 73)],
    [(2, 2, 65), (4, 3, 69), (7, 1, 72), (8, 8, 76)],
    [(0, 4, 74), (4, 4, 77), (8, 12, 81)],
    [(4, 2, 79), (6, 2, 77), (8, 8, 76)],
    [(2, 2, 74), (4, 3, 77), (7, 1, 79), (8, 6, 77), (14, 2, 76)],
    [(0, 6, 79), (6, 2, 77), (8, 4, 76), (12, 4, 74)],
    [(0, 6, 73), (6, 2, 76), (8, 4, 79), (12, 2, 77), (14, 2, 76)],
]


def mel_notes(bars_start, phrase, v=0.8, swing=0.55, jit=4, octave=0, accent=None, legato=True):
    out = []
    for k, bar_notes in enumerate(phrase):
        for (p, d, n) in bar_notes:
            vel = v * (1.0 if accent is None else accent(p))
            out.append(note(bars_start + k, p, d, n + 12 * octave, vel, swing=swing, jit_ms=jit, vj=0.05))
    out.sort(key=lambda x: x['t'])
    # legato glide flags where notes touch
    for a, b in zip(out[:-1], out[1:]):
        if legato and a['t'] + a['d'] >= b['t'] - 0.03:
            b['glide'] = 0.055 if abs(b['n'] - a['n']) <= 5 else 0.08
            a['d'] = b['t'] - a['t'] + 0.02
    return out


def accent_fn(p):
    return 1.0 if p in (0, 8) else 0.92 if p % 4 == 0 else 0.85


# ------------------------------------------------------------------ parts
def part_lead():
    ns = []
    ns += mel_notes(5, HOOK_MEL, 0.85, accent=accent_fn)
    ns += mel_notes(9, HOOK_MEL_V2, 0.88, accent=accent_fn)
    ns += mel_notes(17, B_MEL[4:], 0.8, accent=accent_fn)
    ns += mel_notes(21, HOOK_MEL, 0.92, accent=accent_fn)
    for x in ns:
        x['vib'] = 0.18 if x['d'] > 0.45 else 0.0
        b = int(x['t'] // BAR) + 1; p = round((x['t'] - (b - 1) * BAR) / S16)
        if not x.get('glide') and x['d'] > 0.12:
            x['bend'] = (0.6, 0.07)          # small scoop into detached notes
        if x['n'] in (81, 82) and x['d'] > 0.3:
            x['bend'] = (1.0, 0.11)          # lean up into the peak
    return ns


def part_guitar():
    ns = []
    teaser = mel_notes(1, HOOK_MEL, 0.78, swing=0.53, jit=9, octave=-1, legato=False)
    for x in teaser:
        if x['n'] == 65 and x['d'] > 0.5: x['bend'] = (2.0, 0.16)     # bend up into the long F
        if x['n'] == 69 and x['d'] > 1.0: x['vib'] = 18.0
        if x['n'] == 57 and x['d'] > 0.6: x['bend'] = (1.0, 0.12)     # slide into the closing A
    ns += teaser
    ns += mel_notes(13, B_MEL[:4], 0.8, swing=0.53, jit=9, legato=False)
    # answers in hook 2 (gaps after bar 10 beat 3): a falling D-A figure, guitar's own voice
    for (bar, p, d, n, v) in [(10, 11, 1, 74, 0.6), (10, 12, 2, 72, 0.55), (10, 14, 2, 69, 0.6),
                              (22, 11, 1, 74, 0.55), (22, 12, 2, 72, 0.5), (22, 14, 2, 69, 0.55)]:
        ns.append(note(bar, p, d, n, v, swing=0.53, jit_ms=8, vj=0.06))
    # A3: low doubling of the hook (an octave under), soft
    ns += mel_notes(21, HOOK_MEL, 0.5, swing=0.53, jit=7, octave=-1, legato=False)
    return ns


def part_ep():
    ns = []
    for b in range(1, 25):
        c = CH[b - 1]; v = EPV[c]; s = SEC[b]
        nxt = CH[b % 24]
        hits = []
        if s == 'intro':
            hits = [(0, 9, c, 0.55), (10, 5.5, c, 0.42)]
        elif s in ('A1', 'A2', 'A3'):
            first = b in (5, 21)
            if first: hits.append((0, 5, c, 0.7))
            hits.append((6, 2, c, 0.5))
            if b % 2 == 1: hits.append((10, 1.5, c, 0.38))
            if b != 24 and b != 12:
                hits.append((14, 7.5, nxt, 0.66))    # push the next chord on the 4-and
            elif b == 12:
                hits.append((12, 4, c, 0.5))
            else:
                hits.append((12, 3.5, c, 0.5))
        elif s == 'B1':
            pass
        elif s == 'B2':
            hits = [(0, 6, c, 0.62), (6, 2, c, 0.45), (10, 2, c, 0.4)]
        for (p, d, cc, vel) in hits:
            for i, m in enumerate(EPV[cc]):
                x = note(b, p, d, m, vel, swing=0.55, jit_ms=3, vj=0.07)
                x['t'] += i * 0.009 + RNG.normal(0, 0.003)   # rolled a touch, low to high
                ns.append(x)
    return ns


def part_pad():
    chords = []
    for b in range(1, 25):
        c = CH[b - 1]
        r = ROOT[c] + 12
        vs = [r] + EPV[c]
        if SEC[b] in ('A3',):
            vs = vs + [EPV[c][-1] + 12]
        chords.append((T(b, 0), BAR, vs, SEC[b]))
    return chords


def part_bass():
    ns = []
    for b in range(1, 25):
        c = CH[b - 1]; r = ROOT[c]; s = SEC[b]
        if s == 'intro':
            if b < 4: ns.append(note(b, 0, 15.5, r, 0.85, decay=6))
            else: ns.append(note(b, 0, 11.5, r, 0.85, decay=6))
        elif s == 'B1':
            x = note(b, 0, 16.6, r, 0.9, decay=9)
            if b > 13: x['glide'] = 0.16
            ns.append(x)
        else:
            if b % 2 == 1:
                ns += [note(b, 0, 6.5, r, 0.95), note(b, 7, 2.6, r, 0.82), note(b, 10, 5.6, r, 0.86)]
            else:
                ns += [note(b, 0, 9, r, 0.95), note(b, 10, 1.1, r + 12, 0.8), note(b, 11, 4.6, r, 0.86, glide=0.06)]
                if c == 'A7b9' and b not in (12, 20, 24):
                    ns.append(note(b, 14.5, 1.5, 38, 0.8, glide=0.07))
            if b in (12,):     # into B: slide down into the long D
                ns.append(note(b, 14, 2, 40, 0.8, glide=0.08))
    for x in ns:
        x['t'] += 0.002
    return ns


def part_piano():
    ns = []
    # water-drop doubles (D6, A5) - the Lowtide blink, in felt
    for b in (2, 4, 6, 16, 18):
        ns.append(note(b, 12, 2.5, 86, 0.42, swing=0.55, jit_ms=4))
        ns.append(note(b, 14, 6, 81, 0.38, swing=0.55, jit_ms=4))
    # B: noir chords, the chromatic line in the right hand's bottom voice, left hand on the bass line
    RH = {13: [62, 65, 69], 14: [61, 65, 69], 15: [60, 65, 69], 16: [59, 65, 69], 17: [62, 65, 69], 18: [62, 65, 69],
          19: [62, 67, 70], 20: [61, 64, 67, 70]}
    LH = {13: 50, 14: 49, 15: 48, 16: 47, 17: 46, 18: 43, 19: 52, 20: 45}
    for b in range(13, 21):
        k = 1.0 if b <= 16 else 0.68                      # B2: the EP takes over, piano steps back
        for (p, d, v) in [(0, 5.5, 0.6 * k), (6, 3, 0.45 * k), (10, 6, 0.52 * k)]:
            for i, m in enumerate(RH[b]):
                x = note(b, p, d, m, v, swing=0.55, jit_ms=4, vj=0.08); x['t'] += i * 0.012; ns.append(x)
        ns.append(note(b, 0, 14, LH[b], 0.62 * k, jit_ms=3, vj=0.05))
        ns.append(note(b, 0, 14, LH[b] - 12, 0.5 * k, jit_ms=3, vj=0.05))
    # hook 2: piano doubles the melody, soft
    ns += [dict(x, v=x['v'] * 0.5) for x in mel_notes(9, HOOK_MEL_V2, 0.85, swing=0.55, legato=False)]
    return ns


def part_drops():
    out = []
    for b in (2, 4, 6, 16, 18):
        out.append((T(b, 12, 0.55), 86, 0.9))
        out.append((T(b, 14, 0.55), 81, 0.8))
    return out


def part_drums():
    """returns dict of lists: (t, v, extras)"""
    D = {k: [] for k in ['kick', 'snare', 'clap', 'ghost', 'hhc', 'hho', 'shaker', 'stick', 'conga_m', 'conga_o', 'conga_l',
                         'crash', 'tamb']}

    def add(k, b, p, v, sw=0.57, jit=0.0, late=0.0, **kw):
        t = T(b, p, sw) + late / 1000 + (RNG.normal(0, jit / 1000) if jit else 0)
        D[k].append(dict(t=t, v=float(np.clip(v * (1 + RNG.normal(0, 0.05)), 0.05, 1)), **kw))

    for b in range(1, 25):
        s = SEC[b]
        stop = 12 if b in (4, 20) else 16                     # one-beat gap before the drops
        full = s in ('A1', 'A2', 'A3', 'B2') or s == 'intro'
        if s == 'B1':
            kicks = [0, 10] if b % 2 == 1 else [0, 7, 10]
        elif b % 2 == 1:
            kicks = [0, 7, 10]
        else:
            kicks = [0, 10, 11]
        for p in kicks:
            if p < stop:
                add('kick', b, p, 1.0 if p == 0 else 0.84, jit=1.5)
        # backbeat
        if s == 'B1':
            for p in (4, 12):
                add('stick', b, p, 0.85, late=6, jit=3)
            add('clap', b, 12, 0.55, late=9, jit=3)
        else:
            for p in (4, 12):
                if p < stop:
                    add('snare', b, p, 0.95 if p == 12 else 0.9, late=8, jit=3)
                    if s in ('A2', 'A3', 'B2'):
                        add('clap', b, p, 0.5, late=14, jit=2)
        # ghost notes
        if s not in ('intro',) and stop == 16:
            if b % 2 == 1: add('ghost', b, 15, 0.22, late=4, jit=4)
            else: add('ghost', b, 9, 0.18, late=4, jit=4)
            if s in ('A2', 'A3') and b % 4 == 3: add('ghost', b, 6, 0.16, late=4, jit=4)
        # hats
        for p in range(0, 16):
            if p >= stop: break
            if b == 12 and p >= 12: break
            if p % 2 == 0:
                v = 0.62 if p % 4 == 0 else 0.8
                if s == 'B1': v *= 0.75
                add('hhc', b, p, v, sw=0.58, jit=4)
            elif (b % 2 == 0 and p in (13, 15) and s != 'intro') or (s in ('A2', 'A3', 'B2') and p in (3,) and b % 4 == 0):
                add('hhc', b, p, 0.42, sw=0.58, jit=4)
        if b % 2 == 0 and s not in ('intro',) and stop == 16 and b != 12:
            add('hho', b, 14, 0.55, sw=0.58, jit=3, choke=T(b + 1, 0) - T(b, 14, 0.58))
        # shaker 16ths
        if s in ('A2', 'A3', 'B2'):
            for p in range(0, 16):
                if p >= stop: break
                v = 0.5 if p % 4 == 2 else 0.36 if p % 2 == 0 else 0.28
                add('shaker', b, p, v, sw=0.6, jit=5)
        if s == 'A3':
            for p in (4, 12):
                add('tamb', b, p, 0.45, late=10, jit=3)
        # congas through B (tumbao-ish)
        if s in ('B1', 'B2'):
            for (k, p, v) in [('conga_m', 4, 0.5), ('conga_o', 12, 0.62), ('conga_o', 14, 0.55), ('conga_l', 15, 0.5),
                              ('conga_m', 8, 0.25), ('conga_m', 10, 0.3), ('conga_l', 7, 0.35)]:
                if p < stop:
                    add(k, b, p, v, sw=0.58, jit=5)
        # fills
        if b == 12:
            for p, v in [(12, 0.8), (13, 0.42), (14, 0.65), (15, 0.9)]:
                add('snare', b, p, v, sw=0.57, late=4, jit=2)
        if b in (5, 21):
            add('crash', b, 0, 0.9)
        if b == 13:
            add('crash', b, 0, 0.55)
    return D


# ------------------------------------------------------------------ strings / choir (FluidSynth, MuseScore General: VSCO2 CE strings)
def fs_part(notes, bank, prog, gain=0.6, cc=None, expr=None):
    """notes: (t, d, n, v). expr: list of (t, value) for CC11 (and CC2)."""
    ev = []
    for (t, d, n, v) in notes:
        ev.append((t + 0.3, 'on', n, int(np.clip(v * 127, 1, 127))))
        ev.append((t + 0.3 + d, 'off', n, 0))
    if expr:
        for (t, val) in expr:
            ev.append((t + 0.3, 'cc', 11, val)); ev.append((t + 0.3, 'cc', 2, val))
    y = fs_render(ev, bank=bank, program=prog, gain=gain)
    y = y[int(0.3 * SR):].astype(np.float64)
    out = np.zeros((N1, 2)); m = min(N1, len(y)); out[:m] = y[:m]
    return out


def expr_curve(points):
    """points: (t, val) breakpoints -> dense list every 30 ms"""
    pts = sorted(points)
    out = []
    for (t0, v0), (t1, v1) in zip(pts[:-1], pts[1:]):
        k = max(1, int((t1 - t0) / 0.03))
        for i in range(k):
            out.append((t0 + (t1 - t0) * i / k, int(v0 + (v1 - v0) * i / k)))
    out.append(pts[-1])
    return out


def render_strings():
    stems = {}
    # violins: unison with the lead in B2 and the last hook
    vl = []
    for x in mel_notes(17, B_MEL[4:], 0.7, swing=0.55, legato=False) + mel_notes(21, HOOK_MEL, 0.75, swing=0.55, legato=False):
        vl.append((x['t'] - 0.012, x['d'] + 0.06, x['n'], x['v']))
    ex = expr_curve([(T(17, 0), 70), (T(19, 0), 95), (T(21, 0), 110), (T(24, 12), 100), (T(25, 0), 80)])
    stems['violins'] = fs_part(vl, 21, 48, 0.55, expr=ex)
    # celli: sigh counter-line in hook 2 + last hook, the bass line through B
    ce = []
    for b, n in zip(range(9, 13), [57, 58, 58, 57]): ce.append((T(b, 0), BAR * 0.98, n, 0.7))
    for b, n in zip(range(13, 21), [50, 49, 48, 47, 46, 43, 52, 45]): ce.append((T(b, 0), BAR * 0.99, n, 0.72))
    for b, n in zip(range(21, 25), [57, 58, 58, 57]): ce.append((T(b, 0), BAR * 0.98, n, 0.75))
    exc = expr_curve([(T(9, 0), 60), (T(10, 8), 90), (T(12, 16), 70), (T(13, 0), 75), (T(16, 8), 100), (T(17, 0), 90),
                      (T(20, 8), 98), (T(21, 0), 108), (T(24, 12), 100), (T(25, 0), 70)])
    stems['celli'] = fs_part(ce, 41, 49, 0.6, expr=exc)
    # violas: pedal and inner voice
    va = []
    for b in range(13, 17): va.append((T(b, 0), BAR * 0.99, 65, 0.6))      # F4 over the falling bass
    for b, n in zip(range(17, 21), [64, 62, 62, 61]): va.append((T(b, 0), BAR * 0.99, n, 0.62))
    for b, n in zip(range(21, 25), [65, 65, 65, 64]): va.append((T(b, 0), BAR * 0.98, n, 0.62))
    exa = expr_curve([(T(13, 0), 55), (T(16, 8), 80), (T(20, 8), 88), (T(21, 0), 100), (T(25, 0), 75)])
    stems['violas'] = fs_part(va, 31, 49, 0.55, expr=exa)
    # choir oohs, last hook only
    chv = {21: [62, 65, 69], 22: [62, 65, 69], 23: [62, 65, 70], 24: [61, 64, 69]}
    cn = []
    for b, vs in chv.items():
        for n in vs: cn.append((T(b, 0) + 0.01, BAR * 0.97, n, 0.62))
    stems['choir'] = fs_part(cn, 0, 53, 0.5)
    return stems


# ------------------------------------------------------------------ renderers -> one-loop stems (N1 samples, stereo)
def mix_notes(notes, fn, pan_spread=0.0, seed=1):
    rng = np.random.default_rng(seed)
    buf = np.zeros((N1, 2))
    for i, x in enumerate(notes):
        y = fn(x, rng)
        if y.ndim == 1:
            p = float(np.clip((x['n'] - 62) / 24 * pan_spread, -0.8, 0.8))
            y = to_stereo(y, p)
        add_at(buf, y, int(round(x['t'] * SR)))
    return buf


def render_all():
    st = {}
    t0 = time.time()
    # synth voices
    bn = part_bass()
    st['bass'] = to_stereo(bass808(bn, N1, RNG), 0)
    st['lead'] = to_stereo(lead_synth(part_lead(), N1, RNG), 0)
    st['ep'] = mix_notes(part_ep(), fm_ep, pan_spread=0.5)
    gt = part_guitar()
    st['guitar'] = to_stereo(mix_notes(gt, ks_guitar).mean(1), 0)
    P = Piano()
    st['piano'] = mix_notes(part_piano(), lambda x, r: P.note(x['n'], x['v'], x['d']))
    print('voices', round(time.time() - t0, 1)); t0 = time.time()
    # pad
    pad = np.zeros((N1, 2))
    rng = np.random.default_rng(7)
    for (t, d, vs, s) in part_pad():
        y = pad_chord(vs, t, d + 0.05, N1, rng, bright=0.35 if s in ('intro', 'B1') else 0.55, att=0.35, rel=1.4)
        add_at(pad, to_stereo(y, 0), int(t * SR))
    st['pad'] = pad
    # drops
    dr = np.zeros((N1, 2))
    for (t, n, v) in part_drops():
        add_at(dr, to_stereo(water_drop(n, v), 0.25 if n == 86 else -0.25), int(t * SR))
    st['drops'] = dr
    print('pad/drops', round(time.time() - t0, 1)); t0 = time.time()
    # drums
    K = Drums(); kp = 'samples/kits/'
    K.load('kick', [kp + f'power_kick1_v{v}.wav' for v in (64, 100, 127)])
    K.load('kick2', [glob.glob(SPERC_DIR + '/samples/Kick04.wav')[0]])
    K.load('snare', [kp + f'power_snare_v{v}.wav' for v in (64, 100, 127)])
    K.load('snare2', [kp + f'room_snare_v{v}.wav' for v in (64, 100, 127)])
    K.load('clap', [glob.glob(SPERC_DIR + '/samples/Clap01.wav')[0], kp + 'room_clap_v100.wav'])
    K.load('hhc', [kp + f'room_hhc_v{v}.wav' for v in (64, 100, 127)])
    K.load('hhc2', [glob.glob(SPERC_DIR + '/samples/ClosedHiHat01-01.wav')[0]])
    K.load('hho', [kp + f'room_hho_v{v}.wav' for v in (64, 100, 127)])
    K.load('shaker', [glob.glob(SPERC_DIR + '/samples/Shaker04.wav')[0], kp + 'room_shaker_v100.wav'])
    K.load('stick', [kp + f'room_stick_v{v}.wav' for v in (64, 100, 127)])
    K.load('conga_m', [kp + f'room_conga_hi_v{v}.wav' for v in (64, 100, 127)])
    K.load('conga_o', [kp + f'room_conga_open_v{v}.wav' for v in (64, 100, 127)])
    K.load('conga_l', [kp + f'room_conga_lo_v{v}.wav' for v in (64, 100, 127)])
    K.load('crash', [kp + f'room_crash_v{v}.wav' for v in (100, 127)])
    K.load('tamb', [kp + 'room_tamb_v100.wav'])
    D = part_drums()
    drng = np.random.default_rng(99)
    stems_d = {k: np.zeros((N1, 2)) for k in ['kick', 'snare', 'hats', 'perc', 'crash']}
    for h in D['kick']:
        K.hit(stems_d['kick'], 'kick', h['t'], h['v'], pitch=-1.0 + drng.normal(0, 0.05), cut=0.2)
        K.hit(stems_d['kick'], 'kick2', h['t'], h['v'] * 0.5, pitch=-2.0, cut=0.14)
    for h in D['snare']:
        K.hit(stems_d['snare'], 'snare', h['t'], h['v'], pitch=-1.5 + drng.normal(0, 0.06), cut=0.42)
        K.hit(stems_d['snare'], 'snare2', h['t'] + 0.003, h['v'] * 0.6, pitch=-1.0, cut=0.3, pan=0.05)
    for h in D['ghost']:
        K.hit(stems_d['snare'], 'snare2', h['t'], h['v'], pitch=-0.5 + drng.normal(0, 0.1), cut=0.2, layer=0)
    for h in D['clap']:
        K.hit(stems_d['snare'], 'clap', h['t'], h['v'], pitch=-0.8, layer=0, pan=-0.08)
        K.hit(stems_d['snare'], 'clap', h['t'] + 0.006, h['v'] * 0.7, pitch=-0.4, layer=1, pan=0.12)
    for h in D['stick']:
        K.hit(stems_d['perc'], 'stick', h['t'], h['v'], pitch=-1, pan=-0.1)
    for h in D['hhc']:
        K.hit(stems_d['hats'], 'hhc', h['t'], h['v'], pitch=drng.normal(0, 0.12), cut=0.14, pan=0.3)
        K.hit(stems_d['hats'], 'hhc2', h['t'], h['v'] * 0.45, pitch=drng.normal(0, 0.2), pan=0.34)
    for h in D['hho']:
        K.hit(stems_d['hats'], 'hho', h['t'], h['v'], cut=min(0.9, h['choke'] + 0.01), pan=0.3)
    for h in D['shaker']:
        K.hit(stems_d['perc'], 'shaker', h['t'], h['v'], layer=int(drng.integers(0, 2)), pitch=drng.normal(0, 0.15), pan=-0.35)
    for h in D['tamb']:
        K.hit(stems_d['perc'], 'tamb', h['t'], h['v'], pan=0.4)
    for k, pn in [('conga_m', 0.3), ('conga_o', 0.3), ('conga_l', 0.45)]:
        for h in D[k]:
            K.hit(stems_d['perc'], k, h['t'], h['v'], pan=pn, pitch=drng.normal(0, 0.08))
    for h in D['crash']:
        K.hit(stems_d['crash'], 'crash', h['t'], h['v'], pan=-0.3)
    st.update(stems_d)
    print('drums', round(time.time() - t0, 1)); t0 = time.time()
    # fx
    fx = np.zeros((N1, 2))
    for (b, beats, g) in [(5, 1.5, 0.8), (13, 1.0, 0.45), (21, 2.0, 0.9)]:
        y = reverse_cymbal(beats * BEAT, seed=b) * g
        add_at(fx, y, int(T(b, 0) * SR) - len(y))
    for (b, bars, g) in [(5, 1.0, 0.5), (21, 1.0, 0.55)]:
        y = riser(bars * BAR, seed=b) * g
        add_at(fx, y, int(T(b, 0) * SR) - len(y))
    # sub boom on the drops
    for b in (5, 21):
        x = dict(t=0.0, d=1.6, n=26, v=1.0, decay=1.2)
        y = bass808([x], int(2.5 * SR), RNG)
        add_at(fx, to_stereo(y * 0.6, 0), int(T(b, 0) * SR))
    st['fx'] = fx
    print('fx', round(time.time() - t0, 1)); t0 = time.time()
    st.update(render_strings())
    print('strings', round(time.time() - t0, 1))
    return st


if __name__ == '__main__':
    st = render_all()
    np.savez('out/stems.npz', **{k: v.astype(np.float32) for k, v in st.items()})
    for k, v in st.items():
        print(f'{k:8s} peak {20*np.log10(np.abs(v).max()+1e-12):6.1f} dBFS  rms {20*np.log10(np.sqrt((v**2).mean())+1e-12):6.1f}')
