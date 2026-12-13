// Independent, loopback-only exercise of the exact Python server embedded in offline.zip.
const fs = require('node:fs'),
  os = require('node:os'),
  path = require('node:path'),
  assert = require('node:assert/strict'),
  { execFileSync, spawn } = require('node:child_process'),
  { createHash } = require('node:crypto');
const { offlineLauncher } = require('../server/publishing/offline-launcher.ts');
const { chromium } = require('playwright-core');
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'ii-range-'));
const file = path.join(tmp, 'start.py');
fs.writeFileSync(file, offlineLauncher);
fs.writeFileSync(
  path.join(tmp, 'index.html'),
  '<meta charset="utf-8"><title>播放器定位测试</title><video muted playsinline preload="auto" src="/assets/t.mp4"></video><audio muted preload="auto" src="/assets/t.wav"></audio>',
);
fs.mkdirSync(path.join(tmp, 'assets'));
fs.mkdirSync(path.join(tmp, 'components'));
fs.writeFileSync(path.join(tmp, 'components', 'x'), '{}');
for (const [ext, args] of [
  ['mp4', ['-i', 'testsrc2=size=320x180:rate=24:duration=4', '-c:v', 'libx264']],
  ['wav', ['-i', 'anullsrc=r=22050:cl=mono', '-t', '4']],
]) {
  execFileSync(require('ffmpeg-static'), [
    '-loglevel',
    'error',
    '-f',
    'lavfi',
    ...args,
    path.join(tmp, 'assets', 't.' + ext),
  ]);
}
const server = spawn('python3', [file], {
  cwd: tmp,
  env: { ...process.env, II_NO_OPEN: '1', II_OFFLINE_PORT: '0' },
  stdio: ['ignore', 'pipe', 'pipe'],
});
const report = {
  python: execFileSync('python3', ['--version'], { encoding: 'utf8' }).trim(),
  launcher: createHash('sha256').update(offlineLauncher).digest('hex'),
  ranges: [],
  decoders: [],
};
async function check() {
  const base = await new Promise((ok, no) => {
    server.stdout.once('data', (d) => ok(d.toString().trim()));
    server.once('exit', () => no(Error('server exited')));
  });
  assert(base.startsWith('http://127.0.0.1:'));
  assert.equal((await fetch(base)).status, 200);
  assert.equal((await fetch(base + 'start.py')).status, 404);
  assert.equal((await fetch(base + 'assets/')).status, 404);
  assert.equal(
    (await fetch(base + 'components/x')).headers.get('content-type'),
    'application/json',
  );
  for (const ext of ['mp4', 'wav']) {
    const bytes = fs.readFileSync(path.join(tmp, 'assets', 't.' + ext));
    const size = bytes.length;
    const url = base + 'assets/t.' + ext;
    const head = await fetch(url, { method: 'HEAD' });
    assert.equal(head.status, 200);
    assert.equal(+head.headers.get('content-length'), size);
    assert.equal(head.headers.get('accept-ranges'), 'bytes');
    for (const [range, start, end] of [
      ['', 0, size - 1],
      ['0-0', 0, 0],
      ['100-70000', 100, 70000],
      ['100-', 100, size - 1],
      ['-250', size - 250, size - 1],
      ['101-' + size, 101, size - 1],
      ['2-1'],
      ['-0'],
      [size + '-'],
      ['1-2,4-5'],
      ['-'],
    ]) {
      const r = await fetch(url, { headers: range ? { Range: 'bytes=' + range } : {} });
      const body = Buffer.from(await r.arrayBuffer());
      assert.equal(r.status, !range ? 200 : start === undefined ? 416 : 206);
      if (range)
        assert.equal(
          r.headers.get('content-range'),
          'bytes ' + (start === undefined ? '*' : start + '-' + end) + '/' + size,
        );
      assert.deepEqual(
        body,
        start === undefined ? Buffer.alloc(0) : bytes.subarray(start, end + 1),
      );
      report.ranges.push({ ext, range, status: r.status, length: body.length });
    }
  }
  const browser = await chromium.launch({ channel: 'chrome' });
  try {
    const page = await browser.newPage();
    report.browser = browser.version();
    await page.route('**/*', (r) =>
      r.request().url().startsWith(base) ? r.continue() : r.abort(),
    );
    await page.goto(base);
    await page.waitForFunction(
      () => [...document.querySelectorAll('video,audio')].every((el) => el.readyState >= 2),
      undefined,
      { timeout: 5000 },
    );
    for (const target of [2.5, 0.5, 1]) {
      const result = await page.evaluate(
        (t) =>
          Promise.all(
            [...document.querySelectorAll('video,audio')].map(
              (el) =>
                new Promise((resolve, reject) => {
                  const timer = setTimeout(() => reject(Error('seek timeout')), 2500);
                  el.addEventListener(
                    'seeked',
                    () => {
                      clearTimeout(timer);
                      resolve({ type: el.tagName, time: el.currentTime, paused: el.paused });
                    },
                    { once: true },
                  );
                  el.currentTime = t;
                }),
            ),
          ),
        target,
      );
      assert(
        result.length === 2 && result.every((r) => r.paused && Math.abs(r.time - target) < 0.001),
      );
      report.decoders.push({ target, result });
    }
  } finally {
    await browser.close();
  }
}
check()
  .then(() => {
    fs.writeFileSync(
      '../tasks/requirements/REQ-028-custom-interactions/evidence/sdk/player/range.json',
      JSON.stringify(report, null, 2),
    );
    console.log(report.launcher, report.ranges.length, report.decoders.length);
  })
  .catch((e) => {
    console.error(e);
    process.exitCode = 1;
  })
  .finally(() => server.kill());
