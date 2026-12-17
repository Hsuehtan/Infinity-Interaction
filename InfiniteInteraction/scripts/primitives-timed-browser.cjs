const { chromium } = require('playwright-core'),
  fs = require('node:fs'),
  assert = require('node:assert/strict');
const dir = '../tasks/requirements/REQ-027-interactive-clips/evidence/v2/timed/',
  url = 'http://127.0.0.1:32728/';
async function run(browser, mode) {
  const touch = mode === 'touch',
    idle = mode === 'idle';
  const viewport = touch ? { width: 360, height: 740 } : { width: 1080, height: 720 };
  const page = await browser.newPage({
    viewport,
    hasTouch: touch,
    recordVideo: { dir: '/tmp/ic27-videos', size: viewport },
  });
  const log = { mode, viewport, chrome: browser.version(), events: [], errors: [] };
  page.setDefaultTimeout(24000);
  page.on('pageerror', (e) => log.errors.push(e.message));
  await page.route('**/*', (r) => (r.request().url().startsWith(url) ? r.continue() : r.abort()));
  const shot = async (name) => {
    const when = await page.evaluate(() => ({
      clock: document.querySelector('video')?.currentTime,
      time: document.querySelector('.tp-layer')?.dataset.time,
      images: [...document.querySelectorAll('img')].map((i) => i.getAttribute('src')),
    }));
    log.events.push({ name, ...when });
    await page.screenshot({ path: dir + mode + '-' + name + '.jpg', quality: 86 });
    return when;
  };
  try {
    await page.goto(url);
    await page.getByRole('button', { name: '开始体验' }).click();
    await page.waitForFunction(() => document.querySelector('video')?.currentTime > 10);
    await shot('before');
    assert(!(await page.locator('.tp-zone').count()));
    await page.waitForFunction(() => Number(document.querySelector('.tp-layer')?.dataset.time) > 13.05);
    const first = await shot('open');
    assert(+first.time >= 13 && +first.time < 17);
    const layer = page.locator('.tp-layer');
    const b = await layer.boundingBox();
    const tap = async (x, y) => {
      const px = b.x + (x * b.width) / 960,
        py = b.y + (y * b.height) / 540;
      log.events.push({ x, y, px, py });
      if (touch) await page.touchscreen.tap(px, py);
      else await page.mouse.click(px, py);
    };
    if (!idle) {
      await tap(421, 176);
      await page.waitForTimeout(420);
      const after = await shot('miss');
      assert(+after.time > +first.time);
      assert(after.clock > first.clock);
      await page.waitForTimeout(380);
      await tap(480, 216);
    }
    await layer.waitFor({ state: 'detached', timeout: 6500 });
    await page.waitForTimeout(500);
    const end = await shot('after');
    assert(end.images.some((i) => i?.endsWith(idle ? '3.png' : '2.png')));
    const replay = page.getByRole('button', { name: '重新开始', exact: true });
    await replay.waitFor({ timeout: 11500 });
    const replayStyle = await replay.evaluate((e) => {
      const c = getComputedStyle(e);
      return { color: c.color, backgroundColor: c.backgroundColor };
    });
    log.events.push({ replayStyle });
    assert.match(replayStyle.backgroundColor, /^rgba?\(0, 0, 0/);
    assert.equal(replayStyle.color, 'rgb(255, 255, 255)');
    await shot('replay');

    assert.deepEqual(log.errors, []);
    console.log('PASS', mode);
  } catch (e) {
    await shot('error');
    log.errors.push(e.message);
    console.error(mode, e.message);
    process.exitCode = 1;
  } finally {
    fs.writeFileSync(dir + mode + '.json', JSON.stringify(log, null, 2));
    const v = page.video();
    await page.close();
    await v.saveAs(dir + mode + '.webm');
  }
}
(async () => {
  const browser = await chromium.launch({ channel: 'chrome' });
  try {
    await Promise.all(['desktop', 'idle', 'touch'].map((mode) => run(browser, mode)));
  } finally {
    await browser.close();
  }
})().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
