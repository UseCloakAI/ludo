"""Audition individual sprite cuts with an accompanying time index."""
import json
import sys
from pathlib import Path
import numpy as np
import soundfile as sf
from scipy.signal import resample_poly

media = Path(__file__).resolve().parents[2]/'titles/vela-keys/lowtide/media/sfx'
dest = Path(sys.argv[1])
parts = []
index = []
if len(sys.argv)>2:
    def candidates():
        for path in sys.argv[2:]:
            x,r = sf.read(path)
            yield path, resample_poly(x.mean(1) if x.ndim>1 else x,16000,r)
else:
    def candidates():
        bank = json.loads((media/'foley.json').read_text())
        packs = {}
        for key,(pack,cuts) in bank['sounds'].items():
            if pack not in packs:
                x,r = sf.read(media/(pack+('.flac' if pack=='core' else '.mp3')))
                packs[pack] = x,r
            x,r = packs[pack]
            k = r/bank['rate']
            for i,(offset,length,gain) in enumerate(cuts):
                cut = x[int(offset*k):int((offset+length)*k)]
                yield f'{key} {i+1}', resample_poly(cut/max(abs(cut).max(),1e-6)*.7,16000,r)
cursor = 0
for label, data in candidates():
    index.append(f'{cursor/16000:.3f}\t{label}')
    parts.extend([data,np.zeros(2000)])
    cursor += len(data)+2000
sf.write(dest,np.concatenate(parts),16000)
dest.with_suffix('.tsv').write_text('\n'.join(index)+'\n')
