"""Rebuild the mono effects sprite. Python 3, numpy, scipy, soundfile, py7zr."""
from pathlib import Path
from hashlib import sha256
import json, zipfile, subprocess, tempfile
import numpy as np
import soundfile as sf
import scipy.signal as sig
import py7zr

here = Path(__file__).resolve().parent
media = here.parents[1]/'titles/vela-keys/lowtide/media/sfx'
cache = Path.home()/'.cache/vela-foley'
cache.mkdir(parents=True, exist_ok=True)
R = 24000
rng = np.random.default_rng(1911)
samples = []
index = {}
cursor = 0


def sources(folder):
    for item in json.loads((here/'sources.json').read_text()):
        url, digest = item['url'], item['sha256']
        path = media/item['local'] if 'local' in item else cache/digest
        if not path.exists():
            # Range transfers keep the firearm archive restartable on slow connections.
            with path.with_suffix('.part').open('wb') as stream:
                size = item.get('size', 0)
                for start in range(0, size or 1, 4000000):
                    segment = ['-r', f'{start}-{min(size,start+4000000)-1}'] if size else []
                    subprocess.run(['curl','-fsSL','--retry','3',*segment,url],stdout=stream,check=True)
            path.with_suffix('.part').replace(path)
        if sha256(path.read_bytes()).hexdigest() != digest:
            raise ValueError(f'Wrong checksum for {url} in {path}')
        if url.endswith('.zip'):
            with zipfile.ZipFile(path) as z:
                z.extractall(folder)
        elif url.endswith('.7z'):
            with py7zr.SevenZipFile(path) as z:
                z.extractall(folder)
        else:
            (folder/item.get('local','drops.mp3')).write_bytes(path.read_bytes())


def norm(x):
    return x/np.max(abs(x))


def low(x, hz):
    return sig.sosfilt(sig.butter(3,hz,fs=R,output='sos'),x)


def put(key, x, length=2):
    global cursor
    x = norm(x[:int(length*R)]).copy()
    x[:8] *= np.linspace(0,1,8)
    n = min(len(x)//4, round(R*.035))
    x[-n:] *= np.linspace(1,0,n)
    index.setdefault(key,[]).append([cursor,len(x)])
    samples.extend([x*.9,np.zeros(120)])
    cursor += len(x)+120


def read(path):
    a,r = sf.read(path)
    if a.ndim == 2:
        a = a.mean(1)
    a = norm(sig.resample_poly(a,R,r))
    return a[max(0,np.argmax(abs(a)>.025)-15):]


def firearms(folder):
    # Keep only clean post-transient pressure and reflections. Never mix the overloaded attack.
    for family, close, mid in [('shot',['A_42','X_39'],['A_34','X_31']),
                               ('boom',['K_22','O_21'],['K_17','O_17'])]:
        for tier, files in enumerate([close,mid]):
            for name in files:
                stereo,r = sf.read(next(folder.glob('Prepared*/*/'+name+'P.wav')))
                a = stereo[:,1]
                peaks = np.where(abs(a)>.999)[0]
                for burst in np.split(peaks,np.where(np.diff(peaks)>r)[0]+1)[:2]:
                    first = burst[0]
                    x = a[first:first+int(1.45*r)].copy()
                    bad = abs(x)>.996
                    # Remove overloaded reflections as well as the direct impulse.
                    for group in np.split(np.flatnonzero(bad),np.where(np.diff(np.flatnonzero(bad))>.005*r)[0]+1):
                        i,j = max(0,group[0]-96),group[-1]+192
                        x[i:j] = 0
                        x[j:j+96] *= np.linspace(0,1,96)
                        if i>=96:
                            x[i-96:i] *= np.linspace(1,0,96)
                    x = sig.resample_poly(x,R,r)
                    t = np.arange(len(x))/R
                    # Short pressure front and turbulent gas venting, heavier on the 12 gauge.
                    pump = family=='boom'
                    air = rng.normal(size=len(t))
                    front = norm(low(air,5200 if pump else 8700)*np.exp(-t/.009))
                    gas = norm(low(air,650 if pump else 1100)*np.exp(-t/(.068 if pump else .035)))
                    body = norm(front+.92*gas+norm(x)*.78)
                    put(family+str(tier),body,.8)
                    if tier:
                        put(family+'2',low(body,1150),1.35)
                    put(family+'Tail',x[int(.067*R):],1.25)
                    put(family+'Low',low(air,93 if pump else 145)*np.exp(-t/(.095 if pump else .052)),.38)


def build(folder):
    firearms(folder)
    for key,ids in dict(hit=[3,6,7,8],metal_hit=[2,3,4,5],wood_hit=[1,2,3],
                        wood_breaking=[1,2,3,4],rock_hit=[1],glass_breaking=[1,3,4,6],
                        metal_falling=[1,2,3],brass=[4,5],click=[4,5,9,10]).items():
        for i in ids:
            src = {'brass':'metal_falling','click':'hit'}.get(key,key)
            put(key,read(folder/f'bfh1_{src}_{i:02}.ogg'))
    for key in ['Deep','Wet']:
        for i in [1,2,3,4,5,7,8,9]:
            put(key,read(folder/f'{key} Break {i}.wav'),.53)
    for key in ['stone','mud','wood','leaves','gravel']:
        for path in sorted(folder.glob(key+'*.ogg')):
            put(key,read(path),.37)
    for key,src,starts,length in [
            ('cloth','clothes',[.08,.38,.75,1.01],.18),
            ('shoe','fabric',[.15,.46,1.48,1.86],.16),
            ('splash','drops',[.31,.52,.74,1.01],.28),
            ('drop','drops',[1.3,1.51,1.75,2.03],.12),
            ('spray','tap',[.05,.43,.81,1.1],.27),
            ('wet','spit',[2.28,2.39,2.51],.24)]:
        x = read(folder/(src+'.mp3'))
        for at in starts:
            part = x[round(at*R):round((at+length)*R)]
            put(key,part[np.argmax(abs(part)>.09*max(abs(part))):])
    sf.write(media/'foley.flac',np.concatenate(samples),R,subtype='PCM_16')
    (media/'foley.json').write_text(json.dumps(dict(rate=R,sounds=index),indent=1)+'\n')
    print(cursor/R,'seconds,',(media/'foley.flac').stat().st_size,'bytes')


if __name__ == '__main__':
    with tempfile.TemporaryDirectory() as tmp:
        sources(Path(tmp))
        build(Path(tmp))
