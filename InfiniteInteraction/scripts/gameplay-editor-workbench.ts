// Run inside InfiniteInteraction with NODE_PATH pointing to playwright-core and
// node --require tsx/cjs scripts/gameplay-editor-workbench.ts. Only the app bundle comes
// from the local server. A new Chrome context serves the archived lesson in
// memory, intercepts all API requests and applies operations in memory only.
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
const extra = process.argv.includes('--bindings');
const output = resolve(
  '../tasks/requirements/REQ-032-web-gameplay-sdk/evidence/editor',
  extra ? 'bindings' : '',
);
import { applyOperations } from '../server/project-commands';
import { verifyWebPackage } from '../shared/web-package';
import { packageText } from '../shared/component-digest';
import { createHash } from 'node:crypto';
const origin = 'http://127.0.0.1:3100';
type Route = {
  request: () => {
    url: () => string;
    method: () => string;
    postDataJSON: () => {
      baseRevision: number;
      action: string;
      operations: import('../app/infinite/model').Operation[];
    };
    headers: () => Record<string, string>;
  };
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
  const { project, scene, base, originals, click } = fixture();
  if (extra) scene.data.timeline!.tracks.find((t) => t.id === 'v8-overlay')!.locked = true;
  const url = origin + '/?id=' + project.id + '&scene=' + scene.id + '#studio';
  const browser = await chromium.launch({ channel: 'chrome' });
  const out = process.argv.includes('--check') ? undefined : output;
  if (out) mkdirSync(out, { recursive: true });
  const desktop = { width: 1460, height: 930 };

  const errors: string[] = [],
    writes: string[] = [];
  const context = await browser.newContext({ viewport: desktop });
  const actor = {
    id: randomUUID(),
    username: 'menu-fixture',
    modelSource: 'personal',
    modelConfigurationEnabled: false,
  };
  const packages = new Map();
  const items: { manifest: import('../shared/component').ComponentManifest; digest: string }[] = [],
    past: CloudProject[] = [],
    future: CloudProject[] = [],
    calls: { action: string; ops: string[]; mode?: string }[] = [];
  await context.route('**/*', async (route: Route) => {
    const request = route.request();
    const { origin: host, pathname } = new URL(request.url());
    if (host !== origin) return route.abort();
    if (!pathname.startsWith('/api/')) return route.continue();
    if (request.method() !== 'GET' && request.method() !== 'HEAD') {
      if (pathname === base + '/components' && request.method() === 'POST') {
        const pkg = verifyWebPackage(request.postDataJSON());
        const entry = {
          manifest: pkg.manifest,
          digest: createHash('sha256').update(packageText(pkg)).digest('hex'),
        };
        packages.set(base + '/components/' + entry.digest, pkg);
        items.push(entry);
        return route.fulfill({ json: entry });
      }
      if (pathname === base + '/commands' && request.method() === 'POST') {
        const command = request.postDataJSON();
        assert.equal(command.baseRevision, project.revision);
        const old = structuredClone(project),
          rev = project.revision;
        if (command.action === 'undo') {
          future.push(old);
          Object.assign(project, past.pop());
        } else if (command.action === 'redo') {
          past.push(old);
          Object.assign(project, future.pop());
        } else {
          past.push(old);
          Object.assign(project, applyOperations(project, command.operations));
        }
        project.revision = rev + 1;
        project.canUndo = !!past.length;
        project.canRedo = !!future.length;
        calls.push({
          action: command.action,
          ops: command.operations.map((o) => o.type),
          mode: project.graph.nodes.find((n) => n.id === scene.id)!.data.gameplayMode,
        });
        return route.fulfill({ json: project });
      }
      writes.push(request.method() + ' ' + pathname);
      return route.abort();
    }
    if (pathname === '/api/auth') return route.fulfill({ json: actor });
    if (pathname === '/api/projects') return route.fulfill({ json: [project] });
    if (pathname === base) return route.fulfill({ json: project });
    if (packages.has(pathname)) return route.fulfill({ json: packages.get(pathname) });
    if (pathname === base + '/components') return route.fulfill({ json: { items, nextOffset: null } });
    if (pathname === base + '/assets') return route.fulfill({ json: { assets: project.assets } });
    const item = originals.get(pathname);
    if (item) {
      const path = resolve(root, item.path);
      assert(path.startsWith(root + sep + 'assets' + sep));
      const range = /^bytes=(\d+)-(\d*)$/.exec(request.headers().range ?? '');
      if (item.type === 'video' && range) {
        const bytes = readFileSync(path);
        const from = Number(range[1]),
          to = Math.min(Number(range[2] || bytes.length - 1), bytes.length - 1);
        return route.fulfill({
          status: 206,
          headers: {
            'Accept-Ranges': 'bytes',
            'Content-Range': 'bytes ' + from + '-' + to + '/' + bytes.length,
          },
          contentType: 'video/mp4',
          body: bytes.subarray(from, to + 1),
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

  const dialog = page.locator('[data-timeline-panel]');
  const track = (id: string) => page.locator('[data-node-timeline-clip-id="' + id + '"]');

  try {
    const button = (name: string) => page.getByRole('button', { name, exact: true }).first();
    await page.goto(url, { timeout: 60000 });
    await track(click.id).waitFor();
    await button('交互').click();
    if (extra) {
      assert(await button('外部玩法').isDisabled());
      await shot('locked');
      await button('解锁轨道').click();
      await page.waitForTimeout(1600);
      assert(!(await button('外部玩法').isDisabled()));
      assert.equal(calls.length, 1);
      calls.length = 0;
    }
    await button('外部玩法').click();
    await button('移除原互动并切换').waitFor();
    await shot('impact');
    await dialog.getByRole('button', { name: '取消', exact: true }).click();
    assert.equal(calls.length, 0);
    await button('外部玩法').click();
    await button('移除原互动并切换').click();
    await page.locator('.ii-editor-library .scene-web-library').waitFor();
    assert.equal(calls[0].mode, 'external');
    await button('撤销').click();
    await track(click.id).waitFor();
    assert.equal(calls.at(-1)!.mode, 'native');
    await button('重做').click();
    await page.locator('.ii-editor-library .scene-web-library').waitFor();
    const lib = page.locator('.ii-editor-library .scene-web-library');
    if (extra) {
      const raw = JSON.parse(readFileSync('component-sdk/examples/web.json', 'utf8'));
      raw.manifest.resources = { pic: { type: 'image', label: '底图', required: true } };
      raw.manifest.params = { word: { type: 'label', label: '题名', default: '未设置' } };
      raw.files[0].content =
        '<style>body{margin:0}button{width:100%;height:100%;font-size:30px;color:white;background-size:cover}</style><button id="ok"></button><script>ii.ready.then(async({params,resources})=>{const image=new Image();image.src=resources.pic;await image.decode();const b=document.getElementById("ok");b.style.backgroundImage="url("+image.src+")";b.textContent=params.word;if(params.word==="试用参数")b.onclick=()=>ii.submit({exit:"done",outputs:{status:"done"}})})</script>';
      for (const version of ['1.0.0', '2.0.0']) {
        raw.manifest.packageVersion = version;
        if (version === '2.0.0') raw.manifest.exits.push('extra');
        const pkg = verifyWebPackage(raw);
        const digest = createHash('sha256').update(packageText(pkg)).digest('hex');
        packages.set(base + '/components/' + digest, pkg);
        items.push({ manifest: pkg.manifest, digest });
      }
      await page.reload();
      await button('交互').click();
      await button('独立试玩').click();
      await button('开始试玩').waitFor();
      assert(await button('开始试玩').isDisabled());
      assert.equal(await page.locator('[data-web-gameplay]').count(), 0);
      await shot('missing');
      const image = project.assets.find((x) => x.type === 'image')!;
      await page.getByLabel('题名', { exact: true }).fill('试用参数');
      await page.getByLabel(/底图/).selectOption(image.id);
      await button('开始试玩').click();
      const frame = page.locator('[data-web-gameplay]:not([inert]) iframe');
      await frame.waitFor();
      await page.waitForTimeout(900);
      await shot('bound');
      const rect = await frame.boundingBox();
      await page.mouse.click(rect.x + rect.width / 2, rect.y + rect.height / 2);
      await page.getByText('试玩结果 · done').waitFor();
      assert.equal(calls.length, 3);
      await button('关闭试玩').click();
      await button('插入播放头').click();
      await page.getByLabel('题名', { exact: true }).fill('实例参数');
      await page.getByLabel(/底图/).selectOption(image.id);
      const version = page.getByLabel('组件版本');
      await version.selectOption(items[1].digest);
      await button('应用版本').click();
      await page.waitForTimeout(1400);
      await version.selectOption(items[0].digest);
      await button('确认以上变化并应用').waitFor();
      await shot('downgrade');
      await button('确认以上变化并应用').click();
      await page.waitForTimeout(1600);
      await page.reload();
      await page.locator('[data-node-timeline-clip-id][data-type=button]').first().click();
      await page.waitForTimeout(500);
      assert.equal(await version.inputValue(), items[0].digest);
      assert.equal(await page.getByLabel('题名', { exact: true }).inputValue(), '实例参数');
      assert.equal(await page.getByLabel(/底图/).inputValue(), image.id);
      await shot('restored');
      assert.deepEqual(errors, []);
      assert.deepEqual(writes, []);
      if (out)
        writeFileSync(
          resolve(out, 'trace.json'),
          JSON.stringify(
            {
              chrome: browser.version(),
              errors,
              writes,
              calls,
              locked: true,
              resourceTrial: 'done',
              versions: ['1.0.0', '2.0.0', '1.0.0'],
              retained: true,
            },
            null,
            2,
          ),
        );
      return;
    }
    await lib.locator('input[type=file]').setInputFiles({
      name: 'finish.html',
      mimeType: 'text/html',
      buffer: Buffer.from('<button id="finish">完成</button>'),
    });
    await lib.getByPlaceholder('#finish').fill('#finish');
    await shot('html');
    await button('检查并导入').click();
    await button('插入播放头').waitFor();
    assert.equal(items[0].manifest.bindings?.['#finish'], 'done');
    await button('独立试玩').click();
    await page.locator('[data-web-gameplay]:not([inert]) iframe').waitFor();
    await shot('sandbox');
    const rect = await page.locator('[data-web-gameplay] iframe').boundingBox();
    await page.mouse.click(rect.x + 15, rect.y + 10);
    await page.getByText('试玩结果 · done', { exact: true }).waitFor();
    await shot('result');
    assert.equal(calls.length, 3);
    await button('关闭试玩').click();
    await button('插入播放头').click();
    await button('试玩此玩法').waitFor();
    await page.waitForTimeout(1800);
    await shot('installed');
    assert.equal(calls.at(-1)!.mode, 'external');
    assert(calls.at(-1)!.ops.includes('timeline.replace'));
    await page.reload();
    await page.locator('[data-node-timeline-clip-id][data-type=button]').first().click();
    await button('交互').click();
    await button('试玩此玩法').waitFor();
    await shot('reopen');
    const beforeOverlap = calls.length;
    await button('插入播放头').click();
    await page
      .getByText('此时已有外部玩法。请移到另一段空白时间再插入。', { exact: false })
      .first()
      .waitFor();
    await shot('overlap');
    await page.waitForTimeout(1200);
    assert.equal(calls.length, beforeOverlap);
    await page.locator('.scene-gameplay-error button').click();
    const handle = page.locator('.ic-zone span').first();
    const corner = await handle.boundingBox();
    assert(corner);
    await page.mouse.move(corner.x + 4, corner.y + 4);
    await page.mouse.down();
    await page.mouse.move(corner.x - 130, corner.y - 80, { steps: 10 });
    await page.mouse.up();
    await page.waitForTimeout(1500);
    assert.equal(calls.length, beforeOverlap + 1);
    const area = project.graph.nodes
      .find((n) => n.id === scene.id)!
      .data.timeline!.tracks.flatMap((t) => t.clips)
      .find((c) => c.type === 'button');
    assert(area?.type === 'button' && area.rect.width < 0.95 && area.rect.height < 0.95);
    await shot('resize');
    const original = project.graph.nodes.find((n) => n.id === scene.id)!;
    const originalText = JSON.stringify(original);
    const prior = new Set(project.graph.nodes.map((n) => n.id));
    await button('返回故事画布').click();
    const card = page.locator('[data-id="' + scene.id + '"] .story-card');
    await card.getByText('外部玩法', { exact: false }).first().waitFor();
    await page.waitForTimeout(600);
    await shot('story');
    await card.getByRole('button', { name: '编辑场景资料' }).click();
    await button('复制场景').click();
    await page.waitForTimeout(1400);
    const copy = project.graph.nodes.find((n) => !prior.has(n.id));
    assert.equal(copy?.data.gameplayMode, 'external');
    const clone = copy?.data.timeline?.tracks.flatMap((t) => t.clips).find((c) => c.type === 'button');
    assert(
      clone?.type === 'button' && clone.id !== area.id && clone.activity?.record !== area.activity?.record,
    );
    assert.equal(originalText, JSON.stringify(project.graph.nodes.find((n) => n.id === scene.id)));
    await shot('copy');
    assert.deepEqual(errors, []);
    assert.deepEqual(writes, []);
    if (out)
      writeFileSync(
        resolve(out, 'trace.json'),
        JSON.stringify(
          {
            chrome: browser.version(),
            calls,
            errors,
            writes,
            trial: 'done',
            overlapRejected: true,
            copyInheritedAndRekeyed: true,
            rect: area.rect,
          },
          null,
          2,
        ),
      );
    console.log(calls);
  } catch (e) {
    console.log(errors, writes, calls);
    console.log((await page.locator('body').innerText()).slice(0, 850));
    throw e;
  } finally {
    await browser.close();
  }
}
void main().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
