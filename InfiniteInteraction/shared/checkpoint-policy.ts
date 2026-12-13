import { z } from 'zod';
import type { OpenFMVGraph } from '../app/_types';

const mode = z.enum(['auto', 'manual', 'off']);
const id = z.string().min(1).max(100);
export const checkpointPolicySchema = z
  .object({
    version: z.literal(1),
    enabled: z.boolean(),
    entry: mode,
    before: mode,
    after: mode,
    completed: mode,
    scenes: z
      .array(z.object({ nodeId: id, entry: mode }).strict())
      .max(1000)
      .optional(),
    clips: z
      .array(z.object({ nodeId: id, clipId: id, before: mode, after: mode, sensitive: z.boolean() }).strict())
      .max(10000)
      .optional(),
  })
  .strict()
  .superRefine(({ scenes, clips }, ctx) => {
    for (const [path, keys] of [
      ['scenes', scenes?.map((s) => s.nodeId)],
      ['clips', clips?.map((c) => JSON.stringify([c.nodeId, c.clipId]))],
    ] as const) {
      if (keys && new Set(keys).size !== keys.length)
        ctx.addIssue({ code: 'custom', path: [path], message: '检查点不能重复' });
    }
  });
export type CheckpointPolicy = z.infer<typeof checkpointPolicySchema>;
export const initialCheckpoints: CheckpointPolicy = {
  version: 1,
  enabled: false,
  entry: 'auto',
  before: 'auto',
  after: 'auto',
  completed: 'auto',
};

export function retainCheckpoints(policy: CheckpointPolicy, graph: OpenFMVGraph): CheckpointPolicy {
  const ids = new Map(
    graph.nodes.map((n) => [
      n.id,
      new Set(
        n.data.timeline?.tracks.flatMap((t) => t.clips.filter((c) => c.type === 'button').map((c) => c.id)),
      ),
    ]),
  );
  return {
    ...policy,
    ...(policy.scenes && { scenes: policy.scenes.filter((s) => ids.has(s.nodeId)) }),
    ...(policy.clips && { clips: policy.clips.filter((c) => ids.get(c.nodeId)?.has(c.clipId)) }),
  };
}
export function validCheckpoints(policy: CheckpointPolicy, graph: OpenFMVGraph) {
  const checked = retainCheckpoints(policy, graph);
  return checked.scenes?.length === policy.scenes?.length && checked.clips?.length === policy.clips?.length;
}

// A redacted field must never silently change the next choice when a player reviews their answer.
export function checkpointIssues(graph: OpenFMVGraph, policy?: CheckpointPolicy) {
  const issues: import('./validate-project').ProjectIssue[] = [];
  if (!policy?.enabled) return issues;
  if (!validCheckpoints(policy, graph))
    issues.push({
      severity: 'error',
      code: 'CHECKPOINT_MISSING',
      message: '有检查点指向不存在的场景或片段。',
    });
  for (const node of graph.nodes)
    for (const t of node.data.timeline?.tracks ?? [])
      for (const c of t.clips) {
        if (t.hidden || c.type !== 'button' || !c.enabled || c.hidden || c.activity?.version !== 1) continue;
        const a = c.activity;
        const rule = policy.clips?.find((r) => r.nodeId === node.id && r.clipId === c.id);
        const unsafe = a.targets.filter((t) => rule?.sensitive || t.kind === 'mark' || t.kind === 'text');
        if (!unsafe.some((t) => [...a.targets, ...a.exits].some((r) => r.when?.field === t.id))) continue;
        const fallback = (rule?.before ?? policy.before) !== 'off' && !rule?.sensitive;
        const entry =
          (policy.scenes?.find((s) => s.nodeId === node.id)?.entry ?? policy.entry) !== 'off' &&
          (!rule?.sensitive || c.startTime > 0);
        issues.push({
          nodeId: node.id,
          clipId: c.id,
          severity: entry || fallback ? 'warning' : 'error',
          code: 'CHECKPOINT_REENTRY',
          message:
            entry || fallback
              ? '分流依赖不能保存的回答，后续续玩需回到此处重新填写。'
              : '分流依赖不可保存的回答，请在片段前或章节入口启用检查点，并为敏感片段留出安全入口。',
        });
      }
  return issues;
}
