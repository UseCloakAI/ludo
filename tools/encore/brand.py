"""Encore brand geometry, shared by the asset generator (assets.py) and the intro renderer (intro.py).

The mark ("the split e"): a disc of r 40 on Ludo's 100 grid (Ludo's half-disc made whole) sliced into four stems --
vocals, other, drums, bass, top to bottom. The third stem stops short with a round end, which opens a lowercase e and
is the stem you pulled out of the song to hear on its own.
"""
import math, os, subprocess

# ---- palette (sRGB) ----
STAGE = '#0B0A09'      # warm black, every Encore surface starts here
IVORY = '#EDE8DF'      # type and the mono mark
LIMELIGHT = '#FFC27A'  # the one lit moment per screen: the soloed stem, the playhead, the intro's spotlight
STEMS = {              # stem tints, same as the app's FAMILY_COLORS
    'vocals': '#EDE6DA',
    'other': '#A3B8A0',
    'drums': '#D69E82',
    'bass': '#8DAAB9',
}
ORDER = ['vocals', 'other', 'drums', 'bass']   # top to bottom

# ---- mark geometry ----
R, CX, CY, N, GAP = 40.0, 50.0, 50.0, 4, 6.0
H = (2 * R - (N - 1) * GAP) / N          # 15.5: each stem's thickness
OPEN = 2                                  # the stem that stops short (drums): it opens the e
OPEN_TO = 60.0                            # its right end (rounded)


def _xs(y):
    d = math.sqrt(max(0.0, R * R - (y - CY) ** 2))
    return CX - d, CX + d


def band_cmds(i, open_to=OPEN_TO, gap=GAP):
    """Outline of stem i as SVG-style commands: ('M', x, y) ('L', x, y) ('A', r, large, sweep, x, y) ('Z',).
    A horizontal slice of the disc; the open stem ends in a half-round cap at open_to."""
    h = (2 * R - (N - 1) * gap) / N
    ya = CY - R + i * (h + gap); yb = ya + h
    la, ra = _xs(ya); lb, rb = _xs(yb)
    c = [('M', la, ya)]
    if i == OPEN and open_to is not None:
        r = h / 2
        c += [('L', open_to - r, ya), ('A', r, 0, 1, open_to - r, yb)]
    else:
        c += [('L', ra, ya), ('A', R, 0, 1, rb, yb)]
    c += [('L', lb, yb), ('A', R, 0, 1, la, ya), ('Z',)]
    return c


def band_d(i, **kw):
    f = lambda v: f'{v:.2f}'.rstrip('0').rstrip('.')
    out = []
    for c in band_cmds(i, **kw):
        if c[0] == 'A':
            out.append(f'A{f(c[1])} {f(c[1])} 0 {c[2]} {c[3]} {f(c[4])} {f(c[5])}')
        elif c[0] == 'Z':
            out.append('Z')
        else:
            out.append(f'{c[0]}{f(c[1])} {f(c[2])}')
    return ''.join(out)


EXTENT = (CX - R, CY - R, CX + R, CY + R)   # visual box of the glyph

# ---- type ----
HERE = os.path.dirname(os.path.abspath(__file__))
FONT_DIR = os.path.join(HERE, '.fonts')   # fetched on first use, not committed
FONT_URL = 'https://fonts.gstatic.com/s/spacegrotesk/v22/V8mDoQDjQSkFtoMM3T6r8E7mPbF4Cw.woff2'   # Space Grotesk (OFL), variable, latin
TRACK = -0.035   # wordmark tracking, em (Ludo's "ludo" uses the same)
WORD_WEIGHT = 600


def font(weight=WORD_WEIGHT):
    """Path to a static Space Grotesk TTF at this weight."""
    path = os.path.join(FONT_DIR, f'SpaceGrotesk-{weight}.ttf')
    if os.path.exists(path):
        return path
    os.makedirs(FONT_DIR, exist_ok=True)
    var = os.path.join(FONT_DIR, 'SpaceGrotesk.woff2')
    if not os.path.exists(var):
        subprocess.run(['curl', '-sfL', '-o', var, FONT_URL], check=True)
    from fontTools.ttLib import TTFont
    from fontTools.varLib import instancer
    f = TTFont(var); f.flavor = None
    instancer.instantiateVariableFont(f, {'wght': weight}).save(path)
    return path


def word_glyphs(text='encore', size=100.0, weight=WORD_WEIGHT, track=TRACK):
    """[(svg_path_d, advance_x)] for each letter at font size `size`, baseline y=0, plus total width and cap metrics."""
    from fontTools.ttLib import TTFont
    from fontTools.pens.svgPathPen import SVGPathPen
    from fontTools.pens.transformPen import TransformPen
    f = TTFont(font(weight)); gs = f.getGlyphSet(); cmap = f.getBestCmap(); upm = f['head'].unitsPerEm
    k = size / upm; x = 0.0; out = []
    for ch in text:
        name = cmap[ord(ch)]
        pen = SVGPathPen(gs, ntos=lambda v: f'{v:.2f}'.rstrip('0').rstrip('.'))
        gs[name].draw(TransformPen(pen, (k, 0, 0, -k, x, 0)))
        out.append((pen.getCommands(), x))
        x += gs[name].width * k + track * size
    width = x - track * size
    os2 = f['OS/2']
    return out, width, os2.sxHeight * k, os2.sCapHeight * k


# ---- lockup proportions (assets.py and intro.py share them) ----
LOCK_MARK = 1.15   # mark height (disc diameter) = 1.15 x the word's cap height
LOCK_GAP = 0.32    # gap between mark and word = 0.32 x mark height
TAGLINE = 'Every song, in layers.'
