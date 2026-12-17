// Isolated editor and player smoke suite. Only reads the source exhibition.
import { strict as assert } from 'node:assert';
import { randomUUID } from 'node:crypto';
import { createRequire } from 'node:module';
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { strToU8, unzipSync, zipSync } from 'fflate';
import { provisionUser } from '../server/auth';
import { database } from '../server/db';
import { commitProjectImport } from '../server/project-import';
import { exportProjectArchive } from '../server/project-export';
import { getProject, executeCommand } from '../server/projects';
const { chromium } = createRequire(import.meta.url)('playwright-core');
const dir = '../tasks/requirements/REQ-027-interactive-clips/evidence/v7/chrome/';
const site = 'http://127.0.0.1:3100/';
async function main() {
  const dbUrl = new URL(process.env.DATABASE_URL!);
  assert(
    dbUrl.hostname === '127.0.0.1' &&
      dbUrl.port === '55432' &&
      dbUrl.pathname === '/interaction' &&
      !dbUrl.search,
  );
  mkdirSync(dir, { recursive: true });
  const source = JSON.parse(
    readFileSync('../evaluations/education-video/v3-product/art/product.json', 'utf8'),
  );
  const {
    rows: [row],
  } = await database().query(
    "SELECT owner_id, revision FROM projects WHERE id=$1 AND title LIKE '%给放学的小街办一场画展%'",
    [source.project],
  );
  assert(row);
  const history: unknown[] = [{ source: source.project, revision: row.revision }];
  const bytes = await exportProjectArchive({ id: row.owner_id, username: '' }, source.project);
  const password = randomUUID(),
    actor = await provisionUser('v7-' + randomUUID().slice(0, 10), password);
  const copy = unzipSync(bytes);
  const original = JSON.parse(new TextDecoder().decode(copy['project.openfmv.json']));
  const {
    rows: [saved],
  } = await database().query(
    'SELECT after_document FROM commands WHERE project_id=$1 AND result_revision=$2 AND actor_id=$3',
    [source.project, source.revision, row.owner_id],
  );
  assert(saved?.after_document?.graph);
  const snapshot = saved.after_document;
  original.graphData = snapshot.graph;
  original.metadata = {
    ...snapshot.settings,
    references: snapshot.references,
    achievements: snapshot.achievements,
    checkpoints: snapshot.checkpoints,
  };
  history.push({ sourceRevision: source.revision, nodes: snapshot.graph.nodes.length });
  console.log('copied graph', source.revision, snapshot.graph.nodes.length);
  copy['project.openfmv.json'] = strToU8(JSON.stringify(original));
  const project = await commitProjectImport(actor, zipSync(copy, { level: 0 }), 'art.zip', randomUUID());
  assert.notEqual(project.id, source.project);
  const gallery = source.ids['new:s-48'],
    pick = source.ids['new:s-1'];
  const getClips = (p: typeof project, id: string) =>
    p.graph.nodes
      .find((n) => n.id === id)!
      .data.timeline!.tracks.flatMap((t) => t.clips)
      .filter((c) => c.type === 'button');
  const clip = getClips(project, gallery).find((c) => c.id === 'choice-48')!;
  assert(clip?.activity?.version === 1);
  const exits = project.graph.edges.filter(
    (e) => e.source === gallery && e.sourceHandle?.startsWith('activity:choice-48:'),
  );
  assert.equal(exits.length, 2);
  history.push({ id: project.id, gallery, clip, exits });
  const studio = (id: string, scene: string) => site + '?id=' + id + '&scene=' + scene + '#studio';
  const url = studio(project.id, gallery);
  const browser = await chromium.launch({ channel: 'chrome' });
  const login = await browser.newPage();
  await login.goto(url, { timeout: 60000 });
  await login.locator('[name=username]').fill(actor.username);
  await login.locator('[name=password]').fill(password);
  await login.locator('form button').last().click();
  await login.getByRole('button', { name: '交互', exact: true }).first().waitFor();
  const context = await browser.newContext({
    storageState: await login.context().storageState(),
    viewport: { width: 1500, height: 980 },
    recordVideo: { dir: '/tmp/cc-videos', size: { width: 1200, height: 784 } },
  });
  await login.close();
  const page = await context.newPage();
  page.setDefaultTimeout(10500);
  const shot = async (name: string) => {
    console.log(name);
    await page.waitForTimeout(250);
    await page.screenshot({ path: dir + name + '.jpg', quality: 90 });
  };
  const button = (name: string) => page.getByRole('button', { name, exact: true }).first();
  const player = page.locator('.native-player');
  const play = async () => {
    await button('试玩当前场景').click();
    const start = button('开始试玩');
    await player.or(start).first().waitFor();
    if (await start.isVisible()) await start.click();
  };
  const choose = async (label: string) => {
    const item = player.getByRole('button', { name: label, exact: true }).first();
    await item.waitFor();
    assert(await item.isEnabled());
    await item.click();
    history.push({ choose: label });
  };
  try {
    await page.goto(url);
    const item = page.locator('[data-node-timeline-clip-id="choice-48"]').first();
    await item.click({ position: { x: 30, y: 14 } });
    await shot('01-gallery');
    await item.click({ button: 'right', position: { x: 30, y: 14 } });
    await shot('02-menu');
    await page.mouse.click(15, 15);
    await page.goto(url);
    await play();
    await player.getByText('重新配第一版', { exact: true }).first().waitFor();
    await shot('03-save');
    await choose('保存第一版');
    await player.getByText('店面换成深靛蓝', { exact: true }).first().waitFor();
    await shot('04-modify');
    await page.goto(studio(project.id, pick));
    await page.reload();
    await play();
    for (const v of ['杏子橙', '砖红', '薄荷青', '重新配第一版']) await choose(v);
    await player.getByText('晴空蓝', { exact: true }).first().waitFor();
    await shot('05-revisit');
    await choose('晴空蓝');
    await player.getByText('深靛蓝', { exact: true }).first().waitFor();
    await shot('06-changed');
    await page.goto(site + '?id=' + project.id + '#project');
    await page.reload();
    const [download] = await Promise.all([
      page.waitForEvent('download', { timeout: 60000 }),
      page.getByText(/导出项目备份/).click(),
    ]);
    const archive = readFileSync(await download.path());
    const manifest = JSON.parse(new TextDecoder().decode(unzipSync(archive)['project.openfmv.json']));
    assert.deepEqual(manifest.graphData, project.graph);
    history.push({ exportBytes: archive.length, assetCount: manifest.assets.length });
    await page.goto(site);
    await page.reload();
    await button('新建项目').click();
    await page.locator('[name=title]').fill('V7 空白工作台');
    await button('创建项目').click();
    await page.waitForURL(/id=.*#story/);
    const fresh = new URL(page.url()).searchParams.get('id')!;
    assert.notEqual(fresh, source.project);
    const empty = await getProject(actor, fresh);
    assert.equal(empty.graph.nodes.length, 0);
    await executeCommand(actor, fresh, {
      commandId: randomUUID(),
      baseRevision: empty.revision,
      action: 'edit',
      operations: [
        { type: 'scene.create', id: 'first', kind: 'start', title: '第一幕', position: { x: 0, y: 0 } },
      ],
    });
    await page.goto(studio(fresh, 'first'));
    await page.reload();
    await button('交互').click();
    await page.locator('.ic-tools').getByRole('button', { name: '选择', exact: true }).click();
    await page.locator('[data-node-timeline-clip-id]').first().waitFor();
    await shot('07-new');
    await page.waitForTimeout(1800);
    const updated = await getProject(actor, fresh),
      actions = getClips(updated, 'first');
    assert.equal(actions[0].activity?.version, 1);
    assert(!actions[0].choiceGroupId && !actions[0].template);
    history.push({ fresh, revision: updated.revision, actions });
    await page.reload();
    await page.locator('[data-node-timeline-clip-id]').first().click();
    await shot('08-reopen');
    const path = 'assets/base.png';
    const old = JSON.parse(
      readFileSync('../tasks/requirements/REQ-027-interactive-clips/evidence/v6/history.json', 'utf8'),
    ).history.find((x: any) => x.name === '别名').clips[0];
    const assetId = randomUUID();
    const samples = ['timed_click', 'rapid_click', 'region', 'key', 'single'].map((kind, index) => {
      const single = kind === 'single';
      const c = {
        ...old,
        id: kind,
        template: single ? undefined : kind === 'key' ? 'timed_click' : kind,
        mode: single ? undefined : 'qte',
        qte: single
          ? undefined
          : {
              input: kind === 'key' ? 'space' : 'click',
              keyLabel: kind === 'key' ? 'K' : 'Click',
              clickCount: kind === 'rapid_click' ? 3 : 1,
            },
        duration: 4,
        startTime: 0,
        authorAlias: undefined,
        label: '测试' + index,
        pauseOnShow: single,
        activity: undefined,
        relatedMediaClipId: undefined,
        rect: { x: 0.2, y: 0.6, width: 0.55, height: 0.18 },
      };
      return {
        id: kind,
        type: index ? 'scene' : 'start',
        position: { x: index * 400, y: 0 },
        data: {
          type: index ? 'scene' : 'start',
          title: kind,
          timeline: {
            version: 2,
            duration: 4,
            tracks: [
              {
                id: 'main',
                name: '主画面',
                type: 'media',
                mediaRole: 'main',
                clips: [
                  {
                    type: 'image',
                    id: 'back',
                    assetId,
                    name: '画面',
                    enabled: true,
                    startTime: 0,
                    duration: 4,
                    src: '',
                  },
                ],
              },
              { id: 'events', name: '操作', type: 'interaction', clips: [c] },
            ],
          },
        },
      };
    });
    const edges = samples.flatMap((n, i) =>
      i === samples.length - 1
        ? [{ id: 'last', source: n.id, sourceHandle: 'button:single:click', target: 'end' }]
        : ['button:' + n.id + ':click', 'button:' + n.id + ':timeout', 'node:default'].map(
            (sourceHandle, j) => ({ id: 'e' + i + j, source: n.id, sourceHandle, target: samples[i + 1].id }),
          ),
    );
    const fixture = zipSync({
      [path]: readFileSync('../tasks/requirements/REQ-027-interactive-clips/evidence/v2/source/archive.png'),
      'project.openfmv.json': strToU8(
        JSON.stringify({
          schemaVersion: 1,
          title: 'V7 旧互动导入',
          assets: [{ id: assetId, name: '图片', type: 'image', path, relativePath: path }],
          metadata: { ratio: '9:16', language: 'zh-CN' },
          graphData: {
            nodes: [
              ...samples,
              { id: 'end', position: { x: 2450, y: 0 }, type: 'end', data: { type: 'end', title: '完成' } },
            ],
            edges,
          },
        }),
      ),
    });
    const legacy = await commitProjectImport(actor, fixture, 'buttons.zip', randomUUID());
    history.push({ legacy: legacy.id, clips: samples.flatMap((n) => getClips(legacy, n.id)) });
    await page.goto(studio(legacy.id, 'timed_click'));
    await page.reload();
    await play();
    for (const [i, node] of samples.entries()) {
      const target = player.getByRole('button', { name: '测试' + i, exact: true }).first();
      await target.waitFor({ timeout: 3200 });
      await shot('09-' + node.id);
      if (node.id === 'key') await page.keyboard.press('k');
      else await target.click({ clickCount: i === 1 ? 3 : 1 });
    }
    assert.equal(
      (await database().query('SELECT revision FROM projects WHERE id=$1', [source.project])).rows[0]
        .revision,
      row.revision,
    );
    await context.close();
    await page.video().saveAs(dir + 'workbench.webm');
    writeFileSync(dir + 'history.json', JSON.stringify(history, null, 2));
  } catch (e) {
    console.error(
      e,
      await page
        .locator('body')
        .innerText()
        .then((s: string) => s.slice(-560)),
    );
    await page.screenshot({ path: '/tmp/v7-error.jpg' });
    throw e;
  } finally {
    await browser.close();
  }
}
main()
  .then(() => process.exit(0))
  .catch((e) => {
    console.error(e);
    process.exit(1);
  });
