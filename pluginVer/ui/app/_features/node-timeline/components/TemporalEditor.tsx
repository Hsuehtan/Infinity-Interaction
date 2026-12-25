'use client';
import { sceneDestination } from './sceneDestination';
import ScoreEditor from './ScoreEditor';
import React, { useState } from 'react';
import { AreaOverlay, AreaTools, useAreas, type AreaUi } from './AreaEditor';
import { Switch } from '@/app/_components/ui/tabs';
import type { ActivityV1, ActivityTarget } from '@/shared/activity';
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
  panel?: string;
  definitions?: import('@/shared/achievements').AchievementDefinition[];
  escapeOwner?: string;
  onClose?: () => void;
  ui?: AreaUi;
  activity: TemporalActivity;
  clip: TimelineInteractionClip;
  onChange: (c: TimelineInteractionClip) => void;
  time?: number;
  nodes: AppNode[];
  edges: AppEdge[];
  nodeId: string;
  sceneCodes?: Map<string,string>;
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
  const { x, y, width, height } = rect;
  return [...(t.frames ?? []).filter((k) => k.time !== time), { time, rect: { x, y, width, height } }].sort(
    (a, b) => a.time - b.time,
  );
}
// Keep clip, record, object and exit IDs stable. Reject lossy conversions.
export function timedAreas(a: ActivityV1, mode: TemporalActivity['mode']): TemporalActivity | string {
  if (a.targets.some((t) => !['inspect', 'step'].includes(t.kind)))
    return '限时只支持点击区域，请将其他控件移至独立片段。';
  if (a.cancel || a.completion === 'submit') return '限时目标需自动完成，请先移除取消出口并启用自动完成。';
  if (a.targets.some((t) => t.detail)) return '请先将展示内容改为直接继续，再启用限时。';
  if (a.targets.some((t) => t.when || t.options || t.layer)) return '请先清除区域的前置条件和图层。';
  if (a.targets.some((t) => t.assetId && t.media !== 'audio'))
    return '限时支持短音效，请先移除图片或视频预览。';
  const required = a.targets.filter((t) => t.required).map((t) => t.id);
  if (
    (a.sequence && required.some((id) => !a.sequence?.includes(id))) ||
    ((a.sequence || required.length) && (a.minimum ?? 0) > (a.sequence?.length ?? required.length))
  )
    return '数量与必做条件组合无法直接转换，请先统一完成规则。';
  const result = temporalSchema.safeParse({
    version: 2,
    kind: 'native',
    record: a.record,
    submitStyle: a.submitStyle,
    submitLabel: a.submitLabel,
    mode,
    effects: a.effects,
    milestone: a.milestone,
    targets: a.targets.map(
      ({
        id,
        name,
        hint,
        label,
        disabled,
        style,
        hit,
        rect,
        feedback,
        errorHint,
        media,
        assetId,
        backgroundImageAssetId,
        keyframes,
        detail,
      }) => ({
        id,
        kind: 'inspect',
        action: 'tap',
        detail,
        name,
        hint,
        label,
        disabled,
        style,
        hit,
        rect,
        feedback,
        errorHint,
        media,
        assetId,
        backgroundImageAssetId,
        keyframes,
      }),
    ),
    completion: a.sequence
      ? { sequence: a.sequence }
      : required.length
        ? { allOf: required }
        : (a.minimum ?? 0) > 1
          ? { count: a.minimum }
          : { any: true },
    exits: a.exits,
    timeout: { id: uid(), name: '超时', resume: true },
    escape: a.escape && { id: a.escape.id, name: a.escape.name },
  });
  return result.success ? result.data : result.error.issues[0].message;
}
function visibleAt(a: TemporalActivity, local: number) {
  return a.targets
    .filter((t) => !t.window || (local >= t.window[0] && local < t.window[1]))
    .map((t) => {
      const { x, y, width, height } = targetRect(t, local);
      return { ...t, priority: t.priority ?? 0, rect: { x, y, width, height } };
    });
}
function shapeAt(
  t: TemporalTarget,
  shape: Pick<ActivityTarget, 'rect' | 'hit'>,
  local: number,
): TemporalTarget {
  if (!t.frames) return { ...t, ...shape };
  const current = targetRect(t, local);
  const changed = Object.keys(current).some(
    (key) => current[key as keyof OverlayRect] !== shape.rect[key as keyof OverlayRect],
  );
  return { ...t, hit: shape.hit, frames: changed ? keyAt(t, round(local), shape.rect) : t.frames };
}
export function TimedAreasOverlay({
  projectId,
  activity,
  ui,
  local,
  save,
}: {
  activity: TemporalActivity;
  projectId?: string | null;
  ui: AreaUi;
  local: number;
  save: (a: TemporalActivity) => void;
}) {
  const items = visibleAt(activity, local);
  if (!items.length) return null;
  return (
    <AreaOverlay
      toolbar
      projectId={projectId}
      localTime={local}
      items={items}
      ui={ui}
      save={(next) =>
        save({
          ...activity,
          targets: activity.targets.map((t) => {
            const item = next.find((n) => n.id === t.id);
            return item && item !== items.find((n) => n.id === t.id)
              ? {
                  ...((t.keyframes?.length || item.keyframes?.length) && !t.frames?.length
                    ? {
                        ...t,
                        hit: item.hit,
                        keyframes: item.keyframes,
                        rect: Object.fromEntries(
                          Object.entries(item.rect).map(([k, v]) => [
                            k,
                            item.keyframes?.some((f) => f.property === k)
                              ? t.rect[k as keyof OverlayRect]
                              : v,
                          ]),
                        ) as unknown as OverlayRect,
                      }
                    : shapeAt(t, { rect: item.rect, hit: item.hit }, local)),
                  label: item.label,
                  style: item.style,
                }
              : t;
          }),
        })
      }
    />
  );
}
export function TemporalEditor({
  panel,
  definitions = [],
  escapeOwner,
  ui,
  activity: a,
  clip,
  onChange,
  time = clip.startTime,
  nodes,
  nodeId,
  sceneCodes,
  edges,
  assets,
  connect,
}: Props) {
  const areaState = useAreas(clip.id);
  const area = ui ?? areaState;
  const [error, fail] = useState('');
  const [scoring, setScoring] = useState('');

  const local = round(time - clip.startTime);
  const zones = visibleAt(a, time - clip.startTime);
  const issues = temporalDiagnostics(a, clip.duration, clip.startTime);
  const change = (fields: Partial<TemporalActivity>) => {
    const result = temporalSchema.safeParse({ ...a, ...fields });
    if (!result.success) {
      fail(result.error.issues[0].message);
      return false;
    }
    fail('');
    onChange({ ...clip, activity: result.data, pauseOnShow: result.data.mode === 'paused' });
    return true;
  };
  const update = (t: TemporalTarget, patch: Partial<TemporalTarget>) =>
    change({ targets: a.targets.map((x) => (x.id === t.id ? { ...t, ...patch } : x)) });
  const memory = React.useRef(new Map<string, { count?: number; key?: string; label?: string }>());
  const [capture, setCapture] = useState('');
  const c = a.completion;
  const selected = 'sequence' in c ? c.sequence : 'allOf' in c ? c.allOf : [];
  const ids = a.targets.filter((t) => !t.disabled).map((t) => t.id);
  const group = (order: string[]) =>
    change({ completion: 'sequence' in c ? { sequence: order } : { allOf: order } });
  const media =
    nodes
      .find((n) => n.id === nodeId)
      ?.data.timeline?.tracks.flatMap((tr) => tr.clips)
      .filter((x): x is TimelineMediaClip => x.type === 'video' || x.type === 'image') ?? [];
  const multi = a.targets.length > 1;
  const source = media.find((x) => x.id === clip.relatedMediaClipId);
  const actionFields = (t: TemporalTarget) => {
    const [from, to] = timing(t, clip.duration);
    const initialHold = t.holdSec ?? Math.max(0.01, Math.min(0.8, Math.floor((to - from) * 50) / 100));

    const hold = t.action === 'hold';
    return (
      <>
        {' '}
        <label>
          操作
          <select
            aria-label="限时动作"
            value={hold ? t.trigger : t.key ? 'key' : (t.clickCount ?? 1) > 1 ? 'repeat' : 'once'}
            onChange={(e) => {
              const next = e.target.value;
              const prior = memory.current.get(t.id) ?? {};
              if (t.key) {
                prior.key = t.key;
                prior.label = t.keyLabel;
              }
              if ((t.clickCount ?? 1) > 1) prior.count = t.clickCount;
              memory.current.set(t.id, prior);
              const pressing = next === 'threshold' || next === 'release';
              update(t, {
                action: pressing ? 'hold' : 'tap',
                holdSec: pressing ? initialHold : undefined,
                trigger: pressing ? (next as TemporalTarget['trigger']) : undefined,
                releaseBeforeSec: next === 'release' ? round(initialHold + 0.4) : undefined,
                clickCount: pressing ? undefined : next === 'repeat' ? (prior.count ?? 5) : 1,
                key: next === 'key' ? (prior.key ?? 'Space') : undefined,
                keyLabel: next === 'key' ? (prior.label ?? 'Space') : undefined,
              });
            }}
          >
            <option value="once">单次点击</option>
            <option value="repeat">连续点击</option>
            <option value="key">按键</option>
            <option value="threshold">按住达标</option>
            <option value="release">蓄力后松开</option>
          </select>
        </label>
        {!hold && (
          <>
            {t.key && (
              <button
                type="button"
                aria-label="更改按键"
                onBlur={() => setCapture('')}
                onClick={() => setCapture(t.id)}
                onKeyDown={(e) => {
                  if (
                    capture !== t.id ||
                    e.nativeEvent.isComposing ||
                    e.keyCode === 229 ||
                    e.repeat ||
                    !e.code
                  )
                    return;
                  e.preventDefault();
                  e.stopPropagation();
                  setCapture('');
                  if (e.key === 'Escape') return;
                  update(t, {
                    key: e.code,
                    keyLabel: e.key === ' ' ? 'Space' : e.key.length === 1 ? e.key.toUpperCase() : e.key,
                  });
                }}
              >
                {capture === t.id ? '按下新键，Esc 取消' : '按键 · ' + (t.keyLabel || t.key)}
              </button>
            )}
            {(t.key || (t.clickCount ?? 1) > 1) &&
              number('需要次数', t.clickCount ?? 1, (clickCount) => update(t, { clickCount }))}
            {panel !== 'group' && (
              <>
                {' '}
                {field('操作提示', t.hint ?? '', (hint) => update(t, { hint: hint || undefined }))}
                <label className="ic-row">
                  显示提示
                  <Switch
                    checked={t.showCueLabel !== false}
                    onCheckedChange={(showCueLabel) => update(t, { showCueLabel })}
                  />
                </label>
              </>
            )}{' '}
          </>
        )}
        {panel !== 'group' && (
          <label className="ic-row">
            显示倒计时
            <Switch
              checked={t.showCountdown !== false}
              onCheckedChange={(showCountdown) => update(t, { showCountdown })}
            />
          </label>
        )}{' '}
        {hold && (
          <>
            <div className="ic-pair">
              {number('按住秒数', t.holdSec!, (holdSec) => update(t, { holdSec }))}
              {t.trigger === 'release' &&
                number('松开上界', t.releaseBeforeSec!, (releaseBeforeSec) =>
                  update(t, { releaseBeforeSec }),
                )}
            </div>
            {panel !== 'group' && (
              <details>
                <summary>进度样式 · {t.progress === 'ring' ? '圆环' : '横条'}</summary>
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
              </details>
            )}{' '}
          </>
        )}
      </>
    );
  };
  if (panel === 'group')
    return (
      <section className="ic-editor">
        <p className="ic-note">在目标有效时间内完成操作即成功，片段结束仍未完成则超时。</p>
        {ids.length > 1 && (
          <>
            <label>
              完成条件
              <select
                aria-label="完成条件"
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
                <option value="any">任做一项</option>
                <option value="count">至少…项</option>
                <option value="allOf">做完指定操作</option>
                <option value="sequence">按顺序点</option>
              </select>
            </label>
            {'count' in c && number('目标数量', c.count, (count) => change({ completion: { count } }))}
            {!!selected.length && (
              <div>
                <p>未勾选的目标可跳过</p>
                {a.targets
                  .filter((t) => !t.disabled)
                  .map((t) => {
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
          </>
        )}{' '}
        {a.targets
          .filter((t) => !t.disabled)
          .map((t) => {
            const [from, to] = timing(t, clip.duration);
            const heading = (t.authorAlias || t.name) + ' · ' + from + '–' + to + ' 秒';
            return ids.length === 1 ? (
              <div key={t.id}>
                <p>{heading}</p>
                {actionFields(t)}
              </div>
            ) : (
              <details key={t.id}>
                <summary>{heading}</summary>
                {actionFields(t)}
              </details>
            );
          })}
        {(error || issues.length > 0) && <p role="alert">{error || issues.join('。')}</p>}
      </section>
    );
  const nextTarget = a.targets.find((t) => !t.disabled && !a.exits.some((r) => r.when?.field === t.id));
  const addBranch = ids.length > 1 && nextTarget && (
    <button
      onClick={() =>
        change({
          exits: [
            ...a.exits.slice(0, -1),
            {
              id: uid(),
              name: nextTarget.name + '命中',
              when: { field: nextTarget.id, equals: true },
            },
            a.exits.at(-1)!,
          ],
        })
      }
    >
      ＋ 成功条件
    </button>
  );
  const routes = (panel === 'escape' ? (a.escape ? [a.escape] : []) : [...a.exits, a.timeout]).map((r) => {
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
      <div key={id}>
        <span>
          {r === a.escape ? '常驻退出' : r === a.timeout ? '超时' : when ? '指定目标命中时' : '成功后'}
        </span>
        {when && (
          <select
            aria-label="条件目标"
            value={when.field}
            onChange={(e) => changeRoute({ when: { field: e.target.value, equals: true } })}
          >
            {a.targets.map((t) => (
              <option
                key={t.id}
                value={t.id}
                disabled={t.disabled || a.exits.some((x) => x !== r && x.when?.field === t.id)}
              >
                {t.name}
              </option>
            ))}
          </select>
        )}
        <select
          aria-label={
            r === a.timeout ? '超时去向' : r === a.escape ? '退出去向' : when ? '条件去向' : '成功去向'
          }
          value={
            resume
              ? 'resume'
              : (edges.find((e) => e.source === nodeId && e.sourceHandle === id)?.target ?? '')
          }
          onChange={(e) => {
            if (
              (resume || e.target.value === 'resume') &&
              !changeRoute({ resume: e.target.value === 'resume' })
            )
              return;
            connect(id, e.target.value === 'resume' ? null : e.target.value || null);
          }}
        >
          {r !== a.escape && <option value="resume">继续播放</option>}
          <option value="">待连接</option>
          {nodes.map((n) => (
              <option key={n.id} value={n.id}>
                {sceneDestination(nodes,n.id,nodeId,sceneCodes)}
              </option>
            ))}
        </select>
        {r === a.escape ? (
          field('按钮文字', r.name, (name) => changeRoute({ name }))
        ) : (
          <details>
            <summary>分支名称 · {r.name}</summary>
            {field(r === a.timeout ? '超时分支' : '成功分支', r.name, (name) => changeRoute({ name }))}
          </details>
        )}
        {(!!when || r === a.escape) && (
          <button
            onClick={() =>
              change(r === a.escape ? { escape: undefined } : { exits: a.exits.filter((x) => x.id !== r.id) })
            }
          >
            {r === a.escape ? '移除退出按钮' : '删除分支'}
          </button>
        )}
      </div>
    );
  });
  if (panel === 'rules')
    return (
      <section className="ic-editor">
        <p className="ic-note">
          {a.exits.length > 1
            ? '成功时按顺序匹配已命中的目标，都不匹配时使用成功去向。'
            : '操作完成时走成功去向，时间用完仍未完成时走超时去向。'}
        </p>
        {routes}
        {addBranch}
        {error && <p role="alert">{error}</p>}
      </section>
    );
  if (panel === 'escape')
    return (
      <section className="ic-editor">
        <p className="ic-note">
          计时操作没有单独的取消按钮。常驻退出在整个场景中可用，点击后直接前往指定场景。
        </p>
        {a.escape ? (
          routes
        ) : escapeOwner ? (
          <p>请在「{escapeOwner}」修改已有的常驻退出。</p>
        ) : (
          <button onClick={() => change({ escape: { id: uid(), name: '退出' } })}>＋ 添加常驻退出</button>
        )}
        {error && <p role="alert">{error}</p>}
      </section>
    );
  return (
    <section className="ic-editor">
      {clip.reviewRequired && (
        <button onClick={() => onChange({ ...clip, reviewRequired: undefined })}>已复核位置及时机</button>
      )}
      {(error || issues.length > 0) && <div role="alert">{error || issues.join('；')}</div>}
      {routes}
      <label>
        等待方式
        <select value={a.mode} onChange={(e) => change({ mode: e.target.value as TemporalActivity['mode'] })}>
          <option value="playing">边播边计时</option>
          <option value="paused">停下倒计时</option>
        </select>
      </label>{' '}
      {a.targets.map((t, i) => {
        const [from, to] = timing(t, clip.duration);
        const hold = t.action === 'hold';
        return (
          <details
            key={t.id}
            className={multi ? 'ic-target' : 'ic-target ic-single'}
            open={(area.selected.id || a.targets[0].id) === t.id}
            onToggle={(e) => {
              if (e.currentTarget.open && area.selected.id !== t.id) area.select({ id: t.id });
            }}
          >
            <summary>
              {i + 1} · {t.authorAlias || t.name} · {from}–{to} 秒
            </summary>
            {
              <>
                {zones.some((z) => z.id === t.id) && local >= 0 && local < clip.duration ? (
                  <AreaTools
                    ui={area}
                    t={zones.find((z) => z.id === t.id)!}
                    targets={zones}
                    change={(data) =>
                      update(
                        t,
                        shapeAt(t, { rect: data.rect ?? t.rect, hit: data.hit }, time - clip.startTime),
                      )
                    }
                  />
                ) : (
                  <p className="ic-note">将播放头移入目标窗口再圈选。</p>
                )}
              </>
            }
            {actionFields(t)}
            {(multi || t.effects?.length) && (definitions.length > 0 || !!t.effects?.length) ? (
              <button type="button" onClick={() => setScoring(t.id)}>
                目标计分
              </button>
            ) : null}
            {scoring === t.id && (
              <ScoreEditor
                clip={clip}
                definitions={definitions}
                option={{ label: t.name, effects: t.effects }}
                onOption={(effects) => update(t, { effects })}
                onChange={onChange}
                onClose={() => setScoring('')}
              />
            )}
            <details>
              <summary>名称、提示与命中反馈{t.assetId ? ' · 有音效' : ''}</summary>
              {field('作者别名', t.authorAlias ?? '', (authorAlias) =>
                update(t, { authorAlias: authorAlias || undefined }),
              )}
              {field('辅助名称', t.name, (name) => update(t, { name }))}
              {
                <>
                  {hold && field('提示', t.hint ?? '', (hint) => update(t, { hint: hint || undefined }))}
                  {(multi || !!t.errorHint) &&
                    field('未完成或错序提示', t.errorHint ?? '', (errorHint) =>
                      update(t, { errorHint: errorHint || undefined }),
                    )}
                  {multi && (
                    <>
                      <label className="ic-row">
                        启用对象
                        <Switch checked={!t.disabled} onCheckedChange={(v) => update(t, { disabled: !v })} />
                      </label>
                    </>
                  )}
                </>
              }{' '}
              {assets.some((m) => m.type === 'image') && (
                <label>
                  背景图片
                  <select
                    value={t.backgroundImageAssetId ?? ''}
                    onChange={(e) => update(t, { backgroundImageAssetId: e.target.value || undefined })}
                  >
                    <option value="">无</option>
                    {assets
                      .filter((m) => m.type === 'image')
                      .map((m) => (
                        <option key={m.id} value={m.id}>
                          {m.name}
                        </option>
                      ))}
                  </select>
                </label>
              )}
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
            </details>
            {multi && (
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
            )}
          </details>
        );
      })}
      {addBranch}
      {a.targets.map((t) => {
        const [from, to] = timing(t, clip.duration);
        return (
          <details key={t.id}>
            <summary>
              {multi ? t.name + ' · ' : ''}时窗与移动轨迹
              {t.frames?.length ? ' · ' + t.frames.length + ' 帧' : ''}
            </summary>
            <p className="ic-note">相对片段起点计时，默认跟随时间线。移动播放头后可在画面中编辑关键帧。</p>
            <div className="ic-pair">
              {number('开始', from, (v) => update(t, { window: [v, to] }))}
              {number('结束', to, (v) => update(t, { window: [from, v] }))}
            </div>
            <button onClick={() => update(t, { window: undefined })}>跟随片段长度</button>
            {multi &&
              number('重叠优先级（大者优先）', t.priority ?? 0, (priority) => update(t, { priority }))}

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
          </details>
        );
      })}{' '}
      {(media.length > 0 || clip.relatedMediaClipId) && (
        <>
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
        </>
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
