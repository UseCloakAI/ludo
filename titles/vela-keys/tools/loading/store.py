#!/usr/bin/env python3
"""Ludo's store pictures from render.js --store: tools/loading/out/store-*.png -> games/vela-keys/ (art 1920x1080, a square tile
cut from it round the person, and four 960x540 cards). The game as it looks on High: nothing painted on."""
import os
from PIL import Image
HERE = os.path.dirname(os.path.abspath(__file__))
OUT = os.path.join(HERE, "..", "..", "..", "..", "games", "vela-keys")
TILE = (870, 60, 1890, 1080)   # left, top, right, bottom in the art
shot = lambda n: Image.open(os.path.join(HERE, "out", f"store-{n}.png")).convert("RGB")
save = lambda im, n, q: im.save(os.path.join(OUT, n + ".jpg"), quality=q, optimize=True, progressive=True)
art = shot("art")
save(art, "art", 86)
save(art.crop(TILE).resize((512, 512), Image.LANCZOS), "tile", 86)
for n in ("pier", "marina", "downtown", "midtown"):
    save(shot(n).resize((960, 540), Image.LANCZOS), n, 82)
for f in sorted(os.listdir(OUT)):
    print(f, os.path.getsize(os.path.join(OUT, f)) // 1024, "KB")
