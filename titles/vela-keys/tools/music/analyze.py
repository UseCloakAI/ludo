"""Analysis plots for out/loop.wav: spectrogram, loudness per half bar, long-term spectrum vs the theme, stereo per band."""
import numpy as np, soundfile as sf, sys
import matplotlib; matplotlib.use('Agg'); import matplotlib.pyplot as plt
from scipy import signal
from dsp import lufs, SR
BAR = 4 * 60 / 90
x, _ = sf.read(sys.argv[1] if len(sys.argv) > 1 else 'out/loop.wav', always_2d=True)
import os
ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', '..')
ref, _ = sf.read(os.path.join(ROOT, 'audio-src', 'lowtide-theme.flac'), always_2d=True)
old, _ = sf.read(os.path.join(ROOT, 'archive', 'loading-v1', 'loading.flac'), always_2d=True)
fig = plt.figure(figsize=(18, 16))
# 1 spectrogram
ax = fig.add_subplot(4, 1, 1)
m = x.mean(1)
f, t, Z = signal.spectrogram(m, SR, nperseg=4096, noverlap=3072)
ax.pcolormesh(t, f, 10 * np.log10(Z + 1e-14), shading='auto', vmin=-130, vmax=-40, cmap='magma')
ax.set_yscale('log'); ax.set_ylim(25, 20000)
for b in range(25): ax.axvline(b * BAR, color='w', lw=0.4, alpha=0.4)
for b, name in [(0, 'intro'), (4, 'hook A1'), (8, 'hook A2'), (12, 'B1'), (16, 'B2'), (20, 'hook A3')]:
    ax.text(b * BAR + 0.3, 14000, name, color='w', fontsize=11)
ax.set_title('loop spectrogram')
# 2 loudness per half bar (momentary)
ax = fig.add_subplot(4, 1, 2)
hb = BAR / 2; vals = []
for k in range(48):
    a = int(k * hb * SR); b = int((k + 1) * hb * SR)
    vals.append(lufs(np.concatenate([x[a:b], x[a:b]])))
ax.step(np.arange(48) * hb, vals, where='post'); ax.set_ylim(-30, -6); ax.grid(alpha=0.3); ax.set_title('loudness per half bar (LUFS)')
for b in range(25): ax.axvline(b * BAR, color='k', lw=0.3, alpha=0.3)
# 3 LTAS hook vs references
def ltas(y, a=0, b=None):
    y = y[int(a * SR):int(b * SR) if b else None].mean(1)
    f, P = signal.welch(y, SR, nperseg=16384)
    # 1/6-octave smoothing
    out = np.zeros_like(P)
    for i, fi in enumerate(f):
        sel = (f >= fi * 2 ** (-1 / 12)) & (f <= fi * 2 ** (1 / 12))
        out[i] = P[sel].mean() if sel.any() else P[i]
    return f, 10 * np.log10(out + 1e-20)
ax = fig.add_subplot(4, 1, 3)
for (y, a, b, lab) in [(x, 4 * BAR, 12 * BAR, 'new: hook bars 5-12'), (x, 12 * BAR, 20 * BAR, 'new: B 13-20'), (x, 0, 4 * BAR, 'new: intro'),
                       (ref, 20, 80, 'current theme'), (old, 10, 80, 'loading v1')]:
    f, P = ltas(y, a, b)
    # normalize at 1 kHz region average
    norm = P[(f > 500) & (f < 2000)].mean()
    ax.semilogx(f[1:], P[1:] - norm, label=lab, lw=1.2)
ff = np.logspace(np.log10(30), np.log10(20000), 50)
ax.semilogx(ff, -4.5 * np.log2(ff / 1000), 'k--', lw=0.8, label='-4.5 dB/oct')
ax.set_xlim(25, 20000); ax.set_ylim(-45, 30); ax.grid(alpha=0.3, which='both'); ax.legend(); ax.set_title('long-term spectrum (normalized at 0.5-2 kHz)')
# 4 waveform
ax = fig.add_subplot(4, 1, 4)
tt = np.arange(len(m)) / SR
ax.plot(tt[::40], x[::40, 0], lw=0.3); ax.plot(tt[::40], -x[::40, 1], lw=0.3, alpha=0.7)
for b in range(25): ax.axvline(b * BAR, color='k', lw=0.3, alpha=0.3)
ax.set_xlim(0, 64); ax.set_title('waveform L / -R')
plt.tight_layout(); plt.savefig('out/analysis.png', dpi=60)
# stereo / band stats
def band(y, lo, hi):
    sos = signal.butter(4, [lo, hi], 'bp', fs=SR, output='sos'); return signal.sosfilt(sos, y, axis=0)
for lo, hi in [(30, 120), (120, 500), (500, 2000), (2000, 8000), (8000, 18000)]:
    yb = band(x[int(4 * BAR * SR):int(12 * BAR * SR)], lo, hi)
    c = np.corrcoef(yb[:, 0], yb[:, 1])[0, 1]
    mid = (yb[:, 0] + yb[:, 1]) / 2; side = (yb[:, 0] - yb[:, 1]) / 2
    print(f'band {lo:5d}-{hi:5d} Hz: corr {c:+.2f}  side/mid {20*np.log10(np.sqrt((side**2).mean())/np.sqrt((mid**2).mean())+1e-9):+.1f} dB  level {10*np.log10((mid**2).mean()+1e-12):.1f}')
print('crest (hook):', round(20 * np.log10(np.abs(x[int(4 * BAR * SR):int(12 * BAR * SR)]).max() / np.sqrt((x[int(4 * BAR * SR):int(12 * BAR * SR)] ** 2).mean())), 2), 'dB')
