import { describe, it, expect } from 'vitest';
import { runInNewContext } from 'node:vm';
import { activitySchema, defaultActivity, type Activity } from '../../shared/activity';
import { createRuntime, buildRuntimeCoreBrowserScript } from '../../shared/runtimeCore.mjs';
import { editOperationSchema } from '../../shared/mcp-contracts';
import { validateTimeline } from '../../server/project-commands';
import { ensureNodeTimeline } from '../../app/_features/node-timeline/schema';

const config = defaultActivity('case');
const clip = {
  type: 'button',
  id: 'desk',
  enabled: true,
  pauseOnShow: true,
  label: '查验',
  startTime: 1,
  duration: 2,
  rect: config.targets[0].rect,
};
const timeline = (activity: Activity) => ({
  version: 2,
  duration: 3,
  tracks: [{ type: 'interaction', id: 'track', clips: [{ ...clip, activity }] }],
});
const graph = (activity: Activity) => ({
  nodes: [
    { type: 'start', id: 's', data: { timeline: timeline(activity) } },
    { type: 'end', id: 'e', data: {} },
  ],
  edges: [
    { source: 's', sourceHandle: 'activity:desk:done', target: 'e' },
    { source: 'e', sourceHandle: 'node:default', target: 's' },
  ],
});
function session(a: Activity = config, factory = createRuntime) {
  const r = factory(graph(a));
  r.start();
  let i = 0;
  const time = (time: number) => r.dispatch({ type: 'timeline.time.update', time });
  const send = (
    action: string,
    targetId?: string,
    value?: unknown,
    eventId = String(++i),
    visit = r.getSnapshot().history.length,
  ) =>
    r.dispatch({
      type: 'activity.action',
      action,
      eventId,
      visit,
      nodeId: 's',
      clipId: 'desk',
      attempt: r.getSnapshot().activity?.attempt ?? 1,
      targetId,
      value,
    });
  return { r, send, time };
}
describe('REQ-027 stop-frame activities', () => {
  it('rejects malformed targets, cycles and invalid boundaries', () => {
    const [one, two] = config.targets;
    for (const patch of [
      { version: 2 },
      { minimum: 3 },
      { targets: [] },
      { targets: [one, one] },
      { targets: [{ ...one, rect: { ...one.rect, x: 1 } }] },
      {
        targets: [
          { ...one, when: { field: two.id, equals: true } },
          { ...two, when: { field: one.id, equals: true } },
        ],
      },
      { targets: [{ ...one, kind: 'select' }] },
      { sequence: ['photo'] },
      { exits: [] },
    ]) {
      expect(activitySchema.safeParse({ ...config, ...patch }).success).toBe(false);
    }
    for (const n of [1, 32, 33])
      expect(
        activitySchema.safeParse({
          ...config,
          targets: Array.from({ length: n }, (_, i) => ({ ...one, id: String(i) })),
        }).success,
      ).toBe(n <= 32);
    expect(ensureNodeTimeline(timeline(config) as never).tracks.flatMap((t) => t.clips)).toContainEqual(
      expect.objectContaining({ activity: config }),
    );
  });
  it('keeps MCP and storage in sync with the legacy player ceiling', () => {
    for (const clickCount of [20, 21, 100]) {
      const op = {
        type: 'interaction.upsert',
        template: 'rapid_click',
        sceneId: 'scene',
        interactionId: 'new:click',
        startTime: 0,
        duration: 1,
        label: '点',
        rect: clip.rect,
        clickCount,
        successTargetSceneId: null,
        timeoutTargetSceneId: null,
      };
      expect(editOperationSchema.safeParse(op).success).toBe(clickCount === 20);
      const legacy = {
        version: 2,
        duration: 3,
        tracks: [
          {
            type: 'interaction',
            id: 'track',
            clips: [{ ...clip, mode: 'qte', template: 'rapid_click', qte: { input: 'click', clickCount } }],
          },
        ],
      };
      if (clickCount > 20) expect(() => validateTimeline(legacy)).toThrow();
      else validateTimeline(legacy);
      expect(ensureNodeTimeline(legacy as never).tracks.flatMap((t) => t.clips)[0]).toMatchObject({
        qte: { clickCount: 20 },
      });
    }
  });
  it('stops a large update, rejects early submission, resumes once and deduplicates', () => {
    const { send, time, r } = session({ ...config, targets: [config.targets[0]] });
    expect(time(0.9).activity).toBeUndefined();
    expect(time(4).timelineTime).toBe(1);
    expect(send('submit').activity.rejected).toBe(true);
    send('open', 'photo', null, 'same');
    expect(send('undo', undefined, null, 'same').activity.values.photo).toBe(true);
    expect(send('submit').records.case.count).toBe(1);
    expect(send('submit').records.case.count).toBe(1);
    expect(time(2).activity).toBeUndefined();
    expect(r.dispatch({ type: 'restart' }).records).toBeUndefined();
  });
  it('preserves 1,1,1,2,2 in the native and standalone engines, reviews and cancels redo', () => {
    const context = { window: {} as any };
    runInNewContext(buildRuntimeCoreBrowserScript(), context);
    for (const factory of [createRuntime, context.window.OpenFMVRuntimeCore.createRuntime]) {
      const { r, time, send } = session(
        {
          ...config,
          exits: [{ id: 'done', name: '进入' }],
          cancel: { id: 'back', name: '返回', resume: true },
        },
        factory,
      );
      time(2);
      const counts = [
        send('open', 'photo'),
        send('close'),
        send('open', 'photo'),
        send('open', 'sound'),
        send('submit'),
      ];
      expect(counts.map((s) => Object.keys(s.activity?.values ?? s.records.case.values).length)).toEqual([
        1, 1, 1, 2, 2,
      ]);
      expect(counts.map((s) => s.history.length)).toEqual([1, 1, 1, 1, 2]);
      r.dispatch({ type: 'continue' });
      expect(time(2).activity.review).toBe(true);
      expect(send('redo').activity.values).toEqual({});
      expect(send('open', 'photo', null, 'late', 1).activity.values).toEqual({});
      expect(send('cancel').activity.values.sound).toBe(true);
    }
  });
  it('selects the first matching exit and falls back without rewarding cancellation', () => {
    const a = {
      ...config,
      exits: [
        { id: 'done', name: '进入', when: { field: 'photo', equals: true } },
        { id: 'other', name: '另一路', resume: true, when: { field: 'sound', equals: true } },
        ...config.exits.map((e) => ({ ...e, id: 'fallback' })),
      ],
      cancel: { id: 'back', name: '离开', resume: true },
    };
    for (const id of ['photo', 'sound', 'cancel', 'fallback']) {
      const { time, send } = session({ ...a, minimum: 0 });
      time(1);
      if (id === 'photo') send('open', 'photo');
      if (id === 'photo' || id === 'sound') send('open', 'sound');
      const state = send(id === 'cancel' ? 'cancel' : 'submit');
      expect(state.lastActivityExit).toBe(
        { photo: 'done', sound: 'other', fallback: 'fallback', cancel: 'back' }[id],
      );
      if (id === 'cancel') expect(state.records).toBeUndefined();
    }
  });
});
