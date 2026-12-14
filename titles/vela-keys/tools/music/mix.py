"""Mix the Lowtide loading loop (run after song.py; then master.py).

The loop is mixed as three back-to-back copies so every reverb, delay, compressor and limiter
is in steady state; the middle copy is cut out sample-exact. Everything time-varying (filter
automation, tremolo, autopan, chorus, surf) has a whole number of cycles per loop, so the
middle copy's end flows into its own start.
"""
import numpy as np, soundfile as sf, subprocess, json, sys, time
from dsp import *
from instruments import amp_tremolo_spring, surf
import song as S

L, N1, BAR, BEAT, T = S.L, S.N1, S.BAR, S.BEAT, S.T
N3 = 3 * L
t0 = time.time()
st = {k: v.astype(np.float64) for k, v in np.load('out/stems.npz').items()}


def tile(x):
    """overlap-add one-loop render (with tail) into 3 consecutive loops"""
    out = np.zeros((N3, x.shape[1]) if x.ndim == 2 else N3)
    for k in range(3):
        a = k * L; b = min(N3, a + len(x))
        out[a:b] += x[:b - a]
    # the tail of the 3rd copy that falls past N3 belongs to a 4th loop: wrap it to the start so
    # copy 1 also sees a "previous loop" (keeps the whole buffer periodic)
    over = len(x) - L
    if over > 0:
        out[:over] += x[L:L + over] if True else 0
    return out


def loop_curve(points, n=L):
    """piecewise-exponential automation over one loop, points (time_s, value>0), tiled x3"""
    pts = sorted(points)
    t = np.arange(n) / SR
    lv = np.interp(t, [p[0] for p in pts], [np.log(p[1]) for p in pts])
    c = np.exp(lv)
    return np.concatenate([c, c, c])


def lin_curve(points, n=L):
    pts = sorted(points)
    t = np.arange(n) / SR
    c = np.interp(t, [p[0] for p in pts], [p[1] for p in pts])
    return np.concatenate([c, c, c])


def gate_lufs(x, a=L, b=2 * L):
    return lufs(x[a:b])


GAINS = {}


def set_level(x, target, a=L, b=2 * L, name=None):
    g = db(target - gate_lufs(x, a, b))
    if name: GAINS[name] = float(g)      # ending.py reuses these so the stinger sits at the loop's levels
    return x * g


# ---------------------------------------------------------------- tile all stems
X = {k: tile(v) for k, v in st.items()}
cycles = lambda hz: round(hz * L / SR)          # whole cycles per loop
n = np.arange(N3)
print('tiled', round(time.time() - t0, 1)); t0 = time.time()

# sidechain source: kick hits (pre-processing), normalized envelope
kick_env = np.abs(X['kick']).max(1)

# ---------------------------------------------------------------- drums
kick = eq(X['kick'], [('hp', 46, 0.8, 0), ('peak', 92, 1.0, 2.5), ('peak', 380, 1.2, -4.0), ('peak', 3800, 1.0, 3.0),
                      ('hs', 9000, 0.7, -2.0)])
kick = compress(kick, -14, 4, 0.002, 0.09, 6)
kick = sat_tanh(kick * 1.2, 1.5, 0.5)
kick = set_level(kick, -19.5, name='kick')

snare = eq(X['snare'], [('hp', 110, 0.7, 0), ('peak', 210, 1.0, 2.5), ('peak', 950, 1.2, -2.5), ('peak', 5200, 0.9, 3.0),
                        ('hs', 11000, 0.7, 1.5)])
snare = compress(snare, -16, 4, 0.004, 0.12, 6)
snare = sat_tanh(snare * 1.3, 1.6, 0.4)
snare = set_level(snare, -21.0, name='snare')

hats = eq(X['hats'], [('hp', 450, 0.7, 0), ('peak', 3000, 1.0, -2.0), ('hs', 10000, 0.7, 2.0)])
hats = compress(hats, -20, 3, 0.002, 0.06, 6)
hats = set_level(hats, -31.5, name='hats')

perc = eq(X['perc'], [('hp', 180, 0.7, 0), ('hs', 9000, 0.7, 1.0)])
perc = set_level(perc, -31.0, name='perc')

crash = eq(X['crash'], [('hp', 350, 0.7, 0), ('peak', 4500, 1.5, -2.0)])
crash = set_level(crash, -30.0, name='crash')

drums = kick + snare + hats + perc + crash
# bus: glue + parallel crunch
db_comp = compress(drums, -18, 3.5, 0.012, 0.12, 8)
crunch = sat_tanh(compress(drums, -30, 10, 0.001, 0.08, 4, makeup_db=12), 2.5)
crunch = eq(crunch, [('hp', 80, 0.7, 0), ('lp', 9000, 0.7, 0)])
drums = db_comp + 0.22 * crunch
ROOM = make_ir(t60=0.55, pre_ms=4, size=0.5, damp_hz=6500, er=0.7, seed=21, diffusion_ms=6)
drums_room = convolve(hp(snare * 1.0 + hats * 0.6 + perc * 0.7 + kick * 0.25, 150), ROOM) * 0.16

# ---------------------------------------------------------------- 808
bass = eq(X['bass'], [('hp', 27, 0.7, 0), ('peak', 55, 0.8, 1.0), ('lp', 4200, 0.7, 0)])
bass = duck(bass, kick_env, 3.0, 0.002, 0.11)
bass = compress(bass, -16, 3, 0.01, 0.2, 6)
bass = set_level(bass, -18.8, name='bass')

# ---------------------------------------------------------------- music
# EP: suitcase autopan (quarter notes) + light chorus
ep = eq(X['ep'], [('hp', 110, 0.7, 0), ('peak', 300, 1.0, -2.0), ('peak', 2600, 1.0, 1.5), ('lp', 9000, 0.7, 0)])
lfo = np.sin(TWO_PI * cycles(1.5) * (n % L) / L)
pan = 0.55 * lfo
gl, gr = pan_gains(pan)
epm = ep.mean(1)
ep = np.stack([epm * gl, epm * gr], 1) * np.sqrt(2)
ep = chorus(ep, cycles(0.75) * SR / L, 2.0, 9.0, 0.35)
ep = compress(ep, -20, 2.5, 0.01, 0.15, 6)
ep = set_level(ep, -25.5, name='ep')

pad = eq(X['pad'], [('hp', 160, 0.7, 0), ('peak', 450, 1.0, -2.5), ('lp', 7000, 0.7, 0)])
pad = chorus(pad, cycles(0.5) * SR / L, 3.5, 11.0, 0.6)
pad = set_level(pad, -29.0, name='pad')

piano = eq(X['piano'], [('hp', 60, 0.7, 0), ('peak', 280, 1.0, -2.0), ('peak', 3200, 1.0, 1.0), ('hs', 10000, 0.7, -1.5)])
piano = sat_tape(piano, 1.3, 0.04)
piano = compress(piano, -22, 2.5, 0.008, 0.2, 8)
piano = set_level(piano, -26.5, name='piano')

lead = eq(X['lead'], [('hp', 160, 0.7, 0), ('peak', 420, 1.0, -2.5), ('peak', 2400, 1.0, 2.0), ('hs', 8000, 0.7, -1.0)])
lead = sat_tape(lead, 1.6, 0.06)
lead = compress(lead, -20, 3, 0.006, 0.15, 6)
lead = set_level(lead, -21.5, name='lead')

strings = 0.0
violins = set_level(eq(X['violins'], [('hp', 180, 0.7, 0), ('peak', 2500, 1.0, 1.0), ('hs', 8000, 0.7, 1.5)]), -26.5, name='violins')
celli = set_level(eq(X['celli'], [('hp', 55, 0.7, 0), ('peak', 250, 1.0, -1.5)]), -26.5, name='celli')
violas = set_level(eq(X['violas'], [('hp', 120, 0.7, 0), ('peak', 300, 1.0, -1.5)]), -30.5, name='violas')
choir = set_level(eq(X['choir'], [('hp', 200, 0.7, 0), ('peak', 400, 1.0, -2.0), ('hs', 6000, 0.7, 2.0)]), -29.5, name='choir')
strings = width(violins, 1.2) + celli + violas + choir

music = ep + pad + piano + strings
# sidechain pump from the kick (subtle)
music = duck(music, kick_env, 2.2, 0.003, 0.16)
lead_d = duck(lead, kick_env, 1.0, 0.003, 0.12)

# ---------------------------------------------------------------- guitar (outside the band filter): amp + 16th tremolo + spring
gtr = X['guitar'].mean(1)
gtr = amp_tremolo_spring(gtr, cycles(6.0) * 3, depth=0.5, drive=2.0)
gtr = to_stereo(gtr, -0.18)
SPRING = make_spring_ir(2.4)
gtr_spring = convolve(gtr, SPRING)
gtr = set_level(gtr, -24.0, name='gtr')
gtr_spring = gtr_spring * (np.sqrt((gtr ** 2).mean()) / (np.sqrt((gtr_spring ** 2).mean()) + 1e-12)) * 0.55

# ---------------------------------------------------------------- water drops (brand blink)
drops = set_level(eq(X['drops'], [('hp', 300, 0.7, 0)]), -28.0, name='drops')

# ---------------------------------------------------------------- spaces
PLATE = make_ir(t60=1.8, pre_ms=14, size=0.6, damp_hz=7500, er=0.25, seed=31, diffusion_ms=8, bright=0.2)
HALL = make_ir(t60=3.4, pre_ms=32, size=1.4, damp_hz=4200, er=0.35, seed=41, diffusion_ms=40, low_t60_mult=1.1)
plate_in = snare * 0.22 + lead * 0.16 + ep * 0.12 + perc * 0.08
hall_in = strings * 0.34 + pad * 0.18 + piano * 0.2 + drops * 0.5 + gtr * 0.18 + lead * 0.12 + choir * 0.3
plate = convolve(hp(plate_in, 200), PLATE)
hall = convolve(eq(hall_in, [('hp', 220, 0.7, 0), ('hs', 6000, 0.7, -3)]), HALL)
# echoes: dotted eighth ping-pong for lead and guitar, quarter for the drops
echo1 = pingpong(lead * 0.22 + gtr * 0.16, 0.75 * BEAT, fb=0.36, lpf=3600, hpf=350)
echo2 = pingpong(drops * 0.45 + piano * 0.04, 1.0 * BEAT, fb=0.42, lpf=4200, hpf=500)
echo1 = duck(echo1, np.abs(lead).max(1), 4.0, 0.01, 0.25)   # echoes bloom in the gaps

# ---------------------------------------------------------------- band bus + the intro filter (closes on bar 24, opens over bars 1-4)
band = drums + drums_room + bass + music + lead_d + plate + hall * 0.9 + echo1
end24 = T(24, 8)
fc = loop_curve([(0.0, 360), (T(3, 0), 620), (T(4, 0), 1400), (T(4, 12), 5200), (T(5, 0) - 0.02, 12000), (T(5, 0), 22000),
                 (end24, 22000), (end24 + 0.35 * BAR, 2400), (L / SR, 360)])
band_f = filt_stereo(svf, band, fc, 0.38, 0)
band_f = filt_stereo(svf, band_f, fc * 1.02, 0.0, 0)
wdry = np.clip((fc - 12000) / 8000, 0, 1)[:, None]
band = band_f * (1 - wdry) + band * wdry
bgain = lin_curve([(0.0, -4.5), (T(4, 0), -3.0), (T(4, 12), -1.5), (T(5, 0) - 0.01, -1.5), (T(5, 0), 0.0), (end24, 0.0),
                   (L / SR, -4.5)])
band = band * db(bgain)[:, None]

# ---------------------------------------------------------------- textures: surf (8 waves per loop), tape hiss
surf_l = surf(L, 8, seed=11)
surf3 = np.concatenate([surf_l] * 3)
surf_g = lin_curve([(0.0, 0.0), (T(4, 0), 0.0), (T(5, 0), -9.0), (T(13, 0), -9.0), (T(14, 0), -6.0), (T(17, 0), -6.0),
                    (T(21, 0), -11.0), (T(24, 8), -11.0), (L / SR, 0.0)])
surf3 = eq(surf3, [('hp', 60, 0.7, 0), ('lp', 6000, 0.7, 0)])
surf3 = set_level(surf3, -31.0, name='surf') * db(surf_g)[:, None]
hiss = np.concatenate([periodic_noise(L, 77, color=-1.5)] * 3)
hiss = eq(hiss, [('hp', 2000, 0.7, 0), ('lp', 14000, 0.7, 0)]) * db(-66)

fxs = set_level(eq(X['fx'], [('hp', 25, 0.7, 0)]), -26.0, name='fxs')

mixbus = band + gtr + gtr_spring + drops + echo2 + surf3 + hiss + fxs + hall * 0.1
print('mixed', round(time.time() - t0, 1)); t0 = time.time()

# ---------------------------------------------------------------- master
m = eq(mixbus, [('hp', 24, 0.7, 0), ('peak', 300, 0.9, -1.0), ('hs', 11000, 0.7, 1.2)])
mid_, side_ = ms(m)
side_ = eq(hp(side_, 140, 2), [('hs', 4500, 0.7, 2.0)])
m = from_ms(mid_, side_)
m = compress(m, -16, 2.0, 0.03, 0.18, 10, rms_ms=8)
m = sat_tape(m * db(1.0), 1.15, 0.02)
TARGET = float(sys.argv[1]) if len(sys.argv) > 1 else -12.0
A0, A1 = L - SR, 2 * L + 3 * SR             # the limiter only needs ~1 s of context either side
np.save('out/premaster.npy', m[A0:A1].astype(np.float32))
seg = m[A0:A1]
gain = TARGET - lufs(seg[SR:SR + L]) + 0.7
for it in range(4):
    out = limit(seg * db(gain), -1.3, 1.5, 0.09)
    got = lufs(out[SR:SR + L])
    if abs(TARGET - got) < 0.1: break
    gain += TARGET - got
print('master', round(time.time() - t0, 1), 'gain', round(gain, 2))
loop = out[SR:SR + L]
nxt = out[SR + L:SR + L + SR]
seam = np.abs(nxt - loop[:SR]).max()
tp = true_peak_db(loop)
print(json.dumps(dict(lufs=round(lufs(loop), 2), true_peak=round(tp, 2), seam_max_diff_db=round(20 * np.log10(seam + 1e-12), 1),
                      seconds=len(loop) / SR)))
json.dump(GAINS, open('out/gains.json', 'w'), indent=1)
sf.write('out/loop.wav', loop.astype(np.float32), SR, subtype='FLOAT')
# stems for inspection (loop 2)
for k, v in dict(drums=drums, bass=bass, music=music, lead=lead_d, gtr=gtr + gtr_spring, band=band).items():
    sf.write(f'out/stem_{k}.wav', v[L:2 * L].astype(np.float32), SR, subtype='FLOAT')
