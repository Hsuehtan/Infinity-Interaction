import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { withActivitySupport } from '../../shared/activity-client';
import { createUpload, receiveUpload } from '../../server/assets';
import { processNextMedia } from '../../server/media-worker';
import { deleteMedia } from '../../server/storage';
import { createProject, getProject, executeCommand } from '../../server/projects';
import { afterAll, beforeAll, expect, it, vi } from 'vitest';
import { randomUUID } from 'node:crypto';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { database } from '../../server/db';
import { provisionUser, type Actor } from '../../server/auth';

import { createMcpToken } from '../../server/mcp/auth';
import { createMcpV2Server } from '../../server/mcp/v2/server';
import { defaultActivity } from '../../shared/activity';
let actor: Actor, client: Client, server: ReturnType<typeof createMcpV2Server>;
beforeAll(async () => {
  vi.stubEnv('MCP_READ_RATE_LIMIT', '1000');
  vi.stubEnv('MCP_WRITE_RATE_LIMIT', '1000');
  actor = await provisionUser(`simulation-${randomUUID()}`, `Fixture-${randomUUID()}`);
  const token = await createMcpToken(actor, { name: 'Regression', expiresInDays: 1 });
  server = createMcpV2Server({ ...actor, tokenId: token.id });
  client = new Client({ name: 'simulation-regression', version: '1' });
  const [ct, st] = InMemoryTransport.createLinkedPair();
  await server.connect(st);
  await client.connect(ct);
});
afterAll(async () => {
  await client?.close();
  await server?.close();
  if (actor) {
    await database().query('DELETE FROM projects WHERE owner_id=$1', [actor.id]);
    await database().query('DELETE FROM users WHERE id=$1', [actor.id]);
  }
  vi.unstubAllEnvs();
  await database().end();
});
it('authors, patches, replays and asserts activity events over MCP V2', async () => {
  const call = async (name: string, args: object) => {
    const result = await client.callTool({ name, arguments: args as Record<string, unknown> });
    expect(result.isError, JSON.stringify(result.structuredContent)).not.toBe(true);
    return (result.structuredContent as any).data;
  };
  const apply = (p: any) =>
    call('mcp_apply_proposal', { proposalId: p.id, expectedPayloadHash: p.payloadHash });
  expect((await call('mcp_get_account', {})).capabilities.activities.version).toBe(1);
  const projectId = (
    await apply(await call('mcp_create_project_proposal', { idempotencyKey: randomUUID(), title: 'IC09' }))
  ).result.projectId;
  const activity = defaultActivity('investigation');
  delete activity.preset;
  activity.completion='submit';
  activity.targets.forEach(t=>{t.detail=false});
  activity.exits[0].resume = false;
  activity.cancel = { id: 'cancel', name: '取消' };
  const request = {
    projectId,
    baseRevision: 0,
    idempotencyKey: randomUUID(),
    summary: '展柜调查',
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
        interactionId: 'new:desk',
        label: '展柜',
        startTime: 0,
        duration: 2,
        activity,
        connections: ['done', 'cancel'].map((exitId) => ({ exitId, targetSceneId: 'new:end' })),
      },
    ],
  };
  const p = await call('mcp_create_edit_proposal', request);
  expect((await call('mcp_create_edit_proposal', request)).id).toBe(p.id);
  await apply(p);
  await apply(p);
  expect((await call('mcp_create_edit_proposal', request)).id).toBe(p.id);
  const sceneId = p.idMap['new:start'],
    interactionId = p.idMap['new:desk'];
  const read = async (expectedRevision: number) =>
    (await call('mcp_get_scene', { projectId, expectedRevision, sceneId, view: 'clips' })).items[0];
  expect((await read(1)).activity).toEqual(activity);
  const patch = {
    ...request,
    baseRevision: 1,
    idempotencyKey: randomUUID(),
    operations: [
      { type: 'activity.target.patch', sceneId, interactionId, targetId: 'photo', feedback: '旧照片' },
    ],
  };
  await apply(await call('mcp_create_edit_proposal', patch));
  activity.targets[0].feedback = '旧照片';
  expect((await read(2)).activity).toEqual(activity);
  expect(
    (
      await client.callTool({
        name: 'mcp_create_edit_proposal',
        arguments: { ...patch, idempotencyKey: randomUUID() },
      })
    ).isError,
  ).toBe(true);
  const act = (action: string, targetId?: string, expect?: object) => ({
    type: 'activity',
    sceneId,
    interactionId,
    action,
    targetId,
    expect,
  });
  const run = (steps: object[]) =>
    call('mcp_simulate_playthrough', {
      projectId,
      expectedRevision: 2,
      steps,
      expectedEndSceneId: p.idMap['new:end'],
    });
  const inspect = act('open', 'photo', { fields: ['photo'], historyLength: 1 });
  const submit = act('submit', undefined, { exit: 'done', submissions: 1 });
  for (const steps of [
    [inspect, submit],
    [act('open', 'sound'), submit],
    [inspect, act('close'), inspect, submit],
    [act('submit', undefined, { rejected: true }), inspect, submit],
    [act('cancel', undefined, { exit: 'cancel', submissions: 0 })],
  ]) {
    const result = await run(steps);
    expect(result.passed, JSON.stringify(result)).toBe(true);
  }
  const mismatch = await run([inspect, act('submit', undefined, { exit: 'cancel' })]);
  expect(mismatch.passed).toBe(false);
  expect(mismatch.issues[0].message).toContain('第 2');
  expect((await read(2)).activity).toEqual(activity);

  const saved = await getProject(actor, projectId);
  // A connected four-template server and partial presets must never receive a write.
  const legacy = new McpServer({ name: 'legacy-templates', version: '1.0.0' });
  const adapter = new Client({ name: 'activity-negotiation', version: '1' });
  const [rx, tx] = InMemoryTransport.createLinkedPair();
  const caps: Record<string, unknown> = {
    interactionTemplates: ['choice', 'timed_click', 'rapid_click', 'region'],
  };
  legacy.registerTool('mcp_get_account', {}, async () => ({
    content: [],
    structuredContent: { data: { capabilities: caps } },
  }));
  await legacy.connect(tx);
  await adapter.connect(rx);
  try {
    const write = vi.fn(async () => apply(p));
    const readLegacy = async () =>
      (
        (await adapter.callTool({ name: 'mcp_get_account', arguments: {} })).structuredContent as {
          data: { capabilities: unknown };
        }
      ).data;
    for (const activities of [
      undefined,
      { version: 1, presets: ['paint'], actions: ['open'] },
      { version: 2, presets: ['inspect'], actions: ['open'] },
      { version: 1, presets: ['inspect'], actions: [] },
    ]) {
      caps.activities = activities;
      expect(await withActivitySupport(readLegacy, 'inspect', ['open'], write)).toMatchObject({
        ok: false,
        code: 'ACTIVITY_UNSUPPORTED',
      });
    }
    expect(write).not.toHaveBeenCalled();
    expect(await getProject(actor, projectId)).toEqual(saved);
    expect(
      await withActivitySupport(
        () => call('mcp_get_account', {}),
        'inspect',
        ['open'],
        () => read(2),
      ),
    ).toMatchObject({ ok: true, result: { activity } });
  } finally {
    await adapter.close();
    await legacy.close();
  }
  const command = { commandId: randomUUID(), baseRevision: 2, action: 'undo', operations: [] };
  await expect(executeCommand({ ...actor, id: randomUUID() }, projectId, command)).rejects.toMatchObject({
    code: 'PROJECT_NOT_FOUND',
  });
  await expect(executeCommand(actor, projectId, { ...command, baseRevision: 1 })).rejects.toMatchObject({
    code: 'REVISION_CONFLICT',
  });
  const timeline = structuredClone(saved.graph.nodes.find((n) => n.id === sceneId)!.data.timeline!);
  const clip = timeline.tracks.flatMap((t) => t.clips).find((c) => c.id === interactionId)!;
  if (clip.type !== 'button' || !clip.activity) throw Error('activity missing');
  const other = await createProject(actor, '另一个工程');
  const assetId = randomUUID();
  const bytes = new TextEncoder().encode(
    '<svg xmlns="http://www.w3.org/2000/svg" width="32" height="32"><rect width="32" height="32" fill="#123456"/></svg>',
  );
  await createUpload(actor, other.id, {
    id: assetId,
    name: '其他项目.svg',
    mime: 'image/svg+xml',
    size: bytes.length,
  });
  await receiveUpload(
    actor,
    other.id,
    assetId,
    new Request('http://localhost/upload', { method: 'PUT', body: bytes }),
  );
  await processNextMedia();
  const asset = (
    await database().query('SELECT storage_key,status FROM assets WHERE project_id=$1 AND id=$2', [
      other.id,
      assetId,
    ])
  ).rows[0];
  expect(asset.status).toBe('ready');
  if (clip.activity.version !== 1) throw new Error('Expected v1 fixture');
  Object.assign(clip.activity.targets[0], { assetId, media: 'image' });
  await expect(
    executeCommand(actor, projectId, {
      ...command,
      action: 'edit',
      operations: [{ type: 'timeline.replace', id: sceneId, timeline }],
    }),
  ).rejects.toMatchObject({ code: 'ASSET_UNAVAILABLE' });
  await deleteMedia(asset.storage_key);
  await database().query('DELETE FROM assets WHERE project_id=$1', [other.id]);
  expect(await getProject(actor, projectId)).toEqual(saved);
  const undone = await executeCommand(actor, projectId, command);
  expect(undone.revision).toBe(3);
  expect((await read(3)).activity.targets[0].feedback).not.toBe('旧照片');
  const restored = await executeCommand(actor, projectId, {
    ...command,
    action: 'redo',
    commandId: randomUUID(),
    baseRevision: 3,
  });
  expect(restored.graph).toEqual(saved.graph);
});

it('resolves newly named tracks and simulates a non-leading member over MCP', async () => {
  const call = async (name: string, args: object) => {
    const result = await client.callTool({ name, arguments: args as Record<string, unknown> });
    expect(result.isError, JSON.stringify(result.structuredContent)).not.toBe(true);
    return (result.structuredContent as any).data;
  };
  const apply = (p: any) =>
    call('mcp_apply_proposal', { proposalId: p.id, expectedPayloadHash: p.payloadHash });
  expect((await call('mcp_get_account', {})).capabilities.activities.version).toBe(1);
  const projectId = (
    await apply(await call('mcp_create_project_proposal', { idempotencyKey: randomUUID(), title: 'IC47' }))
  ).result.projectId;

  const setup = await call('mcp_create_edit_proposal', {
    projectId,
    baseRevision: 0,
    idempotencyKey: randomUUID(),
    summary: '双轨',
    operations: [
      ...['start', 'end'].map((kind, i) => ({
        type: 'scene.create',
        kind,
        title: kind,
        sceneId: 'new:' + kind,
        position: { x: i * 350, y: 0 },
      })),
      ...['a', 'b'].flatMap((k, i) => [
        {
          type: 'track.create',
          sceneId: 'new:start',
          trackId: 'new:track' + k,
          role: 'interaction',
          name: '轨' + k,
        },
        {
          type: 'activity.upsert',
          sceneId: 'new:start',
          trackId: 'new:track' + k,
          interactionId: 'new:' + k,
          startTime: i,
          duration: 3,
          label: k,
          activity: {
            version: 1,
            record: 'rec' + k,
            minimum: 1,
            completion: 'auto',
            targets: [
              {
                id: 'same',
                kind: 'inspect',
                name: k,
                feedback: '',
                rect: { x: 0.1 + i * 0.5, y: 0.3, width: 0.3, height: 0.2 },
              },
            ],
            exits: [{ id: 'next', name: '继续', resume: i === 1 }],
          },
          connections: i ? [] : [{ exitId: 'next', targetSceneId: 'new:end' }],
        },
      ]),
    ],
  });
  await apply(setup);
  const id = setup.idMap,
    sceneId = id['new:start'];
  const saved = await getProject(actor, projectId);
  for (const k of ['a', 'b']) {
    const track = saved.graph.nodes
      .find((n) => n.id === sceneId)!
      .data.timeline!.tracks.find((t) => t.id === id['new:track' + k]);
    expect(track?.clips.map((c) => c.id)).toEqual([id['new:' + k]]);
  }
  const act = (k: string, action: string, expect: object) => ({
    type: 'activity',
    sceneId,
    interactionId: id['new:' + k],
    action,
    ...(action === 'open' ? { targetId: 'same' } : {}),
    expect,
  });
  const result = await call('mcp_simulate_playthrough', {
    projectId,
    expectedRevision: 1,
    expectedEndSceneId: id['new:end'],
    steps: [
      { type: 'advance', sceneId, toTime: 1.5 },
      act('b', 'open', { fields: ['same'], record: null }),
      act('b', 'submit', { rejected: true, record: null }),
      act('a', 'open', { changed: ['same'], record: null }),
      act('b', 'submit', { exit: 'next', record: 'recb', submissions: 1 }),
    ],
  });
  expect(result.passed, JSON.stringify(result)).toBe(true);
});
