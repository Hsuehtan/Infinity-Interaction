import { expect, it } from 'vitest';
import {
  ensureNodeTimeline,
  findTimelineClip,
  moveTimelineClip,
  trimTimelineClip,
} from '@/app/_features/node-timeline';
import { makeActivity } from '@/app/_features/node-timeline/components/ActivityEditor';
import { reviewChangedWindow } from '@/app/_features/node-timeline/components/TemporalEditor';
import { interactionGroups } from '../../shared/parallel.mjs';

it('moves and trims both edges of an independent action without altering the other track or the record', () => {
  const first = { ...makeActivity('select', 0, 10), duration: 4 };
  const second = { ...makeActivity('place', 0, 10), duration: 4, authorAlias: '投递' };
  let timeline = ensureNodeTimeline({
    version: 2,
    duration: 10,
    bookmarks: [],
    tracks: [first, second].map((clip) => ({
      id: 'track-' + clip.id,
      name: clip.name ?? '互动',
      type: 'interaction' as const,
      clips: [clip],
    })),
  });
  const clipId = second.id;
  timeline = moveTimelineClip({ timeline, clipId, startTime: 4 });
  expect(interactionGroups(timeline)).toHaveLength(2);
  timeline = trimTimelineClip({ timeline, clipId, side: 'left', time: 2.75 });
  expect(findTimelineClip(timeline, clipId)?.clip).toMatchObject({ startTime: 2.75, duration: 5.25 });
  timeline = trimTimelineClip({ timeline, clipId, side: 'right', time: 3.25 });
  const saved = ensureNodeTimeline(JSON.parse(JSON.stringify(timeline)));
  expect(interactionGroups(saved)).toMatchObject([{ start: 2.75, end: 3.25 }]);
  expect(findTimelineClip(saved, first.id)?.clip).toMatchObject({ startTime: 0, duration: 4 });
  expect(findTimelineClip(saved, clipId)?.clip).toMatchObject({
    startTime: 2.75,
    duration: 0.5,
    authorAlias: '投递',
    activity: second.activity,
  });
});

it('keeps a timed target on right trim and requests review of its playback window', () => {
  const clip = makeActivity('playing', 0, 8);
  const timeline = ensureNodeTimeline({
    version: 2,
    duration: 8,
    bookmarks: [],
    tracks: [{ id: 'timed', name: '追踪', type: 'interaction', clips: [clip] }],
  });
  const after = trimTimelineClip({ timeline, clipId: clip.id, side: 'right', time: 2.5 });
  const reviewed = reviewChangedWindow(timeline, after);
  expect(findTimelineClip(reviewed, clip.id)?.clip).toMatchObject({
    id: clip.id,
    startTime: 0,
    duration: 2.5,
    reviewRequired: 'position',
    activity: { version: 2, kind: 'native' },
  });
});
