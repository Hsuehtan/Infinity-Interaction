'use client';
import React, { useState } from 'react';
import {
  temporalDiagnostics,
  temporalSchema,
  type TemporalActivity,
  type TemporalTarget,
} from '@/shared/temporal';
import { targetRect } from '@/shared/temporalRuntime.mjs';
import type {
  AppEdge,
  AppNode,
  TimelineInteractionClip,
  TimelineMediaClip,
  OpenFMVAsset,
  OverlayRect,
} from '../../../_types';

type Props = {
  activity: TemporalActivity;
  clip: TimelineInteractionClip;
  onChange: (c: TimelineInteractionClip) => void;
  time?: number;
  nodes: AppNode[];
  edges: AppEdge[];
  nodeId: string;
  assets: OpenFMVAsset[];
  connect: (id: string, to: string | null) => void;
};
const uid = () => crypto.randomUUID();
const round = (x: number) => Math.round(x * 100) / 100;
const timing = (t: TemporalTarget, duration: number) => t.window ?? [0, duration];
const field = (name: string, value: string | number, set: (s: string) => void) => (
  <label>
    {name}
    <input
      key={value}
      type={typeof value === 'number' ? 'number' : 'text'}
      step=".01"
      defaultValue={value}
      onBlur={(e) => {
        if (e.target.value !== String(value)) set(e.target.value);
      }}
    />
  </label>
);
const number = (name: string, value: number, set: (n: number) => void) =>
  field(name, value, (s) => set(s === '' ? NaN : +s));
const dimensions = (r: OverlayRect, save: (r: OverlayRect) => void) => (
  <div className="ic-pair">
    {(['x', 'y', 'width', 'height'] as const).map((key, i) => (
      <React.Fragment key={key}>
        {number(['左', '上', '宽', '高'][i] + ' (%)', round(r[key] * 100), (v) =>
          save({ ...r, [key]: v / 100 }),
        )}
      </React.Fragment>
    ))}
  </div>
);
export function sourceTimeAt(
  source: Pick<TimelineMediaClip, 'freezeFrameTime' | 'sourceStart' | 'startTime' | 'playbackRate'>,
  time: number,
) {
  return (
    source.freezeFrameTime ??
    (source.sourceStart ?? 0) + Math.max(0, time - source.startTime) * (source.playbackRate ?? 1)
  );
}
export function keyAt(t: TemporalTarget, time: number, rect: OverlayRect) {
  return [...(t.frames ?? []).filter((k) => k.time !== time), { time, rect }].sort((a, b) => a.time - b.time);
}
export function TemporalEditor({
  activity: a,
  clip,
  onChange,
  time = clip.startTime,
  nodes,
  nodeId,
  edges,
  assets,
  connect,
}: Props) {
  const [error, fail] = useState('');
  const [preview, setPreview] = useState(0);
  const local = round(time - clip.startTime);
  const issues = temporalDiagnostics(a, clip.duration, clip.startTime);
  const change = (fields: Partial<TemporalActivity>) => {
    const result = temporalSchema.safeParse({ ...a, ...fields });
    if (!result.success) {
      fail(result.error.issues[0].message);
      return;
    }
    fail('');
    onChange({ ...clip, activity: result.data, pauseOnShow: result.data.mode === 'paused' });
  };
  const update = (t: TemporalTarget, patch: Partial<TemporalTarget>) =>
    change({ targets: a.targets.map((x) => (x.id === t.id ? { ...t, ...patch } : x)) });
  const c = a.completion;
  const selected = 'sequence' in c ? c.sequence : 'allOf' in c ? c.allOf : [];
  const ids = a.targets.map((t) => t.id);
  const group = (order: string[]) =>
    change({ completion: 'sequence' in c ? { sequence: order } : { allOf: order } });
  const media =
    nodes
      .find((n) => n.id === nodeId)
      ?.data.timeline?.tracks.flatMap((tr) => tr.clips)
      .filter((x): x is TimelineMediaClip => x.type === 'video' || x.type === 'image') ?? [];
  const source = media.find((x) => x.id === clip.relatedMediaClipId);
  return (
    <section className="ic-editor">
      <h3>
        播放窗口 · {clip.startTime}–{round(clip.startTime + clip.duration)} 秒
      </h3>
      {field('片段提示', clip.label, (s) => {
        if (s.trim()) onChange({ ...clip, name: s.trim(), label: s.trim() });
      })}
      <div className="ic-pair">
        {number('起点 / 秒', clip.startTime, (n) => {
          if (n >= 0 && n + clip.duration <= 86400) onChange({ ...clip, startTime: round(n) });
        })}
        {number('占轨 / 秒', clip.duration, (n) => {
          if (n >= 0.1 && n + clip.startTime <= 86400) onChange({ ...clip, duration: round(n) });
        })}
      </div>
      <label>
        时间模式
        <select value={a.mode} onChange={(e) => change({ mode: e.target.value as TemporalActivity['mode'] })}>
          <option value="playing">播放中 · 媒体计时</option>
          <option value="paused">停帧 · 前台计时</option>
        </select>
      </label>
      <label>
        关联画面
        <select
          value={clip.relatedMediaClipId ?? ''}
          onChange={(e) =>
            onChange({
              ...clip,
              relatedMediaClipId: e.target.value || undefined,
              reviewRequired: e.target.value ? 'position' : undefined,
            })
          }
        >
          <option value="">未关联</option>
          {media.map((m) => (
            <option key={m.id} value={m.id}>
              {m.name}
            </option>
          ))}
        </select>
      </label>
      {source && (
        <span>
          播放头 {round(time)} 秒 · 源位置 {round(sourceTimeAt(source, time))} 秒
        </span>
      )}
      {clip.reviewRequired && (
        <button onClick={() => onChange({ ...clip, reviewRequired: undefined })}>已复核位置及时机</button>
      )}
      <label>
        完成条件
        <select
          value={Object.keys(c)[0]}
          onChange={(e) =>
            change({
              completion:
                e.target.value === 'any'
                  ? { any: true }
                  : e.target.value === 'count'
                    ? { count: 1 }
                    : e.target.value === 'sequence'
                      ? { sequence: ids }
                      : { allOf: ids },
            })
          }
        >
          <option value="any">任意一个</option>
          <option value="count">不同目标数量</option>
          <option value="allOf">收齐指定目标</option>
          <option value="sequence">按顺序完成</option>
        </select>
      </label>
      {'count' in c && number('目标数量', c.count, (count) => change({ completion: { count } }))}
      {!!selected.length && (
        <div>
          <p>未勾选的目标可跳过</p>
          {a.targets.map((t) => {
            const index = selected.indexOf(t.id);
            return (
              <div key={t.id}>
                <label>
                  <input
                    type="checkbox"
                    checked={index >= 0}
                    onChange={() =>
                      group(index >= 0 ? selected.filter((k) => k !== t.id) : [...selected, t.id])
                    }
                  />{' '}
                  {'sequence' in c && index >= 0 ? index + 1 + ' · ' : ''}
                  {t.name}
                </label>
                {'sequence' in c && index > 0 && (
                  <button
                    onClick={() => {
                      const order = [...selected];
                      order.splice(index, 1);
                      order.splice(index - 1, 0, t.id);
                      group(order);
                    }}
                  >
                    提前一步
                  </button>
                )}
              </div>
            );
          })}
        </div>
      )}
      {(error || issues.length > 0) && <div role="alert">{error || issues.join('；')}</div>}
      <span>子窗与轨迹时间相对片段起点。拖动画面目标可调整位置。</span>
      {a.targets.map((t, i) => {
        const [from, to] = timing(t, clip.duration);
        const hold = t.action === 'hold';
        return (
          <details key={t.id} open={a.targets.length === 1}>
            <summary>
              {i + 1} · {t.name} · {from}–{to} 秒
            </summary>
            {field('动作提示', t.name, (name) => update(t, { name }))}
            <label>
              操作
              <select
                value={hold ? t.trigger : 'tap'}
                onChange={(e) =>
                  update(
                    t,
                    e.target.value === 'tap'
                      ? { action: 'tap', holdSec: undefined, trigger: undefined, releaseBeforeSec: undefined }
                      : {
                          action: 'hold',
                          holdSec: t.holdSec ?? 0.8,
                          trigger: e.target.value as 'threshold' | 'release',
                          releaseBeforeSec:
                            e.target.value === 'release' ? round((t.holdSec ?? 0.8) + 0.4) : undefined,
                        },
                  )
                }
              >
                <option value="tap">点按</option>
                <option value="threshold">按住达标</option>
                <option value="release">蓄力后松开</option>
              </select>
            </label>
            {hold && (
              <>
                <div className="ic-pair">
                  {number('按住秒数', t.holdSec!, (holdSec) => update(t, { holdSec }))}
                  {t.trigger === 'release' &&
                    number('松开上界', t.releaseBeforeSec!, (releaseBeforeSec) =>
                      update(t, { releaseBeforeSec }),
                    )}
                </div>
                <label>
                  进度样式
                  <select
                    value={t.progress ?? 'bar'}
                    onChange={(e) => update(t, { progress: e.target.value as 'bar' | 'ring' })}
                  >
                    <option value="bar">横条</option>
                    <option value="ring">圆环</option>
                  </select>
                </label>
              </>
            )}
            <div className="ic-pair">
              {number('开始', from, (v) => update(t, { window: [v, to] }))}
              {number('结束', to, (v) => update(t, { window: [from, v] }))}
            </div>
            <button onClick={() => update(t, { window: undefined })}>跟随片段长度</button>
            {number('重叠优先级（大者优先）', t.priority ?? 0, (priority) => update(t, { priority }))}
            {field('命中反馈', t.feedback, (feedback) => update(t, { feedback }))}
            <label>
              短音效
              <select
                value={t.assetId ?? ''}
                onChange={(e) =>
                  update(t, {
                    assetId: e.target.value || undefined,
                    media: e.target.value ? 'audio' : undefined,
                  })
                }
              >
                <option value="">无音效</option>
                {assets
                  .filter((item) => item.type === 'audio')
                  .map((item) => (
                    <option key={item.id} value={item.id}>
                      {item.name}
                    </option>
                  ))}
              </select>
            </label>
            {!t.frames?.length && dimensions(t.rect, (rect) => update(t, { rect }))}
            <button
              disabled={local < 0 || local > clip.duration}
              onClick={() => update(t, { frames: keyAt(t, local, targetRect(t, local)) })}
            >
              在播放头添加关键帧 · {local} 秒
            </button>
            {t.frames?.map((f) => (
              <details key={f.time}>
                <summary>位置 · {f.time} 秒</summary>
                {number('片段内秒数', f.time, (time) =>
                  update(t, {
                    frames: t
                      .frames!.map((k) => (k === f ? { ...k, time } : k))
                      .sort((a, b) => a.time - b.time),
                  }),
                )}
                {dimensions(f.rect, (rect) => update(t, { frames: keyAt(t, f.time, rect) }))}
                <button
                  onClick={() =>
                    update(t, {
                      frames: t.frames!.length === 1 ? undefined : t.frames!.filter((k) => k !== f),
                    })
                  }
                >
                  删除关键帧
                </button>
              </details>
            ))}
            <label>
              外观预览
              <select value={preview} onChange={(e) => setPreview(+e.target.value)}>
                {['就绪', '按住中', '成功', '中断', '超时'].map((v, j) => (
                  <option key={v} value={j}>
                    {v}
                  </option>
                ))}
              </select>
            </label>
            <div style={{ padding: 8, background: '#151d26', borderRadius: 8, color: '#fff' }}>
              {
                [t.name, '保持按住', '✓ ' + (t.feedback || t.name), '↻ 已中断，请重试', '已错过操作时机'][
                  preview
                ]
              }
              {hold &&
                preview === 1 &&
                (t.progress === 'ring' ? <span> ◕</span> : <progress max={100} value={65} />)}
            </div>
            <button
              disabled={a.targets.length === 1}
              onClick={() =>
                change({
                  targets: a.targets.filter((x) => x.id !== t.id),
                  completion: { any: true },
                  exits: a.exits.filter((x) => x.when?.field !== t.id),
                })
              }
            >
              删除目标并重置完成条件
            </button>
          </details>
        );
      })}
      <button
        disabled={a.targets.length >= 32}
        onClick={() =>
          change({
            targets: [
              ...a.targets,
              {
                id: uid(),
                kind: 'inspect',
                name: '轻触查看',
                feedback: '已查看',
                action: 'tap',
                rect: { x: 0.07, y: 0.34, width: 0.21, height: 0.24 },
              },
            ],
          })
        }
      >
        ＋ 目标
      </button>
      <h3>结算与分流</h3>
      {field('成功里程碑（同局一次）', a.milestone ?? '', (s) => change({ milestone: s || undefined }))}
      {[...a.exits, a.timeout, ...(a.escape ? [a.escape] : [])].map((r) => {
        const id = 'activity:' + clip.id + ':' + r.id;
        const changeRoute = (patch: Partial<TemporalActivity['exits'][number]>) =>
          change(
            r === a.escape
              ? { escape: { ...r, ...patch } }
              : r === a.timeout
                ? { timeout: { ...r, ...patch } }
                : { exits: a.exits.map((x) => (x.id === r.id ? { ...x, ...patch } : x)) },
          );
        const when = a.exits.find((x) => x.id === r.id)?.when;
        const resume = 'resume' in r && r.resume;
        return (
          <details key={id} open>
            <summary>
              {r === a.escape ? '常驻退出' : r === a.timeout ? '超时' : when ? '指定目标命中时' : '默认成功'}
            </summary>
            {field('出口名', r.name, (name) => changeRoute({ name }))}
            {when && (
              <select
                aria-label="条件目标"
                value={when.field}
                onChange={(e) => changeRoute({ when: { field: e.target.value, equals: true } })}
              >
                {a.targets.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.name}
                  </option>
                ))}
              </select>
            )}
            <select
              aria-label="去向"
              value={
                resume
                  ? 'resume'
                  : (edges.find((e) => e.source === nodeId && e.sourceHandle === id)?.target ?? '')
              }
              onChange={(e) => {
                if (resume || e.target.value === 'resume')
                  changeRoute({ resume: e.target.value === 'resume' });
                else connect(id, e.target.value || null);
              }}
            >
              {r !== a.escape && <option value="resume">原片续播</option>}
              <option value="">待连接</option>
              {!resume &&
                nodes
                  .filter((n) => n.id !== nodeId)
                  .map((n) => (
                    <option key={n.id} value={n.id}>
                      {n.data.title}
                    </option>
                  ))}
            </select>
            {(!!when || r === a.escape) && (
              <button
                onClick={() =>
                  change(
                    r === a.escape ? { escape: undefined } : { exits: a.exits.filter((x) => x.id !== r.id) },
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
        onClick={() =>
          change({
            exits: [
              ...a.exits.slice(0, -1),
              { id: uid(), name: '已查验', when: { field: ids[0], equals: true } },
              a.exits.at(-1)!,
            ],
          })
        }
      >
        ＋ 成功条件
      </button>
      {!a.escape && (
        <button onClick={() => change({ escape: { id: uid(), name: '安静结束' } })}>＋ 常驻退出</button>
      )}
    </section>
  );
}

export function reviewChangedWindow(
  before: import('../../../_types').NodeTimeline,
  after: import('../../../_types').NodeTimeline,
) {
  const old = new Map(before.tracks.flatMap((t) => t.clips).map((c) => [c.id, c]));
  const clips = after.tracks.flatMap((t) => t.clips);
  const mediaChanged = new Set(
    clips
      .filter((c) => {
        const was = old.get(c.id);
        if (
          !was ||
          c.type === 'button' ||
          c.type === 'achievement' ||
          was.type === 'button' ||
          was.type === 'achievement'
        )
          return false;
        return (
          was.assetId !== c.assetId ||
          was.startTime !== c.startTime ||
          was.duration !== c.duration ||
          was.sourceStart !== c.sourceStart ||
          was.sourceDuration !== c.sourceDuration ||
          was.playbackRate !== c.playbackRate ||
          was.freezeFrameTime !== c.freezeFrameTime ||
          was.rotation !== c.rotation ||
          JSON.stringify(was.rect) !== JSON.stringify(c.rect)
        );
      })
      .map((c) => c.id),
  );
  const changed = clips.filter((c) => {
    const was = old.get(c.id);
    if (!was || c.type !== 'button' || c.activity?.version !== 2 || c.activity.kind !== 'native')
      return false;
    return (
      was.startTime !== c.startTime ||
      was.duration !== c.duration ||
      (c.relatedMediaClipId && mediaChanged.has(c.relatedMediaClipId))
    );
  });
  if (!changed.length) return after;
  const ids = new Set(changed.map((c) => c.id));
  return {
    ...after,
    tracks: after.tracks.map((t) => ({
      ...t,
      clips: t.clips.map((c) => (ids.has(c.id) ? { ...c, reviewRequired: 'position' as const } : c)),
    })),
  };
}
