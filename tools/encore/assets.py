"""Writes Encore's brand assets (SVG) into brand/encore/ and the Store art into games/encore/.
Run: python3 tools/encore/assets.py   (needs fonttools; the store hero art.jpg comes from opening.py --art)"""
import os, sys
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from brand import *

ROOT = os.path.abspath(os.path.join(HERE, '..', '..'))
OUT = os.path.join(ROOT, 'brand', 'encore')
STORE = os.path.join(ROOT, 'games', 'encore')
_n = [0]


def glyph_g(fill=IVORY, head=None):
    """The find e: ring + bar in `fill`, the playhead in `head` (or `fill`), with clear space cut around the playhead."""
    _n[0] += 1; mid = f'k{_n[0]}'
    head = head or fill
    s = f'fill="none" stroke="{fill}" stroke-width="{STROKE:g}"'
    return (f'<mask id="{mid}" maskUnits="userSpaceOnUse" x="0" y="0" width="100" height="100">'
            f'<rect width="100" height="100" fill="#fff"/><circle cx="{HEAD_X:g}" cy="{CY:g}" r="{HEAD_R + KNOCK:g}"/></mask>'
            f'<g mask="url(#{mid})"><path {s} stroke-linecap="round" d="{ring_d()}"/><path {s} d="{bar_d()}"/></g>'
            f'<circle cx="{HEAD_X:g}" cy="{CY:g}" r="{HEAD_R:g}" fill="{head}"/>')


def svg(vb, body, title='Encore'):
    return f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="{vb}" role="img" aria-label="{title}">{body}</svg>\n'


def tile(bg=STAGE, fill=IVORY, head=LIMELIGHT, rx=22):
    # same tile as Ludo's mark.svg: 100 grid, rx 22, glyph at 0.7, centred on its visual box.
    # rx=0 for Ludo's own thumbnails: the tile rounds and clips them, so a radius of their own shows as a second corner.
    x0, y0, x1, y1 = EXTENT
    s = 0.7; tx = 50 - s * (x0 + x1) / 2; ty = 50 - s * (y0 + y1) / 2
    return svg('0 0 100 100', f'<rect width="100" height="100"{f' rx="{rx}"' if rx else ''} fill="{bg}"/><g transform="translate({tx:.2f} {ty:.2f}) scale({s})">{glyph_g(fill, head)}</g>')


def lockup(fill=IVORY, head=LIMELIGHT):
    # mark height = LOCK_MARK x the word's cap height, centred on the x-height; gap = LOCK_GAP x mark height
    size = 100.0
    gl, ww, xh, cap = word_glyphs(size=size)
    x0, y0, x1, y1 = EXTENT
    mh = cap * LOCK_MARK; s = mh / (y1 - y0); mw = (x1 - x0) * s
    gap = LOCK_GAP * mh
    cy = -xh / 2                                      # optical centre: middle of the x-height
    top = min(cy - mh / 2, -cap) - 4; bot = max(cy + mh / 2, 24) + 4
    gx = 4 - x0 * s; gy = cy - mh / 2 - y0 * s
    word_x = 4 + mw + gap
    letters = ''.join(f'<path d="{d}"/>' for d, _ in gl)
    W = word_x + ww + 4
    body = (f'<g transform="translate({gx:.2f} {gy - top:.2f}) scale({s:.4f})">{glyph_g(fill, head)}</g>'
            f'<g fill="{fill}" transform="translate({word_x:.2f} {-top:.2f})">{letters}</g>')
    return svg(f'0 0 {W:.1f} {bot - top:.1f}', body)


def wordmark(fill=IVORY):
    gl, ww, xh, cap = word_glyphs(size=100.0)
    asc = max(cap, 72) + 2; desc = 4
    letters = ''.join(f'<path d="{d}"/>' for d, _ in gl)
    return svg(f'0 0 {ww + 4:.1f} {asc + desc:.1f}', f'<g fill="{fill}" transform="translate(2 {asc:.2f})">{letters}</g>')


def main():
    os.makedirs(OUT, exist_ok=True)
    files = {
        'glyph.svg': svg('0 0 100 100', glyph_g()),
        'glyph-color.svg': svg('0 0 100 100', glyph_g(IVORY, LIMELIGHT)),
        'mark.svg': tile(head=IVORY),
        'icon.svg': tile(),
        'mark-light.svg': tile(bg=IVORY, fill=STAGE, head=STAGE),
        'wordmark.svg': wordmark(),
        'wordmark-ink.svg': wordmark(STAGE),
        'lockup.svg': lockup(),
        'lockup-ink.svg': lockup(STAGE, STAGE),
    }
    for n, s in files.items():
        open(os.path.join(OUT, n), 'w').write(s)
    os.makedirs(STORE, exist_ok=True)
    open(os.path.join(STORE, 'icon.svg'), 'w').write(tile(rx=0))
    print('wrote', ', '.join(files), '+ games/encore/icon.svg (square: Ludo rounds it)')


if __name__ == '__main__':
    main()
