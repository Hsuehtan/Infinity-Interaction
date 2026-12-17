const { chromium } = require('playwright-core'),
  fs = require('node:fs'),
  assert = require('node:assert/strict');
const root = '../tasks/requirements/REQ-027-interactive-clips/evidence/v2/';
const base = 'http://127.0.0.1:3100/',
  local = 'http://127.0.0.1:32727/';
async function run(browser, key, mode) {
  const folder = root + key + '/',
    r = JSON.parse(fs.readFileSync(folder + 'entry.json')),
    prefix = folder + mode;
  const touch = mode === 'touch',
    privateMode = ['editor', 'reimport'].includes(mode),
    keyboard = mode === 'keys';
  const viewport = privateMode
    ? { width: 1536, height: 960 }
    : touch
      ? { width: 320, height: 720 }
      : { width: 1280, height: 800 };
  const record = !privateMode;
  const page = await browser.newPage({
    viewport,
    hasTouch: touch,
    ...(record ? { recordVideo: { dir: '/tmp/ic27-videos', size: viewport } } : {}),
  });
  const log = { key, mode, chrome: browser.version(), viewport, events: [], errors: [] };
  const wait = (n = 195) => page.waitForTimeout(n),
    btn = (name) => page.getByRole('button', { name, exact: true }),
    stage = page.locator('.ic-stage'),
    popup = stage.locator('[role="dialog"]');
  const shot = async (name, ms = 210) => {
    await wait(ms);
    log.events.push({ name, text: (await page.locator('body').innerText()).slice(-380) });
    await page.screenshot({ path: prefix + '-' + name + '.jpg', quality: 89 });
  };
  const pos = async (x, y) => {
    const b = await stage.boundingBox();
    return [b.x + (b.width * x) / 540, b.y + (b.height * y) / 960];
  };
  const point = async (x, y) => {
    const [px, py] = await pos(x, y);
    log.events.push({ x, y, px, py });
    if (touch) await page.touchscreen.tap(px, py);
    else await page.mouse.click(px, py);
    await wait(privateMode ? 370 : 125);
  };
  const click = async (el) => {
    if (touch) await el.tap();
    else await el.click();
  };
  const press = async (key) => {
    log.events.push({ key });
    await page.keyboard.press(key);
    await wait(80);
  };
  const submit = async () => click(stage.locator('.ic-submit'));
  page.setDefaultTimeout(4700);
  page.on('pageerror', (e) => log.errors.push(e.message));
  await page.addInitScript(() => {
    window.sounds = [];
    document.addEventListener(
      'play',
      (e) => {
        if (e.target instanceof HTMLAudioElement)
          e.target.addEventListener('pause', () =>
            window.sounds.push(['stopped', e.target.currentTime, e.target.paused]),
          );
      },
      true,
    );
    for (const name of ['play', 'playing', 'pause', 'ended', 'error'])
      document.addEventListener(
        name,
        (e) => {
          if (e.target instanceof HTMLAudioElement) window.sounds.push([name, e.target.currentTime]);
        },
        true,
      );
  });
  await page.route('**/*', (route) => {
    const u = route.request().url();
    if (u.startsWith(privateMode ? base : local) || u.startsWith('blob:')) return route.continue();
    return route.abort();
  });
  try {
    if (privateMode) {
      const id = mode === 'editor' ? r.projectId : r.reimportId;
      await page.context().addCookies([
        {
          name: 'ii_session',
          value: fs.readFileSync('/tmp/ic27-v2-' + r.projectId, 'utf8'),
          url: base,
          httpOnly: true,
          sameSite: 'Lax',
        },
      ]);
      await page.goto(base + '?id=' + id + '&scene=' + key + '#studio');
      const play = btn('试玩当前场景');
      await play.waitFor({ timeout: 30000 });
      if (mode === 'editor') {
        await page
          .locator('[data-node-timeline-clip-id="' + r.ids['new:' + key] + '"]')
          .first()
          .click();
        await shot('author', 480);
      }
      await play.click();
    } else {
      await page.goto(local + key + '/');
      await click(btn('开始体验'));
    }
    await stage.waitFor();
    await wait(320);
    log.stage = await stage.boundingBox();
    await shot('initial');
    if (key === 'archive') {
      assert.equal(await stage.locator('.ic-submit,.ic-commit').count(), 0);
      const close = async () => {
        await click(popup.getByRole('button', { name: '关闭', exact: true }));
        await popup.waitFor({ state: 'detached' });
      };
      if (keyboard) {
        const focused = async () => page.evaluate(() => document.activeElement.getAttribute('aria-label'));
        for (let i = 0; i < 14 && (await focused()) !== '旧照片'; i++) await press('Tab');
        assert.equal(await focused(), '旧照片');
        await shot('focus');
        await press('Enter');
        await popup.waitFor();
        await shot('detail');
        await press('Escape');
        await popup.waitFor({ state: 'detached' });
        await press('Tab');
        assert.equal(await focused(), '试听声筒');
        await press('Space');
        await popup.locator('audio').waitFor({ state: 'attached' });
        await shot('sound');
        await press('Enter');
      } else {
        const photo = async (n) => {
          await point(...(n === 2 && privateMode ? [36, 318] : [113, 428]));
          await popup.locator('img').waitFor();
          await shot('photo' + n);
          await close();
        };
        const audio = async (n) => {
          await point(388, 407);
          await popup.locator('audio').waitFor({ state: 'attached' });
          await page.waitForFunction(() => document.querySelector('.ic-stage audio')?.currentTime > 0.05);
          await shot('audio' + n, 120);
          if (n === 1 && touch) {
            await click(popup.getByRole('button', { name: '暂停' }));
            await shot('paused');
            await click(popup.getByRole('button', { name: '播放' }));
            await wait(185);
          }
          if (mode === 'desktop') {
            await popup.waitFor({ state: 'detached', timeout: 6500 });
            return;
          }
          await close();
        };
        const checkMiss = async () => {
          for (const xy of [
            [220, 550],
            [282, 303],
            [259, 350],
            [36, 622],
          ]) {
            await point(...xy);
            assert.equal(await popup.count(), 0);
          }
        };
        await checkMiss();
        const b = await stage.boundingBox();
        if (b.x > 5) await page.mouse.click(b.x - 4, b.y + 200);
        else if (b.y > 5) await page.touchscreen.tap(115, b.y - 4);
        assert.equal(await popup.count(), 0);
        if (touch) {
          await page.setViewportSize({ width: 680, height: 320 });
          await wait(320);
          await checkMiss();
          await shot('landscape');
          await page.setViewportSize(viewport);
          await wait(320);
          await audio(1);
          await audio(2);
          await photo(1);
        } else {
          await photo(1);
          await photo(2);
          await audio(1);
        }
      }
    } else if (key === 'lunch') {
      await submit();
      await shot('required');
      assert.match(await stage.innerText(), /先点一只碗/);
      await point(41, 366);
      assert.equal(await stage.locator('[aria-pressed=true]').count(), 0);
      for (const i of [0, 1]) {
        await point(112 + 158 * i, 415);
        assert.equal(await stage.locator('[data-option=v' + i + ']').getAttribute('aria-pressed'), 'true');
        assert.equal(await stage.locator('[aria-pressed=true]').count(), 1);
        await shot('choice' + i);
      }
      await submit();
    } else {
      const input = stage.getByLabel('收件人');
      await input.fill('小禾');
      await input.press('Tab');
      if (keyboard) {
        await press('Enter');
        await press('Tab');
        await press('Space');
      } else if (touch) {
        await click(stage.getByLabel('邮票', { exact: true }));
        await shot('lift');
        await click(stage.getByLabel('放到这里 · 邮票', { exact: true }));
      } else {
        await page.mouse.move(...(await pos(141, 580)));
        await page.mouse.down();
        await page.mouse.move(...(await pos(390, 598)), { steps: 14 });
        await page.mouse.up();
      }
      await stage.locator('img[alt=邮票]').waitFor();
      assert.equal(await stage.getByRole('button', { name: '邮票', exact: true }).count(), 0);
      await shot('postage');
      await submit();
      await stage.locator('[data-target=sun]').waitFor();
      await wait(340);
      await point(270, 465);
      await point(430, 465);
      await shot('incorrect');
      assert.match(await stage.innerText(), /日出已盖好，接着盖帆船/);
      await point(110, 465);
      await shot('retry');
      await point(430, 465);
      await stage.locator('output').waitFor();
      assert.match(await stage.locator('output').textContent(), /小禾/);
      await shot('receipt', 390);
      await submit();
    }
    await stage.waitFor({ state: 'detached' });
    await shot('result', 600);
    log.sounds = await page.evaluate(() => window.sounds);
    if (key === 'archive') {
      assert(log.sounds.some(([name]) => name === 'playing'));
      assert(log.sounds.some(([n, time]) => n === 'stopped' && time > 0));
      if (mode === 'desktop') assert(log.sounds.some(([n]) => n === 'ended'));
      assert(!(await page.locator('.ic-stage audio').count()));
    }
    if (!privateMode) {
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
    }
    assert.deepEqual(log.errors, []);
    console.log('PASS', key, mode);
  } catch (e) {
    log.sounds = await page.evaluate(() => window.sounds);
    await shot('debug');
    console.error(key, mode, log.events.at(-1), log.errors, e.message);
    process.exitCode = 1;
  } finally {
    fs.writeFileSync(prefix + '.json', JSON.stringify(log, null, 2));
    const video = page.video();
    await page.close();
    if (mode === 'reimport') fs.unlinkSync('/tmp/ic27-v2-' + r.projectId);
    if (video) await video.saveAs(prefix + '.webm');
  }
}
async function main() {
  const browser = await chromium.launch({ channel: 'chrome' });
  try {
    for (const mode of (process.argv[2] || 'desktop,touch,keys,editor,reimport').split(','))
      for (const key of (
        process.argv[3] || (mode === 'keys' ? 'archive,letter' : 'archive,lunch,letter')
      ).split(','))
        await run(browser, key, mode);
  } finally {
    await browser.close();
  }
}
main().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
