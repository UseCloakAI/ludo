#!/usr/bin/env python3
"""Pack the rendered loading layers for the web: tools/loading/out/<id>-{bg,mid,fg}.png -> lowtide/media/loading/
<id>-bg.jpg (the far city and sky), <id>-mid.webp (the street near the cast, with alpha), <id>-fg.webp (the cast, with alpha).
Rendered at 2560x1440 and brought down to 1920x1080, which is what smooths the ink.   python3 pack.py [slide ...]"""
import glob, os, sys
from PIL import Image
HERE = os.path.dirname(os.path.abspath(__file__))
OUT = os.path.join(HERE, "..", "..", "lowtide", "media", "loading")
os.makedirs(OUT, exist_ok=True)
for f in sorted(glob.glob(os.path.join(HERE, "out", "*-mid.png"))):
    sid = os.path.basename(f)[:-8]
    if sys.argv[1:] and sid not in sys.argv[1:]:
        continue
    size = []
    for layer, ext, opt in (("bg", "jpg", dict(quality=82, optimize=True, progressive=True)), ("mid", "webp", dict(quality=80, method=6)), ("fg", "webp", dict(quality=86, method=6))):
        im = Image.open(os.path.join(HERE, "out", f"{sid}-{layer}.png")).convert("RGB" if layer == "bg" else "RGBa")   # weighted by alpha, so clear pixels don't bleed into edges
        im = im.resize((1920, 1080), Image.LANCZOS)
        im = im if layer == "bg" else im.convert("RGBA")
        to = os.path.join(OUT, f"{sid}-{layer}.{ext}"); im.save(to, **opt); size.append(f"{layer} {os.path.getsize(to) // 1024} KB")
    print(sid, *size)
