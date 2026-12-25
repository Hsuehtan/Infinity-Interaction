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
    await page.screenshot({path:path.join(out, 'tracks-' + tag + '.jpg'), quality:90});
  };
  try {
    fs.cpSync(path.join(kit, 'examples/story'), work, {recursive:true});
    const {achievements,hudTrack}=await import('../examples/p1-tracks.mjs');
    const data=read();
    data.achievements=achievements();
    data.graph.nodes[0].data.timeline.tracks.push(hudTrack('A',3),{id:'captions',name:'对白',type:'subtitle',clips:[{id:'cue',type:'subtitle',mediaClipId:'shot-A',text:'渡轮正在呼叫',startTime:12.5,duration:1.5}]});
    fs.writeFileSync(path.join(work,'project.json'),JSON.stringify(data));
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
    const locator=page.getByLabel('定位字幕');
    const subtitle=page.locator('[data-subtitles]').getByText('渡轮正在呼叫', {exact:true});
    await locator.selectOption('0');
    await subtitle.waitFor();
    await snap('subtitle');
    await clip('shot-A').click();
    await number('源出点',15.5);
    await number('源入点',12.5);
    await page.waitForTimeout(550);
    await saved();
    assert.equal(shot('A').sourceStart,12.5);
    await locator.selectOption('0');
    assert.match(await locator.locator('option').nth(1).innerText(),/0.00–1.50/);
    assert.equal(read().graph.nodes[0].data.timeline.tracks.find(t=>t.type==='subtitle').clips[0].startTime,12.5);
    const {project,digest}=run('--check');
    const source=project.graph.nodes[0].data.timeline.tracks.flatMap(t=>t.clips).find(c=>c.id==='shot-A');
    source.playbackRate=1.25;
    delete source.sourceSpan;
    const draft=path.join(home,'retime.json');
    fs.writeFileSync(draft,JSON.stringify(project));
    assert.equal(run('--save',digest,draft).playable,true);
    await page.waitForFunction(()=>document.querySelector('select[aria-label="定位字幕"] option:nth-child(2)')?.innerText.includes('0.00–1.20'));
    await locator.selectOption('0');
    await saved();
    await snap('speed');
    await preview();
    await player.locator('[data-subtitles]').getByText('渡轮正在呼叫').waitFor();
    await snap('preview');
    await page.keyboard.press('Escape');
    await player.waitFor({state:'hidden'});
    await button('返回故事画布').click();
    await button('成就').click();
    await page.locator('.achievement-library button').first().click();
    const field=page.locator('.achievement-edit-header input').first();
    await field.fill('巡航进度');
    await page.locator('.achievement-edit-header').getByRole('button',{name:'保存',exact:true}).click();
    await page.waitForFunction(()=>document.querySelector('.achievement-edit-header [role=status]')?.innerText==='已保存');
    assert.equal(read().achievements.definitions[0].name,'巡航进度');
    await page.getByRole('tab',{name:/组件设计/}).click();
    await page.locator('.achievement-library button').first().click();
    await page.locator('.achievement-design-toolbar').waitFor();
    await snap('component');
    await page.locator('.achievement-design-toolbar input[type=file]').setInputFiles({
      name:'徽章.svg',mimeType:'image/svg+xml',
      buffer:Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 90 90"><circle cx="45" cy="45" r="42" fill="#ff7800"/></svg>')
    });
    await page.locator('.achievement-detail svg image').first().waitFor();
    await page.locator('.achievement-edit-header').getByRole('button',{name:'保存',exact:true}).click();
    await page.waitForFunction(()=>document.querySelector('.achievement-edit-header [role=status]')?.innerText==='已保存');
    assert.equal(read().achievements.components[0].layers.at(-1).assetId,read().assets.at(-1).id);
    await snap('svg');
    await page.reload();
    await saved();
    await page.getByRole('tab',{name:/组件设计/}).click();
    await page.locator('.achievement-library button').first().click();
    await page.locator('.achievement-detail svg image').first().waitFor();
    assert.deepEqual(errors,[]);
    console.log(JSON.stringify({browser:browser.version(),subtitle:'12.5–14 → 重裁后0–1.5 → 1.25倍速0–1.2',name:read().achievements.definitions[0].name,errors}));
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

