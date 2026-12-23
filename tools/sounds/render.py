"""Renders every interface sound in Ludo into one file: src/sounds/ui.flac, with src/sounds/map.js saying where each
one is and how loud it plays. Needs ffmpeg, numpy and scipy:  python3 tools/sounds/render.py [folder for a WAV of each]

One instrument set and one key (D major, the key of the boot sound), so any two sounds that overlap agree. Every sound
is built the same way: something real being touched (foley), what it's made of (a struck bar, wood or glass), and
weight under it only when something big moves. The room and the position on screen are added live by src/sfx.js."""
import json, os, subprocess, sys, wave
import numpy as np
from studio import *

OUT = os.path.join(HERE, '..', '..', 'src', 'sounds')
S = {}                                               # name -> (loudness target, [takes])


def sound(name, target, *takes): S[name] = (target, list(takes))


# the recorded touches: a plastic button going down and coming up, a light switch, a heavy power button
down = lambda rate=1, hi=4200, dur=.030: foley('remote', .0185, dur, rate, 220, hi, .6)
up = lambda rate=1, hi=5000, dur=.045: foley('remote', .1985, dur, rate, 180, hi, .6)
snap = lambda rate=1, hi=6500, dur=.030: foley('switch', .0105, dur, rate, 300, hi, .6)
clunk = lambda rate=1, hi=3000, dur=.12: foley('tvon', .372, dur, rate, 90, hi, .7)
cushion = lambda rate=1, hi=600, dur=.12: foley('sofa', 1.028, dur, rate, 60, hi, .7)
thud = lambda rate=1, hi=260, dur=.45: foley('door_close', .305, dur, rate, 45, hi, .8)

# ---------- moving: heard hundreds of times, so there are six takes and none of them is a note ----------
sound('move', -34.5, *[Mix(.12).add(down(r, 3900), 0, -5, p * .1).add(wood(note('D5') * (1 + c / 1000), .052, .62, pos), .0005, 0).add(skin(178, .042, 2.2), 0, -9).master()
                     for r, c, pos, p in [(.84, 0, .1, 0), (.88, 3, .5, 1), (.81, -2, .3, -1), (.90, 2, .8, 0), (.86, -4, .6, 1), (.83, 4, .2, -1)]])
sound('hover', -42, *[Mix(.08).add(down(r, 2300, .022), 0, -4).add(wood(note('A5') * (1 + c / 1000), .030, 1.0, pos), 0, 0).master(.5, 7000) for r, c, pos in [(1.1, 0, .2), (1.16, 4, .6), (1.05, -4, .4)]])
sound('edge', -36, *[Mix(.2).add(cushion(1.25 * r, 900), 0, -5).add(wood(note('D4') * r, .06, 1.9), 0, 0).add(wood(note('A4') * r, .04, 1.6), 0, -7).master(.8, 4000) for r in (1, .97)])
sound('tabNext', -30, Mix(.4).add(down(.9), 0, -9, -.12).add(bar(note('A4'), .15, .9), 0, -4, -.12).add(up(1.05), .044, -11, .12).add(bar(note('D5'), .26, .75), .045, 0, .12).master())
sound('tabPrev', -30, Mix(.4).add(down(.9), 0, -9, .12).add(bar(note('D5'), .13, .9), 0, -4, .12).add(up(.95), .044, -11, -.12).add(bar(note('A4'), .28, .95), .045, 0, -.12).master())

# ---------- pressing ----------
sound('press', -40, *[Mix(.08).add(down(.72 * r, 2600), 0, 0).add(skin(150, .034, 2.4), 0, -6).master(.6, 6000) for r in (1, 1.05, .96)])
sound('tap', -31, *[Mix(.18).add(up(1.15 * r, 5200), 0, -5).add(bar(note('A4') * (1 + c / 1000), .10, .7, pos), 0, 0).add(skin(165, .04, 2.2), 0, -10).master() for r, c, pos in [(1, 0, .2), (1.04, 2, .6), (.97, -2, .4)]])
sound('select', -26.5, *[Mix(.55).add(up(1.04 * r, 5200), 0, -7).add(bar(note('D5'), .40, .72, pos), .001, 0).add(glass(note('A5'), .30, .6, pos), .003, -14, p * .3).add(skin(147, .09, 3), 0, -8).master()
                       for r, pos, p in [(1, .1, 1), (1.04, .5, -1), (.97, .3, 1)]])
sound('back', -28, *[Mix(.42).add(down(.80 * r, 3000), 0, -7).add(bar(note('A4'), .27, 1.25, pos), .001, 0).add(bar(note('D4'), .22, 1.6), .012, -9, -.15).add(skin(123, .07, 3), 0, -8).master() for r, pos in [(1, .2), (.96, .6)]])
sound('toggleOn', -28, Mix(.4).add(snap(.86), 0, -8).add(bar(note('D5'), .11, .7), 0, -5, -.08).add(up(1.1), .043, -12).add(bar(note('F#5'), .24, .62), .044, 0, .08).master())
sound('toggleOff', -29, Mix(.4).add(snap(.76, 5000), 0, -8).add(bar(note('F#5'), .10, .9), 0, -6, .08).add(down(.85), .043, -12).add(bar(note('D5'), .22, 1.1), .044, 0, -.08).master())
SCALE = ['D4', 'E4', 'F#4', 'A4', 'B4', 'D5', 'E5', 'F#5', 'A5', 'B5', 'D6']          # the volume, 0 to 10
sound('step', -30, *[Mix(.3).add(down(.9 + i * .03), 0, -13).add(bar(note(n), .19, .95 - i * .04), 0, 0).master() for i, n in enumerate(SCALE)])

# ---------- the on-screen keyboard ----------
sound('key', -34, *[Mix(.09).add(down(r, 3700), 0, 0).add(cushion(1.9, 900, .05), 0, -8).add(wood(note('D5') * k, .028, .9, .3), 0, -5).master() for r, k in [(.98, 1), (1.06, 1.03), (.93, .97), (1.10, 1.05), (1.01, .99)]])
sound('keyDelete', -33, Mix(.12).add(up(.86, 3400), 0, 0).add(wood(note('A4'), .04, 1.2), 0, -4).add(cushion(1.5, 700, .06), 0, -7).master())
sound('keySpace', -33, Mix(.13).add(down(.70, 2600), 0, 0).add(cushion(1.3, 600, .08), 0, -3).add(wood(note('D4'), .045, 1.8), 0, -6).add(up(.8, 2600), .03, -12).master())

# ---------- things sliding in and out ----------
sound('open', -26, Mix(.7).add(air('clothes', .03, .28, 420, 2700, .45, 1.0, 1.0, .5), 0, -13).add(up(.92, 4200), 0, -11).add(skin(147, .11, 3.4), 0, -7).add(bar(note('A4'), .26, .9), 0, -4, -.15).add(bar(note('E5'), .48, .75), .058, 0, .12).add(glass(note('A5'), .5, .6), .060, -15, .3).master())
sound('close', -28, Mix(.6).add(air('clothes', .10, .24, 2100, 380, .3, 1.0, 1.0, -.5), 0, -14).add(bar(note('E5'), .18, 1.0), 0, -4, .12).add(bar(note('A4'), .32, 1.15), .055, 0, -.12).add(skin(123, .10, 3.4), .058, -6).add(down(.74, 2600), .057, -11).master())
sound('pageNext', -31, Mix(.32).add(air('towel', .17, .17, 700, 3400, .35, .9, 1.25, .95), 0, -3).add(down(.9), .035, -8, .2).add(wood(note('D5'), .06, .7), .035, -2, .2).master())
sound('pagePrev', -31, Mix(.32).add(air('towel', .17, .17, 700, 3400, .35, .9, 1.18, -.95), 0, -3).add(down(.86), .035, -8, -.2).add(wood(note('B4'), .06, .8), .035, -2, -.2).master())
sound('enter', -23.5, Mix(1.5).add(thud(.95), 0, -5).add(skin(73.4, .30, 5), .004, -3).add(air('wardrobe_close', 1.9, .52, 300, 2400, .42, 1.0, 1.1, .25), 0, -13).add(bar(note('D4'), .55, 1.8), .02, -7)
      .add(glass(note('D5'), .95, .8), .045, -2, -.22).add(glass(note('A5'), 1.0, .7), .105, -4, .18).add(glass(note('E6'), .9, .6), .165, -13, .34).master(.8))
sound('leave', -26, Mix(1.0).add(air('wardrobe_close', 2.1, .36, 1900, 320, .25, 1.0, 1.0, -.25), 0, -13).add(glass(note('A5'), .42, .9), 0, -6, .18).add(glass(note('D5'), .62, 1.0), .062, -1, -.12).add(bar(note('A3'), .30, 2.2), .115, -6).add(skin(82, .20, 5), .115, -4).master(.8))

# ---------- things that happen ----------
sound('send', -28, Mix(.7).add(air('towel', .16, .22, 900, 5200, .4, .9, 1.4, .6), 0, -7).add(up(1.2), 0, -12).add(glass(note('A5'), .24, .6), .052, -4, -.05).add(glass(note('D6'), .46, .5), .108, 0, .22).master())
sound('receive', -29, Mix(.7).add(cushion(1.6, 900, .06), 0, -10).add(bar(note('F#5'), .22, 1.0), 0, -3, -.18).add(bar(note('A5'), .42, .9), .085, 0, -.05).master())
sound('notify', -26.5, Mix(1.7).add(bar(note('E5'), .60, .9), 0, -3, -.14).add(glass(note('E5'), .8, .8), 0, -9, -.2).add(bar(note('A5'), .75, .75), .135, -1, .12).add(glass(note('A5'), 1.35, .7), .135, -5, .2).add(bar(note('D4'), .9, 2.0), .137, -11).add(glass(note('E6'), 1.0, .5), .15, -20, .4).master())
sound('ready', -25, Mix(2.1).add(bar(note('A4'), .5, 1.0), 0, -3, -.25).add(bar(note('E5'), .6, .85), .092, -2, .05).add(bar(note('F#5'), .9, .75), .184, 0, .2).add(glass(note('F#5'), 1.7, .7), .184, -7, .25).add(glass(note('A4'), 1.5, 1.1), 0, -13, -.3)
      .add(glass(note('D6'), 1.3, .5), .30, -14, -.35).add(skin(147, .22, 4), .184, -9).add(bar(note('D4'), 1.1, 2.0), .186, -8).master())
sound('error', -26, Mix(.5).add(down(.7, 2200), 0, -9).add(bar(note('F4'), .13, 1.4), 0, -2, .06).add(bar(note('F5'), .10, 1.2), 0, -11, .1).add(skin(104, .09, 3.6), 0, -5).add(down(.64, 2000), .118, -9).add(bar(note('D4'), .20, 1.6), .118, 0, -.06).add(bar(note('D5'), .14, 1.3), .118, -10, -.1).add(skin(82, .13, 3.8), .118, -4).master(.9, 5000))
sound('drop', -27, Mix(.75).add(glass(note('D6'), .16, .6), 0, -11, .3).add(bar(note('A5'), .14, .7), .042, -8, .18).add(bar(note('F#5'), .15, .8), .086, -5, .04).add(bar(note('D5'), .42, .85), .132, 0, -.08).add(skin(110, .15, 3.6), .132, -4).add(up(.85, 3600), .131, -9).master())
sound('remove', -28, Mix(.5).add(air('clothes', .02, .26, 1800, 420, .2, .8, 1.35, -.3), 0, -5).add(bar(note('A4'), .13, 1.4), .03, -7, .1).add(bar(note('D4'), .24, 1.5), .098, 0, -.05).add(bar(note('D5'), .15, 1.3), .098, -11, 0).add(skin(92, .14, 3.8), .10, -3).master(.8, 7000))
sound('shutter', -26, Mix(.3).add(snap(.92, 9000, .04), 0, 0, -.1).add(down(.8, 5000), .004, -4).add(foley('towel', .185, .05, 1.5, 900, 7000, .7), .016, -17).add(foley('tvon', .385, .075, 1.35, 260, 7500, .75), .074, -2, .1).add(up(.9), .080, -5, .1).master(.8, 13000))
sound('padOn', -26, Mix(1.0).add(clunk(1.15, 2400, .06), 0, -14).add(bar(note('D5'), .26, .95), 0, -3, -.18).add(skin(110, .13, 3.4), 0, -7).add(bar(note('A5'), .62, .8), .105, 0, .16).add(glass(note('A5'), .8, .7), .105, -9, .25).add(skin(147, .13, 3.4), .105, -9).master())
sound('padOff', -28, Mix(.9).add(bar(note('A5'), .20, 1.1), 0, -4, .16).add(bar(note('D5'), .46, 1.2), .105, 0, -.12).add(skin(98, .14, 3.8), .105, -6).add(down(.7, 2400), .104, -12).master(.7, 7000))
sound('ping', -34, *[Mix(.7).add(glass(note(n), .5, 1.3), 0, 0, p).add(cushion(1.5, 600, .05), 0, -14).master(.5, 6000) for n, p in [('D5', -.2), ('A5', .2)]])

# ---------- starting up, playing, switching off ----------
sound('power', -25, Mix(1.8).add(clunk(.82, 2600, .16), 0, -5).add(skin(73.4, .34, 5), .012, -3).add(bar(note('D4'), .55, 1.9), .03, -5).add(glass(note('A4'), .7, 1.1), .045, -5, -.25).add(glass(note('D5'), .7, 1.0), .085, -8, .25).master(.8))
sound('launch', -19.5, Mix(2.4).add(clunk(.78, 2000, .16), 0, -11).add(thud(.82, 240, .6), 0, -3).add(skin(55, .55, 6), .006, 0).add(skin(110, .26, 4), .004, -7).add(air('wardrobe_close', 1.3, 1.05, 260, 3600, .5, .9, 1.0, .3), 0, -13)
      .add(bar(note('D4'), 1.2, 1.7), .03, -4, -.1).add(bar(note('A4'), 1.2, 1.3), .03, -7, .15).add(glass(note('D5'), 1.5, .8), .05, -4, -.3).add(glass(note('A5'), 1.6, .7), .125, -5, .22).add(glass(note('E6'), 1.6, .55), .20, -10, -.38).add(glass(note('F#6'), 1.7, .5), .275, -13, .42).master(.9))
sound('off', -26, Mix(1.6).add(bar(note('F#5'), .42, 1.0), 0, -4, .2).add(bar(note('E5'), .42, 1.1), .125, -3, .02).add(bar(note('A4'), .85, 1.3), .25, 0, -.15).add(glass(note('A4'), 1.2, 1.2), .25, -10, -.25).add(clunk(.75, 1500, .12), .25, -13).add(skin(73.4, .3, 5), .252, -6).master(.8, 8000))


def main():
    os.makedirs(OUT, exist_ok=True); reel, clips, at = [], {}, 0
    for name, (target, takes) in S.items():
        row = []
        for i, x in enumerate(takes):
            gain = target - loudness(x)                                    # what makes this one as loud as it's meant to be
            # Played that much quieter, the bottom bits are far below hearing: leave them out and the file halves.
            bits = int(np.clip(np.ceil((88 + gain) / 6.02), 10, 16)); q = 2 ** (16 - bits)
            y = (np.round(x * 32000 / q) * q).astype(np.int16)
            row.append([round(at / SR, 5), round(len(y) / SR, 4), round(db(gain) * 32768 / 32000, 4)]); reel += [y, np.zeros((240, 2), np.int16)]; at += len(y) + 240
            if len(sys.argv) > 1:
                os.makedirs(sys.argv[1], exist_ok=True)
                with wave.open(os.path.join(sys.argv[1], f'{name}{i if len(takes) > 1 else ""}.wav'), 'wb') as w:
                    w.setnchannels(2); w.setsampwidth(2); w.setframerate(SR); w.writeframes(y.tobytes())
        clips[name] = row
    f = os.path.join(OUT, 'ui.flac')
    subprocess.run(['ffmpeg', '-v', 'error', '-y', '-f', 's16le', '-ar', str(SR), '-ac', '2', '-i', '-', '-map_metadata', '-1', '-fflags', '+bitexact', '-flags:a', '+bitexact', '-compression_level', '12', '-frame_size', '2048', f], input=np.concatenate(reel).tobytes(), check=True)
    rows = ',\n'.join(f'  {k}: {json.dumps(v)}' for k, v in clips.items())
    with open(os.path.join(OUT, 'map.js'), 'w') as m:
        m.write(f'// Written by tools/sounds/render.py: where each sound is in ui.flac. Takes of [start, length, gain], in seconds.\nexport const CLIPS = {{\n{rows},\n}};\n')
    print(f'{len(S)} sounds, {sum(len(v[1]) for v in S.values())} takes, {at / SR:.1f} s, {os.path.getsize(f) / 1024:.0f} KB')


main()
