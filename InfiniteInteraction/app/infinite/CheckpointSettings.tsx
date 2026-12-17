'use client';
import { useState } from 'react';
import { Button } from '@/app/_components/ui/button';
import { Checkbox, Select } from '@/app/_components/ui/input';
import { initialCheckpoints, windowPolicy, type CheckpointPolicy } from '@/shared/checkpoint-policy';
import { interactionGroups } from '@/shared/parallel.mjs';
import type { CloudProject, Operation } from './model';

const modeLabel = { auto: '自动保存', manual: '仅手动', off: '不保存' };
type Mode = CheckpointPolicy['entry'];
function ModeSelect({ title, value, change }: { title: string; value: Mode; change: (value: Mode) => void }) {
  return (
    <label className="grid gap-1 text-sm">
      {title}
      <Select value={value} onChange={(e) => change(e.target.value as Mode)}>
        <option value="auto">自动保存</option>
        <option value="manual">仅手动</option>
        <option value="off">不保存</option>
      </Select>
    </label>
  );
}
export default function CheckpointSettings({
  project,
  saving,
  onRun,
  editor,
}: {
  project: CloudProject;
  saving: boolean;
  onRun(ops: Operation[]): Promise<boolean>;
  editor?: { draft: CheckpointPolicy | null; hasPendingSave:boolean; setDraft: (draft: CheckpointPolicy | null) => void };
}) {
  const [localDraft, setLocalDraft] = useState<CheckpointPolicy | null>(null);
  const { draft, setDraft } = editor ?? { draft: localDraft, setDraft: setLocalDraft };
  const [failedPolicy, setFailedPolicy] = useState<CheckpointPolicy | null>(null);
  const policy = draft ?? project.checkpoints ?? initialCheckpoints;
  const [selected, choose] = useState('');
  const node = project.graph.nodes.find((n) => n.id === selected) ?? project.graph.nodes[0];
  const clips = node?.data.timeline?.tracks.flatMap((t) => t.clips).filter((c) => c.type === 'button') ?? [];
  const groups = interactionGroups(node?.data.timeline);
  const update = (changes: Partial<CheckpointPolicy>) => setDraft({ ...policy, ...changes });
  return (
    <form
      className="settings-form checkpoint-settings"
      onSubmit={async (e) => {
        e.preventDefault();
        if (!draft || saving || editor?.hasPendingSave) return;
        const ok = await onRun([{ type: 'checkpoints.set', policy }]);
        setFailedPolicy(ok ? null : policy);
        if (ok) setDraft(null);
      }}
    >
      <div className="project-pref-heading"><h2>本机存档</h2>{draft && <span role="status" data-dirty>未保存</span>}</div>
      <fieldset disabled={saving} className="grid gap-4">
        <label className="flex items-center gap-2">
          <Checkbox checked={policy.enabled} onChange={(e) => update({ enabled: e.target.checked })} />
          允许玩家在本机继续游戏
        </label>
        {policy.enabled && (
          <>
            <p>
              玩家同意后，才能在同一设备、同一浏览器从最近的存档继续。选「仅手动」时，玩家要自己点保存。自由输入、坐标和操作过程不会保存，分流需要原文时会回到前一个检查点。
            </p>
            <div className="grid grid-cols-2 gap-3">
              {(['entry', 'before', 'after', 'completed'] as const).map((k, i) => (
                <ModeSelect
                  key={k}
                  title={['场景开始时', '互动开始前', '互动结束后', '通关'][i]}
                  value={policy[k]}
                  change={(value) => update({ [k]: value })}
                />
              ))}
            </div>
            {node && (
              <details>
                <summary>按场景调整存档</summary>
                <div className="mt-3 grid gap-3">
                  <Select aria-label="检查点场景" value={node.id} onChange={(e) => choose(e.target.value)}>
                    {project.graph.nodes.map((n) => (
                      <option key={n.id} value={n.id}>
                        {n.data.title || n.id}
                      </option>
                    ))}
                  </Select>
                  <ModeSelect
                    title="进入这个场景"
                    value={policy.scenes?.find((s) => s.nodeId === node.id)?.entry ?? policy.entry}
                    change={(entry) =>
                      update({
                        scenes: [
                          ...(policy.scenes ?? []).filter((s) => s.nodeId !== node.id),
                          { nodeId: node.id, entry },
                        ],
                      })
                    }
                  />
                  <small>
                    {policy.scenes?.some((s) => s.nodeId === node.id)
                      ? '场景入口已单独设置'
                      : '场景入口跟随项目默认'}
                    。单独调整片段时，互动前和互动结束后两项一起保存。
                  </small>
                  {groups.some((g) => g.clips.length > 1) && (
                    <p>
                      同屏互动一起存档。有单独设置时，先看「仅手动」，再看「自动保存」，都未选才不保存。任一项敏感，整个同屏互动期间都不能保存。
                    </p>
                  )}
                  {clips.map((c) => {
                    const peers =
                      groups.find((g) => g.clips.some((member) => member.id === c.id))?.clips ?? [];
                    const track =
                      node.data.timeline?.tracks.findIndex((track) =>
                        track.clips.some((item) => item.id === c.id),
                      ) ?? 0;
                    const before = windowPolicy(policy, node, c, 'before');
                    const after = windowPolicy(policy, node, c, 'after');
                    const existing = policy.clips?.find((v) => v.nodeId === node.id && v.clipId === c.id);
                    const rule = existing ?? {
                      nodeId: node.id,
                      clipId: c.id,
                      before: policy.before,
                      after: policy.after,
                      sensitive: false,
                    };
                    const others = (policy.clips ?? []).filter((v) => v !== existing);
                    const patch = (changes: Partial<typeof rule>) =>
                      update({ clips: [...others, { ...rule, ...changes }] });
                    return (
                      <div
                        key={c.id}
                        data-checkpoint-clip={c.id}
                        className="grid gap-2 border-t border-white/20 pt-3"
                      >
                        <strong>
                          {c.authorAlias || c.label || c.name || '互动'} · {Number(c.startTime.toFixed(3))} 秒
                          · 第 {track + 1} 轨
                        </strong>
                        <small>{existing ? '已单独设置' : '跟随项目默认'}</small>
                        {peers.length > 1 && (
                          <small>
                            与{' '}
                            {peers
                              .filter((p) => p.id !== c.id)
                              .map((p) => p.authorAlias || p.label || p.name || '互动')
                              .join('、')}{' '}
                            同屏。实际生效为互动前{before.sensitive ? '禁存' : modeLabel[before.mode]}
                            ，互动结束后
                            {modeLabel[after.mode]}。
                          </small>
                        )}
                        <label>
                          <Checkbox
                            checked={rule.sensitive}
                            onChange={(e) => patch({ sensitive: e.target.checked })}
                          />{' '}
                          敏感片段，互动期间禁止存档，回答不写入存档
                        </label>
                        <div className="grid grid-cols-2 gap-3">
                          {!rule.sensitive && (
                            <ModeSelect
                              title="互动前"
                              value={rule.before}
                              change={(before) => patch({ before })}
                            />
                          )}
                          <ModeSelect
                            title="互动结束后"
                            value={rule.after}
                            change={(after) => patch({ after })}
                          />
                        </div>
                        {existing && (
                          <Button type="button" onClick={() => update({ clips: others })}>
                            此片段跟随默认
                          </Button>
                        )}
                      </div>
                    );
                  })}
                  <Button
                    type="button"
                    onClick={() =>
                      update({
                        scenes: policy.scenes?.filter((s) => s.nodeId !== node.id),
                        clips: policy.clips?.filter((c) => c.nodeId !== node.id),
                      })
                    }
                  >
                    此场景全部跟随默认
                  </Button>
                </div>
              </details>
            )}
          </>
        )}
        {draft && failedPolicy===draft && !editor?.hasPendingSave && <p role="alert">保存未完成，请检查场景和片段后重试。</p>}
        <Button variant="primary" disabled={!draft || editor?.hasPendingSave}>
          保存存档策略
        </Button>
      </fieldset>
    </form>
  );
}
