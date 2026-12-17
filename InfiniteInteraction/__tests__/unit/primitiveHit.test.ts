import { it, expect, vi } from 'vitest';
import { hitClipPath, hitConflict, hitContains, validPolygon } from '../../shared/hit.mjs';
import {
  activityCapabilities,
  activityV1Schema,
  type ActivityV1,
  type ActivityTarget,
} from '../../shared/activity';
import { withPrimitiveSupport } from '../../shared/activity-client';
const points = [
  [0, 0],
  [1, 0],
  [1, 0.25],
  [0.35, 0.25],
  [0.35, 1],
  [0, 1],
].map(([x, y]) => ({ x, y }));
const rect = { x: 0.1, y: 0.1, width: 0.8, height: 0.8 };
const arm: ActivityTarget = {
  kind: 'inspect',
  name: '封签',
  id: 'a',
  feedback: '封签完好',
  rect,
  hit: { type: 'polygon', points },
};
const circle: ActivityTarget = {
  ...arm,
  id: 'b',
  name: '唱片',
  rect: { x: 0.42, y: 0.42, width: 0.4, height: 0.4 },
  hit: { type: 'ellipse' },
};
const pair: ActivityV1 = {
  version: 1,
  completion: 'auto',
  minimum: 2,
  targets: [arm, circle],
  record: 'album',
  exits: [{ id: 'next', name: '继续', resume: true }],
};
it('keeps the concavity empty and includes the boundary in translated scene space', () => {
  expect(hitContains(arm, { x: 0.38, y: 0.7 })).toBe(true);
  expect(hitContains(arm, { x: 0.4, y: 0.7 })).toBe(false);
  expect(hitContains(arm, { x: 0.62, y: 0.62 })).toBe(false);
  expect(hitContains(arm, { x: 0.09, y: 0.1 })).toBe(false);
  expect(hitContains(circle, { x: 0.42, y: 0.42 })).toBe(false);
  expect(hitContains(circle, { x: 0.42, y: 0.62 })).toBe(true);
  expect(hitContains({ ...circle, disabled: true }, { x: 0.62, y: 0.62 })).toBe(false);
  expect(hitClipPath(arm.hit)).toContain('35% 25%');
});
it('rejects self-intersections even with nonzero signed area, repeated points and backtracking', () => {
  expect(validPolygon(points)).toBe(true);
  for (const pts of [
    [
      [0, 0],
      [1, 1],
      [0.5, 0],
      [0, 1],
    ],
    [
      [0, 0],
      [0.2, 0.2],
      [1, 1],
    ],
    [
      [0, 0],
      [1, 0],
      [0.25, 0],
      [1, 1],
    ],
    [
      [0, 0],
      [0, 0],
      [1, 1],
    ],
    [
      [0, 0],
      [0, 1],
      [1.1, 1],
    ],
  ])
    expect(validPolygon(pts.map(([x, y]) => ({ x, y })))).toBe(false);
});
it('tests actual area rather than overlapping outer boxes for every shape pair', () => {
  for (const hit of [{ type: 'rect' as const }, arm.hit, circle.hit]) {
    const other = { ...circle, hit };
    expect(hitConflict(arm, other)).toBe(false);
    expect(hitConflict(other, arm)).toBe(false);
    expect(hitConflict(arm, { ...other, rect: { ...other.rect, x: 0.25 } })).toBe(true);
    expect(hitConflict(other, other)).toBe(true);
  }
  const disk = { ...circle, rect: { x: 0, y: 0, width: 0.5, height: 0.5 } };
  expect(hitConflict(disk, { ...disk, rect: { ...disk.rect, x: 0.4, y: 0.4 } })).toBe(false);
  expect(hitConflict(disk, { ...disk, rect: { ...disk.rect, x: 0.3, y: 0.3 } })).toBe(true);
  expect(hitConflict(disk, { ...disk, rect: { ...disk.rect, x: 0.3, y: 0.4 } })).toBe(false);
});
it('accepts compositions without a preset, rejects unusable or overlapping shapes and validates styles', () => {
  expect(activityV1Schema.parse(pair)).toEqual(pair);
  for (const patch of [
    { rect },
    { style: { normal: { opacity: 2 } } },
    { hit: { type: 'polygon', points: [] } },
    { disabled: true },
    { style: { hover: { fill: 'url()' } } },
  ]) {
    expect(
      activityV1Schema.safeParse({ ...pair, targets: [arm, { ...circle, ...patch }] }).success,
    ).toBe(false);
  }
});
it('never drops the contour when negotiating with older servers', async () => {
  const run = vi.fn(async () => true);
  for (const primitives of [
    undefined,
    { ...activityCapabilities.primitives, shapes: ['rect'] },
    { ...activityCapabilities.primitives, maxPoints: 4 },
  ]) {
    const result = await withPrimitiveSupport(
      async () => ({ capabilities: { activities: { ...activityCapabilities, primitives } } }),
      pair,
      run,
    );
    expect(result.ok).toBe(false);
  }
  expect(run).not.toHaveBeenCalled();
  expect(
    (
      await withPrimitiveSupport(
        async () => ({ capabilities: { activities: activityCapabilities } }),
        pair,
        run,
      )
    ).ok,
  ).toBe(true);
});
it('checks the drop destination against the object and adjacent active targets', () => {
  const place = {
    id: 'stamp',
    kind: 'place',
    name: '贴纸',
    feedback: '',
    max: 1,
    rect: { x: 0.1, y: 0.1, width: 0.2, height: 0.2 },
    drop: circle.rect,
  };
  const check = (drop: typeof rect) =>
    activityV1Schema.safeParse({ ...pair, targets: [{ ...place, drop }, circle] }).success;
  expect(check(place.rect)).toBe(false);
  expect(check(circle.rect)).toBe(false);
  expect(check({ ...place.rect, x: 0.5 })).toBe(true);
});
it('negotiates spatial choices and confirmation states even when parent is a rectangle', async () => {
  const choice: ActivityV1 = {
    ...pair,
    completion: 'submit',
    minimum: 1,
    submitStyle: { pressed: { fill: '#113355' } },
    targets: [
      {
        id: 'bowl',
        kind: 'select',
        name: '餐具',
        feedback: '',
        rect,
        options: [{ id: 'small', label: '小', rect: circle.rect, hit: circle.hit }],
      },
    ],
  };
  const run = vi.fn();
  for (const overrides of [{ shapes: ['rect'] }, { states: ['normal'] }]) {
    const result = await withPrimitiveSupport(
      async () => ({
        capabilities: {
          activities: {
            ...activityCapabilities,
            primitives: { ...activityCapabilities.primitives, ...overrides },
          },
        },
      }),
      choice,
      run,
    );
    expect(result.ok).toBe(false);
  }
  expect(run).not.toHaveBeenCalled();
});
