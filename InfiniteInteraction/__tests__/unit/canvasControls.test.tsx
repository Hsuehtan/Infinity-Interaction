import type { RuntimeSnapshot } from '../../app/_utils/graphRuntime';
import React, { act, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { expect, it, vi } from 'vitest';
import {
  AreaOverlay,
  useAreas,
  editableZones,
} from '../../app/_features/node-timeline/components/AreaEditor';
import { optionControl, resolveControl } from '../../app/_components/player/ActivityControl';
import { activityV1Schema, type ActivityTarget } from '../../shared/activity';

it('keeps the second choice typography and shape local across reload and object layout', async () => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  const a = activityV1Schema.parse({
    version: 1,
    record: 'test',
    targets: [
      {
        id: 'choice',
        name: '选择',
        kind: 'select',
        feedback: '',
        rect: { x: 0.2, y: 0.3, width: 0.5, height: 0.2 },
        style: { normal: { color: '#123456' }, done: { stroke: '#abcdef' } },
        options: [
          { id: 'left', label: '左' },
          { id: 'right', label: '右' },
        ],
      },
    ],
    exits: [{ id: 'next', name: '继续', resume: true }],
  });
  let saved = a;
  function Scene() {
    const ui = useAreas('clip');
    const [items, update] = useState<ActivityTarget[]>(a.targets);
    return (
      <AreaOverlay
        toolbar
        items={items}
        ui={ui}
        save={(targets) => {
          saved = activityV1Schema.parse({ ...a, targets });
          update(saved.targets);
        }}
      />
    );
  }
  const container = document.createElement('div');
  document.body.append(container);
  const root = createRoot(container);
  try {
    await act(async () => root.render(<Scene />));
    await act(async () => container.querySelector<HTMLElement>('[data-canvas-option="right"]')!.focus());
    const input = (name: string) =>
      container.querySelector<HTMLInputElement>('.ic-canvas-tools [aria-label="' + name + '"]')!;
    for (const [name, value] of [
      ['按钮文字', '向右走'],
      ['字号', '22'],
    ]) {
      const el = input(name);
      await act(async () => {
        el.focus();
        el.value = value;
        el.blur();
      });
    }
    await act(async () => {
      const el = input('外形');
      el.value = 'pill';
      el.dispatchEvent(new Event('change', { bubbles: true }));
    });
    const choice = activityV1Schema.parse(JSON.parse(JSON.stringify(saved))).targets[0];
    expect(choice.options![0]).toEqual(a.targets[0].options![0]);
    expect(choice.options![1]).toMatchObject({
      id: 'right',
      label: '向右走',
      style: { normal: { radius: 100, fontSize: 22 } },
    });
    expect(resolveControl(optionControl(choice, choice.options![1]), 'done')).toMatchObject({
      fontSize: 22,
      color: '#123456',
      stroke: '#abcdef',
    });
    const zones = editableZones([
      {
        ...choice,
        layout: 'objects',
        options: choice.options!.map((o, i) => ({
          ...o,
          rect: { x: 0.5 * i, y: 0, width: 0.4, height: 0.3 },
        })),
      },
    ]);
    expect(resolveControl(zones[1], 'normal').radius).toBe(100);
    expect(resolveControl(zones[0], 'normal').radius).toBe(9);
  } finally {
    await act(async () => root.unmount());
    container.remove();
    vi.unstubAllGlobals();
  }
});

it('renders only the customized selection option in the shared player', async () => {
  const { createRuntime } = await import('../../shared/runtimeCore.mjs');
  const { default: ActivityStage } = await import('../../app/_components/player/ActivityStage');
  const { renderToStaticMarkup } = await import('react-dom/server');
  const activity = activityV1Schema.parse({
    version: 1,
    record: 'choose',
    targets: [
      {
        id: 'choice',
        kind: 'select',
        name: '选择',
        feedback: '',
        rect: { x: 0.2, y: 0.3, width: 0.5, height: 0.3 },
        options: [
          { id: 'one', label: '向左', style: { normal: { radius: 100, fontSize: 27, fill: '#aabbcc' } } },
          { id: 'two', label: '向右' },
        ],
      },
    ],
    exits: [{ id: 'next', name: '继续', resume: true }],
  });
  const runtime = createRuntime({
    nodes: [
      {
        id: 's',
        type: 'start',
        data: {
          timeline: {
            version: 2,
            duration: 4,
            tracks: [
              {
                id: 'i',
                type: 'interaction',
                clips: [
                  {
                    activity,
                    id: 'choice',
                    type: 'button',
                    enabled: true,
                    pauseOnShow: true,
                    startTime: 1,
                    duration: 1,
                    rect: activity.targets[0].rect,
                  },
                ],
              },
            ],
          },
        },
      },
    ],
    edges: [],
  });
  runtime.start();
  runtime.dispatch({ type: 'timeline.time.update', time: 2 });
  const markup = renderToStaticMarkup(
    <ActivityStage snapshot={runtime.getSnapshot() as RuntimeSnapshot} dispatch={runtime.dispatch} />,
  );
  const node = document.createElement('div');
  node.innerHTML = markup;
  const surface = (id: string) => node.querySelector<HTMLElement>('[data-option="' + id + '"] > span')!.style;
  expect(surface('one').borderRadius).toBe('100px');
  expect(surface('one').fontSize).toBe('27px');
  expect(surface('two').fontSize).toBe('15px');
});
