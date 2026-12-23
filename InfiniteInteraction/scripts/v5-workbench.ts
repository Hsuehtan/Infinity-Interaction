// AC-44–47. Import one background only. All interactions and edits go through the workbench.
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
const dir = '../tasks/requirements/REQ-027-interactive-clips/evidence/v5/';
async function main() {
  mkdirSync(dir, { recursive: true });
  const password = randomUUID(),
    actor = await provisionUser('area-' + randomUUID().slice(0, 10), password);
  const path = 'assets/archive.png',
    assetId = randomUUID(),
    title = '档案室 · 跨轨调查';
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
                  duration: 10,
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
                          duration: 10,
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
                  duration: 10,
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
                          duration: 10,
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
  page.setDefaultTimeout(15000);
  page.on('pageerror', (e: Error) => console.error(e.message.slice(0, 250)));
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
  const player = page.locator('.native-player');
  const member = (id: string) => player.locator('[data-member="' + id + '"]');
  const canvas = (id: string) => page.locator('[data-area-clip="' + id + '"]');
  const stage = page.locator('.native-player .ic-basic');
  const activity = (p: typeof project, id: string) =>
    clips(p).find((c) => c.id === id)?.activity as ActivityV1;
  const target = (p: typeof project, id: string) => activity(p, id).targets[0];
  const trackIds = (p: typeof project) =>
    p.graph.nodes[0].data
      .timeline!.tracks.filter((t) => t.type === 'interaction')
      .map((t) => ({ id: t.id, clips: t.clips.map((c) => c.id) }));
  const drag = async (el: any, dx: number, dy: number) => {
    const b = await el.boundingBox();
    const x = b.x + b.width * 0.32,
      y = b.y + b.height * 0.47;
    await page.mouse.move(x, y);
    await page.mouse.down();
    await page.mouse.move(x + dx, y + dy, { steps: 14 });
    await page.mouse.up();
  };
  try {
    await page.goto(url, { timeout: 60000 });
    await button('交互').click({ timeout: 45000 });
    const ids: string[] = [];
    for (const name of ['点击', '选择', '拖放']) {
      await open(name);
      const added = await wait(name, (p) => clips(p).length === ids.length + 1);
      const fresh = clips(added).find((c) => !ids.includes(c.id))!;
      ids.push(fresh.id);
      assert.equal(fresh.startTime, 0);
      if (name === '点击') {
        await panel.getByLabel('点击方式').first().selectOption('button');
        await wait('文字按钮', (p) => !!target(p, fresh.id).style?.normal?.showLabel);
      }
    }
    const [inspect, pick, move] = ids;
    const three = await current();
    history.push({ tracks: trackIds(three) });
    assert.equal(trackIds(three).filter((t) => t.clips.length).length, 3);
    assert.match(await panel.innerText(), /同屏 3 项/);
    await shot('01-tracks');
    for (const [idx, id] of ids.entries()) {
      const el = canvas(id).locator('.ic-area-move').first();
      await el.click();
      await canvas(id).locator('.ic-canvas-tools').waitFor();
      await shot('02-focus-' + idx);
      if (!idx) {
        const field = canvas(id).getByLabel('按钮文字', { exact: true });
        await field.fill('看相片');
        await field.press('Enter');
        await wait('按钮文案', (p) => target(p, id).label === '看相片');
      }
      await canvas(id).getByLabel('关闭画布工具').click();
    }
    const start = await current();
    await drag(canvas(pick).locator('[data-canvas-option]').first(), 0, 10);
    await wait('移动画布选项', (p) => target(p, pick).rect.y !== target(start, pick).rect.y);
    await shot('03-move');
    const width = (await clip(move).boundingBox()).width;
    await drag(clip(move), width * 1.09, 0);
    const separated = await wait('拖开', (p) => clips(p).some((c) => c.id === move && c.startTime >= 4));
    await shot('04-apart');
    history.push({ apart: trackIds(separated), panel: await panel.innerText() });
    assert.doesNotMatch(await panel.innerText(), /同屏 3 项/);
    await drag(clip(move), -width * 0.94, 0);
    const partial = await wait('部分重合', (p) =>
      clips(p).some((c) => c.id === move && c.startTime > 0 && c.startTime < 3),
    );
    assert.match(await panel.innerText(), /同屏 3 项/);
    await shot('05-partial');
    await page.locator('[data-node-timeline-ruler]').click({ position: { x: width * 1.32, y: 15 } });
    for (const [i, id] of [inspect, pick, move].entries()) {
      await open('结果展示');
      const next = await wait('回执' + i, (p) => clips(p).length === 4 + i);
      const source = activity(partial, id);
      const display = clips(next).find(
        (c) => !clips(partial).some((k) => k.id === c.id) && !ids.includes(c.id) && c.startTime > 4,
      )!;
      assert(display);
      ids.push(display.id);
      if (target(next, display.id).source?.record !== source.record) {
        await panel.getByLabel('记录来源').selectOption(source.record + ':' + source.targets[0].id);
        await wait('绑定' + i, (p) => target(p, display.id).source?.record === source.record);
      }
      const title = panel.getByLabel('展示标题', { exact: true });
      if (!(await title.isVisible())) await panel.getByText('标题与空值', { exact: true }).click();
      const label = ['查看相片', '路线', '放置次数'][i];
      await title.fill(label);
      await title.press('Tab');
      await wait('回执标题' + i, (p) => target(p, display.id).name === label);
    }
    await shot('06-bindings');
    const before = await current();
    history.push({ tracks: trackIds(before) });
    await page.reload();
    await clip(inspect).click({ position: { x: 28, y: 15 } });
    assert.deepEqual(clips(await current()), clips(before));
    await shot('07-reopen');
    await button('试玩当前场景').click();
    const startPlay = button('开始试玩');
    await player.or(startPlay).first().waitFor();
    if (await startPlay.isVisible()) await startPlay.click();
    await member(inspect).waitFor();
    assert.equal(await stage.count(), 3);
    const submit = player.locator('.ic-submit');
    assert.equal(await submit.count(), 1);
    await shot('08-play');
    await member(inspect).getByRole('button', { name: '看相片' }).click();
    await member(pick).getByRole('button', { name: '选项一' }).click();
    await member(pick).getByRole('button', { name: '选项二' }).click();
    await submit.click();
    await player.locator('.ic-feedback').first().waitFor();
    history.push({ early: await player.innerText() });
    await shot('09-incomplete');
    const src = member(move).locator('[data-target]').first();
    const a = await src.boundingBox(),
      b = await member(move)
        .getByRole('button', { name: /放到这里/ })
        .boundingBox();
    await drag(src, b.x + b.width / 2 - a.x - a.width * 0.32, b.y + b.height / 2 - a.y - a.height * 0.47);
    await shot('10-ready');
    await submit.click();
    await member(move).waitFor({ state: 'hidden', timeout: 1700 });
    await shot('11-resume');
    const outputs = player.locator('output[data-target]');
    await outputs.first().waitFor({ timeout: 12000 });
    const labels = await outputs.allTextContents();
    console.log('outputs', labels);
    history.push({ outputs: labels });
    await shot('12-results');
    assert.equal(labels.length, 3);
    assert.deepEqual(
      labels.map((s: string) => s.trim()).sort(),
      ['查看相片 已点击', '路线 选项二', '放置次数 1'].sort(),
    );
    assert.equal(await player.getByRole('button', { name: '继续', exact: true }).count(), 1);
    assert.equal((await current()).revision, revision);
    await editor.close();
    await page.video().saveAs(dir + 'workbench.webm');
    writeFileSync(dir + 'history.json', JSON.stringify({ url, revision, history }, null, 2));
  } catch (e) {
    console.error(
      e,
      await page
        .locator('body')
        .innerText()
        .then((s: string) => s.slice(-850)),
    );
    await page.screenshot({ path: '/tmp/v5-error.jpg' });
    writeFileSync('/tmp/v5-debug.json', JSON.stringify({ history, clips: clips(await current()) }, null, 2));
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
