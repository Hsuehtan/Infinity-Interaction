// AC-39–42. Import one background only. All interactions and edits go through the workbench.
import { projectArchiveFormat, projectArchiveManifest, projectArchiveVersion } from '../shared/project-archive';
import { strict as assert } from 'node:assert';
import { randomUUID } from 'node:crypto';
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { createRequire } from 'node:module';
import { strToU8, zipSync } from 'fflate';
import { provisionUser } from '../server/auth';
import { database } from '../server/db';
import { commitProjectImport } from '../server/project-import';
import { getProject } from '../server/projects';
import type { ActivityV1 } from '../shared/activity';
const { chromium } = createRequire(import.meta.url)('playwright-core');
const dir = '../tasks/requirements/REQ-027-interactive-clips/evidence/v6/legacy-workbench/';
async function main() {
  mkdirSync(dir, { recursive: true });
  const password = randomUUID(),
    actor = await provisionUser('area-' + randomUUID().slice(0, 10), password);
  const path = 'assets/archive.png',
    assetId = randomUUID(),
    title = '档案室 · 同屏操作';
  const bytes = zipSync({
    [path]: readFileSync('../tasks/requirements/REQ-027-interactive-clips/evidence/v2/source/archive.png'),
    [projectArchiveManifest]: strToU8(
      JSON.stringify({
        format: projectArchiveFormat,
        schemaVersion: projectArchiveVersion,
        title,
        assets: [
          {
            id: assetId,
            type: 'image',
            name: '暗场',
            path,
            relativePath: path,
          },
        ],
        metadata: { ratio: '9:16', language: 'zh-CN' },
        graphData: {
          nodes: [
            {
              id: 'desk',
              type: 'start',
              position: { x: 0, y: 0 },
              data: {
                type: 'start',
                title,
                bodyText: '',
                timeline: {
                  version: 2,
                  duration: 6,
                  tracks: [
                    {
                      id: 'base',
                      type: 'media',
                      mediaRole: 'main',
                      name: '底片',
                      clips: [
                        {
                          id: 'background',
                          type: 'image',
                          enabled: true,
                          assetId,
                          name: '暗场',
                          src: '',
                          fit: 'contain',
                          startTime: 0,
                          duration: 6,
                        },
                      ],
                    },
                  ],
                },
              },
            },
            {
              id: 'exit',
              type: 'end',
              position: { x: 350, y: 0 },
              data: {
                type: 'end',
                title: '离开展馆',
                bodyText: '',
                timeline: {
                  version: 2,
                  duration: 6,
                  tracks: [
                    {
                      id: 'last',
                      type: 'media',
                      mediaRole: 'main',
                      name: '结束',
                      clips: [
                        {
                          id: 'end-frame',
                          type: 'image',
                          enabled: true,
                          assetId,
                          name: '闭馆',
                          src: '',
                          fit: 'contain',
                          startTime: 0,
                          duration: 6,
                        },
                      ],
                    },
                  ],
                },
              },
            },
          ],
          edges: [
            {
              id: 'leave',
              source: 'desk',
              target: 'exit',
              sourceHandle: 'node:default',
            },
          ],
        },
      }),
    ),
  });
  const project = await commitProjectImport(actor, bytes, 'desk.zip', randomUUID());
  const browser = await chromium.launch({ channel: 'chrome' });
  const context = await browser.newContext({
    viewport: { width: 1500, height: 980 },
  });
  const login = await context.newPage();
  const url = 'http://127.0.0.1:3100/?id=' + project.id + '&scene=desk#studio';
  await login.goto(url, { timeout: 60000 });
  await login.locator('[name=username]').fill(actor.username);
  await login.locator('[name=password]').fill(password);
  await login.locator('form button').last().click();
  const editor = await browser.newContext({
    storageState: await (async () => {
      await login.getByRole('button', { name: '交互', exact: true }).first().waitFor();
      return context.storageState();
    })(),
    viewport: { width: 1500, height: 980 },
    recordVideo: { dir: '/tmp/cc-videos', size: { width: 1200, height: 784 } },
  });
  await context.close();
  const page = await editor.newPage();
  page.setDefaultTimeout(7500);
  const button = (name: string) => page.getByRole('button', { name, exact: true }).first();
  const shot = async (name: string) => {
    console.log(name);
    await page.waitForTimeout(220);
    await page.screenshot({ path: dir + name + '.jpg', quality: 86 });
  };
  const current = () => getProject(actor, project.id);
  const clips = (p: typeof project) =>
    p.graph.nodes
      .find((n) => n.id === 'desk')!
      .data.timeline!.tracks.flatMap((t) => t.clips)
      .filter((c) => c.type === 'button');
  const saved = (p: typeof project) => clips(p)[0]?.activity as ActivityV1;
  const history: unknown[] = [];
  let revision = project.revision;
  async function wait(name: string, validate: (p: typeof project) => boolean) {
    for (let i = 0; i < 55; i++) {
      const p = await current();
      if (p.revision > revision && validate(p)) {
        revision = p.revision;
        history.push({ name, revision, clips: clips(p) });
        console.log(name, revision);
        return p;
      }
      await page.waitForTimeout(180);
    }
    throw Error('未收到预期修订 ' + name);
  }
  const panel = page.locator('.ii-editor-inspector');
  const open = async (name: string) =>
    page.locator('.ic-tools').getByRole('button', { name, exact: true }).click();
  const clip = (id: string) => page.locator('[data-node-timeline-clip-id="' + id + '"]').first();
  const menu = async (id: string, name: string) => {
    const frame = await clip(id).boundingBox();
    const playhead = await page.locator('[data-node-timeline-playhead]').first().boundingBox();
    const x =
      playhead && Math.abs(playhead.x + playhead.width / 2 - frame.x - frame.width * 0.23) < 12 ? 0.76 : 0.23;
    await clip(id).click({ button: 'right', position: { x: frame.width * x, y: 15 } });
    if (name === '重命名') await shot('clip-menu');
    await page.getByText(name, { exact: true }).last().click();
  };
  const inspect = async (name: string) => {
    await page.waitForTimeout(200);
    await panel.evaluate((el: HTMLElement) => {
      el.scrollTop = 0;
    });
    const visible = await panel.innerText();
    const all = await panel.textContent();
    history.push({ name, visible, all });
    await shot(name);
    assert.doesNotMatch(
      all,
      /组合对象|添加对象|完成与确认|满足条件自动完成|组合规则|默认出口|限时与播放模式|更多出口与里程碑/,
    );
  };
  const undo = async () => page.locator('.sidebar-save [aria-label=撤销]').click();
  const redo = async () => page.locator('.sidebar-save [aria-label=重做]').click();
  const tools = page.locator('.ic-canvas-tools');
  const setTool = async (name: string, value: string) => {
    const field = tools.getByLabel(name, { exact: true });
    await field.fill(value);
    if (name !== '底色') await field.press('Enter');
  };
  const stage = page.locator('.native-player .ic-basic');
  const play = async () => {
    await button('试玩当前场景').click();
    const start = button('开始试玩');
    await page.locator('.native-player').or(start).first().waitFor();
    if (await start.isVisible()) await start.click();
    await stage.first().waitFor();
  };
  const reopen = async (id: string) => {
    const prior = clips(await current());
    await page.reload();
    await clip(id).click({ position: { x: 25, y: 15 } });
    assert.deepEqual(clips(await current()), prior);
  };
  const scenario = process.argv[2] ?? 'choice';
  try {
    await page.goto(url, { timeout: 60000 });
    await button('交互').click();
    if (scenario === 'choice') {
      await shot('library');
      for (const name of ['限时操作', '长按', '输入', '标记', '拖放']) {
        await open(name);
        await wait(name, (p) => clips(p).length === 1);
        await inspect(name);
        await undo();
        await wait('撤销', (p) => !clips(p).length);
      }
      await open('选择');
      const before = await wait('选择', (p) => !!saved(p));
      await inspect('选择');
      const first = clips(before)[0];
      const id = first.id,
        original = saved(before),
        other = original.targets[0].options![1];
      const alias = page.getByLabel('片段别名', { exact: true });
      await menu(id, '重命名');
      await alias.fill('放弃');
      await alias.press('Escape');
      await alias.waitFor({ state: 'hidden' });
      assert.equal((await current()).revision, revision);
      await menu(id, '重命名');
      await alias.fill('选择一');
      await alias.press('Enter');
      const renamed = await wait('改名', (p) => JSON.stringify(clips(p)[0]).includes('选择一'));
      assert.deepEqual(saved(renamed), original);
      assert.deepEqual(renamed.graph.edges, before.graph.edges);
      assert.equal(clips(renamed)[0].label, first.label);
      assert.match(await clip(id).innerText(), /选择一/);
      await shot('renamed');
      await undo();
      await wait('撤销改名', (p) => !JSON.stringify(clips(p)[0]).includes('选择一'));
      await redo();
      await wait('重做改名', (p) => JSON.stringify(clips(p)[0]).includes('选择一'));
      await clip(id).click({ position: { x: 25, y: 15 } });
      const trackId = before.graph.nodes[0].data.timeline!.tracks.find((t) =>
        t.clips.some((c) => c.id === id),
      )!.id;
      const head = page.locator('[data-node-timeline-track-head-id="' + trackId + '"]');
      await head.click({ button: 'right', position: { x: 12, y: 10 } });
      await page.getByText('重命名轨道', { exact: true }).last().click();
      const trackName = page.getByLabel('轨道名称', { exact: true });
      await trackName.fill('听辨题');
      await trackName.press('Enter');
      await wait('轨道改名', (p) =>
        p.graph.nodes[0].data.timeline!.tracks.some((t) => t.id === trackId && t.name === '听辨题'),
      );
      assert.match(await head.innerText(), /听辨题/);
      await shot('track');
      const option = page.locator('.ic-area-move [data-canvas-option]').first();
      await option.click();
      await shot('before-style');
      await setTool('按钮文字', '听唱片');
      await wait('文字', (p) => saved(p).targets[0].options?.[0].label === '听唱片');
      await setTool('字号', '19');
      await wait('字号', (p) => saved(p).targets[0].options?.[0].style?.normal?.fontSize === 19);
      await setTool('底色', '#a64421');
      await wait('底色', (p) => saved(p).targets[0].options?.[0].style?.normal?.fill === '#a64421');
      await tools.getByLabel('外形', { exact: true }).selectOption('pill');
      const styled = await wait(
        '胶囊',
        (p) => saved(p).targets[0].options?.[0].style?.normal?.radius === 100,
      );
      assert.deepEqual(saved(styled).targets[0].options![1], other);
      await shot('after-style');
      const bbox = await option.boundingBox();
      await page.mouse.move(bbox.x + 12, bbox.y + 15);
      await page.mouse.down();
      await page.mouse.move(bbox.x + 12, bbox.y - 18, { steps: 8 });
      await page.mouse.up();
      const moved = await wait('画布拖动', (p) => saved(p).targets[0].rect.y < original.targets[0].rect.y);
      await option.press('ArrowRight');
      await wait('键盘微调', (p) => saved(p).targets[0].rect.x > saved(moved).targets[0].rect.x);
      await shot('moved');
      await tools.getByText('状态', { exact: true }).click();
      await shot('states');
      await tools.getByText('位置', { exact: true }).click();
      await shot('position');
      await tools.getByLabel('关闭画布工具').click();
      const frame = await clip(id).boundingBox();
      await page.locator('[data-node-timeline-ruler]').click({ position: { x: frame.width * 1.06, y: 15 } });
      await open('结果展示');
      await wait('结果展示', (p) => clips(p).length === 2);
      await inspect('结果展示');
      assert.match(await panel.innerText(), /选择一/);
      await reopen(id);
      assert.match(await clip(id).innerText(), /选择一/);
      assert.match(await head.innerText(), /听辨题/);
      await shot('choice-reopen');
      await play();
      const pick = stage.getByRole('button', { name: '听唱片', exact: true });
      await pick.waitFor();
      assert.doesNotMatch(await stage.innerText(), /选择一/);
      const html = await pick.evaluate((el: HTMLElement) => el.outerHTML);
      history.push({ html });
      assert.match(html, /166, 68, 33|#a64421/i);
      await shot('choice-player');
      await pick.click();
      const result = page.locator('.native-player output[data-target]');
      await result.waitFor({ timeout: 15000 });
      assert.match(await result.innerText(), /听唱片/);
      await shot('receipt');
    } else {
      await open('点击');
      const first = await wait('点击', (p) => !!saved(p));
      const id = clips(first)[0].id;
      await inspect('点击');
      await panel.getByLabel('点击方式').first().selectOption('button');
      await wait('按钮', (p) => !!saved(p).targets[0].style?.normal?.showLabel);
      await page.locator('.ic-area-move').first().click();
      await setTool('按钮文字', '看相片');
      await wait('按钮文字', (p) => saved(p).targets[0].label === '看相片');
      await setTool('底色', '#15695f');
      await wait('按钮底色', (p) => saved(p).targets[0].style?.normal?.fill === '#15695f');
      await shot('click-style');
      await tools.getByLabel('关闭画布工具').click();
      for (const name of ['选择', '拖放']) {
        await open(name);
        await wait(name, (p) => clips(p).length === (name === '选择' ? 2 : 3));
        await shot('add-' + name);
      }
      await clip(id).click();
      const media=panel.getByLabel('关联画面');
      for(const value of ['', 'background']){
        await media.selectOption(value);
        await wait('关联'+value,q=>(clips(q).find(c=>c.id===id)?.relatedMediaClipId??'')===value);
      }
      const p = await current();
      assert.equal(clips(p).length, 3);
      await reopen(id);
      await shot('mixed-reopen');
      await play();
      const stage = page.locator('.native-player');
      const target = (kind:string)=>clips(p).map(c=>(c.activity as ActivityV1).targets[0]).find(t=>t.kind===kind)!;
      const click=target('inspect'), choice=target('select'), move=target('place');
      const control = (id: string) => stage.locator('[data-target="' + id + '"]');
      await shot('mixed-start');
      await control(click.id).click();
      await control(choice.id).getByRole('button').first().click();
      await stage.locator('.ic-submit').click();
      await stage.locator('.ic-feedback').waitFor();
      history.push({ early: await stage.innerText() });
      await shot('early');
      const src=await control(move.id).boundingBox();
      const dest=await stage.getByRole('button',{name:/放到这里/}).boundingBox();
      await page.mouse.move(src.x+src.width/2,src.y+src.height/2);
      await page.mouse.down();
      await page.mouse.move(dest.x+dest.width/2,dest.y+dest.height/2,{steps:12});
      await shot('drag');
      await page.mouse.up();
      await page.waitForTimeout(200);
      await shot('complete');
      await stage.locator('.ic-submit').click();
      await control(move.id).waitFor({ state: 'hidden', timeout: 1800 });
      await shot('resumed');
    }
    assert.equal((await current()).revision, revision);
    history.push({ passed: true, revision });
    await editor.close();
    await page.video().saveAs(dir + scenario + '.webm');
    writeFileSync(dir + scenario + '.json', JSON.stringify({ url, history }, null, 2));
  } catch (e) {
    console.error(
      e,
      await page
        .locator('body')
        .innerText()
        .then((s: string) => s.slice(-1300)),
    );
    await page.screenshot({ path: '/tmp/v4-' + scenario + '.jpg' });
    throw e;
  } finally {
    await browser.close();
  }
}
main()
  .catch((e) => {
    console.error(e);
    process.exitCode = 1;
  })
  .finally(async () => {
    await database().end();
    (await import('../server/storage')).storage().destroy();
  });
