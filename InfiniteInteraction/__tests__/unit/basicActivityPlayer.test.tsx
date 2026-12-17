import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import type { RuntimeSnapshot } from '../../app/_utils/graphRuntime';
import { renderToStaticMarkup } from 'react-dom/server';
import { runInNewContext } from 'node:vm';
import { describe, expect, it } from 'vitest';
import {
  activityExitIssues,
  defaultActivity,
  activityV1Schema,
  type ActivityV1,
} from '../../shared/activity';
import { createRuntime, buildRuntimeCoreBrowserScript } from '../../shared/runtimeCore.mjs';
import ActivityStage from '../../app/_components/player/ActivityStage';
import { resolveControl } from '../../app/_components/player/ActivityControl';

const [photo, sound] = defaultActivity('desk').targets;
const base: ActivityV1 = {
  version: 1,
  record: 'desk',
  minimum: 2,
  targets: [
    {
      ...photo,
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
    },
    { ...sound, hit: { type: 'ellipse' } },
    { ...sound, id: 'muted', disabled: true },
  ],
  exits: [{ id: 'next', name: '进入' }],
};
const bowls: ActivityV1 = {
  ...base,
  completion: 'submit',
  minimum: 1,
  submitLabel: '端走',
  submitStyle: { normal: { fill: '#ffaa11' } },
  targets: [
    {
      ...photo,
      kind: 'select',
      style: {
        normal: { showLabel: false, opacity: 0, strokeWidth: 0 },
        done: { stroke: '#ffcc00', strokeWidth: 3 },
      },
      options: [
        {
          id: 'left',
          label: '左碗',
          rect: photo.rect,
          hit: { type: 'ellipse' },
        },
        {
          id: 'right',
          label: '右碗',
          rect: sound.rect,
          hit: { type: 'ellipse' },
        },
      ],
    },
  ],
};
function run(activity: ActivityV1, factory = createRuntime) {
  const clip = {
    activity: activityV1Schema.parse(activity),
    id: 'clip',
    label: '桌子',
    type: 'button',
    enabled: true,
    pauseOnShow: true,
    startTime: 1,
    duration: 1,
    rect: photo.rect,
  };
  const timeline = {
    version: 2,
    duration: 3,
    tracks: [{ id: 'track', type: 'interaction', clips: [clip] }],
  };
  const r = factory({
    nodes: [
      { id: 's', type: 'start', data: { timeline } },
      { id: 'e', type: 'end', data: {} },
    ],
    edges: [{ source: 's', sourceHandle: 'activity:clip:next', target: 'e' }],
  });
  r.start();
  r.dispatch({ type: 'timeline.time.update', time: 2 });
  let serial = 0;
  return {
    send: (action: string, targetId?: string, value?: unknown, point?: { x: number; y: number }) =>
      r.dispatch({
        type: 'activity.action',
        clipId: 'clip',
        nodeId: 's',
        attempt: 1,
        eventId: String(++serial),
        visit: 1,
        action,
        targetId,
        value,
        point,
      }),
    snapshot: r.getSnapshot() as RuntimeSnapshot,
    page: () =>
      renderToStaticMarkup(
        <ActivityStage snapshot={r.getSnapshot() as RuntimeSnapshot} dispatch={r.dispatch} />,
      ),
  };
}
describe('REQ-027 primitive controls', () => {
  const ctx = {
    window: {} as {
      OpenFMVRuntimeCore?: { createRuntime: typeof createRuntime };
    },
  };
  runInNewContext(buildRuntimeCoreBrowserScript(), ctx);
  for (const [name, factory] of [
    ['main', createRuntime],
    ['offline', ctx.window.OpenFMVRuntimeCore!.createRuntime],
  ] as const) {
    it(name + ' applies optional drop counts only to started placements', () => {
      const move = {
        ...sound,
        kind: 'place' as const,
        rect: { x: 0.65, y: 0.1, width: 0.14, height: 0.14 },
        drop: { x: 0.65, y: 0.7, width: 0.14, height: 0.14 },
        max: 2,
      };
      const config: ActivityV1 = {
        ...base,
        completion: 'submit',
        minimum: 1,
        targets: [{ ...photo, detail: false }, move],
      };
      for (const requiredCount of [undefined, 2, 1]) {
        const { send } = run(
          { ...config, targets: [config.targets[0], { ...move, requiredCount }] },
          factory,
        );
        send('open', 'photo');
        expect(send('submit').records.desk.values).toEqual({ photo: true });
      }
      const two = { ...move, requiredCount: 2 };
      const { send } = run({ ...config, targets: [config.targets[0], two] }, factory);
      send('place', 'sound', { x: 0.7, y: 0.75 });
      send('open', 'photo');
      expect(send('submit').activity.rejected).toBe(true);
      send('place', 'sound', { x: 0.7, y: 0.75 });
      expect(send('submit').records.desk.values.sound).toBe(2);
      for (const gate of [{ required: true }, { accept: ['2'] }]) {
        const r = run({ ...config, targets: [config.targets[0], { ...two, ...gate }] }, factory);
        r.send('open', 'photo');
        expect(r.send('submit').activity.rejected).toBe(true);
      }
    });
    it(name + ' requires all three actions before committing a single mixed interaction', () => {
      const area = (x: number) => ({ x, y: 0.2, width: 0.18, height: 0.2 });
      const config: ActivityV1 = {
        ...base,
        minimum: 3,
        completion: 'submit',
        targets: [
          { ...photo, detail: false, rect: area(0) },
          { ...bowls.targets[0], id: 'pick', layout: 'text', rect: area(0.25) },
          { ...sound, kind: 'place', id: 'move', rect: area(0.5), drop: area(0.75), max: 1 },
        ],
      };
      const { send } = run(config, factory);
      send('open', 'photo');
      send('set', 'pick', 'right');
      const early = send('submit');
      expect(early.activity.rejected).toBe(true);
      expect(early.records?.desk).toBeUndefined();
      send('set', 'pick', 'left');
      expect(send('place', 'move', { x: 0.82, y: 0.3 }).activity.values.move).toBe(1);
      const done = send('submit');
      expect(done.currentNodeId).toBe('e');
      expect(done.records.desk.values).toEqual({ photo: true, pick: 'left', move: 1 });
    });
    it(name + ' permits skipping an empty optional auto input and advances on valid entry', () => {
      const config: ActivityV1 = {
        ...base,
        minimum: 1,
        completion: 'auto',
        targets: [{ ...photo, kind: 'number', accept: ['0.10'] }],
      };
      const empty = run(config, factory);
      expect(empty.page()).toContain('ic-submit');
      expect(empty.send('set', 'photo', '').activity.values).toEqual({});
      expect(empty.send('submit').currentNodeId).toBe('e');
      expect(run(config, factory).send('set', 'photo', 0.1).currentNodeId).toBe('e');
    });
    it(name + ' treats optional single inputs as empty before and after clearing', () => {
      for (const kind of ['text', 'number'] as const) {
        const config: ActivityV1 = {
          ...base,
          minimum: 1,
          completion: 'submit',
          targets: [{ ...photo, kind, accept: ['0.10'] }],
        };
        expect(run(config, factory).send('submit').records.desk.values).toEqual({});
        const { send } = run(config, factory);
        send('set', 'photo', kind === 'text' ? 'wrong' : 3);
        expect(send('submit').activity.rejected).toBe(true);
        send('set', 'photo', '');
        expect(send('submit').records.desk.values).toEqual({});
        const valid = run(config, factory);
        valid.send('set', 'photo', kind === 'text' ? '0.10' : 0.1);
        expect(valid.send('submit').currentNodeId).toBe('e');
      }
    });
    it(name + ' keeps display-only auto clips operable and preserves text where an image is missing', () => {
      const { send, page } = run(
        {
          ...base,
          minimum: 0,
          completion: 'auto',
          targets: [
            {
              ...photo,
              kind: 'display',
              source: { record: 'absent', field: 'key', empty: '尚无记录' },
              layer: photo.rect,
            },
          ],
        },
        factory,
      );
      expect(page()).toContain('尚无记录');
      expect(page()).toContain('继续');
      expect(send('submit').currentNodeId).toBe('e');
    });
    it(name + ' keeps instant feedback outside modal details', () => {
      for (const detail of [true, false, undefined]) {
        const { send } = run({ ...base, minimum: 1, targets: [{ ...photo, detail }] }, factory);
        const snapshot = send('open', photo.id);
        if (detail === false)
          expect(snapshot).toMatchObject({
            currentNodeId: 'e',
            timedCue: { text: photo.feedback },
          });
        else expect(snapshot.activity.opened).toBe(photo.id);
      }
    });
    it(name + ' requires three placements before automatic completion', () => {
      const { send } = run(
        {
          ...base,
          minimum: 1,
          completion: 'auto',
          targets: [
            {
              ...photo,
              kind: 'place',
              drop: sound.rect,
              max: 5,
              requiredCount: 3,
            },
          ],
        },
        factory,
      );
      const place = () => send('place', photo.id, { x: 0.65, y: 0.4 });
      expect(place().activity.values.photo).toBe(1);
      expect(send('submit').activity.rejected).toBe(true);
      expect(place().activity.values.photo).toBe(2);
      expect(place().records.desk.values.photo).toBe(3);
    });
    it(name + ' tests true shapes and advances only after closing the second distinct object', () => {
      const { send } = run(base, factory);
      expect(send('open', 'photo', undefined, { x: 0.34, y: 0.48 }).activity.rejected).toBe(true);
      expect(send('open', 'muted').activity.rejected).toBe(true);
      expect(send('open', 'photo', { x: 0.34, y: 0.48 }).activity.rejected).toBe(true);
      expect(send('open', 'sound', { x: 0.59, y: 0.31 }).activity.rejected).toBe(true);
      for (let i = 0; i < 2; i++) {
        expect(send('open', 'photo', { x: 0.15, y: 0.48 }).activity.opened).toBe('photo');
        expect(send('submit').activity.rejected).toBe(true);
        expect(send('close').activity.values).toEqual({ photo: true });
      }
      expect(send('open', 'sound').activity.opened).toBe('sound');
      expect(send('close').currentNodeId).toBe('e');
      expect(send('close').records.desk).toEqual({
        count: 1,
        values: { photo: true, sound: true },
      });
    });
    it(name + ' ignores incorrect input and preserves the ordered prefix', () => {
      const { send } = run(
        {
          ...base,
          targets: [photo, sound].map((t) => ({
            ...t,
            kind: 'step',
            errorHint: '请先' + t.name,
          })),
          sequence: ['photo', 'sound'],
        },
        factory,
      );
      expect(send('order', 'photo', undefined, { x: 0.84, y: 0.7 }).activity.rejected).toBe(true);
      expect(send('order', 'sound').activity.feedback).toBe('请先查看照片');
      expect(send('order', 'photo', undefined, { x: 0.12, y: 0.3 }).activity.values.$order).toEqual([
        'photo',
      ]);
      expect(send('order', 'photo').activity.values.$order).toEqual(['photo']);
      expect(send('order', 'sound').records.desk.values.$order).toEqual(['photo', 'sound']);
    });
    it(name + ' counts only visible actions for all and keeps explicit minimums strict', () => {
      const config: ActivityV1 = {
        ...bowls,
        minimum: 2,
        targets: [
          { ...bowls.targets[0], layout: 'text' },
          {
            ...sound,
            kind: 'text',
            required: true,
            when: { field: 'photo', equals: 'left' },
          },
        ],
      };
      const { send } = run(config, factory);
      send('set', 'photo', 'left');
      expect(send('submit').activity.rejected).toBe(true);
      send('set', 'sound', '名字');
      expect(send('set', 'photo', 'right').activity.values).toEqual({
        photo: 'right',
      });
      expect(send('submit').records.desk.values).toEqual({ photo: 'right' });
      const strict = { ...config, minimumMode: 'count' as const };
      expect(activityExitIssues(strict).join()).toContain('右碗');
      const other = run(strict, factory);
      other.send('set', 'photo', 'right');
      expect(other.send('submit').activity.rejected).toBe(true);
    });
    it(name + ' validates individual options and confirms only the final choice', () => {
      const { send } = run(bowls, factory);
      expect(send('set', 'photo', 'left', { x: 0.7, y: 0.4 }).activity.rejected).toBe(true);
      expect(send('set', 'photo', 'left', { x: 0.25, y: 0.4 }).activity.values.photo).toBe('left');
      expect(send('set', 'photo', 'right').activity.values.photo).toBe('right');
      expect(send('submit').records.desk.values.photo).toBe('right');
    });
  }
  it('moves the object image, preserves an invalid attempt and uses authored hints', () => {
    const stamp = {
      ...photo,
      kind: 'place' as const,
      drop: sound.rect,
      assetId: '33333333-3333-4333-8333-333333333333',
      media: 'image' as const,
      max: 1,
      errorHint: '请在右边贴邮票',
      required: true,
    };
    const { send, page } = run({ ...base, minimum: 1, targets: [stamp] });
    expect(page()).not.toContain('>放到这里<');
    expect(page()).not.toContain(' · 0');
    expect(send('submit').activity.feedback).toBe(stamp.errorHint);
    expect(send('place', stamp.id, { x: 0.13, y: 0.85 }).activity.feedback).toBe(stamp.errorHint);
    expect(send('place', stamp.id, { x: 0.63, y: 0.38 }).activity.values.photo).toBe(1);
    expect(page()).toContain('class="ic-layer"');
    expect(page()).not.toContain('data-target="photo"');
    expect(send('submit').records.desk.values.photo).toBe(1);
  });
  it('has no forced artwork or toolbar but exposes accessible names and configured styles', () => {
    const page = run(base).page();
    expect(page).not.toContain('ic-submit');
    expect(page).not.toContain('ic-toolbar');
    expect(page).toContain('aria-label="查看照片"');
    expect(page).not.toContain('>查看照片<');
    expect(resolveControl(photo, 'normal').opacity).toBe(0);
    expect(resolveControl(bowls.targets[0], 'hover', true).stroke).toBe('#ffcc00');
    const choice = run(bowls).page();
    expect(choice).toContain('ic-choice-objects');
    expect(choice).toContain('data-option="right"');
    expect(choice).toContain('aria-label="端走"');
    expect(choice).toContain('255, 170, 17');
  });
});

it('ignores a Chrome synthesized click snapped from a nearby gap but accepts direct contact', () => {
  (globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  const container = document.createElement('div');
  const root = createRoot(container);
  let received = 0;
  try {
    act(() => root.render(<ActivityStage snapshot={run(base).snapshot} dispatch={() => received++} />));
    const stage = container.querySelector<HTMLElement>('.ic-stage')!;
    stage.getBoundingClientRect = () => new DOMRect(0, 0, 320, 568);
    const button = container.querySelector('button[data-target="photo"]')!;
    const tap = (clientX: number) => {
      const event = Object.assign(new Event('touchstart', { bubbles: true }), {
        changedTouches: [{ clientX, clientY: 198 }],
      });
      button.dispatchEvent(event);
      button.dispatchEvent(
        new MouseEvent('click', {
          bubbles: true,
          detail: 1,
          clientX: 119,
          clientY: 198,
        }),
      );
    };
    act(() => tap(128));
    expect(received).toBe(0);
    act(() => tap(119));
    expect(received).toBe(1);
  } finally {
    act(() => root.unmount());
  }
});

it('resolves a selected ID using the current source label, including a receipt created before rename', () => {
  const producer = structuredClone(bowls);
  const receipt: ActivityV1 = {
    version: 1,
    record: 'receipt',
    targets: [
      {
        id: 'item',
        name: '饭量',
        kind: 'display',
        rect: photo.rect,
        feedback: '',
        layer: photo.rect,
        source: { record: 'desk', field: 'photo', empty: '未选' },
        options: [{ id: 'right', label: '原文案' }],
      },
    ],
    exits: base.exits,
  };
  const scene = (id: string, activity: ActivityV1) => ({
    id,
    type: id === 's' ? 'start' : 'scene',
    data: {
      timeline: {
        version: 2,
        duration: 4,
        tracks: [
          {
            id: 'track',
            type: 'interaction',
            clips: [
              {
                id: 'clip',
                type: 'button',
                enabled: true,
                activity,
                startTime: 1,
                duration: 2,
                rect: photo.rect,
              },
            ],
          },
        ],
      },
    },
  });
  const verify = (label: string) => {
    producer.targets[0].options![1].label = label;
    const runtime = createRuntime({
      nodes: [scene('s', producer), scene('e', receipt)],
      edges: [{ source: 's', sourceHandle: 'activity:clip:next', target: 'e' }],
    });
    runtime.start();
    runtime.dispatch({ type: 'timeline.time.update', time: 2 });
    for (const action of ['set', 'submit'])
      runtime.dispatch({
        type: 'activity.action',
        clipId: 'clip',
        nodeId: 's',
        attempt: 1,
        eventId: action,
        visit: 1,
        action,
        ...(action === 'set' ? { targetId: 'photo', value: 'right' } : {}),
      });
    const snapshot = runtime.dispatch({
      type: 'timeline.time.update',
      time: 2,
    }) as RuntimeSnapshot;
    expect(snapshot.records?.desk.values.photo).toBe('right');
    const html = renderToStaticMarkup(<ActivityStage snapshot={snapshot} dispatch={runtime.dispatch} />);
    expect(html).toContain(label);
    expect(html).not.toMatch(/原文案|>right</);
  };
  verify('多些');
  delete receipt.targets[0].options;
  verify('加一勺');
  const empty = createRuntime({
    nodes: [scene('s', receipt), scene('e', producer)],
    edges: [],
  });
  empty.start();
  const initial = empty.dispatch({
    type: 'timeline.time.update',
    time: 2,
  }) as RuntimeSnapshot;
  expect(renderToStaticMarkup(<ActivityStage snapshot={initial} dispatch={empty.dispatch} />)).toContain(
    '未选',
  );
});

it('rejects mutually exclusive submission and routing rules', () => {
  const config = {
    ...bowls,
    targets: [{ ...bowls.targets[0], accept: ['left'] }],
    exits: [{ id: 'bad', name: '不允许', when: { field: 'photo', equals: 'right' } }, ...base.exits],
  };
  const legacy = activityV1Schema.parse(config);
  expect(activityExitIssues(legacy)[0]).toContain('允许提交');
  expect(activityExitIssues({ ...legacy, targets: bowls.targets })).toEqual([]);
});

it('keeps dormant option contours but renders text choices and rejects stale points', () => {
  const config = structuredClone(bowls);
  const option = config.targets[0];
  option.layout = 'text';
  const { send, page } = run(config);
  expect(page()).toContain('class="ic-choice"');
  expect(send('set', 'photo', 'left', { x: 0.15, y: 0.4 }).activity.rejected).toBe(true);
  expect(send('set', 'photo', 'left').activity.values.photo).toBe('left');
  option.layout = 'objects';
  expect(run(config).page()).toContain('class="ic-choice-objects"');
});

it('formats click and mark receipts uniformly including historical presets', () => {
  const receipt:ActivityV1={
    version:1,record:'receipt',targets:[{id:'item',name:'查阅',kind:'display',rect:photo.rect,feedback:'',source:{record:'previous',field:'field',empty:'未填写'}}],
    exits:base.exits,
  };
  const page=(value:boolean|{x:number;y:number},legacy=false)=>{
    const snapshot=run(legacy?{...receipt,preset:'review'}:receipt).snapshot;
    snapshot.records={previous:{count:1,values:{field:value}}};
    return renderToStaticMarkup(<ActivityStage snapshot={snapshot} dispatch={()=>{}}/>);
  };
  expect(page(true)).toContain('已点击');
  expect(page(false)).toContain('未点击');
  expect(page({x:0.2,y:0.4})).toContain('已标记');
  expect(page(true,true)).toContain('查阅 已点击');
});
