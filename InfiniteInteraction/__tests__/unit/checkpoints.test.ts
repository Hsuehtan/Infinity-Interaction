import { useRuntimeSessionStore as store } from '../../app/_features/runtime-session/store';
import { describe, it, expect } from 'vitest';
import { captureCheckpoint, validateCheckpoint, saveBlocked } from '../../shared/checkpoints';
import { checkpointIssues, checkpointPolicySchema, initialCheckpoints } from '../../shared/checkpoint-policy';
import { createRuntime } from '../../app/_utils/graphRuntime';
import { defaultActivity, type Activity } from '../../shared/activity';
import { defaultTemporal } from '../../shared/temporal';
import { playbackSnapshot } from '../../server/publishing/snapshot';
import { applyOperations } from '../../server/project-commands';
import { blankDocument } from '../../app/infinite/model';
import type { OpenFMVGraph } from '../../app/_types';

const policy = { ...initialCheckpoints, enabled: true };
const achievementSystem = {
  version: 1 as const,
  definitions: [{ id: 'art', min: 0, max: 5, initial: 0, target: 1, name: '小画家', description: '' }],
  components: [],
};
const act = {
  ...defaultActivity('a'),
  targets:defaultActivity('a').targets.map(t=>({...t,detail:false})),
  effects: [{ achievementId: 'art', formula: 'X+1' }],
  milestone: 'award',
};
const graphFor = (a: Activity = act, second = false): OpenFMVGraph => {
  const button = {
    type: 'button',
    id: 'a',
    enabled: true,
    startTime: 1,
    duration: 2,
    pauseOnShow: true,
    activity: a,
    rect: { x: 0, y: 0, width: 1, height: 1 },
  };
  return {
    nodes: [
      {
        type: 'start',
        id: 's',
        position: { x: 0, y: 0 },
        data: {
          type: 'start',
          title: '开场',
          timeline: {
            version: 2,
            duration: 3,
            tracks: [
              {
                id: 'buttons',
                type: 'interaction',
                name: '交互',
                clips: second ? [button, { ...button, id: 'b', activity: defaultActivity('b') }] : [button],
              },
            ],
            bookmarks: [],
          },
        },
      },
      { type: 'end', id: 'f', data: { type: 'end', title: '闭幕' }, position: { x: 5, y: 0 } },
    ],
    edges: [{ source: 's', sourceHandle: 'activity:a:done', target: 'f', id: 'e' }],
  } as OpenFMVGraph;
};
const open = {
  type: 'activity.action',
  nodeId: 's',
  visit: 1,
  attempt: 1,
  action: 'open',
  clipId: 'a',
  eventId: 'open',
  targetId: 'photo',
} as const;
const submit = { ...open, action: 'submit', eventId: 'submit' } as const;
const advance = { type: 'timeline.time.update', time: 1 } as const;
describe('REQ-029 isolated checked points', () => {
  it('rotates the browser dispatch channel on recovery and preserves practice on replay', () => {
    const graph = graphFor();
    const initial = store.getState().start(graph)!;
    const old = store.getState().dispatch;
    const point = captureCheckpoint(store.getState().runtime!.program, policy, initial)!.point;
    store.getState().start(graph, { checkpoint: point });
    old(advance);
    expect(store.getState().snapshot?.timelineTime).toBe(0);
    store.getState().dispatch(advance);
    expect(store.getState().snapshot?.activity?.clipId).toBe('a');
    store.getState().start(graph, { initialState: { practice: true } });
    expect(store.getState().dispatch({ type: 'restart' })?.practice).toBe(true);
    store.getState().stop();
  });
  it('stores fresh attempts only and rejects a previous callback', () => {
    const graph = graphFor();
    const r = createRuntime(graph, { achievementSystem });
    const initial = r.start();
    expect(captureCheckpoint(r.program, policy, initial)?.point.kind).toBe('entry');
    const entered = r.dispatch(advance);
    const point = captureCheckpoint(r.program, policy, entered, initial)!.point;
    const touched = r.dispatch(open);
    expect(captureCheckpoint(r.program, policy, touched, entered)).toBeNull();
    const restored = createRuntime(graph, { achievementSystem, checkpoint: point });
    expect(restored.start().activity?.values).toEqual({});
    expect(restored.dispatch(open).activity?.values).toEqual({});
    const latest = restored.getSnapshot().activity!.attempt;
    expect(restored.dispatch({ ...open, attempt: latest }).activity?.values).toEqual({ photo: true });
  });
  it('does not replay settled achievements or stop at a passed activity', () => {
    const graph = graphFor();
    const r = createRuntime(graph, { achievementSystem });
    r.start();
    r.dispatch(advance);
    const touched = r.dispatch(open);
    const done = r.dispatch(submit);
    const point = captureCheckpoint(r.program, policy, done, touched)!.point;
    expect(point.kind).toBe('after');
    expect(point.passed).toEqual({ '1:a': true });
    const restored = createRuntime(graph, { achievementSystem, checkpoint: point });
    expect(restored.start().activity).toBeUndefined();
    expect(restored.dispatch(submit).achievements?.values.art).toBe(1);
    expect(restored.dispatch(advance).activity).toBeUndefined();
    expect(restored.getSnapshot().records?.a.count).toBe(1);
    expect(restored.getSnapshot().achievements?.settled).toEqual({ 'milestone:award': true });
    for (const changes of [
      { history: ['s', 's'] },
      { format: 2 },
      { timelineTime: 9 },
      { timelineTime: 0.9 },
      { passed: {} },
      { records: { b: { count: 1, values: {} } } },
      { records: { a: { count: 2, values: {} } } },
      { records: { a: { count: 1, values: { photo: 'x' } } } },
      { achievements: undefined },
      { private: 'secret' },
    ]) {
      expect(() => validateCheckpoint(r.program, policy, { ...point, ...changes })).toThrow();
    }
  });
  it('enters only a second interaction at the same time and never repeats the jump', () => {
    const graph = graphFor(act, true);
    const r = createRuntime(graph, { achievementSystem });
    r.start();
    r.dispatch(advance);
    const touched = r.dispatch(open);
    const point = captureCheckpoint(r.program, policy, r.dispatch(submit), touched)!.point;
    const restored = createRuntime(graph, { achievementSystem, checkpoint: point });
    expect(restored.start().activity?.clipId).toBe('b');
    expect(restored.dispatch(advance).history).toEqual(['s']);
    const endGraph = graphFor({ ...act, exits: [{ id: 'done', name: '继续' }] });
    const e = createRuntime(endGraph, { achievementSystem });
    e.start();
    e.dispatch(advance);
    const prev = e.dispatch(open);
    const final = captureCheckpoint(e.program, policy, e.dispatch(submit), prev)!.point;
    expect(final.kind).toBe('completed');
    const read = createRuntime(endGraph, { achievementSystem, checkpoint: final });
    expect(read.start().history).toEqual(['s', 'f']);
    expect(read.dispatch(submit).achievements?.values.art).toBe(1);
  });
  it('does not store half holds or private inputs and refuses incomplete required results', () => {
    const graph = graphFor(defaultTemporal('a', 2));
    const r = createRuntime(graph);
    const initial = r.start();
    const entered = r.dispatch(advance);
    const partial = r.dispatch({
      type: 'temporal.input',
      time: 1.1,
      visit: 1,
      attempt: 1,
      eventId: 'p',
      nodeId: 's',
      clipId: 'a',
      action: 'down',
      pointer: 'x',
      targetId: 'hold',
    });
    expect(partial.activity?.temporal?.holds).toHaveLength(1);
    expect(captureCheckpoint(r.program, policy, partial, entered)).toBeNull();
    const point = captureCheckpoint(r.program, policy, entered, initial)!.point;
    const restored = createRuntime(graph, { checkpoint: point });
    expect(restored.start().activity?.temporal?.holds).toEqual([]);
    const c = {
      ...act,
      targets: [
        { ...act.targets[0], required: true },
        { ...act.targets[1], kind: 'text' as const },
      ],
    };
    const form = createRuntime(graphFor(c), { achievementSystem });
    form.start();
    form.dispatch(advance);
    form.dispatch(open);
    const typed = form.dispatch({
      ...open,
      action: 'set',
      targetId: 'sound',
      value: 'SECRET_T29',
      eventId: 'note',
    });
    const done = form.dispatch(submit);
    const safe = captureCheckpoint(form.program, policy, done, typed)!.point;
    expect(JSON.stringify(safe)).not.toContain('SECRET_T29');
    expect(() => validateCheckpoint(form.program, policy, { ...safe, records: {} })).toThrow();
    expect(() =>
      validateCheckpoint(form.program, policy, { ...safe, records: { a: { count: 1, values: {} } } }),
    ).toThrow();
  });
  it('rejects checkpoints without a fallback for a guarded private answer', () => {
    const c = {
      ...act,
      targets: [{ ...act.targets[0], kind: 'text' as const }],
      exits: [{ id: 'answer', name: '已回答', when: { field: 'photo', equals: 'secret' } }, ...act.exits],
    };
    const graph = graphFor(c);
    expect(checkpointIssues(graph, policy)[0].severity).toBe('warning');
    expect(checkpointIssues(graph, { ...policy, before: 'off', entry: 'off' })[0].severity).toBe('error');
    const r = createRuntime(graph, { achievementSystem });
    r.start();
    r.dispatch(advance);
    const prev = r.dispatch({ ...open, action: 'set', value: 'another' });
    expect(() => captureCheckpoint(r.program, policy, r.dispatch(submit), prev)).toThrow(/重新填写/);
  });
  it('forbids saves for sensitive clips, practice and disabled policies; filters copied/deleted rules', () => {
    const graph = graphFor();
    const r = createRuntime(graph, { achievementSystem });
    const initial = r.start();
    const s = r.dispatch(advance);
    const rule = {
      nodeId: 's',
      clipId: 'a',
      sensitive: true,
      before: 'off' as const,
      after: 'auto' as const,
    };
    const restricted = { ...policy, clips: [rule] };
    expect(saveBlocked(restricted, s)).toBe(true);
    expect(captureCheckpoint(r.program, restricted, s, initial)).toBeNull();
    expect(captureCheckpoint(r.program, initialCheckpoints, s, initial)).toBeNull();
    expect(captureCheckpoint(r.program, policy, { ...s, practice: true }, initial)).toBeNull();
    expect(checkpointPolicySchema.safeParse({ ...policy, clips: [rule, rule] }).success).toBe(false);
    const doc = { ...blankDocument('sample'), graph, achievements: achievementSystem };
    expect(playbackSnapshot(doc, 'v').schemaVersion).toBe(4);
    expect(() =>
      applyOperations(doc, [
        { type: 'checkpoints.set', policy: { ...policy, clips: [{ ...rule, clipId: 'missing' }] } },
      ]),
    ).toThrow();
    const configured = applyOperations(doc, [{ type: 'checkpoints.set', policy: restricted }]);
    expect(playbackSnapshot(configured, 'v').schemaVersion).toBe(4);
    const copy = applyOperations(configured, [
      { type: 'scene.copy', sourceId: 's', id: 'other', position: { x: 0, y: 0 } },
    ]);
    expect(copy.checkpoints!.clips![1]).toMatchObject({ nodeId: 'other', sensitive: true });
    expect(copy.checkpoints!.clips![1].clipId).not.toBe('a');
    const removed = applyOperations(copy, [{ type: 'scene.delete', id: 'other' }]);
    expect(removed.checkpoints).toEqual(restricted);
  });
});
