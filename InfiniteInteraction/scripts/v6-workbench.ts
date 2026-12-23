// IC49–53. Isolated local fixture only. The sole post-import fixture command supplies the score HUD.
import { projectArchiveFormat, projectArchiveManifest, projectArchiveVersion } from '../shared/project-archive';
import { defaultActivity } from '../shared/activity';
import { dashboardPreset } from '../app/infinite/achievements/presets';
import { executeCommand } from '../server/projects';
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
const dir = '../tasks/requirements/REQ-027-interactive-clips/evidence/v6/';
async function main() {
  mkdirSync(dir, { recursive: true });
  const password = randomUUID(),
    actor = await provisionUser('area-' + randomUUID().slice(0, 10), password);
  const path = 'assets/archive.png',
    assetId = randomUUID(),
    title = '档案室 · 线索计分';
  const action = {
    id: 'look',
    type: 'button',
    name: '点击',
    label: '点击',
    enabled: true,
    pauseOnShow: true,
    startTime: 0,
    duration: 4,
    relatedMediaClipId: 'background',
    rect: { x: 0.39, y: 0.72, width: 0.22, height: 0.1 },
    activity: {
      version: 1,
      record: 'attention',
      minimum: 1,
      completion: 'auto',
      targets: [
        {
          id: 'photo',
          kind: 'inspect',
          name: '查看相片',
          label: '查看相片',
          rect: { x: 0.35, y: 0.38, width: 0.3, height: 0.17 },
          style: { normal: { fill: '#182d40', opacity: 0.85, showLabel: true, strokeWidth: 1 } },
          detail: false,
          feedback: '',
        },
      ],
      exits: [{ id: 'done', name: '继续', resume: true }],
    },
  };
  const legacy = {
    ...action,
    id: 'archive',
    name: '双线索',
    label: '双线索',
    startTime: 6,
    activity: { ...defaultActivity('museum'), completion: 'submit', preset: undefined },
  };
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
                    { id: 'action', type: 'interaction', name: '展台', clips: [action, legacy] },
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
  const clip = (id: string) => page.locator('[data-node-timeline-clip-id="' + id + '"]').first();
  const menu = page.locator('[data-node-timeline-context-menu]');
  const dialog = page.locator('[data-timeline-panel]');
  const popup = async (id: string, name?: string) => {
    await clip(id).click({ button: 'right', position: { x: 30, y: 15 } });
    await menu.waitFor();
    const labels = await menu.innerText();
    history.push({ id, labels });
    if (name) await shot(name);
    assert.doesNotMatch(
      labels,
      /片段内规则|播放设置|更多分支|成就与存档|静音片段|拆分原声|冻结帧|同屏规则|同屏添加/,
    );
    return labels;
  };
  const choose = async (name: string) => {
    await menu.getByText(name, { exact: true }).click();
    await dialog.waitFor();
  };
  const look = (p: typeof project) => clips(p).find((c) => c.id === 'look')!;
  const activity = (p: typeof project) => look(p).activity as ActivityV1;
  const drag = async (selector: string, fraction: number, name: string) => {
    const box = await clip('look').boundingBox(),
      start = selector
        ? await clip('look')
            .locator('[data-node-timeline-trim-handle="' + selector + '"]')
            .boundingBox()
        : box;
    const x = start.x + start.width * 0.4,
      y = start.y + start.height * 0.52;
    await page.mouse.move(x, y);
    await page.mouse.down();
    await page.mouse.move(x + box.width * fraction, y, { steps: 12 });
    const tip = page.locator('[data-node-timeline-drag-time]');
    await tip.waitFor({ timeout: 1800 });
    history.push({ name, time: await tip.innerText() });
    await shot(name);
    await page.mouse.up();
  };
  try {
    await page.goto(url);
    await clip('look').waitFor();
    const empty = await popup('look', '01-without-score');
    assert.match(empty, /设置完成条件[\s\S]*按结果跳转[\s\S]*设置取消与退出[\s\S]*调整成就数值/);
    await choose('重命名');
    const alias = dialog.getByLabel('片段别名');
    await alias.fill('看相片');
    await alias.press('Enter');
    await wait('别名', (p) => look(p).authorAlias === '看相片');
    await clip('look').click({ position: { x: 30, y: 15 } });
    await drag('', 0.24, '02-move');
    const moved = look(await wait('起点', (p) => look(p).startTime > 0));
    assert.equal(moved.duration, 4);
    await drag('right', -0.25, '03-right');
    const shorter = look(await wait('右边', (p) => look(p).duration < 4));
    assert.equal(shorter.startTime, moved.startTime);
    await drag('left', 0.12, '04-left');
    const trimmed = look(await wait('左边', (p) => look(p).startTime > shorter.startTime));
    assert(Math.abs(trimmed.startTime + trimmed.duration - shorter.startTime - shorter.duration) < 0.02);
    const definition = {
      id: 'insight',
      name: '观察力',
      description: '查阅线索',
      initial: 10,
      target: 15,
      min: 0,
      max: 100,
    };
    const component = dashboardPreset([definition]);
    component.width = 340;
    component.height = 96;
    component.layers.forEach((l) => (l.width = 300));
    const timeline = structuredClone(
      (await current()).graph.nodes.find((n) => n.id === 'desk')!.data.timeline!,
    );
    timeline.tracks.push({
      id: 'hud',
      type: 'achievement',
      name: '计分板',
      clips: [
        {
          id: 'points',
          type: 'achievement',
          componentId: component.id,
          name: component.name,
          startTime: 0,
          duration: 10,
          enabled: true,
          rect: { x: 0.14, y: 0.01, width: 0.72, height: 0.115 },
        },
      ],
    });
    const ready = await executeCommand(actor, project.id, {
      commandId: randomUUID(),
      baseRevision: revision,
      action: 'edit',
      operations: [
        { type: 'achievement.upsert', definition },
        { type: 'achievement-component.upsert', component },
        { type: 'timeline.replace', id: 'desk', timeline },
      ],
    });
    revision = ready.revision;
    await page.reload();
    assert.deepEqual(look(await current()), trimmed);
    await popup('look', '05-score-menu');
    await choose('调整成就数值');
    await dialog.getByText('添加计分', { exact: true }).click();
    const value = dialog.getByLabel('数值', { exact: true });
    await value.fill('5');
    await shot('06-add');
    await dialog.getByRole('button', { name: '保存计分' }).click();
    const saved = await wait('计分', (p) => !!activity(p).effects?.length);
    await page.reload();
    await popup('look');
    await choose('调整成就数值');
    assert.equal(await value.inputValue(), '5');
    await value.fill('9');
    await shot('07-reopen-cancel');
    await dialog.getByRole('button', { name: '取消', exact: true }).click();
    await dialog.waitFor({ state: 'hidden' });
    assert.deepEqual(look(await current()), look(saved));
    await page.setViewportSize({ width: 1100, height: 600 });
    await popup('archive', '08-multi');
    const entries = menu.getByRole('button');
    for (const [edge, item] of [
      ['bottom', entries.last()],
      ['top', entries.first()],
    ] as const) {
      await item.scrollIntoViewIfNeeded();
      const box = await item.boundingBox();
      assert(box && box.y >= 0 && box.y + box.height <= 600 && box.x >= 0 && box.x + box.width <= 1100);
      history.push({ viewport: [1100, 600], edge, box, label: await item.innerText() });
      await shot('08-' + edge);
    }
    await choose('设置完成条件');
    const count = dialog.getByLabel('至少完成几处');
    await count.fill('2');
    await count.press('Tab');
    await wait(
      '双线索',
      (p) => (clips(p).find((c) => c.id === 'archive')?.activity as ActivityV1).minimum === 2,
    );
    const bounds = await dialog.boundingBox();
    assert(bounds && bounds.y >= 0 && bounds.y + bounds.height <= 600);
    history.push({ viewport: [1100, 600], dialog: bounds });
    await shot('09-conditions');
    await dialog.getByLabel('关闭', { exact: true }).click();
    await dialog.waitFor({ state: 'hidden' });
    await page.setViewportSize({ width: 1500, height: 980 });
    await popup('archive');
    await choose('按结果跳转');
    await dialog.getByText('＋ 添加条件分支').click();
    await wait(
      '添加分支',
      (p) => (clips(p).find((c) => c.id === 'archive')?.activity as ActivityV1).exits.length === 2,
    );
    await dialog.getByLabel('跳到').first().selectOption('exit');
    const branch = await wait('连接出口', (p) =>
      p.graph.edges.some((e) => e.sourceHandle?.startsWith('activity:archive:') && e.target === 'exit'),
    );
    history.push({ edges: branch.graph.edges });
    await shot('10-branches');
    await dialog.getByLabel('关闭', { exact: true }).click();
    await dialog.waitFor({ state: 'hidden' });
    await popup('look');
    await choose('设置取消与退出');
    await shot('11-exit');
    await dialog.getByLabel('关闭', { exact: true }).click();
    await dialog.waitFor({ state: 'hidden' });
    await page.goto(url.split('#')[0] + '#project');
    await page.reload();
    const form = page.locator('form').filter({ hasText: '本机存档' });
    await form.getByLabel('允许玩家在本机继续游戏').check();
    await form.getByText('按场景调整存档').click();
    await form.getByLabel('检查点场景').selectOption('desk');
    const item = form.locator('[data-checkpoint-clip="look"]');
    assert.match(await item.innerText(), /看相片/);
    await item.getByLabel('互动前').selectOption('manual');
    await item.scrollIntoViewIfNeeded();
    await shot('12-checkpoint');
    await form.getByRole('button', { name: '保存存档策略' }).click();
    const checked = await wait(
      '存档',
      (p) => !!p.checkpoints?.clips?.some((c) => c.clipId === 'look' && c.before === 'manual'),
    );
    history.push({ policy: checked.checkpoints });
    await page.goto(url);
    await page.reload();
    await button('试玩当前场景').click();
    const player = page.locator('.native-player');
    const startPlay = button('开始试玩');
    await player.or(startPlay).first().waitFor();
    if (await startPlay.isVisible()) await startPlay.click();
    const points = player.locator('[data-achievement-component] tspan').first();
    const actionButton = player.locator('[data-target="photo"]').first();
    await actionButton.waitFor({ timeout: 7000 });
    const before = await points.textContent();
    assert.match(before, /观察力\s*10/);
    await shot('13-before');
    await actionButton.click();
    await player
      .locator('tspan')
      .filter({ hasText: /观察力\s*15/ })
      .first()
      .waitFor({ timeout: 3000 });
    history.push({ before, after: await points.textContent() });
    await shot('14-after');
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
    await page.screenshot({ path: '/tmp/v6-error.jpg' });
    writeFileSync('/tmp/v6-debug.json', JSON.stringify({ history, clips: clips(await current()) }, null, 2));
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
