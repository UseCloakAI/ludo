"""Play a locked six-song set in real time with Chromium. Log JSON lines to stdout."""
import argparse
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
import json
from pathlib import Path
import re
import shutil
import subprocess
import tempfile
import threading
import time

from audition import LIBRARY, ROOT, entry


def run(args):
    entries = [entry(k, args, args.mode == 'dj' and 'stems' in row)
               for k, row in LIBRARY.items() if k.startswith(f'{args.number}.')]
    genre = LIBRARY[f'{args.number}.1']['genre']
    media = {item['url'] for e in entries for item in [e['active']['audio'], *e['active'].get('stems', [])]}
    script = f"""
    import {{playlist}} from '/tools/encore/playlist.js';
    const report = data => fetch('/trace', {{method: 'POST', body: JSON.stringify(data)}});
    playlist({json.dumps(entries)}, {json.dumps(genre)}, {json.dumps(args.mode)}, report,
             {json.dumps(args.background)}).catch(e => report({{event:'error', message:e.stack}}));
    """
    done = threading.Event()
    trace = []

    class Handler(BaseHTTPRequestHandler):
        def log_message(self, *args):
            pass

        def do_GET(self):
            if self.headers.get('Host') != host:
                return self.send_error(403)
            if self.path == '/':
                data = b'<!doctype html><script type=module src="/run.js"></script>'
                mime = 'text/html'
            elif self.path == '/run.js':
                data, mime = script.encode(), 'text/javascript'
            elif self.path in media:
                data, mime = (args.cache / Path(self.path).name).read_bytes(), 'audio/mpeg'
            elif re.fullmatch('/(apps/encore/|tools/encore/|src/)[a-zA-Z0-9_/-]+[.]js', self.path):
                data, mime = (ROOT / self.path[1:]).read_bytes(), 'text/javascript'
            else:
                return self.send_error(404)
            self.send_response(200)
            self.send_header('Content-Type', mime)
            self.send_header('Content-Length', str(len(data)))
            self.send_header('Content-Security-Policy', "connect-src 'self'")
            self.end_headers()
            self.wfile.write(data)

        def do_POST(self):
            if self.path != '/trace' or self.headers.get('Origin') != origin:
                return self.send_error(403)
            size = int(self.headers.get('Content-Length', 0))
            if not 0 < size < 16384:
                return self.send_error(400)
            event = json.loads(self.rfile.read(size))
            trace.append(event)
            print(json.dumps(event), flush=True)
            self.send_response(204)
            self.end_headers()
            if event['event'] in ('error', 'end'):
                done.set()

    with ThreadingHTTPServer(('127.0.0.1', 0), Handler) as server, tempfile.TemporaryDirectory() as profile:
        host = f'127.0.0.1:{server.server_port}'
        origin = 'http://' + host
        threading.Thread(target=server.serve_forever, daemon=True).start()
        # Playwright emulates focus, which can leave both tabs reporting visible.
        with subprocess.Popen([args.chromium, '--headless', '--disable-popup-blocking', '--no-first-run',
                               '--autoplay-policy=no-user-gesture-required', '--user-data-dir=' + profile,
                               origin]) as browser:
            try:
                deadline = time.monotonic() + 3600
                while not done.wait(1):
                    if browser.poll() is not None:
                        raise SystemExit('Chromium exited early')
                    if time.monotonic() > deadline:
                        raise SystemExit('Playlist did not finish')
            finally:
                browser.terminate()
                server.shutdown()
    check_trace(trace, len(entries), args.background)


def check_trace(trace, count, background):
    """Reject partial runs even if a later event claims the last position."""
    if not trace or any(e['event'] == 'error' for e in trace):
        raise SystemExit('Playback error')
    # Browser reports arrive via independent requests. Sort by audio time.
    ordered = sorted(trace, key=lambda e: e['time'])
    end = ordered[-1]
    if end['event'] != 'end' or len(end['events']) != count - 1:
        raise SystemExit('Incomplete run')
    if any(e in ('waiting', 'skip') for e in end['events']):
        raise SystemExit('Playlist stalled or skipped a song')
    positions = []
    for event in ordered:
        if event['event'] == 'tick' and (not positions or positions[-1] != event['position']):
            positions.append(event['position'])
    if positions != list(range(count)):
        raise SystemExit('Unexpected playback order')
    if any(e['state'] != 'running' for e in ordered if e['event'] in ('tick', 'context')):
        raise SystemExit('Audio context interrupted')
    if background:
        hidden = False
        for event in ordered:
            if event['event'] == 'visibility' and event['visibility'] == 'hidden':
                hidden = True
            if (hidden or event['event'] == 'tick') and event['visibility'] != 'hidden':
                raise SystemExit('Playback tab was visible')
        if not hidden:
            raise SystemExit('No hidden tab event')


if __name__ == '__main__':
    cli = argparse.ArgumentParser(description=__doc__)
    cli.add_argument('number', type=int, choices=range(1, 9))
    cli.add_argument('--cache', type=Path, required=True)
    cli.add_argument('--mode', choices=['mix', 'dj'], required=True)
    cli.add_argument('--background', action='store_true')
    cli.add_argument('--chromium', default=shutil.which('chromium') or 'chromium')
    cli.set_defaults(fetch=False)
    run(cli.parse_args())
