// Run only against local synthetic AP15 accounts and a new, blank browser profile.
const { chromium } = require('playwright-core');
const fs = require('node:fs'),
  assert = require('node:assert/strict');
const source = '../tasks/requirements/REQ-029-advanced-play/evidence/AP15/';
const out=process.env.II_V2_REGRESSION?'../tasks/requirements/REQ-027-interactive-clips/evidence/v2/legacy-save/':source;
fs.mkdirSync(out,{recursive:true});
const receipt = JSON.parse(fs.readFileSync(source + 'receipt.json', 'utf8'));
const url = 'http://127.0.0.1:3100/p/';
const marker = 'NOT_STORED_29';
const trace = [];
async function main() {
  const browser = await chromium.launch({ channel: 'chrome' });
  const context = await browser.newContext({
    viewport: { width: 1440, height: 900 },
    recordVideo: { dir: '/private/tmp/req29-gallery', size: { width: 1024, height: 640 } },
  });
  let page;
  const errors = [];
  const privacy = { requests: 0, consoleMessages: 0, rawInputMatches: 0 };
  const scan = (value) => {
    if (value.includes(marker)) privacy.rawInputMatches++;
  };
  const create = async (version = receipt.versionId) => {
    const p = await context.newPage();
    p.setDefaultTimeout(10000);
    p.on('request', (request) => {
      privacy.requests++;
      scan(request.url());
      scan(request.postData() ?? '');
    });
    p.on('console', (message) => {
      privacy.consoleMessages++;
      scan(message.text());
    });
    p.on('pageerror', (e) => {
      console.log('page error', e.message.slice(0, 200));
      errors.push(e.message);
    });
    await p.goto(url + version, { timeout: 90000 });
    return p;
  };
  const button = (name) => page.getByRole('button', { name, exact: true });
  const click = async (name) => {
    await button(name).click();
    trace.push({ action: name, time: Date.now() });
  };
  const shot = async (name) => {
    await page.waitForTimeout(200);
    await page.screenshot({ path: out + name + '.jpg', quality: 84 });
  };
  const rows = async () =>
    page.evaluate(async () => {
      const db = await new Promise((resolve) => {
        const q = indexedDB.open('ii-player-progress');
        q.onsuccess = () => resolve(q.result);
      });
      try {
        return await new Promise((resolve) => {
          const req = db.transaction('saves').objectStore('saves').getAll();
          req.onsuccess = () => resolve(req.result);
        });
      } finally {
        db.close();
      }
    });
  const saved = async (sequence, inspect = () => true) => {
    for (let i = 0; i < 80; i++) {
      const r = await rows();
      assert(!JSON.stringify(r).includes(marker), 'unredacted free text');
      const row = r.find(
        (r) => r.sequence === sequence && r.current && inspect(JSON.parse(r.current.bytes).point),
      );
      if (row) {
        const { point } = JSON.parse(row.current.bytes);
        trace.push({ sequence, point, time: Date.now() });
        return point;
      }
      await page.waitForTimeout(80);
    }
    throw Error('no stored result for ' + sequence);
  };
  const paint = async () => {
    for (const name of ['晴空蓝', '砖红', '蜂蜜金', '挂上展墙']) await click(name);
  };
  const confirm = async (name, ok = true) => {
    page.once('dialog', async (d) => {
      if (ok) await d.accept();
      else await d.dismiss();
    });
    await click(name);
  };
  const damage = async (both = false) => {
    await page.evaluate(async (both) => {
      const db = await new Promise((resolve) => {
        const q = indexedDB.open('ii-player-progress');
        q.onsuccess = () => resolve(q.result);
      });
      await new Promise((resolve, reject) => {
        const tx = db.transaction('saves', 'readwrite'),
          q = tx.objectStore('saves').openCursor();
        q.onsuccess = () => {
          const cursor = q.result;
          if (!cursor) return;
          const row = cursor.value;
          if (row.sequence >= 2) {
            row.current.checksum = 'broken';
            if (both) row.backup.checksum = 'broken';
            cursor.update(row);
          }
          cursor.continue();
        };
        tx.oncomplete = resolve;
        tx.onabort = reject;
      });
      db.close();
    }, both);
    await page.reload();
  };
  try {
    page = await create();
    await click('仅本次游玩');
    await paint();
    await button('天空与屋顶').waitFor();
    assert.equal((await rows()).length, 0);
    await page.reload();
    await button('在此设备记住进度').waitFor();
    await shot('start');
    await click('在此设备记住进度');
    await saved(1);
    await shot('palette');
    await paint();
    const reached = await saved(2);
    assert.equal(reached.achievements.values.gallery, 1);
    assert.equal(reached.kind, 'transition');
    await click('天空与屋顶');
    await click('关闭');
    await shot('half');
    await page.close();
    page = await create();
    await button('继续游戏').waitFor();
    await shot('continue');
    await click('继续游戏');
    assert.equal(await button('天空与屋顶').getAttribute('aria-pressed'), 'false');
    for (const name of ['晴空蓝', '砖红', '蜂蜜金']) await page.getByAltText(name).waitFor();
    await shot('restored');
    const stale = await create();
    await stale.getByRole('button', { name: '继续游戏', exact: true }).click();
    await click('回看配色');
    await saved(3);
    await click('重做');
    await paint();
    const redo = await saved(4);
    assert.equal(redo.achievements.values.gallery, 1);
    assert.equal(redo.records.first.count, 2);
    for (const name of ['天空与屋顶', '关闭', '橱窗的光', '关闭']) await click(name);
    await page.locator('.ic-stage input').fill(marker);
    await page.locator('.ic-stage input').press('Enter');
    await click('完成参观');
    const done = await saved(5);
    assert.equal(done.kind, 'completed');
    assert.equal(done.achievements.values.gallery, 1);
    await page.reload();
    await button('回看结局').waitFor();
    await shot('completed');
    await confirm('重新开始', false);
    assert.equal((await rows())[0].sequence, 5);
    await click('回看结局');
    await page.locator('.native-player').waitFor();
    await page.reload();
    await damage();
    await button('从备份继续').waitFor();
    await shot('backup');
    await damage(true);
    await button('删除进度').waitFor();
    await shot('damaged');
    await confirm('删除进度');
    await button('在此设备记住进度').waitFor();
    const erased = (await rows())[0];
    assert.equal(erased.sequence, 0);
    assert(!erased.backup && !erased.current);
    await stale.getByRole('button', { name: '回看配色', exact: true }).click();
    await stale
      .getByText(/进度已在其他标签页改变/)
      .first()
      .waitFor();
    await stale.screenshot({ path: out + 'conflict.jpg' });
    assert.equal((await rows())[0].sequence, 0);
    await stale.close();
    await click('在此设备记住进度');
    await saved(1);
    await paint();
    await saved(2);
    await page.reload();
    await confirm('重新开始');
    await saved(1);
    await click('本机进度');
    await confirm('删除进度');
    await paint();
    await button('天空与屋顶').waitFor();
    assert.equal((await rows())[0].sequence, 0);
    await page.reload();
    await click('在此设备记住进度');
    await saved(1);
    await page.goto(url + receipt.manualVersionId);
    await click('在此设备记住进度');
    await paint();
    await click('本机进度');
    assert.equal((await rows()).length, 1);
    await shot('manual');
    await confirm('保存进度');
    await saved(1, (p) => p.kind === 'transition');
    assert.equal((await rows()).length, 2);
    await click('返回游戏');
    await page.reload();
    await click('继续游戏');
    await button('天空与屋顶').waitFor();
    await page.goto(url + receipt.versionId);
    await click('继续游戏');
    await button('晴空蓝').waitFor();
    for (const [width, height] of [
      [320, 640],
      [768, 1024],
      [1024, 768],
      [1440, 900],
    ]) {
      await page.setViewportSize({ width, height });
      await shot('palette-' + width);
      const metrics = await button('晴空蓝').boundingBox();
      assert(metrics.width >= 44 && metrics.height >= 44);
      trace.push({ width, height, metrics });
      if (width === 320) {
        await paint();
        await click('天空与屋顶');
        await click('关闭');
        await shot('detail-' + width);
        await click('回看配色');
        await click('重做');
      }
    }
    assert.deepEqual(errors, []);
    assert.equal(privacy.rawInputMatches, 0);
    const video = page.video();
    await page.close();
    await video.saveAs(out + 'progress.webm');
    fs.writeFileSync(
      out + 'browser.json',
      JSON.stringify(
        {
          version: receipt.versionId,
          alt: receipt.manualVersionId,
          chrome: browser.version(),
          trace,
          errors,
          privacy,
        },
        null,
        2,
      ),
    );
    console.log('PASS', trace.length);
  } catch (e) {
    console.log(
      'At',
      trace.at(-1),
      await page
        ?.locator('body')
        .innerText()
        .then((t) => t.slice(0, 500))
        .catch(() => ''),
    );
    await shot('failure').catch(() => {});
    throw e;
  } finally {
    await context.close();
    await browser.close();
  }
}
main().catch((e) => {
  console.error(e.message?.slice(0, 450));
  process.exitCode = 1;
});
