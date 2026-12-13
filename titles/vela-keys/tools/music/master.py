"""Master the cached pre-master segment (loop 2 with 1 s before / 3 s after).
Writes out/loop.wav (float), out/lowtide-loading.flac (24-bit master) and out/loading.mp3 (game file, gapless LAME header).
usage: python3 master.py [target_lufs=-12.0] [limiter_ceiling_db=-2.1]"""
import subprocess
import numpy as np, soundfile as sf, json, sys
from dsp import *
L = 3072000
TARGET = float(sys.argv[1]) if len(sys.argv) > 1 else -12.0
seg = np.load('out/premaster.npy').astype(np.float64)
gain = TARGET - lufs(seg[SR:SR + L]) + 0.7
for it in range(5):
    out = limit(seg * db(gain), float(sys.argv[2]) if len(sys.argv) > 2 else -2.1, 1.5, 0.09)
    got = lufs(out[SR:SR + L])
    if abs(TARGET - got) < 0.08: break
    gain += TARGET - got
loop = out[SR:SR + L]
nxt = out[SR + L:SR + L + SR]
seam = np.abs(nxt - loop[:SR]).max()
gr = 20 * np.log10(np.abs(out[SR:SR + L]).max(1) / (np.abs(seg[SR:SR + L] * db(gain)).max(1) + 1e-9) + 1e-9)
print(json.dumps(dict(lufs=round(lufs(loop), 2), true_peak=round(true_peak_db(loop), 2), gain=round(gain, 2),
                      limiter_gr_p99=round(float(-np.percentile(gr[np.abs(seg[SR:SR+L]).max(1) > 0.05], 1)), 2),
                      seam_max_diff_db=round(20 * np.log10(seam + 1e-12), 1), seconds=len(loop) / SR)))
sf.write('out/loop.wav', loop.astype(np.float32), SR, subtype='FLOAT')
json.dump(dict(gain_db=gain, ceiling_db=float(sys.argv[2]) if len(sys.argv) > 2 else -2.1), open('out/master.json', 'w'))
sf.write('out/lowtide-loading.flac', loop, SR, subtype='PCM_24')
sf.write('out/loop24.wav', loop, SR, subtype='PCM_24')
subprocess.run(['ffmpeg', '-hide_banner', '-loglevel', 'error', '-y', '-i', 'out/loop24.wav', '-c:a', 'libmp3lame', '-b:a', '256k',
                '-metadata', 'title=Lowtide - Loading', '-metadata', 'artist=Cloak Studios', 'out/loading.mp3'], check=True)
