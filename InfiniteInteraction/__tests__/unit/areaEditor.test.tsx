import { timedAreas } from '../../app/_features/node-timeline/components/TemporalEditor';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { it, expect } from 'vitest';
import {
  ActivityLibrary,
  TargetOverlay,
  activitySources,
  makeActivity,
} from '../../app/_features/node-timeline/components/ActivityEditor';
import {
  fromPoints,
  keyedRect,
  areaConflict,
  editableZones,
} from '../../app/_features/node-timeline/components/AreaEditor';
import { resolveControl } from '../../app/_components/player/ActivityControl';
import { activityV1Schema } from '../../shared/activity';
import { temporalSchema } from '../../shared/temporal';
import { hitContains } from '../../shared/hit.mjs';
const create = (tool: Parameters<typeof makeActivity>[0]) =>
  activityV1Schema.parse(
    makeActivity(tool, 0, 6, tool === 'display' ? { record: 'a', field: 'b', empty: '—' } : undefined)
      .activity,
  );
it('offers generic controls and creates valid preset-free activities', () => {
  const content = renderToStaticMarkup(<ActivityLibrary add={() => {}} hasSource />);
  for (const name of ['点击', '限时操作', '长按', '选择', '输入', '标记', '拖放', '结果展示'])
    expect(content).toContain(name);
  expect(content).not.toMatch(/同镜查验|试色对照|分档调节|按序操作|填写资料|结果回看|拖放物件/);
  for (const tool of ['click', 'select', 'inspect', 'text', 'number', 'mark', 'place', 'display'] as const)
    expect(create(tool)).not.toHaveProperty('preset');
  for (const tool of ['playing', 'rapid'] as const)
    expect(temporalSchema.parse(makeActivity(tool, 0, 6).activity)).not.toHaveProperty('preset');
  const hot = create('inspect');
  expect(hot.completion).toBe('auto');
  expect(resolveControl(hot.targets[0], 'normal')).toMatchObject({
    opacity: 0,
    showLabel: false,
    strokeWidth: 0,
  });
  expect(resolveControl(create('click').targets[0], 'normal').showLabel).toBe(true);
});
it('normalizes a drawn concavity without filling the notch and rejects invalid geometry', () => {
  const left = { x: 0.1, y: 0.1 },
    right = { x: 0.8, y: 0.1 },
    below = { x: 0.1, y: 0.8 },
    end = { x: 0.8, y: 0.8 };
  const draw = fromPoints([left, right, { x: 0.8, y: 0.5 }, { x: 0.4, y: 0.5 }, { x: 0.4, y: 0.8 }, below]);
  if (typeof draw === 'string') throw Error(draw);
  expect(hitContains(draw, { x: 0.25, y: 0.7 })).toBe(true);
  expect(hitContains(draw, { x: 0.7, y: 0.7 })).toBe(false);
  for (const invalid of [
    [left, right],
    [left, end, right, below],
    [left, right, { x: 0.2, y: 0.1 }],
    [left, right, { x: -0.1, y: 0.3 }],
  ])
    expect(typeof fromPoints(invalid)).toBe('string');
});
it('positions option hit zones and both ends of a drag independently', () => {
  const source = create('place').targets[0];
  const [item, drop] = editableZones([source]);
  expect(drop.rect).toEqual(source.drop);
  expect(areaConflict(item, [drop])).toBeFalsy();
  expect(areaConflict({ ...item, rect: drop.rect }, [drop])).toBe(drop);
  const select = create('select').targets[0];
  select.options = select.options!.map((o, i) => ({
    ...o,
    rect: { x: i * 0.5, y: 0.1, width: 0.4, height: 0.3 },
    hit: { type: 'ellipse' },
  }));
  const [first, second] = editableZones([select]);
  expect(first.id).not.toBe(second.id);
  expect(first.hit).toEqual({ type: 'ellipse' });
  expect(areaConflict(first, [second])).toBeFalsy();
  expect(areaConflict({ ...first, rect: second.rect }, [second])).toBe(second);
});

it('binds the only available choice on creation without a second selection', () => {
  const producer = makeActivity('select', 0, 5);
  const [source] = activitySources([
    { data: { timeline: { tracks: [{ clips: [producer] }] } } },
  ] as unknown as Parameters<typeof activitySources>[0]);
  const receipt = makeActivity('display', 0, 5, {
    record: source.record,
    field: source.field,
    empty: '未选',
    options: source.options,
  });
  const output = activityV1Schema.parse(receipt.activity).targets[0];
  expect(output.rect.y).toBeGreaterThan(0.65);
  expect(resolveControl(output, 'normal', true)).toMatchObject({ opacity: 0, strokeWidth: 0 });
  expect(
    resolveControl({ ...output, style: { normal: { opacity: 0.4, strokeWidth: 3 } } }, 'normal', true),
  ).toMatchObject({ opacity: 0.4, strokeWidth: 3 });
  expect(output.source).toEqual({ record: source.record, field: source.field, empty: '未选' });
  expect(output.options?.length).toBeGreaterThan(0);
  expect(output.options).toEqual(
    activityV1Schema.parse(producer.activity).targets[0].options?.map(({ id, label }) => ({ id, label })),
  );
});

it('converts drawn zones to timed taps with stable bindings and no silent media loss', () => {
  const source = create('inspect');
  const target = source.targets[0];
  target.hit = { type: 'ellipse' };
  target.style = { normal: { stroke: '#abcdef', strokeWidth: 2 } };
  target.hint = '点击喇叭';
  const timed = timedAreas(source, 'playing');
  if (typeof timed === 'string') throw Error(timed);
  expect(timed.record).toEqual(source.record);
  expect(timed.targets[0]).toMatchObject({ ...target, action: 'tap' });
  expect(timed.preset).toBeUndefined();
  expect(timed.timeout.resume).toBe(true);
  expect(timed.exits).toEqual(source.exits);
  target.assetId = crypto.randomUUID();
  target.media = 'image';
  expect(timedAreas(source, 'playing')).toMatch(/图片/);
  expect(timedAreas(create('select'), 'playing')).toMatch(/点击区域/);
});

it('keeps animation when moving a keyed choice at the playhead', () => {
  const rect = { x: 0.1, y: 0.2, width: 0.2, height: 0.2 };
  const keyframes = [
    { property: 'x' as const, time: 0, id: 'a', value: 0.1 },
    { property: 'x' as const, time: 2, id: 'b', value: 0.5 },
  ];
  const updated = keyedRect({ rect, keyframes }, 1, { ...rect, x: 0.4, y: 0.45 });
  expect(updated.rect).toEqual({ ...rect, y: 0.45 });
  expect(updated.keyframes).toHaveLength(3);
  expect(updated.keyframes?.slice(0, 2)).toEqual(keyframes);
  expect(updated.keyframes?.[2]).toMatchObject({ property: 'x', time: 1, value: 0.4 });
});

it('shows the correct private background for each option in both choice layouts', () => {
  const clip = makeActivity('select', 0, 6);
  const a = create('select');
  clip.activity = a;
  const target = a.targets[0];
  target.options!.forEach((o, i) => {
    o.rect = { x: 0.4 * i, y: 0.6, width: 0.3, height: 0.1 };
    o.backgroundImageAssetId = 'img-' + i;
  });
  for (const layout of ['text', 'objects'] as const) {
    target.layout = layout;
    const html = renderToStaticMarkup(<TargetOverlay clip={clip} projectId="editor" onChange={() => {}} />);
    for (const i of [0, 1]) expect(html).toContain('/api/projects/editor/assets/img-' + i + '/content');
  }
});
