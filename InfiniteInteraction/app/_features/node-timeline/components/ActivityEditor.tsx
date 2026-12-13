'use client';
import React, { useRef, useState } from 'react';
import {
  activitySchema,
  activityRoutes,
  defaultActivity,
  presets,
  type ActivityV1 as Activity,
  type ActivityTarget,
} from '../../../../shared/activity';
import type { AppEdge, AppNode, TimelineInteractionClip, OpenFMVAsset, OverlayRect } from '../../../_types';
import { createInteractionClip } from '../schema';
import './activity-editor.css';
import {defaultTemporal} from '@/shared/temporal';
import {targetRect} from '@/shared/temporalRuntime.mjs';
import {ComponentEditor,ComponentArea} from './ComponentEditor';
import {TemporalEditor,keyAt} from './TemporalEditor';

const names = {
  inspect: '同镜查验',
  paint: '试色对照',
  form: '填写资料',
  place: '拖放物件',
  sequence: '按序操作',
  adjust: '分档调节',
  review: '结果回看',
};
const kinds = {
  inspect: '查验',
  text: '短文本',
  number: '数字',
  color: '颜色',
  select: '选项',
  mark: '标记',
  place: '放置',
  step: '顺序',
  level: '档位',
  display: '显示结果',
};
const defaults = {
  inspect: 'inspect',
  paint: 'color',
  form: 'text',
  place: 'place',
  sequence: 'step',
  adjust: 'level',
  review: 'display',
} as const;
const uid = () => crypto.randomUUID();
function target(kind: ActivityTarget['kind'], i: number, source?: ActivityTarget['source']): ActivityTarget {
  const t: ActivityTarget = {
    id: uid(),
    kind,
    name: kinds[kind] + (i + 1),
    feedback: '',
    rect: { x: 0.05 + (i % 3) * 0.31, y: 0.16 + (Math.floor(i / 3) % 3) * 0.21, width: 0.28, height: 0.18 },
  };
  if (['color', 'select', 'level'].includes(kind))
    t.options = ['#ca604f', '#2f7788', '#edbc59'].map((color, j) => ({
      id: uid(),
      label: '选项' + (j + 1),
      color: kind === 'color' ? color : undefined,
    }));
  if (kind === 'place') {
    t.max = 5;
    t.drop = { x: 0.57, y: 0.45, width: 0.28, height: 0.2 };
  }
  if (kind === 'display') t.source = source;
  return t;
}
export function makeActivity(
  preset: Activity['preset']|'playing',
  time: number,
  duration: number,
  source?: ActivityTarget['source'],
): TimelineInteractionClip {
  if(preset==='playing'){
    const clip=createInteractionClip('button', Math.min(time, Math.max(0, duration - 0.1)), duration);
    return {...clip,label:'播放中互动',name:'播放中互动',activity:defaultTemporal(uid(),clip.duration)};
  }
  const activity = defaultActivity(uid());
  activity.preset = preset;
  if (preset !== 'inspect') {
    activity.targets = Array.from(
      { length: preset === 'sequence' ? 3 : preset === 'paint' ? 2 : 1 },
      (_, i) => target(defaults[preset], i, source),
    );
    if (preset === 'sequence') activity.sequence = activity.targets.map((t) => t.id);
    if (preset === 'review') activity.minimum = 0;
  }
  return {
    ...createInteractionClip('button', Math.min(time, Math.max(0, duration - 0.1)), duration),
    activity,
    name: names[preset],
    label: names[preset],
    pauseOnShow: true,
  };
}
export function ActivityLibrary({
  add,
  hasSource,
}: {
  add: (preset: Activity['preset']|'playing') => void;
  hasSource: boolean;
}) {
  return (
    <>
      <h4>持续互动</h4>
      <button type="button" className="ic-add ic-timed-add" onClick={()=>add('playing')}>播放中 · 点按与长按<span>＋</span></button>
      <h4>停帧互动</h4>
      {presets.map((p) => (
        <button
          type="button"
          className="ic-add"
          disabled={p === 'review' && !hasSource}
          key={p}
          onClick={() => add(p)}
        >
          {names[p]}
          <span>{p === 'review' && !hasSource ? '先创建来源' : '＋'}</span>
        </button>
      ))}
    </>
  );
}

type Props = { time?:number;clip: TimelineInteractionClip; onChange: (c: TimelineInteractionClip) => void };
export function TargetOverlay({ clip,time=clip.startTime, onChange }: Props) {
  const drag = useRef<{ x: number; y: number; rect: OverlayRect } | null>(null);
  const [preview, setPreview] = useState<{ id: string; rect: OverlayRect }>();
  const a = clip.activity!;
  if (!('targets' in a)) return <ComponentArea clip={clip} onChange={onChange}/>;
  const local=time-clip.startTime;
  const at=Math.round(local*100)/100;
  if(a.version===2&&(local<0||local>=clip.duration))return null;
  return <>
    {a.version===2&&a.targets.some(t=>t.frames?.length)&&
      <svg aria-hidden="true" className="absolute inset-0 pointer-events-none z-30 w-full h-full" viewBox="0 0 100 100" preserveAspectRatio="none">
        {a.targets.map(t=>t.frames?.length?<polyline key={t.id} points={t.frames.map(({rect:r})=>[(r.x+r.width/2)*100,(r.y+r.height/2)*100].join(',')).join(' ')} fill="none" stroke="#8ef3db" strokeDasharray="5 4" strokeWidth="2" vectorEffect="non-scaling-stroke"/>:null)}
      </svg>}
    {a.targets.map((t) => {
    if('action'in t&&t.window&&(local<t.window[0]||local>=t.window[1]))return null;
    const actual=targetRect(t,local);
    const r = preview?.id === t.id ? preview.rect : actual;
    return (
      <button
        key={t.id}
        className="ic-zone"
        style={{
          left: r.x * 100 + '%',
          top: r.y * 100 + '%',
          width: r.width * 100 + '%',
          height: r.height * 100 + '%',
        }}
        onPointerDown={(e) => {
          e.stopPropagation();
          e.currentTarget.setPointerCapture(e.pointerId);
          drag.current = { x: e.clientX, y: e.clientY, rect: actual };
        }}
        onPointerMove={(e) => {
          const start = drag.current;
          if (!start || !e.currentTarget.hasPointerCapture(e.pointerId)) return;
          const box = e.currentTarget.parentElement!.getBoundingClientRect();
          setPreview({
            id: t.id,
            rect: {
              ...r,
              x: Math.max(0, Math.min(1 - r.width, start.rect.x + (e.clientX - start.x) / box.width)),
              y: Math.max(0, Math.min(1 - r.height, start.rect.y + (e.clientY - start.y) / box.height)),
            },
          });
        }}
        onPointerCancel={() => {
          drag.current = null;
          setPreview(undefined);
        }}
        onPointerUp={() => {
          if (preview && drag.current)
            onChange({
              ...clip,
              activity: a.version===2?{...a,targets:a.targets.map(x=>x.id!==t.id?x:x.frames?.length?{...x,frames:keyAt(x,at,r)}:{...x,rect:r})}:{
                ...a,
                targets: a.targets.map((item) => (item.id === t.id ? { ...item, rect: r } : item)),
              },
            });
          drag.current = null;
          setPreview(undefined);
        }}
      >
        {t.name}
      </button>
    );
  })}</>;
}
type Source = { name: string; record: string; field: string };
export function activitySources(nodes: AppNode[]): Source[] {
  return nodes.flatMap(
    (n) =>
      n.data.timeline?.tracks.flatMap((track) =>
        track.clips.flatMap((c) =>
          c.type === 'button' && c.activity?.version===1
            ? c.activity.targets
                .filter((t) => t.kind !== 'display')
                .map((t) => ({
                  name: n.data.title + ' / ' + c.label + ' / ' + t.name,
                  record: c.activity!.record,
                  field: t.id,
                }))
            : [],
        ),
      ) ?? [],
  );
}
type Route = Activity['exits'][number];
function PausedEditor({
  clip,
  onChange,
  nodes,
  edges,
  nodeId,
  assets,
  connect,
}: Props & {
  nodes: AppNode[];
  edges: AppEdge[];
  nodeId: string;
  assets: OpenFMVAsset[];
  connect: (id: string, to: string | null) => void;
}) {
  const a = clip.activity as Activity;
  const sources = activitySources(nodes).filter((s) => s.record !== a.record);
  const [error, fail] = useState('');
  function patch(fields: Partial<Activity>) {
    const next = { ...a, ...fields };
    if (fields.targets)
      next.sequence = next.targets.some((t) => t.kind === 'step')
        ? next.targets.filter((t) => t.kind === 'step').map((t) => t.id)
        : undefined;
    const result = activitySchema.safeParse(next);
    if (!result.success) {
      fail(result.error.issues[0].message);
      return;
    }
    fail('');
    onChange({ ...clip, activity: result.data });
  }
  const update = (id: string, data: Partial<ActivityTarget>) =>
    patch({ targets: a.targets.map((t) => (t.id === id ? { ...t, ...data } : t)) });
  const text = (label: string, value: string, save: (s: string) => void) => (
    <label>
      {label}
      <input
        key={value}
        defaultValue={value}
        onBlur={(e) => {
          if (e.target.value !== value) save(e.target.value);
        }}
      />
    </label>
  );
  const number = (label: string, value: number, save: (n: number) => void) => (
    <label>
      {label}
      <input
        key={value}
        type="number"
        step=".01"
        defaultValue={value}
        onBlur={(e) => {
          if (e.target.valueAsNumber !== value && Number.isFinite(e.target.valueAsNumber))
            save(e.target.valueAsNumber);
        }}
      />
    </label>
  );
  const rect = (r: OverlayRect, save: (v: OverlayRect) => void) => (
    <div className="ic-pair">
      {(['x', 'y', 'width', 'height'] as const).map((k, i) => (
        <React.Fragment key={k}>
          {number(['左', '上', '宽', '高'][i] + ' %', +(r[k] * 100).toFixed(2), (v) =>
            save({ ...r, [k]: v / 100 }),
          )}
        </React.Fragment>
      ))}
    </div>
  );
  const guard = (when: Route['when'], save: (v: Route['when']) => void, exclude?: string) => {
    const field = a.targets.find((t) => t.id === when?.field);
    return (
      <>
        <label>
          前置条件
          <select
            value={when?.field ?? ''}
            onChange={(e) => {
              const t = a.targets.find((x) => x.id === e.target.value);
              save(
                t
                  ? {
                      field: t.id,
                      equals:
                        t.options?.[0].id ??
                        (['place', 'number'].includes(t.kind) ? 1 : t.kind === 'text' ? '文字' : true),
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
          (field.options ? (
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
  return (
    <section className="ic-editor">
      <h3>{names[a.preset]} · 停帧</h3>
      {text('操作提示', clip.label, (label) => onChange({ ...clip, label, name: label }))}
      <div className="ic-pair">
        {number('起点 / 秒', clip.startTime, (startTime) =>
          onChange({ ...clip, startTime: Math.max(0, startTime) }),
        )}
        {number('占轨 / 秒', clip.duration, (duration) =>
          onChange({ ...clip, duration: Math.max(0.1, duration) }),
        )}
      </div>
      {error && <p role="alert">{error}</p>}
      {a.targets.map((t, i) => (
        <details key={t.id} open={i === 0}>
          <summary>
            {i + 1} · {t.name} / {kinds[t.kind]}
          </summary>
          {text('对象名称', t.name, (name) => update(t.id, { name }))}
          {text('即时反馈', t.feedback, (feedback) => update(t.id, { feedback }))}
          {rect(t.rect, (r) => update(t.id, { rect: r }))}
          {guard(t.when, (when) => update(t.id, { when }), t.id)}
          {t.kind !== 'display' && (
            <label>
              <input
                type="checkbox"
                checked={!!t.required}
                onChange={(e) => update(t.id, { required: e.target.checked })}
              />
              提交前必做
            </label>
          )}
          {t.kind === 'inspect' && (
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
                <option value="">仅反馈</option>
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
          {['select', 'level'].includes(t.kind) && (
            <label>
              允许提交的选项
              <select
                value={t.accept?.[0] ?? ''}
                onChange={(e) => update(t.id, { accept: e.target.value ? [e.target.value] : undefined })}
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
          {t.kind === 'text' && (
            <>
              {number('字数上限', t.maxLength ?? 120, (maxLength) => update(t.id, { maxLength }))}
              {text('禁用名称（逗号分隔）', t.forbidden?.join(',') ?? '', (v) =>
                update(t.id, { forbidden: v.split(/[,，]/).filter(Boolean) }),
              )}
            </>
          )}
          {t.kind === 'number' && number('下限', t.min ?? -1e9, (min) => update(t.id, { min }))}
          {['number', 'place'].includes(t.kind) &&
            number('上限', t.max ?? 1e9, (max) => update(t.id, { max }))}
          {t.kind === 'place' && !t.options && (
            <button onClick={() => update(t.id, { options: [{ id: '1', label: '第 1 次' }] })}>
              按放置次数显示状态图
            </button>
          )}
          {t.drop && <>放置区域{rect(t.drop, (drop) => update(t.id, { drop }))}</>}
          {t.options?.map((o, j) => {
            const set = (v: Partial<typeof o>) =>
              update(t.id, {
                options: t.options!.map((item) => (item.id === o.id ? { ...item, ...v } : item)),
              });
            return (
              <div key={o.id}>
                {text('选项 ' + (j + 1), o.label, (label) => set({ label }))}
                {o.color && (
                  <input type="color" defaultValue={o.color} onBlur={(e) => set({ color: e.target.value })} />
                )}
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
                        set({ transition: e.target.value ? { assetId: e.target.value } : undefined })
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
                <button
                  onClick={() => update(t.id, { options: t.options!.filter((item) => item.id !== o.id) })}
                >
                  删除选项
                </button>
              </div>
            );
          })}
          {t.options && (
            <button
              onClick={() =>
                update(t.id, {
                  options: [
                    ...t.options!,
                    {
                      id: t.kind === 'place' ? String(Math.max(...t.options!.map((o) => +o.id)) + 1) : uid(),
                      label: '新选项',
                      color: t.kind === 'color' ? '#ffffff' : undefined,
                    },
                  ],
                })
              }
            >
              ＋ 选项
            </button>
          )}
          {t.source && (
            <>
              <select
                value={t.source.record + ':' + t.source.field}
                onChange={(e) => {
                  const [record, field] = e.target.value.split(':');
                  const producer = nodes
                    .flatMap((n) => n.data.timeline?.tracks.flatMap((tr) => tr.clips) ?? [])
                    .find((c) => c.type === 'button' && c.activity?.record === record);
                  const options =
                    producer?.type === 'button' && producer.activity?.version===1
                      ? producer.activity?.targets
                          .find((x) => x.id === field)
                          ?.options?.map((o) => ({ ...o, transition: undefined }))
                      : undefined;
                  update(t.id, { source: { ...t.source!, record, field }, options });
                }}
              >
                {sources.map((s) => (
                  <option key={s.record + s.field} value={s.record + ':' + s.field}>
                    {s.name}
                  </option>
                ))}
              </select>
              {text('缺值提示', t.source.empty, (empty) => update(t.id, { source: { ...t.source!, empty } }))}
            </>
          )}
          <button
            disabled={!i}
            onClick={() => {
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
                minimum: Math.min(a.minimum ?? 0, a.targets.length - 1),
              })
            }
          >
            删除对象
          </button>
        </details>
      ))}
      <select
        value=""
        aria-label="添加对象"
        onChange={(e) => {
          const s = sources[0];
          patch({
            targets: [
              ...a.targets,
              target(
                e.target.value as ActivityTarget['kind'],
                a.targets.length,
                s && { record: s.record, field: s.field, empty: '尚未填写' },
              ),
            ],
          });
        }}
      >
        <option value="" disabled>
          ＋ 添加对象
        </option>
        {Object.entries(kinds).map(([k, v]) => (
          <option key={k} value={k} disabled={k === 'display' && !sources.length}>
            {v}
          </option>
        ))}
      </select>
      {a.preset === 'paint' && (
        <label>
          只改一处的原稿
          <select
            value={a.compareTo ?? ''}
            onChange={(e) => {
              const original = nodes
                .flatMap((n) => n.data.timeline?.tracks.flatMap((tr) => tr.clips) ?? [])
                .find((c) => c.type === 'button' && c.activity?.record === e.target.value);
              if (original?.type === 'button' && original.activity?.version===1)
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
                    c.type === 'button' && c.activity?.version===1 && c.activity.preset === 'paint' && c.id !== clip.id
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
      <label>
        关联画面
        <select
          value={clip.relatedMediaClipId ?? ''}
          onChange={(e) =>
            onChange({ ...clip, relatedMediaClipId: e.target.value || undefined, reviewRequired: undefined })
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
      {clip.reviewRequired && (
        <button onClick={() => onChange({ ...clip, reviewRequired: undefined })}>已复核画面位置与时机</button>
      )}
      <h3>提交与出口</h3>
      {number('至少完成几处', a.minimum ?? 0, (minimum) => patch({ minimum }))}
      {text('提交按钮', a.submitLabel ?? '继续', (submitLabel) => patch({ submitLabel }))}
      {text('本局一次性里程碑', a.milestone ?? '', (v) => patch({ milestone: v || undefined }))}
      {activityRoutes(a).map((r) => {
        const id = 'activity:' + clip.id + ':' + r.id;
        const change = (v: Partial<Route>) =>
          patch(
            r === a.cancel
              ? { cancel: { ...r, ...v } }
              : r === a.escape
                ? { escape: { ...r, ...v } }
                : { exits: a.exits.map((x) => (x.id === r.id ? { ...r, ...v } : x)) },
          );
        return (
          <details key={r.id} open>
            <summary>
              {r === a.escape ? '常驻退出' : r === a.cancel ? '取消' : r.when ? '条件跳转' : '默认出口'}
            </summary>
            {text('出口名', r.name, (name) => change({ name }))}
            {r.when && guard(r.when, (when) => change({ when }))}
            <select
              aria-label="去向"
              value={
                r.resume
                  ? 'resume'
                  : (edges.find((e) => e.source === nodeId && e.sourceHandle === id)?.target ?? '')
              }
              onChange={(e) => {
                if (e.target.value === 'resume' || r.resume) change({ resume: e.target.value === 'resume' });
                else connect(id, e.target.value || null);
              }}
            >
              {r !== a.escape && <option value="resume">原片续播</option>}
              <option value="">待连接</option>
              {!r.resume &&
                nodes
                  .filter((n) => n.id !== nodeId)
                  .map((n) => (
                    <option key={n.id} value={n.id}>
                      {n.data.title}
                    </option>
                  ))}
            </select>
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
                删除出口
              </button>
            )}
          </details>
        );
      })}
      <button
        onClick={() => {
          const t = a.targets.find((t) => !['display', 'mark'].includes(t.kind));
          if (t)
            patch({
              exits: [
                ...a.exits.slice(0, -1),
                {
                  id: uid(),
                  name: '条件出口',
                  when: {
                    field: t.id,
                    equals:
                      t.options?.[0].id ??
                      (t.kind === 'text' ? '文字' : ['place', 'number'].includes(t.kind) ? 1 : true),
                  },
                },
                a.exits.at(-1)!,
              ],
            });
        }}
      >
        ＋ 条件出口
      </button>
      {!a.cancel && (
        <button onClick={() => patch({ cancel: { id: uid(), name: '取消', resume: true } })}>＋ 取消</button>
      )}
      {!a.escape && (
        <button onClick={() => patch({ escape: { id: uid(), name: '安静结束' } })}>＋ 常驻退出</button>
      )}
    </section>
  );
}

export function ActivityEditor(props: Parameters<typeof PausedEditor>[0]) {
  const a = props.clip.activity!;
  if (a.version === 2 && a.kind === 'native') return <TemporalEditor {...props} activity={a}/>;
  if(a.version===2)return <ComponentEditor {...props} activity={a}/>;
  return <PausedEditor {...props}/>;
}
