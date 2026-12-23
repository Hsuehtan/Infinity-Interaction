import { withActivitySupport } from '../shared/activity-client';
import { freezeVersion, checkPublication } from '../server/publishing/service';
// Exercise the real local editor using a new fixture user and the published sample archive.
import { strict as assert } from 'node:assert';
import { randomUUID } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { provisionUser } from '../server/auth';
import { database } from '../server/db';
import { commitProjectImport } from '../server/project-import';
import { getProject, executeCommand } from '../server/projects';
import { createMcpToken, revokeMcpToken } from '../server/mcp/auth';
import { callMcpTool } from '../server/mcp/service';
import { activityRoutes } from '../shared/activity';
const { chromium } = createRequire(import.meta.url)('playwright-core');
const dir = '../tasks/requirements/REQ-027-interactive-clips/evidence/IC12/horn/';
async function main() {
  const password = randomUUID(),
    actor = await provisionUser('ic27-' + randomUUID().slice(0, 12), password);
  const source = readFileSync(dir + 'project.backup.zip');
  const project = await commitProjectImport(actor, source, 'horn.zip', randomUUID());
  const original = project.graph.nodes.find((n) => n.id === 'desk')!.data.timeline!;
  const originalClip = original.tracks.flatMap((t) => t.clips).find((c) => c.type === 'button')!;
  assert(originalClip.type === 'button' && originalClip.activity?.version===1);
  const clear = structuredClone(original);
  clear.tracks = clear.tracks.filter((t) => t.type !== 'interaction');
  const remove = project.graph.edges
    .filter((e) => e.source === 'desk')
    .map((e) => ({ type: 'edge.disconnect', source: 'desk', sourceHandle: e.sourceHandle }));
  await executeCommand(actor, project.id, {
    action: 'edit',
    baseRevision: 0,
    commandId: randomUUID(),
    operations: [...remove, { type: 'timeline.replace', id: 'desk', timeline: clear }],
  });
  const browser = await chromium.launch({ channel: 'chrome' });
  const page = await browser.newPage({ viewport: { width: 1500, height: 980 } });
  const url = 'http://127.0.0.1:3100/?id=' + project.id + '&scene=desk#studio';
  page.setDefaultTimeout(20000);
  const current = () => getProject(actor, project.id);
  const wait = async (test: (p: typeof project) => boolean) => {
    for (let i = 0; i < 50; i++) {
      const p = await current();
      if (test(p)) return p;
      await page.waitForTimeout(200);
    }
    throw Error('未收到预期修订');
  };
  const button = (name: string) =>
    (['翻看照片', '关闭', '试听', '接通'].includes(name) ? page.locator('.native-player') : page).getByRole(
      'button',
      { name, exact: true },
    );
  const shot = (name: string) => page.screenshot({ path: dir + name + '.jpg', quality: 80 });
  const field = async (label: string, value: string, i = 0) => {
    const el = page.locator('.ic-editor').getByLabel(label).nth(i);
    await el.fill(value);
    await el.press('Tab');
    await page.waitForTimeout(160);
  };
  const token = await createMcpToken(actor, { name: 'IC09 local', expiresInDays: 1 });
  const mcp = { ...actor, tokenId: token.id };
  try {
    await page.goto(url, { timeout: 60000 });
    await page.locator('[name=username]').fill(actor.username);
    await page.locator('[name=password]').fill(password);
    await page.locator('form button').last().click();
    await button('交互').first().click();
    await page.locator('.ic-add').filter({hasText:'同镜查验'}).click();
    await page.locator('.ic-editor').waitFor();
    await wait((p) => p.revision > 1);
    await field('操作提示', '展柜调查');
    await field('对象名称', '翻看照片');
    await field('即时反馈', '照片中，中筒连着绿线。');
    await page
      .locator('.ic-editor')
      .getByLabel('局部预览')
      .first()
      .selectOption(originalClip.activity.targets[0].assetId);
    await page.locator('.ic-editor details summary').nth(1).click();
    await field('即时反馈', '轻颤沿着绿线传到中筒。', 1);
    await page
      .locator('.ic-editor')
      .getByLabel('局部预览')
      .nth(1)
      .selectOption(originalClip.activity.targets[1].assetId);
    const zone = page.locator('.ic-zone').first(),
      box = await zone.boundingBox();
    await page.mouse.move(box.x + 5, box.y + 5);
    await page.mouse.down();
    await page.mouse.move(box.x + 20, box.y + 40, { steps: 5 });
    await page.mouse.up();
    await shot('editor');
    await field('提交按钮', '接通');
    await button('＋ 取消').click();
    for (const [i, to] of ['meet', 'LATE'].entries()) {
      const select = page.locator('.ic-editor select[aria-label=去向]').nth(i);
      await select.selectOption('');
      await page.waitForTimeout(200);
      await select.selectOption(to);
      await page.waitForTimeout(300);
    }
    const base = await wait((p) => p.graph.edges.filter((e) => e.source === 'desk').length === 2);
    const acts = (p: typeof project) =>
      p.graph.nodes
        .find((n) => n.id === 'desk')!
        .data.timeline!.tracks.flatMap((t) => t.clips)
        .filter((c) => c.type === 'button' && c.activity?.version===1);
    const id = acts(base)[0].id;
    const target = (key: string) => page.locator('[data-node-timeline-clip-id="' + key + '"]');
    const playhead = page.locator('[data-node-timeline-playhead]');
    const pos = await playhead.boundingBox();
    await page.mouse.move(pos.x + 8, pos.y + 6);
    await page.mouse.down();
    await page.mouse.move(pos.x + 55, pos.y + 6, { steps: 4 });
    await page.mouse.up();
    await target(id).click();
    await page.waitForTimeout(800);
    assert.equal((await current()).revision, base.revision);
    await field('起点 / 秒', '0.25');
    const moved = await wait((p) => acts(p)[0].startTime === 0.25);
    await target(id).click({ button: 'right' });
    await button('复制副本').click();
    const copiedClip = await wait((p) => acts(p).length === 2);
    const cloneId = acts(copiedClip).find((c) => c.id !== id)!.id;
    await target(cloneId).click({ button: 'right' });
    await button('删除').last().click();
    const removed = await wait((p) => p.revision > copiedClip.revision && acts(p).length === 1);
    const undo = page.locator('.sidebar-save [aria-label=撤销]');
    await undo.click();
    const restored = await wait((p) => p.revision > removed.revision && acts(p).length === 2);
    assert.deepEqual(acts(restored), acts(copiedClip));
    await page.reload();
    await target(cloneId).waitFor();
    assert.deepEqual(acts(await current()), acts(copiedClip));
    await undo.click();
    await wait((p) => acts(p).length === 1);
    await undo.click();
    await wait((p) => acts(p)[0].startTime === 0);
    await button('返回故事画布').click();
    await page.locator('.react-flow__node[data-id=desk] [aria-label=编辑场景资料]').click();
    const output = page.locator('.scene-output-row select[aria-label=继续]');
    assert.equal(await output.inputValue(), 'meet');
    await output.selectOption('YES');
    const rewired = await wait((p) => p.graph.edges.some((e) => e.source === 'desk' && e.target === 'YES'));
    await shot('story');
    await page.goto(url);
    await target(id).click();
    const exit = page.locator('.ic-editor select[aria-label=去向]').first();
    assert.equal(await exit.inputValue(), 'YES');
    await exit.selectOption('meet');
    const saved = await wait(
      (p) =>
        p.revision > rewired.revision &&
        p.graph.edges.some((e) => e.source === 'desk' && e.target === 'meet'),
    );
    writeFileSync(
      dir + 'canvas.json',
      JSON.stringify(
        {
          project: project.id,
          id,
          cloneId,
          base: base.revision,
          moved: moved.revision,
          copied: copiedClip.revision,
          removed: removed.revision,
          restored: restored.revision,
          rewired: rewired.revision,
          saved: saved.revision,
        },
        null,
        2,
      ),
    );
    await page.reload();
    await button('试玩当前场景').click();
    await button('翻看照片').click();
    await button('关闭').click();
    await shot('private');
    await button('接通').click();
    await page.locator('.native-player video').waitFor();
    await page.waitForTimeout(500);
    const after = await current();
    assert.equal(after.revision, saved.revision);
    const read = async (expectedRevision: number) =>
      (
        await callMcpTool(mcp, 'mcp_get_scene', {
          projectId: project.id,
          sceneId: 'desk',
          expectedRevision,
          view: 'clips',
        })
      ).data.items.find((c: any) => c.activity);
    const before = await read(saved.revision);
    assert.notEqual(before.activity.targets[0].rect.x, 0.12);
    const request = {
      projectId: project.id,
      baseRevision: saved.revision,
      summary: '补充照片说明',
      idempotencyKey: randomUUID(),
      operations: [
        {
          type: 'activity.target.patch',
          sceneId: 'desk',
          interactionId: before.id,
          targetId: 'photo',
          feedback: '绿色软线从中筒伸出。',
        },
      ],
    };
    const support = await withActivitySupport(
      async () => (await callMcpTool(mcp, 'mcp_get_account', {})).data,
      'inspect',
      ['open', 'close', 'submit', 'cancel'],
      async () => (await callMcpTool(mcp, 'mcp_create_edit_proposal', request)).data,
    );
    if (!support.ok) throw new Error(support.message);
    const proposal = support.result;
    await callMcpTool(mcp, 'mcp_apply_proposal', {
      proposalId: proposal.id,
      expectedPayloadHash: proposal.payloadHash,
    });
    const result = await read(saved.revision + 1);
    before.activity.targets[0].feedback = request.operations[0].feedback;
    assert.deepEqual(result.activity, before.activity);
    const second = await commitProjectImport(actor, source, 'mcp.zip', randomUUID());
    const c = second.graph.nodes
      .find((n) => n.id === 'desk')!
      .data.timeline!.tracks.flatMap((t) => t.clips)
      .find((c) => c.type === 'button')!;
    assert(c.type === 'button' && c.activity?.version===1);
    const version = await freezeVersion(actor, second.id, { commandId: randomUUID(), sourceRevision: 0 });
    const frozen = async () =>
      (await database().query('SELECT snapshot FROM published_versions WHERE id=$1', [version.id])).rows[0]
        .snapshot;
    const initial = await frozen();
    const operations = [
      { type: 'interaction.remove', sceneId: 'desk', interactionId: 'desk' },
      {
        type: 'activity.upsert',
        sceneId: 'desk',
        interactionId: 'new:desk',
        relatedMediaClipId: 'desk-main',
        startTime: 0,
        duration: 0.5,
        label: c.label,
        activity: c.activity,
        connections: activityRoutes(c.activity).map((r) => ({
          exitId: r.id,
          targetSceneId: r.id === 'go' ? 'meet' : 'LATE',
        })),
      },
    ];
    const other = (
      await callMcpTool(mcp, 'mcp_create_edit_proposal', {
        projectId: second.id,
        baseRevision: 0,
        idempotencyKey: randomUUID(),
        summary: '重新装配声筒调查',
        operations,
      })
    ).data;
    await callMcpTool(mcp, 'mcp_apply_proposal', {
      proposalId: other.id,
      expectedPayloadHash: other.payloadHash,
    });
    await page.goto(url.replace(project.id, second.id));
    await button('试玩当前场景').click();
    await button('试听').click();
    await button('关闭').click();
    await button('接通').click();
    await page.locator('.native-player video').waitFor();
    writeFileSync(
      dir + 'editor.json',
      JSON.stringify(
        { request, revision: saved.revision + 1, result, second: second.id, idMap: other.idMap, operations },
        null,
        2,
      ),
    );
    const change = async (baseRevision: number, operations: unknown[]) => {
      const prop = (
        await callMcpTool(mcp, 'mcp_create_edit_proposal', {
          projectId: second.id,
          baseRevision,
          idempotencyKey: randomUUID(),
          summary: '测试校对',
          operations,
        })
      ).data;
      await callMcpTool(mcp, 'mcp_apply_proposal', {
        proposalId: prop.id,
        expectedPayloadHash: prop.payloadHash,
      });
    };
    const photo = c.activity.targets[0].assetId;
    assert(photo);
    await change(1, [{ type: 'media.replace', sceneId: 'desk', clipId: 'desk-main', assetId: photo }]);
    const replaced = await getProject(actor, second.id);
    const desk = replaced.graph.nodes.find((n) => n.id === 'desk')!;
    const updated = desk.data.timeline!.tracks.flatMap((t) => t.clips).find((c) => c.type === 'button')!;
    assert(updated.type === 'button' && updated.reviewRequired === 'position');
    const command = (baseRevision: number, action: string, operations: any[] = []) =>
      executeCommand(actor, second.id, { commandId: randomUUID(), baseRevision, action, operations });
    const undone = await command(2, 'undo');
    assert.equal(undone.revision, 3);
    const duplicate = randomUUID();
    const copied = await command(3, 'edit', [
      { type: 'scene.copy', sourceId: 'desk', id: duplicate, position: { x: 100, y: 700 } },
    ]);
    const clone = copied.graph.nodes
      .find((n) => n.id === duplicate)!
      .data.timeline!.tracks.flatMap((t) => t.clips)
      .find((c) => c.type === 'button')!;
    assert(
      clone.type === 'button' &&
        clone.activity &&
        clone.id !== updated.id &&
        clone.activity.record !== c.activity.record,
    );
    assert.equal(copied.graph.edges.filter((e) => e.source === duplicate).length, 2);
    const deleted = await command(4, 'edit', [{ type: 'scene.delete', id: duplicate }]);
    assert.deepEqual((await command(5, 'undo')).graph, copied.graph);
    assert.deepEqual((await command(6, 'redo')).graph, deleted.graph);
    const edge = undone.graph.edges.find((e) => e.source === 'desk')!;
    await command(7, 'edit', [
      ...deleted.graph.edges
        .filter((e) => e.source === duplicate)
        .map((e) => ({ type: 'edge.disconnect', source: duplicate, sourceHandle: e.sourceHandle })),
      { type: 'edge.disconnect', source: 'desk', sourceHandle: edge.sourceHandle },
    ]);
    const check = await checkPublication(actor, second.id);
    assert(!check.canPublish);
    await command(8, 'undo');
    assert.deepEqual(await frozen(), initial);
    writeFileSync(
      dir + 'regression.json',
      JSON.stringify(
        {
          project: second.id,
          version: version.id,
          review: updated.reviewRequired,
          duplicate,
          clone: clone.id,
          record: clone.activity.record,
          disconnected: check.issues,
          finalRevision: 9,
          frozenUnchanged: true,
        },
        null,
        2,
      ),
    );
    console.log('PASS editor + MCP');
  } catch (e) {
    await shot('editor-error');
    console.error(
      String(e).slice(0, 600),
      await page
        .locator('body')
        .innerText()
        .then((s: string) => s.slice(-420)),
    );
    process.exitCode = 1;
  } finally {
    await browser.close();
    await revokeMcpToken(actor, token.id);
  }
}
main()
  .catch((e) => {
    console.error(e.message);
    process.exitCode = 1;
  })
  .finally(() => database().end());
