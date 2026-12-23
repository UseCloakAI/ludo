"""The last step: what the game downloads. python3 -I slim.py <full pack> <out folder>

The full pack keeps everything the earlier steps need. The game needs less: only the points its triangle lists use, and
numbers no finer than anyone could see (a twentieth of a millimetre). A coarser number packs smaller, so the file is
gzipped as well: the browser unpacks it by itself (DecompressionStream)."""
import gzip, json, os, shutil, sys
import numpy as np
from concurrent.futures import ThreadPoolExecutor
from PIL import Image, ImageDraw

src, out = sys.argv[1], sys.argv[2]
meta = json.load(open(f"{src}/people.json")); raw = open(f"{src}/people.bin", "rb").read()
T = dict(f32="<f4", i16="<i2", u16="<u2", u32="<u4", u8="u1", i8="i1")
get = lambda d: np.frombuffer(raw, T[d["t"]], d["n"], d["o"])
parts, at = [], 0
def put(a, t, **more):
    global at
    b = np.ascontiguousarray(a).astype(T[t]).tobytes(); pad = -len(b) % 4; parts.append(b + b"\0" * pad)
    d = dict(o=at, n=int(np.size(a)), t=t, **more); at += len(b) + pad; return d
STEP = 5e-5   # metres
def fine(a, step):   # numbers as whole steps
    q = np.round(a / step); assert np.abs(q).max(initial=0) < 32767, (np.abs(a).max(), step); return put(q, "i16", k=step)

# ---- which points of the base mesh anything uses
used = [get(meta["body"]["rv"]), get(meta["skeleton"]["jointVerts"])]
for p in meta["proxies"]:
    lods = np.unique(np.concatenate([get(l) for l in p["lod"] if l])); rv = get(p["rv"])[lods]; pts = np.unique(rv)
    p["_"] = (lods, rv, pts); used += [get(p["refs"]).reshape(-1, 3)[pts].ravel(), np.array([s[:2] for s in p["scale"] if s and s[0] is not None], int).ravel()]
keep = np.unique(np.concatenate([u.astype(int) for u in used])); n0, n = meta["nVerts"], len(keep); to = np.full(n0, -1); to[keep] = np.arange(n)
print("base points", n0, "->", n); meta["nVerts"] = n
meta["base"] = fine(get(meta["base"]).reshape(n0, 3)[keep], STEP)

M = meta["macro"]; D = get(M["data"]).reshape(len(M["names"]), 3, n0)[:, :, keep] * np.array(M["scale"])[:, None, None]
M["data"] = put(np.round(D / STEP), "i16"); M["scale"] = [STEP] * len(M["names"])
def sparse(e):
    i = get(e["idx"]); d = get(e["d"]).reshape(3, -1) * e["scale"]; ok = (to[i] >= 0) & (np.abs(d).max(0) > STEP / 2)
    return dict(idx=put(to[i][ok], "u16"), d=put(np.round(d[:, ok] / STEP), "i16"), scale=STEP)
for l in meta["local"]: l["lo"], l["hi"] = sparse(l["lo"]), sparse(l["hi"])
meta["expr"] = [dict(name=e["name"], **sparse(e)) for e in meta["expr"]]
S = meta["skeleton"]; S["jointVerts"] = put(to[get(S["jointVerts"])], "u16"); S["jointOffsets"] = put(get(S["jointOffsets"]), "u32")

uv16 = lambda d, rows=None: put(np.round(np.clip(get(d).reshape(-1, 2) if rows is None else get(d).reshape(-1, 2)[rows], 0, 1) * 65535), "u16", k=1 / 65535)
b = meta["body"]
b["rv"] = put(to[get(b["rv"])], "u16"); b["uv"] = uv16(b["uv"]); b["index"] = put(get(b["index"]), "u16")
for k in ("paint", "skinIndex", "skinWeight"): b[k] = put(get(b[k]), "u8")
b["head"] = [put(get(l), "u16") for l in b["head"]]; b["skin"] = {k: [put(get(l), "u16") for l in v] for k, v in b["skin"].items()}

for p in meta["proxies"]:
    lods, rv, pts = p.pop("_"); a = np.full(get(p["rv"]).size, -1); a[lods] = np.arange(lods.size); w = get(p["w"]).reshape(-1, 3)[pts]
    p["refs"] = put(to[get(p["refs"]).reshape(-1, 3)[pts]], "u16"); p["w"] = fine(w, max(1 / 16384, float(np.abs(w).max()) / 32000)); p["off"] = fine(get(p["off"]).reshape(-1, 3)[pts], 1e-5)
    p["scale"] = [[int(to[s[0]]), int(to[s[1]]), s[2]] if s and s[0] is not None else s for s in p["scale"]]
    p["rv"] = put(np.searchsorted(pts, rv), "u16"); p["uv"] = uv16(p["uv"], lods)
    for k in ("skinIndex", "skinWeight"): p[k] = put(get(p[k]).reshape(-1, 4)[lods], "u8")
    if "part" in p: p["part"] = put(get(p["part"])[lods], "u8")
    p["lod"] = [put(a[get(l)], "u16") if l else None for l in p["lod"]]; p["index"] = p["lod"][0]; p.pop("delete", None)

os.makedirs(f"{out}/tex", exist_ok=True)
bin_ = b"".join(parts); gz = gzip.compress(bin_, 9, mtime=0); open(f"{out}/people.pak", "wb").write(gz)

# ---- pictures: a face is seen up close, a sleeve isn't
def refs(o):
    if isinstance(o, str) and o.startswith("tex/"): yield o
    elif isinstance(o, dict): yield from (r for v in o.values() for r in refs(v))
    elif isinstance(o, list): yield from (r for v in o for r in refs(v))
def spread(im, d):   # the gaps between islands take the colour next to them, so simpler meshes and small mips never show the background
    w = im.width; uv = get(d["uv"]).reshape(-1, 2) * w; uv[:, 1] = w - uv[:, 1]; m = Image.new("L", im.size); dr = ImageDraw.Draw(m)
    for t in uv[get(d["index"]).reshape(-1, 3)]: dr.polygon([tuple(q) for q in t], fill=255)
    a = np.asarray(im.convert("RGB"), np.float32); k = (np.asarray(m) > 0).astype(np.float32)[..., None]; levels = [(a * k, k)]
    while levels[-1][0].shape[0] > 1:
        c, k2 = levels[-1]; h = c.shape[0] // 2; levels.append(tuple(x.reshape(h, 2, h, 2, -1).sum((1, 3)) for x in (c, k2)))
    up = levels[-1][0] / np.maximum(levels[-1][1], 1e-6)
    for c, k2 in levels[-2::-1]: up = np.where(k2 > 0, c / np.maximum(k2, 1e-6), up.repeat(2, 0).repeat(2, 1))
    return Image.fromarray(np.uint8(np.clip(up + 0.5, 0, 255)))
FULL = json.load(open(f"{src}/people.json")); WORN = {p["tex"]["map"]: p for p in FULL["proxies"] if p["kind"] in ("outfit", "shoes", "hat") and "map" in p["tex"]}
def picture(r):
    im = Image.open(f"{src}/{r}"); kind, was = os.path.basename(r).split("_")[0], im.size
    if r in WORN: im = spread(im, WORN[r]); was = None
    if "aoMap" in r and im.width > 512: im = im.resize((512, 512), Image.LANCZOS)
    im.save(f"{out}/{r}", "WEBP", quality=dict(skin=68, hair=60, outfit=74, shoes=68, hat=68).get(kind, 78), alpha_quality=75, method=5)
    if im.size == was and os.path.getsize(f"{out}/{r}") > os.path.getsize(f"{src}/{r}"): shutil.copy(f"{src}/{r}", f"{out}/{r}")
    return os.path.getsize(f"{out}/{r}")
with ThreadPoolExecutor() as pool: total = sum(pool.map(picture, sorted(set(refs(meta)))))
# what a picture averages to (linear), for whatever the earlier steps didn't measure
for p in meta["proxies"]:
    if "mean" not in p and "map" in p["tex"]:
        a = np.asarray(Image.open(f"{out}/{p['tex']['map']}").convert("RGB"), float) / 255; m = [round(float(v), 4) for v in np.where(a <= 0.04045, a / 12.92, ((a + 0.055) / 1.055) ** 2.4).mean((0, 1))]
        p["mean"] = [m, m] if p["kind"] in ("shoes", "outfit", "hat") else m
json.dump(meta, open(f"{out}/people.json", "w"), separators=(",", ":"))
print(f"points and shapes {len(bin_) / 1e6:.1f} MB, {len(gz) / 1e6:.2f} zipped; pictures {total / 1e6:.2f}; list {os.path.getsize(f'{out}/people.json') / 1e3:.0f} KB")
