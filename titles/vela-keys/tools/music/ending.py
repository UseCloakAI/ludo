"""The loading theme's ending. When the city is ready, the song stops on its next beat like a band would:
a two-beat riff in the gap, then the last hit on D minor, ringing out into the Cloak blink (D, then A).

Four variants, SLOT seconds each, in one file (out/loading-end.mp3). t = 0 is the beat the song stops on,
the last hit lands two beats later:
  0  full / falling   the cut lands on a dominant chord (A7b9, Em7b5): a V-i lick down the harmonic minor
  1  full / rising    anywhere else in bars 5-24: the hook's own opening motif
  2  soft / falling   inside the intro (bars 1-4), where the band is heard through the wall: guitar alone
  3  soft / rising
lowtide/js/audio.js (songEnd) picks the variant from the bar the cut lands in.
Uses the loop's stem gains (out/gains.json) and master gain (out/master.json), so run mix.py and master.py first.
Also writes out/ending-preview.mp3: three loading screens finishing at different moments.
"""
import numpy as np, soundfile as sf, json, subprocess
from dsp import *
from instruments import *
from fs_render import render as fs_render
import song as S

BEAT, BAR = S.BEAT, S.BAR
SLOT = 6.0
NS = int(SLOT * SR)
N = NS + int(3 * SR)                      # render past the slot so tails are computed, then fade at the slot end
G = json.load(open('out/gains.json'))
MG = json.load(open('out/master.json'))
RNG = np.random.default_rng(1207)
HIT = S.T(1, 8)                            # two beats after the cut

FALL = [(0, 1, 76), (1, 1, 74), (2, 1, 73), (3, 1, 70), (4, 2, 69), (6, 2, 73)]   # E D C# Bb A C# -> D
RISE = [(0, 1, 69), (1, 1, 74), (2, 1, 76), (3, 1, 77), (4, 2, 76), (6, 2, 73)]   # A D E F E C# -> D
FINAL = (8, 14, 74)
CHORD = [50, 53, 57, 62, 64]               # D3 F3 A3 D4 E4: Dm(add9), the brand voicing over a D


def fs_notes(notes, bank, prog, gain, expr):
    ev = []
    for (t, d, n, v) in notes:
        ev += [(t + 0.3, 'on', n, int(v * 127)), (t + 0.3 + d, 'off', n, 0)]
    for (t, val) in expr:
        ev += [(t + 0.3, 'cc', 11, val), (t + 0.3, 'cc', 2, val)]
    y = fs_render(ev, bank=bank, program=prog, gain=gain)[int(0.3 * SR):].astype(np.float64)
    out = np.zeros((N, 2)); m = min(N, len(y)); out[:m] = y[:m]
    return out


def variant(soft, riff):
    rng = np.random.default_rng(int(soft) * 2 + (riff is RISE))
    st = {k: np.zeros((N, 2)) for k in ['kick', 'snare', 'crash', 'fx']}
    vel = 0.75 if soft else 0.92
    # ---- melody: the riff, then the long D (lead on full, the intro's guitar on soft)
    mel = S.mel_notes(1, [riff + [FINAL]], vel, swing=0.55, jit=3)
    for x in mel:
        x['vib'] = 0.2 if x['d'] > 0.6 else 0.0
        x['t'] = max(0.0, x['t'])          # the riff starts exactly on the cut beat
    gt = [dict(x, n=x['n'] - 12, v=x['v'] * (1.0 if soft else 0.55), vib=16.0 if x['d'] > 0.6 else 0.0) for x in mel]
    gt[-1]['bend'] = (1.0, 0.1)
    lead = np.zeros((N, 2)) if soft else to_stereo(lead_synth(mel, N, rng), 0)
    gbuf = np.zeros(N)
    for x in gt:
        y = ks_guitar(x, rng); a = int(x['t'] * SR); b = min(N, a + len(y)); gbuf[a:b] += y[:b - a]
    # ---- the hit
    h = int(HIT * SR)
    bass = to_stereo(bass808([dict(t=HIT + 0.002, d=2.6, n=38, v=0.95 if not soft else 0.75, decay=2.2)], N, rng), 0)
    ep = np.zeros((N, 2))
    for i, m in enumerate(CHORD):
        y = fm_ep(dict(n=m, v=(0.78 if not soft else 0.6) * (1 + rng.normal(0, 0.05)), d=2.6), rng)
        add_at(ep, to_stereo(y, (m - 60) / 24 * 0.5), h + int(i * 0.008 * SR))
    pad = np.zeros((N, 2))
    add_at(pad, to_stereo(pad_chord(CHORD, HIT, 2.8, N, rng, bright=0.5, att=0.05, rel=1.8), 0), h)
    K = Drums(); kp = 'samples/kits/'
    K.load('kick', [kp + f'power_kick1_v{v}.wav' for v in (64, 100, 127)])
    K.load('snare', [kp + f'power_snare_v{v}.wav' for v in (64, 100, 127)])
    K.load('snare2', [kp + f'room_snare_v{v}.wav' for v in (64, 100, 127)])
    K.load('crash', [kp + f'room_crash_v{v}.wav' for v in (100, 127)])
    K.hit(st['kick'], 'kick', HIT, 1.0 if not soft else 0.7, pitch=-1.0, cut=0.2)
    if not soft:
        for p, v in [(4, 0.35), (5, 0.5), (6, 0.7), (7, 0.95)]:                       # pickup into the hit
            K.hit(st['snare'], 'snare2', S.T(1, p, 0.57) + 0.004, v, pitch=-0.5, cut=0.25)
        K.hit(st['snare'], 'snare', HIT + 0.006, 1.0, pitch=-1.5, cut=0.6)
        K.hit(st['crash'], 'crash', HIT, 1.0, pan=-0.3)
        rc = reverse_cymbal(2 * BEAT, seed=77) * 0.8
        add_at(st['fx'], rc, h - len(rc))
        boom = bass808([dict(t=0.0, d=1.6, n=26, v=1.0, decay=1.2)], int(2.5 * SR), rng)
        add_at(st['fx'], to_stereo(boom * 0.6, 0), h)
    # ---- strings + choir on the full hit: a quick swell and a long diminuendo
    strings = np.zeros((N, 2)); choir = np.zeros((N, 2))
    if not soft:
        ex = [(HIT + 0.03 * i, int(118 - 70 * min(1, i * 0.03 / 2.6))) for i in range(90)]
        strings += fs_notes([(HIT, 2.6, 38, 0.8), (HIT, 2.6, 50, 0.8)], 40, 48, 0.6, ex) * G['celli'] / 1.0
        strings += fs_notes([(HIT, 2.6, 57, 0.75), (HIT, 2.6, 65, 0.7)], 30, 48, 0.55, ex) * G['violas']
        strings += fs_notes([(HIT, 2.6, 69, 0.75), (HIT, 2.6, 74, 0.8)], 20, 48, 0.55, ex) * G['violins']
        choir = fs_notes([(HIT + 0.01, 2.6, n, 0.6) for n in (62, 65, 69)], 0, 53, 0.5, ex) * G['choir']
    # ---- the Cloak blink to sign off (D, then A)
    drops = np.zeros((N, 2))
    for (p, n, v, pan) in ([(16, 86, 0.9, 0.25), (18, 81, 0.8, -0.25)] if not soft else [(10, 86, 0.9, 0.25), (12, 81, 0.8, -0.25)]):
        add_at(drops, to_stereo(water_drop(n, v), pan), int(S.T(1, p, 0.55) * SR))
    surf_t = np.zeros((N, 2))
    if soft:   # the intro's sea keeps going under the soft ending, then washes out
        sv = surf(int(16 * SR), 2, seed=11)[int(3.5 * SR):int(3.5 * SR) + N]
        sv = eq(sv, [('hp', 60, 0.7, 0), ('lp', 6000, 0.7, 0)])
        sv *= np.clip(1 - np.arange(N) / (5.0 * SR), 0, 1)[:, None] ** 1.5
        surf_t = sv * G['surf'] * 1.0

    # ---- the loop's chains and levels
    kick = sat_tanh(compress(eq(st['kick'], [('hp', 46, 0.8, 0), ('peak', 92, 1.0, 2.5), ('peak', 380, 1.2, -4.0),
                                             ('peak', 3800, 1.0, 3.0), ('hs', 9000, 0.7, -2.0)]), -14, 4, 0.002, 0.09, 6) * 1.2, 1.5, 0.5) * G['kick']
    snare = sat_tanh(compress(eq(st['snare'], [('hp', 110, 0.7, 0), ('peak', 210, 1.0, 2.5), ('peak', 950, 1.2, -2.5),
                                               ('peak', 5200, 0.9, 3.0), ('hs', 11000, 0.7, 1.5)]), -16, 4, 0.004, 0.12, 6) * 1.3, 1.6, 0.4) * G['snare']
    crash = eq(st['crash'], [('hp', 350, 0.7, 0), ('peak', 4500, 1.5, -2.0)]) * G['crash']
    drums = compress(kick + snare + crash, -18, 3.5, 0.012, 0.12, 8)
    ROOM = make_ir(t60=0.55, pre_ms=4, size=0.5, damp_hz=6500, er=0.7, seed=21, diffusion_ms=6)
    room = convolve(hp(snare + kick * 0.25, 150), ROOM) * 0.16
    bass = compress(eq(bass, [('hp', 27, 0.7, 0), ('peak', 55, 0.8, 1.0), ('lp', 4200, 0.7, 0)]), -16, 3, 0.01, 0.2, 6) * G['bass']
    ep = compress(chorus(eq(ep, [('hp', 110, 0.7, 0), ('peak', 300, 1.0, -2.0), ('peak', 2600, 1.0, 1.5), ('lp', 9000, 0.7, 0)]),
                         0.75, 2.0, 9.0, 0.35), -20, 2.5, 0.01, 0.15, 6) * G['ep']
    pad = chorus(eq(pad, [('hp', 160, 0.7, 0), ('peak', 450, 1.0, -2.5), ('lp', 7000, 0.7, 0)]), 0.5, 3.5, 11.0, 0.6) * G['pad']
    lead = compress(sat_tape(eq(lead, [('hp', 160, 0.7, 0), ('peak', 420, 1.0, -2.5), ('peak', 2400, 1.0, 2.0), ('hs', 8000, 0.7, -1.0)]),
                             1.6, 0.06), -20, 3, 0.006, 0.15, 6) * G['lead']
    gtr = to_stereo(amp_tremolo_spring(gbuf, 6.0 * N / SR, depth=0.5, drive=2.0), -0.18) * G['gtr']
    spring = convolve(gtr, make_spring_ir(2.4))
    spring *= np.sqrt((gtr ** 2).mean()) / (np.sqrt((spring ** 2).mean()) + 1e-12) * 0.55
    drops = eq(drops, [('hp', 300, 0.7, 0)]) * G['drops']
    fx = eq(st['fx'], [('hp', 25, 0.7, 0)]) * G['fxs']
    music = ep + pad + strings + choir
    PLATE = make_ir(t60=1.8, pre_ms=14, size=0.6, damp_hz=7500, er=0.25, seed=31, diffusion_ms=8, bright=0.2)
    HALL = make_ir(t60=3.4, pre_ms=32, size=1.4, damp_hz=4200, er=0.35, seed=41, diffusion_ms=40, low_t60_mult=1.1)
    plate = convolve(hp(snare * 0.22 + lead * 0.16 + ep * 0.12, 200), PLATE)
    hall = convolve(eq(strings * 0.34 + pad * 0.18 + drops * 0.5 + gtr * 0.18 + lead * 0.12 + choir * 0.3,
                       [('hp', 220, 0.7, 0), ('hs', 6000, 0.7, -3)]), HALL)
    echo1 = pingpong(lead * 0.22 + gtr * 0.16, 0.75 * BEAT, fb=0.36, lpf=3600, hpf=350)
    echo2 = pingpong(drops * 0.45, 1.0 * BEAT, fb=0.42, lpf=4200, hpf=500)
    band = drums + room + bass + music + lead + plate + hall * 0.9 + echo1
    if soft:   # the intro's filtered band
        fc = np.full(N, 1100.0)
        band = filt_stereo(svf, filt_stereo(svf, band, fc, 0.38, 0), fc * 1.02, 0.0, 0) * db(-3.0)
    mixbus = band + gtr + spring + drops + echo2 + fx + surf_t + hall * 0.1
    # ---- the loop's master
    m = eq(mixbus, [('hp', 24, 0.7, 0), ('peak', 300, 0.9, -1.0), ('hs', 11000, 0.7, 1.2)])
    mid_, side_ = ms(m); side_ = eq(hp(side_, 140, 2), [('hs', 4500, 0.7, 2.0)]); m = from_ms(mid_, side_)
    m = compress(m, -16, 2.0, 0.03, 0.18, 10, rms_ms=8)
    m = sat_tape(m * db(1.0), 1.15, 0.02) * db(MG['gain_db'])
    m = limit(m, MG['ceiling_db'], 1.5, 0.09)[:NS]
    k = int(0.9 * SR)
    m[-k:] *= (np.cos(np.linspace(0, np.pi / 2, k)) ** 2)[:, None]
    return fade(m, 0.0, 0.0)


if __name__ == '__main__':
    vs = [variant(False, FALL), variant(False, RISE), variant(True, FALL), variant(True, RISE)]
    end = np.concatenate(vs)
    sf.write('out/loading-end.wav', end, SR, subtype='PCM_24')
    subprocess.run(['ffmpeg', '-hide_banner', '-loglevel', 'error', '-y', '-i', 'out/loading-end.wav', '-c:a', 'libmp3lame', '-b:a', '256k',
                    '-metadata', 'title=Lowtide - Loading (endings)', '-metadata', 'artist=Cloak Studios', 'out/loading-end.mp3'], check=True)
    for i, v in enumerate(vs):
        hit = v[int(HIT * SR):int(HIT * SR) + SR]
        print(f'variant {i}: peak {20*np.log10(np.abs(v).max()):.1f} dBFS, hit loudness {lufs(np.concatenate([hit, hit])):.1f} LUFS, '
              f'end level {20*np.log10(np.abs(v[-int(0.3*SR):]).max()+1e-12):.1f} dBFS')

    # ---- preview: the game's logic (audio.js songEnd) on three loading screens that finish at different moments
    loop, _ = sf.read('out/loop.wav', always_2d=True)
    Lsec = len(loop) / SR; beat = Lsec / 96
    FALLBARS = [3, 7, 11, 18, 19, 23]
    HALLP = make_ir(t60=3.4, pre_ms=32, size=1.4, damp_hz=4200, er=0.35, seed=41, diffusion_ms=40, low_t60_mult=1.1)
    takes = []
    for start, done in [(11.4, 19.4), (0.0, 7.2), (34.0, 42.0)]:
        t = done + 0.06
        k = int(np.ceil(t / beat - 1e-6)); tc = k * beat; bar = (k % 96) // 4
        soft = bar < 4; fall = bar in FALLBARS; v = (2 if soft else 0) + (0 if fall else 1)
        a = int(start * SR); c = int(tc * SR)
        song = loop[a:c].copy()
        ch = int(0.07 * SR); song[-ch:] *= np.linspace(1, 0, ch)[:, None]           # the band chokes on the beat
        if start > 0:
            fi = int(0.4 * SR); song[:fi] *= np.linspace(0, 1, fi)[:, None]
        take = np.zeros((len(song) + NS, 2)); take[:len(song)] += song
        tail = convolve(np.vstack([loop[c - int(0.12 * SR):c] * 0.35, np.zeros((NS, 2))]), HALLP)
        take[len(song) - int(0.12 * SR):len(song) - int(0.12 * SR) + len(tail)] += tail[:len(take) - len(song) + int(0.12 * SR)]
        take[len(song):] += vs[v]
        print(f'take: loaded at {done:.1f} s -> cut on beat {k} (bar {bar + 1}) at {tc:.3f} s, variant {v}')
        takes += [take, np.zeros((int(1.2 * SR), 2))]
    pv = np.concatenate(takes)
    sf.write('out/ending-preview.wav', pv, SR, subtype='PCM_24')
    subprocess.run(['ffmpeg', '-hide_banner', '-loglevel', 'error', '-y', '-i', 'out/ending-preview.wav', '-c:a', 'libmp3lame', '-b:a', '256k',
                    '-metadata', 'title=Lowtide - Loading ending (preview)', '-metadata', 'artist=Cloak Studios', 'out/ending-preview.mp3'], check=True)
