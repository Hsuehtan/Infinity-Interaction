import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { componentInstance } from '../../shared/component';
import { activityReferences } from '../../shared/activity';
import { blankDocument } from '../../app/infinite/model';
import { makeActivity } from '../../app/_features/node-timeline/activity-factory';
import { ensureNodeTimeline, insertTimelineClip } from '../../app/_features/node-timeline';
import { gameplayIssues } from '../../shared/gameplay';
import { compileEdit } from '../../server/mcp/compile';
import { checkPackage } from '../../server/interaction-packages';
import { applyOperations } from '../../server/project-commands';
import { convertPackage } from '../../server/compile-gameplay';
import type { AppNode } from '../../app/_types';

const read = (name: string) => JSON.parse(readFileSync('component-sdk/examples/' + name + '.json', 'utf8'));
function fixture() {
  const a = makeActivity('select', 0, 5),
    b = makeActivity('click', 0, 5),
    c = makeActivity('display', 0, 5);
  if (a.activity?.version !== 1 || c.activity?.version !== 1) throw Error();
  const target = a.activity.targets[0];
  const raw = read('web');
  raw.manifest.inputs = { route: { type: 'enum', values: target.options!.map((x) => x.id) } };
  const { pkg, digest } = checkPackage(raw);
  const instance = componentInstance(pkg.manifest, digest, 'web');
  instance.inputs.route = { record: a.activity.record, field: target.id, empty: target.options![0].id };
  b.activity = instance;
  c.activity.targets[0].source = { record: 'web', field: 'status', empty: '未操作' };
  const nodes: AppNode[] = [a, b, c].map((clip, i) => ({
    id: crypto.randomUUID(),
    position: { x: i * 320, y: 0 },
    type: 'scene',
    data: {
      title: 'scene' + i,
      type: 'scene',
      gameplayMode: i === 1 ? 'external' : 'native',
      timeline: insertTimelineClip({ timeline: ensureNodeTimeline(), clip }),
    },
  }));
  return { nodes, pkg };
}
it('copies B with a new output record and preserves inbound A and downstream C', async () => {
  const { nodes, pkg } = fixture();
  expect(activityReferences(nodes)).toEqual([]);
  const doc = { ...blankDocument('ABC'), graph: { nodes, edges: [] } };
  const client = {
    query: async (sql: string) => ({ rows: sql.includes('interaction_packages') ? [{ source: pkg }] : [] }),
  };
  const proposal = await compileEdit(client as never, crypto.randomUUID(), doc, [
    {
      type: 'scene.copy',
      sceneId: 'new:B',
      sourceSceneId: nodes[1].id,
      title: '副本',
      position: { x: 0, y: 500 },
    },
  ]);
  const result = applyOperations(doc, proposal.operations);
  expect(result.graph.nodes[3].data.gameplayMode).toBe('external');
  const clip = result.graph.nodes[3].data
    .timeline!.tracks.flatMap((t) => t.clips)
    .find((c) => c.type === 'button')!;
  if (clip.type !== 'button' || clip.activity?.version !== 2 || clip.activity.kind !== 'component')
    throw Error();
  expect(clip.activity.record).not.toBe('web');
  expect(activityReferences(result.graph.nodes)).toEqual([]);
  expect(result.graph.nodes[2].data.timeline).toEqual(nodes[2].data.timeline);
});
it('rejects wrong modes even hidden, disabled or offset and uses half-open external windows', () => {
  const { nodes } = fixture();
  const track = nodes[1].data.timeline!.tracks.find((t) => t.clips.length)!;
  const second = structuredClone(track);
  second.id = 'second';
  second.hidden = true;
  second.clips[0].enabled = false;
  second.clips[0].startTime = track.clips[0].startTime + track.clips[0].duration;
  nodes[1].data.timeline!.tracks.push(second);
  expect(gameplayIssues(nodes)).toEqual([]);
  second.clips[0].startTime -= 0.01;
  expect(gameplayIssues(nodes)[0]?.trackId).toBe('second');
  nodes[1].data.gameplayMode = 'native';
  expect(gameplayIssues(nodes).length).toBeGreaterThanOrEqual(2);
});
it('compiles immutable legacy data deterministically and verifies original digest', () => {
  const { pkg, digest } = checkPackage(read('starter'));
  const a = componentInstance(pkg.manifest, digest, 'migration');
  const upgraded = convertPackage(pkg, a);
  expect(upgraded.pkg.manifest.sdkMajor).toBe(2);
  expect(convertPackage(pkg, a)).toEqual(upgraded);
  expect(() => convertPackage(pkg, { ...a, digest: '0'.repeat(64) })).toThrow('SOURCE_MISMATCH');
});
it('accepts native → web → native in one MCP transaction and refuses a mode-only rewrite', async () => {
  const { nodes, pkg } = fixture();
  const client = {
    query: async (sql: string) => ({ rows: sql.includes('interaction_packages') ? [{ source: pkg }] : [] }),
  };
  const doc = blankDocument('ABC');
  const ops = nodes.flatMap((n, i) => {
    const clip = n.data.timeline!.tracks.flatMap((t) => t.clips).find((c) => c.type === 'button')!;
    if (clip.type !== 'button') throw Error();
    const sceneId = 'new:scene' + i;
    return [
      {
        type: 'scene.create',
        sceneId,
        kind: ['start', 'scene', 'end'][i],
        title: '幕' + i,
        position: n.position,
      },
      ...(i === 1 ? [{ type: 'scene.gameplay', sceneId, gameplayMode: 'external' }] : []),
      {
        type: 'activity.upsert',
        sceneId,
        interactionId: 'new:action' + i,
        startTime: 0,
        duration: 5,
        label: '操作',
        activity: clip.activity,
      },
    ];
  });
  const proposal = await compileEdit(client as never, crypto.randomUUID(), doc, ops);
  const result = applyOperations(doc, proposal.operations);
  expect(activityReferences(result.graph.nodes)).toEqual([]);
  expect(result.graph.nodes.map((n) => n.data.gameplayMode)).toEqual(['native', 'external', 'native']);
  await expect(
    compileEdit(client as never, crypto.randomUUID(), result, [
      { type: 'scene.gameplay', sceneId: result.graph.nodes[1].id, gameplayMode: 'native' },
    ]),
  ).rejects.toMatchObject({ code: 'SCENE_GAMEPLAY_CONFLICT' });
  expect(result.graph.nodes[1].data.gameplayMode).toBe('external');
});
