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
const fixture = () => JSON.parse(readFileSync('component-sdk/examples/web.json', 'utf8'));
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
  raw.files[0].content = '<script src="https://example.invalid"></script>';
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
    expect(caps.capabilities.advanced.components.sdkMajor).toBe(2);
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
        { type: 'scene.gameplay', sceneId: 'new:start', gameplayMode: 'external' },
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
    const step = {
      type: 'component',
      exit: 'done',
      digest,
      seq: 1,
      sceneId,
      interactionId,
      outputs: { status: 'done' },
    };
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
  const archive = readFileSync('__tests__/fixtures/project-archives/balance.zip');
  const { id } = await commitProjectImport(actor, archive, 'balance.zip', randomUUID());
  const project = await getProject(actor, id);
  const scene = project.graph.nodes.find((n) => n.type === 'start')!;
  const timeline = scene.data.timeline!;
  const clip = timeline.tracks.flatMap((t) => t.clips).find((c) => c.type === 'button');
  if (clip?.type !== 'button' || clip.activity?.version !== 2 || clip.activity.kind !== 'component')
    throw Error('missing component');
  const first = clip.activity.digest;
  const legacy = await privatePackage(actor, id, first);
  expect(legacy.manifest.sdkMajor).toBe(2);
  await expect(
    uploadPackage(actor, id, JSON.parse(readFileSync('component-sdk/examples/balance.json', 'utf8'))),
  ).rejects.toMatchObject({ code: 'SDK_VERSION' });
  const next = fixture();
  Object.assign(next.manifest, {
    packageKey: legacy.manifest.packageKey,
    resources: legacy.manifest.resources,
    params: legacy.manifest.params,
    ...(legacy.manifest.inputs ? { inputs: legacy.manifest.inputs } : {}),
    outputs: legacy.manifest.outputs,
    modes: legacy.manifest.modes,
    exits: clip.activity.exits.map((r) => r.id),
  });
  next.files[0].content =
    '<button id="left">偏左</button><button id="middle">平衡</button><script>ii.ready.then(()=>{document.getElementById("left").onclick=()=>ii.submit({exit:"again",outputs:{status:"left"}});document.getElementById("middle").onclick=()=>ii.submit({exit:"yes",outputs:{status:"balanced"}})})</script>';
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
  expect(new TextDecoder().decode(files['LICENSE.txt'])).toContain('Copyright (c) 2026 OpenFMV contributors');
  expect(new TextDecoder().decode(files['player.js'])).not.toContain('OpenFMV');
  const playback = JSON.parse(new TextDecoder().decode(files['play.json']));
  expect(playback.snapshot.playerFiles['player.js']).toMatch(/^[a-f0-9]{64}$/);
  Object.assign(clip.activity, second);
  for (const r of clip.activity.exits) delete r.when;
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

import { createHash } from 'node:crypto';
import { PUT as transfer } from '../../app/api/mcp/files/gameplay/[projectId]/route';
import { writeWebArchive } from '../../shared/web-package';
it('transfers bounded SDK archives beyond the JSON transport limit and protects ownership', async () => {
  const actor = await provision(),
    other = await provision();
  const project = await createProject(actor, 'SDK transfer');
  const token = await createMcpToken(actor, { name: 'fixture' });
  const fixturePackage = fixture();
  fixturePackage.files[0].content +=
    '<!--' + Array.from({ length: 16000 }, () => randomUUID()).join('') + '-->';
  const bytes = writeWebArchive(fixturePackage);
  expect(bytes.length).toBeGreaterThan(262144);
  const hash = createHash('sha256').update(bytes).digest('hex');
  const send = (id: string, checksum = hash) =>
    transfer(
      new Request('http://localhost:3100/', {
        method: 'PUT',
        body: new Uint8Array(bytes),
        headers: {
          host: 'localhost:3100',
          authorization: 'Bearer ' + token.token,
          'content-type': 'application/zip',
          'content-length': String(bytes.length),
          'x-content-sha256': checksum,
        },
      }),
      { params: Promise.resolve({ projectId: id }) },
    );
  try {
    vi.stubEnv('MCP_ENABLED', 'true');
    vi.stubEnv('MCP_V2_ENABLED', 'true');
    vi.stubEnv('APP_ORIGIN', 'http://localhost:3100');
    vi.stubEnv('MCP_PREFLIGHT_SIGNING_KEY', randomUUID());
    expect((await send((await createProject(other, 'other')).id)).status).toBe(404);
    expect((await send(project.id, '0'.repeat(64))).status).toBe(400);
    const response = await send(project.id);
    expect(response.status).toBe(200);
    const info = await response.json();
    expect(await privatePackage(actor, project.id, info.digest)).toEqual(fixturePackage);
    expect(await (await send(project.id)).json()).toEqual(info);
    expect((await getProject(actor, project.id)).revision).toBe(0);
  } finally {
    vi.unstubAllEnvs();
  }
});
