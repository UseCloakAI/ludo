#!/usr/bin/env python3
"""Write <dir>/ludo.json: every file Ludo installs, with its size and sha256.

  python3 manifest.py <dir> <id> <version> [exclude-prefix ...]

Ludo downloads exactly these files to the player's disk, checks every hash, and only swaps the new
version in once all of them match. The same script builds Ludo's own manifest and each game's."""
import hashlib, json, os, sys, time

root, gid, version, *exclude = sys.argv[1:]
exclude = [e.strip('/') for e in exclude] + ['ludo.json', 'sw.js', '.nojekyll']
files = {}
for dp, dn, fn in os.walk(root):
    dn[:] = sorted(d for d in dn if not d.startswith('.'))
    for f in sorted(fn):
        full = os.path.join(dp, f)
        rel = os.path.relpath(full, root).replace(os.sep, '/')
        if f.startswith('.') or any(rel == e or rel.startswith(e + '/') for e in exclude):
            continue
        with open(full, 'rb') as fh:
            data = fh.read()
        files[rel] = [len(data), hashlib.sha256(data).hexdigest()]
out = {'id': gid, 'version': version, 'built': time.strftime('%Y-%m-%dT%H:%M:%SZ', time.gmtime()),
       'size': sum(v[0] for v in files.values()), 'files': files}
with open(os.path.join(root, 'ludo.json'), 'w') as fh:
    json.dump(out, fh, separators=(',', ':'))
print(f"{gid} {version}: {len(files)} files, {out['size'] / 1e6:.1f} MB")
