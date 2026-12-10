"""Encore's title sting: the four stems fly in one by one (each with its own part of the music), the disc closes
around them, the drums stem pulls back to open the e, and the lockup and tagline settle. Picture and sound are both a
pure function of time, rendered offline, so every device gets the same frames. Dev only, not shipped.

  python3 tools/encore/intro.py --still 2.9 out.png     one frame
  python3 tools/encore/intro.py --art games/encore/art.jpg   the Store hero art (1600x900)
  python3 tools/encore/intro.py --video /tmp/sting.mkv --audio /tmp/sting.wav   (build.sh does this)

Needs: skia-python, numpy, fonttools (pip). Timing below is shared by picture and sound.
"""
import math, os, sys, subprocess, wave
import numpy as np
import skia

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from brand import *

W, Hh, FPS = 1920, 1080, 30
DUR = 4.4
CXs, CYs = W / 2, Hh / 2

# ---- timing (seconds into the sting) ----
ENTER = {3: 0.55, 2: 0.72, 1: 0.89, 0: 1.06}   # band index -> landing time: bass, drums, other, vocals
TRAVEL = 0.42                                  # each stem's flight
CLOSE = (1.22, 1.62)                           # the disc closes around the stems
PULL = 1.72                                    # drums stem pulls back: the e opens (Limelight moment)
SLIDE = 2.0                                    # mark slides left, word comes in
LETTER0, LETTER_STEP = 2.26, 0.05
TAG = 2.78
OUT = (3.78, 4.32)

# ---- easing ----
clamp = lambda v, a=0.0, b=1.0: max(a, min(b, v))
lin = lambda t, a, b: clamp((t - a) / (b - a))
smooth = lambda p: p * p * (3 - 2 * p)
expo_out = lambda p: 1.0 if p >= 1 else 1 - 2 ** (-10 * p)
cubic_out = lambda p: 1 - (1 - p) ** 3
mix = lambda a, b, p: a + (b - a) * p


def back_out(p, s=1.25):
    p -= 1
    return 1 + (s + 1) * p ** 3 + s * p ** 2


def hexrgb(h):
    h = h.lstrip('#'); return tuple(int(h[i:i + 2], 16) / 255 for i in (0, 2, 4))


def col(rgb, a=1.0):
    return skia.Color4f(rgb[0], rgb[1], rgb[2], a)


C_STAGE, C_IVORY, C_LIME = hexrgb(STAGE), hexrgb(IVORY), hexrgb(LIMELIGHT)
C_STEM = [hexrgb(STEMS[k]) for k in ORDER]
C_MUTE = hexrgb('#958F84')

# ---- geometry on screen ----
S = 3.1                                   # px per mark unit in the centred hero position (disc = 248 px)
_gl, WORD_W, XH, CAP = word_glyphs(size=100.0)


def lockup_layout(scale):
    """Final lockup in px at a given mark scale: mark centre, word origin, word size."""
    mh = 2 * R * scale                    # disc diameter in px
    cap = mh / LOCK_MARK
    size = cap / CAP * 100.0
    gap = LOCK_GAP * mh
    ww = WORD_W * size / 100.0
    total = mh + gap + ww
    left = CXs - total / 2
    mcx = left + mh / 2
    base = CYs + (XH * size / 100.0) / 2   # baseline so the x-height centre sits on the screen centre
    return mcx, left + mh + gap, base, size


FINAL_SCALE = 2.0
MCX_F, WORD_X, BASE, WSIZE = lockup_layout(FINAL_SCALE)


from fontTools.pens.basePen import BasePen


class SkPen(BasePen):
    """fontTools pen -> skia.Path (components decomposed by BasePen)"""
    def __init__(self, gs, path, k, x0, y0):
        super().__init__(gs); self.p, self.k, self.x0, self.y0 = path, k, x0, y0
    def _t(self, pt): return self.x0 + pt[0] * self.k, self.y0 - pt[1] * self.k
    def _moveTo(self, pt): self.p.moveTo(*self._t(pt))
    def _lineTo(self, pt): self.p.lineTo(*self._t(pt))
    def _curveToOne(self, a, b, c): self.p.cubicTo(*self._t(a), *self._t(b), *self._t(c))
    def _qCurveToOne(self, a, b): self.p.quadTo(*self._t(a), *self._t(b))
    def _closePath(self): self.p.close()


def letter_paths(text, size, x, base, weight=WORD_WEIGHT, track=TRACK):
    from fontTools.ttLib import TTFont
    f = TTFont(font(weight)); gs = f.getGlyphSet(); cmap = f.getBestCmap(); k = size / f['head'].unitsPerEm
    out = []
    for ch in text:
        g = gs[cmap[ord(ch)]]
        p = skia.Path(); g.draw(SkPen(gs, p, k, x, base)); out.append((p, x))
        x += g.width * k + track * size
    return out, x - track * size


LETTERS, _ = letter_paths('encore', WSIZE, WORD_X, BASE)
TAG_SIZE = WSIZE * 0.2
_tag_probe, TAG_W = letter_paths(TAGLINE, TAG_SIZE, 0, 0, weight=500, track=0.01)
TAG_X = CXs - TAG_W / 2
TAG_Y = BASE + WSIZE * 0.62
TAG_LETTERS, _ = letter_paths(TAGLINE, TAG_SIZE, TAG_X, TAG_Y, weight=500, track=0.01)


def band_path(i, right_end=None, clip_r=R, ext=0.0):
    """Stem i in mark units: a stadium spanning the band, cut by a circle of radius clip_r.
    right_end: x of the round right end (the open stem), else the stadium covers the full chord.
    ext: extra length of the stadium on both sides before the circle closes (pill look in flight)."""
    ya = CY - R + i * (H + GAP); yb = ya + H
    half = math.sqrt(R * R - (CY - (yb if i < N / 2 else ya)) ** 2) + H / 2 + ext
    x0 = CX - half; x1 = right_end if right_end is not None else CX + half
    st = skia.Path(); st.addRRect(skia.RRect.MakeRectXY(skia.Rect(x0, ya, x1, yb), H / 2, H / 2))
    if clip_r >= 200:
        return st
    c = skia.Path(); c.addCircle(CX, CY, clip_r)
    return skia.Op(st, c, skia.PathOp.kIntersect_PathOp)


# deterministic dust in the spotlight
rng = np.random.default_rng(11)
DUST = [dict(x=rng.uniform(-520, 520), y=rng.uniform(-420, 460), z=rng.uniform(0.5, 1.6), ph=rng.uniform(0, 6.28),
             v=rng.uniform(14, 40), s=rng.uniform(0.7, 1.9)) for _ in range(90)]

yy, xx = np.mgrid[0:Hh, 0:W].astype(np.float32)
VIGNETTE = (1 - 0.62 * np.clip((((xx - CXs) / (W * 0.62)) ** 2 + ((yy - CYs * 0.96) / (Hh * 0.66)) ** 2) - 0.12, 0, 1) ** 1.15)[..., None]
del yy, xx


def draw(c, t):
    """One instant of the sting onto canvas c (W x Hh)."""
    out = smooth(lin(t, *OUT))
    up = smooth(lin(t, 0.0, 0.4))
    c.clear(col(tuple(v * up for v in C_STAGE)))
    cam = 1 + 0.035 * smooth(lin(t, 0.3, OUT[1])) + 0.02 * out
    c.save(); c.translate(CXs, CYs); c.scale(cam, cam); c.translate(-CXs, -CYs)
    fade = 1 - out

    # spotlight: a soft warm pool from above that comes up with the first stem and breathes on the bloom
    spot = smooth(lin(t, 0.25, 1.3)) * (0.82 + 0.25 * math.exp(-max(0, t - SLIDE) * 2.2) * (t > SLIDE)) * fade
    if spot > 0:
        g = skia.GradientShader.MakeRadial(skia.Point(CXs, CYs - 60), 760,
                                           [col(C_LIME, 0.115 * spot), col(C_LIME, 0.04 * spot), col(C_LIME, 0)], [0, 0.45, 1])
        c.save(); c.scale(1.35, 1.0); c.translate(-CXs * 0.35 / 1.35, 0)
        c.drawRect(skia.Rect(0, 0, W * 1.2, Hh), skia.Paint(Shader=g, AntiAlias=True)); c.restore()
        beam = skia.GradientShader.MakeLinear([skia.Point(0, 0), skia.Point(0, Hh * 0.75)], [col(C_LIME, 0.06 * spot), col(C_LIME, 0)])
        bp = skia.Path(); bp.moveTo(CXs - 120, -10); bp.lineTo(CXs + 120, -10); bp.lineTo(CXs + 560, Hh); bp.lineTo(CXs - 560, Hh); bp.close()
        c.drawPath(bp, skia.Paint(Shader=beam, AntiAlias=True, MaskFilter=skia.MaskFilter.MakeBlur(skia.kNormal_BlurStyle, 60)))
        for d in DUST:
            yv = d['y'] - d['v'] * t
            a = 0.35 * spot * (0.5 + 0.5 * math.sin(t * 2.2 + d['ph'])) * clamp(1 - abs(d['x']) / 560)
            c.drawCircle(CXs + d['x'] + 10 * math.sin(t * 0.7 + d['ph']), CYs + yv, d['s'] * d['z'],
                         skia.Paint(AntiAlias=True, Color4f=col(C_LIME, a)))

    # ---- the mark ----
    slide = expo_out(lin(t, SLIDE, SLIDE + 1.0))
    sc = mix(S, FINAL_SCALE, slide)
    mcx = mix(CXs, MCX_F, slide)
    close = expo_out(lin(t, *CLOSE))
    clip_r = 200 if close <= 0 else mix(R * 1.9, R, close)
    pull = lin(t, PULL, PULL + 0.55)
    pull_e = back_out(pull, 1.6) if pull > 0 else 0

    c.save(); c.translate(mcx, CYs); c.scale(sc, sc); c.translate(-CX, -CY)
    glow = skia.MaskFilter.MakeBlur(skia.kNormal_BlurStyle, 9)
    for i in range(N):
        e = ENTER[i]; p = lin(t, e - TRAVEL, e)
        if p <= 0:
            continue
        side = -1 if i % 2 else 1          # bass + other from the left, drums + vocals from the right
        travel = (1 - back_out(p, 1.1)) * 520 * side
        k = t - e                           # since landing
        ext = 14 * (1 - close)              # pills read longer in flight
        right = None
        if i == OPEN:
            full = CX + 60
            right = mix(full, OPEN_TO, pull_e)
        path = band_path(i, right, clip_r, ext)
        path.offset(travel, 0)
        base = C_STEM[i]
        flash = math.exp(-k * 7) if k >= 0 else 0.0
        rgb = tuple(mix(b, 1.0, 0.75 * flash) for b in base)
        if i == OPEN and pull > 0:          # the pulled stem lights up in Limelight, then settles to its tint
            lit = math.exp(-(t - PULL) * 3.2)
            rgb = tuple(mix(a, b, 0.85 * lit) for a, b in zip(rgb, C_LIME))
        alpha = smooth(clamp(p * 2.2)) * fade
        if flash > 0.02 or (i == OPEN and pull > 0 and t - PULL < 1.2):
            gl = flash * 0.55 + ((0.6 * math.exp(-(t - PULL) * 2.5)) if (i == OPEN and pull > 0) else 0)
            c.drawPath(path, skia.Paint(AntiAlias=True, Color4f=col(rgb, clamp(gl) * alpha), MaskFilter=glow,
                                        BlendMode=skia.BlendMode.kPlus))
        c.drawPath(path, skia.Paint(AntiAlias=True, Color4f=col(rgb, alpha)))
    c.restore()

    # ---- the word: letters rise out of the baseline, one after another ----
    for j, (lp, lx) in enumerate(LETTERS):
        q = lin(t, LETTER0 + j * LETTER_STEP, LETTER0 + j * LETTER_STEP + 0.75)
        if q <= 0:
            continue
        rise = (1 - expo_out(q)) * WSIZE * 0.62
        a = smooth(clamp(q * 2.4)) * fade
        c.save(); c.clipRect(skia.Rect(0, 0, W, BASE + WSIZE * 0.04))
        c.translate(0, rise)
        c.drawPath(lp, skia.Paint(AntiAlias=True, Color4f=col(C_IVORY, a))); c.restore()

    # ---- tagline ----
    q = lin(t, TAG, TAG + 0.8)
    if q > 0:
        a = smooth(q) * 0.9 * fade
        c.save(); c.translate(0, (1 - cubic_out(q)) * 14)
        paint = skia.Paint(AntiAlias=True, Color4f=col(C_MUTE, a))
        for lp, _ in TAG_LETTERS:
            c.drawPath(lp, paint)
        c.restore()
    c.restore()


def frame_rgb(t, n=1, shutter=0.5 / FPS, grain_seed=0):
    surf = skia.Surface(W, Hh); acc = np.zeros((Hh, W, 3), np.float32)
    for s in range(n):
        ts = t + (shutter * (s + 0.5) / n if n > 1 else 0)
        draw(surf.getCanvas(), ts)
        acc += surf.makeImageSnapshot().toarray(colorType=skia.kRGBA_8888_ColorType)[..., :3].astype(np.float32)
    img = acc / n
    out = smooth(lin(t, *OUT)); up = smooth(lin(t, 0.0, 0.4))
    v = 1 - (1 - VIGNETTE) * (1 - out)                         # vignette fades out with the picture: last frame is flat Stage
    stage = np.array([c * 255 * up for c in C_STAGE], np.float32)
    img = stage + (img - stage) * v if out > 0 else img * v
    g = np.random.default_rng(grain_seed).normal(0, 2.2, (Hh, W, 1)).astype(np.float32) * (1 - out)
    return np.clip(img + g + np.random.default_rng(grain_seed + 99991).uniform(-0.5, 0.5, (Hh, W, 3)), 0, 255).astype(np.uint8)


def subframes(t):
    fast = any(e - TRAVEL - 0.05 < t < e + 0.1 for e in ENTER.values()) or CLOSE[0] < t < CLOSE[0] + 0.25 \
        or PULL < t < PULL + 0.3 or SLIDE < t < SLIDE + 0.5 or LETTER0 < t < LETTER0 + 0.6
    return 8 if fast else 2


# ---------------- sound ----------------
SR = 48000


def tone_env(n, a, d, sr=SR):
    t = np.arange(n) / sr
    return np.minimum(1, t / max(a, 1e-4)) * np.exp(-t / d)


def place(buf, start, sig, pan=0.0, gain=1.0):
    i = int(start * SR); sig = sig[: max(0, buf.shape[0] - i)]
    l = math.cos((pan + 1) * math.pi / 4); r = math.sin((pan + 1) * math.pi / 4)
    buf[i:i + len(sig), 0] += sig * l * gain * 1.414
    buf[i:i + len(sig), 1] += sig * r * gain * 1.414


def onepole(x, fc):
    """one-pole low-pass"""
    a = math.exp(-2 * math.pi * fc / SR)
    try:
        from scipy.signal import lfilter
        return lfilter([1 - a], [1, -a], x)
    except ImportError:
        y = np.empty_like(x); s = 0.0
        for i, v in enumerate(x):
            s = (1 - a) * v + a * s; y[i] = s
        return y


def midi(n): return 440.0 * 2 ** ((n - 69) / 12)


def sting_audio(dur=DUR):
    n = int(dur * SR); dry = np.zeros((n, 2), np.float32); rng = np.random.default_rng(5)
    T = lambda m: np.arange(int(m * SR)) / SR

    # air swell into the first stem
    m = 0.6; tt = T(m); noise = rng.normal(0, 1, len(tt))
    sw = onepole(noise, 1800) - onepole(noise, 300)
    env = (tt / m) ** 2.2 * (tt < 0.54)
    place(dry, 0.0, (sw * env * 0.22).astype(np.float32), 0, 1)

    # bass (A1) lands with the bass stem
    tt = T(3.2); f = midi(33)
    b = np.sin(2 * np.pi * f * tt) + 0.35 * np.sin(2 * np.pi * 2 * f * tt) + 0.12 * np.sin(2 * np.pi * 3 * f * tt)
    b = np.tanh(1.6 * b) * tone_env(len(tt), 0.006, 1.4)
    place(dry, ENTER[3], b * 0.34, -0.05)

    # drums: kick + snap with the drums stem, then a quiet hat pattern under the rest
    tt = T(0.45); ph = 2 * np.pi * np.cumsum(45 + 95 * np.exp(-tt / 0.035)) / SR
    kick = np.sin(ph) * tone_env(len(tt), 0.001, 0.22)
    place(dry, ENTER[2], kick * 0.75, 0)
    tt = T(0.25); snap = onepole(rng.normal(0, 1, len(tt)), 6000) * tone_env(len(tt), 0.001, 0.05)
    place(dry, ENTER[2], snap * 0.22, 0.1)
    for j, ht in enumerate([ENTER[1], ENTER[0], ENTER[0] + 0.17, CLOSE[0] + 0.12, PULL]):
        tt = T(0.12); hn = rng.normal(0, 1, len(tt)); hat = (hn - onepole(hn, 7000)) * tone_env(len(tt), 0.001, 0.025)
        place(dry, ht, hat * (0.09 if j else 0.12), 0.35 if j % 2 else -0.3)

    # keys: an FM electric-piano A maj7 stab with the "other" stem
    tt = T(2.6)
    for nn, pan in [(57, -0.25), (64, 0.1), (68, 0.3)]:
        f = midi(nn); idx = 1.8 * np.exp(-tt / 0.25)
        ep = np.sin(2 * np.pi * f * tt + idx * np.sin(2 * np.pi * f * tt)) * tone_env(len(tt), 0.003, 0.9)
        place(dry, ENTER[1], ep * 0.12, pan)

    # vocals: a soft "ooh" (C#5) with vibrato and breath, with the top stem
    tt = T(2.4); f0 = midi(73); vib = 1 + 0.006 * np.sin(2 * np.pi * 5.2 * tt) * np.minimum(1, tt / 0.6)
    ph = 2 * np.pi * np.cumsum(f0 * vib) / SR
    vox = np.sin(ph) + 0.28 * np.sin(2 * ph) + 0.1 * np.sin(3 * ph)
    breath = onepole(rng.normal(0, 1, len(tt)), 2500) * 0.12
    venv = np.minimum(1, tt / 0.09) * np.exp(-tt / 1.1)
    place(dry, ENTER[0], ((vox + breath) * venv * 0.1).astype(np.float32), 0.05)

    # the pull: a glassy Limelight "tink" (E6) as the drums stem opens the e
    tt = T(1.2); f = midi(88)
    tink = (np.sin(2 * np.pi * f * tt) + 0.4 * np.sin(2 * np.pi * f * 2.76 * tt) * np.exp(-tt / 0.05)) * tone_env(len(tt), 0.001, 0.35)
    place(dry, PULL, tink * 0.11, 0.35)

    # the bloom: full A maj9 chord as the lockup settles
    tt = T(DUR - SLIDE)
    pad = np.zeros(len(tt))
    for nn in (45, 52, 61, 68, 71, 76):
        f = midi(nn)
        for det in (-0.004, 0.0, 0.004):
            ph = 2 * np.pi * f * (1 + det) * tt
            pad += (np.sin(ph) + 0.3 * np.sin(2 * ph) + 0.12 * np.sin(3 * ph)) / 3
    pad = onepole(pad, 2600) * np.minimum(1, tt / 0.12) * np.exp(-tt / 1.8)
    place(dry, SLIDE, (pad * 0.07).astype(np.float32), 0)
    tt = T(2.4); sub = np.sin(2 * np.pi * midi(33) * tt) * tone_env(len(tt), 0.02, 1.2)
    place(dry, SLIDE, sub * 0.25, 0)

    # word sparkle: one quiet note per letter (E5 G#5 B5 C#6 E6 G#6)
    for j, nn in enumerate((76, 80, 83, 85, 88, 92)):
        tt = T(0.9); f = midi(nn)
        sp = np.sin(2 * np.pi * f * tt) * tone_env(len(tt), 0.002, 0.28)
        place(dry, LETTER0 + j * LETTER_STEP + 0.05, sp * 0.035, -0.4 + j * 0.16)

    # room: decaying stereo noise impulse
    ir_n = int(2.4 * SR); ti = np.arange(ir_n) / SR
    irs = []
    for ch in range(2):
        ir = rng.normal(0, 1, ir_n) * np.exp(-ti / 0.55)
        ir = onepole(ir, 5200); ir[:int(0.012 * SR)] = 0; irs.append(ir / np.sqrt(np.sum(ir ** 2)))
    L = 1 << int(math.ceil(math.log2(n + ir_n)))
    wet = np.stack([np.fft.irfft(np.fft.rfft(dry[:, c], L) * np.fft.rfft(irs[c], L), L)[:n] for c in range(2)], 1)
    mixd = dry + 0.32 * wet
    mixd *= np.minimum(1, np.maximum(0, (DUR - np.arange(n) / SR) / (DUR - OUT[0])))[:, None] ** 1.5  # fade with the picture
    mixd = np.tanh(mixd * 1.1) / np.tanh(1.1)
    mixd *= 10 ** (-5.5 / 20) / max(1e-6, np.abs(mixd).max())    # sits a touch under the Cloak intro (peak -3.7, mean -20 dB)
    return mixd.astype(np.float32)


def write_wav(path, a):
    pcm = (np.clip(a, -1, 1) * 32767).astype('<i2')
    with wave.open(path, 'wb') as w:
        w.setnchannels(2); w.setsampwidth(2); w.setframerate(SR); w.writeframes(pcm.tobytes())


def store_art(path):
    """1600x900 hero for the Store: the colour mark big on the right in the spotlight, nothing on the left
    (Ludo lays the lockup over it there)."""
    global CXs
    sw, sh = 1600, 900
    surf = skia.Surface(sw, sh); c = surf.getCanvas(); c.clear(col(C_STAGE))
    g = skia.GradientShader.MakeRadial(skia.Point(1100, 380), 820, [col(C_LIME, 0.16), col(C_LIME, 0.05), col(C_LIME, 0)], [0, 0.45, 1])
    c.drawRect(skia.Rect(0, 0, sw, sh), skia.Paint(Shader=g))
    beam = skia.GradientShader.MakeLinear([skia.Point(0, 0), skia.Point(0, sh * 0.8)], [col(C_LIME, 0.07), col(C_LIME, 0)])
    bp = skia.Path(); bp.moveTo(1000, -10); bp.lineTo(1200, -10); bp.lineTo(1560, sh); bp.lineTo(640, sh); bp.close()
    c.drawPath(bp, skia.Paint(Shader=beam, AntiAlias=True, MaskFilter=skia.MaskFilter.MakeBlur(skia.kNormal_BlurStyle, 50)))
    for d in DUST:
        c.drawCircle(1100 + d['x'] * 0.8, 440 + d['y'] * 0.8, d['s'] * d['z'],
                     skia.Paint(AntiAlias=True, Color4f=col(C_LIME, 0.25 * (0.4 + 0.6 * abs(math.sin(d['ph'])))) ))
    c.save(); c.translate(1100, 450); c.scale(4.4, 4.4); c.translate(-CX, -CY)
    for i in range(N):
        p = band_path(i, OPEN_TO if i == OPEN else None, R)
        c.drawPath(p, skia.Paint(AntiAlias=True, Color4f=col(C_STEM[i], 0.32), MaskFilter=skia.MaskFilter.MakeBlur(skia.kNormal_BlurStyle, 6), BlendMode=skia.BlendMode.kPlus))
        c.drawPath(p, skia.Paint(AntiAlias=True, Color4f=col(C_STEM[i])))
    c.restore()
    img = surf.makeImageSnapshot().toarray(colorType=skia.kRGBA_8888_ColorType)[..., :3].astype(np.float32)
    yy, xx = np.mgrid[0:sh, 0:sw].astype(np.float32)
    v = 1 - 0.55 * np.clip(((xx - 1000) / (sw * 0.75)) ** 2 + ((yy - 430) / (sh * 0.7)) ** 2 - 0.1, 0, 1)
    img = img * v[..., None] + np.random.default_rng(3).normal(0, 1.6, (sh, sw, 1))
    from PIL import Image
    Image.fromarray(np.clip(img, 0, 255).astype(np.uint8)).save(path, quality=88, optimize=True, progressive=True)


def main():
    a = sys.argv[1:]
    if '--still' in a:
        i = a.index('--still'); t = float(a[i + 1]); out = a[i + 2]
        from PIL import Image
        Image.fromarray(frame_rgb(t, subframes(t), grain_seed=int(t * FPS))).save(out); return
    if '--art' in a:
        store_art(a[a.index('--art') + 1]); return
    if '--audio' in a:
        write_wav(a[a.index('--audio') + 1], sting_audio())
    if '--video' in a:
        out = a[a.index('--video') + 1]; nf = int(round(DUR * FPS))
        ff = subprocess.Popen(['ffmpeg', '-y', '-loglevel', 'error', '-f', 'rawvideo', '-pix_fmt', 'rgb24', '-s', f'{W}x{Hh}',
                               '-r', str(FPS), '-i', '-', '-c:v', 'ffv1', out], stdin=subprocess.PIPE)
        for f in range(nf):
            t = f / FPS
            ff.stdin.write(frame_rgb(t, subframes(t), grain_seed=f).tobytes())
            if f % 15 == 0:
                print('frame', f, '/', nf, flush=True)
        ff.stdin.close(); ff.wait()


if __name__ == '__main__':
    main()
