#!/usr/bin/env python3
"""Upload a built game to Ludo's private bucket: every file in <dir>/ludo.json as blobs/<sha256> (skipping
blobs already there), then the manifest itself, last.

  python3 ludo_publish.py <dir> <s3-endpoint> s3://games/<id> [manifest-name]

manifest-name defaults to ludo.json; the beta branch publishes beta.json (same blobs folder, so a beta build
only uploads what differs from the regular one). Ludo hands beta.json to testers only (store.ts `deliver`).

Uses the aws CLI (on GitHub's runners) with AWS_ACCESS_KEY_ID / AWS_SECRET_ACCESS_KEY / AWS_DEFAULT_REGION."""
import json, os, subprocess, sys

root, endpoint, dest = sys.argv[1:4]
name = sys.argv[4] if len(sys.argv) > 4 else 'ludo.json'
bucket, prefix = dest[len('s3://'):].split('/', 1)
aws = ['aws', '--endpoint-url', endpoint]
m = json.load(open(os.path.join(root, 'ludo.json')))

have = set()
out = subprocess.run(aws + ['s3api', 'list-objects-v2', '--bucket', bucket, '--prefix', f'{prefix}/blobs/',
                            '--query', 'Contents[].Key', '--output', 'json'], capture_output=True, text=True)
if out.returncode == 0 and out.stdout.strip() not in ('', 'null'):
    have = {k.rsplit('/', 1)[-1] for k in json.loads(out.stdout)}

sent = 0
for path, (size, sha) in sorted(m['files'].items()):
    if sha in have:
        continue
    subprocess.run(aws + ['s3', 'cp', '--only-show-errors', os.path.join(root, path), f'{dest}/blobs/{sha}'], check=True)
    have.add(sha); sent += 1
subprocess.run(aws + ['s3', 'cp', '--only-show-errors', '--content-type', 'application/json', '--cache-control', 'no-store',
                      os.path.join(root, 'ludo.json'), f'{dest}/{name}'], check=True)
print(f"{m['id']} {m['version']}: {sent} new of {len(m['files'])} files, {name} up")
