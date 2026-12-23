// Interactive acceptance against an isolated project imported from the AP14 sample.
import { strict as assert } from 'node:assert';
import { createRequire } from 'node:module';
import { readFileSync, writeFileSync } from 'node:fs';
import { randomUUID } from 'node:crypto';
import { database } from '../server/db';
import { provisionUser } from '../server/auth';
import { commitProjectImport } from '../server/project-import';
import { getProject, executeCommand } from '../server/projects';
import { checkPublication } from '../server/publishing/service';
const { chromium } = createRequire(import.meta.url)('playwright-core');
const dir = '../tasks/requirements/REQ-029-advanced-play/evidence/AP14/horn/';
async function main() {
  const password = randomUUID(),
    actor = await provisionUser('ap06-' + randomUUID().slice(0, 10), password);
  const project = await commitProjectImport(
    actor,
    readFileSync(dir + 'project.backup.zip'),
    'timed.zip',
    randomUUID(),
  );
  const timeline = structuredClone(project.graph.nodes.find((n) => n.id === 'meet')!.data.timeline!);
  timeline.tracks = timeline.tracks.filter((t) => t.type !== 'interaction');
  await executeCommand(actor, project.id, {
    action: 'edit',
    baseRevision: 0,
    commandId: randomUUID(),
    operations: [
      ...project.graph.edges.map((e) => ({
        type: 'edge.disconnect',
        source: e.source,
        sourceHandle: e.sourceHandle,
      })),
      { type: 'timeline.replace', id: 'meet', timeline },
    ],
  });
  const browser = await chromium.launch({ channel: 'chrome' }),
    page = await browser.newPage({ viewport: { width: 1460, height: 940 } });
  const host = 'http://127.0.0.1:3100/?id=' + project.id + '&scene=meet#studio';
  const current = () => getProject(actor, project.id);
  const clips = (p: typeof project) =>
    p.graph.nodes
      .find((n) => n.id === 'meet')!
      .data.timeline!.tracks.flatMap((t) => t.clips)
      .filter((c) => c.type === 'button');
  const read = (p: typeof project) => {
    const c = clips(p)[0];
    return c?.type === 'button' && c.activity?.version === 2 && c.activity.kind === 'native'
      ? c.activity
      : undefined;
  };
  const results: Record<string, unknown> = { id: project.id };
  const wait = async (step: string, f: (p: typeof project) => boolean) => {
    for (let i = 0; i < 40; i++) {
      const p = await current();
      if (f(p)) {
        results[step] = p.revision;
        return p;
      }
      await page.waitForTimeout(150);
    }
    throw Error(step + ' 未收到预期修订');
  };
  const shot = (name: string) => page.screenshot({ path: dir + name + '.jpg', quality: 87 });
  const btn = (name: string) => page.getByRole('button', { name, exact: true });
  const editor = page.locator('.ic-editor');
  const field = async (name: string, value: string) => {
    const input = editor.getByLabel(name, { exact: true }).first();
    await input.fill(value);
    await input.press('Tab');
    await page.waitForTimeout(250);
  };
  page.setDefaultTimeout(9000);
  try {
    await page.goto(host, { timeout: 45000 });
    await page.locator('[name=username]').fill(actor.username);
    await page.locator('[name=password]').fill(password);
    await page.locator('form button').last().click();
    await btn('交互').first().click();
    await page.locator('.ic-timed-add').click();
    const p = await wait('created', (p) => !!read(p));
    const clipId = clips(p)[0].id;
    const target = page.locator('[data-node-timeline-clip-id="' + clipId + '"]');
    await field('占轨 / 秒', '4');
    await field('按住秒数', '0.7');
    await editor.getByLabel('关联画面').selectOption('meet-main');
    await wait('associated', (p) => clips(p)[0].reviewRequired === 'position');
    await btn('已复核位置及时机').click();
    const linked = await wait('verified', (p) => !clips(p)[0].reviewRequired);
    const box = await page.locator('.ic-zone').first().boundingBox();
    await page.mouse.move(box.x + 5, box.y + 5);
    await page.mouse.down();
    await page.mouse.move(box.x + 20, box.y + 15, { steps: 6 });
    await page.mouse.up();
    await wait('moved', (p) => read(p)!.targets[0].rect.x !== read(linked)!.targets[0].rect.x);
    await editor.getByRole('button', { name: /在播放头添加关键帧/ }).click();
    const keyframed = await wait('frame', (p) => !!read(p)?.targets[0].frames?.length);
    await shot('editor');
    const pos = await page.locator('[data-node-timeline-ruler]').boundingBox();
    await page.mouse.move(pos.x + 55, pos.y + 6);
    await page.mouse.down();
    await page.mouse.move(pos.x + 130, pos.y + 6, { steps: 6 });
    await page.mouse.up();
    await page.waitForTimeout(650);
    assert.equal((await current()).revision, keyframed.revision);
    await editor.getByRole('button', { name: /在播放头添加关键帧/ }).click();
    const moved = await wait('second', (p) => read(p)?.targets[0].frames?.length === 2);
    await shot('trajectory');
    await target.click({ button: 'right', position: { x: 184, y: 15 } });
    await btn('复制副本').click();
    const clone = await wait('clone', (p) => clips(p).length === 2);
    assert.notEqual(clips(clone)[0].activity?.record, clips(clone)[1].activity?.record);
    const undo = page.locator('.sidebar-save [aria-label=撤销]');
    await undo.click();
    const restored = await wait('undo', (p) => clips(p).length === 1);
    assert.deepEqual(clips(restored), clips(moved));
    await page.reload();
    await target.waitFor();
    await page.waitForTimeout(350);
    const clipBox = await target.boundingBox();
    await page.mouse.click(clipBox.x + 96, clipBox.y + 16);
    assert.deepEqual(clips(await current()), clips(moved));
    await field('按住秒数', '4');
    await wait('invalid', (p) => read(p)?.targets[0].holdSec === 4);
    const check = await checkPublication(actor, project.id);
    assert(check.issues.some((issue) => issue.code === 'TEMPORAL'));
    results.invalidIssues = check.issues;
    await shot('invalid');
    await field('按住秒数', '0.8');
    await wait('fixed', (p) => read(p)?.targets[0].holdSec === 0.8);
    for (const [i, to] of ['YES', 'LATE'].entries()) {
      const sel = editor.locator('[aria-label=去向]').nth(i);
      await sel.selectOption('');
      await page.waitForTimeout(250);
      await sel.selectOption(to);
      await page.waitForTimeout(250);
    }
    const final = await wait('final', (p) => p.graph.edges.length === 2);
    const passed = await checkPublication(actor, project.id);
    assert(passed.canPublish, JSON.stringify(passed.issues));
    await page.reload();
    await btn('试玩当前场景').click();
    await page.locator('.tp-object').first().waitFor();
    await shot('preview');
    await page.locator('.tp-object').first().focus();
    await page.keyboard.down('Space');
    await page.waitForTimeout(1100);
    await page.keyboard.up('Space');
    assert.equal((await current()).revision, final.revision);
    await shot('preview-after');
    results.clip = clips(final)[0];
    results.output = final.graph.edges;
    results.browser = browser.version();
    writeFileSync(dir + 'editor.json', JSON.stringify(results, null, 2));
    console.log('PASS AP06', project.id, final.revision);
  } catch (e) {
    await shot('editor-failure');
    console.log(results);
    throw e;
  } finally {
    await browser.close();
  }
}
main()
  .catch((e) => {
    console.error(
      e.message.slice(0, 1400),
      e.stack
        ?.split('\n')
        .filter((s: string) => s.includes(' at '))
        .slice(0, 2),
    );
    process.exitCode = 1;
  })
  .finally(() => database().end());
