import { randomUUID } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { strict as assert } from 'node:assert';
import { provisionUser } from '../server/auth';
import { database } from '../server/db';
import { commitProjectImport } from '../server/project-import';
import { createMcpToken, revokeMcpToken } from '../server/mcp/auth';
import { callMcpToolV2, envelopeV2 } from '../server/mcp/v2/service';
import { mcpInputSchemasV2, mcpOutputSchemasV2, type McpV2ToolName } from '../shared/mcp-contracts-v2';
import { initialCheckpoints } from '../shared/checkpoint-policy';

async function main() {
  const actor = await provisionUser('advanced-' + randomUUID().slice(0, 12), randomUUID());
  const token = await createMcpToken(actor, { name: 'AP11 local', expiresInDays: 1 });
  try {
    for (const name of ['dual', 'horn', 'balance', 'channel']) {
      const horn = name === 'horn' || name === 'dual',
        canal = name === 'channel';
      const dir =
        '../tasks/requirements/' +
        (horn
          ? 'REQ-029-advanced-play/evidence/AP14/' + name + '/'
          : 'REQ-028-custom-interactions/evidence/' + name + '/');
      const project = await commitProjectImport(
        actor,
        readFileSync(dir + 'project.backup.zip'),
        name + '.zip',
        randomUUID(),
      );
      const call = async (tool: McpV2ToolName, args: object) => {
        const input = mcpInputSchemasV2[tool].parse(
          tool === 'mcp_apply_proposal' ? args : { projectId: project.id, ...args },
        );
        const result = await callMcpToolV2({ ...actor, tokenId: token.id }, tool, input);
        mcpOutputSchemasV2[tool].parse(envelopeV2(result.data, randomUUID(), result.warnings));
        return result.data;
      };
      const sceneId = horn ? 'meet' : 's0';
      const clip = async (rev: number) =>
        (await call('mcp_get_scene', { sceneId, expectedRevision: rev, view: 'clips' })).items.find(
          (v: any) => v.activity,
        );
      const c = await clip(0),
        interactionId = c.id;
      const operation = horn
        ? {
            type: 'activity.upsert',
            sceneId,
            interactionId,
            activity: c.activity,
            label: '接通 · 长按',
            startTime: 13,
            duration: 4,
            timeoutEffects: [],
          }
        : { type: 'component.patch', sceneId, interactionId, params: { hint: '换用键盘也能完成' } };
      const proposal = {
        summary: '跨版本修改',
        baseRevision: 0,
        operations: [
          operation,
          { type: 'checkpoints.set', policy: { ...initialCheckpoints, enabled: true } },
        ],
        idempotencyKey: randomUUID(),
      };
      const p = await call('mcp_create_edit_proposal', proposal);
      for (let i = 0; i < 2; i++)
        await call('mcp_apply_proposal', { proposalId: p.id, expectedPayloadHash: p.payloadHash });
      await assert.rejects(call('mcp_create_edit_proposal', { ...proposal, idempotencyKey: randomUUID() }));
      const after = await clip(1);
      assert.deepEqual(
        after.activity,
        horn ? c.activity : { ...c.activity, params: { ...c.activity.params, hint: '换用键盘也能完成' } },
      );
      const simulate = (steps: unknown[]) => call('mcp_simulate_playthrough', { expectedRevision: 1, steps });
      const advance = { type: 'advance', sceneId, toTime: 13 };
      const temporal = (action: string, time: number, extra = {}) => ({
        type: 'temporal',
        sceneId,
        interactionId,
        time,
        action,
        targetId: 'middle',
        ...extra,
      });
      const component = {
        type: 'component',
        sceneId,
        interactionId,
        digest: c.activity.digest,
        seq: 1,
        outputs: canal ? { status: 'connected', lengthBand: 'short' } : { status: 'balanced' },
        review: canal
          ? [
              { x: 0.1, y: 0.5 },
              { x: 0.3, y: 0.2 },
              { x: 0.7, y: 0.2 },
              { x: 0.9, y: 0.5 },
            ]
          : [-3, 3],
      };
      const steps = horn
        ? [
            advance,
            { type: 'save', sceneId },
            temporal('tap', 13.01, { targetId: 'left' }),
            temporal('down', 13.1),
            temporal('move', 13.5, { x: 0.1, y: 0.05 }),
            { type: 'restore', sceneId },
            ...(name === 'dual' ? [temporal('tap', 13.9, { targetId: 'left' })] : []),
            temporal('down', 14),
            temporal('tick', 14.8, { expect: { exit: 'connected' } }),
          ]
        : [
            { ...component, digest: 'f'.repeat(64), expect: { rejected: true } },
            { ...component, seq: 2, expect: { rejected: true } },
            { ...component, expect: { exit: 'yes', submissions: 1 } },
          ];
      const success = await simulate(steps);
      assert.deepEqual(success.issues, []);
      assert.equal(success.final.sceneId, horn ? 'YES' : 's1');
      assert.equal(success.final.achievements.values[horn ? 'heard' : 'first'], 1);
      const alternate = await simulate(
        horn
          ? [{ ...advance, toTime: 17 }]
          : [
              {
                ...component,
                outputs: canal ? { status: 'detour', lengthBand: 'long' } : { status: 'left' },
              },
            ],
      );
      assert.equal(alternate.final.sceneId, horn ? 'LATE' : 's2');
      const mismatch = await simulate(
        horn
          ? [advance, temporal('tap', 13.1, { targetId: 'left', expect: { exit: 'wrong' } })]
          : [{ ...component, expect: { exit: 'wrong' } }],
      );
      assert.equal(mismatch.issues[0].code, 'ACTIVITY_ASSERTION_FAILED');
      writeFileSync(
        dir + 'mcp-replay.json',
        JSON.stringify(
          {
            projectId: project.id,
            revision: 1,
            operation,
            conflict: true,
            steps,
            success,
            alternate,
            mismatch,
          },
          null,
          2,
        ),
      );
      console.log(name, 'PASS');
    }
  } finally {
    await revokeMcpToken(actor, token.id);
  }
}
main()
  .catch((e) => {
    console.error(e);
    process.exitCode = 1;
  })
  .finally(() => database().end());
