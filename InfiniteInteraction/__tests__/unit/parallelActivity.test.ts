import type { RuntimeSnapshot } from '../../app/_utils/graphRuntime';
import { runInNewContext } from 'node:vm';
import { describe, it, expect } from 'vitest';
import { buildRuntimeCoreBrowserScript, createRuntime } from '../../shared/runtimeCore.mjs';
import { captureCheckpoint, validateCheckpoint, saveBlocked } from '../../shared/checkpoints';
import { checkpointIssues, initialCheckpoints } from '../../shared/checkpoint-policy';

const ctx = { window: {} as { OpenFMVRuntimeCore?: { createRuntime: typeof createRuntime } } };
runInNewContext(buildRuntimeCoreBrowserScript(), ctx);
const policy = { ...initialCheckpoints, enabled: true };
const achievementSystem = {
  version: 1,
  definitions: [{ id: 'score', min: 0, max: 100, initial: 0, target: 2 }],
  components: [],
};
const rect = { x: 0, y: 0, width: 0.18, height: 0.18 };
function project(branch = '') {
  const clips = ['open', 'select', 'place'].map((id, i) => ({
    id,
    enabled: true,
    type: 'button',
    startTime: i + 1,
    duration: 3,
    pauseOnShow: true,
    rect,
    activity: {
      version: 1,
      record: id,
      completion: 'auto',
      minimum: 1,
      targets: [
        {
          id: 'item',
          kind: i ? id : 'inspect',
          name: id,
          rect: { ...rect, x: i * 0.2 },
          feedback: '',
          detail: false,
          ...(i === 1
            ? { options: [{ id: 'a', label: 'A' }] }
            : i === 2
              ? { max: 1, drop: { ...rect, x: 0.8 } }
              : {}),
        },
      ],
      effects: [{ achievementId: 'score', formula: 'X+1' }],
      ...(i === 1 ? { cancel: { id: 'stop', name: '取消', resume: true } } : {}),
      exits: [{ id: id + '-end', name: '完成', resume: !branch || i === 0 }],
    },
  }));
  return {
    nodes: [
      {
        id: 's',
        type: 'start',
        data: {
          timeline: {
            version: 2,
            duration: 7,
            tracks: clips.map((c) => ({ id: c.id, type: 'interaction', clips: [c] })),
          },
        },
      },
      { id: 'e', type: 'end', data: {} },
      { id: 'other', type: 'end', data: {} },
    ],
    edges: ['select', 'place'].map((id) => ({
      source: 's',
      sourceHandle: 'activity:' + id + ':' + id + '-end',
      target: id === 'place' ? branch : 'e',
    })),
  };
}
for (const [name, factory] of [
  ['main', createRuntime],
  ['offline', ctx.window.OpenFMVRuntimeCore!.createRuntime],
] as const)
  describe('parallel ' + name, () => {
    function begin(branch = '', graph = project(branch)) {
      const runtime = factory(graph, { achievementSystem });
      runtime.start();
      const earlier = runtime.dispatch({ type: 'timeline.time.update', time: 2.9 });
      expect(earlier.activity).toBeUndefined();
      const entered = runtime.dispatch({ type: 'timeline.time.update', time: 6 });
      expect(entered.timelineTime).toBe(3);
      expect(entered.activity.members.map((m: { clipId: string }) => m.clipId)).toEqual([
        'open',
        'select',
        'place',
      ]);
      let id = 0;
      const send = (clipId: string, action: string, value?: unknown, eventId = String(++id)) =>
        runtime.dispatch({
          type: 'activity.action',
          clipId,
          action,
          targetId: 'item',
          value,
          eventId,
          attempt: 1,
          visit: 1,
          nodeId: 's',
        });
      const fill = () => {
        send('open', 'open', undefined, 'same');
        send('select', 'set', 'a', 'same');
        return send('place', 'place', { x: 0.83, y: 0.1 });
      };
      return { runtime, earlier, entered, send, fill, graph };
    }
    it('keeps distinct drafts, reports missing actions and commits records and achievements exactly once', () => {
      const { send, fill } = begin('e');
      send('open', 'open');
      const early = send('open', 'submit');
      expect(early.activity.feedback).toContain('select');
      expect(early.records).toBeUndefined();
      expect(early.achievements.values.score).toBe(0);
      expect(fill().records).toBeUndefined();
      const done = send('open', 'submit');
      expect(done.history).toEqual(['s', 'e']);
      expect(done.lastTransition.outputId).toBe('activity:select:select-end');
      expect(done.lastActivityExits).toEqual({
        open: 'open-end',
        select: 'select-end',
        place: 'place-end',
      });
      expect(done.records).toEqual({
        open: { count: 1, values: { item: true } },
        select: { count: 1, values: { item: 'a' } },
        place: { count: 1, values: { item: 1 } },
      });
      expect(done.achievements.values.score).toBe(3);
      expect(send('open', 'submit').achievements.values.score).toBe(3);
    });
    it('rejects incompatible outcomes without partial commits', () => {
      const { send, fill } = begin('other');
      fill();
      const fail = send('select', 'submit');
      expect(fail.activity.rejected).toBe(true);
      expect(fail.achievements.values.score).toBe(0);
      expect(fail.records).toBeUndefined();
      expect(fail.passed).toBeUndefined();
    });
    it('restores at the shared pause, protects sensitive members and rejects partial checkpoint flags', () => {
      const { send, runtime, earlier, entered, graph } = begin();
      const before = captureCheckpoint(
        runtime.program,
        policy,
        entered as RuntimeSnapshot,
        earlier as RuntimeSnapshot,
      )!.point;
      expect(before.timelineTime).toBe(3);
      validateCheckpoint(runtime.program, policy, before);
      const load = factory(graph, { achievementSystem, checkpoint: before });
      expect(load.getSnapshot().activity.members).toHaveLength(3);
      const sensitive = {
        ...policy,
        clips: [
          {
            nodeId: 's',
            clipId: 'place',
            before: 'auto' as const,
            after: 'auto' as const,
            sensitive: true,
          },
        ],
      };
      expect(saveBlocked(sensitive, entered as RuntimeSnapshot)).toBe(true);
      expect(() => validateCheckpoint(runtime.program, sensitive, before)).toThrow();
      send('open', 'open');
      const aborted = send('select', 'cancel');
      expect(aborted.records).toBeUndefined();
      expect(aborted.passed).toEqual({ '1:open': true, '1:select': true, '1:place': true });
      const after = captureCheckpoint(
        runtime.program,
        policy,
        aborted as RuntimeSnapshot,
        entered as RuntimeSnapshot,
      )!.point;
      validateCheckpoint(runtime.program, policy, after);
      expect(() =>
        validateCheckpoint(runtime.program, policy, {
          ...after,
          records: { open: { count: 1, values: { item: true } } },
        }),
      ).toThrow();
      expect(() =>
        validateCheckpoint(runtime.program, policy, { ...after, passed: { '1:open': true } }),
      ).toThrow();
      expect(send('select', 'submit').records).toBeUndefined();
    });

    it('resumes a chain into the next distinct window instead of dropping or merging it', () => {
      const graph = project();
      graph.nodes[0].data.timeline!.tracks[2].clips[0].startTime = 4;
      const r = factory(graph);
      r.start();
      const entered = r.dispatch({ type: 'timeline.time.update', time: 6 });
      expect(entered.timelineTime).toBe(2);
      expect(entered.activity.members).toHaveLength(2);
      const ev = {
        type: 'activity.action',
        visit: 1,
        attempt: 1,
        nodeId: 's',
        eventId: 'cancel',
        clipId: 'select',
        action: 'cancel',
      };
      r.dispatch(ev);
      const next = r.dispatch({ type: 'timeline.time.update', time: 6 });
      expect(next.timelineTime).toBe(4);
      expect(next.activity.clipId).toBe('place');
      expect(next.activity.members).toBeUndefined();
    });
    it('restores all members for redo and rejects stale attempts', () => {
      const { fill, send, runtime } = begin();
      fill();
      send('select', 'submit');
      runtime.dispatch({ type: 'navigate', nodeId: 's' });
      const again = runtime.dispatch({ type: 'timeline.time.update', time: 5 });
      expect(again.activity.review).toBe(true);
      const redo = {
        type: 'activity.action',
        visit: 2,
        nodeId: 's',
        attempt: 1,
        eventId: 'new',
        clipId: 'open',
        action: 'redo',
      };
      expect(runtime.dispatch(redo).activity.members.map((m: { attempt: number }) => m.attempt)).toEqual(
        [2, 2, 2],
      );
      expect(
        runtime.dispatch({ ...redo, action: 'open', targetId: 'item', eventId: 'late' }).activity.values,
      ).toEqual({});
    });
    it('allows optional input, validates required data and rejects partial achievement updates', () => {
      const graph = project();
      const clips = graph.nodes[0].data.timeline!.tracks.map((t) => t.clips[0]);
      Object.assign(clips[0].activity.targets[0], { kind: 'text', required: true, detail: undefined });
      Object.assign(clips[2].activity.targets[0], {
        kind: 'number',
        required: false,
        detail: undefined,
        accept: ['1'],
      });
      clips[1].activity.effects[0].formula = 'X/0';
      const { send } = begin('', graph);
      send('select', 'set', 'a');
      expect(send('select', 'submit').activity.rejected).toBe(true);
      send('open', 'set', '小禾');
      const done = send('open', 'submit');
      expect(done.records.place.values).toEqual({});
      expect(done.records.open.values.item).toBe('小禾');
      expect(done.achievements.values.score).toBe(0);
      expect(done.achievements.diagnostics).toHaveLength(1);
    });

    it('cancels a redo back to both saved values even when there is an explicit cancel route', () => {
      const graph = project();
      const tracks = graph.nodes[0].data.timeline!.tracks;
      tracks.pop();
      Object.assign(tracks[0].clips[0].activity.targets[0], {
        kind: 'text',
        required: true,
        detail: undefined,
      });
      const choice = tracks[1].clips[0].activity.targets[0];
      if (!('options' in choice)) throw new Error('missing selection');
      choice.options.push({ id: 'b', label: 'B' });
      const runtime = factory(graph, { achievementSystem });
      runtime.start();
      let serial = 0;
      const act = (visit: number, attempt: number, clipId: string, action: string, value?: string) =>
        runtime.dispatch({
          type: 'activity.action',
          visit,
          nodeId: 's',
          attempt,
          eventId: String(++serial),
          clipId,
          action,
          targetId: 'item',
          value,
        });
      runtime.dispatch({ type: 'timeline.time.update', time: 3 });
      act(1, 1, 'open', 'set', '原文');
      act(1, 1, 'select', 'set', 'a');
      const first = act(1, 1, 'open', 'submit');
      runtime.dispatch({ type: 'navigate', nodeId: 's' });
      runtime.dispatch({ type: 'timeline.time.update', time: 3 });
      act(2, 1, 'open', 'redo');
      act(2, 2, 'open', 'set', '修改');
      act(2, 2, 'select', 'set', 'b');
      const restored = act(2, 2, 'open', 'cancel');
      expect(restored.activity.review).toBe(true);
      expect(restored.activity.members.map((m: { values: { item: string } }) => m.values.item)).toEqual([
        '原文',
        'a',
      ]);
      expect(restored.passed).toEqual(first.passed);
      expect(restored.records).toEqual(first.records);
      expect(restored.achievements).toEqual(first.achievements);
      expect(act(2, 2, 'select', 'cancel').activity.review).toBe(true);
      expect(act(2, 3, 'select', 'cancel').activity).toBeUndefined();
    });

    it('selects explicit checkpoint modes for all members independent of track order', () => {
      for (const reverse of [false, true])
        for (const [global, local] of [
          ['off', 'auto'],
          ['auto', 'manual'],
        ] as const) {
          const graph = project();
          if (reverse) graph.nodes[0].data.timeline!.tracks.reverse();
          const { runtime, entered, earlier, fill, send } = begin('', graph);
          const options = {
            ...policy,
            before: global,
            after: global,
            clips: [{ nodeId: 's', clipId: 'select', before: local, after: local, sensitive: false }],
          };
          const before = captureCheckpoint(
            runtime.program,
            options,
            entered as RuntimeSnapshot,
            earlier as RuntimeSnapshot,
          )!;
          expect(before.mode).toBe(local);
          expect(before.point.origin?.clipId).toBe('select');
          validateCheckpoint(runtime.program, options, before.point);
          const ready = fill();
          const after = captureCheckpoint(
            runtime.program,
            options,
            send('open', 'submit') as RuntimeSnapshot,
            ready as RuntimeSnapshot,
          )!;
          expect(after.mode).toBe(local);
          expect(after.point.origin?.clipId).toBe('select');
          validateCheckpoint(runtime.program, options, after.point);
        }
    });
    it('exits through a later clip without retaining partial drafts', () => {
      const graph = project();
      const tracks = graph.nodes[0].data.timeline!.tracks;
      const later = structuredClone(tracks[0]);
      later.id = 'later';
      later.clips[0].id = 'later';
      later.clips[0].startTime = 6;
      Object.assign(later.clips[0].activity, { record: 'later', escape: { id: 'leave', name: '离开' } });
      tracks.push(later);
      graph.edges.push({ source: 's', sourceHandle: 'activity:later:leave', target: 'e' });
      const { send } = begin('', graph);
      send('open', 'open');
      const done = send('later', 'exit');
      expect(done.currentNodeId).toBe('e');
      expect(done.records).toBeUndefined();
      expect(done.lastActivityExits).toEqual({ later: 'leave' });
    });
  });
it('reports no checkpoint fallback when another member makes the shared screen sensitive', () => {
  const graph = project();
  const tracks = graph.nodes[0].data.timeline!.tracks;
  Object.assign(tracks[0].clips[0].activity.targets[0], { kind: 'text' });
  Object.assign(tracks[0].clips[0].activity.exits[0], { when: { field: 'item', equals: 'x' } });
  const source = graph as unknown as Parameters<typeof checkpointIssues>[0];
  const rule = {
    nodeId: 's',
    clipId: 'select',
    before: 'auto' as const,
    after: 'auto' as const,
    sensitive: true,
  };
  const guarded = { ...policy, entry: 'off' as const, clips: [rule] };
  expect(checkpointIssues(source, guarded)[0].severity).toBe('error');
  expect(checkpointIssues(source, { ...guarded, entry: 'auto' })[0].severity).toBe('warning');
  expect(
    checkpointIssues(source, { ...guarded, before: 'off', clips: [{ ...rule, sensitive: false }] })[0]
      .severity,
  ).toBe('warning');
  tracks[1].clips[0].startTime = 0;
  expect(checkpointIssues(source, { ...guarded, entry: 'auto' })[0].severity).toBe('error');
});
