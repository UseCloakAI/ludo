"""Numbers for SPEC L1 and L6: python3 measure.py <before dir> <now dir>  (same view names and size in both; png)
L1 fine detail in the lower third of avenue-day (variance of the Laplacian), at least 2x before.
L6 share of pixels crushed to black (<4) and blown out (>251 in every channel)."""
import sys
from pathlib import Path
import numpy as np
from PIL import Image
old, new = Path(sys.argv[1]), Path(sys.argv[2]); bad = 0
load = lambda p: np.asarray(Image.open(p).convert('RGB'), dtype=float)
def detail(a):
    g = a.mean(2); g = g[len(g) * 2 // 3:]
    return (4 * g[1:-1, 1:-1] - g[:-2, 1:-1] - g[2:, 1:-1] - g[1:-1, :-2] - g[1:-1, 2:]).var()
b, n = detail(load(old / 'avenue-day.png')), detail(load(new / 'avenue-day.png')); ok = n >= 2 * b; bad += not ok
print('pass' if ok else 'FAIL', f'L1 road detail {b:.0f} -> {n:.0f} ({n / b:.2f}x)')
for f in sorted(new.glob('*.png')):
    a = load(f); black, white = (a.max(2) < 4).mean() * 100, (a.min(2) > 251).mean() * 100
    limit = 100 if any(k in f.stem for k in ('night', 'rain')) else 2; ok = black < limit and white < 1; bad += not ok
    print('pass' if ok else 'FAIL', f'L6 {f.stem}: black {black:.2f}% white {white:.2f}%')
sys.exit(bool(bad))
