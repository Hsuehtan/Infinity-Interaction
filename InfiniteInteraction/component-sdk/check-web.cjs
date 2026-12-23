// Run after node component-sdk/build.mjs with playwright-core and local Chrome.
const { chromium } = require('playwright-core');
const fs = require('node:fs');
const { execFileSync } = require('node:child_process');
const { join, resolve } = require('node:path');
const { pathToFileURL } = require('node:url');
const check = require('node:assert').strict;
const dir = fs.mkdtempSync(join(require('node:os').tmpdir(), 'ii-sdk2-'));
const req = resolve(__dirname, '../../tasks/requirements/REQ-032-web-gameplay-sdk');
const zip = join(req, 'ii-sdk-2.0.0.zip');
const out = join(req, 'evidence/sdk');
const evidence = {
  archiveSha256: require('node:crypto').createHash('sha256').update(fs.readFileSync(zip)).digest('hex'),
  examples: {},
};
fs.mkdirSync(out, { recursive: true });
execFileSync('unzip', ['-q', zip], { cwd: dir });
function cli(...args) {
  return execFileSync(process.execPath, ['ii.cjs', ...args], { cwd: dir, encoding: 'utf8' }).trim();
}
for (const name of ['web', 'route', 'search']) {
  cli('init', name, name);
  const digest = cli('check', name);
  cli('pack', name, name + '.zip');
  cli('unpack', name + '-copy', name + '.zip');
  check.equal(cli('check', name + '-copy'), digest);
  cli('preview', name + '-copy', name + '.html');
  evidence.examples[name] = { digest };
}
(async () => {
  const browser = await chromium.launch({ channel: 'chrome' });
  try {
    const page = await browser.newPage();
    await page.context().setOffline(true);
    evidence.chrome = browser.version();
    page.setDefaultTimeout(4000);
    page.on('pageerror', (e) => console.log('pageerror', e.message.slice(0, 180)));
    page.on('console', (e) => {
      console.log('err', e.text().slice(0, 160));
    });
    for (const name of ['web', 'route', 'search']) {
      await page.goto(pathToFileURL(join(dir, name + '.html')).href);
      if (name === 'web') {
        await page
          .locator('input[type=file]')
          .setInputFiles(resolve(__dirname, '../__tests__/fixtures/media/test-motion.mp4'));
        await page.getByText('播放 / 暂停').click();
        await page.waitForTimeout(500);
        const videoTime = await page.locator('video').evaluate((v) => v.currentTime);
        check(videoTime > 0);
        evidence.videoTime = videoTime;
      }
      await page.getByText('开始预览', { exact: true }).click();

      await page.waitForTimeout(700);
      await page.screenshot({ path: out + '/' + name + '.png' });
      const box = await page.locator('.stage').boundingBox();
      const click = (x, y) => page.mouse.click(box.x + x * box.width, box.y + y * box.height);
      if (name === 'web') await click(0.5, 0.875);
      if (name === 'route') {
        const move = (x, y) => page.mouse.move(box.x + x * box.width, box.y + y * box.height, { steps: 12 });
        const draw = async (y) => {
          await move(0.0875, 0.4);
          await page.mouse.down();
          await move(0.5, y);
          await move(0.9125, 0.4);
          await page.mouse.up();
        };
        await draw(0.65);
        await page.waitForTimeout(260);
        check((await page.locator('iframe').count()) === 1);
        await page.screenshot({ path: out + '/wrong-path.png' });
        await draw(0.16);
      }
      if (name === 'search') {
        await click(0.4, 0.23);
        await page.keyboard.insertText('错字');
        await page.keyboard.press('Enter');
        await page.waitForTimeout(120);
        check((await page.locator('iframe').count()) === 1);
        await page.keyboard.press('Backspace');
        await page.keyboard.press('Backspace');
        await page.keyboard.insertText('码头');
        await page.keyboard.press('Enter');
        await page.waitForTimeout(150);
        await page.screenshot({ path: out + '/searching.png' });
        await page.mouse.move(box.x + 0.5 * box.width, box.y + 0.6 * box.height);
        await page.mouse.wheel(0, 40);
        await page.waitForTimeout(200);
        check((await page.locator('iframe').count()) === 1);
        await page.mouse.wheel(0, 2500);
      }
      await page.waitForTimeout(400);
      await page.screenshot({ path: out + '/' + name + '-after.png' });
      await page.getByText(/已提交/).waitFor();
      evidence.examples[name].submitted = true;
    }
    fs.writeFileSync(join(out, 'check.json'), JSON.stringify(evidence, null, 2) + '\n');
    console.log(evidence);
  } finally {
    await browser.close();
  }
})().catch((e) => {
  console.error(e.message.slice(0, 290));
  process.exitCode = 1;
});
