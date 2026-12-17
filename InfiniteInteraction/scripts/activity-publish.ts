import { readFileSync, writeFileSync, readdirSync } from 'node:fs';
import { randomUUID } from 'node:crypto';
import { strict as assert } from 'node:assert';
import { database } from '../server/db';
import { requestBuild } from '../server/publishing/build-requests';
import { claimPublishBuild, runPublishBuild } from '../server/publishing/worker';
import { publishedManifest } from '../server/publishing/public-access';
import { getProject } from '../server/projects';
import { createMcpToken, revokeMcpToken } from '../server/mcp/auth';
import { callMcpTool } from '../server/mcp/service';
import { mcpInputSchemas } from '../shared/mcp-contracts';
const root = '../tasks/requirements/REQ-027-interactive-clips/evidence/';
async function main() {
  const actor = (
    await database().query("SELECT id,username FROM users WHERE username='req027-local-acceptance'")
  ).rows[0];
  const token = await createMcpToken(actor, { name: 'REQ-027 回读', expiresInDays: 1 });
  try {
    for (const file of readdirSync(root, { recursive: true, encoding: 'utf8' }).filter((f) =>
      f.endsWith('/receipt.json'),
    )) {
      const folder = root + file.slice(0, -12);
      const { projectId, revision, versionId } = JSON.parse(readFileSync(root + file, 'utf8'));
      const p = await getProject(actor, projectId);
      assert.equal(p.revision, revision);
      const read = async (name: 'mcp_get_scene' | 'mcp_simulate_playthrough', input: any) =>
        (
          await callMcpTool(
            { ...actor, tokenId: token.id },
            name,
            mcpInputSchemas[name].parse({ projectId, expectedRevision: revision, ...input }),
          )
        ).data;
      const tests = [];
      const tested = new Set();
      for (const node of p.graph.nodes)
        for (const c of node.data.timeline?.tracks.flatMap((t) => t.clips) ?? []) {
          if (c.type !== 'button' || c.activity?.version !== 1) continue;
          const kinds = c.activity.targets
            .map((t) => t.kind)
            .sort()
            .join('+');
          if (tested.has(kinds)) continue;
          tested.add(kinds);
          const sceneId = node.id,
            interactionId = c.id;
          const clips = await read('mcp_get_scene', { sceneId, view: 'clips' });
          assert.deepEqual(clips.items.find((i: any) => i.id === interactionId).activity, c.activity);
          const steps = [
            { type: 'advance', sceneId, toTime: c.startTime },
            {
              type: 'activity',
              sceneId,
              interactionId,
              action: 'reset',
              expect: { historyLength: 1, rejected: false },
            },
          ];
          const sim = await read('mcp_simulate_playthrough', { startSceneId: sceneId, steps });
          assert.deepEqual(sim.issues, []);
          tests.push({ sceneId, interactionId, kinds, trace: sim.trace });
        }
      const {
        rows: [row],
      } = await database().query('SELECT status FROM published_versions WHERE id=$1 AND project_id=$2', [
        versionId,
        projectId,
      ]);
      if (row.status !== 'ready') {
        await requestBuild(actor, projectId, versionId, {
          commandId: randomUUID(),
          baseGeneration: 0,
          shareScope: 'unlisted',
        });
        const lease = await claimPublishBuild(versionId);
        if (lease) assert(await runPublishBuild(lease));
      }
      const frozen = await publishedManifest(versionId);
      assert.deepEqual(frozen.snapshot, JSON.parse(readFileSync(folder + 'snapshot.json', 'utf8')));
      writeFileSync(
        folder + 'publish.json',
        JSON.stringify({ projectId, revision, versionId, assetCount: frozen.assets.length, tests }, null, 2),
      );
      console.log(file, frozen.assets.length);
    }
  } finally {
    await revokeMcpToken(actor, token.id);
  }
}
main()
  .catch((e) => {
    console.error(e.message.slice(0, 350));
    process.exitCode = 1;
  })
  .finally(() => database().end());
