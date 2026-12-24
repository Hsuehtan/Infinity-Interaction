// Run against the desktop kit (KIT) or this checkout. Artifacts go to OUT when set.
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const {execFileSync} = require('node:child_process');
const assert = require('node:assert/strict');
const {chromium} = require('playwright-core');

async function main() {
  const kit = path.resolve(process.env.KIT || path.join(__dirname, '..'));
  const out = process.env.OUT;
  if (out) fs.mkdirSync(out, {recursive:true});
  const home = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'ii-replace-')));
  const work = path.join(home, 'story');
  const file = path.join(work, 'project.json');
  const read = () => JSON.parse(fs.readFileSync(file, 'utf8'));
  const write = data => fs.writeFileSync(file, JSON.stringify(data));
  const run = (...args) => {
    const packaged = fs.existsSync(path.join(kit, 'bin/node'));
    const command = packaged ? path.join(kit, 'open.command') : process.execPath;
    const source = packaged ? [] : [path.join(kit, 'launcher/main.mjs')];
    return JSON.parse(execFileSync(command, [...source, work, ...args], {
      encoding: 'utf8', env: {...process.env, HOME:home, II_LOCAL_PORT:'0'},
    }));
  };
  const timeline = p => p.graph.nodes.find(n => n.id === 'A').data.timeline;
  const clip = p => timeline(p).tracks.flatMap(t => t.clips).find(c => c.id === 'shot-A');
  let browser, page, launch;
  const errors = [];
  const snap = async name => {
    if (out && page) await page.screenshot({path:path.join(out, name + '.jpg'), quality:90});
  };
  try {
    fs.cpSync(path.join(kit,'examples/story'), work, {recursive:true});
    fs.cpSync(path.join(__dirname,'media'), path.join(work,'assets'), {recursive:true});
    const data = read();
    data.assets.push(
      {id:'short', type:'video', relativePath:'assets/short.mp4'},
      {id:'full', type:'video', relativePath:'assets/full.mp4'},
    );
    data.notes = {author:'值班员'};
    timeline(data).editorNote = '保留原始裁剪';
    timeline(data).tracks[0].layer = 'foreground';
    Object.assign(clip(data), {
      assetId:'short', sourceStart:0.1, duration:1.6, sourceDuration:1.8,
      custom:{take:2, marks:['一闪', '三闪']},
    });
    timeline(data).duration = 1.6;
    Object.assign(timeline(data).tracks.find(t => t.type === 'interaction').clips[0], {startTime:0.8,duration:0.8});
    write(data);
    const log = {before:clip(read())};
    launch = run();
    assert.ok(launch.playable);
    const url = new URL(launch.url);
    browser = await chromium.launch({
      channel:'chrome',
      args:['--disable-background-networking', '--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1'],
    });
    page = await browser.newPage({viewport:{width:1440,height:900}});
    page.setDefaultTimeout(8500);
    page.on('pageerror', e => errors.push(e.message));
    await page.route('**/*', route => {
      const request = new URL(route.request().url());
      if (request.origin === url.origin && request.pathname.startsWith(url.pathname)) return route.continue();
      errors.push('Unexpected request to ' + request.origin + request.pathname);
      return route.abort();
    });
    const endpoint = new URL('./state', launch.url).href;
    let writes = 0;
    const isSave = request => request.method() === 'POST' && request.url() === endpoint;
    page.on('request', request => { if (isSave(request)) writes++; });
    const saved = () => page.getByRole('status').filter({hasText:'本地已保存'}).first().waitFor();
    const autosave = async edit => {
      const [response] = await Promise.all([page.waitForResponse(r => isSave(r.request())), edit()]);
      assert.equal(response.status(), 200);
      await saved();
    };
    const editor = page.locator('.native-timeline');
    const choice = editor.getByLabel('更换素材', {exact:true});
    const end = editor.getByLabel('源出点', {exact:true});
    const openClip = async () => {
      await saved();
      if (!await editor.isVisible()) {
        await page.locator('.react-flow__node[data-id="A"]').click();
        await page.getByRole('button',{name:'场景剪辑', exact:true}).click();
      }
      await page.locator('[data-node-timeline-clip-id="shot-A"]').click();
      await choice.waitFor();
    };
    await page.goto(launch.url);
    await openClip();
    assert.equal(await choice.inputValue(), 'short');
    assert.equal(Number(await end.inputValue()), 1.7);
    await autosave(() => choice.selectOption('full'));
    log.after = clip(read());
    Object.assign(clip(data), {assetId:'full', sourceDuration:13});
    assert.deepEqual(read(), data, 'Replacement must preserve trim, authored clip name and all Agent extensions');
    await snap('replacement');
    await page.reload();
    await openClip();
    assert.equal(await choice.inputValue(), 'full');
    await autosave(async () => {
      await end.fill('10');
      await end.press('Tab');
    });
    const savedProject = read();
    assert.equal(clip(savedProject).duration, 9.9);
    assert.equal(clip(savedProject).sourceDuration, 13);
    assert.deepEqual(clip(savedProject).custom, log.before.custom);
    const beforeRejection = writes;
    await choice.selectOption('short');
    await editor.getByRole('alert').filter({hasText:'已保留原片'}).waitFor();
    assert.equal(await choice.inputValue(), 'full');
    assert.equal(Number(await end.inputValue()), 10);
    await snap('short');
    // Observe another state poll after the autosave interval.
    await page.waitForResponse(r => r.url() === endpoint && r.request().method() === 'GET');
    assert.equal(writes, beforeRejection);
    assert.deepEqual(read(), savedProject);
    log.shortRejected = clip(savedProject);
    const invalid = structuredClone(savedProject);
    clip(invalid).assetId = 'short';
    write(invalid);
    const check = run('--check');
    assert.equal(check.playable, false);
    assert.ok(check.issues.some(i => i.message.includes('实际时长')));
    log.diskDiagnostic = check.issues;
    assert.deepEqual(errors, []);
    if (out) fs.writeFileSync(path.join(out, 'replacement.json'), JSON.stringify(log, null, 2));
    console.log('1.8 -> 13, retained trim and extensions, rejected short replacement and detected invalid disk edit');
  } catch (error) {
    await snap('replacement-failure');
    if (page) console.error((await page.locator('body').innerText()).slice(-500), errors);
    throw error;
  } finally {
    await browser?.close();
    if (launch) run('--stop');
    fs.rmSync(home, {recursive:true,force:true});
  }
}

main().catch(e => { console.error(e); process.exitCode = 1; });
