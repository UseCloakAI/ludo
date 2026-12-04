#!/usr/bin/env python3
"""Cut a release: move everything under "unreleased" into a new numbered release at the top of releases.json.

  python3 release.py <releases.json> <version> "<title>"

Versions are semver with an -alpha tag while in alpha: 0.1.0-alpha, 0.1.1-alpha (fixes only), 0.2.0-alpha (new
features). Ludo shows the newest release's notes to players once they install it."""
import json, re, sys, time

path, version, title = sys.argv[1:4]
if not re.fullmatch(r'\d+\.\d+\.\d+(-(alpha|beta|rc)(\.\d+)?)?', version):
    sys.exit(f'not a version: {version}')
with open(path) as fh:
    data = json.load(fh)
notes = data.get('unreleased', {}).get('notes', [])
if not notes:
    sys.exit('nothing under "unreleased" to ship')
if any(r['version'] == version for r in data['releases']):
    sys.exit(f'{version} already released')
data['releases'].insert(0, {'version': version, 'date': time.strftime('%Y-%m-%d'), 'title': title, 'notes': notes})
data['unreleased'] = {'notes': []}
with open(path, 'w') as fh:
    json.dump(data, fh, indent=2, ensure_ascii=False); fh.write('\n')
print(f'{version}: {len(notes)} notes')
