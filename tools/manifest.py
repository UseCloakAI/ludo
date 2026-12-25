#!/usr/bin/env python3
"""Write <dir>/ludo.json: every file Ludo installs, with its size and sha256.

  python3 manifest.py <dir> <id> <build> [--releases releases.json] [exclude-prefix ...]

Ludo downloads exactly these files to the player's disk, checks every hash, and only swaps the new
version in once all of them match. The same script builds Ludo's own manifest and each game's.

With --releases, the manifest's `version` is the newest release in that file (e.g. 0.1.0-alpha) and carries
its release notes; <build> (the CI run) goes in `build`. Ludo only offers an update when `version` changes,
so work merged between releases reaches new installs but never shows up as an update. Without it,
`version` is <build> (the old behaviour).

With --channel beta (the `beta` branch, src/channel.js), every build is its own version, <release>+beta.<build>, so
each push to beta shows up as an update for testers; its notes are the release file's `unreleased` notes."""
import hashlib, json, os, sys, time

args = sys.argv[1:]
releases = None
if '--releases' in args:
    i = args.index('--releases'); releases = args[i + 1]; del args[i:i + 2]
channel = None
if '--channel' in args:
    i = args.index('--channel'); channel = args[i + 1]; del args[i:i + 2]
packs = {}
while '--pack' in args:   # --pack name=prefix,prefix: files only some computers install (src/disk.js `leaveOut`)
    i = args.index('--pack'); name, pre = args[i + 1].split('=', 1); packs[name] = pre.split(','); del args[i:i + 2]
root, gid, build, *exclude = args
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
out = {'id': gid, 'version': build}
if releases:
    with open(releases) as fh:
        rel = json.load(fh)['releases']
    out['version'] = rel[0]['version']
    out['build'] = build
    out['release'] = rel[0]
    out['history'] = [{k: r[k] for k in ('version', 'date', 'title') if k in r} for r in rel[1:10]]
if channel == 'beta':
    unrel = None
    if releases:
        with open(releases) as fh:
            unrel = (json.load(fh).get('unreleased') or {}).get('notes')
    out['version'] = f"{out['version']}+beta.{build.rsplit('.', 1)[-1]}"
    out['channel'] = 'beta'
    out['release'] = {'version': out['version'], 'title': 'Beta', 'notes': unrel or ['Unreleased features that need testing.']}
out.update({'built': time.strftime('%Y-%m-%dT%H:%M:%SZ', time.gmtime()),
            'size': sum(v[0] for v in files.values()), 'files': files})
if packs:
    for name, pre in packs.items():
        if not all(any(f.startswith(p) for f in files) for p in pre):
            sys.exit(f'pack {name}: a prefix matches no file')
    out['packs'] = packs
with open(os.path.join(root, 'ludo.json'), 'w') as fh:
    json.dump(out, fh, separators=(',', ':'))
print(f"{gid} {out['version']} ({build}): {len(files)} files, {out['size'] / 1e6:.1f} MB")
