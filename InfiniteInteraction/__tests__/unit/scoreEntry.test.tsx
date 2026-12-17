import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { makeActivity } from '@/app/_features/node-timeline/activity-factory';
import ScoreEditor, { canEditScore } from '@/app/_features/node-timeline/components/ScoreEditor';

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
let root: Root;
afterEach(() => act(() => root?.unmount()));

async function open(clip: ReturnType<typeof makeActivity>) {
  const element = document.createElement('div');
  root = createRoot(element);
  const handlers = { onClose: vi.fn(), onChange: vi.fn(), onOpenAchievements: vi.fn() };
  await act(async () => root.render(<ScoreEditor clip={clip} definitions={[]} {...handlers} />));
  const button = (label: string) =>
    [...element.querySelectorAll('button')].find((b) => b.textContent === label);
  return { element, button, ...handlers };
}

describe('score entry before creating the first achievement', () => {
  it.each(['inspect', 'select', 'rapid'] as const)(
    'provides a working entry for %s without writing the clip',
    async (kind) => {
      const clip = makeActivity(kind, 0, 10);
      expect(canEditScore(clip)).toBe(true);
      const panel = await open(clip);
      expect(panel.element.textContent).toContain('新建成就');
      expect(panel.button('保存计分')).toBeUndefined();
      await act(async () => panel.button('前往成就')!.click());
      expect(panel.onOpenAchievements).toHaveBeenCalledOnce();
      expect(panel.onClose).toHaveBeenCalledOnce();
      expect(panel.onChange).not.toHaveBeenCalled();
    },
  );

  it('dismisses without navigation or edits', async () => {
    const panel = await open(makeActivity('inspect', 0, 10));
    await act(async () => panel.button('返回剪辑')!.click());
    expect(panel.onClose).toHaveBeenCalledOnce();
    expect(panel.onOpenAchievements).not.toHaveBeenCalled();
    expect(panel.onChange).not.toHaveBeenCalled();
  });

  it('allows removal of the last stale binding without losing the draft', async () => {
    const clip = makeActivity('inspect', 0, 10);
    clip.activity!.effects = [{ achievementId: 'removed', formula: 'X+1' }];
    const panel = await open(clip);
    expect(panel.button('保存计分')!.disabled).toBe(true);
    await act(async () => panel.button('移除')!.click());
    expect(panel.button('前往成就')).toBeUndefined();
    expect(panel.onChange).not.toHaveBeenCalled();
    await act(async () => panel.button('保存计分')!.click());
    expect(panel.onChange.mock.calls[0][0].activity.effects).toEqual([]);
    expect(panel.onOpenAchievements).not.toHaveBeenCalled();
  });

  it('keeps an existing once-per-game setting editable without navigating away from its draft', async () => {
    const clip = makeActivity('inspect', 0, 10);
    clip.activity!.milestone = 'first-look';
    const panel = await open(clip);
    expect(panel.button('前往成就')).toBeDefined();
    await act(async () => panel.element.querySelector<HTMLInputElement>('input[type=checkbox]')!.click());
    expect(panel.button('前往成就')).toBeUndefined();
    expect(panel.onChange).not.toHaveBeenCalled();
    await act(async () => panel.button('保存计分')!.click());
    expect(panel.onChange.mock.calls[0][0].activity.milestone).toBeUndefined();
    expect(panel.onOpenAchievements).not.toHaveBeenCalled();
  });
});
