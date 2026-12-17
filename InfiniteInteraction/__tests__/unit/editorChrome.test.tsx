import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { NextIntlClientProvider } from 'next-intl';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { makeActivity } from '../../app/_features/node-timeline/components/ActivityEditor';
import Editor from '../../app/_features/node-timeline/components/NodeTimelineEditor';
import { useProjectSessionStore } from '../../app/_features/project-session/store';
import { useEditorSession } from '../../app/_features/editor-session/store';
import { useEditorStore } from '../../app/_store/useEditorStore';
import { ensureNodeTimeline, insertTimelineClip } from '../../app/_features/node-timeline';

import messages from '../../messages/zh-CN.json';
import type { AppNode, TimelineInteractionClip } from '../../app/_types';
vi.mock('next/navigation', () => ({ useSearchParams: () => new URLSearchParams() }));
vi.mock('../../app/_utils/localProjects', async (original) => ({
  ...(await original<object>()),
  listLocalProjects: () => [],
}));
(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
let root: Root, container: HTMLDivElement;
afterEach(() => {
  act(() => {
    root?.unmount();
    useProjectSessionStore.getState().resetSession();
  });
  container?.remove();
});
const current = () =>
  useProjectSessionStore
    .getState()
    .nodes[0].data.timeline!.tracks.flatMap((t) => t.clips)
    .filter((c): c is TimelineInteractionClip => c.type === 'button');
async function render(clips = [makeActivity('select', 0, 10)]) {
  let timeline = ensureNodeTimeline();
  for (const clip of clips) timeline = insertTimelineClip({ timeline, clip });
  timeline = ensureNodeTimeline(timeline);
  useProjectSessionStore.setState({
    projectId: 'chrome-project',
    nodes: [
      {
        id: 'chrome-scene',
        type: 'start',
        position: { x: 0, y: 0 },
        data: { type: 'start', title: '场景', timeline },
      } as AppNode,
    ],
    edges: [],
    dirty: false,
    status: 'ready',
  });
  useEditorStore.setState({ selectedNodeId: 'chrome-scene' });
  useEditorSession.getState().remember('chrome-project', 'chrome-scene', { selectedClipId: clips[0].id });
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
  await act(async () =>
    root.render(
      <NextIntlClientProvider locale="zh-CN" messages={messages}>
        <Editor onRequestMediaClip={() => {}} />
      </NextIntlClientProvider>,
    ),
  );
  await act(async () =>
    container.querySelector<HTMLElement>(`[data-node-timeline-clip-id="${clips[0].id}"]`)!.click(),
  );
}
const openPanel = async (name: string, selector = '[data-node-timeline-clip-id]') => {
  const item = container.querySelector<HTMLElement>(selector)!;
  await act(async () => {
    item.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, button: 2 }));
  });
  const command = Array.from(
    container.querySelectorAll<HTMLButtonElement>('[data-node-timeline-context-menu] button'),
  ).find((b) => b.textContent === name);
  expect(command).toBeTruthy();
  await act(async () => command!.click());
  return document.querySelector<HTMLElement>('[data-timeline-panel]')!;
};
const rename = async (panel: HTMLElement, text: string, save: boolean) => {
  const input = panel.querySelector<HTMLInputElement>('form input')!;
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(input, text);
    input.dispatchEvent(new Event('input', { bubbles: true }));
  });
  await act(async () => {
    if (save) panel.querySelector<HTMLButtonElement>('[type=submit]')!.click();
    else input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
  });
};
const click = async (name: string) => {
  const b = document.querySelector<HTMLButtonElement>(`.ii-editor-inspector button[aria-label="${name}"]`);
  expect(b).toBeTruthy();
  await act(async () => b!.click());
};
const menuCommands = ['重命名', '设置完成条件', '按结果跳转', '设置取消与退出', '调整成就数值'];
const topCommands = () =>
  Array.from(container.querySelectorAll<HTMLButtonElement>('[data-node-timeline-context-menu] button'))
    .slice(0, 5)
    .map((b) => (b.disabled ? null : b.textContent));
const selectScene = async (panel: HTMLElement, label: string, id: string) => {
  const s = panel.querySelector<HTMLSelectElement>('select[aria-label="' + label + '"]')!;
  expect(s).toBeTruthy();
  await act(async () => {
    s.value = id;
    s.dispatchEvent(new Event('change', { bubbles: true }));
  });
};
const addDestination = async () => {
  await act(async () => {
    const store = useProjectSessionStore.getState();
    store.addNode({
      id: 'ending',
      type: 'end',
      position: { x: 300, y: 0 },
      data: { type: 'end', title: '结束' },
    } as AppNode);
  });
};
describe('editor chrome keeps timeline behavior', () => {
  it('renders peer tracks together, changes the selected track on canvas and exposes no manual grouping', async () => {
    const clips = [
      makeActivity('inspect', 0, 10),
      makeActivity('select', 0, 10),
      makeActivity('place', 0, 10),
    ];
    await render(clips);
    expect(container.querySelectorAll('[data-area-clip]')).toHaveLength(3);
    const choice = container.querySelector<HTMLElement>(`[data-area-clip="${clips[1].id}"] .ic-area-move`)!;
    await act(async () => choice.focus());
    expect(container.querySelector('.ii-editor-inspector')?.textContent).toContain('同屏 3 项');
    expect(container.querySelector('.ii-editor-inspector')?.textContent).toContain('选项 1');
    const first = container.querySelector<HTMLElement>('[data-node-timeline-clip-id]')!;
    await act(async () => {
      first.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, button: 2 }));
    });
    expect(topCommands()).toEqual(menuCommands);
    expect(container.querySelector('[data-node-timeline-context-menu]')?.textContent).not.toMatch(
      /同屏添加|同屏规则|片段内规则|播放设置|更多分支|成就与存档/,
    );
  });
  it.each([
    'inspect',
    'click',
    'select',
    'text',
    'number',
    'mark',
    'place',
    'display',
    'rapid',
    'playing',
  ] as const)('keeps all five context commands on a single %s without achievements', async (tool) => {
    const clip = makeActivity(
      tool,
      0,
      10,
      tool === 'display' ? { record: 'source', field: 'answer', empty: '空' } : undefined,
    );
    await render([clip]);
    const item = container.querySelector<HTMLElement>('[data-node-timeline-clip-id]')!;
    await act(async () => {
      item.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, button: 2 }));
    });
    expect(topCommands()).toEqual(menuCommands);
  });
  it('edits only the second overlapping hotspot and keeps the shared confirm label on its owner', async () => {
    const choice = makeActivity('select', 0, 10),
      hot = makeActivity('inspect', 1, 10);
    await render([choice, hot]);
    const before = JSON.stringify(current().find((c) => c.id === choice.id));
    const panel = await openPanel('设置完成条件', '[data-node-timeline-clip-id="' + hot.id + '"]');
    expect(panel.textContent).toContain('同屏 2 项');
    expect(panel.textContent).not.toMatch(/共用确认按钮文字|完成后再点确认/);
    const button = panel.querySelector<HTMLButtonElement>('[aria-label="提交前必须点击"]')!;
    expect(button.getAttribute('aria-checked')).toBe('true');
    await act(async () => button.click());
    expect(current().find((c) => c.id === hot.id)?.activity).toMatchObject({ minimum: 0 });
    expect(panel.textContent).toContain('玩家可跳过');
    expect(JSON.stringify(current().find((c) => c.id === choice.id))).toEqual(before);
    await act(async () => button.click());
    expect(current().find((c) => c.id === hot.id)?.activity).toMatchObject({ minimum: 1 });
  });
  it('edits the one real click destination and restores continuation without an extra condition', async () => {
    const hot = makeActivity('inspect', 0, 10);
    await render([hot]);
    await addDestination();
    const panel = await openPanel('按结果跳转');
    expect(panel.textContent).not.toContain('添加条件分支');
    await selectScene(panel, '点完后', 'ending');
    expect(current()[0].activity?.exits).toEqual([expect.objectContaining({ id: 'done', resume: false })]);
    expect(useProjectSessionStore.getState().edges).toEqual([
      expect.objectContaining({ sourceHandle: 'activity:' + hot.id + ':done', target: 'ending' }),
    ]);
    await selectScene(panel, '点完后', 'resume');
    expect(useProjectSessionStore.getState().edges).toEqual([]);
    expect(current()[0].activity?.exits[0].resume).toBe(true);
  });
  it('connects a new choice branch from the menu on the first edit, preserving fallback and option ids', async () => {
    const choice = makeActivity('select', 0, 10);
    const a = choice.activity!;
    if (a.version !== 1) throw Error();
    await render([choice]);
    await addDestination();
    const panel = await openPanel('按结果跳转');
    expect(panel.textContent).toContain('统一去向');
    await selectScene(panel, '选择「选项二」后', 'ending');
    const exits = current()[0].activity!.exits;
    expect(exits).toHaveLength(2);
    expect(exits[0]).toMatchObject({ when: { field: a.targets[0].id, equals: a.targets[0].options![1].id } });
    expect(exits[1]).toEqual(a.exits[0]);
    expect(useProjectSessionStore.getState().edges).toEqual([
      expect.objectContaining({
        sourceHandle: 'activity:' + choice.id + ':' + exits[0].id,
        target: 'ending',
      }),
    ]);
    await act(async () =>
      Array.from(panel.querySelectorAll('button'))
        .find((b) => b.textContent === '清除单独去向')!
        .click(),
    );
    expect(current()[0].activity?.exits).toEqual(a.exits);
    expect(useProjectSessionStore.getState().edges).toEqual([]);
  });
  it('keeps clip aliases separate from player labels and exits, including Escape and undo', async () => {
    await render();
    const before = JSON.parse(JSON.stringify(current()));
    await rename(await openPanel('重命名'), '测试取消', false);
    expect(document.querySelector('[data-timeline-panel]')).toBeNull();
    expect(current()[0].authorAlias).toBeUndefined();
    await rename(await openPanel('重命名'), '选择一', true);
    expect(current()[0].authorAlias).toBe('选择一');
    expect(container.querySelector('[data-node-timeline-clip-id]')!.textContent).toContain('选择一');
    expect(JSON.parse(JSON.stringify(current()))).toEqual([{ ...before[0], authorAlias: '选择一' }]);
    expect(useProjectSessionStore.getState().edges).toEqual([]);
    await act(async () => {
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'z', ctrlKey: true, bubbles: true }));
    });
    expect(current()[0].authorAlias).toBeUndefined();
  });
  it('renames a track without renaming any clips', async () => {
    await render();
    const before = JSON.parse(JSON.stringify(current()));
    const selector = '[data-node-timeline-track-head-id]';
    await rename(await openPanel('重命名轨道', selector), '片头', true);
    expect(container.querySelector(selector)!.textContent).toContain('片头');
    expect(JSON.parse(JSON.stringify(current()))).toEqual(before);
  });
  it('changes confirmation for the entire choice without changing authored rectangles', async () => {
    await render();
    const before = current().map((c) => c.rect);
    const toggle = container.querySelector<HTMLButtonElement>(
      '.ii-editor-inspector [aria-label="允许改选，点确认再继续"]',
    )!;
    expect(toggle.getAttribute('aria-checked')).toBe('false');
    await act(async () => toggle.click());
    expect(current().every((c) => c.activity?.version === 1 && c.activity.completion === 'submit')).toBe(
      true,
    );
    expect(current().map((c) => c.rect)).toEqual(before);
    expect(container.querySelector('[data-node-preview-frame]')?.closest('.ii-ui')).toBeNull();
  });
  it('changes gameplay mode and ignores IME keys while capturing a keyboard cue', async () => {
    await render([makeActivity('rapid', 0, 10)]);
    const timed = () => {
      const a = current()[0].activity;
      if (a?.version !== 2 || a.kind !== 'native') throw Error();
      return a.targets[0];
    };
    const mode = container.querySelector<HTMLSelectElement>('select[aria-label="限时动作"]')!;
    const switchAction = async (value: string) =>
      act(async () => {
        mode.value = value;
        mode.dispatchEvent(new Event('change', { bubbles: true }));
      });
    await switchAction('key');
    const capture = container.querySelector<HTMLButtonElement>(
      '.ii-editor-inspector button[aria-label="更改按键"]',
    )!;
    expect(capture).toBeTruthy();
    await act(async () => capture.click());
    const before = timed();
    await act(async () =>
      capture.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', isComposing: true, bubbles: true })),
    );
    expect(timed()).toEqual(before);
    await act(async () =>
      capture.dispatchEvent(new KeyboardEvent('keydown', { key: 'a', code: 'KeyA', bubbles: true })),
    );
    expect(timed()?.keyLabel).toBe('A');
    await switchAction('once');
    await switchAction('key');
    expect(timed()?.keyLabel).toBe('A');
  });
  it.each(['rapid', 'click', 'select'] as const)(
    'adds and removes individual canvas animation keys on %s',
    async (tool) => {
      const clip = makeActivity(tool, 0, 10);
      if (tool === 'select' && clip.activity?.version === 1) {
        const t = clip.activity.targets[0];
        t.layout = 'objects';
        t.options!.forEach((o, i) => {
          o.rect = { x: 0.15 + 0.4 * i, y: 0.3, width: 0.3, height: 0.15 };
        });
      }
      await render([clip]);
      const keys = () => {
        const a = current()[0].activity!;
        if (!('targets' in a)) throw Error();
        const t = a.targets[0];
        if (t.kind === 'select') {
          expect(t.options![1].keyframes).toBeUndefined();
          return t.options![0].keyframes;
        }
        return t.keyframes;
      };
      await act(async () => container.querySelector<HTMLElement>('.ic-area-move')!.focus());
      const click = async (label: string) =>
        act(async () =>
          Array.from(container.querySelectorAll<HTMLButtonElement>('.ic-canvas-tools button'))
            .find((b) => (b.getAttribute('aria-label') || b.textContent) === label)!
            .click(),
        );
      await click('位置');
      for (const name of ['左', '透明度', '旋转']) await click(name + '关键帧');
      expect(keys()?.map((f) => f.property)).toEqual(['x', 'opacity', 'rotation']);
      for (const name of ['旋转', '透明度', '左']) await click(name + '关键帧');
      expect(keys()).toBeUndefined();
    },
  );
  it('opens canvas style tools for choices and closes without changing the clip', async () => {
    await render();
    const before = JSON.stringify(current());
    const choice = container.querySelector<HTMLElement>('.ic-area-move')!;
    await act(async () => choice.focus());
    const panel = container.querySelector('.ic-canvas-tools')!;
    expect(panel.querySelector('[aria-label="外形"]')).toBeTruthy();
    await act(async () => panel.querySelector<HTMLButtonElement>('[aria-label="关闭画布工具"]')!.click());
    expect(container.querySelector('.ic-canvas-tools')).toBeNull();
    expect(JSON.stringify(current())).toBe(before);
  });
});

it('prevents a second shared cancel and scene exit, retaining removal for old duplicates', async () => {
  const a = makeActivity('inspect', 0, 10),
    b = makeActivity('text', 0, 10);
  a.authorAlias = '看照片';
  if (a.activity?.version !== 1) throw Error();
  a.activity.escape = { name: '退出', id: 'exit' };
  a.activity.cancel = { name: '取消', id: 'cancel', resume: true };
  await render([a, b]);
  const panel = await openPanel('设置取消与退出', `[data-node-timeline-clip-id="${b.id}"]`);
  expect(panel.textContent).toContain('看照片');
  expect(panel.textContent).toContain('同屏共用');
  expect(panel.textContent).not.toMatch(/添加常驻退出|添加取消按钮/);
});

it('clears a single option route and its wire without changing the default exit', async () => {
  const clip = makeActivity('select', 0, 10);
  if (clip.activity?.version !== 1) throw Error();
  const t = clip.activity.targets[0],
    base = clip.activity.exits[0];
  clip.activity.exits.unshift({ id: 'side', name: '单独', when: { field: t.id, equals: t.options![0].id } });
  await render([clip]);
  await act(async () => {
    useProjectSessionStore.setState({
      edges: [
        { id: 'e', source: 'chrome-scene', sourceHandle: 'activity:' + clip.id + ':side', target: 'exit' },
      ],
    });
  });
  const clear = Array.from(container.querySelectorAll('button')).find(
    (b) => b.textContent === '清除单独去向',
  );
  expect(clear).toBeTruthy();
  await act(async () => clear!.click());
  expect(current()[0].activity?.exits).toEqual([base]);
  expect(useProjectSessionStore.getState().edges).toHaveLength(0);
});

it('round-trips a named self-route between the option inspector and the five-command menu', async () => {
  const choice = makeActivity('select', 0, 10);
  await render([choice]);
  const inspector = container.querySelector<HTMLElement>('.ii-editor-inspector')!;
  await selectScene(inspector, '选项 1 的去向', 'chrome-scene');
  const exits = current()[0].activity!.exits;
  expect(exits).toHaveLength(2);
  expect(useProjectSessionStore.getState().edges).toEqual([
    expect.objectContaining({
      source: 'chrome-scene', target: 'chrome-scene', sourceHandle: 'activity:' + choice.id + ':' + exits[0].id,
    }),
  ]);
  const panel = await openPanel('按结果跳转');
  const target = panel.querySelector<HTMLSelectElement>('select[aria-label="选择「选项一」后"]')!;
  expect(target.value).toBe('chrome-scene');
  expect(target.selectedOptions[0].textContent).toContain('回到当前场景');
  await selectScene(panel, '选择「选项一」后', 'resume');
  expect(useProjectSessionStore.getState().edges).toEqual([]);
  expect(current()[0].activity!.exits[0]).toMatchObject({id:exits[0].id,resume:true});
});
