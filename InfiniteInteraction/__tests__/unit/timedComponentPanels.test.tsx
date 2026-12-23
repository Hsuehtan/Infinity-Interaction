import React, { act, useState } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, expect, it, vi } from 'vitest';
import { ActivityEditor, makeActivity } from '../../app/_features/node-timeline/components/ActivityEditor';
import { componentInstance, type ComponentManifest } from '../../shared/component';
import type { AppEdge, AppNode, TimelineInteractionClip } from '../../app/_types';

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
let root: Root, host: HTMLDivElement;
afterEach(() => {
  act(() => root?.unmount());
  host?.remove();
});

function custom() {
  const m: ComponentManifest = {
    packageKey: 'gate',
    packageVersion: '1.0.0',
    sdkMajor: 2,
    entry: 'index.html',
    presentation: 'region',
    capabilities: [],
    exits: ['done', 'other'],
    modes: ['paused', 'playing'],
    input: ['pointer', 'keyboard', 'step'],
    params: { steps: { type: 'integer', label: '步数上限', min: 1, max: 10, default: 5 } },
    resources: {},
    outputs: { passed: { type: 'boolean' } },
  };
  return { ...makeActivity('click', 0, 8), activity: componentInstance(m, 'a'.repeat(64), 'record') };
}

function show(start: TimelineInteractionClip, panel: 'group' | 'rules' | 'escape', single = false) {
  let current = start;
  const connect = vi.fn();
  const nodes = (single ? ['start'] : ['start', 'finish']).map(
    (id) => ({ id, data: { title: id } }) as AppNode,
  );
  function Wrapper() {
    const [clip, save] = useState(start);
    const [edges, setEdges] = useState<AppEdge[]>([]);
    return (
      <ActivityEditor
        panel={panel}
        clip={clip}
        assets={[]}
        nodes={nodes}
        edges={edges}
        nodeId="start"
        connect={(sourceHandle, target) => {
          connect(sourceHandle, target);
          setEdges((previous) => {
            const remaining = previous.filter((edge) => edge.sourceHandle !== sourceHandle);
            return target
              ? [...remaining, { id: sourceHandle, source: 'start', sourceHandle, target }]
              : remaining;
          });
        }}
        onChange={(next) => {
          current = next;
          save(next);
        }}
      />
    );
  }
  host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
  act(() => root.render(<Wrapper />));
  return { read: () => current.activity!, connect };
}

function choose(label: string, value: string) {
  const select = host.querySelector<HTMLSelectElement>('select[aria-label="' + label + '"]')!;
  expect(select).toBeTruthy();
  act(() => {
    select.value = value;
    expect(select.value).toBe(value);
    select.dispatchEvent(new Event('change', { bubbles: true }));
  });
}
function editNumber(value: string) {
  const input = host.querySelector<HTMLInputElement>('input[type=number]')!;
  act(() => {
    input.value = value;
    input.dispatchEvent(new FocusEvent('focusout', { bubbles: true }));
  });
}
function button(substring: string) {
  const b = [...host.querySelectorAll('button')].find((item) => item.textContent?.includes(substring));
  expect(b).toBeTruthy();
  act(() => b!.click());
}

it('a single timed target edits count, key and hold without showing unrelated route or style controls', () => {
  const { read } = show(makeActivity('rapid', 0, 8), 'group');
  expect(host.textContent).not.toMatch(/成功后|名称、提示|显示倒计时|命中形状/);
  choose('限时动作', 'repeat');
  editNumber('6');
  expect(read()).toMatchObject({ targets: [{ clickCount: 6, action: 'tap' }] });
  choose('限时动作', 'key');
  button('按键 ·');
  act(() => {
    host
      .querySelector('[aria-label="更改按键"]')!
      .dispatchEvent(new KeyboardEvent('keydown', { key: 'k', code: 'KeyK', bubbles: true }));
  });
  expect(read()).toMatchObject({ targets: [{ key: 'KeyK', keyLabel: 'K' }] });
  choose('限时动作', 'threshold');
  editNumber('0.4');
  expect(read()).toMatchObject({ targets: [{ action: 'hold', trigger: 'threshold', holdSec: 0.4 }] });
});

it('a single timed success and timeout have separate handles and can switch back to playback', () => {
  const c = makeActivity('rapid', 0, 8);
  const a = c.activity!;
  if (a.version !== 2 || a.kind !== 'native') throw Error();
  const { read, connect } = show(c, 'rules');
  expect(host.textContent).not.toMatch(/连续点击|显示倒计时|画面层级|常驻退出/);
  choose('成功去向', 'finish');
  choose('超时去向', 'finish');
  choose('成功去向', 'resume');
  const handle = (id: string) => 'activity:' + c.id + ':' + id;
  expect(connect.mock.calls).toEqual([
    [handle(a.exits[0].id), 'finish'],
    [handle(a.timeout.id), 'finish'],
    [handle(a.exits[0].id), null],
  ]);
  expect(read()).toMatchObject({ exits: [{ resume: true }], timeout: { resume: false } });
});

it('multiple active timed targets support minimum counts and a custom order', () => {
  const c = makeActivity('rapid', 0, 8);
  const a = c.activity!;
  if (a.version !== 2 || a.kind !== 'native') throw Error();
  a.targets.push({
    ...a.targets[0],
    id: 'second',
    name: '第二处',
    rect: { x: 0.01, y: 0.05, width: 0.2, height: 0.2 },
  });
  const { read } = show(c, 'group');
  choose('完成条件', 'count');
  editNumber('2');
  expect(read()).toMatchObject({ completion: { count: 2 } });
  choose('完成条件', 'sequence');
  button('提前一步');
  expect(read()).toMatchObject({ completion: { sequence: ['second', a.targets[0].id] } });
});

it('a second timed target cannot add the same guard twice', () => {
  const c = makeActivity('rapid', 0, 8);
  const a = c.activity!;
  if (a.version !== 2 || a.kind !== 'native') throw Error();
  a.targets.push({ ...a.targets[0], id: 'second', name: '第二处' });
  const { read } = show(c, 'rules');
  button('＋ 成功条件');
  button('＋ 成功条件');
  expect(read().exits.map((r) => r.when?.field)).toEqual([a.targets[0].id, 'second', undefined]);
  expect(host.textContent).not.toContain('＋ 成功条件');
});

it('timed exit only offers scene escape', () => {
  const { read } = show(makeActivity('rapid', 0, 8), 'escape');
  button('添加常驻退出');
  expect(host.textContent).not.toMatch(/添加取消按钮|按住秒数/);
  expect(read().escape?.name).toBe('退出');
});

it('component completion only edits declared parameters and supported modes', () => {
  const { read } = show(custom(), 'group');
  expect(host.textContent).not.toMatch(/组件版本|画面层级|去向|常驻退出/);
  editNumber('22');
  expect(host.querySelector('[role=alert]')?.textContent).toContain('步数上限');
  expect(read()).toMatchObject({ params: { steps: 5 } });
  editNumber('7');
  expect(read()).toMatchObject({ params: { steps: 7 } });
  const mode = host.querySelector('select')!;
  act(() => {
    mode.value = 'playing';
    mode.dispatchEvent(new Event('change', { bubbles: true }));
  });
  expect(read()).toMatchObject({ mode: 'playing', timeout: { resume: true } });
});

it('a retained SDK 1 reference is read-only and offers no new conditional creation', () => {
  const clip = custom();
  const m = { ...clip.activity.manifest };
  delete m.presentation;
  delete m.capabilities;
  delete m.exits;
  const legacy = {
    ...clip,
    activity: componentInstance({ ...m, entry: 'gate.js', sdkMajor: 1 }, 'a'.repeat(64), 'record'),
  };
  const { read } = show(legacy, 'rules');
  expect(host.textContent).toContain('仅可查看');
  expect(host.querySelector('input,select,button')).toBeNull();
  expect(read()).toEqual(legacy.activity);
});

it('component routes can switch directly from resume to a scene and back, without duplicate conditions', () => {
  const clip = custom();
  const { read, connect } = show(clip, 'rules');
  expect(host.textContent).not.toMatch(/画面层级|组件版本|常驻退出|步数上限/);
  choose('去向', 'finish');
  expect(read()).toMatchObject({ exits: [{ resume: false }, { resume: true }] });
  choose('去向', 'resume');
  expect(connect.mock.calls).toEqual([
    ['activity:' + clip.id + ':done', 'finish'],
    ['activity:' + clip.id + ':done', null],
  ]);
  expect(read().exits.map((r) => r.id)).toEqual(['done', 'other']);
  expect(read().exits[1].resume).toBe(true);
  expect(host.textContent).toContain('结果 · other');
  expect(host.textContent).not.toContain('＋ 条件出口');
});

it('component cancel and permanent exit have independent removal and routing', () => {
  const { read } = show(custom(), 'escape');
  expect(host.textContent).not.toMatch(/画面层级|组件版本|其他结果|步数上限/);
  button('添加取消按钮');
  button('添加常驻退出');
  expect(read()).toMatchObject({ cancel: { resume: true }, escape: { name: '退出' } });
  button('移除取消按钮');
  expect(read()).not.toHaveProperty('cancel', expect.anything());
  expect(read().escape).toBeDefined();
});

it.each([
  ['选择', () => makeActivity('select', 0, 8), '选择「选项一」后'],
  ['限时成功', () => makeActivity('rapid', 0, 8), '成功去向'],
  ['限时失败', () => makeActivity('rapid', 0, 8), '超时去向'],
  ['自定义组件', custom, '去向'],
] as const)('%s 可以在单场景中选择并回显当前场景，再改回续播', (_, make, label) => {
  const { connect } = show(make(), 'rules', true);
  expect(host.textContent).not.toContain('添加另一个场景');
  choose(label, 'start');
  const selected = host.querySelector<HTMLSelectElement>('select[aria-label="' + label + '"]')!;
  expect(selected.value).toBe('start');
  expect(selected.selectedOptions[0].textContent).toContain('回到当前场景 · #001 start');
  expect(connect).toHaveBeenLastCalledWith(expect.stringMatching(/^activity:/), 'start');
  choose(label, 'resume');
  expect(connect).toHaveBeenLastCalledWith(connect.mock.calls[0][0], null);
});
