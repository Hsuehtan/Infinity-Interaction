'use client';
import { sceneDestination } from './sceneDestination';
import {OptionLayout} from './OptionLayout';
import { MousePointerClick, Timer, Fingerprint, ListChecks, TextCursorInput, MapPin, Move, ClipboardList, Plus, ImageIcon, Trash2 } from 'lucide-react';
import React, { useState } from 'react';
import {
  activityExitIssues,
  activityRoutes,
  activityV1Schema,
  type ActivityV1 as Activity,
  type ActivityTarget,
} from '../../../../shared/activity';
import type { AppEdge, AppNode, TimelineInteractionClip, OpenFMVAsset, OverlayRect } from '../../../_types';

import './activity-editor.css';
import { interactionGroups } from '@/shared/parallel.mjs';

import { ComponentEditor, ComponentArea } from './ComponentEditor';
import { TemporalEditor, timedAreas, TimedAreasOverlay } from './TemporalEditor';

import {
  editableZones,
  AreaTools,
  AreaOverlay,
  SkinTools,
  useAreas,
  areaConflict,
  type AreaUi,
} from './AreaEditor';
import { Button } from '@/app/_components/ui/button';
import { Input, Select } from '@/app/_components/ui/input';
import { Switch } from '@/app/_components/ui/tabs';

import type { Tool } from '../activity-factory';
export { makeActivity, isActivityTool, type Tool } from '../activity-factory';
import ScoreEditor from './ScoreEditor';
import type { AchievementDefinition } from '@/shared/achievements';
const uid = () => crypto.randomUUID();
export function ActivityLibrary({
  add,
  hasSource,
  drag,
}: {
  add: (tool: Tool) => void;
  hasSource: boolean;
  drag?: (tool: Tool | null) => void;
}) {
  const icons = {inspect:MousePointerClick,rapid:Timer,playing:Fingerprint,select:ListChecks,text:TextCursorInput,mark:MapPin,place:Move,display:ClipboardList};
  const tools = [
    ['inspect', '点击', '画面热区或文字按钮，可添加移动目标'],
    ['rapid', '限时操作', '单次、连点或按键'],
    ['playing', '长按', '按住达标或蓄力松开'],
    ['select', '选择', '文字选项或画面物件'],
    ['text', '输入', '文本或数字'],
    ['mark', '标记', '在画面标出位置'],
    ['place', '拖放', '把物件放到目标区域'],
    ['display', '结果展示', '只读显示之前提交的内容'],
  ] as const;
  return (
    <div className="ic-tools">
      {tools.map(([tool, name, help]) => {
        const Icon=icons[tool];
        const disabled = tool === 'display' && !hasSource;
        return (
          <button
            key={tool}
            type="button"
            aria-label={name}
            title={disabled?'先创建可读取的记录':help}
            disabled={disabled}
            draggable={!disabled}
            onDragStart={(e) => {
              e.dataTransfer.setData('application/openfmv-interaction-type', tool);
              e.dataTransfer.effectAllowed = 'copy';
              drag?.(tool);
            }}
            onDragEnd={() => drag?.(null)}
            onClick={() => add(tool)}
          >
            <Icon size={15}/><strong>{name}</strong><Plus size={13}/>
            <small>{disabled ? '先创建可读取的记录' : help}</small>
          </button>
        );
      })}
      <p>在同一时间添加多个停帧操作，玩家可一起提交。拖开时段即可分开操作。</p>
    </div>
  );
}
type Props = {
  projectId?: string | null;
  ui?: AreaUi;
  time?: number;
  clip: TimelineInteractionClip;
  onChange: (c: TimelineInteractionClip) => void;
};
export function TargetOverlay({ projectId, clip, ui, time = clip.startTime, onChange }: Props) {
  const localUi = useAreas(clip.id);
  const a = clip.activity!;
  if (a.version === 1)
    return (
      <AreaOverlay
        toolbar
        projectId={projectId}
        ui={ui ?? localUi}
        items={a.targets}
        localTime={Math.max(0, time - clip.startTime)}
        save={(targets) => onChange({ ...clip, activity: { ...a, targets } })}
      />
    );
  if (!('targets' in a)) return <ComponentArea clip={clip} onChange={onChange} />;
  const local = time - clip.startTime;

  if (a.version === 2 && (local < 0 || local >= clip.duration)) return null;
  return (
    <>
      {a.version === 2 && a.targets.some((t) => t.frames?.length) && (
        <svg
          aria-hidden="true"
          className="absolute inset-0 pointer-events-none z-30 w-full h-full"
          viewBox="0 0 100 100"
          preserveAspectRatio="none"
        >
          {a.targets.map((t) =>
            t.frames?.length ? (
              <polyline
                key={t.id}
                points={t.frames
                  .map(({ rect: r }) => [(r.x + r.width / 2) * 100, (r.y + r.height / 2) * 100].join(','))
                  .join(' ')}
                fill="none"
                stroke="#8ef3db"
                strokeDasharray="5 4"
                strokeWidth="2"
                vectorEffect="non-scaling-stroke"
              />
            ) : null,
          )}
        </svg>
      )}
      <TimedAreasOverlay
        projectId={projectId}
        activity={a}
        ui={ui ?? localUi}
        local={local}
        save={(activity) => onChange({ ...clip, activity })}
      />
    </>
  );
}
type Source = {
  name: string;
  record: string;
  field: string;
  options?: ActivityTarget['options'];
};
export function activitySources(nodes: AppNode[]): Source[] {
  return nodes.flatMap(
    (n) =>
      n.data.timeline?.tracks.flatMap((track) =>
        track.clips.flatMap<Source>((c) =>
          c.type === 'button' && c.activity?.version === 1
            ? c.activity.targets
                .filter((t) => t.kind !== 'display')
                .map((t) => ({
                  name: n.data.title + ' / ' + (c.authorAlias || c.label) + ' / ' + t.name,
                  record: c.activity!.record,
                  field: t.id,
                  options: t.options?.map(({ id, label, assetId }) => ({
                    id,
                    label,
                    ...(assetId ? { assetId } : {}),
                  })),
                }))
            : c.type==='button'&&c.activity?.version===2&&c.activity.kind==='component'&&!c.activity.reviewOf
              ? Object.keys(c.activity.manifest.outputs).map(field=>({name:n.data.title+' / '+(c.authorAlias||c.label)+' / '+field,record:c.activity!.record,field}))
              : [],
        ),
      ) ?? [],
  );
}
type Route = Activity['exits'][number];
export function needsBranchEditor(a: Activity) {
  const actions = a.targets.filter((t) => !t.disabled && t.kind !== 'display' && t.kind !== 'mark');
  const branches = a.exits.slice(0, -1);
  if (!actions.length) return branches.length > 0;
  if (a.targets.length > 1) return true;
  const [t] = actions;
  if (t.kind !== 'select') return ['text', 'number', 'place'].includes(t.kind) || branches.length > 0;
  const seen = new Set<unknown>();
  for (const r of branches) {
    if (r.when?.field !== t.id || !t.options?.some((o) => o.id === r.when?.equals) || seen.has(r.when.equals))
      return true;
    seen.add(r.when.equals);
  }
  return false;
}

export function initialCondition(t: ActivityTarget) {
  const allowed = t.accept ?? [];
  if (t.kind === 'number' || t.kind === 'place') {
    const min = t.kind === 'place' ? (t.requiredCount ?? 1) : (t.min ?? -1e9),
      max = t.max ?? 1e9;
    return (
      allowed
        .map(Number)
        .find(
          (v) => Number.isFinite(v) && v >= min && v <= max && (t.kind !== 'place' || Number.isInteger(v)),
        ) ?? Math.max(min, Math.min(max, 1))
    );
  }
  if (t.kind === 'text') return allowed[0] ?? '字';
  return t.options?.find((o) => !allowed.length || allowed.includes(o.id))?.id ?? true;
}
export function maintainSequence(previous: Activity['sequence'], targets: ActivityTarget[]) {
  const ids = targets.filter((t) => t.kind === 'step').map((t) => t.id);
  if (!ids.length) return undefined;
  return [
    ...(previous ?? []).filter((id) => ids.includes(id)),
    ...ids.filter((id) => !previous?.includes(id)),
  ];
}
export function resizeScreen(a: Activity, targets: ActivityTarget[]): Partial<Activity> {
  const count = (items: ActivityTarget[]) => items.filter((t) => !t.disabled && t.kind !== 'display').length;
  const before = count(a.targets),
    after = count(targets);
  const all = !a.minimumMode && !a.sequence && (a.minimum === before || before < 2);
  return {
    targets,
    minimum: all ? after : Math.min(a.minimum ?? 0, after),
    ...(before < 2 && after > 1 && !a.sequence ? { completion: 'submit' as const } : {}),
  };
}
function PausedEditor({
  panel,
  sharedCount = 1,
  definitions = [],
  time,sceneCodes,onOpenAchievements,
  primary = true,
  sharedAction,
  escapeOwner,
  cancelOwner,
  onClose,
  ui,
  clip,
  onChange,
  nodes,
  edges,
  nodeId,
  assets,
  connect,
}: Props & {
  sharedCount?: number;
  definitions?: AchievementDefinition[];
  sceneCodes?:Map<string,string>;onOpenAchievements?:()=>void;
  primary?: boolean;
  sharedAction?: boolean;
  escapeOwner?: string;
  cancelOwner?: string;
  panel?: 'group' | 'rules' | 'leave' | 'escape';
  onClose?: () => void;
  nodes: AppNode[];
  edges: AppEdge[];
  nodeId: string;
  assets: OpenFMVAsset[];
  connect: (id: string, to: string | null) => void;
}) {
  const a = clip.activity as Activity;
  const localUi = useAreas(clip.id);
  const area = ui ?? localUi;

  const currentId = area.selected.id.split(':')[0];
  const active = a.targets.some((t) => t.id === currentId) ? currentId : a.targets[0].id;
  const zones = [...editableZones(a.targets), ...(area.obstacles ?? [])];
  const multi = a.targets.length > 1;
  const actionable = a.targets.filter((t) => t.kind !== 'display' && !t.disabled);
  const readonly = !actionable.length;
  const optionalInput =
    actionable.length === 1 && ['text', 'number'].includes(actionable[0].kind) && !actionable[0].required;
  const auto =
    !readonly &&
    (a.completion === 'auto' ||
      (!a.completion && a.targets.every((t) => ['inspect', 'step'].includes(t.kind))));
  const sources = activitySources(nodes).filter((s) => s.record !== a.record);
  const [scoreOption, setScoreOption] = useState<string>();
  const [imageOption, setImageOption] = useState<string>();
  const [error, fail] = useState('');
  function patch(fields: Partial<Activity>) {
    const next = { ...a, ...fields };
    if (fields.targets) {
      if (
        fields.minimum === undefined &&
        actionable.length !== fields.targets.filter((t) => !t.disabled && t.kind !== 'display').length
      )
        Object.assign(next, resizeScreen(a, fields.targets));
      next.sequence = maintainSequence(a.sequence, fields.targets);
    }
    if (next.targets.length === 1) {
      delete next.minimumMode;
      const t = next.targets[0];
      if (t.kind === 'text' || t.kind === 'number') next.minimum = t.required ? 1 : 0;
      if (t.kind === 'display') {
        next.minimum = 0;
        next.completion = 'submit';
      }
    }
    const result = activityV1Schema.safeParse(next);
    if (!result.success) {
      fail(result.error.issues[0].message);
      return;
    }
    const issues = activityExitIssues(result.data);
    if (issues.length) {
      fail(issues[0]);
      return false;
    }
    fail('');
    if (JSON.stringify(a) !== JSON.stringify(result.data)) onChange({ ...clip, activity: result.data });
    return true;
  }
  function placeFree(value: ActivityTarget, occupied = zones) {
    for (const width of [value.rect.width, 0.17, 0.09, 0.045]) {
      for (let y = 0.04; y + Math.min(width, value.rect.height) <= 1; y += 0.1)
        for (let x = 0.04; x + width <= 1; x += 0.1) {
          const item = {
            ...value,
            rect: { x, y, width, height: Math.min(value.rect.height, width) },
          };
          if (!areaConflict(item, occupied)) return item;
        }
    }
    fail('画面空间不足，请先缩小已有对象。');
  }
  function append(value: ActivityTarget) {
    const item = placeFree(value);
    if (!item) return;
    if (item.kind === 'place' && item.drop) {
      const destination = placeFree({ ...item, rect: item.drop, id: item.id + ':drop', drop: undefined }, [
        ...zones,
        item,
      ]);
      if (!destination) return;
      item.drop = destination.rect;
    }
    if (item.kind === 'select' && item.options?.some((o) => o.rect)) {
      const group = item.rect;
      item.options = item.options.map((o, i, all) => ({
        ...o,
        rect: {
          ...group,
          x: group.x + (i * group.width) / all.length,
          width: (0.96 * group.width) / all.length,
        },
      }));
    }
    if (patch({ targets: [...a.targets, item] })) {
      area.select({ id: item.id });
      onClose?.();
    }
  }
  const update = (id: string, data: Partial<ActivityTarget>) => {
    const old = a.targets.find((t) => t.id === id);
    const exits =
      data.options && old?.kind === 'select'
        ? a.exits.filter(r=>r.when?.field!==id || !old.options?.some(o=>o.id===r.when?.equals) ||
            data.options!.some(o=>o.id===r.when?.equals)).map((r) => {
            if (r.when?.field !== id) return r;
            const before = old.options?.find((o) => o.id === r.when?.equals);
            const after = data.options?.find((o) => o.id === r.when?.equals);
            return before && after && r.name === before.label ? { ...r, name: after.label } : r;
          })
        : a.exits;
    return patch({
      exits,
      targets: a.targets.map((t) => (t.id === id ? { ...t, ...data } : t)),
    });
  };
  const text = (label: string, value: string, save: (s: string) => void) => (
    <label>
      {label}
      <Input
        key={value}
        defaultValue={value}
        onBlur={(e) => {
          if (e.target.value !== value) {
            const next = e.target.value;
            e.target.value = value;
            save(next);
          }
        }}
      />
    </label>
  );
  const number = (label: string, value: number, save: (n: number) => void) => (
    <label>
      {label}
      <Input
        key={value}
        type="number"
        step=".01"
        defaultValue={value}
        onBlur={(e) => {
          if (e.target.valueAsNumber !== value && Number.isFinite(e.target.valueAsNumber)) {
            const next = e.target.valueAsNumber;
            e.target.value = String(value);
            save(next);
          }
        }}
      />
    </label>
  );
  const rect = (r: OverlayRect, save: (v: OverlayRect) => void) => (
    <details>
      <summary>精确坐标</summary>
      <div className="ic-pair">
        {(['x', 'y', 'width', 'height'] as const).map((k, i) => (
          <React.Fragment key={k}>
            {number(['左', '上', '宽', '高'][i] + ' %', +(r[k] * 100).toFixed(2), (v) =>
              save({ ...r, [k]: v / 100 }),
            )}
          </React.Fragment>
        ))}
      </div>
    </details>
  );
  const guard = (when: Route['when'], save: (v: Route['when']) => void, exclude?: string) => {
    const field = a.targets.find((t) => t.id === when?.field);
    return (
      <>
        <label>
          {exclude ? '前置条件' : '当玩家完成'}
          <select
            value={when?.field ?? ''}
            onChange={(e) => {
              const t = a.targets.find((x) => x.id === e.target.value);
              save(
                t
                  ? {
                      field: t.id,
                      equals: initialCondition(t),
                    }
                  : undefined,
              );
            }}
          >
            {exclude && <option value="">始终可用</option>}
            {a.targets
              .filter((t) => t.id !== exclude && !['display', 'mark'].includes(t.kind))
              .map((t) => (
                <option key={t.id} value={t.id}>
                  {t.name}
                </option>
              ))}
          </select>
        </label>
        {field &&
          when &&
          (field.options && field.kind !== 'place' ? (
            <select value={String(when.equals)} onChange={(e) => save({ ...when, equals: e.target.value })}>
              {field.options.map((o) => (
                <option key={o.id} value={o.id}>
                  {o.label}
                </option>
              ))}
            </select>
          ) : typeof when.equals === 'number' ? (
            number('等于', when.equals, (v) => save({ ...when, equals: v }))
          ) : typeof when.equals === 'string' ? (
            text('等于', when.equals, (v) => save({ ...when, equals: v }))
          ) : null)}
      </>
    );
  };
  const mode = a.sequence
    ? 'sequence'
    : a.minimumMode === 'count'
      ? 'count'
      : (a.minimum ?? 0) === actionable.length
        ? 'all'
        : (a.minimum ?? 0) === 1
          ? 'any'
          : 'count';
  const addRule = (t: ActivityTarget, equals = initialCondition(t), name = t.name + '完成后') =>
    patch({
      exits: [...a.exits.slice(0, -1), { id: uid(), name, when: { field: t.id, equals } }, a.exits.at(-1)!],
    });
  const background = (id: string | undefined, save: (v: string | undefined) => void) =>
    id || assets.some((m) => m.type === 'image') ? (
      <label>
        背景图片
        <Select value={id ?? ''} onChange={(e) => save(e.target.value || undefined)}>
          <option value="">无</option>
          {assets
            .filter((m) => m.type === 'image')
            .map((m) => (
              <option key={m.id} value={m.id}>
                {m.name}
              </option>
            ))}
        </Select>
      </label>
    ) : null;
  const advanced = (t: ActivityTarget, i: number) => (
    <>
      {(t.kind !== 'display' || !!t.options) && (
        <details>
          <summary>
            {t.kind === 'display'
              ? '回显图层'
              : t.kind === 'place'
                ? '放置规则'
                : ['number', 'text'].includes(t.kind)
                  ? '填写限制与反馈'
                  : t.kind === 'select'
                    ? '提交限制与反馈'
                    : '提示与反馈'}
          </summary>
          {t.kind === 'text' && (
            <>
              {number('字数上限', t.maxLength ?? 120, (maxLength) => update(t.id, { maxLength }))}
              <details>
                <summary>禁用词</summary>
                {text('禁用名称（逗号分隔）', t.forbidden?.join(',') ?? '', (v) =>
                  update(t.id, {
                    forbidden: v.split(/[,，]/).filter(Boolean),
                  }),
                )}
              </details>
            </>
          )}
          {t.kind === 'number' && number('下限', t.min ?? -1e9, (min) => update(t.id, { min }))}

          {t.kind === 'number' && number('上限', t.max ?? 1e9, (max) => update(t.id, { max }))}
          {t.kind === 'place' && !t.options && (
            <button onClick={() => update(t.id, { options: [{ id: '1', label: '第 1 次' }] })}>
              按放置次数显示状态图
            </button>
          )}
          {t.kind === 'place' && number('放置上限', t.max ?? 1, (max) => update(t.id, { max }))}
          {['inspect', 'step'].includes(t.kind) &&
            background(t.backgroundImageAssetId, (v) => update(t.id, { backgroundImageAssetId: v }))}
          {!['number', 'text', 'display'].includes(t.kind) &&
            text('辅助名称', t.name, (name) => update(t.id, { name }))}
          {t.kind !== 'display' && (
            <>
              {!['text', 'number'].includes(t.kind) &&
                text('提示', t.hint ?? '', (hint) => update(t.id, { hint: hint || undefined }))}
              {text('未完成提示', t.errorHint ?? '', (errorHint) =>
                update(t.id, { errorHint: errorHint || undefined }),
              )}
              {multi && (
                <label className="ic-row">
                  启用对象
                  <Switch checked={!t.disabled} onCheckedChange={(v) => update(t.id, { disabled: !v })} />
                </label>
              )}
            </>
          )}
          {t.kind !== 'display' &&
            (!['inspect', 'step'].includes(t.kind) || !(t.detail ?? !!(t.assetId || t.feedback))) &&
            text('即时反馈', t.feedback, (feedback) =>
              update(t.id, {
                feedback,
                detail: ['inspect', 'step'].includes(t.kind) ? false : t.detail,
              }),
            )}
          {(multi || t.when) && guard(t.when, (when) => update(t.id, { when }), t.id)}
          {multi && !['display', 'number', 'text'].includes(t.kind) && (
            <label>
              指定必做
              <Switch checked={!!t.required} onCheckedChange={(required) => update(t.id, { required })} />
            </label>
          )}
          {['select', 'level'].includes(t.kind) && (
            <label>
              限制提交（不改变去向）
              <select
                value={t.accept?.[0] ?? ''}
                onChange={(e) =>
                  update(t.id, {
                    accept: e.target.value ? [e.target.value] : undefined,
                  })
                }
              >
                <option value="">不限</option>
                {t.options?.map((o) => (
                  <option key={o.id} value={o.id}>
                    {o.label}
                  </option>
                ))}
              </select>
            </label>
          )}
          {['text', 'number', 'place'].includes(t.kind) &&
            text('允许提交的值（逗号分隔）', t.accept?.join(',') ?? '', (s) =>
              update(t.id, { accept: s ? s.split(/[,，]/) : undefined }),
            )}
          {t.options && (
            <>
              <label>
                <input
                  type="checkbox"
                  checked={!!t.layer}
                  onChange={(e) =>
                    update(t.id, {
                      layer: e.target.checked ? { x: 0, y: 0, width: 1, height: 1 } : undefined,
                    })
                  }
                />
                独立图层
              </label>
              {t.layer && rect(t.layer, (layer) => update(t.id, { layer }))}
            </>
          )}
        </details>
      )}
      {multi && (
        <details>
          <summary>管理对象</summary>
          {
            <Button
              type="button"
              size="sm"
              disabled={a.targets.length >= 32}
              onClick={() =>
                append({
                  ...structuredClone(t),
                  id: uid(),
                  name: t.name.slice(0, 116) + ' 副本',
                })
              }
            >
              复制对象
            </Button>
          }
          {multi && (
            <>
              {' '}
              <button
                disabled={t.kind === 'step' ? a.sequence?.indexOf(t.id) === 0 : !i}
                onClick={() => {
                  if (t.kind === 'step' && a.sequence) {
                    const sequence = a.sequence.slice();
                    const at = sequence.indexOf(t.id);
                    sequence.splice(at, 1);
                    sequence.splice(at - 1, 0, t.id);
                    patch({ sequence });
                    return;
                  }
                  const items = a.targets.slice();
                  items.splice(i, 1);
                  items.splice(i - 1, 0, t);
                  patch({ targets: items });
                }}
              >
                上移
              </button>
              <button
                disabled={a.targets.length === 1}
                onClick={() =>
                  patch({
                    targets: a.targets.filter((item) => item.id !== t.id),
                  })
                }
              >
                删除对象
              </button>
            </>
          )}
        </details>
      )}
    </>
  );
  const chosen = a.targets.find((t) => t.id === active)!;
  const picker = (
    <label>
      当前操作
      <select value={active} onChange={(e) => area.select({ id: e.target.value })}>
        {a.targets.map((t, i) => (
          <option key={t.id} value={t.id}>
            {i + 1} · {t.name}
          </option>
        ))}
      </select>
    </label>
  );
  const confirmLabel = !multi && chosen.kind === 'select' ? '允许改选，点确认再继续' : '完成后再点确认';
  const confirmation =
    sharedCount > 1 || optionalInput || readonly ? null : (
      <label className="ic-row">
        {confirmLabel}
        <Switch
          aria-label={confirmLabel}
          checked={!auto}
          onCheckedChange={(checked) => patch({ completion: checked ? 'submit' : 'auto' })}
        />
      </label>
    );
  const sceneLabel = (id:string) => sceneDestination(nodes,id,nodeId,sceneCodes);
  const sceneOptions = nodes
    .map((n) => (
      <option key={n.id} value={n.id}>
        {sceneLabel(n.id)}
      </option>
    ));
  const destination = (r: Route, caption: string, simple = false) => {
    const id = 'activity:' + clip.id + ':' + r.id;
    const conditional = panel === 'rules' && !simple;
    const change = (v: Partial<Route>) =>
      patch(
        r === a.cancel
          ? { cancel: { ...r, ...v } }
          : r === a.escape
            ? { escape: { ...r, ...v } }
            : {
                exits: a.exits.map((x) => (x.id === r.id ? { ...r, ...v } : x)),
              },
      );
    return (
      <div key={id}>
        {conditional && r.when && guard(r.when, (when) => change({ when }))}
        <label>
          {conditional ? '跳到' : caption}
          <select
            aria-label={conditional ? '跳到' : panel ? caption : '去向'}
            value={
              r.resume
                ? 'resume'
                : (edges.find((e) => e.source === nodeId && e.sourceHandle === id)?.target ?? '')
            }
            onChange={(e) => {
              const value = e.target.value;
              if ((value === 'resume' || r.resume) && !change({ resume: value === 'resume' })) return;
              connect(id, value === 'resume' ? null : value || null);
            }}
          >
            {r !== a.escape && <option value="resume">继续播放</option>}
            <option value="">待连接</option>
            {sceneOptions}
          </select>
        </label>
        {(conditional || panel === 'leave') && (
          <>
            {text(panel === 'leave' ? '按钮文字' : '分支名称', r.name, (name) => change({ name }))}
            {r !== a.exits.at(-1) && (
              <button
                onClick={() =>
                  patch(
                    r === a.escape
                      ? { escape: undefined }
                      : r === a.cancel
                        ? { cancel: undefined }
                        : { exits: a.exits.filter((x) => x.id !== r.id) },
                  )
                }
              >
                {panel === 'leave' ? '移除按钮' : '删除分支'}
              </button>
            )}
          </>
        )}
      </div>
    );
  };
  const errorNote = error && <p role="alert">{error}</p>;
  const must = actionable.filter(
    (t) => t.required || (!['text', 'number', 'place'].includes(t.kind) && t.accept?.length),
  );
  const optionalFields = actionable.filter((t) => ['text', 'number'].includes(t.kind) && !t.required);
  const [only] = actionable;
  const joint = sharedCount > 1;
  const defaultSubmit = (sharedAction ?? !readonly) ? '确认' : '继续';
  const fallback = a.exits.at(-1)!;
  const optionRoute = (fieldId:string,o:{id:string;label:string},caption:string,ariaLabel:string) => (
              <label key={o.id}>
                {caption}
                <select
                  aria-label={ariaLabel}
                  value=""
                  onChange={(e) => {
                    const to = e.target.value;
                    if (!to) return;
                    const id = uid();
                    const next: Route = {
                      id,
                      name: o.label,
                      when: { field: fieldId, equals: o.id },
                      resume: to === 'resume',
                    };
                    if (patch({ exits: [...a.exits.slice(0, -1), next, fallback] }) && !next.resume)
                      connect('activity:' + clip.id + ':' + id, to);
                  }}
                >
                  <option value="">跟随统一去向</option>
                  <option value="resume">继续播放</option>
                  {sceneOptions}
                </select>
              </label>
  );
  const selectedOption=area.selected.option??area.selected.id.split(':')[1];
  const optionId=chosen.options?.find(o=>o.id===selectedOption)?.id??chosen.options?.[0]?.id;
  const describeRoute=(r:Route)=>{
    const to=edges.find(e=>e.source===nodeId && e.sourceHandle==='activity:'+clip.id+':'+r.id)?.target;
    return r.resume?'继续播放':to?sceneLabel(to):'待连接';
  };
  const resultLabels: Partial<Record<ActivityTarget['kind'], string>> = {
    select: '选完后',
    display: '查看后',
    inspect: '点完后',
    place: '放好后',
    mark: '标记后',
  };
  const after = joint
    ? a.exits.length > 1
      ? '本轨其他情况'
      : '本轨去向'
    : a.exits.length > 1
      ? '其他情况'
      : multi
        ? '完成后'
        : (resultLabels[chosen.kind] ?? '提交后');
  if (panel === 'group' && actionable.length < 2) {
    const input = only && ['text', 'number'].includes(only.kind);
    const mustAct = only && (input ? !!only.required : !!only.required || (a.minimum ?? (auto ? 1 : 0)) > 0);
    const constraint = a.sequence || only?.accept?.length || only?.requiredCount || a.compareTo;
    const requirement = input
      ? '提交前必须填写'
      : only?.kind === 'select'
        ? '提交前必须选择'
        : only?.kind === 'inspect'
          ? '提交前必须点击'
          : '提交前必须完成此项';
    return (
      <section className="ic-editor">
        {joint && (
          <p className="ic-note">
            同屏 {sharedCount} 项一起确认。这里只修改「{clip.authorAlias || clip.label}」。
          </p>
        )}
        {readonly ? (
          <p>本片段只展示内容，玩家无需操作。{joint ? '与其他操作一起确认。' : '点击继续后进入下一步。'}</p>
        ) : (
          <>
            {(input || (joint && !constraint)) && (
              <label className="ic-row">
                {requirement}
                <Switch
                  aria-label={requirement}
                  checked={mustAct}
                  onCheckedChange={(checked) =>
                    patch({
                      minimum: checked ? 1 : 0,
                      targets: a.targets.map((t) =>
                        t.id !== only.id
                          ? t
                          : {
                              ...t,
                              required: input ? checked : checked ? t.required : undefined,
                            },
                      ),
                    })
                  }
                />
              </label>
            )}
            {only.kind === 'place' &&
              number('需要放几次', only.requiredCount ?? 1, (requiredCount) =>
                update(only.id, { requiredCount, max: Math.max(only.max ?? 1, requiredCount) }),
              )}
            {confirmation}
            {joint && !mustAct && !constraint && (
              <p className="ic-note">玩家可跳过这项。确认时仍按本轨的去向和整段计分处理。</p>
            )}
            {joint && constraint && !input && <p className="ic-note">提交时需满足已设定的操作要求。</p>}
            {!joint && !optionalInput && (
              <p className="ic-note">{auto ? '完成操作后直接继续。' : '玩家点确认后再继续。'}</p>
            )}
            {(mustAct || constraint) &&
              text('未完成时的提示', only.errorHint ?? '', (errorHint) =>
                update(only.id, { errorHint: errorHint || undefined }),
              )}
          </>
        )}
        {primary &&
          (joint || !auto || optionalInput) &&
          text(joint ? '共用确认按钮文字' : '按钮文字', a.submitLabel ?? defaultSubmit, (submitLabel) =>
            patch({ submitLabel }),
          )}
        {errorNote}
      </section>
    );
  }
  if (panel === 'group')
    return (
      <section className="ic-editor">
        {!readonly && (
          <>
            <p className="ic-note">仅设置这个片段内的操作，其他轨道仍分别判断。</p>
            {actionable.length > 1 && (
              <label>
                继续条件
                <Select
                  value={mode}
                  onChange={(e) => {
                    const v = e.target.value;
                    patch({
                      minimumMode: v === 'count' ? 'count' : undefined,
                      minimum: v === 'all' ? actionable.length : 1,
                      targets: a.targets.map((t) =>
                        !t.disabled && ['inspect', 'step'].includes(t.kind)
                          ? {
                              ...t,
                              kind: v === 'sequence' ? 'step' : 'inspect',
                            }
                          : t,
                      ),
                    });
                  }}
                >
                  <option value="any">{must.length ? '至少一项，含必做项' : '任做一项'}</option>
                  <option value="all">做完所有操作</option>
                  <option value="count">至少…项</option>
                  {(a.sequence || actionable.every((t) => ['inspect', 'step'].includes(t.kind))) && (
                    <option value="sequence">按顺序点击</option>
                  )}
                </Select>
              </label>
            )}
            {multi && a.sequence && (
              <p className="ic-note">
                {a.sequence.map((id) => a.targets.find((t) => t.id === id)?.name).join(' → ')}
                。用「上移」改变次序。
              </p>
            )}
          </>
        )}
        {actionable.length > 1 &&
          mode === 'count' &&
          number('至少完成几处', a.minimum ?? 0, (minimum) => patch({ minimum }))}
        {mode === 'all' && optionalFields.length > 0 && (
          <p className="ic-note">
            全部操作包含选填的{optionalFields.map((t) => '「' + t.name + '」').join('、')}
            。允许跳过请降低所需数量。
          </p>
        )}
        {actionable
          .filter((t) => t.kind === 'place' && t.requiredCount && !t.required)
          .map((t) => (
            <p className="ic-note" key={t.id}>
              「{t.name}」{mode === 'all' ? '需' : '选做时需'}放置 {t.requiredCount}{' '}
              次。可在「需要放几次」调整。
            </p>
          ))}
        {must.length > 0 && (
          <div className="ic-note">
            以下操作在显示时必须完成。请在右侧「当前操作」选择对应项调整。
            {must.map((t) => (
              <div key={t.id}>
                「{t.name}」
                {t.required
                  ? ['text', 'number'].includes(t.kind)
                    ? '可取消必填。'
                    : '可关闭指定必做。'
                  : ''}
                {t.accept?.length ? '有提交限制，可清空允许值。' : ''}
              </div>
            ))}
          </div>
        )}
        {errorNote}
      </section>
    );
  if (panel === 'leave')
    return (
      <section className="ic-editor">
        <p className="ic-note">取消只在本次操作时显示，放弃未提交的内容。</p>
        {a.cancel ? (
          destination(a.cancel, '取消后')
        ) : cancelOwner ? (
          <p>同屏共用一个取消按钮，请在「{cancelOwner}」修改。</p>
        ) : (
          <button onClick={() => patch({ cancel: { id: uid(), name: '取消', resume: true } })}>
            ＋ 添加取消按钮
          </button>
        )}
        <p className="ic-note">常驻退出在整个场景中可用，可跳到指定场景或回到当前场景。</p>
        {a.escape ? (
          destination(a.escape, '退出后')
        ) : escapeOwner ? (
          <p>请在「{escapeOwner}」修改已有的常驻退出。</p>
        ) : (
          <button onClick={() => patch({ escape: { id: uid(), name: '退出' } })}>＋ 添加常驻退出</button>
        )}
        {errorNote}
      </section>
    );
  if (panel === 'rules') {
    const first = actionable.find((t) => t.kind !== 'mark');
    const advanced = needsBranchEditor(a);
    return (
      <section className="ic-editor">
        {joint && <p className="ic-note">同屏一起确认。建议只让一条轨道决定去向，其他轨道选「继续播放」。</p>}
        {advanced ? (
          <>
            <p className="ic-note">从上往下检查，按第一条符合的结果跳转。</p>
            {a.exits.slice(0, -1).map((r) => destination(r, r.name))}
            {first && <button onClick={() => addRule(first)}>＋ 添加条件分支</button>}
          </>
        ) : (
          first?.kind === 'select' &&
          first.options?.map((o) => {
            const route = a.exits.find((r) => r.when?.field === first.id && r.when.equals === o.id);
            const caption = '选择「' + o.label + '」后';
            return route ? (
              <div key={o.id}>
                {destination(route, caption, true)}
                <button onClick={() => patch({ exits: a.exits.filter((r) => r.id !== route.id) })}>
                  清除单独去向
                </button>
              </div>
            ) : (
              optionRoute(first.id,o,caption,caption)
            );
          })
        )}
        {destination(fallback, !advanced && first?.kind === 'select' ? '统一去向' : after, true)}
        {errorNote}
      </section>
    );
  }
  if(chosen.kind==='select'&&chosen.options&&area.arrange===chosen.id&&area.setArrange&&area.setSnap){
    return <section className="ic-editor"><OptionLayout target={chosen} time={Math.max(0,(time??clip.startTime)-clip.startTime)}
      obstacles={zones} snap={!!area.snap} setSnap={area.setSnap} change={data=>update(chosen.id,data)} close={()=>area.setArrange?.(undefined)}/>
      {error&&<p role="alert">{error}</p>}</section>;
  }
  return (
    <section className="ic-editor">
      {error && <p role="alert">{error}</p>}
      {sharedCount > 1 && <p className="sr-only">同屏 {sharedCount} 项 · 一起提交。各轨单独设去向，指定场景优先于续播。</p>}
      {multi && picker}
      {a.targets.map((t, i) =>
        t.id === active ? (
          <div className="ic-target" key={t.id}>
            {['inspect', 'step'].includes(t.kind) && (
              <>
                <label>
                  点击方式
                  <Select
                    value={t.style?.normal?.showLabel ? 'button' : 'area'}
                    onChange={(e) => {
                      const button = e.target.value === 'button';
                      update(t.id, {
                        style: {
                          ...t.style,
                          normal: {
                            ...t.style?.normal,
                            showLabel: button,
                            opacity: button ? 0.85 : 0,
                            fill: t.style?.normal?.fill ?? '#182d40',
                            strokeWidth: button ? 1 : 0,
                          },
                        },
                      });
                    }}
                  >
                    <option value="area">画面热区</option>
                    <option value="button">文字按钮</option>
                  </Select>
                </label>
                <label className="ic-row">
                  点开详情
                  <Switch
                    aria-label="点开详情"
                    checked={t.detail ?? !!(t.assetId || t.feedback)}
                    onCheckedChange={(detail) => update(t.id, { detail })}
                  />
                </label>
              </>
            )}
            {['text', 'number'].includes(t.kind) && (
              <>
                <label>
                  输入类型
                  <Select
                    value={t.kind}
                    onChange={(e) => {
                      if (t.accept?.length) return fail('切换类型前请清除允许提交的值。');
                      update(t.id, {
                        kind: e.target.value as 'text' | 'number',
                      });
                    }}
                  >
                    <option value="text">文本</option>
                    <option value="number">数字</option>
                  </Select>
                </label>
                {text('输入标题', t.name, (name) => update(t.id, { name }))}
                {text('输入提示', t.hint ?? '', (hint) => update(t.id, { hint: hint || undefined }))}
              </>
            )}
            {(t.layout === 'text' || !t.options?.some((o) => o.rect)) && (
              <AreaTools t={t} ui={area} targets={zones} change={(data) => update(t.id, data)} />
            )}
            {['inspect', 'step'].includes(t.kind) &&
              (t.detail ?? !!(t.assetId || t.feedback)) &&
              text('展示文字', t.feedback, (feedback) => update(t.id, { feedback }))}
            {t.kind === 'select' && <div className="scene-options" role="group" aria-label="互斥选项">
              {t.options?.map(o=>{
                const route=a.exits.find(r=>r.when?.field===t.id&&r.when.equals===o.id)??fallback;
                const summary=describeRoute(route);
                return <button type="button" key={o.id} title={o.label+' → '+summary} aria-pressed={optionId===o.id}
                  onClick={()=>area.select({id:t.layout!=='text'&&o.rect?t.id+':'+o.id:t.id,option:o.id})}>
                  <strong>{o.label}</strong><span>→ {summary}</span>
                </button>
              })}
            </div>}
            {t.kind === 'select' && (
              <label className="ic-row scene-layout">
                画面物件 · 逐项定位
                <Switch
                  checked={t.layout !== 'text' && !!t.options?.some((o) => o.rect)}
                  onCheckedChange={(on) =>
                    update(t.id, {
                      style: {
                        ...t.style,
                        normal: {
                          ...t.style?.normal,
                          opacity: on ? 0 : 0.9,
                          strokeWidth: on ? 0 : 1,
                          showLabel: !on,
                        },
                        done: t.style?.done ?? {
                          stroke: '#ffffff',
                          strokeWidth: 2,
                        },
                      },
                      layout: on ? 'objects' : 'text',
                      options: t.options?.map((o, i, all) => ({
                        ...o,
                        rect:
                          on && !o.rect
                            ? {
                                ...t.rect,
                                x: t.rect.x + (i * t.rect.width) / all.length,
                                width: (0.96 * t.rect.width) / all.length,
                              }
                            : o.rect,
                      })),
                    })
                  }
                />
              </label>
            )}
            {['number', 'text'].includes(t.kind) && (
              <label>
                <input
                  type="checkbox"
                  checked={!!t.required}
                  onChange={(e) => update(t.id, { required: e.target.checked })}
                />
                {'必填'}
              </label>
            )}
            {['inspect', 'step'].includes(t.kind) && (t.detail ?? !!(t.assetId || t.feedback)) && (
              <label>
                局部预览
                <select
                  value={t.assetId ?? ''}
                  onChange={(e) => {
                    const asset = assets.find((s) => s.id === e.target.value);
                    update(t.id, {
                      assetId: asset?.id,
                      media: asset?.type === 'text' ? undefined : asset?.type,
                    });
                  }}
                >
                  <option value="">仅文字</option>
                  {assets
                    .filter((s) => s.type !== 'text')
                    .map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.name}
                      </option>
                    ))}
                </select>
              </label>
            )}
            {t.kind === 'place' &&
              number('需要放几次', t.requiredCount ?? 1, (v) =>
                update(t.id, {
                  requiredCount: v,
                  max: Math.max(t.max ?? 1, v),
                }),
              )}
            {t.drop && (
              <>
                <>
                  <Button type="button" size="sm" onClick={() => area.select({ id: t.id + ':drop' })}>
                    定位放置区域
                  </Button>
                  <AreaTools
                    ui={area}
                    t={zones.find((z) => z.id === t.id + ':drop')!}
                    targets={zones}
                    change={({ rect }) => update(t.id, { drop: rect })}
                  />
                  <label>
                    物件图片
                    <Select
                      value={t.assetId ?? ''}
                      onChange={(e) =>
                        update(t.id, {
                          assetId: e.target.value || undefined,
                          media: e.target.value ? 'image' : undefined,
                        })
                      }
                    >
                      <option value="">不使用图片</option>
                      {assets
                        .filter((asset) => asset.type === 'image')
                        .map((asset) => (
                          <option key={asset.id} value={asset.id}>
                            {asset.name}
                          </option>
                        ))}
                    </Select>
                  </label>
                </>
              </>
            )}
            {t.kind !== 'display' &&
              t.options?.map((o, j) => {
                const set = (v: Partial<typeof o>) =>
                  update(t.id, {
                    options: t.options!.map((item) => (item.id === o.id ? { ...item, ...v } : item)),
                  });
                const routes =
                  !multi && t.kind === 'select'
                    ? a.exits.filter((r) => r.when?.field === t.id && r.when.equals === o.id)
                    : [];
                const [route] = routes;
                const imageTitle = '选项 ' + (j + 1) + ' 的状态图';
                const branchTitle = '选项 ' + (j + 1) + ' 的去向';
                const deleteTitle = '删除选项 ' + (j + 1);
                return (
                  <div key={o.id} hidden={t.kind==='select'&&optionId!==o.id}>
                    <div className="ic-choice-field">
                      {text('选项 ' + (j + 1), o.label, (label) => set({ label }))}
                      <button
                        aria-label={imageTitle}
                        title={imageTitle + '、别名与启用'}
                        aria-expanded={imageOption === o.id}
                        onClick={() => setImageOption(imageOption === o.id ? undefined : o.id)}
                      >
                        <ImageIcon color={o.assetId ? '#ff853e' : undefined} size={14} />
                      </button>
                      <button
                        aria-label={deleteTitle}
                        title={deleteTitle}
                        disabled={t.options!.length === 1}
                        onClick={() =>
                          update(t.id, { options: t.options!.filter((item) => item.id !== o.id) })
                        }
                      >
                        <Trash2 size={14} />
                      </button>
                    </div>
                    {routes.length > 1 ? (
                      <p>这个选项有多条分支，请右键片段，在「按结果跳转」中检查顺序。</p>
                    ) : (
                      route ? (
                        <>
                          {destination(route, '选这项后')}
                          <button onClick={() => patch({ exits: a.exits.filter((r) => r.id !== route.id) })}>
                            清除单独去向
                          </button>
                        </>
                      ) : !multi && t.kind==='select' && optionRoute(t.id,o,'选这项后',branchTitle)
                    )}
                    {t.kind === 'select' && (definitions.length > 0 || !!o.effects?.length || !!onOpenAchievements) && (
                      <button type="button" onClick={() => setScoreOption(o.id)}>
                        {o.effects?.length ? '选项计分 · ' + o.effects.length : '选项计分'}
                      </button>
                    )}
                    {scoreOption === o.id && (
                      <ScoreEditor
                        clip={clip}
                        definitions={definitions}
                        onOpenAchievements={onOpenAchievements}
                        option={o}
                        onOption={(effects) => set({ effects })}
                        onClose={() => setScoreOption(undefined)}
                        onChange={onChange}
                      />
                    )}
                    {t.layout !== 'text' && o.rect && (
                      <>
                        <Button
                          size="sm"
                          type="button"
                          onClick={() => area.select({ id: t.id + ':' + o.id })}
                        >
                          定位 · {o.label}
                        </Button>
                        <AreaTools
                          ui={area}
                          t={zones.find((z) => z.id === t.id + ':' + o.id)!}
                          targets={zones}
                          change={({ rect, hit }) => set({ rect, hit })}
                        />
                      </>
                    )}
                    {o.color && (
                      <input
                        type="color"
                        defaultValue={o.color}
                        onBlur={(e) => set({ color: e.target.value })}
                      />
                    )}
                    {imageOption === o.id && (
                      <>
                        {t.kind === 'select' &&
                          background(o.backgroundImageAssetId, (backgroundImageAssetId) =>
                            set({ backgroundImageAssetId }),
                          )}
                        <label className="ic-row">
                          启用选项
                          <Switch checked={!o.disabled} onCheckedChange={(v) => set({ disabled: !v })} />
                        </label>
                        {text('作者别名', o.authorAlias ?? '', (authorAlias) =>
                          set({ authorAlias: authorAlias || undefined }),
                        )}
                      </>
                    )}
                    {imageOption === o.id && (
                      <div>
                        状态图
                        <select
                          aria-label="状态图"
                          value={o.assetId ?? ''}
                          onChange={(e) =>
                            set({
                              assetId: e.target.value || undefined,
                              transition: e.target.value ? o.transition : undefined,
                            })
                          }
                        >
                          <option value="">无状态图</option>
                          {assets
                            .filter((s) => s.type === 'image')
                            .map((s) => (
                              <option key={s.id} value={s.id}>
                                {s.name}
                              </option>
                            ))}
                        </select>
                        {t.kind === 'place' && o.assetId && t.layer && (
                          <label>
                            放置动画
                            <select
                              value={o.transition?.assetId ?? ''}
                              onChange={(e) =>
                                set({
                                  transition: e.target.value ? { assetId: e.target.value } : undefined,
                                })
                              }
                            >
                              <option value="">仅显示状态图</option>
                              {assets
                                .filter((s) => s.type === 'video')
                                .map((s) => (
                                  <option key={s.id} value={s.id}>
                                    {s.name}
                                  </option>
                                ))}
                            </select>
                          </label>
                        )}
                      </div>
                    )}
                  </div>
                );
              })}
            {t.kind !== 'display' && t.options && (
              <button
                onClick={() => {
                  const slot = t.options?.some((o) => o.rect)
                    ? placeFree({
                        ...t,
                        id: uid(),
                        rect: { ...t.rect, width: 0.2 },
                      })
                    : undefined;
                  if (t.options?.some((o) => o.rect) && !slot) return;
                  update(t.id, {
                    options: [
                      ...t.options!,
                      {
                        id:
                          t.kind === 'place' ? String(Math.max(...t.options!.map((o) => +o.id)) + 1) : uid(),
                        label: '新选项',
                        rect: slot?.rect,
                        color: t.kind === 'color' ? '#ffffff' : undefined,
                      },
                    ],
                  });
                }}
              >
                ＋ 新增选项
              </button>
            )}
            {t.source && (
              <>
                <label>
                  记录来源
                  <select
                    value={t.source.record + ':' + t.source.field}
                    onChange={(e) => {
                      const [record, field] = e.target.value.split(':');
                      const producer = nodes
                        .flatMap((n) => n.data.timeline?.tracks.flatMap((tr) => tr.clips) ?? [])
                        .find((c) => c.type === 'button' && c.activity?.record === record);
                      const options =
                        producer?.type === 'button' && producer.activity?.version === 1
                          ? producer.activity?.targets
                              .find((x) => x.id === field)
                              ?.options?.map((o) => ({
                                ...o,
                                transition: undefined,
                                rect: undefined,
                                hit: undefined,
                              }))
                          : undefined;
                      update(t.id, {
                        source: { ...t.source!, record, field },
                        options,
                      });
                    }}
                  >
                    {sources.map((s) => (
                      <option key={s.record + s.field} value={s.record + ':' + s.field}>
                        {s.name}
                      </option>
                    ))}
                  </select>
                </label>
                <details>
                  <summary>标题与空值</summary>
                  {t.kind === 'display' && text('展示标题', t.name, (name) => update(t.id, { name }))}

                  {text('缺值提示', t.source.empty, (empty) =>
                    update(t.id, { source: { ...t.source!, empty } }),
                  )}
                </details>
              </>
            )}
            {advanced(t, i)}
          </div>
        ) : null,
      )}
      {a.targets.some((t) => t.kind === 'color') && (
        <label>
          只改一处的原稿
          <select
            value={a.compareTo ?? ''}
            onChange={(e) => {
              const original = nodes
                .flatMap((n) => n.data.timeline?.tracks.flatMap((tr) => tr.clips) ?? [])
                .find((c) => c.type === 'button' && c.activity?.record === e.target.value);
              if (original?.type === 'button' && original.activity?.version === 1)
                patch({
                  compareTo: original.activity.record,
                  targets: structuredClone(original.activity.targets),
                });
              else patch({ compareTo: undefined });
            }}
          >
            <option value="">自由试色</option>
            {nodes.flatMap(
              (n) =>
                n.data.timeline?.tracks.flatMap((tr) =>
                  tr.clips.flatMap((c) =>
                    c.type === 'button' &&
                    c.activity?.version === 1 &&
                    c.activity.targets.some((t) => t.kind === 'color') &&
                    c.id !== clip.id
                      ? [
                          <option key={c.id} value={c.activity.record}>
                            {n.data.title} · {c.label}
                          </option>,
                        ]
                      : [],
                  ),
                ) ?? [],
            )}
          </select>
        </label>
      )}
      {clip.reviewRequired && (
        <button onClick={() => onChange({ ...clip, reviewRequired: undefined })}>已复核画面位置与时机</button>
      )}

      {chosen.kind==='select'&&!multi&&a.exits.length>1?<details><summary>其他情况 · {describeRoute(fallback)}</summary>{destination(fallback, after)}</details>:destination(fallback, after)}
      {sharedCount === 1 &&
        actionable.length > 0 &&
        a.targets.every((t) => t.kind === 'inspect' || t.kind === 'step') && (
          <>
            <label>
              等待方式
              <Select
                value="unlimited"
                onChange={(e) => {
                  const next = timedAreas(a, e.target.value === 'playing' ? 'playing' : 'paused');
                  if (typeof next === 'string') return fail(next);
                  area.select({ id: active });
                  onClose?.();
                  onChange({
                    ...clip,
                    activity: next,
                    pauseOnShow: next.mode === 'paused',
                  });
                }}
              >
                <option value="unlimited">停下等待</option>
                <option value="playing">边播边计时</option>
                <option value="paused">停下倒计时</option>
              </Select>
            </label>
          </>
        )}
      {confirmation}
      {primary && (sharedCount > 1 || !auto || optionalInput) && (
        <details>
          <summary>{sharedCount > 1 ? '共用确认按钮' : '确认按钮'}</summary>
          {
            <div>
              <SkinTools
                t={{
                  kind: 'select',
                  id: '_submit',
                  feedback: '',
                  rect: clip.rect,
                  name: a.submitLabel ?? defaultSubmit,
                  style: a.submitStyle,
                }}
                ui={area}
                change={({ style }) => patch({ submitStyle: style })}
              />
            </div>
          }
          {text('按钮文字', a.submitLabel ?? defaultSubmit, (submitLabel) => patch({ submitLabel }))}
        </details>
      )}

      {(clip.relatedMediaClipId ||
        nodes
          .find((n) => n.id === nodeId)
          ?.data.timeline?.tracks.some((tr) =>
            tr.clips.some((c) => c.type === 'video' || c.type === 'image'),
          )) && (
        <label>
          关联画面
          <select
            value={clip.relatedMediaClipId ?? ''}
            onChange={(e) =>
              onChange({
                ...clip,
                relatedMediaClipId: e.target.value || undefined,
                reviewRequired: undefined,
              })
            }
          >
            <option value="">未关联</option>
            {nodes
              .find((n) => n.id === nodeId)
              ?.data.timeline?.tracks.flatMap((tr) =>
                tr.clips
                  .filter((c) => c.type === 'video' || c.type === 'image')
                  .map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name}
                    </option>
                  )),
              )}
          </select>
        </label>
      )}
    </section>
  );
}

export function ActivityEditor(props: Parameters<typeof PausedEditor>[0]) {
  const a = props.clip.activity!;
  // Remove the connection for a deleted route only. Hidden tracks and unrelated exits keep their edges.
  const onChange = (next: TimelineInteractionClip) => {
    props.onChange(next);
    if (!next.activity) return;
    const retained = new Set(activityRoutes(next.activity).map((r) => r.id));
    for (const r of activityRoutes(a)) {
      if (!retained.has(r.id)) props.connect('activity:' + props.clip.id + ':' + r.id, null);
    }
  };
  const timeline = props.nodes.find((n) => n.id === props.nodeId)?.data.timeline;
  const owner = (id?: string) => {
    if (!id) return;
    for (const [index, track] of (timeline?.tracks ?? []).entries()) {
      const clip = track.clips.find((c) => c.id === id);
      if (clip?.type === 'button')
        return (clip.authorAlias || clip.label || clip.name || '互动') + ' · 第 ' + (index + 1) + ' 轨';
    }
  };
  const escapeOwner = owner(
    timeline?.tracks
      .flatMap((t) => t.clips)
      .find((c) => c.id !== props.clip.id && c.type === 'button' && c.activity?.escape)?.id,
  );
  if (a.version === 2 && a.kind === 'component' && a.manifest.sdkMajor === 1) {
    return <section className="ic-editor"><h3>{a.manifest.packageKey} · {a.manifest.packageVersion}</h3>
      <p role="alert">旧版玩法尚未转换，仅可查看。请取回源码更新为 SDK 2 后再替换。</p></section>;
  }
  if (a.version === 2 && a.kind === 'native')
    return <TemporalEditor {...props} onChange={onChange} escapeOwner={escapeOwner} activity={a} />;
  if (a.version === 2)
    return <ComponentEditor {...props} onChange={onChange} escapeOwner={escapeOwner} activity={a} />;
  const group =
    props.panel === 'leave' &&
    interactionGroups(timeline).find((g) => g.clips.some((c) => c.id === props.clip.id));
  const cancelOwner = group
    ? owner(
        group.clips.find((c) => c.id !== props.clip.id && c.activity?.version === 1 && c.activity.cancel)?.id,
      )
    : undefined;
  return <PausedEditor {...props} onChange={onChange} escapeOwner={escapeOwner} cancelOwner={cancelOwner} />;
}
