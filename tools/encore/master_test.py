"""Exercise the actual DJ master graph with isolated transients, both polarities."""
import asyncio
import shutil

from playwright.async_api import async_playwright

from audition import ROOT, ORIGIN


async def main():
    async with async_playwright() as pw:
        browser = await pw.chromium.launch(executable_path=shutil.which('chromium'))
        page = await browser.new_page()

        async def serve(route):
            path = route.request.url.removeprefix(ORIGIN)
            if path == '/':
                return await route.fulfill(body='<!doctype html>', content_type='text/html')
            if path.startswith(('/apps/encore/', '/src/')) and path.endswith('.js') and '..' not in path:
                return await route.fulfill(path=ROOT / path[1:], content_type='text/javascript')
            return await route.abort()

        await page.route('**/*', serve)
        await page.goto(ORIGIN)
        for rate in (44100, 48000):
            peaks = await page.evaluate("""async rate => {
              const { DJEngine } = await import('/apps/encore/dj/engine.js');
              const ctx = new OfflineAudioContext(2, rate, rate);
              const engine = new DJEngine(ctx);
              const source = ctx.createBufferSource();
              source.buffer = ctx.createBuffer(2, rate, rate);
              for (const c of [0, 1]) {
                const x = source.buffer.getChannelData(c);
                for (let i = 0; i < rate; ++i)
                  x[i] = (c ? -1 : 1) * (i % 8192 === 0 ? 64 : 0.01);
              }
              source.connect(engine.bus);
              source.start();
              const out = await ctx.startRendering();
              return [0, 1].map(c => {
                const x = out.getChannelData(c);
                return [Math.min(...x), Math.max(...x)];
              });
            }""", rate)
            print(rate, peaks)
            left, right = peaks
            assert 0.90 < left[1] <= 0.9375 and -0.9375 <= right[0] < -0.90
            assert left[0] >= -1e-6 and right[1] <= 1e-6
        await browser.close()


if __name__ == '__main__':
    asyncio.run(main())
