"""Encore brand geometry, shared by the asset generator (assets.py) and the opening renderer (opening.py).

The mark ("the find e"): a lowercase e drawn as a search lens with a play bar through it. The ring is the lens (find
any song), the bar is the track's timeline and the Limelight dot on it is the playhead (press play). Built on Ludo's
100 grid: the ring's outer edge is Ludo's r 40 disc, the stroke is 12.
"""
import math, os, re, subprocess

# ---- palette (sRGB) ----
STAGE = '#0B0A09'      # warm black, every Encore surface starts here
IVORY = '#EDE8DF'      # type and the mark
LIMELIGHT = '#FFC27A'  # the one lit thing per screen: the playhead, what's playing now
MUTE = '#958F84'       # secondary type
CORAL = '#E0705A'      # "not this": unsupported input, errors. Never decorative
CLOAK = '#E5603E'      # Cloak's orb orange (the Cloak Studios lockup), only in "Powered by Cloak"

# ---- mark geometry (100 grid) ----
CX, CY = 50.0, 50.0
RING = 34.0            # ring radius to the stroke centre: outer edge 40, like Ludo's disc
STROKE = 12.0
END = 302.0            # the ring runs anticlockwise from 3 o'clock (where it meets the bar) round to here: the e's mouth
BAR = (CX - RING, CX + RING)   # the bar, stroke centre to stroke centre
HEAD_X = 61.0          # playhead on the bar (a little past halfway: the song is playing)
HEAD_R = 9.0           # playhead radius (wider than the bar so it reads as a knob)
KNOCK = 3.0            # clear space around the playhead, cut out of the bar


def pt(a, r=RING):
    """point on the ring at angle a (degrees, anticlockwise from 3 o'clock, as you see it)"""
    return CX + r * math.cos(math.radians(a)), CY - r * math.sin(math.radians(a))


def ring_d(end=END):
    x0, y0 = pt(0); x1, y1 = pt(end)
    large = 1 if end > 180 else 0
    return f'M{x0:.2f} {y0:.2f}A{RING:g} {RING:g} 0 {large} 0 {x1:.2f} {y1:.2f}'


def bar_d():
    return f'M{BAR[0]:g} {CY:g}H{BAR[1]:g}'


EXTENT = (CX - RING - STROKE / 2, CY - RING - STROKE / 2, CX + RING + STROKE / 2, CY + RING + STROKE / 2)

# ---- type ----
HERE = os.path.dirname(os.path.abspath(__file__))
FONT_DIR = os.path.join(HERE, '.fonts')   # fetched on first use, not committed
TRACK = -0.035   # wordmark tracking, em (Ludo's "ludo" uses the same)
WORD_WEIGHT = 600


def gfont(family, weight):
    """Path to a static TTF of a Google Font (OFL) at this weight, fetched once from Google Fonts."""
    name = family.replace(' ', '')
    path = os.path.join(FONT_DIR, f'{name}-{weight}.ttf')
    if os.path.exists(path):
        return path
    os.makedirs(FONT_DIR, exist_ok=True)
    css = subprocess.run(['curl', '-sfL', f'https://fonts.googleapis.com/css2?family={family.replace(" ", "+")}:wght@{weight}'],
                         check=True, capture_output=True, text=True).stdout
    url = re.search(r'url\((https://[^)]+\.ttf)\)', css).group(1)   # curl's user agent gets plain TTF, static weight
    subprocess.run(['curl', '-sfL', '-o', path, url], check=True)
    return path


def font(weight=WORD_WEIGHT):
    return gfont('Space Grotesk', weight)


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


# ---- lockup proportions (assets.py and opening.py share them) ----
LOCK_MARK = 1.15   # mark height (ring's outer diameter) = 1.15 x the word's cap height
LOCK_GAP = 0.32    # gap between mark and word = 0.32 x mark height
TAGLINE = 'Find any song. Press play.'
