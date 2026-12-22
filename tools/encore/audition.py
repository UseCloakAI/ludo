"""Render a locked Queue pair in Chromium. See listening.md for setup and limitations."""
import argparse
import asyncio
import hashlib
import json
from pathlib import Path
import re
import shutil
import subprocess
from urllib.parse import urlsplit
from urllib.request import urlopen

import numpy as np
from playwright.async_api import async_playwright

HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[1]
LIBRARY = json.loads((HERE / 'recordings.json').read_text())
ORIGIN = 'http://127.0.0.1:4123'
PAIRS = [f'{i}.{j}' for i in range(1, 9) for j in range(1, 6)]


def media(sha, args):
    if not re.fullmatch('[a-f0-9]{64}', sha):
        raise ValueError('Bad audio hash')
    file = args.cache / (sha + '.mp3')
    if not file.exists() and args.fetch:
        with urlopen('https://ludo.usecloak.org/api/encore/audio/' + file.name, timeout=60) as r:
            data = r.read(64 * 1024 * 1024)
        if hashlib.sha256(data).hexdigest() != sha:
            raise ValueError('Unexpected recording ' + sha)
        file.write_bytes(data)
    if hashlib.sha256(file.read_bytes()).hexdigest() != sha:
        raise ValueError('Wrong audio in ' + str(file))
    return '/music/' + file.name


def entry(key, args, separate):
    row = LIBRARY[key]
    sha = row['sha256']
    song = dict(row['request'], id=row['id'], audio=dict(url=media(sha, args), sha256=sha))
    if separate:
        song['stems'] = [dict(role=role, sha256=digest, url=media(digest, args))
                         for role, digest in row['stems'].items()]
    return dict(id=row['id'], active=song, target=dict(bpm=row['request']['bpm'], key=row['targetKey']))


async def render(browser, args, pair, mode):
    i, j = map(int, pair.split('.'))
    keys = [pair, f'{i}.{j + 1}']
    separate = mode == 'dj' and not args.full and all('stems' in LIBRARY[k] for k in keys)
    entries = [entry(k, args, separate) for k in keys]
    name = args.output / f'{pair}-{mode}'
    pcm = None

    # Fulfil requests in memory. No listening port or upload server.
    async def serve(route):
        nonlocal pcm
        request = route.request
        path = urlsplit(request.url).path
        if path == '/':
            return await route.fulfill(body='<!doctype html>', content_type='text/html')
        if path == '/pcm' and request.method == 'POST':
            pcm = request.post_data_buffer
            return await route.fulfill(body='ok')
        if re.fullmatch('/music/[a-f0-9]{64}[.]mp3', path):
            return await route.fulfill(path=args.cache / Path(path).name, content_type='audio/mpeg')
        if re.fullmatch('/(apps/encore/|tools/encore/|src/)[a-zA-Z0-9_/-]+[.]js', path):
            return await route.fulfill(path=ROOT / path[1:], content_type='text/javascript')
        return await route.abort()

    page = await browser.new_page(service_workers='block')
    try:
        await page.route('**/*', serve)
        await page.goto(ORIGIN)
        meta = await asyncio.wait_for(page.evaluate("""async ([entries, mode, genre]) => {
          const { audition } = await import('/tools/encore/audition.js');
          const { samples, meta } = await audition(entries, mode, genre);
          await fetch('/pcm', { method: 'POST', body: samples });
          return meta;
        }""", [entries, mode, LIBRARY[pair]['genre']]), timeout=300)
    finally:
        await page.close()
    samples = np.frombuffer(pcm, dtype='<f4')
    if not np.isfinite(samples).all() or not np.any(samples):
        raise ValueError('Invalid master')
    meta.update(peak=float(np.max(np.abs(samples))), rms=float(np.sqrt(np.mean(samples ** 2))),
                keys=keys, review='unreviewed')
    if meta['peak'] > 0.9375:
        raise ValueError(f"Master exceeded the sample ceiling ({meta['peak']:.6f})")
    subprocess.run(['ffmpeg', '-loglevel', 'error', '-y', '-f', 'f32le', '-ar', '44100', '-ac', '2',
                    '-i', '-', '-b:a', '192k', str(name) + '.mp3'], input=pcm, check=True)
    meta['sha256'] = hashlib.sha256(Path(str(name) + '.mp3').read_bytes()).hexdigest()
    Path(str(name) + '.json').write_text(json.dumps(meta, indent=2))
    print(name, meta['plan']['type'], meta['plan'].get('fallback') or '', flush=True)


async def main():
    cli = argparse.ArgumentParser(description=__doc__)
    cli.add_argument('pairs', nargs='*', help='e.g. 4.4 4.5 or omit to run all 40')
    cli.add_argument('--mode', choices=['mix', 'dj', 'both'], default='both')
    cli.add_argument('--full', action='store_true', help='simulate unavailable stems')
    cli.add_argument('--cache', type=Path, required=True, help='directory of <sha256>.mp3 files')
    cli.add_argument('--fetch', action='store_true', help='fetch missing media from Encore when available')
    cli.add_argument('--output', type=Path, required=True)
    args = cli.parse_args()
    for directory in [args.output, args.cache]:
        if directory.resolve().is_relative_to(ROOT):
            cli.error('Keep audio outside the repository')
        directory.mkdir(parents=True, exist_ok=True)
    if not set(args.pairs).issubset(PAIRS):
        cli.error('Unknown pair')
    failures = {}
    async with async_playwright() as playwright:
        browser = await playwright.chromium.launch(executable_path=shutil.which('chromium'))
        for pair in args.pairs or PAIRS:
            for mode in (['mix', 'dj'] if args.mode == 'both' else [args.mode]):
                try:
                    await render(browser, args, pair, mode)
                except Exception as error:
                    failures[f'{pair}-{mode}'] = str(error)
                    print('Failed', pair, mode, error, flush=True)
        await browser.close()
    (args.output / 'failures.json').write_text(json.dumps(failures, indent=2))
    if failures:
        raise SystemExit(1)


if __name__ == '__main__':
    asyncio.run(main())
