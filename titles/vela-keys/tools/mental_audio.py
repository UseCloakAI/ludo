"""Render six original mental state sounds. Run with Python, numpy, scipy and ffmpeg."""
from pathlib import Path
import subprocess
import numpy as np
from scipy.signal import butter, sosfilt, fftconvolve

RATE = 48000
rng = np.random.default_rng(34071)
t = np.arange(3 * RATE) / RATE


def rise(x):
    return .5 - .5 * np.cos(np.pi * np.clip(x, 0, 1))


def air(lo, hi):
    noise = rng.standard_normal(len(t))
    wave = sosfilt(butter(2, [lo, hi], fs=RATE, btype="band", output="sos"), noise)
    return wave / wave.std()


def cue(index):
    dark = index < 3
    depth = index % 3
    out = np.zeros((len(t), 2))

    def place(wave, pan):
        out[:] += wave[:, None] * np.sqrt([1-pan, 1+pan])

    # Strike a virtual resonator. The darker instrument loses tension as it rings.
    def strike(start, hz, power, decay, pan, bend, attack=.006):
        u = np.maximum(t-start, 0)
        freq = hz * (1 + bend*np.exp(-u/.156) + .003*np.sin(23*u)*rise(u/.31))
        phase = 2*np.pi*np.cumsum(freq)/RATE
        modes = [1, 2.012, 2.957, 4.216, 6.09, 9.33] if dark else [1, 2.001, 3.009, 4.034, 5.1, 7.21]
        for j, ratio in enumerate(modes):
            env = rise(u/attack) * np.exp(-u*(1+.42*j)/decay)
            amp = [1, .46, .34, .19, .14, .07][j]
            place(power*amp*env*np.sin(phase*ratio+rng.uniform(-1, 1)),
                  pan + rng.uniform(-.14, .14))
        place(.19*power*air(600, 5600)*rise(u/.002)*np.exp(-u/.019), pan)

    if dark:
        root = [146.83, 110, 87.31][depth]
        strike(.014, root*2.12, .58, .39, -.24, .045)
        strike(.063, root/2, 1.23, .48+.14*depth, 0, .74, .018)
        strike(.14, root*2, .67, .64, .18, .055, .07)
        # Slowly split the ringing overtone into a beating minor second.
        strike(.23, root*1.8877, .26+.13*depth, .78, -.34, .06, .25)
        place(.13*air(90, 390)*rise(t/.09)*np.exp(-t/.55), .08)
        if depth:
            strike(.49, root/2, .61, .2, 0, .44, .022)
            strike(.41, root*2.82, .23*depth, .72, .49, .113, .29)
        if depth == 2:
            strike(.81, 46, .65, .26, 0, .39, .019)
            place(.07*air(1250, 2200)*rise(t/.72)*np.exp(-t/.64), -.42)
    else:
        # A warm F pedal opens into a sixth and a high glass harmonic.
        strike(.012, 174.61, .91, .36, 0, .035)
        strike(.055, 523.25, .52, .54, -.26, .005)
        strike(.177, 698.46, .41, .56, .27, -.006)
        if depth:
            strike(.104, 440, .43, .49, -.11, .009)
            strike(.33, 880, .33, .64, .34, -.009)
        if depth == 2:
            strike(.43, 1046.5, .24, .72, -.37, .006)
            strike(.27, 293.66, .4, .59, .12, .003, .12)
    for channel in range(2):
        ir = air(240, 5300)*rise((t-.019)/.047)*np.exp(-t/ .34)
        out[:, channel] += .39*fftconvolve(out[:, channel], ir/np.linalg.norm(ir))[:len(t)]
    out *= rise((2.91-t)/.51)[:, None]
    return np.tanh(out * ([.092,.099,.127,.078,.084,.089][index]/out.std()))


bank = np.concatenate([cue(i) for i in range(6)]).astype('<f4')
target = Path(__file__).resolve().parents[1]/"lowtide/media/sfx/mental.mp3"
subprocess.run(["ffmpeg", "-loglevel", "error", "-y", "-f", "f32le", "-ar", str(RATE),
                "-ac", "2", "-i", "-", "-b:a", "256k", str(target)], input=bank.tobytes(), check=True)
