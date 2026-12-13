"""Renders one-shot drum hits from MuseScore General's kits into samples/kits/ (run once)."""
import numpy as np, soundfile as sf, os
from fs_render import render, SR
kits = {"standard": 0, "standard3": 3, "room": 8, "power": 16, "jazz": 32, "brush": 40, "tr808": 25, "electronic": 24}
notes = {"kick1": 36, "kick2": 35, "snare": 38, "snare2": 40, "stick": 37, "clap": 39, "hhc": 42, "hhp": 44, "hho": 46,
         "crash": 49, "ride": 51, "tamb": 54, "shaker": 70, "cabasa": 69, "conga_hi": 62, "conga_open": 63, "conga_lo": 64,
         "bongo_hi": 60, "bongo_lo": 61, "rim_hi": 75, "cowbell": 56, "tom_lo": 45, "tom_hi": 50, "splash": 55}
vels = [64, 100, 127]
gap = 3.0
os.makedirs("samples/kits", exist_ok=True)
for kit, prog in kits.items():
    evs = []; idx = []
    t = 0.2
    for name, n in notes.items():
        for v in vels:
            evs.append((t, 'on', n, v)); evs.append((t + 1.5, 'off', n, 0)); idx.append((name, v, t)); t += gap
    x = render(evs, bank=128, program=prog, drums=True, gain=0.8)
    for name, v, t0 in idx:
        a = int(t0 * SR); seg = x[a:a + int(gap * SR)]
        pk = np.abs(seg).max()
        if pk < 1e-4: continue
        # trim tail below -70 dB
        env = np.abs(seg).max(1); nz = np.where(env > pk * 10 ** (-70 / 20))[0]
        seg = seg[:nz[-1] + 1] if len(nz) else seg
        sf.write(f"samples/kits/{kit}_{name}_v{v}.wav", seg, SR, subtype='FLOAT')
    print(kit, 'done')
