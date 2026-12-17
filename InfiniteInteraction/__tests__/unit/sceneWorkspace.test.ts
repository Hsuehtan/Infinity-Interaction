import { it, expect } from 'vitest';
import { makeActivity } from '../../app/_features/node-timeline/activity-factory';
import {
  rehearse,
  reachedResult,
  conflictingTracks,
} from '../../app/_features/node-timeline/components/SceneRehearsal';
import { arrangeOptions } from '../../app/_features/node-timeline/components/OptionLayout';
import { interactionGroups } from '../../shared/parallel.mjs';
import { emptyAchievements } from '../../shared/achievements';
import type { OpenFMVGraph } from '../../app/_types';
import type { ActivityV1 } from '../../shared/activity';

function fixture() {
  const clips = [makeActivity('select', 0.03, 8), makeActivity('inspect', 2.5, 8)];
  const timeline = {
    version: 2,
    duration: 8,
    tracks: clips.map((c) => ({ id: c.id, type: 'interaction', clips: [c] })),
  };
  const graph = {
    nodes: [{ id: 's', type: 'start', data: { timeline } }],
    edges: [],
  } as unknown as OpenFMVGraph;
  const [group] = interactionGroups(graph.nodes[0].data.timeline);
  return { graph, group, clips };
}

it('rehearses at the common frame and waits for both actions without changing the project', () => {
  const { graph, group, clips } = fixture();
  const before = JSON.stringify(graph);
  const { player, snapshot } = rehearse(graph, 's', group, emptyAchievements(), null);
  expect(snapshot.timelineTime).toBe(2.5);
  expect(snapshot.activity?.members).toHaveLength(2);
  const [choice, click] = clips.map((c) => (c.activity as ActivityV1).targets[0]);
  const event = { type: 'activity.action' as const, nodeId: 's', visit: 1, attempt: 1, clipId: clips[0].id };
  player.dispatch({
    ...event,
    action: 'set',
    targetId: choice.id,
    value: choice.options![0].id,
    eventId: 'a',
  });
  const early = player.dispatch({ ...event, action: 'submit', eventId: 'b' });
  expect(early.records).toBeUndefined();
  expect(reachedResult(early, group)).toBe(false);
  player.dispatch({ ...event, clipId: clips[1].id, targetId: click.id, action: 'open', eventId: 'c' });
  const done = player.dispatch({ ...event, action: 'submit', eventId: 'd' });
  expect(reachedResult(done, group)).toBe(true);
  expect(Object.keys(done.records!)).toHaveLength(2);
  expect(JSON.stringify(graph)).toBe(before);
});

it('flags diverging destinations only when more than one track branches', () => {
  const { group, clips } = fixture();
  const edges = clips.map((clip, i) => ({
    source: 's',
    target: String(i),
    sourceHandle: 'activity:' + clip.id + ':done',
  })) as OpenFMVGraph['edges'];
  for (const c of clips) (c.activity as ActivityV1).exits[0].resume = false;
  expect(conflictingTracks(group, 's', edges)).toBe(true);
  edges[1].target = edges[0].target;
  expect(conflictingTracks(group, 's', edges)).toBe(false);
  expect(conflictingTracks(group, 's', edges.slice(1))).toBe(false);
});

it('aligns selected choices without losing stored regions, keyframes or bindings', () => {
  const target = (fixture().clips[0].activity as ActivityV1).targets[0];
  const options = ['a', 'b', 'c'].map((id, i) => ({
    id,
    label: id,
    rect: { x: i * 0.3, y: 0.1 * i, width: 0.1 + i * 0.05, height: 0.1 },
  }));
  const input = { ...target, options, layout: 'text' as const };
  const aligned = arrangeOptions(input, ['a', 'b'], '顶部', 0)!;
  expect(aligned[1].rect.y).toBe(0);
  expect(aligned[2]).toEqual(options[2]);
  expect(options[1].rect.y).toBe(0.1);
  const keyed = { ...input, options: options.map((o, index) => index !== 1 ? o : {
    ...o, keyframes: [{ id: 'y1', property: 'y' as const, time: 1, value: .3, interpolation: 'linear' as const }],
  }) };
  const frame = arrangeOptions(keyed, ['a','b'], '顶部', 1)!;
  expect(frame[1].keyframes?.[0]).toMatchObject({ id:'y1', time:1, value:0 });
  expect(frame[1].rect).toEqual(options[1].rect);
  const spaced = arrangeOptions(input, ['a', 'b', 'c'], '间距', 0, 0.04)!;
  expect(spaced[1].rect.x - spaced[0].rect.x - spaced[0].rect.width).toBeCloseTo(0.04);
  expect(arrangeOptions(input, ['a'], '等宽', 0)).toBeUndefined();
});
