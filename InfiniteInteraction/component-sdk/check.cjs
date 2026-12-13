// Run against the packaged SDK in a clean directory. No application server or credentials.
const { chromium } = require('playwright-core'),
  f = require('node:fs'),
  path = require('node:path'),
  assert = require('node:assert/strict');
const { execFileSync } = require('node:child_process'),
  { pathToFileURL } = require('node:url'),
  { createHash } = require('node:crypto');
const root = path.resolve('../tasks/requirements/REQ-028-custom-interactions'),
  dir = path.join(root, 'evidence/sdk', process.env.SDK_CHROMIUM ? 'chromium' : ''),
  file = path.join(root, 'ii-sdk-1.0.0.zip');
const tmp = f.mkdtempSync(path.join(require('node:os').tmpdir(), 'ii-sdk-'));
const sha = (p) => createHash('sha256').update(f.readFileSync(p)).digest('hex');
f.mkdirSync(dir, { recursive: true });
const report = {
  build: sha(file),
  version: 'SDK 1.0.0',
  revision: 'local unpacked directory',
  device: require('os').platform() + ' ' + require('os').arch(),
  tests: [],
  packages: {},
  requests: [],
  failures: [],
};
const cli = (...args) =>
  execFileSync(process.execPath, ['ii.cjs', ...args], { cwd: tmp, encoding: 'utf8' });
function pack(name) {
  cli('check', name);
  report.packages[name] = cli('pack', name, name + '.json').trim();
  cli('preview', name, name + '.html');
}
execFileSync('unzip', ['-q', file, '-d', tmp]);
for (const name of ['starter', 'channel', 'balance']) {
  cli('init', name, name);
  pack(name);
}
cli('unpack', 'copy', 'starter.json');
assert.equal(cli('check', 'copy').trim(), report.packages.starter);
const manifest = path.join(tmp, 'copy/manifest.json');
const updated = JSON.parse(f.readFileSync(manifest));
updated.params.hint.default = '测试 · 改动后提示';
updated.packageVersion = '1.0.1';
f.writeFileSync(manifest, JSON.stringify(updated));
f.writeFileSync(path.join(tmp, 'copy/view.html'), '<strong>试验台</strong><span>左右键移动</span>');
f.writeFileSync(path.join(tmp, 'copy/view.css'), 'strong { color: #ffffff; font-weight: 700; }');
pack('copy');
for (const [name, script] of Object.entries({
  limit: 'while(true){}',
  burst: "for(let i=0;i<600;i++)sdk.hint('x')",
  unbound: 'sdk.image("bad",0,0,1,1)',
})) {
  cli('init', name);
  f.writeFileSync(path.join(tmp, name, 'main.js'), 'function update(e){' + script + '}');
  pack(name);
}
cli('init', 'missing', 'channel');
f.writeFileSync(path.join(tmp, 'missing/assets/map.png'), 'invalid');
pack('missing');
cli('init', 'sound');
const tone = path.join(tmp, 'sound');
const soundManifest = JSON.parse(f.readFileSync(path.join(tone, 'manifest.json')));
soundManifest.resources.tone = { type: 'audio', required: true };
f.writeFileSync(path.join(tone, 'manifest.json'), JSON.stringify(soundManifest));
f.writeFileSync(
  path.join(tone, 'main.js'),
  'function update(e){sdk.hint("提示音");sdk.button("tone","试听");if(e.id==="tone")sdk.sound("tone")}',
);
execFileSync(require('ffmpeg-static'), [
  '-loglevel',
  'error',
  '-f',
  'lavfi',
  '-i',
  'sine=frequency=375:duration=3',
  '-af',
  'volume=0.02',
  path.join(tone, 'assets/tone.wav'),
]);
pack('sound');

async function main() {
  const browser = await chromium.launch(
    process.env.SDK_CHROMIUM ? { executablePath: process.env.SDK_CHROMIUM } : { channel: 'chrome' },
  );
  report.browser = browser.version();
  const ctx = await browser.newContext({
    viewport: { width: 1024, height: 768 },
    hasTouch: true,
    offline: true,
  });
  const page = await ctx.newPage();
  const frames = [];
  let timer;
  function proof(label) {
    report.tests.push(label);
    console.log(label);
  }
  async function snap(name) {
    await page.screenshot({ path: path.join(dir, name + '.jpg'), quality: 85 });
  }
  async function start() {
    await page.getByRole('button', { name: '开始预览' }).click();
  }
  async function load(name, ready = true) {
    await page.goto(pathToFileURL(path.join(tmp, name + '.html')).href);
    await start();
    if (ready) await visible('暂停互动');
  }
  const visible = (text, timeout = 4000) =>
    page.getByText(text, { exact: false }).first().waitFor({ state: 'visible', timeout });
  const click = (name) => page.getByRole('button', { name, exact: true }).click();
  const canvas = page.locator('canvas');
  const xy = async (x, y, touch = false) => {
    const r = await canvas.boundingBox();
    await page[touch ? 'touchscreen' : 'mouse'][touch ? 'tap' : 'click'](
      r.x + x * r.width,
      r.y + y * r.height,
    );
  };
  page.setDefaultTimeout(4000);
  page.on('pageerror', (err) => report.failures.push(err.message));
  page.on('request', (r) => {
    if (!/^(file|data|blob):/.test(r.url())) report.requests.push(r.resourceType());
  });
  await page.addInitScript(() => {
    const Real = Worker;
    window.players = [];
    const RealAudio = window.Audio;
    window.Audio = function () {
      const audio = new RealAudio();
      audio.muted = true;
      window.players.push(audio);
      return audio;
    };
    window.audit = { created: 0, closed: 0, frames: 0, messages: 0, mode: 'ok' };
    window.Worker = class extends Real {
      constructor(...args) {
        super(...args);
        window.audit.created++;
      }
      terminate() {
        window.audit.closed++;
        super.terminate();
      }
      postMessage(data) {
        window.audit.messages++;
        if (window.audit.mode === 'crash' && data.event.type === 'key') {
          this.dispatchEvent(new Event('error'));
          return;
        }
        if (
          window.audit.mode === 'stall' ||
          (window.audit.mode === 'stuck' && data.event.type === 'key')
        )
          return;
        if (data.seq === 1)
          this.dispatchEvent(
            new MessageEvent('message', {
              data: { seq: 1, session: 'other', error: 'INVALID_SOURCE' },
            }),
          );
        super.postMessage(data);
      }
    };
    const clear = CanvasRenderingContext2D.prototype.clearRect;
    CanvasRenderingContext2D.prototype.clearRect = function (...args) {
      if (window.audit.pending) {
        const started = window.audit.pending;
        window.audit.pending = 0;
        requestAnimationFrame(() =>
          requestAnimationFrame(() => {
            window.audit.latency = performance.now() - started;
          }),
        );
      }
      window.audit.frames++;
      return clear.apply(this, args);
    };
    document.addEventListener(
      'keydown',
      (event) => {
        if (event.key === 'ArrowRight' || event.key === 'ArrowLeft') {
          window.audit.latency = 0;
          window.audit.pending = performance.now();
        }
      },
      true,
    );
  });
  try {
    await load('copy');
    await visible('测试 · 改动后提示');
    await canvas.press('ArrowLeft');
    await snap('copy');
    await click('确认位置');
    await visible('已提交');
    proof('modified package loaded and submitted');
    await load('starter');
    await page.waitForTimeout(200);
    report.latencies = [];
    for (let i = 0; i < 30; i++) {
      await canvas.press(i % 2 ? 'ArrowLeft' : 'ArrowRight');
      await page.waitForFunction(() => window.audit.latency > 0);
      report.latencies.push(await page.evaluate(() => window.audit.latency));
    }
    report.p95ms = [...report.latencies].sort((a, b) => a - b)[28];
    assert(report.p95ms <= 100);
    proof('30 key events to two animation frames after draw');
    await click('暂停互动');
    await visible('互动已暂停');
    const count = await page.evaluate(() => window.audit.frames);
    await canvas.press('ArrowLeft');
    await page.waitForTimeout(200);
    assert.equal(await page.evaluate(() => window.audit.frames), count);
    await click('继续互动');
    for (let i = 0; i < 20; i++) {
      await click('安全退出');
      await visible('已安全退出');
      if (i < 19) {
        await start();
        await visible('暂停互动');
      }
    }
    report.cycles = await page.evaluate(() => window.audit);
    assert.equal(report.cycles.created, 20);
    assert.equal(report.cycles.closed, 20);
    proof('pause/exit, 20 mount/dispose cycles; wrong-session messages ignored');
    await load('sound');
    const playing = () =>
      page.waitForFunction(() => {
        const el = window.players.at(-1);
        return !el.paused && el.currentTime > 0;
      });
    await click('试听');
    await playing();
    await page.evaluate(() => {
      Object.defineProperty(document, 'hidden', { configurable: true, value: true });
      document.dispatchEvent(new Event('visibilitychange'));
    });
    await visible('互动已暂停');
    assert.equal(await page.evaluate(() => window.players.at(-1).paused), true);
    await page.evaluate(() => {
      delete document.hidden;
      document.dispatchEvent(new Event('visibilitychange'));
    });
    await visible('提示音');
    for (let i = 0; i < 20; i++) {
      await click('试听');
      await playing();
      await click('安全退出');
      await visible('已安全退出');
      if (i < 19) {
        await start();
        await visible('暂停互动');
      }
    }
    report.audio = await page.evaluate(() => ({
      created: window.players.length,
      released: window.players.filter((el) => el.paused && !el.hasAttribute('src')).length,
      workersClosed: window.audit.closed,
    }));
    assert.deepEqual(report.audio, { created: 20, released: 20, workersClosed: 20 });
    proof('muted local WAV played, hidden event interrupted playback, 20 player releases');
    await load('starter');
    await page.evaluate(() => (window.audit.mode = 'crash'));
    await canvas.press('ArrowLeft');
    await visible('无法启动隔离环境');
    await snap('crash');
    await click('重试本段');
    await visible('暂停互动');
    await click('安全退出');
    proof('worker error event recovered');
    await load('channel');
    await xy(0.1, 0.5);
    await xy(0.9, 0.5);
    await click('试水');
    await visible('红色线段');
    await snap('blocked');
    await click('撤回一点');
    await xy(0.3, 0.2);
    await xy(0.7, 0.2);
    await xy(0.9, 0.5);
    await click('试水');
    await visible('短渠');
    await page.waitForTimeout(600);
    await snap('flow');
    await visible('connected');
    await click('回看');
    await visible('短渠');
    await snap('review');
    proof('pointer shortcut rejected, undo, short route, replay');
    await load('channel');
    for (const [key, n] of [
      ['Enter', 1],
      ['ArrowRight', 2],
      ['ArrowUp', 9],
      ['Enter', 1],
      ['ArrowRight', 12],
      ['Enter', 1],
      ['ArrowRight', 2],
      ['ArrowDown', 9],
      ['Enter', 1],
    ]) {
      for (let i = 0; i < n; i++) await canvas.press(key);
    }
    await click('试水');
    await visible('长渠');
    await visible('detour');
    proof('keyboard detour');
    await load('balance');
    for (const [width, height] of [
      [320, 640],
      [768, 1024],
      [1024, 768],
      [1440, 900],
    ]) {
      await page.setViewportSize({ width, height });
      await page.waitForTimeout(120);
      const box = await canvas.boundingBox();
      assert(box.width > 200 && box.height > 90);
      const exit = await page.getByText('安全退出').boundingBox();
      assert(exit.x >= 0 && exit.x + exit.width <= width);
      await snap('balance-' + width);
    }
    await xy(0.58, 0.51, true);
    await xy(0.74, 0.51, true);
    await visible('摆稳了');
    await click('确认');
    await visible('balanced');
    proof('emulated touch balance and four layouts');
    await page.setViewportSize({ width: 1024, height: 768 });
    for (const [name, error] of [
      ['burst', 'COMMAND_LIMIT'],
      ['limit', 'STEP_LIMIT'],
      ['missing', '资源不可用'],
      ['unbound', '组件绘制参数错误'],
    ]) {
      await load(name, false);
      await visible(error);
      await snap(name);
      await click('安全退出');
      await visible('已安全退出');
      proof(name + ' fail closed');
    }
    await page.goto(pathToFileURL(path.join(tmp, 'starter.html')).href);
    async function waitCase(mode, wait) {
      await page.evaluate((mode) => (window.audit.mode = mode), mode);
      const begin = Date.now();
      if (mode === 'stall') await start();
      else await canvas.press('ArrowLeft');
      if (wait) await visible(mode === 'stall' ? '启动超过' : '运行超过', 6500);
      else await page.waitForTimeout(180);
      const end = Date.now();
      if (wait) {
        assert(end - begin >= (mode === 'stall' ? 4900 : 1900));
        await snap(mode);
        await page.evaluate(() => (window.audit.mode = 'ok'));
        await click('重试本段');
        await visible('暂停互动');
      } else {
        await click('安全退出');
        await visible('已安全退出');
        assert(Date.now() - end < 800);
      }
      proof([
        mode,
        wait ? 'timeout then retry' : 'exit while worker silent',
        end - begin,
        Date.now() - end,
      ]);
    }
    timer = setInterval(async () => {
      try {
        frames.push(await page.screenshot({ type: 'jpeg', quality: 70 }));
      } catch {}
    }, 200);
    await waitCase('stall', false);
    await waitCase('stall', true);
    await waitCase('stuck', true);
    await waitCase('stuck', false);
    clearInterval(timer);
    frames.forEach((data, i) => f.writeFileSync(path.join(tmp, i + '.jpg'), data));
    execFileSync(require('ffmpeg-static'), [
      '-loglevel',
      'error',
      '-y',
      '-framerate',
      '5',
      '-i',
      path.join(tmp, '%d.jpg'),
      '-pix_fmt',
      'yuv420p',
      '-c:v',
      'libx264',
      path.join(dir, 'recovery.mp4'),
    ]);
    await page.evaluate(() => {
      window.Worker = undefined;
    });
    await start();
    await visible('当前浏览器无法隔离');
    await click('安全退出');
    proof('unsupported environment exited');
    assert.deepEqual(report.requests, []);
    assert.deepEqual(report.failures, []);
  } catch (e) {
    report.failures.push(e.message);
    await snap('failed-' + Date.now());
    throw e;
  } finally {
    clearInterval(timer);
    f.writeFileSync(
      path.join(dir, report.failures.length ? 'failure-' + Date.now() + '.json' : 'report.json'),
      JSON.stringify(report, null, 2),
    );
    await browser.close();
  }
}
main()
  .then(() => process.exit(0))
  .catch((e) => {
    console.error(e);
    process.exitCode = 1;
  });
