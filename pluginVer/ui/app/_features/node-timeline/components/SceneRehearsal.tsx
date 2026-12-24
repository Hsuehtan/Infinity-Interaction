import { useProjectSessionStore } from '@/app/_features/project-session/store';
import React from 'react';
import { ArrowLeft, CheckCircle2, CircleDashed } from 'lucide-react';
import { createRuntime, type RuntimeSnapshot } from '@/app/_utils/graphRuntime';
import type { OpenFMVGraph, AppEdge } from '@/app/_types';
import type { InteractionGroup } from '@/shared/parallel.mjs';
import type { AchievementSystem } from '@/shared/achievements';
import { activityAssets } from '@/shared/activity';

export function conflictingTracks(group: InteractionGroup, nodeId: string, edges: AppEdge[]) {
  const routes = group.clips.map(
    (c) =>
      c.activity?.exits
        .filter((r) => !r.resume)
        .map(
          (r) =>
            edges.find((e) => e.source === nodeId && e.sourceHandle === 'activity:' + c.id + ':' + r.id)
              ?.target,
        )
        .filter(Boolean) ?? [],
  );
  return routes.filter((row) => row.length).length > 1 && new Set(routes.flat()).size > 1;
}
export function rehearse(
  graph: OpenFMVGraph,
  nodeId: string,
  group: InteractionGroup,
  system: AchievementSystem,
  projectId: string | null,
) {
  const assetUrls = { ...system.assetUrls };
  if (projectId)
    for (const clip of group.clips)
      for (const asset of activityAssets(clip.activity!))
        assetUrls[asset.id] = useProjectSessionStore.getState().assets.find(a => a.id === asset.id)?.path ?? '';
  const player = createRuntime(graph, {
    entryNodeId: nodeId,
    achievementSystem: { ...system, assetUrls },
    initialState: { timelineTime: group.start },
  });
  return { group, nodeId, player, snapshot: player.start() };
}
export function reachedResult(snapshot: RuntimeSnapshot, group: InteractionGroup) {
  return (
    snapshot.history.length > 1 ||
    !snapshot.activity ||
    !group.clips.some((c) => c.id === snapshot.activity?.clipId)
  );
}
export function TestSummary({
  test,
  close,
  outline,
  setOutline,
}: {
  test: ReturnType<typeof rehearse>;
  close: () => void;
  outline: boolean;
  setOutline: (show: boolean) => void;
}) {
  const { group, snapshot: s } = test;
  const session = s.activity;
  const result = reachedResult(s, group);
  return (
    <section className="scene-test-summary" aria-live="polite">
      <h2>测试此互动</h2>
      {result ? (
        <>
          <p>本次结果</p>
          <strong>{s.history.length > 1 ? s.currentNode?.data.title : '继续播放'}</strong>
          <p>{s.history.length > 1 ? '已到达目标场景' : '本次操作已结束'}</p>
        </>
      ) : (
        <>
          {group.clips.map((c) => {
            const draft = session?.members?.find((m) => m.clipId === c.id) ?? session;
            if (c.activity?.version !== 1) return null;
            return c.activity.targets
              .filter((t) => !t.disabled)
              .map((t) => {
                const value = draft?.values[t.id];
                const done =
                  value !== undefined &&
                  value !== '' &&
                  !(t.kind === 'place' && Number(value) < (t.requiredCount ?? 1));
                const Icon = done ? CheckCircle2 : CircleDashed;
                return (
                  <div key={c.id + ':' + t.id} data-done={done}>
                    <Icon size={15} />
                    {t.name} ·{' '}
                    {t.options?.find((o) => o.id === value)?.label ??
                      (done ? '已操作' : t.kind === 'display' ? '只读' : '待操作')}
                  </div>
                );
              });
          })}
          {session?.feedback && <p>{session.feedback}</p>}
          <label>
            <input type="checkbox" checked={outline} onChange={(e) => setOutline(e.target.checked)} />{' '}
            显示热区轮廓（仅测试）
          </label>
        </>
      )}
      <button type="button" onClick={close}>
        <ArrowLeft size={15} />
        返回编辑
      </button>
    </section>
  );
}
