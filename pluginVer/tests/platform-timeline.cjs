// Runs against a temporary copy of the bundled sample, through the real launcher.
// Requires Chrome, playwright-core and a built viewer. OUT enables optional screenshots.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { execFileSync } = require('node:child_process');
const { chromium } = require('playwright-core');

async function main() {
  const kit = path.resolve(process.env.KIT || path.join(__dirname, '..'));
  const home = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'ii-platform-timeline-')));
  const work = path.join(home, 'story');
  const run = (...args) => JSON.parse(execFileSync(process.execPath, [path.join(kit,'launcher/main.mjs'), work, ...args], {
    encoding: 'utf8',
    env: { ...process.env, HOME: home, II_LOCAL_PORT: '0' },
  }));
  const read = () => JSON.parse(fs.readFileSync(path.join(work, 'project.json'), 'utf8'));
  const shot = id => read().graph.nodes.find(n => n.id === id).data.timeline.tracks.flatMap(t => t.clips)
    .find(c => c.id === 'shot-' + id);
  const out = process.env.OUT;
  let browser;
  let page;
  const errors = [];
  const snap = async tag => {
    if (!out || !page) return;
    fs.mkdirSync(out, {recursive:true});
    await page.screenshot({path:path.join(out, 'timeline-' + tag + '.jpg'), quality:90});
  };
  try {
    fs.cpSync(path.join(kit, 'examples/story'), work, {recursive:true});
    const launch = run();
    assert.ok(launch.playable);
    const url = new URL(launch.url);
    browser = await chromium.launch({
      channel:'chrome',
      args:['--disable-background-networking', '--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1'],
    });
    page = await browser.newPage({viewport:{width:1440,height:880}});
    page.setDefaultTimeout(8500);
    page.on('pageerror', error => errors.push(error.message));
    await page.route('**/*', route => {
      const request = new URL(route.request().url());
      if (request.origin === url.origin && request.pathname.startsWith(url.pathname)) return route.continue();
      errors.push('Unexpected request to ' + request.origin + request.pathname);
      return route.abort();
    });
    const button = name => page.getByRole('button', {name,exact:true});
    const clip = id => page.locator('[data-node-timeline-clip-id="' + id + '"]');
    const number = async (label, value) => {
      const field = page.getByLabel(label, {exact:true});
      await field.fill(String(value));
      await field.press('Tab');
    };
    const saved = () => page.locator('[role="status"]').filter({hasText:'本地已保存'}).first().waitFor();
    const preview = () => button('试玩当前场景').click();
    const editor = page.locator('.native-timeline');
    const player = page.locator('dialog.author-preview');
    await page.goto(launch.url);
    await saved();
    await page.locator('.react-flow__node[data-id="A"]').click();
    await button('场景剪辑').click();
    await clip('shot-A').click();
    await number('源出点', 14);
    await editor.getByText('裁剪将截断互动', {exact:false}).waitFor();
    await number('源出点', 15.5);
    await number('源入点', 12.5);
    await saved();
    const video = shot('A');
    assert.equal(video.sourceStart,12.5);
    assert.equal(video.duration,3);
    assert.equal(video.sourceDuration,18);
    assert.equal(video.src,undefined);
    await snap('trim');
    // The editor's inline rehearsal has its own runtime and leaves the draft intact.
    const beforeRehearsal = read();
    await clip('signal').click();
    await button('测试此互动').click();
    await editor.locator('[data-option="light"]').click();
    await editor.locator('.scene-test-summary').getByText('穿雾的光').waitFor();
    await snap('rehearsal');
    await button('返回编辑').click();
    assert.deepEqual(read(),beforeRehearsal);
    await preview();
    for (const [option, ending] of [['light','平安归航'], ['wait','未送达']]) {
      const choice = player.locator('[data-option="' + option + '"]');
      await choice.waitFor();
      assert.ok(await player.locator('video').first().evaluate(v => v.currentTime >= 12.5));
      await snap('choice');
      await choice.click();
      await player.locator('.author-ending').getByText(ending).waitFor();
      await player.locator('img').first().evaluate(image => image.decode());
      await snap('end-' + option);
      if (option === 'light') await player.locator('.ending-actions button').first().click();
    }
    await player.locator('.ending-actions button').last().click();
    await player.waitFor({state:'hidden'});
    await clip('shot-E').click();
    await editor.getByLabel('更换素材',{exact:true}).selectOption('arrival');
    await number('显示时长',4);
    await saved();
    assert.equal(shot('E').assetId,'arrival');
    assert.equal(shot('E').duration,4);
    assert.equal(shot('E').name,'未送达');
    assert.equal(shot('E').src,undefined);
    await snap('replace');
    await preview();
    await player.locator('.author-ending').getByText('未送达').waitFor();
    await player.getByRole('button',{name:/退出试玩/}).click();
    await player.waitFor({state:'hidden'});
    const beforeInsert = read();
    await editor.locator('.ii-editor-asset').filter({hasText:'0.png'}).click();
    await saved();
    assert.ok(read().graph.nodes.find(n => n.id === 'E').data.timeline.tracks
      .some(track => track.clips.some(c => c.assetId === 'dark' && !c.src)));
    await page.locator('.save-summary').getByRole('button', {name:'撤销'}).click();
    await saved();
    assert.deepEqual(read().graph,beforeInsert.graph);
    await button('返回故事画布').click();
    await page.locator('.react-flow__node[data-id="E"]').waitFor();
    await button('试玩').click();
    await button('从头试玩').click();
    await player.locator('[data-option="wait"]').waitFor();
    await page.keyboard.press('Escape');
    await player.waitFor({state:'hidden'});
    assert.ok(run('--check').playable);
    assert.deepEqual(errors,[]);
    console.log(JSON.stringify({browser:browser.version(),routes:['A-B-D','A-C-E'],trim:[12.5,15.5],replace:'E',errors}));
  } catch (error) {
    await snap('failure');
    if(page)console.log((await page.locator('body').innerText()).slice(-550),errors);
    throw error;
  } finally {
    await browser?.close();
    run('--stop');
    fs.rmSync(home, {recursive:true,force:true});
  }
}

main().catch(error => {console.error(error);process.exitCode = 1;});

