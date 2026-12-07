const { chromium } = require('playwright'); const fs = require('fs'); const { spawn } = require('child_process');
(async () => {
  const FPS = 30, DUR = +(process.argv[2] || 5.5), N = Math.round(FPS * DUR);
  const b = await chromium.launch(); const p = await b.newPage({ viewport: { width: 800, height: 600 } });
  p.on('pageerror', e => console.log('err', e.message));
  await p.goto('http://localhost:8765/tools/intro/render.html'); await p.waitForFunction('window.ready');
  const ff = spawn('ffmpeg', ['-y','-loglevel','error','-f','rawvideo','-pix_fmt','rgb24','-s','1920x1080','-r',String(FPS),'-i','-','-c:v','ffv1','/tmp/master.mkv'], { stdio: ['pipe','inherit','inherit'] });
  for (let f = 0; f < N; f++) {
    const t = f / FPS;
    const n = t > 4.2 ? 1 : (t > 0.8 && t < 1.7) ? 16 : 8;
    const b64 = await p.evaluate(([t, dt, n]) => renderFrame(t, dt, n), [t, 0.5 / FPS, n]);
    if (!ff.stdin.write(Buffer.from(b64, 'base64'))) await new Promise(r => ff.stdin.once('drain', r));
    if (f % 15 === 0) console.log('frame', f, '/', N);
  }
  ff.stdin.end(); await new Promise(r => ff.on('close', r)); await b.close(); console.log('done');
})();
