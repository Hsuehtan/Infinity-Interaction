const { chromium } = require('playwright-core'),
  assert = require('node:assert/strict'),
  path = require('node:path'),
  fs = require('node:fs'),
  { pathToFileURL } = require('node:url');
async function run() {
  const root = path.resolve('../tasks/requirements/REQ-027-interactive-clips');
  const browser = await chromium.launch({ channel: 'chrome' });
  try {
    const page = await browser.newPage({ viewport: { width: 1280, height: 900 } });
    await page.route('**/*', (route) => {
      const url = new URL(route.request().url());
      return url.protocol === 'file:' || url.origin === 'http://127.0.0.1:3100'
        ? route.continue()
        : route.abort();
    });
    await page.goto(pathToFileURL(path.join(root, 'review.html')).href);
    const buttons = page.locator('nav button');
    assert.equal(await buttons.count(), 20);
    const results = [];
    page.on('pageerror', (e) => console.log(e.message));
    for (let i = 0; i < 20; i++) {
      const btn = buttons.nth(i);
      await btn.scrollIntoViewIfNeeded();
      await page.waitForTimeout(180);
      await btn.click();
      assert.equal(await page.locator('#title').textContent(), await btn.getAttribute('aria-label'));
      if ((await btn.getAttribute('aria-label')).startsWith('开放题')) {
        await page.locator('#masked').evaluate(el=>el.decode());
        assert(await page.locator('iframe').isHidden());
        await page.locator('#reveal').click();
      }
      const frame = page.frameLocator('iframe');
      await frame.locator('body').waitFor({ state: 'attached' });
      const src = await page.locator('#external').getAttribute('href');
      const f = page.frames().at(-1);
      await f.waitForURL(new URL(src, page.url()).href, { timeout: 7000 });
      await f.locator('button,canvas,video').first().waitFor({ state: 'attached', timeout: 7000 });
      results.push(await btn.getAttribute('aria-label'));
      console.log('OK', results.at(-1));
    }
    await buttons.first().click();
    const score = page.locator('select').first();
    await score.selectOption('3');
    await page.locator('#save').click();
    assert((await page.locator('#status').innerText()).includes('依据'));
    await page.locator('#scores textarea').first().fill('synthetic check');
    await buttons.nth(1).press('Enter');
    assert.equal(await page.locator('#title').innerText(), results[1]);
    assert.equal(await score.inputValue(), '');
    await buttons.first().press('Enter');
    assert.equal(await score.inputValue(), '3');
    const download = page.waitForEvent('download');
    await page.locator('#save').click();
    const data = JSON.parse(fs.readFileSync(await (await download).path(), 'utf8'));
    assert.equal(data.notes[results[0]].narrative, 3);
    fs.writeFileSync(
      path.join(root, 'evidence/review-check.json'),
      JSON.stringify({ entries: results, exportVerified: true, syntheticOnly: true }, null, 2),
    );
  } finally {
    await browser.close();
  }
}
run().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
