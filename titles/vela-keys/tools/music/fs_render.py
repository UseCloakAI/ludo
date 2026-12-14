"""Render notes through FluidSynth (MuseScore General) to float arrays."""
import mido, subprocess, os, tempfile, numpy as np, soundfile as sf
SF = "/usr/share/sounds/sf3/MuseScore_General_Full.sf3"
SR = 48000

def write_midi(path, events, bank=0, program=0, channel=0, tpq=960, bpm=120.0):
    """events: list of (t_sec, kind, a, b): kind 'on' (note, vel), 'off' (note, 0), 'cc' (num, val), 'pb' (value -8192..8191, 0)"""
    mid = mido.MidiFile(ticks_per_beat=tpq); tr = mido.MidiTrack(); mid.tracks.append(tr)
    tempo = mido.bpm2tempo(bpm); tr.append(mido.MetaMessage('set_tempo', tempo=tempo, time=0))
    ch = channel
    if channel != 9:
        tr.append(mido.Message('control_change', channel=ch, control=0, value=bank, time=0))
    tr.append(mido.Message('program_change', channel=ch, program=program, time=0))
    tr.append(mido.Message('control_change', channel=ch, control=7, value=127, time=0))
    tr.append(mido.Message('control_change', channel=ch, control=10, value=64, time=0))
    tr.append(mido.Message('control_change', channel=ch, control=91, value=0, time=0))
    tr.append(mido.Message('control_change', channel=ch, control=93, value=0, time=0))
    order = {'off': 0, 'cc': 1, 'pb': 1, 'on': 2}
    evs = sorted(events, key=lambda e: (e[0], order[e[1]]))
    tick_per_sec = tpq * bpm / 60.0
    last = 0
    for t, kind, a, b in evs:
        tick = int(round(t * tick_per_sec)); dt = max(0, tick - last); last = max(last, tick)
        if kind == 'on': tr.append(mido.Message('note_on', channel=ch, note=int(a), velocity=int(max(1, min(127, b))), time=dt))
        elif kind == 'off': tr.append(mido.Message('note_off', channel=ch, note=int(a), velocity=0, time=dt))
        elif kind == 'cc': tr.append(mido.Message('control_change', channel=ch, control=int(a), value=int(max(0, min(127, b))), time=dt))
        elif kind == 'pb': tr.append(mido.Message('pitchwheel', channel=ch, pitch=int(max(-8192, min(8191, a))), time=dt))
    tr.append(mido.MetaMessage('end_of_track', time=int(2 * tick_per_sec)))
    mid.save(path)

def render(events, bank=0, program=0, drums=False, gain=0.5, length=None):
    with tempfile.TemporaryDirectory() as d:
        mp = os.path.join(d, 'in.mid'); wp = os.path.join(d, 'out.wav')
        write_midi(mp, events, bank=bank, program=program, channel=9 if drums else 0)
        cmd = ["fluidsynth", "-ni", "-q", "-R", "0", "-C", "0", "-r", str(SR), "-g", str(gain),
               "-o", "synth.polyphony=512",
               "-F", wp, "-T", "wav", "-O", "float", SF, mp]
        subprocess.run(cmd, check=True, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
        x, sr = sf.read(wp, dtype='float32', always_2d=True)
        assert sr == SR
    if length is not None:
        if len(x) < length: x = np.vstack([x, np.zeros((length - len(x), 2), np.float32)])
        else: x = x[:length]
    return x
