import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, describe, expect, it, vi } from 'vitest';
import AchievementView from '../../app/infinite/achievements/AchievementView';
import AchievementsPage from '../../app/infinite/achievements/AchievementsPage';
import { ActivityEditor } from '../../app/_features/node-timeline/components/ActivityEditor';
import ScoreEditor, { canEditScore } from '../../app/_features/node-timeline/components/ScoreEditor';
import { makeActivity } from '../../app/_features/node-timeline/components/ActivityEditor';

import { ensureNodeTimeline, insertTimelineClip } from '../../app/_features/node-timeline';
import CheckpointSettings from '../../app/infinite/CheckpointSettings';
import { createEditorNode } from '@/app/_components/editor/canvas/nodeFactory';
import { initialCheckpoints } from '../../shared/checkpoint-policy';
import { dashboardPreset } from '../../app/infinite/achievements/presets';
import { emptyAchievements, type AchievementDefinition } from '../../shared/achievements';
import { blankDocument } from '../../app/infinite/model';
(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
let root: Root, container: HTMLDivElement;
const definitions: AchievementDefinition[] = ['好感度', '亲密度', '财富'].map((name, index) => ({
  id: `d${index}`,
  name,
  description: '',
  min: index === 2 ? -100 : 0,
  max: 100,
  initial: 0,
  target: 50,
}));
const system = { ...emptyAchievements(), definitions };
async function render(element: React.ReactNode) {
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
  await act(async () => root.render(element));
}
afterEach(() => {
  act(() => root?.unmount());
  container?.remove();
  vi.restoreAllMocks();
});
async function click(text: string) {
  const target = [...container.querySelectorAll('button')].find((b) => b.textContent === text);
  expect(target).toBeTruthy();
  await act(async () => target!.click());
}
async function input(element: HTMLInputElement, value: string) {
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(element, value);
    element.dispatchEvent(new Event('input', { bubbles: true }));
  });
}
describe('achievement authoring UI', () => {
  it('renders three independently bound indicators and maps a nonzero minimum correctly', async () => {
    const component = dashboardPreset(definitions);
    await render(
      <AchievementView
        component={component}
        system={system}
        state={{ values: { d0: 100, d1: 50, d2: -100 }, achieved: { d0: true } }}
        assetUrl={() => ''}
      />,
    );
    const bars = container.querySelectorAll('[role="progressbar"]');
    expect(bars).toHaveLength(3);
    expect(bars[0].getAttribute('aria-valuenow')).toBe('100');
    expect(bars[2].getAttribute('aria-valuemin')).toBe('-100');
    expect(container.textContent).toContain('好感度');
    expect(bars[0].querySelectorAll('rect')[1].getAttribute('width')).toBe('440');
    expect(bars[2].querySelectorAll('rect')[1].getAttribute('width')).toBe('0');
  });
  it('keeps incomplete formulas visible without applying invalid project changes', async () => {
    const changed = vi.fn();
    const clip = makeActivity('click', 0, 6);
    clip.activity!.effects = [{ achievementId: 'd0', formula: '2X+3' }];
    await render(<ScoreEditor definitions={definitions} clip={clip} onClose={vi.fn()} onChange={changed} />);
    const field = container.querySelector('input[aria-label="公式"]') as HTMLInputElement;
    expect(field.value).toBe('2X+3');
    await input(field, '2X+');
    expect(field.value).toBe('2X+');
    await click('保存计分');
    expect(changed).not.toHaveBeenCalled();
    expect(container.querySelector('[role="alert"]')).toBeTruthy();
    await input(field, '1/X');
    expect(container.textContent).toContain('实际结果取决于操作前的数值');
    expect(container.querySelector('[role="alert"]')).toBeNull();
    await input(field, '2X+1');
    expect(changed).not.toHaveBeenCalled();
    await click('保存计分');
    expect(changed.mock.calls[0][0].activity.effects).toEqual([{ achievementId: 'd0', formula: '2X+1' }]);
  });
  it('keeps changes local until confirmed, preserves milestones, removes or cancels without phantom effects', async () => {
    const clip = makeActivity('select', 0, 6);
    clip.activity!.milestone = 'old-marker';
    clip.activity!.effects = [{ achievementId: 'd0', formula: 'X+1' }];
    expect(canEditScore(clip)).toBe(true);
    expect(canEditScore(makeActivity('select', 0, 6))).toBe(true);
    const changed = vi.fn(),
      closed = vi.fn();
    await render(<ScoreEditor definitions={definitions} clip={clip} onClose={closed} onChange={changed} />);
    expect(container.textContent).toContain('先计算整段计分，再计算所选选项的计分。');
    await act(async () => container.querySelector<HTMLInputElement>('input[type=checkbox]')!.click());
    expect(container.textContent).not.toContain('合计只算一次');
    expect(container.textContent).toContain('只回看不计分');
    expect(container.textContent).not.toContain('公式仅支持');
    await input(container.querySelector('input[aria-label="数值"]')!, '5');
    expect(container.textContent).toContain('从初始值 0 变为 5');
    await click('移除');
    await click('取消');
    expect(closed).toHaveBeenCalled();
    expect(changed).not.toHaveBeenCalled();
    await act(async () =>
      root.render(
        <ScoreEditor key="new" definitions={definitions} clip={clip} onClose={closed} onChange={changed} />,
      ),
    );
    await click('移除');
    await click('保存计分');
    expect(changed.mock.calls[0][0].activity).toMatchObject({ milestone: 'old-marker', effects: [] });
  });
  it('keeps historical timeout-only actions until explicitly removed and skips review-only bindings', async () => {
    const clip = makeActivity('click', 0, 6);
    const timeout = [{ achievementId: 'd1', formula: 'X-2' }];
    Object.assign(clip, { achievementActions: { timeout } });
    expect(canEditScore(clip)).toBe(true);
    const changed = vi.fn();
    await render(<ScoreEditor definitions={definitions} clip={clip} onClose={vi.fn()} onChange={changed} />);
    expect(container.textContent).toContain('亲密度 · 减少 2');
    await click('添加计分');
    await click('保存计分');
    expect(changed.mock.calls[0][0].achievementActions.timeout).toEqual(timeout);
    await click('移除超时计分');
    await click('保存计分');
    expect(changed.mock.calls[1][0].achievementActions.timeout).toEqual([]);
    Object.assign(clip, {
      achievementActions: undefined,
      activity: { version: 2, kind: 'component', reviewOf: 'first', milestone: 'once' },
    });
    expect(canEditScore(clip)).toBe(false);
  });
  it('keeps the success and timeout for a playing target independent', async () => {
    const clip = makeActivity('playing', 0, 6);
    clip.achievementActions = { success: [], timeout: [{ achievementId: 'd1', formula: 'X-9' }] };
    const changed = vi.fn();
    await render(<ScoreEditor definitions={definitions} clip={clip} onClose={vi.fn()} onChange={changed} />);
    await click('添加计分');
    expect(changed).not.toHaveBeenCalled();
    await input(container.querySelector('input[aria-label="数值"]')!, '5');
    await click('保存计分');
    expect(changed.mock.calls[0][0].activity.effects).toEqual([{ achievementId: 'd0', formula: 'X+5' }]);
    expect(changed.mock.calls[0][0].achievementActions.timeout).toEqual(clip.achievementActions.timeout);
  });
  it('scores a single option without changing its sibling or the shared effect', async () => {
    const clip = makeActivity('select', 0, 6);
    clip.activity!.effects = [{ achievementId: 'd1', formula: 'X-1' }];
    const changed = vi.fn();
    await render(
      <ActivityEditor
        clip={clip}
        definitions={definitions}
        onChange={changed}
        assets={[]}
        edges={[]}
        nodes={[]}
        nodeId="start"
        connect={vi.fn()}
      />,
    );
    await click('选项计分');
    await click('添加计分');
    await input(container.querySelector('input[aria-label="数值"]')!, '6');
    expect(changed).not.toHaveBeenCalled();
    await click('保存计分');
    const out = changed.mock.calls[0][0].activity;
    expect(out.effects).toEqual(clip.activity!.effects);
    expect(out.targets[0].options[0].effects).toEqual([{ achievementId: 'd0', formula: 'X+6' }]);
    expect(out.targets[0].options[1].effects).toBeUndefined();
  });
  it('identifies checkpoint overrides by alias and shows shared privacy', async () => {
    const node = createEditorNode('scene', { x: 0, y: 0 }, []);
    const a = makeActivity('select', 0, 6),
      b = makeActivity('inspect', 0, 6);
    a.authorAlias = '选座位';
    b.authorAlias = '看窗外';
    node.data.timeline = insertTimelineClip({
      timeline: insertTimelineClip({ timeline: ensureNodeTimeline(), clip: a }),
      clip: b,
    });
    const project = {
      ...blankDocument('项目'),
      id: 'project',
      revision: 0,
      assets: [],
      createdAt: '',
      updatedAt: '',
      canUndo: false,
      canRedo: false,
      checkpoints: { ...initialCheckpoints, enabled: true },
    };
    project.graph.nodes.push(node);
    const run = vi.fn(async () => true);
    await render(<CheckpointSettings project={project} saving={false} onRun={run} />);
    const first = container.querySelector('[data-checkpoint-clip="' + a.id + '"]')!,
      second = container.querySelector('[data-checkpoint-clip="' + b.id + '"]')!;
    expect(first.textContent).toContain('选座位');
    expect(first.textContent).toContain('互动结束后');
    expect(first.textContent).toContain('跟随项目默认');
    await act(async () => second.querySelector('input')!.click());
    expect(first.textContent).toContain('互动前禁存');
    expect(second.textContent).toContain('已单独设置');
    await click('保存存档策略');
    expect(run).toHaveBeenCalledWith([
      {
        type: 'checkpoints.set',
        policy: {
          ...project.checkpoints,
          clips: [{ nodeId: node.id, clipId: b.id, before: 'auto', after: 'auto', sensitive: true }],
        },
      },
    ]);
  });
  it('allows both navigation flushes immediately after save-and-leave', async () => {
    const project = {
      ...blankDocument('项目'),
      id: 'project',
      revision: 0,
      assets: [],
      createdAt: '',
      updatedAt: '',
      canUndo: false,
      canRedo: false,
    };
    let leave: (() => Promise<boolean>) | null = null;
    await render(
      <AchievementsPage
        project={project}
        onRun={async () => true}
        registerLeaveGuard={(guard) => {
          leave = guard;
        }}
        onLocate={() => {}}
      />,
    );
    await click('新建成就');
    const originalGuard = leave!;
    let outcome!: Promise<boolean>;
    await act(async () => {
      outcome = originalGuard();
    });
    let nextFlush!: Promise<boolean>;
    const checked = outcome.then(() => {
      nextFlush = originalGuard();
    });
    await act(async () => {
      [...document.querySelectorAll('button')].find((b) => b.textContent === '保存并离开')!.click();
    });
    await checked;
    expect(await outcome).toBe(true);
    expect(await nextFlush).toBe(true);
  });
  it('retains a failed definition save and offers save/discard on navigation', async () => {
    const project = {
      ...blankDocument('项目'),
      id: 'project',
      revision: 0,
      assets: [],
      createdAt: '',
      updatedAt: '',
      canUndo: false,
      canRedo: false,
    };
    let leave: (() => Promise<boolean>) | null = null;
    const run = vi.fn(async () => false);
    await render(
      <AchievementsPage
        project={project}
        onRun={run}
        registerLeaveGuard={(guard) => {
          leave = guard;
        }}
        onLocate={() => {}}
      />,
    );
    await click('新建成就');
    const field = container.querySelector('.achievement-edit-header input') as HTMLInputElement;
    await input(field, '好感度');
    await click('保存');
    expect(field.value).toBe('好感度');
    expect(container.textContent).toContain('输入已保留');
    let pending!: Promise<boolean>;
    await act(async () => {
      pending = leave!();
    });
    expect(document.body.textContent).toContain('保存成就编辑？');
    await act(async () => {
      [...document.querySelectorAll('button')].find((b) => b.textContent === '继续编辑')!.click();
    });
    expect(await pending).toBe(false);
    expect(field.value).toBe('好感度');
  });
});
