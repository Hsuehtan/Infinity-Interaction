import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { readFileSync } from 'node:fs';
import { it, expect } from 'vitest';
import { activityV1Schema, type ActivityTarget } from '../../shared/activity';
import {
  maintainSequence,
  initialCondition,
} from '../../app/_features/node-timeline/components/ActivityEditor';
import { SkinTools, editableZones } from '../../app/_features/node-timeline/components/AreaEditor';

const target: ActivityTarget = {
  id: 'item',
  kind: 'number',
  name: '里程',
  rect: { x: 0, y: 0, width: 1, height: 1 },
  feedback: '',
};
it('keeps the post office order independent of canvas order and presentation', () => {
  const snapshot = JSON.parse(
    readFileSync(
      '../tasks/requirements/REQ-027-interactive-clips/evidence/v2/letter/snapshot.json',
      'utf8',
    ),
  );
  const { sequence, targets } = activityV1Schema.parse(
    snapshot.graph.nodes
      .flatMap((node: any) => node.data.timeline.tracks.flatMap((tr: any) => tr.clips))
      .find((c: any) => c.activity?.sequence)?.activity,
  );
  expect(targets.map((t) => t.id)).toEqual(['boat', 'sun', 'tower']);
  expect(
    maintainSequence(
      sequence,
      targets.map((t) => ({ ...t, name: '新名称', style: { normal: { opacity: 0.2 } } })),
    ),
  ).toEqual(['sun', 'boat', 'tower']);
  expect(maintainSequence(sequence, [...targets.slice(0, 2), { ...targets[0], id: 'moon' }])).toEqual([
    'sun',
    'boat',
    'moon',
  ]);
});
it('initializes guarded numeric routes from allowed values or legal bounds', () => {
  expect(initialCondition({ ...target, min: 20 })).toBe(20);
  expect(initialCondition({ ...target, max: -5 })).toBe(-5);
  expect(initialCondition({ ...target, accept: ['0.10'] })).toBe(0.1);
  expect(
    initialCondition({
      ...target,
      kind: 'place',
      requiredCount: 3,
      max: 4,
      options: [{ id: '1', label: '第一次' }],
    }),
  ).toBe(3);
});
it('removes irrelevant appearance states and dimensions', () => {
  const html = (t: ActivityTarget) =>
    renderToStaticMarkup(
      <SkinTools t={t} change={() => {}} ui={{ selected: { id: t.id }, select: () => {} }} />,
    );
  expect(html({ ...target, kind: 'display' })).not.toContain('预览状态');
  expect(html(target)).not.toContain('按下');
  expect(html({ ...target, kind: 'inspect', hit: { type: 'ellipse' } })).not.toContain('圆角');
});

it('preserves spatial shapes while making the text group the only active area', () => {
  const options = [
    {
      id: 'a',
      label: '甲',
      rect: { x: 0, y: 0, width: 0.5, height: 0.5 },
      hit: { type: 'ellipse' as const },
    },
    { id: 'b', label: '乙', rect: { x: 0.5, y: 0, width: 0.5, height: 0.5 } },
  ];
  const select: ActivityTarget = { ...target, kind: 'select', layout: 'text', options };
  const config = activityV1Schema.parse({
    version: 1,
    record: 'choices',
    targets: [select],
    exits: [{ id: 'next', name: '下一幕', resume: true }],
  });
  expect(editableZones(config.targets)).toEqual([select]);
  const restored = editableZones([{ ...config.targets[0], layout: 'objects' }]);
  expect(restored).toHaveLength(2);
  expect(restored[0].hit).toEqual(options[0].hit);
});
