"""Bakes the foliage atlas for High: a palm frond (left half) and two leafy
branches (right half), alpha in the A channel.
  python3 leaves.py <folder with LeafSet024_1K-JPG_{Color,Opacity}.jpg> <out.webp>
Leaves are CC0 scans (ambientCG LeafSet024); the frond is drawn here."""
import math, random, sys
from pathlib import Path
from PIL import Image, ImageDraw, ImageFilter, ImageEnhance
src, out = Path(sys.argv[1]), sys.argv[2]
R = random.Random(7); S = 2
atlas = Image.new("RGBA", (1024, 1024), (70, 92, 40, 0))

# --- frond: paired leaflets hang off a tapering rib, longest a third of the way up
W, H = 512 * S, 1024 * S
f = Image.new("RGBA", (W, H), (74, 96, 42, 0)); d = ImageDraw.Draw(f)
n = 74
for k in range(n):
    t = k / (n - 1); y = H * (.965 - .93 * t)
    reach = (.18 + .82 * math.sin(math.pi * min(1, (t * .82 + .17))) ** .8) * W * .47
    for side in (-1, 1):
        a = math.radians(26 + 40 * t + R.uniform(-5, 5)); L = reach * R.uniform(.86, 1.05)
        g = R.uniform(-14, 14); base = (74 + g + 20 * t, 101 + g + 12 * t, 41 + g * .4); w = (8.5 - 3.4 * t) * S * R.uniform(.8, 1.1)
        P, Q, mid = [], [], []
        for i in range(13):
            u = i / 12; x = W / 2 + side * math.cos(a) * L * u; yy = y - math.sin(a) * L * u + L * .17 * u * u
            hw = w * (math.sin(math.pi * min(1, u * .9 + .1)) ** .6) * .5 * (1 if u < 1 else 0)
            P.append((x, yy - hw)); Q.append((x, yy + hw)); mid.append((x, yy))
        c = tuple(int(max(0, min(255, v))) for v in base)
        d.polygon(P + Q[::-1], fill=c + (255,))
        d.polygon(P + mid[::-1], fill=tuple(int(v * .84) for v in c) + (255,))
        d.line(mid[:-1], fill=(134, 142, 78, 255), width=S)
        if R.random() < .3: d.line(mid[8:], fill=(150, 128, 74, 255), width=2 * S)
d.polygon([(W / 2 - 9 * S, H), (W / 2 - 2 * S, 30 * S), (W / 2 + 2 * S, 30 * S), (W / 2 + 9 * S, H)], fill=(143, 140, 76, 255))
f = f.resize((512, 1024), Image.LANCZOS); atlas.paste(f, (0, 0))

# --- branches
col = Image.open(next(src.glob("*Color.jpg"))).convert("RGB"); op = Image.open(next(src.glob("*Opacity.jpg"))).convert("L")
col.putalpha(op); leaves = []
sz = col.width // 3
for j in range(3):
    for i in range(3):
        c = col.crop((i * sz, j * sz, (i + 1) * sz, (j + 1) * sz)); bb = c.getchannel("A").point(lambda v: 255 * (v > 60)).getbbox()
        if bb: leaves.append(c.crop(bb))
def branch(seed, count):
    r = random.Random(seed); im = Image.new("RGBA", (1024, 1024), (62, 84, 38, 0)); dd = ImageDraw.Draw(im); spots = []
    for b in range(9):
        a = math.radians(-160 + 140 * b / 8 + r.uniform(-9, 9)); L = r.uniform(300, 455) if b not in (0, 8) else 300
        x, y = 512, 985; pts = [(x, y)]
        for s in range(9):
            u = s / 8; x += math.cos(a) * L / 8 * (1.3 if s else .6); y += math.sin(a) * L / 4.4; a += r.uniform(-.12, .12); pts.append((x, y))
            spots += [(x, y, a, u)] * (3 if s > 1 else 1)
        dd.line(pts, fill=(86, 72, 52, 255), width=7, joint="curve")
    r.shuffle(spots)
    for (x, y, a, u) in spots[:count]:
        l = r.choice(leaves); h = r.randint(92, 138); l = l.resize((max(8, int(l.width * h / l.height)), h), Image.LANCZOS)
        k = r.uniform(.5, .98); al = l.getchannel("A"); l = ImageEnhance.Brightness(l.convert("RGB")).enhance(k); l = ImageEnhance.Color(l).enhance(.72); l.putalpha(al)
        l = l.rotate(-math.degrees(a) - 90 + r.uniform(-75, 75), expand=True, resample=Image.BICUBIC)
        X, Y = int(x + r.uniform(-52, 52) - l.width / 2), int(y + r.uniform(-52, 52) - l.height / 2)
        im.alpha_composite(l, (max(0, min(1024 - l.width, X)), max(0, min(1024 - l.height, Y))))
    return im.resize((512, 512), Image.LANCZOS)
atlas.paste(branch(3, 210), (512, 0)); atlas.paste(branch(9, 150), (512, 512))

# bleed colour under the cut-out so mips don't pull in a halo
a = atlas.getchannel("A"); flat = atlas.copy()
for r in (2, 4, 8, 16, 32):
    b = flat.filter(ImageFilter.GaussianBlur(r)); ba = b.getchannel("A").point(lambda v: 255 if v > 2 else 0); u = Image.new("RGBA", flat.size); 
    px = b.convert("RGBa").convert("RGBA"); under = Image.composite(px, Image.new("RGBA", flat.size, (0, 0, 0, 0)), ba)
    under.putalpha(ba); under.alpha_composite(flat); flat = under
bg = Image.new("RGBA", flat.size, (70, 92, 40, 255)); bg.alpha_composite(flat); bg = bg.convert("RGB"); bg.putalpha(a)
bg.save(out, "WEBP", quality=88, exact=True, method=6)
