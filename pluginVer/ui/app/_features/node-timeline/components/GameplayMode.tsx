'use client';

import React, { useState } from 'react';
import * as Dialog from '@/app/_components/ui/dialog';
import { Button } from '@/app/_components/ui/button';
import type { AppNode, AppEdge, TimelineInteractionClip } from '@/app/_types';
import type { Operation } from '@/app/infinite/model';
import type { CheckpointPolicy } from '@/shared/checkpoint-policy';
import { lockedGameplay } from '@/shared/gameplay';
import { activityRoutes } from '@/shared/activity';
import { ComponentLibrary } from './ComponentEditor';
import { ActivityLibrary } from './ActivityEditor';
import { makeActivity } from '../activity-factory';
import { ensureNodeTimeline, insertTimelineClip } from '../index';

type Mode = 'native' | 'external';
type Props = {
  assets?: import('../../../_types').OpenFMVAsset[];
  node: AppNode;
  nodes: AppNode[];
  edges: AppEdge[];
  time: number;
  checkpoints?: CheckpointPolicy;
  commit: (operations: Operation[]) => Promise<boolean>;
};
const labels = { native: '原生玩法', external: '外部玩法' };
const interactions = (node: AppNode) =>
  node.data.timeline?.tracks.flatMap((t) =>
    t.clips.filter((c): c is TimelineInteractionClip => c.type === 'button'),
  ) ?? [];

export function gameplayImpact({
  node,
  nodes,
  edges,
  checkpoints,
}: Pick<Props, 'node' | 'nodes' | 'edges' | 'checkpoints'>) {
  const clips = interactions(node);
  const ids = new Set(clips.map((c) => c.id));
  const records = new Set(clips.map((c) => c.activity?.record).filter(Boolean));
  const links = edges.filter(
    (e) => e.source === node.id && clips.some((c) => e.sourceHandle?.startsWith('activity:' + c.id + ':')),
  );
  const dependencies: string[] = [];
  for (const other of nodes) {
    if (other.id === node.id) continue;
    for (const clip of interactions(other)) {
      const a = clip.activity;
      if (!a) continue;
      const refs =
        a.version === 1
          ? [a.compareTo, ...a.targets.map((t) => t.source?.record)]
          : a.kind === 'component'
            ? [a.reviewOf, ...Object.values(a.inputs).map((i) => i.record)]
            : [];
      if (refs.some((r) => r && records.has(r)))
        dependencies.push(other.data.title + ' / ' + (clip.authorAlias || clip.label));
    }
  }
  const affected = clips.map((c) => {
    const a = c.activity;
    const effects =
      (a?.effects?.length ?? 0) +
      (c.achievementActions?.success?.length ?? 0) +
      (c.achievementActions?.timeout?.length ?? 0) +
      (a?.version === 1
        ? a.targets.flatMap((t) => t.options ?? []).flatMap((o) => o.effects ?? []).length
        : a?.kind === 'native'
          ? a.targets.flatMap((t) => t.effects ?? []).length
          : 0);
    const routes = a
      ? activityRoutes(a).map((r) => {
          const link = links.find((e) => e.sourceHandle === 'activity:' + c.id + ':' + r.id);
          return (
            r.name +
            ' → ' +
            (r.resume ? '继续播放' : (nodes.find((n) => n.id === link?.target)?.data.title ?? '待连接'))
          );
        })
      : [];
    return { id: c.id, title: c.authorAlias || c.label || c.name, effects, routes };
  });
  return {
    affected,
    dependencies,
    links,
    overrides: checkpoints?.clips?.filter((o) => o.nodeId === node.id && ids.has(o.clipId)) ?? [],
  };
}

export function gameplaySwitch(
  props: Pick<Props, 'node' | 'nodes' | 'edges' | 'checkpoints'>,
  mode: Mode,
  replacement?: TimelineInteractionClip,
): Operation[] {
  const { node } = props;
  const { dependencies, links, affected } = gameplayImpact(props);
  const blocked = lockedGameplay(node);
  if (blocked) throw Error(blocked);
  if (dependencies.length) throw Error('请先重新绑定引用或移除使用记录的互动。');
  const operations: Operation[] = [{ type: 'scene.gameplay', id: node.id, gameplayMode: mode }];
  if (affected.length || replacement) {
    const timeline = ensureNodeTimeline(node.data.timeline);
    const cleared = {
      ...timeline,
      tracks: timeline.tracks.map((t) => ({ ...t, clips: t.clips.filter((c) => c.type !== 'button') })),
    };
    const next = replacement ? insertTimelineClip({ timeline: cleared, clip: replacement }) : cleared;
    operations.push({
      type: 'timeline.replace',
      id: node.id,
      timeline: next as unknown as Record<string, unknown>,
    });
  }
  for (const e of links)
    operations.push({ type: 'edge.disconnect', source: node.id, sourceHandle: e.sourceHandle! });
  return operations;
}

export function GameplayMode(props: Props) {
  const { node, commit, time } = props;
  const blocked = lockedGameplay(node);
  const mode = node.data.gameplayMode ?? 'native';
  const [target, choose] = useState<Mode>();
  const [replacement, replace] = useState<TimelineInteractionClip>();
  const [busy, wait] = useState(false);
  const [error, fail] = useState('');
  const { affected, dependencies, links, overrides } = gameplayImpact(props);
  function cancel() {
    choose(undefined);
    replace(undefined);
    fail('');
  }
  async function apply(next: Mode) {
    if (busy) return;
    wait(true);
    fail('');
    try {
      if (await commit(gameplaySwitch(props, next, replacement))) cancel();
      else fail('切换未保存。请检查工作台提示，解决问题后再试。');
    } catch (e) {
      fail(e instanceof Error ? e.message : '切换失败');
    } finally {
      wait(false);
    }
  }
  return (
    <>
      <div className="gameplay-tabs" role="group" aria-label="本场景玩法">
        {(['native', 'external'] as const).map((k) => (
          <button
            key={k}
            type="button"
            aria-pressed={mode === k}
            disabled={busy || !!blocked}
            onClick={() => {
              if (mode === k) return;
              if (blocked) return;
              fail('');
              if (affected.length) choose(k);
              else void apply(k);
            }}
          >
            {labels[k]}
          </button>
        ))}
      </div>
      {!target && (blocked || error) && <p role="alert">{blocked || error}</p>}
      {target && (
        <Dialog.Root
          open
          onOpenChange={(open) => {
            if (!open && !busy) cancel();
          }}
        >
          <Dialog.Portal>
            <Dialog.Overlay />
            <Dialog.Content
              data-timeline-panel="gameplay"
              className="ii-editor-inspector"
              style={{ width: 'min(480px,95vw)', maxHeight: '85dvh', overflowY: 'auto' }}
              aria-describedby={undefined}
            >
              <Dialog.Title>
                将「{node.data.title}」切换为{labels[target]}？
              </Dialog.Title>
              <div className="ic-editor">
                <p>
                  场景内的 {affected.length} 个互动、{links.length} 条连线及 {overrides.length}{' '}
                  处存档设置将被移除。保留媒体、成就展示和包文件。
                </p>
                <ul>
                  {affected.map((c) => (
                    <li className="my-3" key={c.id}>
                      <strong>{c.title}</strong> · {c.effects} 条计分规则<p>{c.routes.join('，')}</p>
                    </li>
                  ))}
                </ul>
                {!!dependencies.length ? (
                  <p role="alert">
                    以下互动正在读取这里的结果。请先重新绑定或移除引用，再切换。{dependencies.join('、')}
                  </p>
                ) : (
                  <>
                    <details>
                      <summary>替换为新互动（可选）</summary>
                      {target === 'external' ? (
                        <ComponentLibrary
                          assets={props.assets}
                          time={time}
                          duration={ensureNodeTimeline(node.data.timeline).duration}
                          add={replace}
                        />
                      ) : (
                        <ActivityLibrary
                          hasSource={false}
                          add={(tool) =>
                            replace(makeActivity(tool, time, ensureNodeTimeline(node.data.timeline).duration))
                          }
                        />
                      )}
                    </details>
                    {replacement && (
                      <p>
                        将添加「{replacement.label}」
                        <button type="button" onClick={() => replace(undefined)}>
                          取消添加
                        </button>
                      </p>
                    )}
                  </>
                )}
                {error && <p role="alert">{error}</p>}
              </div>
              <div className="mt-5 flex justify-end gap-2">
                <Button variant="ghost" disabled={busy} onClick={cancel}>
                  取消
                </Button>
                <Button disabled={busy || !!dependencies.length} onClick={() => void apply(target)}>
                  {busy ? '保存中…' : replacement ? '替换并切换' : '移除原互动并切换'}
                </Button>
              </div>
            </Dialog.Content>
          </Dialog.Portal>
        </Dialog.Root>
      )}
    </>
  );
}
