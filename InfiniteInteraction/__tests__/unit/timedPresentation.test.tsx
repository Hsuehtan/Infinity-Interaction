import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import { expect, it, vi } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { TemporalStage, SettlementCue } from '../../app/_components/player/TemporalStage';
import { timedAreas } from '../../app/_features/node-timeline/components/TemporalEditor';
import { defaultActivity } from '../../shared/activity';
import type { RuntimeSnapshot } from '../../app/_utils/graphRuntime';
import type { TimelineInteractionClip } from '../../app/_types';

it('keeps hidden submit overrides through automatic timed conversion and draws the ring on a shaped hold', () => {
  const a = defaultActivity('book');
  delete a.preset;
  a.completion = 'auto';
  a.submitLabel = '查看下一页';
  a.submitStyle = { normal: { fill: '#336699' } };
  a.targets = [{ ...a.targets[0], hit: { type: 'ellipse' }, detail: false }];
  const activity = timedAreas(a, 'playing');
  if (typeof activity === 'string') throw Error(activity);
  expect(activity).toMatchObject({ submitLabel: a.submitLabel, submitStyle: a.submitStyle });
  Object.assign(activity.targets[0], {
    action: 'hold',
    trigger: 'threshold',
    holdSec: 1,
    progress: 'ring',
  });
  const snapshot = {
    history: ['s'],
    currentNodeId: 's',
    activity: {
      attempt: 1,
      clipId: 'c',
      values: {},
      temporal: {
        us: 500000,
        mode: 'playing',
        holds: [{ id: a.targets[0].id, pointer: 'p', start: 0 }],
      },
    },
  } as unknown as RuntimeSnapshot;
  const clip = { startTime: 0, id: 'c', duration: 3, activity } as TimelineInteractionClip;
  const html = renderToStaticMarkup(
    <TemporalStage
      clip={clip}
      snapshot={snapshot}
      dispatch={() => {}}
      readTime={() => 0.5}
      video={{ current: null }}
      blocked={false}
      buffering={false}
      alternative={false}
    />,
  );
  expect(html).toContain('aria-valuenow="50"');
  expect(html).toContain('stroke-dasharray="0.5 1"');
  expect(html).not.toContain('<progress');
});
it('announces the last hit and plays exactly once across clock renders', async () => {
  const div = document.createElement('div');
  const root = createRoot(div);
  const play = vi.fn(async () => undefined),
    pause = vi.fn();
  const cue = { text: '已送达', assetId: 'bell' };
  vi.stubGlobal(
    'Audio',
    class {
      play = play;
      pause = pause;
    },
  );
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  try {
    for (let i = 0; i < 2; i++)
      await act(async () => root.render(<SettlementCue cue={cue} url="/bell.mp3" />));
    expect(play).toHaveBeenCalledTimes(1);
    expect(div.querySelector('[role=status]')?.textContent).toBe('已送达');
  } finally {
    await act(async () => root.unmount());
    vi.unstubAllGlobals();
  }
  expect(pause).toHaveBeenCalledOnce();
});
