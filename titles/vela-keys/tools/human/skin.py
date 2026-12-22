"""Our own skin sheet: MakeHuman's gives the torso (always dressed) most of the picture and the face about 300 pixels.
   Here the face gets half of it. Also what the shader needs to know about each part of a head: how shaded it is, where a
   beard grows, where lips are, where hair grows from."""
import numpy as np
from PIL import Image, ImageFilter
SIZE = 2048

def charts(n, idx):
    par = np.arange(n)
    def find(a):
        while par[a] != a: par[a] = par[par[a]]; a = par[a]
        return a
    for t in idx.reshape(-1, 3):
        a = find(t[0]); par[find(t[1])] = a; par[find(t[2])] = a
    root = np.array([find(i) for i in range(n)]); return [np.nonzero(root == r)[0] for r in np.unique(root)]

class Atlas:
    """Where each piece of the old sheet goes on the new one."""
    def __init__(self, uv, idx, head_verts):
        self.pieces, self.count, self.uv, headset = [], [], uv.copy(), set(head_verts.tolist()); C = charts(len(uv), idx); C.sort(key=lambda c: -len(c))
        boxes = []
        for c in C:
            lo, hi = uv[c].min(0), uv[c].max(0); is_head = sum(int(v) in headset for v in c[:400:7]) > 28 and (hi - lo).max() > 0.2
            boxes.append((c, lo, hi, is_head))
        big = [b for b in boxes if (b[2] - b[1]).max() > 0.2]; small = [b for b in boxes if (b[2] - b[1]).max() <= 0.2]
        head = max((b for b in big if b[3]), key=lambda b: len(b[0])); body = [b for b in big if b is not head]
        pad = 0.006; self.place(head, 0.0, 0.0, 0.50, 0.94, pad)
        y = 0.0
        for b in body: h = min(0.52, (b[2] - b[1])[1] * 0.62); self.place(b, 0.51, y, 0.49, h, pad); y += h + 0.01
        x, row = 0.51, 0.0
        for b in sorted(small, key=lambda b: -(b[2] - b[1])[1]):
            w, h = (b[2] - b[1]) * (0.98 if len(b[0]) > 300 else 0.35) + pad
            if x + w > 1.0: x, y, row = 0.51, y + row + 0.004, 0.0
            self.place(b, x, y, w, h, pad); x += w + 0.004; row = max(row, h)
        self.used = y + row
    def place(self, b, x, y, w, h, pad):
        c, lo, hi, _ = b; self.count.append(len(c)); lo, hi = lo - pad / 2, hi + pad / 2; self.uv[c, 0] = x + (self.uv[c, 0] - lo[0]) / (hi[0] - lo[0]) * w
        self.uv[c, 1] = 1 - (y + (hi[1] - self.uv[c, 1]) / (hi[1] - lo[1]) * h); self.pieces.append((lo[0], 1 - hi[1], hi[0], 1 - lo[1], x, y, w, h))
    def sheet(self, src):
        im = cover(Image.open(src).convert("RGB")); W, H = im.size; out = Image.new("RGB", (SIZE, SIZE), im.getpixel((int(W * .5), 8)))
        for (a, b, c, d, x, y, w, h) in self.pieces:
            part = im.crop((round(a * W), round(b * H), round(c * W), round(d * H))).resize((max(1, round(w * SIZE)), max(1, round(h * SIZE))), Image.LANCZOS); out.paste(part, (round(x * SIZE), round(y * SIZE)))
        # inside the mouth and behind the eyes it's dark (far away, that's all an eye is)
        for (a, b, c, d, x, y, w, h), n in zip(self.pieces, self.count):
            if n < 200: out.paste((58, 30, 26), (round(x * SIZE), round(y * SIZE), round((x + w) * SIZE), round((y + h) * SIZE)))
        # the face was enlarged: put back the fine grain that enlarging loses, in the skin's own colours
        k = np.asarray(out, np.float32); rng = np.random.default_rng(5); n = rng.normal(0, 1, (SIZE, SIZE, 1)).astype(np.float32)
        fine = np.asarray(Image.fromarray(((n[..., 0] * 28) + 128).clip(0, 255).astype(np.uint8)).filter(ImageFilter.GaussianBlur(1.1)), np.float32)[..., None] - 128
        blotch = np.asarray(Image.fromarray((rng.normal(128, 60, (96, 96))).clip(0, 255).astype(np.uint8)).resize((SIZE, SIZE), Image.BICUBIC), np.float32)[..., None] - 128
        soft = np.asarray(out.filter(ImageFilter.GaussianBlur(2.2)), np.float32); k = k + (k - soft) * 0.7
        k *= 1 + fine * 0.0026 + blotch * np.array([0.00006, 0.00026, 0.00026]); return Image.fromarray(k.clip(0, 255).astype(np.uint8))

def cover(im):
    """Nobody is ever undressed: the chest and groin are plain skin."""
    k = np.asarray(im, np.float32).copy(); s = k.shape[0] / 2048; yy, xx = np.mgrid[0:k.shape[0], 0:k.shape[1]] / s
    for cx, cy, rx, ry in ((664, 616, 95, 95), (892, 616, 95, 95), (780, 1190, 210, 150)):
        d = np.hypot((xx - cx) / rx, (yy - cy) / ry); ring = (d > 1) & (d < 1.25); m = np.clip((1.1 - d) / 0.35, 0, 1)[..., None]
        k = k * (1 - m) + (np.median(k[ring], 0) + (k - np.asarray(im.filter(ImageFilter.GaussianBlur(3 * s)), np.float32)) * 0.4) * m
    return Image.fromarray(k.clip(0, 255).astype(np.uint8))

def linear(px): return np.where(px <= 0.04045, px / 12.92, ((px + 0.055) / 1.055) ** 2.4)
def tone(src):   # the cheek, between eye and mouth
    im = Image.open(src).convert("RGB"); k = im.size[0] / 2048; px = np.asarray(im.crop(tuple(int(v * k) for v in (1730, 880, 1790, 960))), np.float32) / 255
    return np.median(linear(px).reshape(-1, 3), 0).round(4).tolist()

def occlusion(P, faces, rays=72, reach=0.22):
    import bpy; from mathutils.bvhtree import BVHTree; from mathutils import Vector
    tree = BVHTree.FromPolygons(P.tolist(), faces); N = np.zeros_like(P)
    for f in faces:
        for i in range(1, len(f) - 1): N[[f[0], f[i], f[i + 1]]] += np.cross(P[f[i]] - P[f[0]], P[f[i + 1]] - P[f[0]])
    N /= np.linalg.norm(N, axis=1, keepdims=True) + 1e-12; i = np.arange(rays) + 0.5; ph, z = i * 2.399963, np.sqrt(1 - i / rays); r = np.sqrt(1 - z * z); D = np.stack([r * np.cos(ph), r * np.sin(ph), z], 1)
    out = np.ones(len(P), np.float32)
    for v in np.unique(np.concatenate([np.asarray(f) for f in faces])):
        n = N[v]; a = np.cross(n, [0, 1, 0] if abs(n[1]) < 0.9 else [1, 0, 0]); a /= np.linalg.norm(a); b = np.cross(n, a); o = Vector(P[v] + n * 0.0012); hit = 0.0
        for d in D @ np.stack([a, b, n]):
            q = tree.ray_cast(o, Vector(d), reach)[3]
            if q is not None: hit += (1 - q / reach) ** 1.5
        out[v] = 1 - hit / rays
    return out

step = lambda a, b, x: (lambda t: t * t * (3 - 2 * t))(np.clip((x - a) / (b - a), 0, 1))
def head_masks(P, eye, mouth, on_head, red):
    """beard, lips, scalp for each vertex. t runs down the face: 0 at the eyes, 1 at the mouth, about 1.6 at the chin."""
    x, y, z = np.abs(P[:, 0]), P[:, 1], P[:, 2]; t = (eye[1] - y) / (eye[1] - mouth[1]); zc = eye[2] - 0.085; ang = np.degrees(np.arctan2(x, z - zc))
    start = np.interp(ang, [0, 12, 28, 45, 62, 74, 90], [0.70, 0.74, 0.98, 1.02, 0.80, 0.10, 0.0]); beard = step(start - 0.06, start + 0.14, t) * (1 - step(76, 84, ang)) * (1 - step(1.75, 2.25, t))
    lips = step(0.10, 0.20, red) * step(0.72, 0.8, t) * (1 - step(1.2, 1.3, t)) * (x < 0.036); line = np.interp(ang, [0, 25, 45, 62, 74, 88, 100, 125, 180], [-1.22, -1.25, -1.12, -0.75, 0.15, 0.2, 1.0, 1.45, 1.6])
    scalp = 1 - step(line - 0.12, line + 0.08, t); return [np.clip(m, 0, 1) * on_head for m in (beard * (1 - lips), lips, scalp)]

IRIS = {"blue": ("#1d3a5c", "#7fa6c6"), "bluegreen": ("#1f4a4c", "#86b3a4"), "brown": ("#1f0f07", "#6b4022"), "brownlight": ("#3a210f", "#9a6a38"), "deepblue": ("#14284e", "#4f78b4"),
        "green": ("#26401f", "#8c9c55"), "grey": ("#343b42", "#97a2a8"), "ice": ("#3f5b72", "#b9d3df"), "lightblue": ("#2b5274", "#a3c6da")}
def eye(src, colour, box, teeth):
    """One eye (both share it) with an iris painted here, and the teeth beside it: everything glossy in one picture."""
    im = Image.open(src).convert("RGB"); W, H = im.size; k = np.asarray(im.crop(tuple(int(b * W) for b in box)).resize((512, 512), Image.LANCZOS), np.float32) / 255
    yy, xx = (np.mgrid[0:512, 0:512] - 255.5) / 256; r, a = np.hypot(xx, yy), np.arctan2(yy, xx); R = 0.405; white = k.mean(2, keepdims=True) * np.array([1.02, .985, .95]) * .5 + k * .5
    white = np.clip(white * 0.98, 0, .80) * (1 - 0.30 * step(0.45, 0.95, r))[..., None] * (1 - 0.22 * step(0.10, 0.75, -yy))[..., None]; rng = np.random.default_rng(3); fib = np.zeros_like(r)
    for f, g in ((38, .5), (71, .34), (113, .24), (167, .16)): fib += g * np.sin(a * f + rng.uniform(0, 6.3) + 2.2 * np.sin(r * 21 + f) + 1.3 * np.sin(a * 5 + f))
    q = np.clip(r / R, 0, 1); hexv = lambda h: np.array([int(h[i:i + 2], 16) / 255 for i in (1, 3, 5)]); lo, hi = map(hexv, IRIS[colour])
    lit = np.clip(0.52 + 0.26 * fib + 0.30 * np.exp(-((q - 0.52) / 0.13) ** 2) - 0.12 * step(.7, 1, q), 0, 1)[..., None]; iris = lo + (hi - lo) * lit; iris = iris * (1 - .78 * step(0.80, 1.0, q))[..., None]
    iris = iris * step(0.30, 0.37, q)[..., None]; m = (1 - step(R - 0.022, R + 0.020, r))[..., None]; k = white * (1 - m) + iris * m
    out = Image.new("RGB", (512, 256)); out.paste(Image.fromarray((k.clip(0, 1) * 255).astype(np.uint8)).resize((256, 256), Image.LANCZOS), (0, 0)); out.paste(Image.open(teeth).convert("RGB").resize((256, 256), Image.LANCZOS), (256, 0)); return out

def pores(size=256):
    """A tile of pores and fine creases, as a normal map."""
    rng = np.random.default_rng(11); g = np.arange(size); h = np.zeros((size, size)); pts = rng.uniform(0, size, (1500, 2)); yy, xx = np.mgrid[0:size, 0:size]
    d1, d2 = np.full((size, size), 1e9), np.full((size, size), 1e9)
    for (py, px) in pts:
        dy, dx = np.abs(yy - py), np.abs(xx - px); d = np.minimum(dy, size - dy) ** 2 + np.minimum(dx, size - dx) ** 2; d2 = np.where(d < d1, d1, np.minimum(d2, d)); d1 = np.minimum(d1, d)
    h = np.minimum(np.sqrt(d2) - np.sqrt(d1), 2.6) / 2.6; gy, gx = (np.roll(h, -1, 0) - np.roll(h, 1, 0)), (np.roll(h, -1, 1) - np.roll(h, 1, 1)); n = np.stack([-gx * .8, gy * .8, np.ones_like(h)], 2); n /= np.linalg.norm(n, axis=2, keepdims=True)
    return Image.fromarray(((n * .5 + .5) * 255).astype(np.uint8))
