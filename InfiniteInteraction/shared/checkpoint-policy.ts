import { interactionGroups } from './parallel.mjs';
import { z } from 'zod';
import type { OpenFMVGraph, AppNode, TimelineInteractionClip } from '../app/_types';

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
      .array(
        z.object({ nodeId: id, clipId: id, before: mode, after: mode, sensitive: z.boolean() }).strict(),
      )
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
        n.data.timeline?.tracks.flatMap((t) =>
          t.clips.filter((c) => c.type === 'button').map((c) => c.id),
        ),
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
  return (
    checked.scenes?.length === policy.scenes?.length && checked.clips?.length === policy.clips?.length
  );
}

// A shared pause produces one checkpoint. Keep the chosen override as origin so
// track reordering cannot flip a manual slot into an automatic save.
export function windowPolicy(
  policy: CheckpointPolicy,
  node: AppNode,
  clip: TimelineInteractionClip,
  phase: 'before' | 'after',
) {
  const group = interactionGroups(node.data.timeline).find((g) => g.clips.some((c) => c.id === clip.id));
  const peers = group?.clips ?? [clip];
  const rules =
    policy.clips?.filter((r) => r.nodeId === node.id && peers.some((c) => c.id === r.clipId)) ?? [];
  const selected =
    rules.find((r) => r[phase] === 'manual') ?? rules.find((r) => r[phase] === 'auto') ?? rules[0];
  return {
    mode: selected?.[phase] ?? policy[phase],
    origin: { nodeId: node.id, clipId: selected?.clipId ?? clip.id },
    start: group?.start ?? clip.startTime,
    sensitive: rules.some((r) => r.sensitive),
  };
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
        if (
          t.hidden ||
          c.type !== 'button' ||
          c.enabled === false ||
          c.hidden ||
          c.activity?.version !== 1
        )
          continue;
        const a = c.activity;
        const rule = policy.clips?.find((r) => r.nodeId === node.id && r.clipId === c.id);
        const unsafe = a.targets.filter(
          (t) => rule?.sensitive || t.kind === 'mark' || t.kind === 'text',
        );
        if (!unsafe.some((t) => [...a.targets, ...a.exits].some((r) => r.when?.field === t.id)))
          continue;
        const shared = windowPolicy(policy, node, c, 'before');
        const fallback = shared.mode !== 'off' && !shared.sensitive;
        const sensitiveAtEntry = node.data.timeline?.tracks.some(
          (track) =>
            !track.hidden &&
            track.type === 'interaction' &&
            track.clips.some(
              (clip) =>
                clip.type === 'button' &&
                clip.enabled !== false &&
                !clip.hidden &&
                clip.startTime === 0 &&
                policy.clips?.some((r) => r.nodeId === node.id && r.clipId === clip.id && r.sensitive),
            ),
        );
        const entry =
          (policy.scenes?.find((s) => s.nodeId === node.id)?.entry ?? policy.entry) !== 'off' &&
          !sensitiveAtEntry;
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
