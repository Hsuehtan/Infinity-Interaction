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
  const home = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'ii-platform-references-')));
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
    await page.screenshot({path:path.join(out, 'references-' + tag + '.jpg'), quality:90});
  };
  try {
    fs.cpSync(path.join(kit, 'examples/story'), work, {recursive:true});
    fs.copyFileSync(path.join(__dirname,'media/tone.wav'),path.join(work,'assets/sound.wav'));
    const project=read();
    project.assets.push({id:'sound',type:'audio',relativePath:'assets/sound.wav'});
    project.assets[1].name=project.assets[2].name='同名图片';
    fs.writeFileSync(path.join(work,'project.json'),JSON.stringify(project));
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
    const saved = () => page.locator('[role="status"]').filter({hasText:'本地已保存'}).first().waitFor();
    await page.goto(launch.url);await saved();
    await button('设定').click();
    for(const [category,assetId] of [['人物','shine'],['道具','dark'],['音色','sound'],['场景','arrival']]){
      await button(category).click();
      await button('新建设定').click();
      const dialog=page.getByRole('dialog');
      await dialog.locator('[name="name"]').fill(category+'参考');
      await dialog.locator('[name="description"]').fill('本地素材复用');
      const select=dialog.locator('select');
      await select.selectOption(assetId);
      if(category==='人物'){
        await select.selectOption('dark');
        await button('设为首选').click();
        await snap('primary');
      }
      await dialog.getByRole('button',{name:'保存',exact:true}).click();
      await dialog.waitFor({state:'hidden'});
      await saved();
    }
    await page.reload();await saved();
    assert.equal(read().references.length,4);
    assert.equal(read().references[0].assetIds[0],'dark');
    await button('故事画布').click();
    await page.locator('.react-flow__node[data-id="A"]').click();
    await button('场景剪辑').click();
    await clip('shot-A').click({button:'right'});
    await page.getByText('抽取首帧图片',{exact:true}).waitFor();
    await snap('menu');
    await page.getByText('抽取尾帧图片',{exact:true}).click();
    await page.getByText('图片已加入素材',{exact:false}).waitFor();
    const frame=read().assets.find(a=>a.metadata?.frameSource);
    assert.equal(frame.metadata.frameSource.sourceTime,14.96);
    await button('故事画布').click();
    await page.locator('.react-flow__node[data-id="E"]').click();
    await button('素材库').click();
    const card=page.locator('.media-card').filter({has:page.getByRole('heading',{name:frame.name,exact:true})});
    await card.locator('summary').first().click();
    await card.scrollIntoViewIfNeeded();
    await snap('source');
    await card.getByRole('button',{name:'添加到当前场景'}).click();
    await saved();
    await page.reload();await saved();
    assert.ok(run('--check').uses[frame.id].some(u=>u.nodeId==='E'));
    assert.ok(run('--check').playable);
    assert.deepEqual(errors,[]);
    console.log(JSON.stringify({browser:browser.version(),references:read().references,frame,uses:run('--check').uses[frame.id],errors}));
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

