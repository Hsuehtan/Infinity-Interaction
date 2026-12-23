import { readFileSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { randomUUID } from 'node:crypto';
import { strict as assert } from 'node:assert';
import { provisionUser } from '../server/auth';
import { database } from '../server/db';
import { commitProjectImport } from '../server/project-import';
import { executeCommand, getProject } from '../server/projects';
import { uploadPackage } from '../server/interaction-packages';
const { chromium } = createRequire(import.meta.url)('playwright-core');
async function main() {
  const password = randomUUID(),
    actor = await provisionUser('workbench-' + randomUUID().slice(0, 12), password);
  const browser = await chromium.launch({ channel: 'chrome' });
  try {
    for (const key of (process.argv[2] || 'channel,balance').split(',')) {
      const folder = '../tasks/requirements/REQ-028-custom-interactions/evidence/' + key + '/';
      const raw = JSON.parse(readFileSync(folder + 'package.json', 'utf8'));
      const project = await commitProjectImport(
        actor,
        readFileSync(folder + 'base.backup.zip'),
        key + '.zip',
        randomUUID(),
      );
      if (key === 'channel')
        await executeCommand(actor, project.id, {
          action: 'edit',
          commandId: randomUUID(),
          baseRevision: 0,
          operations: ['s1', 's2'].map((source) => ({
            type: 'edge.connect',
            id: randomUUID(),
            source,
            sourceHandle: 'node:default',
            target: 's3',
          })),
        });
      const next = structuredClone(raw);
      next.manifest.packageVersion = '1.0.1';
      next.files[0].content += '\n// revision 2';
      await uploadPackage(actor, project.id, next);
      const page = await browser.newPage({
        viewport: { width: 1500, height: 980 },
        recordVideo: { dir: '/tmp/cc-videos' },
      });
      page.setDefaultTimeout(16000);
      page.on('pageerror', (e: Error) => console.log('error', e.message));
      page.on('response', (r: { status: () => number; url: () => string }) => {
        if (r.status() >= 400) console.log(r.status(), r.url());
      });
      page.on('console', (m: { type: () => string; text: () => string }) => {
        if (m.type() === 'error') console.log('console', m.text().slice(0, 200));
      });
      const url = 'http://127.0.0.1:3100/?id=' + project.id + '&scene=s0#studio';
      const btn = (name: string) => page.getByRole('button', { name, exact: true });
      const current = () => getProject(actor, project.id);
      const clips = (p: typeof project) =>
        p.graph.nodes[0].data.timeline!.tracks.flatMap((t) => t.clips).filter((c) => c.type === 'button');
      const log: Record<string, unknown> = {
        id: project.id,
        version: browser.version(),
        digest: JSON.parse(readFileSync(folder + 'receipt.json', 'utf8')).digest,
      };
      let workers = 0;
      page.on('worker', () => workers++);
      const wait = async (step: string, test: (p: typeof project) => boolean) => {
        for (let i = 0; i < 36; i++) {
          const p = await current();
          if (test(p)) {
            log[step] = p.revision;
            return p;
          }
          await page.waitForTimeout(200);
        }
        throw Error('No revision: ' + step);
      };
      const shot = (name: string) => page.screenshot({ path: folder + name + '.jpg', quality: 86 });
      const play = async (name: string) => {
        await btn('试玩当前场景').click();
        const action = async (id: string) => {
          await page.locator('[data-action="' + id + '"]').click();
          await page.waitForTimeout(100);
        };
        await page.locator('[data-action]').first().waitFor();
        const canvas = page.locator('.ii-component canvas');
        const box = await canvas.boundingBox();
        if (key === 'channel') {
          for (const [x, y] of [
            [0.1, 0.5],
            [0.3, 0.2],
            [0.7, 0.2],
            [0.9, 0.5],
          ]) {
            await page.mouse.click(box.x + box.width * x, box.y + box.height * y);
            await page.waitForTimeout(100);
          }
        } else {
          await action('switch');
          await action('right');
          await action('right');
        }
        await shot(name);
        await action('send');
        if (name === 'imported' && key === 'channel') {
          await btn('继续剧情').waitFor();
          await page.waitForTimeout(350);
          await shot('imported-review');
          await btn('继续剧情').click();
        }
        await canvas.waitFor({ state: 'detached' });
        await page.locator('button[aria-label=Info]').click();
        const end = await page.locator('.native-player').innerText();
        log[name] = end;
        assert.match(end, key === 'channel' ? (name === 'imported' ? /今日灌溉完成/ : /短渠/) : /摆稳了/);
      };
      try {
        await page.goto(url, { timeout: 60000 });
        await page.locator('[name=username]').fill(actor.username);
        await page.locator('[name=password]').fill(password);
        await page.locator('form button').last().click();
        await btn('交互').first().click();
        const library = page.locator('details.ic-editor');
        await library.locator('summary').first().click();
        await library.locator('input[type=file]').setInputFiles(folder + 'package.json');
        const card = library.locator('details').filter({ hasText: '1.0.0' }).first();
        await card.getByText('查看源码').click();
        await card.getByText('收起').click();
        const baseline = workers;
        await card.getByText('插入播放头').click();
        const saved = await wait('insert', (p) => clips(p).length === 1);
        const id = clips(saved)[0].id;
        const editor = page.locator('section.ic-editor');
        const asset = editor.getByLabel(/图片/).first();
        await asset.selectOption(project.assets[0].id);
        await wait('resource', (p) => JSON.stringify(clips(p)).includes(project.assets[0].id));
        const input = editor.getByLabel('操作说明');
        await input.fill('检查画面后确认');
        await input.press('Tab');
        await wait('hint', (p) => JSON.stringify(clips(p)).includes('检查画面后确认'));
        if (key === 'balance') {
          const f = editor.getByLabel(/容差/);
          await f.fill('0');
          await f.press('Tab');
          await wait('threshold', (p) => JSON.stringify(clips(p)).includes('"tolerance":0'));
        }
        const dest = editor.getByLabel('去向').first();
        await dest.selectOption('');
        await dest.selectOption('s1');
        await wait('linked', (p) => p.graph.edges.some((e) => e.target === 's1'));
        await shot('editor');
        await editor.getByLabel('组件版本').selectOption({ index: 0 });
        await btn('应用版本').click();
        await wait('upgrade', (p) => JSON.stringify(clips(p)).includes('1.0.1'));
        const undo = page.locator('.sidebar-save [aria-label=撤销]');
        await undo.click();
        await wait('revert', (p) => JSON.stringify(clips(p)).includes('1.0.0'));
        const target = page.locator('[data-node-timeline-clip-id="' + id + '"]');
        await target.click({ button: 'right' });
        await btn('复制副本').click();
        await wait('clone', (p) => clips(p).length === 2);
        await undo.click();
        await wait('undo', (p) => clips(p).length === 1);
        await page.locator('.sidebar-save [aria-label=重做]').click();
        await wait('redo', (p) => clips(p).length === 2);
        await undo.click();
        const final = await wait('final', (p) => clips(p).length === 1);
        log.workersBeforePreview = workers - baseline;
        assert.equal(workers, baseline);
        await page.reload();
        await target.waitFor();
        await play('private');
        assert.equal((await current()).revision, final.revision);
        const copy = await commitProjectImport(
          actor,
          readFileSync(folder + 'project.backup.zip'),
          key + '-import.zip',
          randomUUID(),
        );
        await page.goto(url.replace(project.id, copy.id));
        log.importedId = copy.id;
        await play('imported');
        await shot('private-end');
        writeFileSync(folder + 'workbench.json', JSON.stringify(log, null, 2));
        console.log('PASS', key);
      } catch (error) {
        await shot('editor-failure');
        console.log(log, (await page.locator('body').innerText()).slice(-500));
        throw error;
      } finally {
        const video = page.video();
        await page.close();
        await video.saveAs(folder + 'workbench.webm');
      }
    }
  } finally {
    await browser.close();
  }
}
main()
  .catch((e) => {
    console.error(e);
    process.exitCode = 1;
  })
  .finally(() => database().end());
