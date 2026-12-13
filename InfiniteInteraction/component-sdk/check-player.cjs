const { chromium } = require('playwright-core'),
  { unzipSync } = require('fflate'),
  fs = require('node:fs'),
  path = require('node:path'),
  assert = require('node:assert/strict');
const { execFileSync } = require('node:child_process');
const root = path.resolve('../tasks/requirements/REQ-028-custom-interactions/evidence');
const dir = path.join(root, 'sdk/player');
fs.mkdirSync(dir, { recursive: true });
const base = 'http://127.0.0.1:11111/';
const source = 'channel';
const files = unzipSync(fs.readFileSync(path.join(root, source, 'offline.zip')));
const report = JSON.parse(fs.readFileSync(path.join(root, source, 'receipt.json')));
for (const name of ['player.js', 'player.css']) {
  const bytes = fs.readFileSync(path.join('build/playback-v4', name));
  report[name] = {
    sha256: require('node:crypto').createHash('sha256').update(bytes).digest('hex'),
    same: bytes.equals(files[name]),
  };
  files[name] = bytes;
}
const tmp = fs.mkdtempSync(path.join(require('node:os').tmpdir(), 'ii-player-'));
async function check() {
  const browser = await chromium.launch({ channel: 'chrome' });
  const page = await browser.newPage({ viewport: { width: 1440, height: 720 } });
  report.browser = browser.version();
  report.external = [];
  report.errors = [];
  report.tests = [];
  const snap = (name) => page.screenshot({ path: path.join(dir, name + '.jpg'), quality: 85 });
  const proof = (name) => {
    console.log(name);
    report.tests.push(name);
  };
  const btn = (name) => page.getByRole('button', { name, exact: true });
  const canvas = page.locator('.ii-component canvas');
  const visible = (text, timeout = 4000) =>
    page.getByText(text, { exact: false }).first().waitFor({ state: 'visible', timeout });
  const ready = () => btn('暂停互动').waitFor();
  const start = async () => {
    await btn('开始体验').click();
  };
  const leave = async () => {
    await btn('安全退出').click();
    await btn('开始体验').waitFor();
  };
  let missing = false;
  const frames = [];
  let timer;
  page.setDefaultTimeout(4000);
  page.on('pageerror', (e) => report.errors.push(e.message));
  await page.route('**/*', (route) => {
    const url = route.request().url();
    if (!url.startsWith(base)) {
      report.external.push(url.split(':')[0]);
      return route.abort();
    }
    const key = url.slice(base.length).split('?')[0] || 'index.html';
    if (!files[key] || (missing && key.startsWith('assets/')))
      return route.fulfill({ status: 404 });
    const types = {
      html: 'text/html',
      js: 'text/javascript',
      css: 'text/css',
      png: 'image/png',
      mp4: 'video/mp4',
      wav: 'audio/wav',
    };
    const range = route
      .request()
      .headers()
      .range?.match(/^bytes=(\d+)-(\d*)$/);
    if (range) {
      const size = files[key].length;
      const start = Number(range[1]),
        end = range[2] ? Number(range[2]) : size - 1;
      return route.fulfill({
        status: 206,
        headers: {
          'Accept-Ranges': 'bytes',
          'Content-Range': 'bytes ' + start + '-' + end + '/' + size,
        },
        contentType: types[key.split('.').pop()],
        body: Buffer.from(files[key].slice(start, end + 1)),
      });
    }
    return route.fulfill({
      body: Buffer.from(files[key]),
      contentType: types[key.split('.').pop()] || 'application/json',
    });
  });
  await page.addInitScript(() => {
    window.audit = { mode: 'ok', created: 0, closed: 0, sessions: [], events: 0 };
    const Real = Worker;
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
        window.audit.events++;
        if (data.seq === 1) window.audit.sessions.push(data.session);
        if (window.audit.mode === 'stall') return;
        if (data.event.type === 'key' && window.audit.mode === 'crash') {
          this.dispatchEvent(new Event('error'));
          return;
        }
        super.postMessage(data);
      }
    };
  });
  try {
    await page.goto(base);
    await start();
    await ready();
    report.layout = [];
    for (const [width, height] of [
      [1440, 720],
      [320, 840],
      [768, 1024],
      [840, 320],
      [1024, 768],
    ]) {
      await page.setViewportSize({ width, height });
      await page.waitForTimeout(180);
      const layout = await page.evaluate(() => {
        const box = (s) => document.querySelector(s).getBoundingClientRect();
        const exit = box('.ii-exit');
        const stage = box('.ii-component');
        const canvas = box('.ii-component canvas');
        return {
          clear: stage.top >= Math.max(box('.tp-host').bottom, box('.tp-controls').bottom),
          exit:
            document.elementFromPoint(exit.left + exit.width / 2, exit.top + exit.height / 2)
              ?.textContent === '安全退出',
          canvasHeight: canvas.height,
        };
      });
      report.layout.push({ width, height, ...layout });
      await snap('layout-' + width);
      assert(layout.clear && layout.exit && layout.canvasHeight > 60);
    }
    proof('rotation and host controls');
    await page.evaluate(() => {
      Object.defineProperty(document, 'hidden', { configurable: true, value: true });
      document.dispatchEvent(new Event('visibilitychange'));
    });
    await visible('互动已暂停');
    await page.waitForTimeout(200);
    const events = await page.evaluate(() => window.audit.events);
    await canvas.press('Enter');
    await page.waitForTimeout(120);
    assert.equal(await page.evaluate(() => window.audit.events), events);
    await page.evaluate(() => {
      delete document.hidden;
      document.dispatchEvent(new Event('visibilitychange'));
    });
    await btn('继续播放').click();
    await ready();
    proof('visibility pause ignored keyboard input and resumed');
    for (let i = 0; i < 20; i++) {
      await leave();
      if (i < 19) {
        await start();
        await ready();
      }
    }
    report.cycles = await page.evaluate(() => ({
      created: window.audit.created,
      closed: window.audit.closed,
      sessions: new Set(window.audit.sessions).size,
    }));
    assert.deepEqual(report.cycles, { created: 20, closed: 20, sessions: 20 });
    proof('20 unique channels and terminations');
    timer = setInterval(async () => {
      try {
        frames.push(await page.screenshot({ type: 'jpeg', quality: 70 }));
      } catch {}
    }, 200);
    missing = true;
    await page.reload();
    await start();
    await visible('资源不可用');
    await snap('missing');
    await leave();
    missing = false;
    await page.reload();
    proof('missing image fallback exited');
    await page.evaluate(() => (window.audit.mode = 'stall'));
    await start();
    await visible('启动超过', 7000);
    await snap('stall');
    await page.evaluate(() => (window.audit.mode = 'crash'));
    await btn('重试本段').click();
    await ready();
    await canvas.press('Enter');
    await visible('无法启动隔离环境');
    await snap('crash');
    await page.evaluate(() => (window.audit.mode = 'ok'));
    await btn('重试本段').click();
    await ready();
    await leave();
    proof('silent worker timed out, crash event, retry, exit');
    clearInterval(timer);
    frames.forEach((data, i) => fs.writeFileSync(path.join(tmp, i + '.jpg'), data));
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

    // Exercise a timed appearance over real, decoded media in a synthetic local copy.
    const decoded = JSON.parse(Buffer.from(files['play.json']).toString());
    const tracks = decoded.snapshot.graph.nodes[0].data.timeline.tracks;
    const video = path.join(tmp, 'clock.mp4'),
      audio = path.join(tmp, 'clock.wav');
    execFileSync(require('ffmpeg-static'), [
      '-loglevel',
      'error',
      '-f',
      'lavfi',
      '-i',
      'testsrc2=size=320x180:rate=24:duration=6',
      '-c:v',
      'libx264',
      '-pix_fmt',
      'yuv420p',
      video,
    ]);
    execFileSync(require('ffmpeg-static'), [
      '-loglevel',
      'error',
      '-f',
      'lavfi',
      '-i',
      'anullsrc=r=22050:cl=mono',
      '-t',
      '6',
      audio,
    ]);
    files['clock.mp4'] = fs.readFileSync(video);
    files['clock.wav'] = fs.readFileSync(audio);
    Object.assign(tracks[0].clips[0], {
      type: 'video',
      src: './clock.mp4',
      assetId: 'clock',
      muted: true,
      sourceStart: 0,
      sourceDuration: 6,
    });
    tracks.push({
      type: 'media',
      id: 'sound',
      name: 'Sound',
      mediaRole: 'audio',
      clips: [
        {
          type: 'audio',
          id: 'audio',
          src: './clock.wav',
          assetId: 'sound',
          enabled: true,
          startTime: 0,
          duration: 6,
          sourceStart: 0,
          sourceDuration: 6,
        },
      ],
    });
    Object.assign(tracks[1].clips[0], { startTime: 1, duration: 5 });
    files['play.json'] = Buffer.from(JSON.stringify(decoded));
    await page.reload();
    await start();
    await page.waitForFunction(
      () =>
        document.querySelector('video')?.currentTime > 0.12 &&
        document.querySelector('audio')?.currentTime > 0.12,
    );
    const observe = () =>
      page.evaluate(() => ({
        media: [...document.querySelectorAll('audio,video')].map((el) => ({
          type: el.tagName,
          paused: el.paused,
          time: el.currentTime,
        })),
        created: window.audit.created,
      }));
    report.syntheticMedia = { before: await observe() };
    assert.equal(report.syntheticMedia.before.created, 0);
    await ready();
    await page.waitForTimeout(180);
    report.syntheticMedia.active = await observe();
    await page.waitForTimeout(450);
    report.syntheticMedia.later = await observe();
    assert.equal(report.syntheticMedia.active.created, 1);
    assert.deepEqual(report.syntheticMedia.active, report.syntheticMedia.later);
    assert.equal(report.syntheticMedia.active.media.length, 2);
    assert(
      report.syntheticMedia.active.media.every((m) => m.paused && Math.abs(m.time - 1) < 0.25),
    );
    await leave();
    proof('local test video and audio paused together at the 1s interaction');
    assert.deepEqual(report.errors, []);
    assert.deepEqual(report.external, []);
  } catch (e) {
    report.errors.push(e.message);
    await snap('failure-' + Date.now());
    throw e;
  } finally {
    clearInterval(timer);
    fs.writeFileSync(
      path.join(dir, report.errors.length ? 'failure-' + Date.now() + '.json' : 'report.json'),
      JSON.stringify(report, null, 2),
    );
    await browser.close();
  }
}
check()
  .then(() => process.exit(0))
  .catch((e) => {
    console.error(e);
    process.exit(1);
  });
