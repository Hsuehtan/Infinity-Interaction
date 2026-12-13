import { afterAll, expect, it } from 'vitest';
import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { database } from '../../server/db';
import { provisionUser } from '../../server/auth';
import { createMcpToken } from '../../server/mcp/auth';
import { createMcpV2Server } from '../../server/mcp/v2/server';
import { createProject, getProject } from '../../server/projects';
import { componentInstance } from '../../shared/component';
import { initialCheckpoints } from '../../shared/checkpoint-policy';
import { privatePackage, uploadPackage, listPackages } from '../../server/interaction-packages';
import { commitProjectImport } from '../../server/project-import';
import { exportProjectArchive } from '../../server/project-export';
import { zipSync, unzipSync } from 'fflate';
afterAll(async () => {
  await database().end();
});
const fixture = () => JSON.parse(readFileSync('component-sdk/examples/starter.json', 'utf8'));
const provision = () => provisionUser('component-' + randomUUID(), 'Fixture-' + randomUUID());
it('enforces immutable and private versions, rejects bad files without partial packages', async () => {
  const actor = await provision(),
    stranger = await provision();
  const { id } = await createProject(actor, '封装');
  const raw = fixture();
  const [one, two] = await Promise.all([uploadPackage(actor, id, raw), uploadPackage(actor, id, raw)]);
  expect(one.digest).toBe(two.digest);
  expect(await privatePackage(actor, id, one.digest)).toEqual(raw);
  await expect(privatePackage(stranger, id, one.digest)).rejects.toMatchObject({ status: 404 });
  await expect(uploadPackage(stranger, id, raw)).rejects.toMatchObject({ status: 404 });
  raw.files[0].content += ' ';
  await expect(uploadPackage(actor, id, raw)).rejects.toMatchObject({ code: 'VERSION_LOCKED' });
  raw.manifest.packageVersion = '1.0.1';
  expect((await uploadPackage(actor, id, raw)).digest).not.toEqual(one.digest);
  raw.manifest.packageVersion = '1.0.2';
  raw.files[0].content = 'function update(e){ fetch("https://example.invalid"); }';
  await expect(uploadPackage(actor, id, raw)).rejects.toMatchObject({ code: 'INVALID_SOURCE' });
  expect((await listPackages(actor, id)).items).toHaveLength(2);
});
it('real SDK discovers packages, applies once, simulates without scripts, exports and checks imports', async () => {
  const actor = await provision(),
    { id: projectId } = await createProject(actor, '组件');
  const token = await createMcpToken(actor, { name: 'Fixture', expiresInDays: 1 });
  const server = createMcpV2Server({ ...actor, tokenId: token.id }),
    client = new Client({ name: 'ComponentFixture', version: '1' });
  const [ct, st] = InMemoryTransport.createLinkedPair();
  await server.connect(st);
  await client.connect(ct);
  const call = async (name: string, args: Record<string, unknown>) => {
    const result = await client.callTool({ name, arguments: args });
    expect(result.isError, JSON.stringify(result.structuredContent)).not.toBe(true);
    return (result.structuredContent as any).data;
  };
  try {
    const caps = await call('mcp_get_account', {});
    expect(caps.capabilities.advanced.components.sdkMajor).toBe(1);
    const { digest, manifest } = await call('mcp_put_interaction_package', { projectId, package: fixture() });
    expect((await call('mcp_list_interaction_packages', { projectId })).items[0].digest).toBe(digest);
    expect(await call('mcp_get_interaction_package', { projectId, digest })).toEqual(fixture());
    const activity = componentInstance(manifest, digest, 'sample');
    activity.exits[0].resume = false;
    const request = {
      projectId,
      baseRevision: 0,
      idempotencyKey: randomUUID(),
      summary: '组件和检查点',
      operations: [
        ...['start', 'end'].map((kind, i) => ({
          type: 'scene.create',
          kind,
          title: kind,
          position: { x: i * 300, y: 0 },
          sceneId: 'new:' + kind,
        })),
        {
          type: 'activity.upsert',
          sceneId: 'new:start',
          interactionId: 'new:sample',
          startTime: 0,
          duration: 3,
          label: '示例',
          activity,
          connections: [{ exitId: 'done', targetSceneId: 'new:end' }],
        },
        { type: 'checkpoints.set', policy: { ...initialCheckpoints, enabled: true } },
      ],
    };
    const p = await call('mcp_create_edit_proposal', request);
    const apply = () => call('mcp_apply_proposal', { proposalId: p.id, expectedPayloadHash: p.payloadHash });
    await apply();
    await apply();
    const sceneId = p.idMap['new:start'],
      interactionId = p.idMap['new:sample'];
    expect((await call('mcp_get_checkpoint_policy', { projectId })).policy.enabled).toBe(true);
    const step = { type: 'component', digest, seq: 1, sceneId, interactionId, outputs: { status: 'done' } };
    const sim = await call('mcp_simulate_playthrough', {
      projectId,
      expectedRevision: 1,
      steps: [
        { type: 'save', sceneId },
        { ...step, seq: 2, expect: { rejected: true } },
        { type: 'restore', sceneId },
        { ...step, expect: { exit: 'done', submissions: 1 } },
      ],
    });
    expect(sim.issues).toEqual([]);
    expect(sim.trace.at(-1).nextSceneId).toBe(p.idMap['new:end']);
    expect(sim.limitations.join('')).toContain('host-only');
    const archive = await exportProjectArchive(actor, projectId);
    const copy = await commitProjectImport(actor, archive, 'sample.zip', randomUUID());
    expect(await privatePackage(actor, copy.id, digest)).toEqual(fixture());
    expect((await getProject(actor, projectId)).revision).toBe(1);
    const files = unzipSync(archive);
    files['components/' + digest + '.json'] = new Uint8Array([1]);
    await expect(commitProjectImport(actor, zipSync(files), 'bad.zip', randomUUID())).rejects.toMatchObject({
      code: 'INVALID_PACKAGE',
    });
  } finally {
    await client.close();
    await server.close();
  }
}, 30000);

import { offlineArchive } from '../../server/publishing/offline';
import { freezeVersion, checkPublication } from '../../server/publishing/service';
import { publicPackage } from '../../server/interaction-packages';
import { claimPublishBuild, runPublishBuild } from '../../server/publishing/worker';
import { requestBuild } from '../../server/publishing/build-requests';
import { executeCommand } from '../../server/projects';
import { vi } from 'vitest';
it('keeps frozen versions isolated and respects runtime switches', async () => {
  const actor = await provision();
  const archive = readFileSync(
    '../tasks/requirements/REQ-028-custom-interactions/evidence/balance/project.zip',
  );
  const { id } = await commitProjectImport(actor, archive, 'balance.zip', randomUUID());
  const project = await getProject(actor, id);
  const scene = project.graph.nodes.find((n) => n.type === 'start')!;
  const timeline = scene.data.timeline!;
  const clip = timeline.tracks.flatMap((t) => t.clips).find((c) => c.type === 'button');
  if (clip?.type !== 'button' || clip.activity?.version !== 2 || clip.activity.kind !== 'component')
    throw Error('missing component');
  const first = clip.activity.digest;
  const next = await privatePackage(actor, id, first);
  next.manifest.packageVersion = '2.0.0';
  const second = await uploadPackage(actor, id, next);
  const publish = async (sourceRevision: number) => {
    const v = await freezeVersion(actor, id, { commandId: randomUUID(), sourceRevision });
    await requestBuild(actor, id, v.id, {
      commandId: randomUUID(),
      baseGeneration: 0,
      shareScope: 'unlisted',
    });
    expect(await runPublishBuild((await claimPublishBuild(v.id))!)).toBeTruthy();
    return v.id;
  };
  const v1 = await publish(project.revision);
  const original = await offlineArchive(actor, id, v1);
  const files = unzipSync(original);
  const playback = JSON.parse(new TextDecoder().decode(files['play.json']));
  expect(playback.snapshot.playerFiles['player.js']).toMatch(/^[a-f0-9]{64}$/);
  Object.assign(clip.activity, second);
  await executeCommand(actor, id, {
    action: 'edit',
    baseRevision: project.revision,
    commandId: randomUUID(),
    operations: [{ type: 'timeline.replace', id: scene.id, timeline }],
  });
  const v2 = await publish(project.revision + 1);
  expect((await publicPackage(v1, first)).manifest.packageVersion).toBe('1.0.0');
  expect(await publicPackage(v2, second.digest)).toEqual(next);
  expect(Buffer.from(await offlineArchive(actor, id, v1)).equals(Buffer.from(original))).toBe(true);
  await expect(publicPackage(v1, second.digest)).rejects.toMatchObject({ status: 404 });
  await expect(publicPackage(v2, first)).rejects.toMatchObject({ status: 404 });
  vi.stubEnv('INTERACTION_PUBLISH', 'false');
  try {
    expect((await checkPublication(actor, id)).issues).toContainEqual(
      expect.objectContaining({ code: 'COMPONENT_VERSION', clipId: clip.id }),
    );
    await expect(publicPackage(v2, second.digest)).rejects.toMatchObject({ code: 'COMPONENT_DISABLED' });
    expect(await privatePackage(actor, id, second.digest)).toEqual(next);
  } finally {
    vi.unstubAllEnvs();
  }
  // Isolated test database only. A partial catalog must never produce a broken player ZIP.
  await database().query('DELETE FROM published_interaction_packages WHERE version_id=$1', [v2]);
  await expect(offlineArchive(actor, id, v2)).rejects.toMatchObject({ code: 'COMPONENT_VERSION' });
  await database().query('DELETE FROM published_version_assets WHERE version_id=$1', [v1]);
  await expect(offlineArchive(actor, id, v1)).rejects.toMatchObject({ code: 'ASSET_UNAVAILABLE' });
}, 30000);
