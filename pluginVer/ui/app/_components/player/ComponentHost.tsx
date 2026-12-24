'use client';
import React, { useEffect, useState } from 'react';
import { ComponentStage } from './ComponentStage';
import {
  componentPackageSchema,
  accepts,
  missingResources,
  type ComponentPackage,
  type ComponentActivity,
} from '@/shared/component';
import { packageText, canonical } from '@/shared/component-digest';
import type { RuntimeSnapshot, RuntimeEvent } from '../../_utils/graphRuntime';
import type { TimelineInteractionClip } from '../../_types';
import { useRuntimeSessionStore } from '../../_features/runtime-session/store';

export function ComponentHost({
  snapshot,
  clip,
  activity: a,
  base,
  paused,
  onReady,
  onPause,
  close,
  readTime,
  rate,
  sourceTime,
  fit,
  onSeek,
  dispatch,
}: {
  snapshot: RuntimeSnapshot;
  clip: TimelineInteractionClip;
  activity: ComponentActivity;
  base?: string;
  paused: boolean;
  onReady: (channel: string) => void;
  onPause: (pause: boolean) => void;
  close: () => void;
  readTime: () => number;
  rate: number;
  sourceTime: number;
  fit?: string;
  onSeek: (time: number) => Promise<number>;
  dispatch: (e: RuntimeEvent) => void;
}) {
  const draft = snapshot.activity!,
    channel = draft.component!.channel;
  const [pkg, load] = useState<ComponentPackage>(),
    [error, fail] = useState(''),
    [attempt, retry] = useState(0);
  const [ready, setReady] = useState(false);
  const previous = snapshot.records?.[a.reviewOf ?? a.record];
  useEffect(() => {
    const controller = new AbortController();
    async function start() {
      if (!base || missingResources(a).length) throw Error('缺少组件或指定资源');
      const response = await fetch(base + '/' + a.digest + '?run=1', {
        signal: AbortSignal.any([controller.signal, AbortSignal.timeout(12000)]),
        redirect: 'error',
        credentials: 'same-origin',
      });
      if (!response.ok) throw Error('版本不可用');
      const data = componentPackageSchema.parse(await response.json());
      const hash = Array.from(
        new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(packageText(data)))),
      )
        .map((b) => b.toString(16).padStart(2, '0'))
        .join('');
      if (hash !== a.digest || canonical(data.manifest) !== canonical(a.manifest))
        throw Error('版本校验失败');
      if (!controller.signal.aborted) load(data);
    }
    start().catch(() => {
      if (!controller.signal.aborted) fail('组件或素材暂时不可用，进度未扣除。');
    });
    return () => controller.abort();
  }, [a, attempt, base]);
  function send(action: 'redo' | 'cancel' | 'submit' | 'exit', value?: unknown) {
    const now = () => useRuntimeSessionStore.getState().snapshot;
    if (now()?.activity?.component?.channel !== channel) return '本次操作已过期';
    if (a.mode === 'playing' && action === 'submit') {
      dispatch({
        type: 'timeline.time.update',
        time: readTime(),
        nodeId: snapshot.currentNodeId!,
        visit: snapshot.history.length,
      });
      if (now()?.activity?.component?.channel !== channel) return '已过截止时间';
    }
    dispatch({
      type: 'activity.action',
      nodeId: snapshot.currentNodeId!,
      clipId: clip.id,
      visit: snapshot.history.length,
      eventId: crypto.randomUUID(),
      attempt: draft.attempt,
      action,
      value,
    });
    const next = now()?.activity;
    if (next?.component?.channel === channel) return next.feedback || '请检查剧情出口';
  }
  const exit = () => {
    if (!a.escape || send('exit')) close();
  };
  const cancel = () => {
    if ((!a.cancel && !previous) || send('cancel')) close();
  };
  const inputs = Object.fromEntries(
    Object.entries(a.inputs).map(([k, b]) => {
      const v = snapshot.records?.[b.record]?.values[b.field];
      return [k, accepts(a.manifest.inputs![k], v) ? v : b.empty];
    }),
  );
  const resources = Object.fromEntries(
    Object.entries(a.resources).map(([slot, r]) => [
      slot,
      snapshot.achievementSystem?.assetUrls?.[r.assetId] ?? '',
    ]),
  );
  const web = a.manifest.sdkMajor === 2;
  const [held, hold] = useState(false);
  const rect =
    web && a.manifest.presentation === 'fullscreen' ? { x: 0, y: 0, width: 1, height: 1 } : clip.rect;
  const missingReview =
    draft.review && a.manifest.review && (!previous?.reviewData || previous.digest !== a.digest);
  return (
    <div
      className={'absolute z-30 text-white ' + (web ? '' : 'bg-slate-950')}
      style={{
        ...(web ? { transform: 'rotate(' + (clip.rotation ?? 0) + 'deg)', opacity: clip.opacity ?? 1 } : {}),
        zIndex: 30 + (a.layer ?? 0),
        left: rect.x * 100 + '%',
        top: rect.y * 100 + '%',
        width: rect.width * 100 + '%',
        height: rect.height * 100 + '%',
      }}
    >
      {!pkg || missingReview ? (
        <div className="grid h-full place-content-center gap-2 p-2 text-sm">
          <p role="status">{error || (missingReview ? '本局没有可回放的图形记录。' : '正在校验组件…')}</p>
          {error && (
            <button
              onClick={() => {
                fail('');
                retry((i) => i + 1);
              }}
            >
              重试本段
            </button>
          )}
          <button onClick={exit}>安全退出</button>
        </div>
      ) : (
        <ComponentStage
          pkg={pkg}
          params={a.params}
          channel={channel}
          inputs={inputs}
          resources={resources}
          paused={paused}
          mediaTime={web || a.mode === 'playing' ? snapshot.timelineTime : undefined}
          startTime={clip.startTime}
          duration={clip.duration}
          sourceTime={sourceTime}
          rate={rate}
          fit={fit}
          mediaPaused={paused || held || a.mode === 'paused'}
          onMedia={async (action, time) => {
            if (
              paused ||
              useRuntimeSessionStore.getState().snapshot?.activity?.component?.channel !== channel
            )
              throw Error();
            if (action === 'seek') return onSeek(time!);
            if (a.mode !== 'playing') throw Error();
            hold(action === 'pause');
            onPause(action === 'pause');
            return readTime();
          }}
          readOnly={draft.review}
          review={draft.review ? previous?.reviewData : undefined}
          onReadyChange={(value) => {
            setReady(value);
            onReady(value ? channel : '');
          }}
          onManualPauseChange={(value) => {
            if (web) hold(value);
            onPause(value);
          }}
          onSubmit={(outputs, review, exit) =>
            send('submit', { channel, digest: a.digest, seq: 1, outputs, review, ...(web ? { exit } : {}) })
          }
          onCancel={cancel}
          onExit={exit}
        />
      )}
      {web && ready && a.cancel && !draft.review && (
        <button className="absolute bottom-2 left-2 rounded bg-black/70 px-3 py-1" onClick={cancel}>
          {a.cancel.name}
        </button>
      )}
      {draft.review && (
        <div className="absolute bottom-1 inset-x-0 flex justify-center gap-3 text-sm">
          {!a.reviewOf && (
            <button className="rounded bg-slate-700 px-3 py-2" onClick={() => send('redo')}>
              重新尝试
            </button>
          )}
          {!error && pkg && (ready || missingReview) && (
            <button className="rounded bg-white px-3 py-2 text-black" onClick={() => send('submit')}>
              继续剧情
            </button>
          )}
        </div>
      )}
    </div>
  );
}
