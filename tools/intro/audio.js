const { chromium } = require('playwright'); const fs = require('fs');
(async () => {
  const b = await chromium.launch(); const p = await b.newPage();
  p.on('console', m => console.log('console', m.text())); p.on('pageerror', e => console.log('err', e.message));
  await p.goto('http://localhost:8765/tools/intro/audio.html'); await p.waitForFunction('window.ready');
  const r = await p.evaluate(() => renderAudio(6.4));
  console.log('peak', r.peak);
  fs.writeFileSync('/tmp/boot.raw', Buffer.from(r.b64, 'base64'));
  await b.close();
})();
