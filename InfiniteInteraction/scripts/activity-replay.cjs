// Local frozen playback test. Use NODE_PATH for playwright-core. No external requests.
const { chromium } = require('playwright-core'),
  { unzipSync, strFromU8 } = require('fflate'),
  fs = require('node:fs'),
  assert = require('node:assert/strict');
const dir = '../tasks/requirements/REQ-027-interactive-clips/evidence';
const folders = {
  clues: 'IC22',
  poster: 'IC22',
  horn: 'IC12',
  wpsA: 'IC03',
  artA: 'IC03',
  wps: 'IC15',
  art: 'IC16',
  bridge: 'IC18',
  meal: 'IC19',
  peace: 'IC21',
};
const read = (f) => fs.readFileSync(f);
async function main() {
  const build = await require('esbuild').build({
    stdin: {
      contents: `import React from 'react';import{createRoot}from'react-dom/client';import{NextIntlClientProvider}from'next-intl';import msgs from './messages/zh-CN.json';import Player from './app/p/[versionId]/PublishedPlayer';import{useRuntimeSessionStore as store}from'./app/_features/runtime-session/store';window.snap=()=>store.getState().snapshot;fetch('/snapshot').then(r=>r.json()).then(s=>createRoot(document.querySelector('#root')).render(<NextIntlClientProvider locale="zh-CN" timeZone="Asia/Shanghai" messages={msgs}><Player snapshot={s}/></NextIntlClientProvider>));`,
      resolveDir: process.cwd(),
      loader: 'tsx',
    },
    outfile: 'player.js',
    jsx: 'automatic',
    bundle: true,
    platform: 'browser',
    write: false,
    tsconfig: 'tsconfig.json',
    define: { 'process.env.NODE_ENV': '"production"' },
  });
  const css = await require('postcss')([
    require('tailwindcss')({ ...require('../tailwind.config.js'), content: ['app/**/*.{ts,tsx}'] }),
  ]).process(read('app/globals.css').toString(), { from: 'app/globals.css' });
  const styles = [
    'app/infinite/workbench.css',
    'app/infinite/workshop.css',
    'app/_components/ui/theme.css',
    'app/_components/ui/editor.css',
    'app/infinite/workshop-wall.css',
  ]
    .map((f) => read(f).toString())
    .join('\n');
  const browser = await chromium.launch({ channel: 'chrome' });
  async function run(test) {
    const [key, mode] = test.split('-');
    const folder = dir + '/' + folders[key] + '/' + key;
    const files = unzipSync(read(folder + '/project.backup.zip')),
      receipt = JSON.parse(read(folder + '/receipt.json'));
    let snapshot = read(folder + '/snapshot.json');
    const manifest = JSON.parse(strFromU8(files['project.infinite-interaction.json']));
    if (mode === 'tail') {
      const media = manifest.assets.find((a) => a.name.startsWith('MEET-') && a.path.endsWith('.mp4'));
      files[media.path] = require('node:child_process').execFileSync(
        require('ffmpeg-static'),
        [
          '-loglevel',
          'error',
          '-i',
          'pipe:0',
          '-vf',
          'tpad=stop_mode=clone:stop_duration=0.25',
          '-c:v',
          'libx264',
          '-preset',
          'veryfast',
          '-c:a',
          'copy',
          '-movflags',
          'frag_keyframe+empty_moov',
          '-f',
          'mp4',
          'pipe:1',
        ],
        { input: files[media.path], maxBuffer: 32000000 },
      );
    }
    const portrait = manifest.metadata.ratio === '9:16';
    const [width, height] =
      mode === 'mini'
        ? [320, 568]
        : portrait
          ? [390, 844]
          : mode === 'desktop'
            ? [1440, 900]
            : mode === 'mobile'
              ? [844, 390]
              : [1024, 768];
    const touch = !['desktop', 'keyboard'].includes(mode);
    const ctx = await browser.newContext({
      viewport: { width, height },
      hasTouch: touch,
      isMobile: touch,
      deviceScaleFactor: 1,
    });
    const page = await ctx.newPage(),
      errors = [],
      trace = [];
    if (mode === 'exit') {
      // Standalone synthetic variant, separate from frozen acceptance.
      const doc = JSON.parse(snapshot);

      for (const node of doc.graph.nodes) {
        const current = node.data.timeline?.tracks.flatMap((t) => t.clips).find((t) => t.activity);
        if (!current) continue;
        current.activity.escape = { id: 'quiet', name: '安静离开' };
        doc.graph.edges.push({
          id: 'quiet' + node.id,
          source: node.id,
          sourceHandle: 'activity:' + current.id + ':quiet',
          target: doc.graph.nodes.find((n) => n.type === 'end').id,
        });
      }
      snapshot = Buffer.from(JSON.stringify(doc));
    }
    const resources = new Map([
      [
        '/',
        [
          Buffer.from(
            '<!doctype html><html class="dark" lang="zh-CN"><meta charset=utf-8><meta name="viewport" content="width=device-width,initial-scale=1"><link rel=stylesheet href="/style"><div id=root></div><script src="/app"></script></html>',
          ),
          'text/html',
        ],
      ],
      ['/snapshot', [snapshot, 'application/json']],
      ['/app', [Buffer.from(build.outputFiles[0].contents), 'text/javascript']],
      ['/style', [Buffer.from(css.css + styles + build.outputFiles[1].text), 'text/css']],
    ]);
    for (const a of manifest.assets)
      resources.set('/api/published/' + receipt.versionId + '/assets/' + a.id, [
        Buffer.from(files[a.path]),
        a.metadata.mime,
      ]);
    page.on('pageerror', (e) => errors.push(e.message));
    page.setDefaultTimeout(23000);
    await page.route('**/*', async (route) => {
      const item = resources.get(new URL(route.request().url()).pathname);
      if (!item) return route.fulfill({ status: 404, body: '' });
      const [body, contentType] = item,
        range = route
          .request()
          .headers()
          .range?.match(/^bytes=(\d+)-(\d*)$/);
      if (!range) return route.fulfill({ body, contentType });
      const a = +range[1],
        b = range[2] ? +range[2] : body.length - 1;
      return route.fulfill({
        status: 206,
        body: body.subarray(a, b + 1),
        contentType,
        headers: { 'accept-ranges': 'bytes', 'content-range': 'bytes ' + a + '-' + b + '/' + body.length },
      });
    });
    await page.addInitScript(() => {
      const times = [];
      window.timing = times;
      document.addEventListener(
        'click',
        (e) => {
          const target = e.target.closest?.('button');
          if (!target) return;
          const start = performance.now();
          const kind = target.closest('.ic-stage')
            ? 'activity'
            : target.hasAttribute('data-qte-input')
              ? 'qte'
              : 'navigation';
          const row = { kind, ms: Math.round(start) };
          times.push(row);
          requestAnimationFrame(() =>
            requestAnimationFrame(() => {
              row.twoFramesMs = Math.round(performance.now() - start);
            }),
          );
        },
        true,
      );
    });
    const start = Date.now();
    const record = async (action) =>
      trace.push(
        await page.evaluate(
          ([action, ms]) => {
            const s = window.snap(),
              a = s?.activity;
            return {
              action,
              ms,
              scene: s?.currentNodeId,
              time: s?.timelineTime,
              fields: Object.keys(a?.values ?? {}),
              feedback: a?.feedback,
              exit: s?.lastActivityExit,
              history: s?.history.length,
              score: s?.achievements?.values,
              rate: document.querySelector('video')?.playbackRate,
            };
          },
          [action, Date.now() - start],
        ),
      );
    const press = async (name) => {
      const b = page.getByRole('button', { name, exact: true });
      if (mode === 'keyboard') {
        await b.focus();
        await b.press('Enter');
      } else await (touch ? b.tap() : b.click());
      await page.waitForTimeout(100);
      await record(name);
    };
    const shot = async (id) =>
      page.screenshot({ path: folder + '/' + test + '-' + id + '.jpg', quality: 83 });
    const scene = async (id) => page.waitForFunction((id) => window.snap()?.currentNodeId === id, id);
    const submit = async () => {
      const el = page.locator('.ic-submit');
      await press(await el.innerText());
    };
    try {
      await page.goto('http://127.0.0.1/');
      await press('开始体验');
      await shot('start');
      if(test==='clues'||test==='poster'){
        await page.locator('.ic-stage').waitFor();
        await page.evaluate(async()=>Promise.all([...document.images].map(image=>image.decode())));
        const mask=await page.addStyleTag({content:'.ic-stage button,.ic-stage strong,.ic-stage label,.ic-stage footer span{color:transparent!important;text-shadow:none!important}.ic-step .ic-target-label{visibility:hidden}'});
        await shot('blind');
        await mask.evaluate(el=>el.remove());
      }
      if (['mute', 'full'].includes(mode))
        await page.evaluate(() => {
          const mute = () =>
            document.querySelectorAll('video,audio').forEach((el) => {
              el.muted = true;
            });
          mute();
          new MutationObserver(mute).observe(document.body, { childList: true, subtree: true });
        });
      if (mode === 'exit') {
        await page.locator('.ic-submit').waitFor();
        if (key === 'horn') await press('试听');
        if (key === 'wps') await page.locator('.ic-stage input').first().fill('未提交');
        if (key === 'bridge') {
          const coin = page.getByRole('button', { name: '硬币 · 0', exact: true });
          if (!(await coin.count())) {
            const input = page.locator('input[type=number]');
            await input.fill('4');
            await input.press('Enter');
            await press('平放纸面');
            await submit();
          }
          const box = await coin.boundingBox();
          await page.mouse.move(box.x + 5, box.y + 5);
          await page.mouse.down();
          await page.mouse.move(box.x + 30, box.y + 30);
        }
        await page.evaluate(() => {
          document.querySelector('.ic-submit').click();
          const exit = document.querySelector('.ic-exit');
          exit.click();
          exit.click();
        });
        await page.waitForTimeout(200);
        await record('同时提交与退出');
        assert.equal(trace.at(-1).exit, 'quiet');
        assert.equal(await page.locator('.ic-preview audio').count(), 0);
        assert.equal(trace.at(-1).history, key === 'bridge' ? 3 : 2);
      } else if (key === 'horn') {
        await press('接通');
        if (mode === 'slow') await page.waitForTimeout(30000);
        if (mode === 'error') {
          await press('试听');
          await page.locator('.ic-preview audio').dispatchEvent('error');
          await press('加载失败，重试');
          await page.locator('.ic-preview audio').waitFor();
          await page.evaluate(() => {
            Object.defineProperty(document, 'hidden', { value: true, configurable: true });
            document.dispatchEvent(new Event('visibilitychange'));
          });
          assert(await page.locator('.ic-preview audio').evaluate((el) => el.paused));
          await page.evaluate(() => {
            delete document.hidden;
            document.dispatchEvent(new Event('visibilitychange'));
          });
          await press('关闭');
          assert.equal(await page.locator('.ic-preview audio').count(), 0);
        }
        for (const name of mode === 'photo'
          ? ['翻看照片']
          : mode === 'sound'
            ? ['试听']
            : mode === 'reverse'
              ? ['试听', '翻看照片']
              : ['翻看照片', '翻看照片', '试听']) {
          await press(name);
          if (mode === 'keyboard') {
            await page.keyboard.press('Escape');
            await page.waitForTimeout(100);
            assert.equal(await page.evaluate(() => document.activeElement.getAttribute('aria-label')), name);
          } else await press('关闭');
        }
        if (mode === 'cancel') {
          await press('放弃调查');
          await scene('LATE');
          await record('取消');
          await shot('result');
          console.log('PASS', test);
          return;
        }
        await press('接通');
        await scene('meet');
        if (!['mini', 'tail'].includes(mode)) {
          if (touch) await page.touchscreen.tap(width / 2, height / 2);
          await page.locator('[data-qte-input]').waitFor();
          await shot('window');
          if (touch) await page.touchscreen.tap(width * 0.2, height / 2);
          await record('有效操作前');
          if (touch) await page.locator('[data-qte-input]').tap();
          else await page.locator('[data-qte-input]').press('Enter');
          await scene('YES');
        } else await scene('LATE');
        await page.waitForTimeout(700);
        await record('判定');
        assert.equal(trace.at(-1).score.heard, ['mini', 'tail'].includes(mode) ? 0 : 1);
      } else if (key === 'clues') {
        await press('地点');
        assert(await page.evaluate(() => window.snap().activity.rejected));
        for (const n of ['日期', '时间', '撤销', '时间', '地点', '签发更正']) await press(n);
        await scene('end');
      } else if (key === 'poster') {
        await press('砖红');
        await page.locator('.ic-stage input').fill('风铃铺');
        await press('挂招牌');
        await scene('open');
        await page.getByText('风铃铺', { exact: false }).waitFor();
      } else if (key === 'wpsA') {
        await page.touchscreen.tap(width * 0.85, height * 0.23);
        await scene('edit-start');
        await record('点空白');
        for (const n of ['改日期', '改时间', '改地点', '新稿']) await press(n);
        await scene('new');
      } else if (key === 'artA') {
        await page.touchscreen.tap(width * 0.1, height * 0.8);
        await scene('sky');
        await record('点空白');
        if (mode === 'left') {
          await press('杏子橙');
          await press('左画框');
          await scene('left1');
        } else {
          await press('晴空蓝');
          await press('右画框');
          await scene('right0');
        }
      } else if (key === 'wps') {
        if (mode === 'restart') {
          const field = page.locator('.ic-stage input').first();
          await field.fill('临时内容');
          await press('重播');
          await field.waitFor();
          assert.equal(await field.inputValue(), '');
          assert.deepEqual(await page.evaluate(() => window.snap().activity.values), {});
        }
        const marker = '<em>华东 交接</em>';
        const filename =
          mode === 'ime' ? marker.padEnd(48, '测') : mode === 'desktop' ? '培训室安排' : '六月交接通知';
        if (mode === 'ime') {
          const file = page.locator('.ic-stage input').last();
          await file.focus();
          await page.evaluate(() => {
            window.compositions = [];
            for (const kind of ['compositionstart', 'compositionupdate', 'compositionend']) {
              document.addEventListener(kind, (e) => window.compositions.push([kind, e.isTrusted]));
            }
          });
          const cdp = await ctx.newCDPSession(page);
          await cdp.send('Input.imeSetComposition', { text: '交接', selectionStart: 2, selectionEnd: 2 });
          await page.keyboard.press('Enter');
          assert(await file.evaluate((el) => el === document.activeElement));
          await cdp.send('Input.insertText', { text: '交接' });
          await page.keyboard.press('Space');
          assert.equal(await file.inputValue(), '交接 ');
          const events = await page.evaluate(() => window.compositions);
          console.log(events);
          for (const name of ['compositionstart', 'compositionupdate', 'compositionend'])
            assert(events.some(([n, trust]) => n === name && (trust || name === 'compositionend')));
          await record('中文组合输入、回车、空格');
          trace.at(-1).composition = events;
          await scene('edit');
          await file.fill(filename + '测');
          await file.press('Enter');
          await page.locator('[aria-invalid=true]').waitFor();
          await record('49 字拒绝');
        }
        if (mode === 'retry') {
          await press('覆盖原件');
          await scene('cover');
          await scene('edit');
          await press('保存新稿');
          assert(await page.evaluate(() => window.snap().activity.rejected));
          await record('空白拒绝');
        }
        if (mode === 'desktop') {
          const first = page.locator('.ic-stage input').first();
          await first.fill('测'.repeat(200));
          await first.dispatchEvent('keydown', { key: 'Enter', isComposing: true });
          assert(await first.evaluate((el) => document.activeElement === el));
          await first.press('Tab');
          assert(
            await page
              .locator('.ic-stage input')
              .nth(1)
              .evaluate((el) => document.activeElement === el),
          );
          await page.locator('[aria-invalid=true]').waitFor();
          await press('还原');
          assert.equal(await first.inputValue(), '');
        }
        for (const i of mode === 'desktop' ? [2, 0, 1, 3] : [0, 1, 2, 3]) {
          const box = page.locator('.ic-stage input').nth(i);
          await box.fill(['6月13日', '下午两点', '二楼培训室', filename][i]);
          await box.press('Enter');
        }
        if (mode === 'retry') {
          const file = page.locator('.ic-stage input').last();
          await file.fill('安全例会通知_0606.docx');
          await file.press('Enter');
          await press('保存新稿');
          assert(await page.evaluate(() => window.snap().activity.rejected));
          await file.fill(filename);
          await file.press('Enter');
        }
        await press('保存新稿');
        await scene('files');
        if (mode !== 'desktop') {
          await press('六月六日原件');
          await submit();
          await scene('wrong');
          await submit();
          await press('重做');
        }
        await press('我的新稿');
        await submit();
        await scene('new');
        assert(await page.getByText(filename, { exact: false }).isVisible());
        if (mode === 'ime') {
          assert.equal(await page.locator('output em').count(), 0);
          await record('48 字纯文本回显');
          assert(!JSON.stringify(trace).includes(marker));
          assert(!snapshot.toString().includes(marker));
          assert(!JSON.stringify(manifest).includes(marker));
          await page.reload();
          await press('开始体验');
          await scene('edit');
          assert.equal(await page.locator('.ic-stage input').last().inputValue(), '');
          assert.deepEqual(await page.evaluate(() => window.snap().records ?? {}), {});
          await record('刷新后第二局无记录');
        }
      } else if (key === 'art') {
        for (const n of ['晴空蓝', '砖红', '蜂蜜金', '保存初稿', '深靛蓝', '蜜桃粉', '并排']) await press(n);
        await shot('compare');
        await press('原位');
        const slider = page.locator('input[type=range]');
        await slider.press('End');
        await slider.press('Home');
        await press('切换原稿');
        await press('切换原稿');
        await press('挂上展墙');
        await press(mode === 'desktop' ? '初稿' : '改稿');
        await submit();
        await press('点画面标记');
        await press(mode === 'desktop' ? '口述' : '写展签');
        if (mode !== 'desktop') {
          const box = page.locator('.ic-stage input');
          await box.fill('街灯照在橱窗上');
          await box.press('Enter');
        }
        await submit();
        await scene(mode === 'desktop' ? 'firstresult' : 'secondresult');
        if (mode === 'mark') {
          const original = await page.evaluate(() => window.snap().records.secondtag.values.mark);
          await page.setViewportSize({ width: 844, height: 390 });
          await page.waitForTimeout(100);
          assert.deepEqual(await page.evaluate(() => window.snap().records.secondtag.values.mark), original);
          await press('重选展品');
          await submit();
          await page.locator('.ic-mark .ic-point').waitFor();
          assert(
            await page.locator('.ic-mark').evaluate((el, p) => {
              const s = el.querySelector('.ic-point').style;
              return (
                Math.abs(parseFloat(s.left) / 100 - p.x) < 0.001 &&
                Math.abs(parseFloat(s.top) / 100 - p.y) < 0.001
              );
            }, original),
          );
        }
        if (mode === 'retry') {
          await page.waitForTimeout(30000);
          await press('重选展品');
          await scene('wall');
          await press('重做');
          await press('初稿');
          await submit();
          await press('点画面标记');
          await press('口述');
          await submit();
          await scene('firstresult');
        }
      } else if (key === 'bridge') {
        for (const [i, n] of (mode === 'desktop' ? [5, 2] : [2, 5]).entries()) {
          const box = page.locator('input[type=number]');
          await box.fill('4');
          await box.press('Enter');
          if (!i) await press(n === 2 ? '平放纸面' : '手风琴折法');
          await submit();
          if (mode === 'rotate') {
            await page.setViewportSize({ width: 390, height: 844 });
            await page.setViewportSize({ width: 844, height: 390 });
          }
          if (mode === 'cancel') {
            const coin = page.getByRole('button', { name: '硬币 · 0', exact: true });
            const r = await coin.boundingBox();
            await page.mouse.move(r.x + r.width / 2, r.y + r.height / 2);
            await page.mouse.down();
            await coin.dispatchEvent('pointercancel', { pointerId: 1 });
            await page.mouse.move(300, 200);
            await page.mouse.up();
            await coin.waitFor();
            await record('取消拖动');
          }
          if (mode === 'desktop') {
            const coin = page.getByRole('button', { name: '硬币 · 0', exact: true });
            await coin.dragTo(page.locator('.ic-stage'), { targetPosition: { x: 5, y: 5 } });
            await coin.waitFor();
            await coin.dragTo(page.getByRole('button', { name: '放到这里', exact: true }));
            await page.getByRole('button', { name: '硬币 · 1', exact: true }).waitFor();
            await page
              .getByRole('button', { name: '硬币 · 1', exact: true })
              .dispatchEvent('pointerup', { pointerId: 1 });
            assert.equal(await page.evaluate(() => window.snap().activity.values.coin), 1);
            await record('拖出后重新放入，重复松手');
          }
          for (let j = mode === 'desktop' ? 1 : 0; j <= n; j++) {
            await press('硬币 · ' + j);
            await press('放到这里');
            const motion = page.locator('video.ic-layer');
            await motion.waitFor();
            await page.waitForFunction(() => document.querySelector('video.ic-layer')?.currentTime > 0);
            await record('受力短片 ' + (j + 1));
            if (mode === 'mobile' && j === 0) await motion.dispatchEvent('error');
            if (mode === 'rotate' || (mode === 'mobile' && j === 0)) {
              await motion.waitFor({ state: 'detached' });
              assert(
                await page
                  .locator('img.ic-layer')
                  .last()
                  .evaluate((el) => el.complete && el.naturalWidth > 0),
              );
            }
          }
          if (mode === 'rotate') {
            await press('重看滑落');
            await press('关闭');
            await box.fill(String(n + 1));
            await box.press('Enter');
            await submit();
            assert(await page.evaluate(() => window.snap().activity.rejected));
            assert.equal(await page.evaluate(() => window.snap().activity.values.coin), n + 1);
          }
          await box.fill(String(n));
          await box.press('Enter');
          await submit();
        }
        for (const n of ['0 枚', '1 枚', '2 枚']) await press(n);
        await shot('compare');
        await submit();
        await scene('end');
      } else if (key === 'meal') {
        for (const n of ['mini', 'full'].includes(mode)
          ? ['一满勺', '已经饱了', '吃饱停筷']
          : ['半勺', '还有点饿', '又添半勺']) {
          await press(n);
          await submit();
        }
        await page.locator('output').first().waitFor();
        if (mode === 'slow') await page.waitForTimeout(30000);
        await record('小票');
        await shot('receipt');
        await submit();
        await scene('end');
      } else if (key === 'peace') {
        if (mode === 'slow') {
          await page.locator('.ic-submit').waitFor();
          await page.waitForTimeout(30000);
        }
        if (!['mini', 'slow'].includes(mode)) {
          await press(mode === 'hug' ? '愿意拥抱' : mode === 'wave' ? '挥手' : '先走近一点');
          await submit();
          if (!['hug', 'wave'].includes(mode)) {
            await press('等一下，我改主意了');
            await submit();
            await scene('change');
            await page.waitForTimeout(800);
          }
        }
        if (['hug', 'wave', 'help'].includes(mode)) {
          await press('做小禾的同伴');
          await press(mode === 'wave' ? '陪你走开吗' : '要去找老师吗');
          await submit();
          await press(mode === 'wave' ? '一起走开' : mode === 'help' ? '一起找老师' : '在这里待一会儿');
          await submit();
          await page.locator('.ic-submit').waitFor();
          await shot('response');
          await page.locator('.ic-submit').tap();
        } else await page.locator('.ic-exit').tap();
        await scene('end');
        await record('平静结束');
      }
      await shot('result');
      assert.deepEqual(errors, []);
      console.log('PASS', test);
    } catch (e) {
      await record('failure');
      errors.push(e.message.slice(0, 500));
      console.error('FAIL', test, errors, trace.at(-1));
      await shot('failure');
      process.exitCode = 1;
    } finally {
      fs.writeFileSync(
        folder + '/' + test + '.json',
        JSON.stringify(
          {
            projectId: receipt.projectId,
            ...(['exit', 'tail'].includes(mode)
              ? { synthetic: true, baseVersion: receipt.versionId }
              : { version: receipt.versionId }),
            revision: receipt.revision,
            chrome: browser.version(),
            timing: await page.evaluate(() => window.timing),
            width,
            height,
            touch,
            trace,
            errors,
          },
          null,
          2,
        ),
      );
      await ctx.close();
    }
  }
  try {
    const tests = process.argv.slice(2);
    for (let i = 0; i < tests.length; i += 3) await Promise.all(tests.slice(i, i + 3).map(run));
  } finally {
    await browser.close();
  }
}
main().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
