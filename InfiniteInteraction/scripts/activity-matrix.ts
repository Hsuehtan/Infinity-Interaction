// Drive identical scene-local actions through MCP, imported private preview and local publication.
import { projectArchiveManifest } from '../shared/project-archive';
import { createRequire } from 'node:module';
import { randomUUID } from 'node:crypto';
import { strict as assert } from 'node:assert';
import { readFileSync, writeFileSync } from 'node:fs';
import { provisionUser } from '../server/auth';
import { database } from '../server/db';
import { createMcpToken, revokeMcpToken } from '../server/mcp/auth';
import { callMcpTool } from '../server/mcp/service';
import { mcpInputSchemas } from '../shared/mcp-contracts';
import { getProject } from '../server/projects';
import { commitProjectImport } from '../server/project-import';
import { exportProjectArchive } from '../server/project-export';
const { chromium } = createRequire(import.meta.url)('playwright-core');
const root = '../tasks/requirements/REQ-027-interactive-clips/evidence/';
const site = 'http://127.0.0.1:3100/';
const marker = '报告样本' + randomUUID().slice(0, 6);
type Step = [string, string?, unknown?, string?];
const steps: Record<string, Step[]> = {
  'IC12/horn': [
    ['open', 'photo', null, '翻看照片'],
    ['close', undefined, null, '关闭'],
    ['submit', undefined, null, '接通'],
  ],
  'IC22/clues': ['日期', '时间', '地点'].map((label, i): Step => ['order', 'row' + i, null, label]),
  'IC16/art': [
    ['set', 'sky', 'v0', '晴空蓝'],
    ['set', 'shop', 'v0', '砖红'],
    ['set', 'light', 'v0', '蜂蜜金'],
  ],
  'IC19/meal': [['set', 'amount', 'v0', '半勺']],
  'IC15/wps': [
    ['set', 'f0', '6月13日'],
    ['set', 'f1', '下午两点'],
    ['set', 'f2', '二楼培训室'],
    ['set', 'f3', marker],
    ['submit'],
    ['set', 'send', 'v1', '我的新稿'],
  ],
  'IC18/bridge': [
    ['set', 'guess', 4],
    ['set', 'paper', 'v0', '平放纸面'],
    ['submit'],
    ...Array.from({ length: 3 }, (_, i): Step => ['place', 'coin', { x: 0.5, y: 0.5 }, '硬币 · ' + i]),
    ['set', 'read', 2],
  ],
};
const expected = ['meet', 'end', 'second', 'tray0', 'new', 'flat2predict'];
const checks = ['video', 'img', '并排', '还有点饿', marker, '预测稳住几枚'];
async function main() {
  const pwd = randomUUID(),
    actor = await provisionUser('matrix-' + randomUUID().slice(0, 10), pwd);
  const token = await createMcpToken(actor, { name: 'IC matrix', expiresInDays: 1 });
  const browser = await chromium.launch({ channel: 'chrome' });
  const page = await browser.newPage({ viewport: { width: 1366, height: 850 } });
  page.setDefaultTimeout(12000);
  const errors: string[] = [];
  page.on('pageerror', (e: Error) => errors.push(e.message));
  const button = (name: string) => page.locator('.native-player').getByRole('button', { name, exact: true });
  const rows = [];
  try {
    await page.goto(site);
    await page.locator('[name=username]').fill(actor.username);
    await page.locator('[name=password]').fill(pwd);
    await page.locator('form button').last().click();
    await page.locator('[name=password]').waitFor({ state: 'hidden' });
    for (const [index, [key, actions]] of Object.entries(steps).entries()) {
      const dir = root + key + '/';
      const receipt = JSON.parse(readFileSync(dir + 'receipt.json', 'utf8'));
      const project = await commitProjectImport(
        actor,
        readFileSync(dir + 'project.backup.zip'),
        'matrix.zip',
        randomUUID(),
      );
      const first = project.graph.nodes.find((n) => n.type === 'start')!.id;
      let sceneId = first;
      const commands = [],
        kinds = new Set<string>();
      if (actions.at(-1)?.[0] !== 'submit') actions.push(['submit']);
      for (const [action, targetId, value] of actions) {
        const clip = project.graph.nodes
          .find((n) => n.id === sceneId)!
          .data.timeline!.tracks.flatMap((t) => t.clips)
          .find((c) => c.type === 'button')!;
        assert(clip.type === 'button' && clip.activity?.version === 1);
        assert(!('preset' in clip.activity), '项目中不应残留业务预设');
        for (const target of clip.activity.targets) kinds.add(target.kind);
        commands.push({
          type: 'activity',
          action,
          targetId,
          value: value ?? undefined,
          sceneId,
          interactionId: clip.id,
          expect: action === 'submit' ? { submissions: 1, rejected: false } : { rejected: false },
        });
        if (action === 'submit') {
          const exit = ['serve', 'start'].includes(sceneId) ? (sceneId === 'serve' ? 's0' : 'flat') : 'go';
          sceneId = project.graph.edges.find(
            (e) => e.source === sceneId && e.sourceHandle === 'activity:' + clip.id + ':' + exit,
          )!.target;
        }
      }
      assert.equal(sceneId, expected[index]);
      const name = 'mcp_simulate_playthrough';
      const sim = (
        await callMcpTool(
          { ...actor, tokenId: token.id },
          name,
          mcpInputSchemas[name].parse({ projectId: project.id, expectedRevision: 0, steps: commands }),
        )
      ).data;
      assert.deepEqual(sim.issues, []);
      assert.equal(sim.final.sceneId, sceneId);
      assert(!JSON.stringify(sim).includes(marker));
      const views = [];
      for (const mode of ['private', 'published']) {
        const priv = mode === 'private';
        await page.goto(
          site + (priv ? '?id=' + project.id + '&scene=' + first + '#studio' : 'p/' + receipt.versionId),
        );
        await page
          .getByRole('button', { name: priv ? '试玩当前场景' : '开始体验', exact: true })
          .first()
          .click();
        const stage = page.locator('.ic-stage');
        await stage.waitFor();
        for (const [action, id, value, label] of actions) {
          if (action === 'place') {
            await button(label!).click();
            await button('放到这里').click();
            const count = Number(label!.slice(-1)) + 1;
            await page.waitForFunction((n: number) => {
              const layer = document.querySelector<HTMLVideoElement>('video.ic-layer');
              return (
                layer &&
                layer.currentTime > 0 &&
                document.querySelector('.ic-stage')?.textContent?.includes('硬币 · ' + n)
              );
            }, count);
          } else if (action === 'submit') await stage.locator('.ic-submit').click();
          else if (label) await button(label).click();
          else {
            const input = stage.locator('input').nth(id!.startsWith('f') ? Number(id!.slice(1)) : 0);
            await input.fill(String(value));
            await input.press('Enter');
          }
        }
        if (index === 0 || index === 1) {
          await stage.waitFor({ state: 'hidden' });
          await page
            .locator('.native-player ' + checks[index])
            .first()
            .waitFor();
        } else await stage.getByText(checks[index], { exact: false }).first().waitFor();
        assert.deepEqual(errors, []);
        views.push(mode);
      }
      assert.equal((await getProject(actor, project.id)).revision, 0);
      const archive = await exportProjectArchive(actor, project.id);
      const { unzipSync } = await import('fflate');
      assert(!Buffer.from(unzipSync(archive)[projectArchiveManifest]).includes(marker));
      rows.push({
        key,
        projectId: project.id,
        version: receipt.versionId,
        kinds: [...kinds],
        views,
        sceneId,
        trace: sim.trace,
        revision: 0,
      });
      console.log('PASS', key, sceneId);
      writeFileSync(
        root + (process.env.II_V2_REGRESSION ? 'v2/legacy-matrix.json' : 'matrix.json'),
        JSON.stringify(rows, null, 2),
      );
    }
  } finally {
    await browser.close();
    await revokeMcpToken(actor, token.id);
  }
}
main()
  .catch((e) => {
    console.error(
      String(e).replaceAll(marker, '[redacted]').slice(0, 400),
      e.stack
        ?.split('\n')
        .filter((s: string) => s.includes('activity-matrix.ts'))
        .slice(0, 2),
    );
    process.exitCode = 1;
  })
  .finally(() => database().end());
