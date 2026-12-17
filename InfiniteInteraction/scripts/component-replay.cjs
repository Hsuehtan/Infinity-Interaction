const { chromium } = require('playwright-core'),
  fs = require('node:fs'),
  path = require('node:path'),
  assert = require('node:assert/strict'),
  { spawn } = require('node:child_process'),
  { unzipSync } = require('fflate');
const root = '../tasks/requirements/REQ-028-custom-interactions/evidence/';
const offline = 'http://127.0.0.1:8765/',
  local = 'http://127.0.0.1:3100/';
async function main() {
  const browser = await chromium.launch({ channel: 'chrome' });
  try {
    for (const key of (process.argv[2] || 'channel,balance,hold').split(',')) {
      const folder = root + key + '/',
        r = JSON.parse(fs.readFileSync(folder + 'receipt.json'));
      const dir = fs.mkdtempSync('/tmp/cc-play-');
      for (const [k, v] of Object.entries(unzipSync(fs.readFileSync(folder + 'offline.zip')))) {
        const name = path.join(dir, k);
        assert(name.startsWith(dir + '/'));
        fs.mkdirSync(path.dirname(name), { recursive: true });
        fs.writeFileSync(name, v);
      }
      const server = spawn('python3', ['start.py'], {
        cwd: dir,
        env: { ...process.env, II_NO_OPEN: '1' },
        stdio: ['ignore', 'pipe', 'inherit'],
      });
      try {
        await new Promise((ok, no) => {
          server.stdout.once('data', ok);
          server.once('exit', no);
        });
        for (const mode of (process.argv[3] || 'published,offline').split(',')) {
          const base = mode === 'offline' ? offline : local;
          for (const width of (process.argv[4] || '1024,320,768,1440').split(',').map(Number)) {
            const height = width < 800 ? 840 : 720;
            const record = width === 1024 && (mode === 'offline' || key.startsWith('version'));
            const page = await browser.newPage({
              ...(record ? { recordVideo: { dir: '/tmp/cc-videos', size: { width, height } } } : {}),
              viewport: { width, height },
              hasTouch: width === 320,
            });
            const log = {
              ...r,
              chrome: browser.version(),
              mode,
              width,
              height,
              requests: [],
              errors: [],
              actions: [],
            };
            const destination = process.env.II_V2_REGRESSION ? '../tasks/requirements/REQ-027-interactive-clips/evidence/v2/legacy-'+key+'/' : folder;
            fs.mkdirSync(destination,{recursive:true});
            const filename = destination + mode + '-' + width;
            await page.route('**/*', (route) => {
              const u = route.request().url();
              if (!u.startsWith(base) && !u.startsWith('blob:')) {
                log.errors.push(u);
                return route.abort();
              }
              if (!u.includes('_next')) log.requests.push(u);
              return route.continue();
            });
            page.on('pageerror', (e) => log.errors.push(e.message));
            page.on('response', (res) => {
              if (res.status() >= 400 && !res.url().includes('favicon'))
                log.errors.push([res.status(), res.url()]);
            });
            page.setDefaultTimeout(6500);
            const btn = (name) => page.getByRole('button', { name, exact: true });
            const action = async (id) => {
              await page.locator('[data-action="' + id + '"]').click();
              log.actions.push(id);
              await page.waitForTimeout(100);
            };
            const shot = (suffix) => page.screenshot({ path: filename + '-' + suffix + '.jpg', quality: 85 });
            try {
              await page.goto(mode === 'offline' ? base : base + 'p/' + r.versionId, { timeout: 60000 });
              await btn(key === 'hold' ? '在此设备记住进度' : '开始体验').click();
              const canvas = page.locator('.ii-component canvas');
              await page.locator('[data-action]').first().waitFor();
              await shot('initial');
              const click = async (x, y) => {
                const box = await canvas.boundingBox();
                const p = [box.x + x * box.width, box.y + y * box.height];
                if (width === 320) await page.touchscreen.tap(...p);
                else await page.mouse.click(...p);
                log.actions.push([x, y]);
                await page.waitForTimeout(100);
              };
              const status = page.locator('.ii-component [role=status]');
              if (key === 'channel') {
                await click(0.1, 0.5);
                await click(0.9, 0.5);
                await action('send');
                assert.match(await status.innerText(), /保护区/);
                await shot('blocked');
                await action('undo');
                const long = width === 768;
                await click(long ? 0.2 : 0.3, long ? 0.05 : 0.2);
                await click(long ? 0.8 : 0.7, long ? 0.05 : 0.2);
                await click(0.9, 0.5);
                await action('send');
                await page.waitForTimeout(500);
                await shot('flow');
                await btn('继续剧情').waitFor();
                await page.waitForTimeout(420);
                log.result = await status.innerText();
                assert.match(log.result, long ? /长渠/ : /短渠/);
                await shot('review');
                await btn('继续剧情').click();
              } else if (key === 'balance' || key.startsWith('version')) {
                await action('switch');
                await action('right');
                await action('undo');
                assert.match(await status.innerText(), /偏左/);
                if (width !== 768) {
                  await action('right');
                  if (width === 1440) await action('right');
                }
                log.result = await status.innerText();
                await shot('adjusted');
                await action('send');
              } else {
                if (width === 1024) {
                  await canvas.hover();
                  await page.mouse.down();
                  await page.waitForTimeout(250);
                  await page.reload();
                  await page.mouse.up();
                  await btn('继续游戏').click();
                  await page.locator('[data-action]').first().waitFor();
                  await page.waitForTimeout(1050);
                  assert(await canvas.isVisible());
                  await canvas.hover();
                  await page.mouse.down();
                  await page.waitForTimeout(1030);
                  await page.mouse.up();
                  log.actions.push('interrupt', 'reload', 'empty gesture', 'hold');
                } else if (width !== 768) await action('charge');
              }
              await canvas.waitFor({ state: 'detached', timeout: 9000 });
              await page.waitForTimeout(340);
              await page.locator('button[aria-label="Info"]').click();
              const text = await page.locator('.native-player').innerText();
              log.end = text;
              assert.match(
                text,
                key === 'channel'
                  ? /今日灌溉完成/
                  : key === 'balance' || key.startsWith('version')
                    ? width === 768 || key === 'version2'
                      ? /再调一次/
                      : /摆稳了/
                    : width === 768
                      ? /超时/
                      : /接通/,
              );
              await shot('end');
              if (key === 'hold' && width === 1024) {
                await page.reload();
                await btn('回看结局').click();
                await page.locator('button[aria-label="Info"]').click();
                assert.match(await page.locator('.native-player').innerText(), /接通/);
                await shot('restored');
                log.actions.push('restore completed');
              }
              if (record) {
                await page.waitForTimeout(500);
                await btn('退出').click();
                await btn(key === 'hold' ? '回看结局' : '开始体验').waitFor();
                log.actions.push('exit');
              }
              assert.deepEqual(log.errors, []);
              fs.writeFileSync(filename + '.json', JSON.stringify(log, null, 2));
              console.log('PASS', key, mode, width);
            } catch (e) {
              await shot('failure');
              console.log((await page.locator('body').innerText()).slice(0, 350), log.errors);
              fs.writeFileSync(filename + '-failed.json', JSON.stringify(log, null, 2));
              throw e;
            } finally {
              const video = page.video();
              await page.close();
              if (video) await video.saveAs(filename + '.webm');
            }
          }
        }
      } finally {
        server.kill();
        await new Promise((ok) =>
          server.exitCode !== null || server.signalCode !== null ? ok() : server.once('exit', ok),
        );
      }
    }
  } finally {
    await browser.close();
  }
}
main().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
