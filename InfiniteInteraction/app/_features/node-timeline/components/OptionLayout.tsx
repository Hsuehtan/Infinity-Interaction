import React, { useState } from 'react';
import type { ActivityTarget } from '@/shared/activity';
import { targetRect } from '@/shared/temporalRuntime.mjs';
import { areaConflict, editableZones, keyedRect } from './AreaEditor';

type Action = '顶部' | '居中' | '底部' | '等宽' | '水平分布' | '间距';
export function arrangeOptions(
  target: ActivityTarget,
  ids: string[],
  action: Action,
  time: number,
  gap = 0.01,
) {
  const options = target.options ?? [];
  const positioned = options.map((o, i) => {
    const base = target.rect;
    const width = base.width / options.length;
    const rect = o.rect ?? { ...base, x: base.x + i * width, width: width * 0.96 };
    const { x, y, width: w, height } = targetRect({ ...o, rect }, time);
    return { ...o, rect, now: { x, y, width: w, height } };
  });
  const picked = positioned.filter((o) => ids.includes(o.id)).sort((a, b) => a.now.x - b.now.x);
  if (picked.length < 2) return;
  const top = Math.min(...picked.map((o) => o.now.y)),
    bottom = Math.max(...picked.map((o) => o.now.y + o.now.height));
  const left = picked[0].now.x,
    right = Math.max(...picked.map((o) => o.now.x + o.now.width));
  const total = picked.reduce((n, o) => n + o.now.width, 0);
  const space = action === '间距' ? gap : (right - left - total) / (picked.length - 1);
  let cursor = action === '间距' ? (left + right - total - space * (picked.length - 1)) / 2 : left;
  for (const { now: r } of picked) {
    if (action === '顶部') r.y = top;
    if (action === '底部') r.y = bottom - r.height;
    if (action === '居中') r.y = (top + bottom - r.height) / 2;
    if (action === '等宽') r.width = total / picked.length;
    if (['等宽', '水平分布', '间距'].includes(action)) {
      r.x = cursor;
      cursor += r.width + space;
    }
  }
  return positioned.map(({ now, ...o }) => ({ ...o, ...keyedRect(o, time, now) }));
}
export function OptionLayout({
  target,
  time,
  change,
  obstacles,
  close,
  snap,
  setSnap,
}: {
  target: ActivityTarget;
  time: number;
  change: (patch: Partial<ActivityTarget>) => boolean | undefined;
  obstacles: ActivityTarget[];
  close: () => void;
  snap: boolean;
  setSnap: (v: boolean) => void;
}) {
  const [ids, select] = useState(() => target.options!.map((o) => o.id));
  const [error, fail] = useState('');
  const apply = (action: Action, gap?: number) => {
    const options = arrangeOptions(target, ids, action, time, gap);
    if (!options) return;
    const next = { ...target, options, layout: 'objects' as const };
    const zones = editableZones([next]).map((t) => ({ ...t, rect: targetRect(t, time) }));
    const others = obstacles.filter((t) => t.id !== target.id && !t.id.startsWith(target.id + ':'));
    if (zones.some((t) => areaConflict(t, [...zones, ...others])))
      return fail('调整后会重叠，请移动选项再试。');
    fail(change(next) ? '' : '请缩小间距，确保选项都在画面内。');
  };
  return (
    <div className="scene-arrange">
      <strong>选项排布 · 已选 {ids.length} 项</strong>
      <div>
        {target.options!.map((o) => (
          <button
            key={o.id}
            aria-pressed={ids.includes(o.id)}
            onClick={() => select(ids.includes(o.id) ? ids.filter((i) => i !== o.id) : [...ids, o.id])}
          >
            {o.label}
          </button>
        ))}
      </div>
      水平对齐
      <div>
        {(['顶部', '居中', '底部'] as const).map((x) => (
          <button key={x} disabled={ids.length < 2} onClick={() => apply(x)}>
            {x}
          </button>
        ))}
      </div>
      <div>
        {(['等宽', '水平分布'] as const).map((x) => (
          <button key={x} disabled={ids.length < 2} onClick={() => apply(x)}>
            {x}
          </button>
        ))}
      </div>
      <label>
        选项间距（画幅 %）
        <input
          type="number"
          min={0}
          max={100}
          step={0.1}
          disabled={ids.length < 2}
          placeholder="输入后按回车"
          onKeyDown={(e) => {
            if (e.key === 'Enter') e.currentTarget.blur();
          }}
          onBlur={(e) => {
            if (e.target.value && e.target.validity.valid) apply('间距', e.target.valueAsNumber / 100);
          }}
        />
      </label>
      <label>
        <input type="checkbox" checked={snap} onChange={(e) => setSnap(e.target.checked)} />{' '}
        拖动时吸附到画面中线
      </label>
      {error && <p role="alert">{error}</p>}
      <button type="button" onClick={close}>
        完成排布
      </button>
    </div>
  );
}
