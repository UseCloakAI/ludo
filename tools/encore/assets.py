"""Writes Encore's brand assets (SVG) into brand/encore/ and the Store art into games/encore/.
Run: python3 tools/encore/assets.py   (needs fonttools; the store hero art.jpg comes from intro.py --art)"""
import os, sys
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from brand import *

ROOT = os.path.abspath(os.path.join(HERE, '..', '..'))
OUT = os.path.join(ROOT, 'brand', 'encore')
STORE = os.path.join(ROOT, 'games', 'encore')


def glyph_g(colors=None, fill=IVORY):
    ps = []
    for i in range(N):
        c = colors[ORDER[i]] if colors else fill
        ps.append(f'<path fill="{c}" d="{band_d(i)}"/>')
    return ''.join(ps)


def svg(vb, body, title='Encore'):
    return f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="{vb}" role="img" aria-label="{title}">{body}</svg>\n'


def tile(colors=None, bg=STAGE, fill=IVORY):
    # same tile as Ludo's mark.svg: 100 grid, rx 22, glyph at 0.7, centred on its visual box
    x0, y0, x1, y1 = EXTENT
    s = 0.7; tx = 50 - s * (x0 + x1) / 2; ty = 50 - s * (y0 + y1) / 2
    return svg('0 0 100 100', f'<rect width="100" height="100" rx="22" fill="{bg}"/><g transform="translate({tx:.2f} {ty:.2f}) scale({s})">{glyph_g(colors, fill)}</g>')


def lockup(fill=IVORY, colors=None, word=True):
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
    body = (f'<g transform="translate({gx:.2f} {gy - top:.2f}) scale({s:.4f})">{glyph_g(colors, fill)}</g>'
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
        'glyph-color.svg': svg('0 0 100 100', glyph_g(STEMS)),
        'mark.svg': tile(),
        'icon.svg': tile(STEMS),
        'mark-light.svg': tile(bg=IVORY, fill=STAGE),
        'wordmark.svg': wordmark(),
        'wordmark-ink.svg': wordmark(STAGE),
        'lockup.svg': lockup(),
        'lockup-ink.svg': lockup(STAGE),
    }
    for n, s in files.items():
        open(os.path.join(OUT, n), 'w').write(s)
    os.makedirs(STORE, exist_ok=True)
    open(os.path.join(STORE, 'icon.svg'), 'w').write(files['icon.svg'])
    open(os.path.join(STORE, 'wordmark.svg'), 'w').write(files['lockup.svg'])
    print('wrote', ', '.join(files), '+ games/encore/icon.svg, wordmark.svg')


if __name__ == '__main__':
    main()
