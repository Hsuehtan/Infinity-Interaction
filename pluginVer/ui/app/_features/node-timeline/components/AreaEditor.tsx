import { useProjectSessionStore } from '@/app/_features/project-session/store';
'use client';

import { targetRect } from '@/shared/temporalRuntime.mjs';
import {createPortal} from 'react-dom';
import React, { useState, useRef } from 'react';
import { Button } from '@/app/_components/ui/button';
import { Input, Select } from '@/app/_components/ui/input';
import { Switch } from '@/app/_components/ui/tabs';
import { ControlSurface, optionControl, resolveControl } from '@/app/_components/player/ActivityControl';
import { validPolygon, hitClipPath, hitConflict, type Hit } from '@/shared/hit.mjs';
import type { ActivityTarget } from '@/shared/activity';
import type { OverlayRect, TimelineInteractionClip } from '@/app/_types';

type Point = { x: number; y: number };
type Layer = keyof NonNullable<ActivityTarget['style']>;
type Selection = {
  id: string;
  state?: Layer;
  option?: string;
  draw?: Hit['type'];
  points?: Point[];
  future?: Point[];
  message?: string;
};
export type AreaUi = {
  selected: Selection;
  select: (selection: Selection, clip?: string | null) => void;
  dock?: HTMLDivElement | null;
  snap?:boolean;
  arrange?:string;
  setArrange?:(id?:string)=>void;
  setSnap?:(v:boolean)=>void;
  inactive?: boolean;
  obstacles?: ActivityTarget[];
};
export function useAreas(clipId: string | null): AreaUi {
  const [snap,setSnap]=useState(true);
  const [arrange,setArrange]=useState<string>();
  const [item, set] = useState<{ clip: string | null; selection: Selection }>();
  return {
    snap,setSnap,arrange:item?.clip===clipId?arrange:undefined,setArrange,
    selected: item?.clip === clipId ? item.selection : { id: '' },
    select: (selection, clip = clipId) => {
      if (clip !== item?.clip || selection.id.split(':')[0] !== item?.selection.id.split(':')[0]) setArrange(undefined);
      set({ clip, selection });
    },
  };
}
const local = (r: OverlayRect, p: Point) => ({ x: r.x + p.x * r.width, y: r.y + p.y * r.height });
const clamp = (x: number) => Math.min(1, Math.max(0, x));
const contained = (p: Point) => p.x >= 0 && p.y >= 0 && p.x <= 1 && p.y <= 1;
export function fromPoints(
  points: Point[],
  type: Hit['type'] = 'polygon',
): Pick<ActivityTarget, 'hit' | 'rect'> | string {
  if (points.some((p) => !contained(p))) return '超出画面，请在画幅内调整。';
  if (type === 'polygon' && !validPolygon(points))
    return '请选择 3–64 个不同的点，不能自交、折回或共线成零面积。';
  const xs = points.map((p) => p.x),
    ys = points.map((p) => p.y),
    x = Math.min(...xs),
    y = Math.min(...ys);
  const width = Math.max(...xs) - x,
    height = Math.max(...ys) - y;
  if (!(width > 0 && height > 0)) return '请拖出有宽度和高度的区域。';
  return {
    rect: { x, y, width, height },
    hit:
      type === 'polygon'
        ? {
            type,
            points: points.map((p) => ({ x: clamp((p.x - x) / width), y: clamp((p.y - y) / height) })),
          }
        : { type },
  };
}
const pointsOf = (t: ActivityTarget) =>
  t.hit?.type === 'polygon' ? t.hit.points.map((p) => local(t.rect, p)) : [];
const pointString = (points: Point[]) => points.map((p) => p.x + ',' + p.y).join(' ');
const localAsset = (id?: string) => useProjectSessionStore.getState().assets.find(a => a.id === id)?.path || undefined;
const imageStyle = (_projectId?: string | null, id?: string) => {
  const src = localAsset(id);
  return src ? {backgroundImage: 'url("' + src + '")', backgroundSize:'cover'} : undefined;
};
const position = (r: OverlayRect) => ({
  top: r.y * 100 + '%',
  left: r.x * 100 + '%',
  width: r.width * 100 + '%',
  height: r.height * 100 + '%',
});
const states = {
  normal: '常态',
  hover: '悬停',
  pressed: '按下',
  done: '已操作 / 选中',
  disabled: '禁用',
  focus: '焦点',
};
export function editableZones(targets: ActivityTarget[]): ActivityTarget[] {
  return targets.flatMap((t) =>
    t.kind === 'place' && t.drop
      ? [
          t,
          {
            ...t,
            id: t.id + ':drop',
            rect: t.drop,
            name: t.name + ' · 落区',
            label: '放到这里',
            drop: undefined,
            options: undefined,
          },
        ]
      : t.kind === 'select' && t.layout !== 'text' && t.options?.every((o) => o.rect)
        ? t.options.map((o) => ({
            ...optionControl(t, o),
            disabled: o.disabled || t.disabled,
            backgroundImageAssetId: o.backgroundImageAssetId,
            keyframes: o.keyframes,
            id: t.id + ':' + o.id,
            rect: o.rect!,
            hit: o.hit,
            name: o.label,
            label: o.label,
            options: undefined,
          }))
        : [t],
  );
}
export function peerZones(clips: TimelineInteractionClip[], id: string): ActivityTarget[] {
  return clips.flatMap((c) =>
    c.id !== id && c.activity?.version === 1
      ? editableZones(c.activity.targets)
          .filter((t) => !t.disabled)
          .map((t) => ({
            ...t,
            id: c.id + '/' + t.id,
            name: c.authorAlias || t.name,
            when: undefined,
          }))
      : [],
  );
}

// Only relocate freshly inserted defaults. Never silently move authored regions on existing tracks.
export function placeNewAction(clip: TimelineInteractionClip, peers: TimelineInteractionClip[]) {
  const a = clip.activity;
  if (a?.version !== 1 || a.targets.length !== 1) return clip;
  const occupied = peerZones(peers, clip.id);
  if (!occupied.length) return clip;
  const first = a.targets[0];
  const free = (r: OverlayRect) =>
    !occupied.some(
      (t) =>
        r.x < t.rect.x + t.rect.width + 0.01 &&
        r.x + r.width + 0.01 > t.rect.x &&
        r.y < t.rect.y + t.rect.height + 0.01 &&
        r.y + r.height + 0.01 > t.rect.y,
    );
  function place(r: OverlayRect) {
    if (free(r)) return r;
    for (const scale of [1, 0.85, 0.67, 0.5]) {
      const width = r.width * scale,
        height = r.height * scale;
      for (let y = 0.05; y + height <= 0.96; y += 0.05) {
        for (let x = 0.05; x + width <= 0.96; x += 0.05) {
          const rect = { x: Number(x.toFixed(2)), y: Number(y.toFixed(2)), width, height };
          if (free(rect)) return rect;
        }
      }
    }
    return r;
  }
  const item = { ...first, rect: place(first.rect) };
  occupied.push(item);
  if (first.drop) item.drop = place(first.drop);
  return { ...clip, activity: { ...a, targets: [item] } };
}

const isOption = (t: ActivityTarget) => t.kind === 'select' && t.id.includes(':');
export function areaConflict(t: ActivityTarget, targets: ActivityTarget[]) {
  return (
    !t.disabled &&
    t.kind !== 'display' &&
    targets.find(
      (other) =>
        !other.disabled &&
        !('priority' in t && 'priority' in other && (t.priority ?? 0) !== (other.priority ?? 0)) &&
        other.id !== t.id &&
        other.kind !== 'display' &&
        !(other.when && t.when && other.when.field === t.when.field && other.when.equals !== t.when.equals) &&
        hitConflict(t, other),
    )
  );
}

type Update = (data: Partial<ActivityTarget>) => void;
function submitShape(
  ui: AreaUi,
  t: ActivityTarget,
  targets: ActivityTarget[],
  data: ReturnType<typeof fromPoints>,
  change: Update,
) {
  const error = (message: string) => ui.select({ ...ui.selected, id: t.id, message });
  if (typeof data === 'string') return error(data);
  const conflict = areaConflict({ ...t, ...data }, targets);
  if (conflict) return error('与「' + conflict.name + '」重叠，请调整范围。');
  ui.select({ id: t.id, state: ui.selected.state, option: ui.selected.option });
  change(data);
}
export function AreaTools({
  ui,
  t,
  targets,
  change,
}: {
  ui: AreaUi;
  t: ActivityTarget;
  targets: ActivityTarget[];
  change: Update;
}) {
  const active = ui.selected.id === t.id;
  const s: Selection = active ? ui.selected : { id: t.id };
  const { points = [], future = [], draw, state = 'normal' } = s;
  const start = (type: Hit['type']) => ui.select({ id: t.id, draw: type, state });
  const hit = t.hit?.type ?? 'rect';
  const shape = ['step', 'inspect', 'mark'].includes(t.kind) || isOption(t);
  const conflict = areaConflict(t, targets);
  return (
    <>
      {shape && (
        <>
          <label>
            命中形状
            <Select
              value={draw ?? hit}
              onChange={(e) => {
                const type = e.target.value as Hit['type'];
                if (type === 'polygon') start(type);
                else submitShape(ui, t, targets, { hit: { type }, rect: t.rect }, change);
              }}
            >
              <option value="rect">矩形</option>
              <option value="ellipse">椭圆</option>
              <option value="polygon">自由圈选</option>
            </Select>
          </label>
          <div className="ic-tool-row">
            {!draw ? (
              <Button type="button" size="sm" onClick={() => start(hit)}>
                重画区域
              </Button>
            ) : (
              <>
                {draw === 'polygon' && (
                  <>
                    <Button
                      size="sm"
                      type="button"
                      onClick={() => submitShape(ui, t, targets, fromPoints(points), change)}
                    >
                      完成圈选
                    </Button>
                    <Button
                      size="sm"
                      type="button"
                      disabled={!points.length}
                      onClick={() =>
                        ui.select({
                          ...s,
                          message: '',
                          points: points.slice(0, -1),
                          future: [points[points.length - 1], ...future],
                        })
                      }
                    >
                      撤销点
                    </Button>
                    <Button
                      size="sm"
                      type="button"
                      disabled={!future.length}
                      onClick={() =>
                        ui.select({
                          ...s,
                          message: '',
                          points: [...points, future[0]],
                          future: future.slice(1),
                        })
                      }
                    >
                      恢复点
                    </Button>
                  </>
                )}
                <Button size="sm" type="button" onClick={() => ui.select({ id: t.id, state })}>
                  取消绘制
                </Button>
              </>
            )}
          </div>
          <p className="ic-note">
            {draw === 'polygon'
              ? '在画面逐点圈出轮廓，至少 3 点。已选 ' + points.length + ' / 64。'
              : draw
                ? '在画面按住并拖出范围。'
                : hit === 'polygon'
                  ? '拖动顶点，点边中间的圆点增加顶点。聚焦顶点后按方向键微调或按删除键移除。'
                  : '拖动轮廓移动，拖右下角缩放。重画可直接在画面圈选。'}
          </p>
        </>
      )}
      {s.message && <p role="alert">{s.message}</p>}
      {conflict && <p role="alert">与「{conflict.name}」重叠，请调整范围。</p>}
    </>
  );
}
export function SkinTools({
  t,
  ui,
  change,
  expanded,
}: {
  expanded?: boolean;
  t: ActivityTarget;
  ui: AreaUi;
  change: Update;
}) {
  const active = ui.selected.id === t.id;
  const available = Object.entries(states).filter(
    ([key]) =>
      key === 'normal' ||
      (t.kind !== 'display' &&
        (!(t.kind === 'text' || t.kind === 'number') || key !== 'pressed') &&
        (t.id !== '_submit' || !['done', 'disabled'].includes(key))),
  );
  const state =
    active && available.some(([key]) => key === ui.selected.state)
      ? (ui.selected.state ?? 'normal')
      : 'normal';
  const skin = t.style?.[state] ?? {};
  const resolved = resolveControl(t, state);
  const patch = (v: typeof skin) => change({ style: { ...t.style, [state]: { ...skin, ...v } } });
  const silent = t.kind === 'inspect' || t.kind === 'step';
  return (
    <details
      className="ic-skin"
      open={expanded}
      onToggle={(e) => {
        if (e.currentTarget.open && !active) ui.select({ id: t.id });
      }}
    >
      <summary>{t.kind === 'display' ? '外观' : '外观与状态'}</summary>
      {(silent || t.kind === 'select' || t.kind === 'mark') && (
        <label>
          快速外观
          <Select
            value=""
            onChange={(e) => {
              const style = e.target.value;
              if (!style) return;
              const normal =
                style === 'silent'
                  ? { opacity: 0, strokeWidth: 0, showLabel: false }
                  : style === 'hint'
                    ? {
                        fill: '#ffffff',
                        opacity: 0.12,
                        stroke: '#ffffff',
                        strokeWidth: 1,
                        showLabel: false,
                      }
                    : {
                        fill: '#182d40',
                        opacity: 0.88,
                        color: '#ffffff',
                        showLabel: true,
                        strokeWidth: 1,
                      };
              change({ style: { ...t.style, normal: { ...t.style?.normal, ...normal } } });
              ui.select({ id: t.id, state: 'normal' });
            }}
          >
            <option value="">自定义</option>
            {(silent || t.kind === 'mark' || (t.layout !== 'text' && t.options?.some((o) => o.rect))) && (
              <>
                <option value="silent">透明热区</option>
                <option value="hint">轻量提示</option>
              </>
            )}
            <option value="button">文字按钮</option>
          </Select>
        </label>
      )}
      {available.length > 1 && (
        <label>
          预览状态
          <Select value={state} onChange={(e) => ui.select({ id: t.id, state: e.target.value as Layer })}>
            {available.map(([key, label]) => (
              <option key={key} value={key}>
                {label}
              </option>
            ))}
          </Select>
        </label>
      )}
      <div className="ic-skin-preview" aria-label="控件外观预览">
        <ControlSurface target={t} state={state} label={t.label ?? t.options?.[0]?.label ?? t.name} />
      </div>
      {t.id !== '_submit' && (
        <label className="ic-row">
          显示文字
          <Switch
            checked={resolved.showLabel ?? !silent}
            onCheckedChange={(showLabel) => patch({ showLabel })}
          />
        </label>
      )}
      {silent && (
        <label>
          可见文字
          <Input
            key={t.label}
            defaultValue={t.label ?? ''}
            placeholder={t.name}
            maxLength={120}
            onBlur={(e) => {
              const label = e.target.value.trim() || undefined;
              if (t.label !== label) change({ label });
            }}
          />
        </label>
      )}
      <div className="ic-pair">
        {(
          [
            ['fill', '填充色', '#203649'],
            ['stroke', '描边色', '#ffffff'],
            ['color', '文字色', '#ffffff'],
          ] as const
        ).map(([field, label, base]) => (
          <label key={field}>
            {label}
            <input
              type="color"
              key={state + (resolved[field] ?? base)}
              defaultValue={resolved[field] ?? base}
              onChange={(e) => {
                if (e.target.value !== resolved[field]) patch({ [field]: e.target.value });
              }}
            />
          </label>
        ))}
        {(
          [
            ['opacity', '填充不透明度 %', 0, 100, silent ? 0 : 90],
            ['strokeWidth', '描边宽度', 0, 12, 0],
            ['fontSize', '字号', 10, 96, 16],
            ['radius', '圆角', 0, 100, 8],
          ] as const
        ).map(([field, label, min, max, base]) => {
          if (
            field === 'radius' &&
            ((t.hit && t.hit.type !== 'rect') ||
              (t.layout !== 'text' && t.options?.some((o) => o.hit && o.hit.type !== 'rect')))
          )
            return null;
          const value =
            resolved[field] === undefined
              ? base
              : field === 'opacity'
                ? Math.round(resolved[field] * 100)
                : resolved[field];
          return (
            <label key={field}>
              {label}
              <Input
                key={state + value}
                type="number"
                min={min}
                max={max}
                defaultValue={value}
                onBlur={(e) => {
                  if (!e.target.checkValidity() || !e.target.value) e.target.value = String(value);
                  else if (e.target.valueAsNumber !== value)
                    patch({ [field]: e.target.valueAsNumber / (field === 'opacity' ? 100 : 1) });
                }}
              />
            </label>
          );
        })}
      </div>
      <Button
        size="sm"
        type="button"
        onClick={() => {
          const style = { ...t.style };
          delete style[state];
          change({ style: Object.keys(style).length ? style : undefined });
        }}
      >
        恢复当前状态
      </Button>
      <Button size="sm" type="button" onClick={() => change({ style: undefined })}>
        恢复默认外观
      </Button>
    </details>
  );
}
type Handle = 'move' | 'resize' | 'draw' | number;
type Drag = { pointer: number; handle: Handle; start: Point; target: ActivityTarget };
function frame(start: Point, end: Point) {
  return {
    x: Math.min(start.x, end.x),
    y: Math.min(start.y, end.y),
    width: Math.abs(start.x - end.x),
    height: Math.abs(start.y - end.y),
  };
}
function transformed({ handle, start, target: t }: Drag, p: Point,snap=false) {
  const r = t.rect,
    dx = p.x - start.x,
    dy = p.y - start.y;
  if (handle === 'draw') return { rect: frame(start, p) };
  if (typeof handle === 'number') {
    const points = pointsOf(t);
    points[handle] = { x: points[handle].x + dx, y: points[handle].y + dy };
    const shape = fromPoints(points);
    return typeof shape === 'string' ? { error: shape, points } : shape;
  }
  const rect =
    handle === 'move'
      ? { ...r, x: r.x + dx, y: r.y + dy }
      : { ...r, width: r.width + dx, height: r.height + dy };
  if(snap&&handle==='move'&&isOption(t)){
    if(Math.abs(rect.x+rect.width/2-.5)<.009)rect.x=(1-rect.width)/2;
    if(Math.abs(rect.y+rect.height/2-.5)<.009)rect.y=(1-rect.height)/2;
  }
  return rect.width > 0 &&
    rect.height > 0 &&
    contained(rect) &&
    contained({ x: rect.x + rect.width, y: rect.y + rect.height })
    ? { rect }
    : { error: '移动或缩放超出画面，请重新调整。' };
}
function Outline({ t }: { t: Pick<ActivityTarget, 'rect' | 'hit'> }) {
  const r = t.rect;
  if (t.hit?.type === 'polygon')
    return <polygon points={pointString(t.hit.points.map((p) => local(r, p)))} />;
  if (t.hit?.type === 'ellipse')
    return <ellipse cx={r.x + r.width / 2} cy={r.y + r.height / 2} rx={r.width / 2} ry={r.height / 2} />;
  return <rect {...r} />;
}
export function keyedRect(item: Pick<ActivityTarget, 'keyframes' | 'rect'>, time: number, rect: OverlayRect) {
  const keys = item.keyframes;
  if (!keys?.length) return { rect };
  const now = targetRect(item, time);
  const base = { ...item.rect };
  const next = keys.slice();
  for (const property of ['x', 'y', 'width', 'height'] as const) {
    if (rect[property] === now[property]) continue;
    if (!keys.some((f) => f.property === property)) {
      base[property] = rect[property];
      continue;
    }
    const i = keys.findIndex((f) => f.property === property && Math.abs(f.time - time) < 1e-6);
    if (i >= 0) next[i] = { ...keys[i], value: rect[property] };
    else
      next.push({ id: crypto.randomUUID(), property, time, value: rect[property], interpolation: 'linear' });
  }
  return { rect: base, keyframes: next };
}
export function AreaOverlay({
  localTime = 0,
  projectId,
  toolbar,
  items,
  ui,
  save,
}: {
  projectId?: string | null;
  toolbar?: boolean;
  localTime?: number;
  items: ActivityTarget[];
  ui: AreaUi;
  save: (items: ActivityTarget[]) => void;
}) {
  const frameRef = useRef<HTMLDivElement>(null);
  const drag = useRef<Drag | null>(null);
  const [pointer, move] = useState<Point>();
  const targets = editableZones(items).map((t) => {
    if (!t.keyframes?.length) return t;
    const { x, y, width, height } = targetRect(t, localTime);
    return { ...t, rect: { x, y, width, height } };
  });
  const occupied = ui.obstacles ? [...targets, ...ui.obstacles] : targets;
  const selected =
    targets.find((t) => t.id === ui.selected.id) ??
    targets.find((t) => t.id.startsWith(ui.selected.id + ':')) ??
    targets[0];
  const { draw, points = [] } = ui.selected.id === selected.id ? ui.selected : {};
  const state = ui.selected.state ?? 'normal';
  const pos = (e: React.PointerEvent) => {
    const b = frameRef.current!.getBoundingClientRect();
    return { x: (e.clientX - b.left) / b.width, y: (e.clientY - b.top) / b.height };
  };
  const cancel = () => {
    drag.current = null;
    move(undefined);
  };
  const edit = (t: ActivityTarget, data: ReturnType<typeof fromPoints>) =>
    submitShape(ui, t, occupied, data, (patch) => {
      const [id, option] = t.id.split(':');
      save(
        items.map((o) =>
          o.id !== id
            ? o
            : option && o.kind === 'place'
              ? { ...o, drop: patch.rect }
              : option
                ? {
                    ...o,
                    options: o.options?.map((v) =>
                      v.id === option
                        ? {
                            ...v,
                            ...patch,
                            ...(patch.rect && v.rect
                              ? keyedRect({ ...v, rect: v.rect }, localTime, patch.rect)
                              : {}),
                          }
                        : v,
                    ),
                  }
                : { ...o, ...patch, ...(patch.rect ? keyedRect(o, localTime, patch.rect) : {}) },
        ),
      );
    });
  const fail = (message: string) => ui.select({ ...ui.selected, id: selected.id, message });
  const down = (e: React.PointerEvent, t: ActivityTarget, handle: Handle) => {
    if (!e.isPrimary || e.button !== 0 || drag.current) return;
    e.stopPropagation();
    const option = (e.target as Element).closest<HTMLElement>('[data-canvas-option]')?.dataset.canvasOption;
    if (!draw && (t.id !== ui.selected.id || ui.selected.message || option !== ui.selected.option))
      ui.select({ id: t.id, option });
    const start = pos(e);
    if (draw === 'polygon') {
      if (points.length >= 64) return fail('最多 64 个点，请先完成圈选。');
      if (!contained(start)) return fail('请在画幅内选点。');
      ui.select({ ...ui.selected, points: [...points, start], future: [], message: '' });
      return;
    }
    frameRef.current!.setPointerCapture(e.pointerId);
    drag.current = { target: t, pointer: e.pointerId, start, handle };
    move(start);
  };
  const up = (e: React.PointerEvent) => {
    const d = drag.current;
    if (!d || d.pointer !== e.pointerId) return;
    const p = pos(e);
    cancel();
    if (d.handle === 'draw' && draw) return edit(d.target, fromPoints([d.start, p], draw));
    if (p.x === d.start.x && p.y === d.start.y) return;
    const updated = transformed(d, p,ui.snap&&!e.altKey);
    if ('error' in updated) return fail(updated.error!);
    edit(d.target, updated);
  };
  const key = (e: React.KeyboardEvent, t: ActivityTarget, idx?: number) => {
    const points = pointsOf(t);
    if (e.key === 'Delete' || e.key === 'Backspace') {
      e.preventDefault();
      e.stopPropagation();
      if (idx !== undefined) edit(t, fromPoints(points.filter((_, i) => i !== idx)));
      return;
    }
    if (!['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'].includes(e.key)) return;
    e.preventDefault();
    e.stopPropagation();
    const by = e.shiftKey ? 0.01 : 0.001;
    const p = {
      x: e.key === 'ArrowLeft' ? -by : e.key === 'ArrowRight' ? by : 0,
      y: e.key === 'ArrowUp' ? -by : e.key === 'ArrowDown' ? by : 0,
    };
    if (idx === undefined) {
      const rect = { ...t.rect, x: t.rect.x + p.x, y: t.rect.y + p.y };
      if (!contained(rect) || !contained({ x: rect.x + rect.width, y: rect.y + rect.height }))
        return fail('选区超出画面。');
      edit(t, { rect });
    } else {
      points[idx] = { x: points[idx].x + p.x, y: points[idx].y + p.y };
      edit(t, fromPoints(points));
    }
  };
  const temp = drag.current && pointer ? transformed(drag.current, pointer,ui.snap) : undefined;
  const polygon = draw === 'polygon' ? [...points, ...(pointer ? [pointer] : [])] : null;
  return (
    <div
      ref={frameRef}
      className="ic-areas"
      style={ui.inactive ? { zIndex: 31 } : undefined}
      data-drawing={draw}
      onPointerMove={(e) => {
        if (e.isPrimary && (draw === 'polygon' || drag.current?.pointer === e.pointerId)) move(pos(e));
      }}
      onPointerUp={up}
      onPointerCancel={cancel}
      onLostPointerCapture={cancel}
      onPointerDown={(e) => draw && down(e, selected, 'draw')}
    >
      {draw && (
        <div className="ic-draw-note">
          {draw === 'polygon'
            ? '逐点圈选 · ' + points.length + ' 点'
            : '在画面拖动绘制' + (draw === 'ellipse' ? '椭圆' : '矩形')}
        </div>
      )}
      {toolbar && !draw && ui.selected.id && !pointer && (
        <CanvasTools
          localTime={localTime}
          key={selected.id + ':' + ui.selected.option}
          ui={ui}
          selected={selected}
          items={items}
          save={save}
          edit={(rect) => edit(selected, { rect })}
        />
      )}
      {targets.map((item) => {
        const active = !ui.inactive && selected.id === item.id;
        const t = active && temp && !draw && !('error' in temp) ? { ...item, ...temp } : item;
        const visibleState = t.disabled
          ? 'disabled'
          : active || t.id.split(':')[0] === ui.selected.id
            ? state
            : 'normal';
        const conflict = areaConflict(t, occupied);
        const vertices = pointsOf(t);
        const visual = targetRect(t, localTime);
        return (
          <React.Fragment key={item.id}>
            {!(active && draw) && (
              <>
                <div
                  role="button"
                  aria-label={'移动 ' + t.name}
                  tabIndex={draw ? -1 : 0}
                  className="ic-area-move"
                  style={{
                    ...position(t.rect),
                    clipPath: hitClipPath(t.hit),
                    opacity: visual.opacity,
                    transform: visual.rotation ? 'rotate(' + visual.rotation + 'deg)' : undefined,
                    ...imageStyle(projectId, t.backgroundImageAssetId),
                  }}
                  onKeyDown={(e) => key(e, t)}
                  onFocus={(e) => {
                    if (e.target === e.currentTarget && t.id !== ui.selected.id && !draw)
                      ui.select({ id: t.id });
                  }}
                  onPointerDown={(e) => down(e, item, 'move')}
                >
                  {t.kind === 'select' && t.options ? (
                    t.options?.map((o) => (
                      <span
                        key={o.id}
                        className="relative flex-1"
                        style={imageStyle(projectId, o.backgroundImageAssetId)}
                        data-canvas-option={o.id}
                        data-active={
                          active &&
                          ui.selected.id === t.id &&
                          (ui.selected.option ?? t.options?.[0]?.id) === o.id
                        }
                        tabIndex={toolbar && !draw ? 0 : -1}
                        onFocus={() => ui.select({ id: t.id, option: o.id })}
                      >
                        <ControlSurface
                          target={optionControl(t, o)}
                          state={
                            (ui.selected.option ?? t.options?.[0]?.id) === o.id ? visibleState : 'normal'
                          }
                          label={o.label}
                        />
                      </span>
                    ))
                  ) : (
                    <ControlSurface target={t} state={visibleState} />
                  )}
                  {t.kind === 'place' && t.drop && t.assetId && projectId && (
                    <img
                      className="absolute inset-0 w-full h-full object-contain pointer-events-none"
                      alt=""
                      src={localAsset(t.assetId)}
                      draggable={false}
                    />
                  )}
                </div>
                <svg
                  className="ic-path"
                  data-active={active}
                  data-invalid={!!conflict}
                  viewBox="0 0 1 1"
                  preserveAspectRatio="none"
                >
                  <Outline t={t} />
                </svg>
                {active &&
                  !draw &&
                  (vertices.length ? (
                    vertices.map((p, i) => {
                      const after = vertices[(i + 1) % vertices.length];
                      return (
                        <React.Fragment key={i}>
                          <button
                            type="button"
                            aria-label={'顶点 ' + (i + 1)}
                            className="ic-handle"
                            style={{ left: p.x * 100 + '%', top: p.y * 100 + '%' }}
                            onPointerDown={(e) => down(e, item, i)}
                            onKeyDown={(e) => key(e, item, i)}
                          />
                          {vertices.length < 64 && (
                            <button
                              type="button"
                              className="ic-handle ic-mid"
                              aria-label={'在顶点 ' + (i + 1) + ' 后插入点'}
                              style={{
                                left: (p.x + after.x) * 50 + '%',
                                top: (p.y + after.y) * 50 + '%',
                              }}
                              onClick={() => {
                                const next = vertices.slice();
                                next.splice(i + 1, 0, {
                                  x: (p.x + after.x) / 2,
                                  y: (p.y + after.y) / 2,
                                });
                                edit(item, fromPoints(next));
                              }}
                            />
                          )}
                        </React.Fragment>
                      );
                    })
                  ) : (
                    <button
                      type="button"
                      aria-label="调整区域大小"
                      className="ic-handle ic-resize"
                      style={{
                        left: (t.rect.x + t.rect.width) * 100 + '%',
                        top: (t.rect.y + t.rect.height) * 100 + '%',
                      }}
                      onPointerDown={(e) => down(e, item, 'resize')}
                    />
                  ))}
              </>
            )}
          </React.Fragment>
        );
      })}
      <svg
        viewBox="0 0 1 1"
        preserveAspectRatio="none"
        className="ic-path"
        data-active="true"
        data-invalid={!!temp && 'error' in temp}
      >
        {polygon && <polyline points={pointString(polygon)} />}
        {draw && temp && 'rect' in temp && temp.rect && (
          <Outline
            t={{ hit: draw === 'ellipse' ? { type: 'ellipse' } : { type: 'rect' }, rect: temp.rect }}
          />
        )}
        {temp && 'points' in temp && temp.points && <polygon points={pointString(temp.points)} />}
      </svg>
      {draw === 'polygon' &&
        points.map((p, i) => (
          <span key={i} className="ic-handle" style={{ left: p.x * 100 + '%', top: p.y * 100 + '%' }} />
        ))}
    </div>
  );
}

// Text choices share a single layout rectangle. Their labels and visual overrides
// belong to the stable option ID, just like independently positioned choices.
function CanvasTools({
  localTime,
  ui,
  selected,
  items,
  save,
  edit,
}: {
  localTime: number;
  ui: AreaUi;
  selected: ActivityTarget;
  items: ActivityTarget[];
  save: (targets: ActivityTarget[]) => void;
  edit: (rect: OverlayRect) => void;
}) {
  const [panel, setPanel] = useState<'skin' | 'position'>();
  const [id, part] = selected.id.split(':');
  const owner = items.find((t) => t.id === id)!;
  const option =
    owner.kind === 'select'
      ? (owner.options?.find((o) => o.id === (part ?? ui.selected.option)) ?? owner.options?.[0])
      : undefined;
  const t = option ? { ...optionControl(owner, option), id: selected.id, options: undefined } : selected;
  const state = ui.selected.state ?? 'normal';
  const style = resolveControl(t, state);
  const r = selected.rect;
  const upper = r.y + r.height / 2 > 0.5;
  const patch: Update = (data) => {
    save(
      items.map((item) => {
        if (item.id !== id) return item;
        if (!option) return { ...item, ...data };
        return { ...item, options: item.options?.map((o) => (o.id === option.id ? { ...o, ...data } : o)) };
      }),
    );
  };
  const skin = (changes: NonNullable<ActivityTarget['style']>['normal']) => {
    const current = option ? option.style : t.style;
    patch({ style: { ...current, [state]: { ...current?.[state], ...changes } } });
  };
  const changeState: AreaUi = {
    selected: ui.selected,
    select: (s) => ui.select({ ...s, option: option?.id }),
  };
  const label = option?.label ?? t.label ?? t.name;
  const editable = option || ['inspect', 'step'].includes(t.kind);
  const animated =
    !!(part && option?.rect) ||
    (['inspect', 'step'].includes(t.kind) && !('frames' in owner && owner.frames));
  const now = targetRect(selected, localTime);
  type Frame = NonNullable<ActivityTarget['keyframes']>[number];
  const keys = selected.keyframes ?? [];
  const at = (property: Frame['property']) =>
    keys.find((f) => f.property === property && Math.abs(f.time - localTime) < 1e-6);
  function setKey(property: Frame['property'], value?: number) {
    const here = at(property);
    if (here && value === undefined) {
      const keep = keys.filter((f) => f !== here);
      patch({ keyframes: keep.length ? keep : undefined });
      return;
    }
    if (!here && keys.length >= 4096)
      return ui.select({ ...ui.selected, message: '关键帧已达上限，请先删除多余的关键帧。' });
    const v = value ?? now[property] ?? (property === 'opacity' ? 1 : 0);
    patch({
      keyframes: here
        ? keys.map((f) => (f === here ? { ...f, value: v } : f))
        : [
            ...keys,
            { id: crypto.randomUUID(), time: localTime, value: v, property, interpolation: 'linear' },
          ],
    });
  }
  const diamond = (property: Frame['property'], name: string) =>
    animated && (
      <button
        type="button"
        aria-label={name + '关键帧'}
        aria-pressed={!!at(property)}
        title={(at(property) ? '移除' : '添加') + name + '关键帧'}
        onClick={(e) => {
          e.preventDefault();
          setKey(property);
        }}
      >
        {at(property) ? '◆' : '◇'}
      </button>
    );
  const tools = (
    <div
      className="ic-canvas-tools"
      role="group"
      aria-label="画布工具"
      style={{ [upper ? 'bottom' : 'top']: Math.min(55, (upper ? 1 - r.y : r.y + r.height) * 100 + 2) + '%' }}
      onPointerDown={(e) => e.stopPropagation()}
      onKeyDown={(e) => {
        e.stopPropagation();
        if (e.key === 'Escape') ui.select({ id: '' });
        if (e.key === 'Enter' && !e.nativeEvent.isComposing && e.target instanceof HTMLInputElement)
          e.target.blur();
      }}
    >
      <div className="ic-canvas-strip">
        {editable && style.showLabel && (
          <input
            aria-label="按钮文字"
            key={'label-' + label}
            maxLength={120}
            defaultValue={label}
            onBlur={(e) => {
              const next = e.currentTarget.value.trim();
              if (next && next !== label)
                patch({ label: next, ...(!option && t.name === label ? { name: next } : {}) });
              else e.currentTarget.value = label;
            }}
          />
        )}
        {style.showLabel && (
          <input
            aria-label="字号"
            title="字号"
            key={style.fontSize}
            type="number"
            min="10"
            max="96"
            defaultValue={style.fontSize}
            onBlur={(e) => {
              const n = e.currentTarget.valueAsNumber;
              if (n >= 10 && n <= 96 && n !== style.fontSize) skin({ fontSize: n });
              else e.currentTarget.value = String(style.fontSize);
            }}
          />
        )}
        <input
          aria-label="底色"
          title="底色"
          type="color"
          value={style.fill}
          onChange={(e) => skin({ fill: e.currentTarget.value, ...(!style.opacity ? { opacity: 0.9 } : {}) })}
        />
        {style.showLabel && <>
          <input type="color" title="文字颜色" aria-label="文字颜色" value={style.color} onChange={e=>skin({color:e.target.value})}/>
          <button type="button" title="加粗" aria-label="加粗" aria-pressed={(style.fontWeight??700)>=600} onClick={()=>skin({fontWeight:(style.fontWeight??700)>=600?400:700})}><b>B</b></button>
        </>}
        {(!t.hit || t.hit.type === 'rect') && (
          <select
            aria-label="外形"
            title="外形"
            value={style.radius === 0 ? 'square' : style.radius >= 100 ? 'pill' : 'round'}
            onChange={(e) =>
              skin({ radius: e.target.value === 'square' ? 0 : e.target.value === 'pill' ? 100 : 9 })
            }
          >
            <option value="square">直角</option>
            <option value="round">圆角</option>
            <option value="pill">胶囊</option>
          </select>
        )}
        <button
          type="button"
          aria-expanded={panel === 'skin'}
          onClick={() => setPanel(panel === 'skin' ? undefined : 'skin')}
        >
          {t.kind === 'display' ? '外观' : '状态'}
        </button>
        <button
          type="button"
          aria-expanded={panel === 'position'}
          onClick={() => setPanel(panel === 'position' ? undefined : 'position')}
        >
          位置
        </button>
        {option&&ui.setArrange&&<button type="button" aria-pressed={ui.arrange===id} onClick={()=>ui.setArrange?.(ui.arrange===id?undefined:id)}>对齐选项</button>}
        <button type="button" aria-label="关闭画布工具" onClick={() => ui.select({ id: '' })}>
          ×
        </button>
      </div>
      {panel === 'skin' && (
        <div className="ic-editor">
          <SkinTools expanded ui={changeState} t={t} change={patch} />
        </div>
      )}
      {panel === 'position' && (
        <div className="ic-canvas-pos">
          {animated && <small>片段内 {localTime.toFixed(2)} 秒 · ◇ 添加关键帧，◆ 移除</small>}
          {selected.options && selected.kind === 'select' && <small>文字选项整体位置</small>}
          {(
            [
              ['x', '左'],
              ['y', '上'],
              ['width', '宽'],
              ['height', '高'],
            ] as const
          ).map(([field, name]) => (
            <label key={field}>
              {name} % {diamond(field, name)}
              <input
                type="number"
                step="0.1"
                min="0"
                max="100"
                key={r[field]}
                defaultValue={+(r[field] * 100).toFixed(4)}
                onBlur={(e) => {
                  const value = e.currentTarget.valueAsNumber / 100;
                  e.currentTarget.value = String(+(r[field] * 100).toFixed(4));
                  const next = { ...r, [field]: value };
                  if (
                    !contained(next) ||
                    next.width <= 0 ||
                    next.height <= 0 ||
                    !contained({ x: next.x + next.width, y: next.y + next.height })
                  )
                    ui.select({ ...ui.selected, message: '请在画幅内设置位置和尺寸。' });
                  else if (Math.abs(value - r[field]) > 1e-7) edit(next);
                }}
              />
            </label>
          ))}
          {animated &&
            (['rotation', 'opacity'] as const).map((field) => {
              const rotation = field === 'rotation';
              const name = rotation ? '旋转' : '透明度';
              const factor = rotation ? 1 : 100;
              const value = +(factor * (now[field] ?? (rotation ? 0 : 1))).toFixed(2);
              const min = rotation ? -360 : 0,
                max = rotation ? 360 : 100;
              return (
                <label key={field}>
                  {name} {rotation ? '°' : '%'} {diamond(field, name)}
                  <input
                    aria-label={name}
                    type="number"
                    step="0.1"
                    min={min}
                    max={max}
                    key={value}
                    defaultValue={value}
                    onBlur={(e) => {
                      const v = e.currentTarget.valueAsNumber;
                      e.currentTarget.value = String(value);
                      if (Number.isFinite(v) && v !== value && v >= min && v <= max)
                        setKey(field, v / factor);
                    }}
                  />
                </label>
              );
            })}
        </div>
      )}
      {ui.selected.message && <p role="alert">{ui.selected.message}</p>}
    </div>
  );
  return ui.dock ? createPortal(tools,ui.dock) : tools;
}
