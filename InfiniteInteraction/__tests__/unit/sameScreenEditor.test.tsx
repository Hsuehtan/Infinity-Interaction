import React from 'react';
import {
  peerZones,
  placeNewAction,
  areaConflict,
  editableZones,
} from '../../app/_features/node-timeline/components/AreaEditor';
import { interactionGroups } from '../../shared/parallel.mjs';
import { ensureNodeTimeline, insertTimelineClip } from '../../app/_features/node-timeline';
import { renderToStaticMarkup } from 'react-dom/server';
import { it, expect } from 'vitest';
import {
  activitySources,
  needsBranchEditor,
  ActivityEditor,
  makeActivity,
  resizeScreen,
  maintainSequence,
} from '../../app/_features/node-timeline/components/ActivityEditor';
import { activityV1Schema, type ActivityV1 } from '../../shared/activity';

const make = (tool: Parameters<typeof makeActivity>[0]) =>
  makeActivity(
    tool,
    0,
    6,
    tool === 'display' ? { record: 'previous', field: 'answer', empty: '无' } : undefined,
  );
const activity = (tool: Parameters<typeof makeActivity>[0]) => activityV1Schema.parse(make(tool).activity);
const render = (clip: ReturnType<typeof make>, panel?: 'group' | 'leave' | 'rules') =>
  renderToStaticMarkup(
    <ActivityEditor
      panel={panel}
      nodes={[]}
      assets={[]}
      edges={[]}
      nodeId="scene"
      onChange={() => {}}
      connect={() => {}}
      clip={clip}
    />,
  );
it('keeps the single action inspector free of timeline and same-screen controls', () => {
  for (const tool of [
    'inspect',
    'click',
    'select',
    'mark',
    'text',
    'number',
    'display',
    'place',
    'playing',
  ] as const) {
    const clip = make(tool);
    expect(render(clip)).not.toMatch(
      /组合对象|添加对象|完成与确认|组合规则|默认出口|更多出口|高级设置|满足条件自动完成|限时与播放模式|播放设置|占轨|出口名|片段名称|管理对象/,
    );
    expect(render(clip)).not.toMatch(/起点 \/ 秒|关联画面|一次性里程碑/);
    expect(render(clip)).not.toMatch(/同屏添加|同屏规则/);
  }
  expect(render(make('inspect'))).toContain('边播边计时');
  expect(render(make('select'))).toContain('选项 1 的去向');
  expect(render(make('select'))).toContain('允许改选，点确认再继续');
});
it('shares one manual confirmation, preserving required targets and explicit count, any and all semantics', () => {
  const first = activity('inspect');
  const one = { ...first.targets[0], required: true };
  const two = activity('select').targets[0];
  const three = activity('place').targets[0];
  const pair = { ...first, ...resizeScreen(first, [one, two]) };
  expect(pair).toMatchObject({ completion: 'submit', minimum: 2 });
  expect(three.required).toBeFalsy();
  const all = { ...pair, ...resizeScreen(pair, [one, two, three]) };
  expect(all.minimum).toBe(3);
  expect(resizeScreen(all, [one, two])).toMatchObject({ minimum: 2, targets: [one, two] });
  expect(resizeScreen({ ...pair, minimum: 1 }, [one, two, three]).minimum).toBe(1);
  expect(resizeScreen({ ...pair, minimumMode: 'count' }, [one, two, three]).minimum).toBe(2);
  const html = render({ ...make('inspect'), activity: all }, 'group');
  expect(html).toContain('做完所有操作');
  expect(html).toContain('至少一项，含必做项');
  expect(html).toContain('至少…项');
});
it('retains explicit click order and prevents dangling activation guards', () => {
  const a = activity('inspect');
  const [one, two, three] = ['first', 'second', 'third'].map((id, i) => ({
    ...a.targets[0],
    kind: 'step' as const,
    id,
    rect: { x: i * 0.31, y: 0.1, width: 0.25, height: 0.25 },
  }));
  const sequence = [two.id, one.id];
  const next: ActivityV1 = { ...a, targets: [one, two], sequence };
  const added = [one, two, three];
  expect(resizeScreen(next, added).minimum).toBe(1);
  expect(maintainSequence(sequence, added)).toEqual(['second', 'first', 'third']);
  expect(maintainSequence(sequence, [one])).toEqual(['first']);
  expect(
    activityV1Schema.safeParse({
      ...a,
      targets: [{ ...a.targets[0], when: { field: 'gone', equals: true } }],
    }).success,
  ).toBe(false);
  expect(render({ ...make('inspect'), activity: next }, 'group')).toContain('按顺序点击');
});

it('explains extra requirements independently of the minimum', () => {
  const click = activity('inspect');
  const input = activity('text').targets[0];
  const drag = { ...activity('place').targets[0], requiredCount: 2, max: 2 };
  const group = (minimum: number, required: boolean) =>
    render(
      {
        ...make('inspect'),
        activity: { ...click, minimum, targets: [...click.targets, { ...input, required }, drag] },
      },
      'group',
    );
  expect(group(1, true)).toContain('至少一项，含必做项');
  expect(group(1, true)).toContain(input.name);
  expect(group(1, false)).toContain('任做一项');
  expect(group(1, false)).toContain('选做时需');
  expect(group(3, false)).toContain('全部操作包含选填');
});
it('uses author alias only for source lookup names', () => {
  const producer = make('select');
  const read = (authorAlias?: string) =>
    activitySources([
      { data: { title: '源', timeline: { tracks: [{ clips: [{ ...producer, authorAlias }] }] } } },
    ] as unknown as Parameters<typeof activitySources>[0])[0];
  const after = read('选择一');
  expect(after.name).toContain('选择一');
  expect(after).toEqual({ ...read(), name: after.name });
});

it('inserts ordinary independent clips on overlapping tracks and only moves new conflicting controls', () => {
  let timeline = ensureNodeTimeline();
  const clips = ['inspect', 'select', 'place', 'mark', 'inspect'].map((tool) =>
    make(tool as Parameters<typeof make>[0]),
  );
  for (const clip of clips) {
    const [group] = interactionGroups(timeline);
    const next = placeNewAction(clip, group?.clips ?? []);
    if (clip === clips[3]) expect(next.activity).not.toEqual(clip.activity);
    timeline = insertTimelineClip({ timeline, clip: next });
  }
  const [group] = interactionGroups(timeline);
  expect(group.clips).toHaveLength(5);
  expect(timeline.tracks.filter((t) => t.clips.length)).toHaveLength(5);
  expect(group.clips.find((c) => c.id === clips[0].id)?.activity).toEqual(clips[0].activity);
  for (const clip of group.clips) {
    const zones = editableZones(activityV1Schema.parse(clip.activity).targets);
    const peers = peerZones(group.clips, clip.id);
    for (const zone of zones) expect(areaConflict(zone, peers)).toBeFalsy();
  }
});
it('explains joint submission without offering a misleading per-choice auto advance', () => {
  const html = renderToStaticMarkup(
    <ActivityEditor
      sharedCount={3}
      clip={make('select')}
      nodes={[]}
      edges={[]}
      assets={[]}
      nodeId="scene"
      onChange={() => {}}
      connect={() => {}}
    />,
  );
  expect(html).toContain('同屏 3 项');
  expect(html).toContain('本轨去向');
  expect(html).not.toMatch(/直接继续|允许改选，点确认再继续/);
});

it('only delegates one-to-one routes to the option, preserving ambiguous historical branches', () => {
  const a = activity('select'),
    t = a.targets[0];
  const branch = { id: 'north', name: '向北', when: { field: t.id, equals: t.options![0].id }, resume: true };
  a.exits.unshift(branch);
  expect(needsBranchEditor(a)).toBe(false);
  expect(render({ ...make('select'), activity: a })).toContain('清除单独去向');
  a.exits.unshift({ ...branch, id: 'south', name: '向南' });
  expect(needsBranchEditor(a)).toBe(true);
  expect(render({ ...make('select'), activity: a })).not.toContain('清除单独去向');
  expect(render({ ...make('select'), activity: a }, 'rules')).toContain('向南');
});
it('uses enabled inputs for required confirmation alongside a disabled target or display', () => {
  for (const other of [
    activity('display').targets[0],
    { ...activity('inspect').targets[0], disabled: true },
  ]) {
    const a = activity('text');
    a.targets[0].required = false;
    a.completion = 'auto';
    a.targets.push(other);
    const html = render({ ...make('text'), activity: a });
    expect(html).toContain('确认按钮');
    expect(html).not.toContain('完成后再点确认');
  }
});
