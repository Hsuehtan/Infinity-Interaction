import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import { it, expect, vi } from 'vitest';
import { makeActivity } from '../../app/_features/node-timeline/activity-factory';
import { ensureNodeTimeline, insertTimelineClip } from '../../app/_features/node-timeline';
import {
  gameplayImpact,
  gameplaySwitch,
  GameplayMode,
} from '../../app/_features/node-timeline/components/GameplayMode';
import { activitySources } from '../../app/_features/node-timeline/components/ActivityEditor';
import { nativeOperations } from '../../app/_features/project-session/cloud-save-controller';
import { applyOperations } from '../../server/project-commands';
import { blankDocument } from '../../app/infinite/model';
import { componentInstance } from '../../shared/component';
import { initialCheckpoints } from '../../shared/checkpoint-policy';
import type { AppNode } from '../../app/_types';

function setup() {
  const clip = makeActivity('select', 0, 8);
  const a = clip.activity!;
  if (a.version !== 1) throw Error();
  a.exits[0].resume = false;
  const id = crypto.randomUUID();
  const node: AppNode = {
    id,
    type: 'start',
    data: {
      type: 'start',
      gameplayMode: 'native',
      title: '原画',
      timeline: insertTimelineClip({ timeline: ensureNodeTimeline(), clip }),
    },
    position: { x: 0, y: 0 },
  };
  const graph = {
    nodes: [node],
    edges: [{ id: 'to', source: id, target: id, sourceHandle: 'activity:' + clip.id + ':done' }],
  };
  const source = {
    ...blankDocument('测试'),
    graph,
    checkpoints: {
      ...initialCheckpoints,
      clips: [
        { nodeId: id, clipId: clip.id, before: 'manual' as const, after: 'off' as const, sensitive: true },
      ],
    },
  };
  const replacement = {
    ...makeActivity('click', 0, 8),
    activity: componentInstance(
      {
        packageKey: 'test',
        packageVersion: '1.0.0',
        sdkMajor: 2,
        presentation: 'overlay',
        entry: 'index.html',
        input: ['pointer', 'keyboard', 'step'],
        modes: ['paused'],
        outputs: { ok: { type: 'boolean' } },
        params: {},
        resources: {},
        capabilities: [],
        exits: ['left', 'right'],
      },
      'a'.repeat(64),
      'new',
    ),
  };
  return { clip, a, source, replacement, props: { node, ...graph, checkpoints: source.checkpoints } };
}
it('switches in one final graph, retains original for undo, clears affected overrides and named edges', () => {
  const { source, props, replacement } = setup();
  const original = structuredClone(source);
  const ops = gameplaySwitch(props, 'external', replacement);
  expect(ops.map((o) => o.type)).toEqual(['scene.gameplay', 'timeline.replace', 'edge.disconnect']);
  const after = applyOperations(source, ops);
  expect(after.graph.nodes[0].data.gameplayMode).toBe('external');
  expect(after.checkpoints?.clips).toEqual([]);
  expect(after.graph.edges).toHaveLength(0);
  expect(activitySources(after.graph.nodes)).toMatchObject([{ record: 'new', field: 'ok' }]);
  expect(source).toEqual(original);
  expect(nativeOperations(source.graph, after.graph)).toMatchObject([
    { type: 'scene.gameplay', gameplayMode: 'external' },
    { type: 'timeline.replace' },
    { type: 'edge.disconnect' },
  ]);
});
it('blocks removing even hidden gameplay when an unreachable scene needs its record', () => {
  const { props, a } = setup();
  props.node.data.timeline!.tracks.forEach((t) => {
    t.hidden = true;
  });
  const dependent = makeActivity('display', 0, 8, {
    field: a.targets[0].id,
    record: a.record,
    empty: '未填写',
  });
  props.nodes.push({
    ...props.node,
    id: 'another',
    data: {
      ...props.node.data,
      title: '结局',
      timeline: insertTimelineClip({ timeline: ensureNodeTimeline(), clip: dependent }),
    },
  });
  expect(gameplayImpact(props).dependencies.join()).toContain('结局');
  expect(() => gameplaySwitch(props, 'external')).toThrow('重新绑定');
});
it('only submits a destructive change after confirmation and keeps the original choice on failure', async () => {
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
  const { props } = setup();
  const commit = vi.fn(async () => false);
  const container = document.createElement('div');
  document.body.appendChild(container);
  const root = createRoot(container);
  try {
    await act(async () => root.render(<GameplayMode {...props} time={0} commit={commit} />));
    const button = (s: string) =>
      Array.from(document.querySelectorAll('button')).find((b) => b.textContent === s)!;
    await act(async () => button('外部玩法').click());
    await act(async () => button('取消').click());
    expect(commit).not.toHaveBeenCalled();
    await act(async () => button('外部玩法').click());
    await act(async () => button('移除原互动并切换').click());
    expect(commit).toHaveBeenCalledOnce();
    expect(document.body.textContent).toContain('切换未保存');
    expect(button('原生玩法').getAttribute('aria-pressed')).toBe('true');
  } finally {
    act(() => root.unmount());
    container.remove();
  }
});

import { versionPlan } from '../../app/_features/node-timeline/components/ComponentEditor';
import { compileEdit } from '../../server/mcp/compile';
it('requires unlocking a protected interaction before switching by UI, API or MCP', async () => {
  const { source, props } = setup();
  const ops = gameplaySwitch(props, 'external');
  const track = props.node.data.timeline!.tracks.find((t) => t.clips.length)!;
  track.locked = true;
  const before = structuredClone(source);
  expect(() => gameplaySwitch(props, 'external')).toThrow('解锁');
  expect(() => applyOperations(source, ops.reverse())).toThrow('解锁');
  await expect(
    compileEdit({ query: async () => ({ rows: [] }) } as never, crypto.randomUUID(), source, [
      { type: 'scene.gameplay', sceneId: props.node.id, gameplayMode: 'external' },
    ]),
  ).rejects.toMatchObject({ code: 'TRACK_LOCKED' });
  expect(source).toEqual(before);
  track.locked = false;
  expect(applyOperations(source, gameplaySwitch(props, 'external')).graph.nodes[0].data.gameplayMode).toBe(
    'external',
  );
});
it('allows a confirmed rollback of unconnected exits and keeps compatible overrides', () => {
  const a = setup().replacement.activity;
  const image = { assetId: crypto.randomUUID() };
  a.manifest.resources = {
    poster: { type: 'image', required: true },
    sound: { type: 'audio', required: false },
  };
  a.resources = { poster: image, sound: { assetId: crypto.randomUUID() } };
  a.manifest.params = {
    title: { type: 'label', default: '默认' },
    count: { type: 'integer', min: 0, max: 10, default: 1 },
  };
  a.params = { title: '自定义', count: 7 };
  const manifest = structuredClone(a.manifest);
  manifest.exits = ['left'];
  manifest.params.count = { type: 'integer', min: 0, max: 3, default: 2 };
  manifest.resources.sound.type = 'image';
  const entry = { manifest, digest: 'b'.repeat(64) };
  const plan = versionPlan(a, entry, [], 's', 'c');
  expect(plan.blocked).toEqual([]);
  expect(plan.fields.resources).toEqual({ poster: image });
  expect(plan.fields.params).toEqual({ title: '自定义', count: 2 });
  expect(plan.changes).toHaveLength(3);
  expect(plan.fields.exits).toEqual([a.exits[0]]);
  expect(
    versionPlan(
      a,
      entry,
      [{ source: 's', target: 't', sourceHandle: 'activity:c:right', id: 'edge' }],
      's',
      'c',
    ).blocked[0],
  ).toContain('连线');
  a.inputs = { route: { record: 'prev', field: 'id', empty: 'none' } };
  expect(versionPlan(a, entry, [], 's', 'c').blocked[0]).toContain('引用');
});
