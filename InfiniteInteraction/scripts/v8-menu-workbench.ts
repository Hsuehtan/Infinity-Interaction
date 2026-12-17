// Run inside InfiniteInteraction with NODE_PATH pointing to playwright-core and
// node --require tsx/cjs scripts/v8-menu-workbench.ts. Only the app bundle comes
// from the local server. A new Chrome context serves the archived lesson in
// memory, intercepts all API requests and fails on any project write.
import { strict as assert } from 'node:assert';
import { readFileSync, mkdirSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { resolve, sep } from 'node:path';
import { randomUUID } from 'node:crypto';
import { makeActivity } from '../app/_features/node-timeline/activity-factory';
import type { OpenFMVProject } from '../app/_types';
import { blankDocument, type CloudProject } from '../app/infinite/model';
import { normalizeInteractions } from '../shared/normalize-interactions';
const { chromium } = createRequire(import.meta.url)('playwright-core');
const root = resolve('../evaluations/education-video/v3-product/native-exports/art/r18');
const output = resolve('../tasks/requirements/REQ-027-interactive-clips/evidence/v8');
const origin = 'http://127.0.0.1:3100';
const commands = [
  ['重命名', 'rename'],
  ['设置完成条件', 'group'],
  ['按结果跳转', 'rules'],
  ['设置取消与退出', 'leave'],
  ['调整成就数值', 'effects'],
] as const;
type Route = {
  request: () => { url: () => string; method: () => string; headers: () => Record<string, string> };
  fulfill: (response: Record<string, unknown>) => Promise<void>;
  continue: () => Promise<void>;
  abort: () => Promise<void>;
};

function fixture() {
  const source = JSON.parse(readFileSync(resolve(root, 'project.openfmv.json'), 'utf8')) as OpenFMVProject;
  const graph = normalizeInteractions(source.graphData);
  const scene = graph.nodes.find((n) =>
    n.data.timeline?.tracks.some((t) => t.clips.some((c) => c.name === 'save-101.png')),
  )!;
  const tl = scene.data.timeline!;
  const id = randomUUID(),
    base = '/api/projects/' + id;
  const content = (assetId: string) => base + '/assets/' + assetId + '/content';
  const originals = new Map(source.assets.map((a) => [content(a.id), a]));
  const date = '2026-12-17T00:00:00.000Z';
  const assets = source.assets.map((a) => ({
    ...a,
    importedAt: date,
    status: 'ready',
    path: content(a.id),
    relativePath: content(a.id),
  }));
  const film = assets.find((a) => a.name === 'wall-110-2.mp4')!;
  for (const n of graph.nodes)
    for (const t of n.data.timeline?.tracks ?? [])
      for (const c of t.clips) {
        if (c.type === 'image' || c.type === 'video') {
          assert(c.assetId);
          c.src = content(c.assetId);
        }
      }
  const [image, choiceTrack] = tl.tracks;
  const [choice] = choiceTrack.clips;
  assert(choice.type === 'button' && choice.activity?.version === 1 && choice.activity.targets.length === 1);
  const options = choice.activity.targets[0].options!.map((o) => o.label);
  assert.deepEqual(options, ['保存第一版', '重新配第一版']);
  tl.duration = 8.5;
  const click = makeActivity('inspect', 2.5, tl.duration);
  click.id = 'v8-click';
  assert(click.activity?.version === 1 && click.activity.targets.length === 1);
  click.activity.targets[0].rect = { x: 0.123, y: 0.21, width: 0.3, height: 0.3 };
  image.mediaRole = 'overlay';
  tl.tracks = [
    image,
    {
      id: 'v8-film',
      type: 'media',
      mediaRole: 'main',
      name: 'Media',
      clips: [
        {
          id: 'v8-video',
          type: 'video',
          assetId: film.id,
          src: film.path,
          name: film.name,
          startTime: 0,
          duration: tl.duration,
          enabled: true,
          fit: 'contain',
        },
      ],
    },
    choiceTrack,
    { id: 'v8-overlay', type: 'interaction', name: 'Interaction', clips: [click] },
  ];
  assert(click.startTime < choice.startTime + choice.duration);
  tl.playheadTime = click.startTime;
  const project: CloudProject = {
    ...blankDocument(source.title + ' · 菜单复验'),
    graph,
    id,
    revision: 0,
    assets,
    createdAt: date,
    updatedAt: date,
    canUndo: false,
    canRedo: false,
  };
  assert.equal(project.achievements?.definitions.length ?? 0, 0);
  return { project, scene, base, originals, click, choice, options };
}

async function main() {
  const { project, scene, base, originals, click, choice, options } = fixture();
  const url = origin + '/?id=' + project.id + '&scene=' + scene.id + '#studio';
  const browser = await chromium.launch({ channel: 'chrome' });
  const out = process.argv.includes('--check') ? undefined : output;
  if (out) mkdirSync(out, { recursive: true });
  const desktop = { width: 1500, height: 1230 };
  const small = { width: 1100, height: 530 };
  const events: unknown[] = [],
    errors: string[] = [],
    writes: string[] = [];
  const context = await browser.newContext({ viewport: desktop, serviceWorkers: 'block' });
  const actor = {
    id: randomUUID(),
    username: 'menu-fixture',
    modelSource: 'personal',
    modelConfigurationEnabled: false,
  };
  await context.route('**/*', async (route: Route) => {
    const request = route.request();
    const { origin: host, pathname } = new URL(request.url());
    if (host !== origin) return route.abort();
    if (!pathname.startsWith('/api/')) return route.continue();
    if (request.method() !== 'GET' && request.method() !== 'HEAD') {
      writes.push(request.method() + ' ' + pathname);
      return route.abort();
    }
    if (pathname === '/api/auth') return route.fulfill({ json: actor });
    if (pathname === '/api/projects') return route.fulfill({ json: [project] });
    if (pathname === base) return route.fulfill({ json: project });
    if (pathname === base + '/components') return route.fulfill({ json: { items: [], nextOffset: null } });
    if (pathname === base + '/assets') return route.fulfill({ json: { assets: project.assets } });
    const item = originals.get(pathname);
    if (item) {
      const path = resolve(root, item.path);
      assert(path.startsWith(root + sep + 'assets' + sep));
      const range = /^bytes=(\d+)-(\d*)$/.exec(request.headers().range ?? '');
      if (item.type === 'video' && range) {
        const bytes = readFileSync(path);
        const from = Number(range[1]), to = Math.min(Number(range[2] || bytes.length - 1), bytes.length - 1);
        return route.fulfill({
          status: 206,
          headers: { 'Accept-Ranges': 'bytes', 'Content-Range': 'bytes ' + from + '-' + to + '/' + bytes.length },
          contentType: 'video/mp4', body: bytes.subarray(from, to + 1),
        });
      }
      return route.fulfill({ path, contentType: item.metadata?.mime });
    }
    errors.push('unexpected fixture request ' + pathname);
    return route.fulfill({ status: 404, json: { error: 'Unmapped fixture request' } });
  });
  const page = await context.newPage();
  page.setDefaultTimeout(10500);
  page.on('pageerror', (error: Error) => errors.push(error.message.slice(0, 160)));
  const shot = async (name: string) => {
    if (!out) return;
    await page.waitForTimeout(240);
    await page.screenshot({ path: resolve(out, name + '.jpg'), quality: 92 });
    console.log(name);
  };
  const menu = page.locator('[data-node-timeline-context-menu]');
  const dialog = page.locator('[data-timeline-panel]');
  const track = (id: string) => page.locator('[data-node-timeline-clip-id="' + id + '"]');
  const popup = async (id: string) => {
    const row = track(id);
    const box = await row.boundingBox();
    assert(box);
    await row.click({ button: 'right', position: { x: Math.max(16, box.width * 0.708), y: 15 } });
    await menu.waitFor();
    const labels = (await menu.getByRole('button').allInnerTexts()).map((s: string) => s.trim());
    assert.deepEqual(
      labels.slice(0, 5),
      commands.map(([label]) => label),
    );
    assert.doesNotMatch(labels.join('/'), /片段内规则|播放设置|更多分支|成就与存档|同屏规则|同屏添加/);
    const bounds = await menu.boundingBox(),
      view = page.viewportSize();
    assert(
      bounds &&
        bounds.x >= 0 &&
        bounds.y >= 0 &&
        bounds.y + bounds.height <= view.height + 1 &&
        bounds.x + bounds.width <= view.width + 1,
    );
    return { labels, bounds };
  };
  try {
    await page.goto(url, { timeout: 60000 });
    await track(click.id).waitFor();
    for (const [name, target] of [
      ['click', click],
      ['choice', choice],
    ] as const) {
      await track(target.id).click({ position: { x: 28, y: 14 } });
      await page
        .getByText(/同屏 2 项/)
        .first()
        .waitFor();
      await page.waitForTimeout(480);
      for (const [label, key] of commands) {
        const details = await popup(target.id);
        if (key === 'rename') {
          events.push({ viewport: desktop, name, ...details });
          await shot(name + '-menu');
        }
        const command = menu.getByRole('button', { name: label, exact: true });
        assert(await command.isEnabled());
        await command.click();
        await dialog.waitFor();
        assert.equal(await dialog.getAttribute('data-timeline-panel'), key);
        const body = await dialog.innerText();
        const controls = await dialog
          .locator('input,select,button:not([aria-label="关闭"]),a[href],[role=switch]')
          .count();
        assert(controls > 0, label + ' has no actionable control');
        if (key === 'rename') assert.equal(await dialog.getByLabel('片段别名').inputValue(), target.label);
        if (key === 'rules') {
          assert((await dialog.locator('select').count()) > 0);
          if (name === 'choice') for (const text of options) assert(body.includes(text));
        }
        if (key === 'group' && name === 'click') assert.match(body, /提交前必须点击/);
        if (key === 'leave') assert.match(body, /添加取消按钮/);
        if (key === 'effects') assert.match(body, /前往成就/);
        events.push({ name, label, key, body, controls });
        await shot(name + '-' + key);
        await dialog.getByRole('button', { name: '关闭', exact: true }).click();
        await dialog.waitFor({ state: 'hidden' });
      }
    }
    await page.setViewportSize(small);
    for (const [name, target] of [
      ['click', click],
      ['choice', choice],
    ] as const) {
      const details = await popup(target.id);
      const entries = menu.getByRole('button');
      const size = await menu.evaluate((el: HTMLElement) => [el.clientHeight, el.scrollHeight]);
      assert(size[1] > size[0], 'Menu must scroll on short screens ' + JSON.stringify(size));
      for (const [edge, item] of [
        ['bottom', entries.last()],
        ['top', entries.first()],
      ] as const) {
        await item.scrollIntoViewIfNeeded();
        const box = await item.boundingBox();
        assert(box && box.y >= 0 && box.y + box.height <= small.height);
        const label = await item.innerText();
        assert.equal(label, edge === 'top' ? '重命名' : '删除');
        events.push({ viewport: small, name, edge, label, box, size, ...details });
        if (name === 'click') await shot('small-' + edge);
      }
      await page.keyboard.press('Escape');
      await menu.waitFor({ state: 'hidden' });
    }
    await popup(click.id);
    await menu.getByText('调整成就数值', { exact: true }).click();
    await dialog.getByRole('button', { name: '前往成就', exact: true }).click();
    await page.waitForURL(/#achievements$/);
    await page.getByText('新建成就', { exact: true }).first().waitFor();
    await shot('go-achievements');
    events.push({ action: '前往成就', destination: '#achievements', ready: '新建成就' });
    assert.deepEqual(writes, []);
    assert.deepEqual(errors, []);
    if (out)
      writeFileSync(
        resolve(out, 'history.json'),
        JSON.stringify(
          {
            browser: browser.version(),
            source: 'V3 art r18 normalized in memory; local Next workbench and isolated API fixture',
            media: ['save-101.png', 'wall-110-2.mp4'],
            options,
            achievements: 0,
            tracks: [choice, click].map((c) => ({
              id: c.id,
              title: c.label,
              start: c.startTime,
              duration: c.duration,
            })),
            events,
            errors,
            writes,
          },
          null,
          2,
        ) + '\n',
      );
    console.log('PASS', events.length, 'events, no project writes');
  } catch (error) {
    console.error({
      errors,
      writes,
      menu: await menu.allInnerTexts().catch(() => []),
      dialog: await dialog.allInnerTexts().catch(() => []),
    });
    throw error;
  } finally {
    await browser.close();
  }
}
void main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
