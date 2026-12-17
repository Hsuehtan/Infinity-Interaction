import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import { expect, it, vi } from 'vitest';
import { createRuntime } from '../../shared/runtimeCore.mjs';
import { activityV1Schema } from '../../shared/activity';
import type { RuntimeSnapshot, RuntimeEvent } from '../../app/_utils/graphRuntime';
import ActivityStage from '../../app/_components/player/ActivityStage';

async function scene(history = false, hasExit = false) {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  const tracks = ['inspect', 'select', 'place'].map((kind, i) => {
    const rect = { x: 0.1 + i * 0.3, y: 0.2, width: 0.2, height: 0.2 };
    const activity = activityV1Schema.parse({
      version: 1,
      record: kind,
      minimum: 1,
      completion: 'auto',
      submitLabel: i === 0 ? '寄出' : '忽略',
      targets: [
        {
          id: 'same',
          name: ['查阅', '目的地', '邮票'][i],
          kind,
          rect,
          feedback: i === 0 ? '海边来信' : '',
          ...(i === 0
            ? { detail: true }
            : i === 1
              ? {
                  options: [
                    { id: 'north', label: '北港' },
                    { id: 'south', label: '南港' },
                  ],
                }
              : { max: 1, drop: { ...rect, y: 0.6 } }),
        },
      ],
      ...(i === 1 ? { cancel: { id: 'abandon', name: '放弃', resume: true } } : {}),
      exits: [{ id: 'next', name: '继续', resume: true }],
    });
    return {
      id: kind,
      type: 'interaction',
      clips: [
        {
          id: kind,
          activity,
          rect,
          type: 'button',
          enabled: true,
          pauseOnShow: true,
          startTime: i + 1,
          duration: 4,
        },
      ],
    };
  });
  if (hasExit) {
    const clip = tracks[0].clips[0];
    tracks.push({
      id: 'out',
      type: 'interaction',
      clips: [
        {
          ...clip,
          id: 'later',
          startTime: 7,
          duration: 1,
          activity: { ...clip.activity, record: 'later', escape: { id: 'leave', name: '离开邮局' } },
        },
      ],
    });
  }
  const runtime = createRuntime(
    {
      nodes: [
        { id: 's', type: 'start', data: { timeline: { version: 2, duration: 8, tracks } } },
        { id: 'end', type: 'end', data: {} },
      ],
      edges: hasExit ? [{ source: 's', sourceHandle: 'activity:later:leave', target: 'end' }] : [],
    },
    history
      ? {
          checkpoint: {
            currentNodeId: 's',
            timelineTime: 0,
            history: ['s'],
            passed: {},
            records: {
              inspect: { count: 1, values: { same: true } },
              select: { count: 1, values: { same: 'north' } },
              place: { count: 1, values: { same: 1 } },
            },
          },
        }
      : {},
  );
  runtime.start();
  expect(runtime.dispatch({ type: 'timeline.time.update', time: 2.9 }).activity).toBeUndefined();
  const paused = runtime.dispatch({ type: 'timeline.time.update', time: 4 });
  expect(paused.timelineTime).toBe(3);
  expect(paused.activity.members).toHaveLength(3);
  const node = document.createElement('div');
  document.body.append(node);
  const root = createRoot(node);
  const events: RuntimeEvent[] = [];
  function draw() {
    root.render(
      <ActivityStage
        snapshot={runtime.getSnapshot() as RuntimeSnapshot}
        dispatch={(event) => {
          events.push(event);
          runtime.dispatch(event);
          draw();
        }}
      />,
    );
  }
  await act(async () => draw());
  const click = async (selector: string) =>
    act(async () => node.querySelector<HTMLElement>(selector)!.click());
  return {
    node,
    click,
    events,
    read: () => runtime.getSnapshot() as RuntimeSnapshot,
    close: async () => {
      await act(async () => root.unmount());
      node.remove();
      vi.unstubAllGlobals();
    },
  };
}

it('pauses at the common start, isolates identically named targets, confirms all members once', async () => {
  const { node, click, read, close } = await scene();
  try {
    expect(node.querySelectorAll('.ic-submit')).toHaveLength(1);
    expect(node.querySelector('.ic-submit')?.getAttribute('aria-label')).toBe('寄出');
    await click('.ic-submit');
    expect(node.querySelectorAll('.ic-feedback')).toHaveLength(1);
    expect(read().records?.inspect).toBeUndefined();
    await click('[data-member="inspect"] [data-target]');
    expect(node.querySelectorAll('.ic-actions[inert]')).toHaveLength(3);
    expect(node.querySelector('.ic-submit')).toBeNull();
    await click('[aria-label="关闭"]');
    await click('[data-option="north"]');
    await click('[aria-label="邮票"]');
    await click('[aria-label^="放到这里"]');
    expect(read().activity?.members?.map((m) => m.values.same)).toEqual([true, 'north', 1]);
    await click('.ic-submit');
    expect(read().activity).toBeUndefined();
    expect(read().records?.select.values.same).toEqual('north');
    expect(read().lastActivityExits).toEqual({ inspect: 'next', select: 'next', place: 'next' });
  } finally {
    await close();
  }
});
it('uses the cancellation owner without publishing partial records', async () => {
  const { click, events, read, close } = await scene();
  try {
    await click('[data-option="south"]');
    await click('.ic-commit button:not(.ic-submit)');
    expect(events.at(-1)).toMatchObject({ action: 'cancel', clipId: 'select' });
    expect(read().activity).toBeUndefined();
    expect(read().records?.select).toBeUndefined();
  } finally {
    await close();
  }
});

it('cancels redo as one unit, then restores the authored cancel action', async () => {
  const { node, click, events, read, close } = await scene(true);
  try {
    const old = read().records;
    expect(node.querySelector('.ic-commit')?.textContent).toContain('重做');
    await click('.ic-commit button');
    expect(node.querySelector('.ic-commit')?.textContent).toContain('取消重做');
    await click('[data-option="south"]');
    await click('.ic-commit button:not(.ic-submit)');
    expect(events.at(-1)).toMatchObject({ action: 'cancel', clipId: 'inspect' });
    expect(read().activity?.review).toBe(true);
    expect(read().activity?.members?.map((m) => m.values.same)).toEqual([true, 'north', 1]);
    expect(read().records).toEqual(old);
    expect(node.querySelector('.ic-commit')?.textContent).toContain('放弃');
  } finally {
    await close();
  }
});

it('retains the scene escape owned by a later clip during group input', async () => {
  const { node, click, events, read, close } = await scene(false, true);
  try {
    expect(node.querySelectorAll('.ic-exit')).toHaveLength(1);
    expect(node.querySelector('.ic-exit')?.textContent).toBe('离开邮局');
    await click('[data-option="north"]');
    await click('.ic-exit');
    expect(events.at(-1)).toMatchObject({ action: 'exit', clipId: 'later', attempt: 1 });
    expect(read().currentNodeId).toBe('end');
    expect(read().records?.select).toBeUndefined();
  } finally {
    await close();
  }
});
