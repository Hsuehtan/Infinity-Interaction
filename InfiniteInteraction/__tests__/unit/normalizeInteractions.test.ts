import { describe, it, expect } from 'vitest';
import { normalizeDocument, normalizeInteractions } from '../../shared/normalize-interactions';
import { activitySchema, defaultActivity } from '../../shared/activity';
import { initialCheckpoints } from '../../shared/checkpoint-policy';
import type { OpenFMVGraph, TimelineInteractionClip as Clip } from '../../app/_types';

function old(id: string, x: number): Clip {
  return {
    id,
    type: 'button',
    template: 'choice',
    choiceGroupId: 'choice-48',
    pauseOnShow: true,
    label: id,
    startTime: 1,
    duration: 2,
    enabled: true,
    rect: { x, y: 0.7, width: 0.35, height: 0.1 },
  };
}
function graph(...clips: Clip[]): OpenFMVGraph {
  return {
    nodes: [{ id: 'gallery', data: { timeline: { tracks: [{ type: 'interaction', clips }] } } }],
    edges: clips.map((c) => ({
      id: c.id,
      source: 'gallery',
      target: 'result' + c.id,
      sourceHandle: 'button:' + c.id + ':click',
    })),
  } as OpenFMVGraph;
}
function read(g: OpenFMVGraph) {
  const clips = g.nodes[0].data.timeline!.tracks[0].clips;
  expect(clips).toHaveLength(1);
  const c = clips[0] as Clip;
  expect(c.choiceGroupId).toBeUndefined();
  expect(c.template).toBeUndefined();
  expect(c.mode).toBeUndefined();
  expect(c.qte).toBeUndefined();
  expect(normalizeInteractions(g)).toStrictEqual(g);
  return activitySchema.parse(c.activity);
}
describe('normalization at the interaction boundary', () => {
  it('merges options without modifying signed input or losing the last independent exit', () => {
    const a = old('a', 0.1),
      b = old('b', 0.55);
    b.authorAlias = '照片';
    b.style = { fillColor: '#123456', shape: 'oval' };
    b.keyframes = [{ id: 'frame', time: 0, property: 'x', value: 0.55 }];
    b.achievementActions = {
      success: [{ achievementId: '00000000-0000-4000-8000-000000000000', formula: '2X+1' }],
      timeout: [],
    };
    const doc = {
      graph: graph(a, b),
      checkpoints: {
        ...initialCheckpoints,
        clips: [
          {
            nodeId: 'gallery',
            clipId: 'a',
            before: 'off' as const,
            after: 'manual' as const,
            sensitive: false,
          },
          {
            nodeId: 'gallery',
            clipId: 'b',
            before: 'auto' as const,
            after: 'auto' as const,
            sensitive: true,
          },
        ],
      },
    };
    const before = structuredClone(doc);
    const next = normalizeDocument(doc);
    expect(doc).toStrictEqual(before);
    expect(normalizeDocument(next)).toStrictEqual(next);
    expect(next.checkpoints.clips).toEqual([
      { nodeId: 'gallery', clipId: 'choice-48', before: 'auto', after: 'manual', sensitive: true },
    ]);
    const result = read(next.graph);
    expect(result).toMatchObject({
      version: 1,
      completion: 'auto',
      targets: [
        {
          kind: 'select',
          options: [
            { id: 'a' },
            {
              id: 'b',
              authorAlias: '照片',
              keyframes: b.keyframes,
              style: { normal: { fill: '#123456' } },
              effects: b.achievementActions.success,
            },
          ],
        },
      ],
      exits: [{ id: 'a', when: { equals: 'a' } }, { id: 'b', when: { equals: 'b' } }, { resume: true }],
    });
    expect(next.graph.edges.map((e) => e.sourceHandle)).toEqual([
      'activity:choice-48:a',
      'activity:choice-48:b',
    ]);
  });
  it('retains a playing choice and its unselected resume behavior', () => {
    const pair = [old('one', 0), old('two', 0.6)].map((c) => ({ ...c, pauseOnShow: false }));
    expect(read(normalizeInteractions(graph(...pair)))).toMatchObject({
      version: 2,
      mode: 'playing',
      targets: [{ id: 'one' }, { id: 'two' }],
      timeout: { resume: true },
    });
  });
  it.each([
    [4, 4],
    [100, 20],
  ])('maps a keyboard QTE with separate timeout output and count %i', (count, expected) => {
    const c = old('key', 0.15);
    delete c.choiceGroupId;
    c.mode = 'qte';
    c.template = 'rapid_click';
    c.style = { cueColor: '#f2f3fc', countdownTrackColor: '#ffffff22', counterFontSize: 17 };
    c.qte = { input: 'space', keyLabel: 'k', clickCount: count, showCountdown: false };
    const g = graph(c);
    g.edges.push({ ...g.edges[0], id: 'expired', sourceHandle: 'button:key:timeout' });
    const updated = normalizeInteractions(g);
    expect(read(updated)).toMatchObject({
      version: 2,
      mode: 'paused',
      targets: [
        {
          action: 'tap',
          key: 'KeyK',
          clickCount: expected,
          showCountdown: false,
          style: { normal: c.style },
        },
      ],
    });
    expect(updated.edges[1].sourceHandle).toBe('activity:key:timeout');
  });
  it('removes preset selection without converting inspect-and-submit to immediate navigation', () => {
    const c = old('museum', 0.25);
    c.activity = defaultActivity('record');
    const a = read(normalizeInteractions(graph(c)));
    expect(a).not.toHaveProperty('preset');
    expect(a).toMatchObject({ record: 'record', completion: 'submit' });
  });
  it('converts a standalone ordinary button', () => {
    const c = old('button', 0);
    delete c.choiceGroupId;
    delete c.template;
    expect(read(normalizeInteractions(graph(c)))).toMatchObject({
      version: 1,
      completion: 'auto',
      targets: [{ kind: 'inspect', detail: false }],
    });
  });
});

it('repairs overlapping choices and movable items without moving the drop zone', () => {
  const one = old('a', 0.2),
    two = old('b', 0.2);
  const choice = read(normalizeInteractions(graph(one, two)));
  if (choice.version !== 1) throw Error();
  const options = choice.targets[0].options!;
  expect(options[0].rect).toEqual(one.rect);
  expect(options[1].rect).not.toEqual(two.rect);
  const place = old('stamp', 0.2);
  const a = defaultActivity('place');
  a.targets = [
    { id: 'mail', kind: 'place', name: '邮票', feedback: '', max: 1, rect: place.rect, drop: place.rect },
  ];
  place.activity = a;
  const migrated = read(normalizeInteractions(graph(place)));
  if (migrated.version !== 1) throw Error();
  expect(migrated.targets[0].drop).toEqual(place.rect);
  expect(migrated.targets[0].rect).not.toEqual(place.rect);
});

it('prunes only dangling legacy edges, preserving connected modern branches and history input',()=>{
 const original=graph(old('a',0),old('b',.5));
 const modern=normalizeInteractions(original);
 const stale={...modern.edges[0],id:'stale',sourceHandle:'button:deleted:click'};
 const mixed={...modern,edges:[...modern.edges,stale,{...stale,id:'orphan',source:'removed'}]};
 expect(normalizeInteractions(mixed).edges).toEqual(modern.edges);
 expect(mixed.edges).toHaveLength(4);
});
