import { projectArchiveManifest } from '../shared/project-archive';
import { writeMcpAudit } from '../server/mcp/audit';
import { playbackSnapshot } from '../server/publishing/snapshot';
import { strict as assert } from 'node:assert';
import { createRequire } from 'node:module';
import { readFileSync, writeFileSync } from 'node:fs';
import { randomUUID } from 'node:crypto';
import { database } from '../server/db';
import { provisionUser } from '../server/auth';
import { commitProjectImport } from '../server/project-import';
import { exportProjectArchive } from '../server/project-export';
import { getProject } from '../server/projects';
import { createMcpToken, revokeMcpToken } from '../server/mcp/auth';
import { callMcpToolV2, envelopeV2 } from '../server/mcp/v2/service';
import { mcpInputSchemasV2, mcpOutputSchemasV2, type McpV2ToolName } from '../shared/mcp-contracts-v2';
import { strFromU8, unzipSync } from 'fflate';
import { initialCheckpoints } from '../shared/checkpoint-policy';
const { chromium } = createRequire(import.meta.url)('playwright-core');
const dir = '../tasks/requirements/REQ-029-advanced-play/evidence/AP15/';
const site = 'http://127.0.0.1:3100/';
async function main() {
  const password = randomUUID(),
    actor = await provisionUser('preview-' + randomUUID().slice(0, 10), password);
  const project = await commitProjectImport(
    actor,
    readFileSync(dir + 'project.backup.zip'),
    'gallery.zip',
    randomUUID(),
  );
  const token = await createMcpToken(actor, { name: 'AP15 preview', expiresInDays: 1 });
  const mcp = { ...actor, tokenId: token.id };
  const invoke = async (name: McpV2ToolName, input: unknown) => {
    const result = await callMcpToolV2(mcp, name, mcpInputSchemasV2[name].parse(input));
    mcpOutputSchemasV2[name].parse(envelopeV2(result.data, randomUUID(), result.warnings));
    return result.data;
  };
  const browser = await chromium.launch({ channel: 'chrome' });
  const page = await browser.newPage({ viewport: { width: 1440, height: 960 } });
  page.setDefaultTimeout(16000);
  const button = (name: string) =>
    (name === '退出' ? page.locator('.native-player') : page)
      .getByRole('button', { name, exact: true })
      .first();
  const click = async (name: string) => button(name).click();
  const shot = async (name: string) => {
    await page.waitForTimeout(200);
    await page.screenshot({ path: dir + name + '.jpg', quality: 85 });
  };
  const read = async (revision: number) =>
    invoke('mcp_get_checkpoint_policy', { projectId: project.id, expectedRevision: revision });
  try {
    const old = await read(0);
    assert.deepEqual(old.policy, project.checkpoints);
    const policy = {
      ...initialCheckpoints,
      enabled: true,
      clips: [
        { nodeId: 'firstresult', clipId: 'firstresult', before: 'off', after: 'auto', sensitive: true },
      ],
    };
    const proposal = await invoke('mcp_create_edit_proposal', {
      projectId: project.id,
      baseRevision: 0,
      summary: '将观展笔记设为敏感片段',
      idempotencyKey: randomUUID(),
      operations: [{ type: 'checkpoints.set', policy }],
    });
    const apply = { proposalId: proposal.id, expectedPayloadHash: proposal.payloadHash };
    await invoke('mcp_apply_proposal', apply);
    await invoke('mcp_apply_proposal', apply);
    assert.deepEqual((await read(1)).policy, policy);
    const url = site + '?id=' + project.id + '#play';
    await page.goto(url, { timeout: 80000 });
    await page.locator('[name=username]').fill(actor.username);
    await page.locator('[name=password]').fill(password);
    await page.locator('form button').last().click();
    await click('开始试玩');
    await click('在此设备记住进度');
    for (const label of ['晴空蓝', '砖红', '蜂蜜金', '挂上展墙', '本机进度']) await click(label);
    await page.getByText('当前片段禁止保存。').waitFor();
    assert(await button('保存进度').isDisabled());
    await shot('sensitive');
    await click('返回游戏');
    await click('退出');
    await click('继续游戏');
    await button('晴空蓝').waitFor();
    await click('退出');
    await click('返回编辑器');
    await click('项目');
    await page.getByText('按场景调整存档').click();
    await page.getByLabel('检查点场景').selectOption('firstresult');
    const checkbox = page.getByLabel('敏感片段', { exact: false });
    await checkbox.uncheck();
    await shot('settings');
    await click('保存存档策略');
    for (let i = 0; i < 50 && (await getProject(actor, project.id)).revision === 1; i++)
      await page.waitForTimeout(100);
    const updated = await read(2);
    assert(!updated.policy.clips[0].sensitive);
    await page.goto(url);
    await click('开始试玩');
    await click('在此设备记住进度');
    for (const name of ['晴空蓝', '砖红', '蜂蜜金', '挂上展墙', '天空与屋顶', '关闭']) await click(name);
    await shot('private');
    await page.reload();
    await click('开始试玩');
    await click('继续游戏');
    assert.equal(await button('天空与屋顶').getAttribute('aria-pressed'), 'false');
    await shot('private-resume');
    const marker = 'FREE-' + randomUUID().slice(0, 10);
    const step = (sceneId: string, action: string, targetId?: string, value?: string) => ({
      type: 'activity',
      sceneId,
      interactionId: sceneId,
      action,
      targetId,
      value,
    });
    const steps = [
      ...['sky', 'shop', 'light'].map((k) => step('first', 'set', k, 'v0')),
      step('first', 'submit'),
      step('firstresult', 'open', 'corner'),
      { type: 'save', sceneId: 'firstresult' },
      { type: 'restore', sceneId: 'firstresult' },
      { ...step('firstresult', 'submit'), expect: { rejected: true } },
      step('firstresult', 'open', 'corner'),
      step('firstresult', 'open', 'glow'),
      step('firstresult', 'set', 'note', marker),
      step('firstresult', 'submit'),
    ];
    const simulation = await invoke('mcp_simulate_playthrough', {
      projectId: project.id,
      expectedRevision: 2,
      steps,
      expectedEndSceneId: 'end',
      expectedAchievements: [{ achievementId: 'gallery', value: 1, achieved: true }],
    });
    assert(simulation.passed, JSON.stringify(simulation.issues));
    assert(!JSON.stringify(simulation).includes(marker));
    const unzipped = unzipSync(await exportProjectArchive(actor, project.id));
    assert(!strFromU8(unzipped[projectArchiveManifest]).includes(marker));
    const current = await getProject(actor, project.id);
    assert.equal(current.revision, 2);
    const audit: string[] = [];
    const original = console.info;
    try {
      console.info = (record: string) => audit.push(record);
      writeMcpAudit({
        apiVersion: '2',
        traceId: randomUUID(),
        userId: actor.id,
        tool: 'mcp_simulate_playthrough',
        durationMs: 10,
        outcome: 'success',
        replayed: false,
        data: simulation,
      });
    } finally {
      console.info = original;
    }
    assert(audit.length === 1 && !audit[0].includes(marker));
    const frozen = playbackSnapshot(current, randomUUID());
    assert(!JSON.stringify(frozen).includes(marker));
    writeFileSync(
      dir + 'privacy.json',
      JSON.stringify(
        {
          scope: 'synthetic MCP input',
          audit: JSON.parse(audit[0]),
          matches: { response: 0, audit: 0, projectManifest: 0, frozenSnapshot: 0 },
        },
        null,
        2,
      ),
    );
    writeFileSync(
      dir + 'workbench.json',
      JSON.stringify(
        {
          project: project.id,
          proposal: proposal.id,
          revision: 2,
          policy: updated.policy,
          privateRestored: true,
          sensitiveRejected: true,
          simulation,
        },
        null,
        2,
      ),
    );
    await click('退出');
    await click('返回编辑器');
    await click('项目');
    await page.getByText('按场景调整存档').waitFor();
    if (!(await page.getByLabel('检查点场景').isVisible())) await page.getByText('按场景调整存档').click();
    await page.getByLabel('检查点场景').selectOption('first');
    await page.locator('[data-checkpoint-clip="first"]').getByLabel('互动前').selectOption('manual');
    await click('保存存档策略');
    for (let i = 0; i < 45 && (await getProject(actor, project.id)).revision === 2; i++)
      await page.waitForTimeout(100);
    const inspector = await read(3);
    assert.equal(
      inspector.policy.clips.find((c: { clipId: string }) => c.clipId === 'first').before,
      'manual',
    );
    await shot('inspector');
    writeFileSync(dir + 'inspector.json', JSON.stringify(inspector, null, 2));
    await page.close();
    const expression = await commitProjectImport(
      actor,
      readFileSync(dir + 'project.backup.zip'),
      'expression.zip',
      randomUUID(),
    );
    const id = expression.id;
    const slow = {
      version: 1,
      completion: 'submit',
      record: 'words',
      targets: [
        {
          id: 'note',
          kind: 'text',
          name: '你愿意分享的感受（可跳过）',
          rect: { x: 0.13, y: 0.42, width: 0.72, height: 0.16 },
          feedback: '',
          maxLength: 40,
        },
      ],
      exits: [{ id: 'leave', name: '完成' }],
      escape: { id: 'quiet', name: '平静离开' },
      submitLabel: '完成',
    };
    const expressPolicy = {
      ...initialCheckpoints,
      enabled: true,
      clips: [{ nodeId: 'firstresult', clipId: 'firstresult', before: 'off', after: 'off', sensitive: true }],
    };
    const expressProposal = await invoke('mcp_create_edit_proposal', {
      projectId: id,
      baseRevision: 0,
      summary: '无时限观展表达课',
      idempotencyKey: randomUUID(),
      operations: [
        {
          type: 'activity.upsert',
          sceneId: 'firstresult',
          interactionId: 'firstresult',
          startTime: 0,
          duration: 0.5,
          label: '慢慢想，可以随时离开',
          activity: slow,
          connections: ['leave', 'quiet'].map((exitId) => ({ exitId, targetSceneId: 'end' })),
        },
        { type: 'checkpoints.set', policy: expressPolicy },
      ],
    });
    await invoke('mcp_apply_proposal', {
      proposalId: expressProposal.id,
      expectedPayloadHash: expressProposal.payloadHash,
    });
    const expressionRead = await invoke('mcp_get_scene', {
      projectId: id,
      sceneId: 'firstresult',
      expectedRevision: 1,
      view: 'clips',
    });
    const interaction = expressionRead.items.find((i: { id: string }) => i.id === 'firstresult');
    assert.deepEqual(interaction.activity, slow);
    assert.deepEqual(
      (await invoke('mcp_get_checkpoint_policy', { projectId: id, expectedRevision: 1 })).policy,
      expressPolicy,
    );
    const tries = [];
    for (const action of ['exit', 'submit']) {
      const outcome = await invoke('mcp_simulate_playthrough', {
        projectId: id,
        expectedRevision: 1,
        startSceneId: 'firstresult',
        steps: [
          { type: 'advance', sceneId: 'firstresult', toTime: 350 },
          ...(action === 'submit' ? [step('firstresult', 'set', 'note', marker)] : []),
          step('firstresult', action),
        ],
        expectedEndSceneId: 'end',
      });
      assert(outcome.passed, JSON.stringify(outcome.issues));
      assert(!JSON.stringify(outcome).includes(marker));
      assert.equal(outcome.trace[1].time, 0);
      tries.push(outcome);
    }
    writeFileSync(
      dir + 'expression.json',
      JSON.stringify(
        { projectId: id, revision: 1, slow, expressPolicy, proposal: expressProposal.id, tries },
        null,
        2,
      ),
    );
    writeFileSync(dir + 'expression.zip', await exportProjectArchive(actor, id));
    console.log('PASS', project.id, simulation.trace.length, tries.length);
  } catch (e) {
    if (!page.isClosed()) await shot('private-failure');
    throw e;
  } finally {
    await browser.close();
    await revokeMcpToken(actor, token.id);
  }
}
main()
  .catch((e) => {
    console.error((e.stack ?? e.message).slice(0, 650));
    process.exitCode = 1;
  })
  .finally(() => database().end());
