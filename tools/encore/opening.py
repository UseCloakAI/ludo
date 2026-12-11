"""Encore's opening, as one continuous piece on one stage with one score:

  1. the input notice (keyboard, mouse or phone; no controllers)
  2. a breath of empty stage
  3. Encore: the playhead appears, the bar draws under it, the lens sweeps round into the e, the lockup settles
  4. Powered by Cloak: the playhead lifts out of the lockup and becomes Cloak's face, CL and AK slide out from behind it
  5. the picture fades to the loading screen's colour while the last chord rings on under the loader

Picture (skia) and score (a MIDI score played through a real sampled instrument bank, FluidR3 GM, then mixed in numpy)
are both a pure function of time, rendered offline, so every device gets the same frames. Dev only, not shipped.

  python3 tools/encore/opening.py --still 6.4 out.png        one frame
  python3 tools/encore/opening.py --art games/encore/art.jpg   the Store hero art (1600x900)
  python3 tools/encore/opening.py --audio a.wav               the score
  python3 tools/encore/opening.py --video v.mkv [--part i n]  frames (lossless); build.sh renders 4 parts at once

Needs: skia-python, numpy, scipy, fonttools, mido (pip); fluidsynth + fluid-soundfont-gm (apt).
"""
import math, os, sys, subprocess, wave, tempfile
import numpy as np
import skia

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from brand import *

W, Hh, FPS = 1920, 1080, 30
CXs, CYs = W / 2, Hh / 2

# ---------------- timing (seconds), shared by picture and score ----------------
UP = 0.5                              # stage fades up from black
HEAD = 0.3                            # notice heading
ICON = [0.8, 1.4, 1.85]               # controller, keyboard & mouse, phone land
STRIKE = 1.12                         # controller gets struck through
N_OUT = (3.45, 4.15)                  # notice leaves; then empty stage (the breath) until DOT
DOT = 5.0                             # Encore: the playhead appears
BAR_T = (5.22, 5.78)                  # the bar draws, the playhead rides it
RING_T = (5.6, 6.22)                  # the lens sweeps round into the e
BLOOM = 6.22                          # the e is whole
SLIDE = 6.5                           # mark slides left, word rises
LETTER0, LETTER_STEP = 6.74, 0.05
TAG = 7.25
C0 = 8.75                             # Cloak: the lockup recedes, the playhead lifts out
LAND = 9.45                           # the playhead lands as Cloak's face
SPLIT = (9.52, 10.15)                 # CL and AK slide out from behind it
POWERED = 9.9
BLINK = 10.75
BLINK_LVL = 0.3                             # the blink's peak over the mastered score
BLINK2 = BLINK + 0.28                       # Cloak Studios' blink: one, then a quicker second
HAPPY = 11.35
FADE = (12.0, 12.6)                   # picture fades to the loader's colour (Stage)
TAIL = 12.6                           # apps/encore/intro.js hands over to the loader here; the score rings on
DUR = 14.4                            # file length: the rest is flat Stage with the last chord's tail

# ---------------- easing ----------------
clamp = lambda v, a=0.0, b=1.0: max(a, min(b, v))
lin = lambda t, a, b: clamp((t - a) / (b - a))
smooth = lambda p: p * p * (3 - 2 * p)
expo_out = lambda p: 1.0 if p >= 1 else 1 - 2 ** (-10 * p)
cubic_out = lambda p: 1 - (1 - p) ** 3
quint_io = lambda p: 16 * p ** 5 if p < 0.5 else 1 - (-2 * p + 2) ** 5 / 2
mix = lambda a, b, p: a + (b - a) * p


def back_out(p, s=1.4):
    p -= 1
    return 1 + (s + 1) * p ** 3 + s * p ** 2


def hexrgb(h):
    h = h.lstrip('#'); return tuple(int(h[i:i + 2], 16) / 255 for i in (0, 2, 4))


def col(rgb, a=1.0):
    return skia.Color4f(rgb[0], rgb[1], rgb[2], a)


def lerp3(a, b, p):
    return tuple(mix(x, y, p) for x, y in zip(a, b))


C_STAGE, C_IVORY, C_LIME, C_MUTE, C_CORAL, C_CLOAK = map(hexrgb, (STAGE, IVORY, LIMELIGHT, MUTE, CORAL, CLOAK))
C_INK = hexrgb('#0A0A0A')

# ---------------- type ----------------
from fontTools.pens.basePen import BasePen
from fontTools.ttLib import TTFont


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


_fonts = {}


def letters(text, size, x, base, path, track=0.0):
    """[(skia.Path, x)] per character, and the total advance"""
    if path not in _fonts:
        f = TTFont(path); _fonts[path] = (f.getGlyphSet(), f.getBestCmap(), f['head'].unitsPerEm, f)
    gs, cmap, upm, f = _fonts[path]; k = size / upm; out = []
    for ch in text:
        g = gs[cmap[ord(ch)]]
        p = skia.Path(); g.draw(SkPen(gs, p, k, x, base)); out.append((p, x))
        x += g.width * k + track * size
    return out, x - track * size


def text_w(text, size, path, track=0.0):
    return letters(text, size, 0, 0, path, track)[1]


def cap_h(path, size):
    letters('A', 1, 0, 0, path)
    f = _fonts[path][3]; return f['OS/2'].sCapHeight / f['head'].unitsPerEm * size


SG5, SG6, SYNE = font(500), font(600), gfont('Syne', 800)

# ---------------- 1. the notice ----------------
HEAD_SIZE = 46
HEADING = 'Use with a keyboard, mouse or phone'
HEAD_L, _hw = letters(HEADING, HEAD_SIZE, 0, 0, SG6, -0.01)
HDG_X = CXs - _hw / 2; HDG_Y = CYs - 150
HEAD_L, _ = letters(HEADING, HEAD_SIZE, HDG_X, HDG_Y, SG6, -0.01)
COL_X = [CXs - 330, CXs, CXs + 330]; ICON_Y = CYs + 6
LABELS = ['Controller', 'Keyboard & mouse', 'Phone']
LAB_SIZE = 25
LAB_L = [letters(s, LAB_SIZE, x - text_w(s, LAB_SIZE, SG5) / 2, ICON_Y + 112, SG5)[0] for s, x in zip(LABELS, COL_X)]
NOPE = 'Not supported'
NOPE_L = letters(NOPE, 20, COL_X[0] - text_w(NOPE, 20, SG5) / 2, ICON_Y + 142, SG5)[0]


def rr(x0, y0, x1, y1, r):
    p = skia.Path(); p.addRRect(skia.RRect.MakeRectXY(skia.Rect(x0, y0, x1, y1), r, r)); return p


def seg(path, a, b):
    path.moveTo(*a); path.lineTo(*b)


def icon_paths(i):
    """(stroke path, fill path) of icon i in px around (0, 0)"""
    s = skia.Path(); f = skia.Path()
    if i == 0:   # controller
        body = rr(-64, -36, 64, 20, 28)
        for gx in (-42, 42):
            g = skia.Path(); g.addCircle(gx, 16, 25); body = skia.Op(body, g, skia.PathOp.kUnion_PathOp)
        s.addPath(body)
        seg(s, (-48, -10), (-26, -10)); seg(s, (-37, -21), (-37, 1))
        f.addCircle(30, -16, 5.5); f.addCircle(43, -4, 5.5)
    elif i == 1:  # keyboard + mouse
        s.addPath(rr(-84, -32, 30, 34, 10))
        for row, y in enumerate((-16, -3)):
            for k in range(8):
                f.addCircle(-69 + k * 13.6 + (row * 5), y, 3.2)
        seg(s, (-50, 18), (-4, 18))
        s.addPath(rr(50, -34, 88, 30, 19)); seg(s, (69, -34), (69, -14))
    else:         # phone
        s.addPath(rr(-32, -56, 32, 56, 13)); seg(s, (-9, -43), (9, -43)); seg(s, (-12, 45), (12, 45))
    return s, f


ICONS = [icon_paths(i) for i in range(3)]
BADGE = [(78, -44), (100, -44), (48, -58)]   # badge centres relative to each icon


def draw_notice(c, t):
    gone = smooth(lin(t, *N_OUT))
    if gone >= 1:
        return
    lift = -26 * cubic_out(lin(t, *N_OUT))
    alive = 1 - gone
    # heading
    q = lin(t, HEAD, HEAD + 0.8)
    if q > 0:
        c.save(); c.translate(0, (1 - expo_out(q)) * 22 + lift)
        p = skia.Paint(AntiAlias=True, Color4f=col(C_IVORY, smooth(clamp(q * 1.6)) * alive))
        for lp, _ in HEAD_L:
            c.drawPath(lp, p)
        c.restore()
    for i in range(3):
        q = lin(t, ICON[i] - 0.25, ICON[i] + 0.55)
        if q <= 0:
            continue
        a = smooth(clamp(q * 2.2)) * alive
        dim = 1 - 0.5 * smooth(lin(t, STRIKE + 0.1, STRIKE + 0.5)) if i == 0 else 1
        rise = (1 - expo_out(q)) * 30
        sc = mix(0.9, 1.0, expo_out(q))
        c.save(); c.translate(COL_X[i], ICON_Y + rise + lift); c.scale(sc, sc)
        sp, fp = ICONS[i]
        st = skia.Paint(AntiAlias=True, Style=skia.Paint.kStroke_Style, StrokeWidth=7, StrokeCap=skia.Paint.kRound_Cap,
                        StrokeJoin=skia.Paint.kRound_Join, Color4f=col(C_IVORY, a * dim))
        c.drawPath(sp, st); c.drawPath(fp, skia.Paint(AntiAlias=True, Color4f=col(C_IVORY, a * dim)))
        if i == 0:   # the strike, drawn corner to corner, with a Stage halo so it cuts the icon
            k = expo_out(lin(t, STRIKE, STRIKE + 0.34))
            if k > 0:
                a0, b0 = (-74, -50), (74, 50)
                e = (mix(a0[0], b0[0], k), mix(a0[1], b0[1], k))
                halo = skia.Paint(AntiAlias=True, Style=skia.Paint.kStroke_Style, StrokeWidth=19, StrokeCap=skia.Paint.kRound_Cap,
                                  Color4f=col(C_STAGE, a))
                c.drawLine(*a0, *e, halo)
                c.drawLine(*a0, *e, skia.Paint(AntiAlias=True, Style=skia.Paint.kStroke_Style, StrokeWidth=7,
                                               StrokeCap=skia.Paint.kRound_Cap, Color4f=col(C_CORAL, a)))
        # badge: a pop just after the icon lands (the controller's after its strike)
        bt = (STRIKE + 0.2) if i == 0 else ICON[i] + 0.16
        b = lin(t, bt, bt + 0.42)
        if b > 0:
            bx, by = BADGE[i]; r = 16 * back_out(b, 2.2)
            bc = C_CORAL if i == 0 else C_LIME
            c.drawCircle(bx, by, r + 4, skia.Paint(AntiAlias=True, Color4f=col(C_STAGE, a)))
            c.drawCircle(bx, by, r, skia.Paint(AntiAlias=True, Color4f=col(bc, a)))
            mk = skia.Paint(AntiAlias=True, Style=skia.Paint.kStroke_Style, StrokeWidth=3.6, StrokeCap=skia.Paint.kRound_Cap,
                            StrokeJoin=skia.Paint.kRound_Join, Color4f=col(C_STAGE, a))
            c.save(); c.translate(bx, by); c.scale(max(0.01, r / 16), max(0.01, r / 16))
            m = skia.Path()
            if i == 0:
                seg(m, (-5.5, -5.5), (5.5, 5.5)); seg(m, (5.5, -5.5), (-5.5, 5.5))
            else:
                m.moveTo(-6.5, 0.5); m.lineTo(-2, 5); m.lineTo(7, -5)
            c.drawPath(m, mk); c.restore()
        c.restore()
        # label
        lq = lin(t, ICON[i] + 0.1, ICON[i] + 0.7)
        if lq > 0:
            c.save(); c.translate(0, (1 - cubic_out(lq)) * 10 + lift)
            p = skia.Paint(AntiAlias=True, Color4f=col(C_MUTE if i == 0 else C_IVORY, smooth(lq) * alive * (0.7 if i == 0 else 0.92)))
            for lp, _ in LAB_L[i]:
                c.drawPath(lp, p)
            if i == 0:
                nq = lin(t, STRIKE + 0.3, STRIKE + 0.9)
                p2 = skia.Paint(AntiAlias=True, Color4f=col(C_CORAL, smooth(nq) * alive * 0.9))
                for lp, _ in NOPE_L:
                    c.drawPath(lp, p2)
            c.restore()


# ---------------- 2. Encore ----------------
S = 3.0                                    # px per mark unit, centred hero (outer ring 240 px)
FINAL_SCALE = 1.9
_gl, WORD_W, XH, CAP = word_glyphs(size=100.0)


def lockup_layout(scale):
    mh = (EXTENT[3] - EXTENT[1]) * scale
    cap = mh / LOCK_MARK
    size = cap / CAP * 100.0
    gap = LOCK_GAP * mh
    ww = WORD_W * size / 100.0
    left = CXs - (mh + gap + ww) / 2
    base = CYs + (XH * size / 100.0) / 2
    return left + mh / 2, left + mh + gap, base, size


MCX_F, WORD_X, BASE, WSIZE = lockup_layout(FINAL_SCALE)
WORD_L, _ = letters('encore', WSIZE, WORD_X, BASE, SG6, TRACK)
TAG_SIZE = WSIZE * 0.2
TAG_L, _ = letters(TAGLINE, TAG_SIZE, CXs - text_w(TAGLINE, TAG_SIZE, SG5, 0.01) / 2, BASE + WSIZE * 0.62, SG5, 0.01)


def stroke_fill(path, width, cap=skia.Paint.kRound_Cap):
    d = skia.Path()
    skia.Paint(Style=skia.Paint.kStroke_Style, StrokeWidth=width, StrokeCap=cap, StrokeJoin=skia.Paint.kRound_Join).getFillPath(path, d)
    return d


def mark_paths(bar_to, ring_to, head_x):
    """(body, head) in mark units: bar drawn from its left end to bar_to, ring swept from 3 o'clock to ring_to deg"""
    body = skia.Path()
    if bar_to > BAR[0] + 0.01:
        b = skia.Path(); b.moveTo(BAR[0], CY); b.lineTo(bar_to, CY)
        body = stroke_fill(b, STROKE, skia.Paint.kButt_Cap)
    if ring_to > 0.5:
        r = skia.Path(); r.addArc(skia.Rect(CX - RING, CY - RING, CX + RING, CY + RING), 0, -ring_to)
        body = skia.Op(body, stroke_fill(r, STROKE), skia.PathOp.kUnion_PathOp)
    hole = skia.Path(); hole.addCircle(head_x, CY, HEAD_R + KNOCK)
    body = skia.Op(body, hole, skia.PathOp.kDifference_PathOp)
    head = skia.Path(); head.addCircle(head_x, CY, HEAD_R)
    return body, head


def mark_state(t):
    """where the e is in its build at time t: bar end, ring sweep, playhead x"""
    bq = lin(t, *BAR_T); be = quint_io(bq) if bq < 1 else 1
    bar_to = mix(BAR[0], BAR[1], be)
    head_x = min(mix(BAR[0], BAR[1], quint_io(clamp(bq * 1.05))), HEAD_X) if bq > 0 else BAR[0]
    head_x = mix(head_x, HEAD_X, smooth(lin(t, BAR_T[1] - 0.1, BAR_T[1] + 0.2)))
    rq = lin(t, *RING_T)
    ring_to = END * (cubic_out(rq) * 0.35 + quint_io(rq) * 0.65)
    return bar_to, ring_to, head_x


def encore_xf(t):
    """(mark centre x, mark centre y, px per unit) on screen"""
    sl = expo_out(lin(t, SLIDE, SLIDE + 1.05))
    sc = mix(S, FINAL_SCALE, sl)
    cx = mix(CXs, MCX_F, sl)
    # the dot starts alone at the bar's left end: keep the camera on it, then let the mark settle into the centre
    settle = smooth(lin(t, DOT, BAR_T[1] + 0.2))
    cx += (1 - settle) * (CX - BAR[0]) * S * 0.55
    return cx, CYs, sc


def draw_encore(c, t, dot_free):
    if t < DOT - 0.05:
        return
    recede = smooth(lin(t, C0, C0 + 0.6))
    a_all = 1 - recede
    zoom = 1 - 0.07 * recede
    bar_to, ring_to, head_x = mark_state(t)
    cx, cy, sc = encore_xf(t)
    c.save(); c.translate(CXs, CYs); c.scale(zoom, zoom); c.translate(-CXs, -CYs)
    if a_all > 0.001:
        body, head = mark_paths(bar_to, ring_to, head_x)
        c.save(); c.translate(cx, cy); c.scale(sc, sc); c.translate(-CX, -CY)
        bl = math.exp(-max(0, t - BLOOM) * 2.4) if t >= BLOOM else 0
        if bl > 0.01:   # the e flashes warm as it closes
            c.drawPath(body, skia.Paint(AntiAlias=True, Color4f=col(C_LIME, 0.45 * bl * a_all), BlendMode=skia.BlendMode.kPlus,
                                        MaskFilter=skia.MaskFilter.MakeBlur(skia.kNormal_BlurStyle, 4)))
        c.drawPath(body, skia.Paint(AntiAlias=True, Color4f=col(lerp3(C_IVORY, (1, 0.97, 0.92), 0.6 * bl), a_all)))
        c.restore()
        # the word
        for j, (lp, lx) in enumerate(WORD_L):
            q = lin(t, LETTER0 + j * LETTER_STEP, LETTER0 + j * LETTER_STEP + 0.8)
            if q <= 0:
                continue
            rise = (1 - expo_out(q)) * WSIZE * 0.6
            c.save(); c.clipRect(skia.Rect(0, 0, W, BASE + WSIZE * 0.05)); c.translate(0, rise)
            c.drawPath(lp, skia.Paint(AntiAlias=True, Color4f=col(C_IVORY, smooth(clamp(q * 2.4)) * a_all))); c.restore()
        q = lin(t, TAG, TAG + 0.85)
        if q > 0:
            c.save(); c.translate(0, (1 - cubic_out(q)) * 12)
            p = skia.Paint(AntiAlias=True, Color4f=col(C_MUTE, smooth(q) * 0.92 * a_all))
            for lp, _ in TAG_L:
                c.drawPath(lp, p)
            c.restore()
    c.restore()
    if not dot_free:   # the playhead (until it lifts out for Cloak)
        pop = back_out(lin(t, DOT - 0.05, DOT + 0.4), 2.6)
        hx = cx + (head_x - CX) * sc; r = HEAD_R * sc * pop
        draw_dot(c, t, hx, cy, r, C_LIME, glow=0.35 + 0.9 * (math.exp(-(t - DOT) * 3) if t > DOT else 0)
                 + (0.8 * math.exp(-(t - BLOOM) * 2.2) if t > BLOOM else 0))


def draw_dot(c, t, x, y, r, rgb, glow=0.35, a=1.0):
    if r <= 0.2:
        return
    g = skia.GradientShader.MakeRadial(skia.Point(x, y), r * 5, [col(rgb, 0.32 * glow * a), col(rgb, 0)], [0, 1])
    c.drawCircle(x, y, r * 5, skia.Paint(AntiAlias=True, Shader=g, BlendMode=skia.BlendMode.kPlus))
    c.drawCircle(x, y, r, skia.Paint(AntiAlias=True, Color4f=col(rgb, a)))


# ---------------- 3. Powered by Cloak ----------------
CL_SIZE = 210
O_R = cap_h(SYNE, CL_SIZE) * 0.565         # the face with its ivory outline stands a touch taller than the caps, like the Cloak Studios lockup
_cl_w = text_w('CL', CL_SIZE, SYNE, -0.01); _ak_w = text_w('AK', CL_SIZE, SYNE, -0.01)
O_GAP = CL_SIZE * 0.05
_total = _cl_w + O_GAP + 2 * O_R + O_GAP + _ak_w
CL_X = CXs - _total / 2
O_X = CL_X + _cl_w + O_GAP + O_R
AK_X = O_X + O_R + O_GAP
CLOAK_CAP = cap_h(SYNE, CL_SIZE)
CL_BASE = CYs + 40 + CLOAK_CAP / 2
O_Y = CL_BASE - CLOAK_CAP / 2
CL_L, _ = letters('CL', CL_SIZE, CL_X, CL_BASE, SYNE, -0.01)
AK_L, _ = letters('AK', CL_SIZE, AK_X, CL_BASE, SYNE, -0.01)
PB_SIZE = 34
PB_L, _ = letters('Powered by', PB_SIZE, CXs - text_w('Powered by', PB_SIZE, SG5) / 2, CL_BASE - CLOAK_CAP - 58, SG5)


def blob(r):
    """Cloak's O (lowtide/assets/cloak-o.svg), 40 grid scaled to radius r around (0, 0)"""
    k = r / 16.5
    p = skia.Path()
    pts = [(20, 3.5), (30, 3, 37, 10.5, 36.6, 20.4), (36.2, 30.4, 29.4, 36.8, 19.6, 36.5), (10, 36.2, 3.2, 29.6, 3.5, 19.8),
           (3.8, 10.6, 10.6, 4, 20, 3.5)]
    f = lambda x, y: ((x - 20) * k, (y - 20) * k)
    p.moveTo(*f(*pts[0]))
    for q in pts[1:]:
        p.cubicTo(*f(q[0], q[1]), *f(q[2], q[3]), *f(q[4], q[5]))
    p.close(); return p


def dot_flight(t):
    """the playhead's way from the lockup to Cloak's O: (x, y, r, colour mix)"""
    bar_to, ring_to, head_x = mark_state(t)
    cx, cy, sc = encore_xf(C0)
    zoom = 1 - 0.07 * smooth(lin(t, C0, C0 + 0.6))
    sx = CXs + (cx + (head_x - CX) * sc - CXs) * zoom; sy = cy
    q = lin(t, C0 + 0.1, LAND)
    e = quint_io(q)
    x = mix(sx, O_X, e); y = mix(sy, O_Y, e) - math.sin(math.pi * e) * 110   # a small arc up and over
    r = mix(HEAD_R * sc * zoom, O_R, smooth(lin(t, C0 + 0.35, LAND)))
    return x, y, r, smooth(lin(t, C0 + 0.3, LAND - 0.05))


def lids(t, s, dur):
    """Vela Keys intro.js blink(): scaleY 1 -> .1 (35%) -> .1 (50%) -> 1, ease-in-out per segment"""
    q = (t - s) / dur
    if q <= 0 or q >= 1:
        return 1.0
    io = lambda u: u * u * (3 - 2 * u)
    if q < 0.35:
        return 1 - 0.9 * io(q / 0.35)
    if q < 0.5:
        return 0.1
    return 0.1 + 0.9 * io((q - 0.5) / 0.5)


def draw_cloak(c, t):
    if t < C0:
        return
    out = smooth(lin(t, *FADE))
    a = 1 - out
    x, y, r, cm = dot_flight(t)
    rgb = lerp3(C_LIME, C_CLOAK, cm)
    # letters slide out from behind the face
    s = expo_out(lin(t, *SPLIT))
    if s > 0:
        p = skia.Paint(AntiAlias=True, Color4f=col(C_IVORY, smooth(clamp(s * 3)) * a))
        c.save(); c.clipRect(skia.Rect(0, 0, O_X - O_R * 0.2, Hh)); c.translate((1 - s) * (_cl_w + O_GAP + O_R), 0)
        for lp, _ in CL_L:
            c.drawPath(lp, p)
        c.restore()
        c.save(); c.clipRect(skia.Rect(O_X + O_R * 0.2, 0, W, Hh)); c.translate(-(1 - s) * (_ak_w * 0.6 + O_GAP + O_R), 0)
        for lp, _ in AK_L:
            c.drawPath(lp, p)
        c.restore()
    q = lin(t, POWERED, POWERED + 0.7)
    if q > 0:
        c.save(); c.translate(0, (1 - cubic_out(q)) * 10)
        p = skia.Paint(AntiAlias=True, Color4f=col(C_MUTE, smooth(q) * 0.95 * a))
        for lp, _ in PB_L:
            c.drawPath(lp, p)
        c.restore()
    # the face
    landed = t >= LAND
    k = t - LAND
    sq = 0.14 * math.exp(-k * 7) * math.cos(k * 26) if landed else 0      # squash and settle on landing
    glow = 0.5 + (0.9 * math.exp(-k * 3) if landed else 0.4)
    g = skia.GradientShader.MakeRadial(skia.Point(x, y), r * 4.2, [col(rgb, 0.22 * glow * a), col(rgb, 0)], [0, 1])
    c.drawCircle(x, y, r * 4.2, skia.Paint(AntiAlias=True, Shader=g, BlendMode=skia.BlendMode.kPlus))
    c.save(); c.translate(x, y); c.scale(1 + sq, 1 - sq)
    morph = smooth(lin(t, LAND - 0.25, LAND))
    if morph < 1:
        c.drawCircle(0, 0, r, skia.Paint(AntiAlias=True, Color4f=col(rgb, a * (1 - morph))))
    if morph > 0:
        c.drawPath(blob(r), skia.Paint(AntiAlias=True, Color4f=col(rgb, a * morph)))
    # the outline from the Cloak Studios lockup: ivory, 3.6 on the 40 grid
    if morph > 0:
        c.drawPath(blob(r), skia.Paint(AntiAlias=True, Style=skia.Paint.kStroke_Style, StrokeWidth=3.6 * r / 16.5,
                                       StrokeJoin=skia.Paint.kRound_Join, Color4f=col(C_IVORY, a * morph)))
    # eyes: open on landing, then the Cloak Studios blink (lids to 10% at 35%, held to 50%, ease-in-out), twice
    eo = back_out(lin(t, LAND + 0.08, LAND + 0.4), 2)
    if eo > 0:
        ek = r / 16.5
        lid = min(lids(t, BLINK, 0.19), lids(t, BLINK2, 0.15))
        ink = skia.Paint(AntiAlias=True, Color4f=col(C_INK, a))
        c.save(); c.translate(0, -1 * ek); c.scale(1, max(0.01, eo * lid))
        for ex in (-5.8, 5.8):
            c.drawOval(skia.Rect((ex - 2.5) * ek, -3.6 * ek, (ex + 2.5) * ek, 3.6 * ek), ink)
        c.restore()
    c.restore()


# ---------------- the stage under everything ----------------
rng = np.random.default_rng(11)
DUST = [dict(x=rng.uniform(-620, 620), y=rng.uniform(-420, 520), z=rng.uniform(0.5, 1.6), ph=rng.uniform(0, 6.28),
             v=rng.uniform(10, 30), s=rng.uniform(0.7, 1.8)) for _ in range(80)]
yy, xx = np.mgrid[0:Hh, 0:W].astype(np.float32)
VIGNETTE = (1 - 0.6 * np.clip((((xx - CXs) / (W * 0.62)) ** 2 + ((yy - CYs * 0.96) / (Hh * 0.66)) ** 2) - 0.12, 0, 1) ** 1.15)[..., None]
del yy, xx


def stage_light(t):
    """one light for the whole piece: low for the notice, dims in the breath, opens up for Encore, warms for Cloak"""
    lvl = 0.55 * smooth(lin(t, 0.1, 1.2))
    lvl *= 1 - 0.45 * smooth(lin(t, N_OUT[0], N_OUT[1] + 0.3))
    lvl += 0.75 * smooth(lin(t, DOT - 0.2, BLOOM)) + 0.35 * (math.exp(-(t - BLOOM) * 1.6) if t > BLOOM else 0)
    lvl *= 1 - smooth(lin(t, *FADE))
    warm = smooth(lin(t, C0, LAND + 0.4))
    return lvl, lerp3(C_LIME, C_CLOAK, warm * 0.7)


def draw(c, t):
    c.clear(col(C_STAGE))
    up = smooth(lin(t, 0, UP))
    cam = 1 + 0.03 * (t / FADE[1])            # one slow push-in across the whole opening: it reads as one shot
    lvl, lrgb = stage_light(t)
    if lvl > 0:
        g = skia.GradientShader.MakeRadial(skia.Point(CXs, CYs - 70), 820, [col(lrgb, 0.11 * lvl), col(lrgb, 0.035 * lvl), col(lrgb, 0)], [0, 0.45, 1])
        c.save(); c.scale(1.35, 1.0); c.translate(-CXs * 0.35 / 1.35, 0)
        c.drawRect(skia.Rect(0, 0, W * 1.2, Hh), skia.Paint(Shader=g)); c.restore()
        beam = skia.GradientShader.MakeLinear([skia.Point(0, 0), skia.Point(0, Hh * 0.8)], [col(lrgb, 0.05 * lvl), col(lrgb, 0)])
        bp = skia.Path(); bp.moveTo(CXs - 130, -10); bp.lineTo(CXs + 130, -10); bp.lineTo(CXs + 600, Hh); bp.lineTo(CXs - 600, Hh); bp.close()
        c.drawPath(bp, skia.Paint(Shader=beam, AntiAlias=True, MaskFilter=skia.MaskFilter.MakeBlur(skia.kNormal_BlurStyle, 60)))
        for d in DUST:
            yv = d['y'] - d['v'] * t
            yv = (yv + 470) % 990 - 470
            da = 0.3 * min(1, lvl) * (0.5 + 0.5 * math.sin(t * 2.0 + d['ph'])) * clamp(1 - abs(d['x']) / 640)
            c.drawCircle(CXs + d['x'] + 10 * math.sin(t * 0.6 + d['ph']), CYs + yv, d['s'] * d['z'], skia.Paint(AntiAlias=True, Color4f=col(lrgb, da)))
    c.save(); c.translate(CXs, CYs); c.scale(cam, cam); c.translate(-CXs, -CYs)
    c.save(); c.translate(CXs, CYs); c.scale(1.22, 1.22); c.translate(-CXs, -CYs + 12); draw_notice(c, t); c.restore()
    draw_encore(c, t, dot_free=t >= C0)
    draw_cloak(c, t)
    c.restore()
    if up < 1:
        c.drawRect(skia.Rect(0, 0, W, Hh), skia.Paint(Color4f=col((0, 0, 0), 1 - up)))


def frame_rgb(t, n=1, shutter=0.5 / FPS, grain_seed=0):
    surf = skia.Surface(W, Hh); acc = np.zeros((Hh, W, 3), np.float32)
    for s in range(n):
        ts = t + (shutter * (s + 0.5) / n if n > 1 else 0)
        draw(surf.getCanvas(), ts)
        acc += surf.makeImageSnapshot().toarray(colorType=skia.kRGBA_8888_ColorType)[..., :3].astype(np.float32)
    img = acc / n
    out = smooth(lin(t, *FADE))
    stage = np.array([v * 255 for v in C_STAGE], np.float32)
    v = 1 - (1 - VIGNETTE) * (1 - out)        # vignette lifts with the fade: the last frames are flat Stage, like the loader
    img = stage + (img - stage) * v
    amt = (1 - out) * smooth(lin(t, 0, UP))
    if amt > 0:   # fine grain, light enough to survive the encode without turning to mush
        img += np.random.default_rng(grain_seed).normal(0, 1.3, (Hh, W, 1)).astype(np.float32) * amt
    img += np.random.default_rng(grain_seed + 99991).uniform(-0.5, 0.5, (Hh, W, 3)).astype(np.float32)   # dither
    return np.clip(img, 0, 255).astype(np.uint8)


def busy(t):
    """motion-blur subframes: more where things move fast"""
    fast = any(i - 0.25 < t < i + 0.45 for i in ICON) or STRIKE < t < STRIKE + 0.4 or DOT - 0.05 < t < SLIDE + 0.6 \
        or LETTER0 < t < LETTER0 + 0.6 or C0 < t < SPLIT[1] or BLINK < t < BLINK2 + 0.2
    if t > FADE[1]:
        return 1
    return 8 if fast else 2


# ---------------- the score ----------------
SR = 48000
SF2 = '/usr/share/sounds/sf2/FluidR3_GM.sf2'
# General MIDI programs in FluidR3 (real recorded instruments)
EP, PIANO, VIBES, MARIMBA, CELESTA, HARP, STRINGS, WARM_PAD, BASS, REV_CYM = 4, 0, 11, 12, 8, 46, 48, 89, 33, 119


def score():
    """the whole opening as notes: [(time, channel, program, note, velocity, length)]; channel 9 = drums"""
    n = []
    add = lambda t, ch, prog, note, vel, ln: n.append((t, ch, prog, note, vel, ln))
    # a warm bed that runs under everything: strings + a soft pad on A, so nothing ever stops and starts
    for note in (45, 52, 57, 61):
        add(0.15, 0, STRINGS, note, 34, 4.6)
    for note in (57, 64):
        add(0.2, 1, WARM_PAD, note, 30, 5.2)
    # 1. notice: marimba notes as each icon lands, rising; a low muted knock for the strike
    add(ICON[0], 2, MARIMBA, 57, 62, 0.6)                    # controller: A3
    add(STRIKE + 0.02, 9, None, 77, 54, 0.2)                 # low wood block: "not this one"
    add(STRIKE + 0.02, 2, MARIMBA, 52, 44, 0.5)
    add(ICON[1], 2, MARIMBA, 64, 66, 0.6); add(ICON[1] + 0.16, 3, VIBES, 76, 40, 1.2)   # E4, then the check
    add(ICON[2], 2, MARIMBA, 69, 70, 0.6); add(ICON[2] + 0.16, 3, VIBES, 81, 44, 1.6)   # A4, then the check
    add(ICON[2] + 0.05, 4, EP, 57, 46, 2.6); add(ICON[2] + 0.05, 4, EP, 64, 42, 2.6); add(ICON[2] + 0.05, 4, EP, 68, 40, 2.6)
    # 2. the breath: the bed changes chord (A -> F#m) and a reversed cymbal draws in towards Encore
    for note in (42, 49, 54, 57, 61):
        add(4.2, 0, STRINGS, note, 30, 2.3)
    add(4.3, 1, WARM_PAD, 54, 28, 2.2); add(4.3, 1, WARM_PAD, 61, 26, 2.2)
    n.append(('revcym', BLOOM))                               # placed so its peak lands on the bloom
    # 3. Encore: a vibraphone note for the playhead, a Rhodes walk under the bar, a harp run round the lens
    add(DOT, 3, VIBES, 81, 62, 2.0)
    for j, note in enumerate((57, 61, 64)):
        add(BAR_T[0] + j * 0.17, 4, EP, note, 48 + j * 6, 1.4)
    run = [57, 59, 61, 64, 66, 69, 71, 73, 76, 78, 81, 83, 85, 88]
    for j, note in enumerate(run):
        f = j / (len(run) - 1)
        add(mix(RING_T[0], RING_T[1] - 0.05, f ** 0.85), 5, HARP, note, int(40 + 45 * f), 1.2)
    # the bloom: A major 9 on Rhodes and piano, strings swell, bass, a soft kick
    for note in (45, 57, 64, 68, 71, 73):
        add(BLOOM, 4, EP, note, 72, 3.0)
    for note in (57, 64, 69, 76):
        add(BLOOM, 6, PIANO, note, 58, 3.0)
    for note in (45, 52, 57, 61, 64, 69):
        add(BLOOM, 0, STRINGS, note, 46, 4.6)
    add(BLOOM, 7, BASS, 33, 92, 2.4)
    add(BLOOM, 9, None, 36, 72, 0.3); add(BLOOM, 9, None, 51, 40, 1.5)   # kick + ride
    for j, note in enumerate((76, 80, 83, 85, 88, 92)):       # celesta, one per letter
        add(LETTER0 + j * LETTER_STEP + 0.04, 8, CELESTA, note, 44, 1.0)
    add(TAG + 0.1, 4, EP, 76, 38, 1.6)
    # 4. Cloak: the bed moves to D (IV) as the playhead lifts, harp glides up with it, then home to A on the face
    for note in (50, 57, 62, 66):
        add(C0, 0, STRINGS, note, 40, LAND - C0 + 0.2)
    for note in (50, 62, 66, 69):
        add(C0 + 0.05, 4, EP, note, 54, 1.4)
    for j, note in enumerate((69, 73, 76, 78, 81)):
        add(C0 + 0.25 + j * 0.11, 5, HARP, note, 46 + j * 6, 1.0)
    for note in (45, 52, 57, 61, 64):
        add(LAND, 0, STRINGS, note, 50, 4.4)
    for note in (45, 57, 61, 64, 69):
        add(LAND, 6, PIANO, note, 64, 4.0)
    add(LAND, 7, BASS, 33, 96, 3.0)
    add(LAND, 9, None, 36, 80, 0.3)
    add(LAND + 0.06, 2, MARIMBA, 76, 66, 0.6); add(LAND + 0.2, 2, MARIMBA, 81, 72, 0.8)    # the face says hi
    add(SPLIT[0] + 0.02, 9, None, 82, 40, 0.3)                # shaker as the letters slide
    # the blink itself is the Vela Keys sound, ported from its audio.js (blink_sfx), not MIDI
    for note in (57, 64, 69, 73):                             # the last chord, left to ring under the loader
        add(HAPPY + 0.5, 4, EP, note, 44, 2.6)
    return n


def render_midi(notes, path_wav):
    import mido
    tpb, tempo = 960, 500000                                  # 1 tick = 1/1920 s
    tick = lambda s: int(round(s * 1920))
    ev = []
    progs = {}
    for e in notes:
        if e[0] == 'revcym':
            continue
        t, ch, prog, note, vel, ln = e
        if prog is not None:
            progs.setdefault(ch, set()).add(prog)
        ev.append((tick(t), 1, ch, prog, note, vel)); ev.append((tick(t + ln), 0, ch, prog, note, 0))
    # one program per channel here, set at the start
    mid = mido.MidiFile(ticks_per_beat=tpb); tr = mido.MidiTrack(); mid.tracks.append(tr)
    tr.append(mido.MetaMessage('set_tempo', tempo=tempo))
    for ch, ps in progs.items():
        assert len(ps) == 1, (ch, ps)
        tr.append(mido.Message('program_change', channel=ch, program=list(ps)[0], time=0))
        tr.append(mido.Message('control_change', channel=ch, control=91, value=70, time=0))   # reverb send
    tr.append(mido.Message('control_change', channel=9, control=91, value=50, time=0))
    tr.append(mido.Message('control_change', channel=0, control=7, value=88, time=0))
    tr.append(mido.Message('control_change', channel=1, control=7, value=70, time=0))
    ev.sort(key=lambda e: (e[0], e[1]))
    now = 0
    for tk, on, ch, prog, note, vel in ev:
        msg = 'note_on' if on else 'note_off'
        tr.append(mido.Message(msg, channel=ch, note=note, velocity=vel, time=tk - now)); now = tk
    with tempfile.TemporaryDirectory() as d:
        mp = os.path.join(d, 's.mid'); mid.save(mp)
        subprocess.run(['fluidsynth', '-ni', '-g', '0.6', '-r', str(SR), '-o', 'synth.reverb.room-size=0.62',
                        '-o', 'synth.reverb.width=0.9', '-o', 'synth.reverb.level=0.75', '-o', 'synth.chorus.active=0',
                        '-F', path_wav, SF2, mp], check=True, capture_output=True)


def read_wav(path):
    with wave.open(path) as w:
        a = np.frombuffer(w.readframes(w.getnframes()), '<i2').astype(np.float32) / 32768
        return a.reshape(-1, w.getnchannels())


def rev_cymbal():
    """FluidR3's reversed cymbal, alone, and where its peak falls (s)"""
    import mido
    mid = mido.MidiFile(ticks_per_beat=960); tr = mido.MidiTrack(); mid.tracks.append(tr)
    tr.append(mido.Message('program_change', channel=0, program=REV_CYM, time=0))
    tr.append(mido.Message('note_on', channel=0, note=60, velocity=70, time=0))
    tr.append(mido.Message('note_off', channel=0, note=60, velocity=0, time=1920 * 4))
    with tempfile.TemporaryDirectory() as d:
        mp = os.path.join(d, 'c.mid'); wp = os.path.join(d, 'c.wav'); mid.save(mp)
        subprocess.run(['fluidsynth', '-ni', '-g', '0.6', '-r', str(SR), '-o', 'synth.reverb.active=0', '-o', 'synth.chorus.active=0',
                        '-F', wp, SF2, mp], check=True, capture_output=True)
        a = read_wav(wp)
    env = np.abs(a).max(1)
    pk = int(np.argmax(env))
    a = a[:pk + int(0.02 * SR)]
    a *= np.minimum(1, (len(a) - np.arange(len(a))) / (0.02 * SR))[:, None]   # cut just after the peak: no click
    return a, pk / SR


# ---------------- the blink, as Vela Keys plays it ----------------
# A straight port of red-light-riviera lowtide/js/audio.js sfx.blink and its "glass" space:
# a soft felt tick as the lids close, and a water-drop note as they open, D6 then A6.
def _perc(n, at, a, peak, d):
    """WebAudio perc(): exponential ramp 0.0001 -> peak over a, then -> 0.0001 over d"""
    t = np.arange(n) / SR - at
    up = 0.0001 * (peak / 0.0001) ** np.clip(t / a, 0, 1)
    dn = peak * (0.0001 / peak) ** np.clip((t - a) / d, 0, 1)
    e = np.where(t < a, up, dn)
    e[t < 0] = 0
    e[t > a + d] = 0
    return e.astype(np.float32)


def _glass_ir(sec=3.0, shape=2.6, pre=0.014, damp=9500):
    """audio.js impulse(): damped noise with a falling cutoff, plus nine early reflections"""
    rng = np.random.default_rng(31)
    n = int(SR * sec); p0 = int(SR * pre); ir = np.zeros((n, 2), np.float32)
    for ch in range(2):
        x = np.arange(n - p0) / (n - p0)
        fc = damp * (1 - 0.88 * x); al = np.exp(-2 * np.pi * fc / SR)
        src = (rng.uniform(-1, 1, n - p0) * (1 - x) ** shape) * (1 - al)
        lp = 0.0; out = np.empty(n - p0, np.float32)
        for i in range(n - p0):
            lp = src[i] + al[i] * lp; out[i] = lp
        ir[p0:, ch] = out
        for e in range(9):
            at = int(SR * (pre + 0.003 + rng.uniform() * 0.045))
            ir[at, ch] += (1 if rng.uniform() < 0.5 else -1) * (0.6 - e * 0.05)
    return ir / np.sqrt((ir ** 2).sum() / 2)        # the convolver's own normalization, roughly


def blink_sfx(n, t, ms, note, v):
    """dry, wet: mono dry voices (centre) and the bus sent into glass"""
    from scipy.signal import butter, sosfilt
    shut, opn = t + ms * 0.0003, t + ms * 0.0006
    T = np.arange(n) / SR
    rng = np.random.default_rng(int(note))
    kg = _perc(n, shut, 0.0008, 0.09 * v, 0.02)
    k = sosfilt(butter(1, [1500 / 1.4 ** 0.5 / 1.2, 1500 * 1.4 ** 0.5 * 1.2], 'bp', fs=SR, output='sos'),
                rng.uniform(-1, 1, n).astype(np.float32)) * kg
    # sine 430 -> 300 Hz over 30 ms (exponential), from the shut
    tt = np.clip(T - shut, 0, None)
    f1 = 430 * (300 / 430) ** np.clip(tt / 0.03, 0, 1)
    ph1 = 2 * np.pi * np.cumsum(f1) / SR
    kt = np.sin(ph1) * _perc(n, shut, 0.001, 0.05 * v, 0.03)
    # the drop: sine from 0.7 f up to f in 28 ms, and a faint 2.01 f partial
    f = 440 * 2 ** ((note - 69) / 12)
    to = np.clip(T - opn, 0, None)
    fo = f * 0.7 * (1 / 0.7) ** np.clip(to / 0.028, 0, 1)
    o = np.sin(2 * np.pi * np.cumsum(fo) / SR) * _perc(n, opn, 0.001, 0.095 * v, 0.17)
    o2 = np.sin(2 * np.pi * f * 2.01 * to) * _perc(n, opn, 0.001, 0.016 * v, 0.05)
    dry = (k + kt + o + o2).astype(np.float32)
    wet = (k * 0.2 + o * 0.55).astype(np.float32)
    return dry, wet


def blink_track(n):
    from scipy.signal import fftconvolve
    dry = np.zeros(n, np.float32); wet = np.zeros(n, np.float32)
    for t, ms, note, v in ((BLINK, 190, 86, 1.0), (BLINK2, 150, 93, 0.8)):   # D6, then A6, as in Vela Keys
        d, w = blink_sfx(n, t, ms, note, v); dry += d; wet += w
    ir = _glass_ir()
    out = np.repeat(dry[:, None], 2, 1)
    for ch in range(2):
        out[:, ch] += 0.55 * fftconvolve(wet, ir[:, ch])[:n]
    return out


def opening_audio():
    from scipy.signal import butter, sosfilt
    n = int(DUR * SR)
    with tempfile.TemporaryDirectory() as d:
        p = os.path.join(d, 'score.wav'); render_midi(score(), p); a = read_wav(p)
    buf = np.zeros((n, 2), np.float32); m = min(n, len(a)); buf[:m] = a[:m]
    cym, pk = rev_cymbal()
    st = int((BLOOM - pk) * SR)
    seg = cym[max(0, -st):]; st = max(0, st)
    buf[st:st + len(seg)] += seg * 0.55
    # gentle master: take the mud out below 35 Hz, a soft glue compressor, then peak at -3 dBFS
    buf = sosfilt(butter(2, 35, 'hp', fs=SR, output='sos'), buf, axis=0).astype(np.float32)
    lvl = np.sqrt(sosfilt(butter(1, 8, 'lp', fs=SR, output='sos'), (buf ** 2).mean(1)) + 1e-9)
    thr = np.percentile(lvl, 99) * 0.6
    gain = np.where(lvl > thr, (thr / lvl) ** 0.4, 1.0).astype(np.float32)
    buf *= gain[:, None]
    tail = np.arange(n) / SR
    buf *= np.clip((DUR - tail) / 1.2, 0, 1)[:, None] ** 2   # the last chord fades out under the loader
    buf *= 10 ** (-3 / 20) / max(1e-6, np.abs(buf).max())
    # the Cloak Studios blink on top of the mastered score, at the level it has against the Vela intro
    bl = blink_track(n)
    buf += bl * (BLINK_LVL / max(1e-6, np.abs(bl).max()))
    buf *= min(1.0, 10 ** (-1 / 20) / max(1e-6, np.abs(buf).max()))
    return buf


def write_wav(path, a):
    pcm = (np.clip(a, -1, 1) * 32767).astype('<i2')
    with wave.open(path, 'wb') as w:
        w.setnchannels(2); w.setsampwidth(2); w.setframerate(SR); w.writeframes(pcm.tobytes())


# ---------------- Store art ----------------
def store_art(path):
    """1600x900 hero for the Store: the mark big on the right in the light, the left left clear for Ludo's lockup"""
    sw, sh = 1600, 900
    surf = skia.Surface(sw, sh); c = surf.getCanvas(); c.clear(col(C_STAGE))
    g = skia.GradientShader.MakeRadial(skia.Point(1100, 380), 820, [col(C_LIME, 0.15), col(C_LIME, 0.045), col(C_LIME, 0)], [0, 0.45, 1])
    c.drawRect(skia.Rect(0, 0, sw, sh), skia.Paint(Shader=g))
    beam = skia.GradientShader.MakeLinear([skia.Point(0, 0), skia.Point(0, sh * 0.8)], [col(C_LIME, 0.07), col(C_LIME, 0)])
    bp = skia.Path(); bp.moveTo(1000, -10); bp.lineTo(1200, -10); bp.lineTo(1560, sh); bp.lineTo(640, sh); bp.close()
    c.drawPath(bp, skia.Paint(Shader=beam, AntiAlias=True, MaskFilter=skia.MaskFilter.MakeBlur(skia.kNormal_BlurStyle, 50)))
    for d in DUST:
        c.drawCircle(1100 + d['x'] * 0.7, 440 + d['y'] * 0.7, d['s'] * d['z'],
                     skia.Paint(AntiAlias=True, Color4f=col(C_LIME, 0.22 * (0.4 + 0.6 * abs(math.sin(d['ph']))))))
    k = 4.6
    body, head = mark_paths(BAR[1], END, HEAD_X)
    c.save(); c.translate(1100, 450); c.scale(k, k); c.translate(-CX, -CY)
    c.drawPath(body, skia.Paint(AntiAlias=True, Color4f=col(C_IVORY)))
    c.restore()
    draw_dot(c, 0, 1100 + (HEAD_X - CX) * k, 450, HEAD_R * k, C_LIME, glow=1.0)
    img = surf.makeImageSnapshot().toarray(colorType=skia.kRGBA_8888_ColorType)[..., :3].astype(np.float32)
    yy, xx = np.mgrid[0:sh, 0:sw].astype(np.float32)
    v = 1 - 0.55 * np.clip(((xx - 1000) / (sw * 0.75)) ** 2 + ((yy - 430) / (sh * 0.7)) ** 2 - 0.1, 0, 1)
    img = img * v[..., None] + np.random.default_rng(3).normal(0, 1.4, (sh, sw, 1))
    from PIL import Image
    Image.fromarray(np.clip(img, 0, 255).astype(np.uint8)).save(path, quality=90, optimize=True, progressive=True)


def main():
    a = sys.argv[1:]
    if '--still' in a:
        i = a.index('--still'); t = float(a[i + 1]); out = a[i + 2]
        from PIL import Image
        Image.fromarray(frame_rgb(t, busy(t), grain_seed=int(t * FPS))).save(out); return
    if '--art' in a:
        store_art(a[a.index('--art') + 1]); return
    if '--audio' in a:
        write_wav(a[a.index('--audio') + 1], opening_audio())
    if '--video' in a:
        out = a[a.index('--video') + 1]; nf = int(round(DUR * FPS))
        part, parts = (int(a[a.index('--part') + 1]), int(a[a.index('--part') + 2])) if '--part' in a else (0, 1)
        f0, f1 = nf * part // parts, nf * (part + 1) // parts
        ff = subprocess.Popen(['ffmpeg', '-y', '-loglevel', 'error', '-f', 'rawvideo', '-pix_fmt', 'rgb24', '-s', f'{W}x{Hh}',
                               '-r', str(FPS), '-i', '-', '-c:v', 'ffv1', out], stdin=subprocess.PIPE)
        for f in range(f0, f1):
            t = f / FPS
            ff.stdin.write(frame_rgb(t, busy(t), grain_seed=f).tobytes())
            if f % 30 == 0:
                print('frame', f, '/', nf, flush=True)
        ff.stdin.close(); ff.wait()


if __name__ == '__main__':
    main()
