const fs = require('fs'),
  path = require('path'),
  exec = require('child_process').execFileSync,
  assert = require('assert/strict'),
  { chromium } = require('playwright-core');
fs.mkdirSync('.local',{recursive:true});
const root=fs.mkdtempSync(path.resolve('.local/session-'));
const {OUT=root,KIT=path.resolve('.')}=process.env, WORK=path.join(root,'owner');
fs.mkdirSync(OUT,{recursive:true});
fs.cpSync(path.join(KIT,'examples/story'), WORK, {recursive:true});
const run=(dir,...args)=>JSON.parse(exec(process.execPath,[path.join(KIT,'launcher/main.mjs'),dir,...args],{env:{...process.env,HOME:root,II_LOCAL_PORT:'38167'}}));
const button=(page,name)=>page.getByRole('button',{name,exact:true});
const node=(id)=>'.react-flow__node[data-id="'+id+'"]';
const d = path.join(root, 'draft'),
  s = path.join(root, 'studio');
fs.cpSync(path.join(KIT, 'examples/draft'), d, { recursive: true });
fs.cpSync(path.join(KIT, 'examples/story'), s, { recursive: true });
const file = s + '/project.json',
  read = () => JSON.parse(fs.readFileSync(file));
const log = {};
(async () => {
  const b = await chromium.launch({
    channel: 'chrome',
    args: ['--disable-background-networking', '--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1'],
  });
  const app = run(s),
    draft = run(d),
    owner = run(WORK);
  assert.equal(new Set([app, draft, owner].map((x) => new URL(x.url).port)).size, 3);
  assert.equal(new URL(run(s).url).port, new URL(app.url).port);
  log.portReuseAndFallback = true;
  const p = await b.newPage(),
    q = await b.newPage();
  const snap = async (name) => p.screenshot({ path: path.join(OUT, name + '.jpg') });
  for (const page of [p, q]) {
    page.setDefaultTimeout(6000);
    page.on('dialog', (x) => x.accept());
    await page.route('**/*', (r) =>
      r.request().url().startsWith('http://127.0.0.1:') ? r.continue() : r.abort(),
    );
  }
  try {
    await p.goto(draft.url);
    await p.locator(node('A')).waitFor();
    await snap('draft');
    assert(!draft.playable);
    await p.goto(app.url);
    await p.locator(node('A')).waitFor();
    await q.goto(run(s).url);
    await q.locator(node('A')).waitFor();
    for (const page of [p,q]) await page.locator(node('A')).getByRole('button',{name:'编辑场景资料'}).click();
    await p.getByLabel('场景名称').fill('页面一保留的标题');
    await q.getByLabel('场景名称').fill('页面二的标题');
    await button(q,'保存资料').click();
    await q.getByLabel('场景名称').waitFor({state:'hidden'});
    await p.bringToFront();
    await p.locator('.error-banner').waitFor();
    assert.ok(await button(p,'保存资料').isDisabled());
    await snap('conflict');
    const [dl] = await Promise.all([p.waitForEvent('download'), button(p,'导出恢复副本').click()]);
    assert.equal(JSON.parse(fs.readFileSync(await dl.path())).graph.nodes[0].data.title, '页面一保留的标题');
    assert.equal(read().graph.nodes[0].data.title, '页面二的标题');
    await button(p,'重新载入').click();
    await button(p,'放弃修改并载入').click();
    await p.locator('.error-banner').waitFor({state:'hidden'});
    await q.close();
    log.dualPage = 'preserved both';
    const original = fs.readFileSync(file);
    for (const v of ['{', JSON.stringify({ ...read(), schemaVersion: 98 })]) {
      fs.writeFileSync(file, v);
      await p.locator('.error-banner').waitFor();
      await p.locator(node('A')).getByText('页面二的标题',{exact:true}).waitFor();
      const broken=fs.readFileSync(file,'utf8');
      assert.ok(await button(p,'新增场景').isDisabled());
      await p.waitForTimeout(200);
      assert.equal(fs.readFileSync(file,'utf8'),broken);
      await snap(v === '{' ? 'partial' : 'unknown');
      fs.writeFileSync(file, original);
      await p.locator('.error-banner').waitFor({state:'hidden'});
    }
    log.invalidFile = 'blocked and recovered';
    await p.locator(node('B')+' .story-thumb').click();
    await p.locator('[data-node-timeline-clip-id="shot-B"]').click();
    const post = p.waitForResponse(r=>r.request().method()==='POST'&&r.url().endsWith('/state'));
    await p.getByLabel('更换素材',{exact:true}).selectOption('arrival');
    assert.equal((await post).status(),200);
    await button(p,'返回故事画布').click();
    assert.equal(read().graph.nodes[1].data.timeline.tracks[0].clips[0].assetId, 'arrival');
    await snap('replace');
    log.replacement = true;
    const a = s + '/assets/2.png',
      bpath = a + '.old';
    const cover = p.locator(node('B')+' img'),
      url = await cover.getAttribute('src');
    fs.renameSync(a, bpath);
    await p.locator(node('B')).getByText('缺少素材').waitFor();
    await snap('missing');
    fs.copyFileSync(s + '/assets/1.png', a);
    await cover.waitFor();
    assert.notEqual(await cover.getAttribute('src'), url);
    log.sameNameInvalidation = true;
    fs.cpSync('tests/media', s + '/assets', { recursive: true });
    const next = read();
    next.assets[0].relativePath = 'assets/long.mp4';
    next.assets[0].duration = 252;
    next.assets.push({ id: 'tone', type: 'audio', relativePath: 'assets/tone.wav' });
    fs.writeFileSync(file, JSON.stringify(next));
    await button(p,'素材库').click();
    await button(p,'预览 long.mp4').click();
    await p.waitForFunction(() => document.querySelector('[role=dialog] video')?.duration > 240);
    log.seek = await p.locator('[role=dialog] video').evaluate(
      (v) =>
        new Promise((done) => {
          v.onseeked = () => done({ duration: v.duration, position: v.currentTime });
          v.currentTime = 229;
        }),
    );
    assert.equal(log.seek.position, 229);
    log.wav = await p.evaluate(async () => {
      const v = new Audio((await (await fetch('./state')).json()).media.tone.url);
      return new Promise((done) => {
        v.oncanplay = () => done(v.duration);
        v.onerror = () => done(-1);
      });
    });
    assert(log.wav > 0);
    await snap('seek');
    await p.setViewportSize({ width: 390, height: 844 });
    await button(p,'关闭预览').click();
    await button(p,'展开侧栏').click();
    await button(p,'故事画布').click();
    await button(p,'全貌').click();
    await p.waitForTimeout(350);
    await snap('narrow');
    await button(p,'展开侧栏').click();
    await button(p,'试玩').click();
    await button(p,'从头试玩').click();
    const choice=p.locator('dialog.author-preview [data-option="wait"]');
    await choice.waitFor();
    await snap('narrow-player');
    await choice.click();
    await p.locator('.author-ending').getByText('未送达').waitFor({timeout:11000});
    log.narrow = true;
    await p.close();
    run(d, '--stop');
    assert.equal(run(d).digest, draft.digest);
    log.restart = true;
    fs.writeFileSync(OUT + '/sync.json', JSON.stringify(log, null, 2));
    console.log(log);
  } catch (e) {
    if (!p.isClosed()) { await snap('sync-error');console.log((await p.locator('body').innerText()).slice(-270))}
    console.log(log);
    throw e;
  } finally {
    await b.close();
    run(WORK, '--stop');
    run(s, '--stop');
    run(d, '--stop');
  }
})().catch((e) => {
  console.log(e.stack.slice(0, 520));
  process.exitCode = 1;
});
