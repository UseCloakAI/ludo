"""Package The Vela Keys for private delivery, independently of the public site."""
import argparse
import os
from pathlib import Path
import shutil
import subprocess
import sys
import tempfile
from datetime import datetime, timezone

root = Path(__file__).resolve().parents[1]
source = root / 'titles/vela-keys/lowtide'
parser = argparse.ArgumentParser(description=__doc__)
parser.add_argument('--beta', action='store_true')
args = parser.parse_args()
channel = 'beta' if args.beta else 'main'
private = root / '_private'
private.mkdir(exist_ok=True)
dest = private / channel / 'vela-keys'
revision = os.getenv('GITHUB_SHA') or subprocess.check_output(
    ['git', 'rev-parse', 'HEAD'], cwd=root, text=True).strip()
stamp = revision[:8]
build = datetime.now(timezone.utc).strftime('%y.%m-') + os.getenv('GITHUB_RUN_NUMBER', stamp)

def ignore(folder, names):
    if Path(folder) == source:
        return {'lge', 'tools', 'README.md', 'director'}   # Director Mode is an internal production tool, never shipped
    return set()

with tempfile.TemporaryDirectory(dir=private) as tmp:
    stage = Path(tmp) / 'vela-keys'
    shutil.copytree(source, stage, ignore=ignore)
    subprocess.run([sys.executable, root / 'tools/sync_lge.py', stage], check=True)
    for file in stage.rglob('*'):
        if file.suffix in ('.js', '.mjs', '.html', '.css'):
            data = file.read_bytes()
            if b'?v=dev' in data:
                file.write_bytes(data.replace(b'?v=dev', b'?v=' + stamp.encode()))
    # the build both ends of an online game must share: a client only joins a server stamped the same (sim/version.js)
    version = stage / 'sim/version.js'
    text = version.read_text()
    if 'VERSION = "dev"' not in text:
        raise SystemExit('sim/version.js has nothing to stamp')
    version.write_text(text.replace('VERSION = "dev"', f'VERSION = "{stamp}-{channel}"'))
    subprocess.run(['bash', source.parent / 'tools/syntax_check.sh', stage], check=True)
    # the packaged copy has to run as a server too, and let its own client in
    subprocess.run(['node', source.parent / 'tools/online/packaged.mjs', stage, f'{stamp}-{channel}'], check=True)
    subprocess.run([sys.executable, root / 'tools/manifest.py', stage, 'vela-keys', build,
                    '--releases', stage / 'releases.json',
                    # how Cloak Brain runs this same build as an online server (UseCloakAI/cloak brain/worlds.js)
                    '--server', f'{stamp}-{channel}', 'sim/serve.mjs', 'sim/node-three.mjs',
                    *(['--channel', 'beta'] if args.beta else [])], check=True)
    dest.parent.mkdir(exist_ok=True)
    if dest.exists():
        dest.rename(Path(tmp) / 'previous')
    stage.rename(dest)
print(dest)
