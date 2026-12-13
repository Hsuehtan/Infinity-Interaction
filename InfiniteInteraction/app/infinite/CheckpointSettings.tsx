'use client';
import { useState, createContext, useContext } from 'react';
import { Button } from '@/app/_components/ui/button';
import { Checkbox, Select } from '@/app/_components/ui/input';
import { initialCheckpoints, type CheckpointPolicy } from '@/shared/checkpoint-policy';
import type { CloudProject, Operation } from './model';

type Mode = CheckpointPolicy['entry'];
function ModeSelect({ title, value, change }: { title: string; value: Mode; change: (value: Mode) => void }) {
  return (
    <label className="grid gap-1 text-sm">
      {title}
      <Select value={value} onChange={(e) => change(e.target.value as Mode)}>
        <option value="auto">自动保存</option>
        <option value="manual">仅手动</option>
        <option value="off">不设检查点</option>
      </Select>
    </label>
  );
}
export default function CheckpointSettings({
  project,
  saving,
  onRun,
}: {
  project: CloudProject;
  saving: boolean;
  onRun(ops: Operation[]): Promise<boolean>;
}) {
  const [draft, setDraft] = useState<CheckpointPolicy | null>(null);
  const [error, setError] = useState(false);
  const policy = draft ?? project.checkpoints ?? initialCheckpoints;
  const [selected, choose] = useState('');
  const node = project.graph.nodes.find((n) => n.id === selected) ?? project.graph.nodes[0];
  const clips = node?.data.timeline?.tracks.flatMap((t) => t.clips).filter((c) => c.type === 'button') ?? [];
  const update = (changes: Partial<CheckpointPolicy>) => setDraft({ ...policy, ...changes });
  return (
    <form
      className="settings-form"
      onSubmit={async (e) => {
        e.preventDefault();
        if (!draft) return;
        const ok = await onRun([{ type: 'checkpoints.set', policy }]);
        setError(!ok);
        if (ok) setDraft(null);
      }}
    >
      <h2>本机存档</h2>
      <fieldset disabled={saving} className="grid gap-4">
        <label className="flex items-center gap-2">
          <Checkbox checked={policy.enabled} onChange={(e) => update({ enabled: e.target.checked })} />
          允许玩家在本机继续游戏
        </label>
        {policy.enabled && (
          <>
            <p>
              玩家同意后才保存。仅保留已通过的步骤、选项、数值和成就。自由输入、坐标和操作过程不会保存，分流需要原文时会回到前一个检查点。
            </p>
            <div className="grid grid-cols-2 gap-3">
              {(['entry', 'before', 'after', 'completed'] as const).map((k, i) => (
                <ModeSelect
                  key={k}
                  title={['章节入口', '互动开始前', '分流完成后', '通关'][i]}
                  value={policy[k]}
                  change={(value) => update({ [k]: value })}
                />
              ))}
            </div>
            {node && (
              <details>
                <summary>按场景调整检查点与禁存片段</summary>
                <div className="mt-3 grid gap-3">
                  <Select aria-label="检查点场景" value={node.id} onChange={(e) => choose(e.target.value)}>
                    {project.graph.nodes.map((n) => (
                      <option key={n.id} value={n.id}>
                        {n.data.title || n.id}
                      </option>
                    ))}
                  </Select>
                  <ModeSelect
                    title="此章节入口"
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
                  {clips.map((c) => {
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
                      <div key={c.id} className="grid gap-2 border-t border-white/20 pt-3">
                        <strong>
                          {c.startTime} 秒 · {c.name || c.label || c.id}
                        </strong>
                        <label>
                          <Checkbox
                            checked={rule.sensitive}
                            onChange={(e) => patch({ sensitive: e.target.checked })}
                          />{' '}
                          敏感片段，期间禁存并排除回答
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
                            title="分流后"
                            value={rule.after}
                            change={(after) => patch({ after })}
                          />
                        </div>
                        {existing && (
                          <Button type="button" onClick={() => update({ clips: others })}>
                            恢复默认策略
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
        {error && <p role="alert">保存未完成，请检查场景和片段后重试。</p>}
        <Button variant="primary" disabled={!draft}>
          保存存档策略
        </Button>
      </fieldset>
    </form>
  );
}

export const CheckpointEditorContext = createContext<{
  policy?: CheckpointPolicy;
  saving: boolean;
  onRun(ops: Operation[]): Promise<boolean>;
} | null>(null);

export function ClipCheckpoint({ nodeId, clipId }: { nodeId: string; clipId: string }) {
  const host = useContext(CheckpointEditorContext);
  const [error, setError] = useState(false);
  if (!host) return null;
  const policy = host.policy;
  if (!policy?.enabled)
    return <p className="mt-4 text-xs text-zinc-300">检查点已关闭，可在「项目 → 本机存档」启用。</p>;
  const current = policy.clips?.find((c) => c.nodeId === nodeId && c.clipId === clipId);
  const rule = current ?? { nodeId, clipId, before: policy.before, after: policy.after, sensitive: false };
  const change = async (patch: Partial<typeof rule> | null) => {
    const clips = (policy.clips ?? []).filter((c) => c !== current);
    if (patch) clips.push({ ...rule, ...patch });
    setError(!(await host.onRun([{ type: 'checkpoints.set', policy: { ...policy, clips } }])));
  };
  return (
    <details className="mt-4 grid gap-2 border-t border-white/20 pt-2 text-sm">
      <summary>本机检查点 · {rule.sensitive ? '敏感片段' : current ? '已单独设置' : '跟随项目'}</summary>
      <fieldset className="mt-3 grid gap-2" disabled={host.saving}>
        <label>
          <Checkbox checked={rule.sensitive} onChange={(e) => void change({ sensitive: e.target.checked })} />{' '}
          期间禁存并排除回答
        </label>
        {!rule.sensitive && (
          <ModeSelect title="互动开始前" value={rule.before} change={(before) => void change({ before })} />
        )}
        <ModeSelect title="分流后" value={rule.after} change={(after) => void change({ after })} />
        <small>仅保留已确认的选项、数值和成就。未完成操作从最近安全点重来。</small>
        {current && (
          <Button type="button" onClick={() => void change(null)}>
            跟随项目
          </Button>
        )}
        {error && <p role="alert">保存未完成，请重试。</p>}
      </fieldset>
    </details>
  );
}
