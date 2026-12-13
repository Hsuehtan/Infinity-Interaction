// Local unlisted pages only. NODE_PATH supplies playwright-core. Never use system capture.
const { chromium } = require('playwright-core'),
  fs = require('node:fs'),
  assert = require('node:assert/strict'),
  { execFileSync } = require('node:child_process');
const root = '../tasks/requirements/REQ-029-advanced-play/evidence/AP14/';
async function test(browser, key, mode, width, height) {
  const folder = root + key + '/',
    receipt = JSON.parse(fs.readFileSync(folder + 'receipt.json')),
    snapshot = JSON.parse(fs.readFileSync(folder + 'snapshot.json'));
  const context = await browser.newContext({
    viewport: { width, height },
    hasTouch: mode === 'touch',
    deviceScaleFactor: 1,
  });
  const page = await context.newPage(),
    trace = [],
    errors = [],
    frames = [];
  const dir = fs.mkdtempSync('/tmp/ap14-');
  const shot = (name) => page.screenshot({ path: folder + mode + '-' + name + '.jpg', quality: 84 });
  const record = ['start', 'late', 'idle', 'touch', 'retry', 'keyboard', 'pause', 'alternative'].includes(
    mode,
  );
  page.on('console', (m) => {
    if (m.type() === 'error' && m.text().includes('same key')) errors.push(m.text().slice(0, 100));
  });
  page.on('pageerror', (e) => errors.push(e.message.slice(0, 200)));
  page.setDefaultTimeout(25000);
  await page.route('**/*', (r) =>
    new URL(r.request().url()).hostname === '127.0.0.1' ? r.continue() : r.abort(),
  );
  const client = await context.newCDPSession(page);
  try {
    await page.goto('http://127.0.0.1:3100/p/' + receipt.versionId);
    const play = page.getByRole('button', { name: mode === 'practice' ? /练习/ : /开始体验/ });
    await play.waitFor();
    await page.waitForFunction(() => document.activeElement?.textContent?.includes('开始体验'));
    const result = mode === 'idle' ? 'LATE' : 'YES';
    const expected = snapshot.graph.nodes.find((n) => n.id === result).data.timeline.tracks[0].clips[0]
      .assetId;
    await page.evaluate(async () => {
      const ac = new AudioContext();
      const mix = ac.createMediaStreamDestination();
      const chunks = [];
      const rec = new MediaRecorder(mix.stream, { mimeType: 'audio/webm;codecs=opus' });
      rec.ondataavailable = (e) => chunks.push(e.data);
      const events = [];
      const sources = new Map();
      window.mediaEvents = events;
      for (const type of [
        'play',
        'pause',
        'waiting',
        'ended',
        'seeking',
        'playing',
        'timeupdate',
        'pointerdown',
        'pointerup',
        'keydown',
        'keyup',
      ]) {
        document.addEventListener(
          type,
          (e) => {
            const v = e.target instanceof HTMLMediaElement ? e.target : document.querySelector('video');
            if (!v) return;
            events.push({
              t: performance.now(),
              type,
              position: v.currentTime,
              rate: v.playbackRate,
              src: v.currentSrc.split('/').pop(),
              tag: e.target.tagName,
            });
          },
          true,
        );
      }
      // Route tab-local media only. This also captures short previews created with new Audio().
      const play = HTMLMediaElement.prototype.play;
      HTMLMediaElement.prototype.play = function () {
        if (!sources.has(this)) {
          const src = ac.createMediaElementSource(this);
          src.connect(mix);
          src.connect(ac.destination);
          sources.set(this, src);
        }
        if (this instanceof HTMLAudioElement)
          events.push({ t: performance.now(), type: 'preview', src: this.src.split('/').pop() });
        return play.call(this);
      };
      window.startRecord = async () => {
        await ac.resume();
        rec.start();
        return Date.now() / 1000;
      };
      window.stopRecord = () =>
        new Promise((resolve) => {
          rec.onstop = async () => {
            const reader = new FileReader();
            reader.onload = () => resolve(reader.result.split(',')[1]);
            reader.readAsDataURL(new Blob(chunks));
          };
          rec.stop();
        });
    });
    if (record) {
      client.on('Page.screencastFrame', ({ sessionId, data, metadata }) => {
        client.send('Page.screencastFrameAck', { sessionId }).catch(() => {});
        const file = dir + '/' + frames.length + '.jpg';
        frames.push({ file, t: metadata.timestamp });
        fs.writeFileSync(file, Buffer.from(data, 'base64'));
      });
      await client.send('Page.startScreencast', {
        format: 'jpeg',
        quality: 76,
        maxWidth: 780,
        maxHeight: 830,
        everyNthFrame: 1,
      });
    }
    const start = await page.evaluate(() => window.startRecord());
    await play.click();
    if (mode === 'mute')
      await page.evaluate(() => {
        document.querySelector('video').muted = true;
      });
    const middle = page.locator('.tp-object[data-target=middle]'),
      left = page.locator('.tp-object[data-target=left]');
    const movie = page.locator('video').first();
    const time = () => movie.evaluate((e) => e.currentTime);
    const mark = async (name) => {
      trace.push({
        name,
        media: await time(),
        text: await page
          .locator('.tp-layer')
          .textContent()
          .catch(() => null),
      });
    };
    const center = async (el) => {
      const b = await el.boundingBox();
      assert(b);
      return [b.x + b.width / 2, b.y + b.height / 2];
    };
    const wait = (sec) =>
      page.waitForFunction((sec) => document.querySelector('video')?.currentTime >= sec, sec, {
        timeout: 40000,
      });
    await middle.waitFor({ timeout: 38000 });
    await mark('targets');
    if (mode !== 'start') await shot('window');
    if (key !== 'horn' || ['touch', 'retry', 'keyboard', 'pause'].includes(mode)) {
      if (key === 'moving') {
        await wait(13.9);
        await shot('moving');
      }
      if (mode === 'keyboard') {
        await left.focus();
        await page.keyboard.press('Space');
      } else if (mode === 'touch') await left.tap();
      else await left.click({ force: true });
      await mark('left');
    }
    const [x, y] = await center(middle);
    await page.mouse.move(x, y);
    if (mode === 'retry' || mode === 'pause') {
      await page.mouse.down();
      await page.waitForTimeout(230);
      if (mode === 'pause') {
        await page.getByRole('button', { name: '暂停', exact: true }).press('Enter');
        await page.waitForTimeout(350);
        assert(await movie.evaluate((e) => e.paused));
        await page.mouse.up();
        await shot('paused');
        await page.getByRole('button', { name: '继续播放', exact: true }).click();
        await page.mouse.move(x, y);
      } else await page.mouse.up();
      await mark('retry');
      await shot('retry');
    }
    if (mode === 'late') await wait(16.09);
    if (mode !== 'idle') {
      if (mode === 'touch')
        await client.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y, id: 1 }] });
      else if (mode === 'keyboard') {
        await middle.focus();
        await page.keyboard.down('Space');
      } else if (mode === 'alternative') {
        await page.getByText('点按起停', { exact: true }).click();
        await middle.click();
      } else await page.mouse.down();
      await mark('hold');
      await page.waitForTimeout(mode === 'practice' ? 700 : 330);
      await shot('holding');
    }
    await page.waitForFunction((id) => document.querySelector('video')?.currentSrc.endsWith(id), expected, {
      timeout: 6500,
    });
    if (mode === 'keyboard') await page.keyboard.up('Space');
    else if (mode === 'touch')
      await client.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    else await page.mouse.up();
    await page.waitForTimeout(1300);
    await shot('end');
    const events = await page.evaluate(() => window.mediaEvents);
    if (record) {
      await client.send('Page.stopScreencast');
      fs.writeFileSync(
        dir + '/audio.webm',
        Buffer.from(await page.evaluate(() => window.stopRecord()), 'base64'),
      );
      const selected = frames.filter((f) => f.t >= start);
      const list = selected
        .map(
          (f, i) =>
            'file ' + f.file + '\nduration ' + Math.max(0.001, (selected[i + 1]?.t ?? f.t + 0.04) - f.t),
        )
        .join('\n');
      fs.writeFileSync(dir + '/list.txt', list);
      execFileSync(require('ffmpeg-static'), [
        '-loglevel',
        'error',
        '-f',
        'concat',
        '-safe',
        '0',
        '-i',
        dir + '/list.txt',
        '-ss',
        String(selected[0].t - start),
        '-i',
        dir + '/audio.webm',
        '-vf',
        'fps=24,scale=trunc(iw/2)*2:trunc(ih/2)*2',
        '-preset',
        'veryfast',
        '-c:v',
        'libx264',
        '-crf',
        '24',
        '-pix_fmt',
        'yuv420p',
        '-c:a',
        'aac',
        '-movflags',
        '+faststart',
        '-y',
        folder + mode + '.mp4',
      ]);
    }
    const first = events.find((e) => e.tag === 'VIDEO' && e.type === 'playing')?.src;
    const before = events.filter(
      (e) =>
        e.src === first &&
        e.position >= 13 &&
        e.position < 16.998 &&
        ['pause', 'seeking', 'waiting'].includes(e.type),
    );
    assert.equal(errors.length, 0, JSON.stringify(errors));
    if (mode !== 'pause') assert(!before.length, JSON.stringify(before));
    assert((await time()) > 0.1);
    fs.writeFileSync(
      folder + mode + '.json',
      JSON.stringify(
        {
          versionId: receipt.versionId,
          chrome: browser.version(),
          key,
          mode,
          width,
          height,
          result,
          trace,
          events,
          record,
          errors,
        },
        null,
        2,
      ),
    );
    console.log(
      'PASS',
      key,
      mode,
      trace.map((t) => t.media),
    );
  } catch (e) {
    await shot('failure').catch(() => {});
    console.error(
      'FAIL',
      mode,
      e.message.slice(0, 500),
      (await page.locator('body').innerText()).slice(0, 240),
      errors,
    );
    process.exitCode = 1;
  } finally {
    await context.close();
    fs.rmSync(dir, { recursive: true, force: true });
  }
}
async function run() {
  const browser = await chromium.launch({
    channel: 'chrome',
    args: ['--autoplay-policy=no-user-gesture-required'],
  });
  const sizes = {
    start: [768, 1024],
    late: [1024, 768],
    idle: [1440, 900],
    touch: [320, 568],
    keyboard: [768, 1024],
    retry: [1280, 800],
    alternative: [320, 568],
    pause: [768, 1024],
    practice: [768, 1024],
    mute: [844, 390],
    both: [768, 1024],
    move: [390, 844],
  };
  const modes = process.argv.slice(2);
  try {
    for (const mode of modes.length ? modes : Object.keys(sizes))
      await test(
        browser,
        mode === 'both' ? 'dual' : mode === 'move' ? 'moving' : 'horn',
        mode,
        ...sizes[mode],
      );
  } finally {
    await browser.close();
  }
}
run().catch((e) => {
  console.error(e.message);
  process.exitCode = 1;
});
