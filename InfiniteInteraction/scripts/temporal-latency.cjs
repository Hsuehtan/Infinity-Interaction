// Real chrome input-to-painted-feedback latency, using the current unlisted horn sample.
const { chromium } = require('playwright-core'),
  assert = require('node:assert/strict'),
  fs = require('node:fs');
const dir = '../tasks/requirements/REQ-029-advanced-play/evidence/AP14/horn/';
async function run() {
  const { versionId } = JSON.parse(fs.readFileSync(dir + 'receipt.json'));
  const browser = await chromium.launch({ channel: 'chrome' });
  const page = await browser.newPage({ viewport: { width: 768, height: 1024 } });
  try {
    await page.goto('http://127.0.0.1:3100/p/' + versionId);
    const play = page.getByRole('button', { name: '开始体验', exact: true });
    await play.waitFor();
    await page.waitForTimeout(360);
    await play.click();
    await page.waitForFunction(() => document.querySelector('.tp-object[data-target=middle]'));
    const { x, y, width, height } = await page.locator('.tp-object[data-target=middle]').boundingBox();
    await page.evaluate(() => {
      window.results = [];
      const video = document.querySelector('video');
      const button = document.querySelector('[data-target="middle"]');
      button.addEventListener(
        'pointerdown',
        (e) => {
          const start = performance.now(),
            media = video.currentTime;
          const paint = () => {
            if (!button.isConnected) return;
            if (button.getAttribute('aria-pressed') !== 'true') requestAnimationFrame(paint);
            else
              requestAnimationFrame(() =>
                window.results.push({ input: e.isTrusted, media, time: performance.now() - start }),
              );
          };
          requestAnimationFrame(paint);
        },
        true,
      );
    });
    await page.mouse.move(x + width / 2, y + height / 2);
    for (let i = 1; i <= 30; i++) {
      await page.mouse.down();
      await page.waitForFunction((i) => window.results.length === i, i, { timeout: 1000 });
      await page.mouse.up();
    }
    const results = await page.evaluate(() => window.results);
    const p95 = results.map((r) => r.time).sort((a, b) => a - b)[Math.ceil(results.length * 0.95) - 1];
    console.log('P95', p95);
    assert.equal(results.length, 30);
    assert(results.every((r) => r.input));
    const checks = await page.evaluate(() => {
      const button = document.querySelector('[data-target="middle"]'),
        span = button.querySelector('span');
      const { width, height } = button.getBoundingClientRect();
      return {
        width,
        height,
        text: getComputedStyle(span).color,
        background: getComputedStyle(span).backgroundColor,
      };
    });
    assert(checks.width >= 44 && checks.height >= 44);
    write('latency', { versionId, chrome: browser.version(), checks, results, p95 });
    assert(p95 <= 100);
  } finally {
    await browser.close();
  }
}
function write(name, obj) {
  fs.writeFileSync(dir + name + '.json', JSON.stringify(obj, null, 2));
}
run().catch((e) => {
  console.error(e.message);
  process.exitCode = 1;
});
