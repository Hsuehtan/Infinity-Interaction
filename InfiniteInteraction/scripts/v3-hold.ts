// AC-36. Import one background only. All interactions and edits go through the workbench.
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
import type { TemporalActivity } from '../shared/temporal';
const { chromium } = createRequire(import.meta.url)('playwright-core');
const dir = '../tasks/requirements/REQ-027-interactive-clips/evidence/v3/hold/';
async function main() {
  mkdirSync(dir, { recursive: true });
  const password = randomUUID(),
    actor = await provisionUser('area-' + randomUUID().slice(0, 10), password);
  const path = 'assets/archive.png',
    assetId = randomUUID(),
    title = '长按声筒 · 听辨信号';
  const bytes = zipSync({
    [path]: readFileSync(dir + '../../v2/source/archive.png'),
    [projectArchiveManifest]: strToU8(
      JSON.stringify({
        format: projectArchiveFormat,
        schemaVersion: projectArchiveVersion,
        title,
        assets: [{ id: assetId, type: 'image', name: '暗场', path, relativePath: path }],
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
          edges: [{ id: 'leave', source: 'desk', target: 'exit', sourceHandle: 'node:default' }],
        },
      }),
    ),
  });
  const project = await commitProjectImport(actor, bytes, 'desk.zip', randomUUID());
  const browser = await chromium.launch({ channel: 'chrome' });
  const context = await browser.newContext({ viewport: { width: 1500, height: 980 } });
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
  const saved = (p: typeof project) => clips(p)[0]?.activity as TemporalActivity;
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
  const field = async (label: string, value: string) => {
    const el = page.locator('.ic-target[open]').getByLabel(label, { exact: true }).first();
    await el.fill(value);
    if (!label.endsWith('色')) await el.press('Tab');
    await page.waitForTimeout(250);
  };
  try {
    await page.goto(url);
    await button('交互').click();
    await button('长按').click();
    const first = await wait('长按', (p) => saved(p)?.targets[0].action === 'hold');
    await shot('01-default');
    const root = page.locator('.ic-target[open]').first();
    await root.locator('select:has(option[value=release])').selectOption('release');
    await wait('蓄力松开', (p) => saved(p).targets[0].trigger === 'release');
    await field('松开上界', '2.8');
    await wait('上界', (p) => saved(p).targets[0].releaseBeforeSec === 2.8);
    await shot('02-release');
    await root.getByLabel('命中形状').selectOption('ellipse');
    await wait('椭圆', (p) => saved(p).targets[0].hit?.type === 'ellipse');
    await button('重画区域').click();
    const box = await page.locator('.ic-areas').boundingBox();
    await page.mouse.move(box.x + (285 * box.width) / 540, box.y + (290 * box.height) / 960);
    await page.mouse.down();
    await page.mouse.move(box.x + (501 * box.width) / 540, box.y + (510 * box.height) / 960, {
      steps: 10,
    });
    await page.mouse.up();
    await wait('圈选', (p) => saved(p).targets[0].rect.x > 0.5);
    const open = async (label: string) =>
      root.locator('summary').filter({ hasText: label }).first().click();
    await open('时窗与移动轨迹');
    await field('结束', '3.8');
    await wait('时窗', (p) => saved(p).targets[0].window?.[1] === 3.8);
    await root.getByRole('button', { name: /在播放头添加关键帧/ }).click();
    await wait('轨迹', (p) => !!saved(p).targets[0].frames?.length);
    await shot('03-timing');
    await open('时窗与移动轨迹');
    await open('名称、提示');
    await field('命中反馈', '已接通信号');
    const last = await wait('提示', (p) => saved(p).targets[0].feedback === '已接通信号');
    await page.reload();
    await page
      .locator('[data-node-timeline-clip-id="' + clips(first)[0].id + '"]')
      .first()
      .click();
    await root.waitFor();
    assert.deepEqual(saved(last), saved(await current()));
    assert.equal(await root.locator('select:has(option[value=release])').inputValue(), 'release');
    await shot('04-reopen');
    await button('试玩当前场景').click();
    const start = button('开始试玩');
    await page.locator('.native-player').or(start).first().waitFor();
    if (await start.isVisible()) await start.click();
    const zone = page.locator('.native-player .tp-zone');
    await zone.waitFor();
    const rect = await zone.boundingBox();
    await page.mouse.move(rect.x + rect.width * 0.5, rect.y + rect.height * 0.5);
    await page.mouse.down();
    const ring = zone.locator('svg[role=progressbar]');
    await ring.waitFor();
    await shot('05-ring');
    const progress = Number(await ring.getAttribute('aria-valuenow'));
    assert(progress > 0);
    await page.waitForTimeout(650);
    await page.mouse.up();
    await page.locator('.native-player').getByText('已接通信号', { exact: true }).waitFor();
    await shot('06-feedback');
    history.push({ progress, feedback: '已接通信号', revision });
    await editor.close();
    await page.video().saveAs(dir + 'editor.webm');
    writeFileSync(dir + 'history.json', JSON.stringify({ history, url }, null, 2));
  } catch (e) {
    console.error(
      e,
      await page
        .locator('body')
        .innerText()
        .then((s: string) => s.slice(-1250)),
    );
    await page.screenshot({ path: '/tmp/v3-hold-error.jpg' });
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
    process.exit(process.exitCode ?? 0);
  });
