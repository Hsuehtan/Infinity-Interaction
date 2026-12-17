import { it, describe, expect } from 'vitest';
import { runInNewContext } from 'node:vm';
import { createRuntime, buildRuntimeCoreBrowserScript } from '../../shared/runtimeCore.mjs';
import { targetRect } from '../../shared/temporalRuntime.mjs';
import { activitySchema } from '../../shared/activity';
import {
  defaultTemporal,
  temporalDiagnostics,
  type TemporalTarget,
  type TemporalActivity,
} from '../../shared/temporal';
import {
  reviewChangedWindow,
  sourceTimeAt,
} from '../../app/_features/node-timeline/components/TemporalEditor';
import type { NodeTimeline } from '../../app/_types';
import { contentBox } from '../../app/_components/player/TemporalStage';

const hold: TemporalTarget = { ...defaultTemporal('horn', 4).targets[0], id: 'B' };
const tap: TemporalTarget = {
  kind: 'inspect',
  id: 'A',
  action: 'tap',
  name: '试听',
  feedback: '成功',
  rect: { x: 0.1, y: 0.1, width: 0.1, height: 0.1 },
};
const settings = (patch: Partial<TemporalActivity> = {}): TemporalActivity => ({
  ...defaultTemporal('horn', 4),
  targets: [tap, hold],
  completion: { allOf: ['B'] },
  effects: [{ achievementId: 'h', formula: 'X+1' }],
  exits: [{ id: 'done', name: '接通' }],
  timeout: { id: 'timeout', name: '超时' },
  escape: { id: 'exit', name: '离开' },
  ...patch,
});
function run(patch: Partial<TemporalActivity> = {}, practice = false, factory = createRuntime) {
  const a = settings(patch);
  const clip = {
    type: 'button',
    id: 'pick',
    enabled: true,
    activity: a,
    startTime: 13,
    duration: 4,
    achievementActions: { timeout: [{ achievementId: 'h', formula: 'X-1' }] },
  };
  const graph = {
    nodes: [
      {
        type: 'start',
        id: 'S',
        data: { timeline: { version: 2, tracks: [{ type: 'interaction', clips: [clip] }] } },
      },
      { type: 'scene', id: 'T', data: {} },
    ],
    edges: [...a.exits, a.timeout, a.escape!].map((r) => ({
      source: 'S',
      target: 'T',
      sourceHandle: 'activity:pick:' + r.id,
    })),
  };
  const r = factory(graph, {
    initialState: { practice },
    achievementSystem: { definitions: [{ id: 'h', initial: 0, min: -10, max: 10, target: 1 }] },
  });
  r.start();
  let i = 0;
  const tick = (time: number) =>
    r.dispatch({
      type: 'timeline.time.update',
      time,
      nodeId: 'S',
      visit: r.getSnapshot().history.length,
    });
  const send = (time: number, action: string, targetId = 'B', extra = {}) =>
    r.dispatch({
      type: 'temporal.input',
      time,
      action,
      targetId,
      eventId: 'e' + ++i,
      nodeId: 'S',
      visit: r.getSnapshot().history.length,
      clipId: 'pick',
      attempt: 1,
      ...extra,
    });
  return { r, tick, send };
}
describe('REQ029 · 真实事件与合成时间', () => {
  it('maps source cuts, retiming, freezes and flags changed assets for review', () => {
    const video = { type: 'video', id: 'v', startTime: 10, sourceStart: 2, assetId: 'old' };
    expect(sourceTimeAt(video, 13)).toBe(5);
    expect(sourceTimeAt({ ...video, playbackRate: 2 }, 13)).toBe(8);
    expect(sourceTimeAt({ ...video, freezeFrameTime: 4 }, 13)).toBe(4);
    const clip = {
      type: 'button',
      id: 'pick',
      activity: settings(),
      relatedMediaClipId: 'v',
      startTime: 13,
      duration: 4,
    };
    const timeline = (media = video, button = clip) =>
      ({ tracks: [{ clips: [media] }, { clips: [button] }] }) as unknown as NodeTimeline;
    const original = timeline();
    expect(reviewChangedWindow(original, original)).toBe(original);
    for (const changed of [
      timeline({ ...video, assetId: 'new' }),
      timeline(video, { ...clip, duration: 3 }),
    ])
      expect(reviewChangedWindow(original, changed).tracks[1].clips[0]).toMatchObject({
        reviewRequired: 'position',
      });
  });
  it('keeps v2 strict and rejects unsolvable targets, crossings and blocked windows', () => {
    const valid = settings();
    expect(activitySchema.safeParse(valid).success).toBe(true);
    for (const patch of [
      { version: 1 },
      { kind: 'arbitrary' },
      { mode: 'legacy' },
      { timeout: undefined },
      { completion: { sequence: ['B', 'B'] } },
      { completion: { count: 4 } },
      { targets: [{ ...hold, rect: { ...hold.rect, x: 1 } }] },
      { targets: [{ ...hold, holdSec: 0.005 }] },
    ])
      expect(activitySchema.safeParse({ ...valid, ...patch }).success).toBe(false);
    for (const targets of [
      [{ ...hold, window: [0, 0.8] }],
      [{ ...hold, window: [0.1, 4.01] }],
      [{ ...hold, window: [1, 1] }],
      [
        { ...tap, rect: hold.rect, priority: 2 },
        { ...hold, priority: 1 },
      ],
      [
        {
          ...tap,
          frames: [
            { time: 0, rect: tap.rect },
            { time: 4, rect: { ...tap.rect, x: 0.8, y: 0.95 - 0.1 } },
          ],
        },
        hold,
      ],
    ] as TemporalTarget[][])
      expect(temporalDiagnostics(settings({ targets }), 4, 13).length).toBeGreaterThan(0);
    expect(
      temporalDiagnostics(
        settings({
          completion: { sequence: ['B', 'A'] },
          targets: [{ ...tap, window: [0, 0.8] }, hold],
        }),
        4,
        13,
      ),
    ).not.toEqual([]);
    expect(temporalDiagnostics(valid, 4, 13)).toEqual([]);
  });
  it.each([
    [12.999, undefined],
    [13, 'done'],
    [16.999, 'done'],
    [17, 'timeout'],
  ] as const)('tap at %s', (time, result) => {
    const { tick, send } = run({ completion: { any: true } });
    tick(time);
    expect(send(time, 'tap', 'A').lastActivityExit).toBe(result);
  });
  it.each([24, 30, 60, 1])('preserves boundaries at %i fps', (fps) => {
    for (const start of [13, 16.199, 16.2]) {
      const { r, tick, send } = run();
      tick(start);
      send(start, 'down');
      for (let t = start + 1 / fps; t < 17.2; t += 1 / fps) tick(t);
      tick(17.2);
      const s = r.getSnapshot();
      expect(s.lastActivityExit).toBe(start === 16.2 ? 'timeout' : 'done');
      expect(s.history).toEqual(['S', 'T']);
      expect(s.timelineTime).toBe(0);
      expect(s.achievements.values.h).toBe(start === 16.2 ? -1 : 1);
    }
  });
  it('rewinds seeks to the pending entrance and ignores inputs from the previous attempt', () => {
    const { tick, send, r } = run();
    tick(13);
    send(13, 'down');
    const next = r.dispatch({ type: 'timeline.seek', time: 18, nodeId: 'S', visit: 1 });
    expect(next).toMatchObject({ timelineTime: 13, activity: { attempt: 2, temporal: { holds: [] } } });
    expect(send(13.1, 'down').activity.temporal.holds).toEqual([]);
    expect(send(13.1, 'down', 'B', { attempt: 2 }).activity.temporal.holds).toHaveLength(1);
  });
  it('crosses whole window once and rejects stale events', () => {
    const { tick, send } = run();
    tick(12.8);
    tick(17.2);
    expect(send(17.2, 'down', 'B', { visit: 1 })).toMatchObject({
      timelineTime: 0,
      lastActivityExit: 'timeout',
      history: ['S', 'T'],
      records: { horn: { count: 1, values: {} } },
    });
  });
  it.each([0.799, 0.8, 1.199, 1.2])('release within [0.8,1.2) at %f', (elapsed) => {
    const { tick, send } = run({ targets: [{ ...hold, trigger: 'release', releaseBeforeSec: 1.2 }] });
    tick(13);
    send(13, 'down');
    const next = send(13 + elapsed, 'up');
    expect(next.lastActivityExit).toBe(elapsed >= 0.8 && elapsed < 1.2 ? 'done' : undefined);
  });
  it('cancels exactly at threshold before award, allows release exactly then', () => {
    const { tick, send } = run();
    tick(13);
    send(13, 'down');
    expect(send(13.8, 'cancel').activity.temporal.holds).toEqual([]);
    send(14, 'down');
    expect(send(14.799, 'up').lastActivityExit).toBeUndefined();
    send(15, 'down');
    expect(send(15.8, 'up').lastActivityExit).toBe('done');
  });
  it('exit wins over timeout, no record or award', () => {
    const { tick, send } = run();
    tick(16.2);
    send(16.2, 'down');
    const next = send(17, 'exit');
    expect(next.lastActivityExit).toBe('exit');
    expect(next.records).toBeUndefined();
    expect(next.achievements.values.h).toBe(0);
  });
  it('counts one unique hit, preserves ordered prefix and routes by configured priority', () => {
    for (const completion of [
      { count: 2 },
      { allOf: ['A', 'B'] },
      { sequence: ['A', 'B'] },
    ] as TemporalActivity['completion'][]) {
      const { tick, send } = run({
        completion,
        targets: [tap, { ...tap, id: 'B' }],
        exits: [
          { id: 'both', name: '全部', when: { field: 'B', equals: true } },
          { id: 'done', name: '结束' },
        ],
      });
      tick(13);
      if ('sequence' in completion) expect(send(13, 'tap').activity.feedback).toContain('试听');
      send(13.1, 'tap', 'A');
      expect(send(13.2, 'tap', 'A').activity.values).toEqual({ A: true });
      expect(send(13.3, 'tap').lastActivityExit).toBe('both');
    }
  });
  it('processes simultaneous hits in one commit, two captures cannot share a target', () => {
    const { tick, send } = run({
      targets: [hold, { ...hold, id: 'A' }],
      completion: { allOf: ['A', 'B'] },
    });
    tick(13);
    send(13, 'down', 'A', { pointer: '1' });
    send(13, 'down', 'A', { pointer: '2' });
    expect(send(13, 'down', 'B', { pointer: '1' }).activity.temporal.holds).toHaveLength(1);
    send(13, 'down', 'B', { pointer: '2' });
    send(13.2, 'cancel', 'B', { pointer: '2' });
    expect(tick(13.8).activity.values).toEqual({ A: true });
    const s = run({ targets: [hold, { ...hold, id: 'A' }] });
    s.tick(13);
    s.send(13, 'down', 'A', {
      inputs: [
        { action: 'down', pointer: '2', targetId: 'A' },
        { action: 'down', pointer: '1', targetId: 'B' },
      ],
    });
    expect(s.tick(14)).toMatchObject({
      records: { horn: { values: { A: true, B: true }, count: 1 } },
      achievements: { values: { h: 1 } },
    });
  });
  it('transforms letterbox and interpolates moving targets with priority', () => {
    expect(contentBox(800, 600, 1)).toEqual({ left: 100, top: 0, width: 600, height: 600 });
    const moving: TemporalTarget = {
      ...tap,
      priority: 2,
      window: [0.5, 2],
      frames: [
        { time: 0, rect: tap.rect },
        { time: 2, rect: { ...tap.rect, x: 0.5 } },
      ],
    };
    expect(targetRect(moving, 1).x).toBeCloseTo(0.3);
    const { tick, send } = run({
      targets: [moving, { ...tap, id: 'B', rect: { ...tap.rect, x: 0.3 }, priority: 1 }],
    });
    tick(13);
    send(13, 'tap', 'A', { x: 0.15, y: 0.15 });
    expect(send(14, 'tap', 'A', { x: 0.15, y: 0.15 }).activity.values).toEqual({});
    expect(send(14, 'tap', 'B', { x: 0.35, y: 0.15 }).activity.values).toEqual({ A: true });
    expect(send(15, 'tap', 'B', { x: 0.35, y: 0.15 }).lastActivityExit).toBe('done');
  });
  it('interrupts and buffers without joining attempts; alternative trigger and paused mode', () => {
    const { tick, send } = run({ mode: 'paused' });
    tick(13);
    send(13, 'down');
    send(13.5, 'interrupt');
    send(13.6, 'down');
    send(14, 'buffer');
    send(15, 'up');
    send(14, 'resume');
    expect(send(14.1, 'tick').timelineTime).toBe(13);
    expect(send(14.2, 'down', 'B', { repeat: true }).activity.temporal.holds).toEqual([]);
    send(14.3, 'alternative');
    expect(send(15.1, 'tick').lastActivityExit).toBe('done');
  });
  it('cancels when leaving the object and blocks bypassing a timed clip with old submit', () => {
    const { r, tick, send } = run();
    tick(13);
    send(13, 'down');
    send(13.1, 'move', 'B', { x: 0, y: 0 });
    expect(tick(14).activity.temporal.holds).toEqual([]);
    expect(
      r.dispatch({
        type: 'activity.action',
        action: 'submit',
        eventId: 'bad',
        nodeId: 'S',
        visit: 1,
        clipId: 'pick',
        attempt: 1,
      }).activity,
    ).toBeDefined();
  });
  it('does not issue awards in practice or on bad formulas and settles milestone once per run', () => {
    for (const practice of [false, true]) {
      const { tick, send, r } = run({ milestone: 'connected' }, practice);
      for (let i = 0; i < 2; i++) {
        tick(13);
        send(13, 'down');
        tick(14);
        r.dispatch({ type: 'navigate', nodeId: 'S' });
      }
      const s = r.getSnapshot();
      expect(s.records.horn.count).toBe(2);
      expect(s.achievements.values.h).toBe(practice ? 0 : 1);
    }
    const bad = run({ effects: [{ achievementId: 'h', formula: '1/X' }] });
    bad.tick(13);
    bad.send(13, 'down');
    const s = bad.tick(14);
    expect(s.achievements.values.h).toBe(0);
    expect(s.achievements.diagnostics).toHaveLength(1);
  });
  it('serializes identical arbitration into the standalone browser runtime', () => {
    const ctx = { window: {} as { OpenFMVRuntimeCore?: { createRuntime: typeof createRuntime } } };
    runInNewContext(buildRuntimeCoreBrowserScript(), ctx);
    const q = run({}, false, ctx.window.OpenFMVRuntimeCore!.createRuntime);
    q.tick(16.199);
    q.send(16.199, 'down');
    expect(q.tick(17.2).lastActivityExit).toBe('done');
  });
});

describe('REQ-027 shaped temporal regions [13,17)', () => {
  const ctx = { window: {} as { OpenFMVRuntimeCore?: { createRuntime: typeof createRuntime } } };
  runInNewContext(buildRuntimeCoreBrowserScript(), ctx);
  const oval: TemporalTarget = { ...tap, hit: { type: 'ellipse' } };
  const corner: TemporalTarget = {
    ...tap,
    hit: {
      type: 'polygon',
      points: [
        { x: 0, y: 0 },
        { x: 1, y: 0 },
        { x: 1, y: 0.4 },
        { x: 0.4, y: 0.4 },
        { x: 0.4, y: 1 },
        { x: 0, y: 1 },
      ],
    },
  };
  for (const [name, factory] of [
    ['main', createRuntime],
    ['offline', ctx.window.OpenFMVRuntimeCore!.createRuntime],
  ] as const) {
    for (const [target, outside, inside] of [
      [oval, { x: 0.101, y: 0.101 }, { x: 0.15, y: 0.15 }],
      [corner, { x: 0.17, y: 0.17 }, { x: 0.12, y: 0.17 }],
    ] as const) {
      it(
        name + ' ' + target.hit!.type + ' checks the true outline on first and last valid instants',
        () => {
          const patch = { targets: [target], completion: { any: true as const } };
          expect(activitySchema.safeParse(settings(patch)).success).toBe(true);
          for (const time of [13, 16.999]) {
            const { tick, send } = run(patch, false, factory);
            tick(12.99);
            expect(send(12.99, 'down', 'A', inside).activity).toBeUndefined();
            tick(13);
            expect(send(13, 'down', 'A', outside).activity.values).toEqual({});
            expect(send(time, 'down', 'A', inside).lastActivityExit).toBe('done');
          }
          const { tick, send } = run(patch, false, factory);
          tick(13);
          expect(send(16.999, 'tap', 'A', outside).activity.values).toEqual({});
          expect(send(17, 'tap', 'A', inside).lastActivityExit).toBe('timeout');
        },
      );
    }
    it(
      name + ' checks the moving frame, ignores disabled keys and cancels a hold leaving the shape',
      () => {
        const moving = {
          ...oval,
          frames: [
            { time: 0, rect: tap.rect },
            { time: 2, rect: { ...tap.rect, x: 0.5 } },
          ],
        };
        const { tick, send } = run(
          { targets: [moving, { ...hold, disabled: true }], completion: { any: true } },
          false,
          factory,
        );
        tick(13);
        expect(send(13, 'down', 'B').activity.temporal.holds).toEqual([]);
        expect(send(14, 'down', 'A', { x: 0.301, y: 0.101 }).activity.values).toEqual({});
        expect(send(14, 'down', 'A', { x: 0.35, y: 0.15 }).lastActivityExit).toBe('done');
        const held = run({ targets: [{ ...hold, rect: tap.rect, hit: corner.hit }] }, false, factory);
        held.tick(13);
        expect(held.send(13, 'down', 'B', { x: 0.12, y: 0.17 }).activity.temporal.holds).toHaveLength(1);
        expect(held.send(13.1, 'move', 'B', { x: 0.17, y: 0.17 }).activity.temporal.holds).toHaveLength(
          0,
        );
      },
    );
  }
});

it('keeps the last cue through transitions, resets on restart, and never cues an idle timeout', () => {
  const assetId = crypto.randomUUID();
  const patch = {
    preset: undefined,
    targets: [{ ...tap, assetId, media: 'audio' as const }],
    completion: { any: true as const },
  };
  const win = run(patch);
  win.tick(13);
  const result = win.send(14, 'tap', 'A');
  expect(result.activity).toBeUndefined();
  expect(result.currentNodeId).toBe('T');
  expect(result.timedCue).toEqual({ text: '成功', assetId });
  expect(win.r.getSnapshot().timedCue).toBe(result.timedCue);
  expect(win.r.dispatch({ type: 'restart' }).timedCue).toBeUndefined();
  const idle = run(patch);
  idle.tick(13);
  expect(idle.tick(17).timedCue).toBeUndefined();
});
