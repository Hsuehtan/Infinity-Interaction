import { randomUUID } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { blankDocument } from '../../app/infinite/model';
import { compileEdit } from '../../server/mcp/compile';

const choice = (options: object[]) => ({
  type: 'activity.upsert',
  sceneId: 'new:scene',
  interactionId: 'choice',
  startTime: 0,
  duration: 2,
  label: '选项',
  activity: {
    version: 1,
    record: 'route',
    completion: 'submit',
    targets: [
      {
        id: 'field',
        name: '选择',
        feedback: '',
        kind: 'select',
        options,
        rect: { x: 0, y: 0, width: 1, height: 0.2 },
      },
    ],
    exits: [{ id: 'next', name: '继续', resume: true }],
  },
});
describe('MCP edit compiler', () => {
  it('preserves option configuration by identity when reordered and rejects locked tracks', async () => {
    const client = { query: async () => ({ rows: [] }) },
      projectId = randomUUID();
    const options = [
      { id: 'a', label: 'A', rect: { x: 0, y: 0, width: 0.3, height: 0.1 } },
      { id: 'b', label: 'B', rect: { x: 0.5, y: 0, width: 0.3, height: 0.1 } },
    ];
    const operation = choice(options);
    const created = await compileEdit(client as never, projectId, blankDocument('fixture'), [
      { type: 'scene.create', sceneId: 'new:scene', kind: 'start', title: 'Start', position: { x: 0, y: 0 } },
      operation,
    ]);
    const sceneId = created.idMap['new:scene'];
    created.preview.achievements = {
      version: 1,
      definitions: [{ id: 'score', name: 'Score', description: '', min: 0, max: 10, initial: 0, target: 5 }],
      components: [],
    };
    const track = created.preview.graph.nodes[0].data.timeline!.tracks.find(
      (track) => track.type === 'interaction',
    )!;
    const original = track.clips[0];
    Object.assign(original, { hidden: true, relatedMediaClipId: 'media' });
    const updated = {
      ...options[0],
      label: 'Updated',
      authorAlias: '起点',
      style: { normal: { fill: '#123456' } },
      effects: [{ achievementId: 'score', formula: 'X+1' }],
      keyframes: [{ id: 'custom', property: 'opacity', time: 0, value: 0.5, interpolation: 'linear' }],
    };
    const change = (a: object) => ({ ...choice([options[1], a]), sceneId, startTime: 0.1, duration: 1 });
    const changed = await compileEdit(client as never, projectId, created.preview, [change(updated)]);
    const read = (doc: typeof created.preview) => {
      const item = doc.graph.nodes[0].data
        .timeline!.tracks.flatMap((t) => t.clips)
        .find((c) => c.id === 'choice');
      expect(item).toMatchObject({ hidden: true, relatedMediaClipId: 'media', startTime: 0.1, duration: 1 });
      if (item?.type !== 'button' || item.activity?.version !== 1) throw Error('missing choice');
      return item.activity.targets[0].options!;
    };
    expect(read(changed.preview)).toEqual([options[1], updated]);
    const patched = await compileEdit(client as never, projectId, changed.preview, [
      change({ ...updated, style: { normal: { color: '#abcdef' } } }),
    ]);
    expect(read(patched.preview)[1].style?.normal).toEqual({ color: '#abcdef' });
    expect(read(patched.preview)[1].effects).toEqual(updated.effects);
    const cleared = await compileEdit(client as never, projectId, patched.preview, [
      change({ ...options[0], effects: [] }),
    ]);
    expect(read(cleared.preview)[1]).toEqual({ ...options[0], effects: [] });
    await expect(
      compileEdit(client as never, projectId, created.preview, [
        change({ ...updated, keyframes: [{ ...updated.keyframes[0], time: 1.5 }] }),
      ]),
    ).rejects.toMatchObject({ code: 'UNSUPPORTED_EDIT' });
    track.locked = true;
    await expect(
      compileEdit(client as never, projectId, created.preview, [
        { type: 'interaction.remove', sceneId, interactionId: 'choice' },
      ]),
    ).rejects.toMatchObject({ code: 'TRACK_LOCKED' });
    await expect(
      compileEdit(client as never, projectId, created.preview, [change(updated)]),
    ).rejects.toMatchObject({ code: 'TRACK_LOCKED' });
  });
  it('preserves QTE input and click count when omitted during updates', async () => {
    const client = { query: async () => ({ rows: [] }) },
      projectId = randomUUID();
    const operation = {
      type: 'activity.upsert',
      sceneId: 'new:scene',
      interactionId: 'qte',
      startTime: 0,
      duration: 2,
      label: 'Click',
      activity: {
        version: 2,
        record: 'tap',
        kind: 'native',
        mode: 'playing',
        targets: [
          {
            id: 'tap',
            name: '点击',
            action: 'tap',
            kind: 'inspect',
            feedback: '',
            rect: { x: 0, y: 0, width: 0.5, height: 0.2 },
            key: 'KeyK',
            clickCount: 3,
          },
        ],
        completion: { any: true },
        exits: [{ id: 'ok', name: '成功', resume: true }],
        timeout: { id: 'timeout', name: '超时', resume: true },
      },
    };
    const created = await compileEdit(client as never, projectId, blankDocument('fixture'), [
      { type: 'scene.create', sceneId: 'new:scene', kind: 'start', title: 'Start', position: { x: 0, y: 0 } },
      operation,
    ]);
    const changed = await compileEdit(client as never, projectId, created.preview, [
      {
        type: 'activity.target.patch',
        interactionId: 'qte',
        targetId: 'tap',
        sceneId: created.idMap['new:scene'],
        label: 'Updated',
      },
    ]);
    expect(
      changed.preview.graph.nodes[0].data
        .timeline!.tracks.flatMap((t) => t.clips)
        .find((c) => c.id === 'qte'),
    ).toMatchObject({ activity: { targets: [{ label: 'Updated', clickCount: 3, key: 'KeyK' }] } });
    await expect(
      compileEdit(client as never, projectId, created.preview, [
        { ...operation, type: 'interaction.upsert' },
      ]),
    ).rejects.toThrow();
  });
  it('uses one new-id map for a generated video and interactions created by the same proposal', async () => {
    const projectId = randomUUID(),
      assetId = randomUUID(),
      jobId = randomUUID();
    const asset = {
      id: assetId,
      type: 'video',
      name: 'generated.mp4',
      metadata: { duration: 4, hasAudio: true },
      status: 'ready',
      archived_at: null,
    };
    const client = {
      query: async (sql: string) =>
        sql.includes('FROM generation_jobs')
          ? { rows: [{ result_asset_id: assetId, status: 'succeeded' }] }
          : { rows: [asset] },
    };
    const result = await compileEdit(client as never, projectId, blankDocument('fixture'), [
      { type: 'scene.create', sceneId: 'new:scene', kind: 'start', title: '入口', position: { x: 0, y: 0 } },
      { type: 'generated_video.insert', sceneId: 'new:scene', jobId, clipId: 'new:clip', startTime: 0 },
      {
        ...choice([
          { id: 'enter', label: '进入' },
          { id: 'leave', label: '离开' },
        ]),
        interactionId: 'new:choice',
        relatedMediaClipId: 'new:clip',
      },
    ]);
    const scene = result.preview.graph.nodes.find((node) => node.id === result.idMap['new:scene']);
    const clip = scene?.data.timeline?.tracks
      .flatMap((track) => track.clips)
      .find((item) => item.id === result.idMap['new:clip']);
    const choices = scene?.data.timeline?.tracks
      .flatMap((track) => track.clips)
      .filter((item) => item.type === 'button');
    expect(scene).toBeDefined();
    expect(clip).toMatchObject({ id: result.idMap['new:clip'], type: 'video', assetId, duration: 4 });
    expect(choices).toHaveLength(1);
    expect(choices?.[0]).toMatchObject({
      id: result.idMap['new:choice'],
      activity: { targets: [{ options: [{ id: 'enter' }, { id: 'leave' }] }] },
    });
    expect(
      choices?.every(
        (item) => item.type === 'button' && item.relatedMediaClipId === result.idMap['new:clip'],
      ),
    ).toBe(true);
    expect(choices?.some((item) => item.type === 'button' && item.relatedMediaClipId === 'new:clip')).toBe(
      false,
    );
    expect(
      result.operations.some(
        (operation) => operation.type === 'scene.create' && operation.id === result.idMap['new:scene'],
      ),
    ).toBe(true);
  });
});

it('rejects a branch that requires a disallowed answer before applying the MCP proposal', async () => {
  const projectId = randomUUID(),
    client = { query: async () => ({ rows: [] }) };
  const activity = {
    version: 1,
    record: 'meal',
    completion: 'submit',
    targets: [
      {
        id: 'amount',
        kind: 'select',
        name: '份量',
        rect: { x: 0.1, y: 0.4, width: 0.8, height: 0.2 },
        feedback: '',
        options: [
          { id: 'A', label: '一份' },
          { id: 'B', label: '两份' },
        ],
        accept: ['A'],
      },
    ],
    exits: [
      { id: 'double', name: '两份', when: { field: 'amount', equals: 'B' }, resume: true },
      { id: 'next', name: '继续', resume: true },
    ],
  };
  const create = () =>
    compileEdit(client as never, projectId, blankDocument('fixture'), [
      { type: 'scene.create', sceneId: 'new:scene', kind: 'start', title: '入口', position: { x: 0, y: 0 } },
      {
        type: 'activity.upsert',
        sceneId: 'new:scene',
        interactionId: 'new:amount',
        startTime: 0,
        duration: 3,
        label: '选份量',
        activity,
      },
    ]);
  await expect(create()).rejects.toMatchObject({
    code: 'INVALID_ACTIVITY',
    message: expect.stringContaining('允许提交'),
  });
  activity.targets[0].accept.push('B');
  await expect(create()).resolves.toHaveProperty('preview');
});

it('does not advertise or accept legacy presets or template writes', async () => {
  const { editOperationSchema } = await import('../../shared/mcp-contracts');
  const { z } = await import('zod');
  const api = JSON.stringify(z.toJSONSchema(editOperationSchema, { io: 'input' }));
  expect(api).not.toContain('"preset"');
  expect(api).not.toContain('"interaction.upsert"');
  const op = choice([
    { id: 'a', label: 'A' },
    { id: 'b', label: 'B' },
  ]);
  expect(editOperationSchema.safeParse(op).success).toBe(true);
  expect(
    editOperationSchema.safeParse({ ...op, activity: { ...op.activity, preset: 'inspect' } }).success,
  ).toBe(false);
});
