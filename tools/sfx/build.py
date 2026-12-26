"""Cut the effects bank of The Vela Keys from CC0 recordings. Python 3, numpy, scipy, soundfile, ffmpeg, curl.

    python3 tools/sfx/build.py          build from sources.json (checks every file's SHA-256)
    python3 tools/sfx/build.py --pin    fetch whatever takes.py names and write sources.json again

One-shots go into packs (core.flac, the others mp3) with an index, foley.json:
  sounds: key -> [pack, [[offset, length, gain], ...]]   in 44.1 kHz samples; gain brings a take to 0 dB loudness
Loops are a file each, padded past both ends so an encoder's edges are never heard.
"""
from hashlib import sha256
from pathlib import Path
import json, re, subprocess, sys, tempfile
from concurrent.futures import ThreadPoolExecutor
import numpy as np, scipy.signal as sig, soundfile as sf
sys.dont_write_bytecode = True
from takes import PACKS, LOOPS

here = Path(__file__).resolve().parent
media = here.parents[1]/'titles/vela-keys/lowtide/media/sfx'
cache = Path.home()/'.cache/vela-foley'; cache.mkdir(parents=True, exist_ok=True)
BASE = 'https://huggingface.co/datasets/Fhrozen/FSD50k/resolve/main/clips/'
R, PAD = 44100, 2205


def wanted():
    ids = {re.match(r'\d+', c)[0] for p in PACKS.values() for _, _, cuts in p.values() for c in cuts.split()}
    return sorted(ids | {v[0] for v in LOOPS.values()}, key=int)


def fetch(item):
    path = cache/(item['id']+'.wav')
    if not path.exists():
        part = path.with_suffix('.part')
        subprocess.run(['curl', '-fsSL', '--retry', '3', '-o', part, BASE+item['split']+'/'+item['id']+'.wav'], check=True)
        part.replace(path)
    digest = sha256(path.read_bytes()).hexdigest()
    if item.setdefault('sha256', digest) != digest:
        raise ValueError(f'{path} is not the file sources.json pins')
    return item


def highpass(x, hz):
    return sig.sosfilt(sig.butter(2, hz, 'high', fs=R, output='sos'), x) if hz else x


# ITU-R BS.1770 weighting at 44.1 kHz, so levels are set by how loud a take sounds and not by its peak
def weigh(x):
    def shelf(f0, G, Q):
        K = np.tan(np.pi*f0/R); Vh = 10**(G/20); Vb = Vh**.4996667741545416; a0 = 1+K/Q+K*K
        return [(Vh+Vb*K/Q+K*K)/a0, 2*(K*K-Vh)/a0, (Vh-Vb*K/Q+K*K)/a0], [1, 2*(K*K-1)/a0, (1-K/Q+K*K)/a0]
    K = np.tan(np.pi*38.13547087602444/R); Q = .5003270373238773; a0 = 1+K/Q+K*K
    y = sig.lfilter(*shelf(1681.974450955533, 3.999843853973347, .7071752369554196), x)
    return sig.lfilter([1, -2, 1], [1, 2*(K*K-1)/a0, (1-K/Q+K*K)/a0], y)


def loudness(x, window=.125):
    e = np.concatenate([weigh(x), np.zeros(int(R*window))])**2
    n = int(R*window)
    c = np.cumsum(np.concatenate([[0], e]))
    return -.691+10*np.log10(max((c[n:]-c[:-n]).max()/n, 1e-12))


def envelope(x, hop=110):
    n = len(x)//hop
    return np.sqrt((x[:n*hop].reshape(n, hop)**2).mean(1))+1e-7, hop


def onsets(x, gap):
    """Starts of separate sounds: a rise of 9 dB over the last 60 ms, within 24 dB of the loudest."""
    e, hop = envelope(x); db = 20*np.log10(e); top = db.max(); out = []; i = 0
    while i < len(db):
        before = db[max(0, i-24):max(1, i-2)].min() if i > 2 else -140
        ahead = db[i:i+12].max()
        if db[i]-before > 9 and ahead > top-24:
            out.append(i*hop); i += max(1, int(gap*R/hop))
        else:
            i += 1
    return out


def raw(cid, store={}):
    if cid not in store:
        x, r = sf.read(cache/(cid+'.wav'))
        store[cid] = (x if x.ndim == 1 else x.mean(1))
        assert r == R
    return store[cid]


def tidy(x, length, exact):
    """Trim a take to its own sound, fade both ends."""
    e, hop = envelope(x); db = 20*np.log10(e); top = db.max()
    if not exact:
        start = max(0, int(np.argmax(db > top-18))*hop-int(.01*R)); x = x[start:]
        x = x[:int(length*R)]
    e, hop = envelope(x); db = 20*np.log10(e); top = db.max()
    live = np.nonzero(db > max(top-46, np.percentile(db, 5)+3 if len(db) > 40 and np.percentile(db, 5) > top-46 else -200))[0]
    if len(live): x = x[:min(len(x), (live[-1]+1)*hop+int(.03*R))]
    x = x.copy(); a = min(len(x)//8, int(.0015*R)); b = min(len(x)//3, int(max(.02, min(.35, len(x)/R*.3))*R))
    x[:a] *= np.linspace(0, 1, a); x[-b:] *= np.cos(np.linspace(0, np.pi/2, b))**2
    return x


def cut(spec, length, hp):
    m = re.fullmatch(r'(\d+)(?:\*(\d+))?(?:@([\d.]+))?(?:\+([\d.]+))?', spec)
    cid, many, at, exact = m.groups(); x = highpass(raw(cid), hp)
    if many:
        starts = onsets(x, min(length, .28)*.9); takes = []
        for i, s in enumerate(starts):
            end = starts[i+1]-int(.012*R) if i+1 < len(starts) else len(x)
            if end-s > .05*R: takes.append(tidy(x[max(0, s-int(.004*R)):min(end, s+int(length*R))], length, False))
        level = np.array([loudness(t) for t in takes]); mid = np.median(level)
        keep = sorted(np.argsort(abs(level-mid))[:int(many)])
        return [takes[i] for i in keep]
    if at is not None:
        s = int(float(at)*R)
        return [tidy(x[s:s+int(float(exact or length)*R)], length, bool(exact))]
    return [tidy(x, length, False)]


def encode(x, path, rate='4'):
    with tempfile.NamedTemporaryFile(suffix='.wav') as f:
        sf.write(f.name, x, R, subtype='PCM_16')
        subprocess.run(['ffmpeg', '-v', 'error', '-y', '-i', f.name, '-map_metadata', '-1', '-fflags', '+bitexact',
                        '-codec:a', 'libmp3lame', '-q:a', rate, path], check=True)


def pack(name, table, sounds):
    gap = PAD if name != 'core' else 660           # an mp3 decoder may shift things by an encoder delay
    parts, cursor = [np.zeros(gap)], gap
    for key, (length, hp, cuts) in table.items():
        takes = []
        for spec in cuts.split():
            for x in cut(spec, length, hp):
                peak = np.abs(x).max()
                if peak < 1e-4: raise ValueError(f'{key} {spec} is silent')
                x = x/peak*.89
                takes.append([cursor, len(x), round(float(10**(-loudness(x)/20)), 3)])
                parts += [x, np.zeros(gap)]; cursor += len(x)+gap
        sounds[key] = [name, takes]
    data = np.concatenate(parts)
    if name == 'core': sf.write(media/'core.flac', np.clip(sig.resample_poly(data, 320, 441), -1, 1), 32000, subtype='PCM_16')
    else: encode(data, media/f'{name}.mp3', '3')
    return round(len(data)/R, 1)


def loop(name, spec):
    cid, a, b, hp, lp = spec
    x = highpass(raw(cid), hp)
    if lp: x = sig.sosfilt(sig.butter(2, lp, fs=R, output='sos'), x)
    x = x[int(a*R):int(b*R) if b else len(x)]
    f = int(min(1, len(x)/R*.12)*R)                # equal-power crossfade of the end into the start
    w = np.linspace(0, np.pi/2, f); y = x[:-f].copy(); y[:f] = x[:f]*np.sin(w)+x[-f:]*np.cos(w)
    if len(y) > 6*R:                                # a pass-by or a gust: even the bed out over a few seconds
        n = int(1.2*R); ring = np.concatenate([y[-2*n:], y, y[:2*n]])**2
        level = np.sqrt(sig.fftconvolve(ring, np.hanning(2*n)/n, 'same')[2*n:-2*n]+1e-12)
        depth = {'surf': 0, 'surf2': 0, 'wail': 0, 'murmur': .4, 'crowd': .4}.get(name, .75)
        y *= (np.sqrt((level**2).mean())/level)**depth
    y *= .8/np.abs(y).max()
    rms = -.691+10*np.log10((weigh(np.tile(y, 2))[len(y):]**2).mean()+1e-12)
    pad = np.resize(y, PAD*4)
    encode(np.concatenate([y[-PAD*4:] if len(y) >= PAD*4 else pad, y, pad]), media/'loops'/f'{name}.mp3', '4')
    return [PAD*4, len(y), round(float(10**(-rms/20)), 3)]


def main():
    listed = here/'sources.json'
    if '--pin' in sys.argv:
        meta = json.loads(Path(sys.argv[sys.argv.index('--pin')+1]).read_text())
        items = [{'id': i, **meta[i]} for i in wanted()]
    else:
        items = json.loads(listed.read_text())
        assert [i['id'] for i in items] == wanted(), 'takes.py and sources.json differ: run --pin'
    with ThreadPoolExecutor(6) as pool: items = list(pool.map(fetch, items))
    if '--pin' in sys.argv: listed.write_text('[\n'+',\n'.join(json.dumps(i, ensure_ascii=False) for i in items)+'\n]\n')
    (media/'loops').mkdir(exist_ok=True)
    sounds, seconds = {}, {}
    for name, table in PACKS.items(): seconds[name] = pack(name, table, sounds)
    with ThreadPoolExecutor(3) as pool: loops = dict(zip(LOOPS, pool.map(lambda k: loop(k, LOOPS[k]), LOOPS)))
    index = {'rate': R, 'sounds': sounds, 'loops': loops}
    (media/'foley.json').write_text(json.dumps(index, separators=(',', ':'))+'\n')
    print(seconds, {k: len(v[1]) for k, v in sounds.items()})


if __name__ == '__main__': main()
